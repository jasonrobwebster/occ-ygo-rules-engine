// Runs in the page: whole games through the messages alone, by the player of test/player.mjs. The same words give the same
// game.
import { createClient } from "../../example/client.mjs";
import { dealt, luckOf } from "../../example/deal.mjs";
import { openSealed } from "../../example/sealed.mjs";
import { MOST_REFUSED, pick } from "../player.mjs";

// ------------------------------------------------------------- what was seen

const FIELD = ["mz", "emz"];

/** Adds to `seen` what one answer's events show of the things a run must hold. */
function look(seen, before, groups) {
  const events = groups.flatMap((group) => group.events);
  const add = (what, yes = true) => yes && (seen[what] = (seen[what] ?? 0) + 1);
  const was = new Map(before.cards.map((card) => [card.id, card]));
  for (const event of events) {
    if (event.t === "counter") add("counter placed", event.change > 0);
    if (event.t === "equip") add("equip", event.to !== null);
    if (event.t === "move") {
      add("token", event.made);
      add(
        "card from the deck to the GY",
        event.from?.zone === "deck" && event.to?.zone === "gy",
      );
    }
    if (event.t === "stats") {
      const old = was.get(event.id);
      add(
        "ATK changed",
        old !== undefined &&
          FIELD.includes(old.place.zone) &&
          old.atk !== null &&
          event.atk !== null &&
          old.atk !== event.atk,
      );
    }
    if (event.t === "unread") add(`unread: ${event.what}`);
    if (event.t === "corrected") add(`corrected: ${event.what}`);
  }
}

/** How many Pendulum Summons brought two or more. Each monster's zone is an answer of its own, so a step is looked at. */
function pendulums(groups) {
  const bySteps = new Map();
  for (const { step, events } of groups)
    for (const { t, how } of events)
      if (t === "summon" && how === "pendulum")
        bySteps.set(step, (bySteps.get(step) ?? 0) + 1);
  return [...bySteps.values()].filter((count) => count >= 2).length;
}

// ------------------------------------------------------------- a game

const must = (message) => {
  if (message.t !== "error") return message;
  throw new Error(`${message.why}: ${message.words}`);
};

let client = null;
/** A worker that knows its release. The files come from beside it. */
export async function start(folder, { worker, release }) {
  client?.end();
  client = createClient(new URL(`${folder}/${worker}`, location.href));
  must(await client.hello(release));
}

/**
 * The same in a sandboxed frame that may reach no network, with the files handed to it by this page. Gives what the frame
 * said it could reach.
 */
export async function startSealed(folder, { worker, release }) {
  client?.end();
  const reached = new Promise((done) =>
    addEventListener("message", ({ data }) => done(data.reached), {
      once: true,
    }),
  );
  const page = "/test/browser/sealed.html";
  client = createClient(await openSealed({ ...{ page, folder, worker } }));
  const { program } = must(await client.hello(release, { files: "app" }));
  return { reached: await reached, program };
}

/** The time from starting a worker to a game's first question. */
export async function timeFirst(folder, release, decks) {
  const from = performance.now();
  await start(folder, release);
  const setup = dealt(decks, "first question");
  must(await client.ask({ t: "open", game: "first", setup }));
  return performance.now() - from;
}

/**
 * Plays one game, then gives it back. Returns what it held, and the time of each answer. `rest` is how long the player
 * thinks before each, in milliseconds.
 */
export async function playGame({ name, decks, answers: most, rest = 0 }) {
  const luck = luckOf(`play:${name}`);
  const codes = decks.flatMap(({ main, extra }) => [...main, ...extra]);
  const setup = dealt(decks, `deal:${name}`);
  const first = client.problems.length;
  must(await client.ask({ t: "open", game: name, setup }));
  if (luck.below(2) === 0) must(await client.act("respond", { on: true }));
  const seen = {};
  const times = [];
  look(seen, client.state.board, client.groups);
  let count = 0;
  for (; count < most && client.state.question.kind !== "over"; count += 1) {
    const { question, board } = client.state;
    if (rest > 0) await new Promise((done) => setTimeout(done, rest));
    for (let tries = 0; ; tries += 1) {
      const answer = pick(question, luck, codes);
      const from = performance.now();
      const message = await client.act("answer", answer);
      if (message.t === "state") {
        times.push(performance.now() - from);
        look(seen, board, message.groups);
        break;
      }
      if (message.why !== "refused" || tries === MOST_REFUSED)
        throw new Error(
          `${message.why} at answer ${count}: ${message.words} ${JSON.stringify(question)}`,
        );
    }
  }
  const { board, kept, question } = client.state;
  const { groups } = client;
  seen["pendulum summon of two or more"] = pendulums(groups);

  must(await client.ask({ t: "open", game: `${name} again`, kept }));
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const back = {
    board: same(client.state.board, board),
    question: same(client.state.question, question),
    events: same(client.groups, groups),
  };
  return {
    ...{
      name,
      answers: count,
      over: question.kind === "over",
      turn: board.turn,
    },
    ...{ seen, times, back, problems: client.problems.slice(first) },
  };
}

// ------------------------------------------------------------- a script that never ends

/**
 * Opens a game whose hand holds the card with the made-up script, waits until looking ahead has met it, and then plays
 * it. Gives what the app was told, and when.
 */
export async function playHang({ decks, hand, code }) {
  const setup = dealt(decks, "hang", { hands: [hand] });
  must(await client.ask({ t: "open", game: "hang", setup }));
  const { board, question } = client.state;
  const { id } = setup.seats[0].hand.find((card) => card.code === code);
  const move = question.moves.find(
    (one) => one.card === id && one.do === "activate-effect",
  );
  const looked = await client.act("look", { move: move.id });
  const choices = looked.moves?.[move.id];

  const from = performance.now();
  const said = await client.act("answer", { ids: [move.id] });
  const took = performance.now() - from;
  const { n } = client.state;
  const back = await client.nextBoard();
  const same = JSON.stringify(back.board) === JSON.stringify(board);
  // And the game goes on: that move is left alone, and the turn ends.
  const on = await client.act("answer", { ids: ["end"] });
  return {
    ...{
      looked: looked.t,
      choices,
      why: said.why,
      took,
      same,
      later: back.n > n,
    },
    ...{ playedOn: on.t, problems: client.problems },
  };
}
