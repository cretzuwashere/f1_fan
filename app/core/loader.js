// Gets sessions since 2023 from OpenF1, one alone or a whole weekend at once, and the calendars.
import { SourceError } from './polite.js';
import { localDay, sessionType } from './timing.js';

const HOUR = 3600000;

// What buildTiming reads. A question costs the same for one session as for the whole weekend.
const ALWAYS = ['session_result', 'laps', 'drivers', 'stints', 'race_control', 'weather', 'team_radio'];
const RACE_ONLY = ['pit', 'overtakes', 'starting_grid', 'championship_drivers', 'championship_teams'];
const isRace = (type) => type === 'R' || type === 'S';
export const tablesOf = (types) => (types.some(isRace) ? [...ALWAYS, ...RACE_ONLY] : ALWAYS);

const NAMES = {
  session_result: { en: 'results', ro: 'rezultate' },
  laps: { en: 'laps', ro: 'tururi' },
  drivers: { en: 'drivers', ro: 'piloți' },
  stints: { en: 'tyres', ro: 'pneuri' },
  pit: { en: 'pit stops', ro: 'opriri la boxe' },
  race_control: { en: 'flags and messages', ro: 'steaguri și mesaje' },
  weather: { en: 'weather', ro: 'vremea' },
  team_radio: { en: 'team radio', ro: 'radio' },
  overtakes: { en: 'overtakes', ro: 'depășiri' },
  starting_grid: { en: 'grid', ro: 'grila de start' },
  championship_drivers: { en: 'championship', ro: 'campionat' },
  championship_teams: { en: 'championship', ro: 'campionat' },
};

// The grid is kept under the qualifying session, and a driver missing from one list is in another.
const BY_WEEKEND = ['starting_grid', 'drivers'];

/** One season in the shape of data/calendar.json, from the rows of OpenF1. */
export function toCalendar({ sessions, meetings }) {
  const names = new Map(meetings.map((row) => [row.meeting_key, row]));
  const groups = new Map();
  for (const session of [...sessions].sort((p, q) => p.date_start.localeCompare(q.date_start))) {
    if (session.is_cancelled || !sessionType(session, names.get(session.meeting_key))) continue;
    if (!groups.has(session.meeting_key)) groups.set(session.meeting_key, []);
    groups.get(session.meeting_key).push(session);
  }
  let round = 0;
  return [...groups].map(([key, rows]) => {
    const typeOf = (row) => sessionType(row, names.get(key));
    const testing = rows.every((row) => typeOf(row) === 'T');
    if (!testing) round += 1;
    const [first, last] = [rows[0], rows.at(-1)];
    return {
      meeting: key,
      round: testing ? null : round,
      name: names.get(key)?.meeting_name ?? first.circuit_short_name,
      circuit: first.circuit_key,
      place: first.circuit_short_name,
      country: first.country_name,
      date: localDay(last),
      sessions: rows.map((row) => ({
        key: String(row.session_key), type: typeOf(row), start: row.date_start.replace('+00:00', 'Z'), bundled: false,
      })),
    };
  });
}

const LENGTH = { T: 10, R: 3, S: 1.5 }; // hours; the others are done in two
/** Milliseconds after which a session of the calendar is over. */
export const endOf = ({ start, type }) => Date.parse(start) + (LENGTH[type] ?? 2) * HOUR;

export function makeLoader({ openf1, years, build, now = Date.now }) {
  /** `years(y)` gives the raw rows `{ sessions, meetings }` of a season. */
  async function rawOf(meeting, y, signal) {
    const raw = await years(y, { signal });
    return {
      sessions: raw.sessions.filter((row) => row.meeting_key === meeting.meeting),
      meeting: raw.meetings.find((row) => row.meeting_key === meeting.meeting) ?? null,
    };
  }

  /**
   * Sessions of one weekend: `[{ key, timing, final }]`. `final` is false while the source may
   * still add something, so such a session is not to be kept for good.
   */
  async function get({ meeting, y, keys }, { onProgress, signal } = {}) {
    const wanted = meeting.sessions.filter((session) => keys.includes(session.key));
    const tables = tablesOf(wanted.map((session) => session.type));
    const raw = await rawOf(meeting, y, signal);
    const alone = wanted.length === 1;
    const rows = {};
    for (const [done, table] of tables.entries()) {
      const text = NAMES[table];
      const report = (wait) => onProgress?.({ done, total: tables.length, wait, text });
      report(0);
      const query = alone && !BY_WEEKEND.includes(table) ? `session_key=${wanted[0].key}` : `meeting_key=${meeting.meeting}`;
      rows[table] = await openf1.get(`${table}?${query}`, { signal, onProgress: ({ wait }) => report(wait) });
    }
    onProgress?.({ done: tables.length, total: tables.length, wait: 0, text: null });

    const result = [];
    for (const { key } of wanted) {
      const session = raw.sessions.find((row) => String(row.session_key) === key);
      const [results, laps] = ['session_result', 'laps'].map((table) => rows[table].some((row) => String(row.session_key) === key));
      if (!results && !laps) {
        if (alone) throw new SourceError(`nothing about session ${key} yet`, 404);
        continue;
      }
      const full = results && laps && rows.drivers.length > 0;
      const age = now() - Date.parse(session.date_end);
      // Results come a while after the flag. What is still missing after a week will stay missing.
      result.push({ key, timing: build({ session, meeting: raw.meeting, round: meeting.round, rows }), final: age > (full ? 2 : 168) * HOUR });
    }
    if (!result.length) throw new SourceError(`nothing about weekend ${meeting.meeting} yet`, 404);
    return result;
  }

  return { get };
}
