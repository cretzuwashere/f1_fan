// What can be chosen for one side of the duel: a session, a driver, a lap. No DOM here.
import { parseLapRef, tyreOf } from '../../core/sessions.js';
import { LAP } from '../../core/timing.js';

const MARKS = [
  [LAP.FIRST, 'first'], [LAP.IN, 'in'], [LAP.OUT, 'out'], [LAP.RED, 'red'],
  [LAP.SC, 'sc'], [LAP.VSC, 'vsc'], [LAP.YELLOW, 'yellow'], [LAP.DELETED, 'deleted'],
];

// Out laps include the wait in the garage, laps under a red flag the whole break.
const LONGEST = 240;

const ORDER = ['T', 'FP1', 'FP2', 'FP3', 'SQ', 'S', 'Q', 'R'];

/**
 * Every session at a circuit, newest first: { key, id, year, type, date, start, name }. `id`
 * names the file with the official laps, when there is one. Without a calendar the sessions
 * with official laps are all there is.
 */
export function sessionsAt(circuitKey, index, calendar) {
  const found = new Map();
  for (const [year, meetings] of Object.entries(calendar?.years || {})) {
    for (const meeting of meetings) {
      if (String(meeting.circuit) !== String(circuitKey)) continue;
      for (const { key, type, start } of meeting.sessions) {
        found.set(String(key), {
          key: String(key), id: null, year: Number(year), type, start, date: String(start).slice(0, 10), name: meeting.name,
        });
      }
    }
  }
  for (const entry of index.sessions || []) {
    if (String(entry.circuit) !== String(circuitKey)) continue;
    const key = String(entry.openf1);
    const known = found.get(key) || { key, year: entry.year, type: 'Q', start: entry.date, date: entry.date, name: '' };
    found.set(key, { ...known, id: entry.id });
  }
  return [...found.values()].sort((p, q) => q.year - p.year
    || String(q.start).localeCompare(String(p.start)) || ORDER.indexOf(q.type) - ORDER.indexOf(p.type));
}

/**
 * What a link asks for. `9839-4-45` is session, driver and lap; `9839-4` leaves the lap open;
 * `2026-6`, the older form, is the official qualifying lap of that year.
 */
export function parseRef(text) {
  const match = /^(\d{4,6})-(\d{1,3})(?:-(\d{1,3}))?$/.exec(text || '');
  if (!match) return null;
  const old = !match[3] && Number(match[1]) < 2100 ? parseLapRef(text) : null;
  if (old) return { year: old.year, num: old.driver };
  return { key: match[1], num: Number(match[2]), n: match[3] ? Number(match[3]) : null };
}

export const refOf = (lap) => `${lap.openf1}-${lap.driver}-${lap.lap}`;

/** The session a reference means, or null. */
export function sessionOf(sessions, ref) {
  if (!ref) return null;
  if (ref.key) return sessions.find((entry) => entry.key === String(ref.key)) || null;
  return sessions.find((entry) => entry.id && entry.year === ref.year) || null;
}

/** The same kind of session in another year, else qualifying, else the last one of that year. */
export function sameSession(sessions, year, type) {
  const own = sessions.filter((entry) => entry.year === year);
  return own.find((entry) => entry.type === type) || own.find((entry) => entry.type === 'Q') || own[0] || null;
}

/** All laps of a driver for the list: { n, time, compound, age, marks, usable }. */
export function lapRows(driver) {
  const { n = [], t = [], fl = [] } = driver?.lap || {};
  return n.map((number, i) => ({
    n: number,
    time: t[i] ?? null,
    ...tyreOf(driver, number),
    marks: MARKS.filter(([bit]) => fl[i] & bit).map(([, name]) => name),
    usable: t[i] > 0 && t[i] <= LONGEST,
  }));
}

/**
 * The lap that stands for a driver: in qualifying the one that gave the official time, else
 * the fastest that counts.
 */
export function mainLap(driver, type) {
  const rows = lapRows(driver).filter((row) => row.usable);
  const official = ['Q', 'SQ'].includes(type) && driver.time
    ? rows.find((row) => Math.abs(row.time - driver.time) < 0.0015) : null;
  const best = rows.find((row) => row.n === driver.best?.lap);
  const quickest = rows.filter((row) => !row.marks.includes('deleted'))
    .reduce((least, row) => (!least || row.time < least.time ? row : least), null);
  return (official || best || quickest || rows[0])?.n ?? null;
}

/** Drivers with at least one usable lap, in the order of the session. */
export const driversOf = (timing) => (timing?.drivers || []).filter((driver) => lapRows(driver).some((row) => row.usable));

/** Drivers by their fastest lap of the session, fastest first. */
export function byFastest(timing) {
  return driversOf(timing)
    .filter((driver) => driver.best?.time > 0)
    .sort((p, q) => p.best.time - q.best.time);
}

/**
 * Which driver and lap a reference means in a session: { num, n, exact } or null when the
 * session has no lap at all. `model` is { entry, official, timing }: the official laps and the
 * timing, as far as they are known. A reference may give a number (`num`), three letters
 * (`code`, which a driver keeps when the numbers change) or a place among the fastest (`rank`).
 * When nobody is named it is the first one, or the `nth`, leaving out the number `not`: the
 * driver of the other side.
 */
export function pick(model, ref = {}) {
  const { official = [], timing, entry } = model;
  const drivers = driversOf(timing);
  if (Number.isInteger(ref.rank)) {
    const own = byFastest(timing)[ref.rank];
    return own ? { num: own.num, n: own.best.lap, exact: true } : null;
  }
  const wanted = (one, num) => (ref.code ? one.code === ref.code : num === ref.num);
  const lap = official.find((one) => wanted(one, one.driver));
  const driver = drivers.find((one) => wanted(one, one.num));
  if (lap && (ref.n == null || ref.n === lap.lap)) return { num: lap.driver, n: lap.lap, exact: true };
  if (driver) {
    const row = ref.n == null ? null : lapRows(driver).find((one) => one.n === ref.n && one.usable);
    const n = row?.n ?? lap?.lap ?? mainLap(driver, entry.type);
    return { num: driver.num, n, exact: ref.n == null || Boolean(row) };
  }
  if (lap) return { num: lap.driver, n: lap.lap, exact: false };
  const asked = ref.num != null || ref.code != null;
  const first = official.filter((one) => one.driver !== ref.not)[ref.nth ?? 0] || official[0];
  if (first) return { num: first.driver, n: first.lap, exact: !asked };
  const leader = drivers.filter((one) => one.num !== ref.not)[ref.nth ?? 0] || drivers[0];
  return leader ? { num: leader.num, n: mainLap(leader, entry.type), exact: !asked } : null;
}

/** Can the reference be answered from the official laps alone, without the timing? */
export function isOfficial(model, ref = {}) {
  if (Number.isInteger(ref.rank) || !model.official.length) return false;
  if (ref.num == null && ref.code == null) return true;
  const lap = model.official.find((one) => (ref.code ? one.code === ref.code : one.driver === ref.num));
  return Boolean(lap) && (ref.n == null || ref.n === lap.lap);
}
