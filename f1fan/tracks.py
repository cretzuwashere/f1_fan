"""Did the track itself change between two years?

All years of a circuit are measured along one line, so a rebuilt corner must not pass
unnoticed. Two signs are looked for in every session: stretches where the cars drove beside
the line, and slow corners that stand at another place than in the newest session.

Sometimes only the drawing moved: in Suzuka the source has all of 2023 and 2024 exactly 9 m
further east and 30 m further south than later years. ``map_shift`` finds that, so that it can
be undone before the laps are placed.
"""

from __future__ import annotations

from math import hypot
from statistics import median

from . import align

# Stretches of 1 % of the lap, about 50 m.
PARTS = 100
# The source snaps cars to one path. In 46 of 47 sessions no stretch is more than 3.2 m beside
# the line, in Shanghai 2026 one is 7.3 m; cars further away than this drove somewhere else.
BESIDE = 10.0
# How far around the place of a sample the line is searched, in metres.
AROUND = 80.0
# A corner is reported from this many metres on, and only when the laps of the two years do
# not overlap: in long corners the slowest point wanders by 70 m between laps of one session
# (Las Vegas T7, Interlagos T7).
MOVED = 25.0
MIN_LAPS = 3
# The drawing moved when the middle location is this many metres from the line, and one shift
# for the whole track brings it this close. Without a move the middle is never over 1 m.
SHIFTED = 5.0
SETTLED = 1.0
SHIFT_POINTS = 60


def _distance(line, x, y, near):
    count = len(line.x)
    best = 1e9
    for i in range(int((near - AROUND) // line.step), int((near + AROUND) // line.step) + 1):
        ax, ay = line.x[i % count], line.y[i % count]
        dx, dy = line.x[(i + 1) % count] - ax, line.y[(i + 1) % count] - ay
        square = dx * dx + dy * dy
        part = min(1.0, max(0.0, ((x - ax) * dx + (y - ay) * dy) / square)) if square else 0.0
        best = min(best, hypot(x - ax - part * dx, y - ay - part * dy))
    return best


def _to_line(line, x, y):
    """The vector from a point to the nearest place of the whole line."""
    count = len(line.x)
    best = (1e9, 0.0, 0.0)
    for i in range(count):
        ax, ay = line.x[i], line.y[i]
        dx, dy = line.x[(i + 1) % count] - ax, line.y[(i + 1) % count] - ay
        square = dx * dx + dy * dy
        part = min(1.0, max(0.0, ((x - ax) * dx + (y - ay) * dy) / square)) if square else 0.0
        to_x, to_y = ax + part * dx - x, ay + part * dy - y
        off = hypot(to_x, to_y)
        if off < best[0]:
            best = (off, to_x, to_y)
    return best


def map_shift(lap, line):
    """``(dx, dy)`` in metres that puts the locations of a session on the line, or ``None``.

    Least squares over the distances across the line, repeated: a point says nothing about how
    far it should move along the track, the points of all corners together do.
    """
    points = [(x, y) for t, x, y in align.clean_locations(lap["locations"]) if 0 < t < lap["time"]]
    points = points[:: max(1, len(points) // SHIFT_POINTS)]
    if not points or median(_to_line(line, x, y)[0] for x, y in points) < SHIFTED:
        return None
    dx = dy = 0.0
    for _ in range(20):
        xx = xy = yy = bx = by = 0.0
        for x, y in points:
            off, to_x, to_y = _to_line(line, x + dx, y + dy)
            if off < 1e-6 or off > AROUND:
                continue
            nx, ny = to_x / off, to_y / off
            xx, xy, yy = xx + nx * nx, xy + nx * ny, yy + ny * ny
            bx, by = bx + off * nx, by + off * ny
        square = xx * yy - xy * xy
        if square < 1e-9:
            break
        step_x, step_y = (bx * yy - by * xy) / square, (by * xx - bx * xy) / square
        dx, dy = dx + step_x, dy + step_y
        if hypot(step_x, step_y) < 0.01:
            break
    if median(_to_line(line, x + dx, y + dy)[0] for x, y in points) > SETTLED:
        return None
    return round(dx, 1), round(dy, 1)


def beside_the_line(laps, line):
    """``[[s0, s1], ...]``: where the laps of a session ran beside the reference line."""
    parts = [[] for _ in range(PARTS)]
    for lap in laps:
        samples, places = lap["placed"]
        times = [s[0] for s in samples]
        raw = lap["samples"]
        shift = align.clock_shift([s[0] for s in raw], [s[1] for s in raw], lap["locations"], line, lap["time"])
        for t, x, y in align.clean_locations(lap["locations"]):
            t += shift
            if 0 < t < lap["time"]:
                place = align.interpolate(times, places, t)
                part = min(PARTS - 1, max(0, int(place / line.length * PARTS)))
                parts[part].append(_distance(line, x, y, place))
    step = 10000 // PARTS
    found = []
    for i, seen in enumerate(parts):
        if len(seen) < 3 or median(seen) <= BESIDE:
            continue
        if found and found[-1][1] == i * step:
            found[-1][1] += step
        else:
            found.append([i * step, (i + 1) * step])
    return found


def moved_corners(turns, base):
    """``(place, metres)`` of the slow corners that are not where the newest session has them.

    ``turns`` and ``base`` hold the ``corners`` of every lap, see ``align``.
    """
    found = []
    for place, _ in base[0] if base else []:
        here, there = align._same_corner(base, place), align._same_corner(turns, place)
        if len(here) * 2 > len(base) and len(there) * 2 > len(turns) and min(len(here), len(there)) >= MIN_LAPS:
            move = median(there) - median(here)
            apart = min(there) > max(here) or max(there) < min(here)
            if apart and abs(move) >= MOVED:
                found.append((median(here), move))
    return found
