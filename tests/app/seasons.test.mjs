import test from 'node:test';
import assert from 'node:assert/strict';
import { buildSeason, buildYear } from '../../app/core/seasons.js';

const session = (key, meeting, name, start, over = {}) => ({
  session_key: key, meeting_key: meeting, session_name: name, date_start: start, gmt_offset: '00:00:00', is_cancelled: false, ...over,
});
const meeting = (key, name, over = {}) => ({
  meeting_key: key, meeting_name: name, circuit_key: key * 10, circuit_short_name: 'Track ' + key, country_name: 'Land ' + key, ...over,
});

test('calendar: in date order, numbers only for races that took place', () => {
  const meetings = [meeting(4, 'Late Grand Prix'), meeting(1, 'Pre-Season Testing'), meeting(2, 'First Grand Prix'), meeting(3, 'Lost Grand Prix')];
  const sessions = [
    session(41, 4, 'Race', '2026-05-03T13:00:00+00:00'),
    session(11, 1, 'Day 1', '2026-02-11T07:00:00+00:00'),
    session(22, 2, 'Race', '2026-03-08T04:00:00+00:00'),
    session(21, 2, 'Qualifying', '2026-03-07T05:00:00+00:00'),
    session(31, 3, 'Race', '2026-04-12T15:00:00+00:00', { is_cancelled: true }),
  ];
  const year = buildYear(meetings, sessions, (key) => key === '22');
  assert.deepEqual(year.map((m) => [m.name, m.round]), [['Pre-Season Testing', null], ['First Grand Prix', 1], ['Late Grand Prix', 2]]);
  assert.deepEqual(year[1], {
    meeting: 2, round: 1, name: 'First Grand Prix', circuit: 20, place: 'Track 2', country: 'Land 2', date: '2026-03-08',
    sessions: [
      { key: '21', type: 'Q', start: '2026-03-07T05:00:00Z', bundled: false },
      { key: '22', type: 'R', start: '2026-03-08T04:00:00Z', bundled: true },
    ],
  });
});

test('calendar: a cancelled meeting, and the day at the track', () => {
  const sessions = [session(1, 1, 'Race', '2025-11-23T04:00:00+00:00', { gmt_offset: '-08:00:00' }), session(2, 2, 'Race', '2025-11-30T16:00:00+00:00')];
  const year = buildYear([meeting(1, 'Night Grand Prix'), meeting(2, 'Lost Grand Prix', { is_cancelled: true })], sessions);
  assert.deepEqual(year.map((m) => [m.name, m.date]), [['Night Grand Prix', '2025-11-22']]);
});

// Two Grands Prix and a sprint of three drivers in two teams.
const TEAMS = { AAA: 'Red', BBB: 'Red', CCC: 'Blue' };
let num = 0;
const NUMS = Object.fromEntries(Object.keys(TEAMS).map((code) => [code, ++num]));
function driver(code, pos, over = {}) {
  return {
    num: NUMS[code], code, name: code + ' Test', team: TEAMS[code], color: '#FFFFFF', pos, grid: pos, points: 0, status: 'finished', done: 3,
    time: pos === 1 ? 240 : null, gap: pos === 1 ? 0 : pos * 1.5, best: { lap: 3, time: 80 + pos },
    lap: { n: [1, 2, 3], t: [80, 80, 80], pos: [pos, pos, pos], fl: [128, 0, 0] },
    stints: [{ compound: 'MEDIUM', from: 1, to: 3, age: 0 }], pits: [], champ: { before: [1, 0], after: [1, 0] }, ...over,
  };
}
function race(round, type, start, drivers, over = {}) {
  return {
    key: `${round}${type}`, type, round, name: `Round ${round}`, circuit: round, date: start.slice(0, 10), start, laps: 3,
    has: ['laps', 'positions', 'pits', 'stops', 'flags', 'weather', 'overtakes', 'grid', 'champ', 'stints'], drivers,
    teams: ['Red', 'Blue'].map((name, i) => ({ name, color: '#FFFFFF', champ: { before: [i + 1, 0], after: [i + 1, 10 * round - i] } })),
    flags: [], overtakes: [], weather: { at: [-100, 10, 500], rain: [1, 0, 1] }, ...over,
  };
}
const points = (n) => ({ champ: { before: [1, 0], after: [1, n] } });

test('season: rows in date order with their winner, pole, podium and margin', () => {
  const s = buildSeason(2025, [
    race(2, 'R', '2025-04-06T05:00:00Z', [driver('BBB', 1, { grid: 2 }), driver('AAA', 2, { grid: 1, best: { lap: 2, time: 79 } }), driver('CCC', 3)]),
    race(2, 'S', '2025-04-05T05:00:00Z', [driver('AAA', 1), driver('BBB', 2), driver('CCC', 3)]),
    race(1, 'Q', '2025-03-15T05:00:00Z', [driver('CCC', 1)]),
  ]);
  assert.deepEqual(s.rounds.map((r) => [r.round, r.type]), [[2, 'S'], [2, 'R']]);
  const r = s.rounds[1];
  assert.deepEqual([r.winner, r.pole, r.fastest, r.podium, r.margin], ['BBB', 'AAA', 'AAA', ['BBB', 'AAA', 'CCC'], 3]);
});

test('season: wins, poles, podiums and retirements of Grands Prix only', () => {
  const s = buildSeason(2025, [
    race(1, 'S', '2025-03-15T05:00:00Z', [driver('AAA', 1), driver('BBB', 2), driver('CCC', null, { status: 'dnf', best: null })]),
    race(1, 'R', '2025-03-16T05:00:00Z', [driver('AAA', 1), driver('BBB', 2), driver('CCC', null, { status: 'dnf', best: null, grid: 3 })]),
  ]);
  const [a, , c] = ['AAA', 'BBB', 'CCC'].map((code) => s.drivers.find((d) => d.code === code));
  assert.deepEqual([a.wins, a.poles, a.podiums, a.fastest, a.dnf], [1, 1, 1, 1, 0]);
  assert.deepEqual([c.dnf, c.finishes, c.grids], [1, [null, null], [null, 3]]);
  assert.equal(a.led, 6);
});

test('season: who misses a race keeps his points, equal points are split by better places', () => {
  const s = buildSeason(2025, [
    race(1, 'R', '2025-03-16T05:00:00Z', [driver('AAA', 1, points(25)), driver('CCC', 2, points(18))]),
    race(2, 'R', '2025-03-23T05:00:00Z', [driver('BBB', 1, points(25)), driver('CCC', 3, points(25))]),
  ]);
  assert.deepEqual(s.drivers.map((d) => [d.pos, d.code, d.points]), [[1, 'AAA', 25], [2, 'BBB', 25], [3, 'CCC', 25]]);
  assert.deepEqual(s.drivers.find((d) => d.code === 'AAA').after, [25, 25]);
  assert.deepEqual(s.drivers.find((d) => d.code === 'BBB').after, [null, 25]);
  assert.deepEqual(s.teams.map((t) => [t.pos, t.name, t.points, t.after]), [[1, 'Red', 20, [10, 20]], [2, 'Blue', 19, [9, 19]]]);
});

test('season: team, status and qualifying of every race; the last team is "team"', () => {
  const qualified = (code, pos, q) => ({ ...driver(code, pos), q });
  const s = buildSeason(2025, [
    race(1, 'SQ', '2025-03-14T05:00:00Z', [qualified('AAA', 2, [82, 81, null])], { meeting: 7 }),
    race(1, 'S', '2025-03-15T05:00:00Z', [driver('AAA', 1)], { meeting: 7 }),
    race(1, 'Q', '2025-03-15T09:00:00Z', [qualified('AAA', 1, [82, 81, 80])], { meeting: 7 }),
    race(1, 'R', '2025-03-16T05:00:00Z', [driver('AAA', null, { status: 'dsq', grid: 6 }), driver('BBB', 1)], { meeting: 7 }),
    race(2, 'R', '2025-03-23T05:00:00Z', [driver('AAA', 1, { team: 'Blue' })], { meeting: 8 }),
  ]);
  const [a, b] = ['AAA', 'BBB'].map((code) => s.drivers.find((d) => d.code === code));
  assert.deepEqual([a.team, a.teams, a.status], ['Blue', ['Red', 'Red', 'Blue'], ['finished', 'dsq', 'finished']]);
  assert.deepEqual([a.quali, a.q], [[2, 1, null], [[82, 81, null], [82, 81, 80], null]]);
  assert.deepEqual([b.teams, b.status, b.quali, b.q], [[null, 'Red', null], [null, 'finished', null], [null, null, null], [null, null, null]]);
});

test('season: a disqualified car has neither the fastest lap nor a place', () => {
  const s = buildSeason(2025, [race(1, 'R', '2025-03-16T05:00:00Z', [driver('AAA', 1), driver('BBB', null, { status: 'dsq', best: { lap: 2, time: 70 } })])]);
  assert.equal(s.rounds[0].fastest, 'AAA');
});

test('season: only real tyre stops are ranked', () => {
  const stop = (time, kind, lap = 2) => ({ lap, lane: 20, stop: time, at: 100, kind });
  const s = buildSeason(2025, [race(1, 'R', '2025-03-16T05:00:00Z', [
    driver('AAA', 1, { pits: [stop(2.4, 'tyres'), stop(1.1, 'red'), stop(0.5, 'through')] }),
    driver('BBB', 2, { pits: [stop(2.1, 'tyres'), stop(null, 'tyres')] }),
    driver('CCC', 3, { pits: [stop(3, 'tyres')] }),
  ])]);
  assert.deepEqual(s.stops.map((x) => [x.time, x.code]), [[2.1, 'BBB'], [2.4, 'AAA'], [3, 'CCC']]);
  assert.deepEqual(s.stops[0], { time: 2.1, code: 'BBB', team: 'Red', round: 1, lap: 2 });
  assert.deepEqual(s.teams[0].stop, { median: 2.25, best: 2.1, count: 2 });
  assert.equal(s.rounds[0].stops, 4);
});

test('season: passes won and lost, flags, and laps on each compound', () => {
  const s = buildSeason(2025, [race(1, 'R', '2025-03-16T05:00:00Z', [
    driver('AAA', 1), driver('BBB', 2), driver('CCC', 3, { done: 2, stints: [{ compound: 'SOFT', from: 1, to: 1, age: 0 }, { compound: 'HARD', from: 2, to: 3, age: 0 }] }),
  ], {
    overtakes: [{ by: 1, on: 2, track: true }, { by: 1, on: 3, track: false }],
    flags: [{ kind: 'SC' }, { kind: 'SC' }, { kind: 'SC', start: true }, { kind: 'YELLOW' }, { kind: 'RED' }],
  })]);
  const [r] = s.rounds;
  assert.deepEqual([r.overtakes, r.sc, r.vsc, r.red], [1, 2, 0, 1]);
  assert.deepEqual(s.drivers.map((d) => [d.code, d.passes, d.lost]), [['AAA', 1, 0], ['BBB', 0, 1], ['CCC', 0, 0]]);
  assert.deepEqual(s.tyres, { SOFT: 1, MEDIUM: 6, HARD: 1, INTERMEDIATE: 0, WET: 0 });
});

test('season: a wet race is one with rain or with wet tyres', () => {
  const rain = (over, drivers = [driver('AAA', 1)]) => buildSeason(2025, [race(1, 'R', '2025-03-16T05:00:00Z', drivers, over)]).rounds[0].rain;
  // Rain before the start and after the flag does not count.
  assert.equal(rain({}), false);
  assert.equal(rain({ weather: { at: [10], rain: [1] } }), true);
  assert.equal(rain({}, [driver('AAA', 1, { stints: [{ compound: 'INTERMEDIATE', from: 1, to: 3, age: 0 }] })]), true);
});

test('season: what the source does not have is null, not zero', () => {
  const s = buildSeason(2025, [race(1, 'R', '2025-03-16T05:00:00Z', [driver('AAA', 1, { lap: { n: [1, 2, 3], t: [80, 80, 80], pos: [null, null, 1], fl: [0, 0, 0] } })],
    { has: ['laps'], weather: { at: [], rain: [] } })]);
  const [r] = s.rounds;
  assert.deepEqual([r.leaders, r.overtakes, r.stops, r.sc, r.rain], [null, null, null, null, null]);
  assert.deepEqual([s.drivers[0].passes, s.drivers[0].lost], [null, null]);
});
