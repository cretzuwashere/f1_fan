import io
import json
import urllib.error

import pytest

from f1fan.openf1 import MIN_GAP, PER_MINUTE, Client, OpenF1Error


class Clock:
    """Time that only moves when somebody sleeps."""

    def __init__(self):
        self.now = 1000.0
        self.slept = []

    def __call__(self):
        return self.now

    def sleep(self, seconds):
        self.slept.append(seconds)
        self.now += seconds


class Opener:
    """Answers with the given values in turn; an exception is raised instead."""

    def __init__(self, *answers, clock=None):
        self.answers = list(answers)
        self.urls, self.times = [], []
        self.clock = clock

    def __call__(self, request, timeout):
        self.urls.append(request.full_url)
        if self.clock:
            self.times.append(self.clock.now)
        answer = self.answers.pop(0) if len(self.answers) > 1 else self.answers[0]
        if isinstance(answer, Exception):
            raise answer
        return io.BytesIO(answer if isinstance(answer, bytes) else json.dumps(answer).encode())


def http_error(code):
    return urllib.error.HTTPError("url", code, "reason", {}, io.BytesIO())


def make(tmp_path, *answers, **options):
    clock = Clock()
    opener = Opener(*answers, clock=clock)
    return Client(tmp_path, opener=opener, clock=clock, sleep=clock.sleep, **options), opener, clock


def test_second_time_comes_from_disk(tmp_path):
    client, opener, _ = make(tmp_path, [{"a": 1}])
    assert client.get("1/laps", "laps?session_key=1") == [{"a": 1}]
    assert client.get("1/laps", "laps?session_key=1") == [{"a": 1}]
    assert opener.urls == ["https://api.openf1.org/v1/laps?session_key=1"]
    assert client.has("1/laps") and not client.has("2/laps")
    assert client.requests == 1
    assert [p.name for p in (tmp_path / "1").iterdir()] == ["laps.json.gz"]


def test_offline_never_asks(tmp_path):
    client, opener, _ = make(tmp_path, [{"a": 1}], offline=True)
    assert client.get("1/laps", "laps?session_key=1") is None
    assert opener.urls == []


def test_nothing_found_is_an_empty_answer_and_is_remembered(tmp_path):
    client, opener, _ = make(tmp_path, http_error(404))
    assert client.get("1/x", "x") == []
    assert client.get("1/x", "x") == []
    assert len(opener.urls) == 1


def test_an_answer_that_cannot_be_empty_is_asked_for_again(tmp_path):
    client, opener, _ = make(tmp_path, http_error(404), [{"a": 1}])
    assert client.get("1/laps", "laps", keep_empty=False) == []
    assert not client.has("1/laps")
    assert client.get("1/laps", "laps", keep_empty=False) == [{"a": 1}]
    assert client.get("1/laps", "laps", keep_empty=False) == [{"a": 1}]
    assert len(opener.urls) == 2


def test_an_empty_answer_already_on_disk_is_repaired(tmp_path):
    client, _, _ = make(tmp_path, http_error(404), [{"a": 1}])
    client.get("1/laps", "laps")
    assert client.has("1/laps")
    assert client.get("1/laps", "laps", keep_empty=False) == [{"a": 1}]


def test_a_growing_list_is_asked_for_again_but_still_works_offline(tmp_path):
    client, _, _ = make(tmp_path, [1], [1, 2])
    assert client.get("s", "s", fresh=True) == [1]
    assert client.get("s", "s", fresh=True) == [1, 2]
    offline, opener, _ = make(tmp_path, [9], offline=True)
    assert offline.get("s", "s", fresh=True) == [1, 2]
    assert opener.urls == []


@pytest.mark.parametrize("problem", [http_error(429), http_error(503), urllib.error.URLError("down"), b"not json"])
def test_passing_trouble_is_retried(tmp_path, problem):
    client, opener, clock = make(tmp_path, problem, [1])
    assert client.get("1/x", "x") == [1]
    assert len(opener.urls) == 2
    assert max(clock.slept) >= 5


def test_a_refusal_is_final_and_leaves_nothing_on_disk(tmp_path):
    client, opener, _ = make(tmp_path, http_error(401))
    with pytest.raises(OpenF1Error, match="401"):
        client.get("1/x", "x")
    assert len(opener.urls) == 1
    assert not client.has("1/x")


def test_gives_up_after_five_attempts(tmp_path):
    client, opener, _ = make(tmp_path, http_error(500))
    with pytest.raises(OpenF1Error, match="gave up"):
        client.get("1/x", "x")
    assert len(opener.urls) == 5


def test_stays_below_both_rate_limits(tmp_path):
    client, opener, _ = make(tmp_path, [])
    for i in range(3 * PER_MINUTE):
        client.get(f"1/{i}", str(i))
    times = opener.times
    assert min(b - a for a, b in zip(times, times[1:])) >= MIN_GAP - 1e-9
    for i, start in enumerate(times):
        assert sum(1 for t in times[i:] if t < start + 60 - 1e-9) <= PER_MINUTE
