"""Laps found from the moments a car crossed the finish line."""

import json
from datetime import datetime, timedelta

import pytest

import synth
from f1fan import align, derive, fetch
from test_build import CIRCUIT, KEYS, YEARS, fill, run, session
from test_fetch import FakeClient

LINE = align.reference_line(
    [(t, x, y) for t, x, y in ((i * 0.3 - 1.5, *CIRCUIT.at(60 * (i * 0.3 - 1.5))) for i in range(400))],
    CIRCUIT.length / 60,
)


def pass_by(driver, moment, speed=80.0, braking=0.0, start=synth.START):
    """Locations while a car goes over the line; it lifts once it is across."""
    rows = []
    for i in range(16):
        t = -2.1 + 0.27 * i + 0.01 * (driver % 7)
        place = speed * t - (braking * t * t / 2 if t > 0 else 0)
        x, y = CIRCUIT.at(place)
        rows.append({"driver_number": driver, "date": synth.stamp(moment + t, start), "x": round(10 * x), "y": round(10 * y)})
    return rows


def status(moment, message, start=synth.START):
    return {"date": synth.stamp(moment, start), "category": "SessionStatus", "message": message}


def seconds(moments):
    return [(m - synth.START).total_seconds() for m in moments]


def test_crossings_are_exact_even_when_the_driver_lifts():
    rows = pass_by(1, 100.0) + pass_by(1, 190.0, braking=18.0) + pass_by(2, 105.5)
    rows += [{"driver_number": 3, "date": synth.stamp(0), "x": 0, "y": 0}]
    found = derive.crossings(rows, LINE)
    assert seconds(found[1]) == pytest.approx([100.0, 190.0], abs=0.04)
    assert seconds(found[2]) == pytest.approx([105.5], abs=0.04) and 3 not in found


def test_a_car_in_the_pit_lane_does_not_cross():
    assert derive.crossings(pass_by(1, 50.0, speed=20.0), LINE)[1] == []


def test_the_box_holds_the_stretch_around_the_line():
    limits = dict(part.replace(">=", "0 ").replace("<=", "1 ").split(" ") for part in derive.line_box(LINE).split("&")[:1])
    assert limits
    box = [float(part.split("=")[1]) / 10 for part in derive.line_box(LINE).split("&")]
    for place in (-150, -60, 0, 80, 150):
        x, y = CIRCUIT.at(place)
        assert box[0] < x < box[1] and box[2] < y < box[3]


def moments(*values):
    return [synth.START + timedelta(seconds=v) for v in values]


RACE_CONTROL = [status(1000, "SESSION FINISHED"), status(2000, "SESSION FINISHED"), status(500, "SESSION ABORTED")]
PITS = [
    {"driver_number": 1, "date": synth.stamp(20), "lap_number": 1},
    {"driver_number": 1, "date": synth.stamp(1100), "lap_number": 8},
]


def match(passed, duration, pits=PITS):
    raw = {"race_control": RACE_CONTROL, "session_result": [{"driver_number": 1, "position": 1, "duration": duration}]}
    return derive.match_laps(raw, {1: moments(*passed)}, pits)


def test_the_lap_is_the_pair_of_crossings_of_the_right_phase():
    # In the first phase another lap was just as long; the official time is from the second.
    laps = match([100, 180.0, 1200, 1280.04, 1400], [80.0, 80.0])
    assert [(lap["lap_number"], lap["lap_duration"], lap["derived"], lap["error"]) for lap in laps] == [(9, 80.0, True, 0.04)]
    assert datetime.fromisoformat(laps[0]["date_start"]) == synth.START + timedelta(seconds=1200.02)
    assert laps[0]["next"] == pytest.approx(39.96)


def test_what_is_not_clear_is_left_out():
    assert match([1200, 1280.15], [81.0, 80.0]) == []  # too far from the official time
    assert match([1200, 1280.02, 1360.1], [81.0, 80.0]) == []  # two laps that both fit
    assert match([100, 180.0], [80.0]) != [] and match([100, 180.0], [80.0], pits=[]) == []  # which lap is unknown
    assert match([1200, 1280], [81, 80, 79.9]) == []  # no third phase in race control
    assert match([1200], [81.0, 80.0]) == [] and match([1200, 1280], [None, None]) == []


def test_a_real_table_wins():
    raw = {"laps": [{"lap_number": 3}], "session_result": [{"driver_number": 1}]}
    client = FakeClient({})
    assert derive.with_laps(client, 9900, raw, LINE) is raw and client.asked == []


def test_derived_telemetry_has_its_own_name():
    client = FakeClient({})
    lap = {"driver_number": 63, "lap_number": 17, "lap_duration": 80.0, "date_start": synth.stamp(0), "derived": True}
    fetch.telemetry(client, 77, lap)
    assert [name for name, _ in client.asked] == ["77/car_data-63-17-derived", "77/location-63-17-derived"]


def test_a_session_without_a_lap_table_is_built(tmp_path):
    cache, out = tmp_path / "cache", tmp_path / "data"
    for year in YEARS:
        synth.store(cache, f"sessions/{year}-qualifying", [session(year)])
        fill(cache, year)
    run(cache, out)
    before = json.loads((out / "sessions" / "2025-10-Q.json").read_text())["laps"]

    key, rows, pits = KEYS[2025], [], []
    for lap in before:
        start = YEARS[2025] + timedelta(minutes=10 * lap["driver"])
        for moment in (0.0, lap["time"]):
            rows += pass_by(lap["driver"], moment, start=start)
        pits.append({"driver_number": lap["driver"], "date": synth.stamp(-60, start), "lap_number": 6})
        for table in ("car_data", "location"):
            folder = cache / str(key)
            (folder / f"{table}-{lap['driver']}-7.json.gz").rename(folder / f"{table}-{lap['driver']}-7-derived.json.gz")
    ends = [status(m, "SESSION FINISHED", YEARS[2025]) for m in (60, 120, 6000)]
    for name, table in {"laps": [], "line": rows, "pit": pits, "race_control": ends}.items():
        synth.store(cache, f"{key}/{name}", table)
    run(cache, out)
    after = json.loads((out / "sessions" / "2025-10-Q.json").read_text())["laps"]
    assert [lap["driver"] for lap in after] == [lap["driver"] for lap in before]
    for old, new in zip(before, after):
        assert new["derived"] is True and "derived" not in old and new["sectors"] == [None] * 3
        assert (new["lap"], new["time"], new["compound"]) == (old["lap"], old["time"], old["compound"])
        middle = len(old["s"]) // 2
        assert align.interpolate(new["t"], new["s"], old["t"][middle]) == pytest.approx(old["s"][middle], abs=8)
