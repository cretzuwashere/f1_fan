// What a race tells, worked out of its timing file (docs/TIMING-FORMAT.md). No drawing here.
// Drivers are named by their place in `timing.drivers`, because in the fifties two of them could
// share a car, and with it the number.
import { median } from '../../core/format.js';
import { LAP } from '../../core/timing.js';

const NEUTRAL = LAP.SC | LAP.VSC | LAP.RED;
const WET = new Set(['INTERMEDIATE', 'WET']);
const known = (value) => typeof value === 'number' && Number.isFinite(value);

export const isRace = (timing) => timing.type === 'R' || timing.type === 'S';

/** Puts what is asked for again and again into tables. */
export function makeRace(timing) {
  const { drivers } = timing;
  const rows = drivers.map((driver) => new Map(driver.lap.n.map((n, k) => [n, k])));
  const byNum = new Map();
  drivers.forEach((driver, i) => { if (!byNum.has(driver.num)) byNum.set(driver.num, i); });
  const has = new Set(timing.has);
  const race = {
    timing, drivers, laps: timing.laps, has, byNum,
    /** One field of one lap: value('t', driver, lap); null when it is not known. */
    value: (field, i, n) => { const k = rows[i].get(n); return k === undefined ? null : drivers[i].lap[field][k] ?? null; },
    started: (i) => drivers[i].status !== 'dns',
    wet: drivers.some((driver) => driver.stints.some((stint) => WET.has(stint.compound))) || timing.weather?.rain?.some((value) => value > 0) || false,
  };
  race.grid = gridOrder(race);
  race.fastest = fastestSoFar(race);
  return race;
}

/** Places on the grid without holes; the pit lane (0) comes last. Empty when the source has none. */
function gridOrder({ drivers, started }) {
  const list = drivers.map((driver, i) => ({ i, grid: driver.grid })).filter((one) => one.grid !== null && started(one.i));
  return list.sort((a, b) => (a.grid || 99) - (b.grid || 99)).map((one) => one.i);
}

/** The place a driver started from, with those from the pit lane behind everybody. */
export function gridPlace(race, i) {
  const { grid } = race.drivers[i];
  if (grid === null || grid === undefined) return null;
  return grid > 0 ? grid : race.grid.indexOf(i) + 1 || null;
}

/** For each lap the fastest valid one until then: { i, n, t }. */
function fastestSoFar({ drivers, laps, value }) {
  const found = [null];
  let best = null;
  for (let n = 1; n <= laps; n += 1) {
    drivers.forEach((driver, i) => {
      const t = value('t', i, n);
      if (known(t) && !(value('fl', i, n) & LAP.DELETED) && (!best || t < best.t)) best = { i, n, t };
    });
    found.push(best);
  }
  return found;
}

/** The tyres on the car during lap n: { compound, age, stint }; `age` counts this lap too. */
export function tyreAt(driver, n) {
  const stint = driver.stints.findIndex((one) => n >= one.from && n <= one.to);
  if (stint < 0) return null;
  const { compound, from, age } = driver.stints[stint];
  return { compound, stint, age: age === null ? null : age + n - from + 1 };
}

// Before 2023 the source has only the time in the pit lane: minutes there are a red flag, not a stop.
const RED_WAIT = 180;
const isStop = (pit) => (pit.kind === undefined ? !(pit.lane > RED_WAIT) : pit.kind === 'tyres');
export const stopsUntil = (driver, n) => driver.pits.filter((pit) => isStop(pit) && pit.lap <= n).length;

/**
 * The race as it stood when everybody had ended lap n; 0 is the grid. Rows in order:
 * { i, place, gap, ahead, state, ... }. `state`: 'running', 'lapped' (ended his race a lap or more
 * behind), 'out' (`since` is the lap on which he stopped), 'dsq', 'dns'. `known` is false when the
 * source lost laps and nobody's place is sure; then the last known order stands.
 */
export function stateAt(race, n) {
  const { drivers, laps, value } = race;
  const last = n === laps;
  const rows = drivers.map((driver, i) => {
    const row = { i, place: null, gap: null, ahead: null, state: 'running', since: null, tyre: null, stops: 0, inPit: false, outLap: false, time: null, rank: 0 };
    if (!race.started(i)) return { ...row, state: 'dns', rank: 4000 + i };
    if (n === 0) {
      const at = race.grid.indexOf(i);
      return { ...row, place: gridPlace(race, i), tyre: driver.stints[0] ? { ...tyreAt(driver, 1), age: driver.stints[0].age } : null, rank: at < 0 ? 900 + i : at };
    }
    const until = Math.min(n, driver.done);
    row.tyre = tyreAt(driver, until || 1);
    row.stops = stopsUntil(driver, n);
    if (last && driver.status === 'dsq') return { ...row, state: 'dsq', rank: 3000 + i };
    if (driver.done >= n) {
      row.place = last ? driver.pos ?? value('pos', i, n) : value('pos', i, n);
      row.gap = last && known(driver.gap) ? driver.gap : value('gap', i, n);
      row.time = value('t', i, n);
      row.inPit = driver.pits.some((pit) => pit.lap === n && pit.kind !== 'end');
      row.outLap = driver.pits.some((pit) => pit.lap === n - 1);
      row.rank = row.place ?? 500 + lastPlace(race, i, n);
      return row;
    }
    // A car that ends its race a lap behind never drives the last lap of the leader.
    if (driver.status === 'finished') return { ...row, state: 'lapped', place: driver.pos, rank: 600 + (driver.pos ?? i) };
    // Out; those who came further stand higher. The result may still give a place for 90 % of the race.
    return { ...row, state: 'out', since: Math.min(driver.done + 1, laps), place: last ? driver.pos : null, rank: last && driver.pos ? 600 + driver.pos : 2000 - driver.done + i / 100 };
  });
  rows.sort((a, b) => a.rank - b.rank);
  rows.forEach((row, k) => {
    const before = rows[k - 1];
    if (before && known(row.gap) && known(before.gap)) row.ahead = Math.max(0, row.gap - before.gap);
  });
  const running = rows.filter((row) => row.state === 'running');
  return { rows, known: n === 0 ? race.grid.length > 0 : running.some((row) => row.place !== null) };
}

function lastPlace(race, i, n) {
  for (let lap = n; lap > 0; lap -= 1) {
    const place = race.value('pos', i, lap);
    if (place !== null) return place;
  }
  return gridPlace(race, i) ?? 99;
}

/** Place for each lap from 0 (the grid) to the end, null where it is not known. */
export function placeLine(race, i) {
  const driver = race.drivers[i];
  const line = [gridPlace(race, i)];
  for (let n = 1; n <= race.laps; n += 1) line.push(n <= driver.done ? race.value('pos', i, n) : null);
  return line;
}

/** Seconds behind driver `base` on each lap (negative: in front), or behind the leader when base is null. */
export function gapLine(race, i, base = null) {
  const line = [null];
  for (let n = 1; n <= race.laps; n += 1) {
    const own = race.value('gap', i, n);
    const other = base === null ? 0 : race.value('gap', base, n);
    line.push(known(own) && known(other) ? own - other : null);
  }
  return line;
}

/** Who led when: [{ i, from, to }]. A lap with unknown places ends a period. */
export function leaders(race) {
  const list = [];
  for (let n = 1; n <= race.laps; n += 1) {
    const i = race.drivers.findIndex((driver, k) => race.value('pos', k, n) === 1);
    if (i < 0) continue;
    const before = list.at(-1);
    if (before?.i === i && before.to === n - 1) before.to = n;
    else list.push({ i, from: n, to: n });
  }
  return list;
}

/** The periods that touch lap n, the strongest first. */
const WEIGHT = { RED: 0, SC: 1, VSC: 2, DOUBLE: 3, YELLOW: 4 };
export function flagsOn(timing, n) {
  const found = (timing.flags || []).filter((flag) => flag.lap0 !== null && n >= flag.lap0 && n <= (flag.lap1 ?? flag.lap0));
  return found.sort((a, b) => WEIGHT[a.kind] - WEIGHT[b.kind]);
}

/** Seconds after t0 at which the leader ended lap n. */
export function leaderEnd(race, n) {
  const i = race.drivers.findIndex((driver, k) => race.value('pos', k, n) === 1);
  if (i < 0) return null;
  const next = race.value('at', i, n + 1);
  const from = race.value('at', i, n);
  const time = race.value('t', i, n);
  return next ?? (known(from) && known(time) ? from + time : null);
}

/** The weather at a moment: the nearest reading, or null when there is none within ten minutes. */
export function weatherAt(timing, at) {
  const list = timing.weather?.at || [];
  if (!list.length || at === null) return null;
  let near = 0;
  for (let k = 1; k < list.length; k += 1) if (Math.abs(list[k] - at) < Math.abs(list[near] - at)) near = k;
  if (Math.abs(list[near] - at) > 600) return null;
  const { air, track, hum, wind, rain } = timing.weather;
  return { air: air[near], track: track[near], hum: hum[near], wind: wind[near], rain: rain[near] };
}

/** The weather in a few numbers, while the cars were running. */
export function weatherSummary(timing, end) {
  const { at = [], air = [], track = [], rain = [] } = timing.weather || {};
  const during = at.map((when, k) => k).filter((k) => at[k] >= 0 && (end === null || at[k] <= end));
  if (!during.length) return null;
  return {
    air: median(during.map((k) => air[k])), track: median(during.map((k) => track[k])),
    rain: during.filter((k) => rain[k] > 0).length / during.length,
  };
}

// ---- Pit stops ---------------------------------------------------------------------------

/**
 * Every tyre stop: { i, lap, stop, lane, before, after, from, to, flag }. `before` is the place a lap
 * before the car came in, `after` the place when it had ended its first lap out of the pits.
 */
export function pitStops(race) {
  return race.drivers.flatMap((driver, i) => driver.pits.filter(isStop).map((pit) => {
    const before = pit.lap > 1 ? race.value('pos', i, pit.lap - 1) : gridPlace(race, i);
    const after = driver.done > pit.lap ? race.value('pos', i, pit.lap + 1) : null;
    const flags = race.value('fl', i, pit.lap) || 0;
    return {
      i, lap: pit.lap, stop: pit.stop, lane: pit.lane, before, after,
      from: tyreAt(driver, pit.lap), to: driver.stints.find((stint) => stint.from === pit.lap + 1) || null,
      flag: flags & LAP.SC ? 'SC' : flags & LAP.VSC ? 'VSC' : null,
    };
  }));
}

const HURRY = 5; // laps between two stops that still answer each other
const SLOW = 1.5; // seconds in the pit lane that explain a lost place by themselves

/**
 * Places that changed hands because two cars stopped on different laps. Two drivers, each with one
 * stop, at most five laps apart, and the order after both stops is the other way round. Left out:
 * anything under a safety car or a red flag, pairs that passed each other on the road, and changes
 * to or from rain tyres, where the weather decides and not the stop.
 * { kind: 'undercut' | 'overcut', by, on, first, second, gap, slow }: `gap` is the distance before
 * the first of the two stops, `slow` how much longer the loser spent in the pit lane, if it was a lot.
 */
export function undercuts(race) {
  const { drivers, value } = race;
  const found = [];
  const stops = drivers.flatMap((driver, i) => driver.pits.map((pit) => ({ ...pit, i })));
  const dry = (pit) => [pit.lap, pit.lap + 1].every((n) => !WET.has(tyreAt(drivers[pit.i], n)?.compound));
  const tyres = stops.filter((pit) => isStop(pit) && dry(pit));
  for (const early of tyres) {
    for (const late of tyres) {
      const [a, b, start, end] = [early.i, late.i, early.lap - 1, late.lap + 1];
      if (a === b || late.lap <= early.lap || late.lap > early.lap + HURRY || start < 1) continue;
      if (stops.some((pit) => pit !== early && pit !== late && (pit.i === a || pit.i === b) && pit.lap >= start && pit.lap <= end)) continue;
      const places = [value('pos', a, start), value('pos', b, start), value('pos', a, end), value('pos', b, end)];
      if (places.includes(null)) continue;
      const [a0, b0, a1, b1] = places;
      if ((a0 < b0) === (a1 < b1)) continue;
      let calm = true;
      for (let n = start; n <= end; n += 1) if ((value('fl', a, n) | value('fl', b, n)) & NEUTRAL) calm = false;
      if (!calm) continue;
      const road = race.timing.overtakes.some((pass) => pass.track && pass.lap >= start && pass.lap <= end
        && [pass.by, pass.on].includes(drivers[a].num) && [pass.by, pass.on].includes(drivers[b].num));
      if (road) continue;
      const kind = a1 < b1 ? 'undercut' : 'overcut';
      const [winner, loser] = kind === 'undercut' ? [early, late] : [late, early];
      const lost = known(loser.lane) && known(winner.lane) ? loser.lane - winner.lane : 0;
      found.push({
        kind, by: winner.i, on: loser.i, first: early.lap, second: late.lap,
        gap: Math.abs((value('gap', a, start) ?? NaN) - (value('gap', b, start) ?? NaN)), slow: lost > SLOW ? lost : null,
      });
    }
  }
  return found.sort((p, q) => p.first - q.first || p.second - q.second);
}

// ---- Pace --------------------------------------------------------------------------------

/**
 * Laps that show the pace: without the first lap, the pits, flags, safety cars and deleted times.
 * Before 2023 the source knows no flags, so there laps 7 % slower than the driver's middle one go too.
 */
export function cleanLaps(race, i) {
  const { lap } = race.drivers[i];
  const all = lap.n.map((n, k) => ({ n, t: lap.t[k], fl: lap.fl[k] })).filter((one) => one.fl === 0 && known(one.t));
  if (race.has.has('flags')) return all;
  const limit = median(all.map((one) => one.t)) * 1.07;
  return all.filter((one) => one.t <= limit);
}

export function quantile(sorted, share) {
  if (!sorted.length) return null;
  const at = (sorted.length - 1) * share;
  const low = Math.floor(at);
  return sorted[low] + (sorted[Math.min(low + 1, sorted.length - 1)] - sorted[low]) * (at - low);
}

function spreadOf(times) {
  const sorted = [...times].sort((a, b) => a - b);
  return {
    count: sorted.length, middle: quantile(sorted, 0.5), low: quantile(sorted, 0.25), high: quantile(sorted, 0.75),
    from: sorted[0] ?? null, to: quantile(sorted, 0.95),
  };
}

const ENOUGH = 5;

/** The pace of every driver, the quickest first; with `compound` only on those tyres. */
export function racePace(race, compound = null) {
  return race.drivers.map((driver, i) => {
    const laps = cleanLaps(race, i).filter((one) => !compound || tyreAt(driver, one.n)?.compound === compound);
    return { i, ...spreadOf(laps.map((one) => one.t)) };
  }).filter((row) => row.count >= ENOUGH).sort((a, b) => a.middle - b.middle);
}

/** Middle slope between all pairs of points: a single slow lap does not bend it. */
export function trend(points) {
  const slopes = [];
  for (let p = 0; p < points.length; p += 1) {
    for (let q = p + 1; q < points.length; q += 1) slopes.push((points[q][1] - points[p][1]) / (points[q][0] - points[p][0]));
  }
  return median(slopes);
}

/** Each stint of a driver: laps, middle clean lap, and how the times moved from lap to lap as driven. */
export function stintPace(race, i) {
  const clean = cleanLaps(race, i);
  const { stints, done } = race.drivers[i];
  return stints.filter((stint) => stint.from <= done).map((stint) => {
    const own = clean.filter((one) => one.n >= stint.from && one.n <= stint.to);
    return {
      compound: stint.compound, age: stint.age, from: stint.from, to: Math.min(stint.to, done), count: own.length,
      middle: own.length >= 3 ? median(own.map((one) => one.t)) : null,
      trend: own.length >= 6 ? trend(own.map((one) => [one.n, one.t])) : null,
    };
  });
}

/**
 * What one more lap on the tyres costs. A car gets quicker as it burns fuel, so lap times alone do
 * not tell. But fuel, track and wind are the same for all cars on the same lap, while the age of
 * the tyres is not. So every clean lap is explained, by least squares, as
 *   driver + number of the lap + compound + loss(compound) * age,
 * and `loss` is what remains for the tyres. Laps far off (traffic, mistakes) are left out in two rounds.
 * Returns [{ compound, laps, loss, error }] or null: in the rain, or when too little can be
 * compared, the question has no honest answer.
 */
export function tyreLoss(race) {
  if (race.wet || !race.has.has('stints') || !race.has.has('flags')) return null;
  let rows = race.drivers.flatMap((driver, i) => cleanLaps(race, i).map(({ n, t }) => {
    const tyre = tyreAt(driver, n);
    return tyre?.compound && tyre.age !== null ? { i, n, t, compound: tyre.compound, age: tyre.age } : null;
  })).filter(Boolean);
  const count = (compound) => rows.filter((row) => row.compound === compound);
  let kinds = [...new Set(rows.map((row) => row.compound))];
  kinds = kinds.filter((kind) => count(kind).length >= 60 && new Set(count(kind).map((row) => row.i)).size >= 4)
    .sort((a, b) => count(b).length - count(a).length);
  if (!kinds.length) return null;
  rows = rows.filter((row) => kinds.includes(row.compound));
  const whole = median(rows.map((row) => row.t));
  rows = rows.filter((row) => row.t < whole * 1.05);

  let fit = null;
  for (let round = 0; round < 3; round += 1) {
    fit = leastSquares(rows, kinds, whole);
    if (!fit) return null;
    if (round < 2) {
      const limit = 3 * 1.4826 * median(fit.rest.map(Math.abs));
      rows = rows.filter((row, k) => Math.abs(fit.rest[k]) <= limit);
    }
  }
  const compounds = kinds.map((compound, k) => ({
    compound, laps: count(compound).length, loss: fit.loss[k], error: fit.error[k],
  })).filter((one) => one.error <= 0.02);
  return compounds.length ? compounds : null;
}

function leastSquares(rows, kinds, whole) {
  const cars = [...new Set(rows.map((row) => row.i))];
  const laps = [...new Set(rows.map((row) => row.n))];
  const [car, lap] = [new Map(cars.map((i, k) => [i, k])), new Map(laps.map((n, k) => [n, cars.length + k]))];
  const start = cars.length + laps.length;
  const size = start + kinds.length * 2 - 1;
  if (rows.length < size + 30) return null;
  // One column each for driver and lap, then for the compound (the first one is the base) and the age.
  const columns = rows.map((row) => {
    const kind = kinds.indexOf(row.compound);
    const list = [[car.get(row.i), 1], [lap.get(row.n), 1], [start + kinds.length - 1 + kind, row.age]];
    if (kind) list.push([start + kind - 1, 1]);
    return list;
  });
  const matrix = Array.from({ length: size }, () => new Float64Array(size * 2));
  const right = new Float64Array(size);
  columns.forEach((list, r) => {
    for (const [p, a] of list) {
      right[p] += a * (rows[r].t - whole);
      for (const [q, b] of list) matrix[p][q] += a * b;
    }
  });
  // Drivers and laps can be shifted against each other; a touch of weight on zero settles it.
  for (let p = 0; p < size; p += 1) { if (p < start) matrix[p][p] += 1e-6; matrix[p][size + p] = 1; }
  if (!invert(matrix, size)) return null;
  const answer = matrix.map((line) => right.reduce((sum, value, q) => sum + line[size + q] * value, 0));
  const rest = rows.map((row, r) => row.t - whole - columns[r].reduce((sum, [p, a]) => sum + a * answer[p], 0));
  const variance = rest.reduce((sum, value) => sum + value * value, 0) / (rows.length - size);
  const at = (k) => start + kinds.length - 1 + k;
  return {
    rest,
    loss: kinds.map((kind, k) => answer[at(k)]),
    error: kinds.map((kind, k) => Math.sqrt(variance * matrix[at(k)][size + at(k)])),
  };
}

/** Gauss and Jordan, in place: the right half becomes the inverse. False when there is none. */
function invert(matrix, size) {
  for (let p = 0; p < size; p += 1) {
    let best = p;
    for (let r = p + 1; r < size; r += 1) if (Math.abs(matrix[r][p]) > Math.abs(matrix[best][p])) best = r;
    if (Math.abs(matrix[best][p]) < 1e-9) return false;
    [matrix[p], matrix[best]] = [matrix[best], matrix[p]];
    const own = matrix[p];
    const by = own[p];
    for (let c = 0; c < size * 2; c += 1) own[c] /= by;
    for (let r = 0; r < size; r += 1) {
      const factor = matrix[r][p];
      if (r === p || factor === 0) continue;
      for (let c = 0; c < size * 2; c += 1) matrix[r][c] -= factor * own[c];
    }
  }
  return true;
}

// ---- Places on the road ------------------------------------------------------------------

/** Passes on the road: every one, per driver (made and suffered) and per lap. */
export function passes(race) {
  const list = race.timing.overtakes.filter((pass) => pass.track && race.byNum.has(pass.by) && race.byNum.has(pass.on))
    .map((pass) => ({ by: race.byNum.get(pass.by), on: race.byNum.get(pass.on), lap: pass.lap, pos: pass.pos }));
  const made = race.drivers.map(() => 0);
  const lost = race.drivers.map(() => 0);
  const laps = Array.from({ length: race.laps + 1 }, () => 0);
  for (const pass of list) {
    made[pass.by] += 1;
    lost[pass.on] += 1;
    if (pass.lap !== null && pass.lap <= race.laps) laps[pass.lap] += 1;
  }
  return { list, made, lost, laps };
}

/** Grid and finish of everybody who has both: { i, grid, finish, won }. */
export function gridToFinish(race) {
  return race.drivers.map((driver, i) => ({ i, grid: gridPlace(race, i), finish: driver.pos }))
    .filter((row) => row.grid !== null && row.finish !== null && race.started(row.i))
    .map((row) => ({ ...row, won: row.grid - row.finish })).sort((a, b) => a.finish - b.finish);
}

// ---- Laps, sectors, speed ----------------------------------------------------------------

const NO_SECTOR = LAP.IN | LAP.OUT | LAP.DELETED | LAP.FIRST;

/**
 * The best of every driver in any session: { i, best, lap, s: [s1, s2, s3], ideal, speed, speedLap }.
 * Sectors come from whole laps between the pits; the ideal lap is their sum.
 */
export function bests(timing) {
  return timing.drivers.map((driver, i) => {
    const { lap } = driver;
    const low = (field) => lap[field].reduce((least, value, k) => (known(value) && value > 0 && !(lap.fl[k] & NO_SECTOR) && (least === null || value < least) ? value : least), null);
    const s = [low('s1'), low('s2'), low('s3')];
    let fast = -1;
    lap.v.forEach((value, k) => { if (known(value) && (fast < 0 || value > lap.v[fast])) fast = k; });
    const ideal = s.includes(null) ? null : Math.round((s[0] + s[1] + s[2]) * 1000) / 1000;
    const best = driver.best?.time ?? null;
    return {
      i, best, lap: driver.best?.lap ?? null, s, speed: fast < 0 ? null : lap.v[fast], speedLap: fast < 0 ? null : lap.n[fast],
      // Rounding of the source can make the sum a thousandth slower than the lap itself.
      ideal: ideal !== null && best !== null ? Math.min(ideal, best) : ideal,
    };
  }).filter((row) => row.best !== null).sort((a, b) => a.best - b.best);
}

/** The championship around the race: drivers or teams, in the order after it. */
export function standings(entries) {
  const rows = entries.map((entry, i) => ({ i, champ: entry.champ })).filter(({ champ }) => champ && known(champ.after?.[0]))
    .map(({ i, champ }) => ({
      i, before: champ.before[0], pointsBefore: champ.before[1] ?? 0, after: champ.after[0], points: champ.after[1],
      won: champ.after[1] - (champ.before[1] ?? 0), moved: known(champ.before[0]) ? champ.before[0] - champ.after[0] : 0,
    }));
  return rows.sort((a, b) => a.after - b.after);
}

// ---- One lap in words --------------------------------------------------------------------

/** What happened on lap n, the weightiest first: [{ kind, ... }]. The page finds the words. */
export function eventsOn(race, n) {
  const { timing, drivers, value } = race;
  if (n < 1) return [];
  const found = [];
  const leader = (lap) => drivers.findIndex((driver, i) => value('pos', i, lap) === 1);
  for (const flag of timing.flags) {
    if (!['SC', 'VSC', 'RED'].includes(flag.kind)) continue;
    if (flag.lap0 === n) found.push({ kind: 'flag', flag: flag.kind, start: flag.start === true, begins: true });
    if (flag.lap1 === n && flag.lap1 !== flag.lap0) found.push({ kind: 'flag', flag: flag.kind, start: flag.start === true, begins: false });
  }
  const [now, before] = [leader(n), n > 1 ? leader(n - 1) : race.grid[0] ?? -1];
  const winner = n === race.laps ? drivers.findIndex((driver) => driver.pos === 1) : -1;
  if (winner >= 0) found.push({ kind: 'finish', i: winner });
  if (now >= 0 && before >= 0 && now !== before) found.push({ kind: 'leader', i: now, before });
  drivers.forEach((driver, i) => {
    if (driver.status === 'dnf' && Math.min(driver.done + 1, race.laps) === n) found.push({ kind: 'out', i, reason: driver.reason ?? null });
  });
  for (const pass of timing.overtakes) {
    if (pass.track && pass.lap === n && race.byNum.has(pass.by) && race.byNum.has(pass.on)) {
      found.push({ kind: 'pass', i: race.byNum.get(pass.by), on: race.byNum.get(pass.on), pos: pass.pos });
    }
  }
  drivers.forEach((driver, i) => driver.pits.forEach((pit) => {
    if (pit.lap === n && isStop(pit)) {
      found.push({ kind: 'stop', i, stop: pit.stop, lane: pit.lane, from: tyreAt(driver, n)?.compound ?? null, to: driver.stints.find((stint) => stint.from === n + 1)?.compound ?? null });
    }
    if (pit.lap === n && pit.kind === 'through') found.push({ kind: 'through', i });
  }));
  const fast = race.fastest[n];
  if (n > 1 && fast && fast.n === n && n > race.laps * 0.15) found.push({ kind: 'fastest', i: fast.i, time: fast.t });
  for (const message of timing.messages) if (message.kind === 'penalty' && message.lap === n && message.at >= 0) found.push({ kind: 'penalty', message });
  return found;
}

/** The race in a few facts for the headline. */
export function summary(race) {
  const { drivers, timing } = race;
  // `start`: the field only follows the safety car to a start; nobody called it out.
  const periods = (kind) => timing.flags.filter((flag) => flag.kind === kind && !flag.start).length;
  const winner = drivers.findIndex((driver) => driver.pos === 1);
  const second = drivers.find((driver) => driver.pos === 2);
  const lead = leaders(race);
  return {
    winner, margin: second?.gap ?? null, grid: winner < 0 ? null : drivers[winner].grid,
    leaders: new Set(lead.map((one) => one.i)).size, changes: Math.max(0, lead.length - 1),
    passes: timing.overtakes.filter((pass) => pass.track).length,
    stops: drivers.reduce((sum, driver) => sum + stopsUntil(driver, Infinity), 0),
    sc: periods('SC'), vsc: periods('VSC'), red: periods('RED'),
    out: drivers.filter((driver) => driver.status === 'dnf').length, started: drivers.filter((driver) => driver.status !== 'dns').length,
  };
}
