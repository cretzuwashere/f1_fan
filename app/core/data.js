// Every file is fetched once and shared by all modules.

export class MissingData extends Error {}

export function makeData(base = document.baseURI) {
  const files = new Map();

  function load(path) {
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

  const index = () => load('data/index.json');
  return {
    index,
    keypoints: () => load('data/keypoints.json'),
    async session(id) {
      const entry = (await index()).sessions.find((session) => session.id === id);
      if (!entry) throw new MissingData(id);
      return load(entry.file);
    },
    async circuit(key) {
      const entry = (await index()).circuits[String(key)];
      if (!entry) throw new MissingData(`circuit ${key}`);
      return load(entry.file);
    },
  };
}
