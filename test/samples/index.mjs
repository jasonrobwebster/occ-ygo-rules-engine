// The turns written down here, and how what they say becomes messages.
import { readFileSync } from "node:fs";

export const readSample = (name) =>
  JSON.parse(readFileSync(new URL(`./${name}.json`, import.meta.url), "utf8"));

/** A sample's set-up, as `open` has it. */
export const setupOf = ({ seed, seats }) => ({
  ...{ seed, sees: [0, 1] },
  seats: seats.map((seat, at) =>
    Object.fromEntries(
      Object.entries(seat).map(([zone, codes]) => [
        zone,
        codes.map((code, order) => ({ id: `${at}-${zone}-${order}`, code })),
      ]),
    ),
  ),
});

const samePlace = (a, b) =>
  a.zone === b.zone && a.seat === b.seat && a.slot === b.slot;

/** The ids of what a sample's answer says, among what is asked now. One that isn't offered is undefined. */
export function idsFor(answer, question, board) {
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
