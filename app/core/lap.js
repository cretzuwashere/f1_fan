// Everything that is worked out from a lap: where a car is at a time, when it was at a
// place, and the gap between two laps. No DOM here, so all of it is tested with Node.

export const END = 10000;

/** Prepares a lap from a session file. Times become seconds. */
export function makeLap(raw, session) {
  const n = Math.min(raw.t.length, raw.s.length);
  const t = Float64Array.from(raw.t.slice(0, n), (value) => value / 100);
  const s = Float64Array.from(raw.s.slice(0, n));
  // Samples are rounded to 0.01 s but the lap time has thousandths. Without this the gap
  // on the finish line would not equal the difference of the two lap times.
  if (Number.isFinite(raw.time) && n > 1 && raw.time > t[n - 2]) t[n - 1] = raw.time;
  return { ...raw, t, s, n, year: session.year, date: session.date, session: session.id };
}

/** Index i with list[i] <= x < list[i + 1], kept inside the list. */
export function indexAt(list, x) {
  let low = 0;
  let high = list.length - 1;
  while (high - low > 1) {
    const middle = (low + high) >> 1;
    if (list[middle] <= x) low = middle;
    else high = middle;
  }
  return low;
}

function interpolate(xs, ys, x) {
  const last = xs.length - 1;
  if (x <= xs[0]) return ys[0];
  if (x >= xs[last]) return ys[last];
  const i = indexAt(xs, x);
  const width = xs[i + 1] - xs[i];
  return width > 0 ? ys[i] + ((ys[i + 1] - ys[i]) * (x - xs[i])) / width : ys[i + 1];
}

/** Seconds since the start of the lap when the car passes place s. */
export const timeAt = (lap, s) => interpolate(lap.s, lap.t, s);

/** Place on the ruler after `time` seconds. A finished car waits on the line. */
export const placeAt = (lap, time) => interpolate(lap.t, lap.s, time);

/** Positive: lap a got there first, so a is ahead. */
export const gapAt = (a, b, s) => timeAt(b, s) - timeAt(a, s);

/**
 * The race clock and the shared cursor are two views of one moment. The cursor stands
 * where the car behind is now, the last place that both cars have already passed, so the
 * gap there is a fact and not a forecast.
 */
export const cursorAt = (a, b, time) => Math.min(placeAt(a, time), placeAt(b, time));
export const clockAt = (a, b, s) => Math.max(timeAt(a, s), timeAt(b, s));

/** True where the segment that starts at sample i has no real telemetry. */
export function isMissing(lap, i) {
  const next = Math.min(i + 1, lap.n - 1);
  return lap.ok?.[i] === 0 || lap.ok?.[next] === 0 || lap.v[i] == null || lap.v[next] == null;
}

/** What the car was doing at place s, or null where it sent nothing. */
export function telemetryAt(lap, s) {
  const i = indexAt(lap.s, s);
  if (isMissing(lap, i)) return null;
  const width = lap.s[i + 1] - lap.s[i];
  const part = width > 0 ? Math.min(1, Math.max(0, (s - lap.s[i]) / width)) : 0;
  const nearest = part < 0.5 ? i : i + 1;
  return {
    speed: lap.v[i] + (lap.v[i + 1] - lap.v[i]) * part,
    // Gear and brake are switches: a value halfway between two samples does not exist.
    throttle: lap.th?.[nearest] ?? null,
    brake: lap.br?.[nearest] ?? null,
    gear: lap.g?.[nearest] ?? null,
  };
}

/** Joins neighbouring segments that pass the test into [from, to] places. */
export function stretches(lap, test) {
  const found = [];
  for (let i = 0; i < lap.n - 1; i += 1) {
    if (!test(i)) continue;
    const last = found[found.length - 1];
    if (last && last[1] === lap.s[i]) last[1] = lap.s[i + 1];
    else found.push([lap.s[i], lap.s[i + 1]]);
  }
  return found;
}

export const missingStretches = (lap) => stretches(lap, (i) => isMissing(lap, i));
export const brakeStretches = (lap) => stretches(lap, (i) => !isMissing(lap, i) && lap.br?.[i] === 1);

/** Where the first two sectors end, found from the sector times. Empty when unknown. */
export function sectorEnds(lap) {
  const [first, second] = lap.sectors || [];
  if (!(first > 0) || !(second > 0) || first + second >= lap.time) return [];
  return [placeAt(lap, first), placeAt(lap, first + second)];
}

/** The gap at evenly spaced places between two points of the lap. */
export function gapSeries(a, b, from = 0, to = END, steps = 400) {
  return Array.from({ length: steps + 1 }, (_, i) => {
    const s = from + ((to - from) * i) / steps;
    return [s, gapAt(a, b, s)];
  });
}

/** The fade that cost the most speed, or null. */
export function worstFade(lap) {
  const drop = (fade) => fade.v0 - fade.v1;
  return (lap.key?.fades || []).reduce((worst, fade) => (!worst || drop(fade) > drop(worst) ? fade : worst), null);
}

/** A clean lap as DATA-FORMAT.md defines it: under 5% lost, no yellow flag. */
export const isClean = (lap) => (lap.lost ?? 0) < 0.05 && !lap.yellow;

/**
 * How many of these laps fade at each part of the track, 0 to 1. One lap proves little;
 * a place where nine of ten cars slow down flat out does.
 */
export function fadeShare(laps, bins = 250) {
  const counts = new Array(bins).fill(0);
  for (const lap of laps) {
    for (let bin = 0; bin < bins; bin += 1) {
      const s = ((bin + 0.5) / bins) * END;
      if ((lap.key?.fades || []).some((fade) => fade.s0 <= s && s < fade.s1)) counts[bin] += 1;
    }
  }
  return counts.map((count) => (laps.length ? count / laps.length : 0));
}

/** Turns equal neighbours of fadeShare into stretches: [{ s0, s1, share }]. */
export function shareStretches(shares) {
  const found = [];
  shares.forEach((share, bin) => {
    const s0 = (bin / shares.length) * END;
    const s1 = ((bin + 1) / shares.length) * END;
    const last = found[found.length - 1];
    if (last && last.share === share && last.s1 === s0) last.s1 = s1;
    else if (share > 0) found.push({ s0, s1, share });
  });
  return found;
}
