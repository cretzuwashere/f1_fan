import random
from datetime import datetime

import pytest

import synth
from f1fan import align

CIRCUIT = synth.Circuit()
DRIVE = synth.Drive(CIRCUIT, synth.wavy)


def rows_in_metres(raw):
    return [
        ((datetime.fromisoformat(r["date"]) - synth.START).total_seconds(), r["x"] / 10, r["y"] / 10) for r in raw
    ]


@pytest.fixture(scope="module")
def line():
    return align.reference_line(rows_in_metres(synth.location_rows(DRIVE)), DRIVE.lap_time)


def test_line_is_closed_equally_spaced_and_as_long_as_the_track(line):
    assert align.MIN_POINTS <= len(line.x) <= align.MAX_POINTS
    assert line.length == pytest.approx(CIRCUIT.length, rel=0.002)
    count = len(line.x)
    steps = [
        ((line.x[(i + 1) % count] - line.x[i]) ** 2 + (line.y[(i + 1) % count] - line.y[i]) ** 2) ** 0.5
        for i in range(count)
    ]
    assert max(steps) < 1.05 * line.step and min(steps) > 0.9 * line.step


def test_line_needs_a_lap_that_closes():
    rows = rows_in_metres(synth.location_rows(DRIVE))
    assert align.reference_line(rows, DRIVE.lap_time * 0.8) is None
    assert align.reference_line(rows[:20], DRIVE.lap_time) is None


def crossover():
    """The two places, in metres, where the track passes through the same point."""
    best = None
    for i in range(0, 2000, 4):
        for j in range(i + 400, 4000, 4):
            (x0, y0), (x1, y1) = CIRCUIT.p[i], CIRCUIT.p[j]
            d = abs(x0 - x1) + abs(y0 - y1)
            if j - i < 3600 and (best is None or d < best[0]):
                best = (d, CIRCUIT.d[i], CIRCUIT.d[j])
    assert best[0] < 5
    return best[1], best[2]


def test_projection_at_the_crossover_stays_on_the_expected_leg(line):
    first, second = crossover()
    x, y = CIRCUIT.at(first)
    scale = line.length / CIRCUIT.length
    assert line.project(x, y, first * scale + 25, 60)[0] == pytest.approx(first * scale, abs=4)
    assert line.project(x, y, second * scale - 25, 60)[0] == pytest.approx(second * scale, abs=4)


def test_projection_works_across_the_finish_line(line):
    x, y = CIRCUIT.at(CIRCUIT.length - 20)
    assert line.project(x, y, 5, 60)[0] == pytest.approx(-20, abs=2)
    assert line.project(x, y, line.length - 5, 60)[0] == pytest.approx(line.length - 20, abs=2)


def test_a_point_off_the_track_is_refused(line):
    assert line.project(5000, 5000, 100, 60) is None


def sample_times():
    times, t, i = [0.0], 0.13, 0
    while t < DRIVE.lap_time - 0.05:
        times.append(t)
        t += (0.2, 0.28, 0.24, 1.1, 0.16)[i % 5]
        i += 1
    return times + [DRIVE.lap_time]


def errors(places, times, line):
    scale = line.length / CIRCUIT.length
    return [abs(p - DRIVE.distance(t) * scale) for p, t in zip(places, times)]


def test_places_are_right_although_the_speed_reads_too_high(line):
    times = sample_times()
    speeds = [1.03 * DRIVE.kmh(t) for t in times]  # 3 % would be 130 m after one lap
    places = align.place_lap(times, speeds, rows_in_metres(synth.location_rows(DRIVE, noise=5)), line)
    assert places[0] == 0 and places[-1] == pytest.approx(line.length)
    assert max(errors(places, times, line)) < 6


def test_places_survive_a_long_stretch_of_made_up_speed(line):
    times = sample_times()
    speeds = [180 if 10 < t < 20 else DRIVE.kmh(t) for t in times]
    places = align.place_lap(times, speeds, rows_in_metres(synth.location_rows(DRIVE)), line)
    assert max(errors(places, times, line)) < 15


def test_zeros_and_repeats_in_the_locations_are_ignored(line):
    rows = rows_in_metres(synth.location_rows(DRIVE))
    broken = [(t, 0.0, 0.0) if 50 <= i < 58 else (t, x, y) for i, (t, x, y) in enumerate(rows)]
    broken += [(t + 0.05, x, y) for t, x, y in rows[80:100]]
    times = sample_times()
    places = align.place_lap(times, [DRIVE.kmh(t) for t in times], broken, line)
    assert max(errors(places, times, line)) < 6


def test_too_few_locations_is_no_answer(line):
    times = sample_times()
    rows = rows_in_metres(synth.location_rows(DRIVE))[::12]
    assert align.place_lap(times, [200.0] * len(times), rows, line) is None


def test_whole_numbers_always_grow():
    dice = random.Random(1)
    for _ in range(50):
        values = sorted(dice.uniform(-20, 10020) for _ in range(300))
        whole = align.strictly_growing(values, 10000)
        assert whole[0] == 0 and whole[-1] == 10000
        assert all(b > a for a, b in zip(whole, whole[1:]))


def clock_error(shift, spoil=0.0):
    """The shift found when the telemetry clock runs ``shift`` seconds late."""
    times = [i * 0.24 - 1.4 for i in range(int((DRIVE.lap_time + 2.8) / 0.24))]
    speeds = [DRIVE.kmh(t) for t in times]
    rows = [(t - shift - (spoil if t > 60 else 0), x, y) for t, x, y in rows_in_metres(synth.location_rows(DRIVE))]
    reference = align.reference_line(rows_in_metres(synth.location_rows(DRIVE)), DRIVE.lap_time)
    return align.clock_shift([t - shift for t in times], speeds, rows, reference, DRIVE.lap_time)


@pytest.mark.parametrize("shift", [0.0, 0.12, -0.2, 0.9])
def test_a_late_or_early_clock_is_found(shift):
    assert clock_error(shift) == pytest.approx(shift, abs=0.02)


def test_a_clock_a_second_and_a_half_off_is_believed_when_both_ends_agree():
    """Stroll, Lusail 2025: 1.50 and 1.52 s."""
    assert clock_error(1.55) == pytest.approx(1.55, abs=0.05)
    assert clock_error(1.55, spoil=0.4) == 0.0
    assert clock_error(1.9) == 0.0


def test_a_jump_of_the_locations_at_one_end_does_not_move_the_clock():
    assert clock_error(0.0, spoil=0.9) == pytest.approx(0.0, abs=0.02)
    assert clock_error(0.05, spoil=0.4) == pytest.approx(0.05, abs=0.02)


def test_a_location_out_of_order_is_noticed():
    rows = rows_in_metres(synth.location_rows(DRIVE))
    assert not align.jumps_back(rows)
    rows[200], rows[201] = (rows[200][0], *rows[201][1:]), (rows[201][0], *rows[200][1:])
    assert align.jumps_back(rows)


def test_pinning_spreads_what_is_missing():
    times = [float(t) for t in range(0, 101)]
    places = [50.0 * t for t in times]
    pinned = align.pin(times, places, [(0.0, 0.0), (40.0, 2020.0), (100.0, 5000.0)])
    assert (pinned[0], pinned[40], pinned[100]) == (0.0, 2020.0, 5000.0)
    steps = [b - a for a, b in zip(pinned, pinned[1:])]
    assert min(steps) > 49.6 and max(steps) < 50.6


def test_the_first_second_is_not_squeezed(line):
    """A lap whose locations read 6 m ahead at the start must not make that up in a second."""
    times = sample_times()
    rows = [(t + (0.08 if t < 5 else 0), x, y) for t, x, y in rows_in_metres(synth.location_rows(DRIVE))]
    speeds = [DRIVE.kmh(t) for t in times]
    places = align.place_lap(times, speeds, rows, line)
    driven = align.distance(times, speeds)
    early = [p - d for p, d, t in zip(places, driven, times) if t < 1.5]
    assert max(early) - min(early) < 1.5


def lap_corners(ahead=0.0, clock=0.0):
    times = sample_times()
    speeds = [DRIVE.kmh(t) for t in times]
    return align.corners([t + clock for t in times], speeds, [DRIVE.distance(t) + ahead for t in times])


def test_corners_are_found():
    assert [p / CIRCUIT.length for p, _ in lap_corners()] == pytest.approx([1 / 6, 3 / 6, 5 / 6], abs=0.01)


def test_a_changed_map_is_told_from_a_wrong_clock():
    base = [lap_corners(), lap_corners(1.0), lap_corners(-1.0)]
    assert align.map_offset([lap_corners(25.0), lap_corners(24.0)], base) == pytest.approx(24.5, abs=1)
    assert align.map_offset([lap_corners(clock=0.3)], base) == 0.0
    assert align.map_offset([lap_corners(5.0)], base) == 0.0
    assert align.map_offset([], base) == 0.0 and align.map_offset(base, []) == 0.0


def test_an_offset_line_reads_the_truth(line):
    x, y = CIRCUIT.at(1030)
    ahead = align.Line(line.x, line.y, line.length, ahead=30)
    assert ahead.project(x, y, 1010, 60)[0] == pytest.approx(line.project(x, y, 1010, 60)[0] - 30, abs=1)


def test_locations_that_lag_for_two_seconds_are_ignored(line):
    times = sample_times()
    rows = [(t + (0.6 if 0.5 < t < 3 else 0), x, y) for t, x, y in rows_in_metres(synth.location_rows(DRIVE))]
    places = align.place_lap(times, [DRIVE.kmh(t) for t in times], rows, line)
    assert max(errors(places, times, line)) < 4
