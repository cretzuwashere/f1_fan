// All data of the app. Files of the site are fetched once and shared by all modules; sessions that
// are not among them are asked from the public sources and kept on this device.
import { makeJobs } from './jobs.js';
import { FIRST_YEAR, OPENF1_YEAR, makeJolpica, meetingsFromHistory, parseRaceKey, raceKey, trackId } from './jolpica.js';
import { endOf, makeLoader, toCalendar } from './loader.js';
import { makeOpenF1 } from './openf1.js';
import { until } from './polite.js';
import { makeStore } from './store.js';
import { buildTiming } from './timing.js';

export class MissingData extends Error {}

/** The session exists, but has to be loaded first: `load(error.key)`. */
export class NotLoaded extends Error {
  constructor(key) {
    super(`session ${key} is not loaded`);
    this.key = key;
  }
}

const TIMING = 'timing';
const LAP = 'lap';
const SEASON = 'season'; // the calendar rows of a season, as OpenF1 gives them
const SCHEMA = 1;
const HALF_DAY = 12 * 3600000;

export function makeData(base = document.baseURI, {
  store = makeStore(), openf1 = makeOpenF1(), jolpica = makeJolpica(), now = Date.now,
  build = buildTiming, storage, channel = openChannel(),
} = {}) {
  const files = new Map();

  function file(path) {
    if (!files.has(path)) {
      // "no-cache" still uses the browser's copy, but asks first whether it is current. Without
      // it, a new index can meet old laps for ten minutes after every update of the site.
      const request = fetch(new URL(path, base), { cache: 'no-cache' }).then((answer) => {
        if (!answer.ok) throw new MissingData(path);
        return answer.json();
      }).catch((error) => {
        // Forget failures, so that trying again really tries again.
        files.delete(path);
        throw error instanceof MissingData ? error : new MissingData(path, { cause: error });
      });
      files.set(path, request);
    }
    return files.get(path);
  }

  const index = () => file('data/index.json');
  const calendar = () => file('data/calendar.json');
  const history = () => file('data/history.json');
  const none = () => null;

  // ---- What is on this device ------------------------------------------------------------

  const listeners = new Set();
  let saved = null; // promise of a Map: key -> { size, saved, lasting }

  const savedOnes = () => {
    saved ??= store.list(TIMING).then((rows) => new Map(rows.map((row) => [row.id, row])));
    return saved;
  };

  function changed(key, tellOthers = true) {
    saved = null;
    if (tellOthers) channel?.postMessage(key);
    for (const listener of [...listeners]) listener(key);
  }
  if (channel) channel.onmessage = ({ data: key }) => changed(key, false);

  // ---- Calendars -------------------------------------------------------------------------

  const seasons = new Map(); // year -> promise of the raw rows

  /** The rows of OpenF1 for a season. A past one never changes, this year's is asked anew twice a day. */
  function rowsOf(y, { signal } = {}) {
    if (!seasons.has(y)) {
      const request = (async () => {
        const kept = await store.get(SEASON, y);
        const over = new Date(now()).getUTCFullYear() > y;
        if (kept && (kept.final || now() - kept.at < HALF_DAY)) return kept;
        try {
          const sessions = await openf1.get(`sessions?year=${y}`);
          const meetings = await openf1.get(`meetings?year=${y}`);
          const rows = { sessions, meetings, at: now(), final: over };
          if (sessions.length) await store.set(SEASON, y, rows);
          return rows;
        } catch (error) {
          if (kept) return kept;
          throw error;
        }
      })();
      seasons.set(y, request);
      request.catch(() => seasons.delete(y));
    }
    return until(seasons.get(y), signal);
  }

  const calendars = new Map(); // year -> promise of meetings

  async function findYear(y) {
    if (y < OPENF1_YEAR) {
      const known = await history().then((all) => meetingsFromHistory(all, y), none);
      return known?.length ? known : jolpica.year(y);
    }
    const listed = await calendar().then((all) => all.years[y] ?? [], none) ?? [];
    if (listed.length && new Date(now()).getUTCFullYear() > y) return listed;
    const more = rowsOf(y).then(toCalendar);
    if (!listed.length) return more;
    // The site may be older than the last race weekend, so this year is completed in the background.
    more.then((meetings) => {
      const held = new Set(listed.flatMap((meeting) => meeting.sessions.map((session) => session.key)));
      if (meetings.every((meeting) => meeting.sessions.every((session) => held.has(session.key)))) return;
      const bundled = new Map(listed.map((meeting) => [meeting.meeting, meeting]));
      calendars.set(y, Promise.resolve(meetings.map((meeting) => {
        const own = bundled.get(meeting.meeting);
        const keys = new Set(own?.sessions.filter((session) => session.bundled).map((session) => session.key));
        return { ...meeting, ...own, sessions: meeting.sessions.map((session) => ({ ...session, bundled: keys.has(session.key) })) };
      })));
      changed(null, false);
    }).catch(() => { /* the list of the site is good enough */ });
    return listed;
  }

  function year(y) {
    const wanted = Number(y);
    if (!calendars.has(wanted)) {
      const request = findYear(wanted);
      calendars.set(wanted, request);
      request.catch(() => calendars.delete(wanted));
    }
    return calendars.get(wanted);
  }

  /** The place of a session in the calendar: `{ year, meeting, session }`. */
  async function find(key) {
    const look = (y, meetings) => {
      for (const meeting of meetings || []) {
        const session = meeting.sessions.find((entry) => entry.key === String(key));
        if (session) return { year: y, meeting, session };
      }
      return null;
    };
    const race = parseRaceKey(key);
    if (race) return look(race.year, await year(race.year));
    const listed = await calendar().then((all) => all.years, () => ({}));
    for (const [y, meetings] of Object.entries(listed)) {
      const found = look(Number(y), meetings);
      if (found) return found;
    }
    // Newest first: what the site does not list yet is most likely recent.
    for (let y = new Date(now()).getUTCFullYear(); y >= OPENF1_YEAR; y -= 1) {
      const found = look(y, await year(y));
      if (found) return found;
    }
    return null;
  }

  // ---- Sessions --------------------------------------------------------------------------

  let bundled = null; // the calendar it was read from, and the keys of its bundled sessions
  async function isBundled(key) {
    const listed = await calendar().catch(none);
    if (!listed) return false;
    if (bundled?.listed !== listed) {
      const sessions = Object.values(listed.years).flat().flatMap((meeting) => meeting.sessions);
      bundled = { listed, keys: new Set(sessions.filter((session) => session.bundled).map((session) => session.key)) };
    }
    return bundled.keys.has(String(key));
  }
  async function state(key) {
    if (await isBundled(key)) return 'bundled';
    return (await savedOnes()).has(String(key)) ? 'saved' : 'absent';
  }

  async function timing(key) {
    if (await isBundled(key)) return file(`data/timing/${key}.json`);
    const kept = await store.get(TIMING, key);
    // A session saved by an older app is asked for again.
    if (kept?.schema === SCHEMA) return kept;
    throw new NotLoaded(String(key));
  }

  const loader = makeLoader({ openf1, years: rowsOf, build, now });
  const running = new Map(); // key -> the task that is getting it

  /** Gets sessions of one weekend and keeps them. Everybody who waits for the same one shares it. */
  function startTask(keys) {
    const task = { control: new AbortController(), heard: new Set(), users: 0 };
    const options = {
      signal: task.control.signal,
      onProgress: (progress) => { for (const listener of [...task.heard]) listener(progress); },
    };
    task.promise = (async () => {
      const place = await find(keys[0]);
      if (!place) throw new MissingData(`session ${keys[0]}`);
      const race = parseRaceKey(keys[0]);
      const results = race
        ? [{ key: keys[0], timing: await jolpica.race(race.year, race.round, options), final: true }]
        : await loader.get({ meeting: place.meeting, y: place.year, keys }, options);
      for (const { key, timing: value, final } of results) {
        if (final) await store.set(TIMING, key, value);
        else store.hold(TIMING, key, value);
        changed(key);
      }
      return new Map(results.map((result) => [result.key, result.timing]));
    })();
    for (const key of keys) running.set(key, task);
    task.promise.catch(none).finally(() => { for (const key of keys) if (running.get(key) === task) running.delete(key); });
    return task;
  }

  async function follow(task, { onProgress, signal } = {}) {
    task.users += 1;
    if (onProgress) task.heard.add(onProgress);
    try {
      return await until(task.promise, signal);
    } finally {
      task.users -= 1;
      task.heard.delete(onProgress);
      if (!task.users) {
        // Nobody wants it any more, and whoever asks next must not join something that was stopped.
        for (const [key, other] of running) if (other === task) running.delete(key);
        task.control.abort(new DOMException('Stopped', 'AbortError'));
      }
    }
  }

  async function load(key, options) {
    const id = String(key);
    if (!running.has(id)) {
      try { return await timing(id); } catch (error) { if (!(error instanceof NotLoaded)) throw error; }
    }
    const task = running.get(id) || startTask([id]);
    const value = (await follow(task, options)).get(id);
    if (!value) throw new NotLoaded(id);
    return value;
  }

  const jobs = makeJobs({
    state,
    storage,
    estimate: { openf1: openf1.estimate, jolpica: jolpica.estimate },
    load: (keys, options) => follow(running.get(keys[0]) && keys.length === 1 ? running.get(keys[0]) : startTask(keys), options),
  });

  let laps = null; // the source of telemetry laps, made when the first one is wanted

  const data = {
    index,
    keypoints: () => file('data/keypoints.json'),
    async session(id) {
      const entry = (await index()).sessions.find((session) => session.id === id);
      if (!entry) throw new MissingData(id);
      return file(entry.file);
    },
    async circuit(key) {
      const entry = (await index()).circuits[String(key)];
      if (!entry) throw new MissingData(`circuit ${key}`);
      return file(entry.file);
    },

    calendar,
    year,
    find,
    /** All years there are, oldest first. */
    years() {
      const last = Math.max(new Date(now()).getUTCFullYear(), OPENF1_YEAR);
      return Array.from({ length: last - FIRST_YEAR + 1 }, (_, i) => FIRST_YEAR + i);
    },
    season: (y) => file(`data/seasons/${y}.json`),
    history,

    state,
    timing,
    load,
    jobs,

    /** What was loaded on this device: `[{ id, size, saved, lasting }]`. */
    saved: async () => [...(await savedOnes()).values()],
    /** Telemetry laps that were loaded, of any session: { count, size }. */
    async savedLaps() {
      const rows = await store.list(LAP);
      return { count: rows.length, size: rows.reduce((sum, row) => sum + row.size, 0) };
    },
    async removeLaps() {
      for (const row of await store.list(LAP)) await store.remove(LAP, row.id);
      changed('');
    },
    size: () => store.size(),
    async remove(key) {
      await store.remove(TIMING, key);
      const own = (await store.list(LAP)).filter((row) => row.id.startsWith(`${key}-`));
      for (const row of own) await store.remove(LAP, row.id);
      changed(String(key));
    },

    async lap(key, num, n, options) {
      laps ??= import('./laps.js').then(({ makeLapSource }) => makeLapSource({ client: openf1, store, data }));
      laps.catch(() => { laps = null; });
      return (await laps).lap(key, num, n, options);
    },

    onChange(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  return data;
}

/** Tells the other open tabs what was saved or removed here. */
function openChannel() {
  return typeof document !== 'undefined' && typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('f1fan') : null;
}

export { endOf, raceKey, trackId };
