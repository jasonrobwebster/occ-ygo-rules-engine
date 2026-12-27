// The committed files that are made: the worker and the engine in release/, and the few cards in test/served/.
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { readPins } from "./fetch.mjs";
import { hashOf, RELEASE, sources } from "./made-from.mjs";

const SERVED = fileURLToPath(new URL("../test/served/", import.meta.url));
const readJson = (...parts) =>
  JSON.parse(readFileSync(path.join(...parts), "utf8"));
/** The files whose name doesn't hold the hash of their bytes. */
const misnamed = (folder, names) =>
  names.filter(
    (name) => !name.includes(hashOf(readFileSync(path.join(folder, name)))),
  );

test("the committed worker and engine are made from the sources beside them", () => {
  const { worker, engine, from } = readJson(RELEASE, "made-from.json");
  assert.deepEqual(
    sources(),
    from,
    "A source changed. Run `npm run fetch`, then `npm run release`, and commit release/.",
  );
  assert.deepEqual(
    readdirSync(RELEASE).sort(),
    [engine, "made-from.json", worker].sort(),
  );
  assert.deepEqual(misnamed(RELEASE, [worker, engine]), []);
  const pin = readPins().entries.find(({ kind }) => kind === "package");
  assert.equal(engine, `engine.${pin.wasm256}.wasm`);
});

test("the small release for tests is whole, and of the pinned scripts", () => {
  const { release } = readJson(SERVED, "release.json");
  const { shared, index, pins } = readJson(SERVED, `release.${release}.json`);
  const cards = [...new Set(index)].flatMap((part) =>
    Object.values(readJson(SERVED, `index/${part}.json`)),
  );
  const names = [
    ...[`release.${release}.json`, `shared.${shared}.json`],
    ...index.map((part) => `index/${part}.json`),
    ...cards.map((card) => `cards/${card}.json`),
  ];
  assert.deepEqual(misnamed(SERVED, names), []);
  const known = readPins().entries.map(({ version }) => version);
  assert.deepEqual(
    pins.filter(({ version }) => !known.includes(version)),
    [],
    "The pins changed. Run `npm run served`, and commit test/served/.",
  );
  assert.ok(cards.length > 0);
  assert.ok(existsSync(path.join(SERVED, "facts.json")));
});
