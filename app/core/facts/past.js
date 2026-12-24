// data/history.json made ready for questions: who won when, where and for whom. Pure.
import { say } from './words.js';

/** Names of tracks as people say them; the source has the nearest town, or a whole state. */
const PLACES = {
  monaco: 'Monaco', marina_bay: 'Singapore', catalunya: 'Barcelona', hungaroring: 'Hungaroring', interlagos: 'Interlagos',
  nurburgring: 'Nürburgring', sebring: 'Sebring', riverside: 'Riverside', watkins_glen: 'Watkins Glen', george: 'East London',
  brands_hatch: 'Brands Hatch', zeltweg: 'Zeltweg', kyalami: 'Kyalami', mosport: 'Mosport', tremblant: 'Mont-Tremblant',
  jarama: 'Jarama', montjuic: 'Montjuïc', pedralbes: 'Pedralbes', ricard: 'Paul Ricard', nivelles: 'Nivelles', zolder: 'Zolder',
  long_beach: 'Long Beach', las_vegas: 'Las Vegas', fuji: 'Fuji', jerez: 'Jerez', magny_cours: 'Magny-Cours', donington: 'Donington',
  essarts: 'Rouen', aintree: 'Aintree', avus: 'AVUS', monsanto: 'Monsanto', boavista: 'Porto', buddh: 'Buddh', yeongam: 'Yeongam',
};

/** Cars with bought engines count for the team that built them: "brabham-climax" is a Brabham. */
export function teamBase(id) {
  const first = String(id).split('-')[0];
  return first === 'lotus' ? 'team_lotus' : first;
}
const TEAM_NAMES = { alpine: 'Alpine', rb: 'RB', eagle: 'Eagle', team_lotus: 'Lotus' };

export const simple = (name) => String(name ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

const cache = new WeakMap();

export function readHistory(history) {
  if (!history?.races?.length) return null;
  if (!cache.has(history)) cache.set(history, build(history));
  return cache.get(history);
}

function build(history) {
  const races = history.races.map((race, i) => ({ ...race, i, team: teamBase(race.team) }));
  const group = (keysOf) => {
    const map = new Map();
    for (const race of races) for (const key of new Set(keysOf(race))) {
      if (!map.has(key)) map.set(key, []);
      map.get(key).push(race.i);
    }
    return map;
  };
  const winnersOf = (race) => [race.win, race.shared].filter(Boolean);
  const people = Object.entries(history.drivers).map(([id, name]) => ({ id, words: simple(name).split(/[\s-]+/) }));
  const H = {
    history, races, first: races[0].y, last: races.at(-1).y,
    wins: group(winnersOf), poles: group((race) => [race.pole].filter(Boolean)), podiums: group((race) => race.podium.filter(Boolean)),
    teams: group((race) => [race.team]), circuits: group((race) => [race.c]), years: group((race) => [race.y]),
    winnersOf,
    driver: (id) => history.drivers[id] ?? id,
    team: (id) => TEAM_NAMES[id] ?? history.teams[id] ?? id,
    place: (id) => PLACES[id] ?? history.circuits?.[id]?.[2] ?? id,
    /** "Monza 1971", the shortest name of a race; with its full name where a track had two races that year. */
    label: (race) => `${H.place(race.c)} ${race.y}${H.circuits.get(race.c).filter((i) => races[i].y === race.y).length > 1 ? ` (${race.name})` : ''}`,
    /** The id of a driver named by another source: "Kimi Antonelli" is "Andrea Kimi Antonelli" here. */
    find(name) {
      const words = simple(name).split(/[\s-]+/);
      const found = people.filter((one) => words.every((word) => one.words.includes(word)));
      return found.length === 1 ? found[0].id : found.find((one) => one.words.length === words.length)?.id ?? null;
    },
    at: (y, r) => races.find((race) => race.y === y && race.r === r) ?? null,
  };
  return H;
}

/** How many entries of a list of race numbers are not after race i. */
export const until = (list, i) => (list ?? []).filter((k) => k <= i).length;
/** The last race number in the list before i, or null. */
export const before = (list, i) => (list ?? []).filter((k) => k < i).at(-1) ?? null;
export const share = (list, test) => (list.length ? list.filter(test).length / list.length : 0);

/**
 * The data begins in 1950, Grands Prix and their winners do not: Ferrari, Villoresi or Monza have a
 * story from before. Whoever and whatever is there from the first years on gets the span named.
 */
const early = (race) => race.y < 1955;
export const since = (race) => (early(race) ? say(' since 1950', ' din 1950 încoace') : say('', ''));
export const counted = (race) => (early(race) ? say('Counted since 1950.', 'Numărate din 1950 încoace.') : null);

/** Whole years between two dates, as people count birthdays. */
export function yearsBetween(a, b) {
  const [p, q] = [a, b].map((date) => date.split('-').map(Number));
  return q[0] - p[0] - (q[1] < p[1] || (q[1] === p[1] && q[2] < p[2]) ? 1 : 0);
}
export const daysBetween = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);

/** The names of the tracks of today's sources, for a session. */
export function placeOf(timing, H, trackId) {
  const id = trackId(timing.circuit);
  if (H?.circuits.has(id)) return H.place(id);
  return PLACES[id] ?? String(timing.place ?? id).replace(/ (International |Street )?Circuit$/, '');
}
