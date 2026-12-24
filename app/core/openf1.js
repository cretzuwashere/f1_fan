// OpenF1 (https://openf1.org): everything about sessions since 2023.
import { makeAsker } from './polite.js';

const BASE = 'https://api.openf1.org/v1/';

// The free limit is 3 requests a second and 30 a minute, for all programs of the house together.
const GAP = 400;
const PER_MINUTE = 28;

export function makeOpenF1(options = {}) {
  const source = makeAsker({ name: 'openf1', base: BASE, gap: GAP, limits: [[PER_MINUTE, 60000]], ...options });
  return {
    /** Milliseconds that `count` more questions take, given what was asked in the last minute. */
    estimate: source.estimate,
    /** The rows of a question such as "laps?session_key=9839". No rows is an answer too. */
    async get(query, { onProgress, signal } = {}) {
      const onWait = onProgress && ((ms) => onProgress({ done: 0, total: 1, wait: Math.ceil(ms / 1000) }));
      const rows = await source.ask(query, { signal, onWait });
      onProgress?.({ done: 1, total: 1, wait: 0 });
      return Array.isArray(rows) ? rows : [];
    },
  };
}
