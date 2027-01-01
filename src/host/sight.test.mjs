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

test("what a token is, its own numbers included, is told only when it is in sight", () => {
  const sight = createSight(setup);
  sight.groups([]);
  const token = { name: "Primal Token", atk: 9500, def: 6000 };
  const { cards } = sight.board(
    board(
      card("~1", place("mz", 1), { up: true, token }),
      card("~2", place("emz", 1), { token }),
    ),
  );
  const [hidden, shown] = [false, true].map((up) =>
    cards.find((one) => one.up === up),
  );
  assert.deepEqual([shown.code, shown.token], [100, token]);
  assert.deepEqual([hidden.code, hidden.token], [null, null]);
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

test("of the cards in place at the start, only a Set one of the other seat isn't told", () => {
  const field = [
    { id: "up", zone: "mz", slot: 0, up: true, pose: "atk" },
    { id: "set", zone: "st", slot: 0, up: false, pose: null },
    { id: "sent", zone: "gy", slot: 0, up: true, pose: null },
  ].map((card) => ({ ...card, code: 100 }));
  const own = { ...field[1], id: "own" };
  const [mine, theirs] = setup.seats;
  const sight = createSight({
    ...setup,
    seats: [
      { ...mine, field: [own] },
      { ...theirs, field },
    ],
  });
  const ids = ["own", ...field.map(({ id }) => id)];
  const hidden = [false, false, true, false];
  // At the opening nothing is known but the set-up itself.
  const [{ events }] = sight.groups([
    group([{ t: "target", link: 1, ids }], { answer: 0 }),
  ]);
  assert.deepEqual(
    events[0].ids.map((id) => id.startsWith("~")),
    hidden,
  );
  const { cards } = sight.board(
    board(
      card("own", place("st", 0)),
      ...field.map(({ id, zone, up }) => card(id, place(zone, 1), { up })),
    ),
  );
  assert.deepEqual(
    cards.filter(({ code }) => code !== null).map(({ id }) => id),
    ["sent", "up", "own"],
  );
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

test("what a question says of an effect is told only of a card in sight", () => {
  const sight = createSight(setup);
  sight.groups([]);
  sight.board(START);
  const effect = { code: 100, text: 1 };
  const cards = { kind: "cards", seat: 0, more: true, of: effect, choices: [] };
  const respond = { kind: "respond", seat: 0, trigger: true, moves: [] };
  const why = null;
  for (const [id, told] of [
    ["mine", effect],
    ["theirs", null],
    ["top", null],
    [null, null],
  ]) {
    assert.deepEqual(sight.question({ ...cards, card: id, why }).of, told);
    assert.deepEqual(sight.effect(effect, id), told);
  }
  // Whether more follows, and that it is a trigger, are told to whoever is asked, and to nobody else.
  assert.equal(sight.question({ ...cards, card: "mine", why }).more, true);
  assert.equal(sight.question({ ...respond, card: null, why }).trigger, true);
  const waited = { kind: "waiting", seat: 1, card: null, why: null };
  for (const question of [cards, respond])
    assert.deepEqual(
      sight.question({ ...question, seat: 1, card: "theirs", why }),
      waited,
    );
});

test("a card that comes to a zone has its number only when it is in sight before or after", () => {
  const sight = createSight(setup);
  sight.groups([]);
  sight.board(START);
  const [up, set] = [
    { up: true, pose: null },
    { up: false, pose: null },
  ];
  for (const [what, card, seat, lies, told] of [
    ["Set unseen from the other Deck", "a", 1, set, false],
    ["the same, face-up", "a", 1, up, true],
    ["Set on one's own side, from one's own Deck", "top", 0, set, true],
    ["Set on the other side, from one's own hand", "mine", 1, set, true],
    ["Set from the other hand", "theirs", 1, set, false],
    ["made, face-up", null, 1, up, true],
    ["made, face-down", null, 1, set, false],
  ]) {
    const coming = { card, code: 100, place: place("st", seat), lies };
    assert.equal(sight.code(coming), told ? 100 : null, what);
    // One who sees both seats is told every one.
    const all = createSight({ ...setup, sees: [0, 1] });
    assert.equal(all.code(coming), 100, what);
  }
  // The one who chooses its position is told which monster it is, as the question itself says.
  const chosen = { card: null, code: 100, place: null, lies: null };
  assert.equal(sight.code(chosen), 100);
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
