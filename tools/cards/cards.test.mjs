// The data, from made-up cards and scripts.
import assert from "node:assert/strict";
import { test } from "node:test";
import { DECKS, deckCodes } from "../../test/decks/index.mjs";
import { archetypesAsked, hashOf, makeData } from "./make.mjs";
import { scriptsFrom } from "./scripts.mjs";

const SHARED = {
  "constant.lua": `
TYPE_MONSTER = 0x1
TYPE_SPELL   = 0x2
TYPE_NORMAL  = 0x10 --not an effect
TYPE_EFFECT  = 0x20
TYPE_FUSION  = 0x40
TYPE_TUNER   = 0x1000
TYPE_TOKEN   = 0x4000
TYPE_EQUIP   = 0x40000
TYPE_PENDULUM = 0x1000000
TYPE_SPSUMMON = 0x2000000
TYPES_TOKEN  = TYPE_MONSTER|TYPE_NORMAL|TYPE_TOKEN
ATTRIBUTE_WIND = 0x8
RACE_PLANT = 0x400
RACE_SEASERPENT = 0x40000
RACE_YOKAI = 0x4000000000000000
`,
  "archetype_setcode_constants.lua": `
SET_LANTERN = 0x20
SET_LANTERN_KEEPER = 0x1020
SET_HERO = 0x8
SET_LV = 0x41
SET_BIKER = 0x9
`,
  "card_counter_constants.lua": "TOKEN_SEED = 900",
};
const ask = (code, rest) =>
  `Duel.IsPlayerCanSpecialSummonMonster(tp,${code},${rest})`;
const SEED = "0,TYPES_TOKEN,0,100,1,RACE_PLANT,ATTRIBUTE_WIND";

const card = (number, name, more = {}) => ({
  numbers: [number],
  name,
  kind: "monster",
  property: null,
  types: ["effect"],
  attribute: "wind",
  race: "plant",
  level: 4,
  atk: 1000,
  def: "?",
  scale: null,
  arrows: [],
  archetypes: [],
  effect: true,
  special: false,
  tokens: [],
  ...more,
  treated: { name: null, numbers: [], as: [], not: [], ...more.treated },
});

/**
 * Makes the data from `[card, script or null]` pairs, and gives a way to read a card's file by a passcode. `more` has
 * scripts that no card has the number of, by number, and `old` the ones of the folder "old".
 */
function make(pairs, byHand = {}, { more = {}, old = {} } = {}) {
  const lua = new Map([
    ...pairs.map(([{ numbers }, text]) => [numbers.at(-1), text]),
    ...Object.entries(more).map(([code, text]) => [Number(code), text]),
  ]);
  for (const [code, text] of lua) if (text === null) lua.delete(code);
  const scripts = scriptsFrom(
    SHARED,
    (code) => lua.get(code) ?? null,
    [...lua.keys()],
    (folder, code) => (folder === "old" ? (old[code] ?? null) : null),
  );
  const made = makeData({
    facts: { form: 1, cards: pairs.map(([one]) => one) },
    scripts,
    byHand: { archetypes: [], tokens: [], scripts: [], ...byHand },
    pins: [{ name: "scripts", version: "1" }],
  });
  const read = (name) => JSON.parse(made.files.get(name));
  const { index } = read(`release.${made.release}.json`);
  const cardOf = (code) =>
    read(`cards/${read(`index/${index[code % 256]}.json`)[code]}.json`);
  return { made, read, cardOf };
}

test("each file is named by its hash, and the same input gives the same bytes", () => {
  const pairs = [
    [card(1, "Lantern"), "--one"],
    [card(257, "Lamp", { numbers: [257, 300] }), "--two"],
  ];
  const { made, read, cardOf } = make(pairs);
  for (const [name, text] of made.files)
    assert.ok(name.includes(hashOf(text)), name);
  assert.deepEqual([...make(pairs).made.files], [...made.files]);

  // Alternate art leads to the same card, whose engine number is the one with a script.
  assert.deepEqual(cardOf(257), cardOf(300));
  assert.equal(cardOf(257).code, 300);
  const release = read(`release.${made.release}.json`);
  assert.equal(release.index.length, 256);
  assert.equal(
    read(`shared.${release.shared}.json`)["constant.lua"],
    SHARED["constant.lua"],
  );

  // A card's file doesn't depend on which other cards there are, also when it is always treated as one of them. That one
  // has the same number in both files, however its script was found.
  const treated = (name, number) =>
    card(number + 1, `New ${name}`, { treated: { name, numbers: [number] } });
  const both = [
    [card(10, "Beacon"), null],
    [card(20, "Wick"), null],
    [treated("Beacon", 10), ""],
    [treated("Wick", 20), ""],
  ];
  const byHand = { scripts: [{ card: "Wick", script: 902, line: "s.wick()" }] };
  const more = { more: { 901: "--Beacon", 902: "--Candle\ns.wick()" } };
  const all = make(both, byHand, more);
  const alone = make(both.slice(2), byHand, more);
  for (const [number, code] of [
    [10, 901],
    [20, 902],
  ]) {
    assert.equal(all.cardOf(number).code, code);
    assert.equal(all.cardOf(number + 1).facts.alias, code);
    assert.deepEqual(alone.cardOf(number + 1), all.cardOf(number + 1));
  }
});

test("a card with no script by number has the one script with its whole name in its first lines", () => {
  const body = "local s,id=GetID()";
  for (const [what, name, lines, expected] of [
    [
      "capitals, punctuation and spacing",
      "Lamp-Oil: Ash!",
      ["--  LAMP oil ash"],
      900,
    ],
    [
      "the third line, after a blank one",
      "Lamp",
      ["\uFEFF--灯\r\n\r\n--By me\r\n--Lamp\r"],
      900,
    ],
    ["a name that is there twice", "Lamp", ["--Lamp\n--lamp"], 900],
    ["a name in Japanese", "灯台「守」", ["--灯台 守"], 900],
    ["another name in Japanese", "灯台", ["--灯火"], null],
    ["an accent", "Lámp", ["--Lamp"], null],
    ["more words", "Lamp", ["--Lamp, pre-errata"], null],
    ["fewer words", "Lamp Oil", ["--Lamp"], null],
    [
      "a line after the first line of code",
      "Lamp",
      [`--灯\n${body}\n--Lamp`],
      null,
    ],
    ["two scripts", "Lamp", ["--Lamp", "--Lamp"], null],
    ["punctuation alone", "???", ["--???"], null],
    ["a rule of dashes", "???", ["-----"], null],
  ]) {
    const more = Object.fromEntries(
      lines.map((text, at) => [900 + at, `${text}\n${body}`]),
    );
    const { made, cardOf } = make([[card(1, name), null]], {}, { more });
    const { code, script, cant } = cardOf(1);
    assert.deepEqual(
      [code, script, cant],
      expected === null
        ? [1, null, "no-script"]
        : [expected, more[expected], null],
      what,
    );
    assert.deepEqual(
      made.joined,
      expected === null
        ? []
        : [{ number: 1, name, code, by: "name", passed: null }],
      what,
    );
  }
});

test("a script by number is passed over only when it is surely another card's", () => {
  const [lamp, wick] = ["--Lamp", "--Wick"];
  for (const [what, by, others, code, name = "Lamp"] of [
    ["another card's, and one script has this card's name", wick, [lamp], 900],
    ["another card's name as a later line", "--灯\n--WICK!", [lamp], 900],
    ["a name that no card has", "--Candle", [lamp], 1],
    ["both names", "--Wick\n--Lamp", [lamp], 1],
    ["no script with this card's name", wick, [], 1],
    ["two scripts with this card's name", wick, [lamp, lamp], 1],
    ["a card with no letter or digit in its name", wick, ["--???"], 1, "???"],
    ["another card's name after the code begins", "s()\n--Wick", [lamp], 1],
  ]) {
    const more = Object.fromEntries(others.map((text, at) => [900 + at, text]));
    const { made, cardOf } = make(
      [
        [card(1, name), by],
        [card(2, "Wick"), null],
      ],
      {},
      // The other card has a script of its own, so nothing is said of it.
      { more: { ...more, 2: "--Old wick" } },
    );
    assert.deepEqual(
      [cardOf(1).code, cardOf(1).script],
      [code, code === 1 ? by : more[code]],
      what,
    );
    assert.deepEqual(
      made.joined,
      code === 1 ? [] : [{ number: 1, name, code, by: "name", passed: 1 }],
      what,
    );
  }
});

test("a script that is passed over gives way to an entry by hand before a name, and the card's other numbers aren't tried", () => {
  const { made, cardOf } = make(
    [
      [card(5, "Lamp", { numbers: [5, 6] }), "--Lamp\ns.art()"],
      [card(7, "Wick"), "--Wick\ns.seven()"],
    ],
    { scripts: [{ card: "Lamp", script: 800, line: "s.lit()" }] },
    { more: { 5: "--Wick\ns.five()", 800: "s.lit()" } },
  );
  assert.equal(cardOf(5).code, 800);
  assert.deepEqual(made.joined, [
    { number: 5, name: "Lamp", code: 800, by: "hand", passed: 5 },
  ]);
});

test("two cards that hold each other's number each have their own script, whichever number each has", () => {
  const scripts = { more: { 1: "--Wick\ns.wick()", 2: "--Lamp\ns.lamp()" } };
  const made = (lamp, wick, { turned = false } = {}) => {
    const pairs = [
      [card(lamp, "Lamp"), scripts.more[lamp]],
      [card(wick, "Wick"), scripts.more[wick]],
      [card(3, "New", { treated: { name: "Lamp", numbers: [lamp] } }), ""],
    ];
    return make(turned ? pairs.reverse() : pairs, {}, scripts);
  };
  const crossed = made(1, 2);
  const [lamp, wick] = [crossed.cardOf(1), crossed.cardOf(2)];
  assert.deepEqual([lamp.code, lamp.script], [2, scripts.more[2]]);
  assert.deepEqual([wick.code, wick.script], [1, scripts.more[1]]);
  // The card that is always treated as one of them is given the same number for it.
  assert.equal(crossed.cardOf(3).facts.alias, 2);
  assert.deepEqual(
    crossed.made.joined.map(({ number, code, passed }) => [
      ...[number, code, passed],
    ]),
    [
      [1, 2, 1],
      [2, 1, 2],
    ],
  );

  const cardFiles = ({ made: { files } }) =>
    [...files.keys()].filter((name) => name.startsWith("cards/")).sort();
  const right = made(2, 1);
  assert.deepEqual(right.made.joined, []);
  assert.deepEqual(right.cardOf(2), lamp);
  for (const other of [right, made(1, 2, { turned: true })])
    assert.deepEqual(cardFiles(other), cardFiles(crossed));
});

test("a script by hand is used only while its line is there, after a number and before a name", () => {
  const entry = { card: "Lamp", script: 800, line: "s.lit(1, 2)" };
  const found = (given, { numbers = [1], own = null, by = entry } = {}) => {
    const { made, cardOf } = make(
      [[card(numbers[0], "Lamp", { numbers }), own]],
      { scripts: [by] },
      given,
    );
    const { code, script, cant } = cardOf(numbers[0]);
    return [code, script, cant, made.joined[0]?.by];
  };
  const lit = "--Candle\ns.lit(1,2)";
  const named = "--Lamp\ns.named()";
  const more = { 800: lit, 900: named };
  assert.deepEqual(found({ more }), [800, lit, null, "hand"]);
  // Its own number wins over both, also when that is the second one.
  assert.deepEqual(found({ more }, { numbers: [1, 5], own: "--Other" }), [
    ...[5, "--Other", null, undefined],
  ]);
  // The line has changed, or is only a comment now.
  for (const gone of ["s.lit(1,3)", "--s.lit(1,2)"]) {
    const without = { 800: gone };
    assert.deepEqual(found({ more: { ...without, 900: named } }), [
      ...[900, named, null, "name"],
    ]);
    assert.deepEqual(found({ more: without }), [
      ...[1, null, "no-script", undefined],
    ]);
  }

  // Another folder is read only for an entry that names it, and never by number or by name.
  const old = { 1: "--Lamp\ns.lit(1,2)", 800: lit };
  assert.deepEqual(found({ old }), [1, null, "no-script", undefined]);
  for (const script of [1, 800])
    assert.deepEqual(
      found({ old }, { by: { ...entry, script, folder: "old" } }),
      [...[script, old[script], null, "hand"]],
    );
});

test("facts become the engine's numbers", () => {
  const { cardOf } = make([
    [
      card(1, "Tide", {
        types: ["pendulum", "tuner", "effect"],
        race: "sea-serpent",
        special: true,
        scale: 8,
        treated: { name: "Old Tide", numbers: [70, 71] },
      }),
      "",
    ],
    [card(2, "Ghost", { race: "yokai" }), "e1:SetCode(EFFECT_ADD_CODE)"],
    [
      card(3, "Blade", {
        kind: "spell",
        property: "equip",
        types: [],
        attribute: null,
        race: null,
        level: null,
        atk: null,
        def: null,
      }),
      "",
    ],
  ]);
  assert.deepEqual(cardOf(1).facts, {
    alias: 70,
    setcodes: [],
    type: 0x1 + 0x20 + 0x1000 + 0x1000000 + 0x2000000,
    level: 4,
    race: `${0x40000}`,
    attribute: 8,
    attack: 1000,
    defense: -2,
    lscale: 8,
    rscale: 8,
    link_marker: 0,
  });
  assert.equal(cardOf(2).facts.race, `${0x4000000000000000n}`);
  assert.equal(cardOf(3).facts.type, 0x2 + 0x40000);
});

test("a card that can't be played is named, with why", () => {
  const makes = (line) => `${line}\nlocal token=Duel.CreateToken(tp,id+1)`;
  const token = { tokens: ["Seed Token"] };
  const { made, cardOf } = make([
    [card(1, "No script"), null],
    [card(2, "Plain", { types: ["normal"], effect: false }), null],
    [card(3, "Plain Fusion", { types: ["fusion"], effect: false }), null],
    [card(4, "Reads"), "--CreateToken(tp,id+1)"],
    [card(5, "No line", token), makes("")],
    [card(6, "No name"), makes(ask("id+1", SEED))],
    [
      card(7, "Not a number", token),
      makes(ask("id+1", SEED.replace("100", "c:GetDefense()"))),
    ],
    [
      card(8, "Two Levels", token),
      makes(ask("id+1", SEED) + ask("id+1", SEED.replace(",1,", ",2,"))),
    ],
    // Without its script it could never be placed as a Scale.
    [
      card(9, "Plain Scale", { types: ["pendulum", "normal"], effect: false }),
      null,
    ],
  ]);
  assert.deepEqual(
    made.cant.map(({ code, why }) => [code, why]),
    [
      [1, "no-script"],
      [3, "no-script"],
      [5, "token"],
      [6, "token"],
      [7, "token"],
      [8, "token"],
      [9, "no-script"],
    ],
  );
  assert.equal(cardOf(1).cant, "no-script");
  assert.equal(cardOf(2).cant, null);
  // Nothing is made up for a token that can't be read.
  assert.deepEqual(cardOf(7).tokens, []);
});

test("tokens are read from the script", () => {
  const { made, cardOf } = make([
    [
      card(10, "Loop", { tokens: ["Lantern Token"] }),
      `if ${ask("id+1", SEED.replace("TOKEN,", "TOKEN+TYPE_TUNER,"))} then
        for i=1,3 do local t=Duel.CreateToken(tp,id+i) end end`,
    ],
    [
      card(20, "Own name", { tokens: ["Seed Token", "Tree Token"] }),
      `local TOKEN_TREE=id+5
      ${ask("TOKEN_SEED", SEED)} ${ask("TOKEN_TREE", SEED.replace("0,TYPES", "SET_HERO,TYPES"))}
      Duel.CreateToken(tp,TOKEN_SEED) Duel.CreateToken(1-tp,TOKEN_TREE)`,
    ],
    [
      card(30, "Sets it later", { tokens: ["Seed Token"] }),
      `${ask("id+1", SEED.replace(",1,", ",lv,"))}
      local token=Duel.CreateToken(tp,id+1) token:Level(lv)`,
    ],
  ]);
  assert.deepEqual(made.cant, []);
  assert.deepEqual(
    cardOf(10).tokens.map(({ code, name, facts }) => [
      code,
      name,
      facts.type,
      facts.setcodes,
    ]),
    [11, 12, 13].map((code) => [code, "Lantern Token", 0x5011, [0x20]]),
  );
  const [tree, seed] = cardOf(20).tokens;
  assert.deepEqual(
    [tree.code, tree.name, tree.facts.setcodes],
    [25, "Tree Token", [0x8]],
  );
  assert.deepEqual(seed, {
    code: 900,
    name: "Seed Token",
    facts: {
      alias: 0,
      setcodes: [],
      type: 0x4011,
      level: 1,
      race: `${0x400}`,
      attribute: 8,
      attack: 0,
      defense: 100,
      lscale: 0,
      rscale: 0,
      link_marker: 0,
    },
  });
  assert.equal(cardOf(30).tokens.length, 1);
});

test("a token by hand is used only while its line is in the script", () => {
  const entry = {
    card: "Odd",
    script: 40,
    line: "s.odd(1, 2)",
    numbers: [41],
    name: "Odd Token",
    atk: 1,
    def: 2,
    level: 3,
    race: "RACE_PLANT",
    attribute: "ATTRIBUTE_WIND",
  };
  const odd = (line) =>
    make([[card(40, "Odd"), `${line} Duel.CreateToken(tp,s.which())`]], {
      tokens: [entry],
    });
  assert.equal(odd("s.odd(1,2)").cardOf(40).tokens[0].facts.level, 3);
  assert.equal(odd("s.odd(1,3)").cardOf(40).cant, "token");
});

test("a card belongs to the archetypes of its name and its text", () => {
  const names = (one, byHand) =>
    make([[one, ""]], { archetypes: byHand ?? [] }).made.cards[0].archetypes;
  assert.deepEqual(names(card(1, "Old Lántern-Keeper")), [
    "SET_LANTERN",
    "SET_LANTERN_KEEPER",
  ]);
  assert.deepEqual(names(card(1, "Knight LV5")), ["SET_LV"]);
  // Inside a longer word it counts only when the archetype is listed too, and a listed one alone never does.
  assert.deepEqual(names(card(1, "Heroic Lad")), []);
  assert.deepEqual(names(card(1, "Heroic Lad", { archetypes: ["HERO"] })), [
    "SET_HERO",
  ]);
  assert.deepEqual(names(card(1, "Friend", { archetypes: ["HERO"] })), []);
  assert.deepEqual(names(card(1, "Friend", { treated: { as: ["HERO"] } })), [
    "SET_HERO",
  ]);
  assert.deepEqual(names(card(1, "Hero", { treated: { not: ["HERO"] } })), []);
  const byHand = [
    { archetype: "SET_BIKER", inName: "Goblin Rider" },
    { archetype: "SET_HERO", card: "Goblin Rider Hero", belongs: false },
  ];
  assert.deepEqual(names(card(1, "Goblin Rider Hero"), byHand), ["SET_BIKER"]);
});

test("the archetypes that a deck's scripts ask about are listed with their cards", () => {
  const line = "c:IsSetCard(SET_HERO)";
  const { made } = make(
    [
      [card(1, "Lantern Boy"), "c:IsSetCard(SET_LANTERN) --SET_LV"],
      [card(2, "Moth"), null],
      [card(3, "Lantern Girl"), ""],
    ],
    { scripts: [{ card: "Moth", script: 2, folder: "old", line }] },
    { old: { 2: line } },
  );
  assert.deepEqual(archetypesAsked(["Lantern Boy", "Moth"], made), [
    { archetype: "SET_HERO", cards: [] },
    { archetype: "SET_LANTERN", cards: ["Lantern Boy"] },
  ]);
});

test("facts of another form are refused", () => {
  assert.throws(
    () => makeData({ facts: { form: 2, cards: [] } }),
    /form 2, not 1/,
  );
});

test("the test facts have every card of the test decks", () => {
  for (const id of Object.keys(DECKS)) {
    const { main, extra } = deckCodes(id);
    assert.ok(main.length >= 40 && main.length <= 60, id);
    assert.ok(extra.length <= 15, id);
  }
});
