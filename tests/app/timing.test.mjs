import test from 'node:test';
import assert from 'node:assert/strict';
import { LAP, buildTiming, localDay, sessionType } from '../../app/core/timing.js';

// A small made up session: the lights go out at noon, every lap takes a round number of seconds.
const START = Date.parse('2025-06-01T12:00:00.000Z');
/** A moment as the source writes it, with six decimals. */
const when = (s) => new Date(START + Math.round(s * 1000)).toISOString().replace('Z', '000+00:00');
const session = (over = {}) => ({
  session_key: 100, meeting_key: 9, year: 2025, session_name: 'Race', date_start: when(-180), gmt_offset: '02:00:00',
  circuit_key: 1, circuit_short_name: 'Testville', country_name: 'Nowhere', ...over,
});
const meeting = { meeting_key: 9, meeting_name: 'Test Grand Prix' };

/** Laps of one car, one after another; a lap is a time, or an object with fields of its own. */
function laps(num, times, from = 0) {
  let at = from;
  return times.map((one, i) => {
    const own = typeof one === 'object' && one ? one : { lap_duration: one };
    const row = {
      session_key: 100, driver_number: num, lap_number: i + 1, date_start: when(at), is_pit_out_lap: false,
      duration_sector_1: null, duration_sector_2: null, duration_sector_3: null, st_speed: 300, segments_sector_3: [], ...own,
    };
    at += own.lap_duration ?? own.took ?? 0;
    return row;
  });
}
const result = (num, position, count, over = {}) => ({
  session_key: 100, driver_number: num, position, number_of_laps: count, points: 0, dnf: false, dns: false, dsq: false,
  duration: null, gap_to_leader: position === 1 ? 0 : null, ...over,
});
const entry = (num, code, over = {}) => ({
  session_key: 100, driver_number: num, name_acronym: code, first_name: code, last_name: 'Test', team_name: 'Team ' + code,
  team_colour: 'FF8000', ...over,
});
const says = (at, message, over = {}) => ({ session_key: 100, date: when(at), message, category: 'Other', flag: null, lap_number: 1, ...over });
const build = (rows, over = {}, round = 5) => buildTiming({ session: session(over), meeting, round, rows });
const car = (timing, num) => timing.drivers.find((d) => d.num === num);

const two = () => ({
  drivers: [entry(1, 'AAA'), entry(2, 'BBB')],
  laps: [...laps(1, [90, 80, 80]), ...laps(2, [91, 80, 81])],
  session_result: [result(1, 1, 3, { duration: 250, points: 25 }), result(2, 2, 3, { duration: 252, gap_to_leader: 2, points: 18 })],
});

test('head: what the session is', () => {
  const t = build(two());
  assert.deepEqual(
    [t.schema, t.key, t.source, t.year, t.type, t.round, t.meeting, t.name, t.circuit, t.place, t.country, t.date, t.laps],
    [1, '100', 'openf1', 2025, 'R', 5, 9, 'Test Grand Prix', 1, 'Testville', 'Nowhere', '2025-06-01', 3],
  );
  assert.equal(t.start, '2025-06-01T11:57:00Z');
});

test('session types, with the names of all years', () => {
  const type = (session_name, meeting_name = 'X Grand Prix') => sessionType({ session_name }, { meeting_name });
  assert.deepEqual(['Practice 1', 'Practice 3', 'Sprint Shootout', 'Sprint Qualifying', 'Sprint', 'Qualifying', 'Race'].map((n) => type(n)),
    ['FP1', 'FP3', 'SQ', 'SQ', 'S', 'Q', 'R']);
  assert.equal(type('Day 2'), 'T');
  assert.equal(type('Practice 1', 'Pre-Season Testing'), 'T');
  assert.equal(type('Something new'), null);
});

test('the day is the one at the track', () => {
  assert.equal(localDay({ date_start: '2025-11-23T04:00:00+00:00', gmt_offset: '-08:00:00' }), '2025-11-22');
  assert.equal(localDay({ date_start: '2025-03-16T04:00:00+00:00', gmt_offset: '11:00:00' }), '2025-03-16');
});

test('t0 plus the start of a lap is the moment of the source, to the millisecond', () => {
  const rows = two();
  rows.laps = [...laps(1, [90.123, 80.457, 80], 0.517), ...laps(2, [91.001, 80.333, 81], 0.517)];
  const t = build(rows);
  assert.equal(t.t0, '2025-06-01T12:00:00.517Z');
  for (const row of rows.laps) {
    const { n, at } = car(t, row.driver_number).lap;
    const back = Date.parse(t.t0) + at[n.indexOf(row.lap_number)] * 1000;
    assert.equal(Math.round(back), Date.parse(row.date_start.replace(/000\+00:00$/, 'Z')));
  }
});

test('without a start of lap 1 the race control says when it began', () => {
  const rows = two();
  for (const l of rows.laps) if (l.lap_number === 1) l.date_start = null;
  rows.race_control = [says(-200, 'SESSION STARTED'), says(2, 'SESSION STARTED')];
  assert.equal(build(rows).t0, '2025-06-01T11:56:40Z');
});

test('a race stopped on lap 1 began at the first start, not at the restart', () => {
  // Lap 1 took 90 s, then everybody waited in the pits until 1000 s; the source starts lap 1 there.
  const rows = {
    ...two(),
    laps: [...laps(1, [90, { lap_duration: 990, is_pit_out_lap: true }, 80]), ...laps(2, [91, { lap_duration: 991, is_pit_out_lap: true }, 80])],
    session_result: [result(1, 1, 3, { duration: 1160 }), result(2, 2, 3, { gap_to_leader: 2 })],
    race_control: [track(60, 'RED', 'RED FLAG'), says(1000, 'SESSION STARTED')],
  };
  for (const l of rows.laps) if (l.lap_number === 1) l.date_start = when(1000);
  const t = build(rows);
  assert.equal(t.t0, '2025-06-01T12:00:00Z');
  assert.deepEqual(car(t, 1).lap.at, [0, 90, 1080]);
  assert.deepEqual(car(t, 2).lap.pos, [2, 2, 2]);
  assert.deepEqual(t.flags.map((f) => [f.kind, f.from, f.to, f.lap0, f.lap1]), [['RED', 60, 1000, 1, 2], ['SC', 1000, 1080, 2, 2]]);
});

test('places and gaps at the end of a lap', () => {
  const rows = two();
  rows.laps = [...laps(1, [90, 80, 82]), ...laps(2, [91, 78, 81])];
  const t = build(rows);
  assert.deepEqual(car(t, 1).lap.pos.slice(0, 2), [1, 2]);
  assert.deepEqual(car(t, 2).lap.pos.slice(0, 2), [2, 1]);
  assert.deepEqual(car(t, 1).lap.gap.slice(0, 2), [0, 1]);
  assert.deepEqual(car(t, 2).lap.gap.slice(0, 2), [1, 0]);
});

test('one wrong reading of the clock does not move a car', () => {
  const rows = two();
  rows.laps[1].date_start = when(102);
  assert.deepEqual(car(build(rows), 1).lap.pos, [1, 1, 1]);
  assert.deepEqual(car(build(rows), 2).lap.gap, [1, 1, 2]);
});

test('the last lap is the official result, with the penalties given after the flag', () => {
  const rows = two();
  rows.session_result = [result(2, 1, 3), result(1, 2, 3, { gap_to_leader: 3 })];
  const t = build(rows);
  assert.deepEqual([car(t, 1).lap.pos.at(-1), car(t, 1).lap.gap.at(-1)], [2, 3]);
  assert.deepEqual([car(t, 2).lap.pos.at(-1), car(t, 2).lap.gap.at(-1)], [1, 0]);
  assert.equal(car(t, 1).lap.pos[1], 1);
});

test('a disqualified car keeps its laps but has no place at the end', () => {
  const rows = two();
  rows.session_result = [result(2, 1, 3), result(1, null, 0, { dsq: true })];
  const d = car(build(rows), 1);
  assert.deepEqual([d.status, d.pos, d.done], ['dsq', null, 3]);
  assert.deepEqual(d.lap.pos, [1, 1, null]);
});

test('nothing is made up for a lap without a time', () => {
  const rows = two();
  rows.laps = [...laps(1, [90, { lap_duration: null, took: 80 }, 80]), ...laps(2, [91, 80, { lap_duration: null }])];
  rows.session_result[1] = result(2, null, 2, { dnf: true });
  const t = build(rows);
  assert.equal(car(t, 1).lap.t[1], null);
  // The next lap says when this one ended, so the place is known all the same.
  assert.deepEqual(car(t, 1).lap.pos, [1, 1, 1]);
  assert.deepEqual([car(t, 2).lap.t[2], car(t, 2).lap.pos[2], car(t, 2).status], [null, null, 'dnf']);
});

test('no places on a lap where one car is unknown', () => {
  const rows = two();
  rows.laps = [...laps(1, [90, 80, 80]), ...laps(2, [91, 80, 81]).map((l) => ({ ...l, date_start: null }))];
  const t = build(rows);
  assert.deepEqual(car(t, 1).lap.pos, [null, null, 1]);
  assert.deepEqual(car(t, 1).lap.gap, [null, null, 0]);
});

test('laps with one and the same start have none', () => {
  const rows = two();
  rows.laps[1].date_start = rows.laps[2].date_start;
  assert.deepEqual(car(build(rows), 1).lap.at, [0, null, null]);
});

// Flags

const flagsOf = (...control) => build({ ...two(), race_control: control }).flags;
const sector = (at, flag, number) => says(at, `${flag} IN TRACK SECTOR ${number}`, { category: 'Flag', flag, scope: 'Sector', sector: number });
const track = (at, flag, message) => says(at, message, { category: 'Flag', flag, scope: 'Track' });

test('a safety car lasts until the track is clear', () => {
  const [f] = flagsOf(says(95, 'SAFETY CAR DEPLOYED', { category: 'SafetyCar' }), says(150, 'SAFETY CAR IN THIS LAP', { category: 'SafetyCar' }),
    track(175, 'CLEAR', 'TRACK CLEAR'));
  assert.deepEqual(f, { kind: 'SC', from: 95, to: 175, lap0: 2, lap1: 3, sector: null });
});

test('a virtual safety car, in the words of 2023 and of 2026', () => {
  for (const words of ['VIRTUAL SAFETY CAR DEPLOYED', 'VSC DEPLOYED']) {
    const [f] = flagsOf(says(95, words), says(110, 'VSC ENDING'), track(120, 'CLEAR', 'TRACK CLEAR'));
    assert.deepEqual([f.kind, f.from, f.to], ['VSC', 95, 120]);
  }
});

test('a virtual safety car can become a real one', () => {
  const list = flagsOf(says(95, 'VSC DEPLOYED'), says(110, 'SAFETY CAR DEPLOYED'), track(150, 'CLEAR', 'TRACK CLEAR'));
  assert.deepEqual(list.map((f) => [f.kind, f.from, f.to]), [['VSC', 95, 110], ['SC', 110, 150]]);
});

test('a red flag ends everything else and lasts until the race goes on', () => {
  const list = flagsOf(sector(95, 'YELLOW', 3), says(96, 'SAFETY CAR DEPLOYED'), track(100, 'RED', 'RED FLAG'), says(200, 'SESSION RESUMED'));
  assert.deepEqual(list.slice(0, 3).map((f) => [f.kind, f.from, f.to]), [['YELLOW', 95, 100], ['SC', 96, 100], ['RED', 100, 200]]);
});

test('a red flag that says so only in words (2026)', () => {
  const [f] = flagsOf(says(100, 'RED FLAG - RACE SUSPENDED'), says(200, 'SESSION STARTED'));
  assert.deepEqual([f.kind, f.from, f.to], ['RED', 100, 200]);
});

test('a period that is still open ends with the last lap', () => {
  const [f] = flagsOf(says(170, 'SAFETY CAR DEPLOYED'), says(250, 'SESSION FINISHED'));
  // The winner was home at 250; the period still covers his last lap.
  assert.deepEqual([f.from, f.to, f.lap0, f.lap1], [170, 252, 3, 3]);
});

test('a flag from before the start counts from lap 1', () => {
  const [f] = flagsOf(sector(-60, 'YELLOW', 1), sector(95, 'CLEAR', 1));
  assert.deepEqual([f.from, f.lap0, f.lap1], [-60, 1, 2]);
});

// Eight laps of 80 s, with other times for the laps named in `slow`.
const long = (slow, ...race_control) => {
  const times = Array.from({ length: 8 }, (_, i) => slow[i + 1] ?? 80);
  const rows = { drivers: two().drivers, laps: [...laps(1, times), ...laps(2, times.map((t, i) => t + (i ? 0 : 1)))], session_result: [result(1, 1, 8), result(2, 2, 8, { gap_to_leader: 1 })] };
  return build({ ...rows, race_control });
};

test('after a red flag the cars follow the safety car until the winner is quick again', () => {
  const t = long({ 3: 1000, 4: 150 }, track(170, 'RED', 'RED FLAG'), says(1100, 'SESSION STARTED'), says(1130, 'STANDING START'));
  assert.deepEqual(t.flags.map((f) => [f.kind, f.from, f.to, f.lap0, f.lap1, f.start]), [['RED', 170, 1100, 3, 3, undefined], ['SC', 1100, 1310, 3, 4, true]]);
  assert.deepEqual(car(t, 2).lap.fl, [LAP.FIRST, 0, LAP.RED | LAP.SC, LAP.SC, 0, 0, 0, 0]);
});

test('a race that begins behind the safety car, without a word about it', () => {
  const t = long({ 1: 160, 2: 170 }, says(200, 'ROLLING START'));
  assert.deepEqual(t.flags.map((f) => [f.kind, f.from, f.to, f.lap0, f.lap1, f.start]), [['SC', 0, 330, 1, 2, true]]);
  assert.deepEqual(long({ 1: 160, 2: 170 }, says(-100, 'STANDING START'), says(0, 'RACE START')).flags, []);
});

test('where the laps of the winner are missing the messages say on which lap a flag was', () => {
  const rows = { ...two(), race_control: [says(100, 'VSC DEPLOYED', { lap_number: 2 }), track(180, 'CLEAR', 'TRACK CLEAR')] };
  rows.race_control[1].lap_number = 3;
  const lost = { ...rows, laps: rows.laps.map((l) => (l.driver_number === 1 ? { ...l, date_start: null, lap_duration: null } : l)) };
  assert.deepEqual(build(lost).flags.map((f) => [f.kind, f.lap0, f.lap1]), [['VSC', 2, 3]]);
  // Where they are known they count, not the message.
  rows.race_control[0].lap_number = 1;
  assert.deepEqual(build(rows).flags.map((f) => [f.kind, f.lap0, f.lap1]), [['VSC', 2, 3]]);
});

test('flags before the start and after the end are left out', () => {
  const list = flagsOf(sector(-60, 'YELLOW', 1), sector(-50, 'CLEAR', 1), says(251, 'SESSION FINISHED'), sector(300, 'YELLOW', 2), sector(310, 'CLEAR', 2));
  assert.deepEqual(list, []);
});

test('yellow flags are kept apart by sector', () => {
  const list = flagsOf(sector(95, 'YELLOW', 3), sector(96, 'DOUBLE YELLOW', 4), sector(100, 'CLEAR', 3), sector(110, 'YELLOW', 4), sector(120, 'CLEAR', 4));
  assert.deepEqual(list.map((f) => [f.kind, f.sector, f.from, f.to]), [['YELLOW', 3, 95, 100], ['DOUBLE', 4, 96, 110], ['YELLOW', 4, 110, 120]]);
});

test('every lap carries the flags it met', () => {
  const rows = { ...two(), race_control: [sector(95, 'YELLOW', 3), sector(100, 'CLEAR', 3), says(175, 'SAFETY CAR DEPLOYED'), track(200, 'CLEAR', 'TRACK CLEAR')] };
  const t = build(rows);
  assert.deepEqual(car(t, 1).lap.fl, [LAP.FIRST, LAP.YELLOW, LAP.SC]);
  assert.deepEqual(car(t, 2).lap.fl, [LAP.FIRST, LAP.YELLOW, LAP.SC]);
});

// Deleted laps

const deletedOf = (over, ...control) => {
  const rows = { ...two(), race_control: control };
  if (over.session_name) rows.session_result = [result(1, 1, 3, { duration: 80 }), result(2, 2, 3, { duration: 80 })];
  return car(build(rows, over), 1).lap.fl.map((fl) => Boolean(fl & LAP.DELETED));
};

test('a deleted lap in a race is the lap with that number', () => {
  assert.deepEqual(deletedOf({}, says(200, 'CAR 1 (AAA) TIME 1:20.000 DELETED - TRACK LIMITS AT TURN 4 LAP 3 14:03:11')), [false, false, true]);
  assert.deepEqual(deletedOf({}, says(200, 'CAR 1 (AAA) LAP DELETED - TRACK LIMITS AT TURN 4 LAP 2 14:03:11')), [false, true, false]);
});

test('in qualifying the message counts one lap too many', () => {
  const q = { session_name: 'Qualifying' };
  assert.deepEqual(deletedOf(q, says(200, 'CAR 1 (AAA) TIME 1:20.000 DELETED - TRACK LIMITS AT TURN 4 LAP 3 14:03:11')), [false, true, false]);
});

test('without a lap number the one driven just before is meant', () => {
  assert.deepEqual(deletedOf({}, says(172, 'CAR 1 (AAA) TIME 1:20.000 DELETED - TRACK LIMITS AT TURN 4')), [false, false, true]);
});

test('a lap time can be given back', () => {
  const gone = says(200, 'CAR 1 (AAA) LAP DELETED - TRACK LIMITS AT TURN 4 LAP 3 14:03:11');
  const none = [false, false, false];
  assert.deepEqual(deletedOf({}, gone, says(210, 'CAR 1 (AAA) LAP REINSTATED - TRACK LIMITS LAP 3')), none);
  assert.deepEqual(deletedOf({}, gone, says(210, 'CAR 1 (AAA) LAP 3 WILL BE REINSTATED')), none);
});

test('outside a race a lap quicker than the official best was taken away', () => {
  const rows = { ...two(), session_result: [result(1, 1, 3, { duration: [null, 80, null] }), result(2, 2, 3, { duration: [81, null, null] })] };
  const d = car(build(rows, { session_name: 'Qualifying' }), 2);
  assert.deepEqual(d.lap.fl.map((fl) => fl & LAP.DELETED), [0, LAP.DELETED, 0]);
  assert.deepEqual(d.best, { lap: 3, time: 81 });
});

test('in qualifying every lap is measured by the official time of its own part', () => {
  // Q1 has a red flag, so STARTED comes twice in it. Laps at 0, 100, 190 | 400, 480 | 700.
  const times = [100, 90, { lap_duration: null, took: 210 }, 80, { lap_duration: null, took: 220 }, 85];
  const parts = [says(0, 'SESSION STARTED'), says(50, 'SESSION ABORTED'), says(90, 'SESSION STARTED'), says(200, 'SESSION FINISHED'), says(201, 'CHEQUERED FLAG'),
    says(390, 'SESSION STARTED'), says(500, 'Q2 WILL NOT BE RESUMED'), says(690, 'SESSION STARTED'), says(900, 'SESSION FINISHED')];
  const gone = (duration, control = parts) => {
    const t = build({ drivers: [entry(1, 'AAA')], laps: laps(1, times), session_result: [result(1, 1, 6, { duration })], race_control: control }, { session_name: 'Qualifying' });
    return car(t, 1).lap.n.filter((n, i) => car(t, 1).lap.fl[i] & LAP.DELETED);
  };
  assert.deepEqual(gone([90, 80, 85]), []);
  assert.deepEqual(gone([100, 80, 85]), [2]);
  assert.deepEqual(gone([100, 80, 95]), [2, 6]);
  // No time in a part does not say why, and without all three parts only the best of all counts.
  assert.deepEqual(gone([null, 80, null]), []);
  assert.deepEqual(gone([100, 80, 95], parts.slice(0, 5)), []);
});

// Tyres and pit stops

const pit = (num, lap, out, lane, stop = null) => ({ session_key: 100, driver_number: num, lap_number: lap, date: when(out), lane_duration: lane, stop_duration: stop });
const set = (num, nr, compound, from, to, age = 0) => ({ session_key: 100, driver_number: num, stint_number: nr, compound, lap_start: from, lap_end: to, tyre_age_at_start: age });

function raceOf({ pits, sets, control = [], count = 8, noted = null }) {
  const out = new Set(pits.map((p) => p.lap_number + 1));
  const list = (num) => laps(num, Array.from({ length: count }, (_, i) => ({ lap_duration: 80 + num, is_pit_out_lap: num === 1 && out.has(i + 1) })));
  const rows = {
    drivers: [entry(1, 'AAA'), entry(2, 'BBB')], laps: [...list(1), ...list(2)],
    session_result: [result(1, 1, count), result(2, 2, count, { gap_to_leader: count })], pit: pits.map((p) => ({ ...p, lap_number: noted ?? p.lap_number })), stints: sets, race_control: control,
  };
  return car(build(rows), 1);
}

test('a tyre stop: when, how long, and the tyres before and after', () => {
  const d = raceOf({ pits: [pit(1, 3, 250, 21.9, 2.6)], sets: [set(1, 1, 'MEDIUM', 1, 3, 2), set(1, 2, 'HARD', 4, 8)] });
  assert.deepEqual(d.pits, [{ lap: 3, lane: 21.9, stop: 2.6, at: 228.1, kind: 'tyres' }]);
  assert.deepEqual(d.stints, [{ compound: 'MEDIUM', from: 1, to: 3, age: 2 }, { compound: 'HARD', from: 4, to: 8, age: 0 }]);
  assert.deepEqual([d.lap.fl[2], d.lap.fl[3]], [LAP.IN, LAP.OUT]);
});

test('a stop noted on a wrong lap goes where its moment is', () => {
  const d = raceOf({ pits: [pit(1, 3, 250, 21.9, 2.6)], sets: [set(1, 1, 'MEDIUM', 1, 3), set(1, 2, 'HARD', 4, 8)], noted: 1 });
  assert.deepEqual(d.pits.map((p) => [p.lap, p.at, p.kind]), [[3, 228.1, 'tyres']]);
});

test('sets on wrong laps move to the pit stops', () => {
  const d = raceOf({ pits: [pit(1, 3, 250, 22, 2.5), pit(1, 6, 490, 22, 2.5)], sets: [set(1, 1, 'SOFT', 1, 1), set(1, 2, 'HARD', 2, 3), set(1, 3, 'MEDIUM', 4, 8)] });
  assert.deepEqual(d.stints.map((s) => [s.compound, s.from, s.to]), [['SOFT', 1, 3], ['HARD', 4, 6], ['MEDIUM', 7, 8]]);
});

test('a set that was never fitted is left out', () => {
  const d = raceOf({ pits: [pit(1, 5, 410, 22, 2.5)], sets: [set(1, 1, 'SOFT', 1, 2), set(1, 2, 'HARD', 3, 3), set(1, 3, 'MEDIUM', 6, 8)] });
  assert.deepEqual(d.stints.map((s) => [s.compound, s.from, s.to]), [['SOFT', 1, 5], ['MEDIUM', 6, 8]]);
});

test('a drive-through is no tyre stop, whatever the source notes', () => {
  const d = raceOf({ pits: [pit(1, 3, 250, 14, null), pit(1, 6, 490, 22, 2.4)], sets: [set(1, 1, 'SOFT', 1, 3), set(1, 2, 'SOFT', 4, 6, 3), set(1, 3, 'HARD', 7, 8)] });
  assert.deepEqual(d.pits.map((p) => p.kind), ['through', 'tyres']);
  assert.deepEqual(d.stints.map((s) => [s.compound, s.from, s.to]), [['SOFT', 1, 6], ['HARD', 7, 8]]);
});

test('a stop-and-go penalty is no tyre stop', () => {
  const d = raceOf({ pits: [pit(1, 3, 250, 31, 10.4)], sets: [set(1, 1, 'SOFT', 1, 8)] });
  assert.deepEqual(d.pits.map((p) => p.kind), ['through']);
});

test('tyres changed under a red flag, and the end of a race in the pits', () => {
  const control = [track(230, 'RED', 'RED FLAG'), says(300, 'SESSION RESUMED')];
  const d = raceOf({ pits: [pit(1, 3, 320, 90), pit(1, 8, 655, 14)], sets: [set(1, 1, 'SOFT', 1, 3), set(1, 2, 'HARD', 4, 8)], control });
  assert.deepEqual(d.pits.map((p) => p.kind), ['red', 'end']);
  assert.deepEqual(d.stints.map((s) => [s.compound, s.from]), [['SOFT', 1], ['HARD', 4]]);
});

test('a set between a drive-through and a red flag was fitted under the red flag', () => {
  const control = [track(330, 'RED', 'RED FLAG'), says(500, 'SESSION RESUMED')];
  const d = raceOf({ pits: [pit(1, 3, 250, 20), pit(1, 5, 520, 180)], sets: [set(1, 1, 'HARD', 1, 4), set(1, 2, 'SOFT', 5, 8, 4)], control });
  assert.deepEqual(d.pits.map((p) => [p.lap, p.kind]), [[3, 'through'], [5, 'red']]);
  assert.deepEqual(d.stints.map((s) => [s.compound, s.from]), [['HARD', 1], ['SOFT', 6]]);
});

test('without a list of stops the laps out of the pits tell of them', () => {
  const sets = [set(1, 1, 'SOFT', 1, 3), set(1, 2, 'HARD', 4, 8)];
  const rows = { ...two(), laps: laps(1, [80, 80, 80, { lap_duration: 95, is_pit_out_lap: true }, 80]), stints: sets };
  rows.session_result = [result(1, 1, 5)];
  assert.deepEqual(car(build(rows), 1).pits, [{ lap: 3, lane: null, stop: null, at: null, kind: 'tyres' }]);
});

test('an unknown compound is null, and practice has no pit stops', () => {
  const rows = { ...two(), stints: [set(1, 1, 'UNKNOWN', 1, 2), set(1, 2, 'SOFT', 3, 3)], pit: [pit(1, 2, 170, 300)] };
  const d = car(build(rows, { session_name: 'Practice 1' }), 1);
  assert.deepEqual(d.stints.map((s) => [s.compound, s.from, s.to]), [[null, 1, 2], ['SOFT', 3, 3]]);
  assert.deepEqual(d.pits, []);
});

test('in practice the pit lane shows in the blocks of the last sector', () => {
  const rows = { ...two(), laps: laps(1, [80, { lap_duration: 95, segments_sector_3: [2048, 2064] }, { lap_duration: 700, is_pit_out_lap: true }]), session_result: [result(1, 1, 3, { duration: 80 })] };
  assert.deepEqual(car(build(rows, { session_name: 'Practice 1' }), 1).lap.fl, [0, LAP.IN, LAP.OUT]);
});

// Drivers and teams

test('the grid at a sprint weekend: until 2024 the main one has the lower number, then the higher', () => {
  const on = (key, num, position) => ({ session_key: key, driver_number: num, position });
  const low = [on(90, 1, 1), on(90, 2, 2)];
  // In 2023 a qualifying can have a higher number than its race.
  const high = [on(195, 1, 2), on(195, 2, 1)];
  const grid = (starting_grid, over) => build({ ...two(), starting_grid }, over).drivers.map((d) => d.grid);
  const sprint = { session_name: 'Sprint' };
  assert.deepEqual([grid([...low, ...high]), grid([...low, ...high], sprint)], [[2, 1], [1, 2]]);
  assert.deepEqual([grid([...low, ...high], { year: 2023 }), grid([...low, ...high], { ...sprint, year: 2023 })], [[1, 2], [2, 1]]);
  assert.deepEqual([grid(high), grid(high, sprint)], [[2, 1], [null, null]]);
});

test('a driver who is missing, or there twice, in the list of the session', () => {
  const rows = { ...two(), drivers: [entry(1, 'AAA'), entry(1, 'AAA'), entry(2, 'BBB', { session_key: 99, team_colour: null }), entry(2, 'BBB', { session_key: 98 })] };
  const t = build(rows);
  assert.equal(t.drivers.length, 2);
  assert.deepEqual([car(t, 2).code, car(t, 2).name, car(t, 2).team, car(t, 2).color], ['BBB', 'BBB Test', 'Team BBB', '#FF8000']);
});

test('somebody entered who never drove is "dns"; in practice he is left out', () => {
  const rows = { ...two(), drivers: [entry(1, 'AAA'), entry(2, 'BBB'), entry(3, 'CCC')] };
  assert.deepEqual([car(build(rows), 3).status, car(build(rows), 3).pos], ['dns', null]);
  assert.equal(car(build(rows, { session_name: 'Practice 2' }), 3), undefined);
});

test('a driver who only missed the last part of a qualifying is not "dns"', () => {
  const status = (over, session_name) => car(build({ ...two(), session_result: [result(1, 1, 3), result(2, 2, 3, { dns: true, ...over })] }, { session_name }), 2).status;
  assert.equal(status({ duration: [81, 80, null] }, 'Qualifying'), 'finished');
  assert.equal(status({ duration: [null, null, null] }, 'Qualifying'), 'dns');
  assert.equal(status({}, 'Race'), 'dns');
});

test('qualifying: three times, the one that set the place, and the gap to the pole', () => {
  const rows = { ...two(), session_result: [result(1, 1, 3, { duration: [82, 81, 80] }), result(2, 2, 3, { duration: [81.5, 80.25, null] })] };
  const t = build(rows, { session_name: 'Qualifying' });
  assert.deepEqual([car(t, 2).q, car(t, 2).time, car(t, 2).gap], [[81.5, 80.25, null], 80.25, 0.25]);
  assert.equal(car(t, 2).pits.length + t.overtakes.length, 0);
});

test('the best lap is official; its number is null when the source lost the lap', () => {
  const rows = { ...two(), session_result: [result(1, 1, 3, { duration: 79.5 })] };
  assert.deepEqual(car(build(rows, { session_name: 'Practice 1' }), 1).best, { lap: null, time: 79.5 });
});

test('in a race the best lap is the quickest that was not deleted', () => {
  const rows = { ...two(), race_control: [says(200, 'CAR 1 (AAA) LAP DELETED - TRACK LIMITS AT TURN 4 LAP 2 14:03:11')] };
  assert.deepEqual(car(build(rows), 1).best, { lap: 3, time: 80 });
});

test('the championship after a race follows from the official result', () => {
  const row = (num, before, after) => ({ session_key: 100, driver_number: num, position_start: before[0], points_start: before[1], position_current: after[0], points_current: after[1] });
  // The source saw car 2 in front, before the penalty.
  const t = build({ ...two(), championship_drivers: [row(1, [2, 10], [2, 28]), row(2, [1, 12], [1, 37])] });
  assert.deepEqual(car(t, 1).champ, { before: [2, 10], after: [1, 35] });
  assert.deepEqual(car(t, 2).champ, { before: [1, 12], after: [2, 30] });
});

test('points that are missing in the result follow from the place', () => {
  const points = (first, second, over) => {
    const rows = two();
    rows.session_result[0].points = first;
    rows.session_result[1].points = second;
    // Car 2 has the fastest lap, worth a point until 2024.
    rows.laps.find((l) => l.driver_number === 2 && l.lap_number === 2).lap_duration = 79;
    return build(rows, over).drivers.map((d) => d.points);
  };
  assert.deepEqual(points(25, 0, { year: 2023 }), [25, 19]);
  assert.deepEqual(points(25, 0, { year: 2025 }), [25, 18]);
  // A race that was cut short.
  assert.deepEqual(points(13, 10, { year: 2025 }), [13, 10]);
});

// Overtakes, messages, the rest

const passed = (at, by, on) => ({ session_key: 100, date: when(at), overtaking_driver_number: by, overtaken_driver_number: on, position: 1 });
/** Car 2 goes past car 1 on lap 2 or 3. */
const duel = (over = {}) => ({ ...two(), laps: [...laps(1, [90, 82, 82, 82]), ...laps(2, [91, 80, 82, 82])], overtakes: [passed(130, 2, 1)], ...over });

test('a pass on the road counts when it lasted to the end of the lap', () => {
  assert.deepEqual(build(duel()).overtakes, [{ at: 130, lap: 2, by: 2, on: 1, pos: 1, track: true }]);
});

test('to and fro on one lap is one pass, and a jump of the feed is none', () => {
  assert.deepEqual(build(duel({ overtakes: [passed(110, 2, 1), passed(120, 1, 2), passed(130, 2, 1)] })).overtakes.map((o) => o.at), [130]);
  assert.deepEqual(build(duel({ overtakes: [passed(200, 1, 2)] })).overtakes, []);
});

test('no pass on the road: under the safety car, or with a car in the pits', () => {
  const neutral = duel({ race_control: [says(100, 'SAFETY CAR DEPLOYED'), track(140, 'CLEAR', 'TRACK CLEAR')] });
  assert.deepEqual(build(neutral).overtakes.map((o) => o.track), [false]);
  assert.deepEqual(build(duel({ pit: [pit(1, 2, 172, 20, 2.5)] })).overtakes.map((o) => o.track), [false]);
});

test('messages: the text of the source, sorted, without those of other races', () => {
  const list = build({
    ...two(),
    race_control: [
      says(50, 'FIA STEWARDS: 5 SECOND TIME PENALTY FOR CAR 2 (BBB) - SPEEDING IN THE PIT LANE'),
      says(40, 'TURN 1 INCIDENT INVOLVING CARS 1 (AAA) AND 2 (BBB) NOTED - CAUSING A COLLISION'),
      says(60, 'CAR 1 (AAA) LAP DELETED - TRACK LIMITS AT TURN 4 LAP 2 14:03:11'),
      says(70, 'VSC ENDING', { category: 'SafetyCar' }),
      track(80, 'GREEN', 'GREEN LIGHT - PIT EXIT OPEN'),
      says(85, 'RED FLAG - RACE SUSPENDED'),
      says(90, 'RISK OF RAIN FOR F1 RACE IS 10%'),
      says(95, 'SESSION FINISHED', { category: 'SessionStatus' }),
      says(99, 'CAR 1 (XYZ) LAP DELETED - TRACK LIMITS'),
    ],
  }).messages;
  assert.deepEqual(list.map((m) => m.kind), ['investigation', 'penalty', 'deleted', 'sc', 'flag', 'flag', 'other', 'status']);
  assert.deepEqual(list.slice(0, 3).map((m) => m.num), [null, 2, 1]);
  assert.deepEqual(list[1], { at: 50, lap: 1, kind: 'penalty', num: 2, text: 'FIA STEWARDS: 5 SECOND TIME PENALTY FOR CAR 2 (BBB) - SPEEDING IN THE PIT LANE' });
});

test('weather and radio in seconds after the start', () => {
  const t = build({
    ...two(),
    weather: [{ session_key: 100, date: when(60), air_temperature: 20.5, track_temperature: 31, humidity: 50, wind_speed: 2.1, rainfall: 0 },
      { session_key: 100, date: when(-0.04), air_temperature: 20, track_temperature: 30, humidity: 51, wind_speed: 2, rainfall: 1 }],
    team_radio: [{ session_key: 100, date: when(100), driver_number: 2, recording_url: 'https://example.org/a.mp3' }],
  });
  assert.deepEqual(t.weather, { at: [0, 60], air: [20, 20.5], track: [30, 31], hum: [51, 50], wind: [2, 2.1], rain: [1, 0] });
  assert.ok(!Object.is(t.weather.at[0], -0));
  assert.deepEqual(t.radio, [{ at: 100, lap: 2, num: 2, url: 'https://example.org/a.mp3' }]);
});

test('a track temperature that cannot be is null, and so are all from a sensor that keeps jumping', () => {
  const track = (...values) => build({ ...two(), weather: values.map((v, i) => ({ session_key: 100, date: when(i * 60), air_temperature: 26, track_temperature: v })) }).weather.track;
  assert.deepEqual(track(47.7, 46.6, 0, 47.3, -16.5, 47.6), [47.7, 46.6, null, 47.3, null, 47.6]);
  assert.deepEqual(track(50, 43, 36, 30, 29.5), [50, 43, 36, 30, 29.5]);
  assert.deepEqual(track(23, 36, 23, 34, 20, 36), [null, null, null, null, null, null]);
});

test('"has" lists only what is there', () => {
  assert.deepEqual(build(two()).has, ['laps', 'trap', 'positions']);
  // Messages without a flag say that there was none.
  assert.deepEqual(build({ ...two(), race_control: [says(1, 'DRS ENABLED')] }).has, ['laps', 'trap', 'positions', 'flags', 'messages']);
  assert.deepEqual(build({}).has, []);
});
