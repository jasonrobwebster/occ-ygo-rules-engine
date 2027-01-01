// The scripts and card facts a game has. The engine wants a script the moment it asks and a host can only fetch one
// later, so what isn't here yet is written down, and `check` then stops the duel. It is played again once it is here.
//
// A card has two kinds of number, and one card's can be the other kind of another card. So everything here says which kind
// it takes: a `code` is the app's, and a `number` the engine's, which is the one of the card's script.
import { unknownOf } from "../scripts/tokens.mjs";

/** Every duel asks for this one, for cards that aren't real ones. No release has it. */
const NOT_OURS = "proc_unofficial.lua";

/** Thrown when a duel asked for cards that aren't here yet, by either kind of number. Both lists are for `fetch`. */
export class Missing extends Error {
  name = "Missing";
  constructor(codes, numbers) {
    super("Something the duel needs isn't here yet");
    this.codes = codes;
    this.numbers = numbers;
  }
}

/**
 * - `files` is createFiles';
 * - `scripts` are the shared ones by file name, and `shared` that file's hash;
 * - `kept` is each card's file by its code, as a kept game says. A card it doesn't name comes from the release.
 */
export function createBook({ files, scripts: given = {}, shared, kept = {} }) {
  const scripts = new Map(Object.entries(given));
  /** By code: `{ hash, card }`, or null for one that no release has. */
  const byCode = new Map();
  /** By number: the same with the `code` that the file was found under, or null. */
  const byNumber = new Map();
  /** By number, the tokens of the cards here, which have no file of their own. The app has no other number for them. */
  const tokens = new Map();
  /** The hashes of the files that the engine was given, or that are of a named card. */
  const played = new Set();
  let lackCodes = new Set();
  let lackNumbers = new Set();
  /** What was asked for and doesn't exist, since `unread` last gave it. */
  let absent = new Set();

  const numberIn = (found) => found.card.facts.code;
  /** `{ code, hash, card }`, or null when no release has it. An error about a file that is gone has the code. */
  async function fileOf(code) {
    const hash = kept[code];
    try {
      const found =
        hash === undefined
          ? await files.card(code)
          : { hash, card: await files.cardByHash(hash) };
      return found === null ? null : { code, ...found };
    } catch (error) {
      if (error.name === "FileGone") error.codes = [code];
      throw error;
    }
  }
  /**
   * The same for a number of the engine's, whose card nobody dealt. The release has codes only, so it is looked for as one.
   * When that is another card's, which has the number of its own as a code, the card is under that.
   */
  async function fileOfNumber(number) {
    const first = await fileOf(number);
    if (first === null || numberIn(first) === number) return first;
    const second = await fileOf(numberIn(first));
    return second !== null && numberIn(second) === number ? second : first;
  }

  /** What is there stays, so that a kept game's own file is never replaced by a newer one. */
  const enter = (list, key, found) => {
    if (!list.has(key)) list.set(key, found);
  };
  function put(found) {
    enter(byCode, found.code, found);
    enter(byNumber, numberIn(found), found);
    for (const { name, facts } of found.card.tokens) {
      const { code: maker, script } = found.card;
      const unknown = unknownOf({ code: maker, script, token: facts });
      enter(tokens, facts.code, { name, data: facts, unknown });
    }
  }

  /**
   * `{ name, data }`, or null. `data` is what the engine is given, `data.code` being its own number for the card. Only a
   * token has a name, and `unknown`: `{ atk, def }`, each whether its card says "?" there. The engine isn't told that.
   */
  function factsIn(list, key, lack) {
    const data = list.get(key)?.card.facts;
    if (data !== undefined) return { name: null, data };
    if (tokens.has(key)) return tokens.get(key);
    // 0 is the engine's own "no card".
    if (key !== 0 && !list.has(key)) lack.add(key);
    return null;
  }

  const book = {
    /**
     * Fetches cards by either kind of number. They are entered in the order asked, whichever comes first. When some are
     * gone, the error names all of them, and the others are here.
     */
    async fetch(codes, numbers = []) {
      const gone = new Set();
      const look = (list, keys, find) =>
        Promise.all(
          [...new Set(keys)]
            .filter((key) => !list.has(key))
            .map(async (key) => {
              try {
                return [key, await find(key)];
              } catch (error) {
                if (error.name !== "FileGone") throw error;
                for (const code of error.codes) gone.add(code);
                return null;
              }
            }),
        );
      const [cards, asked] = await Promise.all([
        look(byCode, codes, fileOf),
        look(byNumber, numbers, fileOfNumber),
      ]);
      for (const [code, found] of cards.filter((one) => one !== null))
        if (found === null) enter(byCode, code, null);
        else put(found);
      for (const [number, found] of asked.filter((one) => one !== null)) {
        // It may be only another art's, and is then known by both.
        enter(byNumber, number, found);
        if (found !== null) put(found);
      }
      if (gone.size === 0) return;
      const error = new Error("Some cards' files are gone");
      throw Object.assign(error, {
        name: "FileGone",
        codes: [...gone].sort((a, b) => a - b),
      });
    },

    /** What is known of a card, as factsIn says, by its code. */
    facts: (code) => factsIn(byCode, code, lackCodes),
    /** The same by its number. */
    factsOf: (number) => factsIn(byNumber, number, lackNumbers),
    /** The code of a card for a number of the engine's: the one its file was found under, or else the number itself. */
    codeOf: (number) => byNumber.get(number)?.code ?? number,
    /** The facts for the engine, which gets back the number it asked by. */
    data(number) {
      const known = book.factsOf(number);
      const found = byNumber.get(number);
      if (found) played.add(found.hash);
      if (known !== null) return { ...known.data, code: number };
      if (number !== 0) absent.add(`card ${number}`);
      return null;
    },
    /** A script's text for the engine, or null when there is none or it isn't here yet. */
    script(name) {
      if (scripts.has(name)) return scripts.get(name);
      const number = Number(/^c(\d+)\.lua$/.exec(name)?.[1] ?? Number.NaN);
      // The engine asks for card 0's once, for the card it uses as nobody's.
      if (number === 0) return null;
      if (Number.isNaN(number)) {
        if (name !== NOT_OURS) absent.add(`the script ${name}`);
        return null;
      }
      const found = byNumber.get(number);
      if (found) return found.card.script;
      if (tokens.has(number)) return null;
      if (found === undefined) lackNumbers.add(number);
      else absent.add(`card ${number}`);
      return null;
    },

    /** The script of a card that has been fetched, and the number it is written for, or null. The engine isn't asking. */
    scriptOf(code) {
      const card = byCode.get(code)?.card;
      return card?.script ? { code: card.code, script: card.script } : null;
    },
    /** A card that is named needs its file in a kept game, also when the engine is never given it. */
    use(code) {
      const found = byCode.get(code);
      if (found) played.add(found.hash);
    },

    lacks: () => lackCodes.size > 0 || lackNumbers.size > 0,
    /** Stops here when something was asked for that isn't here yet. */
    check() {
      if (!book.lacks()) return;
      const missing = new Missing([...lackCodes], [...lackNumbers]);
      lackCodes.clear();
      lackNumbers.clear();
      absent = new Set();
      throw missing;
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
        const found = byCode.get(code) ?? null;
        const why = found === null ? "unknown" : found.card.cant;
        return why === null ? [] : [{ code, why }];
      }),
    /** Every file that was played with, for a kept game, by each code that it was found under. */
    used: () => ({
      shared,
      cards: Object.fromEntries(
        [...byCode]
          .filter(([, found]) => found !== null && played.has(found.hash))
          .sort(([a], [b]) => a - b)
          .map(([code, { hash }]) => [code, hash]),
      ),
    }),
  };
  return book;
}
