// node tools/fetch-jolpica.mjs [2025/6:laps,pitstops 2023/1:pitstops ...]
// Keeps tables of Jolpica in .cache/jolpica, one file for a race. Without arguments: everything that
// tools/holes.mjs names, about 90 questions the first time. What is there already is not asked again.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync, gzipSync } from 'node:zlib';
import { makeJolpica } from '../app/core/jolpica.js';
import { HOLES } from './holes.mjs';

const CACHE = join(dirname(fileURLToPath(import.meta.url)), '..', '.cache', 'jolpica');
const FIELDS = { results: 'Results', pitstops: 'PitStops', laps: 'Laps' };

const args = process.argv.slice(2);
const wanted = args.length ? args.map((arg) => arg.split(':')).map(([race, tables]) => [race, tables?.split(',') ?? []])
  : Object.entries(HOLES);
const fits = ([race, tables]) => /^\d{4}\/\d{1,2}$/.test(race) && tables.length && tables.every((t) => FIELDS[t.split('/')[0]]);
if (!wanted.every(fits)) {
  console.error('usage: node tools/fetch-jolpica.mjs [2025/6:laps,pitstops 2024/8:laps/1]');
  process.exit(1);
}

// The source answers 403 to programs that do not say what they are.
const jolpica = makeJolpica({ headers: { 'User-Agent': 'race-history-reader (non-commercial)' } });
mkdirSync(CACHE, { recursive: true });

for (const [race, tables] of wanted) {
  const file = join(CACHE, `${race.replace('/', '-')}.json.gz`);
  const kept = existsSync(file) ? JSON.parse(gunzipSync(readFileSync(file))) : {};
  // The results tell which number a driver had.
  const missing = ['results', ...tables].filter((table) => !kept[table]);
  for (const table of missing) {
    const field = FIELDS[table.split('/')[0]];
    kept[table] = await jolpica.pages(`${race}/${table}`, (data) => data.RaceTable.Races[0]?.[field] ?? []);
    if (!kept[table].length) throw new Error(`${race}: Jolpica has no ${table}`);
  }
  if (missing.length) writeFileSync(file, gzipSync(JSON.stringify(kept)));
  console.log(`${race}: ${tables.join(', ')} ${missing.length ? 'fetched' : 'was there'}`);
}
