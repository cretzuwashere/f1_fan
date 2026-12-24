// What two sessions, or two drivers, have in common and what sets them apart. Numbers only, no DOM:
// a figure is { id, a, b, size, to, notes, ... }, and texts.js has the sentence that goes with it.
import { trackId } from '../../core/data.js';
import { median } from '../../core/format.js';
import { LAP } from '../../core/timing.js';

const known = (value) => typeof value === 'number' && Number.isFinite(value);
const sum = (values) => values.reduce((total, value) => total + value, 0);
const RAIN_TYRES = ['INTERMEDIATE', 'WET'];
const FIRST_OPENF1 = 2023;

export const isRace = (timing) => timing.type === 'R' || timing.type === 'S';
export const isQualifying = (timing) => timing.type === 'Q' || timing.type === 'SQ';
const has = (timing, what) => timing.has.includes(what);
/** Old sources do not say when the safety car was out. */
export const knowsFlags = (timing) => has(timing, 'flags');

// ---- Laps ---------------------------------------------------------------------------------

const SLOW_FIELD = 1.1; // a lap on which everybody was this much slower than usual
const SLOW_CAR = 1.07;

/** Without flags: the laps on which the whole field was slow. That was a safety car, or rain. */
export function slowLaps(timing) {
  const slow = new Set();
  if (knowsFlags(timing)) return slow;
  const byLap = lapColumns(timing, (driver, i) => driver.lap.fl[i] === 0);
  const usual = median([...byLap.values()].flat());
  for (const [n, times] of byLap) if (median(times) > usual * SLOW_FIELD) slow.add(n);
  return slow;
}

/** The lap times of the field by lap number. */
function lapColumns(timing, wanted) {
  const byLap = new Map();
  for (const driver of timing.drivers) {
    driver.lap.n.forEach((n, i) => {
      if (!(driver.lap.t[i] > 0) || !wanted(driver, i)) return;
      if (!byLap.has(n)) byLap.set(n, []);
      byLap.get(n).push(driver.lap.t[i]);
    });
  }
  return byLap;
}

const cache = new WeakMap();
/** Clean laps of every driver: Map driver -> Map lap number -> index. */
export function cleanLaps(timing) {
  if (cache.has(timing)) return cache.get(timing);
  const slow = slowLaps(timing);
  const all = new Map(timing.drivers.map((driver) => {
    const { n, t, fl } = driver.lap;
    let own = n.map((lap, i) => [lap, i]).filter(([lap, i]) => fl[i] === 0 && t[i] > 0 && !slow.has(lap));
    if (!knowsFlags(timing)) {
      // Before 2011 not even the pit stops are known, so a lap far off the driver's own pace is left out.
      const usual = median(own.map(([, i]) => t[i]));
      own = own.filter(([, i]) => t[i] <= usual * SLOW_CAR);
    }
    return [driver, new Map(own)];
  }));
  cache.set(timing, all);
  return all;
}

const cleanTimes = (timing, driver) => [...cleanLaps(timing).get(driver).values()].map((i) => driver.lap.t[i]);

/** Median lap of the field on every lap, clean laps only: { n, t }, null where fewer than three cars had one. */
export function fieldPace(timing) {
  const clean = cleanLaps(timing);
  const byLap = lapColumns(timing, (driver, i) => clean.get(driver).has(driver.lap.n[i]));
  const n = Array.from({ length: timing.laps || 0 }, (_, i) => i + 1);
  return { n, t: n.map((lap) => ((byLap.get(lap)?.length ?? 0) >= 3 ? median(byLap.get(lap)) : null)) };
}

/** One clean lap in the middle of all of them. */
export const usualLap = (timing) => median(timing.drivers.flatMap((driver) => cleanTimes(timing, driver)));

export const stintAt = (driver, n) => driver.stints.find((stint) => stint.from <= n && n <= (stint.to ?? n)) || null;
export function tyreOn(driver, n) {
  const stint = stintAt(driver, n);
  return stint?.compound ? { compound: stint.compound, age: known(stint.age) ? stint.age + n - stint.from : null } : null;
}

/** Safety cars and red flags in laps of the leader. One without a last lap counts as out until the end. */
const flagLaps = (timing, kinds) => timing.flags.filter((flag) => kinds.includes(flag.kind) && flag.lap0 != null)
  .map((flag) => ({ kind: flag.kind, from: flag.lap0, to: Math.max(flag.lap0, flag.lap1 ?? timing.laps) }));

/** Laps with a wet field, a safety car or a red flag: [{ kind, from, to }]. */
export function periods(timing) {
  const flags = flagLaps(timing, ['SC', 'VSC', 'RED']);
  const wet = [];
  for (let n = 1; n <= (timing.laps || 0); n += 1) {
    const tyres = timing.drivers.map((driver) => driver.done >= n && tyreOn(driver, n)?.compound).filter(Boolean);
    if (tyres.filter((compound) => RAIN_TYRES.includes(compound)).length * 2 <= tyres.length) continue;
    if (wet.at(-1)?.to === n - 1) wet.at(-1).to = n;
    else wet.push({ kind: 'WET', from: n, to: n });
  }
  return [...flags, ...wet];
}

// ---- One session --------------------------------------------------------------------------

/** Changes of tyres on purpose. Races before 2023 do not say what a visit was; two minutes was a red flag. */
export const tyreStops = (driver) => driver.pits.filter((pit) => (pit.kind ? pit.kind === 'tyres' : !(pit.lane > 120)));

/** Places are missing for much of some races (Miami 2025): a count would be too low there. */
function placesWhole(timing) {
  const led = sum(timing.drivers.map((driver) => driver.lap.pos.filter((pos) => pos === 1).length));
  return has(timing, 'positions') && led >= timing.laps * 0.9;
}

export function fastestLap(timing) {
  return timing.drivers.filter((driver) => driver.best?.time > 0 && driver.status !== 'dsq')
    .map((driver) => ({ driver, time: driver.best.time, lap: driver.best.lap, tyre: driver.best.lap ? tyreOn(driver, driver.best.lap) : null }))
    .reduce((best, one) => (best && best.time <= one.time ? best : one), null);
}

/** The pole of a qualifying, or of an old race that has the times of its own. */
export function poleOf(timing) {
  if (isQualifying(timing)) {
    const driver = timing.drivers.find((one) => one.pos === 1 && one.time > 0);
    if (!driver) return null;
    const i = driver.lap.t.findIndex((t) => Math.abs(t - driver.time) < 0.0015);
    const lap = i < 0 ? null : driver.lap.n[i];
    return { driver, time: driver.time, lap, tyre: lap ? tyreOn(driver, lap) : null };
  }
  if (!has(timing, 'quali')) return null;
  for (const part of [2, 1, 0]) {
    const own = timing.drivers.filter((driver) => driver.q?.[part] > 0).sort((p, q) => p.q[part] - q.q[part]);
    if (own.length) return { driver: own[0], time: own[0].q[part], lap: null, tyre: null };
  }
  return null;
}

/** Share of all laps driven on intermediates or wets, 0 to 100; null when the tyres are not known. */
export function wetShare(timing) {
  if (!has(timing, 'stints')) return null;
  let wet = 0;
  let all = 0;
  for (const driver of timing.drivers) {
    for (const n of driver.lap.n) {
      const tyre = tyreOn(driver, n);
      all += tyre ? 1 : 0;
      wet += RAIN_TYRES.includes(tyre?.compound) ? 1 : 0;
    }
  }
  return all ? (wet / all) * 100 : null;
}

function weatherOf(timing) {
  if (!has(timing, 'weather')) return { rained: null, track: null };
  const end = isRace(timing) ? timing.drivers.find((driver) => driver.pos === 1)?.time ?? Infinity : Infinity;
  const during = timing.weather.at.map((at, i) => i).filter((i) => timing.weather.at[i] >= 0 && timing.weather.at[i] <= end);
  return {
    rained: during.some((i) => timing.weather.rain[i] > 0),
    track: median(during.map((i) => timing.weather.track[i])),
  };
}

/** How far the tenth car is behind the first, in percent of a lap. */
function spreadOf(times) {
  const sorted = times.filter(known).sort((p, q) => p - q);
  return sorted.length >= 10 ? (sorted[9] / sorted[0] - 1) * 100 : null;
}

const flagged = (timing, kinds) => {
  const laps = new Set();
  for (const { from, to } of flagLaps(timing, kinds)) for (let n = from; n <= to; n += 1) laps.add(n);

  return laps.size;
};
/** How often it came out. Laps behind it before a start or a restart (`start`) are no call of their own. */
const countOf = (timing, kind) => timing.flags.filter((flag) => flag.kind === kind && !flag.start).length;

// The one stop of a sprint is a story of its own, not how long stops take.
const FEW_STOPS = 5;

/** Everything worth comparing about a session; null for what it does not have. */
export function describe(timing, { length = null, grid = null } = {}) {
  const race = isRace(timing);
  const started = timing.drivers.filter((driver) => driver.status !== 'dns');
  const fastest = fastestLap(timing);
  const pole = race ? (grid && poleOf(grid)) || poleOf(timing) : poleOf(timing);
  const { rained, track } = weatherOf(timing);
  const speeds = started.map((driver) => ({ driver, v: Math.max(0, ...driver.lap.v.filter(known)) })).filter(({ v }) => v > 0).sort((p, q) => q.v - p.v);
  const wet = wetShare(timing);
  const flags = knowsFlags(timing);
  const topTen = timing.drivers.filter((driver) => driver.pos && driver.pos <= 10);
  const base = {
    timing, fastest, pole, wet, track,
    rain: rained === null && wet === null ? null : Boolean(rained) || wet > 0,
    topspeed: speeds.length ? speeds[0] : null,
    red: flags ? countOf(timing, 'RED') : null,
    teams: topTen.length === 10 ? new Set(topTen.map((driver) => driver.team)).size : null,
    compounds: has(timing, 'stints')
      ? [...new Set(started.flatMap((driver) => driver.stints.map((stint) => stint.compound)))].filter(Boolean) : null,
  };
  if (!race) {
    const quick = timing.drivers.map((driver) => driver.time ?? driver.best?.time).filter((time) => time > 0).sort((p, q) => p - q);
    const parts = [0, 1, 2].map((i) => Math.min(...timing.drivers.map((driver) => driver.q?.[i]).filter((time) => time > 0)));
    return {
      ...base,
      spread: spreadOf(quick),
      margin: isQualifying(timing) ? poleMargin(timing) : null,
      driven: has(timing, 'laps') ? sum(timing.drivers.map((driver) => driver.lap.n.length)) : null,
      deleted: flags && isQualifying(timing) ? sum(timing.drivers.map((driver) => driver.lap.fl.filter((fl) => fl & LAP.DELETED).length)) : null,
      evolution: isQualifying(timing) && parts.every(Number.isFinite) ? (parts[0] / parts[2] - 1) * 100 : null,
    };
  }

  const winner = timing.drivers.find((driver) => driver.pos === 1) || null;
  const second = timing.drivers.find((driver) => driver.pos === 2) || null;
  const finished = timing.drivers.filter((driver) => driver.status === 'finished');
  const whole = placesWhole(timing);
  const stops = has(timing, 'pits') ? finished.map((driver) => tyreStops(driver).length) : null;
  const visits = timing.drivers.flatMap((driver) => tyreStops(driver).map((pit) => ({ ...pit, driver })));
  const standing = visits.filter((pit) => pit.stop > 0).sort((p, q) => p.stop - q.stop);
  const clean = cleanLaps(timing);
  const laps = sum(timing.drivers.map((driver) => driver.lap.n.length));
  const lap = usualLap(timing);
  return {
    ...base,
    winner, second,
    time: winner?.time ?? null,
    // Today's length of a track says nothing about the one of 1998.
    speed: length && timing.year >= FIRST_OPENF1 && winner?.time ? (timing.laps * length) / winner.time * 3.6 : null,
    pace: has(timing, 'laps') ? lap : null,
    spread: spreadOf(finished.map((driver) => cleanTimes(timing, driver)).filter((times) => times.length >= 10).map(median)),
    overtakes: has(timing, 'overtakes') && whole ? timing.overtakes.filter((one) => one.track).length : null,
    leaders: whole ? timing.drivers.filter((driver) => driver.lap.pos.includes(1)).length : null,
    stops: stops?.length ? sum(stops) / stops.length : null,
    standing: standing.length >= FEW_STOPS ? { time: median(standing.map((pit) => pit.stop)), best: standing[0] } : null,
    lane: visits.length >= FEW_STOPS ? median(visits.map((pit) => pit.lane).filter(known)) : null,
    slowed: flags ? flagged(timing, ['SC', 'VSC']) : null,
    sc: flags ? countOf(timing, 'SC') : null,
    vsc: flags ? countOf(timing, 'VSC') : null,
    dnf: timing.drivers.filter((driver) => driver.status === 'dnf').length,
    started: started.length,
    margin: marginOf(second, lap),
    behindSc: flagLaps(timing, ['SC']).some((flag) => flag.to >= timing.laps),
    from: winner?.grid || null,
    clean: flags && laps ? (sum([...clean.values()].map((own) => own.size)) / laps) * 100 : null,
  };
}

function poleMargin(timing) {
  const [first, second] = [1, 2].map((pos) => timing.drivers.find((driver) => driver.pos === pos)?.time);
  return first && second ? { value: second - first, text: null } : null;
}

/** A lap behind is worth a usual lap when differences are measured, but is shown as the source says it. */
function marginOf(second, lap) {
  if (!second) return null;
  if (known(second.gap)) return { value: second.gap, text: null };
  const laps = Number(/^\+(\d+)/.exec(second.gap || '')?.[1]);
  return laps && lap ? { value: laps * lap, text: second.gap } : null;
}

/** Cars by number of stops: [[1, 12], [2, 6]]. */
export function stopCounts(timing) {
  const counts = new Map();
  for (const driver of timing.drivers) {
    if (driver.status !== 'finished') continue;
    const n = tyreStops(driver).length;
    counts.set(n, (counts.get(n) || 0) + 1);
  }
  return [...counts].sort(([p], [q]) => p - q);
}

// ---- Two sessions -------------------------------------------------------------------------

/**
 * How much a figure usually changes from one year to the next on the same track: the middle
 * difference over the 36 pairs of races and 36 of qualifying, 2024 to 2026, that were in data/timing on
 * 2026-12-24 (a red flag and the share of wet laps, too rare for that, are set by hand). `rel`: in
 * percent of the value. Differences are measured by it, so that seconds, degrees and overtakes can
 * stand in one list with the biggest change first.
 */
export const USUAL = {
  time: { rel: 4 }, speed: { rel: 4 }, pole: { rel: 2.1 }, fastest: { rel: 1.5 }, pace: { rel: 2.4 },
  spread: { abs: 0.45 }, overtakes: { abs: 9 }, leaders: { abs: 1 }, stops: { abs: 0.3 }, standing: { abs: 0.35 }, lane: { abs: 0.7 },
  slowed: { abs: 4 }, red: { abs: 1 }, dnf: { abs: 2 }, margin: { abs: 6.8 }, from: { abs: 2 }, clean: { abs: 8 }, wet: { abs: 25 },
  track: { abs: 6.3 }, topspeed: { abs: 6 }, teams: { abs: 1 }, driven: { rel: 8 }, deleted: { abs: 3 }, evolution: { abs: 0.45 },
  poleMargin: { abs: 0.1 },
};

/** Times and gaps: the smaller one is the better story. */
const LESS = new Set(['pole', 'fastest', 'pace', 'spread', 'standing', 'lane', 'margin', 'best', 'ownPace', 'field', 'steady', 'steadyShare', 'wear', 's1', 's2', 's3', 'stood', 'pitTime', 'finish']);
/** Only the same track makes these comparable. */
const SAME_TRACK = new Set(['pole', 'fastest', 'pace', 'lane', 'topspeed', 'driven']);

export function sizeOf(id, a, b, usual = USUAL) {
  const { rel, abs } = usual[id];
  return rel ? Math.abs(Math.log(b / a)) * 100 / rel : Math.abs(b - a) / abs;
}

const valueOf = (one, id) => {
  const found = one[id];
  if (id === 'pole' || id === 'fastest' || id === 'standing') return found?.time ?? null;
  if (id === 'margin') return found?.value ?? null;
  if (id === 'topspeed') return found?.v ?? null;
  return found ?? null;
};

export const sameTrack = (a, b) => trackId(a.circuit) === trackId(b.circuit);

function figure(id, a, b, extra = {}, usual = USUAL, scale = id) {
  const level = a === b;
  const lower = LESS.has(id);
  return { id, a, b, size: level ? 0 : sizeOf(scale, a, b, usual), to: level ? null : ((a < b) === lower ? 'a' : 'b'), notes: [], ...extra };
}

const SIDES = ['a', 'b'];

/** The figures of two sessions, the biggest change first. Takes two results of describe(). */
export function compareSessions(a, b) {
  const two = { a, b };
  const here = sameTrack(a.timing, b.timing);
  const races = isRace(a.timing) && isRace(b.timing);
  const ids = races
    ? ['time', 'speed', 'pole', 'fastest', 'pace', 'spread', 'overtakes', 'leaders', 'stops', 'standing', 'lane', 'slowed', 'red', 'dnf', 'margin', 'from', 'clean', 'track', 'topspeed', 'teams']
    : ['pole', 'fastest', 'spread', 'margin', 'evolution', 'deleted', 'driven', 'red', 'track', 'topspeed', 'teams'];
  const list = [];
  for (const id of ids) {
    const [x, y] = [valueOf(a, id), valueOf(b, id)];
    if (!known(x) || !known(y) || (SAME_TRACK.has(id) && !here)) continue;
    // A race and a qualifying: the tenth car, the margin and the pole mean something else in each.
    if (isRace(a.timing) !== isRace(b.timing) && ['pole', 'spread', 'margin', 'teams'].includes(id)) continue;
    if (['margin', 'driven', 'evolution', 'deleted'].includes(id) && !races && isQualifying(a.timing) !== isQualifying(b.timing)) continue;
    // A sprint is a third of a race: that it took less time is no news.
    if (id === 'time' && a.timing.type !== b.timing.type) continue;
    // Said already by another figure.
    if (id === 'fastest' && list.some((one) => one.id === 'pole') && !races) continue;
    if (id === 'speed' && list.some((one) => one.id === 'time') && here && a.timing.laps === b.timing.laps) continue;
    if (id === 'lane' && list.some((one) => one.id === 'standing')) continue;
    if (id === 'clean' && list.some((one) => one.id === 'slowed')) continue;
    list.push(figure(id, x, y, {}, USUAL, id === 'margin' && !races ? 'poleMargin' : id));
  }
  const rain = rainFigure(a, b);
  if (rain) list.push(rain);
  const compounds = compoundFigure(a, b);
  if (compounds) list.push(compounds);
  for (const one of list) one.notes = notesFor(one, two, here);
  return list.sort((p, q) => q.size - p.size);
}

function rainFigure(a, b) {
  if (a.rain === null || b.rain === null || (!a.rain && !b.rain)) return null;
  const [x, y] = [a.wet ?? 0, b.wet ?? 0];
  // A race on a wet track is another race; a few drops that nobody changed tyres for are not.
  const size = (x > 5) !== (y > 5) ? 4 + Math.abs(x - y) / 100 : Math.max(Math.abs(x - y) / USUAL.wet.abs, a.rain === b.rain ? 0 : 0.8);
  const to = x === y ? (a.rain === b.rain ? null : a.rain ? 'a' : 'b') : x > y ? 'a' : 'b';
  return { id: 'rain', a: x, b: y, rained: { a: a.rain, b: b.rain }, size, to, notes: [] };
}

function compoundFigure(a, b) {
  // In the rain the choice of tyres is no choice, and the row about the rain says so.
  const dry = (one) => one.compounds?.filter((compound) => !RAIN_TYRES.includes(compound));
  const [x, y] = [dry(a), dry(b)];
  if (!x?.length || !y?.length) return null;
  const [onlyA, onlyB] = [x.filter((one) => !y.includes(one)), y.filter((one) => !x.includes(one))];
  if (!onlyA.length && !onlyB.length) return null;
  const to = onlyA.length > onlyB.length ? 'a' : 'b';
  return { id: 'compounds', a: x, b: y, only: to === 'a' ? onlyA : onlyB, size: 1.2, to, notes: [] };
}

const PACE = ['pole', 'fastest', 'pace', 'topspeed', 'driven', 'spread'];

/** What makes a figure less than a fair comparison, for the line under it. */
function notesFor({ id }, two, here) {
  const { a, b } = two;
  const notes = [];
  const years = [a.timing.year, b.timing.year];
  const wetter = (a.wet ?? 0) >= (b.wet ?? 0) ? 'a' : 'b';
  const only = (test) => SIDES.filter((side) => test(two[side]));
  if ((id === 'time' || id === 'speed') && isRace(a.timing)) {
    if (id === 'time' && here && a.timing.laps !== b.timing.laps) notes.push({ id: 'laps', a: a.timing.laps, b: b.timing.laps });
    for (const side of only((one) => one.red > 0)) notes.push({ id: 'redTime', side });
    const slowed = only((one) => one.slowed > 0);
    if (slowed.length && a.slowed !== b.slowed) notes.push({ id: 'scLaps', side: a.slowed > b.slowed ? 'a' : 'b', n: Math.max(a.slowed ?? 0, b.slowed ?? 0) });
    for (const side of only((one) => !knowsFlags(one.timing))) notes.push({ id: 'noFlags', side });
  }
  if (PACE.includes(id) && Math.abs((a.wet ?? 0) - (b.wet ?? 0)) > 5) {
    // A single lap is judged by its own tyres: at Silverstone 2025 the fastest one was dry.
    const own = id === 'pole' || id === 'fastest' ? two[wetter][id].tyre : null;
    const single = own ? RAIN_TYRES.includes(own.compound) : id !== 'pole' || !isRace(a.timing);
    if (single) notes.push({ id: 'wetLaps', side: wetter, n: Math.round(two[wetter].wet) });
  }
  if ((id === 'pole' || id === 'fastest') && a[id].tyre && b[id].tyre && a[id].tyre.compound !== b[id].tyre.compound) {
    notes.push({ id: 'tyres', a: a[id].tyre, b: b[id].tyre });
  }
  if (id === 'fastest' && isRace(a.timing) !== isRace(b.timing)) notes.push({ id: 'fuel' });
  if (id === 'pace') {
    for (const side of only((one) => !knowsFlags(one.timing))) notes.push({ id: 'slowOut', side });
  }
  if (['pole', 'fastest', 'pace', 'lane'].includes(id) && years[0] !== years[1] && Math.min(...years) < FIRST_OPENF1) {
    notes.push({ id: 'layout', from: Math.min(...years), to: Math.max(...years) });
  }
  if (id === 'margin') for (const side of only((one) => one.behindSc)) notes.push({ id: 'finishSc', side });
  if (id === 'dnf' && a.started !== b.started) notes.push({ id: 'started', a: a.started, b: b.started });
  if (id === 'stops') for (const side of only((one) => one.red > 0)) notes.push({ id: 'redStops', side });
  if (id === 'overtakes' && here && a.timing.laps !== b.timing.laps && Math.abs(a.timing.laps - b.timing.laps) > 3) {
    notes.push({ id: 'laps', a: a.timing.laps, b: b.timing.laps });
  }
  return notes;
}

/** Pace of both races lap by lap: seconds on one track, else percent of the usual lap of each race. */
export function paceSeries(a, b) {
  const share = !sameTrack(a, b);
  const line = (timing) => {
    const { n, t } = fieldPace(timing);
    const usual = usualLap(timing);
    return { n, y: share ? t.map((time) => (time === null ? null : (time / usual - 1) * 100)) : t, usual };
  };
  return { share, a: line(a), b: line(b) };
}

// ---- One driver ---------------------------------------------------------------------------

/** The number of a driver for the address, or the letters where two share a number (as in the fifties). */
export const driverRef = (timing, driver) => (driver.num !== null && timing.drivers.filter((one) => one.num === driver.num).length === 1
  ? String(driver.num) : driver.code);
export const findDriver = (timing, ref) => timing.drivers.find((driver) => driverRef(timing, driver) === String(ref))
  || timing.drivers.find((driver) => driver.code === ref) || null;

/** The way between two points in the middle of all ways: one bad lap does not bend it. */
export function slope(xs, ys) {
  const found = [];
  for (let i = 0; i < xs.length; i += 1) for (let j = i + 1; j < xs.length; j += 1) if (xs[j] !== xs[i]) found.push((ys[j] - ys[i]) / (xs[j] - xs[i]));
  return median(found);
}

const FEW = 6; // laps a trend needs

/** Every stint: { compound, from, to, age, laps, pace, wear, best, left }. `left`: how far each lap was from the trend. */
export function stintsOf(timing, driver) {
  const clean = cleanLaps(timing).get(driver);
  return driver.stints.map((stint) => {
    const to = Math.min(stint.to ?? Infinity, driver.lap.n.at(-1) ?? stint.from);
    const laps = [...clean].filter(([n]) => n >= stint.from && n <= to);
    const [n, t] = [laps.map(([lap]) => lap), laps.map(([, i]) => driver.lap.t[i])];
    const wear = n.length >= FEW ? slope(n, t) : null;
    const base = wear === null ? null : median(t.map((time, i) => time - wear * n[i]));
    return {
      compound: stint.compound, from: stint.from, to, age: stint.age, laps: n.length,
      pace: median(t), best: t.length ? Math.min(...t) : null, wear,
      left: wear === null ? [] : t.map((time, i) => time - wear * n[i] - base),
    };
  }).filter((stint) => stint.to >= stint.from);
}

export function describeDriver(timing, driver) {
  const clean = cleanLaps(timing).get(driver);
  const race = isRace(timing);
  const field = race ? fieldPace(timing) : null;
  const stints = stintsOf(timing, driver);
  const long = stints.filter((stint) => stint.wear !== null);
  const times = cleanTimes(timing, driver);
  const left = median(long.flatMap((stint) => stint.left.map(Math.abs)));
  const column = (name) => median([...clean.values()].map((i) => driver.lap[name][i]).filter(known));
  const bestAt = driver.lap.n.indexOf(driver.best?.lap);
  const sectors = race ? ['s1', 's2', 's3'].map(column) : ['s1', 's2', 's3'].map((name) => driver.lap[name][bestAt] ?? null);
  const speeds = driver.lap.v.filter(known);
  const stops = tyreStops(driver);
  const passes = has(timing, 'overtakes') && placesWhole(timing) ? timing.overtakes.filter((one) => one.track) : null;
  const official = race ? driver.best : { time: driver.time ?? driver.best?.time ?? null, lap: driver.best?.lap ?? null };
  return {
    timing, driver, stints,
    finish: driver.pos,
    gained: race && driver.grid && driver.pos ? driver.grid - driver.pos : null,
    ownPace: race && times.length >= FEW ? median(times) : null,
    field: race && times.length >= FEW
      ? median([...clean].map(([n, i]) => (field.t[n - 1] ? (driver.lap.t[i] / field.t[n - 1] - 1) * 100 : null)).filter(known)) : null,
    best: official?.time ?? null,
    bestLap: official?.lap ?? null,
    bestTyre: official?.lap ? tyreOn(driver, official.lap) : null,
    steady: race ? left : null,
    steadyShare: race && left !== null ? (left / median(times)) * 100 : null,
    wear: race && long.length ? sum(long.map((stint) => stint.wear * stint.laps)) / sum(long.map((stint) => stint.laps)) : null,
    s1: sectors[0], s2: sectors[1], s3: sectors[2],
    topspeed: speeds.length ? Math.max(...speeds) : null,
    stops: race && has(timing, 'pits') ? stops.length : null,
    stood: stops.length && stops.every((pit) => pit.stop > 0) ? sum(stops.map((pit) => pit.stop)) / stops.length : null,
    pitTime: race && stops.length && stops.every((pit) => known(pit.lane)) ? sum(stops.map((pit) => pit.lane)) : null,
    passes: passes && passes.filter((one) => one.by === driver.num).length,
    lost: passes && passes.filter((one) => one.on === driver.num).length,
    led: race && has(timing, 'positions') && placesWhole(timing) ? driver.lap.pos.filter((pos) => pos === 1).length : null,
    driven: driver.lap.n.length,
    clean: clean.size,
    wetLaps: driver.lap.n.filter((n) => RAIN_TYRES.includes(tyreOn(driver, n)?.compound)).length,
  };
}

/** The same for drivers: the middle difference between two team mates in one race, 2024 to 2026. */
export const USUAL_DRIVERS = {
  finish: { abs: 3 }, gained: { abs: 3 }, ownPace: { rel: 0.3 }, field: { abs: 0.3 }, best: { rel: 0.6 }, steady: { abs: 0.06 },
  steadyShare: { abs: 0.07 }, wear: { abs: 0.022 }, s1: { rel: 0.4 }, s2: { rel: 0.4 }, s3: { rel: 0.4 }, topspeed: { abs: 5 },
  stops: { abs: 1 }, stood: { abs: 0.55 }, pitTime: { abs: 2.1 }, passes: { abs: 2 }, lost: { abs: 2 }, led: { abs: 20 }, driven: { abs: 10 }, flag: { abs: 11 },
};
/** And between two years, for one driver on one track: another car, often another weather. */
const YEARS_APART = {
  ownPace: { rel: 2.1 }, field: { abs: 0.48 }, best: { rel: 2 }, wear: { abs: 0.036 }, s1: { rel: 2 }, s2: { rel: 2.2 }, s3: { rel: 1.7 },
  topspeed: { abs: 9 }, pitTime: { abs: 10 },
};

const DRIVER_SAME_TRACK = new Set(['ownPace', 'best', 'steady', 'wear', 's1', 's2', 's3', 'topspeed', 'pitTime']);

const A_STOP = 22; // seconds in the pit lane

export const sameSession = (a, b) => a.timing.key === b.timing.key;

/** Laps that were clean for both: what two cars in one race are compared by. */
export function sharedLaps(a, b) {
  const [first, second] = [a, b].map((one) => cleanLaps(one.timing).get(one.driver));
  return [...first].filter(([n]) => second.has(n)).map(([n, i]) => ({ n, a: i, b: second.get(n) }));
}

/** The figures of two drivers, the biggest difference first. Takes two results of describeDriver(). */
export function compareDrivers(a, b) {
  const one = sameSession(a, b);
  const here = sameTrack(a.timing, b.timing);
  const usual = one || a.timing.year === b.timing.year ? USUAL_DRIVERS : { ...USUAL_DRIVERS, ...YEARS_APART };
  const races = isRace(a.timing) && isRace(b.timing);
  const shared = one && races ? sharedLaps(a, b) : null;
  const list = [];
  const ids = races
    ? ['finish', 'gained', 'ownPace', 'field', 'best', 'steady', 'steadyShare', 'wear', 's1', 's2', 's3', 'topspeed', 'stops', 'stood', 'pitTime', 'passes', 'lost', 'led', 'driven']
    : ['finish', 'best', 's1', 's2', 's3', 'topspeed', 'driven'];
  for (const id of ids) {
    let [x, y] = [a[id], b[id]];
    if (!known(x) || !known(y) || (DRIVER_SAME_TRACK.has(id) && !here)) continue;
    // A place in qualifying is not a place in the race, and laps of a race are not chosen one by one.
    if (['finish', 'driven', 's1', 's2', 's3'].includes(id) && isRace(a.timing) !== isRace(b.timing)) continue;
    if (id === 'field' && one) continue; // the same as the pace
    if (id === 'steadyShare' && here) continue;
    // Everybody at the flag has done the laps there were.
    if (id === 'driven' && races && a.driver.status === 'finished' && b.driver.status === 'finished') continue;
    if (id === 'driven' && !one && races) continue;
    if (id === 'led' && !x && !y) continue;
    const extra = {};
    if (shared && ['ownPace', 's1', 's2', 's3'].includes(id)) {
      // On the same laps, or the one who stopped early would look slow with his full tank.
      if (shared.length < FEW) continue;
      const column = id === 'ownPace' ? 't' : id;
      const pairs = shared.map((lap) => [a.driver.lap[column][lap.a], b.driver.lap[column][lap.b]]).filter((pair) => pair.every(known));
      if (pairs.length < FEW) continue;
      // Means, so that the difference shown is the difference of the two values shown; without the
      // tenth at each end, where one of the two was held up.
      pairs.sort((p, q) => (p[1] - p[0]) - (q[1] - q[0]));
      const cut = Math.floor(pairs.length / 10);
      const kept = pairs.slice(cut, pairs.length - cut);
      extra.laps = kept.length;
      x = sum(kept.map(([p]) => p)) / kept.length;
      y = sum(kept.map(([, q]) => q)) / kept.length;
    }
    const found = figure(id, x, y, extra, usual);
    // One stop more is worth a whole pit lane, and that is no wonder.
    if (id === 'pitTime' && a.stops !== b.stops) found.size = Math.abs(y - x) / A_STOP;    list.push(found);
  }
  if (one && races) {
    const [x, y] = [a, b].map(({ driver }) => (known(driver.gap) && driver.status === 'finished' ? driver.gap : null));
    if (x !== null && y !== null) list.push({ ...figure('flag', x, y, {}, USUAL_DRIVERS), to: x === y ? null : x < y ? 'a' : 'b' });
  }
  for (const own of list) own.notes = driverNotes(own, { a, b }, { one, here });
  return list.sort((p, q) => q.size - p.size);
}

function driverNotes({ id, laps }, two, { one, here }) {
  const { a, b } = two;
  const notes = [];
  const pace = ['ownPace', 's1', 's2', 's3', 'best', 'wear', 'steady'];
  if (laps && id === 'ownPace') notes.push({ id: 'shared', n: laps });
  if (id === 'best' && a.bestTyre && b.bestTyre && (a.bestTyre.compound !== b.bestTyre.compound || Math.abs((a.bestTyre.age ?? 0) - (b.bestTyre.age ?? 0)) >= 5)) {
    if (a.bestTyre.compound === b.bestTyre.compound) notes.push({ id: 'ages', a: a.bestTyre.age ?? 0, b: b.bestTyre.age ?? 0 });
    else notes.push({ id: 'tyres', a: a.bestTyre, b: b.bestTyre });
  }
  if (!one && pace.includes(id) && (a.wetLaps > 0) !== (b.wetLaps > 0)) {
    const side = a.wetLaps ? 'a' : 'b';
    notes.push({ id: 'wetLaps', side, n: Math.round((two[side].wetLaps / Math.max(1, two[side].driver.lap.n.length)) * 100) });
  }
  if (id === 'wear') notes.push({ id: 'fuelWear' });
  if (!one && id === 'ownPace') for (const side of SIDES) if (!knowsFlags(two[side].timing)) notes.push({ id: 'slowOut', side });
  const years = [a.timing.year, b.timing.year];
  if (here && ['ownPace', 'best'].includes(id) && Math.min(...years) < FIRST_OPENF1 && years[0] !== years[1]) {
    notes.push({ id: 'layout', from: Math.min(...years), to: Math.max(...years) });
  }
  if (id === 'finish' && !one) {
    const counts = SIDES.map((side) => two[side].timing.drivers.filter((driver) => driver.status !== 'dns').length);
    if (counts[0] !== counts[1]) notes.push({ id: 'started', a: counts[0], b: counts[1] });
  }
  if (id === 'stood') for (const side of SIDES) {
    const slow = Math.max(...tyreStops(two[side].driver).map((pit) => pit.stop));
    if (slow > two[side].stood + 2) notes.push({ id: 'slowStop', side, n: slow });
  }
  return notes;
}

/**
 * Who is ahead, lap by lap; more than zero is A. In one race it is the real gap on the road. In two
 * races on one track the laps that were clean for both are added up. On two tracks there is none.
 */
export function gapSeries(a, b) {
  if (!isRace(a.timing) || !isRace(b.timing)) return null;
  if (sameSession(a, b)) {
    if (!has(a.timing, 'positions')) return null;
    const second = new Map(b.driver.lap.n.map((n, i) => [n, b.driver.lap.gap[i]]));
    const n = Array.from({ length: a.timing.laps }, (_, i) => i + 1);
    const first = new Map(a.driver.lap.n.map((lap, i) => [lap, a.driver.lap.gap[i]]));
    return { real: true, n, y: n.map((lap) => (known(first.get(lap)) && known(second.get(lap)) ? second.get(lap) - first.get(lap) : null)) };
  }
  if (!sameTrack(a.timing, b.timing)) return null;
  const shared = sharedLaps(a, b);
  if (shared.length < FEW) return null;
  let total = 0;
  const ways = shared.map((lap) => (total += b.driver.lap.t[lap.b] - a.driver.lap.t[lap.a]));
  return { real: false, n: shared.map((lap) => lap.n), y: ways, laps: shared.length };
}

/** Lap times of a driver for the chart: seconds, or percent off the field's lap on the same lap of the race. */
export function lapSeries({ timing, driver }, share = false) {
  const clean = cleanLaps(timing).get(driver);
  const field = share ? fieldPace(timing) : null;
  const { n, t } = driver.lap;
  const of = (i) => {
    if (!(t[i] > 0)) return null;
    if (!share) return t[i];
    return field.t[n[i] - 1] ? (t[i] / field.t[n[i] - 1] - 1) * 100 : null;
  };
  return { n, all: n.map((lap, i) => of(i)), clean: n.map((lap, i) => (clean.has(lap) ? of(i) : null)), pits: tyreStops(driver).map((pit) => pit.lap) };
}

/** The limits of an axis that shows nearly all values and is not stretched by a few strange ones. */
export function limits(values, least = 0) {
  const sorted = values.filter(known).sort((p, q) => p - q);
  if (!sorted.length) return [0, 1];
  const at = (share) => sorted[Math.round((sorted.length - 1) * share)];
  const middle = at(0.5);
  const reach = (at(0.98) - at(0.02)) * 0.12;
  const low = Math.max(sorted[0], at(0.02) - reach * 2);
  const high = Math.min(sorted.at(-1), at(0.98) + reach * 2);
  return high - low < least ? [middle - least / 2, middle + least / 2] : [low - reach, high + reach];
}

// ---- Quick picks --------------------------------------------------------------------------

export const mateOf = (timing, driver) => timing.drivers.find((other) => other !== driver && other.team === driver.team && other.lap.n.length) || null;
export const placed = (timing, pos) => timing.drivers.find((driver) => driver.pos === pos) || null;

/** Whom a side shows when the address does not say: the winner, or the best one who is not `other`. */
export const firstDriver = (timing, other = null) => timing.drivers.find((driver) => driver !== other && driver.lap.n.length)
  || timing.drivers.find((driver) => driver !== other) || timing.drivers[0];
