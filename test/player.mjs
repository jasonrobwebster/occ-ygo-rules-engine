// A player that picks at random but not blindly, so that the rarer moves come up. The same luck gives the same picks.

/** How much rather one move is made than another. Ending the turn is what is left when nothing else tempts. */
const TEMPTS = {
  "pendulum-summon": 40,
  "link-summon": 3,
  activate: 8,
  "activate-effect": 6,
  "normal-summon": 6,
  "tribute-summon": 6,
  "special-summon": 5,
  attack: 4,
  "change-position": 0.3,
  set: 0.6,
};
const PHASE = { battle: 1.5, main2: 1, end: 1 };
/** How often it may be refused in a row before something is wrong. */
export const MOST_REFUSED = 300;

function weighed(luck, list, weightOf) {
  const weights = list.map(weightOf);
  const all = weights.reduce((sum, one) => sum + one, 0);
  let left = (luck.below(1_000_000) / 1_000_000) * all;
  const at = weights.findIndex((one) => (left -= one) < 0);
  return list[at < 0 ? list.length - 1 : at];
}

/** One answer the question's own words allow. The program may still refuse it, as with a total. */
export function pick(question, luck, codes) {
  const some = (list, size) =>
    luck
      .shuffled(list)
      .slice(0, size)
      .map(({ id }) => id);
  switch (question.kind) {
    case "open": {
      const all = [
        ...question.moves.map((move) => [move.id, TEMPTS[move.do] ?? 4]),
        ...question.phases.map(({ id }) => [id, PHASE[id]]),
      ];
      return { ids: [weighed(luck, all, ([, weight]) => weight)[0]] };
    }
    case "respond": {
      const moves = question.moves.map(({ id }) => id);
      // Yes three times in four, so that games have chains in them.
      return question.pass && (moves.length === 0 || luck.below(4) === 0)
        ? { ids: ["pass"] }
        : { ids: [luck.one(moves)] };
    }
    case "options":
      if (question.as === "yes-no" && luck.below(4) > 0)
        return { ids: [question.choices.find(({ value }) => value).id] };
      return { ids: some(question.choices, question.count) };
    case "zones":
      return { ids: some(question.choices, question.count) };
    case "amounts":
      return {
        ids: some(
          question.choices.flatMap((choice) => Array(choice.max).fill(choice)),
          question.need,
        ),
      };
    case "name":
      return { code: luck.one(codes) };
    case "cards": {
      if (question.done && luck.below(4) === 0) return { ids: [] };
      const most = Math.min(question.max, question.choices.length);
      // As many as may be, more often than not: a Pendulum Summon of two needs it.
      const size =
        luck.below(3) > 0
          ? most
          : question.min + luck.below(most - question.min + 1);
      return { ids: some(question.choices, size) };
    }
    default:
      throw new Error(`Nothing here answers "${question.kind}"`);
  }
}
