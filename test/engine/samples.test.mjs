// Four turns that were played and looked over by hand in an earlier page on the same engine and scripts, played again
// from the same deals: after each answer the board must be the one written down then, by card number.
//   npm run test:engine    after `npm run build`
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { openInNode } from "../samples/host.mjs";

const FOLDER = new URL("../samples/", import.meta.url);
const NAMES = ["tribute-summon", "search", "link-summon", "hand-trap"];

const handled = (seats) =>
  seats.map((seat, at) =>
    Object.fromEntries(
      Object.entries(seat).map(([zone, codes]) => [
        zone,
        codes.map((code, order) => ({ id: `${at}-${zone}-${order}`, code })),
      ]),
    ),
  );

/** Our board in the form the samples have. Cards in a Deck or an Extra Deck are only counted there. */
function told({ turn, seat, phase, lp, cards, chain }) {
  const codeOf = new Map(cards.map(({ id, code }) => [id, code]));
  const count = (zone) =>
    [0, 1].map(
      (one) =>
        cards.filter(({ place }) => place.zone === zone && place.seat === one)
          .length,
    );
  const line = ({ code, place, up, pose, atk, def }) =>
    [
      code,
      place.zone,
      `${place.seat}:${place.slot}:${place.order}`,
      ...(place.zone === "hand" ? [] : [up ? "up" : "down"]),
      ...(pose === null ? [] : [pose]),
      ...(atk === null ? [] : [def === null ? `${atk}` : `${atk}/${def}`]),
    ].join(" ");
  return {
    ...{ turn, seat, phase, lp, deck: count("deck"), extra: count("extra") },
    chain: chain.map(({ id }) => codeOf.get(id)),
    cards: cards
      .filter(({ place }) => !["deck", "extra"].includes(place.zone))
      .map(line)
      .sort(),
  };
}

const samePlace = (a, b) =>
  a.zone === b.zone && a.seat === b.seat && a.slot === b.slot;

/** The ids of what a sample's answer says, among what is asked now. */
function idsFor(answer, question, board) {
  const codeOf = (id) => board.cards.find((card) => card.id === id)?.code;
  const all = question.moves ?? question.choices ?? [];
  if (answer.pass) return ["pass"];
  if (answer.phase) return [answer.phase];
  if ("value" in answer)
    return [all.find(({ value }) => value === answer.value)?.id];
  if (answer.places)
    return answer.places.map(
      (place) => all.find((one) => samePlace(one.place, place))?.id,
    );
  if (answer.cards) {
    const ids = [];
    for (const { code, ...place } of answer.cards)
      ids.push(
        all.find(
          (one) =>
            one.code === code &&
            samePlace(one.place, place) &&
            !ids.includes(one.id),
        )?.id,
      );
    return ids;
  }
  return [
    all.find(
      (move) =>
        codeOf(move.card) === answer.code &&
        (answer.do === undefined || move.do === answer.do),
    )?.id,
  ];
}

test("every sample is played", () => {
  const there = readdirSync(FOLDER).filter((name) => name.endsWith(".json"));
  assert.deepEqual(there.sort(), NAMES.map((name) => `${name}.json`).sort());
});

for (const name of NAMES) {
  const sample = JSON.parse(readFileSync(new URL(`${name}.json`, FOLDER)));
  test(sample.what, async () => {
    const app = await openInNode();
    const setup = {
      ...{ seed: sample.seed, sees: [0, 1], seats: handled(sample.seats) },
    };
    let state = await app.ask({ t: "open", game: name, setup });
    const act = async (t, more) =>
      (state = await app.ask({ t, game: name, n: state.n, ...more }));
    await act("respond", { on: sample.responds });
    assert.deepEqual(told(state.board), sample.opening);
    for (const [at, step] of sample.steps.entries()) {
      const { question, board } = state;
      const words = `answer ${at + 1}, ${JSON.stringify(step.answer)}`;
      assert.deepEqual(
        [question.kind, question.seat],
        [step.kind, step.seat],
        words,
      );
      const ids = idsFor(step.answer, question, board);
      assert.ok(
        !ids.includes(undefined),
        `${words} isn't offered: ${JSON.stringify(question)}`,
      );
      await act("answer", { ids });
      assert.equal(state.t, "state", `${words}: ${state.words}`);
      assert.deepEqual(told(state.board), step.board, words);
    }
    app.close();
  });
}
