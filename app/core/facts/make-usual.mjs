// Writes usual.js: how often each kind of fact appears in the sessions of data/, and how large its
// value usually is. The weights of the facts are read from it. Run it again when sessions are added:
//   node app/core/facts/make-usual.mjs
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { collect, summary } from './engine.js';
import { COMPARE, KEYS, PRACTICE, QUALI, RACE, comparable, pairOf } from './index.js';
import { readSession } from './read.js';

const root = new URL('../../../', import.meta.url);
const read = (path) => JSON.parse(readFileSync(new URL(path, root), 'utf8'));
const history = read('data/history.json');
const keypoints = read('data/keypoints.json');
const seasons = new Map(readdirSync(new URL('data/seasons/', root)).map((file) => [Number(file.slice(0, 4)), read(`data/seasons/${file}`)]));
const circuits = new Map();
const circuit = (key) => {
  if (!circuits.has(key)) circuits.set(key, existsSync(new URL(`data/circuits/${key}.json`, root)) ? read(`data/circuits/${key}.json`) : null);
  return circuits.get(key);
};
const sessions = readdirSync(new URL('data/timing/', root)).map((file) => read(`data/timing/${file}`))
  .sort((a, b) => String(a.start).localeCompare(String(b.start)));
const options = (timing) => ({ history, season: seasons.get(timing.year) ?? null, circuit: circuit(timing.circuit) });

const table = {};
const strict = (error, id) => { throw new Error(id, { cause: error }); };

/** One group: the values each maker finds in the inputs. */
function measure(group, makers, inputs) {
  const values = Object.fromEntries(Object.keys(makers).map((id) => [id, []]));
  const known = new Set();
  for (const input of inputs) {
    for (const fact of collect(makers, input, strict)) {
      // Facts that know their own chance need no table.
      if (fact.p !== undefined) known.add(fact.id);
      else values[fact.id].push(fact.value);
    }
  }
  table[group] ??= {};
  for (const [id, list] of Object.entries(values)) if (!known.has(id)) table[group][id] = summary(list, inputs.length);
}

const of = (...types) => sessions.filter((timing) => types.includes(timing.type)).map((timing) => readSession(timing, options(timing)));
measure('R', RACE, of('R'));
measure('S', RACE, of('S'));
measure('Q', QUALI, of('Q'));
measure('SQ', QUALI, of('SQ'));
measure('FP', PRACTICE, of('FP1', 'FP2', 'FP3'));
measure('T', PRACTICE, of('T'));
const timingOf = (row) => sessions.find((timing) => timing.type === 'Q' && timing.year === row.year && timing.circuit === row.circuit);
measure('Q', KEYS, keypoints.sessions.map((row) => ({ row, rows: keypoints.sessions, S: timingOf(row) ? readSession(timingOf(row), options(timingOf(row))) : null, link: null })));

// Every two races (qualifyings) of different years on the same track.
for (const [group, type] of [['compareR', 'R'], ['compareQ', 'Q']]) {
  const list = sessions.filter((timing) => timing.type === type);
  const pairs = list.flatMap((a) => list.filter((b) => b.year > a.year && comparable(a, b)).map((b) => pairOf(a, b, { history, circuit: circuit(a.circuit) })));
  measure(group, COMPARE, pairs);
}

const years = [sessions[0].year, sessions.at(-1).year];
const rows = Object.entries(table).map(([group, kinds]) => `  ${group}: {\n${Object.entries(kinds).map(([id, entry]) => `    '${id}': ${JSON.stringify(entry).replaceAll('"', '')},`).join('\n')}\n  },`);
const text = `// Made by make-usual.mjs from the sessions in data/. Do not edit.
// For each kind of fact: n sessions looked at, k of them had it, and 21 values from the smallest to
// the largest (every 5 %).
export const USUAL = {
  years: [${years.join(', ')}],
${rows.join('\n')}
};
`;
writeFileSync(new URL('usual.js', import.meta.url), text);
console.log(`${fileURLToPath(new URL('usual.js', import.meta.url))}: ${sessions.length} sessions, ${years.join(' to ')}, ${text.length} bytes`);
