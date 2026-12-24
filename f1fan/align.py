"""Put every lap of a circuit on one shared ruler.

Two sources say where a car is, and neither is enough on its own:

* speed, integrated over time, is smooth but drifts by tens of metres in a lap;
* ``location`` never drifts, but comes only about every 0.3 s and on its own clock.

So speed gives the shape between two locations and the locations pull it back to the
truth: every location is projected onto the circuit's reference line, and the difference
from the integrated distance, smoothed, is added back.

The search for the projection only looks near the place where the car must be by then. A
plain "nearest point of the track" jumps to the wrong leg at Suzuka, where the track
crosses over itself, and at hairpins.

The start of a lap (``date_start``) is not exact either. Measured where the cars cross the
finish line, it is up to 0.3 s off, by the same amount at the start and at the end of a lap
but different for every lap. Gaps between drivers are smaller than that, so each lap's
clock is set right first (``clock_shift``). What is left at the start, at the finish and at
the official sector times is spread evenly over the time in between (``pin``).

Units here are metres and seconds. OpenF1 gives locations in tenths of a metre, in a frame
that stays the same for a circuit from year to year.
"""

from __future__ import annotations

import json
from bisect import bisect_left, bisect_right
from math import hypot
from statistics import median

# About one point every 10 m: 400 for Monaco, 600 for Spa.
POINT_SPACING = 10.0
MIN_POINTS, MAX_POINTS = 400, 600

# How far from the expected place a projection may land, and how much that grows with the
# distance driven since the last good location (speed may be made up in between).
SEARCH = 60.0
SEARCH_GROWTH = 0.3
# A location further than this from the line is not at this place of the track. The source
# snaps cars to one path: different drivers are rarely more than 1 m apart, never over 10.
MAX_OFFLINE = 15.0
# How far apart the start and the end of one lap may be for the reference line to close.
MAX_CLOSING_GAP = 60.0
# Among the candidates, 5 m along the track count as much as 1 m across it.
ALONG_WEIGHT = 0.2

# Half width of the smoothing of the correction, in seconds. Single locations are noisy by some
# metres along the track; with 3 instead of 1 the cars meet better at the sector lines (90 %
# within 3.2 instead of 4.2 m), and more brings nothing. Integrated speed drifts far less.
SMOOTH = 3.0
# A location this many metres away from what its neighbours within some seconds say is wrong.
GLITCH = 20.0
GLITCH_WINDOW = 6.0


MIN_LOCATIONS = 40

CORNER_SPEED = 180
CORNER_REACH = 60.0
# Smaller differences between two years are within the noise and are left alone.
MIN_MAP_OFFSET = 12.0

# Locations this close (in seconds) to the start and the finish set the clock of the lap.
CLOCK_WINDOW = 1.4
CLOCK_SEARCH = 150.0
# One car in about a hundred is off by a whole second or more (Stroll, Lusail 2025: 1.5 s). A
# shift above the first limit is believed only when start and finish agree on it.
USUAL_SHIFT = 0.35
MAX_SHIFT = 1.7
SAME_SHIFT = 0.15


class Line:
    """A closed line of equally spaced points; position 0 is the start/finish line."""

    def __init__(self, x, y, length, ahead=0.0):
        """``ahead``: how many metres further than the truth the locations read (``map_offset``)."""
        self.x, self.y = x, y
        self.length = float(length)
        self.step = self.length / len(x)
        self.ahead = ahead

    def project(self, px, py, near, reach):
        """The best place for a point within ``reach`` metres of ``near``.

        Returns ``(position, distance from the line)`` or ``None``. Positions are not
        wrapped: just before the start is negative, just after the finish is over length.
        """
        count = len(self.x)
        best = None
        near += self.ahead
        for i in range(int((near - reach) // self.step), int((near + reach) // self.step) + 1):
            ax, ay = self.x[i % count], self.y[i % count]
            dx, dy = self.x[(i + 1) % count] - ax, self.y[(i + 1) % count] - ay
            square = dx * dx + dy * dy
            part = ((px - ax) * dx + (py - ay) * dy) / square if square else 0.0
            part = min(1.0, max(0.0, part))
            off = hypot(px - ax - part * dx, py - ay - part * dy)
            place = (i + part) * self.step
            cost = off * off + (ALONG_WEIGHT * (place - near)) ** 2
            if best is None or cost < best[0]:
                best = (cost, place, off)
        if best is None or best[2] > MAX_OFFLINE:
            return None
        return best[1] - self.ahead, best[2]


def load_line(path):
    """The line of a circuit file, see ``data/circuits`` in the documentation."""
    data = json.loads(path.read_text(encoding="utf-8"))
    return Line(data["x"], data["y"], data["length"])


def clean_locations(rows):
    """``(t, x, y)`` rows without the zeros and repeats sent when the position is unknown."""
    good = []
    for t, x, y in sorted(rows):
        if x == 0 and y == 0:
            continue
        if good and (t - good[-1][0] < 0.01 or (x, y) == good[-1][1:]):
            continue
        good.append((t, x, y))
    return good


def interpolate(xs, ys, x):
    """Linear interpolation, flat beyond both ends."""
    i = bisect_right(xs, x)
    if i == 0:
        return ys[0]
    if i == len(xs):
        return ys[-1]
    x0, x1 = xs[i - 1], xs[i]
    return ys[i - 1] + (ys[i] - ys[i - 1]) * (x - x0) / (x1 - x0)


def _curve(points, per_piece=8):
    """A smooth curve through ``(t, x, y)`` points (Catmull-Rom).

    It is shaped by the distances between the points, not by their times: the times of
    single locations are a little off and would bend the curve.
    """
    u = _running_length([p[1] for p in points], [p[2] for p in points])
    curve = []
    for i in range(len(points) - 1):
        t1, x1, y1 = points[i]
        t2, x2, y2 = points[i + 1]
        before, after = max(i - 1, 0), min(i + 2, len(points) - 1)
        _, x0, y0 = points[before]
        _, x3, y3 = points[after]
        span = u[i + 1] - u[i]
        in1, in2 = span / (u[i + 1] - u[before]), span / (u[after] - u[i])
        mx1, my1 = (x2 - x0) * in1, (y2 - y0) * in1
        mx2, my2 = (x3 - x1) * in2, (y3 - y1) * in2
        for k in range(per_piece):
            w = k / per_piece
            a, b = (1 + 2 * w) * (1 - w) ** 2, w * (1 - w) ** 2
            c, d = w * w * (3 - 2 * w), w * w * (w - 1)
            curve.append((t1 + w * (t2 - t1), a * x1 + b * mx1 + c * x2 + d * mx2, a * y1 + b * my1 + c * y2 + d * my2))
    curve.append(points[-1])
    return curve

def _running_length(xs, ys):
    total = [0.0]
    for i in range(1, len(xs)):
        total.append(total[-1] + hypot(xs[i] - xs[i - 1], ys[i] - ys[i - 1]))
    return total


def reference_line(rows, lap_time):
    """Build the closed line from one lap's locations, or ``None`` if it does not close."""
    points = clean_locations(rows)
    if len(points) < MIN_LOCATIONS or points[0][0] > 0 or points[-1][0] < lap_time:
        return None
    curve = _curve(points)
    times = [p[0] for p in curve]
    xs, ys = [p[1] for p in curve], [p[2] for p in curve]
    inside = [i for i, t in enumerate(times) if 0 < t < lap_time]
    x = [interpolate(times, xs, 0.0)] + [xs[i] for i in inside] + [interpolate(times, xs, lap_time)]
    y = [interpolate(times, ys, 0.0)] + [ys[i] for i in inside] + [interpolate(times, ys, lap_time)]

    # The car finishes a few metres beside and beyond the place where it started. Share
    # that difference between the first and the last stretch, so that the loop closes.
    gap_x, gap_y = x[-1] - x[0], y[-1] - y[0]
    if hypot(gap_x, gap_y) > MAX_CLOSING_GAP:
        return None
    along = _running_length(x, y)
    blend = 200.0
    for i, d in enumerate(along):
        share = max(0.0, 1 - d / blend) / 2 - max(0.0, 1 - (along[-1] - d) / blend) / 2
        x[i] += gap_x * share
        y[i] += gap_y * share

    along = _running_length(x, y)
    length = along[-1]
    count = min(MAX_POINTS, max(MIN_POINTS, round(length / POINT_SPACING)))
    places = [length * i / count for i in range(count)]
    return Line(
        [round(interpolate(along, x, p), 1) for p in places],
        [round(interpolate(along, y, p), 1) for p in places],
        round(length),
    )


def jumps_back(rows):
    """Does the car seem to drive backwards somewhere? Then a location came out of order."""
    points = clean_locations(rows)
    steps = [(b[1] - a[1], b[2] - a[2]) for a, b in zip(points, points[1:])]
    steps = [s for s in steps if hypot(*s) > 1]
    return any(a[0] * b[0] + a[1] * b[1] < 0 for a, b in zip(steps, steps[1:]))

def _smooth(times, values, width):
    """Triangular moving average on uneven times."""
    result = []
    for t in times:
        total = weight = 0.0
        for i in range(bisect_left(times, t - width), bisect_right(times, t + width)):
            w = 1 - abs(times[i] - t) / width
            total += w * values[i]
            weight += w
        result.append(total / weight if weight else interpolate(times, values, t))
    return result


def distance(times, speeds):
    """Metres driven since the first sample; ``speeds`` in km/h."""
    total = [0.0]
    for i in range(1, len(times)):
        total.append(total[-1] + (speeds[i] + speeds[i - 1]) / 7.2 * (times[i] - times[i - 1]))
    return total


def clock_shift(times, speeds, rows, line, lap_time):
    """Seconds to add to the telemetry clock so that the lap starts on the line.

    ``times`` and ``rows`` should reach a little outside the lap on both sides.
    """
    ends = []
    for moment, place in ((0.0, 0.0), (lap_time, line.length)):
        early = []
        for t, x, y in clean_locations(rows):
            speed = interpolate(times, speeds, t) / 3.6
            if abs(t - moment) > CLOCK_WINDOW or speed < 10:
                continue
            hit = line.project(x, y, place + speed * (t - moment), CLOCK_SEARCH)
            if hit:
                early.append((hit[0] - place) / speed - (t - moment))
        if len(early) >= 3:
            ends.append(median(early))
    if not ends:
        return 0.0
    agreed = len(ends) == 2 and abs(ends[0] - ends[1]) <= SAME_SHIFT
    # Sometimes the locations jump by 40 m while the car crosses the line (Montreal 2026).
    # That spoils one end only, and the other one is the one closer to zero.
    shift = sum(ends) / 2 if agreed else min(ends, key=abs)
    return shift if abs(shift) <= (MAX_SHIFT if agreed else USUAL_SHIFT) else 0.0


def project_lap(times, speeds, rows, line):
    """``(t, integrated distance, position on the line, distance from it)`` per location.

    ``times`` starts at 0 (the start of the lap) and ends at the lap time.
    """
    driven = distance(times, speeds)
    lap_time = times[-1]
    found = []
    shift, last = 0.0, 0.0
    for t, x, y in clean_locations(rows):
        if not 0 <= t <= lap_time:
            continue
        here = interpolate(times, driven, t)
        hit = line.project(x, y, here + shift, SEARCH + SEARCH_GROWTH * (here - last))
        if hit is None:
            continue
        found.append((t, here, *hit))
        shift, last = hit[0] - here, here
    return found


def pin(times, places, marks):
    """Move a lap so that it is at given places at given moments.

    ``marks`` are ``(time, place)`` pairs. What is missing at a mark is spread evenly over
    all the time up to the next one, so no single stretch is squeezed or pulled apart.
    """
    at = [t for t, _ in marks]
    moves = [place - interpolate(times, places, t) for t, place in marks]
    return [p + interpolate(at, moves, t) for t, p in zip(times, places)]


def _without_glitches(found, holes):
    """Leave out short stretches in which the locations jump away and back.

    A few cars read 40 m behind for 2 or 3 s and then right again. The speed knows nothing
    of it, so the jump cannot be real. Close to ``holes`` (moments with made-up speed) it is
    the speed that is wrong, and the locations stay.
    """
    at, moves = [f[0] for f in found], [f[2] - f[1] for f in found]
    kept = []
    for f, move in zip(found, moves):
        if any(abs(hole - f[0]) <= GLITCH_WINDOW for hole in holes):
            kept.append(f)
            continue
        near = moves[bisect_left(at, f[0] - GLITCH_WINDOW) : bisect_right(at, f[0] + GLITCH_WINDOW)]
        if abs(move - median(near)) <= GLITCH:
            kept.append(f)
    return kept


def place_lap(times, speeds, rows, line, holes=()):
    """Position on the line, in metres, for every sample. 0 at the start, length at the end.

    ``holes`` are the moments whose speed is made up. Returns ``None`` when there are too few
    usable locations.
    """
    found = _without_glitches(project_lap(times, speeds, rows, line), holes)
    if len(found) < MIN_LOCATIONS:
        return None
    driven = distance(times, speeds)
    at = [f[0] for f in found]
    correction = _smooth(at, [f[2] - f[1] for f in found], SMOOTH)
    places = [d + interpolate(at, correction, t) for t, d in zip(times, driven)]
    return pin(times, places, [(0.0, 0.0), (times[-1], line.length)])


def corners(times, speeds, places):
    """``(place, speed)`` of the slow corners: the lowest speed within 2 s on both sides."""
    found = []
    for i, t in enumerate(times):
        if speeds[i] >= CORNER_SPEED or not 2 < t < times[-1] - 2:
            continue
        around = speeds[bisect_left(times, t - 2) : bisect_right(times, t + 2)]
        if speeds[i] > min(around) or (found and places[i] - found[-1][0] < CORNER_REACH):
            continue
        # The lowest whole number often lasts for a few samples; take their middle.
        same = [p for p, v in zip(places[i : i + 6], speeds[i : i + 6]) if v <= speeds[i] + 1]
        found.append((sum(same) / len(same), speeds[i]))
    return found


def map_offset(laps, base):
    """How far ahead the locations of one year read, compared with another year.

    ``laps`` and ``base`` hold the ``corners`` of every lap. The feed's own map of a circuit
    can change: in Shanghai every corner of 2025 came 15 to 30 m later than in 2026, with
    different cars. At the finish line that looks like a wrong clock. In the corners it does
    not: speed and location share one clock, so an error of that clock moves no corner.
    """
    offsets = []
    for place, _ in base[0] if base else []:
        here, there = _same_corner(base, place), _same_corner(laps, place)
        if len(here) * 2 > len(base) and len(there) * 2 > len(laps):
            offsets.append(median(there) - median(here))
    if len(offsets) < 3:
        return 0.0
    middle = median(offsets)
    agree = sum(o * middle > 0 for o in offsets) >= 0.8 * len(offsets)
    return middle if agree and abs(middle) >= MIN_MAP_OFFSET else 0.0

def _same_corner(laps, place):
    near = [min((c[0] for c in lap), key=lambda p: abs(p - place), default=1e9) for lap in laps]
    return [p for p in near if abs(p - place) < CORNER_REACH]

def strictly_growing(values, last):
    """Whole numbers from 0 to ``last`` in which every step is at least 1."""
    whole = [round(v) for v in values]
    whole[0], whole[-1] = 0, last
    for i in range(1, len(whole)):
        whole[i] = max(whole[i], whole[i - 1] + 1)
    whole[-1] = last
    for i in range(len(whole) - 2, -1, -1):
        whole[i] = min(whole[i], whole[i + 1] - 1)
    return whole
