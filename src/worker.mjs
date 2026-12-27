// The program's one file. The app starts it, and it is then the keeper. The keeper starts the same file again inside
// itself under the name "host", and that one has the engine.
import { startCore } from "./engine/core.mjs";
import { createHost } from "./host/index.mjs";
import { createKeeper } from "./keeper/keeper.mjs";
import { createDoor, wrongInReply } from "./messages/index.mjs";

const HOST = "host";
const here = self.location.href;
const program = new URL(here).pathname.split("/").at(-1);

/** A file beside this one, as bytes, or null when there is none. */
async function load(name) {
  const response = await fetch(new URL(name, here));
  if (!response.ok) return null;
  return new Uint8Array(await response.arrayBuffer());
}

if (self.name === HOST) {
  const send = (message) => self.postMessage(message);
  let host = null;
  self.addEventListener("message", ({ data: { avoid, ask } }) => {
    if (ask !== undefined) return void host.take(ask);
    host = createHost({
      startCore: async (files) => startCore(await files.engine()),
      // The build writes the hash of the engine's file in here.
      engine: __ENGINE_HASH__,
      ...{ load, send, avoid, program },
    });
  });
  send({ ready: true });
} else {
  const door = createDoor();
  const keeper = createKeeper({
    start(on) {
      const worker = new Worker(here, { name: HOST });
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
