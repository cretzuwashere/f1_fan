import test from 'node:test';
import assert from 'node:assert/strict';

import {
  buildHistoric, circuitOf, makeJolpica, meetingsFromHistory, parseRaceKey, questions, seconds, toMeetings, trackId,
} from '../../app/core/jolpica.js';

const driver = (driverId, givenName, familyName, code) => ({ driverId, givenName, familyName, ...(code && { code }) });
const result = (number, positionText, who, team, grid, laps, status, more = {}) => ({
  number: String(number), positionText, points: '0', Driver: who, Constructor: { constructorId: team, name: team }, grid: String(grid),
  laps: String(laps), status, ...more,
});
const RACE = {
  season: '2011', round: '4', raceName: 'Test Grand Prix', date: '2011-05-08', time: '12:00:00Z',
  Circuit: { circuitId: 'monza', circuitName: 'Autodromo Nazionale di Monza', Location: { locality: 'Monza', country: 'Italy' } },
};
const HILL = driver('hill', 'Damon', 'Hill', 'HIL');
const OTHER = driver('phill', 'Phil', 'Hill');
const FANGIO = driver('fangio', 'Juan', 'Fangio');
const RESULTS = [
  result(5, '1', HILL, 'williams', 2, 3, 'Finished', { points: '25', Time: { millis: '270500', time: '4:30.500' }, FastestLap: { lap: '3', Time: { time: '1:29.000' } } }),
  result(1, '2', OTHER, 'ferrari', 1, 3, 'Finished', { Time: { millis: '271000', time: '+0.500' } }),
  result(8, '3', driver('slow', 'Ann', 'Slow'), 'unknown', 0, 2, '+1 Lap'),
  result(9, 'R', FANGIO, 'brabham-alfa_romeo', 3, 1, 'Oil leak'),
  result(10, 'W', driver('away', 'Bo', 'Away'), 'brm', 5, 0, 'Withdrew'),
  result(11, 'D', driver('light', 'Cy', 'Light'), 'brm', 6, 3, 'Underweight'),
  result(12, 'F', driver('late', 'Di', 'Late'), 'brm', 0, 0, 'Did not qualify'),
];
const row = (driverId, position, time) => ({ driverId, position: String(position), time });
// The page of the source ends in the middle of lap 2.
const LAPS = [
  { number: '1', Timings: [row('hill', 1, '1:31.500'), row('phill', 2, '1:31.700'), row('slow', 3, '1:40.000'), row('fangio', 4, '1:45.000')] },
  { number: '2', Timings: [row('phill', 1, '1:29.300')] },
  { number: '2', Timings: [row('hill', 2, '1:30.000'), row('slow', 3, '2:10.000')] },
  { number: '3', Timings: [row('hill', 1, '1:29.000'), row('phill', 2, '1:30.000')] },
];
const PITS = [{ driverId: 'hill', lap: '1', stop: '1', time: '14:05:23', duration: '24.599' }, { driverId: 'slow', lap: '2', stop: '1', time: '14:07:00', duration: '18:15.021' }];
const QUALIFYING = [{ Driver: HILL, Q1: '1:26.800', Q2: '1:25.6' }, { Driver: OTHER, Q1: '1:27' }];

const race = () => buildHistoric({ race: { ...RACE, Results: RESULTS }, qualifying: QUALIFYING, laps: LAPS, pits: PITS });
const of = (timing, code) => timing.drivers.find((one) => one.code === code);

test('seconds: every way the source writes a time', () => {
  assert.deepEqual(['1:32:50.400', '1:26.8', '24.599', '18:15.021', '', undefined, '+1 Lap'].map(seconds), [5570.4, 86.8, 24.599, 1095.021, null, null, null]);
});

test('old race: header, and only what is really there', () => {
  const timing = race();
  assert.deepEqual([timing.key, timing.type, timing.year, timing.round, timing.circuit, timing.laps, timing.start], ['h2011-4', 'R', 2011, 4, 39, 3, '2011-05-08T12:00:00Z']);
  assert.deepEqual(timing.has, ['laps', 'positions', 'pits', 'grid', 'quali']);
  assert.equal(timing.t0, null);
  assert.deepEqual(timing.flags, []);
});

test('old race: places, gaps and the reason for stopping', () => {
  const { drivers } = race();
  assert.deepEqual(drivers.map(({ code, pos, status, gap, reason, grid }) => [code, pos, status, gap, reason, grid]), [
    ['HIL', 1, 'finished', 0, null, 2],
    ['PHI', 2, 'finished', 0.5, null, 1],
    ['SLO', 3, 'finished', '+1 LAP', null, 0],
    ['LIG', null, 'dsq', null, 'Underweight', 6],
    ['FAN', null, 'dnf', null, 'Oil leak', 3],
    ['AWA', null, 'dns', null, 'Withdrew', null],
    ['LAT', null, 'dns', null, 'Did not qualify', null],
  ]);
  assert.equal(drivers[0].time, 270.5);
  assert.deepEqual(drivers[0].q, [86.8, 85.6, null]);
  assert.equal(drivers[4].color, '#3C9A6B', 'a Brabham with another engine is still a Brabham');
});

test('old race: laps cut by a page are whole again, starts and gaps add up', () => {
  const timing = race();
  const { lap, best, pits } = of(timing, 'HIL');
  assert.deepEqual(lap.n, [1, 2, 3]);
  assert.deepEqual(lap.t, [91.5, 90, 89]);
  assert.deepEqual(lap.at, [0, 91.5, 181.5]);
  assert.deepEqual(lap.pos, [1, 2, 1]);
  assert.deepEqual(lap.gap, [0, 0.5, 0]);
  assert.deepEqual(lap.fl, [128 + 2, 1, 0], 'first lap and into the pits, out of the pits, clean');
  assert.deepEqual(lap.v, [null, null, null]);
  assert.deepEqual(best, { lap: 3, time: 89 });
  assert.deepEqual(pits, [{ lap: 1, lane: 24.599, stop: null, at: null }]);
  assert.deepEqual(of(timing, 'PHI').best, { lap: 2, time: 89.3 }, 'without a listed fastest lap it is the quickest one');
});

test('old race: a hole in the laps does not make up times', () => {
  const laps = [LAPS[0], LAPS[3]];
  const { lap } = buildHistoric({ race: { ...RACE, Results: RESULTS }, laps }).drivers[0];
  assert.deepEqual([lap.n, lap.at, lap.gap], [[1, 3], [0, null], [0, null]]);
});

test('old race: before 1996 there are results and nothing else', () => {
  const timing = buildHistoric({ race: { ...RACE, season: '1950', round: '1', time: undefined, Results: RESULTS } });
  assert.deepEqual(timing.has, ['grid']);
  assert.equal(timing.start, '2011-05-08', 'a day without an hour stays a day');
  assert.ok(timing.drivers.every((one) => one.lap.n.length === 0 && !('q' in one)));
});

test('tracks: one identity in both sources', () => {
  assert.equal(circuitOf('monza'), 39);
  assert.equal(circuitOf('watkins_glen'), 'watkins_glen');
  assert.equal(trackId(39), 'monza');
  assert.equal(trackId('39'), 'monza');
  assert.equal(trackId('watkins_glen'), 'watkins_glen');
});

test('calendar: the same from the source and from the history of the site', () => {
  const [meeting] = toMeetings([RACE]);
  const history = { races: [{ y: 2011, r: 4, name: 'Test Grand Prix', c: 'monza', d: '2011-05-08' }], circuits: { monza: ['Autodromo Nazionale di Monza', 'Italy', 'Monza'] } };
  const [known] = meetingsFromHistory(history, 2011);
  assert.equal(meeting.sessions[0].start, '2011-05-08T12:00:00Z');
  meeting.sessions[0].start = '2011-05-08';
  assert.deepEqual(known, meeting);
  assert.deepEqual(parseRaceKey('h2011-4'), { year: 2011, round: 4 });
  assert.equal(parseRaceKey('9839'), null);
});

test('client: pages of a hundred, one after the other, with honest progress', async () => {
  let time = 1e12;
  const asked = [];
  const answers = {
    results: { RaceTable: { Races: [{ ...RACE, Results: RESULTS }] } },
    qualifying: { RaceTable: { Races: [{ ...RACE, QualifyingResults: QUALIFYING }] } },
    pitstops: { RaceTable: { Races: [{ ...RACE, PitStops: PITS }] } },
  };
  const jolpica = makeJolpica({
    now: () => time, sleep: async (ms) => { time += ms; }, storage: null, locks: null,
    fetch: async (url) => {
      const [, table, offset] = /\/(\w+)\.json\?limit=100&offset=(\d+)/.exec(url);
      asked.push({ table, offset: Number(offset), at: time });
      const data = table === 'laps' ? { total: '250', RaceTable: { Races: [{ ...RACE, Laps: [LAPS[asked.length - 3]] }] } } : { total: '7', ...answers[table] };
      return new Response(JSON.stringify({ MRData: data }));
    },
  });
  const steps = [];
  const timing = await jolpica.race(2011, 4, { onProgress: (step) => steps.push(step) });
  assert.deepEqual(asked.map((one) => `${one.table} ${one.offset}`), ['results 0', 'qualifying 0', 'laps 0', 'laps 100', 'laps 200', 'pitstops 0']);
  for (let i = 4; i < asked.length; i += 1) assert.ok(asked[i].at - asked[i - 4].at >= 1000, 'four a second at most');
  assert.deepEqual(timing.drivers[0].lap.n, [1, 2]);
  assert.ok(steps.every((step, i) => i === 0 || step.done >= steps[i - 1].done) && steps.every((step) => step.done <= step.total));
  assert.equal(questions(2011), 14);
  assert.equal(questions(1976), 1);
});
