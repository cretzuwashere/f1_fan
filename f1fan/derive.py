"""Find the official laps of a session for which OpenF1 has no ``laps`` table.

Baku 2025 is the one known case: the results, the flags and the telemetry are there, the
table with the laps is not. The official times say how long each driver's lap took. All
moments at which a car crossed the finish line come from ``location``, asked for a small
box around the line, one question for the whole session. The lap is the pair of neighbouring
crossings that lie as far apart as the official time says.

How sure is that? Measured on 938 official laps of 2025 and 2026 with a known time, the time
between two crossings is wrong by 0.02 s in the middle case, by less than 0.06 s in nine of
ten and by less than 0.2 s in 99 of a hundred. So a lap counts as found only when it is within ``MATCH`` of
the official time and every other lap of the same phase is at least ``MARGIN`` further away.
Anything else is left out.

Sector times are not known and stay empty. A real ``laps`` table always wins.
"""

from __future__ import annotations

from datetime import datetime, timedelta

from . import align

# Seconds between the measured and the official time, and to the next best lap.
MATCH = 0.1
MARGIN = 0.1

# Metres before and after the finish line in which a crossing is measured.
REACH = 150.0
# Metres added around that stretch, for the width of the track.
ROOM = 20.0
# Two locations of one crossing are never further apart than this many seconds.
SAME_CROSSING = 1.6
MIN_POINTS = 6


def line_box(line):
    """The part of a ``location`` question that keeps only the cars near the finish line."""
    around = int(REACH / line.step) + 1
    x = [line.x[i % len(line.x)] for i in range(-around, around + 1)]
    y = [line.y[i % len(line.y)] for i in range(-around, around + 1)]
    low = [round(10 * (min(axis) - ROOM)) for axis in (x, y)]
    high = [round(10 * (max(axis) + ROOM)) for axis in (x, y)]
    return f"x>={low[0]}&x<={high[0]}&y>={low[1]}&y<={high[1]}"


def _at_zero(points):
    """The time at place 0, from a parabola through ``(time, place)`` points (least squares).

    A straight line is not enough: many drivers lift as soon as they have crossed.
    """
    rows = [[1.0, place / 100, (place / 100) ** 2, t] for t, place in points]
    table = [[sum(r[i] * r[j] for r in rows) for j in range(4)] for i in range(3)]
    for i in range(3):
        for k in range(3):
            if k != i:
                part = table[k][i] / table[i][i]
                table[k] = [a - part * b for a, b in zip(table[k], table[i])]
    return table[0][3] / table[0][0]


def crossings(rows, line):
    """``{driver: [datetime, ...]}``: every time a car crossed the finish line on the track.

    Cars that roll through the pit lane are too slow to have both ends of the box within
    a few seconds and are not counted.
    """
    cars = {}
    for row in rows:
        if row.get("x") or row.get("y"):
            cars.setdefault(row["driver_number"], []).append(row)
    found = {}
    for driver, own in cars.items():
        start = datetime.fromisoformat(own[0]["date"])
        points = [((datetime.fromisoformat(r["date"]) - start).total_seconds(), r["x"] / 10, r["y"] / 10) for r in own]
        near = []
        for t, x, y in align.clean_locations(points):
            hit = line.project(x, y, 0.0, REACH)
            if hit:
                near.append((t, hit[0]))
        found[driver] = []
        for i in range(1, len(near)):
            if not (near[i - 1][1] < 0 <= near[i][1] and near[i][0] - near[i - 1][0] <= SAME_CROSSING):
                continue
            middle = near[i][0]
            around = [(t - middle, place) for t, place in near if abs(t - middle) <= SAME_CROSSING]
            if len(around) >= MIN_POINTS and around[-1][1] - around[0][1] >= REACH:
                found[driver].append(start + timedelta(seconds=middle + _at_zero(around)))
    return found


def phase_windows(race_control):
    """``(start, end)`` of Q1, Q2 and Q3. A lap belongs to the phase in which it started."""
    ends = sorted(
        datetime.fromisoformat(r["date"])
        for r in race_control
        if r.get("category") == "SessionStatus" and r.get("message") == "SESSION FINISHED"
    )
    return list(zip([None, *ends], ends))


def _lap_number(driver, start, passed, pits):
    """The lap out of the pits plus the crossings since then, or ``None`` when no exit is known."""
    exits = [
        (datetime.fromisoformat(p["date"]), p["lap_number"])
        for p in pits
        if p["driver_number"] == driver and p.get("date") and p.get("lap_number")
    ]
    before = [e for e in exits if e[0] < start]
    if not before:
        return None
    left, number = max(before)
    return number + sum(left < c <= start for c in passed)


def match_laps(raw, passed, pits):
    """Rows like those of ``laps``, plus ``error`` (measured minus official time) and ``next``.

    ``next`` is how far off the second best lap of the phase was, ``None`` without one.
    """
    from .fetch import official_time

    windows = phase_windows(raw["race_control"])
    laps = []
    for result in raw["session_result"]:
        target, driver = official_time(result), result["driver_number"]
        times = result["duration"] if isinstance(result.get("duration"), list) else [result.get("duration")]
        phase = max((i for i, t in enumerate(times) if t), default=None)
        if not target or phase >= len(windows):
            continue
        begin, end = windows[phase]
        own = passed.get(driver, [])
        tries = sorted(
            (abs((b - a).total_seconds() - target), a, (b - a).total_seconds() - target)
            for a, b in zip(own, own[1:])
            if (begin is None or a > begin) and a < end
        )
        if not tries or tries[0][0] > MATCH or (len(tries) > 1 and tries[1][0] < tries[0][0] + MARGIN):
            continue
        _, start, error = tries[0]
        number = _lap_number(driver, start, own, pits)
        if number is None:
            continue
        laps.append(
            {
                "driver_number": driver,
                "lap_number": number,
                "lap_duration": target,
                # Both ends are a little off. Half of the difference goes to each.
                "date_start": (start + timedelta(seconds=error / 2)).isoformat(),
                "derived": True,
                "error": round(error, 3),
                "next": round(tries[1][0], 3) if len(tries) > 1 else None,
            }
        )
    return laps


def with_laps(client, session_key, raw, line):
    """``raw`` with derived laps when the source has results but no ``laps`` at all."""
    if raw["laps"] or not raw["session_result"] or line is None:
        return raw
    rows = client.get(f"{session_key}/line", f"location?session_key={session_key}&{line_box(line)}")
    pits = client.get(f"{session_key}/pit", f"pit?session_key={session_key}")
    if not rows or not pits:
        return raw
    return {**raw, "laps": match_laps(raw, crossings(rows, line), pits)}