// The host in Node, with the real engine and the built files, spoken to as the keeper speaks to it.
import { readdirSync, readFileSync } from "node:fs";
import { startCore } from "../../src/engine/core.mjs";
import { createHost } from "../../src/host/index.mjs";
import { VERSION } from "../../src/messages/index.mjs";

const OUT = new URL("../../dist/out/", import.meta.url);

/** Gives `{ ask, close }`, `ask` resolving with the message that answers it. */
export async function openInNode() {
  const { release } = JSON.parse(readFileSync(new URL("release.json", OUT)));
  const engine = readdirSync(OUT)
    .find((name) => name.startsWith("engine."))
    .split(".")[1];
  const waiting = new Map();
  let count = 0;
  const host = createHost({
    startCore: async (files) => startCore(await files.engine()),
    load: async (name) => readFileSync(new URL(name, OUT)),
    engine,
    send({ say }) {
      waiting.get(say?.re)?.(say);
      waiting.delete(say?.re);
    },
  });
  const ask = (message) => {
    count += 1;
    const id = count;
    return new Promise((done) => {
      waiting.set(id, done);
      void host.take({ ...message, id });
    });
  };
  await ask({ t: "hello", v: VERSION, release });
  return { ask, close: () => host.close() };
}
