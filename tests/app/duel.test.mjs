import test from 'node:test';
import assert from 'node:assert/strict';
import * as choices from '../../app/modules/duel/choices.js';
import { makeSides } from '../../app/modules/duel/sides.js';
import { lapNames } from '../../app/core/sessions.js';
import { cornerSpots, fitTrack, makeTrack, turnAt } from '../../app/core/track.js';
import { LAP } from '../../app/core/timing.js';
import texts from '../../app/modules/duel/texts.js';

const index = {
  sessions: [
    { id: '2026-70-Q', year: 2026, circuit: 70, date: '2026-12-05', openf1: 900 },
    { id: '2025-70-Q', year: 2025, circuit: 70, date: '2025-12-06', openf1: 800 },
    { id: '2026-6-Q', year: 2026, circuit: 6, date: '2026-05-01', openf1: 700 },
  ],
};
const day = (key, type, start) => ({ key, type, start, bundled: true });
const calendar = {
  years: {
    2024: [{ name: 'Abu Dhabi Grand Prix', circuit: 70, sessions: [day('600', 'Q', '2024-12-07T14:00:00Z'), day('601', 'R', '2024-12-08T13:00:00Z')] }],
    2026: [
      { name: 'Imola', circuit: 6, sessions: [day('700', 'Q', '2026-05-01T14:00:00Z')] },
      { name: 'Abu Dhabi Grand Prix', circuit: 70, sessions: [
        day('899', 'FP1', '2026-12-04T09:30:00Z'), day('900', 'Q', '2026-12-05T14:00:00Z'), day('901', 'R', '2026-12-06T13:00:00Z')] },
    ],
  },
};
const sessions = choices.sessionsAt(70, index, calendar);

const driver = (num, code, laps, more = {}) => ({
  num, code, pos: 1, team: 'T', stints: [{ compound: 'MEDIUM', from: 1, to: 2, age: 0 }, { compound: 'HARD', from: 3, to: null, age: 4 }],
  best: { lap: 3, time: laps[2] },
  lap: { n: laps.map((_, i) => i + 1), t: laps, at: laps.map((_, i) => i * 90), fl: laps.map(() => 0) }, ...more,
});
const race = {
  drivers: [
    driver(1, 'VER', [95, 90, 88.5, 89, 2400]),
    driver(4, 'NOR', [96, 91, 88.1, 89.5, null]),
    driver(7, 'DNS', []),
  ],
};
race.drivers[0].lap.fl = [LAP.FIRST, LAP.IN | LAP.YELLOW, 0, LAP.SC | LAP.DELETED, LAP.RED];

test('duel: every session at a circuit, newest first, the official ones marked', () => {
  assert.deepEqual(sessions.map((entry) => [entry.key, entry.year, entry.type, entry.id]), [
    ['901', 2026, 'R', null], ['900', 2026, 'Q', '2026-70-Q'], ['899', 2026, 'FP1', null],
    ['800', 2025, 'Q', '2025-70-Q'], ['601', 2024, 'R', null], ['600', 2024, 'Q', null],
  ]);
  assert.deepEqual(choices.sessionsAt('70', index, null).map((entry) => entry.key), ['900', '800']);
});

test('duel: old and new links', () => {
  assert.deepEqual(choices.parseRef('9839-4-45'), { key: '9839', num: 4, n: 45 });
  assert.deepEqual(choices.parseRef('11432-63'), { key: '11432', num: 63, n: null });
  assert.deepEqual(choices.parseRef('2026-6'), { year: 2026, num: 6 });
  for (const bad of ['', undefined, '2026', '9839-4-45-1', '9839-x', '2025-4; drop']) assert.equal(choices.parseRef(bad), null);
  assert.equal(choices.sessionOf(sessions, choices.parseRef('2026-6')).key, '900');
  assert.equal(choices.sessionOf(sessions, choices.parseRef('601-6-1')), null); // too short for a session key
  assert.equal(choices.sessionOf(sessions, { key: 601 }).type, 'R');
  assert.equal(choices.sessionOf(sessions, { year: 2024, num: 4 }), null);
  assert.equal(choices.refOf({ openf1: '9839', driver: 4, lap: 45 }), '9839-4-45');
});

test('duel: another year keeps the kind of session', () => {
  assert.equal(choices.sameSession(sessions, 2024, 'R').key, '601');
  assert.equal(choices.sameSession(sessions, 2025, 'R').key, '800');
  assert.equal(choices.sameSession(sessions, 1999, 'R'), null);
});

test('duel: the list of laps says what was special', () => {
  const rows = choices.lapRows(race.drivers[0]);
  assert.deepEqual(rows.map((row) => row.marks), [['first'], ['in', 'yellow'], [], ['sc', 'deleted'], ['red']]);
  assert.deepEqual(rows.map((row) => [row.compound, row.age]), [['MEDIUM', 0], ['MEDIUM', 1], ['HARD', 4], ['HARD', 5], ['HARD', 6]]);
  assert.deepEqual(rows.map((row) => row.usable), [true, true, true, true, false]);
  for (const name of rows.flatMap((row) => row.marks)) assert.ok(texts.marks[name], name);
});

test('duel: the lap that stands for a driver', () => {
  const [ver, nor, dns] = race.drivers;
  assert.equal(choices.mainLap(ver, 'R'), 3);
  assert.equal(choices.mainLap({ ...ver, best: null }, 'R'), 3);
  // In qualifying the official time counts, even when another lap was faster.
  assert.equal(choices.mainLap({ ...nor, time: 91 }, 'Q'), 2);
  assert.equal(choices.mainLap({ ...nor, time: 91 }, 'R'), 3);
  assert.equal(choices.mainLap(dns, 'R'), null);
  assert.deepEqual(choices.driversOf(race).map((one) => one.code), ['VER', 'NOR']);
  assert.deepEqual(choices.byFastest(race).map((one) => one.code), ['NOR', 'VER']);
});

test('duel: from a reference to a driver and a lap', () => {
  const model = { entry: { type: 'R' }, official: [], timing: race };
  assert.deepEqual(choices.pick(model, { num: 4, n: 2 }), { num: 4, n: 2, exact: true });
  assert.deepEqual(choices.pick(model, { num: 4 }), { num: 4, n: 3, exact: true });
  assert.deepEqual(choices.pick(model, { code: 'NOR' }), { num: 4, n: 3, exact: true });
  assert.deepEqual(choices.pick(model, { num: 4, n: 60 }), { num: 4, n: 3, exact: false });
  assert.deepEqual(choices.pick(model, { num: 99 }), { num: 1, n: 3, exact: false });
  assert.deepEqual(choices.pick(model, {}), { num: 1, n: 3, exact: true });
  assert.deepEqual(choices.pick(model, { nth: 1 }), { num: 4, n: 3, exact: true });
  assert.deepEqual(choices.pick(model, { not: 1 }), { num: 4, n: 3, exact: true });
  assert.deepEqual(choices.pick(model, { rank: 0 }), { num: 4, n: 3, exact: true });
  assert.equal(choices.pick(model, { rank: 5 }), null);
  assert.equal(choices.pick({ entry: { type: 'R' }, timing: { drivers: [] } }, {}), null);

  const official = { entry: { type: 'Q' }, official: [{ driver: 6, code: 'HAD', lap: 11 }, { driver: 1, code: 'NOR', lap: 9 }], timing: null };
  assert.deepEqual(choices.pick(official, { num: 1 }), { num: 1, n: 9, exact: true });
  assert.deepEqual(choices.pick(official, { nth: 1 }), { num: 1, n: 9, exact: true });
  assert.ok(choices.isOfficial(official, { num: 1, n: 9 }));
  assert.ok(choices.isOfficial(official, {}));
  assert.ok(!choices.isOfficial(official, { num: 1, n: 5 }));
  assert.ok(!choices.isOfficial(official, { num: 44 }));
  assert.ok(!choices.isOfficial(official, { rank: 0 }));
  assert.ok(!choices.isOfficial(model, {}));
});

test('duel: two laps always have two names', () => {
  const lap = (over) => ({ code: 'VER', year: 2025, type: 'R', lap: 12, ...over });
  assert.deepEqual(lapNames(lap(), lap({ type: 'Q', lap: 17 })), ['VER R', 'VER Q']);
  assert.deepEqual(lapNames(lap(), lap({ lap: 45 })), ['VER L12', 'VER L45']);
  assert.deepEqual(lapNames(lap(), lap()), ['VER A', 'VER B']);
  assert.deepEqual(lapNames(lap(), lap({ code: 'NOR', type: 'Q' })), ['VER', 'NOR']);
  assert.deepEqual(lapNames(lap(), lap({ year: 2026, type: 'Q' })), ['VER ’25', 'VER ’26']);
});

// ---- both sides at once ---------------------------------------------------------------------

const samples = { t: [0, 100], s: [0, 10000], v: [100, 100] };

function world() {
  const states = { 901: 'absent', 900: 'bundled', 899: 'bundled', 601: 'bundled' };
  const waiting = new Map(); // "key-num-n" -> { resolve, reject, signal }
  const seen = [];
  const data = {
    session: async (id) => ({ id, year: 2026, laps: [{ driver: 6, code: 'HAD', lap: 11, pos: 1, time: 1, ...samples }, { driver: 1, code: 'NOR', lap: 9, pos: 2, time: 1, ...samples }] }),
    state: async (key) => states[key] ?? 'absent',
    timing: async () => race,
    load: async (key, { onProgress }) => { onProgress({ done: 1, total: 3, wait: 0 }); states[key] = 'saved'; return race; },
    lap: (key, num, n, { signal, onProgress }) => new Promise((resolve, reject) => {
      onProgress({ done: 0, total: 2, wait: 4 });
      signal.addEventListener('abort', () => reject(signal.reason));
      waiting.set(`${key}-${num}-${n}`, { resolve: () => resolve({ driver: num, lap: n, time: 1, code: 'X', ...samples }), reject });
    }),
  };
  const sides = makeSides({ data, changed: (side) => seen.push(`${side} ${sides.of(side).status}`) });
  sides.setSessions(sessions);
  return { sides, waiting, seen, states };
}
const soon = () => new Promise((resolve) => { setTimeout(resolve, 5); });

test('sides: official laps need nothing else', async () => {
  const { sides } = world();
  const { a, b } = await sides.get({ a: { key: '900' }, b: { key: '900', nth: 1 } });
  assert.deepEqual([a.lap.code, b.lap.code], ['HAD', 'NOR']);
  assert.deepEqual([a.lap.openf1, a.lap.type, a.lap.year], ['900', 'Q', 2026]);
  assert.equal(sides.of('a').status, 'ok');
  assert.equal(sides.resolve({ key: '900', num: 1 }), '900-1-9');
  assert.equal(sides.resolve({ key: '601', rank: 0 }), null);
  assert.equal(sides.of('a').model.timing, null);
  await sides.complete('a');
  assert.equal(sides.of('a').model.timing, race);
});

test('sides: while one lap is on its way, the other side goes on', async () => {
  const { sides, waiting } = world();
  const slow = sides.get({ a: { key: '601', num: 4, n: 2 } });
  await soon();
  assert.equal(sides.of('a').status, 'asking');
  assert.equal(sides.of('a').progress.wait, 4);
  const quick = await sides.get({ b: { key: '900' } });
  assert.equal(quick.b.lap.code, 'HAD');
  waiting.get('601-4-2').resolve();
  assert.equal((await slow).a.lap.lap, 2);
  assert.equal(sides.of('a').status, 'ok');
});

test('sides: a newer choice stops the older one', async () => {
  const { sides, waiting } = world();
  const old = sides.get({ a: { key: '601', num: 4, n: 2 } });
  await soon();
  const next = sides.get({ a: { key: '601', num: 1, n: 1 } });
  assert.deepEqual(await old, {});
  await soon();
  waiting.get('601-1-1').resolve();
  assert.equal((await next).a.lap.driver, 1);
  assert.equal(sides.of('a').num, 1);
});

test('sides: a session that is not here waits for the reader, then goes on', async () => {
  const { sides, waiting, seen } = world();
  const ref = { key: '901', rank: 0 };
  assert.deepEqual(await sides.get({ a: ref }), {});
  assert.equal(sides.of('a').status, 'absent');
  assert.equal(await sides.load('a'), true);
  assert.ok(seen.includes('a loading'));
  const again = sides.get({ a: sides.of('a').ref });
  await soon();
  waiting.get('901-4-3').resolve();
  assert.equal((await again).a.lap.driver, 4);
});

test('sides: a lap without telemetry and a broken line are told apart', async (context) => {
  context.mock.method(console, 'error', () => {});
  const { sides, waiting } = world();
  for (const [name, status] of [['NoTelemetry', 'silent'], ['SourceError', 'failed']]) {
    const asked = sides.get({ a: { key: '601', num: 4, n: 2 } });
    await soon();
    waiting.get('601-4-2').reject(Object.assign(new Error('no'), { name }));
    assert.deepEqual(await asked, {});
    assert.equal(sides.of('a').status, status);
  }
});

// ---- corner numbers -------------------------------------------------------------------------

// Clockwise on a square: every corner is a right turn.
const side = Array.from({ length: 10 }, (_, i) => i * 40);
const square = makeTrack({
  length: 1600,
  x: [...side.map(() => 0), ...side, ...side.map(() => 400), ...side.map((d) => 400 - d)],
  y: [...side, ...side.map(() => 400), ...side.map((d) => 400 - d), ...side.map(() => 0)],
});

test('corners: numbers stand on the outside and never on top of each other', () => {
  assert.equal(turnAt(square, 2500), -1);
  assert.equal(turnAt(square, 5000), -1);
  const view = fitTrack(square, 400, 400, 40);
  const corners = [{ n: 1, letter: '', s: 2500 }, { n: 2, letter: 'A', s: 5000 }, { n: 3, letter: '', s: 5010 }, { n: 4, letter: '', s: 5020 }];
  const spots = cornerSpots(square, view, corners, { offset: 20 });
  assert.deepEqual(spots.map((spot) => spot.text), ['1', '2A', '3']);
  const [left, top] = view.toScreen(0, 400);
  assert.ok(spots[0].x < left && spots[0].y < top, 'outside the corner at the top left');
  const [right] = view.toScreen(400, 400);
  assert.ok(spots[2].x < right && spots[2].y > top, 'inside, because the outside is taken');
  assert.deepEqual(cornerSpots(square, view, [], { offset: 20 }), []);
  // Another piece of asphalt runs right outside the first corner.
  const beside = { ...square, x: [...square.x, -20], y: [...square.y, 420] };
  const moved = cornerSpots(beside, view, corners.slice(0, 1), { offset: 20 })[0];
  assert.ok(moved.x > left && moved.y > top, 'inside, because there is track outside');
  const taken = [[spots[0].x, spots[0].y]];
  assert.notDeepEqual(cornerSpots(square, view, corners.slice(0, 1), { offset: 20, taken })[0], spots[0]);
});

test('duel: every text is there in both languages', () => {
  const check = (value, path) => {
    if (typeof value.en === 'string') {
      assert.ok(value.ro, path);
      const names = (text) => [...text.matchAll(/\{\w+\}/g)].map(String).sort();
      assert.deepEqual(names(value.ro), names(value.en), path);
    } else for (const [name, inner] of Object.entries(value)) check(inner, `${path}.${name}`);
  };
  check(texts, 'texts');
});
