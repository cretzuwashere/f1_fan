// One telemetry lap of any session since 2023, in the format of DATA-FORMAT.md. The official
// qualifying laps are files already; every other lap takes two questions to the source, once.
import { tyreOf } from './sessions.js';
import { PADDING, buildLap, cornersOf, micros } from './telemetry.js';
import { LAP } from './timing.js';

// Saved laps of an older version are made again. Raise it when telemetry.js changes a result.
const VERSION = 2;

// The source drew all of Suzuka beside its later place in these years. The session files say so
// too (`mapShift`); this is for as long as the site has no qualifying of that year.
const MAP_SHIFTS = { '2023-46': [-9, 30], '2024-46': [-9, 30] };

/** The source has nothing usable for this lap. */
export class NoTelemetry extends Error {
  name = 'NoTelemetry';
}

const stamp = (moment) => new Date(moment / 1000).toISOString().slice(0, -1);

/** The two questions for the raw rows of a lap; `start` in microseconds, `time` in seconds. */
export function lapQueries(key, num, start, time) {
  const window = `session_key=${key}&driver_number=${num}`
    + `&date>=${stamp(start - PADDING * 1e6)}&date<=${stamp(start + (time + PADDING) * 1e6)}`;
  return { car: `car_data?${window}`, location: `location?${window}` };
}

/** Everything about a lap that is not telemetry, from the timing of its session, or null. */
export function describeLap(timing, num, n) {
  const driver = timing.drivers.find((one) => one.num === num);
  const i = driver ? driver.lap.n.indexOf(n) : -1;
  const time = driver?.lap.t[i];
  if (!(time > 0) || driver.lap.at?.[i] == null) return null;
  const { compound, age } = tyreOf(driver, n);
  const part = (driver.q || []).findIndex((one) => one && Math.abs(one - time) < 0.0015);
  return {
    start: micros(timing.t0) + Math.round(driver.lap.at[i] * 1e6),
    about: {
      driver: num,
      code: driver.code,
      name: driver.name,
      team: driver.team,
      color: driver.color,
      pos: driver.pos ?? null,
      phase: part < 0 ? null : `${timing.type}${part + 1}`,
      lap: n,
      time,
      sectors: [driver.lap.s1?.[i] ?? null, driver.lap.s2?.[i] ?? null, driver.lap.s3?.[i] ?? null],
      compound,
      tyreAge: age,
      yellow: Boolean((driver.lap.fl?.[i] ?? 0) & (LAP.YELLOW | LAP.RED)),
    },
  };
}

/**
 * client  { get(query, { onProgress, signal }) } gives the rows of a question
 * store   { get(kind, id), set(kind, id, value) } keeps results on this device
 * data    index(), session(id), circuit(key), timing(key), as in ctx.data
 */
export function makeLapSource({ client, store, data }) {
  /** Both questions at once; when one fails, the other is not worth its place in the queue. */
  async function ask(queries, { onProgress, signal }) {
    const stop = new AbortController();
    const both = signal ? AbortSignal.any([signal, stop.signal]) : stop.signal;
    const state = queries.map(() => ({ done: 0, wait: 0 }));
    const report = (i) => (event) => {
      state[i] = { done: event.done >= event.total ? 1 : 0, wait: event.wait || 0 };
      const waiting = state.filter((one) => !one.done);
      onProgress?.({
        done: state.length - waiting.length,
        total: state.length,
        wait: Math.max(0, ...waiting.map((one) => one.wait)),
      });
    };
    try {
      return await Promise.all(queries.map((query, i) => client.get(query, { onProgress: report(i), signal: both })));
    } catch (error) {
      stop.abort();
      throw error;
    }
  }

  /**
   * What the finished laps say about the circuit. The sector lines belong to a year: they were
   * moved between years (33 m in Las Vegas) but stay for a weekend, so the other sessions of
   * the same year use those of qualifying. In a year without them a lap is tied to the start
   * and the finish only, which is good to about 3 m; the lines of another year could pull it
   * ten times as far the wrong way. The same goes for the map of the source: known for a year,
   * or else noticed from the corners of the lap itself.
   */
  async function rulerOf(timing) {
    const { sessions } = await data.index();
    const here = sessions.filter((entry) => entry.circuit === timing.circuit);
    const sameYear = here.find((entry) => entry.year === timing.year);
    const newest = here.reduce((best, entry) => (!best || entry.date > best.date ? entry : best), null);
    const [circuit, own, other] = await Promise.all([
      data.circuit(timing.circuit),
      sameYear && data.session(sameYear.id),
      !sameYear && newest && data.session(newest.id),
    ]);
    return {
      circuit,
      from: sameYear?.id ?? null,
      lines: own?.sectorLines ?? null,
      ahead: own ? own.mapOffset ?? 0 : null,
      aside: own ? own.mapShift ?? null : MAP_SHIFTS[`${timing.year}-${timing.circuit}`] ?? null,
      base: other ? other.laps.map((lap) => cornersOf(lap, circuit.length)) : null,
    };
  }

  return {
    async lap(key, num, n, { onProgress, signal } = {}) {
      const entry = (await data.index()).sessions.find((one) => String(one.openf1) === String(key));
      const official = entry && (await data.session(entry.id)).laps.find((one) => one.driver === num && one.lap === n);
      if (official) return official;

      const id = `${key}-${num}-${n}`;
      const timing = await data.timing(key);
      const { circuit, from, ...ruler } = await rulerOf(timing);
      // Without a store (a private window, a full disk) the lap is simply fetched again. The same
      // goes for a lap from before the site had the qualifying of that year: it is placed better now.
      const saved = await Promise.resolve(store.get('lap', id)).catch(() => null);
      if (saved?.version === VERSION && saved.from === from) return saved.lap;

      const found = describeLap(timing, num, n);
      if (!found) throw new NoTelemetry(`lap ${id} has no time`);
      const { time, sectors } = found.about;
      const queries = lapQueries(key, num, found.start, time);
      const [car, location] = await ask([queries.car, queries.location], { onProgress, signal });
      const standing = n === 1 && ['R', 'S'].includes(timing.type);
      const made = buildLap({ car, location }, { start: found.start, time, sectors }, circuit, { ...ruler, standing });
      if (!made) throw new NoTelemetry(`lap ${id} cannot be placed on the track`);
      const lap = { ...found.about, ...made };
      await Promise.resolve(store.set('lap', id, { version: VERSION, from, lap })).catch(() => {});
      return lap;
    },
  };
}
