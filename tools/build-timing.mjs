// node tools/build-timing.mjs [--years 2025 2026]
// Turns the downloaded OpenF1 rows (python -m f1fan weekends) into data/timing, data/calendar.json
// and data/seasons. Same input, same bytes; only files that changed are written.
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';
import { buildSeason, buildYear } from '../app/core/seasons.js';
import { buildTiming } from '../app/core/timing.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const CACHE = join(ROOT, '.cache', 'openf1');
const TABLES = [
  'laps', 'session_result', 'drivers', 'stints', 'pit', 'race_control', 'position', 'weather',
  'overtakes', 'starting_grid', 'team_radio', 'championship_drivers', 'championship_teams',
];

const raw = (path) => join(CACHE, `${path}.json.gz`);
const read = (path) => JSON.parse(gunzipSync(readFileSync(raw(path))));

const counts = { files: 0, written: 0, bytes: 0 };
function write(path, content) {
  const file = join(ROOT, 'data', path);
  const text = JSON.stringify(content) + '\n';
  counts.files++;
  counts.bytes += Buffer.byteLength(text);
  if (existsSync(file) && readFileSync(file, 'utf8') === text) return;
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text);
  counts.written++;
}

const args = process.argv.slice(2);
const wanted = args[0] === '--years' ? args.slice(1) : null;
if (args.length && (!wanted?.length || wanted.some((y) => !/^\d{4}$/.test(y)))) {
  console.error('usage: node tools/build-timing.mjs [--years 2025 2026]');
  process.exit(1);
}

const years = readdirSync(join(CACHE, 'sessions')).map((f) => /^(\d{4})\.json\.gz$/.exec(f)?.[1]).filter(Boolean).sort();
const calendar = { schema: 1, years: {} };

for (const year of years) {
  if (!existsSync(raw(`meetings/${year}`))) continue;
  const meetings = read(`meetings/${year}`);
  const sessions = read(`sessions/${year}`);
  const plan = buildYear(meetings, sessions);

  if (!wanted || wanted.includes(year)) {
    const forSeason = [];
    let left = 0;
    for (const { meeting: key, round, sessions: held } of plan) {
      // The download writes one table after another; a weekend counts once the last one is there.
      if (!TABLES.every((t) => existsSync(raw(`weekends/${key}/${t}`)))) { left++; continue; }
      const rows = Object.fromEntries(TABLES.map((t) => [t, read(`weekends/${key}/${t}`)]));
      const meeting = meetings.find((m) => m.meeting_key === key);
      for (const { key: id, type } of held) {
        const session = sessions.find((s) => String(s.session_key) === id);
        const timing = buildTiming({ session, meeting, round, rows });
        if (!timing.drivers.length) { console.log(`${year} ${meeting.circuit_short_name} ${type}: the source has nothing`); continue; }
        write(`timing/${id}.json`, timing);
        if (['R', 'S', 'Q', 'SQ'].includes(type)) forSeason.push(timing);
      }
    }
    const season = buildSeason(+year, forSeason);
    if (season.rounds.length) write(`seasons/${year}.json`, season);
    console.log(`${year}: ${plan.length - left} of ${plan.length} meetings, ${season.rounds.length} races and sprints`);
  }
  calendar.years[year] = buildYear(meetings, sessions, (key) => existsSync(join(ROOT, 'data', 'timing', `${key}.json`)));
}
write('calendar.json', calendar);
console.log(`${counts.files} files, ${(counts.bytes / 1e6).toFixed(1)} MB, ${counts.written} written`);
