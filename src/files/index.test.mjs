import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { createFiles, FileGone } from "./index.mjs";

const hashOf = (text) => createHash("sha256").update(text).digest("hex");

/** A made-up release of one card, number 300, with an alternate art 301. */
function madeUp() {
  const disk = new Map();
  const asked = [];
  const put = (value, nameOf) => {
    const text = JSON.stringify(value);
    disk.set(nameOf(hashOf(text)), Buffer.from(text));
    return hashOf(text);
  };
  const card = put(
    {
      code: 300,
      facts: { race: "33554432" },
      script: null,
      tokens: [{ code: 310, name: "Sheep Token", facts: { race: "1" } }],
      cant: null,
    },
    (hash) => `cards/${hash}.json`,
  );
  const index = Array(256).fill(null);
  for (const code of [300, 301])
    index[code % 256] = put({ [code]: card }, (hash) => `index/${hash}.json`);
  const release = put({ index }, (hash) => `release.${hash}.json`);
  const files = createFiles(async (name) => {
    asked.push(name);
    return disk.get(name) ?? null;
  });
  return { files, disk, asked, card, release };
}

test("a card is found by any of its numbers, and read once", async () => {
  const { files, asked, card, release } = madeUp();
  await files.release(release);
  const [one, other] = [await files.card(300), await files.card(301)];
  assert.equal(one.hash, card);
  assert.equal(other.hash, card);
  assert.deepEqual(one.card.facts, { code: 300, race: 33554432n });
  assert.deepEqual(one.card.tokens, [
    { name: "Sheep Token", facts: { code: 310, race: 1n } },
  ]);
  assert.equal(await files.card(302), null);
  assert.equal(asked.filter((name) => name === `cards/${card}.json`).length, 1);
});

test("a file that is gone or changed isn't used, and is asked for again", async () => {
  const { files, disk, card, release } = madeUp();
  const name = `cards/${card}.json`;
  const right = disk.get(name);
  await files.release(release);
  for (const wrong of [null, Buffer.from("{}")]) {
    disk.set(name, wrong);
    await assert.rejects(files.card(301), (error) => {
      assert.ok(error instanceof FileGone);
      assert.deepEqual(error.codes, [301]);
      return true;
    });
  }
  disk.set(name, right);
  assert.equal((await files.card(301)).hash, card);
});

test("only a hash ever becomes part of an address", async () => {
  const { files, asked } = madeUp();
  for (const hash of ["../../secret", "", "A".repeat(64), null, 5])
    for (const read of [files.release, files.cardByHash, files.shared])
      await assert.rejects(read(hash), FileGone);
  await assert.rejects(files.engine(), FileGone);
  assert.deepEqual(asked, []);
});
