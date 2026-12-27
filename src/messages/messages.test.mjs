import assert from "node:assert/strict";
import { test } from "node:test";
import { createDoor, isAsk, isReply, wrongInAsk } from "./index.mjs";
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
const isMap = (path) =>
  ["counters", "values"].includes(path.at(-1)) ||
  (path.at(-1) === "moves" && path.length === 1) ||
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
            // Only `re` may be left out, where the program can speak unasked, and who fetches the files.
            const free =
              (key === "re" && !["hello", "checked"].includes(name)) ||
              (key === "files" && name === "hello");
            if (!isMap(path) && !free)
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
  refused(door.take({ ...hello, v: 2, more: 1 }), "version", hello.id);
  refused(door.take({ t: "hello", id: 3 }), "version", 3);
  refused(door.take({ ...hello, release: "../x" }), "shape", hello.id);
  refused(door.take(answer), "order", answer.id);

  assert.equal(door.take(hello), null);
  assert.equal(door.take(answer), null);
  refused(door.take({ ...answer, n: -1 }), "shape", answer.id);
  for (const odd of [null, undefined, 5, "hello", [], { t: "toString" }])
    refused(door.take(odd), "shape", undefined);

  refused(door.take({ ...hello, v: 2 }), "version", hello.id);
  refused(door.take(answer), "order", answer.id);
});
