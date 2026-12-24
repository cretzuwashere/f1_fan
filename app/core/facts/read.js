// A session made ready for the makers of facts: laps by number, places, penalties, known names. Pure.
import { trackId } from '../jolpica.js';
import { LAP } from '../timing.js';
import { placeOf, readHistory } from './past.js';
import { say } from './words.js';

const NEUTRAL = LAP.SC | LAP.VSC | LAP.RED;
export const known = (value) => typeof value === 'number' && Number.isFinite(value);
export const sum = (list) => list.reduce((a, b) => a + b, 0);
/** The first of those with the highest score. A sentence that claims "the most" needs `tops`: there may be a tie. */
export const best = (list, score) => list.reduce((a, b) => (a === null || score(b) > score(a) ? b : a), null);
/** All that share the first place. */
export function tops(list, score) {
  const most = Math.max(...list.map(score));
  return list.filter((x) => score(x) === most);
}
/** The longest chains of neighbours in a list; all of them where several are equally long. */
export function chains(list, joined) {
  const all = [];
  for (const x of list) if (all.length && joined(all.at(-1).at(-1), x)) all.at(-1).push(x); else all.push([x]);
  return tops(all, (chain) => chain.length);
}
export function middle(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const half = sorted.length >> 1;
  if (!sorted.length) return null;
  return sorted.length % 2 ? sorted[half] : (sorted[half - 1] + sorted[half]) / 2;
}
export const range = (from, to) => Array.from({ length: Math.max(0, to - from + 1) }, (_, i) => from + i);

const WORDS = {
  R: { the: say('the race', 'cursa'), of: say('of the race', 'al cursei'), a: say('race', 'cursă') },
  S: { the: say('the sprint', 'sprintul'), of: say('of the sprint', 'al sprintului'), a: say('sprint', 'sprint') },
};

/** Some rows of practice sessions shout: "Paul ARON". */
const calm = (name) => name?.replace(/\p{Lu}{3,}/gu, (word) => word[0] + word.slice(1).toLowerCase()) ?? null;

function readCar(d) {
  const laps = d.lap.n.map((n, i) => ({
    n, t: d.lap.t[i], s1: d.lap.s1?.[i] ?? null, s2: d.lap.s2?.[i] ?? null, s3: d.lap.s3?.[i] ?? null, v: d.lap.v?.[i] ?? null,
    pos: d.lap.pos?.[i] ?? null, gap: d.lap.gap?.[i] ?? null, fl: d.lap.fl[i], clean: d.lap.fl[i] === 0 && known(d.lap.t[i]),
  }));
  const at = new Map(laps.map((lap) => [lap.n, lap]));
  const done = d.done ?? 0;
  const whole = done > 0 && range(1, done).every((n) => known(at.get(n)?.t));
  return {
    d, num: d.num, code: d.code, name: calm(d.name) ?? d.code, team: d.team, color: d.color, pos: d.pos, grid: d.grid, done, laps,
    stints: d.stints ?? [], pits: d.pits ?? [], whole, driven: whole ? sum(range(1, done).map((n) => at.get(n).t)) : null,
    lap: (n) => at.get(n) ?? null, penalty: null, flag: false,
  };
}

/**
 * Seconds added to the time after the flag. The official time and the sum of the laps differ by the
 * same few tenths for everybody; whatever is left over is a penalty of 5, 10, ... seconds. `null`
 * when it cannot be told.
 */
function findPenalties(cars) {
  const rest = (car) => (car.whole && known(car.d.time) ? car.d.time - car.driven : null);
  const all = cars.map(rest).filter(known);
  const usual = middle(all);
  // With laps missing for everybody the sums mean nothing.
  if (all.length < 3 || Math.abs(usual) > 2) return;
  for (const car of cars) {
    const more = rest(car) === null ? null : rest(car) - usual;
    if (more === null) continue;
    const steps = Math.round(more / 5) * 5;
    if (Math.abs(more - steps) < 1 && steps >= 0 && steps <= 60) car.penalty = steps;
  }
}

/** So many jumps of 6 degrees from one minute to the next mean a broken sensor. */
const JUMPY = 5;

/** Everything the makers of facts about one session may ask for. */
export function readSession(timing, { history = null, season = null, circuit = null, calendar = null } = {}) {
  const race = timing.type === 'R' || timing.type === 'S';
  // Laps that were filled in from Jolpica have neither sectors nor speed: "the fastest of the race" may be among them.
  const partly = timing.filled?.laps ? ['sectors', 'trap'] : [];
  const has = (...what) => what.every((one) => timing.has.includes(one) && !partly.includes(one));
  const cars = timing.drivers.filter((d) => d.status !== 'dns').map(readCar);
  const H = readHistory(history);
  const place = placeOf(timing, H, trackId);
  const S = {
    timing, type: timing.type, race, has, cars, laps: timing.laps, year: timing.year, place, season, calendar, H,
    event: `${place} ${timing.year}`, words: WORDS[timing.type] ?? null, openf1: timing.source === 'openf1',
    byNum: new Map(cars.map((car) => [car.num, car])),
    link: { id: 'race', params: { s: timing.key } },
  };
  // The ruler fits the tracks of today, not those of 1998.
  S.km = S.openf1 && circuit?.length ? circuit.length / 1000 : null;
  S.distance = S.km && race ? S.km * S.laps : null;
  /**
   * Weather readings between the start and the flag: [{ t, air, track, rain }]. A track temperature of
   * exactly 0 is a reading that was lost. A sensor that keeps jumping (São Paulo 2026: 23, 36, 23, 34)
   * is not believed at all, then `track` is null everywhere.
   */
  S.readings = () => {
    const end = race ? S.winner?.d.time : Infinity;
    if (!has('weather') || !timing.weather || !(end > 0)) return [];
    const { at, air, track, rain } = timing.weather;
    const rows = at.map((t, i) => ({ t, air: air?.[i] ?? null, track: track?.[i] || null, rain: rain?.[i] ?? null })).filter((r) => r.t >= 0 && r.t <= end);
    const heat = rows.map((r) => r.track).filter(known);
    const jumps = heat.filter((v, i) => i > 0 && Math.abs(v - heat[i - 1]) >= 6).length;
    return jumps < JUMPY ? rows : rows.map((r) => ({ ...r, track: null }));
  };
  if (!race) return S;

  findPenalties(cars);
  S.placed = cars.filter((car) => car.pos !== null).sort((a, b) => a.pos - b.pos);
  S.winner = S.placed[0]?.pos === 1 ? S.placed[0] : null;
  S.second = S.placed[1]?.pos === 2 ? S.placed[1] : null;
  // OpenF1 has a row for a lap that was only begun, Jolpica has none for a car that was out on lap 1.
  S.starters = S.openf1 ? cars.filter((car) => car.laps.length > 0) : cars;
  // Old races: who is "not started" may have been in a first start that did not count (Spa 1998).
  S.sureStart = S.openf1 || timing.drivers.every((d) => d.status !== 'dns');
  // Nine tenths of the distance are enough for a place, also for a car that stopped before the end.
  for (const car of S.placed) {
    const i = car.d.lap.n.indexOf(car.done);
    const last = (car.d.lap.at?.[i] ?? NaN) + (car.d.lap.t[i] ?? NaN);
    car.flag = car.d.status === 'finished' && !(car.done < S.laps && last < S.winner?.d.time - 1);
  }
  /** Those with a place that also took the flag. */
  S.home = S.placed.filter((car) => car.flag);
  /** Cars in the order in which they ended lap n; empty where a place is unknown. */
  const orders = new Map();
  S.order = (n) => {
    if (!orders.has(n)) orders.set(n, cars.filter((car) => known(car.lap(n)?.pos)).sort((a, b) => a.lap(n).pos - b.lap(n).pos));
    return orders.get(n);
  };
  S.leader = (n) => (S.order(n)[0]?.lap(n).pos === 1 ? S.order(n)[0] : null);
  /** The leader is known on every single lap, and nobody lost the win after the flag. */
  const all = range(1, S.laps);
  S.leadersKnown = has('positions') && all.every((n) => S.leader(n));
  const flagged = S.winner && cars.some((car) => car.penalty && car.done === S.laps && S.winner.driven !== null && car.driven < S.winner.driven);
  S.wonAfterwards = Boolean(flagged) || cars.some((car) => car.d.status === 'dsq' && car.done >= S.laps && S.winner?.driven && car.driven && car.driven < S.winner.driven);
  S.led = (car) => all.filter((n) => S.leader(n) === car).length;

  const neutral = (n) => Boolean((S.leader(n) ?? S.winner)?.lap(n)?.fl & NEUTRAL);
  S.neutral = neutral;
  /** Laps of real racing: flags are known, nothing neutral on it or on the lap before, not the first two. */
  S.green = has('flags', 'positions') ? all.filter((n) => n > 2 && n < S.laps && S.leader(n) && !neutral(n) && !neutral(n - 1)) : [];
  S.red = has('flags') ? timing.flags.some((f) => f.kind === 'RED') : true;
  /** Safety cars that were called, virtual ones and red flags. A start behind the safety car is none of them. */
  S.neutrals = has('flags') ? timing.flags.filter((f) => ['SC', 'VSC', 'RED'].includes(f.kind) && !f.start) : [];
  S.starts = has('flags') ? timing.flags.filter((f) => f.start) : [];
  const on = (f, n) => f.lap0 !== null && n >= f.lap0 && n <= f.lap1;
  /** Laps of the leader with a called safety car on track, with `virtual` also those under a virtual one. */
  // Both have to agree: a start behind the car also marks the lap after it, which it leaves in the first second.
  S.behindCar = (virtual = false) => all.filter((n) => (S.leader(n)?.lap(n).fl & (virtual ? LAP.SC | LAP.VSC : LAP.SC))
    && S.neutrals.some((f) => (f.kind === 'SC' || (virtual && f.kind === 'VSC')) && on(f, n))).length;
  S.wet = cars.some((car) => car.stints.some((s) => s.compound === 'INTERMEDIATE' || s.compound === 'WET'));

  /** Passes on the road; null when the source has none, or lost the places for much of the race. */
  const whole = all.filter((n) => S.leader(n)).length >= S.laps * 0.9;
  S.passes = has('overtakes') && whole ? timing.overtakes.filter((o) => o.track && S.byNum.has(o.by) && S.byNum.has(o.on)) : null;
  S.stops = has('pits') ? cars.flatMap((car) => car.pits.filter((p) => p.kind === 'tyres').map((p) => ({ ...p, car }))) : null;
  S.timed = has('stops') && S.stops ? S.stops.filter((p) => known(p.stop)).sort((a, b) => a.stop - b.stop) : [];
  /** Some stops have no time: then "the quickest" is only the quickest of those that do. */
  S.allTimed = S.timed.length === S.stops?.length;
  /** The place a car started from; whoever starts from the pit lane is behind all others. */
  S.start = (car) => (car.grid === null || car.grid === undefined ? null : car.grid > 0 ? car.grid : S.starters.length);

  /** The same race in the history since 1950, if both agree on the winner. */
  const past = timing.type === 'R' && H ? H.at(timing.year, timing.round) : null;
  if (past && S.winner && past.c === trackId(timing.circuit)) {
    const words = S.winner.name;
    if (H.winnersOf(past).some((id) => H.driver(id) === words) || H.find(words) === past.win) S.past = past;
  }
  S.past ??= null;
  S.row = season?.rounds.find((round) => round.key === timing.key) ?? null;
  return S;
}
