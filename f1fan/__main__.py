"""Command line: ``python -m f1fan fetch`` downloads, ``python -m f1fan build`` extracts."""

from __future__ import annotations

import argparse
import json
import sys
from datetime import date
from pathlib import Path

from .openf1 import Client, OpenF1Error

# OpenF1 has data since 2023.
YEARS = list(range(2023, date.today().year + 1))
ROOT = Path(__file__).resolve().parent.parent


def main(argv=None):
    for stream in (sys.stdout, sys.stderr):
        if hasattr(stream, "reconfigure"):
            stream.reconfigure(encoding="utf-8", line_buffering=True)
    parser = argparse.ArgumentParser(prog="f1fan", description=__doc__)
    parser.add_argument("--cache", type=Path, default=ROOT / ".cache" / "openf1", help="raw answers from OpenF1")
    commands = parser.add_subparsers(dest="command", required=True)

    get = commands.add_parser("fetch", help="download qualifying laps (can be stopped and resumed)")
    get.add_argument("--years", type=int, nargs="+", default=YEARS)
    get.add_argument("--top", type=int, default=99, help="only the first N drivers of each session")

    week = commands.add_parser("weekends", help="download timing, tyres, pit stops and flags of every session")
    week.add_argument("--years", type=int, nargs="+", default=YEARS)

    commands.add_parser("corners", help="download corner numbers, once for every circuit in data/")

    make = commands.add_parser("build", help="turn the downloaded laps into data/ (works offline)")
    make.add_argument("--years", type=int, nargs="+", default=YEARS)
    make.add_argument("--out", type=Path, default=ROOT / "data")

    args = parser.parse_args(argv)
    try:
        if args.command == "fetch":
            from .fetch import fetch

            fetch(Client(args.cache), args.years, args.top, circuits=ROOT / "data" / "circuits")
        elif args.command == "weekends":
            from .fetch import fetch_weekends

            fetch_weekends(Client(args.cache), args.years)
        elif args.command == "corners":
            from .corners import BASE, fetch_corners

            index = json.loads((ROOT / "data" / "index.json").read_text(encoding="utf-8"))
            newest = {}
            for session in index["sessions"]:
                newest[session["circuit"]] = max(session["year"], newest.get(session["circuit"], 0))
            fetch_corners(Client(args.cache, base=BASE), newest)
        else:
            from .build import build

            build(Client(args.cache, offline=True), args.years, args.out)
    except OpenF1Error as error:
        print(f"OpenF1: {error}", file=sys.stderr)
        return 1
    except KeyboardInterrupt:
        print("stopped; run the same command again to continue", file=sys.stderr)
        return 130
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
