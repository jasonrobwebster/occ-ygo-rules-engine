import assert from "node:assert/strict";
import { test } from "node:test";
import { createLoader } from "./loader.mjs";

const bytes = Uint8Array.of(1, 2);

function setUp() {
  const wanted = [];
  const asked = [];
  const loader = createLoader({
    address: "https://example.com/engine/worker.js",
    want: (name) => wanted.push(name),
    get: async (url) => {
      asked.push(`${url}`);
      return new Response(bytes, { status: asked.length === 1 ? 200 : 404 });
    },
  });
  return { wanted, asked, loader };
}

test("the app hands over what it is asked for, and nothing is fetched", async () => {
  const { wanted, asked, loader } = setUp();
  loader.fromApp(true);
  loader.take({ name: "cards/a.json", bytes: bytes.buffer });
  const two = [loader.load("cards/a.json"), loader.load("cards/a.json")];
  const gone = loader.load("cards/b.json");
  assert.deepEqual(wanted, ["cards/a.json", "cards/b.json"]);
  loader.take({ name: "cards/b.json", bytes: null });
  loader.take({ name: "cards/a.json", bytes: bytes.buffer });
  assert.deepEqual(await Promise.all(two), [bytes, bytes]);
  assert.equal(await gone, null);
  // A file that was gone may be asked for again.
  void loader.load("cards/b.json");
  assert.equal(wanted.length, 3);
  assert.deepEqual(asked, []);
});

test("started from an address, it fetches for itself from beside it", async () => {
  const { wanted, asked, loader } = setUp();
  assert.deepEqual(await loader.load("cards/a.json"), bytes);
  assert.equal(await loader.load("cards/b.json"), null);
  assert.deepEqual(asked, [
    "https://example.com/engine/cards/a.json",
    "https://example.com/engine/cards/b.json",
  ]);
  assert.deepEqual(wanted, []);
});
