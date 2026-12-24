import json
from datetime import datetime, timezone

from f1fan import fetch
from f1fan.fetch import official_laps, official_time


class FakeClient:
    """Answers from a dictionary of names and remembers the order of the questions."""

    def __init__(self, answers):
        self.answers, self.asked, self.requests = answers, [], 0

    def get(self, name, query, keep_empty=True, fresh=False):
        self.asked.append((name, query))
        return self.answers.get(name, [])

    def has(self, name):
        return name in self.answers


def lap(driver, number, duration, start="2026-03-07T05:10:00.500000+00:00"):
    return {"driver_number": driver, "lap_number": number, "lap_duration": duration, "date_start": start}


def result(driver, position, duration):
    return {"driver_number": driver, "position": position, "duration": duration}


def test_official_time_is_from_the_last_phase_with_a_time():
    assert official_time({"duration": [80.1, 79.5, 78.9]}) == 78.9
    assert official_time({"duration": [80.1, 79.5, None]}) == 79.5
    assert official_time({"duration": 80.1}) == 80.1
    assert official_time({"duration": [None, None, None]}) is None
    assert official_time({}) is None


def test_a_deleted_faster_lap_is_not_chosen():
    raw = {"session_result": [result(4, 1, [80.0, 79.0, 78.5])], "laps": [lap(4, 9, 78.1), lap(4, 12, 78.5)]}
    assert [(p, x["lap_number"]) for p, x in official_laps(raw)] == [(1, 12)]


def test_a_driver_whose_lap_is_not_in_the_table_is_left_out():
    raw = {"session_result": [result(4, 1, [78.5])], "laps": [lap(4, 9, 78.51), lap(4, 10, None)]}
    assert official_laps(raw) == []


def test_unclassified_drivers_and_laps_without_a_start_are_left_out():
    raw = {
        "session_result": [result(1, None, [78.0]), result(2, 5, [None]), result(3, 6, [79.0])],
        "laps": [lap(1, 3, 78.0), lap(3, 4, 79.0, start=None)],
    }
    assert official_laps(raw) == []


def test_a_position_that_is_a_text_does_not_break_the_order():
    raw = {
        "session_result": [result(1, "RT", [78.0]), result(2, 1, [77.0])],
        "laps": [lap(1, 3, 78.0), lap(2, 3, 77.0)],
    }
    assert [x["driver_number"] for _, x in official_laps(raw)] == [2]


def test_a_session_that_has_not_ended_is_left_for_later():
    client = FakeClient({"sessions/2026-qualifying": [session(1, "07"), session(2, "14")]})
    during = datetime(2026, 3, 14, 5, 30, tzinfo=timezone.utc)
    assert [s["session_key"] for s in fetch.qualifying_sessions(client, 2026, now=during)] == [1]


def test_laps_come_in_finishing_order():
    raw = {
        "session_result": [result(1, 2, [78.2]), result(2, 1, [78.0])],
        "laps": [lap(1, 3, 78.2), lap(2, 3, 78.0)],
    }
    assert [x["driver_number"] for _, x in official_laps(raw)] == [2, 1]


def test_telemetry_window_has_room_on_both_sides():
    client = FakeClient({})
    fetch.telemetry(client, 77, lap(63, 17, 80.0))
    assert [name for name, _ in client.asked] == ["77/car_data-63-17", "77/location-63-17"]
    query = client.asked[0][1]
    assert query.startswith("car_data?session_key=77&driver_number=63")
    assert "date>=2026-03-07T05:09:59.000000" in query
    assert "date<=2026-03-07T05:11:22.000000" in query


def session(key, day, cancelled=False):
    return {
        "session_key": key,
        "year": 2026,
        "date_start": f"2026-03-{day}T05:00:00+00:00",
        "date_end": f"2026-03-{day}T06:00:00+00:00",
        "circuit_short_name": f"Track {key}",
        "is_cancelled": cancelled,
    }


def test_front_rows_of_every_session_come_before_the_rest_of_any():
    drivers = range(1, 13)
    tables = {
        f"{key}/{table}": rows
        for key in (1, 2)
        for table, rows in {
            "session_result": [result(d, d, [80.0 + d]) for d in drivers],
            "laps": [lap(d, 5, 80.0 + d) for d in drivers],
        }.items()
    }
    sessions = [session(1, "07"), session(2, "14"), session(3, "21", cancelled=True)]
    client = FakeClient({"sessions/2026-qualifying": sessions, **tables})
    fetch.fetch(client, [2026], log=lambda text: None)
    cars = [name for name, _ in client.asked if "car_data" in name]
    assert cars[:4] == ["2/car_data-1-5", "2/car_data-2-5", "1/car_data-1-5", "1/car_data-2-5"]
    assert cars[4] == "2/car_data-3-5" and cars[12] == "1/car_data-3-5"
    assert len(cars) == 24
    assert not any(name.startswith("3/") for name, _ in client.asked)


def test_top_limits_the_download():
    tables = {
        "1/session_result": [result(d, d, [80.0 + d]) for d in range(1, 13)],
        "1/laps": [lap(d, 5, 80.0 + d) for d in range(1, 13)],
    }
    client = FakeClient({"sessions/2026-qualifying": [session(1, "07")], **tables})
    fetch.fetch(client, [2026], top=5, log=lambda text: None)
    assert sum("location" in name for name, _ in client.asked) == 5


def test_a_weekend_is_one_question_per_table_and_waits_until_it_is_over():
    sessions = [dict(session(key, day), meeting_key=meeting) for key, day, meeting in ((1, "06", 90), (2, "07", 90), (3, "14", 91))]
    client = FakeClient({"sessions/2026": sessions, "weekends/90/laps": [lap(4, 1, 80.0)]})
    during = datetime(2026, 3, 14, 5, 30, tzinfo=timezone.utc)
    fetch.fetch_weekends(client, [2026], now=during, log=lambda text: None)
    asked = [name for name, _ in client.asked if name.startswith("weekends/")]
    assert asked == [f"weekends/90/{table}" for table in fetch.WEEKEND_TABLES]
    assert ("weekends/90/pit", "pit?meeting_key=90") in client.asked


def test_a_cancelled_session_does_not_hold_back_its_weekend():
    sessions = [dict(session(1, "07"), meeting_key=90), dict(session(2, "28", cancelled=True), meeting_key=90)]
    client = FakeClient({"sessions/2026": sessions})
    fetch.fetch_weekends(client, [2026], now=datetime(2026, 3, 14, tzinfo=timezone.utc), log=lambda text: None)
    assert any(name == "weekends/90/laps" for name, _ in client.asked)


def test_tables_come_from_the_weekend_when_it_is_there():
    weekend = {"weekends/90/laps": [dict(lap(4, 1, 80.0), session_key=key) for key in (1, 2)], "weekends/90/stints": []}
    client = FakeClient({**weekend, "1/drivers": [{"driver_number": 4}]})
    raw = fetch.tables(client, 1, 90)
    assert [row["session_key"] for row in raw["laps"]] == [1] and raw["drivers"] == [{"driver_number": 4}]
    asked = [name for name, _ in client.asked]
    # What the weekend does not have is asked for the session itself.
    assert "1/laps" not in asked and "1/stints" in asked and "1/weather" in asked


def test_a_missing_lap_table_is_derived_only_with_a_known_line(tmp_path):
    results = {"1/session_result": [result(1, 1, [80.0])]}
    client = FakeClient({"sessions/2026-qualifying": [dict(session(1, "07"), circuit_key=10)], **results})
    fetch.fetch(client, [2026], log=lambda text: None, circuits=tmp_path)
    assert "1/line" not in [name for name, _ in client.asked]
    line = {"x": [0, 200, 200, 0], "y": [0, 0, 200, 200], "length": 800}
    (tmp_path / "10.json").write_text(json.dumps(line))
    fetch.fetch(client, [2026], log=lambda text: None, circuits=tmp_path)
    assert [name for name, _ in client.asked][-2:] == ["1/line", "1/pit"]
