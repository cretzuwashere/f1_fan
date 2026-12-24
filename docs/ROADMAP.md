# Roadmap

One module at a time. Each one ships when it works, with its own version.

## Now

- **Sessions**: every season since 1950, loaded with one click when it is not here.
- **Race**: any session lap by lap, with tyres, stops, flags, passes, radio and pace.
- **Duel**: any two laps on the same track since 2023, racing as ghosts.
- **Compare**: two sessions or two drivers, of any two years.
- **Season**: title fight, team mates, pit crews, "What if".
- **Battery**: where the cars slow down with the pedal flat, any two years.
- **Fun facts**: about a race, a season, a comparison, a driver, a team, a track.

## Next, in the order that seems most useful

| Module | What you do with it | Data | Notes |
|---|---|---|---|
| Race on the map | All cars move on the track, with tyres and gaps | `location` | needs a lighter format than one file per lap |
| Key point feed | "Pole by 0.012 s, first since…" as ready messages for a phone or a bot | `keypoints.json`, `timing/` | the first automation: check after each session, send once |
| Guess the lap | A speed trace without names: which track, which driver? | files that already exist | a game, no new data |
| Filling the holes | Miami 2025 laps 2 to 25, pit lists of early 2023 | Jolpica | check that both sources agree where both have data |

## Sources

| Source | Gives | Condition |
|---|---|---|
| [OpenF1](https://openf1.org) | telemetry, laps, flags, tyres since 2023 | free for past sessions, 30 requests a minute; live data needs a paid plan |
| [Jolpica](https://github.com/jolpica/jolpica-f1) | results and standings since 1950 | free, no telemetry |
| [FastF1](https://github.com/theOehrly/Fast-F1) | official timing feed | since October 2026 it needs an F1TV Access account |

The app needs only OpenF1 and Jolpica, so nobody needs an account to use it. FastF1 can become an
optional source for people who have F1TV.
