// An app's side of the messages, in as little as it takes: one worker, a promise for each thing asked, the list of events
// kept as MESSAGES.md says, and each message held to the written list on this side too.
import { VERSION, wrongInAsk, wrongInReply } from "../src/messages/index.mjs";

/**
 * `from` is the worker file's address, or what stands in for the worker (sealed.mjs). `heard` is told of every message,
 * for a page that draws.
 */
export function createClient(from, { heard = () => {} } = {}) {
  const worker = from.postMessage ? from : new Worker(from, { type: "module" });
  const waiting = new Map();
  let count = 0;
  let boards = [];
  const client = {
    /** The newest state, and every group of events up to its board. */
    state: null,
    groups: [],
    /** What each move of this board would ask next, as far as it is known. */
    looked: {},
    /** What was wrong with a message, or with the worker. Empty in a good run. */
    problems: [],

    /** Resolves with the message that answers this one: an error too. */
    ask(message) {
      count += 1;
      const whole = { ...message, id: count };
      const wrong = wrongInAsk(whole);
      if (wrong !== null) client.problems.push(`asked: ${wrong}`);
      return new Promise((done) => {
        waiting.set(whole.id, done);
        worker.postMessage(whole);
      });
    },
    hello: (release, more = {}) =>
      client.ask({ t: "hello", v: VERSION, release, ...more }),
    /** One about the board in view. */
    act: (t, more = {}) =>
      client.ask({ t, game: client.state.game, n: client.state.n, ...more }),
    /** The next board that isn't the answer to anything still waiting. */
    nextBoard: () => new Promise((done) => boards.push(done)),
    end: () => worker.terminate(),
  };

  function take(message) {
    const wrong = wrongInReply(message);
    if (wrong !== null) client.problems.push(`heard: ${wrong}`);
    if (message.t === "state") {
      client.state = message;
      client.looked = {};
      client.groups = [
        ...client.groups.filter(({ answer }) => answer <= message.base),
        ...message.groups,
      ];
      if (!waiting.has(message.re))
        for (const done of boards.splice(0)) done(message);
    } else if (message.t === "looked" && message.n === client.state?.n)
      Object.assign(client.looked, message.moves);
    heard(message);
    waiting.get(message.re)?.(message);
    waiting.delete(message.re);
  }
  worker.addEventListener("message", ({ data }) => take(data));
  worker.addEventListener("error", (event) => {
    client.problems.push(`the worker: ${event.message}`);
    // It answers nothing any more.
    const words = "The worker stopped.";
    for (const done of waiting.values())
      done({ t: "error", game: null, why: "engine", words });
    waiting.clear();
  });
  return client;
}
