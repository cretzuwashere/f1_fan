"""Command line: ``python -m f1fan fetch`` downloads, ``python -m f1fan build`` extracts."""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

from .openf1 import Client, OpenF1Error

ROOT = Path(__file__).resolve().parent.parent


def main(argv=None):
    for stream in (sys.stdout, sys.stderr):
        if hasattr(stream, "reconfigure"):
            stream.reconfigure(encoding="utf-8", line_buffering=True)
    parser = argparse.ArgumentParser(prog="f1fan", description=__doc__)
    parser.add_argument("--cache", type=Path, default=ROOT / ".cache" / "openf1", help="raw answers from OpenF1")
    commands = parser.add_subparsers(dest="command", required=True)

    get = commands.add_parser("fetch", help="download qualifying laps (can be stopped and resumed)")
    get.add_argument("--years", type=int, nargs="+", default=[2025, 2026])
    get.add_argument("--top", type=int, default=99, help="only the first N drivers of each session")

    make = commands.add_parser("build", help="turn the downloaded laps into data/ (works offline)")
    make.add_argument("--years", type=int, nargs="+", default=[2025, 2026])
    make.add_argument("--out", type=Path, default=ROOT / "data")

    args = parser.parse_args(argv)
    try:
        if args.command == "fetch":
            from .fetch import fetch

            fetch(Client(args.cache), args.years, args.top)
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
