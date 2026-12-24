# Timing format (schema 1)

Everything about a session except telemetry: laps, tyres, pit stops, flags, positions, weather,
radio. One file per session, for every session type. Telemetry laps have their own format, see
[DATA-FORMAT.md](DATA-FORMAT.md).

The same code makes these files in two places: `node tools/build-timing.mjs` ahead of time, and
the app itself when somebody loads a session that is not in the repository. Both call
`buildTiming` in `app/core/timing.js`, so a loaded session and a bundled one never differ.

## Keys

| Key | Session | Source |
|---|---|---|
| `9839` | the OpenF1 `session_key`, any session since 2023 | OpenF1 |
| `h1996-1` | `h<year>-<round>`, a race before 2023 | Jolpica |

Session types: `FP1`, `FP2`, `FP3`, `SQ` (sprint qualifying or shootout), `S` (sprint), `Q`, `R`,
and `T` for a day of testing.

## `data/calendar.json`: what exists

```json
{ "schema": 1, "years": { "2025": [
  { "meeting": 1276, "round": 24, "name": "Abu Dhabi Grand Prix", "circuit": 70,
    "place": "Yas Marina Circuit", "country": "United Arab Emirates", "date": "2025-12-07",
    "sessions": [ { "key": "9839", "type": "R", "start": "2025-12-07T13:00:00Z", "bundled": true } ] } ] } }
```

Meetings in date order; `date` is the day of the last session, as the calendar at the track says
(Las Vegas 2025: the 22nd; in Greenwich it was the 23rd). `round` is `null` for testing; meetings
that were cancelled are not listed, and rounds count only the Grands Prix that took place.
`bundled` says that `data/timing/<key>.json` exists. The app asks Jolpica for years before 2023.

## `data/timing/<key>.json`: one session

```json
{ "schema": 1, "key": "9839", "source": "openf1", "year": 2025, "type": "R", "round": 24,
  "meeting": 1276, "name": "Abu Dhabi Grand Prix", "circuit": 70, "place": "Yas Marina Circuit",
  "country": "United Arab Emirates", "date": "2025-12-07", "start": "2025-12-07T13:00:00Z",
  "t0": "2025-12-07T13:03:27.500Z", "laps": 58, "has": ["laps", "stints", "pits", "stops", "flags"],
  "drivers": [
    { "num": 1, "code": "VER", "name": "Max Verstappen", "team": "Red Bull Racing", "color": "#4781D7",
      "pos": 1, "grid": 1, "points": 25, "status": "finished", "done": 58, "time": 5168.123, "gap": 0,
      "best": { "lap": 45, "time": 87.1 },
      "lap": { "n": [1], "t": [95.383], "s1": [22.555], "s2": [38.662], "s3": [34.166], "v": [285],
               "at": [0.1], "pos": [1], "gap": [0], "fl": [0] },
      "stints": [ { "compound": "MEDIUM", "from": 1, "to": 23, "age": 0 } ],
      "pits": [ { "lap": 23, "lane": 21.932, "stop": 2.6, "at": 2101.2, "kind": "tyres" } ],
      "champ": { "before": [2, 396], "after": [2, 421] } } ],
  "teams": [ { "name": "Red Bull Racing", "color": "#4781D7", "champ": { "before": [3, 426], "after": [3, 451] } } ],
  "flags": [ { "kind": "SC", "from": 310.2, "to": 702.9, "lap0": 4, "lap1": 8, "sector": null } ],
  "messages": [ { "at": 812.0, "lap": 9, "kind": "penalty", "num": 30, "text": "FIA STEWARDS: ..." } ],
  "weather": { "at": [0], "air": [27.5], "track": [34.2], "hum": [54], "wind": [2.2], "rain": [0] },
  "overtakes": [ { "at": 903.4, "lap": 10, "by": 31, "on": 5, "pos": 8, "track": true } ],
  "radio": [ { "at": 1411.0, "lap": 16, "num": 4, "url": "https://livetiming.formula1.com/static/..." } ] }
```

**Times.** `t0` is the moment the leader starts lap 1 (race, sprint) or the session starts. `date` is the
day at the track. Every
`at`, `from` and `to` is in seconds after `t0`, one decimal, and may be negative. Only
`drivers[].lap.at` has three decimals: telemetry is cut out by it, and a tenth of a second is
eight metres. Lap, sector,
pit and total times are in seconds with the decimals of the source.

**What the source did not give is `null` or an empty list, never zero and never a guess.** `has`
lists what this session really has, so a page can leave a chart out instead of drawing an empty
one. Values: `laps`, `sectors`, `trap`, `positions`, `stints`, `pits` (time in the pit lane),
`stops` (time standing still, only since the United States 2024), `flags`, `messages`, `weather`,
`overtakes`, `radio`, `grid`, `champ`. `flags` means that the messages of race control are there: with
it, an empty list says that no flag was shown.

`laps` is the number of laps of the winner; outside races, the most laps by one driver.

### Drivers

In finishing order, those without a place last. `status`: `finished`, `dnf`, `dns`, `dsq`. `done`
is the number of laps completed; `lap` can hold one more, the lap that was not finished. A driver
entered for a qualifying or a race who never drove is there as `dns`, with empty arrays. Somebody with
a time in Q1 who missed Q2 or Q3 is not `dns`; `q` shows which part has no time.

| Field | Race and sprint | Qualifying | Practice, testing |
|---|---|---|---|
| `time` | total time, or `null` when a lap or more behind | time that set the place | best lap |
| `gap` | seconds behind the winner, or a text such as `"+1 LAP"` | seconds behind the pole, negative for somebody quicker in an earlier part | seconds behind the best |
| `grid` | place on the grid, `null` when unknown; 0 for the pit lane, which only Jolpica tells | `null` | `null` |
| `q` | absent | `[Q1, Q2, Q3]` | absent |

`best` is the fastest lap that was not deleted. Outside races it is the official one, and `best.lap`
is `null` when the source lost that lap. `lap` holds one array per quantity, all of the
same length, one entry per lap. A lap the source lost has no entry, so find a lap by its `n`, not by its
index.

**`filled`** is there only when something came from Jolpica, for the races in `tools/holes.mjs`:
`{ "laps": 446, "times": 0, "pits": 0 }`. `laps` counts laps that OpenF1 lost altogether; they have a time, a
start, a place and a gap, but `null` for sectors and speed. `times` counts laps that only lacked their
time, `pits` the visits that lacked `lane` and `at` (`at` is then good to a second, and `stop` stays `null`).
A lap time of OpenF1 is replaced only when it belongs to another lap or holds two of them; such a row
is moved to its lap (Miami 2025: "lap 1" was lap 24 or 25). See `app/core/fill.js`. Sessions the app
loads by itself are not filled.

| Array | Meaning |
|---|---|
| `n`, `t` | lap number, lap time |
| `s1`, `s2`, `s3`, `v` | sector times, speed trap in km/h (`st_speed`) |
| `at` | when the lap started |
| `pos`, `gap` | place and seconds behind the leader when the lap ended (race and sprint) |
| `fl` | flags of the lap, added together |

`gap` is good to a few hundredths of a second. On the last lap place and gap are the official
result, with the penalties given after the flag; a disqualified car has `null` there. A car a lap
or more behind keeps the place it had by the clock when it ended its own last lap; its final place is
`pos` of the driver. On a lap where the time of one car is unknown nobody has a place.

`fl`: 1 came out of the pits, 2 went into the pits, 4 yellow flag on track, 8 safety car,
16 virtual safety car, 32 red flag, 64 lap time deleted, 128 first lap. **A clean lap has
`fl` = 0**; pace figures use clean laps only. `app/core/timing.js` exports the names
(`LAP.OUT`, `LAP.IN`, ...). Outside races 64 also marks laps quicker than the official time, in
qualifying the one of the same part: they did not count, though no message says so. 128 exists only in races and sprints.

`stints[].age` is the age of the tyres when they were fitted: 0 is a new set. `compound` is
`SOFT`, `MEDIUM`, `HARD`, `INTERMEDIATE`, `WET` or `null`. Stints follow each other without a hole.

`pits` is filled for races and sprints only. `lap` is the lap that ended in the pits, `at` the moment
the car entered the pit lane. `kind` says what the visit was; **only `tyres` belongs in a ranking**:

| `kind` | Meaning |
|---|---|
| `tyres` | an ordinary stop |
| `red` | in the pit lane during a red flag; tyres may have been changed |
| `through` | no tyre change: drive-through, stop-and-go, or the field led through the pit lane by the safety car |
| `end` | the car did not come out again |

`lane`, `stop` and `at` are `null` when only the lap out of the pits tells of the visit.

### Flags, messages, overtakes

`flags` are periods, not messages: `YELLOW`, `DOUBLE`, `SC`, `VSC`, `RED`. `sector` is the
marshal sector of a yellow, `null` for the whole track. `lap0` and `lap1` are the laps the leader was
on: 1 for a period from before the start, the last lap for one that outlasted the winner. Where
the source lost his laps they are the numbers in the messages. They are `null` outside
races. A period still open ends with the session; flags that were over before `t0` or came after the
last lap are left out.

`weather.track` is `null` for a single reading the source lost (it says 0), and for a whole session when
the sensor kept jumping by 6 degrees and more (São Paulo 2026: second practice, qualifying, race).

An `SC` with `"start": true` was not called for an incident: the cars followed the safety car to a
start, after a red flag or from lap 1 of a wet race. The source has no message for it, so its end is
worked out from the laps of the winner: it covers the slow ones, the wait on the grid included.
Season figures (`sc`) do not count these.

`messages[].kind`: `flag`, `sc`, `penalty`, `investigation`, `deleted`, `status`, `other`. The text is the
source's own. `num` is `null` when no car or more than one is named. Messages about cars of the
support races, which slip into the source, are left out.

`overtakes[].track` is `true` when the place was won on the road: neither car was in the pits
or on its in or out lap, it was not the first lap, there was no safety car or red flag, and the
new order still stood when both cars ended the lap. The source reports every flicker of the order,
so a pass that did not last to the end of the lap is not in the list at all, and of several between
the same two cars on one lap only the last one is.

## `data/seasons/<year>.json`: a season put together

Made from the timing files of the races and sprints of the year, and of their qualifyings.

```json
{ "schema": 1, "year": 2025,
  "rounds": [ { "round": 24, "key": "9839", "type": "R", "name": "Abu Dhabi Grand Prix", "circuit": 70,
    "date": "2025-12-07", "winner": "VER", "pole": "VER", "fastest": "LEC", "podium": ["VER", "PIA", "NOR"],
    "margin": 12.594, "leaders": 3, "overtakes": 41, "stops": 26, "sc": 0, "vsc": 0, "red": 0, "rain": false, "dnf": 0 } ],
  "drivers": [ { "code": "NOR", "name": "Lando Norris", "team": "McLaren", "color": "#F47600", "pos": 1, "points": 423,
    "after": [25, 44], "wins": 7, "poles": 7, "podiums": 18, "fastest": 6, "dnf": 2, "led": 600,
    "finishes": [1, 2, null], "grids": [1, 3, 6], "teams": ["McLaren", "McLaren", "McLaren"],
    "status": ["finished", "finished", "dnf"], "quali": [1, 3, 5], "q": [[75.9, 75.4, 75.1], null, null],
    "passes": 40, "lost": 22 } ],
  "teams": [ { "name": "McLaren", "color": "#F47600", "pos": 1, "points": 833, "after": [27, 78],
    "stop": { "median": 2.4, "best": 1.9, "count": 45 } } ],
  "stops": [ { "time": 1.9, "code": "NOR", "team": "McLaren", "round": 16, "lap": 30 } ],
  "tyres": { "SOFT": 1200, "MEDIUM": 9800, "HARD": 11000, "INTERMEDIATE": 900, "WET": 0 } }
```

`after`, `finishes`, `grids`, `teams`, `status`, `quali` and `q` have one entry per row of `rounds`
(races and sprints, in date order), `null` where the driver was not there. `wins`, `poles`, `podiums`, `fastest` and `dnf` count Grands Prix only, as the official
statistics do. `stops` holds the ten fastest of the year. `tyres` counts the laps of races and sprints.

- `teams` holds the team of each race, `team` the last one. `status` is that of the timing file.
- `quali` is the place in the qualifying of that race, before grid penalties: session `Q` for a Grand
  Prix, `SQ` for a sprint. `q` holds the times `[Q1, Q2, Q3]` of the same session. Both are `null`
  when that session is not known.
- `pole` and `poles` go by the first place on the grid; `fastest` leaves out disqualified cars.
- `pos` is worked out from the points, equal points by the better places in Grands Prix.
- `led` counts laps led in races and sprints, `passes` and `lost` places won and lost on the road.
- All figures about stops use only the `kind` `tyres`, so `stops` of a round counts no red flag visits.
- `margin` can be a text such as `"+1 LAP"`. `rain` is `true` when it rained or somebody drove on
  intermediates or wets.
- `null` means that the source does not have it. `leaders` and `overtakes` are `null` when the places are
  unknown on more than a tenth of the laps (none in 2023 to 2026 any more; `led` would lack those laps too).

## `data/history.json`: every Grand Prix since 1950

From Jolpica, for "first since" questions.

```json
{ "schema": 1, "races": [ { "y": 1950, "r": 1, "name": "British Grand Prix", "c": "silverstone",
  "d": "1950-05-13", "win": "farina", "team": "alfa", "grid": 1, "pole": "farina", "podium": ["farina", "fagioli", "reg_parnell"] } ],
  "drivers": { "farina": "Nino Farina" }, "teams": { "alfa": "Alfa Romeo" },
  "champions": { "1950": { "driver": "farina", "team": null } } }
```

## Reading them in the app

All through `ctx.data`; a module never fetches anything itself.

| Call | Gives |
|---|---|
| `calendar()` | `data/calendar.json` |
| `year(y)` | the meetings of any year since 1950, asked from the source when they are not bundled |
| `years()`, `find(key)` | all years; `{ year, meeting, session }` of a key |
| `state(key)` | a promise of `'bundled'`, `'saved'` (loaded earlier on this device) or `'absent'` |
| `timing(key)` | the session, or a `NotLoaded` error when its state is `'absent'` |
| `load(key, { onProgress, signal })` | gets an absent session from the source, saves it, returns it |
| `season(y)`, `history()` | the files above |
| `lap(key, num, n, { onProgress })` | one telemetry lap in the format of DATA-FORMAT.md, saved after the first time |
| `onChange(callback)` | called when a session was saved or removed; returns a function that stops it |

`onProgress({ done, total, wait, text })`: `wait` is the seconds until the free limit of the
source allows the next question, `text` is `{ en, ro }` or `null`. `NotLoaded` (with `.key`) comes from
`app/core/data.js`, `SourceError` (`.status` 404: the source has nothing) from `app/core/polite.js`.

## Telemetry of any lap

`ctx.data.lap(key, num, n)` gives any lap since 2023 in the format of [DATA-FORMAT.md](DATA-FORMAT.md), made by
`app/core/telemetry.js`, a port of `f1fan/align.py` and `keypoints.py` with the same results
(`node tools/compare-telemetry.mjs` proves it on the laps on disk). Three differences:

- Lap 1 of a race or sprint can begin at `s` above 0: on many tracks the grid stands behind the line.
- `placing: { shift, ahead, sectors }` says how the lap was placed.
- `VERSION` in `app/core/laps.js` is saved with every lap. Raise it whenever the calculation changes,
  otherwise devices keep their old laps.

A lap in an address is `<key>-<num>-<lap>` (`9839-4-45`); `<year>-<num>` still means the official
qualifying lap.

## Races before 2023

The same shape with less in it: no tyres, no flags, no telemetry, `t0` and `champ` are `null`. Lap
times and places exist since 1996, pit stops (`lane` only) since 2011. `drivers[].reason` says why a
car stopped ("Gearbox"), `q` holds qualifying times when `has` lists `quali`. `fl` knows only the first
lap and the pits, so laps behind a safety car look clean. In the fifties two drivers could share a
car, so `num` is not unique there. `circuit` is the OpenF1 number when the track has one, otherwise
the name Jolpica uses; `trackId()` in `app/core/data.js` gives one name for both.

## Drawing it

`app/core/plot.js` is the one chart of all pages (axes, cursor, label, keyboard); `app/core/marks.js` has
the signs for tyres, flags, teams and drivers. Their styles are in `app/plot.css`.
