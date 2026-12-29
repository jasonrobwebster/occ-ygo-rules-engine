// Games that start with cards in place, with the real engine and real cards, through messages alone. Seat 0 has the cards
// and does nothing in turn 1, and seat 1 then plays against them.
//   npm run test:engine    after `npm run fetch` and `npm run build`
import assert from "node:assert/strict";
import { test } from "node:test";
import { addUp, differences } from "../../src/events/add-up.mjs";
import { wrongInReply } from "../../src/messages/index.mjs";
import { codeNamed } from "../decks/index.mjs";
import { openInNode } from "../samples/host.mjs";

const lying = (zone, up, pose) => (name, slot) => ({
  ...{ id: name, code: codeNamed(name), zone, slot, up, pose },
});
const attacking = lying("mz", true, "atk");
const defending = lying("mz", true, "def");
const faceDown = lying("mz", false, "def");
const faceUp = lying("st", true, null);
const set = lying("st", false, null);
const land = (name) => lying("fz", true, null)(name, 0);
const sent = (name) => lying("gy", true, null)(name, 0);

const deckOf = (seat) =>
  Array.from({ length: 20 }, (_, at) => ({
    id: `deck ${seat} ${at}`,
    code: codeNamed("Vorse Raider"),
  }));
/** `field` is seat 0's, left out when there is none, and `hand` the names of seat 1's hand, each its own handle. */
const setUp = ({ field, hand = [], sees = [0, 1] }) => ({
  ...{ seed: "1".repeat(64), sees },
  seats: [
    { hand: [], deck: deckOf(0), extra: [], ...(field && { field }) },
    {
      hand: hand.map((name) => ({ id: name, code: codeNamed(name) })),
      ...{ deck: deckOf(1), extra: [] },
    },
  ],
});

/** Every board but the first is held against what the events since the last one add up to. */
async function open(more) {
  const game = { state: null, events: [] };
  const app = await openInNode({
    heard: (message) => assert.equal(wrongInReply(message), null),
  });
  const take = (state) => {
    assert.equal(state.t, "state", `${state.why}: ${state.words}`);
    const events = state.groups.flatMap((group) => group.events);
    assert.deepEqual(
      events.filter(({ t }) => ["corrected", "unread"].includes(t)),
      [],
    );
    // Going back tells of what is left, and not of a change.
    if (game.state !== null && state.base === game.last)
      assert.deepEqual(
        differences(addUp(game.state.board, events), state.board),
        [],
      );
    game.last = state.groups.at(-1)?.answer ?? state.base;
    game.state = state;
    game.events = events;
    return state;
  };
  game.do = async (t, body) =>
    take(await app.ask({ t, game: "g", n: game.state.n, ...body }));
  game.answer = (...ids) => game.do("answer", { ids });
  game.close = app.close;
  take(await app.ask({ t: "open", game: "g", ...more }));
  return game;
}

const cardIn = ({ state }, id) => state.board.cards.find((c) => c.id === id);
const lies = (game, id) => {
  const { place, up, pose } = cardIn(game, id);
  return [`${place.seat} ${place.zone} ${place.slot}`, up, pose];
};
const moveOf = ({ state }, what, card) =>
  state.question.moves?.find((one) => one.do === what && one.card === card);
async function make(game, what, card) {
  const move = moveOf(game, what, card);
  assert.ok(move, `${what} of ${card}: ${JSON.stringify(game.state.question)}`);
  await game.answer(move.id);
}
/** Answers what nothing here is about, until `until` says so: responses are passed on, and the first choice is taken. */
async function on(game, until = ({ kind }) => kind === "open") {
  const events = [];
  while (!until(game.state.question)) {
    const { kind, choices } = game.state.question;
    await game.answer(kind === "respond" ? "pass" : choices[0].id);
    events.push(...game.events);
  }
  return events;
}
/** Ends turn 1, up to seat 1's first Main Phase. */
async function toTurnTwo(game) {
  await on(game);
  await game.answer("end");
  await on(game);
  const { turn, seat } = game.state.board;
  assert.deepEqual([turn, seat], [2, 1]);
}

const RAIDER = "Vorse Raider";
const [EDEA, HARPIE] = ["Edea the Heavenly Squire", "Harpie Lady 1"];
const IMPERMANENCE = "Infinite Impermanence";
const LIBRARY = "Royal Magical Library";

test("the first board has each card in place, as it was given, and nothing is put right", async () => {
  const field = [
    attacking(EDEA, 0),
    defending(LIBRARY, 4),
    faceDown("Dandylion", 2),
    set(IMPERMANENCE, 0),
    faceUp("Star Pendulumgraph", 3),
    land("Magical Citadel of Endymion"),
    ...[sent("Pot of Greed"), sent("Dark Hole")],
  ];
  const game = await open({ setup: setUp({ field }) });
  for (const { id, code, zone, slot, up, pose } of field) {
    assert.deepEqual(lies(game, id), [`0 ${zone} ${slot}`, up, pose], id);
    assert.deepEqual(
      [cardIn(game, id).code, cardIn(game, id).owner],
      [code, 0],
    );
  }
  const orders = ["Pot of Greed", "Dark Hole"].map(
    (id) => cardIn(game, id).place.order,
  );
  assert.deepEqual(orders, [0, 1]);
  assert.equal(game.state.board.cards.length, 40 + field.length);
  const { atk, def, level } = cardIn(game, LIBRARY);
  assert.deepEqual([atk, def, level], [0, 2000, 4]);
  assert.equal(cardIn(game, "Dandylion").atk, null);
  game.close();
});

test("a monster in place is attacked and destroyed", async () => {
  const field = [attacking(EDEA, 1), faceDown(LIBRARY, 3)];
  const game = await open({ setup: setUp({ field, hand: [RAIDER] }) });
  await toTurnTwo(game);
  await make(game, "normal-summon", RAIDER);
  await on(game);
  await game.answer("battle");
  await on(game);
  await make(game, "attack", RAIDER);
  const { kind, choices } = game.state.question;
  assert.equal(kind, "cards");
  assert.deepEqual(choices.map(({ card }) => card).sort(), [EDEA, LIBRARY]);
  await game.answer(choices.find(({ card }) => card === EDEA).id);
  const events = [...game.events, ...(await on(game))];
  const gone = events.find(({ t, id }) => t === "move" && id === EDEA);
  assert.deepEqual([gone.to.zone, gone.to.seat], ["gy", 0]);
  assert.ok(gone.why.includes("battle"));
  assert.deepEqual(game.state.board.lp, [6900, 8000]);
  assert.equal(cardIn(game, LIBRARY).place.zone, "mz");
  game.close();
});

test("a Set Trap in place is offered once it can respond, and does what it says", async () => {
  const field = [set(IMPERMANENCE, 2)];
  // It can only choose a monster with an effect.
  const game = await open({ setup: setUp({ field, hand: [HARPIE] }) });
  await toTurnTwo(game);
  await make(game, "normal-summon", HARPIE);
  await on(game, ({ kind }) => kind === "respond");
  assert.equal(game.state.question.seat, 0);
  await make(game, "activate", IMPERMANENCE);
  const events = [...game.events, ...(await on(game))];
  const seen = (t, id) => events.some((one) => one.t === t && one.id === id);
  assert.ok(seen("turn-over", IMPERMANENCE));
  assert.ok(seen("activate", IMPERMANENCE));
  assert.ok(events.some(({ t, ids }) => t === "target" && ids[0] === HARPIE));
  assert.equal(cardIn(game, IMPERMANENCE).place.zone, "gy");
  game.close();
});

test("the continuous effects of cards in place apply from the first board on", async () => {
  const WIND = "Raiza the Storm Monarch";
  // The one that is changed is put down before the one that changes it.
  const field = [
    attacking(WIND, 0),
    attacking(HARPIE, 2),
    attacking(LIBRARY, 3),
  ];
  const hand = ["Dark Hole", "Pot of Greed"];
  const game = await open({ setup: setUp({ field, hand }) });
  const atks = () => [WIND, HARPIE].map((id) => cardIn(game, id).atk);
  assert.deepEqual(atks(), [2700, 1600]);
  await toTurnTwo(game);
  assert.deepEqual(atks(), [2700, 1600]);
  // This one waits for something to happen: a counter for each Spell that resolves.
  await make(game, "activate", "Pot of Greed");
  await on(game);
  assert.deepEqual(Object.values(cardIn(game, LIBRARY).counters), [1]);
  await make(game, "activate", "Dark Hole");
  await on(game);
  for (const { id } of field)
    assert.equal(cardIn(game, id).place.zone, "gy", id);
  game.close();
});

test("going back to the start has the cards as they were put down, and a kept game opens on the same board", async () => {
  const field = [
    ...[attacking(EDEA, 1), faceDown(LIBRARY, 3)],
    ...[set(IMPERMANENCE, 2), sent("Dark Hole")],
  ];
  const setup = setUp({ field, hand: ["Raigeki"] });
  const game = await open({ setup });
  const first = game.state;
  await toTurnTwo(game);
  await make(game, "activate", "Raigeki");
  await on(game);
  assert.equal(cardIn(game, EDEA).place.zone, "gy");
  const { board, question, kept } = game.state;
  assert.deepEqual(kept.setup, setup);

  const again = await open({ kept: JSON.parse(JSON.stringify(kept)) });
  assert.deepEqual(again.state.board, board);
  assert.deepEqual(again.state.question, question);
  again.close();

  await game.do("go", { step: 0 });
  assert.deepEqual(game.state.board, first.board);
  assert.deepEqual(game.state.question, first.question);
  // The same by `back`, which works at a question in the middle of a turn: here, which zone the Spell goes to.
  await toTurnTwo(game);
  await make(game, "activate", "Raigeki");
  await game.do("back", { to: 0 });
  assert.deepEqual(game.state.board, first.board);
  assert.deepEqual(game.state.question, first.question);
  game.close();
});

test("a list with no card in it is the same game as no list", async () => {
  const states = [];
  for (const field of [undefined, []]) {
    const game = await open({ setup: setUp({ field, hand: [RAIDER] }) });
    states.push([game.state.board, game.state.groups]);
    await toTurnTwo(game);
    await make(game, "normal-summon", RAIDER);
    await on(game);
    const { board, question, kept } = game.state;
    states.push([board, question, kept.answers]);
    game.close();
  }
  assert.deepEqual(states.slice(2), states.slice(0, 2));
});

test("one who sees only the other seat isn't told of a Set card in place", async () => {
  const field = [attacking(EDEA, 1), set(IMPERMANENCE, 2), sent("Dark Hole")];
  const { state, close } = await open({ setup: setUp({ field, sees: [1] }) });
  const seen = state.board.cards
    .filter(({ place }) => place.seat === 0 && place.zone !== "deck")
    .map(({ id, code, place }) => [place.zone, id.startsWith("~"), code]);
  assert.deepEqual(seen, [
    ["gy", false, codeNamed("Dark Hole")],
    ["mz", false, codeNamed(EDEA)],
    ["st", true, null],
  ]);
  assert.ok(!JSON.stringify(state).includes(IMPERMANENCE));
  close();
});
