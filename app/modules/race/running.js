// Qualifying, practice and testing: who was quick when, worked out of the timing file. No drawing here.
import { median } from '../../core/format.js';
import { LAP } from '../../core/timing.js';
import { trend, tyreAt } from './model.js';

const known = (value) => typeof value === 'number' && Number.isFinite(value);
export const isQualifying = (timing) => timing.type === 'Q' || timing.type === 'SQ';

/**
 * The parts of the session in seconds after its start: three in qualifying, one in practice.
 * A part ends with the chequered flag, or, when a red flag ended it, with the word of race control.
 */
export function phases(timing) {
  const last = Math.max(0, ...timing.drivers.map((driver) => endOfLap(driver, driver.lap.n.length - 1) ?? 0));
  const over = timing.messages.filter((message) => /^(CHEQUERED FLAG|SESSION FINISHED|(S?Q\d|SESSION) WILL NOT BE RESUMED)/.test(message.text) && message.at > 0).map((message) => message.at).sort((a, b) => a - b);
  const started = timing.messages.filter((message) => message.text === 'SESSION STARTED').map((message) => message.at);
  // Two such messages without a start between them speak of the same end.
  const ends = over.filter((at, k) => !k || (at - over[k - 1] > 200 && (!started.length || started.some((one) => one > over[k - 1] && one < at))));
  if (!isQualifying(timing)) return [{ from: 0, to: ends[0] ?? last }];
  if (ends.length < 3) return [];
  return ends.slice(0, 3).map((to, k) => ({ from: k ? started.find((at) => at > ends[k - 1]) ?? ends[k - 1] : 0, to }));
}

/** When lap k (by its place in the list) was over. */
export function endOfLap(driver, k) {
  const { at, t } = driver.lap;
  if (k < 0) return null;
  return known(at[k]) && known(t[k]) ? at[k] + t[k] : at[k + 1] ?? null;
}

/** Every timed lap that counts: { i, n, t, end, part, compound, age }, in the order they were set. */
export function timedLaps(timing, parts = phases(timing)) {
  return timing.drivers.flatMap((driver, i) => driver.lap.n.map((n, k) => {
    const { t, at, fl } = driver.lap;
    const end = endOfLap(driver, k);
    if (!known(t[k]) || !known(at[k]) || end === null || fl[k] & (LAP.OUT | LAP.IN | LAP.DELETED)) return null;
    // A lap begun before the flag still counts for the part.
    const part = parts.findIndex((one) => at[k] <= one.to);
    if (part < 0) return null;
    // Quicker than the official time of the part: taken away later, without a word from race control.
    const official = driver.q?.[part];
    if (known(official) && t[k] < official - 0.0005) return null;
    const tyre = tyreAt(driver, n);
    return { i, n, t: t[k], end, part, compound: tyre?.compound ?? null, age: tyre?.age ?? null };
  }).filter(Boolean)).sort((a, b) => a.end - b.end);
}

/** How many go on to the next part: with 22 cars six fall out each time, with 20 five. */
export const goOn = (timing, part) => (part === 0 ? (timing.drivers.length > 20 ? 16 : 15) : part === 1 ? 10 : Infinity);

/**
 * The order as it stood at a moment: { part, rows: [{ i, time, n, gap, state, compound, age }] }.
 * `state`: 'in', 'danger' (would fall out now), 'out' (`since` is the part he fell out in).
 * Times count only within a part, as in a real qualifying.
 */
export function orderAt(timing, at, { parts, laps }) {
  const race = isQualifying(timing);
  let part = parts.findLastIndex((one) => at >= one.from);
  part = Math.max(0, part);
  // The source says "did not start" of some who only had no time in the last part.
  let field = timing.drivers.map((driver, i) => i).filter((i) => timing.drivers[i].lap.n.length > 0 || timing.drivers[i].pos !== null);
  const away = timing.drivers.map((driver, i) => i).filter((i) => !field.includes(i));
  let gone = [];
  let rows = [];
  for (let p = 0; p <= part; p += 1) {
    const best = new Map();
    for (const lap of laps) {
      if (lap.part !== p || (p === part && lap.end > at)) continue;
      if (!best.has(lap.i) || lap.t < best.get(lap.i).t) best.set(lap.i, lap);
    }
    const lead = Math.min(...[...best.values()].map((lap) => lap.t));
    rows = field.map((i) => {
      const lap = best.get(i);
      return { i, time: lap?.t ?? null, n: lap?.n ?? null, gap: lap ? lap.t - lead : null, compound: lap?.compound ?? null, age: lap?.age ?? null, state: 'in', since: null };
    }).sort((a, b) => (a.time ?? 1e9) - (b.time ?? 1e9) || a.i - b.i);
    if (race) {
      const limit = goOn(timing, p);
      const over = at >= parts[p].to && p === part && !laps.some((lap) => lap.part === p && lap.end > at);
      rows.forEach((row, k) => { if (k >= limit) { row.state = p < part || over ? 'out' : 'danger'; row.since = p; } });
      if (p < part) {
        gone = [...rows.slice(limit), ...gone];
        field = rows.slice(0, limit).map((row) => row.i);
      }
    }
  }
  return { part, rows: [...rows, ...gone, ...away.map((i) => ({ i, time: null, n: null, gap: null, compound: null, age: null, state: 'dns', since: null }))] };
}

/** Each time the best lap of a part was beaten: { i, n, t, end, part, by }. */
export function records(laps) {
  const best = new Map();
  return laps.filter((lap) => {
    const before = best.get(lap.part);
    if (before && lap.t >= before.t) return false;
    best.set(lap.part, lap);
    lap.by = before ? before.t - lap.t : null;
    return true;
  });
}

/** Every run between two visits to the garage: { i, compound, age, from, to, laps }, times in seconds. */
export function runs(timing) {
  return timing.drivers.flatMap((driver, i) => {
    const { n, fl } = driver.lap;
    const list = [];
    n.forEach((lap, k) => {
      const start = driver.lap.at[k];
      const before = list.at(-1);
      if (!before || fl[k] & LAP.OUT || before.over) {
        if (start === null) return;
        const tyre = tyreAt(driver, lap);
        list.push({ i, compound: tyre?.compound ?? null, age: tyre?.age ? tyre.age - 1 : tyre?.age ?? null, from: start, to: endOfLap(driver, k) ?? start, first: lap, laps: 0, over: false });
      }
      const run = list.at(-1);
      run.laps += 1;
      const end = endOfLap(driver, k);
      if (end !== null) run.to = Math.max(run.to, end);
      if (fl[k] & LAP.IN) run.over = true;
    });
    return list;
  });
}

/** Laps driven on each compound: [{ i, total, on: { SOFT: 12 } }], the busiest first. */
export function tyreUse(timing) {
  return timing.drivers.map((driver, i) => {
    const on = {};
    for (const lap of driver.lap.n) {
      const compound = tyreAt(driver, lap)?.compound ?? 'UNKNOWN';
      on[compound] = (on[compound] || 0) + 1;
    }
    return { i, total: driver.lap.n.length, on };
  }).filter((row) => row.total > 0).sort((a, b) => b.total - a.total);
}

const LONG = 5;
const STEADY = 1.03; // the slowest lap of a long run is at most this much slower than its middle lap

/**
 * Long runs: at least five clean laps in a row on one set, all within three per cent of their
 * middle time, so that a quick lap with slow ones around it is not taken for one.
 */
export function longRuns(timing) {
  return timing.drivers.flatMap((driver, i) => driver.stints.flatMap((stint) => {
    const { n, t, fl } = driver.lap;
    const found = [];
    let row = [];
    const close = () => {
      const best = steadyPart(row);
      if (best) found.push({ i, compound: stint.compound, age: stint.age === null ? null : stint.age + best[0].n - stint.from, from: best[0].n, to: best.at(-1).n, count: best.length, middle: median(best.map((lap) => lap.t)), trend: best.length >= 6 ? trend(best.map((lap) => [lap.n, lap.t])) : null });
      row = [];
    };
    n.forEach((lap, k) => {
      if (lap < stint.from || lap > stint.to) return;
      if (fl[k] & ~LAP.YELLOW & ~LAP.DELETED || !known(t[k])) close();
      else row.push({ n: lap, t: t[k] });
    });
    close();
    return found;
  })).sort((a, b) => a.middle - b.middle);
}

/** The longest part of a row of laps that is steady, or null when it is shorter than five. */
function steadyPart(row) {
  let best = null;
  for (let from = 0; from + LONG <= row.length; from += 1) {
    for (let to = row.length; to - from >= LONG && to - from > (best?.length ?? 0); to -= 1) {
      const part = row.slice(from, to);
      const middle = median(part.map((lap) => lap.t));
      if (part.every((lap) => lap.t <= middle * STEADY && lap.t >= middle / STEADY)) best = part;
    }
  }
  return best;
}
