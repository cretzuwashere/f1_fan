// Jolpica (https://github.com/jolpica/jolpica-f1): calendars and results since 1950.
// It has no telemetry, tyres or flags, so a race from here says less than one from OpenF1.
import { makeAsker, SourceError } from './polite.js';

const BASE = 'https://api.jolpi.ca/ergast/f1/';
const PAGE = 100; // the most rows one answer may hold

export const FIRST_YEAR = 1950;
/** From this year on the sessions come from OpenF1. */
export const OPENF1_YEAR = 2023;
const FIRST_LAPS = 1996;
const FIRST_PITS = 2011;
const FIRST_QUALIFYING = 1994;

/** The same track in both sources: OpenF1 number, Jolpica name. */
const CIRCUITS = {
  2: 'silverstone', 4: 'hungaroring', 6: 'imola', 7: 'spa', 9: 'americas', 10: 'albert_park', 12: 'sepang',
  14: 'interlagos', 15: 'catalunya', 19: 'red_bull_ring', 22: 'monaco', 23: 'villeneuve', 39: 'monza', 46: 'suzuka',
  49: 'shanghai', 55: 'zandvoort', 61: 'marina_bay', 63: 'bahrain', 65: 'rodriguez', 70: 'yas_marina', 144: 'baku',
  149: 'jeddah', 150: 'losail', 151: 'miami', 152: 'vegas', 153: 'madring',
};
const NUMBERS = Object.fromEntries(Object.entries(CIRCUITS).map(([number, name]) => [name, Number(number)]));

/** One name for a track in all years, whichever source it came from. */
export const trackId = (circuit) => CIRCUITS[circuit] || String(circuit);
/** The OpenF1 number of a track when it has one, so that a race of 1976 and one of 2026 match. */
export const circuitOf = (name) => NUMBERS[name] ?? name;

// The source has no colours. These are the liveries people remember, light enough for the dark page.
const COLORS = {
  ferrari: '#E8002D', mclaren: '#F47600', williams: '#1868DB', red_bull: '#4781D7', mercedes: '#27F4D2',
  renault: '#F5D414', benetton: '#2FA866', team_lotus: '#C9A54B', lotus_f1: '#C9A54B', jordan: '#EBC94A',
  brabham: '#3C9A6B', tyrrell: '#3F6FD0', brm: '#6E8F6A', cooper: '#4E9C62', ligier: '#4A8BE0', toro_rosso: '#5E7BE0',
  alphatauri: '#8FA6C4', force_india: '#F596C8', racing_point: '#F596C8', aston_martin: '#229971', alpine: '#00A1E8',
  sauber: '#52C46B', alfa: '#B0384A', haas: '#B6BABD', honda: '#E9EDF0', toyota: '#D9434F', bar: '#D5D9DD',
  bmw_sauber: '#6E9BE8', jaguar: '#2E8B57', arrows: '#F08A3C', maserati: '#C2453D', matra: '#3B7BDB', brawn: '#D7F24B',
};
const NEUTRAL = '#8A9199';
/** "brabham-alfa_romeo" is a Brabham with an Alfa engine. */
const colorOf = (team) => COLORS[team] || COLORS[String(team).split('-')[0]] || NEUTRAL;

/** "1:32:50.400", "1:26.8" or "24.599" to seconds. */
export function seconds(text) {
  if (!/^\d+(:\d+)*(\.\d+)?$/.test(text || '')) return null;
  const value = text.split(':').reduce((sum, part) => sum * 60 + Number(part), 0);
  return round(value, 3);
}

const round = (value, digits) => Number(value.toFixed(digits));
const number = (text) => (text === undefined || text === null || text === '' || !Number.isFinite(Number(text)) ? null : Number(text));

export const raceKey = (year, turn) => `h${year}-${turn}`;
export function parseRaceKey(key) {
  const match = /^h(\d{4})-(\d{1,2})$/.exec(key || '');
  return match ? { year: Number(match[1]), round: Number(match[2]) } : null;
}

// Named as OpenF1 names them.
const COUNTRIES = { UK: 'United Kingdom', USA: 'United States', UAE: 'United Arab Emirates', Korea: 'South Korea' };
export const countryOf = (name) => COUNTRIES[name] || name;

// Early races have a day but no hour. A made up one would look like a fact.
const startOf = (race) => (race.time ? `${race.date}T${race.time}` : race.date);

/** One season in the shape of data/calendar.json. */
export function toMeetings(races) {
  return races.map((race) => ({
    meeting: null,
    round: Number(race.round),
    name: race.raceName,
    circuit: circuitOf(race.Circuit.circuitId),
    place: race.Circuit.circuitName,
    country: countryOf(race.Circuit.Location.country),
    date: race.date,
    sessions: [{ key: raceKey(race.season, race.round), type: 'R', start: startOf(race), bundled: false }],
  }));
}

/** The same from data/history.json, which spares the question. Only the hour of the start is missing. */
export function meetingsFromHistory(history, y) {
  return history.races.filter((race) => race.y === y).map((race) => ({
    meeting: null,
    round: race.r,
    name: race.name,
    circuit: circuitOf(race.c),
    place: history.circuits?.[race.c]?.[0] ?? race.c,
    country: history.circuits?.[race.c]?.[1] ?? null,
    date: race.d,
    sessions: [{ key: raceKey(y, race.r), type: 'R', start: race.d, bundled: false }],
  }));
}

function codeOf(driver, taken) {
  const plain = (text) => (text || '').normalize('NFD').replace(/[^a-z]/gi, '').toUpperCase();
  const [given, family] = [plain(driver.givenName), plain(driver.familyName)];
  // The three letters came late. Two Schumachers or Hills in one race still need different ones.
  const options = [driver.code, family.slice(0, 3), given.slice(0, 1) + family.slice(0, 2), given.slice(0, 2) + family.slice(0, 1)];
  const code = options.find((option) => option && !taken.has(option)) || family.slice(0, 3);
  taken.add(code);
  return code;
}

const FINISHED = /^(Finished|Lapped|\+\d+ Laps?)$/;

function statusOf(row) {
  if (/^[DE]$/.test(row.positionText)) return 'dsq';
  if (/^\d+$/.test(row.positionText) && FINISHED.test(row.status)) return 'finished';
  // Lauda gave up at Fuji in 1976 after two laps and is listed as withdrawn; he did start.
  const stayedAway = /^[WF]$/.test(row.positionText) || /^Did not (start|qualify|prequalify)$/i.test(row.status);
  return stayedAway && !number(row.laps) ? 'dns' : 'dnf';
}

function gapOf(row, winner, status) {
  if (row === winner) return 0;
  const behind = /^\+(.+)$/.exec(row.Time?.time || '');
  if (behind && seconds(behind[1]) !== null) return seconds(behind[1]);
  const laps = Number(winner.laps) - Number(row.laps);
  return status === 'finished' && laps > 0 ? `+${laps} LAP${laps > 1 ? 'S' : ''}` : null;
}

const NO_LAPS = () => ({ n: [], t: [], s1: [], s2: [], s3: [], v: [], at: [], pos: [], gap: [], fl: [] });
const FLAG = { OUT: 1, IN: 2, FIRST: 128 }; // the values of LAP in timing.js

/** Lap times by driver. A page of the source can end in the middle of a lap, so laps are put together first. */
function lapTable(laps) {
  const table = new Map();
  for (const lap of laps) {
    for (const row of lap.Timings || []) {
      if (!table.has(row.driverId)) table.set(row.driverId, new Map());
      table.get(row.driverId).set(Number(lap.number), { t: seconds(row.time), pos: number(row.position) });
    }
  }
  // The times of all laps add up to the official race time, so they also tell when each lap began.
  const best = new Map();
  for (const own of table.values()) {
    let at = 0;
    let last = 0;
    for (const [n, lap] of [...own].sort(([p], [q]) => p - q)) {
      if (n !== last + 1) at = null;
      lap.at = at;
      at = at === null || lap.t === null ? null : at + lap.t;
      lap.end = at;
      last = n;
      if (at !== null && at < (best.get(n) ?? Infinity)) best.set(n, at);
    }
  }
  for (const own of table.values()) {
    for (const [n, lap] of own) lap.gap = lap.end === null ? null : round(lap.end - best.get(n), 3);
  }
  return table;
}

function lapsOf(own, stops) {
  const lap = NO_LAPS();
  const visits = new Set(stops.map((stop) => stop.lap));
  for (const [n, row] of [...(own || [])].sort(([p], [q]) => p - q)) {
    lap.n.push(n);
    lap.t.push(row.t);
    for (const field of ['s1', 's2', 's3', 'v']) lap[field].push(null);
    lap.at.push(row.at === null ? null : round(row.at, 1));
    lap.pos.push(row.pos);
    lap.gap.push(row.gap);
    lap.fl.push((visits.has(n - 1) ? FLAG.OUT : 0) + (visits.has(n) ? FLAG.IN : 0) + (n === 1 ? FLAG.FIRST : 0));
  }
  return lap;
}

/** A race before 2023 in the timing format, from the rows of the source. */
export function buildHistoric({ race, qualifying = [], laps = [], pits = [] }) {
  const rows = race.Results || [];
  const winner = rows.find((row) => row.positionText === '1') || rows[0];
  const table = lapTable(laps);
  const times = new Map(qualifying.map((row) => [row.Driver.driverId, ['Q1', 'Q2', 'Q3'].map((part) => seconds(row[part]))]));
  const codes = new Set();
  // Real codes first, so that a made up one never takes the letters of somebody who has them.
  const byCode = new Map([...rows].sort((p, q) => Number(!p.Driver.code) - Number(!q.Driver.code))
    .map((row) => [row, codeOf(row.Driver, codes)]));

  const drivers = rows.map((row) => {
    const id = row.Driver.driverId;
    const status = statusOf(row);
    const stops = pits.filter((stop) => stop.driverId === id)
      .map((stop) => ({ lap: Number(stop.lap), lane: seconds(stop.duration), stop: null, at: null }));
    const lap = lapsOf(table.get(id), stops);
    const fastest = seconds(row.FastestLap?.Time?.time);
    const known = lap.t.map((t, i) => ({ lap: lap.n[i], time: t })).filter((entry) => entry.time !== null);
    return {
      num: number(row.number),
      code: byCode.get(row),
      name: `${row.Driver.givenName} ${row.Driver.familyName}`,
      team: row.Constructor?.name ?? null,
      color: colorOf(row.Constructor?.constructorId),
      pos: /^\d+$/.test(row.positionText) ? Number(row.positionText) : null,
      grid: status === 'dns' ? null : number(row.grid),
      points: number(row.points),
      status,
      // "Gearbox", "Oil leak": half of the story of an old race.
      reason: FINISHED.test(row.status) ? null : row.status,
      done: number(row.laps),
      time: row.Time?.millis ? Number(row.Time.millis) / 1000 : null,
      gap: gapOf(row, winner, status),
      best: fastest !== null ? { lap: number(row.FastestLap.lap), time: fastest }
        : known.reduce((least, entry) => (!least || entry.time < least.time ? entry : least), null),
      ...(times.has(id) && { q: times.get(id) }),
      lap,
      stints: [],
      pits: stops,
      champ: null,
    };
  });
  const place = (driver) => driver.pos ?? 999;
  drivers.sort((p, q) => place(p) - place(q) || (q.done ?? 0) - (p.done ?? 0));

  const teams = [...new Map(drivers.filter((driver) => driver.team).map(({ team, color }) => [team, { name: team, color, champ: null }])).values()];
  const [meeting] = toMeetings([race]);
  return {
    schema: 1,
    key: meeting.sessions[0].key,
    source: 'jolpica',
    year: Number(race.season),
    type: 'R',
    round: meeting.round,
    meeting: null,
    name: meeting.name,
    circuit: meeting.circuit,
    place: meeting.place,
    country: meeting.country,
    date: meeting.date,
    start: meeting.sessions[0].start,
    t0: null,
    laps: number(winner?.laps),
    has: [
      table.size && 'laps', table.size && 'positions', pits.length && 'pits',
      drivers.some((driver) => driver.grid) && 'grid', times.size && 'quali',
    ].filter(Boolean),
    drivers,
    teams,
    flags: [],
    messages: [],
    weather: { at: [], air: [], track: [], hum: [], wind: [], rain: [] },
    overtakes: [],
    radio: [],
  };
}

export function makeJolpica(options = {}) {
  // Its limits are 4 requests a second and 500 an hour.
  const source = makeAsker({ name: 'jolpica', base: BASE, gap: 260, limits: [[480, 3600000]], ...options });

  /** All rows of a table that may be longer than one page. `pick` finds them in an answer. */
  async function pages(path, pick, { signal, onPage } = {}) {
    const rows = [];
    for (let offset = 0, total = 1; offset < total; offset += PAGE) {
      const wait = onPage && ((ms) => onPage({ offset, total, wait: Math.ceil(ms / 1000) }));
      const answer = await source.ask(`${path}.json?limit=${PAGE}&offset=${offset}`, { signal, onWait: wait });
      if (!answer) return rows;
      total = Number(answer.MRData.total);
      rows.push(...pick(answer.MRData));
      onPage?.({ offset: offset + PAGE, total, wait: 0 });
    }
    return rows;
  }

  const inRace = (field) => (data) => data.RaceTable.Races[0]?.[field] || [];

  return {
    estimate: source.estimate,
    pages,
    async year(y, { signal } = {}) {
      return toMeetings(await pages(String(y), (data) => data.RaceTable.Races, { signal }));
    },
    /** One race before 2023, put together from two to seventeen answers. */
    async race(year, turn, { onProgress, signal } = {}) {
      const path = `${year}/${turn}`;
      let done = 0;
      let total = questions(year);
      const step = (text) => ({ offset, total: rows, wait }) => {
        if (text === TEXT.laps) total = Math.max(total, done + Math.ceil((rows - offset) / PAGE) + (year >= FIRST_PITS ? 1 : 0));
        if (!wait) done += 1;
        onProgress?.({ done: Math.min(done, total), total, wait, text });
      };
      const [race] = await pages(`${path}/results`, (data) => data.RaceTable.Races, { signal, onPage: step(TEXT.results) });
      if (!race?.Results?.length) throw new SourceError(`no results for ${path}`, 404);
      const ask = (from, table, field, text) => (year >= from
        ? pages(`${path}/${table}`, inRace(field), { signal, onPage: step(text) }) : []);
      const qualifying = await ask(FIRST_QUALIFYING, 'qualifying', 'QualifyingResults', TEXT.qualifying);
      const laps = await ask(FIRST_LAPS, 'laps', 'Laps', TEXT.laps);
      const pits = await ask(FIRST_PITS, 'pitstops', 'PitStops', TEXT.pits);
      return buildHistoric({ race, qualifying, laps, pits });
    },
  };
}

const TEXT = {
  results: { en: 'results', ro: 'rezultate' },
  qualifying: { en: 'qualifying', ro: 'calificări' },
  laps: { en: 'laps', ro: 'tururi' },
  pits: { en: 'pit stops', ro: 'opriri la boxe' },
};

/** How many questions a race costs: about 1,100 rows of laps in a modern one. */
export const questions = (year) =>
  1 + (year >= FIRST_QUALIFYING ? 1 : 0) + (year >= FIRST_LAPS ? 11 : 0) + (year >= FIRST_PITS ? 1 : 0);
