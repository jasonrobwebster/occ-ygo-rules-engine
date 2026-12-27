// The program's one file. The app starts it, and it is then the keeper. The keeper starts the same file again inside
// itself under a name that begins with "host:", and that one has the engine.
import { startCore } from "./engine/core.mjs";
import { createHost } from "./host/index.mjs";
import { createLoader } from "./host/loader.mjs";
import { createKeeper } from "./keeper/keeper.mjs";
import { createDoor, wrongInReply } from "./messages/index.mjs";

const HOST = "host:";
const here = self.location.href;
const isHost = self.name.startsWith(HOST);
/**
 * This file's own name, which a kept game holds. An app that starts it from a `blob:` address gives it as the worker's
 * name, since that address says nothing.
 */
const program = isHost
  ? self.name.slice(HOST.length)
  : /^worker\.[0-9a-f]{64}\.js$/.test(self.name)
    ? self.name
    : new URL(here).pathname.split("/").at(-1);

if (isHost) {
  const send = (message) => self.postMessage(message);
  const loader = createLoader({
    address: here,
    want: (name) => send({ want: name }),
  });
  let host = null;
  self.addEventListener("message", ({ data: { avoid, ask, file } }) => {
    if (file !== undefined) return loader.take(file);
    if (ask !== undefined) {
      // The first of all the asks, so it is known before a file is needed.
      if (ask.t === "hello") loader.fromApp(ask.files === "app");
      return void host.take(ask);
    }
    host = createHost({
      startCore: async (files) => startCore(await files.engine()),
      // The build writes the hash of the engine's file in here.
      engine: __ENGINE_HASH__,
      ...{ load: loader.load, send, avoid, program },
    });
  });
  send({ ready: true });
} else {
  const door = createDoor();
  const keeper = createKeeper({
    start(on) {
      const worker = new Worker(here, { name: `${HOST}${program}` });
      worker.addEventListener("message", ({ data }) => on.message(data));
      worker.addEventListener("error", (event) => {
        // Its words may quote a script, so they go no further.
        event.preventDefault();
        on.gone();
      });
      return {
        post: (message) => worker.postMessage(message),
        end: () => worker.terminate(),
      };
    },
    send: (message) => self.postMessage(message),
    refuse: (message) => door.take(message),
    wrongWith: wrongInReply,
  });
  self.addEventListener("message", ({ data }) => keeper.take(data));
}
