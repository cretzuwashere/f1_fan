"""Small, polite client for the free OpenF1 API (https://openf1.org).

Every answer is kept on disk, so nothing is ever asked for twice and a stopped
download continues where it left off. Standard library only.
"""

from __future__ import annotations

import gzip
import json
import os
import time
import urllib.error
import urllib.request
from collections import deque
from pathlib import Path

BASE = "https://api.openf1.org/v1/"
USER_AGENT = "f1-fan (non-commercial fan project)"

# The free tier allows 3 requests a second and 30 a minute. Stay just below both.
PER_MINUTE = 28
MIN_GAP = 0.4


class OpenF1Error(RuntimeError):
    """The API could not be reached, or refused the request for good."""


class Client:
    def __init__(self, cache_dir, offline=False, opener=None, clock=time.monotonic, sleep=time.sleep, base=BASE):
        self.cache = Path(cache_dir)
        self.base = base
        self.offline = offline
        self.requests = 0
        self._open = opener or urllib.request.urlopen
        self._clock = clock
        self._sleep = sleep
        self._sent = deque()

    def get(self, name, query, keep_empty=True, fresh=False):
        """Return the rows for ``query``, from disk when ``name`` is already there.

        ``name`` is the cache path without extension, e.g. ``"11230/laps"``.
        Returns ``None`` in offline mode when the answer was never downloaded.

        ``keep_empty=False`` is for tables that cannot really be empty: an empty answer
        then means "not published yet", so it is asked for again next time.
        ``fresh=True`` is for lists that grow, such as the calendar.
        """
        path = self.cache / f"{name}.json.gz"
        if path.exists() and (self.offline or not fresh):
            with gzip.open(path, "rt", encoding="utf-8") as f:
                rows = json.load(f)
            if rows or keep_empty or self.offline:
                return rows
        if self.offline:
            return None
        rows = self._fetch(query)
        if not rows and not keep_empty:
            return rows
        path.parent.mkdir(parents=True, exist_ok=True)
        # Write next to the target and swap, so an interrupted write is never read back.
        tmp = path.with_suffix(".tmp")
        with gzip.open(tmp, "wt", encoding="utf-8") as f:
            json.dump(rows, f, separators=(",", ":"))
        os.replace(tmp, path)
        return rows

    def has(self, name):
        return (self.cache / f"{name}.json.gz").exists()

    def _wait_for_slot(self):
        now = self._clock()
        while self._sent and now - self._sent[0] >= 60:
            self._sent.popleft()
        wait = 0.0
        if self._sent:
            wait = MIN_GAP - (now - self._sent[-1])
        if len(self._sent) >= PER_MINUTE:
            wait = max(wait, 60 - (now - self._sent[0]))
        if wait > 0:
            self._sleep(wait)
        self._sent.append(self._clock())

    def _fetch(self, query):
        request = urllib.request.Request(self.base + query, headers={"User-Agent": USER_AGENT})
        problem = None
        for attempt in range(5):
            self._wait_for_slot()
            self.requests += 1
            try:
                with self._open(request, timeout=60) as response:
                    return json.loads(response.read())
            except urllib.error.HTTPError as error:
                if error.code == 404:  # OpenF1 answers 404 when a filter matches nothing.
                    return []
                if error.code != 429 and error.code < 500:
                    raise OpenF1Error(f"HTTP {error.code} for {query}") from error
                problem = error
            except (urllib.error.URLError, TimeoutError, ConnectionError, ValueError) as error:
                problem = error
            self._sleep(5 * (attempt + 1))
        raise OpenF1Error(f"gave up on {query}: {problem}")
