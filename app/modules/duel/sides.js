// Gets the laps for the two sides of the duel. Each side goes its own way: while one still loads,
// the other can be changed, and a newer choice stops what an older one was waiting for.
import { makeLap } from '../../core/lap.js';
import { lapsOf } from '../../core/sessions.js';
import { isOfficial, pick, sessionOf } from './choices.js';

/**
 * data      as in ctx.data
 * changed   called with 'a' or 'b' whenever something about that side is different
 *
 * A side is { entry, ref, model, num, n, status, progress, error }. `status`:
 *   ok        the lap is there               busy      choosing, a matter of a moment
 *   absent    the session has to be loaded   loading   that is happening
 *   empty     the session has no laps        asking    the lap itself is on its way
 *   silent    the lap has no telemetry       failed    something went wrong, see `error`
 */
export function makeSides({ data, changed }) {
  const models = new Map(); // session key -> { entry, file, official, timing }
  const fresh = () => ({
    entry: null, ref: null, model: null, num: null, n: null, status: 'busy', progress: null, error: null, stop: null,
  });
  const sides = { a: fresh(), b: fresh() };
  let sessions = [];

  async function modelOf(entry) {
    if (!models.has(entry.key)) models.set(entry.key, { entry, file: null, official: [], timing: null });
    const model = models.get(entry.key);
    if (entry.id && !model.file) {
      const file = await data.session(entry.id);
      if (!model.file) Object.assign(model, { file, official: lapsOf(file) });
    }
    return model;
  }

  /** Adds the timing of a session, if it is on this device. */
  async function withTiming(model) {
    if (model.timing) return true;
    if (await data.state(model.entry.key) === 'absent') return false;
    model.timing = await data.timing(model.entry.key);
    return true;
  }

  function begin(side, status) {
    const own = sides[side];
    own.stop?.abort();
    const stop = new AbortController();
    Object.assign(own, { stop, status, progress: null, error: null });
    const mine = () => own.stop === stop;
    return {
      own, mine, signal: stop.signal,
      onProgress: (progress) => { if (mine()) { own.progress = progress; changed(side); } },
      end(result) { if (mine()) { Object.assign(own, { progress: null }, result); changed(side); } return null; },
    };
  }

  async function prepare(side, ref) {
    const { own, mine, signal, onProgress, end } = begin(side, 'busy');
    const entry = sessionOf(sessions, ref);
    own.ref = ref;
    own.entry = entry;
    if (own.model?.entry.key !== entry.key) Object.assign(own, { model: null, num: null, n: null });
    changed(side);
    try {
      const model = await modelOf(entry);
      if (mine()) own.model = model;
      if (!isOfficial(model, ref) && !(await withTiming(model))) return end({ status: 'absent' });
      const found = pick(model, ref);
      if (!found || found.n === null) return end({ status: 'empty' });
      if (!mine()) return null;
      Object.assign(own, { num: found.num, n: found.n });
      changed(side);
      const official = model.official.find((lap) => lap.driver === found.num && lap.lap === found.n);
      if (!official) {
        own.status = 'asking';
        changed(side);
      }
      const lap = official || makeLap(await data.lap(entry.key, found.num, found.n, { onProgress, signal }),
        { id: entry.key, year: entry.year, date: entry.date });
      end({ status: 'ok' });
      return { side, mine, exact: found.exact, lap: { ...lap, openf1: entry.key, type: entry.type } };
    } catch (error) {
      if (!mine()) return null;
      console.error(error);
      return end({ status: error.name === 'NoTelemetry' ? 'silent' : 'failed', error });
    }
  }

  const known = (ref) => {
    const entry = sessionOf(sessions, ref);
    return (entry && models.get(entry.key)) || null;
  };

  return {
    of: (side) => sides[side],
    /** The sessions of another circuit. */
    setSessions(list) { sessions = list; },

    /**
     * Gets the laps for `{ a: ref, b: ref }` or one of them, waits for all, and gives those that
     * are ready and still wanted: `{ a: { lap, exact } }`.
     */
    async get(refs) {
      const found = await Promise.all(Object.entries(refs).map(([side, ref]) => prepare(side, ref)));
      return Object.fromEntries(found.filter((one) => one?.mine()).map((one) => [one.side, one]));
    },

    /** Loads the session of a side. True when it is there and the side still wants it. */
    async load(side) {
      const before = sides[side].status;
      const { own, mine, signal, onProgress, end } = begin(side, 'loading');
      changed(side);
      try {
        await data.load(own.entry.key, { onProgress, signal });
        const wanted = mine();
        end({ status: before === 'ok' ? 'ok' : 'absent' });
        return wanted;
      } catch (error) {
        if (!mine()) return false;
        console.error(error);
        end({ status: before === 'ok' ? 'ok' : 'absent', error });
        return false;
      }
    },

    /** Fills in the timing of a side that so far has only the official laps. */
    async complete(side) {
      const { model } = sides[side];
      if (!model || model.timing) return;
      const there = await withTiming(model).catch((error) => { console.error(error); return false; });
      if (there && sides[side].model === model) changed(side);
    },

    /** The lap a reference means, "9839-4-45", or null while that is not known yet. */
    resolve(ref) {
      const model = known(ref);
      if (!model || (!isOfficial(model, ref) && !model.timing)) return null;
      const found = pick(model, ref);
      return found && `${model.entry.key}-${found.num}-${found.n}`;
    },
    known,
    stop() { for (const side of Object.values(sides)) { side.stop?.abort(); side.stop = null; } },
  };
}
