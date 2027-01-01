// Plain facts about a card's activated effects, read from its script: what each does, what sets it off, where it works
// from, and what its choices offer. They are words of the written list and numbers. Nothing of a script's text or its
// comments ever comes out of here, and what can't be read for sure is left out.
import { argumentsAt, callsOf, withoutComments } from "./lua.mjs";

/** What an effect does, by the script's own name for it. The words are the written list's, and so are those of `ON`. */
export const DOES = {
  CATEGORY_TOHAND: "to-hand",
  CATEGORY_SEARCH: "search",
  CATEGORY_SPECIAL_SUMMON: "special-summon",
  CATEGORY_FUSION_SUMMON: "fusion-summon",
  CATEGORY_SUMMON: "normal-summon",
  CATEGORY_TOKEN: "token",
  CATEGORY_TOGRAVE: "to-gy",
  CATEGORY_DECKDES: "mill",
  CATEGORY_HANDES: "discard",
  CATEGORY_RELEASE: "tribute",
  CATEGORY_REMOVE: "banish",
  CATEGORY_DESTROY: "destroy",
  CATEGORY_DRAW: "draw",
  // An activation, an effect and a Summon that are negated are one word on a card.
  CATEGORY_NEGATE: "negate",
  CATEGORY_DISABLE: "negate",
  CATEGORY_DISABLE_SUMMON: "negate",
  CATEGORY_TODECK: "to-deck",
  CATEGORY_TOEXTRA: "to-extra",
  CATEGORY_LEAVE_GRAVE: "leave-gy",
  CATEGORY_SET: "set",
  CATEGORY_EQUIP: "equip",
  CATEGORY_CONTROL: "control",
  CATEGORY_POSITION: "position",
  CATEGORY_ATKCHANGE: "atk",
  CATEGORY_DEFCHANGE: "def",
  CATEGORY_LVCHANGE: "level",
  CATEGORY_COUNTER: "counter",
  CATEGORY_DAMAGE: "damage",
  CATEGORY_RECOVER: "gain-lp",
  CATEGORY_COIN: "coin",
  CATEGORY_DICE: "die",
};

/** What sets an effect off. */
export const ON = {
  EVENT_SUMMON_SUCCESS: "normal-summoned",
  EVENT_SPSUMMON_SUCCESS: "special-summoned",
  EVENT_FLIP_SUMMON_SUCCESS: "flip-summoned",
  EVENT_FLIP: "flipped",
  EVENT_SUMMON: "summoning",
  EVENT_SPSUMMON: "summoning",
  EVENT_FLIP_SUMMON: "summoning",
  EVENT_MSET: "set",
  EVENT_SSET: "set",
  EVENT_TO_GRAVE: "sent-to-gy",
  EVENT_LEAVE_GRAVE: "left-gy",
  EVENT_REMOVE: "banished",
  EVENT_TO_HAND: "added-to-hand",
  EVENT_DRAW: "drawn",
  EVENT_DISCARD: "discarded",
  EVENT_TO_DECK: "returned-to-deck",
  EVENT_RELEASE: "tributed",
  EVENT_BE_MATERIAL: "used-as-material",
  EVENT_DESTROYED: "destroyed",
  EVENT_BATTLE_DESTROYED: "battle-destroyed",
  EVENT_BATTLE_DESTROYING: "destroys-by-battle",
  EVENT_LEAVE_FIELD: "left-field",
  EVENT_LEAVE_FIELD_P: "left-field",
  EVENT_CHAINING: "chaining",
  EVENT_BECOME_TARGET: "targeted",
  EVENT_ATTACK_ANNOUNCE: "attack-declared",
  EVENT_BE_BATTLE_TARGET: "attacked",
  EVENT_BATTLE_START: "battle",
  EVENT_BATTLE_CONFIRM: "battle",
  EVENT_PRE_DAMAGE_CALCULATE: "battle",
  EVENT_BATTLED: "battle",
  EVENT_DAMAGE_STEP_END: "battle",
  EVENT_BATTLE_DAMAGE: "battle-damage",
  EVENT_DAMAGE: "damaged",
  EVENT_RECOVER: "gained-lp",
  EVENT_CHANGE_POS: "position-changed",
  EVENT_CONTROL_CHANGED: "control-changed",
  EVENT_EQUIP: "equipped",
  EVENT_PHASE: "phase",
  EVENT_PHASE_START: "phase",
};

const FROM = {
  LOCATION_HAND: "hand",
  LOCATION_MZONE: "field",
  LOCATION_MMZONE: "field",
  LOCATION_EMZONE: "field",
  LOCATION_SZONE: "field",
  LOCATION_STZONE: "field",
  LOCATION_FZONE: "field",
  LOCATION_ONFIELD: "field",
  LOCATION_PZONE: "scale",
  LOCATION_GRAVE: "gy",
  LOCATION_REMOVED: "banished",
  LOCATION_EXTRA: "extra",
};

/** The first that an effect's type names is its kind. One that names none isn't activated. */
const KINDS = [
  ["EFFECT_TYPE_FLIP", "flip"],
  ["EFFECT_TYPE_ACTIVATE", "activate"],
  ["EFFECT_TYPE_TRIGGER_O", "trigger"],
  ["EFFECT_TYPE_TRIGGER_F", "trigger"],
  ["EFFECT_TYPE_QUICK_O", "quick"],
  ["EFFECT_TYPE_QUICK_F", "quick"],
  ["EFFECT_TYPE_IGNITION", "ignition"],
];

/** The costs that are the card itself, by the shared scripts' names. */
const SELF_COSTS = {
  "Cost.SelfBanish": "banish",
  "aux.bfgcost": "banish",
  "Cost.SelfTribute": "tribute",
  "Cost.SelfRelease": "tribute",
  "Cost.SelfDiscard": "discard",
  "Cost.SelfDiscardToGrave": "discard",
};

const FUSION = "CATEGORY_SPECIAL_SUMMON+CATEGORY_FUSION_SUMMON";
const helper = (category, registered, property = "") => ({
  made: { type: "EFFECT_TYPE_ACTIVATE", category, property },
  registered,
});
const ritual = helper("CATEGORY_SPECIAL_SUMMON", true);
/** The shared scripts' functions that make a card's activation, and whether they also give it to the card. */
const HELPERS = {
  "Fusion.CreateSummonEff": helper(FUSION, false),
  "Fusion.RegisterSummonEff": helper(FUSION, true),
  "Ritual.CreateProc": helper("CATEGORY_SPECIAL_SUMMON", false),
  "Ritual.AddProc": ritual,
  "Ritual.AddProcCode": ritual,
  "Ritual.AddProcGreater": ritual,
  "Ritual.AddProcGreaterCode": ritual,
  "Ritual.AddProcEqual": ritual,
  "Ritual.AddProcEqualCode": ritual,
  "aux.AddEquipProcedure": helper(
    "CATEGORY_EQUIP",
    true,
    "EFFECT_FLAG_CARD_TARGET",
  ),
};

/** The setters that are read, and the key that keeps what each was given. */
const SETTERS = {
  SetType: "type",
  SetCategory: "category",
  SetCode: "event",
  SetRange: "range",
  SetProperty: "property",
  SetCost: "cost",
  SetCondition: "condition",
  SetDescription: "words",
};

const namesIn = (expression = "") =>
  /^[\w\s+|()]*$/.test(expression) ? (expression.match(/[A-Z]\w+/g) ?? []) : [];
/** The list's words for the names in an expression, each once. */
const wordsFor = (expression, table) => [
  ...new Set(
    namesIn(expression)
      .filter((name) => Object.hasOwn(table, name))
      .map((name) => table[name]),
  ),
];

/** The body of one of the script's own functions, or of one written in place. */
function bodyOf(script, expression) {
  if (/^function\b/.test(expression)) return expression;
  const name = /^s\.(\w+)$/.exec(expression)?.[1];
  if (name === undefined) return "";
  const found = new RegExp(
    `^function s\\.${name}\\([\\s\\S]*?^end\\b`,
    "m",
  ).exec(script);
  return found?.[0] ?? "";
}
const handlersIn = (body) => [
  "e:GetHandler()",
  ...[...body.matchAll(/\blocal (\w+)\s*=\s*e:GetHandler\(\)\s*(?:$|;)/gm)].map(
    ([, name]) => name,
  ),
];

function costOf(script, expression = "") {
  const parts = expression.startsWith("Cost.AND(")
    ? argumentsAt(expression, "Cost.AND(".length).list
    : [expression];
  for (const part of parts) {
    if (Object.hasOwn(SELF_COSTS, part)) return SELF_COSTS[part];
    const body = bodyOf(script, part);
    const handlers = handlersIn(body);
    const pays = (name, reason = "REASON_COST") =>
      callsOf(body, name).some(
        ([card, ...rest]) =>
          handlers.includes(card) &&
          rest.some((one) => one.includes("REASON_COST")) &&
          rest.some((one) => one.includes(reason)),
      );
    if (pays("Duel.Remove")) return "banish";
    if (pays("Duel.Release")) return "tribute";
    if (pays("Duel.SendtoGrave", "REASON_DISCARD")) return "discard";
  }
  return null;
}

/** Whether a condition asks that the event is about the card itself. */
function isAboutItself(script, expression = "") {
  const body = bodyOf(script, expression);
  const handlers = handlersIn(body);
  return [
    ...body.matchAll(/(\bnot\s+)?\beg:IsContains\((e:GetHandler\(\)|\w+)\)/g),
  ].some(([, not, card]) => not === undefined && handlers.includes(card));
}

const STRING_ID = /^(?:aux|Auxiliary)\.Stringid\((\w+),\s*(\d+)\)$/;
/** The place of an effect's words in the card's list, null when they aren't the card's, or undefined when unread. */
export function placeOf(code, words) {
  if (words === undefined || /^\d+$/.test(words)) return null;
  const [, card, text] = STRING_ID.exec(words) ?? [];
  return card === "id" || Number(card) === code ? Number(text) : undefined;
}

/** The words that a helper was given, which may be in a table of named arguments. */
function wordsAmong(list) {
  const all = list.flatMap((one) =>
    one.startsWith("{") ? argumentsAt(one, 1).list : [one],
  );
  return all
    .map((one) => one.replace(/^desc\s*=\s*/, ""))
    .find((one) => STRING_ID.test(one));
}

/** Every effect that the script gives its card, in order, as what each setter was given. */
function registeredIn(script) {
  const start = /\bs\.initial_effect\s*(?:=\s*function\s*)?\(/.exec(script);
  if (start === null) return [];
  const rest = script.slice(start.index + start[0].length);
  const body = rest.slice(0, /^end\b/m.exec(rest)?.index);
  const effects = new Map();
  const registered = [];
  let families = 0;
  // A call's arguments are passed over, so what a function inside them makes isn't taken for the card's own.
  const call =
    /(?:\b(\w+)[ \t]*=[ \t]*)?\b([A-Za-z_]\w*(?:[.:]\w+)+)[ \t]*([({])/g;
  for (let found = call.exec(body); found !== null; found = call.exec(body)) {
    const [whole, name, called, bracket] = found;
    const { list, end } = argumentsAt(body, found.index + whole.length);
    call.lastIndex = end;
    const [subject, method] = called.split(":");
    if (method === "RegisterEffect" && subject === "c") {
      const effect = effects.get(list[0]);
      if (effect !== undefined) registered.push({ ...effect });
    } else if (Object.hasOwn(SETTERS, method ?? "")) {
      const effect = effects.get(subject);
      if (effect !== undefined)
        effect[SETTERS[method]] =
          // Only these two may be a whole function, commas and all.
          ["SetCost", "SetCondition"].includes(method)
            ? list.join(",")
            : list[0];
    }
    const known = Object.hasOwn(HELPERS, called) ? HELPERS[called] : null;
    let made = null;
    if (called === "Effect.CreateEffect") made = { family: (families += 1) };
    else if (method === "Clone") made = { ...effects.get(subject) };
    else if (known !== null) {
      const given = bracket === "{" ? [`{${list.join(",")}}`] : list;
      made = {
        ...known.made,
        family: (families += 1),
        words: wordsAmong(given),
      };
      if (known.registered) registered.push(made);
    }
    if (name === undefined) continue;
    if (made?.family === undefined) effects.delete(name);
    else effects.set(name, made);
  }
  return registered;
}

/**
 * The facts of a card's activated effects, as the message `effects` has them. `code` is the number the script is for.
 * Effects that differ only in what sets them off or where they work from are one, when they have the same words or one is
 * a copy of the other: a script has one for each event, and the card one sentence for all.
 */
export function effectsOf(code, text) {
  const script = withoutComments(text);
  const found = [];
  for (const effect of registeredIn(script)) {
    const types = namesIn(effect.type);
    const kind = KINDS.find(([name]) => types.includes(name))?.[1];
    const place = placeOf(code, effect.words);
    if (kind === undefined || place === undefined) continue;
    const on = wordsFor(effect.event, ON);
    const facts = {
      ...{ text: place, kind, does: wordsFor(effect.category, DOES), on },
      from: wordsFor(effect.range, FROM),
      own:
        kind === "flip" ||
        (kind === "trigger" &&
          (types.includes("EFFECT_TYPE_SINGLE") ||
            isAboutItself(script, effect.condition))),
      cost: costOf(script, effect.cost),
      targets: namesIn(effect.property).includes("EFFECT_FLAG_CARD_TARGET"),
    };
    const same = found.find(
      (one) =>
        (place === null
          ? one.family === effect.family
          : one.facts.text === place) &&
        ["text", "kind", "own", "cost", "targets"].every(
          (key) => one.facts[key] === facts[key],
        ) &&
        one.facts.does.join() === facts.does.join(),
    );
    if (same === undefined) {
      found.push({ family: effect.family, facts });
      continue;
    }
    for (const key of ["on", "from"])
      same.facts[key] = [...new Set([...same.facts[key], ...facts[key]])];
  }
  return found.map(({ facts }) => facts);
}

/**
 * The place of what one argument of a choice offers, or undefined. `Duel.SelectOption` is given the words themselves, and
 * `Duel.SelectEffect` a table each: whether it can be chosen, and its words.
 */
function offeredIn(code, one) {
  if (!one.startsWith("{")) return placeOf(code, one);
  const { list, end } = argumentsAt(one, 1);
  return end === one.length ? placeOf(code, list[1] ?? "") : undefined;
}

/**
 * The numbers that each choice in a card's script offers in all, in the script's order. One is left out when it can't be
 * read whole, when it isn't in the card's own words, or when another has all of its numbers: a script has a shorter list
 * for when not all can be chosen. The same numbers in two orders are both left out, since neither is sure.
 */
export function choicesOf(code, text) {
  const lists = callsOf(withoutComments(text), "Duel\\.Select(?:Effect|Option)")
    .map(([, ...offered]) => offered.map((one) => offeredIn(code, one)))
    .filter(
      (list) =>
        list.length > 1 &&
        list.every(Number.isSafeInteger) &&
        new Set(list).size === list.length,
    );
  const once = [...new Map(lists.map((list) => [list.join(), list])).values()];
  return once.filter(
    (list) =>
      !once.some(
        (other) => other !== list && list.every((one) => other.includes(one)),
      ),
  );
}

/**
 * The facts of several cards, each given as `{ code, own, script }`: the app's number for it, the one that its script is
 * written for, and the script. A card whose reading fails costs only its own facts. Its number is then in `unread`, and
 * the error is dropped, since it could quote the script.
 */
export function factsOf(scripts) {
  const cards = [];
  const unread = [];
  for (const { code, own, script } of scripts)
    try {
      const effects = effectsOf(own, script);
      cards.push({ code, effects, choices: choicesOf(own, script) });
    } catch {
      unread.push(code);
    }
  return { cards, unread };
}
