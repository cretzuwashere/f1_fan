// Turns the raw telemetry of one lap into a lap as DATA-FORMAT.md describes it.
//
// This is f1fan/align.py, the lap half of f1fan/build.py and f1fan/keypoints.py in JavaScript,
// so that the page can fetch any lap by itself. The reasons behind every number are written
// down there. A lap made here and one made there are the same, which is checked by
// `node tools/compare-telemetry.mjs`; change both or none.
//
// Units are metres, seconds and km/h. No DOM and no network here.

const PEDAL_MAX = 100;
const STALE_SAMPLES = 2;
const MIN_SAMPLES = 100;
const MIN_LOCATIONS = 40;

const SEARCH = 60;
const SEARCH_GROWTH = 0.3;
const MAX_OFFLINE = 15;
const ALONG_WEIGHT = 0.2;
const SMOOTH = 3;
const GLITCH = 20;
const GLITCH_WINDOW = 6;
const CORNER_SPEED = 180;
const CORNER_REACH = 60;
const MAP_OFFSET = { least: 12, corners: 3, agree: 0.8 };
// The corners of one lap alone say it less clearly: among 373 laps without an offset the worst
// looks like 14.9 m. These limits find it in 15 of the 20 laps of Shanghai 2025.
const MAP_OFFSET_ONE_LAP = { least: 15, corners: 5, agree: 1 };
const CLOCK_WINDOW = 1.4;
const CLOCK_SEARCH = 150;
const USUAL_SHIFT = 0.35;
const MAX_SHIFT = 1.7;
const SAME_SHIFT = 0.15;
const MAX_PIN = 25;

const FULL_THROTTLE = 98;
const NO_THROTTLE = 5;
const TURN = 3;
const MIN_FADE = 4;
const BRAKING_RATE = 45;
const BRIDGE = 1.3;
const USUAL_STEP = 0.24;
const LONG_STEP = 0.5;

/** Seconds of telemetry needed before and after the lap, so its two ends can be interpolated. */
export const PADDING = 1.5;

// Where a car can stand at the start of a race, in metres. The grid is 200 m long, and on many
// circuits the race starts at a line of its own, up to 310 m behind the finish line (Monza).
const GRID_FROM = -300;
const GRID_TO = 400;

// ---- numbers, the way Python has them -------------------------------------------------------

/** Rounds like Python's round(): an exact half goes to the even neighbour. */
export function round(value, digits = 0) {
  const doubled = value * 2 ** (digits + 1);
  const isHalf = Number.isInteger(doubled) && doubled % 2 !== 0;
  if (!isHalf) return Number(value.toFixed(digits)) + 0;
  const power = 10 ** digits;
  const low = Math.floor(value * power);
  return (low % 2 === 0 ? low : low + 1) / power + 0;
}

export function median(values) {
  const sorted = [...values].sort((p, q) => p - q);
  const half = sorted.length >> 1;
  return sorted.length % 2 ? sorted[half] : (sorted[half - 1] + sorted[half]) / 2;
}

const hypot = (x, y) => Math.sqrt(x * x + y * y);

/** How many numbers of a sorted list are below x (`left`), or not above it (`right`). */
function bisect(list, x, right) {
  let low = 0;
  let high = list.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (right ? list[middle] <= x : list[middle] < x) low = middle + 1;
    else high = middle;
  }
  return low;
}

/** Linear interpolation, flat beyond both ends. */
export function interpolate(xs, ys, x) {
  const i = bisect(xs, x, true);
  if (i === 0) return ys[0];
  if (i === xs.length) return ys[ys.length - 1];
  return ys[i - 1] + ((ys[i] - ys[i - 1]) * (x - xs[i - 1])) / (xs[i] - xs[i - 1]);
}

/** Microseconds since 1970: Date keeps only thousandths, and the source has more. */
export function micros(stamp) {
  const match = /^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d)(?:\.(\d{1,6})\d*)?(Z|[+-]\d\d:?\d\d)?$/.exec(stamp);
  if (!match) throw new Error(`not a moment: ${stamp}`);
  return Date.parse(match[1] + (match[3] || 'Z')) * 1000 + Number((match[2] || '').padEnd(6, '0'));
}

// ---- the line of the circuit ----------------------------------------------------------------

/**
 * The line of a circuit file. `ahead`: how many metres further than the truth the locations
 * read (see mapOffset).
 */
export function makeLine(circuit, ahead = 0) {
  return { x: circuit.x, y: circuit.y, length: circuit.length, step: circuit.length / circuit.x.length, ahead };
}

/**
 * The best place for a point within `reach` metres of `near`: { place, off } or null. Places
 * are not wrapped: just before the start is negative, just after the finish is over length.
 */
export function project(line, px, py, near, reach) {
  const { x, y, step } = line;
  const count = x.length;
  const middle = near + line.ahead;
  let best = null;
  let least = Infinity;
  for (let i = Math.floor((middle - reach) / step); i <= Math.floor((middle + reach) / step); i += 1) {
    const from = ((i % count) + count) % count;
    const to = (from + 1) % count;
    const dx = x[to] - x[from];
    const dy = y[to] - y[from];
    const square = dx * dx + dy * dy;
    const raw = square ? ((px - x[from]) * dx + (py - y[from]) * dy) / square : 0;
    const part = Math.min(1, Math.max(0, raw));
    const off = hypot(px - x[from] - part * dx, py - y[from] - part * dy);
    const place = (i + part) * step;
    const cost = off * off + (ALONG_WEIGHT * (place - middle)) ** 2;
    if (cost < least) {
      least = cost;
      best = { place, off };
    }
  }
  if (!best || best.off > MAX_OFFLINE) return null;
  return { place: best.place - line.ahead, off: best.off };
}

// ---- raw rows -------------------------------------------------------------------------------

/**
 * [t, v, th, br, g, ok] for every row, a little before and after the lap included, or null
 * when there is too little. Repeated rows say nothing new and are dropped; what the car did
 * not send gets ok 0 and values from both sides.
 */
export function carSamples(rows, start) {
  const byTime = new Map(rows.map((row) => [(micros(row.date) - start) / 1e6, row]));
  const raw = [];
  let last = null;
  let frozen = null;
  let stale = 0;
  for (const t of [...byTime.keys()].sort((p, q) => p - q)) {
    const row = byTime.get(t);
    const v = row.speed ?? null;
    const th = row.throttle ?? null;
    const br = row.brake ?? null;
    const g = row.n_gear ?? null;
    let ok = v !== null && th !== null && br !== null && th <= PEDAL_MAX && br <= PEDAL_MAX;
    if (ok) {
      const state = [row.rpm ?? null, v, th, br, g].join();
      if (state === last && row.rpm) continue;
      last = state;
      if (stale && v === frozen) {
        ok = false;
        stale -= 1;
      } else {
        stale = 0;
      }
    } else {
      frozen = v;
      stale = STALE_SAMPLES;
    }
    raw.push([t, v, th, br ? 1 : 0, g, ok ? 1 : 0]);
  }
  if (raw.filter((sample) => sample[5]).length < MIN_SAMPLES) return null;

  const samples = [];
  for (const sample of raw) {
    const before = samples[samples.length - 1];
    if (before && sample[0] - before[0] > BRIDGE) samples.push([(sample[0] + before[0]) / 2, 0, 0, 0, 0, 0]);
    samples.push(sample);
  }
  fill(samples);
  return samples;
}

/** Replaces the frozen values of lost samples, in place. */
function fill(samples) {
  const good = samples.flatMap((sample, i) => (sample[5] ? [i] : []));
  let after = 0;
  samples.forEach((sample, i) => {
    if (sample[5]) return;
    while (after < good.length && good[after] < i) after += 1;
    const right = samples[good[Math.min(after, good.length - 1)]];
    const left = after ? samples[good[after - 1]] : right;
    const span = right[0] - left[0];
    const part = span ? (sample[0] - left[0]) / span : 0;
    const near = part < 0.5 ? left : right;
    sample[1] = left[1] + (right[1] - left[1]) * part;
    [sample[2], sample[3], sample[4]] = [near[2], near[3], near[4]];
  });
}

/** A sample at any moment: speed in between, pedals and gear from the nearest one. */
function sampleAt(samples, t) {
  const after = samples.find((sample) => sample[0] >= t);
  const before = samples.findLast((sample) => sample[0] <= t);
  if (!after || !before) {
    const only = after || before;
    return [t, only[1], only[2], only[3], only[4], only[5] && Math.abs(only[0] - t) <= BRIDGE ? 1 : 0];
  }
  const span = after[0] - before[0];
  const part = span ? (t - before[0]) / span : 0;
  const near = part < 0.5 ? before : after;
  return [t, before[1] + (after[1] - before[1]) * part, near[2], near[3], near[4], before[5] && after[5] ? 1 : 0];
}

/** The samples of the lap alone, from exactly 0 to exactly the lap time. */
export function cutLap(samples, shift, time) {
  const moved = samples.map(([t, ...rest]) => [t + shift, ...rest]);
  return [
    sampleAt(moved, 0),
    ...moved.filter((sample) => sample[0] > 0.02 && sample[0] < time - 0.02),
    sampleAt(moved, time),
  ];
}

/** [t, x, y] in seconds and metres. */
export function locationRows(rows, start) {
  return rows
    .filter((row) => row.x != null && row.y != null)
    .map((row) => [(micros(row.date) - start) / 1e6, row.x / 10, row.y / 10]);
}

/** Without the zeros and repeats that are sent when the position is unknown. */
export function cleanLocations(rows) {
  const good = [];
  for (const row of [...rows].sort((p, q) => p[0] - q[0] || p[1] - q[1] || p[2] - q[2])) {
    const [t, x, y] = row;
    if (x === 0 && y === 0) continue;
    const last = good[good.length - 1];
    if (last && (t - last[0] < 0.01 || (x === last[1] && y === last[2]))) continue;
    good.push(row);
  }
  return good;
}

// ---- from time to place ---------------------------------------------------------------------

/** Metres driven since the first sample. */
export function distance(times, speeds) {
  const total = [0];
  for (let i = 1; i < times.length; i += 1) {
    total.push(total[i - 1] + ((speeds[i] + speeds[i - 1]) / 7.2) * (times[i] - times[i - 1]));
  }
  return total;
}

/** Seconds to add to the clock of the telemetry so that the lap starts on the line. */
export function clockShift(times, speeds, locations, line, time) {
  const ends = [];
  for (const [moment, place] of [[0, 0], [time, line.length]]) {
    const early = [];
    for (const [t, x, y] of locations) {
      if (Math.abs(t - moment) > CLOCK_WINDOW) continue;
      const speed = interpolate(times, speeds, t) / 3.6;
      if (speed < 10) continue;
      const hit = project(line, x, y, place + speed * (t - moment), CLOCK_SEARCH);
      if (hit) early.push((hit.place - place) / speed - (t - moment));
    }
    if (early.length >= 3) ends.push(median(early));
  }
  if (!ends.length) return 0;
  const agreed = ends.length === 2 && Math.abs(ends[0] - ends[1]) <= SAME_SHIFT;
  const nearZero = ends.length === 2 && Math.abs(ends[1]) < Math.abs(ends[0]) ? ends[1] : ends[0];
  const shift = agreed ? (ends[0] + ends[1]) / 2 : nearZero;
  return Math.abs(shift) <= (agreed ? MAX_SHIFT : USUAL_SHIFT) ? shift : 0;
}

/** { t, here, place } per location: the distance driven by then and the place on the line. */
function projectLap(times, driven, locations, line, from) {
  const time = times[times.length - 1];
  const found = [];
  let shift = from;
  let last = 0;
  for (const [t, x, y] of locations) {
    if (t < 0 || t > time) continue;
    const here = interpolate(times, driven, t);
    const hit = project(line, x, y, here + shift, SEARCH + SEARCH_GROWTH * (here - last));
    if (!hit) continue;
    found.push({ t, here, place: hit.place });
    shift = hit.place - here;
    last = here;
  }
  return found;
}

/** Leaves out short stretches in which the locations jump away and back. */
function withoutGlitches(found, holes) {
  const at = found.map((one) => one.t);
  const moves = found.map((one) => one.place - one.here);
  return found.filter((one, i) => {
    if (holes.some((hole) => Math.abs(hole - one.t) <= GLITCH_WINDOW)) return true;
    const near = moves.slice(bisect(at, one.t - GLITCH_WINDOW, false), bisect(at, one.t + GLITCH_WINDOW, true));
    return Math.abs(moves[i] - median(near)) <= GLITCH;
  });
}

/** Triangular moving average on uneven times. */
function smooth(times, values, width) {
  return times.map((t) => {
    let total = 0;
    let weight = 0;
    for (let i = bisect(times, t - width, false); i < bisect(times, t + width, true); i += 1) {
      const w = 1 - Math.abs(times[i] - t) / width;
      total += w * values[i];
      weight += w;
    }
    return weight ? total / weight : interpolate(times, values, t);
  });
}

/** Moves a lap so that it is at given places at given moments: marks are [time, place]. */
export function pin(times, places, marks) {
  const at = marks.map(([t]) => t);
  const moves = marks.map(([t, place]) => place - interpolate(times, places, t));
  return places.map((place, i) => place + interpolate(at, moves, times[i]));
}

/**
 * Place on the line, in metres, for every sample: 0 at the start, the length at the end. Null
 * with too few usable locations. `grid`: where the car stands when the lap starts, for the
 * first lap of a race; it is then not moved to the finish line.
 */
export function placeSamples(samples, locations, line, grid = null) {
  const times = samples.map((sample) => sample[0]);
  const driven = distance(times, samples.map((sample) => sample[1]));
  const holes = samples.filter((sample) => !sample[5]).map((sample) => sample[0]);
  const found = withoutGlitches(projectLap(times, driven, locations, line, grid ?? 0), holes);
  if (found.length < MIN_LOCATIONS) return null;
  const at = found.map((one) => one.t);
  const correction = smooth(at, found.map((one) => one.place - one.here), SMOOTH);
  const places = driven.map((d, i) => d + interpolate(at, correction, times[i]));
  return pin(times, places, [[0, grid ?? 0], [times[times.length - 1], line.length]]);
}

/** Whole numbers from `first` to `last` in which every step is at least 1. */
export function strictlyGrowing(values, last, first = 0) {
  const whole = values.map((value) => round(value));
  whole[0] = first;
  whole[whole.length - 1] = last;
  for (let i = 1; i < whole.length; i += 1) whole[i] = Math.max(whole[i], whole[i - 1] + 1);
  whole[whole.length - 1] = last;
  for (let i = whole.length - 2; i >= 0; i -= 1) whole[i] = Math.min(whole[i], whole[i + 1] - 1);
  return whole;
}

/**
 * Puts a lap on the sector lines at its official sector times. `lines` are the two places on
 * the 0 to 10000 scale, or null. A lap that is far away from them stays as it is.
 */
export function pinToSectors(times, places, sectors, lines, line) {
  const moments = sectorMoments(sectors, times[times.length - 1]);
  if (!lines || !moments) return places;
  const marks = moments.map((t, i) => [t, (lines[i] / 10000) * line.length]);
  if (marks.some(([t, goal]) => Math.abs(interpolate(times, places, t) - goal) > MAX_PIN)) return places;
  return pin(times, places, [[0, places[0]], ...marks, [times[times.length - 1], line.length]]);
}

/** The official times at the end of sector 1 and 2, or null. */
function sectorMoments(sectors, time) {
  const [first, second] = sectors || [];
  return first && second && first + second < time ? [first, first + second] : null;
}

// ---- when the map of the source moved -------------------------------------------------------

/** [place, speed] of the slow corners: the lowest speed within 2 s on both sides. */
export function slowCorners(times, speeds, places) {
  const found = [];
  times.forEach((t, i) => {
    if (speeds[i] >= CORNER_SPEED || t <= 2 || t >= times[times.length - 1] - 2) return;
    const around = speeds.slice(bisect(times, t - 2, false), bisect(times, t + 2, true));
    if (speeds[i] > Math.min(...around)) return;
    if (found.length && places[i] - found[found.length - 1][0] < CORNER_REACH) return;
    const same = places.slice(i, i + 6).filter((_, k) => speeds[i + k] <= speeds[i] + 1);
    found.push([same.reduce((sum, place) => sum + place, 0) / same.length, speeds[i]]);
  });
  return found;
}

/**
 * How far ahead the locations of `laps` read, compared with `base`; both are lists of
 * slowCorners. The source's own map of a circuit can change from year to year (Shanghai).
 */
export function mapOffset(laps, base, limits = MAP_OFFSET) {
  const offsets = [];
  for (const [place] of base[0] || []) {
    const here = sameCorner(base, place);
    const there = sameCorner(laps, place);
    if (here.length * 2 > base.length && there.length * 2 > laps.length) offsets.push(median(there) - median(here));
  }
  if (offsets.length < limits.corners) return 0;
  const middle = median(offsets);
  const agree = offsets.filter((offset) => offset * middle > 0).length >= limits.agree * offsets.length;
  return agree && Math.abs(middle) >= limits.least ? middle : 0;
}

function sameCorner(laps, place) {
  return laps
    .map((lap) => lap.reduce((best, [p]) => (Math.abs(p - place) < Math.abs(best - place) ? p : best), 1e9))
    .filter((p) => Math.abs(p - place) < CORNER_REACH);
}

// ---- key points -----------------------------------------------------------------------------

/** Share of the lap without telemetry: what is missing beyond the usual step. */
export function lostShare({ t, ok }) {
  const total = t[t.length - 1];
  const good = ok.flatMap((value, i) => (value ? [i] : []));
  if (!good.length) return 1;
  let missing = t[good[0]] + total - t[good[good.length - 1]];
  for (let k = 1; k < good.length; k += 1) {
    const step = t[good[k]] - t[good[k - 1]];
    if (good[k] > good[k - 1] + 1 || step > LONG_STEP * 100) missing += Math.max(0, step - USUAL_STEP * 100);
  }
  return round(missing / total, 3);
}

const lossRate = ({ t, v }, a, b) => ((v[a] - v[b]) * 100) / (t[b] - t[a]);

/** Could the driver have lifted or braked between these two neighbours, unseen? */
function isBreak(lap, a, b) {
  const step = (lap.t[b] - lap.t[a]) / 100;
  return step > BRIDGE || (step > LONG_STEP && lossRate(lap, a, b) > BRAKING_RATE);
}

/** Lists of neighbouring samples with the pedal flat, no brake and telemetry all along. */
function fullRuns(lap) {
  const runs = [];
  let run = [];
  for (let i = 0; i < lap.t.length; i += 1) {
    const flat = lap.ok[i] && lap.th[i] >= FULL_THROTTLE && !lap.br[i];
    if (run.length && (!flat || isBreak(lap, i - 1, i))) {
      runs.push(run);
      run = [];
    }
    if (flat) run.push(i);
  }
  if (run.length) runs.push(run);
  // The speed can show the brakes one sample before the pedals do.
  for (const one of runs) {
    while (one.length > 1 && lossRate(lap, one[one.length - 2], one[one.length - 1]) > BRAKING_RATE) one.pop();
  }
  return runs;
}

/** Pairs of sample numbers: the last moment at the peak, the first at the bottom. */
function fades(lap) {
  const { v } = lap;
  const found = [];
  for (const run of fullRuns(lap)) {
    let peak = run[0];
    let trough = null;
    for (const i of run.slice(1)) {
      if (trough === null) {
        if (v[i] >= v[peak]) peak = i;
        else if (v[peak] - v[i] >= TURN) trough = i;
      } else if (v[i] < v[trough]) {
        trough = i;
      } else if (v[i] - v[trough] >= TURN) {
        found.push([peak, trough]);
        peak = i;
        trough = null;
      }
    }
    if (trough !== null) found.push([peak, trough]);
  }
  return found.filter(([a, b]) => v[a] - v[b] >= MIN_FADE);
}

/** Time in samples that pass the test, and measured time in all. */
function seconds(lap, wanted) {
  let chosen = 0;
  let measured = 0;
  for (let i = 1; i < lap.t.length; i += 1) {
    const half = (lap.t[i] - lap.t[i - 1]) / 200;
    for (const j of [i - 1, i]) {
      if (!lap.ok[j]) continue;
      measured += half;
      if (wanted(lap.th[j], lap.br[j])) chosen += half;
    }
  }
  return [chosen, measured];
}

/** The `key` object of the contract. */
export function lapKey(lap) {
  const good = lap.ok.flatMap((value, i) => (value ? [i] : []));
  const fastest = good.reduce((best, i) => (lap.v[i] > lap.v[best] ? i : best));
  const slowest = good.reduce((best, i) => (lap.v[i] < lap.v[best] ? i : best));
  const [full, measured] = seconds(lap, (th, br) => th >= FULL_THROTTLE && !br);
  const [brake] = seconds(lap, (th, br) => br);
  const [coast] = seconds(lap, (th, br) => th < NO_THROTTLE && !br);
  const spots = fades(lap).map(([a, b]) => ({
    s0: lap.s[a], s1: lap.s[b], t0: lap.t[a] / 100, t1: lap.t[b] / 100, v0: lap.v[a], v1: lap.v[b],
  }));
  const losses = spots.map((spot) => spot.v0 - spot.v1);
  return {
    vmax: lap.v[fastest],
    vmaxS: lap.s[fastest],
    vmin: lap.v[slowest],
    vminS: lap.s[slowest],
    full: round(full / measured, 3),
    brake: round(brake / measured, 3),
    coast: round(coast, 2),
    fades: spots,
    fadeTime: round(spots.reduce((sum, spot) => sum + (spot.t1 - spot.t0), 0), 2),
    fadeLoss: Math.max(0, ...losses),
    fadeSum: losses.reduce((sum, loss) => sum + loss, 0),
  };
}

// ---- everything together --------------------------------------------------------------------

/** Where a standing car is on the grid, in metres after the finish line, or null. */
function gridPlace(locations, line) {
  const first = locations.find(([t]) => t >= -PADDING && t < 5);
  if (!first) return null;
  let place = (GRID_FROM + GRID_TO) / 2;
  let reach = (GRID_TO - GRID_FROM) / 2;
  // A projection leans a little towards the place it is expected at, so it is repeated.
  for (let i = 0; i < 3; i += 1) {
    const hit = project(line, first[1], first[2], place, reach);
    if (!hit) return null;
    place = hit.place;
    reach = SEARCH;
  }
  return place;
}

/**
 * Puts the raw rows of a lap on the line of the circuit; null when that is impossible.
 *
 * raw     { car, location }: rows of `car_data` and `location`, PADDING seconds longer than the
 *         lap on both sides
 * lap     { start, time, sectors }: when it started (text or microseconds), the official times
 * circuit the content of data/circuits/<key>.json
 * options ahead: how far ahead the locations read, when known; base: else the slowCorners of
 *         laps that are already placed, to find it out; standing: the lap starts from the grid;
 *         aside: [dx, dy] in metres when the source drew the track beside its place
 */
export function placeLap(raw, lap, circuit, { ahead = null, base = null, standing = false, aside = null } = {}) {
  const start = typeof lap.start === 'number' ? lap.start : micros(lap.start);
  const all = carSamples(raw.car, start);
  if (!all) return null;
  const [dx, dy] = aside || [0, 0];
  const locations = cleanLocations(locationRows(raw.location, start)).map(([t, x, y]) => [t, x + dx, y + dy]);

  const put = (line) => {
    const shift = clockShift(all.map((s) => s[0]), all.map((s) => s[1]), locations, line, lap.time);
    const samples = cutLap(all, shift, lap.time);
    const moved = locations.map(([t, x, y]) => [t + shift, x, y]);
    const places = placeSamples(samples, moved, line, standing ? gridPlace(moved, line) : null);
    if (!places) return null;
    const times = samples.map((s) => s[0]);
    return { line, shift, samples, times, places, corners: slowCorners(times, samples.map((s) => s[1]), places) };
  };
  const placed = put(makeLine(circuit, ahead ?? 0));
  const found = placed && ahead === null && base?.length ? mapOffset([placed.corners], base, MAP_OFFSET_ONE_LAP) : 0;
  return (found && put(makeLine(circuit, found))) || placed;
}

/**
 * One lap in the format of the contract from its raw rows, or null when it cannot be placed.
 * `lines` are the `sectorLines` of a session of the same year, if there is one; the rest is
 * described at placeLap.
 *
 * On top of the contract, `placing` tells how well it went: `shift` of the clock in seconds,
 * `ahead` in metres, and `sectors`, the metres by which the lap missed the two sector lines
 * before it was tied to them (null when unknown).
 */
export function buildLap(raw, lap, circuit, { lines = null, ...options } = {}) {
  const placed = placeLap(raw, lap, circuit, options);
  if (!placed) return null;
  const { line, samples, times } = placed;
  const places = pinToSectors(times, placed.places, lap.sectors, lines, line);
  const scaled = places.map((place) => (place / line.length) * 10000);
  const arrays = {
    t: strictlyGrowing(times.map((t) => t * 100), round(lap.time * 100)),
    // From the grid a lap can start after the finish line. What lies before the line stays at 0.
    s: strictlyGrowing(scaled, 10000, options.standing ? Math.max(0, round(scaled[0])) : 0),
    v: samples.map((s) => round(s[1])),
    th: samples.map((s) => s[2]),
    br: samples.map((s) => s[3]),
    g: samples.map((s) => s[4]),
    ok: samples.map((s) => s[5]),
  };
  const moments = lines && sectorMoments(lap.sectors, lap.time);
  const missed = (t, i) => interpolate(times, placed.places, t) - (lines[i] / 10000) * line.length;
  return {
    lost: lostShare(arrays),
    ...arrays,
    key: lapKey(arrays),
    placing: { shift: placed.shift, ahead: line.ahead, sectors: moments ? moments.map(missed) : null },
  };
}

/** slowCorners of a lap that is already in the format of the contract. */
export function cornersOf(lap, length) {
  return slowCorners(lap.t.map((t) => t / 100), lap.v, lap.s.map((s) => (s / 10000) * length));
}
