# Changelog

Versions follow [semantic versioning](https://semver.org). Until 1.0.0 the data format may change.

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
