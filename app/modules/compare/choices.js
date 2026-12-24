// What can be chosen: every session of every track since 1950, and the way from one to another. No DOM here.
import { raceKey, trackId } from '../../core/data.js';

const FIRST_OPENF1 = 2023;
const ORDER = ['T', 'FP1', 'FP2', 'FP3', 'SQ', 'S', 'Q', 'R'];
const byTime = (p, q) => q.year - p.year || String(q.start).localeCompare(String(p.start)) || ORDER.indexOf(q.type) - ORDER.indexOf(p.type);

/** "Autódromo do Estoril" is found under E. */
export const shortName = (name) => String(name)
  .replace(/^(Autódromo|Autodromo|Circuito|Circuit)( Internacional| Internazionale)?( de Nevers)?( do| del| de| da)? /i, '')
  .replace(/ (International |Street |Grand Prix )?Circuit$/i, '');

/**
 * All sessions by track: Map of id -> { id, name, country, now, sessions }, the sessions newest first
 * as { key, year, type, name, date, start, round, track }. `key` is null for a race since 2023 of a
 * year whose calendar is not here yet. `years` holds the meetings of the years that are known.
 */
export function catalogue({ history, years = {}, circuits = {} }) {
  const tracks = new Map();
  const names = new Map(Object.entries(circuits).map(([number, circuit]) => [trackId(number), circuit]));
  const track = (id, meeting) => {
    if (!tracks.has(id)) {
      const old = history?.circuits?.[id];
      tracks.set(id, {
        id,
        name: shortName(names.get(id)?.name ?? old?.[0] ?? meeting?.place ?? id),
        country: old?.[1] ?? names.get(id)?.country ?? meeting?.country ?? '',
        now: false,
        sessions: [],
      });
    }
    return tracks.get(id);
  };
  for (const [year, meetings] of Object.entries(years)) {
    for (const meeting of meetings) {
      const own = track(trackId(meeting.circuit), meeting);
      for (const session of meeting.sessions) {
        own.sessions.push({
          key: String(session.key), year: Number(year), type: session.type, name: meeting.name, track: own.id,
          date: session.type === 'R' ? meeting.date : String(session.start).slice(0, 10), start: session.start, round: meeting.round,
          weekend: `${year}/${meeting.meeting ?? meeting.round}`, bundled: Boolean(session.bundled),
        });
      }
    }
  }
  for (const race of history?.races || []) {
    if (years[race.y]) continue;
    const own = track(race.c);
    own.sessions.push({
      key: race.y < FIRST_OPENF1 ? raceKey(race.y, race.r) : null, year: race.y, type: 'R', name: race.name, track: own.id,
      date: race.d, start: race.d, round: race.r, weekend: `${race.y}/${race.r}`, bundled: false,
    });
  }
  const last = Math.max(...[...tracks.values()].flatMap((own) => own.sessions.map((session) => session.year)));
  for (const own of tracks.values()) {
    own.sessions.sort(byTime);
    own.now = own.sessions[0].year >= last - 1;
  }
  return tracks;
}

export function findSession(tracks, key) {
  if (!key) return null;
  for (const own of tracks.values()) {
    const session = own.sessions.find((one) => one.key === String(key));
    if (session) return session;
  }
  return null;
}

export const yearsOf = (own) => [...new Set(own.sessions.map((session) => session.year))];

/** The same kind of session of a year on a track; else the race, else the last one. The same Grand Prix first. */
export function sameKind(own, year, type, name) {
  const there = own.sessions.filter((session) => session.year === year);
  const kind = there.filter((session) => session.type === type);
  return kind.find((session) => session.name === name) || kind[0] || there.find((session) => session.type === 'R') || there[0] || null;
}

/** The nearest session of the same kind on the same track, a step of -1 back or 1 forward in years. */
export function neighbour(tracks, session, step) {
  const own = tracks.get(session.track);
  const years = yearsOf(own).filter((year) => (step < 0 ? year < session.year : year > session.year)
    && own.sessions.some((other) => other.year === year && other.type === session.type));
  const year = step < 0 ? years[0] : years.at(-1);
  return year === undefined ? null : sameKind(own, year, session.type, session.name);
}

/** Another session of the same weekend. */
export const inWeekend = (tracks, session, type) => tracks.get(session.track).sessions
  .find((other) => other.weekend === session.weekend && other.type === type && other.key) || null;

/** The session that set the grid of a race or a sprint. */
export const gridSession = (tracks, session) => ({ R: 'Q', S: 'SQ' }[session.type]
  ? inWeekend(tracks, session, { R: 'Q', S: 'SQ' }[session.type]) : null);

/** The newest race with the same race of an earlier year, those that open at once before the others. */
export function defaultPair(tracks) {
  const races = [...tracks.values()].flatMap((own) => own.sessions).filter((session) => session.type === 'R' && session.key).sort(byTime);
  const pairs = races.map((b) => ({ a: neighbour(tracks, b, -1), b })).filter(({ a }) => a?.key);
  return pairs.find(({ a, b }) => a.bundled && b.bundled) || pairs[0] || null;
}

/** The session of a track nearest to `session`: the same kind first, then the year. */
export function moveTo(own, session) {
  const years = yearsOf(own);
  const fit = years.filter((year) => own.sessions.some((other) => other.year === year && other.type === session.type));
  // Years are newest first, so of two that are equally near the newer one wins.
  const year = (fit.length ? fit : years).reduce((best, one) => (Math.abs(one - session.year) < Math.abs(best - session.year) ? one : best));
  return sameKind(own, year, session.type, session.name);
}

/** Both sides on another track: the same years where they exist, else the nearest one and the one before it. */
export function pairOn(tracks, own, { a, b }) {
  const nextB = moveTo(own, b);
  if (a.key === b.key) return { a: nextB, b: nextB };
  const nextA = moveTo(own, a);
  if (nextA !== nextB) return { a: nextA, b: nextB };
  const older = neighbour(tracks, nextB, -1);
  const newer = neighbour(tracks, nextB, 1);
  return older ? { a: older, b: nextB } : newer ? { a: nextB, b: newer } : { a: nextB, b: nextB };
}