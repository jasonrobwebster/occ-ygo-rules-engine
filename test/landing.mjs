// What `positions` should have said of a question for one zone, worked out from what then happened in the game itself.
import { isSameZone } from "../src/host/places.mjs";
import { zoneToTry } from "../src/host/questions.mjs";

/** Whether the program says what comes to the zone that is asked for. */
export const isTold = ({ question }) => zoneToTry(question) !== null;

/** The three keys as `positions` has them, of a message or of what `landed` gives. */
export const toldIn = ({ code, positions, lies }) => ({
  code,
  positions,
  lies,
});

/**
 * `before` is the state that asked for the zone, `id` the choice that was given, and `after` the state it led to. `move` is
 * the card's own, when it was the first to move and went there.
 */
export function landed(before, id, after) {
  const nobody = { code: null, positions: [], lies: null, move: null };
  const { place } = before.question.choices.find((one) => one.id === id);
  const move = after.groups
    .flatMap(({ events }) => events)
    .find(({ t }) => t === "move");
  if (move !== undefined) {
    if (move.to === null || !isSameZone(move.to, place)) return nobody;
    const { up, pose } = move;
    const card = [before, after]
      .flatMap(({ board }) => board.cards)
      .find((one) => one.id === move.id);
    return { code: card.code, positions: [], lies: { up, pose }, move };
  }
  const { as, code, kind, seat, choices } = after.question;
  if (as === "position" && seat === before.question.seat)
    return { ...nobody, code, positions: choices.map(({ value }) => value) };
  return ["open", "over"].includes(kind)
    ? nobody
    : { ...nobody, positions: null };
}
