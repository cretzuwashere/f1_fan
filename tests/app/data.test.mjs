import test from 'node:test';
import assert from 'node:assert/strict';

import { makeData, MissingData } from '../../app/core/data.js';

const FILES = {
  'data/index.json': { sessions: [{ id: '2026-6-Q', file: 'data/sessions/2026-6-Q.json' }], circuits: {} },
  'data/sessions/2026-6-Q.json': { laps: [1, 2, 3] },
};

function withServer(files, run) {
  const asked = [];
  const real = globalThis.fetch;
  globalThis.fetch = async (url, options) => {
    const path = new URL(url).pathname.replace('/f1_fan/', '');
    asked.push({ path, cache: options?.cache });
    return { ok: path in files, json: async () => files[path] };
  };
  return Promise.resolve(run(makeData('https://example.test/f1_fan/'), asked))
    .finally(() => { globalThis.fetch = real; });
}

test('data: every file is checked against the server, so an update is never half seen', () =>
  withServer(FILES, async (data, asked) => {
    assert.deepEqual((await data.session('2026-6-Q')).laps, [1, 2, 3]);
    assert.deepEqual(asked.map((request) => request.cache), ['no-cache', 'no-cache']);
  }));

test('data: a file is asked for once, however many modules want it', () =>
  withServer(FILES, async (data, asked) => {
    await Promise.all([data.session('2026-6-Q'), data.session('2026-6-Q'), data.index()]);
    assert.equal(asked.length, 2);
  }));

test('data: a missing file is asked for again the next time', () =>
  withServer({}, async (data, asked) => {
    await assert.rejects(data.index(), MissingData);
    await assert.rejects(data.index(), MissingData);
    assert.equal(asked.length, 2);
  }));
