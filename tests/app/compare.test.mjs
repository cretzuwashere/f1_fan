import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

import {
  catalogue, defaultPair, findSession, gridSession, inWeekend, moveTo, neighbour, pairOn, sameKind, shortName,
} from '../../app/modules/compare/choices.js';
import {
  cleanLaps, compareDrivers, compareSessions, describe, describeDriver, driverRef, fieldPace, findDriver, gapSeries, lapSeries, limits,
  mateOf, paceSeries, periods, slope, slowLaps, stintsOf, stopCounts, usualLap,
} from '../../app/modules/compare/model.js';
import { driverWords, plural, sideWords } from '../../app/modules/compare/words.js';
import texts from '../../app/modules/compare/texts.js';

const file = async (path) => JSON.parse(await readFile(new URL(`../../data/${path}`, import.meta.url), 'utf8'));
const near = (value, wanted, by = 1e-9) => assert.ok(Math.abs(value - wanted) <= by, `${value} is not ${wanted}`);

// ---- A small race to order ----------------------------------------------------------------

function car(num, times, more = {}) {
  let at = 0;
  const starts = times.map((t) => { const own = at; at += t ?? 0; return own; });
  const empty = times.map(() => null);
  return {
    num, code: `D${num}`, name: `Driver ${num}`, team: `Team ${Math.ceil(num / 2)}`, color: '#ff0000', pos: num, grid: num, points: 0,
    status: 'finished', done: times.length, time: at, gap: num === 1 ? 0 : num - 1, best: { lap: 2, time: Math.min(...times.filter(Boolean)) },
    lap: {
      n: times.map((t, i) => i + 1), t: times, s1: empty, s2: empty, s3: empty, v: empty, at: starts,
      pos: times.map(() => num), gap: times.map(() => num - 1), fl: times.map((t, i) => (i ? 0 : 128)),
    },
    stints: [{ compound: 'MEDIUM', from: 1, to: times.length, age: 0 }], pits: [], ...more,
  };
}

function race(drivers, more = {}) {
  return {
    schema: 1, key: '1', year: 2025, type: 'R', circuit: 39, name: 'Italian Grand Prix', date: '2025-09-07', laps: drivers[0].lap.n.length,
    has: ['laps', 'positions', 'stints', 'pits', 'flags', 'weather', 'overtakes', 'grid'], drivers, flags: [], overtakes: [],
    weather: { at: [0], track: [30], rain: [0] }, ...more,
  };
}

const laps = (base, count = 20) => Array.from({ length: count }, (_, i) => base + (i ? 0 : 5));
const field = (base = 90, more) => race([1, 2, 3, 4].map((num) => car(num, laps(base + num / 10))), more);
const of = (list, id) => list.find((figure) => figure.id === id);

test('compare: only clean laps count for the pace', () => {
  const timing = field();
  timing.drivers[0].lap.fl[4] = 8;
  timing.drivers[0].lap.t[4] = 140;
  assert.equal(cleanLaps(timing).get(timing.drivers[0]).size, 18);
  near(usualLap(timing), 90.3, 0.051);
  assert.equal(fieldPace(timing).t[0], null, 'the first lap is no pace');
});

test('compare: without flags, laps that were slow for everybody and pit stops nobody told of are left out', () => {
  const timing = field(90, { has: ['laps', 'positions'], year: 1998 });
  for (const driver of timing.drivers) driver.lap.t[9] = 130;
  timing.drivers[1].lap.t[14] = 115;
  assert.deepEqual([...slowLaps(timing)], [10]);
  assert.equal(cleanLaps(timing).get(timing.drivers[0]).has(10), false);
  assert.equal(cleanLaps(timing).get(timing.drivers[1]).has(15), false);
  assert.equal(cleanLaps(timing).get(timing.drivers[0]).has(15), true);
});

test('compare: what one side does not have is left out, not shown as zero', () => {
  const old = field(95, { key: 'h1998-14', year: 1998, has: ['laps', 'positions', 'grid'] });
  for (const driver of old.drivers) driver.stints = [];
  const list = compareSessions(describe(old), describe(field()));
  for (const id of ['slowed', 'red', 'overtakes', 'stops', 'rain', 'track', 'compounds', 'speed']) assert.equal(of(list, id), undefined, id);
  assert.ok(of(list, 'pace').notes.some((note) => note.id === 'layout'));
  assert.ok(of(list, 'pace').notes.some((note) => note.id === 'slowOut' && note.side === 'a'));
});

test('compare: lap times of two tracks are not compared, but their margins are', () => {
  const other = field(105, { circuit: 7, key: '2' });
  const list = compareSessions(describe(field()), describe(other));
  for (const id of ['pole', 'fastest', 'pace', 'topspeed', 'lane']) assert.equal(of(list, id), undefined, id);
  assert.ok(of(list, 'margin'));
  assert.equal(paceSeries(field(), other).share, true);
});

test('compare: the biggest change comes first, and equal figures have no side', () => {
  const b = field(90, { key: '2', year: 2026, flags: [{ kind: 'SC', from: 1, to: 2, lap0: 5, lap1: 16 }] });
  const list = compareSessions(describe(field()), describe(b));
  assert.equal(list[0].id, 'slowed');
  assert.equal(list[0].b, 12);
  assert.equal(list[0].to, 'b');
  assert.equal(of(list, 'margin').to, null);
  for (let i = 1; i < list.length; i += 1) assert.ok(list[i - 1].size >= list[i].size);
});

test('compare: a safety car without a last lap counts as out until the end', () => {
  const timing = field(90, { flags: [{ kind: 'SC', from: 1, to: 2, lap0: 18, lap1: null }] });
  assert.deepEqual(periods(timing), [{ kind: 'SC', from: 18, to: 20 }]);
  const list = compareSessions(describe(field()), describe(timing));
  assert.ok(of(list, 'margin').notes.some((note) => note.id === 'finishSc' && note.side === 'b'));
});

test('compare: laps behind the safety car before a start count as slow laps, not as a safety car called', () => {
  const flags = [{ kind: 'SC', from: 1, to: 2, lap0: 1, lap1: 4, start: true }, { kind: 'SC', from: 3, to: 4, lap0: 10, lap1: 12 }];
  const own = describe(field(90, { flags }));
  assert.equal(own.sc, 1);
  assert.equal(own.slowed, 7);
});

test('compare: a wet race says so beside the pace, its dry fastest lap names the tyres', () => {
  const wet = field(100, { key: '2', year: 2026 });
  for (const driver of wet.drivers) {
    driver.stints = [{ compound: 'INTERMEDIATE', from: 1, to: 15, age: 0 }, { compound: 'SOFT', from: 16, to: 20, age: 0 }];
    driver.best = { lap: 18, time: 92 };
  }
  const list = compareSessions(describe(field()), describe(wet));
  assert.equal(list[0].id, 'rain');
  near(list[0].b, 75);
  assert.deepEqual(of(list, 'pace').notes, [{ id: 'wetLaps', side: 'b', n: 75 }]);
  assert.deepEqual(of(list, 'fastest').notes.map((note) => note.id), ['tyres']);
});

test('compare: the single stop of a sprint says nothing about stops', async () => {
  const [a, b] = await Promise.all(['10028', '11275'].map((key) => file(`timing/${key}.json`)));
  const list = compareSessions(describe(a), describe(b));
  assert.equal(of(list, 'standing'), undefined);
  assert.ok(of(list, 'stops'));
});

test('compare: a sprint against a race has no race time', async () => {
  const [a, b] = await Promise.all(['11321', '11326'].map((key) => file(`timing/${key}.json`)));
  assert.equal(of(compareSessions(describe(a), describe(b)), 'time'), undefined);
});

test('compare: a margin of a lap is measured, but shown as it was written', () => {
  const timing = field();
  timing.drivers[1].gap = '+1 LAP';
  const { margin } = describe(timing);
  assert.equal(margin.text, '+1 LAP');
  near(margin.value, usualLap(timing));
});

test('compare: the loss of a stint is found in spite of one bad lap', () => {
  near(slope([1, 2, 3, 4, 5, 6, 7], [90, 90.1, 90.2, 97, 90.4, 90.5, 90.6]), 0.1, 1e-6);
  const driver = car(1, laps(90).map((t, i) => t + i * 0.05));
  const timing = race([driver, car(2, laps(91)), car(3, laps(92))]);
  near(stintsOf(timing, driver)[0].wear, 0.05, 1e-6);
  near(describeDriver(timing, driver).steady, 0, 1e-6);
});

test('compare: two drivers of one race are compared on the laps that were clean for both', () => {
  const [a, b] = [car(1, laps(90)), car(2, laps(90.5))];
  // B is slow behind a safety car: no word about his pace.
  b.lap.t[7] = 150;
  b.lap.fl[7] = 8;
  const timing = race([a, b, car(3, laps(91))]);
  const list = compareDrivers(describeDriver(timing, a), describeDriver(timing, b));
  const pace = of(list, 'ownPace');
  near(pace.b - pace.a, 0.5);
  assert.equal(pace.to, 'a');
  assert.equal(pace.laps, 16, '18 laps without the tenth at each end');
  assert.equal(of(list, 'field'), undefined);
});

test('compare: the gap is real in one race, and added up over clean laps in two', () => {
  const one = field();
  const real = gapSeries(describeDriver(one, one.drivers[0]), describeDriver(one, one.drivers[2]));
  assert.equal(real.real, true);
  assert.equal(real.y[5], 2);
  const two = field(91, { key: '2', year: 2026 });
  const added = gapSeries(describeDriver(one, one.drivers[0]), describeDriver(two, two.drivers[0]));
  assert.equal(added.real, false);
  assert.equal(added.laps, 19);
  near(added.y.at(-1), 19, 1e-6);
  const far = field(91, { key: '3', circuit: 7 });
  assert.equal(gapSeries(describeDriver(one, one.drivers[0]), describeDriver(far, far.drivers[0])), null);
  near(lapSeries({ timing: one, driver: one.drivers[0] }, true).clean[5], (90.1 / 90.25 - 1) * 100);
});

test('compare: a shared number is replaced by the letters', () => {
  const timing = race([car(1, laps(90)), { ...car(1, laps(91)), code: 'FAG' }, car(3, laps(92))]);
  assert.equal(driverRef(timing, timing.drivers[1]), 'FAG');
  assert.equal(findDriver(timing, 'FAG'), timing.drivers[1]);
  assert.equal(findDriver(timing, '3'), timing.drivers[2]);
  assert.equal(findDriver(timing, '99'), null);
});

test('compare: strange values do not stretch an axis', () => {
  const [low, high] = limits([...Array.from({ length: 98 }, (_, i) => 90 + i / 98), 300, 91], 1);
  assert.ok(low < 90 && high < 93);
  assert.deepEqual(limits([]), [0, 1]);
});

// ---- Real sessions, counted by hand from the files ------------------------------------------

test('compare: Silverstone 2025, wet, against 2026', async () => {
  const [a, b, gridA, gridB] = await Promise.all(['9947', '11326', '9943', '11322'].map((key) => file(`timing/${key}.json`)));
  const [first, second] = [describe(a, { grid: gridA }), describe(b, { grid: gridB })];
  assert.equal(first.winner.code, 'NOR');
  near(first.pace, 103.011, 0.002);
  near(second.pace, 95.386, 0.002);
  near(first.wet, 73.6, 0.1);
  assert.equal(first.slowed, 14);
  assert.equal(second.slowed, 7);
  assert.equal(second.behindSc, true);
  assert.equal(first.overtakes, 38);
  assert.equal(first.pole.driver.code, 'VER');
  near(first.pole.time, 84.892);
  const list = compareSessions(first, second);
  assert.equal(list[0].id, 'rain');
  assert.ok(of(list, 'margin').notes.some((note) => note.id === 'finishSc' && note.side === 'b'));
  assert.deepEqual(stopCounts(a), [[2, 14], [3, 1]]);
});

test('compare: Monza against Spa', async () => {
  const [a, b, monza, spa] = await Promise.all(['timing/9912.json', 'timing/11334.json', 'circuits/39.json', 'circuits/7.json'].map(file));
  const [first, second] = [describe(a, { length: monza.length }), describe(b, { length: spa.length })];
  // 53 laps of 5762 m in 4404.325 s.
  near(first.speed, 249.62, 0.01);
  near(second.stops, 25 / 19);
  const list = compareSessions(first, second);
  assert.equal(of(list, 'pace'), undefined);
  assert.equal(of(list, 'speed').to, 'a');
  assert.equal(of(list, 'overtakes').b - of(list, 'overtakes').a, 18);
});

test('compare: every race and the one a year earlier give numbers, and a text for each', async () => {
  const [calendar, index, history] = await Promise.all(['calendar.json', 'index.json', 'history.json'].map(file));
  const all = catalogue({ history, years: calendar.years, circuits: index.circuits });
  const newest = [...all.values()].map((own) => own.sessions.find((one) => one.type === 'R' && one.bundled)).filter(Boolean);
  assert.ok(newest.length > 20);
  for (const session of newest) {
    const older = neighbour(all, session, -1);
    if (!older?.bundled) continue;
    const [a, b] = await Promise.all([older, session].map((one) => file(`timing/${one.key}.json`)));
    for (const figure of compareSessions(describe(a), describe(b))) {
      assert.ok(Number.isFinite(figure.size), `${session.key} ${figure.id}`);
      assert.ok(texts.figures[figure.id], figure.id);
      for (const note of figure.notes) assert.ok(texts.notes[note.id] || texts.notesCounted[note.id], note.id);
    }
    const driver = b.drivers[0];
    const mate = mateOf(b, driver);
    if (!mate) continue;
    for (const figure of compareDrivers(describeDriver(b, driver), describeDriver(b, mate))) {
      assert.ok(Number.isFinite(figure.size), `${session.key} ${figure.id}`);
      assert.ok(texts.own[figure.id], figure.id);
    }
  }
});

// ---- Choosing -----------------------------------------------------------------------------

const at = (key, type, start, bundled = false) => ({ key, type, start, bundled });
const YEARS = {
  2025: [
    { meeting: 1, round: 1, name: 'Italian Grand Prix', circuit: 39, date: '2025-09-07',
      sessions: [at('10', 'Q', '2025-09-06T14:00:00Z', true), at('11', 'R', '2025-09-07T13:00:00Z', true)] },
    { meeting: 2, round: 2, name: 'Belgian Grand Prix', circuit: 7, date: '2025-07-27', sessions: [at('20', 'R', '2025-07-27T13:00:00Z', true)] },
  ],
  2026: [
    { meeting: 3, round: 1, name: 'Italian Grand Prix', circuit: 39, date: '2026-09-06',
      sessions: [at('30', 'SQ', '2026-09-04T14:00:00Z'), at('31', 'S', '2026-09-05T10:00:00Z'), at('32', 'Q', '2026-09-05T14:00:00Z'), at('33', 'R', '2026-09-06T13:00:00Z', true)] },
    { meeting: 4, round: 2, name: 'Spanish Grand Prix', circuit: 153, date: '2026-09-13', sessions: [at('40', 'R', '2026-09-13T13:00:00Z', true)] },
  ],
};
const HISTORY = {
  races: [
    { y: 1998, r: 14, name: 'Italian Grand Prix', c: 'monza', d: '1998-09-13' }, { y: 1998, r: 13, name: 'Belgian Grand Prix', c: 'spa', d: '1998-08-30' },
    { y: 2023, r: 14, name: 'Italian Grand Prix', c: 'monza', d: '2023-09-03' }, { y: 1996, r: 15, name: 'Portuguese Grand Prix', c: 'estoril', d: '1996-09-22' },
    { y: 2025, r: 1, name: 'Italian Grand Prix', c: 'monza', d: '2025-09-07' },
  ],
  circuits: { monza: ['Autodromo Nazionale di Monza', 'Italy', 'Monza'], estoril: ['Autódromo do Estoril', 'Portugal', 'Estoril'] },
};
const tracks = () => catalogue({ history: HISTORY, years: YEARS, circuits: { 39: { name: 'Monza', country: 'Italy' }, 7: { name: 'Spa-Francorchamps', country: 'Belgium' } } });

test('compare: one list of tracks out of both sources', () => {
  const all = tracks();
  const monza = all.get('monza');
  assert.deepEqual([...new Set(monza.sessions.map((one) => one.year))], [2026, 2025, 2023, 1998]);
  assert.equal(monza.sessions[0].key, '33');
  assert.equal(monza.sessions.at(-1).key, 'h1998-14');
  assert.equal(monza.sessions.find((one) => one.year === 2023).key, null, 'its calendar has to be asked for');
  assert.equal(all.get('estoril').now, false);
  assert.equal(all.get('estoril').name, 'Estoril');
  assert.equal(shortName('Yas Marina Circuit'), 'Yas Marina');
  assert.equal(shortName('Circuit de Nevers Magny-Cours'), 'Magny-Cours');
  assert.equal(findSession(all, 'h1998-13').track, 'spa');
  assert.equal(findSession(all, null), null);
});

test('compare: the page opens with the newest race that has one a year earlier', () => {
  const { a, b } = defaultPair(tracks());
  assert.deepEqual([a.key, b.key], ['11', '33']);
});

test('compare: a step goes to the same session of the next year that has one', () => {
  const all = tracks();
  assert.equal(neighbour(all, findSession(all, '11'), -1).year, 2023);
  assert.equal(neighbour(all, findSession(all, '32'), -1).key, '10');
  assert.equal(neighbour(all, findSession(all, '31'), -1), null);
  assert.equal(neighbour(all, findSession(all, '33'), 1), null);
  assert.equal(sameKind(all.get('monza'), 1998, 'Q').key, 'h1998-14');
});

test('compare: the weekend has its sprint, and the session that made the grid', () => {
  const all = tracks();
  const own = findSession(all, '33');
  assert.equal(inWeekend(all, own, 'S').key, '31');
  assert.equal(gridSession(all, own).key, '32');
  assert.equal(gridSession(all, inWeekend(all, own, 'S')).key, '30');
  assert.equal(gridSession(all, findSession(all, '32')), null);
});

test('compare: another track keeps the years where it can', () => {
  const all = tracks();
  const pair = { a: findSession(all, '11'), b: findSession(all, '33') };
  const spa = pairOn(all, all.get('spa'), pair);
  assert.deepEqual([spa.a.key, spa.b.key], ['h1998-13', '20']);
  const madrid = pairOn(all, all.get('madring'), pair);
  assert.equal(madrid.a, madrid.b, 'one race only: its drivers are compared');
  assert.equal(moveTo(all.get('monza'), findSession(all, '20')).key, '11');
});

// ---- Words --------------------------------------------------------------------------------

test('compare: the sides are called by what sets them apart', () => {
  const monza = { key: '1', year: 2025, type: 'R', name: 'Italian Grand Prix', date: '2025-09-07', place: 'Monza' };
  const later = { ...monza, key: '2', year: 2026 };
  assert.deepEqual(sideWords('ro', monza, later), { names: { a: '2025', b: '2026' }, where: { a: 'în 2025', b: 'în 2026' } });
  const sprint = { ...monza, key: '3', type: 'S' };
  assert.equal(sideWords('ro', sprint, monza).where.a, 'în sprint');
  assert.equal(sideWords('ro', sprint, later).where.a, 'în sprintul din 2025');
  assert.equal(sideWords('en', sprint, later).where.b, 'in the race in 2026');
  const spa = { ...monza, key: '4', place: 'Spa', year: 2024 };
  assert.deepEqual(sideWords('ro', monza, spa).where, { a: 'la Monza în 2025', b: 'la Spa în 2024' });
  assert.equal(sideWords('ro', monza, { ...monza, key: '5', name: 'Tuscan Grand Prix' }).where.b, 'la Tuscan Grand Prix');
  assert.deepEqual(driverWords('ro', monza, monza, { a: 'VER', b: 'NOR' }), { a: 'VER', b: 'NOR' });
  assert.deepEqual(driverWords('ro', monza, later, { a: 'VER', b: 'VER' }), { a: 'VER ’25', b: 'VER ’26' });
});

test('compare: Romanian counts with "de" from twenty on', () => {
  const words = texts.counted.overtakes;
  assert.equal(plural('ro', 1, words), 'O depășire în plus {w}.');
  assert.equal(plural('ro', 19, words), '19 depășiri în plus {w}.');
  assert.equal(plural('ro', 22, words), '22 de depășiri în plus {w}.');
  assert.equal(plural('ro', 101, words), '101 depășiri în plus {w}.');
  assert.equal(plural('en', 22, words), '22 more overtakes {w}.');
});

test('compare: every text is there in both languages', () => {
  const walk = (node, path) => {
    if (typeof node === 'string' || Array.isArray(node)) return;
    if ('en' in node || 'ro' in node) {
      assert.ok(node.en !== undefined && node.ro !== undefined, path);
      assert.equal(Array.isArray(node.en), Array.isArray(node.ro), path);
      return;
    }
    for (const [key, value] of Object.entries(node)) walk(value, `${path}.${key}`);
  };
  walk(texts, 'texts');
});
