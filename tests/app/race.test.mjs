import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

import { cleanLaps, eventsOn, gapLine, isRace, leaders, makeRace, passes, pitStops, quantile, racePace, standings, stateAt, stopsUntil, summary, trend, tyreLoss, undercuts } from '../../app/modules/race/model.js';
import { endOfLap, isQualifying, longRuns, orderAt, phases, records, timedLaps } from '../../app/modules/race/running.js';
import { isMain, sayCause, sayMessage } from '../../app/modules/race/messages.js';
import texts from '../../app/modules/race/texts.js';

const folder = new URL('../../data/timing/', import.meta.url);
const read = (key) => JSON.parse(readFileSync(new URL(`${key}.json`, folder), 'utf8'));
const abuDhabi = makeRace(read(9839)); // dry, no safety car
const silverstone = makeRace(read(9947)); // rain, two safety cars
const saoPaulo = makeRace(read(9636)); // rain, red flag, won from 17th
const monza = makeRace(read(9912)); // dry, a slow stop turned the order around
const code = (race, i) => race.drivers[i].code;
const reigns = (race) => leaders(race).map(({ i, from, to }) => [code(race, i), from, to]);

test('race: who led, and when', () => {
  assert.deepEqual(reigns(abuDhabi), [['VER', 1, 23], ['PIA', 24, 40], ['VER', 41, 58]]);
  assert.deepEqual(reigns(silverstone), [['VER', 1, 7], ['PIA', 8, 43], ['NOR', 44, 52]]);
  assert.deepEqual(reigns(saoPaulo), [['RUS', 1, 28], ['OCO', 29, 42], ['VER', 43, 69]]);
});

test('race: the headline of three races', () => {
  const pick = (race) => { const { margin, grid, sc, vsc, red } = summary(race); return [margin, grid, sc, vsc, red]; };
  assert.deepEqual(pick(abuDhabi), [12.594, 1, 0, 0, 0]);
  assert.deepEqual(pick(silverstone), [6.812, 3, 2, 2, 0]);
  assert.deepEqual(pick(saoPaulo), [19.477, 17, 2, 1, 1]);
});

test('race: order, gap, tyres and stops at a lap', () => {
  const top = stateAt(abuDhabi, 30).rows.slice(0, 3);
  assert.deepEqual(top.map((row) => [code(abuDhabi, row.i), row.gap, row.tyre.compound, row.tyre.age, row.stops]), [['PIA', 0, 'HARD', 30, 0], ['VER', 13.47, 'HARD', 7, 1], ['NOR', 18.24, 'HARD', 14, 1]]);
  // A set that was used before the race is older than the lap.
  assert.equal(stateAt(saoPaulo, 30).rows[0].tyre.age, 32);
});

test('race: at the last lap the order is the official one, in every race on the disk', () => {
  let seen = 0;
  for (const name of readdirSync(folder)) {
    if (!name.endsWith('.json')) continue;
    const timing = read(name.slice(0, -5));
    if (!isRace(timing) || !timing.has.includes('laps')) continue;
    const race = makeRace(timing);
    const { rows } = stateAt(race, race.laps);
    assert.equal(rows.length, race.drivers.length, name);
    const places = rows.map((row) => race.drivers[row.i].pos).filter((place) => place !== null);
    assert.deepEqual(places, [...places].sort((a, b) => a - b), name);
    seen += 1;
  }
  assert.ok(seen > 40);
});

test('race: lap 0 is the grid, and nobody gave up yet', () => {
  const { rows } = stateAt(abuDhabi, 0);
  assert.deepEqual(rows.slice(0, 3).map((row) => code(abuDhabi, row.i)), ['VER', 'NOR', 'PIA']);
  assert.ok(rows.every((row) => row.state === 'running'));
});

test('race: gaps to a chosen driver', () => {
  const [ver, pia] = ['VER', 'PIA'].map((name) => abuDhabi.drivers.findIndex((driver) => driver.code === name));
  assert.equal(gapLine(abuDhabi, ver, null)[30], 13.47);
  assert.ok(Math.abs(gapLine(abuDhabi, pia, ver)[30] + 13.47) < 1e-9);
});

test('race: places around a stop', () => {
  const [first] = pitStops(abuDhabi);
  assert.deepEqual([first.lap, first.stop, first.before, first.after, first.from.compound, first.to.compound], [23, 2.3, 1, 2, 'MEDIUM', 'HARD']);
  const nor = pitStops(monza).find((stop) => code(monza, stop.i) === 'NOR');
  assert.deepEqual([nor.lap, nor.stop], [46, 5.9]);
});

test('race: an undercut turns the order around; none is claimed when the rain mixes the stops', () => {
  const cut = undercuts(monza).find((one) => code(monza, one.by) === 'PIA');
  assert.deepEqual([cut.kind, code(monza, cut.on), cut.first, cut.second], ['undercut', 'NOR', 45, 46]);
  assert.ok(cut.slow > 3.5 && cut.slow < 4.3);
  assert.deepEqual(undercuts(silverstone), []);
  assert.deepEqual(undercuts(saoPaulo), []);
});

test('race: pace counts clean laps only', () => {
  const pace = racePace(abuDhabi);
  assert.deepEqual(pace.slice(0, 2).map((row) => code(abuDhabi, row.i)), ['NOR', 'VER']);
  for (const row of pace) assert.ok(row.from <= row.low && row.low <= row.middle && row.middle <= row.high && row.high <= row.to);
  const ver = abuDhabi.drivers.findIndex((driver) => driver.code === 'VER');
  const laps = cleanLaps(abuDhabi, ver).map((lap) => lap.n);
  for (const n of [1, 23, 24]) assert.ok(!laps.includes(n), `lap ${n}`);
});

test('race: the soft tyre loses more than the hard one; nothing is said in the rain', () => {
  const loss = Object.fromEntries(tyreLoss(abuDhabi).map((one) => [one.compound, one.loss]));
  assert.ok(loss.HARD > 0.03 && loss.HARD < 0.07);
  assert.ok(loss.MEDIUM > loss.HARD);
  assert.equal(tyreLoss(silverstone), null);
  assert.equal(tyreLoss(saoPaulo), null);
});

test('race: passes on the road add up', () => {
  const all = passes(abuDhabi);
  const sum = (list) => [...list.values()].reduce((a, b) => a + b, 0);
  assert.equal(all.list.length, 60);
  assert.equal(sum(all.made), 60);
  assert.equal(sum(all.lost), 60);
});

test('race: the last lap tells who won', () => {
  assert.equal(eventsOn(abuDhabi, 58)[0].kind, 'finish');
  assert.ok(eventsOn(abuDhabi, 24).some((one) => one.kind === 'leader'));
});

test('race: the championship of 2025 was decided by two points', () => {
  const rows = standings(abuDhabi.drivers);
  assert.deepEqual(rows.slice(0, 3).map((row) => row.points), [423, 421, 410]);
  assert.deepEqual(rows.slice(0, 3).map((row) => row.won), [15, 25, 18]);
});

test('race: middle, spread and trend', () => {
  assert.equal(quantile([1, 2, 3, 4], 0.5), 2.5);
  assert.equal(quantile([], 0.5), null);
  const line = [1, 2, 3, 4, 5, 6, 7].map((n) => [n, n === 6 ? 99 : 90 + n * 0.1]);
  assert.ok(Math.abs(trend(line) - 0.1) < 0.02, 'one slow lap does not turn it');
});

test('qualifying: three parts, the order at the end, the best times that fell', () => {
  const timing = read(9835);
  assert.ok(isQualifying(timing));
  const parts = phases(timing);
  assert.equal(parts.length, 3);
  const laps = timedLaps(timing, parts);
  const end = Math.max(...laps.map((lap) => lap.end ?? lap.at ?? 0)) + 1;
  const { rows, part } = orderAt(timing, end, { parts, laps });
  assert.equal(part, 2);
  assert.deepEqual(rows.map((row) => timing.drivers[row.i].pos), timing.drivers.map((driver) => driver.pos).sort((a, b) => a - b));
  assert.equal(rows[0].time, 82.207);
  assert.ok(records(laps).length > 5);
  assert.equal(typeof endOfLap, 'function');
});

test('qualifying: three parts in every one with laps, also when a red flag ended a part for good', () => {
  for (const name of readdirSync(folder)) {
    if (!name.endsWith('.json')) continue;
    const timing = read(name.slice(0, -5));
    if (isQualifying(timing) && timing.has.includes('laps')) assert.equal(phases(timing).length, 3, name);
  }
  assert.equal(phases(read(9074))[2].to, 3528.8);
});

test('practice: a long run is at least five steady laps', () => {
  const runs = longRuns(read(9833));
  assert.ok(runs.length > 10);
  const had = runs.find((run) => read(9833).drivers[run.i].code === 'HAD');
  assert.equal(had.compound, 'SOFT');
  assert.ok(Math.abs(had.middle - 87.909) < 0.001);
});

test('messages: said shortly in both languages, the rest left as it came', () => {
  assert.equal(sayMessage('FIA STEWARDS: 5 SECOND TIME PENALTY FOR CAR 22 (TSU) - MORE THAN ONE CHANGE OF DIRECTION', 'ro'), 'Penalizare de 5 s pentru TSU: a schimbat linia de mai multe ori');
  assert.equal(sayMessage('PIT EXIT CLOSED', 'ro'), 'Ieșirea de la boxe e închisă');
  assert.equal(sayMessage('SOMETHING NEVER HEARD BEFORE', 'en'), null);
  assert.equal(isMain({ kind: 'penalty', text: '' }), true);
});

test('messages: why a car stopped, in Romanian when the word is known', () => {
  assert.equal(sayCause('Gearbox', 'ro'), 'cutie de viteze');
  assert.equal(sayCause('Something odd', 'ro'), 'Something odd');
  assert.equal(sayCause(null, 'en'), null);
});

test('race: before 2023 a stop is known by its time in the pit lane; minutes there are a red flag', () => {
  const driver = { code: 'AAA', num: 1, grid: 1, pos: 1, done: 3, status: 'finished', stints: [], pits: [{ lap: 1, lane: 21.1, stop: null }, { lap: 2, lane: 1200, stop: null }] };
  assert.equal(stopsUntil(driver, 3), 1);
});

test('texts: everything in both languages, with the same figures in them', () => {
  const marks = (text) => [...text.matchAll(/\{\w+\}/g)].map(String).sort().join();
  const walk = (node, path) => {
    if (typeof node.en === 'string') {
      assert.ok(node.ro, path);
      assert.equal(marks(node.en), marks(node.ro), path);
      assert.ok(!/[şţŞŢ]/.test(node.ro), `${path}: cedilla`);
    } else for (const [key, value] of Object.entries(node)) walk(value, `${path}.${key}`);
  };
  walk(texts, 'texts');
});
