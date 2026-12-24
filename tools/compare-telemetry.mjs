// Is app/core/telemetry.js still the same as the Python package? Makes every lap in
// data/sessions again from the raw rows on this PC and compares all fields.
//
//   node tools/compare-telemetry.mjs            all sessions
//   node tools/compare-telemetry.mjs 49 2       circuits 49 and 2 only
//
// Needs .cache/openf1, which `python -m f1fan fetch` fills. Ends with code 1 on a difference.
import fs from 'node:fs';
import zlib from 'node:zlib';
import { buildLap, cornersOf, mapOffset, placeLap } from '../app/core/telemetry.js';

const root = new URL('../', import.meta.url);
const json = (path) => JSON.parse(fs.readFileSync(new URL(path, root), 'utf8'));
const raw = (path) => {
  const url = new URL(`.cache/openf1/${path}.json.gz`, root);
  return fs.existsSync(url) ? JSON.parse(zlib.gunzipSync(fs.readFileSync(url))) : null;
};

/** The laps of a session: a file of its own, or the rows of its whole weekend (as in f1fan/fetch.py). */
const meetings = {};
function lapTable({ year, openf1 }) {
  const own = raw(`${openf1}/laps`);
  if (own) return own;
  meetings[year] ??= new Map((raw(`sessions/${year}`) || []).map((one) => [one.session_key, one.meeting_key]));
  return (raw(`weekends/${meetings[year].get(openf1)}/laps`) || []).filter((row) => row.session_key === openf1);
}

const ARRAYS = ['t', 's', 'v', 'th', 'br', 'g', 'ok'];
const at = (list, share) => [...list].sort((p, q) => p - q)[Math.min(list.length - 1, Math.floor(list.length * share))];

/** Every place where two values differ: [path, ours, theirs]. */
function differences(ours, theirs, path = '') {
  if (ours && theirs && typeof ours === 'object' && typeof theirs === 'object') {
    const names = new Set([...Object.keys(ours), ...Object.keys(theirs)]);
    return [...names].flatMap((name) => differences(ours[name], theirs[name], path ? `${path}.${name}` : name));
  }
  return ours === theirs ? [] : [[path, ours, theirs]];
}

const index = json('data/index.json');
const wanted = process.argv.slice(2);
const totals = { sessions: 0, laps: 0, same: 0, values: 0, skipped: 0 };
const fields = {}; // field -> { count, worst, where }
const problems = [];
const missed = []; // metres beside the sector lines before a lap is tied to them
const rounded = []; // metres between a lap with the exact map offset and one with that of the file
const alone = { found: 0, moved: 0, mistaken: 0, still: 0 }; // the offset seen by a single lap

for (const [key, about] of Object.entries(index.circuits)) {
  if (wanted.length && !wanted.includes(key)) continue;
  const circuit = json(about.file);
  let base = null; // the slow corners of the newest session, as the Python package has them
  let fileBase = null; // the same from the finished file, as the page has them
  const sessions = index.sessions.filter((session) => String(session.circuit) === key)
    .sort((p, q) => q.date.localeCompare(p.date));
  for (const entry of sessions) {
    const file = json(entry.file);
    const table = lapTable(entry);
    const laps = file.laps.flatMap((lap) => {
      const row = table.find((one) => one.driver_number === lap.driver && one.lap_number === lap.lap);
      const [car, location] = ['car_data', 'location'].map((name) => raw(`${entry.openf1}/${name}-${lap.driver}-${lap.lap}`));
      if (!row || !car || !location) return [];
      const sectors = [row.duration_sector_1, row.duration_sector_2, row.duration_sector_3];
      return [{ lap, rows: { car, location }, official: { start: row.date_start, time: row.lap_duration, sectors } }];
    });
    totals.skipped += file.laps.length - laps.length;
    if (!laps.length) { console.log(`${entry.id.padEnd(12)} no raw rows, not compared`); continue; }
    totals.sessions += 1;

    const aside = file.mapShift;
    const turns = laps.map((one) => placeLap(one.rows, one.official, circuit, { ahead: 0, aside })?.corners).filter(Boolean);
    const ahead = base ? mapOffset(turns, base) : 0;
    base ??= turns;
    if (Math.abs(ahead - (file.mapOffset ?? 0)) > 0.051) {
      problems.push(`${entry.id}: map offset ${ahead.toFixed(2)}, in the file ${file.mapOffset ?? 0}`);
    }

    let same = 0;
    let count = 0;
    for (const { lap, rows, official } of laps) {
      const made = buildLap(rows, official, circuit, { lines: file.sectorLines, ahead, aside });
      totals.laps += 1;
      if (!made) { problems.push(`${entry.id} #${lap.driver}: not placed`); continue; }
      const { placing, ...ours } = made;
      const theirs = Object.fromEntries([...ARRAYS, 'lost', 'key'].map((name) => [name, lap[name]]));
      const found = differences(ours, theirs);
      totals.values += ARRAYS.reduce((sum, name) => sum + lap[name].length, 0) + 12 + lap.key.fades.length * 6;
      count += found.length;
      if (!found.length) same += 1;
      for (const [path, mine, his] of found) {
        const field = path.replace(/\d+/g, '#').replace(/([a-z])#$/, '$1');
        const size = typeof mine === 'number' && typeof his === 'number' ? Math.abs(mine - his) : Infinity;
        const seen = fields[field] ??= { count: 0, worst: 0, where: '' };
        seen.count += 1;
        if (size > seen.worst) Object.assign(seen, { worst: size, where: `${entry.id} #${lap.driver} ${path}` });
      }
      if (placing.sectors) missed.push(...placing.sectors.map(Math.abs));

      // The page has only the rounded offset of the file, and in a year without one a single lap.
      if (file.mapOffset) {
        const page = buildLap(rows, official, circuit, { lines: file.sectorLines, ahead: file.mapOffset, aside });
        rounded.push(Math.max(...page.s.map((s, i) => Math.abs(s - lap.s[i]))) * (circuit.length / 10000));
      }
      if (fileBase) {
        const seen = placeLap(rows, official, circuit, { base: fileBase, aside }).line.ahead !== 0;
        if (ahead) { alone.moved += 1; alone.found += seen; } else { alone.still += 1; alone.mistaken += seen; }
      }
    }
    totals.same += same;
    fileBase ??= file.laps.map((lap) => cornersOf(lap, circuit.length));
    console.log(`${entry.id.padEnd(12)} ${about.name.padEnd(20)} ${same}/${laps.length} laps identical, `
      + `${count} values differ${ahead ? `, map ${ahead.toFixed(2)} m ahead` : ''}`);
  }
}

console.log(`\n${totals.sessions} sessions, ${totals.laps} laps (${totals.skipped} without raw rows), `
  + `${totals.same} identical, ${totals.values} values compared`);
for (const [field, { count, worst, where }] of Object.entries(fields)) {
  console.log(`  ${field}: ${count} differ, at most by ${worst} (${where})`);
}
for (const line of problems) console.log(`  ${line}`);
if (missed.length) console.log(`beside the sector lines at first: median ${at(missed, 0.5).toFixed(1)} m, 90 % within ${at(missed, 0.9).toFixed(1)} m`);
if (rounded.length) console.log(`map offset as rounded in the file: places move by at most ${Math.max(...rounded).toFixed(1)} m`);
if (alone.still) {
  console.log(`map offset from one lap alone: found in ${alone.found} of ${alone.moved} laps that have one, `
    + `seen by mistake in ${alone.mistaken} of ${alone.still}`);
}
process.exitCode = Object.keys(fields).length || problems.length ? 1 : 0;
