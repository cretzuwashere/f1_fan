import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as telemetry from '../../app/core/telemetry.js';
import { NoTelemetry, describeLap, lapQueries, makeLapSource } from '../../app/core/laps.js';
import { LAP } from '../../app/core/timing.js';

const near = (actual, expected, tolerance = 1e-9) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} is not ${expected}`);

// Raw rows of two real laps and what the Python package makes of them. All other laps are
// compared by tools/compare-telemetry.mjs, which needs the big download.
const fixture = JSON.parse(fs.readFileSync(new URL('./fixtures/telemetry.json', import.meta.url), 'utf8'));
const rows = (lap) => ({
  car: lap.car.map(([date, rpm, speed, n_gear, throttle, brake]) => ({ date, rpm, speed, n_gear, throttle, brake })),
  location: lap.location.map(([date, x, y]) => ({ date, x, y })),
});
const make = (lap, options = {}, circuit = fixture.circuit) =>
  telemetry.buildLap(rows(lap), lap, circuit, { lines: fixture.sectorLines, ahead: 0, ...options });

test('telemetry: a lap is the same as from the Python package, in every field', () => {
  for (const lap of fixture.laps) {
    const { placing, ...made } = make(lap);
    assert.deepEqual(made, lap.expected);
    assert.equal(placing.ahead, 0);
  }
});

test('telemetry: the second lap has a clock that is 1.4 s off, and that is put right', () => {
  const [first, second] = fixture.laps.map((lap) => make(lap).placing);
  assert.ok(Math.abs(first.shift) < 0.35);
  assert.ok(second.shift > 1.3 && second.shift < 1.5, String(second.shift));
  for (const missed of [...first.sectors, ...second.sectors]) near(missed, 0, 10);
});

test('telemetry: rounding goes to the even neighbour, as in Python', () => {
  const cases = [[0.5, 0, 0], [1.5, 0, 2], [2.5, 0, 2], [-0.5, 0, 0], [-1.5, 0, -2], [0.125, 2, 0.12], [0.375, 2, 0.38],
    [2.675, 2, 2.67], [0.0625, 3, 0.062], [7, 2, 7], [1234.4999, 0, 1234]];
  for (const [value, digits, expected] of cases) assert.equal(telemetry.round(value, digits), expected, `${value}`);
});

test('telemetry: moments keep their microseconds', () => {
  const start = telemetry.micros('2026-03-07T06:18:37.954123+00:00');
  assert.equal(telemetry.micros('2026-03-07T06:18:37.954124+00:00') - start, 1);
  assert.equal(telemetry.micros('2026-03-07T06:18:38+00:00') - start, 45877);
  assert.equal(telemetry.micros('2026-03-07T06:18:37.954123'), start);
  assert.equal(telemetry.micros('2026-03-07T08:18:37.954123+02:00'), start);
  assert.throws(() => telemetry.micros('yesterday'));
});

test('telemetry: places only grow, from 0 to the end', () => {
  assert.deepEqual(telemetry.strictlyGrowing([-3, -2, 5, 5, 9.6, 10], 10), [0, 1, 5, 6, 9, 10]);
  assert.deepEqual(telemetry.strictlyGrowing([0, 9, 12, 14, 10], 10), [0, 7, 8, 9, 10]);
});

test('telemetry: a lap without enough rows is nothing', () => {
  const [lap] = fixture.laps;
  const raw = rows(lap);
  const build = (car, location) => telemetry.buildLap({ car, location }, lap, fixture.circuit, { ahead: 0 });
  assert.equal(build([], raw.location), null);
  assert.equal(build(raw.car, []), null);
  assert.equal(build(raw.car, raw.location.map((row) => ({ ...row, x: 0, y: 0 }))), null);
});

test('telemetry: sector lines that do not fit are left alone', () => {
  const [lap] = fixture.laps;
  const free = make(lap, { lines: null });
  assert.equal(free.placing.sectors, null);
  const wrong = make(lap, { lines: fixture.sectorLines.map((place) => place + 200) });
  assert.deepEqual(wrong.s, free.s);
});

/** The same track, with the first point `metres` further on. */
function movedCircuit(metres) {
  const { x, y, length } = fixture.circuit;
  const step = length / x.length;
  const places = x.map((_, i) => i * step);
  const at = (list, place) => telemetry.interpolate([...places, length], [...list, list[0]], ((place % length) + length) % length);
  return { length, x: places.map((place) => at(x, place + metres)), y: places.map((place) => at(y, place + metres)) };
}

test('telemetry: a map that reads 20 m too far is seen in the corners of many laps', () => {
  const corners = (offsets) => offsets.map((offset, i) => [500 * (i + 1) + offset, 90]);
  const base = [corners([0, 1, 2, 0, 1]), corners([1, 0, 0, 2, 0]), corners([2, 2, 1, 1, 2])];
  const moved = [corners([20, 24, 17, 22, 21]), corners([18, 23, 20, 19, 26]), corners([22, 20, 21, 25, 19])];
  near(telemetry.mapOffset(moved, base), 20, 1);
  assert.equal(telemetry.mapOffset(base, base), 0);
  assert.equal(telemetry.mapOffset([], base), 0);
  assert.equal(telemetry.mapOffset([corners([20, -24, 17, -22, 21])], base), 0);
  assert.equal(telemetry.mapOffset(moved.map((lap) => lap.slice(0, 2)), base.map((lap) => lap.slice(0, 2))), 0);
});

test('telemetry: a known offset of the map is taken out again', () => {
  const [lap] = fixture.laps;
  const moved = movedCircuit(-20);
  // Three slow corners are not enough to guess it from a single lap.
  const base = fixture.laps.map((one) => telemetry.cornersOf(one.expected, fixture.circuit.length));
  assert.equal(telemetry.buildLap(rows(lap), lap, moved, { base }).placing.ahead, 0);
  const told = telemetry.buildLap(rows(lap), lap, moved, { ahead: 20 });
  const plain = make(lap, { lines: null });
  told.s.forEach((s, i) => near(s, plain.s[i], 6));
});

test('telemetry: a map that is drawn beside its place is put back, and its zeros stay out', () => {
  const [lap] = fixture.laps;
  const raw = rows(lap);
  // Tenths of a metre, as the source has them.
  const location = raw.location.map((row, i) => (i % 40 === 7 ? { ...row, x: 0, y: 0 } : { ...row, x: row.x + 90, y: row.y - 300 }));
  const options = { ahead: 0, lines: fixture.sectorLines };
  const plain = telemetry.buildLap({ car: raw.car, location: raw.location.filter((row, i) => i % 40 !== 7) }, lap, fixture.circuit, options);
  const moved = telemetry.buildLap({ car: raw.car, location }, lap, fixture.circuit, { ...options, aside: [-9, 30] });
  assert.deepEqual(moved.s, plain.s);
});

// ---- the first lap of a race ----------------------------------------------------------------

const RADIUS = 700;
const circle = {
  length: Math.round(2 * Math.PI * RADIUS),
  x: Array.from({ length: 440 }, (_, i) => RADIUS * Math.sin((i / 440) * 2 * Math.PI)),
  y: Array.from({ length: 440 }, (_, i) => RADIUS * Math.cos((i / 440) * 2 * Math.PI)),
};
const START = telemetry.micros('2026-01-01T12:00:00Z');
const stamp = (t) => new Date((START + t * 1e6) / 1000).toISOString();

/** A car that stands for a second, then pulls away with 8 m/s² up to 80 m/s. */
function fromTheGrid(before) {
  const driven = (t) => {
    const moving = Math.max(0, t - 1);
    return moving < 10 ? 4 * moving ** 2 : 400 + 80 * (moving - 10);
  };
  const speed = (t) => Math.min(80, 8 * Math.max(0, t - 1)) * 3.6;
  const time = 11 + (circle.length + before - 400) / 80;
  const car = [];
  const location = [];
  for (let t = -1.5; t < time + 1.5; t += 0.25) {
    car.push({ date: stamp(t), rpm: 9000 + Math.round(t * 40), speed: Math.round(speed(t)), n_gear: 4, throttle: 100, brake: 0 });
    const angle = ((driven(t + 0.07) - before) / circle.length) * 2 * Math.PI;
    location.push({ date: stamp(t + 0.07), x: Math.round(RADIUS * Math.sin(angle) * 10), y: Math.round(RADIUS * Math.cos(angle) * 10) });
  }
  return { raw: { car, location }, lap: { start: START, time, sectors: [null, null, null] }, driven };
}

test('telemetry: a car on the grid starts from its place, before or after the finish line', () => {
  for (const before of [10, 180, -90]) {
    const { raw, lap, driven } = fromTheGrid(before);
    const made = telemetry.buildLap(raw, lap, circle, { standing: true });
    near(made.s[0], (Math.max(0, -before) / circle.length) * 10000, 6);
    assert.equal(made.s.at(-1), 10000);
    made.t.forEach((t, i) => {
      const place = driven(t / 100) - before;
      if (place > 30) near((made.s[i] / 10000) * circle.length, place, 4);
    });
  }
});

// ---- fetching a lap -------------------------------------------------------------------------

const [real] = fixture.laps;
const official = { ...real.expected, driver: 6, lap: 3, code: 'HAD', time: 65 };
function world({ year = 2026, rowsOf = rows(real) } = {}) {
  const timing = {
    key: '500', year, type: 'FP1', circuit: 19, t0: '2026-06-28T13:00:00.250Z',
    drivers: [{
      num: 4, code: 'NOR', name: 'Lando Norris', team: 'McLaren', color: '#F47600', pos: 2,
      stints: [{ compound: 'HARD', from: 1, to: 20, age: 3 }],
      lap: { n: [1, 2], t: [real.time, null], s1: [real.sectors[0], 1], s2: [real.sectors[1], 1], s3: [real.sectors[2], 1],
        at: [0, 70], fl: [LAP.YELLOW | LAP.IN, 0] },
    }],
  };
  // The fixture's rows, moved to the start of this lap.
  const move = telemetry.micros(timing.t0) - telemetry.micros(real.start);
  const shifted = (list) => list.map((row) => {
    const at = telemetry.micros(row.date) + move;
    return { ...row, date: `${new Date(Math.floor(at / 1000)).toISOString().slice(0, 19)}.${String(at % 1e6).padStart(6, '0')}` };
  });
  const asked = [];
  const kept = new Map();
  return {
    asked, kept, timing,
    client: { async get(query, { onProgress, signal } = {}) {
      asked.push(query);
      onProgress?.({ done: 0, total: 1, wait: 7 });
      signal?.throwIfAborted();
      onProgress?.({ done: 1, total: 1, wait: 0 });
      return shifted(query.startsWith('car') ? rowsOf.car : rowsOf.location);
    } },
    store: { get: async (kind, id) => kept.get(`${kind} ${id}`) ?? null, set: async (kind, id, value) => kept.set(`${kind} ${id}`, value) },
    data: {
      index: async () => ({ sessions: [{ id: '2026-19-Q', year: 2026, circuit: 19, date: '2026-06-27', openf1: 499 }] }),
      session: async () => ({ sectorLines: fixture.sectorLines, laps: [official, { ...real.expected, driver: 1, lap: 9 }] }),
      circuit: async () => fixture.circuit,
      timing: async () => timing,
    },
  };
}

test('laps: the official lap comes from its file, without a question', async () => {
  const here = world();
  assert.equal(await makeLapSource(here).lap('499', 6, 3), official);
  assert.deepEqual(here.asked, []);
});

test('laps: any other lap takes two questions, once', async () => {
  const here = world();
  const events = [];
  const source = makeLapSource(here);
  const lap = await source.lap('500', 4, 1, { onProgress: (event) => events.push(event) });
  assert.deepEqual(lap.s, real.expected.s);
  assert.deepEqual(lap.key, real.expected.key);
  assert.equal(lap.compound, 'HARD');
  assert.equal(lap.tyreAge, 3);
  assert.equal(lap.yellow, true);
  assert.equal(lap.lap, 1);
  assert.equal(here.asked.length, 2);
  assert.match(here.asked[0], /^car_data\?session_key=500&driver_number=4&date>=2026-06-28T12:59:58\.750&date<=/);
  assert.match(here.asked[1], /^location\?/);
  assert.deepEqual(events.at(-1), { done: 2, total: 2, wait: 0 });
  assert.equal(events[0].wait, 7);
  assert.deepEqual(await source.lap('500', 4, 1), lap);
  assert.equal(here.asked.length, 2);
});

test('laps: the sector lines of another year are not used', async () => {
  const here = world({ year: 2024 });
  const lap = await makeLapSource(here).lap('500', 4, 1);
  assert.equal(lap.placing.sectors, null);
  assert.deepEqual(lap.s, make(real, { lines: null }).s);
});

test('laps: a saved lap is made again once its year has a qualifying', async () => {
  const here = world({ year: 2024 });
  const source = makeLapSource(here);
  await source.lap('500', 4, 1);
  await source.lap('500', 4, 1);
  assert.equal(here.asked.length, 2);
  const { sessions } = await here.data.index();
  here.data.index = async () => ({ sessions: [...sessions, { id: '2024-19-Q', year: 2024, circuit: 19, date: '2024-06-29', openf1: 400 }] });
  assert.deepEqual((await source.lap('500', 4, 1)).s, real.expected.s);
  assert.equal(here.asked.length, 4);
});

test('laps: the shift of the map comes from the file of the same year', async () => {
  const beside = rows(real);
  beside.location = beside.location.map((row) => ({ ...row, x: row.x + 90, y: row.y - 300 }));
  const here = world({ rowsOf: beside });
  const session = await here.data.session();
  here.data.session = async () => ({ ...session, mapShift: [-9, 30] });
  assert.deepEqual((await makeLapSource(here).lap('500', 4, 1)).s, real.expected.s);
});

test('laps: Suzuka 2023 is put back in its place before the site has that year', async () => {
  const beside = rows(real);
  beside.location = beside.location.map((row) => ({ ...row, x: row.x + 90, y: row.y - 300 }));
  const here = world({ year: 2023, rowsOf: beside });
  here.timing.circuit = 46;
  here.data.index = async () => ({ sessions: [{ id: '2026-46-Q', year: 2026, circuit: 46, date: '2026-03-28', openf1: 11249 }] });
  assert.deepEqual((await makeLapSource(here).lap('500', 4, 1)).s, make(real, { lines: null }).s);
});

test('laps: no time, no rows and a stopped question are told apart', async () => {
  await assert.rejects(makeLapSource(world()).lap('500', 4, 2), NoTelemetry);
  await assert.rejects(makeLapSource(world()).lap('500', 99, 1), NoTelemetry);
  const empty = world({ rowsOf: { car: [], location: [] } });
  await assert.rejects(makeLapSource(empty).lap('500', 4, 1), NoTelemetry);
  assert.equal(empty.kept.size, 0);
  const stopped = AbortSignal.abort();
  await assert.rejects(makeLapSource(world()).lap('500', 4, 1, { signal: stopped }), { name: 'AbortError' });
});

test('laps: a lap that cannot be saved is still a lap', async () => {
  const here = world();
  here.store = { get: async () => { throw new Error('closed'); }, set: async () => { throw new Error('full'); } };
  assert.equal((await makeLapSource(here).lap('500', 4, 1)).code, 'NOR');
});

test('laps: the part of qualifying is found from the time', () => {
  const { timing } = world();
  Object.assign(timing, { type: 'Q' });
  Object.assign(timing.drivers[0], { q: [70.1, real.time, null] });
  assert.equal(describeLap(timing, 4, 1).about.phase, 'Q2');
  assert.equal(describeLap(timing, 4, 2), null);
});

test('laps: the questions reach a little over both ends of the lap', () => {
  const { car } = lapQueries('9839', 1, telemetry.micros('2025-12-07T13:03:27.584Z'), 91.994);
  assert.equal(car, 'car_data?session_key=9839&driver_number=1&date>=2025-12-07T13:03:26.084&date<=2025-12-07T13:05:01.078');
});
