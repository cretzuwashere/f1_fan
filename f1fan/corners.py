"""Corner numbers and pit stop losses, from the map service of MultiViewer.

FastF1 takes its corners from the same place, and every OpenF1 meeting links to it
(``circuit_info_url``). The places are in the frame of the OpenF1 locations, so all that is
left to do is to put them on the reference line. The answer for a year is often an older map
of the same circuit; which one it is stands in its ``year``.
"""

from __future__ import annotations

from math import hypot

BASE = "https://api.multiviewer.app/api/v1/circuits/"

# A corner may be this far beside the reference line, and this far along it from the place
# the source gives itself. The second one keeps Suzuka's crossing apart.
MAX_OFFLINE = 40.0
SEARCH = 250.0
LOSSES = ("normal", "sc", "vsc")


def cached(client, circuit):
    """The answer that was downloaded before, or ``None``."""
    return client.get(f"multiviewer/{circuit}", "") if client.has(f"multiviewer/{circuit}") else None


def fetch_corners(client, circuits, log=print):
    """``circuits`` maps a circuit key to the newest year with laps. One question for each."""
    for circuit, year in sorted(circuits.items()):
        answer = client.get(f"multiviewer/{circuit}", f"{circuit}/{year}", keep_empty=False)
        if answer:
            log(f"corners {circuit} {answer.get('circuitName')}: {len(answer['corners'])}, map of {answer.get('year')}")
        else:
            log(f"corners {circuit}: none")
    log(f"done, {client.requests} requests")


def _nearest(line, x, y, near):
    """``(place, distance from the line)`` of the closest point of the line around ``near``."""
    best = None
    count = len(line.x)
    for i in range(int((near - SEARCH) // line.step), int((near + SEARCH) // line.step) + 1):
        ax, ay = line.x[i % count], line.y[i % count]
        dx, dy = line.x[(i + 1) % count] - ax, line.y[(i + 1) % count] - ay
        part = min(1.0, max(0.0, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy)))
        off = hypot(x - ax - part * dx, y - ay - part * dy)
        if best is None or off < best[1]:
            best = ((i + part) * line.step, off)
    return best


def on_line(answer, line):
    """The corners of a circuit file, in driving order. One that is not on the line is left out."""
    found = []
    for corner in answer.get("corners") or []:
        spot = corner["trackPosition"]
        place, off = _nearest(line, spot["x"] / 10, spot["y"] / 10, corner["length"] / 10)
        if off <= MAX_OFFLINE:
            s = round(place / line.length * 10000) % 10000
            found.append({"n": corner["number"], "letter": corner.get("letter") or "", "s": s})
    return sorted(found, key=lambda c: c["s"])


def pit_loss(answer):
    """Seconds lost by a pit stop: in a normal race, behind the safety car, under a virtual one."""
    values = answer.get("pitLoss") or {}
    try:
        return {name: float(values[name]) for name in LOSSES}
    except (KeyError, TypeError, ValueError):
        return None


def extras(answer, line):
    """The fields to add to a circuit file."""
    if not answer:
        return {}
    fields = {"corners": on_line(answer, line)}
    losses = pit_loss(answer)
    return fields | ({"pitLoss": losses} if losses else {})