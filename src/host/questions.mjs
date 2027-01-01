// The engine's question in the messages' words, and an answer in those words back in the engine's. Every choice offered
// comes from the engine's own message, and nothing else is ever offered.
import { allows } from "../engine/allows.mjs";
import {
  ATTRIBUTE,
  BATTLE,
  IDLE,
  LOCATION as L,
  MESSAGE as M,
  POSITION,
  RACE,
  RESPONSE as R,
  RPS,
  TYPE as T,
} from "../engine/numbers.mjs";
import { SCALE_WORDS, effectOf } from "../events/numbers.mjs";
import { freeZones, placeOf } from "./places.mjs";

/** What a chain question says in place of a count when it is about triggers. */
const TRIGGERS = 0x7f;
/** The engine's words for a single trigger: "Activate the Trigger Effect?", and none at the start of some phases. */
const TRIGGER_WORDS = [221n, 0n];

/**
 * What the engine says it is picking for, as far as the messages have a word for it. The numbers are the scripts' own
 * HINTMSG constants. 514, "a face-up card", has none, since it doesn't say what for.
 */
const WHY = {
  500: "tribute",
  531: "tribute",
  501: "discard",
  502: "destroy",
  503: "banish",
  504: "to-gy",
  505: "return-to-hand",
  506: "add",
  507: "return-to-deck",
  509: "special-summon",
  510: "set",
  511: "material",
  512: "material",
  513: "material",
  533: "material",
  518: "equip",
  516: "target",
  549: "target",
  551: "target",
  569: "zone",
  570: "zone",
  571: "zone",
};

/**
 * What a yes does, for two of the engine's own words. 94 is asked while a card is activated: whether to use one of its
 * effects now, too. 96 is asked when a card would be destroyed: whether to do something else in its place.
 */
const YES = { 94: "activate-now", 96: "replace-destruction" };

const POSITIONS = {
  [POSITION.FACEUP_ATTACK]: "atk",
  [POSITION.FACEDOWN_ATTACK]: "atk-down",
  [POSITION.FACEUP_DEFENSE]: "def",
  [POSITION.FACEDOWN_DEFENSE]: "def-down",
};

const TWO_WORDS = {
  WINGEDBEAST: "winged-beast",
  BEASTWARRIOR: "beast-warrior",
  SEASERPENT: "sea-serpent",
  DIVINE: "divine-beast",
  CREATORGOD: "creator-god",
};
const RACES = Object.entries(RACE).map(([name, bit]) => [
  bit,
  TWO_WORDS[name] ?? name.toLowerCase(),
]);
const ATTRIBUTES = Object.entries(ATTRIBUTE).map(([name, bit]) => [
  bit,
  name.toLowerCase(),
]);

const YES_NO = [
  ["yes", true],
  ["no", false],
];

function extraSummon(type) {
  if (type & T.LINK) return "link-summon";
  if (type & T.XYZ) return "xyz-summon";
  if (type & T.SYNCHRO) return "synchro-summon";
  return "special-summon";
}

// ------------------------------------------------------------- answers

/** The index in a list of the one id given, or -1. */
const single = (choices, ids) =>
  ids.length === 1 ? choices.findIndex(({ id }) => id === ids[0]) : -1;
/** The indexes of different ids, or null when one isn't there or comes twice. */
function several(choices, ids) {
  const found = ids.map((id) => choices.findIndex((one) => one.id === id));
  return found.includes(-1) || new Set(found).size < found.length
    ? null
    : found;
}

/**
 * An order, as one byte for each card. The package's own SORT_CARD puts a count before them, which the engine takes for
 * the first card's place and refuses, so they go in pairs through the one answer that is a plain run of numbers.
 */
const bytes = (list) => ({
  type: R.SELECT_COUNTER,
  counters: Array.from(
    { length: Math.ceil(list.length / 2) },
    (_, index) => list[index * 2] | ((list[index * 2 + 1] ?? 0) << 8),
  ),
});

/** The two numbers one card may count as: a Level now, and another it can be used as. */
function amountsOf(amount) {
  const second = (amount >>> 16) & 0xffff;
  if (second & 0x8000) return [amount & 0x7fffffff];
  const first = amount & 0xffff;
  return second === 0 ? [first] : [first, second];
}

/** Whether these cards make the total: exactly, or at least with no card to spare. */
function makes(lists, need, exact) {
  if (exact) {
    let sums = new Set([0]);
    for (const list of lists)
      sums = new Set([...sums].flatMap((sum) => list.map((n) => sum + n)));
    return sums.has(need);
  }
  const least = lists.map((list) => Math.min(...list));
  const most = lists.reduce((sum, list) => sum + Math.max(...list), 0);
  const sum = least.reduce((total, n) => total + n, 0);
  return most >= need && sum - Math.min(...least) < need;
}

// ------------------------------------------------------------- questions

/**
 * One question. `about` says what the message can't:
 * - `find(where)`: `{ id, code, place }` for the engine's place, `where.overlay_sequence` included, or null;
 * - `passcodeOf(number)`: the app's number for a card, from the engine's;
 * - `facts(code)`: `{ data }`, what the engine was given of a card, by the app's number, or null;
 * - `factsOf(number)`: the same by the engine's number;
 * - `now(where)`: the card there as the engine gives it now, `{ level, position }`;
 * - `hint`: the last "what are you picking for" number, or null;
 * - `links`: how many links the open chain has;
 * - `acting`: the card whose move this is, `{ id, code }`, or null;
 * - `of`: the effect of that card that the question is inside, in the messages' form, or null;
 * - `yesOf(effect)`: what a yes does when the question has these words of a card's own, as a word of the list, or null;
 * - `isTopOrBottom(first, second)`: whether two choices in a card's own words are the top and the bottom of a Deck.
 *
 * Returns
 * - `question`, as it is sent;
 * - `read(answer)`: the engine's answer to `{ ids }` or `{ code }`, or null when it isn't one of the choices;
 * - `alone`: the ids the program answers with by itself, or null when a person must;
 * - `decline`: the ids that say no, or null when that isn't allowed;
 * - `offer`: whether it only offers a card's own effect.
 */
export function questionOf(prompt, about) {
  const { find, passcodeOf, facts, factsOf, now } = about;
  const { yesOf, isTopOrBottom } = about;
  const { links, acting, of = null } = about;
  const seat = prompt.player;
  const typeOf = (number) => factsOf(number)?.data.type ?? 0;
  const wordsOf = (description) => effectOf(description, passcodeOf);

  const make = (kind, body, read, more = {}) => ({
    question: { kind, seat, card: acting?.id ?? null, why: null, ...body },
    read: ({ ids }) => (ids === undefined ? null : read(ids)),
    alone: null,
    decline: null,
    offer: false,
    ...more,
  });

  /** A card that can be picked. One that isn't on the board is still offered, by its place. */
  const pick = (where, id) => {
    const found = find(where);
    return {
      id,
      card: found?.id ?? null,
      code: found?.code ?? passcodeOf(where.code),
      place:
        found?.place ??
        placeOf(where.controller, where.location, where.sequence),
    };
  };

  // ----------------------------------------------------------- moves

  const moves = (list, prefix, doing) =>
    list.map((where, index) => ({
      id: `${prefix}:${index}`,
      do: doing(where),
      card: find(where)?.id ?? null,
      effect: wordsOf(where.description),
    }));
  const isUp = (where) => (now(where).position & POSITION.FACEUP) !== 0;
  const activate = (where) => {
    if (where.description === SCALE_WORDS) return "activate";
    const fromHand = where.location === L.HAND;
    const set = where.location === L.SZONE && !isUp(where);
    return !(typeOf(where.code) & T.MONSTER) && (fromHand || set)
      ? "activate"
      : "activate-effect";
  };
  const special = (where) => {
    if (where.location === L.EXTRA) return extraSummon(typeOf(where.code));
    return where.location === L.SZONE && typeOf(where.code) & T.PENDULUM
      ? "pendulum-summon"
      : "special-summon";
  };

  /** The open board. `lists` pairs moves with the engine's action numbers, `buttons` the phases. */
  const open = (type, lists, buttons) => {
    const phases = buttons.filter(({ can }) => can);
    return make(
      "open",
      {
        card: null,
        moves: lists.flatMap(([, list]) => list),
        phases: phases.map(({ id }) => ({ id })),
      },
      (ids) => {
        for (const [action, list] of lists) {
          const index = single(list, ids);
          if (index >= 0) return { type, action, index };
        }
        const button = phases[single(phases, ids)];
        return button === undefined
          ? null
          : { type, action: button.action, index: null };
      },
    );
  };

  // ----------------------------------------------------------- picks

  const cards = (list, { min, max, done = min < max, ...rest }, read) => {
    const choices = list.map((where, index) => pick(where, `card:${index}`));
    return make(
      "cards",
      {
        why: rest.why ?? WHY[about.hint] ?? null,
        of,
        choices,
        more: false,
        min,
        max,
        ordered: rest.ordered ?? false,
        done,
        total: rest.total?.(choices) ?? null,
      },
      (ids) => {
        const found = several(choices, ids);
        return found === null || found.length < min || found.length > max
          ? null
          : read(found);
      },
      { alone: rest.alone ?? null, decline: min === 0 ? [] : null },
    );
  };

  /** What a yes does to a question with these words, or null. */
  const whyYes = (effect) => {
    if (effect === null) return null;
    return effect.code === 0 ? (YES[effect.text] ?? null) : yesOf(effect);
  };

  /**
   * `count` of a few values. `code` is the card the question itself names, or the one that asks, and `asks` the engine's
   * number for the words of a yes-or-no. `why` is for a choice between effects.
   */
  const options = (
    as,
    list,
    read,
    { count = 1, code, card, asks, why, trigger = false, ...more } = {},
  ) => {
    const choices = list.map(([id, value]) => ({ id, value }));
    const effect = wordsOf(asks);
    return make(
      "options",
      {
        ...(card === undefined ? {} : { card }),
        // Only a yes-or-no has words of its own, and whether to activate a trigger needs no other.
        why: trigger ? null : (why ?? whyYes(effect)),
        as,
        code: code ?? acting?.code ?? null,
        effect,
        trigger,
        // What is only offered isn't activated yet, and what came before it is over.
        of: more.offer ? null : of,
        choices,
        count,
      },
      (ids) => {
        const found = several(choices, ids);
        return found?.length === count ? read(found) : null;
      },
      more,
    );
  };
  const values = (list) =>
    list.map((value, index) => [`value:${index}`, value]);

  switch (prompt.type) {
    case M.SELECT_IDLECMD:
      return open(
        R.SELECT_IDLECMD,
        [
          [
            IDLE.SELECT_SUMMON,
            moves(prompt.summons, "summon", (where) =>
              now(where).level >= 5 ? "tribute-summon" : "normal-summon",
            ),
          ],
          [
            IDLE.SELECT_SPECIAL_SUMMON,
            moves(prompt.special_summons, "special", special),
          ],
          [
            IDLE.SELECT_POS_CHANGE,
            moves(prompt.pos_changes, "position", (where) =>
              isUp(where) ? "change-position" : "flip-summon",
            ),
          ],
          [
            IDLE.SELECT_MONSTER_SET,
            moves(prompt.monster_sets, "monster-set", () => "set"),
          ],
          [
            IDLE.SELECT_SPELL_SET,
            moves(prompt.spell_sets, "spell-set", () => "set"),
          ],
          [IDLE.SELECT_ACTIVATE, moves(prompt.activates, "activate", activate)],
        ],
        [
          { id: "battle", can: prompt.to_bp, action: IDLE.TO_BP },
          { id: "end", can: prompt.to_ep, action: IDLE.TO_EP },
        ],
      );
    case M.SELECT_BATTLECMD:
      return open(
        R.SELECT_BATTLECMD,
        [
          [
            BATTLE.SELECT_BATTLE,
            moves(prompt.attacks, "attack", () => "attack"),
          ],
          [BATTLE.SELECT_CHAIN, moves(prompt.chains, "activate", activate)],
        ],
        [
          { id: "main2", can: prompt.to_m2, action: BATTLE.TO_M2 },
          { id: "end", can: prompt.to_ep, action: BATTLE.TO_EP },
        ],
      );
    case M.SELECT_CHAIN: {
      const list = moves(prompt.selects, "respond", activate);
      const pass = !prompt.forced;
      const type = R.SELECT_CHAIN;
      return make(
        "respond",
        {
          ...{ moves: list, pass, link: links },
          trigger: prompt.spe_count === TRIGGERS,
        },
        (ids) => {
          if (pass && ids.length === 1 && ids[0] === "pass")
            return { type, index: null };
          const index = single(list, ids);
          return index < 0 ? null : { type, index };
        },
        {
          alone: list.length === 0 ? ["pass"] : null,
          decline: pass ? ["pass"] : null,
        },
      );
    }
    case M.SELECT_EFFECTYN: {
      const { card, code } = pick(prompt, "yes");
      return options(
        "yes-no",
        YES_NO,
        ([index]) => ({ type: R.SELECT_EFFECTYN, yes: index === 0 }),
        {
          ...{ card, code, asks: prompt.description },
          trigger: TRIGGER_WORDS.includes(prompt.description),
          ...{ decline: ["no"], offer: true },
        },
      );
    }
    case M.SELECT_YESNO:
      return options(
        "yes-no",
        YES_NO,
        ([index]) => ({ type: R.SELECT_YESNO, yes: index === 0 }),
        { asks: prompt.description, decline: ["no"] },
      );
    case M.SELECT_OPTION: {
      const effects = prompt.options.map(wordsOf);
      const isOwn =
        effects.length === 2 &&
        effects.every((one) => one !== null && one.code !== 0);
      return options(
        "effect",
        effects.map((one, index) => [`option:${index}`, one]),
        ([index]) => ({ type: R.SELECT_OPTION, index }),
        isOwn && isTopOrBottom(...effects) ? { why: "top-or-bottom" } : {},
      );
    }
    case M.SELECT_CARD:
      return cards(prompt.selects, prompt, (indicies) => ({
        type: R.SELECT_CARD,
        indicies,
      }));
    case M.SELECT_TRIBUTE: {
      const { selects, min, max } = prompt;
      const worth = selects.map(({ release_param: param }) => param);
      // A few monsters count as two Tributes, and only then is there a total.
      const twice = worth.some((one) => one > 1);
      return cards(
        selects,
        {
          why: "tribute",
          min: twice ? 1 : min,
          max,
          done: min < max,
          total: (choices) =>
            twice
              ? {
                  need: min,
                  exact: false,
                  values: Object.fromEntries(
                    choices.map(({ id }, index) => [id, [worth[index]]]),
                  ),
                }
              : null,
        },
        (indicies) =>
          indicies.reduce((sum, index) => sum + worth[index], 0) < min
            ? null
            : { type: R.SELECT_TRIBUTE, indicies },
      );
    }
    case M.SELECT_SUM: {
      const { selects, selects_must: must, amount } = prompt;
      const exact = prompt.max > 0;
      const worth = selects.map((where) => amountsOf(where.amount));
      const fixed = must.map((where) => amountsOf(where.amount));
      return cards(
        selects,
        {
          min: exact ? prompt.min : 1,
          max: exact ? prompt.max : selects.length,
          done: false,
          total: (choices) => ({
            // What must be used is already counted.
            need: amount - fixed.reduce((sum, [first]) => sum + first, 0),
            exact,
            values: Object.fromEntries(
              choices.map(({ id }, index) => [id, worth[index]]),
            ),
          }),
        },
        (indicies) =>
          makes(
            [...fixed, ...indicies.map((index) => worth[index])],
            amount,
            exact,
          )
            ? { type: R.SELECT_SUM, indicies }
            : null,
      );
    }
    case M.SELECT_UNSELECT_CARD: {
      const choices = [
        ...prompt.select_cards.map((where, index) =>
          pick(where, `card:${index}`),
        ),
        // Pressing one of these takes it back.
        ...prompt.unselect_cards.map((where, index) =>
          pick(where, `picked:${index}`),
        ),
      ];
      const type = R.SELECT_UNSELECT_CARD;
      const { max } = prompt;
      return make(
        "cards",
        {
          why: WHY[about.hint] ?? null,
          of,
          choices,
          // `max` is the most in all, but the scripts that pick materials leave it at 1 and go on asking.
          more: max === 1 || prompt.unselect_cards.length + 1 < max,
          min: 1,
          max: 1,
          ordered: false,
          done: prompt.can_finish,
          total: null,
        },
        (ids) => {
          if (ids.length === 0)
            return prompt.can_finish ? { type, index: null } : null;
          const index = single(choices, ids);
          return index < 0 ? null : { type, index };
        },
      );
    }
    case M.SORT_CARD:
    case M.SORT_CHAIN: {
      const count = prompt.cards.length;
      return cards(
        prompt.cards,
        {
          min: count,
          max: count,
          ordered: true,
          alone: count === 1 ? ["card:0"] : null,
        },
        // Pressed order in, and for each card its place in that order out.
        (order) => bytes(order.map((_, index) => order.indexOf(index))),
      );
    }
    case M.SELECT_PLACE:
    case M.SELECT_DISFIELD: {
      const zones = freeZones(prompt.field_mask, seat);
      const choices = zones.map(({ player, location, sequence, place }) => ({
        id: `zone:${player}:${location}:${sequence}`,
        place,
      }));
      const count = Math.max(prompt.count, 1);
      return make(
        "zones",
        { why: "zone", of, choices, count },
        (ids) => {
          const found = several(choices, ids);
          return found?.length === count
            ? {
                type:
                  prompt.type === M.SELECT_PLACE
                    ? R.SELECT_PLACE
                    : R.SELECT_DISFIELD,
                places: found.map((index) => {
                  const { player, location, sequence } = zones[index];
                  return { player, location, sequence };
                }),
              }
            : null;
        },
        { alone: zones.length === 1 ? [choices[0].id] : null },
      );
    }
    case M.SELECT_POSITION: {
      const bits = [1, 2, 4, 8].filter((bit) => prompt.positions & bit);
      return options(
        "position",
        bits.map((bit) => [`position:${bit}`, POSITIONS[bit]]),
        ([index]) => ({ type: R.SELECT_POSITION, position: bits[index] }),
        {
          // The monster that takes the position. The card whose move this is may be another, such as a Scale.
          code: passcodeOf(prompt.code),
          alone: bits.length === 1 ? [`position:${bits[0]}`] : null,
        },
      );
    }
    case M.SELECT_COUNTER: {
      const choices = prompt.cards.map((where, index) => ({
        ...pick(where, `card:${index}`),
        max: where.count,
      }));
      return make("amounts", { of, choices, need: prompt.count }, (ids) => {
        const counters = choices.map(
          ({ id }) => ids.filter((one) => one === id).length,
        );
        const total = counters.reduce((sum, n) => sum + n, 0);
        return total === ids.length &&
          total === prompt.count &&
          counters.every((n, index) => n <= choices[index].max)
          ? { type: R.SELECT_COUNTER, counters }
          : null;
      });
    }
    case M.ANNOUNCE_RACE: {
      const list = RACES.filter(
        ([bit]) => (BigInt(prompt.available) & bit) !== 0n,
      );
      return options(
        "race",
        values(list.map(([, name]) => name)),
        (found) => ({
          type: R.ANNOUNCE_RACE,
          races: found.map((index) => list[index][0]),
        }),
        { count: prompt.count },
      );
    }
    case M.ANNOUNCE_ATTRIB: {
      const list = ATTRIBUTES.filter(([bit]) => prompt.available & bit);
      return options(
        "attribute",
        values(list.map(([, name]) => name)),
        (found) => ({
          type: R.ANNOUNCE_ATTRIB,
          attributes: found.map((index) => list[index][0]),
        }),
        { count: prompt.count },
      );
    }
    case M.ANNOUNCE_NUMBER:
      return options(
        "number",
        values(prompt.options.map(Number)),
        // The engine takes the place in its list, whatever the package calls it.
        ([value]) => ({ type: R.ANNOUNCE_NUMBER, value }),
      );
    case M.ANNOUNCE_CARD:
      return {
        ...make("name", { of, code: acting?.code ?? null }, () => null),
        read({ code }) {
          const data = code === undefined ? undefined : facts(code)?.data;
          return data !== undefined && allows(prompt.opcodes, data)
            ? { type: R.ANNOUNCE_CARD, card: data.code }
            : null;
        },
      };
    case M.ROCK_PAPER_SCISSORS: {
      const list = Object.values(RPS);
      return options("list", values(list), ([index]) => ({
        type: R.ROCK_PAPER_SCISSORS,
        value: list[index],
      }));
    }
    default: {
      // A question nobody foresaw: whatever it lists, by number. The engine takes a number for most of them.
      const count = Math.max(
        1,
        ...Object.values(prompt)
          .filter(Array.isArray)
          .map((list) => list.length),
      );
      return options(
        "list",
        Array.from({ length: count }, (_, index) => [
          `option:${index}`,
          index + 1,
        ]),
        ([index]) => ({ type: R.SELECT_OPTION, index }),
      );
    }
  }
}

const zonesFor = ({ kind, count, choices }) =>
  kind === "zones" && count === 1 ? choices : [];
/** The first Monster Zone among the choices of a question for one zone, or null. */
export const monsterZoneOf = (question) =>
  zonesFor(question).find(({ place }) => ["mz", "emz"].includes(place.zone)) ??
  null;
/** The choice to try for a question for one zone of any kind, or null for any other question. */
export const zoneToTry = (question) =>
  monsterZoneOf(question) ?? zonesFor(question)[0] ?? null;

export const over = (winner) => ({
  question: { kind: "over", seat: 0, card: null, why: null, winner },
  read: () => null,
  alone: null,
  decline: null,
  offer: false,
});
