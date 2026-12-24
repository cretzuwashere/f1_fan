import test from 'node:test';
import assert from 'node:assert/strict';

import { makeData, NotLoaded } from '../../app/core/data.js';
import { makeJobs } from '../../app/core/jobs.js';
import { tablesOf, toCalendar } from '../../app/core/loader.js';
import { buildTiming } from '../../app/core/timing.js';
import { makeOpenF1 } from '../../app/core/openf1.js';
import { SourceError } from '../../app/core/polite.js';
import { makeStore } from '../../app/core/store.js';

/** A clock that only moves when somebody sleeps. */
function fakeClock(start = 1e12) {
  let time = start;
  return {
    now: () => time,
    pass: (ms) => { time += ms; },
    async sleep(ms, signal) {
      await null;
      if (signal?.aborted) throw signal.reason;
      time += ms;
    },
  };
}

function fakeStorage() {
  const kept = new Map();
  return { getItem: (key) => kept.get(key) ?? null, setItem: (key, value) => kept.set(key, value), removeItem: (key) => kept.delete(key) };
}

const json = (value, status = 200, headers = {}) => new Response(JSON.stringify(value), { status, headers });

function client(answer, clock = fakeClock(), more = {}) {
  const asked = [];
  const openf1 = makeOpenF1({
    now: clock.now, sleep: clock.sleep, storage: null, locks: null, ...more,
    fetch: async (url) => { asked.push({ url: String(url), at: clock.now() }); return answer(String(url), asked.length); },
  });
  return { openf1, asked, clock };
}

const mostWithin = (times, ms) => Math.max(...times.map((from) => times.filter((time) => time >= from && time < from + ms).length));

// ---- Pace -------------------------------------------------------------------------------------

test('pace: never above 3 questions a second or 28 a minute, whoever asks', async () => {
  const { openf1, asked } = client(() => json([1]));
  await Promise.all(Array.from({ length: 70 }, (_, i) => openf1.get(`laps?session_key=${i}`)));
  const times = asked.map((one) => one.at);
  assert.equal(times.length, 70);
  assert.ok(mostWithin(times, 1000) <= 3);
  assert.equal(mostWithin(times, 60000), 28);
  assert.deepEqual(asked.map((one) => Number(one.url.split('=')[1])), Array.from({ length: 70 }, (_, i) => i), 'first come, first served');
});

test('pace: two open tabs share the limit', async () => {
  const clock = fakeClock();
  const storage = fakeStorage();
  const tabs = [client(() => json([]), clock, { storage }), client(() => json([]), clock, { storage })];
  for (let i = 0; i < 40; i += 1) await tabs[i % 2].openf1.get(`laps?session_key=${i}`);
  assert.ok(mostWithin(tabs.flatMap((tab) => tab.asked.map((one) => one.at)), 60000) <= 28);
});

test('pace: a computer clock that was set back does not block anything', async () => {
  const storage = fakeStorage();
  storage.setItem('f1fan.pace.openf1', JSON.stringify({ sent: Array(28).fill(2e12), until: 2e12 }));
  const clock = fakeClock(1e12);
  const { openf1 } = client(() => json([1]), clock, { storage });
  await openf1.get('laps');
  assert.equal(clock.now(), 1e12);
});

test('estimate: a season takes as long as the free limit makes it take', () => {
  const { openf1 } = client(() => json([]));
  assert.ok(openf1.estimate(10) < 5000);
  assert.ok(Math.abs(openf1.estimate(280) / 60000 - 9) < 0.3);
});

// ---- Refusals ---------------------------------------------------------------------------------

test('answers: 404 means there is nothing', async () => {
  const { openf1 } = client(() => json({ detail: 'No results found.' }, 404));
  assert.deepEqual(await openf1.get('overtakes?session_key=1'), []);
});

test('answers: 429 and 5xx wait and try again, and the wait is told', async () => {
  const waits = [];
  const { openf1, asked } = client((url, n) => (n === 1 ? json({}, 429) : n === 2 ? json({}, 502) : json([7])));
  assert.deepEqual(await openf1.get('laps', { onProgress: ({ wait }) => waits.push(wait) }), [7]);
  assert.equal(asked.length, 3);
  assert.ok(asked[1].at - asked[0].at >= 5000 && asked[2].at - asked[1].at >= 15000);
  assert.ok(waits.includes(5) && waits.includes(15));
});

test('answers: after a refusal the other callers wait too', async () => {
  const { openf1, asked } = client((url, n) => (n === 1 ? json({}, 429) : json([n])));
  await Promise.all([openf1.get('a'), openf1.get('b')]);
  assert.ok(asked[1].at - asked[0].at >= 5000);
});

test('answers: it gives up in the end, and at once when the question is wrong', async () => {
  const down = client(() => { throw new TypeError('no network'); });
  await assert.rejects(down.openf1.get('laps'), SourceError);
  assert.equal(down.asked.length, 6);
  const wrong = client(() => json({}, 422));
  await assert.rejects(wrong.openf1.get('laps'), (error) => error.status === 422);
  assert.equal(wrong.asked.length, 1);
});

test('stop: waiting ends at once and the next caller is not held up', async () => {
  const clock = fakeClock();
  const control = new AbortController();
  let sleeping = null;
  const slow = { ...clock, sleep: (ms, signal) => new Promise((resolve, reject) => {
    sleeping = () => { clock.pass(ms); resolve(); };
    signal?.addEventListener('abort', () => reject(signal.reason), { once: true });
  }) };
  const { openf1, asked } = client(() => json([1]), slow);
  await openf1.get('first');
  const second = openf1.get('second', { signal: control.signal });
  const queued = openf1.get('queued', { signal: control.signal });
  const third = openf1.get('third');
  await new Promise((done) => setTimeout(done, 5));
  control.abort();
  await assert.rejects(second, { name: 'AbortError' });
  await assert.rejects(queued, { name: 'AbortError' });
  await new Promise((done) => setTimeout(done, 5));
  sleeping();
  assert.deepEqual(await third, [1]);
  assert.deepEqual(asked.map((one) => one.url.split('/').at(-1)), ['first', 'third']);
});

// ---- Storage ----------------------------------------------------------------------------------

test('store: without storage everything works from memory, and says so', async () => {
  const store = makeStore({ indexedDB: null });
  assert.equal(await store.set('timing', '9839', { a: 1 }), false);
  assert.deepEqual(await store.get('timing', 9839), { a: 1 });
  assert.deepEqual((await store.list('timing')).map(({ id, size, lasting }) => ({ id, size, lasting })), [{ id: '9839', size: 7, lasting: false }]);
  assert.deepEqual(await store.list('lap'), []);
  assert.equal(await store.size(), 7);
  await store.remove('timing', '9839');
  assert.equal(await store.get('timing', '9839'), null);
});

test('store: a browser that refuses to open it does not break the app', async () => {
  const warn = console.warn;
  console.warn = () => {};
  try {
    const refusing = { open() { const request = {}; setTimeout(() => { request.error = new Error('denied'); request.onerror(); }); return request; } };
    const throwing = { open() { throw new Error('SecurityError'); } };
    for (const indexedDB of [refusing, throwing]) {
      const store = makeStore({ indexedDB });
      assert.equal(await store.set('timing', 'x', 5), false);
      assert.equal(await store.get('timing', 'x'), 5);
    }
  } finally { console.warn = warn; }
});

// ---- Calendar and sessions --------------------------------------------------------------------

const HOUR = 3600000;
const START = Date.parse('2024-03-02T15:00:00Z');
const raw = (key, name, start, meeting = 1229, more = {}) => ({
  session_key: key, session_name: name, meeting_key: meeting, circuit_key: 63, circuit_short_name: 'Sakhir', country_name: 'Bahrain',
  date_start: new Date(start).toISOString().replace('.000Z', '+00:00'), date_end: new Date(start + HOUR).toISOString().replace('.000Z', '+00:00'),
  year: 2024, is_cancelled: false, ...more,
});
const SESSIONS = [
  raw(1, 'Day 1', START - 240 * HOUR, 1228),
  raw(20, 'Practice 1', START - 48 * HOUR, 1229), raw(22, 'Qualifying', START - 24 * HOUR), raw(23, 'Race', START),
  raw(30, 'Race', START + 100 * HOUR, 1230, { is_cancelled: true }),
  raw(40, 'Sprint Shootout', START + 200 * HOUR, 1231), raw(41, 'Race', START + 210 * HOUR, 1231),
];
const MEETINGS = [{ meeting_key: 1228, meeting_name: 'Pre-Season Testing' }, { meeting_key: 1229, meeting_name: 'Bahrain Grand Prix' }];

test('calendar: testing has no round, cancelled weekends do not count', () => {
  const list = toCalendar({ sessions: SESSIONS, meetings: MEETINGS });
  assert.deepEqual(list.map((meeting) => [meeting.meeting, meeting.round, meeting.name]),
    [[1228, null, 'Pre-Season Testing'], [1229, 1, 'Bahrain Grand Prix'], [1231, 2, 'Sakhir']]);
  assert.deepEqual(list[1].sessions[2], { key: '23', type: 'R', start: '2024-03-02T15:00:00Z', bundled: false });
  assert.deepEqual(list[2].sessions.map((session) => session.type), ['SQ', 'R']);
});

/** The app on a fake network: OpenF1 with the weekend above, and a site with one bundled session. */
function app({ at = START + 1000 * HOUR, empty = [], store = makeStore({ indexedDB: null }), answer, storage = fakeStorage(), files = {} } = {}) {
  const clock = fakeClock(at);
  const net = client(answer || ((url) => {
    const [, table, field, value] = /v1\/(\w+)\?(\w+)=(\w+)/.exec(url);
    if (table === 'sessions') return json(value === '2024' ? SESSIONS : []);
    if (table === 'meetings') return json(value === '2024' ? MEETINGS : []);
    if (empty.includes(table)) return json({}, 404);
    const keys = field === 'session_key' ? [Number(value)] : SESSIONS.filter((row) => row.meeting_key === Number(value)).map((row) => row.session_key);
    return json(keys.map((session_key) => ({ session_key, table })));
  }), clock);
  const build = ({ session, round, rows }) => ({ schema: 1, key: String(session.session_key), round, rows });
  const real = globalThis.fetch;
  globalThis.fetch = async (url) => {
    const path = new URL(url).pathname.slice(1);
    return { ok: path in files, json: async () => files[path] };
  };
  const data = makeData('https://example.test/', { store, openf1: net.openf1, now: clock.now, build, storage, channel: null });
  return { data, ...net, store, storage, done: () => { globalThis.fetch = real; } };
}

test('load: state goes from absent to saved, listeners hear it, and it is asked for only once', async (t) => {
  const { data, asked, done } = app();
  t.after(done);
  const heard = [];
  const stop = data.onChange((key) => heard.push(key));
  assert.equal(await data.state('23'), 'absent');
  await assert.rejects(data.timing('23'), (error) => error instanceof NotLoaded && error.key === '23');

  const steps = [];
  const [first, second] = await Promise.all([data.load('23', { onProgress: (step) => steps.push(step) }), data.load(23)]);
  assert.equal(first, second);
  assert.equal(first.round, 1);
  assert.deepEqual(first.rows.laps, [{ session_key: 23, table: 'laps' }]);
  assert.equal(first.rows.starting_grid.length, 3, 'the grid comes from the whole weekend');
  assert.equal(steps.at(-1).done, steps.at(-1).total);
  assert.ok(steps[0].text.ro);

  assert.equal(await data.state('23'), 'saved');
  const before = asked.length;
  await data.load('23');
  await data.timing('23');
  assert.equal(asked.length, before);
  await data.remove('23');
  assert.equal(await data.state('23'), 'absent');
  assert.deepEqual(heard, ['23', '23']);
  stop();
});

test('load: practice does not ask for grids, overtakes and championships', async (t) => {
  const { data, asked, done } = app();
  t.after(done);
  await data.load('20');
  assert.ok(!asked.some((one) => /overtakes|starting_grid|championship/.test(one.url)));
});

test('load: every table that the timing is made of is asked for', () => {
  const SKIPPED = ['overtakes', 'championship_drivers', 'championship_teams']; // read, but empty outside races
  const SECOND = 'lanes'; // from Jolpica, only for the races in tools/holes.mjs (app/core/fill.js)
  for (const [type, name] of [['R', 'Race'], ['S', 'Sprint'], ['Q', 'Qualifying'], ['SQ', 'Sprint Qualifying'], ['FP1', 'Practice 1'], ['T', 'Day 1']]) {
    const read = new Set();
    const rows = new Proxy({}, { get: (_, table) => { read.add(table); return []; } });
    buildTiming({ session: raw(9, name, START), meeting: MEETINGS[1], round: 1, rows });
    const race = type === 'R' || type === 'S';
    for (const table of read) assert.ok(tablesOf([type]).includes(table) || table === SECOND || (!race && SKIPPED.includes(table)), `${type} needs ${table}`);
  }
});

test('load: a session that is not settled yet is not kept for good', async (t) => {
  const kept = [];
  const store = makeStore({ indexedDB: null });
  const { set } = store;
  store.set = (kind, id, value) => { kept.push(`${kind} ${id}`); return set(kind, id, value); };
  const { data, done } = app({ at: START + 1.5 * HOUR, store });
  t.after(done);
  await data.load('23');
  assert.equal(await data.state('23'), 'saved');
  assert.ok(!kept.includes('timing 23'));
  await data.load('22');
  assert.ok(kept.includes('timing 22'));
});

test('load: nothing at the source is told as such', async (t) => {
  const { data, done } = app({ empty: ['laps', 'session_result'] });
  t.after(done);
  await assert.rejects(data.load('23'), (error) => error instanceof SourceError && error.status === 404);
  assert.equal(await data.state('23'), 'absent');
});

test('load: one reader who leaves does not stop the other', async (t) => {
  const { data, done } = app();
  t.after(done);
  const control = new AbortController();
  const leaving = data.load('23', { signal: control.signal, onProgress: () => control.abort() });
  const staying = data.load('23');
  await assert.rejects(leaving, { name: 'AbortError' });
  assert.equal((await staying).key, '23');
});

test('state: a file of the site is ready without loading', async (t) => {
  const meeting = { meeting: 1229, round: 1, name: 'Bahrain Grand Prix', circuit: 63, sessions: [
    { key: '22', type: 'Q', start: '2024-03-01T15:00:00Z', bundled: false }, { key: '23', type: 'R', start: '2024-03-02T15:00:00Z', bundled: true }] };
  const { data, asked, done } = app({ files: {
    'data/calendar.json': { schema: 1, years: { 2024: [meeting] } }, 'data/timing/23.json': { schema: 1, key: '23' } } });
  t.after(done);
  assert.equal(await data.state('23'), 'bundled');
  assert.equal(await data.state('22'), 'absent');
  assert.equal((await data.load('23')).key, '23');
  assert.equal(asked.length, 0);
});

// ---- The list of what is still to be loaded ----------------------------------------------------

const items = (data) => data.year(2024).then((list) => list.flatMap((meeting) => meeting.sessions.map((session) => (
  { key: session.key, type: session.type, year: 2024, meeting: meeting.meeting, name: meeting.name }))));
const finished = (jobs) => new Promise((resolve) => {
  const stop = jobs.onChange(() => { if (!jobs.status().running) { stop(); resolve(jobs.status()); } });
});

test('jobs: a weekend comes with one round of questions, whatever it holds', async (t) => {
  const { data, asked, done } = app();
  t.after(done);
  const list = (await items(data)).filter((item) => item.meeting === 1229);
  const before = asked.length;
  const end = finished(data.jobs);
  data.jobs.add(list);
  assert.equal((await end).problem, null);
  assert.equal(asked.length - before, 12);
  assert.ok(asked.slice(before).every((one) => one.url.includes('meeting_key=1229')));
  for (const item of list) assert.equal(await data.state(item.key), 'saved');
});

test('jobs: stopped, it keeps what it has and goes on later, even after a reload', async (t) => {
  const { data, store, storage, done } = app();
  t.after(done);
  const list = await items(data);
  const stop = data.onChange((key) => { if (key === '23') data.jobs.stop(); });
  const end = finished(data.jobs);
  data.jobs.add(list);
  const half = await end;
  stop();
  assert.equal(half.running, false);
  assert.equal(await data.state('23'), 'saved');
  assert.equal(await data.state('41'), 'absent');

  const again = app({ store, storage });
  t.after(again.done);
  const { total, running, waiting } = again.data.jobs.status();
  assert.equal(running, false, 'a reload does not start anything by itself');
  assert.equal(total, 6);
  assert.ok(waiting.has('41') && !waiting.has('1'));
  const rest = finished(again.data.jobs);
  again.data.jobs.go();
  await rest;
  assert.equal(await again.data.state('41'), 'saved');
  assert.ok(!again.asked.some((one) => one.url.includes('meeting_key=1228')), 'nothing is asked twice');
  assert.equal(storage.getItem('f1fan.jobs'), null);
});

test('jobs: a weekend the source knows nothing about does not stop the others', async () => {
  const have = new Set();
  const jobs = makeJobs({
    storage: null, estimate: { openf1: () => 0, jolpica: () => 0 },
    state: async (key) => (have.has(key) ? 'saved' : 'absent'),
    load: async (keys) => { if (keys[0] === 'a') throw new SourceError('nothing', 404); keys.forEach((key) => have.add(key)); },
  });
  const warn = console.warn;
  console.warn = () => {};
  const end = finished(jobs);
  jobs.add([{ key: 'a', type: 'R', meeting: 1, year: 2024 }, { key: 'b', type: 'R', meeting: 2, year: 2024 }]);
  const status = await end;
  console.warn = warn;
  assert.deepEqual(status.missing.map((item) => item.key), ['a']);
  assert.ok(have.has('b'));
});

test('jobs: when the source is out of reach the rest waits for the reader', async () => {
  const jobs = makeJobs({
    storage: null, estimate: { openf1: () => 0, jolpica: () => 0 }, state: async () => 'absent',
    load: async () => { throw new SourceError('gave up'); },
  });
  const warn = console.warn;
  console.warn = () => {};
  const end = finished(jobs);
  jobs.add([{ key: 'a', type: 'R', meeting: 1, year: 2024 }, { key: 'b', type: 'R', meeting: 2, year: 2024 }]);
  const status = await end;
  console.warn = warn;
  assert.ok(status.problem);
  assert.equal(status.waiting.size, 2);
});

test('jobs: a single session asked for now goes before a season that is running', async () => {
  const order = [];
  const have = new Set();
  const jobs = makeJobs({
    storage: null, estimate: { openf1: () => 0, jolpica: () => 0 },
    state: async (key) => (have.has(key) ? 'saved' : 'absent'),
    load: async (keys) => { await null; order.push(...keys); keys.forEach((key) => have.add(key)); },
  });
  const item = (key, meeting) => ({ key, type: 'R', meeting, year: 2024 });
  const end = finished(jobs);
  jobs.add([item('a', 1), item('b', 2), item('c', 3)]);
  jobs.add([item('c', 3)], { first: true });
  await end;
  assert.deepEqual([...order].sort(), ['a', 'b', 'c']);
  assert.ok(order.indexOf('c') < order.indexOf('b'));
});

test('jobs: one session asked for while a season is stopped does not start the season again', async () => {
  const have = new Set();
  const storage = fakeStorage();
  const jobs = makeJobs({
    storage, estimate: { openf1: () => 0, jolpica: () => 0 },
    state: async (key) => (have.has(key) ? 'saved' : 'absent'),
    load: async (keys) => { await null; keys.forEach((key) => have.add(key)); },
  });
  const item = (key, meeting) => ({ key, type: 'R', meeting, year: 2024 });
  jobs.add([item('a', 1), item('b', 2), item('c', 3)]);
  jobs.stop();
  const end = finished(jobs);
  jobs.add([item('c', 3)], { first: true });
  assert.deepEqual([jobs.status().total, jobs.status().waiting.size], [1, 1]);
  assert.equal(JSON.parse(storage.getItem('f1fan.jobs')).items.length, 3, 'a reload now would lose nothing');
  const status = await end;
  assert.deepEqual([...have], ['c']);
  assert.deepEqual([status.running, status.done, status.total, [...status.waiting]], [false, 1, 3, ['a', 'b']]);
  const rest = finished(jobs);
  jobs.go();
  await rest;
  assert.equal(have.size, 3);
});
