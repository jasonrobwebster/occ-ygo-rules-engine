// The two kinds of number that a card has, with false files whose downloads end in the order that a test wants.
import assert from "node:assert/strict";
import { test } from "node:test";
import { createBook, Missing } from "./book.mjs";

/** Two cards, each with the other's code as its number: a monster and a Spell. */
const [RIDER, LAND] = [101, 102];
/** A card with a second number for other art. The engine's is the main one. */
const [KNIGHT, KNIGHT_ART] = [201, 202];
/** In no release, and the number of a token that the knight makes. */
const [NOWHERE, TOKEN] = [999, 203];

const fileFor = (number, type, more = {}) => ({
  ...{ code: number, script: `--${number}`, tokens: [], cant: null },
  facts: { code: number, type },
  ...more,
});
const knight = fileFor(KNIGHT, 4, {
  tokens: [{ name: "Page", facts: { code: TOKEN, type: 5 } }],
});
const RELEASE = {
  [RIDER]: fileFor(LAND, 1, { cant: "token" }),
  [LAND]: fileFor(RIDER, 2),
  [KNIGHT]: knight,
  [KNIGHT_ART]: knight,
};
const hashOf = (code) => `new ${code === KNIGHT_ART ? KNIGHT : code}`;
/** What a kept game from before has for the rider: the file under its own number. */
const OLD = { "old rider": fileFor(RIDER, 1, { script: "--old" }) };

/**
 * A book on those files. `last` is the code whose file ends its download after all others, `gone` are codes whose file is
 * gone, and `asked` lists what was fetched.
 */
function open({ last = null, gone = [], kept } = {}) {
  const asked = [];
  const files = {
    async card(code) {
      asked.push(code);
      if (code === last) await new Promise((done) => setTimeout(done, 5));
      if (gone.includes(code))
        throw Object.assign(new Error("gone"), {
          ...{ name: "FileGone", codes: [code] },
        });
      const card = RELEASE[code];
      return card === undefined ? null : { hash: hashOf(code), card };
    },
    cardByHash: async (hash) => OLD[hash],
  };
  return { asked, book: createBook({ files, shared: "shared", kept }) };
}
/** Asks as the engine does, and gives the script it gets once nothing is missing. */
async function engineGets(book, number) {
  for (let round = 0; round < 3; round += 1) {
    book.data(number);
    const script = book.script(`c${number}.lua`);
    try {
      book.check();
      return script;
    } catch (error) {
      assert.ok(error instanceof Missing);
      await book.fetch(error.codes, error.numbers);
    }
  }
  throw new Error("It is missed for ever");
}

test("two cards that hold each other's number are each found by either kind, in any order", async () => {
  for (const codes of [
    [RIDER, LAND],
    [LAND, RIDER],
  ])
    for (const last of codes) {
      const { book } = open({ last });
      await book.fetch(codes);
      for (const [code, number, type, why] of [
        [RIDER, LAND, 1, "token"],
        [LAND, RIDER, 2, null],
      ]) {
        assert.deepEqual(book.facts(code).data, { code: number, type });
        assert.deepEqual(book.factsOf(number).data, { code: number, type });
        assert.deepEqual(book.data(number), { code: number, type });
        assert.equal(book.script(`c${number}.lua`), `--${number}`);
        assert.equal(book.scriptOf(code).code, number);
        assert.equal(book.codeOf(number), code);
        assert.equal(book.cant([code])[0]?.why ?? null, why);
      }
      assert.equal(book.lacks(), false);
    }
});

test("a card that the engine asks for and nobody dealt is found, also when its number is another card's code", async () => {
  for (const dealt of [[], [LAND]]) {
    const { book } = open();
    await book.fetch(dealt);
    assert.equal(await engineGets(book, LAND), `--${LAND}`);
    assert.equal(book.codeOf(LAND), RIDER);
    assert.deepEqual(Object.keys(book.used().cards), [`${RIDER}`]);
  }
  // Another art's number has no card of its own, so the engine is given the one with that art, by the number it asked.
  const { book } = open();
  assert.equal(await engineGets(book, KNIGHT_ART), `--${KNIGHT}`);
  assert.deepEqual(book.data(KNIGHT_ART), { code: KNIGHT_ART, type: 4 });
  assert.equal(await engineGets(book, NOWHERE), null);
  assert.deepEqual(book.unread(), [`card ${NOWHERE}`]);
  assert.equal(book.codeOf(NOWHERE), NOWHERE);
});

test("a token is found by either kind of number, and no file is asked for it", async () => {
  const { book, asked } = open();
  await book.fetch([KNIGHT]);
  for (const known of [book.facts(TOKEN), book.factsOf(TOKEN)])
    assert.equal(known.name, "Page");
  assert.equal(await engineGets(book, TOKEN), null);
  assert.equal(book.codeOf(TOKEN), TOKEN);
  assert.deepEqual([asked, book.unread()], [[KNIGHT], []]);
});

test("a kept game names the files that were played with by the app's numbers, and both of a card's", async () => {
  const { book } = open();
  await book.fetch([KNIGHT_ART, KNIGHT, RIDER, LAND]);
  assert.deepEqual(book.used(), { shared: "shared", cards: {} });
  book.data(KNIGHT);
  book.use(RIDER);
  assert.deepEqual(book.used().cards, {
    ...{ [RIDER]: hashOf(RIDER), [KNIGHT]: hashOf(KNIGHT) },
    [KNIGHT_ART]: hashOf(KNIGHT),
  });
  // The first one that was dealt is the one that is told.
  assert.equal(book.codeOf(KNIGHT), KNIGHT_ART);
});

test("a kept game's card isn't replaced by a newer one with the same number", async () => {
  for (const last of [null, RIDER]) {
    const { book } = open({ last, kept: { [RIDER]: "old rider" } });
    await book.fetch([RIDER, LAND]);
    assert.equal(await engineGets(book, RIDER), "--old");
    assert.equal(book.codeOf(RIDER), RIDER);
    // Once it is named, the newer one's file is kept too.
    book.use(LAND);
    assert.deepEqual(book.used().cards, {
      ...{ [RIDER]: "old rider", [LAND]: hashOf(LAND) },
    });
  }
});

test("when files are gone all of them are named, and the others are here", async () => {
  const { book } = open({ gone: [KNIGHT, RIDER] });
  // The engine's number leads to the rider only through the land's file.
  await assert.rejects(book.fetch([KNIGHT, LAND], [LAND]), {
    ...{ name: "FileGone", codes: [RIDER, KNIGHT] },
  });
  assert.equal(book.facts(LAND).data.type, 2);
});
