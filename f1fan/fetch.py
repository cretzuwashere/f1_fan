"""Download the raw material: each driver's official qualifying lap, with telemetry.

Order matters: first the front of every grid, then the rest of the top ten, then
everybody else. A download stopped halfway is therefore already useful.
"""

from __future__ import annotations

from datetime import datetime, timedelta, timezone

from . import align, derive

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


def _table(client, name, session_key, meeting_key):
    """One table of a session, taken from the answer for its whole weekend when that is there."""
    if meeting_key and not client.has(f"{session_key}/{name}") and client.has(f"weekends/{meeting_key}/{name}"):
        rows = client.get(f"weekends/{meeting_key}/{name}", f"{name}?meeting_key={meeting_key}") or []
        rows = [row for row in rows if row.get("session_key") == session_key]
        if rows:
            return rows
    return client.get(f"{session_key}/{name}", f"{name}?session_key={session_key}", keep_empty=name not in NEVER_EMPTY)


def tables(client, session_key, meeting_key=None):
    return {name: _table(client, name, session_key, meeting_key) or [] for name in TABLES}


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
    # The number of a derived lap is our own count. If the source publishes its table one day,
    # its laps must not meet telemetry that was cached under another numbering.
    own = "-derived" if lap.get("derived") else ""
    window = (
        f"session_key={session_key}&driver_number={driver}"
        f"&date>={begin.strftime(stamp)}&date<={end.strftime(stamp)}"
    )
    return {
        table: client.get(f"{session_key}/{table}-{driver}-{number}{own}", f"{table}?{window}")
        for table in ("car_data", "location")
    }


def circuit_line(circuits, session):
    """The reference line, needed only to derive laps; ``None`` when there is none yet."""
    path = circuits and circuits / f"{session['circuit_key']}.json"
    return align.load_line(path) if path and path.exists() else None


def fetch(client, years, top=99, log=print, circuits=None):
    """``circuits`` is the folder with the reference lines."""
    sessions = [s for year in years for s in qualifying_sessions(client, year)]
    sessions.sort(key=lambda s: s["date_start"], reverse=True)
    log(f"{len(sessions)} qualifying sessions in {', '.join(map(str, years))}")
    picks = {}
    for session in sessions:
        key = session["session_key"]
        raw = tables(client, key, session.get("meeting_key"))
        if not raw["laps"]:
            raw = derive.with_laps(client, key, raw, circuit_line(circuits, session))
        picks[key] = official_laps(raw)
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


# Everything about a weekend except telemetry. One question brings all sessions of the weekend.
WEEKEND_TABLES = (
    "laps", "session_result", "drivers", "stints", "pit", "race_control", "position", "weather",
    "overtakes", "starting_grid", "team_radio", "championship_drivers", "championship_teams",
)  # fmt: skip


def fetch_weekends(client, years, now=None, log=print):
    """Timing, tyres, pit stops, flags and the rest for every session of the given years."""
    now = now or datetime.now(timezone.utc)
    for year in years:
        client.get(f"meetings/{year}", f"meetings?year={year}", fresh=True)
        sessions = client.get(f"sessions/{year}", f"sessions?year={year}", fresh=True) or []
        sessions = [s for s in sessions if not s.get("is_cancelled")]
        ends = {}
        for session in sessions:
            key, end = session["meeting_key"], datetime.fromisoformat(session["date_end"])
            ends[key] = max(end, ends.get(key, end))
        # A weekend that is not over would be kept half empty, so it waits.
        over = [key for key, end in sorted(ends.items(), key=lambda item: item[1], reverse=True) if end < now]
        log(f"{year}: {len(over)} weekends")
        for key in over:
            rows = {
                t: client.get(f"weekends/{key}/{t}", f"{t}?meeting_key={key}", keep_empty=t not in NEVER_EMPTY) or []
                for t in WEEKEND_TABLES
            }
            place = next(s["circuit_short_name"] for s in sessions if s["meeting_key"] == key)
            log(f"weekend {year} {place}: {len(rows['laps'])} laps, {len(rows['pit'])} pit visits")
    log(f"done, {client.requests} requests")
