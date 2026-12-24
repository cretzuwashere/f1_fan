# Roadmap

One module at a time. Each one ships when it works, with its own version.

## Now

- **Data**: official qualifying laps of 2025 and 2026, from OpenF1, as small files.
- **Duel**: any two laps on the same track, racing as ghosts.
- **Battery**: where the 2026 cars slow down with the pedal flat, next to 2025.

## Next, in the order that seems most useful

| Module | What you do with it | Data | Notes |
|---|---|---|---|
| Key point feed | "Pole by 0.012 s, first since…" as ready messages for a phone or a bot | `keypoints.json` | the first automation: check after each session, send once |
| Yellow flags | See whether a lap was ruined by a flag, and what it cost | OpenF1 `race_control` | an earlier FastF1 script did this for one lap; here for every lap |
| Race replay | The whole race on the map, with tyres and gaps | `location`, `position`, `stints` | needs a lighter format than one file per lap |
| Guess the lap | A speed trace without names: which track, which driver? | files that already exist | a game, no new data |
| Tyre stories | Who made the tyres last, stint by stint | `laps`, `stints`, `pit` | correct for fuel, and say how |
| Older seasons | 2023 and 2024 | OpenF1 | `python -m f1fan fetch --years 2023 2024` |

## Sources

| Source | Gives | Condition |
|---|---|---|
| [OpenF1](https://openf1.org) | telemetry, laps, flags, tyres since 2023 | free for past sessions, 30 requests a minute; live data needs a paid plan |
| [Jolpica](https://github.com/jolpica/jolpica-f1) | results and standings since 1950 | free, no telemetry |
| [FastF1](https://github.com/theOehrly/Fast-F1) | official timing feed | since October 2026 it needs an F1TV Access account |

The app depends on OpenF1 only, so nobody needs an account to use it. FastF1 can become an
optional source for people who have F1TV.
