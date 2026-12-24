// Asking a free public source for data: slowly enough, one queue for everybody, patient when refused.

export class SourceError extends Error {
  constructor(message, status = null, options) {
    super(message, options);
    this.status = status;
  }
}

const aborted = (signal) => signal?.reason ?? new DOMException('Stopped', 'AbortError');

// Browsers slow the timers of a tab in the background down to one a minute, and a season takes a
// while. Timers inside a worker keep their pace.
let clock;
function workerClock() {
  if (clock !== undefined) return clock;
  clock = null;
  if (typeof document === 'undefined' || typeof Worker === 'undefined') return clock;
  try {
    const code = 'onmessage = ({ data: [id, ms] }) => setTimeout(() => postMessage(id), ms);';
    const worker = new Worker(URL.createObjectURL(new Blob([code], { type: 'text/javascript' })));
    const waiting = new Map();
    let last = 0;
    worker.onmessage = ({ data: id }) => { waiting.get(id)?.(); waiting.delete(id); };
    worker.onerror = () => { clock = null; for (const done of waiting.values()) done(); waiting.clear(); };
    clock = (ms, done) => {
      last += 1;
      waiting.set(last, done);
      worker.postMessage([last, ms]);
    };
  } catch { /* the plain timer below does */ }
  return clock;
}

export function sleep(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) { reject(aborted(signal)); return; }
    const stop = () => reject(aborted(signal));
    signal?.addEventListener('abort', stop, { once: true });
    const done = () => { signal?.removeEventListener('abort', stop); resolve(); };
    const timer = workerClock();
    if (timer) timer(ms, done);
    else setTimeout(done, ms);
  });
}

/** Waits for a promise, but not longer than the reader wants. */
export function until(promise, signal) {
  if (!signal) return promise;
  return new Promise((resolve, reject) => {
    if (signal.aborted) { reject(aborted(signal)); return; }
    const stop = () => reject(aborted(signal));
    signal.addEventListener('abort', stop, { once: true });
    promise.then(resolve, reject).finally(() => signal.removeEventListener('abort', stop));
  });
}

/**
 * Lets one request through at a time, at least `gap` ms apart and within `limits`, a list of
 * [how many, in how many ms]. The times are kept in the browser, so two open tabs share them.
 */
export function makePace({ name, gap, limits, now = Date.now, sleep: rest = sleep, storage, locks }) {
  const key = `f1fan.pace.${name}`;
  const span = Math.max(...limits.map(([, ms]) => ms));
  const box = storage === undefined ? safely(() => globalThis.localStorage) : storage;
  const lock = locks === undefined ? globalThis.navigator?.locks : locks;
  let own = { sent: [], until: 0 };
  let tail = Promise.resolve();

  function read() {
    const kept = safely(() => JSON.parse(box.getItem(key)));
    const at = now();
    const state = Array.isArray(kept?.sent) ? kept : own;
    // A computer clock that was set back would otherwise block everything for hours.
    const sent = state.sent.filter((time) => time <= at && at - time < span);
    return { sent, until: state.until - at > span ? 0 : state.until || 0 };
  }

  function write(state) {
    own = state;
    safely(() => box.setItem(key, JSON.stringify(state)));
  }

  function waitOf({ sent, until: closed }, at) {
    let wait = Math.max(0, closed - at);
    if (sent.length) wait = Math.max(wait, gap - (at - sent.at(-1)));
    for (const [count, ms] of limits) {
      if (sent.length >= count) wait = Math.max(wait, ms - (at - sent[sent.length - count]));
    }
    return wait;
  }

  /** Takes the next place if it is free, else says how long to wait. */
  function claim() {
    const state = read();
    const at = now();
    const wait = waitOf(state, at);
    if (wait <= 0) write({ ...state, sent: [...state.sent, at] });
    return wait;
  }

  const shared = (work) => (lock ? lock.request(key, async () => work()) : work());

  return {
    async turn({ signal, onWait } = {}) {
      const before = tail;
      let release;
      const mine = new Promise((done) => { release = done; });
      tail = before.then(() => mine);
      try {
        await until(before, signal);
        for (;;) {
          if (signal?.aborted) throw aborted(signal);
          const wait = await shared(claim);
          if (wait <= 0) return;
          onWait?.(wait);
          await rest(wait, signal);
        }
      } finally {
        release();
      }
    },
    /** The source said no: nobody asks anything for a while. */
    hold: (ms) => shared(() => { const state = read(); write({ ...state, until: Math.max(state.until, now() + ms) }); }),
    /** Milliseconds until `count` more requests are through. */
    estimate(count) {
      const { sent, until: closed } = read();
      const start = now();
      const times = [...sent];
      let at = start;
      for (let i = 0; i < count; i += 1) {
        at += Math.max(0, waitOf({ sent: times, until: closed }, at));
        times.push(at);
      }
      return at - start;
    },
  };
}

function safely(work) {
  try { return work(); } catch { return null; }
}

const PATIENCE = [5, 15, 30, 60, 60]; // seconds after each refusal
const LIMIT = 60000; // an answer that takes longer is not coming

/** `ask(path)` gives the answer as JSON, or null when the source has nothing (404). */
export function makeAsker({ name, base, gap, limits, headers, fetch: ask, now, sleep: rest = sleep, storage, locks }) {
  const pace = makePace({ name, gap, limits, now, sleep: rest, storage, locks });
  // Looked up at every call: a page may replace the global one, and it refuses to run detached.
  const send = ask || ((...all) => globalThis.fetch(...all));

  async function once(url, signal) {
    const control = new AbortController();
    const stop = () => control.abort(aborted(signal));
    signal?.addEventListener('abort', stop, { once: true });
    const timer = setTimeout(() => control.abort(new SourceError('no answer in time')), LIMIT);
    try {
      const answer = await send(url, { signal: control.signal, ...(headers && { headers }) });
      if (answer.status === 404) return { value: null };
      if (answer.ok) return { value: await answer.json() };
      const error = new SourceError(`HTTP ${answer.status} for ${url}`, answer.status);
      if (answer.status !== 429 && answer.status < 500) throw error;
      return { error, after: Number(answer.headers?.get?.('retry-after')) || 0 };
    } catch (error) {
      if (signal?.aborted) throw aborted(signal);
      if (error instanceof SourceError && error.status && error.status < 500 && error.status !== 429) throw error;
      return { error, after: 0 };
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', stop);
    }
  }

  return {
    estimate: pace.estimate,
    async ask(path, { signal, onWait } = {}) {
      for (let attempt = 0; ; attempt += 1) {
        await pace.turn({ signal, onWait });
        const { value, error, after } = await once(base + path, signal);
        if (!error) return value;
        if (attempt >= PATIENCE.length) {
          throw new SourceError(`gave up on ${path}: ${error.message}`, error.status ?? null, { cause: error });
        }
        const wait = Math.max(PATIENCE[attempt], Math.min(after, 120)) * 1000;
        // Being refused concerns every caller; a lost connection only this one.
        if (error.status === 429) await pace.hold(wait);
        else { onWait?.(wait); await rest(wait, signal); }
      }
    },
  };
}
