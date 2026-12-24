# Data format (schema 1)

`python -m f1fan build` turns raw OpenF1 answers into the small files below. The app
reads only these files, and so can any other tool. All of them are plain JSON.

## `data/index.json`: what exists

```json
{
  "schema": 1,
  "source": "OpenF1 (https://openf1.org), CC BY-NC-SA 4.0",
  "circuits": { "10": { "name": "Melbourne", "country": "Australia", "file": "data/circuits/10.json" } },
  "sessions": [
    { "id": "2026-10-Q", "year": 2026, "circuit": 10, "date": "2026-03-07", "openf1": 11230,
      "file": "data/sessions/2026-10-Q.json", "laps": 20,
      "pole": { "driver": 63, "code": "RUS", "time": 78.518 } }
  ]
}
```

Sessions are sorted by date, newest first. The id is `<year>-<circuit key>-Q`.

## `data/circuits/<key>.json`: the shared ruler

```json
{ "key": 10, "name": "Melbourne", "country": "Australia", "length": 5278,
  "x": [0, 11, 23], "y": [0, -4, -9],
  "corners": [ { "n": 1, "letter": "", "s": 654 } ],
  "pitLoss": { "normal": 20.71, "sc": 13.43, "vsc": 14.27 } }
```

A closed reference line of equally spaced points, in metres, y pointing up. Every lap at
this circuit, from any year, is measured along this one line. That is what makes laps from
different years comparable. Once written, the line stays the same.

`country` is the country whose Grand Prix it is, as the source has it. Kuala Lumpur (12) says
Bahrain: the Bahrain Grand Prix of 2026 was driven in Malaysia.

`corners` are the official corner numbers in driving order; `s` is the place on the line, 0 to
10000, and `letter` is there for corners such as 12A. `pitLoss` is what a pit stop costs, in
seconds: in a normal race, behind the safety car, under a virtual one. Both come from
[MultiViewer](https://multiviewer.app) (`python -m f1fan corners`, one question for each
circuit), which FastF1 uses too. They are missing where that source has no map: Kuala Lumpur
and Madring. Checked against 168 places where the cars really are slow (under 200 km/h): the
nearest number is typically 13 m away, 90 % are within 26 m, the worst is 55 m.

## `data/sessions/<id>.json`: the laps

```json
{ "schema": 1, "id": "2026-10-Q", "year": 2026, "circuit": 10, "date": "2026-03-07",
  "weather": { "air": 22.1, "track": 34.0, "rain": false },
  "laps": [
    { "driver": 63, "code": "RUS", "name": "George Russell", "team": "Mercedes", "color": "#27F4D2",
      "pos": 1, "phase": "Q3", "lap": 17, "time": 78.518, "sectors": [26.1, 17.2, 35.2],
      "compound": "SOFT", "tyreAge": 2, "yellow": false,
      "lost": 0.0,
      "t": [0, 24, 48], "s": [0, 41, 83], "v": [291, 293, 295],
      "th": [100, 100, 100], "br": [0, 0, 0], "g": [8, 8, 8], "ok": [1, 1, 1],
      "key": { } }
  ] }
```

| Field | Meaning |
|---|---|
| `t` | time since the start of the lap, in hundredths of a second |
| `s` | place on the reference line, 0 to 10000 (10000 = the finish line) |
| `v` | speed, km/h |
| `th` | throttle pedal, 0 to 100 |
| `br` | brake, 0 or 1 (the source has no pressure) |
| `g` | gear |
| `ok` | 0 where the car sent no telemetry and the values are frozen or filled in |
| `lost` | share of the lap time without telemetry, 0 to 1 |
| `yellow` | a yellow flag was out somewhere on the track during this lap |

`sectorLines` (next to `laps`) holds the places of the two sector lines, `[s1, s2]`, or `null`
when a session has too few laps to tell. Laps are tied to them through the official sector
times, so at a sector line the gap between two drivers of that session is the official one.
Between sector lines a place is good to a few metres.

`mapOffset` (next to `laps`) is there only when the source drew the whole track further on than
in the newest session of the circuit: by so many metres its locations read ahead. The places in
the file are already corrected. Other sessions of the same weekend need the same correction.

`mapShift` (next to `laps`) is there only when the source drew the whole track beside its place
in the reference line: `[dx, dy]` in metres, to be added to its locations (x, y) before anything
else. Suzuka 2023 and 2024 have `[-9.0, 30.0]`. The places in the file are already corrected.

`trackChanged` (next to `laps`) is there only when the cars of that year drove beside the
reference line: a list of stretches `[s0, s1]`. The track was another one there, so times and
places inside such a stretch cannot be compared with other years.

The arrays have the same length, about 300 samples a lap, close to 4 a second. The first
sample is at `t = 0`, `s = 0`; the last one at the lap time and `s = 10000`. Both `t` and
`s` only grow. Fields that the source does not have are `null`.

### Laps found without a lap table (`derived`)

For qualifying in Baku 2025 OpenF1 has the results and the telemetry but no laps. There each
lap was found from the moments the car crossed the finish line: the lap is the pair of
neighbouring crossings, in the right part of qualifying, that lie as far apart as the official
time says. Such a lap has `"derived": true` (the field is absent otherwise), its `sectors` are
`null` and so is `sectorLines` of the session. `time` is the official time.

A lap counts as found only within 0.1 s of the official time, and when every other lap of that
part of qualifying is at least 0.1 s further away; a driver without a clear lap is left out.
In Baku all 19 drivers with a time were clear: 0.002 to 0.068 s off, the next best lap 0.18 s
or more. On 938 laps with a known time the same measurement is typically 0.02 s off.
If OpenF1 publishes the table one day, the next `fetch` and `build` use it instead.

### Key points (`key`)

| Field | Meaning |
|---|---|
| `vmax`, `vmaxS` | top speed and where |
| `vmin`, `vminS` | slowest point and where |
| `full` | share of the lap time at full throttle |
| `brake` | share of the lap time on the brake |
| `coast` | seconds with neither throttle nor brake |
| `fades` | list of places where the car slowed down **at full throttle** |
| `fadeTime` | seconds spent in fades |
| `fadeLoss` | km/h lost in the worst fade |
| `fadeSum` | km/h lost in all fades together |

A fade is `{ "s0": 5120, "s1": 5890, "t0": 41.2, "t1": 43.9, "v0": 321, "v1": 268 }`.

**What a fade is, and is not.** The public telemetry has no battery channel. A fade is what
can be measured: pedal flat, no brake, speed falling. Fast corners and climbs cause fades in
any car, so one lap alone proves nothing. The comparison does: the same place on the same
track, one year apart.

## `data/keypoints.json`: one line per session, for automations

```json
{ "schema": 1, "sessions": [
  { "id": "2026-10-Q", "year": 2026, "circuit": 10, "name": "Melbourne", "date": "2026-03-07",
    "pole": { "code": "RUS", "name": "George Russell", "team": "Mercedes", "time": 78.518 },
    "gapP2": 0.293,
    "vmax": { "code": "LAW", "speed": 329 },
    "rain": false,
    "sample": 10,
    "fade": { "time": 5.9, "loss": 48, "sum": 96 },
    "full": 0.61, "coast": 1.2,
    "previous": { "id": "2025-10-Q", "rain": false, "sample": 10, "poleDelta": 3.422, "vmaxDelta": -2,
                  "fade": { "time": 0.4, "loss": 6, "sum": 9 }, "full": 0.70, "coast": 0.6 } } ] }
```

`fade`, `full` and `coast` are medians over the clean laps of the top ten; `sample` says how
many laps that was. A clean lap has `lost` below 0.05 and no yellow flag. With fewer than
three clean laps these fields are `null`. `previous` is the same circuit one year earlier, or
`null`. `rain` is true when it rained while the laps were set: a wet session and a dry one
should not be compared as if they were alike. The same rows are in `data/keypoints.csv`.
