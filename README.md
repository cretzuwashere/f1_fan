# F1 Fan

An open playground for people who take Formula 1 seriously: replay any race lap by lap, compare
sessions, drivers and laps from any year without waiting for downloads, and find the stories in
between.

The heavy work is done once, ahead of time. Telemetry becomes small files, and the app opens
them instantly, on a phone too.

**Open it: https://cretzuwashere.github.io/f1_fan/**

## Modules

| Module | What it does |
|---|---|
| **Sessions** | Every season since 1950. What is not here yet is loaded with one click, straight from the source |
| **Race** | A race lap by lap: order, gaps, tyres, pit stops, flags, passes, penalties, team radio, pace |
| **Duel** | Two laps race as ghosts on the same track: any driver, any session since 2023, race laps too |
| **Compare** | Two sessions or two drivers, of any two years: what changed, the biggest difference first |
| **Season** | The title fight, team mates, pit crews, and the standings under other points systems |
| **Battery** | Where the 2026 cars slow down at full throttle, next to any other year |
| **Fun facts** | What nobody asked, but every fan wants to know: of a race, a season, a comparison, or since 1950 |
| **Data** (`f1fan/`, `tools/`) | Download, check and pack the data; key points for your own scripts |

More are on the way, one at a time: see the [roadmap](docs/ROADMAP.md).

## Run it on your computer

You need Python 3.11 or newer. There is nothing to install, and the data is already here.

```
python -m http.server 8137
```

Then open http://localhost:8137.

## Refresh the data

```
python -m f1fan weekends --years 2026
node tools/fetch-jolpica.mjs   # laps and pit stops that OpenF1 lost, for the races in tools/holes.mjs
node tools/build-timing.mjs
node app/core/facts/make-usual.mjs
```

brings laps, tyres, pit stops, flags and results of every session, about ten minutes a season.

```
python -m f1fan fetch --years 2026
python -m f1fan build
```

brings the telemetry of the official qualifying laps, about half an hour a season. Downloads stay
under the free limit of OpenF1 (30 requests a minute), can be stopped at any time and continue
where they left off. Both builds work offline.

## How it is organised

- [docs/TIMING-FORMAT.md](docs/TIMING-FORMAT.md): sessions, seasons and history, and how the app reads them
- [docs/DATA-FORMAT.md](docs/DATA-FORMAT.md): telemetry laps, circuits and key points
- [docs/MODULES.md](docs/MODULES.md): how to add a module
- [CHANGELOG.md](CHANGELOG.md): what changed, version by version

## Data and credits

The data comes from [OpenF1](https://openf1.org) and, for the years before 2023, from
[Jolpica](https://github.com/jolpica/jolpica-f1), both licensed
[CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/). The files in `data/`
are derived from them and keep the same licence: share them with credit, not for profit.
Corner numbers come from [MultiViewer](https://multiviewer.app).

This is an unofficial fan project. It is not associated with Formula 1 companies. F1, FORMULA 1
and related marks are trademarks of Formula One Licensing B.V.
