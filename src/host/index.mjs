// The engine's host: the app's messages in, the program's out. It keeps one game, and may be ended at any time, since
// the keeper outside it can always give a new one the game again. It trusts the shape of what it is given, which the
// keeper has checked.
//
// What it says to the keeper, beside what is for the app:
//
//   { say: message, kept }      a message for the app; with a `state`, the kept game when the app itself can't have it
//   { begin: key or null }      it begins one answer (null), or looks ahead at a move, a trigger's Yes or a zone
//   { end: true }               what it began has ended
//   { fetching: true or false } it waits for files, which isn't time spent in a script
//   { done: id }                all that this message led to has been said
import { createReader } from "../events/index.mjs";
import { createFiles } from "../files/index.mjs";
import { cardsOf, KEPT_VERSION, VERSION } from "../messages/index.mjs";
import { factsOf } from "../scripts/effects.mjs";
import { createBook } from "./book.mjs";
import { zoneToTry } from "./questions.mjs";
import { openSession } from "./session.mjs";
import { createSight } from "./sight.mjs";

/** How many moves' choices go in one message. */
const TOGETHER = 4;
/**
 * How long looking ahead goes on before messages that wait are let in, in milliseconds. It only stops between two parts,
 * and the longest takes about 4 by itself.
 */
const STRETCH_MS = 2;

const WORDS = {
  order: "Say hello first.",
  cards: "Some of these cards can't be played.",
  refused: "That isn't offered.",
  stale: "The game has moved on since, or isn't open.",
  files: "Some of the program's files can't be read.",
  differs: "From this answer on, the game no longer plays the same.",
  engine: "The engine stopped by itself.",
};
const CHANGES = ["answer", "back", "undo", "redo", "go", "respond", "pass"];

/** Lets whatever waits have its turn. A browser has nothing as quick as Node's. */
const pause =
  globalThis.setImmediate === undefined
    ? () =>
        new Promise((done) => {
          const { port1, port2 } = new MessageChannel();
          port1.onmessage = () => {
            port1.close();
            done();
          };
          port2.postMessage(null);
        })
    : () => new Promise((done) => setImmediate(done));

/** What a move is, whichever host and board it is offered on. */
const keyOf = ({ card, do: what, effect }) =>
  [card, what, effect?.code, effect?.text].join("|");

/**
 * - `startCore(files)` gives a started engine. `files` is createFiles', whose `engine()` has its bytes;
 * - `load(name)` gives a data file's bytes, or null (createFiles), and `engine` is the hash of the engine's own;
 * - `send` takes what is said, as above;
 * - `avoid` lists moves, triggers and zone questions, by the keys `begin` gave, that hung an earlier host while looked
 *   ahead at. A move is then offered without choices, nothing is said of a trigger's effect, and what comes to a zone is
 *   said to be unknown;
 * - `program` is the worker file's own name, and `log` takes words about a script that has an error or can't be read.
 */
export function createHost({
  startCore,
  load,
  send,
  avoid = [],
  engine = null,
  program = "",
  log = () => {},
}) {
  const avoided = new Set(avoid);
  let waiting = 0;
  /** Says when loading begins and when nothing is loading any more. */
  async function fetching(work) {
    waiting += 1;
    if (waiting === 1) send({ fetching: true });
    try {
      return await work();
    } finally {
      waiting -= 1;
      if (waiting === 0) send({ fetching: false });
    }
  }
  const files = createFiles((name) => fetching(() => load(name)), { engine });

  let release = null;
  let core = null;
  let game = null;
  let session = null;
  /** The cards and scripts that the game is played with. */
  let book = null;
  let sight = null;
  /** The number of the last state, whichever game it was of. */
  let n = 0;
  /** The question and the kept game as they were last sent, with nothing hidden. */
  let question = null;
  let held = null;
  let closed = false;

  const say = (message, kept) =>
    send(kept === undefined ? { say: message } : { say: message, kept });
  const fail = ({ id, game: of = null }, why, more = {}) =>
    say({ t: "error", re: id, game: of, why, words: WORDS[why], ...more });
  const begin = () => send({ begin: null });

  function drop() {
    const old = session;
    session = null;
    ahead = null;
    try {
      leaveTrial();
      old?.close();
    } catch {
      // An engine that broke can't tidy up either.
      core = null;
    }
  }

  /** Opens a session on a new or kept game whose cards are here. */
  async function start(setup, kept, given) {
    book = given;
    core ??= await fetching(() => startCore(files));
    session = await openSession({
      core,
      book,
      setup,
      kept,
      createReader,
      begin,
      log,
    });
    send({ end: true });
  }

  async function bookFor(kept) {
    const shared = kept?.files.shared ?? release.shared;
    return createBook({
      files,
      shared,
      scripts: await files.shared(shared),
      kept: kept?.files.cards,
    });
  }

  function state(ask) {
    const view = session.view();
    n += 1;
    ({ question } = view);
    held = { v: KEPT_VERSION, program, ...session.kept() };
    const groups = sight.groups(view.groups);
    const board = sight.board(view.board);
    const seen = sight.question(question);
    say(
      {
        t: "state",
        re: ask.id,
        game,
        n,
        ...view,
        groups,
        board,
        question: seen,
        can: { ...view.can, back: view.can.back && seen.kind !== "waiting" },
        kept: sight.all ? held : null,
      },
      sight.all ? undefined : held,
    );
    lookAhead();
  }

  // ----------------------------------------------------------- looking ahead

  /**
   * The moves still to try, or the one thing to find out about a single trigger or a zone question, and what was found of
   * moves and isn't sent yet. A new object for each state.
   */
  let ahead = null;
  /** What is being looked ahead at and isn't done: `{ at, parts }`, `at` being a move, a question, or null for the spare duel. */
  let trial = null;

  function leaveTrial() {
    const { parts } = trial ?? {};
    trial = null;
    parts?.close();
  }

  function lookAhead() {
    // It was for the board before.
    leaveTrial();
    const { kind } = sight.question(question);
    const moves = kind === "open" ? question.moves : [];
    let first = null;
    // Several triggers are moves, which say their effects themselves.
    if (kind === "options" && question.trigger) first = nameTrigger;
    else if (kind === "zones" && zoneToTry(question) !== null)
      first = tellPositions;
    const hand = new Set(
      session
        .view()
        .board.cards.filter(({ place }) => place.zone === "hand")
        .map(({ id }) => id),
    );
    const mine = {
      left: [
        ...moves.filter(({ card }) => hand.has(card)),
        ...moves.filter(({ card }) => !hand.has(card)),
      ],
      first,
      found: {},
      ready: {},
      running: false,
    };
    ahead = mine;
    void run(mine);
  }

  /**
   * Says what was found of some moves, by their ids. A move whose positions nobody knows isn't among the positions, and
   * one isn't in `lies` when nobody knows how its card will lie, or a position is chosen.
   */
  function sayLooked(found, more = {}) {
    const known = (key) =>
      Object.fromEntries(
        Object.entries(found).flatMap(([id, { [key]: value }]) =>
          value === null ? [] : [[id, value]],
        ),
      );
    say({
      ...{ t: "looked", ...more, game, n },
      ...{ moves: known("choices"), positions: known("positions") },
      lies: known("lies"),
    });
  }

  function flush(mine) {
    if (Object.keys(mine.ready).length === 0) return;
    sayLooked(mine.ready);
    mine.ready = {};
  }

  /**
   * Goes on with one trial, the one there was or the new one that `begun` gives. `done` is true once it is over, with what
   * it found in `value`.
   */
  async function tryOn(at, begun, ms) {
    if (trial?.at !== at) {
      leaveTrial();
      trial = { at, parts: begun() };
    }
    const until = performance.now() + ms;
    try {
      for (;;) {
        const { done, value } = await trial.parts.part();
        if (done) trial = null;
        if (done || performance.now() >= until) return { done, value };
      }
    } catch (error) {
      trial = null;
      throw error;
    }
  }

  /**
   * The same for a move or a question, which `key` names to the keeper. What breaks the engine is left alone afterwards,
   * finds nothing, and costs nothing else.
   */
  async function lookAt(at, key, begun, ms) {
    const nothing = { done: true, value: null };
    if (avoided.has(key)) return nothing;
    send({ begin: key });
    try {
      return await tryOn(at, begun, ms);
    } catch (error) {
      if (error.name === "FileGone") return nothing;
      avoided.add(key);
      await renew();
      return nothing;
    } finally {
      send({ end: true });
    }
  }

  /** What follows one move, or null when it isn't known after `ms` and is to be asked again. */
  async function foundAfter(move, ms = Infinity) {
    const begun = () => session.look(move.id);
    const { done, value } = await lookAt(move, keyOf(move), begun, ms);
    if (!done) return null;
    const nothing = { choices: [], positions: null, lies: null };
    const { choices, ...rest } = value ?? nothing;
    return { choices: sight.choices(choices), ...rest };
  }

  /** Says which effect the single trigger is, once a Yes to it has been tried. True when that is over. */
  async function nameTrigger(trigger) {
    const key = keyOf({ card: trigger.card, do: "trigger" });
    const begun = () => session.lookAtYes();
    const { done, value } = await lookAt(trigger, key, begun, STRETCH_MS);
    const effect = done ? sight.effect(value, trigger.card) : null;
    if (effect !== null) say({ t: "named", game, n, effect });
    return done;
  }

  /**
   * Says which card comes to the zone that is asked for now, and how it lies or which positions it may choose from, or
   * that it isn't known. True when said.
   */
  async function tellPositions(asked) {
    const key = keyOf({ card: asked.card, do: "zone", effect: asked.of });
    const begun = () => session.lookPastZone();
    const { done, value } = await lookAt(asked, key, begun, STRETCH_MS);
    if (!done) return false;
    const { positions, lies } = value ?? { positions: null, lies: null };
    const code = value === null ? null : sight.code(value);
    say({ t: "positions", game, n, code, positions, lies });
    return true;
  }

  async function run(mine) {
    const now = () => mine === ahead && !closed;
    /** One stretch. True when that was all. */
    const step = async () => {
      if (!now()) return true;
      if (mine.first !== null) {
        if (await mine.first(question)) mine.first = null;
        return false;
      }
      const [move] = mine.left;
      if (move === undefined) {
        begin();
        const spare = () => session.prepare();
        const { done } = await tryOn(null, spare, STRETCH_MS);
        send({ end: true });
        return done;
      }
      const found = await foundAfter(move, STRETCH_MS);
      if (found === null) return false;
      mine.left.shift();
      mine.found[move.id] = found;
      mine.ready[move.id] = found;
      if (mine.left.length === 0 || Object.keys(mine.ready).length >= TOGETHER)
        flush(mine);
      return false;
    };
    // A change that was refused starts it again, and it may not have stopped.
    if (mine.running) return;
    mine.running = true;
    try {
      for (let all = false; !all && now();) {
        // Messages that wait are let in between two stretches.
        await pause();
        all = await inTurn(step);
      }
    } catch {
      // Nobody asked for this, so nobody is told. The next change finds the engine gone, and says so.
      if (now()) ahead = null;
    } finally {
      mine.running = false;
    }
  }

  async function look(ask) {
    const move = question.moves?.find(({ id }) => id === ask.move);
    if (question.kind !== "open" || move === undefined || ahead === null)
      return fail(ask, "refused");
    let found = ahead.found[move.id];
    if (found === undefined) {
      ahead.left = ahead.left.filter((one) => one !== move);
      found = await foundAfter(move);
      ahead.found[move.id] = found;
    }
    sayLooked({ [move.id]: found }, { re: ask.id });
  }

  // ----------------------------------------------------------- messages

  const dealtIn = (setup) =>
    setup.seats.flatMap(cardsOf).map(({ code }) => code);
  /**
   * A book with a game's cards: the dealt ones first, and then those that a kept game names. Of two files with one number
   * of the engine's the first is played with, so a card that was only named never takes a dealt one's place.
   */
  async function bookWith(setup, kept) {
    const filled = await bookFor(kept);
    const named = Object.keys(kept?.files.cards ?? {}).map(Number);
    await filled.fetch([...dealtIn(setup), ...named]);
    return filled;
  }

  /** A new engine, with the game as it was last sent. */
  async function renew() {
    trial = null;
    session = null;
    core = null;
    await start(held.setup, held, await bookWith(held.setup, held));
  }

  async function open(ask) {
    drop();
    ({ game } = ask);
    const kept = ask.kept ?? null;
    const setup = ask.setup ?? kept.setup;
    const given = await bookWith(setup, kept);
    const cant = given.cant(dealtIn(setup));
    if (cant.length > 0) return fail(ask, "cards", { cant });
    sight = createSight(setup);
    await start(setup, kept, given);
    const answer = session.differs();
    if (answer !== null) fail(ask, "differs", { answer });
    state(ask);
  }

  async function change(ask) {
    // Nothing more is looked for on a board that is about to change.
    const before = ahead;
    ahead = null;
    try {
      await session.do(ask);
      send({ end: true });
    } catch (error) {
      if (error.name !== "Refused" && error.name !== "FileGone") {
        await renew();
        fail(ask, "engine");
        return state(ask);
      }
      ahead = before;
      if (before !== null) void run(before);
      throw error;
    }
    state(ask);
  }

  /**
   * Facts about cards, from the scripts that this game runs. A card that has none here is left out, and so is one whose
   * script can't be read.
   */
  async function effects(ask) {
    const codes = [...new Set(ask.codes)];
    try {
      await book.fetch(codes);
    } catch (error) {
      // The ones whose files are there have come.
      if (error.name !== "FileGone") throw error;
    }
    const { cards, unread } = factsOf(
      codes.flatMap((code) => {
        const found = book.scriptOf(code);
        return found === null
          ? []
          : [{ code, own: found.code, script: found.script }];
      }),
    );
    for (const code of unread) log(`Card ${code}'s script can't be read`);
    say({ t: "effects", re: ask.id, cards });
  }

  async function serve(ask) {
    if (ask.t === "hello") {
      release = await files.release(ask.release);
      return say({
        t: "hello",
        re: ask.id,
        v: VERSION,
        program,
        release: ask.release,
      });
    }
    if (release === null) return fail(ask, "order");
    if (ask.t === "check") {
      const book = createBook({ files });
      await book.fetch(ask.codes);
      return say({ t: "checked", re: ask.id, cant: book.cant(ask.codes) });
    }
    if (ask.t === "open") return open(ask);
    const known = session !== null && ask.game === game;
    if (ask.t === "close") {
      if (known) drop();
      return;
    }
    // It is about cards and not about a board, so it has no `n`.
    if (known && ask.t === "effects") return effects(ask);
    if (!known || ask.n !== n) return fail(ask, "stale");
    if (ask.t === "look") return look(ask);
    // One who can't see a question can't answer it either.
    const blind = sight.question(question).kind === "waiting";
    if (blind && ["answer", "back", "pass"].includes(ask.t))
      return fail(ask, "refused");
    if (CHANGES.includes(ask.t)) return change(ask);
    return fail(ask, "refused");
  }

  async function answer(ask) {
    if (closed) return;
    try {
      await serve(ask);
    } catch (error) {
      if (error.name === "FileGone") fail(ask, "files", { codes: error.codes });
      else if (error.name === "Refused") fail(ask, "refused");
      else {
        // The engine isn't trusted after anything else. Its own words can quote a script, so they stay here.
        trial = null;
        session = null;
        core = null;
        fail(ask, "engine");
      }
    }
    send({ done: ask.id });
  }

  /** One thing at a time, in the order asked. */
  let queue = Promise.resolve();
  function inTurn(work) {
    const done = queue.then(work);
    queue = done.catch(() => {});
    return done;
  }

  return {
    /** Takes one of the app's messages. Resolves once everything it led to is said. */
    take: (ask) => inTurn(() => answer(ask)),
    close() {
      closed = true;
      drop();
    },
  };
}
