// The outer half of the program. It checks each message on its way in and out, starts the host (the engine, in a worker
// of its own), and holds the kept game, so that a host that never answers can be ended and nothing is lost with it.
// Nothing here is a browser's or Node's: the worker, the clock and the check are passed in.
//
// What crosses between the keeper and the host:
//
//   to the host    { avoid: [key] }            first of all: moves and triggers that hung while looked ahead at
//                  { ask: message }            one of the app's messages, with an id and an `n` of the host's own
//                  { file: { name, bytes } }   a file from the app
//   from the host  { ready: true }             once, when it can listen
//                  { want: name }              it needs a file from the app
//                  { say: message, kept }      a message for the app; with a `state`, the kept game whatever was hidden
//                  { begin: key or null }      it begins one answer (null), or looks ahead at a move or a trigger's Yes
//                  { end: true }               what it began has ended
//                  { fetching: true or false } it waits for files, which doesn't count as its own time
//                  { done: id }                all that this ask led to has been said

/** How long one answer, or one move looked ahead at, may take. */
export const LIMIT_MS = 5000;
/** How long opening a kept game may take in all, fetching aside. Each of its answers may be quick, and there are many. */
export const OPEN_LIMIT_MS = 60_000;
/** How long the host's own file may take to load. */
const LOAD_MS = 30_000;

const realClock = {
  now: () => performance.now(),
  setTimeout: (work, ms) => setTimeout(work, ms),
  clearTimeout: (timer) => clearTimeout(timer),
};

const WORDS = {
  hung: "A card's script never ended, so the move was taken back.",
  long: "The game took too long to open.",
  engine: "The engine stopped by itself.",
};

/**
 * - `start(on)` starts a host and gives `{ post(message), end() }`. `on` has `message(message)`, and `gone()` for a host
 *   that ended by itself;
 * - `send` takes each message for the app;
 * - `refuse(message)` gives null for a message of the app's that may come in, or the error to answer it with;
 * - `wrongWith(message)` gives null for one of ours that is in the written list, or what is wrong with it, in words.
 */
export function createKeeper({
  start,
  send,
  refuse,
  wrongWith,
  clock = realClock,
  limit = LIMIT_MS,
  openLimit = OPEN_LIMIT_MS,
}) {
  let host = null;
  /** The app's hello, said again to each new host. */
  let hello = null;
  /** The last board's game and number, and what brings it back. Null when no game is open. */
  let held = null;
  /** The number of the last state the app was given. It goes up whichever host gives it. */
  let last = 0;
  const avoid = new Set();
  /** What the app asked and no host has finished yet, in order. */
  let asks = [];

  // ------------------------------------------------------------- to the app

  function tell(message) {
    const wrong = wrongWith(message);
    if (wrong === null) return send(message);
    const words = `The program held back a message of its own: ${wrong}.`;
    fail(message.re, message.game, "engine", words);
  }
  function fail(re, game, why, words = WORDS[why]) {
    send({
      t: "error",
      ...(re === undefined ? {} : { re }),
      game: game ?? null,
      why,
      words,
    });
  }

  // ------------------------------------------------------------- the host

  function begin() {
    const mine = {
      port: null,
      ready: false,
      waiting: [{ avoid: [...avoid] }],
      count: 0,
      /** What it was asked, by the host's own id, in order. */
      open: new Map(),
      /** Added to the host's `n` to give the app's. Null until its first state. */
      shift: null,
      /** Whether the app's asks may go to it, which is once the game is back. */
      free: false,
      /** The key of what it is looking ahead at, or null. */
      looking: null,
      fetching: false,
      timer: null,
      /** The kept game whose opening the timer also counts, and since when. */
      opening: null,
      since: 0,
    };
    host = mine;
    mine.port = start({
      message: (message) => host === mine && hear(mine, message),
      gone: () => host === mine && stopped(mine, "engine"),
    });
    return mine;
  }

  function post(mine, message) {
    if (mine.ready) mine.port.post(message);
    else mine.waiting.push(message);
  }

  /** A board from before this host's first is one it can't know, whatever its own numbers are. */
  const numberFor = (mine, n) =>
    n < (mine.shift ?? 0) ? Number.MAX_SAFE_INTEGER : n - (mine.shift ?? 0);

  /** Gives the host one ask: the app's own, or one of ours that brings a new host to where the last one was. */
  function give(mine, ask) {
    mine.count += 1;
    ask.id = mine.count;
    mine.open.set(ask.id, ask);
    const { message } = ask;
    post(mine, {
      ask: {
        ...message,
        id: ask.id,
        ...(message.n === undefined ? {} : { n: numberFor(mine, message.n) }),
      },
    });
    watch(mine);
  }

  /** A new host, brought to the last good board. `quiet` when the app needn't know. */
  function again(quiet) {
    const mine = begin();
    if (held === null && asks[0]?.message === hello) return free(mine);
    give(mine, { ours: "hello", message: hello });
    if (held === null) return free(mine);
    const { game, kept } = held;
    give(mine, { ours: "open", quiet, message: { t: "open", game, kept } });
  }

  function free(mine) {
    mine.free = true;
    for (const ask of asks) give(mine, ask);
  }

  function ask(message) {
    const one = { message };
    asks.push(one);
    if (host === null) return again(true);
    if (host.free) give(host, one);
  }

  // ------------------------------------------------------------- what the host says

  function hear(mine, message) {
    if (message.ready) {
      mine.ready = true;
      for (const one of mine.waiting.splice(0)) mine.port.post(one);
    } else if ("begin" in message)
      // To look ahead it may play the game again, answer by answer, and is still looking.
      mine.looking = message.begin ?? mine.looking;
    else if (message.end) mine.looking = null;
    else if ("fetching" in message) mine.fetching = message.fetching;
    else if ("want" in message) tell({ t: "want", name: message.want });
    else if ("done" in message) done(mine, message.done);
    else if (message.say) said(mine, message.say, message.kept);
    watch(mine);
  }

  function done(mine, id) {
    const one = mine.open.get(id);
    mine.open.delete(id);
    mine.looking = null;
    if (one === undefined) return;
    if (one.message.t === "close") held = null;
    if (one.ours === "open") free(mine);
    else asks = asks.filter((other) => other !== one);
  }

  function said(mine, message, kept) {
    const { re, ...rest } = message;
    const one = re === undefined ? undefined : mine.open.get(re);
    const back = one?.ours === "open";
    if (one?.ours === "hello") return;
    // An error while the game is brought back is news, and so is the board that follows it.
    if (back && message.t === "error") one.quiet = false;
    const out =
      one === undefined || back ? rest : { ...rest, re: one.message.id };
    if (message.t === "state") {
      const quiet = back && one.quiet;
      if (quiet) mine.shift = last - message.n;
      else if (mine.shift === null || message.n + mine.shift <= last)
        mine.shift = last + 1 - message.n;
      last = message.n + mine.shift;
      held = { game: message.game, kept: kept ?? message.kept };
      if (quiet) return;
    }
    if (out.n !== undefined) out.n = message.n + (mine.shift ?? 0);
    tell(out);
  }

  // ------------------------------------------------------------- when it stops

  /**
   * The time runs while the host has something to do, and begins anew with each thing it says. A kept game that is being
   * opened also has a time for the whole of it, which doesn't.
   */
  function watch(mine) {
    clock.clearTimeout(mine.timer);
    if (mine.opening !== null) mine.opening.spent += clock.now() - mine.since;
    Object.assign(mine, { timer: null, opening: null });
    if (host !== mine || mine.fetching) return;
    if (mine.open.size === 0 && mine.looking === null) return;
    const [first] = mine.open.values();
    let left = Infinity;
    if (mine.ready && first?.message.kept) {
      first.spent ??= 0;
      Object.assign(mine, { opening: first, since: clock.now() });
      left = Math.max(0, openLimit - first.spent);
    }
    const quiet = mine.ready ? limit : LOAD_MS;
    mine.timer =
      left < quiet
        ? clock.setTimeout(() => stopped(mine, "hung", WORDS.long), left)
        : clock.setTimeout(() => stopped(mine, "hung"), quiet);
  }

  function leave(mine) {
    clock.clearTimeout(mine.timer);
    host = null;
    mine.port?.end();
  }

  function stopped(mine, why, words) {
    leave(mine);
    const { looking } = mine;
    if (looking !== null && !avoid.has(looking)) {
      // Nobody pressed it. The next host leaves it alone, and says so to the app as a move without choices.
      avoid.add(looking);
      return again(true);
    }
    // The first that wasn't finished is the one it was at.
    const [guilty] = mine.open.values();
    if (guilty === undefined && looking === null) {
      // It ended while it had nothing to do. The next ask starts another.
      return;
    }
    const ours = guilty === undefined || guilty.ours !== undefined;
    if (ours) {
      // The game can't be brought back, so it is gone.
      if (held !== null) fail(undefined, held.game, why, words);
      held = null;
      if (guilty?.ours === "hello")
        // The host itself doesn't start, so nothing that waits can be answered.
        for (const { message } of asks.splice(0))
          fail(message.id, message.game, why);
    } else if (guilty.message.t === "open") held = null;
    if (!ours) {
      asks = asks.filter((one) => one !== guilty);
      fail(guilty.message.id, guilty.message.game, why, words);
    }
    if (held !== null || asks.length > 0) again(false);
  }

  // ------------------------------------------------------------- from the app

  return {
    /** Takes one message as the app sent it. */
    take(message) {
      const error = refuse(message);
      if (error !== null) return send(error);
      if (message.t === "file") {
        // It answers the host there is. One started since asks for its files itself.
        const { name, bytes } = message;
        if (host !== null) post(host, { file: { name, bytes } });
        return;
      }
      if (message.t === "hello") hello = message;
      ask(message);
    },
  };
}
