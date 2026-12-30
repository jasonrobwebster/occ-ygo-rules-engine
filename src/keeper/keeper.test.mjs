import assert from "node:assert/strict";
import { test } from "node:test";
import { createKeeper, LIMIT_MS, OPEN_LIMIT_MS } from "./keeper.mjs";

/** A clock that only moves when it is told to. */
function falseClock() {
  let now = 0;
  const timers = new Set();
  return {
    now: () => now,
    setTimeout(work, ms) {
      const timer = { work, at: now + ms };
      timers.add(timer);
      return timer;
    },
    clearTimeout: (timer) => timers.delete(timer),
    pass(ms) {
      now += ms;
      for (const timer of [...timers])
        if (timer.at <= now && timers.delete(timer)) timer.work();
    },
  };
}

/** The app's side and a host whose every word the test says. */
function setUp({ refuse = () => null, wrongWith = () => null } = {}) {
  const clock = falseClock();
  const told = [];
  const hosts = [];
  const keeper = createKeeper({
    start(on) {
      const host = {
        got: [],
        ended: false,
        says: on.message,
        gone: on.gone,
        /** The asks it was given, by kind. */
        asks: () => host.got.flatMap(({ ask }) => (ask ? [ask] : [])),
        /** Answers the newest ask of a kind as a host does: it begins, says what it has to, and is done. */
        answers(t, ...messages) {
          const { id } = host.asks().findLast((ask) => ask.t === t);
          on.message({ begin: null });
          for (const [message, kept] of messages)
            on.message({ say: { ...message, re: id }, kept });
          on.message({ done: id });
        },
      };
      hosts.push(host);
      return {
        post: (message) => host.got.push(message),
        end: () => (host.ended = true),
      };
    },
    send: (message) => told.push(message),
    refuse,
    wrongWith,
    clock,
  });
  return { clock, told, hosts, keeper };
}
const HELLO = { t: "hello", id: 1, v: 2, release: "r" };
const state = (n, answers = []) => [
  { t: "state", game: "g", n, kept: { answers } },
];

/** A game that is open, with its first board given as number 1. */
function opened(options) {
  const all = setUp(options);
  const { keeper, hosts, told } = all;
  keeper.take(HELLO);
  hosts[0].says({ ready: true });
  hosts[0].answers("hello", [{ t: "hello", v: 2, release: "r" }]);
  keeper.take({ t: "open", id: 2, game: "g", setup: {} });
  hosts[0].answers("open", state(1));
  told.splice(0);
  return all;
}
const answer = (id, n) => ({ t: "answer", id, game: "g", n, ids: ["a"] });

test("a message that isn't allowed stays on its own side, whichever that is", () => {
  const refused = { t: "error", why: "shape" };
  const { keeper, told, hosts } = setUp({
    refuse: ({ bad }) => (bad ? refused : null),
    wrongWith: ({ secret }) => (secret ? "it has a key too many" : null),
  });
  keeper.take({ t: "check", bad: true });
  assert.deepEqual([told, hosts.length], [[refused], 0]);

  keeper.take(HELLO);
  hosts[0].says({ ready: true });
  hosts[0].answers("hello", [{ t: "hello", v: 2, release: "r" }]);
  assert.deepEqual(told.at(-1), { t: "hello", re: 1, v: 2, release: "r" });
  assert.equal(hosts[0].asks().length, 1);

  keeper.take({ t: "check", id: 4, codes: [] });
  hosts[0].answers("check", [{ t: "checked", secret: true }]);
  const { t, re, why } = told.at(-1);
  assert.deepEqual([t, re, why], ["error", 4, "engine"]);
});

test("an answer that never ends is taken back, and the game goes on from the board before", () => {
  const { keeper, told, hosts, clock } = opened();
  keeper.take(answer(3, 1));
  hosts[0].answers("answer", state(2, ["one"]));
  told.splice(0);

  keeper.take(answer(4, 2));
  hosts[0].says({ begin: null });
  clock.pass(LIMIT_MS - 1);
  assert.deepEqual([told, hosts[0].ended], [[], false]);
  clock.pass(1);
  assert.equal(hosts[0].ended, true);
  assert.deepEqual(
    told.splice(0).map(({ re, game, why }) => [re, game, why]),
    [[4, "g", "hung"]],
  );

  // What a stopped host still had on its way isn't heard.
  hosts[0].says({ say: state(3)[0] });
  assert.deepEqual(told, []);

  const [, next] = hosts;
  next.says({ ready: true });
  const [hello, open] = next.asks();
  assert.deepEqual([hello.t, hello.release], ["hello", "r"]);
  assert.deepEqual([open.t, open.kept.answers], ["open", ["one"]]);
  // An answer sent at once, to the board that was taken back, waits for the game and is about no board of the new host.
  keeper.take(answer(5, 2));
  assert.equal(next.asks().length, 2);
  next.answers("open", state(1, ["one"]));
  assert.equal(told.at(-1).n, 3);
  assert.equal("re" in told.at(-1), false);
  assert.notEqual(next.asks().at(-1).n, 1);
  next.answers("answer", [{ t: "error", game: "g", why: "stale" }]);

  keeper.take(answer(6, 3));
  assert.equal(next.asks().at(-1).n, 1);
  next.answers("answer", state(2, ["one", "two"]));
  assert.deepEqual([told.at(-1).re, told.at(-1).n], [6, 4]);
});

test("a long game given back isn't cut off, and neither is fetching", () => {
  const { keeper, told, hosts, clock } = opened();
  keeper.take({ t: "open", id: 3, game: "h", kept: {} });
  for (let count = 0; count < 5; count += 1) {
    hosts[0].says({ begin: null });
    clock.pass(LIMIT_MS - 1);
  }
  hosts[0].says({ fetching: true });
  clock.pass(LIMIT_MS * 10);
  hosts[0].says({ fetching: false });
  clock.pass(LIMIT_MS - 1);
  assert.deepEqual([told, hosts.length], [[], 1]);
  // A board with nobody at work may stay for ever.
  hosts[0].answers("open", state(2));
  clock.pass(LIMIT_MS * 10);
  assert.equal(hosts.length, 1);
});

test("a kept game that takes too long in all is given up, however quick each answer is", () => {
  const { keeper, told, hosts, clock } = opened();
  keeper.take({ t: "open", id: 3, game: "h", kept: {} });
  const step = LIMIT_MS / 2;
  for (let spent = step; spent < OPEN_LIMIT_MS; spent += step) {
    hosts[0].says({ begin: null });
    clock.pass(step);
    // Files take the time they take.
    hosts[0].says({ fetching: true });
    clock.pass(OPEN_LIMIT_MS);
    hosts[0].says({ fetching: false });
  }
  assert.deepEqual([told, hosts[0].ended], [[], false]);
  clock.pass(step);
  const { why, re, game } = told.at(-1);
  assert.deepEqual([why, re, game], ["hung", 3, "h"]);
  assert.deepEqual([told.length, hosts.length], [1, 1]);
});

test("a file goes from the app to the host that asked for it", () => {
  const { keeper, told, hosts } = opened();
  hosts[0].says({ want: "cards/a.json" });
  assert.deepEqual(told, [{ t: "want", name: "cards/a.json" }]);
  const bytes = new ArrayBuffer(1);
  keeper.take({ t: "file", name: "cards/a.json", bytes });
  assert.deepEqual(hosts[0].got.at(-1), {
    file: { name: "cards/a.json", bytes },
  });
});

test("a move that hangs while looked ahead at costs no error, and the next host leaves it alone", () => {
  const { keeper, told, hosts, clock } = opened();
  hosts[0].says({ begin: "another move" });
  hosts[0].says({ end: true });
  hosts[0].says({ begin: "a move" });
  // It plays the game so far again to look, which is no answer of anybody's.
  hosts[0].says({ begin: null });
  keeper.take(answer(3, 1));
  clock.pass(LIMIT_MS);
  assert.deepEqual([told, hosts.length], [[], 2]);

  const [, next] = hosts;
  next.says({ ready: true });
  assert.deepEqual(next.got[0], { avoid: ["a move"] });
  // The app keeps its board and its number, and its answer is given again.
  next.answers("open", state(7));
  assert.deepEqual(told, []);
  assert.deepEqual([next.asks().at(-1).t, next.asks().at(-1).n], ["answer", 7]);
  next.says({ say: { t: "looked", game: "g", n: 7, moves: { a: [] } } });
  assert.deepEqual(told.splice(0), [
    { t: "looked", game: "g", n: 1, moves: { a: [] } },
  ]);
  next.answers("answer", state(8, ["one"]));
  assert.deepEqual([told.at(-1).re, told.at(-1).n], [3, 2]);
});

test("a trigger's effect comes after its board and with that board's number, and one that hangs is never told", () => {
  const { keeper, told, hosts, clock } = opened();
  const effect = { code: 1, text: 0 };
  const named = (n) => ({ t: "named", game: "g", n, effect });
  keeper.take(answer(3, 1));
  hosts[0].answers("answer", state(2, ["one"]));
  told.splice(0);
  hosts[0].says({ begin: "a trigger" });
  clock.pass(LIMIT_MS);
  // The app hears nothing of it, and its question stands.
  assert.deepEqual([told, hosts.length], [[], 2]);
  const [, next] = hosts;
  next.says({ ready: true });
  assert.deepEqual(next.got[0], { avoid: ["a trigger"] });
  next.answers("open", state(1, ["one"]));
  keeper.take(answer(4, 2));
  next.answers("answer", state(2, ["one", "two"]));
  told.splice(0);
  next.says({ say: named(2) });
  assert.deepEqual(told, [named(3)]);
});

test("positions that hang are told by the next host as unknown, with the number of the board the app has", () => {
  const { keeper, told, hosts, clock } = opened();
  const unknown = {
    ...{ t: "positions", game: "g" },
    ...{ code: null, positions: null, lies: null },
  };
  keeper.take(answer(3, 1));
  hosts[0].answers("answer", state(2, ["one"]));
  told.splice(0);
  hosts[0].says({ begin: "a zone" });
  clock.pass(LIMIT_MS);
  assert.deepEqual([told, hosts.length], [[], 2]);
  const [, next] = hosts;
  next.says({ ready: true });
  assert.deepEqual(next.got[0], { avoid: ["a zone"] });
  next.answers("open", state(1, ["one"]));
  next.says({ say: { ...unknown, n: 1 } });
  assert.deepEqual(told, [{ ...unknown, n: 2 }]);
});

test("a game that hangs while it is opened or brought back is given up, not tried for ever", () => {
  const { keeper, told, hosts, clock } = opened();
  keeper.take(answer(3, 1));
  clock.pass(LIMIT_MS);
  hosts[1].says({ ready: true });
  hosts[1].answers("hello");
  clock.pass(LIMIT_MS);
  assert.deepEqual(
    told.map(({ why, re }) => [why, re]),
    [
      ["hung", 3],
      ["hung", undefined],
    ],
  );
  clock.pass(LIMIT_MS * 10);
  assert.equal(hosts.length, 2);

  keeper.take({ t: "open", id: 9, game: "h", setup: {} });
  hosts[2].says({ ready: true });
  hosts[2].answers("hello");
  hosts[2].says({ begin: null });
  clock.pass(LIMIT_MS);
  assert.deepEqual([told.at(-1).why, told.at(-1).re], ["hung", 9]);
  assert.equal(hosts.length, 3);
});

test("a host that ends by itself is an engine error, and the game comes back", () => {
  const { keeper, told, hosts } = opened();
  keeper.take(answer(3, 1));
  hosts[0].gone();
  assert.equal(told.at(-1).why, "engine");
  hosts[1].says({ ready: true });
  hosts[1].answers("open", state(1));
  assert.deepEqual([told.at(-1).t, told.at(-1).n], ["state", 2]);
});

test("a host that never starts answers everyone who waits", () => {
  const { keeper, told, hosts } = setUp();
  keeper.take(HELLO);
  keeper.take({ t: "check", id: 2, codes: [] });
  while (hosts.some(({ ended }) => !ended))
    hosts.find(({ ended }) => !ended).gone();
  assert.deepEqual(
    told.map(({ why, re }) => [why, re]),
    [
      ["engine", 1],
      ["engine", 2],
    ],
  );
});

test("a hidden hand's kept game never goes to the app, and still brings the game back", () => {
  const { keeper, told, hosts, clock } = opened();
  keeper.take(answer(3, 1));
  hosts[0].answers("answer", [
    { t: "state", game: "g", n: 2, kept: null },
    { answers: ["secret"] },
  ]);
  assert.equal(told.at(-1).kept, null);
  keeper.take(answer(4, 2));
  clock.pass(LIMIT_MS);
  hosts[1].says({ ready: true });
  assert.deepEqual(hosts[1].asks().at(-1).kept.answers, ["secret"]);
});

test("a closed game isn't brought back", () => {
  const { keeper, hosts, clock } = opened();
  keeper.take({ t: "close", id: 3, game: "g" });
  hosts[0].answers("close");
  keeper.take({ t: "check", id: 4, codes: [1] });
  hosts[0].gone();
  assert.equal(hosts.length, 1);
  clock.pass(LIMIT_MS * 10);
  keeper.take({ t: "check", id: 5, codes: [1] });
  hosts[1].says({ ready: true });
  assert.deepEqual(
    hosts[1].asks().map(({ t }) => t),
    ["hello", "check"],
  );
});
