// What was loaded on this device. When the browser gives no room, everything goes on working from
// memory and is gone after a reload; `set` says which of the two happened.

const NAME = 'f1fan';
const VERSION = 1;
const VALUES = 'values';
const NOTES = 'notes'; // size and date of each value, so that a list need not read the values

const settled = (request) => new Promise((resolve, reject) => {
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error);
  request.onblocked = () => reject(new Error('the storage is held by another tab'));
});

/** Everything of one kind; ids are texts, so an empty list sorts after all of them. */
const kindRange = (kind) => IDBKeyRange.bound([kind], [kind, []]);

export function makeStore({ indexedDB = safeIndexedDB(), now = Date.now } = {}) {
  const memory = new Map(); // "kind id" -> { kind, id, value, size, saved }
  const nameOf = (kind, id) => `${kind} ${id}`;
  let opening = null;

  function open() {
    opening ??= (async () => {
      if (!indexedDB) return null;
      const request = indexedDB.open(NAME, VERSION);
      request.onupgradeneeded = () => {
        for (const table of [VALUES, NOTES]) request.result.createObjectStore(table);
      };
      const db = await settled(request);
      // Another tab with a newer version of the app must be able to change the tables.
      db.onversionchange = () => { db.close(); opening = null; };
      db.onclose = () => { opening = null; };
      return db;
    })().catch((error) => { console.warn('no storage, working from memory', error); return null; });
    return opening;
  }

  /** Runs `work` on both tables. Gives `failed` when the storage does not play along. */
  async function run(mode, work, failed) {
    try {
      const db = await open();
      if (!db) return failed;
      const action = db.transaction([VALUES, NOTES], mode);
      const finished = new Promise((resolve, reject) => {
        action.oncomplete = resolve;
        action.onerror = () => reject(action.error);
        action.onabort = () => reject(action.error);
      });
      finished.catch(() => {}); // the first problem is the one that counts
      const result = await work(action.objectStore(VALUES), action.objectStore(NOTES));
      await finished;
      return result;
    } catch (error) {
      console.warn('storage', error);
      return failed;
    }
  }

  const store = {
    async get(kind, id) {
      const held = memory.get(nameOf(kind, id));
      if (held) return held.value;
      return (await run('readonly', (values) => settled(values.get([kind, String(id)])), null)) ?? null;
    },

    /** True when it is kept for good, false when only until the page closes. */
    async set(kind, id, value) {
      const note = { size: JSON.stringify(value).length, saved: now() };
      const kept = await run('readwrite', async (values, notes) => {
        await Promise.all([settled(values.put(value, [kind, String(id)])), settled(notes.put(note, [kind, String(id)]))]);
        return true;
      }, false);
      if (kept) memory.delete(nameOf(kind, id));
      else store.hold(kind, id, value, note);
      return kept;
    },

    /** Keeps a value until the page closes, on purpose. */
    hold(kind, id, value, note = { size: JSON.stringify(value).length, saved: now() }) {
      memory.set(nameOf(kind, id), { kind, id: String(id), value, ...note });
    },

    async remove(kind, id) {
      memory.delete(nameOf(kind, id));
      await run('readwrite', (values, notes) => Promise.all([
        settled(values.delete([kind, String(id)])), settled(notes.delete([kind, String(id)])),
      ]), null);
    },

    /** What there is of a kind: `[{ id, size, saved, lasting }]`, size in bytes, more or less. */
    async list(kind) {
      const rows = await run('readonly', async (values, notes) => {
        const [keys, details] = await Promise.all([
          settled(notes.getAllKeys(kindRange(kind))), settled(notes.getAll(kindRange(kind))),
        ]);
        return keys.map(([, id], i) => ({ id, ...details[i], lasting: true }));
      }, []);
      const held = [...memory.values()].filter((entry) => entry.kind === kind);
      const names = new Set(held.map((entry) => entry.id));
      return [...rows.filter((row) => !names.has(row.id)),
        ...held.map(({ id, size, saved }) => ({ id, size, saved, lasting: false }))];
    },

    /** Room taken by everything, in bytes, more or less. */
    async size() {
      const notes = await run('readonly', (values, table) => settled(table.getAll()), []);
      return [...notes, ...memory.values()].reduce((sum, note) => sum + note.size, 0);
    },
  };
  return store;
}

function safeIndexedDB() {
  // Reading the property alone throws in some private windows.
  try { return globalThis.indexedDB ?? null; } catch { return null; }
}
