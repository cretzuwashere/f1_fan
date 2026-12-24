# F1 Fan

An open playground for people who take Formula 1 seriously: compare laps from any driver
and any year without waiting for downloads, and see what the numbers cannot say in a table.

The heavy work is done once, ahead of time. Telemetry becomes small files, and the app opens
them instantly, on a phone too.

**Open it: https://cretzuwashere.github.io/f1_fan/**

## Modules

| Module | What it does |
|---|---|
| **Duel** | Two laps, from any driver and either year, race as ghosts on the same track |
| **Battery** | Shows where the 2026 cars slow down at full throttle, next to 2025 |
| **Data** (`f1fan/`) | Downloads the official qualifying lap of every driver and extracts its key points |

More are on the way, one at a time: see the [roadmap](docs/ROADMAP.md).

## Run it on your computer

You need Python 3.11 or newer. There is nothing to install, and the data is already here.

```
python -m http.server 8137
```

Then open http://localhost:8137.

## Refresh the data

```
python -m f1fan fetch --years 2025 2026
python -m f1fan build
```

`fetch` stays under the free limit of OpenF1 (30 requests a minute), so two full seasons take
over an hour. It can be stopped at any time and continues where it left off. `build` works
offline.

## How it is organised

- [docs/DATA-FORMAT.md](docs/DATA-FORMAT.md): every file and field, for the app and for your own scripts
- [docs/MODULES.md](docs/MODULES.md): how to add a module
- [CHANGELOG.md](CHANGELOG.md): what changed, version by version

## Data and credits

The data comes from [OpenF1](https://openf1.org), licensed
[CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/). The files in `data/`
are derived from it and keep the same licence: share them with credit, not for profit.

This is an unofficial fan project. It is not associated with Formula 1 companies. F1, FORMULA 1
and related marks are trademarks of Formula One Licensing B.V.
