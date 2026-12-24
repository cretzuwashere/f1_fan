"""Boil a lap down to a few numbers, and a session down to one line.

Everything here is computed from the arrays that go into the session file, so anybody can
repeat it from the published data.

How a fade is found
-------------------
1. Take every unbroken run of samples with the pedal flat and no brake.
2. Inside a run, walk from peak to trough. The speed has turned once it is ``TURN`` away
   from the last peak or trough. Only the way down counts, never the time spent winning
   the speed back.
3. Keep the falls of at least ``MIN_FADE``.

Why these values (229 laps from 2025 and 258 from 2026):

``FULL_THROTTLE`` 98
    Some cars never report 100. Hamilton's 2026 Mexico lap reads 99 for 47 of its 121
    full-throttle samples.
``TURN`` 3 km/h
    Speeds are whole numbers and wobble by 1 or 2 (330 330 328 330 328 in Monza), so a
    change of direction needs 3.
``MIN_FADE`` 4 km/h
    A fall of exactly 3 may still be wobble. The totals for 3, 4 and 5 are nearly the
    same, so the result does not hang on the exact value.
``BRAKING_RATE`` 45 km/h per second
    Tells brakes from a fade when the pedal channels lag behind the speed. The strongest
    fades of 2026 lose 15 to 25, single steps reach 40 because sample times are uneven,
    and braking from speed loses well over 60. It hardly ever matters: in 2025 only 32 of
    1221 runs that end at the brakes lose more than 10 in their last step.
``BRIDGE`` 1.3 s
    About twice a lap the feed skips roughly a second. Breaking every run there would cut
    many fades in half (Spielberg 2026, #63: 9 instead of 20 km/h). In laps without a
    skip, two flat samples 0.8 to 1.3 s apart with a fall between them hid a lift in
    1.5 cases of 100, so a skip this short is bridged. Anything longer, and every
    sample marked as lost (``ok`` 0), breaks the run: no fade is ever seen across it.
"""

from __future__ import annotations

from statistics import median

FULL_THROTTLE = 98
NO_THROTTLE = 5
TURN = 3
MIN_FADE = 4
BRAKING_RATE = 45
BRIDGE = 1.3

# The feed's usual step, and the step from which time counts as missing.
USUAL_STEP = 0.24
LONG_STEP = 0.5

# A clean lap: hardly any telemetry missing and no yellow flag.
CLEAN_LOST = 0.05
CLEAN_LAPS = 3
TOP = 10

CSV_COLUMNS = (
    "id", "year", "circuit", "name", "date",
    "pole_code", "pole_name", "pole_team", "pole_time", "gapP2",
    "vmax_code", "vmax_speed",
    "rain", "sample", "fade_time", "fade_loss", "fade_sum", "full", "coast",
    "previous_id", "previous_rain", "previous_sample", "previous_poleDelta", "previous_vmaxDelta",
    "previous_fade_time", "previous_fade_loss", "previous_fade_sum", "previous_full", "previous_coast",
)  # fmt: skip


# ---- one lap -----------------------------------------------------------------------------


def lost_share(lap):
    """Share of the lap without telemetry: what is missing beyond the usual step."""
    t, total = lap["t"], lap["t"][-1]
    good = [i for i, ok in enumerate(lap["ok"]) if ok]
    if not good:
        return 1.0
    missing = t[good[0]] + total - t[good[-1]]
    for a, b in zip(good, good[1:]):
        step = t[b] - t[a]
        if b > a + 1 or step > LONG_STEP * 100:
            missing += max(0, step - USUAL_STEP * 100)
    return round(missing / total, 3)


def _loss_rate(lap, a, b):
    """Speed lost between two samples, in km/h per second."""
    return (lap["v"][a] - lap["v"][b]) * 100 / (lap["t"][b] - lap["t"][a])


def _is_break(lap, a, b):
    """Could the driver have lifted or braked between these two neighbours, unseen?"""
    step = (lap["t"][b] - lap["t"][a]) / 100
    return step > BRIDGE or (step > LONG_STEP and _loss_rate(lap, a, b) > BRAKING_RATE)


def full_runs(lap):
    """Lists of neighbouring samples with the pedal flat, no brake and telemetry all along."""
    runs, run = [], []
    for i in range(len(lap["t"])):
        flat = lap["ok"][i] and lap["th"][i] >= FULL_THROTTLE and not lap["br"][i]
        if run and (not flat or _is_break(lap, i - 1, i)):
            runs.append(run)
            run = []
        if flat:
            run.append(i)
    if run:
        runs.append(run)
    # The speed can show the brakes one sample before the pedals do.
    for run in runs:
        while len(run) > 1 and _loss_rate(lap, run[-2], run[-1]) > BRAKING_RATE:
            run.pop()
    return runs


def fades(lap):
    """Pairs of sample numbers: the last moment at the peak, the first at the bottom."""
    v, found = lap["v"], []
    for run in full_runs(lap):
        peak, trough = run[0], None
        for i in run[1:]:
            if trough is None:
                if v[i] >= v[peak]:
                    peak = i
                elif v[peak] - v[i] >= TURN:
                    trough = i
            elif v[i] < v[trough]:
                trough = i
            elif v[i] - v[trough] >= TURN:
                found.append((peak, trough))
                peak, trough = i, None
        if trough is not None:
            found.append((peak, trough))
    return [(a, b) for a, b in found if v[a] - v[b] >= MIN_FADE]


def _seconds(lap, wanted):
    """Time in samples that satisfy ``wanted``, and measured time in all.

    Every sample stands for half of the step before it and half of the step after it.
    """
    t, chosen, measured = lap["t"], 0, 0
    for i in range(1, len(t)):
        half = (t[i] - t[i - 1]) / 200
        for j in (i - 1, i):
            if lap["ok"][j]:
                measured += half
                chosen += half if wanted(lap["th"][j], lap["br"][j]) else 0
    return chosen, measured


def lap_key(lap):
    """The ``key`` object of the contract.

    ``full`` and ``brake`` are shares of the measured time. That is the lap time when
    nothing is missing, and the fairer guess when something is.
    """
    good = [i for i, ok in enumerate(lap["ok"]) if ok]
    fastest = max(good, key=lambda i: lap["v"][i])
    slowest = min(good, key=lambda i: lap["v"][i])
    full, measured = _seconds(lap, lambda th, br: th >= FULL_THROTTLE and not br)
    brake, _ = _seconds(lap, lambda th, br: br)
    coast, _ = _seconds(lap, lambda th, br: th < NO_THROTTLE and not br)
    spots = [
        {
            "s0": lap["s"][a],
            "s1": lap["s"][b],
            "t0": lap["t"][a] / 100,
            "t1": lap["t"][b] / 100,
            "v0": lap["v"][a],
            "v1": lap["v"][b],
        }
        for a, b in fades(lap)
    ]
    losses = [spot["v0"] - spot["v1"] for spot in spots]
    return {
        "vmax": lap["v"][fastest],
        "vmaxS": lap["s"][fastest],
        "vmin": lap["v"][slowest],
        "vminS": lap["s"][slowest],
        "full": round(full / measured, 3),
        "brake": round(brake / measured, 3),
        "coast": round(coast, 2),
        "fades": spots,
        "fadeTime": round(sum(spot["t1"] - spot["t0"] for spot in spots), 2),
        "fadeLoss": max(losses, default=0),
        "fadeSum": sum(losses),
    }


# ---- one session -------------------------------------------------------------------------


def is_clean(lap):
    return lap["lost"] < CLEAN_LOST and not lap["yellow"]


def session_row(session, name, pole, gap):
    """One line of ``keypoints.json``, still without ``previous``."""
    laps = session["laps"]
    clean = [lap["key"] for lap in laps if lap["pos"] <= TOP and is_clean(lap)]
    fastest = max(laps, key=lambda lap: lap["key"]["vmax"])

    def middle(field, digits):
        return round(median(key[field] for key in clean), digits) if len(clean) >= CLEAN_LAPS else None

    return {
        "id": session["id"],
        "year": session["year"],
        "circuit": session["circuit"],
        "name": name,
        "date": session["date"],
        "pole": pole and {k: pole[k] for k in ("code", "name", "team", "time")},
        "gapP2": gap,
        "vmax": {"code": fastest["code"], "speed": fastest["key"]["vmax"]},
        "rain": session["weather"]["rain"],
        "sample": len(clean),
        "fade": {"time": middle("fadeTime", 2), "loss": middle("fadeLoss", 1), "sum": middle("fadeSum", 1)},
        "full": middle("full", 3),
        "coast": middle("coast", 2),
    }


def with_previous(rows):
    """Add the same circuit one year earlier to every row. Differences are new minus old."""
    known = {(row["circuit"], row["year"]): row for row in rows}
    result = []
    for row in rows:
        old = known.get((row["circuit"], row["year"] - 1))
        previous = None
        if old:
            both = row["pole"] and old["pole"]
            previous = {
                "id": old["id"],
                "rain": old["rain"],
                "sample": old["sample"],
                "poleDelta": round(row["pole"]["time"] - old["pole"]["time"], 3) if both else None,
                "vmaxDelta": row["vmax"]["speed"] - old["vmax"]["speed"],
                "fade": old["fade"],
                "full": old["full"],
                "coast": old["coast"],
            }
        result.append({**row, "previous": previous})
    return result
