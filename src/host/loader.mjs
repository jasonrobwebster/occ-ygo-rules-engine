// Where the host's files come from: beside the worker file, by address, or from the app, by name. In a frame that may
// reach no network only the second works.

/**
 * - `address` is the worker file's own;
 * - `want(name)` asks the app for a file, which comes back through `take`.
 */
export function createLoader({ address, want, get = (url) => fetch(url) }) {
  let asksApp = false;
  /** Who waits for each file that was asked for, by its name. */
  const waiting = new Map();

  async function fetched(name) {
    const response = await get(new URL(name, address));
    if (!response.ok) return null;
    return new Uint8Array(await response.arrayBuffer());
  }
  function handed(name) {
    if (!waiting.has(name)) {
      let give;
      const file = new Promise((done) => (give = done));
      waiting.set(name, { file, give });
      want(name);
    }
    return waiting.get(name).file;
  }

  return {
    /** Whether the app hands the files over. */
    fromApp: (yes) => void (asksApp = yes),
    /** A file's bytes, or null when there is none. */
    load: (name) => (asksApp ? handed(name) : fetched(name)),
    /** What the app gave. One that nobody asked for is left alone. */
    take({ name, bytes }) {
      const one = waiting.get(name);
      waiting.delete(name);
      one?.give(bytes === null ? null : new Uint8Array(bytes));
    },
  };
}
