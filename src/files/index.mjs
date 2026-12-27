// The program's data files, each by its hash and checked against it. `load(name)` is passed in: the network beside the
// worker file in a browser, the disk in Node. It gives a file's bytes, or null when there is no such file.

/** Thrown when a file is gone, or isn't what its name says. `codes` are the cards that need it. */
export class FileGone extends Error {
  name = "FileGone";
  constructor(name, codes = []) {
    super(`${name} can't be read`);
    this.codes = codes;
  }
}

/** Nothing but this ever becomes part of an address. */
const isHash = (value) =>
  typeof value === "string" && /^[0-9a-f]{64}$/.test(value);
const PARTS = 256;

async function hashOf(bytes) {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

/** A card's facts as the engine wants them. A race can be a number too large for JSON, so it travels as text. */
const revive = ({ code, facts }) => ({
  code,
  ...facts,
  race: BigInt(facts.race),
});

/** `engine` is the hash of the engine's .wasm, which the built worker holds. */
export function createFiles(load, { engine: engineHash = null } = {}) {
  /** What has been read, by name. One that failed is asked for again. */
  const held = new Map();

  function bytesOf(name, hash) {
    if (!isHash(hash)) return Promise.reject(new FileGone("A file"));
    const read = async () => {
      const bytes = await load(name).catch(() => null);
      if (bytes === null || (await hashOf(bytes)) !== hash)
        throw new FileGone(name);
      return bytes;
    };
    if (!held.has(name)) {
      const reading = read();
      held.set(name, reading);
      reading.catch(() => held.delete(name));
    }
    return held.get(name);
  }
  const json = async (name, hash) =>
    JSON.parse(new TextDecoder().decode(await bytesOf(name, hash)));

  let release = null;

  const files = {
    /** Reads a release, whose cards are then the ones `card` finds. */
    async release(hash) {
      const read = await json(`release.${hash}.json`, hash);
      release = read;
      return read;
    },
    /** `{ hash, card }` for any passcode in the release, or null when it has none. */
    async card(code) {
      const part = release?.index[code % PARTS];
      if (part === undefined || part === null) return null;
      const cards = await json(`index/${part}.json`, part).catch(() => {
        throw new FileGone("The list of cards", [code]);
      });
      const hash = Object.hasOwn(cards, code) ? cards[code] : null;
      if (hash === null) return null;
      try {
        return { hash, card: await files.cardByHash(hash) };
      } catch {
        throw new FileGone(`Card ${code}`, [code]);
      }
    },
    /**
     * One card: `{ facts, script, tokens, cant }`. Its facts are what the engine is given, its own number included, and
     * `tokens` are `[{ name, facts }]`.
     */
    async cardByHash(hash) {
      const card = await json(`cards/${hash}.json`, hash);
      return {
        ...card,
        facts: revive(card),
        tokens: card.tokens.map((token) => ({
          name: token.name,
          facts: revive(token),
        })),
      };
    },
    /** The scripts that every duel may ask for, by file name. */
    shared: (hash) => json(`shared.${hash}.json`, hash),
    /** The engine's .wasm. */
    engine: () => bytesOf(`engine.${engineHash}.wasm`, engineHash),
  };
  return files;
}
