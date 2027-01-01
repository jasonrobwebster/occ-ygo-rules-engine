// The scripts and card facts a game has. The engine wants a script the moment it asks and a host can only fetch one
// later, so what isn't here yet is written down, and `check` then stops the duel. It is played again once it is here.
import { unknownOf } from "../scripts/tokens.mjs";

/** Every duel asks for this one, for cards that aren't real ones. No release has it. */
const NOT_OURS = "proc_unofficial.lua";

/** Thrown when a duel asked for cards that aren't here yet. */
export class Missing extends Error {
  name = "Missing";
  constructor(codes) {
    super("Something the duel needs isn't here yet");
    this.codes = codes;
  }
}

/**
 * - `files` is createFiles';
 * - `scripts` are the shared ones by file name, and `shared` that file's hash;
 * - `kept` is each card's file by its number, as a kept game says. A card it doesn't name comes from the release.
 */
export function createBook({ files, scripts: given = {}, shared, kept = {} }) {
  const scripts = new Map(Object.entries(given));
  /** By number: `{ hash, card }`, or null for one that no release has. */
  const cards = new Map();
  /** By number, the tokens of the cards here, which have no file of their own. */
  const tokens = new Map();
  /** The cards the engine has been given. */
  const played = new Set();
  let lack = new Set();
  /** What was asked for and doesn't exist, since `unread` last gave it. */
  let absent = new Set();

  const fileOf = async (code) => {
    const hash = kept[code];
    return hash === undefined
      ? files.card(code)
      : { hash, card: await files.cardByHash(hash) };
  };

  const book = {
    /** Fetches cards by number. When some are gone, the error names all of them. */
    async fetch(codes) {
      const gone = [];
      await Promise.all(
        [...new Set(codes)].map(async (code) => {
          if (cards.has(code)) return;
          let found;
          try {
            found = await fileOf(code);
          } catch (error) {
            if (error.name !== "FileGone") throw error;
            gone.push(code);
            return;
          }
          cards.set(code, found);
          // The engine's number for a card can be another of its numbers.
          const own = found?.card.facts.code;
          if (found !== null && !cards.has(own)) cards.set(own, found);
          for (const { name, facts } of found?.card.tokens ?? []) {
            const { code: maker, script } = found.card;
            const unknown = unknownOf({ code: maker, script, token: facts });
            tokens.set(facts.code, { name, data: facts, unknown });
          }
        }),
      );
      if (gone.length === 0) return;
      const error = new Error("Some cards' files are gone");
      throw Object.assign(error, {
        name: "FileGone",
        codes: gone.sort((a, b) => a - b),
      });
    },

    /**
     * `{ name, data }` by any of a card's numbers, or null. `data` is what the engine is given, `data.code` being its own
     * number for the card. Only a token has a name, and `unknown`: `{ atk, def }`, each whether its card says "?" there. The
     * engine isn't told that.
     */
    facts(code) {
      const data = cards.get(code)?.card.facts;
      if (data !== undefined) return { name: null, data };
      if (tokens.has(code)) return tokens.get(code);
      // 0 is the engine's own "no card".
      if (code !== 0 && !cards.has(code)) lack.add(code);
      return null;
    },
    /** The same for the engine, which gets back the number it asked by. */
    data(code) {
      const known = book.facts(code);
      if (cards.has(code)) played.add(cards.get(code));
      if (known !== null) return { ...known.data, code };
      if (code !== 0) absent.add(`card ${code}`);
      return null;
    },
    /** A script's text, or null when there is none or it isn't here yet. */
    script(name) {
      if (scripts.has(name)) return scripts.get(name);
      const code = Number(/^c(\d+)\.lua$/.exec(name)?.[1] ?? Number.NaN);
      // The engine asks for card 0's once, for the card it uses as nobody's.
      if (code === 0) return null;
      if (Number.isNaN(code)) {
        if (name !== NOT_OURS) absent.add(`the script ${name}`);
        return null;
      }
      if (tokens.has(code)) return null;
      if (!cards.has(code)) {
        lack.add(code);
        return null;
      }
      const found = cards.get(code);
      if (found === null) absent.add(`card ${code}`);
      return found?.card.script ?? null;
    },

    /** The script of a card that has been fetched, and the number it is written for, or null. The engine isn't asking. */
    scriptOf(code) {
      const card = cards.get(code)?.card;
      return card?.script ? { code: card.code, script: card.script } : null;
    },

    lacks: () => lack.size > 0,
    /** Stops here when something was asked for that isn't here yet. */
    check() {
      if (lack.size === 0) return;
      const codes = [...lack];
      lack = new Set();
      absent = new Set();
      throw new Missing(codes);
    },
    /** What was asked for since the last time and is in no release, in words. */
    unread() {
      const words = [...absent];
      absent = new Set();
      return words;
    },
    /** Which of these cards, once fetched, can't be played: `[{ code, why }]`. */
    cant: (codes) =>
      [...new Set(codes)].flatMap((code) => {
        const found = cards.get(code) ?? null;
        const why = found === null ? "unknown" : found.card.cant;
        return why === null ? [] : [{ code, why }];
      }),
    /** Every file the engine was given, for a kept game. */
    used: () => ({
      shared,
      cards: Object.fromEntries(
        [...cards]
          .filter(([, found]) => found !== null && played.has(found))
          .sort(([a], [b]) => a - b)
          .map(([code, { hash }]) => [code, hash]),
      ),
    }),
  };
  return book;
}
