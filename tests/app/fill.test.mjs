import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fillRows } from '../../app/core/fill.js';
import { LAP, buildTiming } from '../../app/core/timing.js';
import { HOLES } from '../../tools/holes.mjs';

// The lights go out at noon in Greenwich, two in the afternoon at the track.
const START = Date.parse('2025-06-01T12:00:00.000Z');
const when = (s) => new Date(START + Math.round(s * 1000)).toISOString().replace('Z', '000+00:00');
const session = (over = {}) => ({
  session_key: 100, meeting_key: 9, year: 2025, session_name: 'Race', date_start: when(-180), gmt_offset: '02:00:00',
  circuit_key: 1, circuit_short_name: 'Testville', country_name: 'Nowhere', ...over,
});
const row = (num, n, at, t, over = {}) => ({
  session_key: 100, driver_number: num, lap_number: n, date_start: at === null ? null : when(at), lap_duration: t, is_pit_out_lap: false,
  duration_sector_1: null, duration_sector_2: null, duration_sector_3: null, st_speed: 300, segments_sector_3: [], ...over,
});
const clock = (t) => `${Math.floor(t / 60)}:${(t % 60).toFixed(3).padStart(6, '0')}`;
/** Tables of Jolpica out of { car number: [time of lap 1, of lap 2, ...] }. */
const jolpica = (cars, over = {}) => ({
  results: Object.keys(cars).map((num) => ({ number: num, Driver: { driverId: `d${num}` } })),
  laps: Object.values(cars)[0].map((_, i) => ({
    number: String(i + 1), Timings: Object.entries(cars).filter(([, own]) => own[i]).map(([num, own]) => ({ driverId: `d${num}`, position: '1', time: clock(own[i]) })),
  })),
  ...over,
});
const TIMES = { 1: [90, 80.1, 80.2, 80.3], 2: [91, 80.5, 80.6, 80.7] };
/** What OpenF1 has for the same laps; lap 1 is longer there. */
const complete = () => Object.entries(TIMES).flatMap(([num, own]) => {
  let at = 0;
  return own.map((t, i) => { const one = row(+num, i + 1, at, i ? t : t + 0.4); at += t; return one; });
});
const lapsOf = (rows, num) => rows.laps.filter((l) => l.session_key === 100 && l.driver_number === num).sort((a, b) => a.lap_number - b.lap_number);
const build = (rows) => buildTiming({
  session: session(), meeting: { meeting_key: 9, meeting_name: 'Test Grand Prix' }, round: 5,
  rows: {
    drivers: [1, 2].map((num) => ({ session_key: 100, driver_number: num, name_acronym: `D${num}`, team_name: 'Team' })),
    stints: [[1, 1, 2, 'MEDIUM'], [2, 3, 4, 'HARD']].map(([stint_number, lap_start, lap_end, compound]) => ({ session_key: 100, driver_number: 1, stint_number, lap_start, lap_end, compound, tyre_age_at_start: 0 })),
    session_result: [1, 2].map((num) => ({ session_key: 100, driver_number: num, position: num, number_of_laps: 4, duration: null, gap_to_leader: null })),
    ...rows,
  },
});
const car = (timing, num) => timing.drivers.find((d) => d.num === num);

test('where both sources have a lap, the first one stays, lap 1 with its few tenths too', () => {
  const laps = complete();
  assert.deepEqual(fillRows({ laps }, session(), jolpica(TIMES)).laps, laps);
  assert.equal(build({ laps }).filled, undefined);
});

test('a lap without a time gets it', () => {
  const laps = complete();
  laps[0].lap_duration = null;
  const filled = fillRows({ laps }, session(), { results: jolpica(TIMES).results, 'laps/1': jolpica(TIMES).laps.slice(0, 1) });
  assert.equal(lapsOf(filled, 1)[0].lap_duration, 90);
  assert.deepEqual(build(filled).filled, { laps: 0, times: 1, pits: 0 });
});

test('a lost lap comes back with its start, and everybody has a place again', () => {
  const laps = complete().filter((l) => l.lap_number !== 3 || l.driver_number !== 2);
  assert.equal(car(build({ laps }), 1).lap.pos[2], null);
  const t = build(fillRows({ laps }, session(), jolpica(TIMES)));
  const { lap } = car(t, 2);
  assert.deepEqual([lap.n, lap.t[2], lap.s1[2], lap.v[2], lap.pos[2]], [[1, 2, 3, 4], 80.6, null, null, 2]);
  assert.ok(Math.abs(lap.at[2] - 171.5) < 0.01);
  assert.equal(car(t, 1).lap.pos[2], 1);
  assert.deepEqual(t.filled, { laps: 1, times: 0, pits: 0 });
});

test('a row with the wrong number goes to its lap, also when it is off by half a second only', () => {
  // Laps 1 to 3 are lost and what is left of them calls itself lap 1, as in Miami 2025.
  const first = complete().filter((l) => l.lap_number === 4 || l.lap_number === 1)
    .map((l) => (l.lap_number === 1 ? { ...l, date_start: null, lap_duration: TIMES[l.driver_number][2], st_speed: 333 } : l));
  let filled = fillRows({ laps: first }, session(), jolpica(TIMES));
  assert.deepEqual(lapsOf(filled, 1).map((l) => [l.lap_number, l.lap_duration, l.st_speed]), [[1, 90, null], [2, 80.1, null], [3, 80.2, 333], [4, 80.3, 300]]);
  assert.equal(build(filled).t0, '2025-06-01T12:00:00Z');

  const second = complete().filter((l) => l.lap_number !== 3).map((l) => (l.lap_number === 2 ? { ...l, lap_duration: TIMES[l.driver_number][2] } : l));
  filled = fillRows({ laps: second }, session(), jolpica(TIMES));
  assert.deepEqual(lapsOf(filled, 2).map((l) => [l.lap_number, l.lap_duration, l.st_speed]), [[1, 91.4, 300], [2, 80.5, null], [3, 80.6, 300], [4, 80.7, 300]]);
});

test('two laps in one time are taken apart', () => {
  const laps = complete();
  laps[1].lap_duration = 160.3;
  laps[2].lap_duration = null;
  assert.deepEqual(lapsOf(fillRows({ laps }, session(), jolpica(TIMES)), 1).map((l) => l.lap_duration), [90.4, 80.1, 80.2, 80.3]);
});

test('a visit to the pits gets its time in the lane and its moment', () => {
  const laps = complete();
  laps[2].is_pit_out_lap = true;
  const pitstops = [{ driverId: 'd1', lap: '2', time: '14:02:45', duration: '22.345' }];
  const before = build({ laps });
  assert.deepEqual([before.has.includes('pits'), car(before, 1).pits[0].lane], [false, null]);
  const t = build(fillRows({ laps }, session(), jolpica(TIMES, { pitstops })));
  assert.deepEqual(car(t, 1).pits, [{ lap: 2, lane: 22.345, stop: null, at: 166, kind: 'tyres' }]);
  assert.ok(t.has.includes('pits') && !t.has.includes('stops'));
  assert.deepEqual(t.filled, { laps: 0, times: 0, pits: 1 });
});

test('a red flag stop is known by its moment', () => {
  const laps = complete();
  laps[2].is_pit_out_lap = true;
  const race_control = [[150, 'RED FLAG', 'RED'], [169, 'SESSION RESUMED', null]].map(([at, message, flag]) => ({ session_key: 100, date: when(at), message, flag, category: 'Flag', lap_number: 2 }));
  const pitstops = [{ driverId: 'd1', lap: '2', time: '14:02:45', duration: '22.345' }];
  assert.equal(car(build(fillRows({ laps, race_control }, session(), jolpica(TIMES, { pitstops }))), 1).pits[0].kind, 'red');
});

test('a wrong clock of a stop is put right, a good one stays as it is', () => {
  const laps = complete();
  laps[2].is_pit_out_lap = true;
  const pitstops = [{ driverId: 'd1', lap: '2', time: '14:02:45', duration: '22.3' }];
  const at = (out) => car(build(fillRows({ laps, pit: [{ session_key: 100, driver_number: 1, lap_number: 2, date: when(out), lane_duration: 22.3, stop_duration: 2.5 }] },
    session(), jolpica(TIMES, { pitstops }))), 1).pits[0];
  assert.deepEqual(at(189), { lap: 2, lane: 22.3, stop: 2.5, at: 166.7, kind: 'tyres' });
  assert.deepEqual(at(230), { lap: 2, lane: 22.3, stop: 2.5, at: 166, kind: 'tyres' });
});

test('a race may run past midnight, on either side of Greenwich', () => {
  const at = (date_start, gmt_offset, time) => fillRows({ laps: [] }, session({ date_start, gmt_offset }),
    jolpica(TIMES, { pitstops: [{ driverId: 'd1', lap: '2', time, duration: '20.0' }] })).lanes[0].date;
  assert.equal(at('2023-11-19T06:00:00+00:00', '-08:00:00', '22:30:00'), '2023-11-19T06:30:01.000Z');
  assert.equal(at('2023-11-19T06:00:00+00:00', '-08:00:00', '00:05:00'), '2023-11-19T08:05:01.000Z');
  assert.equal(at('2023-04-02T05:00:00+00:00', '10:00:00', '15:20:00'), '2023-04-02T05:20:01.000Z');
});

test('the rows that come in are left alone, and so are other sessions', () => {
  const other = row(1, 1, null, null, { session_key: 99 });
  const laps = [other, ...complete().filter((l) => l.lap_number !== 3)];
  laps[1].date_start = null;
  const before = structuredClone(laps);
  const filled = fillRows({ laps, weather: 'as it was' }, session(), jolpica(TIMES));
  assert.deepEqual(laps, before);
  assert.equal(filled.laps.find((l) => l.session_key === 99), other);
  assert.equal(filled.weather, 'as it was');
});

test('every race with known holes is filled in the files of this repository', () => {
  const read = (path) => JSON.parse(readFileSync(new URL(`../../data/${path}`, import.meta.url)));
  const { years } = read('calendar.json');
  for (const [race, tables] of Object.entries(HOLES)) {
    const [year, round] = race.split('/');
    const { key } = years[year].find((m) => m.round === +round).sessions.find((s) => s.type === 'R');
    const { filled, drivers } = read(`timing/${key}.json`);
    assert.ok(filled, race);
    if (tables.includes('laps')) assert.ok(filled.laps, race);
    if (tables.includes('pitstops')) for (const d of drivers) for (const p of d.pits) assert.ok(p.lane, `${race} ${d.code} lap ${p.lap}`);
    // Laps 1 to the last one, each with a time.
    for (const d of drivers) for (let n = 1; n <= d.done; n += 1) assert.ok(d.lap.t[d.lap.n.indexOf(n)], `${race} ${d.code} lap ${n}`);
  }
  const miami = read('timing/10033.json').drivers.find((d) => d.code === 'VER');
  assert.deepEqual([miami.lap.t[0], miami.lap.t[24], miami.lap.fl[0] & LAP.FIRST], [95.669, 92.523, LAP.FIRST]);
});
