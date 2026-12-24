// Every kind of fact: one small made-up session (season, history) in which it is true, and one in
// which it has to stay silent. All people, teams and tracks here are invented.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { collect, rarity, run, summary, weightOf } from '../../app/core/facts/engine.js';
import {
  COMPARE, DRIVER, KEYS, PRACTICE, QUALI, RACE, SEASON, TEAM, TRACK, compareFacts, historyFacts, kindOf, pairOf, raceFacts, topics,
} from '../../app/core/facts/index.js';
import { readTopic } from '../../app/core/facts/history.js';
import { pick } from '../../app/core/facts/pick.js';
import { readSession } from '../../app/core/facts/read.js';
import { atMost, outlier, readSeason } from '../../app/core/facts/season.js';
import { GPS, LAPS, TIMES, day, de, duration, names, nth, num } from '../../app/core/facts/words.js';

const LETTERS = [...'ABCDEFGHIJKLMNOPQRST'];
const LAPS_ = 50;
const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
const sum = (list) => list.reduce((a, b) => a + b, 0);
const nameOf = (letter) => `Pilot ${letter}`;

// ---- A plain race -----------------------------------------------------------------------------
// 20 cars, 50 laps, two stops each, one retirement, one yellow flag: nothing to write home about.

/** The team of the car that finishes 1st, 2nd, ...: six teams in the first ten. */
const TEAM_OF = [1, 2, 3, 1, 2, 4, 3, 5, 6, 4, 5, 6, 7, 8, 7, 8, 9, 10, 9, 10].map((n) => `T${n}`);
const PLANS = ['MHM', 'MHH', 'HMH', 'MHM', 'MHH', 'HMH', 'MHM', 'MHH', 'HMH', 'MHM', 'MHH', 'HMH', 'MHM', 'MHH', 'HMH', 'MHM', 'MHH', 'MHM', 'SHM', 'SH'];
const COMPOUND = { S: 'SOFT', M: 'MEDIUM', H: 'HARD', I: 'INTERMEDIATE' };

/** The order at the end of a lap: neighbours change places now and then, the lead changes twice. */
function plainOrder(n) {
  const list = [...LETTERS];
  const swap = (i) => { [list[i], list[i + 1]] = [list[i + 1], list[i]]; };
  if (n > 15 && n <= 30) { for (let i = 1; i < 17; i += 2) swap(i); swap(18); swap(17); }
  if (n > 30 && n <= 35) for (let i = 0; i < 19; i += 2) swap(i);
  return n > 30 ? list.filter((l) => l !== 'T') : list;
}

const by = (t, letter) => t.drivers.find((d) => d.code === letter.repeat(3));
const at = (d, n) => d.lap.n.indexOf(n);

/** Gives places and gaps of a lap by the order of the cars, two seconds between neighbours. */
function setOrder(t, n, letters) {
  letters.forEach((letter, i) => { const d = by(t, letter); d.lap.pos[at(d, n)] = i + 1; d.lap.gap[at(d, n)] = i * 2; });
}
const orderOf = (t, n) => t.drivers.filter((d) => at(d, n) >= 0).sort((a, b) => a.lap.pos[at(a, n)] - b.lap.pos[at(b, n)]).map((d) => d.code[0]);
/** Puts one car on a place for some laps; the others move up or down. */
function hold(t, letter, pos, from, to = from) {
  for (const n of range(from, to)) { const list = orderOf(t, n).filter((l) => l !== letter); list.splice(pos - 1, 0, letter); setOrder(t, n, list); }
}
/** Changes the finishing gaps; the times follow. */
function gaps(t, values) {
  for (const [letter, gap] of Object.entries(values)) { const d = by(t, letter); d.gap = gap; d.time = typeof gap === 'number' ? 4560 + gap : null; if (typeof gap === 'number') d.done = LAPS_; }
}
const setLap = (t, letter, n, values) => { const d = by(t, letter); for (const [key, value] of Object.entries(values)) d.lap[key][at(d, n)] = value; };
const swapGrid = (t, a, b) => { const [p, q] = [by(t, a), by(t, b)]; [p.grid, q.grid] = [q.grid, p.grid]; };
const drop = (t, ...what) => { t.has = t.has.filter((one) => !what.includes(one)); };
/** A flag over some laps, also in the flags of the laps. */
function putFlag(t, kind, lap0, lap1, more = {}) {
  t.flags.push({ kind, from: (lap0 - 1) * 91, to: lap1 * 91, lap0, lap1, sector: null, ...more });
  const bit = { SC: 8, VSC: 16, RED: 32 }[kind];
  for (const d of t.drivers) for (const n of range(lap0, lap1)) if (at(d, n) >= 0) d.lap.fl[at(d, n)] |= bit;
}
const retire = (t, letter, done) => {
  const d = by(t, letter);
  Object.assign(d, { pos: null, time: null, gap: null, status: 'dnf', done });
  for (const key of Object.keys(d.lap)) d.lap[key].length = done;
};
const pass = (t, lap, a, b, pos = 9) => t.overtakes.push({ at: lap * 91, lap, by: by(t, a).num, on: by(t, b).num, pos, track: true });
const plan = (t, letter, compounds, stops) => {
  const d = by(t, letter);
  const ends = [...stops, d.done];
  d.stints = [...compounds].map((c, i) => ({ compound: COMPOUND[c], from: i ? stops[i - 1] + 1 : 1, to: ends[i], age: 0 }));
  d.pits = stops.map((lap) => ({ lap, lane: 22, stop: 2.6, at: lap * 91, kind: 'tyres' }));
};

function plainRace(edit = () => {}, base = {}) {
  const t = {
    schema: 1, key: '100', source: 'openf1', year: 2030, type: 'R', round: 10, name: 'Test Grand Prix', circuit: 9001, place: 'Testring',
    date: '2030-07-07', start: '2030-07-07T13:00:00Z', laps: LAPS_,
    has: ['laps', 'sectors', 'trap', 'positions', 'grid', 'pits', 'stops', 'stints', 'flags', 'messages', 'weather', 'overtakes', 'radio', 'champ'],
    flags: [{ kind: 'YELLOW', from: 900, to: 920, lap0: 10, lap1: 10, sector: 4 }], messages: [], radio: [],
    weather: { at: range(-5, 80).map((i) => i * 60), air: range(-5, 80).map(() => 22), track: range(-5, 80).map(() => 32), hum: [], wind: [], rain: range(-5, 80).map(() => 0) },
    overtakes: [], ...base,
  };
  t.drivers = LETTERS.map((letter, i) => {
    const lapped = i >= 14;
    const done = i === 19 ? 30 : lapped ? LAPS_ - 1 : LAPS_;
    const n = range(1, done);
    // The best lap of everybody is number 40; every other lap is three tenths slower.
    const s = (lap, share) => Number(((90 + i * 0.041 + (lap % 2) * 0.3 - (lap === 40 ? 0.5 : 0)) * share).toFixed(3));
    const gap = i === 0 ? 0 : 4 + i * 2;
    return {
      num: i + 1, code: letter.repeat(3), name: nameOf(letter), team: TEAM_OF[i], color: '#888888', pos: i === 19 ? null : i + 1,
      grid: i % 2 ? i : i + 2, points: [25, 18, 15, 12, 10, 8, 6, 4, 2, 1][i] ?? 0, status: i === 19 ? 'dnf' : 'finished', done,
      time: lapped ? null : 4560 + gap, gap: i === 19 ? null : lapped ? '+1 LAP' : gap,
      best: { lap: done >= 40 ? 40 : 20, time: s(done >= 40 ? 40 : 20, 1) },
      lap: {
        n, t: n.map((lap) => s(lap, 1)), s1: n.map((lap) => s(lap, 0.3)), s2: n.map((lap) => s(lap, 0.4)), s3: n.map((lap) => s(lap, 0.3)), v: n.map(() => 320 - i),
        at: n.map(() => 0), pos: n.map(() => null), gap: n.map(() => null), fl: n.map((lap) => (lap === 1 ? 128 : lap === 10 + (i % 10) || lap === 27 + (i % 10) ? 2 : 0)),
      },
      stints: [], pits: [], champ: { before: [i + 1, 200 - i * 9], after: [i + 1, 225 - i * 10] },
    };
  });
  t.drivers.forEach((d, i) => {
    plan(t, d.code[0], PLANS[i], i === 19 ? [19] : [10 + (i % 10), 27 + (i % 10)]);
    d.pits.forEach((p, k) => { p.stop = 2.5 + ((i * 7 + k * 3) % 9) / 10; });
  });
  t.drivers[0].pits[0].stop = 2.3;
  t.drivers[1].pits[0].stop = 2.3;
  t.drivers[2].pits[0].stop = null;
  for (const n of range(1, LAPS_)) setOrder(t, n, plainOrder(n));
  // 60 passes, three by every car and three on it, one for the lead.
  range(0, 59).forEach((k) => pass(t, 2 + (k % 49), LETTERS[k % 20], LETTERS[(k + 1 + Math.floor(k / 20) * 3) % 20], k === 0 ? 1 : 2 + (k % 19)));
  edit(t);
  // The laps have to add up to the time at the flag, less a penalty.
  for (const d of t.drivers) {
    const end = d.time ?? (d.status === 'finished' ? 4590 : null);
    if (end !== null) d.lap.t[0] = Number((end - 0.3 - (d.penalty ?? 0) - sum(d.lap.t.slice(1))).toFixed(3));
    d.lap.t.forEach((_, i) => { d.lap.at[i] = sum(d.lap.t.slice(0, i)); });
  }
  return t;
}

const CIRCUIT = { length: 5244 };
const readRace = (edit, options = {}, base) => readSession(plainRace(edit, base), { circuit: CIRCUIT, ...options });

// ---- A plain history --------------------------------------------------------------------------
// Three drivers take turns for 39 races on 39 tracks; the 40th is the race above, won by a.

function plainHistory(edit = () => {}) {
  const team = { a: 'red', b: 'blue', c: 'green' };
  const rows = range(0, 39).map((i) => {
    const win = 'abc'[i % 3];
    return { y: 2025 + Math.floor(i / 8), c: `track${i}`, win, team: team[win], grid: 2, pole: 'q', podium: [win, 'defghij'[i % 7], 'klmno'[i % 5]] };
  });
  const now = Object.assign(rows[39], { y: 2030, r: 10, c: '9001' });
  edit(rows, now);
  return historyOf(rows);
}
/** Rows without a round get the next one of their year; the winner always stands on the podium. */
function historyOf(rows, champions = {}) {
  const turn = new Map();
  const races = rows.map((row) => {
    const r = row.r ?? (turn.get(row.y) ?? 0) + 1;
    turn.set(row.y, r);
    const podium = row.podium[0] === row.win ? row.podium : [row.win, ...row.podium.filter((d) => d !== row.win)].slice(0, 3);
    return { name: 'Test Grand Prix', ...row, r, podium, d: new Date(Date.UTC(row.y, 2, r * 7)).toISOString().slice(0, 10) };
  });
  return {
    races, drivers: Object.fromEntries([...'abcdefghijklmnopqrstuvwxyz'].map((id) => [id, nameOf(id.toUpperCase())])),
    teams: { red: 'Red', blue: 'Blue', green: 'Green', gold: 'Gold', grey: 'Grey', pink: 'Pink' },
    circuits: Object.fromEntries(races.map((race) => [race.c, [`${race.c} Circuit`, 'Nowhere', race.c === '9001' ? 'Testring' : race.c]])), champions,
  };
}
/** The race above in the middle of an edited history. */
const inHistory = (edit, race) => readRace(race, { history: plainHistory(edit) });

// ---- The race: kind, the change that makes it true, what it says, and a silent case if the plain
// race is not one ------------------------------------------------------------------------------

const RACE_ROWS = [
  ['finish.metres', (t) => gaps(t, { B: 0.5 }), /After 262 km, Pilot A won by 0\.500 s: 29 m/],
  ['finish.per-km', (t) => gaps(t, { B: 7.9 + 12.1 }), /won by 20\.000 s: on average 0\.08 s for every kilometre/],
  ['finish.pair', (t) => gaps(t, { D: 8.05 }), /0\.050 s decided who was 3rd: Pilot C, not Pilot D/],
  ['finish.podium', () => {}, /within 8\.000 s: Pilot A, Pilot B and Pilot C/, (t) => gaps(t, { C: '+1 LAP' })],
  ['finish.ten', () => {}, /first ten finished within 22\.0 s/, (t) => gaps(t, { J: '+1 LAP' })],
  ['finish.unlapped-few', (t) => gaps(t, Object.fromEntries([...'IJKLMN'].map((l) => [l, '+1 LAP']))), /Only 8 cars drove the full 50 laps\. The other 11/],
  ['finish.unlapped-all', (t) => gaps(t, { O: 32, P: 34, Q: 36, R: 38, S: 40 }), /all 19 drove the full distance/],
  ['finish.void', (t) => gaps(t, { D: 28, E: 30, F: 32, G: 34, H: 36, I: 38, J: 40 }), /Between Pilot C in 3rd and Pilot D in 4th there were 20\.0 s/],
  ['finish.laps-down', (t) => { by(t, 'S').gap = '+3 LAPS'; }, /Pilot S was classified 3 laps down: Pilot A drove 16 km more/],
  ['finish.one-two', (t) => { by(t, 'B').team = 'T1'; }, /First and second for T1: Pilot A ahead of Pilot B by 6\.000 s/],
  ['finish.teams', (t) => { by(t, 'D').team = 'T8'; by(t, 'E').team = 'T9'; }, /8 different teams/],
  ['finish.pairs', (t) => { by(t, 'H').team = 'T6'; }, /Ten places, five teams/],
  ['lead.robbed', (t) => hold(t, 'B', 1, 1, 49), /Pilot B led 49 of the 50 laps\. Pilot A led one: the last/],
  ['lead.late', (t) => hold(t, 'B', 1, 1, 30), /for the first time on lap 36 of 50/],
  ['lead.every', (t) => hold(t, 'A', 1, 31, 35), /led at the end of every one of the 50 laps/],
  ['lead.many', (t) => hold(t, 'C', 1, 40), /3 drivers led at least one lap: Pilot A, Pilot B and Pilot C/],
  ['lead.changes', (t) => { hold(t, 'B', 1, 5); hold(t, 'B', 1, 10); }, /the lead changed 6 times/],
  ['lead.pole-lost', (t) => hold(t, 'B', 5, 1), /Pilot B started first and ended the opening lap 5th/],
  ['lead.fallen', (t) => hold(t, 'H', 1, 3), /Pilot H led one lap and finished 8th/],
  ['lead.retired', (t) => hold(t, 'T', 1, 3, 6), /Pilot T led 4 laps and never saw the flag/],
  ['lead.from-behind', (t) => hold(t, 'A', 8, 20), /At the end of lap 20, Pilot A was 8th/],
  ['lead.melted', (t) => { gaps(t, { B: 2 }); setLap(t, 'B', 40, { gap: 12 }); }, /On lap 40, Pilot A led by 12\.0 s\. At the flag, 2\.0 s were left/],
  ['lead.shadow', (t) => hold(t, 'A', 1, 31, 35), /Pilot B spent 35 laps in second place and not one in first/],
  ['place.climb', (t) => swapGrid(t, 'H', 'O'), /Pilot H started 16th and finished 8th/],
  ['place.fall', (t) => swapGrid(t, 'L', 'C'), /Pilot L started 4th and finished 12th/],
  ['place.launch', (t) => hold(t, 'I', 3, 1), /for Pilot I to go from 10th to 3rd/],
  ['place.comeback', (t) => hold(t, 'E', 15, 20), /Pilot E was 15th at the end of lap 20 and finished 5th/],
  ['place.statue', (t) => hold(t, 'K', 11, 1, 30), /Pilot J was 10th for 30 laps in a row, from lap 1 to lap 30/],
  ['place.same', (t) => { by(t, 'C').grid = 3; by(t, 'D').grid = 4; by(t, 'E').grid = 5; }, /3 cars finished exactly where they had started/],
  ['place.frozen', (t) => swapGrid(t, 'A', 'B'), /The first 2 finished in the order of the grid/],
  ['place.tour', (t) => range(3, 11).forEach((pos) => hold(t, 'J', pos, pos)), /Pilot J ended laps in \d+ places, anything from 3rd to 11th/],
  ['pass.many', () => {}, /60 passes on the road in 50 laps: 1\.2 per lap/, (t) => drop(t, 'overtakes')],
  ['pass.few', (t) => { t.overtakes.length = 10; }, /Only 10 passes on the road in 50 laps/],
  ['pass.burst', (t) => { for (const l of 'CDE') pass(t, 30, l, 'S', 18); }, /4 of the 63 passes on the road came on one lap, number 30/],
  ['pass.king', (t) => { for (const l of 'CDE') pass(t, 45, 'G', l); }, /than Pilot G: 6/],
  ['pass.treadmill', (t) => { by(t, 'E').grid = 5; }, /Pilot E made 3 passes on the road and finished where the day had begun: 5th/],
  ['pass.backwards', (t) => { swapGrid(t, 'L', 'C'); pass(t, 45, 'L', 'A'); }, /Pilot L passed 4 times on the road, and still lost 8 places/],
  ['pass.rivals', (t) => { pass(t, 41, 'C', 'R'); pass(t, 42, 'R', 'C'); pass(t, 43, 'C', 'R'); }, /Pilot C and Pilot R traded places on the road 3 times/],
  ['pass.victim', (t) => { pass(t, 41, 'C', 'R'); pass(t, 42, 'D', 'R'); }, /Pilot R was passed on the road 5 times, more often than anybody else/],
  ['pass.place', (t) => { pass(t, 41, 'C', 'S', 9); pass(t, 42, 'D', 'S', 9); }, /The most wanted place of the race was 9th: it changed hands on the road 5 times/],
  ['pass.quiet', (t) => { t.overtakes = t.overtakes.filter((o) => o.lap < 10 || o.lap > 20); }, /From lap 10 to lap 20 nobody passed/],
  ['pass.for-lead', (t) => pass(t, 44, 'B', 'A', 1), /The lead was won on the road twice, on laps 2 and 44/],
  ['pass.not-the-lead', (t) => { t.overtakes[0].pos = 2; }, /60 passes on the road, not one of them for the lead/],
  ['pass.none-needed', (t) => { t.overtakes = t.overtakes.filter((o) => o.by !== 1); }, /Pilot A started 2nd and won without a single pass/],
  ['pass.lap-hero', (t) => { for (const l of 'ABC') pass(t, 45, 'G', l); }, /Pilot G passed 3 cars on the road in a single lap, number 45/],
  ['fight.train', (t) => { setLap(t, 'D', 40, { gap: 4.5 }); setLap(t, 'E', 40, { gap: 5 }); setLap(t, 'F', 40, { gap: 5.5 }); }, /At the end of lap 40, 4 cars ran in one train, from 3rd to 6th/],
  ['fight.stuck', (t) => range(36, 45).forEach((n) => setLap(t, 'D', n, { gap: 4.5 })), /Pilot D ended 10 laps less than a second behind Pilot C/],
  ['fight.lonely', (t) => range(36, 49).concat(range(3, 15)).forEach((n) => LETTERS.slice(4, 19).forEach((l, i) => setLap(t, l, n, { gap: i ? 24 + i * 2 : 15 }))), /Pilot E ended 27 laps with no rival within five seconds/],
  ['fight.duel', (t) => range(40, 46).forEach((n) => setLap(t, 'B', n, { gap: 0.6 })), /The first two cars ended 7 of the 50 laps less than a second apart/],
  ['pace.backmarker', (t) => range(37, 46).forEach((n) => setLap(t, 'N', n, { t: 85 })), /Pilot N finished 14th and still went faster than Pilot A, who won, on 10 of \d+ laps/],
  ['pace.echo', (t) => { setLap(t, 'C', 6, { t: 91.234 }); setLap(t, 'C', 7, { t: 91.234 }); }, /Pilot C drove laps 6 and 7 in the same time to the thousandth: 1:31\.234/],
  ['pace.mirror', (t) => { setLap(t, 'A', 8, { t: 91.5 }); setLap(t, 'D', 8, { t: 91.5 }); }, /Lap 8: Pilot A and Pilot D, both in T1 cars/],
  ['pace.triplet', (t) => { for (const l of 'ABC') setLap(t, l, 8, { t: 91.5 }); }, /On lap 8, Pilot A, Pilot B and Pilot C all set the same time/],
  ['pace.metronome', (t) => range(40, 45).forEach((n) => setLap(t, 'C', n, { t: 91 + n / 1000 })), /Pilot C drove 6 laps in a row that all fit into a tenth of a second, from lap 40 to lap 45/],
  ['pace.fastest-far', (t) => { by(t, 'J').best = { lap: 44, time: 85 }; }, /1:25\.000, was driven by Pilot J, who finished 10th/],
  ['pace.fastest-gap', () => {}, /The fastest lap of Pilot A was 0\.041 s better/, (t) => plan(t, 'S', 'IHM', [18, 35])],
  ['pace.fastest-last', (t) => { by(t, 'A').best = { lap: 50, time: 85 }; }, /the very last one: Pilot A, lap 50/],
  ['pace.fastest-early', (t) => { by(t, 'A').best = { lap: 20, time: 85 }; }, /on lap 20 of 50, with the fuel for 30 laps/],
  ['pace.tight', () => {}, /all 20 cars that got past half distance fit into 1\.\d+ s/, (t) => { for (const l of 'JKLMNOPQRS') by(t, l).best = null; }],
  ['pace.winner-slow', (t) => { by(t, 'A').best = { lap: 40, time: 89.7 }; }, /Pilot A is only 5th\. In the race, 1st/],
  ['pace.jigsaw', (t) => { setLap(t, 'B', 41, { s1: 26 }); setLap(t, 'C', 41, { s2: 35 }); }, /belong to three drivers\. Put together they make a lap/],
  ['pace.trap-winner', (t) => { by(t, 'A').lap.v.fill(290); }, /Pilot A was only 20th of 20, with 290 km\/h/],
  ['pace.trap-far', (t) => { by(t, 'J').lap.v[5] = 345; }, /Highest speed at the trap: Pilot J, 345 km\/h\. Place at the finish: 10/],
  ['stop.slowest', (t) => { by(t, 'F').pits[1].stop = 12; }, /Pilot F stood still for 12\.0 s on lap 32: longer than the 4 quickest stops/],
  ['stop.quickest', (t) => { by(t, 'F').pits[1].stop = 1.9; by(t, 'C').pits[0].stop = 2.7; }, /The quickest stop: 1\.9 s, Pilot F, lap 32\. .* covers 109 m/],
  ['stop.total', (t) => { by(t, 'C').pits[0].stop = 2.5; }, /All 39 tyre changes of the race together: 1 min \d+ s/],
  ['stop.no-lane', (t) => { by(t, 'B').pits.forEach((p) => { p.lane = 30; }); }, /the race goes to Pilot B, not Pilot A, by 10\.0 s/],
  ['stop.rush', (t) => { for (const l of 'ABCDE') by(t, l).pits[0].lap = 15; }, /On lap 15, 7 cars came in for tyres at once/],
  ['stop.most', (t) => plan(t, 'G', 'MHMHM', [8, 18, 28, 38]), /Pilot G came in for tyres 4 times and finished 7th/],
  ['stop.none', (t) => plan(t, 'G', 'H', []), /Pilot G finished 7th without coming in once: 50 laps on one set of hards/],
  ['stop.unlucky', (t) => { putFlag(t, 'SC', 20, 23); plan(t, 'G', 'MHM', [19, 36]); by(t, 'G').pits[0].at = 19 * 91 - 30; for (const l of 'ABCD') by(t, l).pits[1].at = 20 * 91; }, /Pilot G came in for tyres 30 s before the safety car\. 6 cars stopped behind it/],
  ['stop.late', (t) => plan(t, 'G', 'MHM', [20, 48]), /Pilot G changed tyres with 2 laps to go/],
  ['stop.few', (t) => { for (const l of LETTERS) plan(t, l, 'MH', [24]); }, /19 cars at the finish and only 20 tyre changes/],
  ['tyre.longest', (t) => plan(t, 'G', 'MH', [19]), /Pilot G drove 31 of the 50 laps on one set of hards: 163 km/],
  ['tyre.softs', (t) => plan(t, 'G', 'HMS', [17, 33]), /Pilot T made one set of softs last 19 laps/],
  ['tyre.odd-one', (t) => { plan(t, 'S', 'MHM', [18, 35]); plan(t, 'T', 'MH', [19]); plan(t, 'G', 'SHM', [16, 33]); }, /Pilot G was the only one to start on softs\. From 8th up to 7th/],
  ['tyre.same-plan', (t) => { for (const l of 'BCE') plan(t, l, 'MHM', [12, 30]); }, /10 of the 19 cars at the finish had the same idea about tyres: medium, hard, medium/],
  ['tyre.plans', (t) => { plan(t, 'B', 'HHM', [12, 30]); plan(t, 'C', 'MMH', [12, 30]); }, /19 cars at the finish, 6 different tyre plans/],
  ['tyre.winner-alone', (t) => plan(t, 'A', 'HHM', [12, 30]), /Nobody else at the finish had driven the winning tyre plan of Pilot A: hard, hard, medium/],
  ['tyre.unused', (t) => { plan(t, 'S', 'MHM', [18, 35]); plan(t, 'T', 'MH', [19]); }, /Nobody drove a single lap on softs/],
  ['tyre.zoo', (t) => plan(t, 'S', 'IHM', [18, 35]), /4 different kinds of tyres saw the track in one race: soft, medium, hard and intermediate/],
  ['flag.sc-laps', (t) => putFlag(t, 'SC', 20, 26), /The safety car was out on 7 of the 50 laps: 14% of the race/],
  ['flag.calm', (t) => { t.flags = []; }, /50 laps without a single yellow flag/],
  ['flag.red-wait', (t) => t.flags.push({ kind: 'RED', from: 1000, to: 2800, lap0: 11, lap1: 11, sector: null }), /The red flag stopped the race for 30 minutes/],
  ['flag.wiped', (t) => { setLap(t, 'C', 19, { gap: 10 }); putFlag(t, 'SC', 20, 24); }, /Pilot A led by 10\.0 s at the end of lap 19\. Then came the safety car/],
  ['flag.early', (t) => putFlag(t, 'SC', 2, 4), /They raced for 1 min 31 s before the first safety car/],
  ['flag.deleted', (t) => range(3, 9).concat(12, 13).forEach((n) => setLap(t, 'K', n, { fl: 64 })), /9 lap times were deleted in one race/],
  ['flag.penalty', (t) => { by(t, 'D').penalty = 5; }, /Pilot D crossed the line 2nd\. 5 seconds of penalty later: 4th/],
  ['flag.won-later', (t) => { gaps(t, { B: 3 }); by(t, 'B').penalty = 5; }, /Pilot B crossed the line first\. Pilot A won/],
  ['flag.seconds', (t) => { t.messages = [5, 10, 10].map((s, i) => ({ at: 1000 * i, num: i + 1, text: `FIA STEWARDS: ${s} SECOND TIME PENALTY FOR CAR ${i + 1}` })); }, /handed out 25 seconds of penalties, shared by 3 drivers/],
  ['flag.all-home', (t) => { t.drivers.pop(); }, /All 19 cars that started also finished/],
  ['flag.few-home', (t) => { for (const l of 'PQRS') retire(t, l, 20); }, /20 cars started, 15 finished/],
  ['flag.lap-one', (t) => { retire(t, 'S', 0); retire(t, 'T', 0); }, /2 cars did not complete the first lap: Pilot S and Pilot T/],
  ['air.turn', (t) => { t.weather.track = t.weather.at.map((s) => 40 - Math.max(0, s) / 600); }, /the asphalt cooled from 40\.0 °C to 32\.4 °C/],
  ['air.hot', (t) => { t.weather.track[30] = 51.5; }, /The asphalt reached 51\.5 °C, the air 22\.0 °C/],
  ['air.cold', (t) => t.weather.track.fill(18), /The asphalt never got warmer than 18\.0 °C/],
  ['air.rain-slicks', (t) => { t.weather.rain[30] = 1; }, /Rain was measured during the race, and nobody changed to rain tyres/],
  ['radio.most', (t) => { t.radio = range(0, 19).map((i) => ({ at: i, num: i < 8 ? 2 : i - 5 })); }, /8 of the 20 messages from the radio that were published came from the car of Pilot B/],
  ['champ.new-leader', (t) => { by(t, 'A').champ = { before: [2, 190], after: [1, 215] }; by(t, 'B').champ = { before: [1, 195], after: [2, 210] }; }, /Pilot A arrived 5 points behind Pilot B in the championship and left 5 points ahead/],
  ['champ.tie', (t) => { by(t, 'D').champ.after = [4, 205]; }, /After round 10, Pilot C and Pilot D had exactly the same number of points: 205/],
  ['champ.first-points', (t) => { by(t, 'J').champ = { before: [18, 0], after: [17, 1] }; }, /Pilot J scored for the first time in 2030, in round 10/],
  ['road.fast', () => {}, /Pilot A averaged 237 km\/h, stops included: a marathon every 10 min 41 s/, null, { circuit: { length: 6000 } }],
  ['road.slow', () => {}, /won at an average of only 158 km\/h/, null, { circuit: { length: 4000 } }],
  ['road.together', () => {}, /All cars together drove 5\s?113 km: 13% of the way round the Earth/, null, {}, { circuit: null }],
];

const PAST_ROWS = [
  ['past.grid', (rows, now) => { now.grid = 8; }, /Pilot A won from 8th on the grid\. Nobody had done that from so far back in the 39 Grands Prix before/],
  ['past.pole-curse', (rows) => { for (const i of [5, 15, 25, 35]) rows[i].c = '9001'; }, /Nobody has ever won from pole at Testring: 5 races so far/],
  ['past.pole-run', (rows, now) => { for (const i of [15, 25, 35]) Object.assign(rows[i], { c: '9001', grid: 1 }); now.grid = 1; }, /At Testring pole has now won 4 times in a row/],
  ['past.first-win', (rows, now) => { for (const row of rows) if (row !== now && row.win === 'a') row.win = 'd'; }, /A first: Pilot A is driver number 4 to win a Grand Prix since 1950/],
  ['past.first-podium', (rows, now) => { now.podium[1] = 'x'; }, /First podium: Pilot X/],
  ['past.podium-again', (rows) => rows.slice(20, 39).forEach((row) => { row.podium = row.podium.map((d) => (d === 'h' ? 'd' : d)); }), /Pilot H was back on a podium after 20 Grands Prix without one/],
  ['past.level', (rows) => { rows[2].win = 'b'; }, /Win number 14 for Pilot A: now level with Pilot B/],
  ['past.driver-wait', (rows, now) => rows.slice(20, 39).forEach((row) => { if (row.win === 'a') row.win = 'd'; }), /20 Grands Prix went by between two wins of Pilot A/],
  ['past.team-wait', (rows) => rows.slice(20, 39).forEach((row) => { if (row.team === 'red') row.team = 'blue'; }), /Red had not won for 20 Grands Prix/],
  ['past.team-first', (rows, now) => { now.team = 'gold'; }, /The first Grand Prix win for Gold/],
  ['past.here-again', (rows) => { rows[6].c = '9001'; rows[12].c = '9001'; }, /Pilot A has now won at Testring 3 times: 2025, 2026 and 2030/],
  ['past.streak', (rows) => { rows[37].win = 'a'; rows[38].win = 'a'; }, /The 4th Grand Prix in a row won by Pilot A/],
  ['past.streak-over', (rows) => { rows[36].win = 'c'; rows[37].win = 'c'; }, /Pilot A put an end to 4 wins in a row by Pilot C/],
  ['past.team-streak', (rows) => rows.slice(36, 39).forEach((row) => { row.team = 'red'; }), /The 4th Grand Prix in a row for Red/],
  ['past.carousel', (rows) => { rows[36].win = 'd'; }, /4 Grands Prix in a row, 4 different winners/],
  ['past.trio', (rows, now) => { rows[9].podium = [...now.podium].reverse(); rows[9].win = 'o'; }, /The same three on the podium for the 2nd time: Pilot A, Pilot H and Pilot O/],
  ['past.years-ago', (rows) => rows.unshift({ y: 2010, r: 3, c: '9001', win: 'e', team: 'blue', grid: 1, pole: 'e', podium: ['e', 'd', 'f'] }), /20 years earlier at Testring, Pilot E won for Blue, from pole/],
];

/** No half-made sentences, in either language. */
function sound(fact, id) {
  for (const text of [fact.text, fact.detail].filter(Boolean)) {
    for (const lang of ['en', 'ro']) {
      assert.ok(text[lang]?.length > 1, `${id} has no ${lang}`);
      assert.doesNotMatch(text[lang], /undefined|NaN|null|Infinity|\[object| {2}|!/, `${id} ${lang}: ${text[lang]}`);
    }
  }
  assert.ok(Array.isArray(fact.about ?? []), id);
  assert.ok(fact.p !== undefined ? fact.p >= 0 && fact.p <= 1 : Number.isFinite(fact.value), `${id} has neither a chance nor a value`);
}
function speaks(makers, id, input, pattern) {
  const fact = [makers[id](input)].flat().filter(Boolean)[0];
  assert.ok(fact, `${id} is silent where it should speak`);
  sound(fact, id);
  assert.match(fact.text.en.replaceAll('\u00a0', ' '), pattern, fact.text.en);
}
/** Goes through all rows and tells about every one that is wrong, not only about the first. */
function each(rows, check) {
  const wrong = [];
  for (const row of rows) try { check(...row); } catch (error) { wrong.push(`${row[0]}: ${error.message.slice(0, 400)}`); }
  assert.deepEqual(wrong, []);
}
const silent = (makers, id, input) => assert.deepEqual([makers[id](input)].flat().filter(Boolean), [], `${id} speaks where it should be silent`);

test('every kind of fact about a race speaks when it is true and is silent when it is not', () => {
  each(RACE_ROWS, (id, edit, pattern, quiet, options = {}, silentOptions = {}) => {
    speaks(RACE, id, readRace(edit, options), pattern);
    silent(RACE, id, readRace(quiet ?? undefined, silentOptions));
  });
});

test('every kind of fact since 1950 speaks when it is true and is silent when it is not', () => {
  each(PAST_ROWS, (id, edit, pattern) => {
    speaks(RACE, id, inHistory(edit), pattern);
    silent(RACE, id, inHistory());
  });
});

test('a race without a history, or won by somebody else there, says nothing about the past', () => {
  const other = readRace(() => {}, { history: plainHistory((rows, now) => { now.win = 'b'; }) });
  assert.equal(other.past, null);
  for (const [id] of PAST_ROWS) { silent(RACE, id, readRace()); silent(RACE, id, other); }
});

test('the first win from pole after a long time names the year of the one before', () => {
  const S = inHistory((rows, now) => { for (const i of [5, 15, 25, 35]) rows[i].c = '9001'; rows[5].grid = 1; now.grid = 1; });
  assert.match(RACE['past.pole-curse'](S).text.en, /The first win from pole at Testring since 2025\. In between: 3 races/);
});

test('a start behind the safety car is not a safety car that was called', () => {
  // The car leaves the track just after the line, so lap 28 carries the mark too.
  const start = (t) => { putFlag(t, 'SC', 20, 28, { start: true }); t.flags.at(-1).lap1 = 27; };
  const S = readRace(start);
  assert.equal(S.neutrals.length, 0);
  assert.equal(S.starts.length, 1);
  assert.equal(S.behindCar(), 0);
  silent(RACE, 'flag.sc-laps', S);
  // A called one next to it is counted, the way to the start is not.
  const both = readRace((t) => { start(t); putFlag(t, 'SC', 30, 35); });
  assert.equal(both.behindCar(), 6);
  assert.match(RACE['flag.sc-laps'](both).text.en, /out on 6 of the 50 laps/);
  assert.match(RACE['flag.sc-laps'](both).detail.en, /on the way to a start are not counted/);
  // Luck and lost leads need a called one.
  const lucky = RACE_ROWS.find(([id]) => id === 'stop.unlucky')[1];
  const wiped = RACE_ROWS.find(([id]) => id === 'flag.wiped')[1];
  const asStart = (edit) => (t) => { edit(t); for (const f of t.flags) if (f.kind === 'SC') f.start = true; };
  silent(RACE, 'stop.unlucky', readRace(asStart(lucky)));
  silent(RACE, 'flag.wiped', readRace(asStart(wiped)));
  // Behind it from the first lap: nobody raced "until the first safety car".
  const wet = (t) => { putFlag(t, 'SC', 1, 1, { from: 0, start: true }); putFlag(t, 'SC', 2, 4); };
  silent(RACE, 'flag.early', readRace(wet));
  // Without the lane is no race against the clock when the field was bunched up.
  silent(RACE, 'stop.no-lane', readRace((t) => { by(t, 'B').pits.forEach((p) => { p.lane = 30; }); start(t); }));
  // The same in a comparison.
  const older = plainRace(() => {}, { year: 2029, key: '90', start: '2029-07-01T13:00:00Z' });
  silent(COMPARE, 'cmp.safety', pairOf(older, plainRace(start), { circuit: CIRCUIT }));
  assert.match(COMPARE['cmp.ghost'](pairOf(older, plainRace((t) => { start(t); gaps(t, { A: 0 }); by(t, 'A').time = 4600; }), { circuit: CIRCUIT })).detail.en, /0 in 2029, 0 in 2030/);
});

test('a lost reading of the asphalt is left out, and a sensor that keeps jumping is not believed', () => {
  const cool = (t) => { t.weather.track = t.weather.at.map((s) => 40 - Math.max(0, s) / 600); };
  const lost = readRace((t) => { cool(t); t.weather.track[30] = 0; });
  assert.ok(lost.readings().every((r) => r.track !== 0));
  const fact = RACE['air.turn'](lost);
  assert.match(fact.text.en, /cooled from 40\.0\s°C to 32\.4\s°C/);
  assert.ok(Math.min(...fact.draw.values) > 32);
  // 0 for the whole race is no cold day but no data.
  silent(RACE, 'air.cold', readRace((t) => t.weather.track.fill(0)));
  const jumpy = (t) => { t.weather.track = t.weather.at.map((s, i) => (i % 2 ? 23 : 36) - Math.max(0, s) / 600); };
  for (const id of ['air.turn', 'air.hot', 'air.cold']) silent(RACE, id, readRace(jumpy));
  // Rain does not come from that sensor.
  assert.match(RACE['air.rain-slicks'](readRace((t) => { jumpy(t); t.weather.rain[30] = 1; })).detail.en, /In 1 of the \d+ readings/);
  const older = plainRace((t) => t.weather.track.fill(48), { year: 2029, key: '90', start: '2029-07-01T13:00:00Z' });
  silent(COMPARE, 'cmp.heat', pairOf(older, plainRace(jumpy)));
});

test('a car with a place that never took the flag is not told to have finished', () => {
  const stopped = (t) => { const d = by(t, 'S'); d.done = 46; for (const key of Object.keys(d.lap)) d.lap[key].length = 46; d.gap = '+4 LAPS'; d.time = 4200; };
  const S = readRace(stopped);
  assert.equal(S.home.length, 18);
  assert.equal(S.placed.length, 19);
  assert.match(RACE['flag.few-home'](readRace((t) => { stopped(t); for (const l of 'PQ') retire(t, l, 20); })).text.en, /20 cars started, 16 finished/);
});

// ---- Qualifying, practice, telemetry ----------------------------------------------------------

function plainQuali(edit = () => {}, type = 'Q') {
  const t = {
    schema: 1, key: '200', source: 'openf1', year: 2030, type, round: 10, name: 'Test Grand Prix', circuit: 9001, place: 'Testring', start: '2030-07-06T14:00:00Z',
    has: ['laps', 'sectors', 'trap', 'messages', 'stints'], flags: [], messages: [], weather: null,
  };
  t.drivers = LETTERS.map((letter, i) => {
    const q = [81.4 + i * 0.15, i < 15 ? 80.6 + i * 0.15 : null, i < 10 ? 80 + i * 0.15 : null].map((v) => (v === null ? null : Number(v.toFixed(3))));
    const time = q.findLast((v) => v !== null);
    const part = (share) => [Number((time * share).toFixed(3))];
    return {
      num: i + 1, code: letter.repeat(3), name: nameOf(letter), team: `T${Math.floor(i / 4) * 2 + (i % 2)}`, color: '#888888', pos: i + 1, status: 'finished', done: 12, time, q,
      best: { lap: 9, time }, lap: { n: [9], t: [time], s1: part(0.3), s2: part(0.4), s3: part(0.3), v: [320 - i], fl: [0] }, stints: [{ compound: 'SOFT', from: 1, to: 12, age: 0 }],
    };
  });
  edit(t);
  return t;
}
const readQuali = (edit, options = {}) => readSession(plainQuali(edit), { circuit: CIRCUIT, ...options });
const setQ = (t, letter, k, value) => { by(t, letter).q[k] = value; };

const QUALI_ROWS = [
  ['quali.close', () => {}, /Pole for Pilot A by 0\.150 s: 9\.8 m at the average speed/, () => {}, {}, { circuit: null }],
  ['quali.clear', (t) => { by(t, 'A').time = 79; }, /Pilot A took pole by 1\.150 s\. The next 8 drivers fit/],
  ['quali.ten', () => {}, /In Q3 ten drivers fit into 1\.350 s/, (t) => setQ(t, 'J', 2, null)],
  ['quali.twins', (t) => { by(t, 'E').time = by(t, 'D').time; }, /Pilot D and Pilot E: 1:20\.450 each, equal to the thousandth\. 4th went/],
  ['quali.wrong-part', (t) => setQ(t, 'G', 1, 79.95), /Pilot G was 0\.950 s faster in Q2 than in Q3\. The same lap in Q3: pole\. The real place: 7th/],
  ['quali.out-by', (t) => setQ(t, 'K', 1, 81.952), /Pilot K missed Q3 by 0\.002 s/],
  ['quali.mates-far', (t) => { by(t, 'S').team = 'T0'; by(t, 'C').team = 'T8'; }, /Pilot A 1st, Pilot S 19th, both T0/],
  ['quali.mates-close', (t) => setQ(t, 'C', 2, 80.01), /0\.010 s between team mates Pilot A and Pilot C in Q3/],
  ['quali.no-sector', (t) => { ['B', 'C', 'D'].forEach((l, i) => { by(t, l).lap[`s${i + 1}`] = [20]; }); }, /Pilot A took pole without the best time in any of the three sectors/],
  ['quali.not-the-fastest', (t) => setQ(t, 'E', 1, 79.5), /Pilot E was 0\.500 s quicker in Q2/],
  ['quali.deleted', (t) => { by(t, 'E').lap.t = [79.5]; by(t, 'E').lap.fl = [64]; }, /Pilot E, 1:19\.500, was taken away\. Pole was won with 1:20\.000/],
  ['quali.first-part', (t) => t.drivers.forEach((d, i) => { d.q[0] = 81.4 + i * 0.06; }), /In Q1, 17 of 20 cars were within one second/],
  ['quali.sheet', (t) => { by(t, 'B').team = 'T0'; by(t, 'C').team = 'T1'; }, /The first 4 came in pairs: T0 and T1/],
  ['quali.grow', (t) => setQ(t, 'C', 0, 83.55), /Pilot C was only 15th in Q1 and ended up 3rd/],
];

test('every kind of fact about a qualifying speaks when it is true and is silent when it is not', () => {
  each(QUALI_ROWS, (id, edit, pattern, quiet = () => {}, options = {}, silentOptions = {}) => {
    speaks(QUALI, id, readQuali(edit, options), pattern);
    silent(QUALI, id, readQuali(quiet, silentOptions));
  });
  // Poles are counted over all years.
  const poles = (edit) => readQuali(() => {}, { history: plainHistory(edit) });
  speaks(QUALI, 'quali.pole-count', poles((rows, now) => { now.pole = 'a'; }), /The first pole for Pilot A, driver number 2 to take one since 1950/);
  speaks(QUALI, 'quali.pole-count', poles((rows, now) => { now.pole = 'a'; [1, 2, 3].forEach((i) => { rows[i].pole = 'a'; }); [4, 5, 6, 7].forEach((i) => { rows[i].pole = 'b'; }); }), /Pole number 4 for Pilot A: now level with Pilot B/);
  silent(QUALI, 'quali.pole-count', poles((rows, now) => { now.pole = 'a'; rows[1].pole = 'a'; }));
  assert.match(QUALI['quali.ten'](readSession(plainQuali(() => {}, 'SQ'), {})).text.en, /In SQ3/);
});

test('a drying track says nothing about who was faster in which part', () => {
  const wet = (t) => { setQ(t, 'G', 1, 70); setQ(t, 'E', 1, 71); by(t, 'E').lap.t = [71]; by(t, 'E').lap.fl = [64]; };
  for (const id of ['quali.wrong-part', 'quali.not-the-fastest', 'quali.deleted', 'quali.grow', 'quali.no-sector']) silent(QUALI, id, readQuali(wet));
});

test('every kind of fact about a practice speaks when it is true and is silent when it is not', () => {
  const few = (n) => (t) => { t.drivers.length = n; };
  const rows = [
    ['practice.busy', (t) => { by(t, 'D').done = 40; }, /Pilot D drove the most: 40 laps, 210 km/, () => {}, { circuit: null }],
    ['practice.together', () => {}, /Together they drove 240 laps, 1\s259 km: enough for 4 races of 305 km/, few(9)],
    ['practice.close', () => {}, /The first ten were within 1\.350 s/, few(9)],
    ['practice.clear', () => {}, /Pilot A was 0\.150 s faster than anybody else/, few(1)],
    ['practice.twins', (t) => { by(t, 'E').time = by(t, 'D').time; }, /Pilot D and Pilot E ended the session with the same best lap/, () => {}],
    ['practice.spread', (t) => { by(t, 'P').lap.v = [340]; }, /Pilot P had the highest speed at the trap, 340 km\/h, and only the 16th time/, () => {}],
  ];
  each(rows, (id, edit, pattern, quiet, options = {}) => {
    speaks(PRACTICE, id, readQuali(edit), pattern);
    silent(PRACTICE, id, readQuali(quiet, options));
  });
});

test('every kind of fact from the telemetry speaks when it is true and is silent when it is not', () => {
  const plain = (year) => ({
    year, circuit: 9001, rain: false, pole: { code: 'AAA', name: 'Pilot A', time: 80 }, vmax: { code: 'BBB', speed: 335 }, fade: { loss: 5 }, full: null, coast: 0.4,
    previous: { poleDelta: 0.1, rain: false, fade: { loss: 4 } },
  });
  const rows = [
    ['key.pole-step', (row) => { row.previous.poleDelta = -1.5; }, /Pole was 1\.500 s faster than a year before/],
    ['key.trap', (row) => { row.vmax = { code: 'PPP', speed: 351 }; }, /nobody was faster at any point than Pilot P: 351 km\/h\. Place: 16/],
    ['key.fade', (row) => { row.fade.loss = 31; }, /lost 31 km\/h somewhere on the lap/],
    ['key.flat-out', (row) => { row.full = 0.78; }, /The first ten spent 78% of the lap flat out/],
    ['key.coast', (row) => { row.coast = 2.4; }, /For 2\.4 s of a lap the first ten touched neither pedal/],
  ];
  const S = readQuali();
  const input = (edit = () => {}) => { const list = range(2026, 2030).map(plain); edit(list.at(-1)); return { row: list.at(-1), rows: list, S, link: null }; };
  each(rows, (id, edit, pattern) => {
    speaks(KEYS, id, input(edit), pattern);
    silent(KEYS, id, input());
  });
  // Rain in one of the two years: no comparison.
  silent(KEYS, 'key.pole-step', input((row) => { row.previous.poleDelta = -1.5; row.previous.rain = true; }));
});

// ---- Seasons ----------------------------------------------------------------------------------

const YEAR = 2030;
/** Two years of 12 races, a, b and c in turns. */
function yearRows(edit = () => {}) {
  const team = { a: 'red', b: 'blue', c: 'green' };
  const rows = [YEAR - 1, YEAR].flatMap((y) => range(0, 11).map((i) => {
    const win = 'abc'[i % 3];
    return { y, c: `track${i}`, win, team: team[win], grid: i % 2 ? 1 : 2, pole: 'q', podium: [win, 'd', 'e'] };
  }));
  edit(rows.slice(12), rows);
  return rows;
}
const yearHistory = (edit, champions) => historyOf(yearRows(edit), champions);

function plainSeason(edit = () => {}, year = YEAR) {
  const sprintAfter = new Set([3, 6, 9]);
  const rounds = range(1, 12).flatMap((r) => {
    const row = (type) => ({
      round: r, key: `${year}${type}${r}`, type, name: 'Test Grand Prix', circuit: `track${r - 1}`, date: `${year}-05-01`, winner: 'ABC'[(r - 1) % 3].repeat(3), pole: 'DDD',
      podium: ['AAA', 'BBB', 'CCC'], margin: 6 + r, overtakes: 40 + r, stops: 30, dnf: 1,
    });
    return sprintAfter.has(r) ? [row('S'), row('R')] : [row('R')];
  });
  const total = [300, 270, 200, 19, 18, 17, 9, 8, 7, 6];
  const drivers = LETTERS.slice(0, 10).map((letter, i) => ({
    code: letter.repeat(3), name: nameOf(letter), team: `T${i % 5}`, teams: rounds.map(() => `T${i % 5}`), color: '#888888', pos: i + 1, points: total[i],
    after: rounds.map((_, k) => Math.round((total[i] * (k + 1)) / rounds.length)), wins: i < 3 ? 4 : 0, poles: i < 5 ? 2 : 0, podiums: i < 6 ? 2 : 0, dnf: 1,
    led: [200, 200, 190, 5][i] ?? 0, finishes: rounds.map((_, k) => ((i + k * 3) % 10) + 1), grids: rounds.map((_, k) => ((i + k * 3) % 10) + 1), passes: i < 2 ? 40 : 20, lost: 20,
  }));
  const teams = range(0, 4).map((i) => ({ name: `T${i}`, color: '#888888', stop: { median: 2.5 + i / 10, best: 2 + i / 10, count: 24 } }));
  const season = { schema: 1, year, rounds, drivers, teams };
  edit(season);
  return season;
}
const who = (season, letter) => season.drivers.find((d) => d.code === letter.repeat(3));

/** Only the history: [kind, edit of the rows of the year, pattern, champions]. */
const OLD_ROWS = [
  ['year.winners', (now) => { [...'defg'].forEach((l, i) => { now[i].win = l; }); }, /12 Grands Prix, 7 drivers who won at least one/],
  ['year.one-man', (now) => now.slice(0, 7).forEach((r) => { r.win = 'a'; }), /Pilot A won 8 of the 12 Grands Prix: 67%/],
  ['year.streak', (now) => now.slice(0, 5).forEach((r) => { r.win = 'a'; }), /Pilot A won 5 Grands Prix in a row/],
  ['year.carousel', (now) => { now[3].win = 'd'; now[4].win = 'e'; }, /5 races in a row with 5 different winners/],
  ['year.first-wins', (now) => { now[3].win = 'd'; }, /One new name on the list of winners: Pilot D, at track3/],
  ['year.not-the-most', (now) => { now[0].win = 'b'; }, /Pilot A was champion with 3 wins\. Pilot B had 5/, { 2030: { driver: 'a', team: null } }],
  ['year.title-number', () => {}, /Title number 2 for Pilot A: 2029 and 2030/, { 2029: { driver: 'a', team: null }, 2030: { driver: 'a', team: null } }],
  ['year.split-titles', () => {}, /Two titles, two garages: Pilot A won for Red, the teams' title went to Blue/, { 2030: { driver: 'a', team: 'blue' } }],
  ['year.pole-wins', (now) => now.forEach((r) => { r.grid = 1; }), /12 of 12 Grands Prix were won from pole/],
  ['year.from-the-back', (now) => { now[4].grid = 14; }, /The win from furthest back that year: Pilot B at track4, from 14th on the grid/],
  ['year.one-team', (now) => now.slice(0, 9).forEach((r) => { r.team = 'red'; }), /Red won 10 of 12 Grands Prix\. Left for everybody else: 2/],
  ['year.many-teams', (now) => { now[0].team = 'gold'; now[1].team = 'pink'; }, /5 teams won races: /],
];

const SEASON_ROWS = [
  ['year.closest', () => {}, /The closest finish of 2030: track0, 7\.000 s between Pilot A and Pilot B/, (s) => s.rounds.forEach((r) => { r.margin = null; })],
  ['year.passes', (s) => { s.rounds.at(-1).overtakes = 140; }, /140 passes on the road at track11, 41 at track0/],
  ['year.points-gap', (s) => { who(s, 'B').points = 298; }, /After 12 races, the title came down to 2 points: Pilot A 300, Pilot B 298/],
  ['year.enough', (s) => { who(s, 'B').points = 150; }, /Pilot A already had enough points for the title after track5\. The last 6 Grands Prix were a bonus/],
  ['year.chase', (s) => { const b = who(s, 'B'); b.after = b.after.map((v, i) => (i < 8 ? Math.round(v / 3) : v)); }, /After track5, Pilot B was 112 points behind Pilot A\. At the end of the year: 30/],
  ['year.no-win', (s) => { who(s, 'D').points = 210; }, /Pilot D collected 210 points without winning a Grand Prix/],
  ['year.no-podium', (s) => { who(s, 'G').points = 70; }, /Pilot G scored 70 points without a single podium/],
  ['year.poles-wasted', (s) => { who(s, 'D').poles = 12; }, /Pilot D started from pole 12 times and never won from there/],
  ['year.led', (s) => { who(s, 'A').led = 500; }, /Pilot A led 500 laps, 56% of all/],
  ['year.led-no-win', (s) => { who(s, 'D').led = 60; }, /Pilot D led 60 laps over the year and won nothing/],
  ['year.mates', (s) => { who(s, 'A').finishes.fill(1); who(s, 'F').finishes.fill(8); }, /Inside T0: Pilot A finished ahead of Pilot F 12 to 0/, (s) => s.drivers.forEach((d) => { d.teams = null; })],
  ['year.level-mates', (s) => { who(s, 'F').points = 299; }, /After a whole year at T0, one point separates Pilot A \(300\) and Pilot F \(299\)/],
  ['year.sunday', (s) => { who(s, 'E').grids.fill(18); who(s, 'E').finishes.fill(8); }, /Pilot E gained 120 places over the year/],
  ['year.passer', (s) => { who(s, 'E').passes = 90; }, /than Pilot E: 90 times\. Place in the championship: 5/],
  ['year.retired', (s) => { who(s, 'E').dnf = 7; }, /Pilot E did not reach the finish 7 times/],
  ['year.always-home', (s) => s.drivers.slice(1).forEach((d) => { d.finishes[0] = null; }), /Pilot A was classified in all 12 Grands Prix/],
  ['year.same-again', (s) => { who(s, 'E').finishes.fill(4); }, /Pilot E finished 4th 12 times/],
  ['year.sprinter', (s) => { s.rounds.filter((r) => r.type === 'S').forEach((r) => { r.winner = 'EEE'; }); }, /Pilot E won 3 sprints that year, but no Grand Prix/],
  ['year.stop-gap', (s) => { s.teams[4].stop.best = 1.8; }, /T4 can do it in 1\.8 s, one of the best stops of the year\. The median: 2\.9 s, 5th of 5 teams/],
  ['year.level', (s) => { who(s, 'F').points = 18; }, /Pilot E and Pilot F ended the year level on 18 points\. 5th went to Pilot E/],
];

test('every kind of fact about a season speaks when it is true and is silent when it is not', () => {
  each(OLD_ROWS, (id, edit, pattern, champions) => {
    speaks(SEASON, id, readSeason(null, { history: yearHistory(edit, champions), year: YEAR }), pattern);
    silent(SEASON, id, readSeason(null, { history: yearHistory(), year: YEAR }));
  });
  each(SEASON_ROWS, (id, edit, pattern, quiet = () => {}) => {
    speaks(SEASON, id, readSeason(plainSeason(edit), { history: yearHistory() }), pattern);
    silent(SEASON, id, readSeason(plainSeason(quiet), { history: yearHistory() }));
  });
});

test('a season next to the one before, and a title after a long wait', () => {
  const read = (edit, old = () => {}) => readSeason(plainSeason(edit), { history: yearHistory(), previous: plainSeason(old, YEAR - 1) });
  speaks(SEASON, 'year.jump', read((s) => { who(s, 'H').points = 250; }), /Pilot H had 8 points in 2029 and 250 in 2030/);
  silent(SEASON, 'year.jump', readSeason(plainSeason(), { history: yearHistory() }));
  speaks(SEASON, 'year.more-passes', read((s) => s.rounds.forEach((r) => { r.overtakes = 90; })), /90 passes on the road per Grand Prix in 2030, 4\d in 2029/);
  silent(SEASON, 'year.more-passes', read());
  const rows = range(2010, 2030).map((y) => ({ y, c: 'track0', win: 'a', team: 'red', grid: 1, pole: 'a', podium: ['a', 'b', 'c'] }));
  const titles = (first) => Object.fromEntries(range(2010, 2030).map((y) => [y, { driver: 'a', team: y === first || y === 2030 ? 'red' : 'blue' }]));
  speaks(SEASON, 'year.team-title-wait', readSeason(null, { history: historyOf(rows, titles(2012)), year: 2030 }), /Red won the teams' championship for the first time in 18 years/);
  silent(SEASON, 'year.team-title-wait', readSeason(null, { history: historyOf(rows, titles(2028)), year: 2030 }));
});

test('a season with races missing keeps to what the history knows', () => {
  const half = readSeason(plainSeason((s) => { s.rounds.length = 8; }), { history: yearHistory() });
  assert.equal(half.season, null);
  for (const [id] of SEASON_ROWS) silent(SEASON, id, half);
});

test('team mates are compared only in the races they drove for the same team', () => {
  const season = plainSeason((s) => { const f = who(s, 'F'); who(s, 'A').finishes.fill(1); f.finishes.fill(8); f.teams = f.teams.map((team, i) => (i < 4 ? 'T9' : team)); });
  const text = SEASON['year.mates'](readSeason(season, { history: yearHistory() })).text.en;
  assert.doesNotMatch(text, /12 to 0/);
});

// ---- Two sessions -----------------------------------------------------------------------------

const older = (edit) => plainRace(edit, { year: 2029, key: '90', start: '2029-07-01T13:00:00Z' });
const olderQuali = (edit) => { const t = plainQuali(edit); return { ...t, year: 2029, key: '190', start: '2029-07-01T13:00:00Z' }; };
const slower = (seconds) => (t) => { for (const d of t.drivers) { d.time += seconds; d.best.time += seconds; d.q = d.q?.map((v) => (v === null ? null : v + seconds)); } };
const place = (letter, pos) => (t) => { by(t, letter).pos = pos; };

const COMPARE_ROWS = [
  ['cmp.ghost', older((t) => { by(t, 'A').time = 4660; }), plainRace(), /The same 50 laps, the same winner: Pilot A was 100\.0 s faster in 2030 than in 2029, 1\.1 laps/, older((t) => { t.laps = 49; })],
  ['cmp.fastest', older((t) => t.drivers.forEach((d) => { d.best.time += 0.5; })), plainRace(), /The fastest lap of 2029 would have been only 14th in 2030/],
  ['cmp.passes', older((t) => { t.overtakes.length = 20; }), plainRace(), /60 passes on the road in 2030, 20 in 2029/],
  ['cmp.stops', older((t) => { for (const l of LETTERS) plan(t, l, 'MH', [24]); }), plainRace(), /39 tyre changes in 2030, only 20 in 2029/],
  ['cmp.same-place', older(), plainRace(), /19 drivers got the same place both times/, older((t) => t.drivers.forEach((d) => { if (d.pos) d.pos = d.pos % 19 + 1; }))],
  ['cmp.up', older(place('G', 15)), plainRace(), /Pilot G: 15th in 2029, 7th in 2030/],
  ['cmp.down', older(place('O', 4)), plainRace(), /Pilot O: 4th in 2029, but 15th in 2030/],
  ['cmp.winner-fate', older((t) => { place('A', 9)(t); place('I', 1)(t); }), plainRace(), /Pilot I won in 2029 and finished 9th in 2030/],
  ['cmp.same-winner', older(), plainRace(), /Two races, one winner: Pilot A/, older((t) => { place('A', 2)(t); place('B', 1)(t); })],
  ['cmp.podium', older(), plainRace(), /The same three drivers on both podiums/, older((t) => { place('C', 9)(t); place('I', 3)(t); })],
  ['cmp.margin', older((t) => gaps(t, { B: 0.5 })), plainRace(), /Winning margin in 2030: 6\.000 s\. In 2029: 0\.500 s/],
  ['cmp.safety', older((t) => putFlag(t, 'SC', 20, 28)), plainRace(), /The safety car was out for 9 laps in 2029 and not at all in 2030/],
  ['cmp.heat', older((t) => t.weather.track.fill(48)), plainRace(), /The asphalt was 16\.0 °C warmer in 2029 than in 2030/],
  ['cmp.rain', older((t) => plan(t, 'S', 'IHM', [18, 35])), plainRace(), /rain tyres were needed in 2029, not in 2030/],
  ['cmp.retired', older((t) => { for (const l of 'PQRS') retire(t, l, 20); }), plainRace(), /5 cars gave up in 2029, 1 in 2030/],
  ['cmp.stop-median', older((t) => t.drivers.forEach((d) => d.pits.forEach((p) => { p.stop = 3.6; }))), plainRace(), /The median tyre change took 3\.6 s in 2029 and 2\.\d s in 2030/],
  ['cmp.softs', older((t) => { for (const l of LETTERS) plan(t, l, l === 'T' ? 'SH' : 'SHM', l === 'T' ? [12] : [12, 30]); }), plainRace(), /Softs covered 25% of all laps in 2029 and 4% in 2030/],
  ['cmp.trap', older((t) => t.drivers.forEach((d) => { d.lap.v = d.lap.v.map((v) => v + 15); })), plainRace(), /The highest speed at the trap: 335 km\/h in 2029, 320 km\/h in 2030/],
  ['cmp.team', older((t) => t.drivers.forEach((d) => { if (d.team === 'T1') d.points = 0; })), plainRace(), /T1: 0 points in 2029, 37 in 2030/],
  ['cmp.pole', olderQuali(slower(0.7)), plainQuali(), /The pole lap of 2029 would have been the 6th best in 2030/],
  ['cmp.same-pole', olderQuali(), plainQuali(), /Pole both times: Pilot A/, olderQuali((t) => { place('A', 2)(t); place('B', 1)(t); })],
];

test('every kind of fact about two sessions speaks when it is true and is silent when it is not', () => {
  each(COMPARE_ROWS, (id, a, b, pattern, quiet) => {
    speaks(COMPARE, id, pairOf(a, b, { circuit: CIRCUIT }), pattern);
    // The order of the two does not matter.
    speaks(COMPARE, id, pairOf(b, a, { circuit: CIRCUIT }), pattern);
    silent(COMPARE, id, pairOf(quiet ?? (b.type === 'Q' ? olderQuali() : older()), b, { circuit: CIRCUIT }));
  });
  assert.deepEqual(compareFacts(plainRace(), plainRace()), [], 'a race next to itself');
});

// ---- Tracks, drivers and teams ----------------------------------------------------------------

/** Rows by short notation: [year, track, winner, team, grid, pole, podium]. */
const rowsOf = (list) => list.map(([y, c, win, team = 'red', grid = 2, pole = 'q', podium = 'xy']) => ({ y, c, win, team, grid, pole, podium: [win, ...podium] }));
/** Filler: `n` races from a year on, each on a track of its own and won by another driver. */
const filler = (y, n, winners = 'mnop') => range(0, n - 1).map((i) => [y + Math.floor(i / 10), `f${y}${i}`, winners[i % winners.length], ['grey', 'pink'][i % 2]]);
const QUIET = rowsOf([[2020, 'here', 'a'], [2021, 'here', 'b', 'blue'], ...filler(2022, 12)]);

const TOPIC_ROWS = [
  ['track.once', { circuit: 'here' }, [[2020, 'here', 'a'], ...filler(2022, 12)], /Exactly one Grand Prix at here since 1950: 7 March 2020, won by Pilot A/],
  ['track.count', { circuit: 'here' }, range(2000, 2021).map((y) => [y, 'here', 'ab'[y % 2]]), /No track has seen more Grands Prix than here: 22 since 1950/],
  ['track.king', { circuit: 'here' }, [[2020, 'here', 'a'], [2021, 'here', 'b'], [2022, 'here', 'a'], [2023, 'here', 'a']], /here belongs to Pilot A: 3 wins in 4 Grands Prix/],
  ['track.team', { circuit: 'here' }, range(2015, 2021).map((y) => [y, 'here', 'ab'[y % 2], y === 2015 ? 'blue' : 'red']), /Red won 6 of the 7 Grands Prix at here/],
  ['track.pole', { circuit: 'here' }, [...range(2011, 2020).map((y) => [y, 'here', 'ab'[y % 2], 'red', 1]), ...filler(2022, 30)], /At here pole is worth a lot: 10 of 10 Grands Prix/],
  ['track.deep', { circuit: 'here' }, [[2020, 'here', 'a', 'red', 17], [2021, 'here', 'b']], /From 17th on the grid to the win at here: Pilot A, 2020/],
  ['track.away', { circuit: 'here' }, [[1990, 'here', 'a'], [2021, 'here', 'b']], /For 31 years, from 1990 to 2021, there was no Grand Prix at here/],
  ['track.run', { circuit: 'here' }, range(2018, 2021).map((y) => [y, 'here', 'a']), /Pilot A won 4 races in a row at here, from 2018 to 2021/],
  ['track.unlucky', { circuit: 'here' }, range(2018, 2021).map((y) => [y, 'here', 'ab'[y % 2], 'red', 2, 'q', `x${'cdef'[y - 2018]}`]), /Pilot X: on the podium at here 4 times, never on the top step/],
  ['track.pole-no-win', { circuit: 'here' }, range(2018, 2020).map((y) => [y, 'here', 'ab'[y % 2]]), /Pilot Q took 3 poles at here and never won there/, [[2020, 'here', 'a', 'red', 1, 'a']]],
  ['track.first-wins', { circuit: 'here' }, [...'abc'].map((l, i) => [2020 + i, 'here', l]), /3 drivers won their first Grand Prix at here/],
  ['driver.rank', { driver: 'a' }, range(2015, 2021).map((y) => [y, `t${y}`, 'a']), /Pilot A: 7 wins, more than anybody/],
  ['driver.no-win', { driver: 'x' }, filler(2022, 5), /Pilot X stood on the podium 5 times and never on the top step/, [[2020, 'here', 'x']]],
  ['driver.patience', { driver: 'x' }, [...filler(2022, 6), [2023, 'last', 'x']], /Pilot X needed 6 podiums before the first win: last 2023/, [[2020, 'here', 'x']]],
  ['driver.span', { driver: 'a' }, [[2010, 'one', 'a'], ...filler(2012, 5), [2021, 'two', 'a']], /Between the first and the latest win of Pilot A lie 11 years: one 2010 and two 2021/],
  ['driver.wait', { driver: 'a' }, [[2010, 'one', 'a'], ...filler(2011, 25), [2021, 'two', 'a']], /25 Grands Prix between two wins: Pilot A, one 2010 and two 2021/],
  ['driver.home', { driver: 'a' }, [...range(2018, 2020).map((y) => [y, 'here', 'a']), [2021, 'two', 'a']], /Pilot A won most often at here: 3 times/],
  ['driver.deep', { driver: 'a' }, [[2020, 'here', 'a', 'red', 14]], /The longest way to a win for Pilot A: here 2020, from 14th on the grid/],
  ['driver.poles', { driver: 'q' }, [...filler(2010, 8), [2021, 'here', 'q', 'red', 1]], /Pilot Q: 9 poles, one win/, [[2020, 'here', 'q', 'red', 1]]],
  ['driver.company', { driver: 'x' }, filler(2010, 16, 'mnopab'), /Pilot X shared the podium with Pilot Y 16 times, in 16 podiums/, filler(2010, 3)],
  ['driver.teams', { driver: 'a' }, [[2018, 'one', 'a', 'red'], [2019, 'two', 'a', 'blue'], [2020, 'three', 'a', 'gold']], /Pilot A won in the cars of 3 different makers: Red \(1\), Blue \(1\) and Gold \(1\)/],
  ['driver.streak', { driver: 'a' }, [...range(1, 4).map((i) => [2020, `t${i}`, 'a']), ...filler(2021, 3)], /Pilot A once won 4 Grands Prix in a row, from t1 2020 to t4 2020/],
  ['driver.big-year', { driver: 'a' }, [...range(1, 6).map((i) => [2020, `t${i}`, 'a']), [2021, 't7', 'a']], /6 of the 7 wins of Pilot A came in a single year, 2020/],
  ['driver.never', { driver: 'x' }, [...range(2016, 2019).map((y) => [y, 'here', 'ab'[y % 2]]), [2020, 'two', 'x']], /Pilot X won once, but never at here: 4 podiums there, no win/, [[2020, 'here', 'x']]],
  ['driver.once', { driver: 'a' }, [[2015, 'here', 'a', 'red', 1], ...filler(2022, 5)], /Exactly one win: Pilot A, here 2015, from pole/, [[2015, 'here', 'a'], [2016, 'here', 'a'], ...filler(2022, 5)]],
  ['driver.titles', { driver: 'a' }, [[2020, 'here', 'a'], [2021, 'here', 'a']], /Pilot A: 2 titles, in 2020 and 2021/, null, { 2020: { driver: 'a', team: null }, 2021: { driver: 'a', team: null } }],
  ['driver.no-title', { driver: 'a' }, range(2014, 2020).map((y) => [y, `t${y}`, 'a']), /Pilot A has 7 wins and no title/],
  ['team.rank', { team: 'red' }, range(2014, 2020).map((y) => [y, `t${y}`, 'a']), /Nobody has won more than Red: 7 of 7 Grands Prix since 1950, 100%/],
  ['team.wait', { team: 'red' }, [[2008, 'one', 'a'], ...filler(2009, 40), [2021, 'two', 'b']], /Red waited 13 years for the next win: from one 2008 to two 2021/],
  ['team.drivers', { team: 'red' }, [...'abcde'].map((l, i) => [2015 + i, `t${i}`, l]), /5 drivers have won for Red/],
  ['team.one-man', { team: 'red' }, range(2014, 2020).map((y) => [y, `t${y}`, y === 2020 ? 'b' : 'a']), /6 of the 7 wins of Red were driven by one person: Pilot A/],
  ['team.streak', { team: 'red' }, [...range(1, 5).map((i) => [2020, `t${i}`, 'ab'[i % 2]]), ...filler(2021, 3)], /Red once won 5 Grands Prix in a row, from t1 2020 to t5 2020/],
  ['team.once', { team: 'red' }, [[2020, 'here', 'a', 'red', 1]], /Red has exactly one win since 1950: Pilot A, here 2020/, [[2020, 'here', 'a'], [2021, 'here', 'a']]],
  ['team.big-year', { team: 'red' }, [...range(1, 6).map((i) => [2020, `t${i}`, 'a']), [2021, 't7', 'a']], /Red took 6 of its 7 wins in one year, 2020/],
];

test('every kind of fact about a track, a driver or a team speaks when it is true and is silent when it is not', () => {
  const makers = { ...TRACK, ...DRIVER, ...TEAM };
  each(TOPIC_ROWS, (id, topic, rows, pattern, quiet, champions) => {
    speaks(makers, id, readTopic(historyOf(rowsOf(rows), champions), topic), pattern);
    const calm = readTopic(historyOf(quiet ? rowsOf(quiet) : QUIET), topic);
    assert.ok(calm, id);
    silent(makers, id, calm);
  });
});

test('the best of all topics, never more than two of a kind, each with an id of its own', () => {
  const facts = historyFacts(historyOf(rowsOf([...range(2000, 2021).map((y) => [y, 'here', 'ab'[y % 2]]), ...filler(2022, 30)])));
  assert.ok(facts.length > 5);
  assert.equal(new Set(facts.map((f) => f.id)).size, facts.length);
  for (const fact of facts) assert.ok(facts.filter((f) => kindOf(f) === kindOf(fact)).length <= 2);
  assert.deepEqual(historyFacts(null), []);
  assert.deepEqual(topics(null), { circuits: [], drivers: [], teams: [] });
});

test('a story of a driver and a track is told by one of them, not by both', () => {
  // Pilot A won here three times: the most wins of the track, and of the driver.
  const history = historyOf(rowsOf([...range(2018, 2020).map((y) => [y, 'here', 'a']), [2021, 'two', 'a'], ...filler(2022, 20)]));
  const both = [historyFacts(history, { circuit: 'here' }), historyFacts(history, { driver: 'a' })].flat().map(kindOf);
  assert.ok(both.includes('track.king') && both.includes('driver.home'));
  const all = historyFacts(history);
  assert.equal(all.filter((f) => ['track.king', 'driver.home'].includes(kindOf(f)) && f.text.en.includes('here')).length, 1);
  assert.ok(all.every((f) => !('story' in f)));
});

// ---- Shared first places ----------------------------------------------------------------------
// "The most", "once", "nobody": where several are level, all are named or nothing is said.

const plain = (text) => text.replaceAll('\u00a0', ' ');
/** [what, fact, pattern in English (null: silent), in Romanian, of the English detail]. */
function told(rows) {
  each(rows, (what, fact, en, ro, detail) => {
    const one = [fact()].flat().filter(Boolean)[0] ?? null;
    if (!en) { assert.equal(one && plain(one.text.en), null); return; }
    assert.ok(one, `${what} is silent`);
    sound(one, what);
    assert.match(plain(one.text.en), en);
    if (ro) assert.match(plain(one.text.ro), ro);
    if (detail) assert.match(plain(one.detail?.en ?? 'no detail'), detail);
  });
}
const about = (makers, id, topic, rows, champions) => () => makers[id](readTopic(historyOf(rows.map((row) => (Array.isArray(row) ? rowsOf([row])[0] : row)), champions), topic));
/** n races of a year in a row, all won by the same one. */
const row = (y, n, win = 'a', team = 'red') => range(1, n).map((i) => [y, `t${i}`, win, team]);

test('all longest runs of a driver are told, by the real history: Hamilton has two, Verstappen one', async () => {
  const real = JSON.parse(await readFile(new URL('../../data/history.json', import.meta.url), 'utf8'));
  // Closed years only: the seasons to come may change the longest run.
  const history = { ...real, races: real.races.filter((race) => race.y <= 2025) };
  const streak = (driver) => { const { text, detail } = DRIVER['driver.streak'](readTopic(history, { driver })); return { en: plain(text.en), ro: plain(text.ro), detail: detail && plain(detail.en) }; };
  assert.deepEqual(streak('hamilton'), {
    en: 'Lewis Hamilton twice won 5 Grands Prix in a row: from Monza 2014 to Austin 2014 and from Nürburgring 2020 to Sakhir 2020 (Bahrain Grand Prix).',
    ro: 'Lewis Hamilton a câștigat de două ori câte 5 Mari Premii la rând: de la Monza 2014 până la Austin 2014 și de la Nürburgring 2020 până la Sakhir 2020 (Bahrain Grand Prix).',
    detail: null,
  });
  assert.deepEqual(streak('max_verstappen'), {
    en: 'Max Verstappen once won 10 Grands Prix in a row, from Miami 2023 to Monza 2023.',
    ro: 'Max Verstappen a câștigat o dată 10 Mari Premii la rând, de la Miami 2023 până la Monza 2023.',
    detail: null,
  });
  assert.equal(streak('ascari').detail, 'Counted since 1950, the Indianapolis 500 included. Without it: 9 in a row.');
  // Reims 1951: Fangio took over the car that had started from 7th. The place on the grid was not his.
  assert.equal(DRIVER['driver.deep'](readTopic(history, { driver: 'fangio' })), null);
});

test('a first place that several share, over all years', () => {
  const four = (y, win) => range(y, y + 3).map((k) => [k, 'here', win]);
  const pole = (y, d) => [y, 'here', 'ab'[y % 2], 'red', 2, d];
  told([
    ['driver.streak, three runs', about(DRIVER, 'driver.streak', { driver: 'a' }, [...row(2015, 3), ...filler(2016, 2), ...row(2017, 3), ...filler(2018, 2), ...row(2019, 3), ...filler(2020, 2)]),
      /^Pilot A won 3 Grands Prix in a row 3 times\. The latest: from t1 2019 to t3 2019\.$/, /^Pilot A a câștigat de 3 ori câte 3 Mari Premii la rând\. Ultima serie: de la t1 2019 până la t3 2019\.$/],
    ['team.streak, two runs', about(TEAM, 'team.streak', { team: 'red' }, [...row(2015, 4), ...filler(2016, 2), ...row(2017, 4, 'b')]), /^Red twice won 4 Grands Prix in a row: from t1 2015 to t4 2015 and from t1 2017 to t4 2017\.$/, /^Red a câștigat de două ori câte 4 Mari Premii la rând: /],
    ['driver.streak, Indianapolis', about(DRIVER, 'driver.streak', { driver: 'a' }, [...row(1952, 3), [1953, 'indianapolis', 'm', 'pink'], [1953, 'one', 'a'], [1953, 'two', 'b', 'blue']]), /once won 3 Grands Prix/, null, /^Counted since 1950, the Indianapolis 500 included\. Without it: 4 in a row\.$/],
    ['driver.deep, two wins', about(DRIVER, 'driver.deep', { driver: 'a' }, [[2019, 'one', 'a', 'red', 14], [2020, 'two', 'a', 'red', 14]]), /was from 14th on the grid: one 2019 and two 2020/, /a fost de pe locul 14 al grilei: one 2019 și two 2020/],
    ['driver.deep, a shared car', about(DRIVER, 'driver.deep', { driver: 'a' }, [{ ...rowsOf([[2020, 'here', 'a', 'red', 14]])[0], shared: 'b' }]), null],
    ['driver.big-year, two years', about(DRIVER, 'driver.big-year', { driver: 'a' }, [...row(2015, 4), ...row(2017, 4)]), null],
    ['driver.rank, level at the top', about(DRIVER, 'driver.rank', { driver: 'a' }, [...row(2015, 6), ...row(2016, 6, 'b')]), /^Pilot A: 6 wins, 1st on the list since 1950/, null, /Level with Pilot B/],
    ['driver.no-win, level at the top', about(DRIVER, 'driver.no-win', { driver: 'x' }, filler(2022, 5)), /Pilot X stood on the podium 5 times/, null, /Pilot Y/],
    ['driver.never, two tracks', about(DRIVER, 'driver.never', { driver: 'x' }, [...range(2010, 2013).map((y) => [y, 'here', 'ab'[y % 2]]), ...range(2014, 2017).map((y) => [y, 'there', 'ab'[y % 2]]), [2020, 'two', 'x']]), /never at here and there: 4 podiums there each, no win/, /niciodată la here și there/],
    ['driver.no-win, from the first years', about(DRIVER, 'driver.no-win', { driver: 'x' }, filler(1951, 5)), /Pilot X stood on the podium 5 times since 1950 and never/, /5 podiumuri din 1950 încoace/],
    ['driver.once, from the first years', about(DRIVER, 'driver.once', { driver: 'a' }, [[1951, 'here', 'a'], ...filler(1956, 5)]), /^Exactly one win since 1950: Pilot A/, /^Exact o victorie din 1950 încoace/],
    ['track.run, two drivers', about(TRACK, 'track.run', { circuit: 'here' }, [...four(2010, 'a'), ...four(2014, 'b')]), /^4 wins in a row at here: Pilot A \(2010–2013\) and Pilot B \(2014–2017\)/, /^4 victorii la rând la here: Pilot A \(2010–2013\) și Pilot B \(2014–2017\)/],
    ['track.deep, two drivers', about(TRACK, 'track.deep', { circuit: 'here' }, [[2020, 'here', 'a', 'red', 17], [2021, 'here', 'b', 'red', 17]]), /17th on the grid to the win at here: Pilot A \(2020\) and Pilot B \(2021\)/],
    ['track.unlucky, two drivers', about(TRACK, 'track.unlucky', { circuit: 'here' }, range(2018, 2021).map((y) => [y, 'here', 'ab'[y % 2]])), /^Pilot X and Pilot Y: on the podium at here 4 times each, never on the top step/],
    ['track.pole-no-win, two drivers', about(TRACK, 'track.pole-no-win', { circuit: 'here' }, [pole(2015, 'q'), pole(2016, 'r'), pole(2017, 'q'), pole(2018, 'r')]), /^Pilot Q and Pilot R took 2 poles each at here and never won there/],
    ['track.team, second place shared', about(TRACK, 'track.team', { circuit: 'here' }, [...range(2010, 2015).map((y) => [y, 'here', 'ab'[y % 2]]), [2016, 'here', 'c', 'blue'], [2017, 'here', 'd', 'gold']]), /Red won 6 of the 8/, null, /^Next: Blue and Gold, 1 each\.$/],
    ['track.team, first place shared', about(TRACK, 'track.team', { circuit: 'here' }, range(2010, 2019).map((y) => [y, 'here', 'ab'[y % 2], ['red', 'blue'][y % 2]])), null],
    ['team.rank, level', about(TEAM, 'team.rank', { team: 'red' }, [...row(2015, 7), ...row(2016, 7, 'b', 'blue')]), /./, null, /Level with Blue/],
    ['team.big-year, two years', about(TEAM, 'team.big-year', { team: 'red' }, [...row(2015, 6), ...row(2017, 6)]), null],
    ['team.drivers, a shared win', about(TEAM, 'team.drivers', { team: 'red' }, [...[...'abcd'].map((l, i) => [2015 + i, `t${i}`, l]), { ...rowsOf([[2020, 'here', 'a']])[0], shared: 'e' }]), /^5 drivers have won for Red/],
  ]);
});

test('a first place that several share, over a season', () => {
  const old = (edit) => readSeason(null, { history: yearHistory(edit), year: YEAR });
  const full = (edit, rows) => readSeason(plainSeason(edit), { history: yearHistory(rows) });
  const wins = (now, text) => [...text].forEach((l, i) => { now[i].win = l; });
  told([
    ['year.streak, two drivers', () => SEASON['year.streak'](old((now) => wins(now, 'aaabbbcdcdcd'))), /^Pilot A and Pilot B each won 3 Grands Prix in a row\.$/, /^Pilot A și Pilot B au câștigat fiecare câte 3 Mari Premii la rând\.$/, /^Pilot A: from track0 to track2\. Pilot B: from track3 to track5\.$/],
    ['year.streak, one driver twice', () => SEASON['year.streak'](old((now) => wins(now, 'aaabcdaaabcd'))), /^Pilot A won 3 Grands Prix in a row, twice\.$/, /^Pilot A a câștigat de două ori câte 3 Mari Premii la rând\.$/, /^From track0 to track2 and from track6 to track8\.$/],
    ['year.one-man, second place shared', () => SEASON['year.one-man'](old((now) => wins(now, 'aaaaaaaabbcc'))), /Pilot A won 8 of the 12/, null, /^Next: Pilot B and Pilot C, 2 each\.$/],
    ['year.one-man, first place shared', () => SEASON['year.one-man'](old((now) => wins(now, 'aaaaaabbbbbb'))), null],
    ['year.from-the-back, two', () => SEASON['year.from-the-back'](old((now) => { now[4].grid = 14; now[5].grid = 14; })), /all from 14th on the grid: Pilot B \(track4\) and Pilot C \(track5\)/, /toate de pe locul 14: Pilot B \(track4\) și Pilot C \(track5\)/],
    ['year.from-the-back, four', () => SEASON['year.from-the-back'](old((now) => { for (const i of [2, 3, 4, 5]) now[i].grid = 14; })), null],
    ['year.from-the-back, a shared car', () => SEASON['year.from-the-back'](old((now) => { now[4].grid = 14; now[4].shared = 'd'; })), null],
    ['year.closest, two', () => SEASON['year.closest'](full((s) => { s.rounds.at(-1).margin = 7; })), null],
    ['year.passes, two tracks', () => SEASON['year.passes'](full((s) => { s.rounds.at(-1).overtakes = 140; s.rounds.at(-2).overtakes = 140; })), /^140 passes on the road at track10 and track11, 41 at track0\.$/, null, /^The whole year: /],
    ['year.passes, one race not counted', () => SEASON['year.passes'](full((s) => { s.rounds.at(-1).overtakes = 140; s.rounds.at(-2).overtakes = null; })), /^140 passes/, null, /^In the 11 Grands Prix with a count: /],
    ['year.sunday, two', () => SEASON['year.sunday'](full((s) => { for (const l of 'EF') { who(s, l).grids.fill(18); who(s, l).finishes.fill(8); } })), null],
    ['year.same-again, two', () => SEASON['year.same-again'](full((s) => { who(s, 'E').finishes.fill(4); who(s, 'F').finishes.fill(9); })), /^Pilot F finished 9th 12 times\.$/, null, /^As often: Pilot E 4th\. No place below the first came up more often for one driver\.$/],
    ['year.level, three', () => SEASON['year.level'](full((s) => { who(s, 'F').points = 18; who(s, 'D').points = 18; })), /^Pilot D, Pilot E and Pilot F ended the year level on 18 points\. 4th went to Pilot D/],
    ['year.passer, one race not counted', () => SEASON['year.passer'](full((s) => { who(s, 'E').passes = 90; s.rounds.at(-1).overtakes = null; })), /than Pilot E: 90 times, track11 not counted\./, /din an, fără track11: Pilot E, 90\./],
    ['year.passer, two', () => SEASON['year.passer'](full((s) => { who(s, 'E').passes = 90; who(s, 'F').passes = 90; })), null],
    ['year.retired, two', () => SEASON['year.retired'](full((s) => { who(s, 'E').dnf = 7; who(s, 'F').dnf = 7; })), null],
    ['year.led, one race not known', () => SEASON['year.led'](full((s) => { who(s, 'A').led = 500; s.rounds.at(-1).overtakes = null; })), null],
    ['year.led-no-win, one race not known', () => SEASON['year.led-no-win'](full((s) => { who(s, 'D').led = 60; s.rounds.at(-1).overtakes = null; })), null],
  ]);
});

test('a first place that several share, in one session', () => {
  const race = (id, edit, options) => () => RACE[id](readRace(edit, options));
  const quali = (id, edit) => () => QUALI[id](readQuali(edit));
  const practice = (id, edit) => () => PRACTICE[id](readQuali(edit));
  const more = (letters, n) => (t) => { for (const l of letters) for (const k of range(1, n)) pass(t, 10 + k, l, l === 'S' ? 'R' : 'S'); };
  const rounds = (values) => { const list = values.map((overtakes, i) => ({ key: i ? `r${i}` : '100', type: 'R', overtakes, margin: 5 + i })); return { season: { rounds: list } }; };
  const sector = (t, l, s, value) => { by(t, l).lap[s][at(by(t, l), 44)] = value; };
  const jigsaw = (t) => { sector(t, 'B', 's1', 26); sector(t, 'C', 's2', 35); sector(t, 'D', 's3', 26); };
  const red = (from, to) => ({ kind: 'RED', from, to, lap0: 11, lap1: 11, sector: null });
  const equal = (t, letters) => { for (const l of letters) by(t, l).time = by(t, 'D').time; };
  told([
    ['pass.king, two', race('pass.king', more('FG', 6)), /^Nobody made more passes on the road than Pilot F and Pilot G: 9 each\.$/, /^Cele mai multe depășiri pe pistă: Pilot F și Pilot G, câte 9\.$/],
    ['pass.king, four', race('pass.king', more('FGHI', 6)), null],
    ['pass.many, the most of the year', race('pass.many', more('FGHI', 10), rounds([100, ...Array(10).fill(99)])), /./, null, /More than in any other of the 11 Grands Prix/],
    ['pass.lap-hero, the same car twice', race('pass.lap-hero', (t) => { for (const l of 'AAB') pass(t, 45, 'G', l); }), null],
    ['pass.few, none', race('pass.few', (t) => { t.overtakes = []; }), /^After the first lap nobody passed anybody on the road, in 50 laps\.$/, /^După primul tur nu s-a mai făcut nicio depășire pe pistă/],
    ['pace.jigsaw', race('pace.jigsaw', jigsaw), /^On laps without flags or stops, the three best sectors belong to three drivers/, /^În tururile fără steaguri și fără opriri/],
    ['pace.jigsaw, a sector shared', race('pace.jigsaw', (t) => { jigsaw(t); sector(t, 'E', 's2', 35); }), null],
    ['stop.slowest, two', race('stop.slowest', (t) => { by(t, 'F').pits[1].stop = 4.4; by(t, 'G').pits[0].stop = 4.4; by(t, 'C').pits[0].stop = 2.7; }), /^The longest tyre changes of the race: Pilot [FG] \(lap \d+\) and Pilot [FG] \(lap \d+\), 4\.4 s each\.$/, /^Cele mai lungi schimburi de pneuri ale cursei: .*, câte 4\.4 s\.$/],
    ['stop.quickest, one stop without a time', race('stop.quickest', (t) => { by(t, 'F').pits[1].stop = 1.9; }), /^The quickest stop of the 38 with a known time: 1\.9 s, Pilot F/, /^Cea mai rapidă oprire dintre cele 38 cu timp cunoscut: 1\.9 s/],
    ['stop.quickest, two', race('stop.quickest', (t) => { by(t, 'F').pits[1].stop = 1.9; by(t, 'G').pits[1].stop = 1.9; }), null],
    ['flag.red-wait, three flags', race('flag.red-wait', (t) => t.flags.push(red(1000, 2800), red(3000, 3400), red(3600, 3700))), /^There were 3 red flags\. The longest stopped the race for 30 minutes\.$/, /^Au fost 3 steaguri roșii\. Cel mai lung a oprit cursa timp de 30 de minute\.$/],
    ['champ.tie, three', race('champ.tie', (t) => { by(t, 'D').champ.after = [4, 205]; by(t, 'E').champ.after = [5, 205]; }), /After round 10, Pilot C, Pilot D and Pilot E had exactly the same number of points: 205/],
    ['quali.twins, three', quali('quali.twins', (t) => equal(t, 'EF')), /^Pilot D, Pilot E and Pilot F: 1:20\.450 each/, /^Pilot D, Pilot E și Pilot F: același timp/],
    ['quali.no-sector, the best on another lap of the pole driver', quali('quali.no-sector', (t) => {
      ['B', 'C', 'D'].forEach((l, i) => { by(t, l).lap[`s${i + 1}`] = [20]; });
      const { lap } = by(t, 'A');
      for (const [key, value] of Object.entries({ n: 11, t: 82, s1: 19, s2: 32, s3: 31, v: 300, fl: 0 })) lap[key].push(value);
    }), null],
    ['quali.not-the-fastest, two', quali('quali.not-the-fastest', (t) => { setQ(t, 'E', 1, 79.5); setQ(t, 'F', 1, 79.5); }), null],
    ['practice.twins, three', practice('practice.twins', (t) => equal(t, 'EF')), /^Pilot D, Pilot E and Pilot F ended the session/],
    ['practice.busy, two', practice('practice.busy', (t) => { by(t, 'D').done = 40; by(t, 'E').done = 40; }), /^Pilot D and Pilot E drove the most: 40 laps each, 210 km\.$/, /^Cel mai mult au mers Pilot D și Pilot E: câte 40 de tururi, 210 km\.$/],
    ['practice.busy, four', practice('practice.busy', (t) => { for (const l of 'DEFG') by(t, l).done = 40; }), null],
    ['practice.clear, no gap', practice('practice.clear', (t) => { by(t, 'B').time = by(t, 'A').time; }), null],
    ['cmp.trap, two', () => COMPARE['cmp.trap'](pairOf(older((t) => { for (const l of 'EF') by(t, l).lap.v[20] = 340; }), plainRace(), { circuit: CIRCUIT })), /340 km\/h in 2029/, null, /2029: Pilot E and Pilot F\. 2030: Pilot A\./],
  ]);
  // As close as another race of the year is not the closest one.
  const closest = (margin) => RACE['finish.metres'](readRace((t) => gaps(t, { B: 0.1 }), { season: { rounds: range(0, 10).map((i) => ({ key: i ? `r${i}` : '100', type: 'R', margin: i ? margin + i : 0.1 })) } }));
  assert.match(closest(1).detail.en, /closest/);
  assert.doesNotMatch(closest(-0.9).detail?.en ?? '', /closest/);
});

test('who won at a track as often as nobody else is told next to the one with as many wins', () => {
  const here = (letters) => (rows) => [...letters].forEach((l, i) => { rows[5 + i * 3].c = '9001'; rows[5 + i * 3].win = l; });
  const fact = (letters) => { const { text, detail } = RACE['past.here-again'](inHistory(here(letters))); return `${plain(text.en)} ${plain(detail.en)} ${plain(detail.ro)}`; };
  assert.match(fact('aabbb'), /As often as Pilot B\. Nobody has won there more often since 1950\. La fel de des ca Pilot B\. Din 1950 încoace, nimeni n-a câștigat acolo mai des\.$/);
  assert.match(fact('aabb'), /3 times.* Nobody has won there more often since 1950\. Din 1950/);
  assert.match(fact('abbb'), /twice.* The record there since 1950: 3 wins, Pilot B\./);
});

// ---- All together -----------------------------------------------------------------------------

test('no kind of fact is without a test here', () => {
  const covered = new Set([...RACE_ROWS, ...PAST_ROWS, ...QUALI_ROWS, ...OLD_ROWS, ...SEASON_ROWS, ...COMPARE_ROWS, ...TOPIC_ROWS].map(([id]) => id));
  for (const id of ['quali.pole-count', 'year.jump', 'year.more-passes', 'year.team-title-wait', ...Object.keys(PRACTICE), ...Object.keys(KEYS)]) covered.add(id);
  const all = Object.keys({ ...RACE, ...QUALI, ...PRACTICE, ...KEYS, ...SEASON, ...COMPARE, ...TRACK, ...DRIVER, ...TEAM });
  assert.deepEqual(all.filter((id) => !covered.has(id)), []);
  assert.ok(all.length >= 60);
});

test('a race gives its facts in order, each with a weight, texts and a link', () => {
  const facts = raceFacts(plainRace((t) => gaps(t, { B: 0.004 })), { circuit: CIRCUIT, history: plainHistory() });
  assert.ok(facts.length > 2);
  facts.forEach((fact, i) => {
    assert.ok(Number.isInteger(fact.weight) && fact.weight >= 20 && fact.weight <= 100);
    if (i) assert.ok(facts[i - 1].weight >= fact.weight);
    sound({ ...fact, p: 0 }, fact.id);
    assert.ok(fact.link === null || typeof fact.link.id === 'string');
  });
  assert.equal(facts[0].id, 'finish.metres');
});

test('an old race without laps, stops or flags still works', () => {
  const t = plainRace((race) => {
    Object.assign(race, { source: 'jolpica', has: ['grid'], flags: [], overtakes: [], weather: null, radio: [], messages: [] });
    for (const d of race.drivers) Object.assign(d, { lap: { n: [], t: [], at: [], pos: [], gap: [], fl: [] }, stints: [], pits: [], best: null, champ: null });
  });
  const errors = [];
  collect(RACE, readSession(t, { circuit: CIRCUIT, history: plainHistory() }), (error, id) => errors.push(id));
  assert.deepEqual(errors, []);
});

test('cars that were out on the first lap of an old race started too, those of a void start are not counted', () => {
  // Jolpica has no row at all for a car that did not complete a lap.
  const old = (more = () => {}) => readRace((t) => {
    t.source = 'jolpica';
    for (const l of 'PQRST') { const d = retire(t, l, 0) ?? by(t, l); for (const key of Object.keys(d.lap)) d.lap[key] = []; }
    more(t);
  });
  assert.equal(old().starters.length, 20);
  assert.match(RACE['flag.few-home'](old()).text.en, /20 cars started, 15 finished/);
  // From 20th on the grid the row of places has to be long enough.
  const away = old((t) => { for (const l of 'PQ') by(t, l).status = 'dns'; });
  assert.equal(away.starters.length, 18);
  silent(RACE, 'flag.few-home', away);
  silent(RACE, 'flag.all-home', away);
});

test('the weight comes from how rare a thing is', () => {
  assert.equal(weightOf(1), 0);
  assert.equal(weightOf(0.1), 52);
  assert.ok(weightOf(0) > 90);
  const entry = summary(range(1, 100), 100);
  assert.equal(entry.k, 100);
  assert.ok(rarity(entry, 99) < rarity(entry, 80));
  assert.ok(rarity(entry, 2, 'low') < rarity(entry, 30, 'low'));
  assert.equal(rarity(entry, 50.5), 1, 'the usual value is no wonder');
  assert.equal(rarity({ n: 50, k: 0, at: [] }, 1), 1 / 51);
  assert.equal(rarity(undefined, 1), null);
  // A record by a hair weighs less than one by far.
  const tight = summary(range(1, 100).map((i) => 1000 + i / 100), 100);
  assert.ok(rarity(tight, 1002) > 0.9);
  const facts = run({ 'x.a': () => ({ p: 0.01, text: 1 }), 'x.b': () => null, 'x.c': () => ({ p: 0.9, text: 1 }), 'x.d': () => { throw new Error('no'); } }, {}, 'R', { onError() {} });
  assert.deepEqual(facts.map((f) => f.id), ['x.a']);
  assert.ok(atMost(0, 10, 0.5) < 0.001 + 1 / 1024);
  assert.equal(outlier(5, [5, 5, 5, 6, 4]), 1);
  assert.ok(outlier(50, [5, 5, 5, 6, 4]) < 0.001);
});

test('the best three are of three kinds', () => {
  const fact = (id, weight, about = []) => ({ id, weight, about });
  const list = [fact('a.x', 90, ['A']), fact('a.x:2', 88, ['B']), fact('a.y', 80, ['C']), fact('b.x', 70, ['A']), fact('c.x', 60, ['D']), fact('d.x', 10)];
  assert.deepEqual(pick(list).map((f) => f.id), ['a.x', 'b.x', 'c.x']);
  assert.deepEqual(pick(list, 6).map((f) => f.id), ['a.x', 'a.y', 'b.x', 'c.x']);
  assert.deepEqual(pick([]), []);
});

test('numbers and words follow the rules of both languages', () => {
  const nb = '\u00a0';
  assert.deepEqual([0, 1, 2, 19, 20, 21, 100, 101, 119, 120].map((n) => de(n).trim()), ['', '', '', '', 'de', 'de', 'de', '', '', 'de']);
  assert.deepEqual([LAPS(1).ro, LAPS(2).ro, LAPS(20).ro, LAPS(105).ro], ['un tur', '2 tururi', '20 de tururi', '105 tururi']);
  assert.deepEqual([GPS(1).en, GPS(22).ro], ['one Grand Prix', '22 de Mari Premii']);
  assert.deepEqual([TIMES(1).ro, TIMES(2).ro, TIMES(4).ro, TIMES(20).ro], ['o dată', 'de două ori', 'de 4 ori', 'de 20 de ori']);
  assert.deepEqual([1, 2, 3, 4, 11, 12, 13, 21, 112].map(nth), ['1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st', '112th']);
  assert.equal(num(1234567), `1${nb}234${nb}567`);
  assert.deepEqual([names([1]).ro, names([1, 2]).ro, names([1, 2, 3]).en], ['1', '1 și 2', '1, 2 and 3']);
  assert.deepEqual([duration(41.3), duration(180), duration(4874), duration(0)], [`41${nb}s`, `3${nb}min`, `1${nb}h 21${nb}min 14${nb}s`, `0${nb}s`]);
  assert.deepEqual(day('2026-09-06'), { en: '6 September 2026', ro: '6 septembrie 2026' });
});
