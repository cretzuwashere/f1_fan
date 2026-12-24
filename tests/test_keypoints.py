import pytest

from f1fan import keypoints
from f1fan.keypoints import fades, full_runs, lap_key, lost_share, session_row, with_previous


def make_lap(speeds, throttle=100, brake=0, ok=1, step=24):
    """A lap in the arrays of the contract; single values are repeated for every sample."""
    count = len(speeds)

    def spread(value):
        return list(value) if isinstance(value, (list, tuple)) else [value] * count

    times = [0]
    for gap in spread(step)[1:]:
        times.append(times[-1] + gap)
    return {
        "t": times,
        "s": [round(10000 * i / (count - 1)) for i in range(count)],
        "v": list(speeds),
        "th": spread(throttle),
        "br": spread(brake),
        "g": [8] * count,
        "ok": spread(ok),
    }


def found(lap):
    return [(lap["v"][a], lap["v"][b]) for a, b in fades(lap)]


def test_a_big_fade_has_the_right_start_and_end():
    # Up to 327, down to 274 (53 km/h), then up again: the climb back must not count.
    up, down, back = [300, 310, 320, 326, 327, 327], [320, 312, 303, 295, 288, 281, 274], [274, 280, 290, 300]
    lap = make_lap(up + down + back)
    assert fades(lap) == [(5, 12)]
    key = lap_key(lap)
    assert key["fadeLoss"] == 53 and key["fadeSum"] == 53
    assert key["fadeTime"] == pytest.approx(7 * 0.24)
    assert key["fades"] == [{"s0": 3125, "s1": 7500, "t0": 1.2, "t1": 2.88, "v0": 327, "v1": 274}]


def test_noise_of_two_neither_makes_nor_splits_a_fade():
    assert found(make_lap([330, 328, 330, 329, 328, 330, 329, 330, 328])) == []
    assert found(make_lap([330, 326, 322, 324, 323, 318, 320, 314, 310, 312])) == [(330, 310)]


def test_a_real_turn_makes_two_fades():
    assert found(make_lap([330, 325, 320, 326, 332, 326, 321])) == [(330, 320), (332, 321)]


def test_small_falls_are_left_out():
    assert found(make_lap([300, 297, 297, 303, 310])) == []


def test_a_braking_zone_is_not_a_fade():
    # The speed already falls hard in the last sample in which the pedal still reads 100.
    speeds = [318, 319, 320, 320, 298, 262, 220, 180]
    lap = make_lap(speeds, throttle=[100] * 5 + [0] * 3, brake=[0] * 5 + [1] * 3)
    assert found(lap) == []


def test_a_fade_that_runs_into_the_brakes_ends_before_them():
    speeds = [320, 320, 316, 312, 307, 280, 240]
    lap = make_lap(speeds, throttle=[100] * 6 + [0], brake=[0] * 6 + [1])
    assert found(lap) == [(320, 307)]


def test_lifting_is_not_a_fade():
    lap = make_lap([320, 310, 300, 290, 280, 270], throttle=[100, 60, 60, 60, 60, 100])
    assert found(lap) == []


def test_a_dropout_hides_nothing_and_invents_nothing():
    # 330 -> 320 before the hole and 300 -> 290 after it are real. The 20 in between are not known.
    speeds = [330, 325, 320, 315, 310, 305, 300, 295, 290]
    lap = make_lap(speeds, ok=[1, 1, 1, 0, 0, 0, 1, 1, 1])
    assert found(lap) == [(330, 320), (300, 290)]
    quiet = make_lap([330, 330, 330, 300, 290, 280, 300, 301, 302], ok=[1, 1, 1, 0, 0, 0, 1, 1, 1])
    assert found(quiet) == []


def test_lost_samples_are_not_top_speed_nor_slowest_point():
    lap = make_lap([200, 210, 350, 20, 220, 215], ok=[1, 1, 0, 0, 1, 1])
    key = lap_key(lap)
    assert (key["vmax"], key["vmin"]) == (220, 200)


def test_a_short_silence_is_bridged_and_a_long_one_is_not():
    speeds = [320, 316, 312, 300, 296, 292]
    assert found(make_lap(speeds, step=[24, 24, 24, 110, 24, 24])) == [(320, 292)]
    assert found(make_lap(speeds, step=[24, 24, 24, 150, 24, 24])) == [(320, 312), (300, 292)]


def test_a_silence_with_a_braking_sized_loss_breaks_the_run():
    lap = make_lap([320, 320, 320, 230, 236, 242], step=[24, 24, 24, 100, 24, 24])
    assert found(lap) == []
    assert len(full_runs(lap)) == 2


def test_lost_share_counts_only_what_is_missing():
    whole = make_lap([200] * 101)
    assert lost_share(whole) == 0
    # 10 of 100 steps wide open, less the one step that is always there.
    holed = make_lap([200] * 101, ok=[1] * 40 + [0] * 9 + [1] * 52)
    assert lost_share(holed) == pytest.approx(0.09)
    assert lost_share(make_lap([200] * 101, ok=[0] * 10 + [1] * 91)) == pytest.approx(0.1)


def test_shares_and_coasting():
    # Ten steps: 4 flat, 2 on the brake, 2 coasting, 2 half throttle.
    throttle = [100] * 5 + [0, 0, 2, 3, 50, 50]
    brake = [0] * 5 + [1, 1, 0, 0, 0, 0]
    key = lap_key(make_lap([200] * 11, throttle=throttle, brake=brake))
    assert key["full"] == pytest.approx(0.45) and key["brake"] == pytest.approx(0.2)
    assert key["coast"] == pytest.approx(0.48)


def row_lap(pos, loss=10, lost=0.0, yellow=False, vmax=320):
    key = {"vmax": vmax, "fadeTime": 1.0 * loss, "fadeLoss": loss, "fadeSum": 2 * loss, "full": 0.6, "coast": 1.0}
    return {"pos": pos, "code": f"D{pos:02}", "lost": lost, "yellow": yellow, "key": key}


def session(year, laps, rain=False):
    return {
        "id": f"{year}-10-Q",
        "year": year,
        "circuit": 10,
        "date": f"{year}-03-07",
        "weather": {"air": 20.0, "track": 30.0, "rain": rain},
        "laps": laps,
    }


POLE = {"driver": 1, "code": "D01", "name": "One", "team": "Team", "time": 80.0}


def test_medians_use_only_clean_laps_of_the_top_ten():
    laps = [row_lap(1, 10), row_lap(2, 20), row_lap(3, 30), row_lap(4, 99, lost=0.05), row_lap(5, 99, yellow=True)]
    row = session_row(session(2026, laps + [row_lap(11, 99, vmax=350)]), "Melbourne", POLE, 0.2)
    assert row["sample"] == 3
    assert row["fade"] == {"time": 20.0, "loss": 20, "sum": 40}
    assert row["vmax"] == {"code": "D11", "speed": 350}


def test_fewer_than_three_clean_laps_give_nulls():
    row = session_row(session(2026, [row_lap(1), row_lap(2), row_lap(3, lost=0.3)]), "Melbourne", POLE, None)
    assert row["sample"] == 2
    assert row["fade"] == {"time": None, "loss": None, "sum": None}
    assert row["full"] is None and row["coast"] is None


def test_previous_is_the_same_circuit_one_year_earlier():
    laps = [row_lap(1), row_lap(2), row_lap(3)]
    new = session_row(session(2026, laps), "Melbourne", {**POLE, "time": 81.5}, 0.1)
    old = session_row(session(2025, [row_lap(1, vmax=325), *laps[1:]]), "Melbourne", POLE, 0.1)
    rows = with_previous([new, old])
    assert rows[0]["previous"]["id"] == "2025-10-Q"
    assert rows[0]["previous"]["poleDelta"] == 1.5
    assert rows[0]["previous"]["vmaxDelta"] == -5
    assert rows[1]["previous"] is None


def test_rain_is_told_for_both_years():
    laps = [row_lap(1), row_lap(2), row_lap(3)]
    new = session_row(session(2026, laps), "Las Vegas", POLE, 0.1)
    old = session_row(session(2025, laps, rain=True), "Las Vegas", POLE, 0.1)
    row = with_previous([new, old])[0]
    assert row["rain"] is False and row["previous"]["rain"] is True


def test_every_column_of_the_table_exists_in_a_row():
    laps = [row_lap(1), row_lap(2), row_lap(3)]
    row = with_previous([session_row(session(y, laps), "M", POLE, 0.1) for y in (2026, 2025)])[0]
    names = set()

    def walk(value, prefix):
        for name, inner in value.items():
            walk(inner, f"{prefix}{name}_") if isinstance(inner, dict) else names.add(prefix + name)

    walk(row, "")
    assert names == set(keypoints.CSV_COLUMNS)
