// Plays games with the real engine in Node and prints every message, for whoever wants recordings or tries an app's side
// without a browser. Run `npm run fetch` and `npm run build` first.
//
//   node tools/play.mjs --decks <id,id> [--seed <words>] [--random <count>]
//       two decks of test/decks/, dealt by the seed's words
//   node tools/play.mjs --setup <file> [--answers <file>] [--random <count>]
//       a set-up as `open` has it, and a list of answers, each { "ids": [...] } or { "code": ... }
//   node tools/play.mjs --sample <name>
//       a turn of test/samples/
//   node tools/play.mjs --messages
//       reads the app's messages, one a line, and gives each to the program once the one before is done
//
//   --random <count>  how many answers a random player gives after the given ones: 150 for two decks, or else none
//   --respond on|off  whether the other seat is asked for its responses
//   --looked          also waits for what each move would ask next, which effect a single trigger is and which positions
//                     follow a monster's zone, and prints it
//   --data <folder>   card files other than dist/out/
//
// Each line is { "from": "app" or "program", "message": { ... } }. The same command prints the same lines. It ends with
// the code 1 when the program answers with an error, but `refused` to the random player, which then picks again, and what
// --messages asks.
import { readFileSync } from "node:fs";
import path from "node:path";
import { createInterface } from "node:readline";
import { parseArgs } from "node:util";
import { dealt, luckOf } from "../example/deal.mjs";
import { monsterZoneOf } from "../src/host/questions.mjs";
import { cardsOf, wrongInAsk, wrongInReply } from "../src/messages/index.mjs";
import { deckCodes, DECKS } from "../test/decks/index.mjs";
import { MOST_REFUSED, pick } from "../test/player.mjs";
import { openInNode } from "../test/samples/host.mjs";
import { idsFor, readSample, setupOf } from "../test/samples/index.mjs";

const { values } = parseArgs({
  options: {
    decks: { type: "string" },
    setup: { type: "string" },
    sample: { type: "string" },
    messages: { type: "boolean" },
    seed: { type: "string", default: "1" },
    answers: { type: "string" },
    random: { type: "string" },
    respond: { type: "string" },
    looked: { type: "boolean" },
    data: { type: "string" },
  },
});
const readJson = (file) => JSON.parse(readFileSync(file, "utf8"));
const print = (from, message) =>
  process.stdout.write(`${JSON.stringify({ from, message })}\n`);

/** How long a trigger's effect, or a monster's positions, are waited for, in milliseconds. They may never be told. */
const TOLD_MS = 2000;
/** What a message tells of the question itself, and not of a move. */
const TOLD = { named: "its trigger", positions: "its zone" };

/** The moves of the newest board whose next question isn't known yet, or one of TOLD, and who waits for that. */
let unknown = new Set();
let allKnown = null;
const known = (ids) => {
  for (const id of ids) unknown.delete(id);
  if (unknown.size === 0) allKnown?.();
};

const program = await openInNode({
  ...(values.data && { data: path.resolve(values.data) }),
  heard(message) {
    const wrong = wrongInReply(message);
    if (wrong !== null) throw new Error(`Not in the written list: ${wrong}`);
    if (message.t === "state") {
      const { kind, moves, trigger } = message.question;
      unknown = new Set(kind === "open" ? moves.map(({ id }) => id) : []);
      if (kind === "options" && trigger) unknown.add(TOLD.named);
      if (monsterZoneOf(message.question) !== null) unknown.add(TOLD.positions);
    }
    const told = TOLD[message.t];
    if (message.t !== "looked" && told === undefined)
      return print("program", message);
    // When these come depends on this computer's speed, so without --looked they are left out.
    if (!values.looked && message.re === undefined) return;
    print("program", message);
    known(told === undefined ? Object.keys(message.moves) : [told]);
  },
});

/** The hello, which isn't printed, was the first. */
let count = 1;
/** Gives one of the app's messages, and resolves with its answer. */
async function say(more) {
  const { t, ...rest } = more;
  const message = { t, id: (count += 1), ...rest };
  const wrong = wrongInAsk(message);
  if (wrong !== null) throw new Error(`Not in the written list: ${wrong}`);
  print("app", message);
  return program.ask(message);
}

async function play({ setup, answers, random, luck, respond }) {
  const game = "game";
  let state = await say({ t: "open", game, setup });
  const codes = setup.seats.flatMap(cardsOf).map(({ code }) => code);
  const act = async (t, more) => {
    if (values.looked && unknown.size > 0) {
      const told = Object.values(TOLD);
      const late = told.some((one) => unknown.has(one))
        ? setTimeout(() => known(told), TOLD_MS)
        : null;
      await new Promise((done) => (allKnown = done));
      clearTimeout(late);
    }
    allKnown = null;
    const reply = await say({ t, game, n: state.n, ...more });
    if (reply.t === "state") state = reply;
    return reply;
  };
  const must = (reply) => {
    if (reply.t === "error") throw new Error(`${reply.why}: ${reply.words}`);
  };
  must(state);
  if (respond !== undefined) must(await act("respond", { on: respond }));
  for (const answer of answers)
    must(await act("answer", answer(state.question, state.board)));
  for (let given = 0; given < random; given += 1) {
    if (state.question.kind === "over") break;
    for (let tries = 0; ; tries += 1) {
      const reply = await act("answer", pick(state.question, luck, codes));
      if (reply.t === "state") break;
      if (reply.why !== "refused" || tries === MOST_REFUSED) must(reply);
    }
  }
}

/** What to play, from the command's words. */
function asked() {
  const luck = luckOf(`play:${values.seed}`);
  const random = Number(values.random ?? (values.decks ? 150 : 0));
  const respond =
    values.respond === undefined ? undefined : values.respond === "on";
  if (values.sample) {
    const sample = readSample(values.sample);
    return {
      setup: setupOf(sample),
      answers: sample.steps.map((step) => (question, board) => ({
        ids: idsFor(step.answer, question, board),
      })),
      respond: respond ?? sample.responds,
      ...{ random, luck },
    };
  }
  const given = values.answers ? readJson(values.answers) : [];
  const answers = given.map((answer) => () => answer);
  if (values.setup)
    return {
      ...{ setup: readJson(values.setup), answers, random, luck, respond },
    };
  const ids = values.decks?.split(",") ?? [];
  if (ids.length !== 2 || ids.some((id) => !Object.hasOwn(DECKS, id)))
    throw new Error(
      `Say what to play: --setup, --sample, --messages, or --decks with two of ${Object.keys(DECKS).join(", ")}`,
    );
  const setup = dealt(ids.map(deckCodes), `deal:${values.seed}`);
  return { ...{ setup, answers, random, luck, respond } };
}

try {
  if (values.messages) {
    for await (const line of createInterface({ input: process.stdin })) {
      if (line.trim() === "") continue;
      const message = JSON.parse(line);
      const wrong = wrongInAsk(message);
      if (wrong !== null) throw new Error(`Not in the written list: ${wrong}`);
      print("app", message);
      await program.take(message);
    }
  } else await play(asked());
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  program.close();
}
