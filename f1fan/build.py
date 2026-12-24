"""Turn the raw OpenF1 answers into the files described in ``docs/DATA-FORMAT.md``.

Works offline with whatever has been downloaded: a lap without telemetry is left out, and
so is a session without a single lap. The same cache always gives the same bytes.

Two choices worth knowing:

* ``yellow`` is cautious. Race control names the marshalling sector of a yellow flag, but
  nothing in the data says where that sector lies on the track or whether this driver had
  already passed it. So a lap is marked when any yellow or red flag was out anywhere at
  any moment of the lap. It means "may have met a yellow", never "certainly met one".
* ``date`` is the calendar day at the track, not in UTC (they differ in Las Vegas).
"""

from __future__ import annotations

import csv
import io
import json
from datetime import datetime, timedelta
from pathlib import Path
from statistics import median

from . import align, corners, derive, fetch, keypoints, tracks
from .align import load_line

SCHEMA = 1
SOURCE = "OpenF1 (https://openf1.org), CC BY-NC-SA 4.0"

# Throttle and brake go from 0 to 100; the feed sends 104 when it has lost the car.
PEDAL_MAX = 100
# How many samples after such a loss may still show the old speed.
STALE_SAMPLES = 2

MIN_SAMPLES = 100

# Laps needed to find the sector lines, and the most metres a lap is moved to meet them.
SECTOR_LAPS = 5
MAX_PIN = 25.0


# ---- one lap -----------------------------------------------------------------------------


def seconds_since(start, stamp):
    return (datetime.fromisoformat(stamp) - start).total_seconds()


def _by_time(rows, start):
    """One row for every moment, in order."""
    return sorted({seconds_since(start, row["date"]): row for row in rows}.items())


def car_samples(rows, start):
    """``[t, v, th, br, g, ok]`` for every row, a little before and after the lap included.

    When the feed loses the car it first repeats the last row for up to a second, then
    sends 104 for the pedals, and the first row after that may still carry the old speed.
    Repeated rows say nothing new, so they are dropped and leave a silence. The rest of the
    stretch gets ``ok`` 0 and values filled in from both sides, and so does one extra sample
    in the middle of any silence that is too long to look past.
    """
    raw, last, frozen, stale = [], None, None, 0
    for t, row in _by_time(rows, start):
        v, th, br = row.get("speed"), row.get("throttle"), row.get("brake")
        ok = None not in (v, th, br) and th <= PEDAL_MAX and br <= PEDAL_MAX
        if ok:
            state = (row.get("rpm"), v, th, br, row.get("n_gear"))
            if state == last and row.get("rpm"):
                continue
            last = state
            if stale and v == frozen:
                ok, stale = False, stale - 1
            else:
                stale = 0
        else:
            frozen, stale = v, STALE_SAMPLES
        raw.append([t, v, th, int(bool(br)), row.get("n_gear"), int(ok)])
    if sum(s[5] for s in raw) < MIN_SAMPLES:
        return None

    samples = []
    for sample in raw:
        if samples and sample[0] - samples[-1][0] > keypoints.BRIDGE:
            samples.append([(sample[0] + samples[-1][0]) / 2, 0, 0, 0, 0, 0])
        samples.append(sample)
    _fill(samples)
    return samples

def cut_lap(samples, shift, lap_time):
    """The samples of the lap alone, from exactly 0 to exactly the lap time."""
    samples = [[s[0] + shift, *s[1:]] for s in samples]
    first, last = _sample_at(samples, 0.0), _sample_at(samples, lap_time)
    # Samples closer than 0.02 s to an end would share its time after rounding.
    return [first] + [s for s in samples if 0.02 < s[0] < lap_time - 0.02] + [last]


def _fill(samples):
    """Replace the frozen values of lost samples, in place."""
    good = [i for i, s in enumerate(samples) if s[5]]
    after = 0
    for i, sample in enumerate(samples):
        if sample[5]:
            continue
        while after < len(good) and good[after] < i:
            after += 1
        right = samples[good[after]] if after < len(good) else samples[good[-1]]
        left = samples[good[after - 1]] if after else right
        span = right[0] - left[0]
        part = (sample[0] - left[0]) / span if span else 0.0
        near = left if part < 0.5 else right
        sample[1] = left[1] + (right[1] - left[1]) * part
        sample[2:5] = near[2:5]


def _sample_at(samples, t):
    """A sample at any moment: speed in between, pedals and gear from the nearest one."""
    after = next((s for s in samples if s[0] >= t), None)
    before = next((s for s in reversed(samples) if s[0] <= t), None)
    if after is None or before is None:
        # The download starts and ends 1.5 s outside the lap, so this is a hole in the feed.
        only = after or before
        return [t, *only[1:5], int(only[5] and abs(only[0] - t) <= keypoints.BRIDGE)]
    span = after[0] - before[0]
    part = (t - before[0]) / span if span else 0.0
    near = before if part < 0.5 else after
    return [t, before[1] + (after[1] - before[1]) * part, *near[2:5], int(before[5] and after[5])]


def location_rows(rows, start):
    """``(t, x, y)`` in seconds and metres."""
    return [
        (seconds_since(start, r["date"]), r["x"] / 10, r["y"] / 10)
        for r in rows
        if r.get("x") is not None and r.get("y") is not None
    ]


def _clock_shift(samples, locations, line, lap_time):
    return align.clock_shift([s[0] for s in samples], [s[1] for s in samples], locations, line, lap_time)


def place(lap, line):
    """``(samples, places)`` of the lap alone, or ``None`` when it cannot be placed on the track."""
    shift = _clock_shift(lap["samples"], lap["locations"], line, lap["time"])
    samples = cut_lap(lap["samples"], shift, lap["time"])
    locations = [(t + shift, x, y) for t, x, y in lap["locations"]]
    holes = [s[0] for s in samples if not s[5]]
    places = align.place_lap([s[0] for s in samples], [s[1] for s in samples], locations, line, holes)
    return places and (samples, places)


def telemetry_arrays(samples, places, line):
    """The arrays of the contract."""
    times = [s[0] for s in samples]
    return {
        "t": align.strictly_growing([t * 100 for t in times], round(times[-1] * 100)),
        "s": align.strictly_growing([p / line.length * 10000 for p in places], 10000),
        "v": [round(s[1]) for s in samples],
        "th": [s[2] for s in samples],
        "br": [s[3] for s in samples],
        "g": [s[4] for s in samples],
        "ok": [s[5] for s in samples],
    }


# ---- sector lines ------------------------------------------------------------------------


def sector_moments(lap):
    """The official times at the end of sector 1 and 2, or ``None``."""
    first, second = lap["row"].get("duration_sector_1"), lap["row"].get("duration_sector_2")
    if not first or not second or first + second >= lap["time"]:
        return None
    return first, first + second


def sector_lines(laps, line):
    """Where the two sector lines are this year, on the 0 to 10000 scale, or ``None``.

    Every car is on the same line at its own official sector time, so the middle opinion of
    the clean laps is better than any single lap. Each year has its own: in Las Vegas the
    second line stood 33 m further in 2026, while the corners stayed where they were.
    """
    seen = []
    for lap in laps:
        moments = sector_moments(lap)
        if moments and lap["clean"]:
            times = [s[0] for s in lap["placed"][0]]
            seen.append([align.interpolate(times, lap["placed"][1], t) for t in moments])
    if len(seen) < SECTOR_LAPS:
        return None
    return [round(median(places) / line.length * 10000) for places in zip(*seen)]


def pin_to_sectors(lap, lines, line):
    """Put the lap on the sector lines at its official sector times.

    A lap that is far away from them has a problem that bending would only hide: it stays.
    """
    samples, places = lap["placed"]
    moments = sector_moments(lap)
    if not lines or not moments:
        return places
    times = [s[0] for s in samples]
    marks = [(t, mark / 10000 * line.length) for t, mark in zip(moments, lines)]
    if any(abs(align.interpolate(times, places, t) - goal) > MAX_PIN for t, goal in marks):
        return places
    return align.pin(times, places, [(0.0, 0.0), *marks, (times[-1], line.length)])

# ---- the things around the lap -----------------------------------------------------------


def flag_periods(race_control):
    """``(start, end)`` of every stretch with a yellow or red flag out; ``end`` may be None."""
    out, periods, since = set(), [], None
    for row in sorted(race_control, key=lambda r: r["date"]):
        flag, scope = row.get("flag"), row.get("scope")
        if scope not in ("Sector", "Track") or not flag:
            continue
        when = datetime.fromisoformat(row["date"])
        if "YELLOW" in flag or flag == "RED":
            out.add(row.get("sector") if scope == "Sector" else "track")
        elif flag in ("CLEAR", "GREEN"):
            if scope == "Track":
                out.clear()
            else:
                out.discard(row.get("sector"))
        if out and since is None:
            since = when
        elif not out and since is not None:
            periods.append((since, when))
            since = None
    if since is not None:
        periods.append((since, None))
    return periods


def saw_yellow(periods, start, end):
    return any(a <= end and (b is None or b >= start) for a, b in periods)


def session_weather(rows, laps):
    """Air and track temperature at the pole lap; rain if any fell while the laps were set."""
    if not rows or not laps:
        return {"air": None, "track": None, "rain": None}
    starts = [datetime.fromisoformat(lap["date_start"]) for lap in laps]
    first, last = min(starts), max(starts)
    pole = starts[0]
    near = min(rows, key=lambda r: abs(datetime.fromisoformat(r["date"]) - pole))
    during = [r for r in rows if first <= datetime.fromisoformat(r["date"]) <= last] or [near]
    return {
        "air": near.get("air_temperature"),
        "track": near.get("track_temperature"),
        "rain": any(r.get("rainfall") for r in during),
    }


def tyre(stints, driver, lap_number):
    for stint in stints:
        if stint["driver_number"] != driver or stint.get("lap_start") is None:
            continue
        if stint["lap_start"] <= lap_number <= (stint.get("lap_end") or lap_number):
            compound, age = stint.get("compound"), stint.get("tyre_age_at_start")
            return (
                None if compound in (None, "", "UNKNOWN") else compound,
                None if age is None else age + lap_number - stint["lap_start"],
            )
    return None, None


def driver_name(row):
    """"George RUSSELL" comes with its parts in normal case next to it, nearly always."""
    if row.get("first_name") and row.get("last_name"):
        return f"{row['first_name']} {row['last_name']}"
    return (row.get("full_name") or row.get("name_acronym") or "").title()


def phase(result):
    """The part of qualifying that gave the official time."""
    duration = result.get("duration")
    times = duration if isinstance(duration, list) else [duration]
    set_in = [i for i, t in enumerate(times, 1) if t]
    return f"Q{set_in[-1]}" if set_in else None


def local_date(session):
    start = datetime.fromisoformat(session["date_start"])
    offset = session.get("gmt_offset") or "00:00:00"
    hours, minutes, _ = (int(part) for part in offset.lstrip("+-").split(":"))
    shift = timedelta(hours=hours, minutes=minutes)
    return (start - shift if offset.startswith("-") else start + shift).date().isoformat()


# ---- circuits ----------------------------------------------------------------------------


def choose_line(laps):
    """The reference line from the lap whose locations have the smallest hole.

    Every complete lap runs through the same places, so what separates a good reference
    from a bad one is only how much of the track had to be guessed. Where the line begins
    is the middle opinion of all laps, because the clock of a single one can be off.
    """
    ranked = []
    for order, lap in enumerate(laps):
        times = [0.0] + [r[0] for r in align.clean_locations(lap["locations"])] + [lap["time"]]
        inside = [t for t in times if 0 <= t <= lap["time"]]
        hole = max(b - a for a, b in zip(inside, inside[1:]))
        ranked.append((round(hole, 2), order))
    for _, order in sorted(ranked):
        best = laps[order]
        line = align.reference_line(best["locations"], best["time"])
        if line is None or align.jumps_back(best["locations"]):
            continue
        middle = median(_clock_shift(lap["samples"], lap["locations"], line, lap["time"]) for lap in laps)
        moved = [(t - middle, x, y) for t, x, y in best["locations"]]
        return align.reference_line(moved, best["time"]) or line
    return None


def add_extras(path, fields):
    """Put corners and pit stop losses into a circuit file. The line in it is never touched."""
    if fields:
        write_json(path, json.loads(path.read_text(encoding="utf-8")) | fields)


def place_sessions(sessions, line, log):
    """Place all laps of a circuit (newest session first) and level out changes of the feed's map.

    Returns how far ahead the locations of every session read, in metres. A change of the
    track itself cannot be levelled out, so corners that moved are reported.
    """
    base, offsets = None, []
    for laps in sessions:
        shift = tracks.map_shift(laps[0], line)
        if shift:
            log(f"the map of {laps[0]['start'].year} is moved by {shift[0]:+} and {shift[1]:+} m, corrected")
        for lap in laps:
            if shift:
                # Cleaned first: (0, 0) means "unknown" and must not be moved to a real place.
                known = align.clean_locations(lap["locations"])
                lap["locations"] = [(t, x + shift[0], y + shift[1]) for t, x, y in known]
                lap["mapShift"] = shift
            lap["placed"] = place(lap, line)
        turns = [_corners(lap) for lap in laps if lap["placed"]]
        if base is None:
            base = turns
            offsets.append(0.0)
            continue
        ahead = align.map_offset(turns, base)
        offsets.append(ahead)
        for spot, move in tracks.moved_corners(turns, base):
            if abs(move - ahead) >= tracks.MOVED:
                log(f"{laps[0]['start'].year}: the corner at {spot:.0f} m is {move - ahead:+.0f} m off its newest place")
        if ahead:
            log(f"locations of {laps[0]['start'].year} read {ahead:.0f} m ahead, corrected")
            moved = align.Line(line.x, line.y, line.length, ahead)
            for lap in laps:
                lap["placed"] = place(lap, moved)
    return offsets


def _corners(lap):
    samples, places = lap["placed"]
    return align.corners([s[0] for s in samples], [s[1] for s in samples], places)


# ---- writing -----------------------------------------------------------------------------


def write_text(path, text):
    """Write only what changed, always with the same line endings."""
    data = text.encode("utf-8")
    path.parent.mkdir(parents=True, exist_ok=True)
    if not path.exists() or path.read_bytes() != data:
        path.write_bytes(data)


def write_json(path, value):
    write_text(path, json.dumps(value, ensure_ascii=False, separators=(",", ":")) + "\n")


def keypoints_csv(rows):
    """The same rows, flat: nested names are joined with an underscore."""

    def flat(row, prefix=""):
        cells = {}
        for name, value in row.items():
            if isinstance(value, dict):
                cells.update(flat(value, f"{prefix}{name}_"))
            else:
                cells[prefix + name] = value
        return cells

    table = [flat(row) for row in rows]
    columns = keypoints.CSV_COLUMNS
    out = io.StringIO()
    writer = csv.writer(out, lineterminator="\n")
    writer.writerow(columns)
    for cells in table:
        writer.writerow(["" if cells.get(c) is None else cells[c] for c in columns])
    return out.getvalue()


# ---- everything together -----------------------------------------------------------------


def raw_laps(client, session, raw):
    """The official laps of a session that have telemetry, in finishing order."""
    laps = []
    for position, lap in fetch.official_laps(raw):
        data = fetch.telemetry(client, session["session_key"], lap)
        if not data["car_data"] or not data["location"]:
            continue
        start = datetime.fromisoformat(lap["date_start"])
        samples = car_samples(data["car_data"], start)
        if samples is None:
            continue
        laps.append(
            {
                "position": position,
                "row": lap,
                "start": start,
                "time": lap["lap_duration"],
                "samples": samples,
                "locations": location_rows(data["location"], start),
            }
        )
    return laps


def session_file(session, raw, laps, line, ahead=0.0):
    drivers = {d["driver_number"]: d for d in raw["drivers"]}
    results = {r["driver_number"]: r for r in raw["session_result"]}
    flags = flag_periods(raw["race_control"])
    laps = [lap for lap in laps if lap["placed"]]
    for lap in laps:
        lap["yellow"] = saw_yellow(flags, lap["start"], lap["start"] + timedelta(seconds=lap["time"]))
        lap["lost"] = keypoints.lost_share(telemetry_arrays(*lap["placed"], line))
        lap["clean"] = keypoints.is_clean(lap)
    lines = sector_lines(laps, line)
    entries = []
    for lap in laps:
        arrays = telemetry_arrays(lap["placed"][0], pin_to_sectors(lap, lines, line), line)
        row = lap["row"]
        number = row["driver_number"]
        driver = drivers.get(number, {})
        compound, age = tyre(raw["stints"], number, row["lap_number"])
        colour = driver.get("team_colour")
        entries.append(
            {
                "driver": number,
                "code": driver.get("name_acronym"),
                "name": driver_name(driver) or None,
                "team": driver.get("team_name"),
                "color": f"#{colour.upper()}" if colour else None,
                "pos": lap["position"],
                "phase": phase(results[number]),
                "lap": row["lap_number"],
                "time": lap["time"],
                "sectors": [row.get(f"duration_sector_{i}") for i in (1, 2, 3)],
                **({"derived": True} if row.get("derived") else {}),
                "compound": compound,
                "tyreAge": age,
                "yellow": lap["yellow"],
                "lost": lap["lost"],
                **arrays,
                "key": keypoints.lap_key(arrays),
            }
        )
    official = [lap for _, lap in fetch.official_laps(raw)]
    changed = tracks.beside_the_line(laps, line)
    return {
        "schema": SCHEMA,
        "id": session_id(session),
        "year": session["year"],
        "circuit": session["circuit_key"],
        "date": local_date(session),
        "weather": session_weather(raw["weather"], official),
        "sectorLines": lines,
        **({"mapOffset": round(ahead, 1)} if ahead else {}),
        **({"mapShift": list(laps[0]["mapShift"])} if laps and "mapShift" in laps[0] else {}),
        **({"trackChanged": changed} if changed else {}),
        "laps": entries,
    }


def session_id(session):
    return f"{session['year']}-{session['circuit_key']}-Q"


def pole_of(raw):
    """Pole from the classification, so it is right even when its telemetry is missing."""
    drivers = {d["driver_number"]: d for d in raw["drivers"]}
    # The position is not always a number: excluded drivers have none, a retired one had "RT".
    classified = [r for r in raw["session_result"] if isinstance(r.get("position"), int)]
    classified.sort(key=lambda r: r["position"])
    if not classified or not fetch.official_time(classified[0]):
        return None, None
    first = classified[0]
    time = fetch.official_time(first)
    driver = drivers.get(first["driver_number"], {})
    pole = {
        "driver": first["driver_number"],
        "code": driver.get("name_acronym"),
        "name": driver_name(driver) or None,
        "team": driver.get("team_name"),
        "time": time,
    }
    second = fetch.official_time(classified[1]) if len(classified) > 1 else None
    return pole, None if second is None else round(second - time, 3)


def build(client, years, out, log=print):
    out = Path(out)
    sessions = [s for year in years for s in fetch.qualifying_sessions(client, year)]
    sessions.sort(key=lambda s: s["date_start"], reverse=True)

    circuits, listed, rows = {}, [], []
    for circuit in sorted({s["circuit_key"] for s in sessions}):
        path = out / "circuits" / f"{circuit}.json"
        line = load_line(path) if path.exists() else None
        ready, unlisted = [], []
        for session in (s for s in sessions if s["circuit_key"] == circuit):
            raw = fetch.tables(client, session["session_key"], session.get("meeting_key"))
            laps = raw_laps(client, session, raw)
            if laps:
                ready.append((session, raw, laps))
            elif not raw["laps"]:
                unlisted.append((session, raw))

        if line is None and ready:
            name, country = ready[0][0]["circuit_short_name"], ready[0][0]["country_name"]
            line = choose_line([lap for _, _, laps in ready for lap in laps])
            if line is None:
                log(f"{name}: no lap with a complete set of locations yet, skipped")
                continue
            about = {"key": circuit, "name": name, "country": country, "length": round(line.length)}
            write_json(path, {**about, "x": line.x, "y": line.y})
        # Laps can only be derived once the finish line is known.
        for session, raw in unlisted:
            raw = derive.with_laps(client, session["session_key"], raw, line)
            laps = raw_laps(client, session, raw)
            if laps:
                ready.append((session, raw, laps))
        if not ready:
            continue
        ready.sort(key=lambda item: item[0]["date_start"], reverse=True)
        name, country = ready[0][0]["circuit_short_name"], ready[0][0]["country_name"]
        add_extras(path, corners.extras(corners.cached(client, circuit), line))

        offsets = place_sessions([laps for _, _, laps in ready], line, lambda text: log(f"{name}: {text}"))
        for (session, raw, laps), ahead in zip(ready, offsets):
            data = session_file(session, raw, laps, line, ahead)
            if not data["laps"]:
                continue
            file = f"sessions/{data['id']}.json"
            write_json(out / file, data)
            pole, gap = pole_of(raw)
            circuits[str(circuit)] = {"name": name, "country": country, "file": f"data/circuits/{circuit}.json"}
            entry = {k: data[k] for k in ("id", "year", "circuit", "date")}
            entry |= {"openf1": session["session_key"], "file": f"data/{file}", "laps": len(data["laps"])}
            entry["pole"] = pole and {k: pole[k] for k in ("driver", "code", "time")}
            listed.append((session["date_start"], entry))
            rows.append((session["date_start"], keypoints.session_row(data, name, pole, gap)))
            log(f"{data['id']} {name}: {len(data['laps'])} laps")
            for s0, s1 in data.get("trackChanged", []):
                log(f"{data['id']} {name}: the cars ran beside the line from {s0} to {s1}")

    listed.sort(key=lambda item: item[0], reverse=True)
    rows.sort(key=lambda item: item[0], reverse=True)
    index = [entry for _, entry in listed]
    table = keypoints.with_previous([row for _, row in rows])
    write_json(out / "index.json", {"schema": SCHEMA, "source": SOURCE, "circuits": circuits, "sessions": index})
    write_json(out / "keypoints.json", {"schema": SCHEMA, "sessions": table})
    write_text(out / "keypoints.csv", keypoints_csv(table))
    log(f"{len(index)} sessions, {sum(e['laps'] for e in index)} laps in {out}")
