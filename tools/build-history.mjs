// Makes data/history.json: every Grand Prix since 1950, from Jolpica.
//   node tools/build-history.mjs [--fresh]
// Champions of past years never change, so they are kept from the file that is there already;
// `--fresh` asks for all of them again.
import { readFile, writeFile } from 'node:fs/promises';
import { countryOf, makeJolpica, FIRST_YEAR } from '../app/core/jolpica.js';

const FILE = new URL('../data/history.json', import.meta.url);
const FIRST_TEAM_TITLE = 1958;
// Starting first is having pole, with two exceptions. In Brazil 2022 the grid came from the sprint
// and pole belongs to the fastest in qualifying. And cars shared by drivers in the fifties are
// listed once for each of them, so here is who really set the time.
const POLES = {
  '2022-21': 'kevin_magnussen',
  '1951-4': 'fangio', '1953-8': 'fangio', '1955-1': 'gonzalez', '1956-2': 'fangio', '1957-5': 'moss',
};

const jolpica = makeJolpica({ headers: { 'User-Agent': 'race-history-reader (non-commercial)' } });
const kept = process.argv.includes('--fresh') ? null : await readFile(FILE, 'utf8').then(JSON.parse, () => null);

const races = new Map();
const drivers = {};
const teams = {};
const circuits = {};
const note = (row) => {
  drivers[row.Driver.driverId] = `${row.Driver.givenName} ${row.Driver.familyName}`;
  if (row.Constructor) teams[row.Constructor.constructorId] = row.Constructor.name;
};

const all = (path) => jolpica.pages(path, (data) => data.RaceTable.Races);
for (const place of [1, 2, 3]) {
  for (const race of await all(`results/${place}`)) {
    const id = `${race.season}-${race.round}`;
    if (!races.has(id)) {
      const { circuitId, circuitName, Location } = race.Circuit;
      circuits[circuitId] = [circuitName, countryOf(Location.country), Location.locality];
      races.set(id, {
        y: Number(race.season), r: Number(race.round), name: race.raceName, c: race.Circuit.circuitId,
        d: race.date, win: null, team: null, grid: null, pole: null, podium: [],
      });
    }
    const entry = races.get(id);
    for (const row of race.Results) {
      note(row);
      const driver = row.Driver.driverId;
      if (place === 1 && !entry.win) {
        Object.assign(entry, { win: driver, team: row.Constructor.constructorId, grid: Number(row.grid) || 0 });
      } else if (place === 1 && driver !== entry.win) {
        entry.shared = driver; // three early races were won by two drivers in one car
      }
      if (!entry.podium.includes(driver)) entry.podium.push(driver);
    }
  }
  console.log(`place ${place}: ${races.size} races`);
}

for (const race of await all('grid/1/results')) {
  const id = `${race.season}-${race.round}`;
  const entry = races.get(id);
  if (entry && !entry.pole) { note(race.Results[0]); entry.pole = race.Results[0].Driver.driverId; }
  if (race.Results.length > 1) console.log(`two rows on pole: ${id} ${race.Results.map((row) => row.Driver.driverId)}`);
}
for (const [id, driver] of Object.entries(POLES)) if (races.has(id)) races.get(id).pole = driver;

const list = [...races.values()].sort((p, q) => p.y - q.y || p.r - q.r);
const last = list.at(-1).y;
const champions = { ...kept?.champions };
for (let y = FIRST_YEAR; y <= last; y += 1) {
  if (champions[y] && y < last) continue;
  const first = async (table, field) => (await jolpica.pages(`${y}/${table}/1`, (data) => data.StandingsTable.StandingsLists))[0]?.[field]?.[0];
  const driver = await first('driverstandings', 'DriverStandings');
  const team = y >= FIRST_TEAM_TITLE ? await first('constructorstandings', 'ConstructorStandings') : null;
  if (driver) drivers[driver.Driver.driverId] ??= `${driver.Driver.givenName} ${driver.Driver.familyName}`;
  if (team) teams[team.Constructor.constructorId] ??= team.Constructor.name;
  champions[y] = { driver: driver?.Driver.driverId ?? null, team: team?.Constructor.constructorId ?? null };
}

// One race a line keeps the changes of a new season readable.
const text = [
  '{"schema":1,"source":"Jolpica (https://github.com/jolpica/jolpica-f1), CC BY-NC-SA 4.0","races":[',
  list.map((race) => JSON.stringify(race)).join(',\n'),
  `],\n"drivers":${JSON.stringify(drivers)},\n"teams":${JSON.stringify(teams)},\n"circuits":${JSON.stringify(circuits)},\n"champions":${JSON.stringify(champions)}}\n`,
].join('\n');
await writeFile(FILE, text);
console.log(`${list.length} races, ${FIRST_YEAR} to ${last}, ${Math.round(Buffer.byteLength(text) / 1024)} KB`);
