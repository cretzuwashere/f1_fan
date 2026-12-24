# Data

Made by `python -m f1fan build` (`index.json`, `circuits/`, `sessions/`, `keypoints.*`),
`node tools/build-timing.mjs` (`calendar.json`, `timing/`, `seasons/`) and
`node tools/build-history.mjs` (`history.json`); do not edit by hand. The fields are explained in
[docs/DATA-FORMAT.md](../docs/DATA-FORMAT.md) and [docs/TIMING-FORMAT.md](../docs/TIMING-FORMAT.md).

Derived from [OpenF1](https://openf1.org) and [Jolpica](https://github.com/jolpica/jolpica-f1)
(`history.json`, and the entries named by `filled` in `timing/`) and shared under the same licence,
[CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/): give credit, no
commercial use, same licence for what you make from it. Changes made to the original:
laps placed on one line per circuit, clocks corrected, gaps marked, key points added.

Corner numbers and pit stop losses in `circuits/` come from
[MultiViewer](https://multiviewer.app).
