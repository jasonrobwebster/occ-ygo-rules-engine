import assert from "node:assert/strict";
import { test } from "node:test";
import { createSight } from "./sight.mjs";

const place = (zone, seat, order = 0) => ({
  ...{ zone, seat, slot: 0, order, host: null },
});
const card = (id, at, more) => ({
  ...{ id, code: 100, owner: at.seat, place: at, up: false, pose: null },
  ...{ equip: null, token: null, ...more },
});
const pile = (...ids) => ids.map((id) => ({ id, code: 100 }));
const setup = {
  sees: [0],
  seats: [
    { hand: pile("mine"), deck: pile("top"), extra: [] },
    { hand: pile("theirs"), deck: pile("a", "b"), extra: [] },
  ],
};
const by = { seat: 1, auto: false, do: null, card: null };
const group = (events, more) => ({
  ...{ answer: 1, step: 0, begins: false, by, was: null, shown: [], events },
  ...more,
});
const board = (...cards) => ({ cards, chain: [] });
const START = board(
  ...[card("mine", place("hand", 0)), card("top", place("deck", 0))],
  ...[card("theirs", place("hand", 1)), card("a", place("deck", 1))],
  card("b", place("deck", 1, 1)),
);
const hiddenOn = ({ cards }) =>
  cards.filter(({ code }) => code === null).map(({ id }) => id);

test("a hidden card has no number, and a new handle on each board", () => {
  const sight = createSight(setup);
  sight.groups([]);
  const one = hiddenOn(sight.board(START));
  sight.groups([]);
  const other = hiddenOn(sight.board(START));
  assert.equal(one.length, 4);
  assert.equal(new Set([...one, ...other, "theirs", "a", "b", "top"]).size, 12);
});

test("a card is named from when it comes into sight until it goes out of it", () => {
  const sight = createSight(setup);
  const [{ events }] = sight.groups([
    group([
      { t: "draw", seat: 1, ids: ["a"] },
      {
        ...{ t: "move", id: "theirs", up: true, pose: null, made: false },
        ...{ from: place("hand", 1), to: place("gy", 1), why: ["discard"] },
      },
      {
        ...{ t: "move", id: "theirs", up: false, pose: null, made: false },
        ...{ from: place("gy", 1), to: place("deck", 1), why: ["effect"] },
      },
      { t: "shuffle", seat: 1, zone: "deck" },
      { t: "target", link: 1, ids: ["theirs", "mine"] },
    ]),
  ]);
  assert.match(events[0].ids[0], /^~/);
  assert.equal(events[1].id, "theirs");
  assert.equal(events[2].id, "theirs");
  assert.match(events[4].ids[0], /^~/);
  assert.equal(events[4].ids[1], "mine");
});

test("only a card that is shown to the one who listens is named", () => {
  const reveal = { t: "reveal", ids: ["a"] };
  for (const [shown, named] of [
    [0, true],
    ["all", true],
    [1, false],
    [null, false],
  ]) {
    const sight = createSight(setup);
    const [{ events }] = sight.groups([group([reveal], { shown: [shown] })]);
    assert.equal(events[0].ids[0] === "a", named, `shown to ${shown}`);
    assert.equal(hiddenOn(sight.board(START)).length, named ? 3 : 4);
  }
});

test("a question for the other seat is only waited for, and one's own names no hidden card", () => {
  const sight = createSight(setup);
  sight.groups([]);
  sight.board(START);
  const question = {
    ...{ kind: "cards", seat: 1, card: null, why: "target" },
    choices: [
      { id: "card:0", card: "theirs", code: 100, place: place("hand", 1) },
      { id: "card:1", card: "top", code: 100, place: place("deck", 0) },
    ],
  };
  assert.deepEqual(sight.question(question), {
    ...{ kind: "waiting", seat: 1, card: null, why: null },
  });
  const [other, own] = sight.question({ ...question, seat: 0 }).choices;
  assert.equal(other.code, null);
  assert.match(other.card, /^~/);
  // What one picks from one's own Deck one is shown.
  assert.equal(own.code, 100);
  assert.match(own.card, /^~/);
});
