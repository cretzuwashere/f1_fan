import test from 'node:test';
import assert from 'node:assert/strict';
import { parseHash, buildHash, numberParam } from '../../app/core/route.js';
import { lapTime, fixed, signed, percent, km, ticks, niceStep, safeColor, median, put, NONE } from '../../app/core/format.js';
import * as laps from '../../app/core/lap.js';
import * as tracks from '../../app/core/track.js';
import * as sessions from '../../app/core/sessions.js';

const near = (actual, expected, tolerance = 1e-9) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} is not ${expected}`);

const lap = (over = {}) => laps.makeLap({
  driver: 4, code: 'NOR', team: 'McLaren', pos: 1, time: 10.004,
  t: [0, 250, 500, 750, 1000], s: [0, 2000, 5000, 8000, 10000],
  v: [200, 300, 280, 100, 250], th: [100, 100, 100, 0, 100], br: [0, 0, 0, 1, 0],
  g: [6, 8, 8, 2, 6], ok: [1, 1, 1, 1, 1], sectors: [2.5, 2.5, 5.004], key: { fades: [] }, ...over,
}, { id: '2025-10-Q', year: 2025, date: '2025-03-15' });

test('route: address to choices and back', () => {
  const { id, params } = parseHash('#/duel?circuit=10&a=2025-4&b=2026-63');
  assert.equal(id, 'duel');
  assert.deepEqual(params, { circuit: '10', a: '2025-4', b: '2026-63' });
  assert.equal(buildHash(id, params), '#/duel?circuit=10&a=2025-4&b=2026-63');
});

test('route: empty and broken addresses do not throw', () => {
  assert.deepEqual(parseHash(''), { id: '', params: {} });
  assert.deepEqual(parseHash('#/duel/'), { id: 'duel', params: {} });
  assert.equal(parseHash('#/%%%?a=%E0%A4%A').id, '%%%');
  assert.equal(buildHash('duel', { a: null, b: '', c: undefined }), '#/duel');
  assert.equal(buildHash('duel', { at: 0 }), '#/duel?at=0');
});

test('route: numbers out of range are ignored', () => {
  assert.equal(numberParam('5000', 0, 10000), 5000);
  for (const bad of ['-1', '10001', 'abc', '', undefined, 'NaN']) assert.equal(numberParam(bad, 0, 10000), null);
});

test('format: lap times roll over correctly', () => {
  assert.equal(lapTime(78.518), '1:18.518');
  assert.equal(lapTime(59.9996), '1:00.000');
  assert.equal(lapTime(59.4), '59.400');
  assert.equal(lapTime(61.05), '1:01.050');
  assert.equal(lapTime(null), NONE);
});

test('format: signs, shares and distance', () => {
  assert.equal(signed(0.2136, 3), '+0.214');
  assert.equal(signed(-0.2136, 3), '−0.214');
  assert.equal(signed(-0.0001, 3), '0.000');
  assert.equal(fixed(undefined, 1), NONE);
  assert.equal(percent(0.614), '61%');
  assert.equal(percent(null), NONE);
  assert.equal(km(5000, 5278), '2.64');
});

test('format: axis steps', () => {
  assert.equal(niceStep(300, 4), 100);
  assert.deepEqual(ticks(0, 0.5, 5), [0, 0.1, 0.2, 0.3, 0.4, 0.5]);
  assert.deepEqual(ticks(-0.3, 0.1, 4), [-0.3, -0.2, -0.1, 0, 0.1]);
  assert.deepEqual(ticks(1, 1, 4), [1]);
});

test('format: only plain hex colours pass', () => {
  assert.equal(safeColor('#27F4D2'), '#27F4D2');
  assert.equal(safeColor('red;background:url(x)'), '#8a9199');
  assert.equal(safeColor(null), '#8a9199');
});

test('format: the median ignores what is unknown', () => {
  assert.equal(median([3, null, 1, undefined, 2]), 2);
  assert.equal(median([4, 1]), 2.5);
  assert.equal(median([null]), null);
});

test('format: texts are filled by name', () => {
  assert.equal(put('{a} v {b} {c}', { a: 1, b: '{a}' }), '1 v {a} {c}');
});

test('lap: the last sample carries the exact lap time', () => {
  assert.equal(lap().t[4], 10.004);
  assert.equal(laps.timeAt(lap(), laps.END), 10.004);
});

test('lap: time and place are inverse', () => {
  const one = lap();
  near(laps.timeAt(one, 1000), 1.25);
  near(laps.placeAt(one, 1.25), 1000);
  for (const s of [0, 1, 1999, 2000, 6543, 10000]) near(laps.placeAt(one, laps.timeAt(one, s)), s, 1e-6);
  assert.equal(laps.placeAt(one, 99), 10000);
});

test('gap: at the line it is the difference of the lap times', () => {
  const a = lap();
  const b = lap({ time: 10.218, t: [0, 260, 510, 770, 1022] });
  near(laps.gapAt(a, b, 10000), 0.214);
  near(laps.gapAt(b, a, 10000), -0.214);
  assert.equal(laps.gapAt(a, b, 0), 0);
  assert.equal(laps.gapSeries(a, b).length, 401);
});

test('gap: clock and cursor describe the same moment', () => {
  const a = lap();
  const b = lap({ time: 10.218, t: [0, 200, 520, 770, 1022] });
  for (const s of [0, 1500, 4000, 7777, 10000]) near(laps.cursorAt(a, b, laps.clockAt(a, b, s)), s, 1e-6);
});

test('lap: telemetry is null where nothing was sent', () => {
  const one = lap({ ok: [1, 1, 0, 1, 1] });
  assert.equal(laps.telemetryAt(one, 3000), null);
  assert.equal(laps.telemetryAt(one, 6000), null);
  assert.equal(laps.telemetryAt(one, 1000).speed, 250);
  assert.deepEqual(laps.missingStretches(one), [[2000, 8000]]);
});

test('lap: gear and brake are never averaged', () => {
  const values = laps.telemetryAt(lap(), 7000);
  assert.equal(values.gear, 2);
  assert.equal(values.brake, 1);
  assert.equal(laps.telemetryAt(lap({ g: null }), 7000).gear, null);
  assert.deepEqual(laps.brakeStretches(lap()), [[8000, 10000]]);
});

test('lap: sector ends come from the sector times', () => {
  assert.deepEqual(laps.sectorEnds(lap()), [2000, 5000]);
  assert.deepEqual(laps.sectorEnds(lap({ sectors: [null, 2, 3] })), []);
  assert.deepEqual(laps.sectorEnds(lap({ sectors: null })), []);
});

test('fades: the worst one and the share of cars', () => {
  const fade = { s0: 2000, s1: 4000, v0: 320, v1: 270 };
  const one = lap({ key: { fades: [{ s0: 0, s1: 100, v0: 300, v1: 295 }, fade] } });
  assert.equal(laps.worstFade(one), fade);
  assert.equal(laps.worstFade(lap({ key: {} })), null);
  const shares = laps.fadeShare([one, lap()], 10);
  assert.deepEqual(shares.slice(1, 5), [0, 0.5, 0.5, 0]);
  assert.deepEqual(laps.shareStretches(shares), [{ s0: 2000, s1: 4000, share: 0.5 }]);
  assert.deepEqual(laps.shareStretches(laps.fadeShare([], 10)), []);
});

test('fades: only clean laps count', () => {
  assert.ok(laps.isClean(lap()));
  assert.ok(!laps.isClean(lap({ lost: 0.05 })));
  assert.ok(!laps.isClean(lap({ yellow: true })));
});

const square = { x: [0, 100, 200, 200, 200, 100, 0, 0], y: [0, 0, 0, 100, 200, 200, 200, 100], length: 800 };

test('track: places on the ruler', () => {
  const track = tracks.makeTrack(square);
  const quarter = tracks.pointAt(track, 2500);
  near(quarter.x, 200);
  near(quarter.y, 0);
  const wrapped = tracks.pointAt(track, 10000);
  near(wrapped.x, 0);
  near(wrapped.y, 0);
});

test('track: a repeated first point does not shift the ruler', () => {
  const closed = { ...square, x: [...square.x, 0], y: [...square.y, 0] };
  assert.equal(tracks.makeTrack(closed).n, 8);
});

test('track: the normal points to the left of travel', () => {
  // A long straight: the direction is smoothed over three segments.
  const straight = { x: [0, 100, 200, 300, 400, 200], y: [0, 0, 0, 0, 0, 200], length: 1000 };
  const point = tracks.pointAt(tracks.makeTrack(straight), 2500);
  near(point.nx, 0, 1e-6);
  near(point.ny, 1, 1e-6);
});

test('track: turning it keeps every place and the side of the road', () => {
  const track = tracks.makeTrack({ x: [0, 100, 200, 300, 400, 200], y: [0, 0, 0, 0, 0, 200], length: 1000 });
  const turned = tracks.turnTrack(track);
  const [before, after] = [tracks.pointAt(track, 2500), tracks.pointAt(turned, 2500)];
  near(after.x, before.y);
  near(after.y, -before.x);
  near(after.nx, before.ny);
  near(after.ny, -before.nx);
  near(turned.maxX - turned.minX, track.maxY - track.minY);
  assert.ok(turned.y.every((value) => value >= turned.minY && value <= turned.maxY));
});

test('track: nearest place and screen mapping are inverse', () => {
  const track = tracks.makeTrack(square);
  const near10 = tracks.nearestPlace(track, 150, -10);
  near(near10.s, 1875);
  near(near10.distance, 10);
  const view = tracks.fitTrack(track, 400, 300, 20);
  const [x, y] = view.toScreen(200, 0);
  const [mx, my] = view.toMetres(x, y);
  near(mx, 200);
  near(my, 0);
  assert.ok(y > view.toScreen(200, 200)[1], 'north is up');
});

const index = {
  circuits: { 10: { name: 'Melbourne' }, 7: { name: 'Baku' }, 3: { name: 'Empty' } },
  sessions: [
    { id: '2026-7-Q', year: 2026, circuit: 7, date: '2026-09-25' },
    { id: '2026-10-Q', year: 2026, circuit: 10, date: '2026-03-07' },
    { id: '2025-10-Q', year: 2025, circuit: 10, date: '2025-03-15' },
  ],
};

test('sessions: the home page starts where two years can be compared', () => {
  assert.equal(sessions.defaultCircuit(index).name, 'Melbourne');
  assert.deepEqual(sessions.circuitList(index).map((circuit) => circuit.name), ['Baku', 'Melbourne']);
  assert.equal(sessions.defaultCircuit({ circuits: {}, sessions: [] }), null);
});

test('sessions: links to missing years fall back to old against new', () => {
  const circuit = sessions.defaultCircuit(index);
  const years = (a, b) => {
    const picked = sessions.pickSessions(circuit, sessions.parseLapRef(a), sessions.parseLapRef(b));
    return [picked.a.year, picked.b.year];
  };
  assert.deepEqual(years(), [2025, 2026]);
  assert.deepEqual(years('1999-4', 'rubbish'), [2025, 2026]);
  assert.deepEqual(years('2026-1', '2026-63'), [2026, 2026]);
  assert.equal(sessions.parseLapRef('2025-4; drop'), null);
});

test('sessions: picking laps', () => {
  const list = [lap(), lap({ driver: 81, code: 'PIA', pos: 2 }), lap({ driver: 1, code: 'VER', team: 'Red Bull', pos: 3 })];
  assert.equal(sessions.pickLap(list, { driver: 1 }).code, 'VER');
  assert.equal(sessions.pickLap(list, { driver: 99 }).code, 'NOR');
  assert.equal(sessions.pickLap(list, null, list[0]).code, 'PIA');
  assert.equal(sessions.teamMate(list, list[0]).code, 'PIA');
  assert.equal(sessions.teamMate(list, list[2]), null);
  assert.equal(sessions.sameDriver(list, { code: 'VER', driver: 3 }).driver, 1);
});

test('sessions: two laps always have two names', () => {
  const old = lap();
  const recent = { ...lap(), year: 2026 };
  assert.deepEqual(sessions.lapNames(old, recent), ['NOR ’25', 'NOR ’26']);
  assert.deepEqual(sessions.lapNames(old, lap({ code: 'PIA' })), ['NOR', 'PIA']);
  assert.deepEqual(sessions.lapNames(old, old), ['NOR A', 'NOR B']);
});

test('sessions: laps without samples are left out', () => {
  const file = { id: 'x', year: 2026, laps: [{ pos: 1, t: [], s: [], v: [] }, { pos: 2, time: 1, t: [0, 100], s: [0, 10000], v: [1, 2] }] };
  assert.equal(sessions.lapsOf(file).length, 1);
});
