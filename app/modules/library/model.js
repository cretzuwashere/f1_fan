// What the page "Sessions" knows without drawing anything.
import { trackId } from '../../core/data.js';

/** Small letters without accents: "São Paulo" is found by "sao". */
export const fold = (text) => String(text ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

const byFit = (p, q) => q.fit - p.fit || q.races.length - p.races.length;
const span = (races) => ({ from: Math.min(...races.map((race) => race.y)), to: Math.max(...races.map((race) => race.y)) });

function grouped(races, keyOf) {
  const groups = new Map();
  for (const race of races) groups.set(keyOf(race), [...(groups.get(keyOf(race)) || []), race]);
  return groups;
}

/**
 * Tracks and Grands Prix that fit the words, and single races when a year is among them:
 * "monza", "austrian", "spa 1998".
 */
export function search(history, text) {
  const words = fold(text).split(/\s+/).filter(Boolean);
  const years = words.filter((word) => /^(19|20)\d\d$/.test(word)).map(Number);
  const rest = words.filter((word) => !/^(19|20)\d\d$/.test(word));
  if (!words.length) return null;
  const inAll = (texts) => { const all = fold(texts.join(' ')); return rest.every((word) => all.includes(word)); };
  const circuitTexts = (id) => [id, ...(history.circuits?.[id] || [])];
  // "spa" is Spa before it is Spanish.
  const whole = (texts) => { const all = fold(texts.join(' ')).split(/[^a-z0-9]+/); return rest.filter((word) => all.includes(word)).length; };

  if (years.length) {
    const races = history.races.filter((race) => years.includes(race.y) && inAll([race.name, ...circuitTexts(race.c)]))
      .map((race) => ({ race, fit: whole([race.name, ...circuitTexts(race.c)]) })).sort((p, q) => q.fit - p.fit).map(({ race }) => race);
    return { tracks: [], names: [], races, year: rest.length ? null : years[0] };
  }
  const tracks = [...grouped(history.races, (race) => race.c)]
    .filter(([id]) => inAll(circuitTexts(id)))
    .map(([id, races]) => ({ id, races, name: history.circuits?.[id]?.[0] ?? id, fit: whole(circuitTexts(id)), ...span(races) })).sort(byFit);
  const names = [...grouped(history.races, (race) => race.name)]
    .filter(([name]) => inAll([name]))
    .map(([name, races]) => ({ name, races, fit: whole([name]), ...span(races) })).sort(byFit);
  return { tracks, names, races: [], year: null };
}

/** Races on one track, newest first. */
export const racesAt = (history, track) => history.races.filter((race) => race.c === track).sort((p, q) => q.y - p.y || q.r - p.r);

export const itemsOf = (year, meeting, wanted = () => true) => meeting.sessions.filter(wanted)
  .map((session) => ({ key: session.key, type: session.type, year, meeting: meeting.meeting, name: meeting.name }));

/** The weekend that holds a session, else the one with a name or on a track, else null. */
export function weekendOf(meetings, { s, track, gp }) {
  return meetings.find((meeting) => meeting.sessions.some((session) => session.key === s))
    || meetings.find((meeting) => gp && meeting.name === gp)
    || meetings.find((meeting) => track && meeting.round !== null && trackId(meeting.circuit) === track) || null;
}

/** The same session on the same track in another year. Two races on one track in a year: the same name wins. */
export function twin(meetings, meeting, type) {
  const here = meetings.filter((other) => trackId(other.circuit) === trackId(meeting.circuit)
    && other.sessions.some((session) => session.type === type) && (type === 'T' || other.round !== null));
  const best = here.find((other) => other.name === meeting.name) || here[0];
  return best?.sessions.find((session) => session.type === type) ?? null;
}

/** The first weekend a reader sees: the last one that was held. */
export function lastHeld(meetings, now) {
  const held = meetings.filter((meeting) => Date.parse(meeting.date) <= now);
  return held.at(-1) || meetings[0] || null;
}

/** 1 sesiune, 2 sesiuni, 20 de sesiuni: Romanian wants "de" from 20 on, except after 01 to 19. */
export function count(lang, n, words) {
  const [one, many] = words[lang] || words.en;
  if (n === 1) return `1 ${one}`;
  const rest = n % 100;
  return lang === 'ro' && n !== 0 && (rest === 0 || rest >= 20) ? `${n} de ${many}` : `${n} ${many}`;
}

export function size(bytes) {
  return bytes >= 1e6 ? `${(bytes / 1e6).toFixed(1)} MB` : `${Math.max(bytes ? 1 : 0, Math.round(bytes / 1000))} KB`;
}
