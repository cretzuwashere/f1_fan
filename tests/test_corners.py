import gzip
import json

import pytest

import synth
from f1fan import align, build, corners, tracks
from f1fan.openf1 import Client
from test_build import CIRCUIT, KEYS, YEARS, built, fill, run, session  # noqa: F401
from test_derive import LINE


def corner(number, place, beside=0.0, letter=None, said=None):
    x, y = CIRCUIT.at(place)
    row = {"number": number, "length": 10 * (place if said is None else said), "trackPosition": {"x": 10 * x, "y": 10 * (y + beside)}}
    return row | ({"letter": letter} if letter else {})


ANSWER = {
    "corners": [corner(2, 900), corner(1, 300), corner(2, 1000, letter="A")],
    "pitLoss": {"normal": "20.71", "sc": "13.43", "vsc": "14.27"},
}


def test_corners_get_a_place_and_are_sorted():
    scale = 10000 / CIRCUIT.length
    fields = corners.extras(ANSWER, LINE)
    assert [(c["n"], c["letter"]) for c in fields["corners"]] == [(1, ""), (2, ""), (2, "A")]
    assert [c["s"] for c in fields["corners"]] == pytest.approx([300 * scale, 900 * scale, 1000 * scale], abs=12)
    assert fields["pitLoss"] == {"normal": 20.71, "sc": 13.43, "vsc": 14.27}


def test_a_corner_off_the_line_is_left_out_and_missing_losses_too():
    assert corners.extras({"corners": [corner(1, 300, beside=300)], "pitLoss": {"normal": None}}, LINE) == {"corners": []}
    assert corners.extras(None, LINE) == {}


def test_the_place_the_source_gives_decides_where_the_track_crosses_itself():
    best = min(
        (abs(CIRCUIT.p[i][0] - CIRCUIT.p[j][0]) + abs(CIRCUIT.p[i][1] - CIRCUIT.p[j][1]), CIRCUIT.d[i], CIRCUIT.d[j])
        for i in range(0, 2000, 4)
        for j in range(i + 400, min(i + 3600, 4000), 4)
    )
    for place in best[1:]:
        found = corners.on_line({"corners": [corner(1, best[1], said=place)]}, LINE)
        assert found[0]["s"] == pytest.approx(place / CIRCUIT.length * 10000, abs=15)


def test_one_question_for_each_circuit():
    asked = []

    class Web(Client):
        def _fetch(self, query):
            asked.append(self.base + query)
            return ANSWER if query.startswith("10/") else []

    import tempfile

    with tempfile.TemporaryDirectory() as folder:
        for _ in range(2):
            corners.fetch_corners(Web(folder, base=corners.BASE), {10: 2026}, log=lambda text: None)
        assert asked == ["https://api.multiviewer.app/api/v1/circuits/10/2026"]
        assert corners.cached(Client(folder, offline=True), 10) == ANSWER
        assert corners.cached(Client(folder, offline=True), 11) is None


def test_build_adds_corners_and_leaves_the_line_alone(built, tmp_path):  # noqa: F811
    out = tmp_path / "data"
    run(built / "cache", out)
    before = json.loads((out / "circuits" / "10.json").read_text())
    laps = (out / "sessions" / "2026-10-Q.json").read_bytes()
    store = built / "cache" / "multiviewer" / "10.json.gz"
    synth.store(built / "cache", "multiviewer/10", ANSWER)
    try:
        run(built / "cache", out)
    finally:
        store.unlink()
    after = json.loads((out / "circuits" / "10.json").read_text())
    assert len(after.pop("corners")) == 3 and after.pop("pitLoss") and after == before
    assert (out / "sessions" / "2026-10-Q.json").read_bytes() == laps
    # Without the answer the fields stay as they are.
    run(built / "cache", out)
    assert "corners" in json.loads((out / "circuits" / "10.json").read_text())


def test_a_rebuilt_stretch_is_found(tmp_path, monkeypatch):
    """In 2025 the cars drove 25 m further out on one part of the track."""
    cache, out = tmp_path / "cache", tmp_path / "data"
    for year in YEARS:
        synth.store(cache, f"sessions/{year}-qualifying", [session(year)])
    fill(cache, 2026)
    true_at = CIRCUIT.at

    def detour(distance):
        share = (distance / CIRCUIT.length) % 1
        x, y = true_at(distance)
        if not 0.4 < share < 0.5:
            return x, y
        (x0, y0), (x1, y1) = true_at(distance - 1), true_at(distance + 1)
        bump = 25 * min(1, (share - 0.4) / 0.01, (0.5 - share) / 0.01)
        return x - (y1 - y0) / 2 * bump, y + (x1 - x0) / 2 * bump

    monkeypatch.setattr(CIRCUIT, "at", detour)
    fill(cache, 2025)
    said = []
    build.build(Client(cache, offline=True), [2025, 2026], out, log=said.append)
    old, new = (json.loads((out / f"sessions/{year}-10-Q.json").read_text()) for year in (2025, 2026))
    assert "trackChanged" not in new
    (s0, s1), = old["trackChanged"]
    assert 3900 <= s0 <= 4200 and 4800 <= s1 <= 5100
    assert any("beside the line" in text for text in said)


def test_a_map_that_moved_as_a_whole_is_put_back(tmp_path):
    """Suzuka: 2023 and 2024 are drawn 9 m and 30 m beside the later years."""
    cache, out = tmp_path / "cache", tmp_path / "data"
    for year in YEARS:
        synth.store(cache, f"sessions/{year}-qualifying", [session(year)])
        fill(cache, year)
    run(cache, out)
    before = json.loads((out / "sessions" / "2025-10-Q.json").read_text())
    for path in (cache / str(KEYS[2025])).glob("location-*"):
        with gzip.open(path, "rt") as f:
            rows = [r | {"x": r["x"] + 90, "y": r["y"] - 300} for r in json.load(f)]
        synth.store(cache, f"{KEYS[2025]}/{path.name[:-8]}", rows)
    run(cache, out)
    after = json.loads((out / "sessions" / "2025-10-Q.json").read_text())
    assert after.pop("mapShift") == pytest.approx([-9.0, 30.0], abs=0.3) and "mapShift" not in before
    assert "trackChanged" not in after
    for old, new in zip(before["laps"], after["laps"]):
        assert new["s"] == pytest.approx(old["s"], abs=4) and new["v"] == old["v"]


def test_an_unknown_location_is_not_moved_with_the_map():
    drive = synth.Drive(CIRCUIT, synth.wavy)
    rows = [(t, x + 9, y - 30) for t, x, y in build.location_rows(synth.location_rows(drive), synth.START)]
    rows[50] = (rows[50][0], 0.0, 0.0)
    samples = build.car_samples(synth.car_rows(drive), synth.START)
    lap = {"samples": samples, "locations": rows, "time": drive.lap_time, "start": synth.START}
    build.place_sessions([[lap]], LINE, lambda text: None)
    assert lap["mapShift"] == pytest.approx((-9, 30), abs=0.3)
    assert len(lap["locations"]) == len(rows) - 1


def test_a_wrong_clock_is_not_a_changed_track():
    drive = synth.Drive(CIRCUIT, synth.wavy)
    late = 1.2
    samples = [[t - late, *rest] for t, *rest in build.car_samples(synth.car_rows(drive), synth.START)]
    rows = [(t - late, x, y) for t, x, y in build.location_rows(synth.location_rows(drive), synth.START)]
    lap = {"samples": samples, "locations": rows, "time": drive.lap_time}
    lap["placed"] = build.place(lap, LINE)
    assert tracks.beside_the_line([lap], LINE) == [] and tracks.map_shift(lap, LINE) is None


def test_a_corner_that_moved_is_reported():
    base = [[(500.0, 90), (1500.0, 100), (3000.0, 80)]] * 4
    turns = [[(504.0, 90), (1540.0, 100), (2998.0, 80)]] * 4
    assert tracks.moved_corners(turns, base) == [(1500.0, 40.0)]
    # One lap of this year was slowest where they all were before: a long corner, not a new one.
    turns[2] = [(504.0, 90), (1499.0, 100), (2998.0, 80)]
    assert tracks.moved_corners(turns, base) == []
    assert tracks.moved_corners(turns[:1], base) == []
    assert tracks.moved_corners([], base) == [] and tracks.moved_corners(turns, []) == []
