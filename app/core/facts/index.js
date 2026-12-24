// Fun facts: true sentences worked out of the data, the most surprising first. Pure, no DOM.
//
//   raceFacts(timing, { history, season, circuit })      a race or a sprint
//   sessionFacts(timing, { ..., keypoints })             any session: race, qualifying, practice
//   keyFacts(row, rows, { timing })                      the telemetry of a qualifying
//   seasonFacts(season, { history, previous, year })     a season; `season` may be null before 2023
//   compareFacts(a, b, { history })                      two sessions
//   historyFacts(history, { circuit | driver | team })   since 1950; without a choice the best of all
//
// A fact: { id, weight, text: { en, ro }, detail: { en, ro } | null, link: { id, params } | null,
// about: [driver codes], draw }. `id` is "family.kind" or "family.kind:who". `weight` (0 to 100) says
// how rare the thing is, see engine.js. `draw` describes a small drawing, or is null.
import { COMPARE, comparable, pairOf } from './compare.js';
import { kindOf, run } from './engine.js';
import { DRIVER, TEAM, TRACK, readTopic, topics } from './history.js';
import { KEYS, PRACTICE, QUALI } from './quali.js';
import { finish, lead, place } from './race-order.js';
import { fight, pace, pass } from './race-pace.js';
import { past } from './race-past.js';
import { air, champ, flag, radio, road, stop, tyre } from './race-tech.js';
import { readSession } from './read.js';
import { SEASON, readSeason } from './season.js';

export { GOOD, familyOf, kindOf } from './engine.js';
export { COMPARE, DRIVER, KEYS, PRACTICE, QUALI, SEASON, TEAM, TRACK, comparable, pairOf, topics };

export const RACE = { ...finish, ...lead, ...place, ...pass, ...fight, ...pace, ...stop, ...tyre, ...flag, ...air, ...radio, ...champ, ...road, ...past };

const inOrder = (facts) => facts.sort((a, b) => b.weight - a.weight || a.id.localeCompare(b.id));

export function raceFacts(timing, options = {}, how) {
  return run(RACE, readSession(timing, options), timing.type, how);
}

export function keyFacts(row, rows, { timing = null, ...options } = {}, how) {
  const S = timing && readSession(timing, options);
  return run(KEYS, { row, rows, S, link: { id: 'duel', params: { circuit: row.circuit } } }, 'Q', how);
}

export function sessionFacts(timing, { keypoints = null, ...options } = {}, how) {
  const { type } = timing;
  if (type === 'R' || type === 'S') return raceFacts(timing, options, how);
  if (type === 'Q' || type === 'SQ') {
    const mine = (row) => row.year === timing.year && String(row.circuit) === String(timing.circuit);
    const row = type === 'Q' ? keypoints?.sessions.find(mine) : null;
    const more = row ? keyFacts(row, keypoints.sessions, { timing, ...options }, how) : [];
    return inOrder([...run(QUALI, readSession(timing, options), type, how), ...more]);
  }
  return run(PRACTICE, readSession(timing, options), type === 'T' ? 'T' : 'FP', how);
}

export function seasonFacts(season, options = {}, how) {
  const input = readSeason(season, options);
  return input ? run(SEASON, input, 'season', how) : [];
}

export function compareFacts(a, b, options = {}, how) {
  if (a.key === b.key) return [];
  const group = a.type === 'R' || a.type === 'S' ? 'compareR' : 'compareQ';
  return run(COMPARE, pairOf(a, b, options), group, how);
}

const TOPICS = [['circuit', TRACK, 'circuits'], ['driver', DRIVER, 'drivers'], ['team', TEAM, 'teams']];

// The same story told by the track and by the driver: "most wins at Silverstone" and "won most often at Silverstone".
const STORY = { 'track.king': 'king', 'driver.home': 'king', 'track.unlucky': 'never', 'driver.never': 'never', 'track.deep': 'deep', 'driver.deep': 'deep' };
function storyOf(fact, own) {
  const name = STORY[kindOf(fact)];
  return name ? `${name}:${kindOf(fact).startsWith('track') ? own : fact.link.params.c}` : `${fact.id}:${own}`;
}

export function historyFacts(history, choice = {}, how) {
  const one = TOPICS.find(([name]) => choice[name] !== undefined);
  const about = (makers, topic) => { const input = readTopic(history, topic); return input ? run(makers, input, 'history', how) : []; };
  if (one) return about(one[1], { [one[0]]: choice[one[0]] });
  // Of everything since 1950: the strongest of each kind, two of them where they are equally good.
  const all = topics(history);
  const facts = inOrder(TOPICS.flatMap(([name, makers, list]) => all[list].flatMap(({ id }) => about(makers, { [name]: id })
    .map((fact) => ({ ...fact, id: `${fact.id}:${id}`, story: storyOf(fact, id) })))));
  const count = new Map();
  const told = new Set();
  return facts.filter((fact) => {
    const n = count.get(kindOf(fact)) ?? 0;
    if (n >= 2 || told.has(fact.story)) return false;
    count.set(kindOf(fact), n + 1);
    told.add(fact.story);
    return true;
  }).map(({ story, ...fact }) => fact);
}
