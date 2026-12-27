// What is committed ready to use: the worker and the engine in release/, and the few cards in test/served/.
//   npm run test:engine    after `npm run fetch` and `npm run build`
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { openInNode } from "../samples/host.mjs";

const ROOT = new URL("../../", import.meta.url);
const readJson = (name) =>
  JSON.parse(readFileSync(new URL(name, ROOT), "utf8"));

test("a build now makes the committed worker, byte for byte", () => {
  const { worker } = readJson("release/made-from.json");
  assert.equal(readJson("dist/out/release.json").worker, worker);
});

test("a turn is played with the committed cards", async () => {
  const app = await openInNode({
    data: fileURLToPath(new URL("test/served/", ROOT)),
  });
  const codes = readJson("test/served/facts.json").cards.map(
    ({ numbers }) => numbers[0],
  );
  const { cant } = await app.ask({ t: "check", codes });
  assert.deepEqual(cant, []);
  const list = (zone, seat, count) =>
    Array.from({ length: count }, (_, at) => ({
      id: `${seat}-${zone}-${at}`,
      code: codes[at % codes.length],
    }));
  const setup = {
    ...{ seed: "7".repeat(64), sees: [0, 1] },
    seats: [0, 1].map((seat) => ({
      ...{ hand: list("hand", seat, 5), deck: list("deck", seat, 35) },
      extra: [],
    })),
  };
  let state = await app.ask({ t: "open", game: "a", setup });
  const answer = async (id) =>
    (state = await app.ask({
      ...{ t: "answer", game: "a", n: state.n, ids: [id] },
    }));
  await answer(
    state.question.moves.find((one) => one.do === "normal-summon").id,
  );
  if (state.question.kind === "zones")
    await answer(state.question.choices[0].id);
  assert.equal(state.question.kind, "open");
  assert.equal(
    state.board.cards.filter(({ place }) => place.zone === "mz").length,
    1,
  );
  await answer("end");
  assert.equal(state.board.turn, 2);
  app.close();
});
