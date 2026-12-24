# Changelog

Versions follow [semantic versioning](https://semver.org). Until 1.0.0 the data format may change.

## 0.9.0 - 2026-12-24

- The holes of OpenF1 are filled from Jolpica in 36 races: 461 lost laps, 53 lap times, the time in the
  pit lane of 225 visits. Miami 2025 is whole again, the first six Grands Prix of 2023 have their pit
  stops. The Race page says what was filled in.
- Compared first, where both sources have data: 1,127 pit stops agree within 0.1 s, and the laps of
  five whole races to the thousandth, except lap 1, which OpenF1 counts a few tenths longer, and the
  wrong rows named below.
- Wrong until now, and put right: "lap 1" of Miami 2025 was lap 24 or 25; one lap of Zandvoort 2026
  held two; Tsunoda never led Suzuka 2024; red flag visits of Melbourne 2023 counted as tyre stops.

## 0.8.0 - 2026-12-24

- Telemetry of every qualifying since 2023: 93 sessions, 1,872 laps, 92 poles equal to Jolpica in
  driver and time (for Miami 2025 Jolpica has no time). Duel opens these laps at once.
- Battery reaches back to 2023. The usual worst loss at full throttle is 0 km/h in 2023, 2024 and
  2025, and 28 km/h in 2026 (median of the dry qualifyings of each year).
- The map of Suzuka 2023 and 2024, which the source draws up to 30 m away, is moved into place.

## 0.7.0 - 2026-12-24

- Fun facts: 237 kinds, worked out of the data, for a race, a weekend session, a season, two races
  next to each other, a driver, a team, a track, or everything since 1950. Five lights show how
  rare a fact is. Where data is missing, the fact is missing too.

## 0.6.1 - 2026-12-24

- Track temperatures that the source got wrong are left out: lost readings that said 0 degrees, and
  three sessions of São Paulo 2026 in which the sensor jumped between two levels.

## 0.6.0 - 2026-12-24

- Compare: two sessions or two drivers, of any two years. The biggest change comes first, in
  words, and a short note says when a comparison is not fair (rain, other tyres, safety car).
- Season: the title fight round by round, results, team mates, pit crews, two seasons side by
  side, and "What if" with the points systems of other times. Smaller pages back to 1950.

## 0.5.0 - 2026-12-24

- Duel: any lap of any session since 2023, race laps included, in about a second.
- Corner numbers on the map and on the charts.
- Battery: choose the two years.
- Baku 2025 qualifying is in. The source has no laps for it, so they were found in the telemetry
  by the moments the cars crossed the line; all 19 are within 0.07 s of the official time.
- Two laps that stood up to 3 s beside their true place are fixed.

## 0.4.0 - 2026-12-24

- Sessions: every season since 1950, with a button that loads a session, a weekend or a whole
  season straight from the source and keeps it on the device.
- All 480 sessions of 2023 to 2026 are already here: practice, sprint, qualifying, race, testing.
- Race: replay any session lap by lap, with order, gaps, tyres, pit stops, flags, passes,
  penalties, weather, pace, championship and team radio.
- Holes of the source stay visible as holes: Miami 2025 has no laps 2 to 25, the time standing
  still in the pits exists only since Austin 2024.

## 0.3.2 - 2026-12-24

- After an update of the site, the app no longer mixes new lists with old laps kept by the
  browser.

## 0.3.1 - 2026-12-24

- The app is online: https://cretzuwashere.github.io/f1_fan/
- The whole field is in, not only the first ten: 949 laps, up from 529. A few drivers are
  missing where OpenF1 has no official lap for them. The top speed of a session now looks at
  all drivers; the Battery figures are unchanged.
- Baku 2025 is still missing at the source.

## 0.3.0 - 2026-12-24

- Battery: where the 2026 cars slow down with the pedal flat, circuit by circuit and driver by
  driver, next to 2025. Wet sessions are marked and left out of the season figure.

## 0.2.0 - 2026-12-24

- The app: a static page in Romanian and English that opens any lap at once.
- Duel: two laps from any driver and either year race each other as ghosts on the same track,
  with the gap, speed, gears and pedals. Every view has its own link.

## 0.1.0 - 2026-12-24

- Downloader for the official qualifying lap of every driver, from OpenF1. It respects the free
  limit, keeps every answer on disk and continues after an interruption.
- Key points of every lap: top speed, time at full throttle, on the brake and coasting, and the
  places where the car slows down at full throttle.
- Every lap of a circuit, from any year, is placed on the same line, tied to the official
  sector times. Stretches without telemetry are marked, never passed off as real.
- `keypoints.json` and `keypoints.csv`: one line per session, next to the same circuit a year
  earlier, for spreadsheets and automations.
- Data for the 2025 and 2026 seasons. Baku 2025 is missing at the source for now.
