"""Download the raw material: each driver's official qualifying lap, with telemetry.

Order matters: first the front of every grid, then the rest of the top ten, then
everybody else. A download stopped halfway is therefore already useful.
"""

from __future__ import annotations

from datetime import datetime, timedelta, timezone

# Per-session tables that every later step needs.
TABLES = ("session_result", "laps", "drivers", "stints", "weather", "race_control")
# These always have rows once a session is over. The others may rightly be empty.
NEVER_EMPTY = ("session_result", "laps", "drivers")

# Seconds kept before and after the lap, so its two ends can be interpolated.
PADDING = 1.5

TIERS = ((1, 2), (3, 10), (11, 99))


def qualifying_sessions(client, year, now=None):
    """Sessions that took place. The calendar changes during a season, so it is asked for anew."""
    now = now or datetime.now(timezone.utc)
    rows = client.get(f"sessions/{year}-qualifying", f"sessions?year={year}&session_name=Qualifying", fresh=True)
    return [r for r in rows or [] if not r.get("is_cancelled") and datetime.fromisoformat(r["date_end"]) < now]


def tables(client, session_key):
    return {
        t: client.get(f"{session_key}/{t}", f"{t}?session_key={session_key}", keep_empty=t not in NEVER_EMPTY) or []
        for t in TABLES
    }


def official_time(result):
    """The time that set the driver's place: the one from the last phase they reached."""
    duration = result.get("duration")
    times = duration if isinstance(duration, list) else [duration]
    times = [t for t in times if t]
    return times[-1] if times else None


def official_laps(raw):
    """Match each classified driver with the lap that gave the official time.

    The fastest row in ``laps`` is not enough: a deleted lap can be faster.
    """
    chosen = []
    for result in raw["session_result"]:
        target = official_time(result)
        # The position can be missing, or a text such as "RT" for a car that retired.
        if not target or not isinstance(result.get("position"), int):
            continue
        own = [
            lap
            for lap in raw["laps"]
            if lap["driver_number"] == result["driver_number"] and lap.get("lap_duration") and lap.get("date_start")
        ]
        match = min(own, key=lambda lap: abs(lap["lap_duration"] - target), default=None)
        if match and abs(match["lap_duration"] - target) < 0.0015:
            chosen.append((result["position"], match))
    chosen.sort(key=lambda item: item[0])
    return chosen


def telemetry(client, session_key, lap):
    """Raw ``car_data`` and ``location`` rows around one lap."""
    start = datetime.fromisoformat(lap["date_start"])
    begin = start - timedelta(seconds=PADDING)
    end = start + timedelta(seconds=lap["lap_duration"] + PADDING)
    stamp = "%Y-%m-%dT%H:%M:%S.%f"
    driver, number = lap["driver_number"], lap["lap_number"]
    window = (
        f"session_key={session_key}&driver_number={driver}"
        f"&date>={begin.strftime(stamp)}&date<={end.strftime(stamp)}"
    )
    return {
        table: client.get(f"{session_key}/{table}-{driver}-{number}", f"{table}?{window}")
        for table in ("car_data", "location")
    }


def fetch(client, years, top=99, log=print):
    sessions = [s for year in years for s in qualifying_sessions(client, year)]
    sessions.sort(key=lambda s: s["date_start"], reverse=True)
    log(f"{len(sessions)} qualifying sessions in {', '.join(map(str, years))}")
    picks = {}
    for session in sessions:
        key = session["session_key"]
        picks[key] = official_laps(tables(client, key))
        log(f"tables  {session['year']} {session['circuit_short_name']}: {len(picks[key])} official laps")
    for first, last in TIERS:
        if first > top:
            break
        for session in sessions:
            key = session["session_key"]
            wanted = [lap for place, lap in picks[key] if first <= place <= min(last, top)]
            for lap in wanted:
                telemetry(client, key, lap)
            log(f"P{first}-{min(last, top)}  {session['year']} {session['circuit_short_name']}: {len(wanted)} laps")
    log(f"done, {client.requests} requests")
