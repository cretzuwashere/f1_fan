// What the page of facts knows without drawing anything: what the address asks for, which fact stands
// in the big place, and which sessions belong together.
import { raceKey, trackId } from '../../core/data.js';
import { GOOD } from '../../core/facts/index.js';

const FIRST_OPENF1 = 2023;

/** The part of the page an address asks for. Without anything it is the newest race. */
export function readMode({ s, a, b, y, c, d, t, h } = {}) {
  if (a && b) return { mode: 'compare', a, b };
  if (s || a || b) return { mode: 'race', s: s || a || b };
  if (y) return { mode: 'season', y: Number(y) };
  if (c) return { mode: 'history', topic: 'circuit', id: c };
  if (d) return { mode: 'history', topic: 'driver', id: d };
  if (t) return { mode: 'history', topic: 'team', id: t };
  if (h) return { mode: 'history', topic: null, id: null };
  return { mode: 'race', s: null };
}

/** How many of the five start lights are on for a weight. */
export const lights = (weight) => 1 + [GOOD, 50, 62, 76].filter((edge) => weight >= edge).length;

/**
 * The facts of the page as a deck: the strongest one is on top, `next()` turns over another one. The
 * stronger a fact, the sooner it comes, and none comes twice before all have been seen.
 */
export function makeDeck(facts, random = Math.random) {
  const good = facts.filter((fact) => fact.weight >= GOOD);
  const pool = good.length >= 3 ? good : facts;
  let lead = facts[0] ?? null;
  let seen = new Set([lead]);
  return {
    get lead() { return lead; },
    more: pool.length > 1,
    next() {
      let left = pool.filter((fact) => !seen.has(fact));
      if (!left.length) {
        seen = new Set([lead]);
        left = pool.filter((fact) => fact !== lead);
      }
      if (!left.length) return lead;
      let at = random() * left.reduce((sum, fact) => sum + fact.weight, 0);
      lead = left.find((fact) => (at -= fact.weight) < 0) ?? left.at(-1);
      seen.add(lead);
      return lead;
    },
  };
}

/** All sessions that came with the app, oldest first: [{ year, meeting, session }]. */
export function bundled(calendar) {
  return Object.entries(calendar?.years ?? {}).flatMap(([year, meetings]) => meetings.flatMap((meeting) => meeting.sessions
    .filter((session) => session.bundled).map((session) => ({ year: Number(year), meeting, session }))))
    .sort((p, q) => String(p.session.start).localeCompare(String(q.session.start)));
}

export const newestRace = (calendar) => bundled(calendar).findLast(({ session }) => session.type === 'R') ?? null;

/**
 * The same kind of session on the same track in the other years, newest first: [{ year, key, name }].
 * Of two Grands Prix on one track in a year the one with the same name is meant.
 */
export function otherYears({ calendar, history, place }) {
  const { year, meeting, session } = place;
  const track = trackId(meeting.circuit);
  const found = new Map();
  for (const [y, meetings] of Object.entries(calendar?.years ?? {})) {
    if (Number(y) === year) continue;
    const same = meetings.filter((one) => one.round !== null && trackId(one.circuit) === track && one.sessions.some((other) => other.type === session.type));
    const twin = same.find((one) => one.name === meeting.name) || same[0];
    if (twin) found.set(Number(y), { year: Number(y), key: twin.sessions.find((one) => one.type === session.type).key, name: twin.name });
  }
  if (session.type === 'R') {
    for (const race of history?.races ?? []) {
      if (race.c !== track || race.y >= FIRST_OPENF1 || race.y === year) continue;
      if (!found.has(race.y) || race.name === meeting.name) found.set(race.y, { year: race.y, key: raceKey(race.y, race.r), name: race.name });
    }
  }
  return [...found.values()].sort((p, q) => q.year - p.year);
}

/** The year to compare with when nobody chose one: the one before, else the one after. */
export const partner = (years, year) => years.find((one) => one.year < year) ?? years.at(-1) ?? null;

/** In another season: the same Grand Prix or track, else the last weekend that was held. */
export function meetingIn(meetings, meeting) {
  return meetings.find((one) => one.round !== null && one.name === meeting?.name)
    || meetings.find((one) => one.round !== null && meeting && trackId(one.circuit) === trackId(meeting.circuit))
    || meetings.at(-1) || null;
}

/** The same kind of session of a weekend, else the race, else the last one. */
export const sessionIn = (meeting, type) => meeting?.sessions.find((one) => one.type === type)
  || meeting?.sessions.find((one) => one.type === 'R') || meeting?.sessions.at(-1) || null;

/** Facts whose drawing another, stronger one has already: the same rows or laps are not shown twice. */
export function twiceDrawn(facts) {
  const seen = new Set();
  return new Set(facts.filter(({ draw }) => {
    if (!draw) return false;
    const data = draw.rows ?? draw.values ?? draw.dots;
    const key = JSON.stringify([draw.type, draw.note, data ? data.slice(0, draw.type === 'bars' ? 3 : undefined).map((row) => (row?.label ? [row.label, row.value, row.on] : row)) : draw]);
    if (seen.has(key)) return true;
    seen.add(key);
    return false;
  }));
}

/** Shares cards between columns so that none gets much longer: always the shortest one is next. */
export function shareOut(heights, columns) {
  const filled = Array(columns).fill(0);
  return heights.map((height) => {
    const at = filled.indexOf(Math.min(...filled));
    filled[at] += height;
    return at;
  });
}
