import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  createDoor,
  isAsk,
  isReply,
  KEPT_VERSION,
  VERSION,
  wrongInAsk,
} from "./index.mjs";
import { ASKS, ERRORS, EVENTS, QUESTIONS, REPLIES, VALUES } from "./list.mjs";
import { asks, events, options, questions, replies } from "./samples.mjs";

const SIDES = [
  ["an ask", asks, isAsk],
  ["a reply", replies, isReply],
];
const copy = (value) => structuredClone(value);
const names = (value) => Object.keys(value).sort();

/** Every object and list in a sample, by its path. */
function* parts(value, path = []) {
  if (typeof value !== "object" || value === null) return;
  // A file's bytes are one value.
  if (value instanceof ArrayBuffer) return;
  yield path;
  for (const key of Object.keys(value))
    yield* parts(value[key], [...path, key]);
}
const partAt = (value, path) => path.reduce((one, key) => one[key], value);
/** Objects whose keys are data, so one fewer is still right. */
const isMap = (name, path) =>
  ["counters", "values"].includes(path.at(-1)) ||
  (name === "looked" && path.length === 1) ||
  (path.at(-1) === "cards" && path.at(-2) === "files");

test("there is a sample of everything in the list", () => {
  assert.deepEqual(names(asks), names(ASKS));
  assert.deepEqual(names(replies), names(REPLIES));
  assert.deepEqual(names(events), names(EVENTS));
  assert.deepEqual(names({ ...questions, options }), names(QUESTIONS));
  assert.deepEqual(names(options), names(VALUES));
  assert.deepEqual(replies.error.map(({ why }) => why).sort(), names(ERRORS));
});

for (const [side, samples, fits] of SIDES)
  test(`each sample of ${side} passes, and fails with a key added, dropped or too long`, () => {
    for (const [name, list] of Object.entries(samples))
      for (const sample of list) {
        assert.equal(fits(sample), true, name);
        // The other samples of a state differ only in the question.
        const paths = [...parts(sample)].filter(
          ([first]) =>
            sample === list[0] || name !== "state" || first === "question",
        );
        for (const path of paths) {
          const where = `${name} ${path.join(".")}`;
          const refuses = (change, what) => {
            const other = copy(sample);
            change(partAt(other, path));
            assert.equal(fits(other), false, `${where}: ${what}`);
          };
          const part = partAt(sample, path);
          if (Array.isArray(part)) {
            if (part.length > 0)
              refuses(
                (list) => list.push(...Array(10_001).fill(list[0])),
                "too many",
              );
            continue;
          }
          refuses((one) => (one.added = { no: 1 }), "a key added");
          for (const key of Object.keys(part)) {
            // Only these may be left out: `re`, where the program can speak unasked, who fetches the files, how far back, and the cards in place.
            const free =
              (key === "re" &&
                !["hello", "checked", "effects"].includes(name)) ||
              (key === "files" && name === "hello") ||
              (key === "to" && name === "back") ||
              (key === "field" && path.at(-2) === "seats");
            if (!isMap(name, path) && !free)
              refuses((one) => delete one[key], `no ${key}`);
            refuses((one) => (one[key] = "x".repeat(5000)), `long ${key}`);
          }
        }
      }
  });

test("a file is asked for and given by its written name alone", () => {
  const [want] = replies.want;
  const [, file] = asks.file;
  const hash = "3f".repeat(32);
  for (const name of [
    ...["release.json", `../cards/${hash}.json`, `cards/${hash}.js`],
    ...[`cards/${hash.toUpperCase()}.json`, `cards/${hash}.json?x`, ""],
    ...[`https://example.com/cards/${hash}.json`, `worker.${hash}.js`],
  ]) {
    assert.equal(isReply({ ...want, name }), false, name);
    assert.equal(isAsk({ ...file, name }), false, name);
  }
  assert.equal(isAsk({ ...file, bytes: [0, 97] }), false);
  assert.equal(isAsk({ ...file, bytes: new ArrayBuffer(2 ** 24) }), true);
  assert.equal(isAsk({ ...file, bytes: new ArrayBuffer(2 ** 24 + 1) }), false);
});

test("the caps are the written ones", () => {
  const [open] = asks.open;
  const withDeck = (size, id = (at) => `c${at}`) => {
    const other = copy(open);
    other.setup.seats[0].deck = Array.from({ length: size }, (_, at) => ({
      id: id(at),
      code: 1,
    }));
    return other;
  };
  assert.equal(isAsk(withDeck(100)), true);
  assert.equal(isAsk(withDeck(101)), false);
  const long = (size) => (at) => `${at}`.padEnd(size, "x");
  assert.equal(isAsk(withDeck(2, long(64))), true);
  assert.equal(isAsk(withDeck(2, long(65))), false);

  const [answer] = asks.answer;
  const withIds = (size) => ({ ...answer, ids: Array(size).fill("card:0") });
  assert.equal(isAsk(withIds(200)), true);
  assert.equal(isAsk(withIds(201)), false);

  const [, given] = asks.open;
  const withAnswers = (size) => ({
    ...given,
    kept: {
      ...given.kept,
      answers: Array(size).fill(given.kept.answers[0]),
    },
  });
  assert.equal(isAsk(withAnswers(5000)), true);
  assert.equal(isAsk(withAnswers(5001)), false);
});

test("a zone question has a choice of positions, or the card that comes and how it lies, and no other mix", () => {
  const [said] = replies.positions;
  const [some, lies] = [["atk", "def"], { up: true, pose: "atk" }];
  const good = [
    [1, some, null],
    [1, [], lies],
    [null, [], lies],
    [null, [], null],
    [null, null, null],
  ];
  const all = [1, null].flatMap((code) =>
    [some, [], null].flatMap((positions) =>
      [lies, null].map((how) => [code, positions, how]),
    ),
  );
  const isGood = (one) =>
    good.some((row) => JSON.stringify(row) === JSON.stringify(one));
  for (const one of [...all, [1, ["atk"], null], [1, ["atk", "up"], null]]) {
    const [code, positions, how] = one;
    assert.equal(
      isReply({ ...said, code, positions, lies: how }),
      isGood(one),
      JSON.stringify(one),
    );
  }
  assert.equal(
    isReply({
      ...{ ...said, code: 1, positions: [] },
      lies: { up: false, pose: null },
    }),
    true,
    "a Set Spell or Trap",
  );
});

test("a move says how its card lies only when no position is asked after it", () => {
  const [said] = replies.looked;
  const lies = { "special:0": { up: true, pose: "atk" } };
  for (const [positions, fits] of [
    [{ "special:0": [] }, true],
    [{ "special:0": ["atk", "def"] }, false],
    [{ "special:1": [] }, false],
    [{}, false],
  ])
    assert.equal(isReply({ ...said, positions, lies }), fits);
});

test("each hello in MESSAGES.md has the version that the program speaks", () => {
  const written = readFileSync(
    new URL("../../MESSAGES.md", import.meta.url),
    "utf8",
  );
  const versions = [
    ...written.matchAll(/^\{ "t": "hello",.*"v": (\d+)/gm),
    ...written.matchAll(/`hello` with `v: (\d+)`/g),
  ].map(([, v]) => Number(v));
  assert.ok(versions.length >= 3);
  assert.deepEqual([...new Set(versions)], [VERSION]);
});

test("the messages are at version 7, and a kept game is still at version 1", () => {
  assert.deepEqual([VERSION, KEPT_VERSION], [7, 1]);
  const [, given] = asks.open;
  for (const [v, fits] of [
    [1, true],
    [2, false],
  ])
    assert.equal(isAsk({ ...given, kept: { ...given.kept, v } }), fits);
});

test("facts may be asked for 600 cards at once", () => {
  const [effects] = asks.effects;
  const withCodes = (size) => ({ ...effects, codes: Array(size).fill(1) });
  assert.equal(isAsk(withCodes(600)), true);
  assert.equal(isAsk(withCodes(601)), false);
});

test("a card's choices are lists of two numbers or more, and never words", () => {
  const [said] = replies.effects;
  const withChoices = (choices) =>
    isReply({ ...said, cards: [{ ...said.cards[0], choices }] });
  for (const good of [
    [],
    [[1, 2]],
    [
      [0, 3, 4],
      [1, 2],
    ],
  ])
    assert.equal(withChoices(good), true, JSON.stringify(good));
  for (const bad of [[[]], [[1]], [[1, "2"]], [[1, -2]], [1, 2], null])
    assert.equal(withChoices(bad), false, JSON.stringify(bad));
});

test("a set-up that can't be dealt is refused", () => {
  const [open] = asks.open;
  const changed = (change) => {
    const other = copy(open);
    change(other.setup);
    return isAsk(other);
  };
  assert.equal(
    changed((setup) => (setup.seed = "0".repeat(64))),
    false,
  );
  assert.equal(
    changed((setup) => (setup.seats[1].hand[0].id = "a1")),
    false,
    "one handle twice",
  );
  assert.equal(
    changed((setup) => (setup.seats[1].hand[0].id = "~1")),
    false,
    "a handle of the program's own kind",
  );
  assert.equal(
    changed((setup) => (setup.sees = [1, 1])),
    false,
  );
  assert.equal(
    changed((setup) => (setup.sees = [1])),
    true,
  );
});

test("cards in place at the start are taken where they can lie, and refused in words anywhere else", () => {
  const [open, given] = asks.open;
  /** What is wrong with a field for seat 1, in a new game and in a kept one alike. */
  const wrongWith = (field) => {
    const seatsOf = ({ seats: [one, other] }) => [one, { ...other, field }];
    const setup = { ...open.setup, seats: seatsOf(open.setup) };
    const words = wrongInAsk({ ...open, setup });
    const kept = { ...given, kept: { ...given.kept, setup } };
    assert.equal(isAsk(kept), words === null);
    return words;
  };
  const monster = { zone: "mz", slot: 0, up: true, pose: "atk" };
  const trap = { zone: "st", slot: 0, up: false, pose: null };
  const sent = { zone: "gy", slot: 0, up: true, pose: null };
  const cards = (...list) =>
    list.map((card, at) => ({ id: `f${at}`, code: 1, ...card }));

  for (const [what, ...list] of [
    ["no card"],
    [
      "a card in every zone, two in the GY, and each way to lie",
      ...[0, 1, 2].map((slot) => ({ ...monster, slot })),
      { ...monster, slot: 3, pose: "def" },
      { ...monster, slot: 4, up: false, pose: "def" },
      ...[0, 1, 2, 3].map((slot) => ({ ...trap, slot })),
      { ...trap, slot: 4, up: true },
      ...[{ ...trap, zone: "fz" }, sent, sent],
    ],
    ["the most that a list may have", ...Array(100).fill(sent)],
  ])
    assert.equal(wrongWith(cards(...list)), null, what);

  for (const [words, ...list] of [
    [/two cards in one zone/, monster, { ...monster, up: false, pose: "def" }],
    [/two cards in one zone/, trap, trap],
    ...["mz", "st"].map((zone) => [
      /slot/,
      { ...(zone === "mz" ? monster : trap), zone, slot: 5 },
    ]),
    ...["fz", "gy"].map((zone) => [/slot/, { ...sent, zone, slot: 1 }]),
    ...["st", "fz", "gy"].map((zone) => [
      /pose/,
      { ...sent, zone, pose: "atk" },
    ]),
    [/pose/, { ...monster, pose: null }],
    [/face-down/, { ...monster, up: false }],
    [/face-down/, { ...sent, up: false }],
    ...["emz", "hand", "deck", "extra", "banished", "under"].map((zone) => [
      /zone isn't in its list/,
      { ...sent, zone },
    ]),
    [/more than 100/, ...Array(101).fill(sent)],
    [/handle twice/, { ...sent, id: "a1" }],
    [/handle twice/, { ...sent, id: "one" }, { ...sent, id: "one" }],
    [/begins with ~/, { ...sent, id: "~1" }],
  ])
    assert.match(
      wrongWith(cards(...list)) ?? "nothing",
      words,
      JSON.stringify(list[0]),
    );
});

test("the groups of a state follow its base", () => {
  const [state] = replies.state;
  assert.equal(isReply({ ...state, base: 0 }), false);
  assert.equal(isReply({ ...state, base: 5, groups: [] }), true);
  const opening = { ...state.groups[0], answer: 0 };
  assert.equal(isReply({ ...state, base: -1, groups: [opening] }), true);
});

test("what is wrong is told without repeating the message", () => {
  const [answer] = asks.answer;
  const words = wrongInAsk({ ...answer, "<b>secret</b>": 1 });
  assert.match(words, /key/);
  assert.doesNotMatch(words, /secret/);
  assert.match(wrongInAsk({ ...answer, ids: [1] }), /^ids\.0 /);
});

test("the version comes first", () => {
  const [hello] = asks.hello;
  const [answer] = asks.answer;
  const refused = (error, why, re) => {
    assert.equal(error.why, why);
    assert.equal(error.re, re);
    assert.equal(isReply(error), true);
  };
  const door = createDoor();
  refused(door.take(answer), "order", answer.id);
  // Another version is told as one, even when its hello has another shape.
  const older = door.take({ ...hello, v: VERSION - 1, more: 1 });
  refused(older, "version", hello.id);
  assert.ok(older.words.includes(`version ${VERSION}`));
  refused(door.take({ t: "hello", id: 3 }), "version", 3);
  refused(door.take({ ...hello, release: "../x" }), "shape", hello.id);
  refused(door.take(answer), "order", answer.id);

  assert.equal(door.take(hello), null);
  assert.equal(door.take(answer), null);
  refused(door.take({ ...answer, n: -1 }), "shape", answer.id);
  for (const odd of [null, undefined, 5, "hello", [], { t: "toString" }])
    refused(door.take(odd), "shape", undefined);

  refused(door.take({ ...hello, v: VERSION + 1 }), "version", hello.id);
  refused(door.take(answer), "order", answer.id);
});
