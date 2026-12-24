// Runs the makers of facts and says how surprising each fact is. Pure.
//
// A maker is a function that looks at one thing (a race, a season, ...) and returns nothing, one
// raw fact or several: { value, side, text, detail, link, about, draw, mark }.
//
// The weight never belongs to a kind of fact. It comes from p, the share of all races (seasons,
// circuits, ...) in which the same thing was at least as extreme. Either the maker knows p itself,
// counted in the history since 1950, or it gives a `value`, and p is read from USUAL: the values
// the same maker found in every session of data/ (made by make-usual.mjs).
import { USUAL } from './usual.js';

export const QUANTILES = 20;
/** Below this weight something is ordinary: more than half of all races have it. */
export const FLOOR = 20;
/** From here on a fact is worth telling: about one race in five, or fewer, can say the same. */
export const GOOD = 40;

/** p = 1 gives 0, one half 20, one in ten 52, one in a hundred 77, one in a thousand 89. */
export function weightOf(p) {
  return Math.round(100 * (1 - Math.min(1, Math.max(p, 1e-4)) ** 0.32));
}

/** How often a value at least this extreme is met; `side` is 'high' or 'low'. */
export function rarity(entry, value, side = 'high') {
  if (!entry) return null;
  const { n, k, at } = entry;
  // Not seen in any session yet: rarer than one in all of them.
  if (!k) return 1 / (n + 1);
  const last = at.length - 1;
  const list = side === 'high' ? at : [...at].reverse().map((v) => -v);
  const own = side === 'high' ? value : -value;
  const i = list.findIndex((v) => v >= own);
  let tail;
  if (i < 0) tail = 0;
  else if (i === 0) tail = 1;
  else tail = 1 - (i - 1 + (own - list[i - 1]) / ((list[i] - list[i - 1]) || 1)) / last;
  // A record by a hair is no wonder: the closer a value is to the usual one, the less its rank says.
  const usual = at[at.length >> 1];
  const far = usual ? Math.min(1, Math.abs(value - usual) / Math.abs(usual) / 0.3) : 1;
  return (k / n) * Math.max(tail, 1 / (k + 1)) ** far;
}

/** Everything the makers find, not yet graded. One maker that fails must not empty the page. */
export function collect(makers, input, onError = (error, id) => console.error(id, error)) {
  return Object.entries(makers).flatMap(([id, make]) => {
    try {
      return [make(input)].flat().filter(Boolean).map((fact) => ({ id, ...fact }));
    } catch (error) {
      onError(error, id);
      return [];
    }
  });
}

/** The facts of one thing, the strongest first. `group` names the table in USUAL. */
export function run(makers, input, group, { usual = USUAL, floor = FLOOR, onError } = {}) {
  return collect(makers, input, onError)
    .map(({ id, mark, value, side, p, text, detail = null, link = null, about = [], draw = null }) => {
      const chance = p ?? rarity(usual[group]?.[id], value, side) ?? 1;
      return { id: mark ? `${id}:${mark}` : id, weight: weightOf(chance), text, detail, link, about, draw };
    })
    .filter((fact) => fact.weight >= floor)
    .sort((a, b) => b.weight - a.weight || a.id.localeCompare(b.id));
}

/** The middle value of a kind over all sessions of the group: { value, n, from, to }, or null. */
export function typical(group, id, usual = USUAL) {
  const entry = usual[group]?.[id];
  // With holes the median would only speak for the sessions that have the thing.
  if (!entry || entry.k < entry.n * 0.8 || entry.n < 10) return null;
  return { value: entry.at[entry.at.length >> 1], n: entry.n, from: usual.years[0], to: usual.years[1] };
}

/** In how many sessions of the group a kind was found at all. */
export function seen(group, id, usual = USUAL) {
  const entry = usual[group]?.[id];
  return entry && entry.n >= 10 ? { k: entry.k, n: entry.n, from: usual.years[0], to: usual.years[1] } : null;
}

/** What the table keeps of a list of values: how many sessions, how many have one, and the spread. */
export function summary(values, n) {
  const sorted = values.filter((v) => Number.isFinite(v)).sort((a, b) => a - b);
  if (!sorted.length) return { n, k: 0, at: [] };
  const at = Array.from({ length: QUANTILES + 1 }, (_, i) => {
    const place = (i / QUANTILES) * (sorted.length - 1);
    const low = Math.floor(place);
    const value = sorted[low] + (place - low) * ((sorted[low + 1] ?? sorted[low]) - sorted[low]);
    return Number(value.toPrecision(5));
  });
  return { n, k: sorted.length, at };
}

/** `kind` of a fact: its id without the name of who it is about. */
export const kindOf = (fact) => fact.id.split(':')[0];
/** The family, the first word of the id: 'stop', 'tyre', 'past'. */
export const familyOf = (fact) => fact.id.split('.')[0];
