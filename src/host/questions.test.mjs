import assert from "node:assert/strict";
import { test } from "node:test";
import { allows } from "../engine/allows.mjs";
import {
  ATTRIBUTE,
  LOCATION as L,
  MESSAGE as M,
  OPCODE as O,
  TYPE,
} from "../engine/numbers.mjs";
import { WHYS } from "../messages/list.mjs";
import { questionOf } from "./questions.mjs";

const ask = (prompt, about = {}) =>
  questionOf(
    { player: 0, ...prompt },
    {
      find: () => null,
      passcodeOf: (number) => number,
      ...{ facts: () => null, factsOf: () => null },
      now: () => ({ level: 4, position: 1 }),
      ...{ yesOf: () => null, isTopOrBottom: () => false },
      ...{ hint: null, links: 0, acting: null, ...about },
    },
  );
const cards = (key, values) =>
  values.map((value, sequence) => ({
    ...{ code: 1, controller: 0, location: L.MZONE, sequence, [key]: value },
  }));
/** A prompt for a test's words, whose big numbers JSON doesn't take. */
const shown = (prompt) =>
  Object.entries(prompt).map(([key, value]) => `${key}: ${String(value)}`);
const taken = (asked, ...ids) => asked.read({ ids }) !== null;

test("Tributes that count as two make the number, and are only then given a total", () => {
  const prompt = { type: M.SELECT_TRIBUTE, min: 2, max: 2 };
  const plain = ask({ ...prompt, selects: cards("release_param", [1, 1]) });
  assert.equal(plain.question.total, null);
  assert.ok(!taken(plain, "card:0"));
  assert.ok(taken(plain, "card:0", "card:1"));
  const twice = ask({ ...prompt, selects: cards("release_param", [1, 2]) });
  assert.equal(twice.question.total.need, 2);
  assert.ok(!taken(twice, "card:0"));
  assert.ok(taken(twice, "card:1"));
});

test("Levels must make the total, with either number of a card that has two", () => {
  const exact = ask({
    ...{ type: M.SELECT_SUM, amount: 8, min: 1, max: 3 },
    selects_must: cards("amount", [2]),
    // The last counts as 1 or as 4.
    selects: cards("amount", [3, 2, (4 << 16) | 1]),
  });
  assert.equal(exact.question.total.need, 6);
  assert.deepEqual(exact.question.total.values["card:2"], [1, 4]);
  assert.ok(taken(exact, "card:0", "card:1", "card:2"));
  assert.ok(taken(exact, "card:1", "card:2"));
  assert.ok(!taken(exact, "card:0", "card:2"));

  const least = ask({
    ...{ type: M.SELECT_SUM, amount: 6, min: 0, max: 0, selects_must: [] },
    selects: cards("amount", [4, 3, 6]),
  });
  assert.ok(taken(least, "card:0", "card:1"));
  assert.ok(taken(least, "card:2"));
  // With one to spare.
  assert.ok(!taken(least, "card:0", "card:2"));
});

test("a pick has a word for what it is for, and none when the engine's number doesn't say", () => {
  const prompts = [
    { type: M.SELECT_CARD, min: 1, max: 1, selects: cards("n", [0]) },
    {
      ...{ type: M.SELECT_UNSELECT_CARD, can_finish: false, min: 1, max: 1 },
      ...{ select_cards: cards("n", [0]), unselect_cards: [] },
    },
  ];
  for (const [why, ...hints] of [
    ["tribute", 500, 531],
    ["discard", 501],
    ["destroy", 502],
    ["banish", 503],
    ["to-gy", 504],
    ["return-to-hand", 505],
    ["add", 506],
    ["return-to-deck", 507],
    ["special-summon", 509],
    ["set", 510],
    ["material", 511, 512, 513, 533],
    ["target", 516, 549, 551],
    ["equip", 518],
    ["zone", 569, 570, 571],
    // "A face-up card", a number with no word, a text of a card's own script, and nothing said.
    [null, 514, 508, (7 << 20) | 3, null],
  ]) {
    // A word that isn't on the list would never leave the program.
    assert.ok(why === null || WHYS.includes(why), why);
    for (const hint of hints)
      for (const prompt of prompts)
        assert.equal(ask(prompt, { hint }).question.why, why, `${hint}`);
  }
});

test("a yes-or-no says what Yes does, in the card's own words or the engine's, and a trigger never", () => {
  const card = cards("n", [0])[0];
  const kinds = [
    (description) => ({ type: M.SELECT_YESNO, description }),
    (description) => ({ type: M.SELECT_EFFECTYN, ...card, description }),
  ];
  const own = (text) => (7n << 20n) | BigInt(text);
  const yesOf = ({ code, text }) => (code === 7 && text === 3 ? "add" : null);
  for (const [description, why] of [
    [own(3), "add"],
    [own(4), null],
    [94n, "activate-now"],
    [96n, "replace-destruction"],
    // Another number of the engine's own, whether to activate a trigger, and nothing said.
    [210n, null],
    [221n, null],
    [0n, null],
  ])
    for (const kind of kinds) {
      const prompt = kind(description);
      // What was last picked for says nothing about a yes.
      const { question } = ask(prompt, { yesOf, hint: 502 });
      assert.equal(question.why, why, `${shown(prompt)}`);
      assert.ok(why === null || WHYS.includes(why), why);
    }
});

test("a choice between two of a card's own words is between the top and the bottom where its script says so", () => {
  const own = (text, code = 7n) => (code << 20n) | BigInt(text);
  const isTopOrBottom = (first, second) =>
    first.code === 7 && first.text === 2 && second.text === 3;
  for (const [options, why] of [
    [[own(2), own(3)], "top-or-bottom"],
    [[own(3), own(2)], null],
    [[own(2), own(3), own(4)], null],
    [[own(2)], null],
    [[own(2), 1190n], null],
    [[0n, own(3)], null],
  ]) {
    const prompt = { type: M.SELECT_OPTION, options };
    const { question } = ask(prompt, { isTopOrBottom });
    assert.equal(question.why, why, `${shown(prompt)}`);
    assert.ok(why === null || WHYS.includes(why), why);
  }
});

test("an order is given back as each card's place in it", () => {
  const asked = ask({ type: M.SORT_CARD, cards: cards("n", [0, 0, 0]) });
  assert.equal(asked.question.ordered, true);
  const { counters } = asked.read({ ids: ["card:2", "card:0", "card:1"] });
  assert.deepEqual(
    new Uint8Array(new Uint16Array(counters).buffer),
    new Uint8Array([1, 2, 0, 0]),
  );
});

test("counters are taken by naming a card once for each", () => {
  const asked = ask({
    ...{ type: M.SELECT_COUNTER, count: 3 },
    cards: cards("count", [2, 1]),
  });
  assert.deepEqual(
    asked.question.choices.map(({ max }) => max),
    [2, 1],
  );
  assert.ok(taken(asked, "card:0", "card:1", "card:0"));
  assert.ok(!taken(asked, "card:1", "card:1", "card:0"));
  assert.ok(!taken(asked, "card:0", "card:0"));
});

test("a zone that both seats share is offered once", () => {
  const free = ~((1 << 5) | (1 << 6) | (1 << 21) | (1 << 22));
  const { question } = ask({
    ...{ type: M.SELECT_PLACE, count: 1, field_mask: free },
  });
  assert.deepEqual(
    question.choices.map(({ place }) => [place.zone, place.slot]),
    [
      ["emz", 0],
      ["emz", 1],
    ],
  );
});

test("words are a card's, or the engine's own under the code 0, and a yes-or-no has those of what it asks", () => {
  const prompt = { type: M.SELECT_OPTION, options: [1190n, 1191n, 0n] };
  const { question } = ask(prompt);
  assert.deepEqual(
    question.choices.map(({ value }) => value),
    [{ code: 0, text: 1190 }, { code: 0, text: 1191 }, null],
  );
  assert.equal(question.effect, null);
  const own = (7n << 20n) | 3n;
  const offer = { ...cards("n", [0])[0], description: own };
  assert.deepEqual(ask({ type: M.SELECT_EFFECTYN, ...offer }).question.effect, {
    code: 7,
    text: 3,
  });
  assert.deepEqual(
    ask({ type: M.SELECT_YESNO, description: 210n }).question.effect,
    { code: 0, text: 210 },
  );
});

test("a question is a trigger's only when the engine says so, and else a response", () => {
  const card = { ...cards("n", [0])[0], description: 0n };
  const chain = { type: M.SELECT_CHAIN, forced: false, selects: [card] };
  const offer = { ...card, type: M.SELECT_EFFECTYN };
  for (const [prompt, trigger] of [
    [{ ...chain, spe_count: 0x7f }, true],
    [{ ...chain, spe_count: 0x7f, forced: true }, true],
    [{ ...chain, spe_count: 0 }, false],
    [{ ...chain, spe_count: 1 }, false],
    [{ ...offer, description: 221n }, true],
    [{ ...offer, description: 0n }, true],
    // A replacement, and words of the card's own.
    [{ ...offer, description: 96n }, false],
    [{ ...offer, description: 1n << 20n }, false],
    [{ type: M.SELECT_YESNO, description: 221n }, false],
    [{ type: M.SELECT_OPTION, options: [221n] }, false],
  ])
    assert.equal(
      ask(prompt).question.trigger,
      trigger,
      JSON.stringify(shown(prompt)),
    );
});

test("cards that are picked one at a time say whether more may follow", () => {
  const more = (min, max, picked) =>
    ask({
      ...{ type: M.SELECT_UNSELECT_CARD, can_finish: false, min, max },
      select_cards: cards("n", [0, 0]),
      unselect_cards: cards("n", Array(picked).fill(0)),
    }).question.more;
  assert.deepEqual([more(2, 2, 0), more(2, 2, 1)], [true, false]);
  assert.deepEqual([more(1, 3, 1), more(1, 3, 2)], [true, false]);
  // The Summons ask with 1 and 1 whatever they need, so it isn't known.
  assert.deepEqual([more(1, 1, 0), more(1, 1, 2)], [true, true]);
  const all = { type: M.SELECT_CARD, min: 1, max: 2 };
  assert.equal(
    ask({ ...all, selects: cards("n", [0, 0]) }).question.more,
    false,
  );
});

test("a question inside an effect says which, and an offer is inside none", () => {
  const of = { code: 7, text: 3 };
  const [card] = cards("count", [1]);
  for (const [prompt, inside] of [
    [{ type: M.SELECT_CARD, min: 1, max: 1, selects: [card] }, of],
    [{ type: M.SELECT_PLACE, count: 1, field_mask: ~1 }, of],
    [{ type: M.SELECT_COUNTER, count: 1, cards: [card] }, of],
    [{ type: M.SELECT_OPTION, options: [573n] }, of],
    [{ type: M.SELECT_YESNO, description: 210n }, of],
    [{ type: M.ANNOUNCE_CARD, opcodes: [] }, of],
    [{ ...card, type: M.SELECT_EFFECTYN, description: 221n }, null],
  ]) {
    assert.deepEqual(ask(prompt, { of }).question.of, inside);
    assert.equal(ask(prompt).question.of, null);
  }
});

test("what a move does is told from where its card is and what it is", () => {
  const facts = new Map([
    [1, TYPE.MONSTER | TYPE.PENDULUM],
    [2, TYPE.MONSTER | TYPE.LINK],
    [3, TYPE.SPELL],
  ]);
  const where = (code, location, description) => ({
    ...{ code, controller: 0, location, sequence: 0, description },
  });
  const { question } = ask(
    {
      type: M.SELECT_IDLECMD,
      summons: [],
      special_summons: [
        ...[where(1, L.SZONE), where(2, L.EXTRA), where(1, L.HAND)],
      ],
      ...{ pos_changes: [], monster_sets: [], spell_sets: [] },
      activates: [
        ...[where(1, L.HAND, 1160n), where(1, L.HAND, (1n << 20n) | 2n)],
        ...[where(3, L.HAND, 0n), where(3, L.SZONE, 0n)],
      ],
      ...{ to_bp: true, to_ep: true },
    },
    { factsOf: (number) => ({ data: { type: facts.get(number) } }) },
  );
  assert.deepEqual(
    question.moves.map((move) => move.do),
    [
      ...["pendulum-summon", "link-summon", "special-summon"],
      ...["activate", "activate-effect", "activate", "activate-effect"],
    ],
  );
  assert.deepEqual(question.moves[4].effect, { code: 1, text: 2 });
});

test("a named card is the one with the app's number, and the engine is told its own number", () => {
  // Two cards that hold each other's number.
  const facts = (code) => ({
    data: {
      ...{ code: 3 - code, alias: 0 },
      type: code === 1 ? TYPE.SPELL : TYPE.TRAP,
    },
  });
  const { read } = ask(
    { type: M.ANNOUNCE_CARD, opcodes: [BigInt(TYPE.SPELL), O.ISTYPE] },
    { facts, factsOf: (number) => facts(3 - number) },
  );
  assert.equal(read({ code: 1 })?.card, 2);
  assert.equal(read({ code: 2 }), null);
});

test("a card may be named when the engine's rule holds for it", () => {
  const card = {
    ...{ code: 100, alias: 0, setcodes: [0x1019], race: 8192n },
    ...{ type: TYPE.MONSTER, attribute: ATTRIBUTE.DARK },
  };
  const may = (rule, more) => allows(rule, { ...card, ...more });
  assert.ok(may([BigInt(TYPE.MONSTER), O.ISTYPE]));
  assert.ok(!may([BigInt(TYPE.SPELL), O.ISTYPE]));
  assert.ok(may([0x19n, O.ISSETCARD]));
  assert.ok(!may([0x2019n, O.ISSETCARD]));
  assert.ok(may([100n, O.ISCODE, 5n, O.ISCODE, O.OR]));
  assert.ok(!may([100n, O.ISCODE, O.NOT]));
  // An attribute is held against the card's own, not against its number.
  assert.ok(may([BigInt(ATTRIBUTE.DARK), O.ISATTRIBUTE]));
  assert.ok(!may([BigInt(ATTRIBUTE.FIRE), O.ISATTRIBUTE]));

  const any = [BigInt(TYPE.MONSTER), O.ISTYPE];
  assert.ok(!may(any, { alias: 7 }));
  assert.ok(may([...any, O.ALLOW_ALIASES], { alias: 7 }));
  const token = { type: TYPE.MONSTER | TYPE.TOKEN };
  assert.ok(!may(any, token));
  assert.ok(may([...any, O.ALLOW_TOKENS], token));
});
