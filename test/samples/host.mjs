// The host in Node, with the real engine and the built files, spoken to as the keeper speaks to it.
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { startCore } from "../../src/engine/core.mjs";
import { createHost } from "../../src/host/index.mjs";
import { VERSION } from "../../src/messages/index.mjs";

const OUT = fileURLToPath(new URL("../../dist/out/", import.meta.url));
const WASM = new URL(
  "../../dist/fetched/ocgcore-wasm/lib/ocgcore.sync.wasm",
  import.meta.url,
);

/**
 * Gives `{ ask, take, close }`: `ask` resolves with the message that answers it, and gives it an id when it has none.
 * `take` resolves once all that a message led to is said. `data` is the folder of the card files, and `heard` is told of every
 * message.
 */
export async function openInNode({ data = OUT, heard = () => {} } = {}) {
  const read = (name) => {
    try {
      return readFileSync(path.join(data, name));
    } catch {
      return null;
    }
  };
  const newest = JSON.parse(read("release.json"));
  const worker = readdirSync(OUT).find((name) => name.startsWith("worker."));
  const waiting = new Map();
  let count = 0;
  const host = createHost({
    startCore: async () => startCore(readFileSync(WASM)),
    load: async (name) => read(name),
    program: newest.worker ?? worker,
    send({ say }) {
      if (say === undefined) return;
      heard(say);
      waiting.get(say.re)?.(say);
      waiting.delete(say.re);
    },
  });
  const ask = (message) => {
    const id = message.id ?? (count += 1);
    return new Promise((done) => {
      waiting.set(id, done);
      void host.take({ ...message, id });
    });
  };
  await ask({ t: "hello", v: VERSION, release: newest.release });
  return { ask, take: host.take, close: () => host.close() };
}
