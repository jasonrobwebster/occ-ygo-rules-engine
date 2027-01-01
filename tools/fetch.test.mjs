import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { gzipSync } from "node:zlib";
import { fetchAll, hashOfFiles, readPins } from "./fetch.mjs";

const root = mkdtempSync(path.join(os.tmpdir(), "rules-engine-fetch-"));
after(() => rmSync(root, { recursive: true, force: true }));
let made = 0;
const newFolder = () => path.join(root, `${(made += 1)}`);

const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");

/** A made-up archive: every file sits under one folder, as npm's and GitHub's do. */
function archive(files) {
  const blocks = Object.entries(files).flatMap(([name, body]) => {
    const head = Buffer.alloc(512);
    head.write(`package/${name}`, 0);
    head.write(body.length.toString(8).padStart(11, "0"), 124);
    head.write("0", 156);
    const padded = Buffer.alloc(Math.ceil(body.length / 512) * 512);
    padded.write(body);
    return [head, padded];
  });
  return gzipSync(Buffer.concat([...blocks, Buffer.alloc(1024)]));
}

const bytes = archive({ "lib/engine.wasm": "made up", "README.md": "hello" });
const entry = {
  kind: "package",
  name: "engine",
  archive: "https://registry.npmjs.org/engine.tgz",
  sha256: sha256(bytes),
};
const from = (body) => async () => body;

test("what the pins say is kept once its hash is right, and asked for once", async () => {
  const folder = newFolder();
  const said = [];
  const run = (get) =>
    fetchAll({ entries: [entry], folder, get, say: (one) => said.push(one) });
  await run(from(bytes));
  assert.equal(
    readFileSync(path.join(folder, "engine/lib/engine.wasm"), "utf8"),
    "made up",
  );
  assert.equal(said.length, 1);
  await run(() => assert.fail("it is there already"));
});

test("a download with another hash is named, and nothing of it is kept", async () => {
  const folder = newFolder();
  const other = archive({ "lib/engine.wasm": "another one" });
  await assert.rejects(
    fetchAll({ entries: [entry], folder, get: from(other) }),
    /^Error: engine: .*hash/,
  );
  assert.deepEqual(existsSync(folder) ? readdirSync(folder) : [], []);
});

test("an entry with no hash, or from elsewhere, isn't fetched", async () => {
  const folder = newFolder();
  const { sha256: _, ...unpinned } = entry;
  await assert.rejects(
    fetchAll({ entries: [unpinned], folder, get: from(bytes) }),
    /engine: .*no hash/,
  );
  await assert.rejects(
    fetchAll({
      entries: [{ ...entry, archive: "https://example.invalid/engine.tgz" }],
      folder,
    }),
    /isn't one of the pinned sources/,
  );
});

test("scripts are checked by the files that are kept, and a source comes only when asked for", async () => {
  const folder = newFolder();
  const kept = { "utility.lua": "-- shared", "official/c1.lua": "-- one" };
  const files256 = hashOfFiles(
    new Map(Object.entries(kept).map(([k, v]) => [k, Buffer.from(v)])),
  );
  const scripts = { ...entry, kind: "scripts", name: "scripts", files256 };
  const source = { ...entry, kind: "source", name: "sources/x", files256 };
  // An entry with a list of files keeps those alone.
  const old = { "old/c2.lua": "-- two" };
  const listed = {
    ...{ ...scripts, name: "scripts-old", files: Object.keys(old) },
    files256: hashOfFiles(new Map([["old/c2.lua", Buffer.from("-- two")]])),
  };
  let downloads = 0;
  const run = (entries, body, sources) =>
    fetchAll({
      ...{ entries, folder, sources },
      get: async () => {
        downloads += 1;
        return body;
      },
    });
  const there = (name) =>
    readdirSync(path.join(folder, name), { recursive: true })
      .filter((one) => one.endsWith(".lua") || one.endsWith(".md"))
      .sort();

  const whole = { ...kept, ...old, "old/c3.lua": "-- 3", "README.md": "no" };
  await run([scripts, listed, source], archive(whole), false);
  assert.deepEqual(there("scripts"), ["official/c1.lua", "utility.lua"]);
  assert.deepEqual(there("scripts-old"), ["old/c2.lua"]);
  assert.equal(downloads, 1);
  assert.equal(existsSync(path.join(folder, "sources")), false);
  await run([scripts, listed, source], archive(kept), true);
  assert.equal(existsSync(path.join(folder, "sources/x/utility.lua")), true);

  await assert.rejects(
    run([{ ...listed, name: "changed" }], archive({ "old/c2.lua": "-- 2" })),
    /changed: .*hash/,
  );
});

test("every entry of scripts is of one version, from one archive", () => {
  const entries = readPins().entries.filter(({ kind }) => kind === "scripts");
  const [first] = entries;
  for (const { name, version, archive: address } of entries)
    assert.deepEqual([version, address], [first.version, first.archive], name);
});

test("a file that would land outside its folder stops the whole archive", async () => {
  const folder = newFolder();
  const bad = archive({ "../../out.txt": "no" });
  await assert.rejects(
    fetchAll({
      entries: [{ ...entry, sha256: sha256(bad) }],
      folder,
      get: from(bad),
    }),
    /outside its folder/,
  );
  assert.equal(existsSync(path.join(folder, "engine")), false);
});
