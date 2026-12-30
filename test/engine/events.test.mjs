// What happened in a game, with the real engine and the built data, through messages alone: Pendulum Summons, and whole
// games whose events must add up to the engine's own field, and whose zones get the cards that were told.
//   npm run test:engine    after `npm run fetch` and `npm run build`
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { startCore } from "../../src/engine/core.mjs";
import { addUp, differences } from "../../src/events/add-up.mjs";
import { createHost } from "../../src/host/index.mjs";
import { VERSION } from "../../src/messages/index.mjs";
import { codeNamed, deckCodes, PAIRS } from "../decks/index.mjs";
import { isTold, landed, toldIn } from "../landing.mjs";

const OUT = new URL("../../dist/out/", import.meta.url);
const WASM = readFileSync(
  new URL(
    "../../dist/fetched/ocgcore-wasm/lib/ocgcore.sync.wasm",
    import.meta.url,
  ),
);
const RELEASE = JSON.parse(readFileSync(new URL("release.json", OUT))).release;

/**
 * Opens a game, and holds every board against what the events since the last one add up to. `corrected` and `unread` are
 * never expected.
 */
async function openGame(seats, seed) {
  const game = { state: null, events: [] };
  let said = null;
  /** The last `positions`, and who waits for the next one. */
  let told = null;
  let heard = () => {};
  const host = createHost({
    startCore: async () => startCore(WASM),
    program: `worker.${"0".repeat(64)}.js`,
    load: async (name) => {
      try {
        return readFileSync(new URL(name, OUT));
      } catch {
        return null;
      }
    },
    send({ say }) {
      if (say?.t === "state" || say?.t === "error") said = say;
      if (say?.t !== "positions") return;
      told = say;
      heard();
    },
  });
  let id = 0;
  const ask = async (message) => {
    id += 1;
    said = null;
    await host.take({ id, ...message });
    if (said?.t !== "state") return said;
    const events = said.groups.flatMap((group) => group.events);
    const wrong = events.filter(({ t }) => ["corrected", "unread"].includes(t));
    assert.deepEqual(wrong, []);
    if (game.state !== null)
      assert.deepEqual(
        differences(addUp(game.state.board, events), said.board),
        [],
      );
    game.state = said;
    game.events.push(...events);
    return said;
  };
  /** One answer. Gives false when it is refused. */
  game.answer = async (answer) => {
    const { n } = game.state;
    const reply = await ask({ t: "answer", game: "g", n, ...answer });
    if (reply.t === "error") assert.equal(reply.why, "refused", reply.words);
    return reply.t === "state";
  };
  /** What is told of the zone that is asked for now. It always comes. */
  game.told = async () => {
    if (told?.n !== game.state.n) await new Promise((done) => (heard = done));
    assert.equal(told.n, game.state.n);
    return told;
  };
  game.close = () => host.close();
  await ask({ t: "hello", v: VERSION, release: RELEASE });
  await ask({
    ...{ t: "open", game: "g" },
    setup: { seed: seed.repeat(64).slice(0, 64), sees: [0, 1], seats },
  });
  assert.ok(game.state, "the game opened");
  return game;
}

// ------------------------------------------------------------- Pendulum

const FILL = Array(20).fill("Vorse Raider");
/** A game where seat 0 holds these cards, each with its own name as its handle, and the other seat can do nothing. */
const holding = (...names) =>
  openGame(
    [
      {
        hand: names.map((name) => ({ id: name, code: codeNamed(name) })),
        deck: FILL.map((name, at) => ({ id: `a${at}`, code: codeNamed(name) })),
        extra: [],
      },
      {
        hand: [],
        deck: FILL.map((name, at) => ({ id: `b${at}`, code: codeNamed(name) })),
        extra: [],
      },
    ],
    "1",
  );

const cardIn = ({ state }, id) => state.board.cards.find((c) => c.id === id);
const offers = ({ state }, what) =>
  state.question.moves.filter((move) => move.do === what);

/** Answers until the board is open again, taking the named cards when they can be picked and else the first choice. */
async function finish(game, wanted) {
  const left = [...wanted];
  while (game.state.question.kind !== "open") {
    const { question } = game.state;
    const { choices, kind, done } = question;
    let ids = [choices?.[0]?.id];
    if (kind === "respond") ids = ["pass"];
    if (kind === "cards") {
      const found = choices.find(({ card }) => left.includes(card));
      if (found === undefined && done) ids = [];
      if (found !== undefined) {
        left.splice(left.indexOf(found.card), 1);
        ids = [found.id];
      }
    }
    assert.ok(await game.answer({ ids }), `${kind} takes ${ids}`);
  }
  assert.deepEqual(left, []);
}
async function play(game, what, id, ...wanted) {
  const move = offers(game, what).find(({ card }) => card === id);
  assert.ok(move, `${what} of ${id} is offered`);
  const from = game.events.length;
  await game.answer({ ids: [move.id] });
  await finish(game, wanted);
  return game.events.slice(from);
}
const summons = (events) =>
  events.filter(({ t }) => t === "summon").map(({ id, how }) => [id, how]);

const [LOW, HIGH] = ["Dragonpulse Magician", "Dragonpit Magician"];
const [FOUR, FIVE] = ["Flash Knight", "Foucault's Cannon"];

test("between Scales 1 and 8 two monsters are Pendulum Summoned, and come back from the Extra Deck", async () => {
  const [SPARE, SKULL] = ["Mandragon", "Summoned Skull"];
  const game = await holding(LOW, HIGH, FOUR, FIVE, SPARE, SKULL);
  await play(game, "activate", LOW);
  assert.equal(cardIn(game, LOW).scale, 1);
  assert.deepEqual(offers(game, "pendulum-summon"), []);
  await play(game, "activate", HIGH);
  assert.equal(cardIn(game, HIGH).scale, 8);

  const [{ card: scale }] = offers(game, "pendulum-summon");
  assert.ok([LOW, HIGH].includes(scale));
  assert.deepEqual(
    summons(await play(game, "pendulum-summon", scale, FOUR, FIVE)),
    [
      [FOUR, "pendulum"],
      [FIVE, "pendulum"],
    ],
  );
  for (const id of [FOUR, FIVE]) {
    const { place, scale } = cardIn(game, id);
    assert.deepEqual([place.zone, scale], ["mz", null]);
  }

  // A Pendulum Effect, from the Scale: discard one, destroy another.
  const effect = await play(game, "activate-effect", LOW, SPARE, FOUR);
  assert.ok(effect.some(({ t, id }) => t === "activate" && id === LOW));
  const gone = (events, card) =>
    events.find(({ t, id }) => t === "move" && id === card);
  assert.deepEqual(gone(effect, SPARE).why, ["cost", "discard"]);
  assert.ok(gone(effect, FOUR).why.includes("destroy"));
  const tribute = await play(game, "tribute-summon", SKULL, FIVE);
  assert.ok(gone(tribute, FIVE).why.includes("tribute"));
  assert.deepEqual(
    tribute.filter(({ t }) => t === "summon"),
    [{ t: "summon", id: SKULL, how: "tribute", materials: [FIVE] }],
  );
  for (const id of [FOUR, FIVE]) {
    const { place, up } = cardIn(game, id);
    assert.deepEqual([place.zone, up], ["extra", true]);
  }

  for (let turn = 1; turn < 3; turn += 1) {
    await game.answer({ ids: ["end"] });
    await finish(game, []);
  }
  assert.deepEqual([game.state.board.turn, game.state.board.seat], [3, 0]);
  const [again] = offers(game, "pendulum-summon");
  const back = await play(game, "pendulum-summon", again.card, FIVE);
  assert.deepEqual(summons(back), [[FIVE, "pendulum"]]);
  assert.equal(cardIn(game, FIVE).place.zone, "emz");
  game.close();
});

test("between Scales 1 and 2 no Pendulum Summon is offered", async () => {
  const game = await holding("Metalfoes Goldriver", "Mandragon", FOUR, FIVE);
  await play(game, "activate", "Metalfoes Goldriver");
  await play(game, "activate", "Mandragon");
  const scales = ["Metalfoes Goldriver", "Mandragon"].map(
    (id) => cardIn(game, id).scale,
  );
  assert.deepEqual(scales, [1, 2]);
  assert.deepEqual(offers(game, "pendulum-summon"), []);
  game.close();
});

// ------------------------------------------------------------- whole games

/** The same numbers for the same seed, from 0 up to, not including, `count`. */
function luck(seed) {
  let now = seed;
  return (count) => {
    now = (Math.imul(now, 1664525) + 1013904223) >>> 0;
    return Math.floor((now / 2 ** 32) * count);
  };
}
function shuffled(list, next) {
  const out = [...list];
  for (let at = out.length - 1; at > 0; at -= 1) {
    const other = next(at + 1);
    [out[at], out[other]] = [out[other], out[at]];
  }
  return out;
}

function anyAnswer({ question }, next) {
  const { kind, choices, moves } = question;
  if (kind === "open") {
    const all = next(10) === 0 ? question.phases : moves;
    const list = all.length > 0 ? all : [...moves, ...question.phases];
    return { ids: [list[next(list.length)].id] };
  }
  if (kind === "respond")
    return question.pass && next(3) === 0
      ? { ids: ["pass"] }
      : { ids: [moves[next(moves.length)].id] };
  if (kind === "name") return { code: codeNamed("Dark Hole") };
  const least = question.count ?? question.need ?? question.min;
  const most = Math.min(question.max ?? least, choices.length);
  const count = least + next(Math.max(0, most - least) + 1);
  return {
    ids: shuffled(choices, next)
      .slice(0, count)
      .map(({ id }) => id),
  };
}

for (const [index, pair] of PAIRS.entries())
  test(`whole games of ${pair.join(" and ")}: the events add up to the engine's field, and each card told for a zone lands there`, async () => {
    let landings = 0;
    for (const round of [1, 2]) {
      const next = luck(index * 100 + round);
      const seats = pair.map((deck, seat) => {
        const { main, extra } = deckCodes(deck);
        const named = (zone, codes) =>
          codes.map((code, at) => ({ id: `${seat} ${zone} ${at}`, code }));
        const mixed = shuffled(main, next);
        return {
          hand: named("hand", mixed.slice(0, 5)),
          deck: named("deck", mixed.slice(5)),
          extra: named("extra", extra),
        };
      });
      const game = await openGame(seats, `${index + 1}${round}`);
      let taken = 0;
      for (let tries = 0; taken < 100 && tries < 3000; tries += 1) {
        if (game.state.question.kind === "over") break;
        const before = game.state;
        const told = isTold(before) ? await game.told() : null;
        const answer = anyAnswer(before, next);
        if (!(await game.answer(answer))) continue;
        taken += 1;
        if (told === null) continue;
        const what = landed(before, answer.ids[0], game.state);
        assert.deepEqual(toldIn(told), toldIn(what));
        if (what.move !== null) landings += 1;
      }
      assert.ok(taken > 20, `only ${taken} answers`);
      game.close();
    }
    assert.ok(landings > 10, `only ${landings} cards told and landed`);
  });
