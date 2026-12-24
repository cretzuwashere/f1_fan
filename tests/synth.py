"""A made-up circuit and made-up cars, in the shape of OpenF1 answers.

The circuit is a figure of eight, so it crosses itself like Suzuka. Because the truth is
known here, the tests can measure how far off the reconstruction is.
"""

import gzip
import json
from bisect import bisect_right
from datetime import datetime, timedelta, timezone
from math import cos, pi, sin

START = datetime(2026, 3, 7, 5, 30, 0, tzinfo=timezone.utc)


class Circuit:
    def __init__(self, points=4000):
        self.d, self.p = [0.0], []
        for i in range(points + 1):
            a = 0.6 + 2 * pi * i / points
            self.p.append((900 * sin(a), 450 * sin(2 * a) + 60 * cos(a)))
            if i:
                (x0, y0), (x1, y1) = self.p[-2], self.p[-1]
                self.d.append(self.d[-1] + ((x1 - x0) ** 2 + (y1 - y0) ** 2) ** 0.5)
        self.length = self.d[-1]

    def at(self, distance):
        distance %= self.length
        i = min(bisect_right(self.d, distance), len(self.d) - 1)
        part = (distance - self.d[i - 1]) / (self.d[i] - self.d[i - 1])
        (x0, y0), (x1, y1) = self.p[i - 1], self.p[i]
        return x0 + (x1 - x0) * part, y0 + (y1 - y0) * part


class Drive:
    """A car that follows ``speed(share of the lap)`` in km/h for one lap and a bit more."""

    def __init__(self, circuit, speed, margin=1.5, step=0.005):
        self.circuit, self.speed, self.step = circuit, speed, step
        self.where = [0.0]
        while self.where[-1] < circuit.length:
            self.where.append(self.where[-1] + self._v(self.where[-1]) * step)
        self.lap_time = round((len(self.where) - 1) * step, 3)
        for _ in range(int(margin / step) + 2):
            self.where.append(self.where[-1] + self._v(self.where[-1]) * step)

    def _v(self, distance):
        return self.speed((distance / self.circuit.length) % 1) / 3.6

    def distance(self, t):
        if t < 0:
            return t * self._v(0.0)
        i = min(int(t / self.step), len(self.where) - 2)
        return self.where[i] + (self.where[i + 1] - self.where[i]) * (t / self.step - i)

    def time_at(self, distance):
        return bisect_right(self.where, distance) * self.step

    def kmh(self, t):
        return self._v(self.distance(t)) * 3.6


def wavy(share):
    """Three straights and three corners, 90 to 310 km/h."""
    return 200 + 110 * cos(6 * pi * share)


def stamp(t, start=START):
    return (start + timedelta(seconds=t)).isoformat()


def car_rows(drive, pedals=lambda t: (100, 0), start=START, first=-1.4):
    """Uneven steps around 0.24 s, like the real feed."""
    rows, t, i = [], first, 0
    while t < drive.lap_time + 1.4:
        throttle, brake = pedals(t)
        rows.append(
            {
                "date": stamp(t, start),
                "speed": round(drive.kmh(t)),
                "throttle": throttle,
                "brake": brake,
                "n_gear": 7,
                "rpm": 11000 + i % 7,
                "drs": None,
            }
        )
        t += (0.2, 0.28, 0.24, 0.32, 0.16)[i % 5]
        i += 1
    return rows


def location_rows(drive, start=START, first=-1.31, noise=0.0):
    rows, t, i = [], first, 0
    while t < drive.lap_time + 1.4:
        x, y = drive.circuit.at(drive.distance(t))
        wobble = noise * (1 if i % 2 else -1)
        rows.append({"date": stamp(t, start), "x": round(10 * x + wobble), "y": round(10 * y - wobble), "z": 0})
        t += (0.26, 0.3, 0.22, 0.38)[i % 4]
        i += 1
    return rows


def lose(rows, begin, end, start=START):
    """Freeze the car data between two moments, the way the feed does."""
    frozen = None
    for row in rows:
        t = (datetime.fromisoformat(row["date"]) - start).total_seconds()
        if begin <= t <= end:
            frozen = frozen or dict(row)
            row.update(speed=frozen["speed"], n_gear=frozen["n_gear"], throttle=104, brake=104)
    return rows


def store(cache, name, rows):
    path = cache / f"{name}.json.gz"
    path.parent.mkdir(parents=True, exist_ok=True)
    with gzip.open(path, "wt", encoding="utf-8") as f:
        json.dump(rows, f)
