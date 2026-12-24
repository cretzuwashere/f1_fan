"""The whole way from raw answers to files, on a made-up circuit."""

import csv
import json
from datetime import datetime, timedelta, timezone

import pytest

import synth
from f1fan import align, build
from f1fan.__main__ import main
from f1fan.openf1 import Client

CIRCUIT = synth.Circuit()
YEARS = {
    2025: datetime(2025, 3, 15, 5, 30, tzinfo=timezone.utc),
    2026: datetime(2026, 3, 7, 5, 30, tzinfo=timezone.utc),
}
KEYS = {2025: 9689, 2026: 11230}
SECTORS = (0.3, 0.65)


def session(year):
    return {
        "session_key": KEYS[year],
        "year": year,
        "date_start": YEARS[year].isoformat(),
        "date_end": (YEARS[year] + timedelta(hours=1)).isoformat(),
        "gmt_offset": "11:00:00",
        "circuit_key": 10,
        "circuit_short_name": "Melbourne",
        "country_name": "Australia",
        "is_cancelled": False,
    }


def fill(cache, year, drivers=4, skip=(), dropout=(), wild=(), flags=(), pace=1.0):
    """A session in the cache: driver 1 on pole, a deleted faster lap, telemetry for most."""
    key = KEYS[year]
    results, laps, people, stints = [], [], [], []
    for d in range(1, drivers + 1):
        drive = synth.Drive(CIRCUIT, lambda share, d=d: (pace - 0.01 * d) * synth.wavy(share))
        start = YEARS[year] + timedelta(minutes=10 * d)
        time = drive.lap_time
        first, second = (drive.time_at(share * CIRCUIT.length) for share in SECTORS)
        if d in wild:
            first -= 3
        row = {
            "driver_number": d,
            "lap_number": 7,
            "lap_duration": time,
            "date_start": start.isoformat(),
            "duration_sector_1": round(first, 3),
            "duration_sector_2": round(second - first, 3),
            "duration_sector_3": round(time - second, 3),
        }
        laps += [row, {**row, "lap_number": 9, "lap_duration": time - 1}]
        results.append({"driver_number": d, "position": d, "duration": [time + 1, time + 0.5, time]})
        people.append(
            {
                "driver_number": d,
                "name_acronym": f"D{d:02}",
                "full_name": f"Ana{d} POPESCU",
                "first_name": f"Ana{d}",
                "last_name": "Popescu",
                "team_name": "Team",
                "team_colour": "27f4d2",
            }
        )
        stints.append(
            {"driver_number": d, "lap_start": 6, "lap_end": 9, "compound": "SOFT", "tyre_age_at_start": 1}
        )
        if d in skip:
            continue
        car = synth.car_rows(drive, start=start)
        if d in dropout:
            car = synth.lose(car, 20, 50, start)
        synth.store(cache, f"{key}/car_data-{d}-7", car)
        synth.store(cache, f"{key}/location-{d}-7", synth.location_rows(drive, start))
    weather = [{"date": YEARS[year].isoformat(), "air_temperature": 22.1, "track_temperature": 34.0, "rainfall": 0}]
    tables = {"session_result": results, "laps": laps, "drivers": people, "stints": stints}
    tables |= {"weather": weather, "race_control": list(flags)}
    for name, rows in tables.items():
        synth.store(cache, f"{key}/{name}", rows)


def run(cache, out, years=(2025, 2026)):
    build.build(Client(cache, offline=True), years, out, log=lambda text: None)


def files(folder):
    return {p.relative_to(folder).as_posix(): p.read_bytes() for p in folder.rglob("*") if p.is_file()}


@pytest.fixture(scope="module")
def built(tmp_path_factory):
    folder = tmp_path_factory.mktemp("build")
    cache = folder / "cache"
    for year in YEARS:
        synth.store(cache, f"sessions/{year}-qualifying", [session(year)])
    fill(cache, 2025, pace=1.02)
    fill(cache, 2026, drivers=5, skip=(4,), dropout=(3,))
    run(cache, folder / "data")
    return folder


def read(folder, name):
    return json.loads((folder / "data" / name).read_text(encoding="utf-8"))


def test_index_lists_everything_newest_first(built):
    index = read(built, "index.json")
    assert index["schema"] == 1 and "CC BY-NC-SA" in index["source"]
    assert index["circuits"] == {"10": {"name": "Melbourne", "country": "Australia", "file": "data/circuits/10.json"}}
    assert [s["id"] for s in index["sessions"]] == ["2026-10-Q", "2025-10-Q"]
    assert index["sessions"][0] | {"pole": None} == {
        "id": "2026-10-Q",
        "year": 2026,
        "circuit": 10,
        "date": "2026-03-07",
        "openf1": 11230,
        "file": "data/sessions/2026-10-Q.json",
        "laps": 4,
        "pole": None,
    }
    assert index["sessions"][0]["pole"]["code"] == "D01"


def test_a_lap_without_telemetry_is_skipped_and_the_others_stay(built):
    assert [lap["pos"] for lap in read(built, "sessions/2026-10-Q.json")["laps"]] == [1, 2, 3, 5]


def test_laps_follow_the_contract(built):
    data = read(built, "sessions/2026-10-Q.json")
    assert data["weather"] == {"air": 22.1, "track": 34.0, "rain": False}
    for lap in data["laps"]:
        arrays = [lap[name] for name in ("t", "s", "v", "th", "br", "g", "ok")]
        assert len({len(a) for a in arrays}) == 1
        assert all(type(x) is int for a in arrays for x in a)
        assert lap["t"][0] == 0 and lap["t"][-1] == round(lap["time"] * 100)
        assert lap["s"][0] == 0 and lap["s"][-1] == 10000
        for name in ("t", "s"):
            assert all(b > a for a, b in zip(lap[name], lap[name][1:]))
        assert set(lap["br"]) <= {0, 1} and max(lap["th"]) <= 100
    first = data["laps"][0]
    assert (first["name"], first["color"], first["phase"]) == ("Ana1 Popescu", "#27F4D2", "Q3")
    assert (first["lap"], first["compound"], first["tyreAge"], first["yellow"]) == (7, "SOFT", 2, False)


def test_places_match_the_truth(built):
    """In this world the place alone decides the speed, so a wrong place shows as a wrong speed."""
    assert read(built, "circuits/10.json")["length"] == pytest.approx(CIRCUIT.length, rel=0.002)
    for year, pace in ((2025, 1.02), (2026, 1.0)):
        for lap in read(built, f"sessions/{year}-10-Q.json")["laps"]:
            share = pace - 0.01 * lap["driver"]
            wrong = [
                abs(v - share * synth.wavy(s / 10000)) for s, v, ok in zip(lap["s"], lap["v"], lap["ok"]) if ok
            ]
            # On the steepest part 1 km/h is 2.6 m of track.
            assert max(wrong) < 3

def test_a_dropout_is_marked_and_filled(built):
    lap = next(x for x in read(built, "sessions/2026-10-Q.json")["laps"] if x["pos"] == 3)
    assert lap["lost"] == pytest.approx(30 / lap["time"], abs=0.02)
    hole = [i for i, ok in enumerate(lap["ok"]) if not ok]
    assert hole == list(range(hole[0], hole[-1] + 1))
    low, high = sorted((lap["v"][hole[0] - 1], lap["v"][hole[-1] + 1]))
    assert all(low <= lap["v"][i] <= high for i in hole)
    assert max(lap["th"]) == 100


def test_table_and_csv_say_the_same(built):
    rows = read(built, "keypoints.json")["sessions"]
    assert [r["id"] for r in rows] == ["2026-10-Q", "2025-10-Q"]
    assert rows[0]["sample"] == 3 and rows[0]["previous"]["id"] == "2025-10-Q"
    with open(built / "data" / "keypoints.csv", encoding="utf-8", newline="") as f:
        table = list(csv.DictReader(f))
    assert [r["id"] for r in table] == ["2026-10-Q", "2025-10-Q"]
    assert float(table[0]["pole_time"]) == rows[0]["pole"]["time"]
    assert float(table[0]["previous_poleDelta"]) == rows[0]["previous"]["poleDelta"]
    assert table[1]["previous_id"] == ""


def test_building_again_gives_the_same_bytes(built, tmp_path):
    first = files(built / "data")
    run(built / "cache", built / "data")
    assert files(built / "data") == first
    run(built / "cache", tmp_path / "fresh")
    assert files(tmp_path / "fresh") == first
    assert all(b"\r" not in content for content in first.values())


def test_an_existing_line_is_kept(built, tmp_path):
    out = tmp_path / "data"
    line = read(built, "circuits/10.json") | {"name": "Written before"}
    (out / "circuits").mkdir(parents=True)
    before = json.dumps(line).encode()
    (out / "circuits" / "10.json").write_bytes(before)
    run(built / "cache", out, years=[2026])
    assert (out / "circuits" / "10.json").read_bytes() == before
    assert (out / "sessions" / "2026-10-Q.json").exists()


def test_nothing_downloaded_yet_gives_empty_files(tmp_path):
    run(tmp_path / "cache", tmp_path / "data")
    assert json.loads((tmp_path / "data" / "index.json").read_text())["sessions"] == []


def test_a_session_with_tables_only_is_left_out(tmp_path):
    synth.store(tmp_path / "cache", "sessions/2026-qualifying", [session(2026)])
    fill(tmp_path / "cache", 2026, drivers=2, skip=(1, 2))
    run(tmp_path / "cache", tmp_path / "data", [2026])
    assert json.loads((tmp_path / "data" / "index.json").read_text())["sessions"] == []


def test_command_line_builds_offline(built, tmp_path):
    assert main(["--cache", str(built / "cache"), "build", "--years", "2026", "--out", str(tmp_path / "d")]) == 0
    assert (tmp_path / "d" / "sessions" / "2026-10-Q.json").exists()


def test_all_years_since_2023_by_default(built, tmp_path):
    assert main(["--cache", str(built / "cache"), "build", "--out", str(tmp_path / "d")]) == 0
    assert files(tmp_path / "d") == files(built / "data")


def flag(minute, name, scope="Sector", sector=3):
    when = YEARS[2026] + timedelta(minutes=minute)
    return {"date": when.isoformat(), "flag": name, "scope": scope, "sector": sector}


def test_yellow_periods():
    rows = [
        flag(1, "YELLOW"),
        flag(2, "DOUBLE YELLOW", sector=4),
        flag(3, "CLEAR"),
        flag(4, "CLEAR", sector=4),
        flag(5, "BLUE", scope="Driver", sector=None),
        flag(6, "RED", scope="Track", sector=None),
        flag(7, "GREEN", scope="Track", sector=None),
        flag(8, "YELLOW"),
    ]
    at = lambda minute: YEARS[2026] + timedelta(minutes=minute)
    periods = build.flag_periods(rows)
    assert periods == [(at(1), at(4)), (at(6), at(7)), (at(8), None)]
    assert build.saw_yellow(periods, at(0), at(1.5))
    assert build.saw_yellow(periods, at(3.2), at(3.4))
    assert not build.saw_yellow(periods, at(4.5), at(5.5))
    assert build.saw_yellow(periods, at(20), at(21))


def test_a_flag_during_the_lap_reaches_the_file(tmp_path):
    synth.store(tmp_path / "cache", "sessions/2026-qualifying", [session(2026)])
    fill(tmp_path / "cache", 2026, drivers=2, flags=[flag(10.5, "YELLOW"), flag(11, "CLEAR")])
    run(tmp_path / "cache", tmp_path / "data", [2026])
    data = json.loads((tmp_path / "data" / "sessions" / "2026-10-Q.json").read_text())
    assert [lap["yellow"] for lap in data["laps"]] == [True, False]


def test_phase_and_date_and_tyre():
    assert build.phase({"duration": [80.0, 79.0, None]}) == "Q2"
    assert build.phase({"duration": [80.0, None, None]}) == "Q1"
    assert build.phase({"duration": [None, None, None]}) is None
    vegas = {"date_start": "2025-11-22T04:00:00+00:00", "gmt_offset": "-08:00:00"}
    assert build.local_date(vegas) == "2025-11-21"
    assert build.tyre([{"driver_number": 1, "lap_start": 3, "lap_end": 5, "compound": "UNKNOWN"}], 1, 4) == (None, None)


def test_pole_survives_odd_positions():
    raw = {
        "drivers": [],
        "session_result": [
            {"driver_number": 6, "position": "RT", "duration": [None, None, None]},
            {"driver_number": 5, "position": None, "duration": [79.0, None, None]},
            {"driver_number": 2, "position": 2, "duration": [80.0, 79.9]},
            {"driver_number": 1, "position": 1, "duration": [80.0, 79.5]},
        ],
    }
    pole, gap = build.pole_of(raw)
    assert (pole["driver"], pole["time"], gap) == (1, 79.5, 0.4)


def test_a_long_silence_gets_a_marked_sample():
    start = synth.START
    rows = [
        {"date": synth.stamp(0.24 * i), "speed": 200 + i, "throttle": 100, "brake": 0, "n_gear": 7} for i in range(150)
    ]
    del rows[60:70]
    samples = build.car_samples(rows, start)
    marked = [s for s in samples if not s[5]]
    assert len(marked) == 1 and marked[0][0] == pytest.approx(0.24 * 64.5)
    assert marked[0][1] == pytest.approx(264.5)
    del rows[80:82]
    assert sum(not s[5] for s in build.car_samples(rows, start)) == 1


def test_the_reference_lap_is_the_one_without_holes_or_kinks():
    drive = synth.Drive(CIRCUIT, synth.wavy)
    samples = build.car_samples(synth.car_rows(drive), synth.START)

    def lap(change):
        rows = build.location_rows(synth.location_rows(drive), synth.START)
        change(rows)
        return {"locations": rows, "samples": samples, "time": drive.lap_time}

    def hole(rows):
        del rows[100:110]

    def kink(rows):
        rows[200], rows[201] = (rows[200][0], *rows[201][1:]), (rows[201][0], *rows[200][1:])

    good = lap(lambda rows: None)
    line, best = build.choose_line([lap(kink), lap(hole), good]), build.choose_line([good])
    assert line.x == pytest.approx(best.x, abs=0.5) and line.y == pytest.approx(best.y, abs=0.5)
    assert build.choose_line([lap(kink)]) is None


def test_repeated_rows_around_a_loss_are_not_taken_for_telemetry():
    def row(i, speed, throttle=100, brake=0, rpm=None):
        return {
            "date": synth.stamp(0.24 * i),
            "speed": speed,
            "throttle": throttle,
            "brake": brake,
            "n_gear": 7,
            "rpm": rpm or 10000 + i,
        }

    rows = [row(i, 300) for i in range(120)]
    rows += [row(120, 310, rpm=9000), row(121, 310, rpm=9000), row(122, 310, rpm=9000)]  # live, then two repeats
    rows += [row(123, 310, 104, 104, rpm=9000), row(124, 310, 104, 104, rpm=9000)]
    rows += [row(125, 310, 0), row(126, 200, 0), row(127, 190, 0)]  # the first still has the old speed
    samples = build.car_samples(rows, synth.START)
    assert [(s[1], s[5]) for s in samples[-7:] if s[5]] == [(300, 1), (310, 1), (200, 1), (190, 1)]
    assert [s[5] for s in samples[-7:]] == [1, 1, 0, 0, 0, 1, 1]


def at(lap, seconds):
    return align.interpolate(lap["t"], lap["s"], seconds * 100)


def when(lap, place):
    return align.interpolate(lap["s"], lap["t"], place) / 100


@pytest.fixture(scope="module")
def pinned(tmp_path_factory):
    """Seven cars; the official first sector of number 7 is 3 s wrong."""
    folder = tmp_path_factory.mktemp("pinned")
    synth.store(folder / "cache", "sessions/2026-qualifying", [session(2026)])
    fill(folder / "cache", 2026, drivers=7, wild=(7,))
    run(folder / "cache", folder / "data", [2026])
    return read(folder, "sessions/2026-10-Q.json")


def test_gaps_at_the_sector_lines_are_the_official_ones(pinned):
    lines = pinned["sectorLines"]
    assert lines == pytest.approx([10000 * share for share in SECTORS], abs=8)
    first, *others = pinned["laps"][:6]
    for lap in others:
        for i, line in enumerate(lines):
            official = sum(lap["sectors"][: i + 1]) - sum(first["sectors"][: i + 1])
            assert when(lap, line) - when(first, line) == pytest.approx(official, abs=0.02)


def test_a_wild_sector_time_does_not_bend_the_lap(pinned):
    lap = pinned["laps"][6]
    share = 1.0 - 0.07
    assert max(abs(v - share * synth.wavy(s / 10000)) for s, v in zip(lap["s"], lap["v"])) < 3
    assert abs(at(lap, lap["sectors"][0]) - pinned["sectorLines"][0]) > 100


def test_too_few_laps_give_no_sector_lines(built):
    assert read(built, "sessions/2026-10-Q.json")["sectorLines"] is None


def test_sector_times_that_make_no_sense_are_ignored():
    def moments(first, second):
        return build.sector_moments({"time": 80.0, "row": {"duration_sector_1": first, "duration_sector_2": second}})

    assert moments(25.0, 30.0) == (25.0, 55.0)
    assert moments(None, 30.0) is None and moments(25.0, None) is None and moments(50.0, 40.0) is None


def test_a_shifted_map_is_corrected_and_its_offset_written(tmp_path):
    """The feed draws the whole track of 2025 some 20 m further on (Shanghai)."""

    class Ahead:
        length = CIRCUIT.length
        at = staticmethod(lambda distance: CIRCUIT.at(distance + 20))

    cache, out = tmp_path / "cache", tmp_path / "data"
    for year in YEARS:
        synth.store(cache, f"sessions/{year}-qualifying", [session(year)])
        fill(cache, year)
    for d in range(1, 5):
        drive = synth.Drive(CIRCUIT, lambda share, d=d: (1 - 0.01 * d) * synth.wavy(share))
        drive.circuit = Ahead
        start = YEARS[2025] + timedelta(minutes=10 * d)
        synth.store(cache, f"{KEYS[2025]}/location-{d}-7", synth.location_rows(drive, start))
    run(cache, out)
    old, new = (json.loads((out / f"sessions/{year}-10-Q.json").read_text()) for year in (2025, 2026))
    assert old["mapOffset"] == pytest.approx(20, abs=3) and "mapOffset" not in new
    place = lambda data: at(data["laps"][0], 40)
    assert place(old) == pytest.approx(place(new), abs=15)
