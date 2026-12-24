// The list of sessions still to be loaded. It belongs to the app, not to a page, so it goes on
// while the reader is somewhere else, and what is left of it outlives a reload.
import { SourceError } from './polite.js';
import { questions } from './jolpica.js';
import { tablesOf } from './loader.js';

const KEY = 'f1fan.jobs';
const ANSWER = 700; // milliseconds a question takes when nobody has to wait

const groupOf = (item) => item.meeting ?? item.key;

/**
 * An item is `{ key, type, year, meeting, name }`. `load(keys, options)` gets sessions of one
 * weekend and keeps them; `state(key)` tells whether one is here already.
 */
export function makeJobs({ load, state, estimate, storage = safeStorage() }) {
  let items = [];
  let total = 0;
  let aside = null; // what was stopped, while something else is loaded: { items, total }
  let missing = []; // items the source had nothing for
  let running = null; // { control, keys, progress }
  let problem = null;
  const listeners = new Set();

  try {
    const kept = JSON.parse(storage.getItem(KEY));
    if (Array.isArray(kept?.items) && kept.items.length) ({ items, total } = kept);
  } catch { /* nothing was left over */ }

  function keep() {
    try {
      const all = [...items, ...(aside?.items ?? [])];
      if (all.length) storage.setItem(KEY, JSON.stringify({ items: all, total: aside?.total ?? total }));
      else storage.removeItem(KEY);
    } catch { /* then a reload forgets the rest */ }
  }

  const tell = () => { for (const listener of [...listeners]) listener(); };

  /** Milliseconds for everything that is left. The sources wait side by side with nobody. */
  function left(list = items) {
    const groups = new Map();
    let old = 0;
    for (const item of list) {
      if (item.meeting === null) old += questions(item.year);
      else groups.set(groupOf(item), [...(groups.get(groupOf(item)) || []), item.type]);
    }
    let recent = 0;
    for (const types of groups.values()) recent += tablesOf(types).length;
    if (list === items) recent = Math.max(0, recent - (running?.progress?.done ?? 0));
    const time = (count, source) => (count ? Math.max(count * ANSWER, estimate[source](count)) : 0);
    return time(recent, 'openf1') + time(old, 'jolpica');
  }

  // Stopping and going on at once starts a second run while the first still winds down, so each
  // one works only as long as it is the current one.
  async function run(mine) {
    let failures = 0;
    while (items.length && running === mine) {
      const group = groupOf(items[0]);
      const batch = items.filter((item) => groupOf(item) === group);
      const absent = [];
      for (const item of batch) if (await state(item.key) === 'absent') absent.push(item);
      if (running !== mine) return;
      Object.assign(mine, { keys: absent.map((item) => item.key), name: batch[0].name, year: batch[0].year, progress: null });
      tell();
      try {
        if (absent.length) {
          await load(mine.keys, { signal: mine.control.signal, onProgress: (progress) => { mine.progress = progress; tell(); } });
          // A weekend can come back without one of its sessions, when the source never had it.
          for (const item of absent) if (await state(item.key) === 'absent') missing.push(item);
        }
        failures = 0;
      } catch (error) {
        if (running !== mine) return;
        console.warn('not loaded', mine.keys, error);
        // Nothing there is a fact about that weekend. Anything else will hit the next one too.
        if (error instanceof SourceError && error.status === 404) missing.push(...absent);
        else {
          failures += 1;
          if (failures < 2 && error instanceof SourceError) continue;
          problem = error;
          break;
        }
      }
      if (running !== mine) return;
      items = items.filter((item) => !batch.includes(item));
      keep();
    }
    if (running !== mine) return;
    running = null;
    if (!items.length && aside) {
      ({ items, total } = aside);
      aside = null;
    }
    keep();
    tell();
  }

  function begin() {
    problem = null;
    if (!running && items.length) {
      running = { control: new AbortController(), keys: [], progress: null };
      run(running);
    }
    tell();
  }

  return {
    /**
     * Puts sessions in line, behind the others or, with `first`, right after the one in work.
     * What was stopped before stays stopped: one click on a session must not start a season again.
     */
    add(list, { first = false } = {}) {
      if (!running && items.length) {
        const wanted = new Set(list.map((item) => item.key));
        aside = { items: items.filter((item) => !wanted.has(item.key)), total };
        items = [];
      }
      const known = new Set(items.map((item) => item.key));
      const fresh = list.filter((item) => !known.has(item.key));
      if (!items.length) { total = 0; missing = []; }
      total += fresh.length;
      if (first) {
        const wanted = new Set(list.map((item) => item.key));
        const now = new Set(running?.keys);
        items = [...items.filter((item) => now.has(item.key)), ...list.filter((item) => !now.has(item.key)),
          ...items.filter((item) => !now.has(item.key) && !wanted.has(item.key))];
      } else items = [...items, ...fresh];
      keep();
      begin();
    },
    go: begin,
    stop() {
      running?.control.abort(new DOMException('Stopped', 'AbortError'));
      running = null;
      tell();
    },
    /** Forgets what is left. Sessions that are here already stay. */
    clear() {
      this.stop();
      items = [];
      aside = null;
      total = 0;
      missing = [];
      problem = null;
      keep();
      tell();
    },
    left,
    status: () => ({
      running: Boolean(running),
      total,
      done: total - items.length,
      waiting: new Set(items.map((item) => item.key)),
      now: running && { keys: running.keys, name: running.name, year: running.year, progress: running.progress },
      missing,
      problem,
    }),
    onChange(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

function safeStorage() {
  try { return globalThis.localStorage ?? null; } catch { return null; }
}
