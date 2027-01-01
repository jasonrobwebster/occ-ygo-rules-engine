// What a yes does, for the yes-or-no questions that a card's script asks in the card's own words. It is one word of the
// written list, and only where the script says it for sure: a question with no word is better than one with a wrong one.
//
// Two readings look for it. The first knows one plain shape by its place in the text, and a word it finds stays. The
// second follows the script for a yes and for a no, and has a word when the yes does one thing and the no does nothing.
import { placeOf } from "./effects.mjs";
import { argumentsAt, withoutComments } from "./lua.mjs";
import { follow, functionOf } from "./paths.mjs";
import { bodiesOf, eachIn, treeOf } from "./tree.mjs";

const ASKS = ["Duel.SelectYesNo", "Duel.SelectEffectYesNo"];

/**
 * The calls that only look, pick or show. Any call that is neither here nor a deed may do anything, so a yes that leads
 * to one has no word.
 */
const QUIET = [
  /^Duel\.(?:Is|Get(?!Control\b)|Select|Check|Shuffle|Confirm|Hint|Announce)\w*$/,
  /^Duel\.(?:BreakEffect|SpecialSummonComplete|DisableShuffleCheck|AdjustInstantly|CreateToken)$/,
  /^Group\.(?:CreateGroup|FromCards)$/,
  /^(?:aux|Auxiliary)\.(?:Stringid|Next|AND|OR|NOT|\w*Filter|\w*BoolFunction\w*|SelectUnselectGroup|ChkfMMZ)$/,
  /^(?:math|table)\.\w+$/,
  /^(?:ipairs|pairs)$/,
  /(?:^Card\.|^Group\.|:)(?:Is|Get|Has|Can(?!cel)|Filter|Select|Iter|Lists|CheckWith)\w*$/,
  /:(?:Match|Merge|Sub|AddCard|RemoveCard|Clear|RandomSelect|KeepAlive|DeleteGroup|ForEach|CompleteProcedure)$/,
];
const isQuiet = (name, lists) =>
  lists.some((list) => list.some((one) => one.test(name)));

// ------------------------------------------------------------- the plain shape

/** What a script says that it picks a card for, where that is a thing a yes can do. Another number says nothing. */
const HINTS = {
  HINTMSG_ATOHAND: "add",
  HINTMSG_SPSUMMON: "special-summon",
  HINTMSG_TOGRAVE: "to-gy",
  HINTMSG_REMOVE: "banish",
  HINTMSG_DESTROY: "destroy",
  HINTMSG_SET: "set",
  HINTMSG_DISCARD: "discard",
  HINTMSG_NEGATE: "negate",
  HINTMSG_RTOHAND: null,
  HINTMSG_TODECK: null,
};

/** The calls that do a thing, and which. Null is a thing with no word. `does` has what was given, and who is asked. */
const DEEDS = {
  "Duel.SendtoHand": (does) => (isAdded(does) ? "add" : null),
  "Duel.SpecialSummon": () => "special-summon",
  "Duel.SpecialSummonStep": () => "special-summon",
  "Duel.SynchroSummon": () => "special-summon",
  "Duel.XyzSummon": () => "special-summon",
  "Duel.LinkSummon": () => "special-summon",
  // A discard that nobody picks can be from the other hand.
  "Duel.SendtoGrave": ({ list, hints }) => {
    const word = sentFor(list[1]);
    return word === "discard" && !hints.includes("HINTMSG_DISCARD")
      ? null
      : word;
  },
  "Duel.DiscardDeck": ({ list, asked }) => (list[0] === asked ? "to-gy" : null),
  "Duel.DiscardHand": ({ list, asked }) =>
    list[0] === asked ? sentFor(list[4]) : null,
  "Duel.Remove": () => "banish",
  "Duel.Destroy": () => "destroy",
  "Duel.SSet": () => "set",
  "Duel.Draw": ({ list, asked }) => (list[0] === asked ? "draw" : null),
  "Duel.NegateActivation": () => "negate",
  "Duel.NegateEffect": () => "negate",
  "Duel.NegateSummon": () => "negate",
  "Duel.NegateAttack": () => "negate",
};

const KEYWORDS = new Set(
  (
    "and break do else elseif end false for function goto if in local nil not or " +
    "repeat return then true until while"
  ).split(" "),
);
const OPENS = ["function", "if", "do", "repeat"];
const CLOSES = ["end", "until"];
const isName = (word) => /^[.:]?[A-Za-z_]/.test(word) && !KEYWORDS.has(word);

/** A script's words with where each begins. A name keeps what it is asked of: `Duel.Draw` is one word, and so is `c:IsX`. */
const wordsIn = (text) =>
  [
    ...text.matchAll(
      /"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\[\[[\s\S]*?\]\]|[.:]?[A-Za-z_]\w*(?:[.:][A-Za-z_]\w*)*|\d[\w.]*|\S/g,
    ),
  ].map(({ 0: word, index: at }) => ({ word, at }));

/**
 * Walks from the word after `start` to the first of `stops` that belongs to the same block, and gives its index, or -1.
 * `each(index)` is called for every word of the block itself, not of what is in brackets or in a block inside.
 */
function walk(words, start, stops, each = () => {}) {
  let brackets = 0;
  let blocks = 0;
  for (let index = start; index < words.length; index += 1) {
    const { word } = words[index];
    if (brackets === 0 && blocks === 0) {
      if (stops.includes(word)) return index;
      each(index);
    }
    if ("([{".includes(word)) brackets += 1;
    else if (")]}".includes(word)) brackets -= 1;
    else if (OPENS.includes(word)) blocks += 1;
    else if (CLOSES.includes(word)) blocks -= 1;
  }
  return -1;
}

/** Every call from one word up to another, as its name, where it is and what it is given. */
function callsIn(text, words, from, to) {
  const found = [];
  for (let index = from; index < to; index += 1) {
    const { word } = words[index];
    const next = words[index + 1];
    if (!isName(word) || !["(", "{"].includes(next?.word)) continue;
    const { list, end } = argumentsAt(text, next.at + 1);
    found.push({ name: word, index, list, end });
  }
  return found;
}

/** What a card is sent to the GY for. A card that goes back there, or that is Tributed, isn't sent there. */
function sentFor(reason = "") {
  if (/REASON_(?:RETURN|RELEASE)\b/.test(reason)) return null;
  return reason.includes("REASON_DISCARD") ? "discard" : "to-gy";
}

/**
 * The places that an expression takes its cards from, by the script's names, or none when it doesn't say. A name in it is
 * followed to where it was last set before.
 */
function placesOf({ text, words }, expression, before, steps = 5) {
  const named = expression.match(/\bLOCATION_\w+/g);
  if (named !== null) return named;
  if (expression.startsWith("Duel.GetDecktopGroup")) return ["LOCATION_DECK"];
  const name = /^(\w+)(?![\w.])/.exec(expression)?.[1];
  if (name === undefined || steps === 0) return [];
  for (let index = before - 1; index > 0; index -= 1) {
    const { word } = words[index];
    // Another function's names are its own.
    if (word === "function" && /^s\./.test(words[index + 1]?.word)) return [];
    if (word !== name || !["=", "in"].includes(words[index + 1].word)) continue;
    // Of several names that are set at once, it isn't told which is which.
    if (words[index - 1].word === "," || words[index + 2] === undefined)
      return [];
    const value = valueAt(text, words[index + 2].at);
    return placesOf({ text, words }, value, index, steps - 1);
  }
  return [];
}

/** What a name is set to: up to the end of the line that closes every bracket, or to what a loop does. */
function valueAt(text, start) {
  let brackets = 0;
  let at = start;
  for (; at < text.length; at += 1) {
    if ("([{".includes(text[at])) brackets += 1;
    else if (")]}".includes(text[at])) brackets -= 1;
    else if (brackets <= 0 && "\n;".includes(text[at])) break;
  }
  return text.slice(start, at).split(/\bdo\b/)[0];
}

const LISTED = ["LOCATION_DECK", "LOCATION_GRAVE", "LOCATION_REMOVED"];
/** Whether a card that goes to the hand is added to it: the script says so, or the card comes from where that is sure. */
function isAdded({ script, index, list, asked, hints }) {
  if (!["nil", "tp", asked].includes(list[1])) return false;
  const hinted = hints.includes("HINTMSG_ATOHAND");
  return isAddedFrom(placesOf(script, list[0], index), hinted);
}
const isAddedFrom = (places, hinted) =>
  places.length === 0
    ? hinted
    : places.every(
        (one) => LISTED.includes(one) || (hinted && one === "LOCATION_EXTRA"),
      );

/** The one thing that is done from one word up to another, or null. */
function deedIn(script, from, to, asked) {
  const { text, words } = script;
  const hints = words
    .slice(from, to)
    .map(({ word }) => word)
    .filter((word) => Object.hasOwn(HINTS, word));
  const found = new Set(hints.map((name) => HINTS[name]));
  let done = false;
  for (const { name, index, list } of callsIn(text, words, from, to))
    if (Object.hasOwn(DEEDS, name)) {
      found.add(DEEDS[name]({ script, index, list, asked, hints }));
      done = true;
    } else if (!isQuiet(name, [QUIET])) return null;
  const [word] = found;
  return done && found.size === 1 ? word : null;
}

/** By the index of each question that is a plain part of an `if` with no `else`: who is asked, and what a yes does. */
function plainYeses(script) {
  const { words, text } = script;
  const found = new Map();
  words.forEach(({ word }, at) => {
    if (word !== "if") return;
    const starts = [at + 1];
    let sure = true;
    const then = walk(words, at + 1, ["then"], (index) => {
      if (words[index].word === "and") starts.push(index + 1);
      if (words[index].word === "or") sure = false;
    });
    if (!sure || then < 0) return;
    // With a `return` of its own, a yes also skips what comes after, such as the effect that a discard negates.
    const end = walk(words, then + 1, ["end", "else", "elseif", "return"]);
    if (end < 0 || words[end].word !== "end") return;
    starts.forEach((start, part) => {
      if (!ASKS.includes(words[start].word)) return;
      const next = (starts[part + 1] ?? then + 1) - 1;
      const [call] = callsIn(text, words, start, start + 1);
      // The call is the whole part, and nothing is done with its answer.
      if (call === undefined || call.end > words[next].at) return;
      if (text.slice(call.end, words[next].at).trim() !== "") return;
      const last = words.findIndex(({ at: place }) => place >= call.end);
      found.set(start, deedIn(script, last, end, call.list[0]));
    });
  });
  return found;
}

// ------------------------------------------------------------- a yes and a no, followed

/** More that only looks, picks, shows or keeps the books, each as the shared scripts and the engine have it. */
const QUIET_TOO = [
  /^Duel\.(?:SetOperationInfo|SetTargetCard|RegisterFlagEffect|EquipComplete)$/,
  /^Effect\.CreateEffect$/,
  // They make the functions of a Fusion Summon, and do nothing yet.
  /^Fusion\.SummonEff(?:TG|OP)$/,
  /^(?:aux|Auxiliary)\.(?:dncheck|dpcheck)$/,
  /^type$/,
  /^:(?:Clone|Remove|Split|Includes|Equal|RegisterFlagEffect|CreateEffectRelation|CheckUniqueOnField)$/,
];
/** Whether a call, by its name, is known to do nothing to the game. */
export const isHarmless = (name) => isQuiet(name, [QUIET, QUIET_TOO]);

/** What is only said of an effect. It is harmless on one that is made after the question. */
const SETTER =
  /^:Set(?:Type|Code|Range|Property|Reset|Value|Description|Target|TargetRange|Condition|Operation|Cost|Category|CountLimit|HintTiming|OwnerPlayer|AbsoluteRange|Label|LabelObject)$/;

/** What a pick may be for, where a script says it. Another number says nothing. */
const PICKS = {
  HINTMSG_ATOHAND: ["add"],
  // The scripts also say it for a card from the GY.
  HINTMSG_RTOHAND: ["return-to-hand", "add"],
  HINTMSG_SPSUMMON: ["special-summon", "fusion-summon"],
  HINTMSG_SUMMON: ["normal-summon"],
  HINTMSG_TOGRAVE: ["to-gy"],
  HINTMSG_RTOGRAVE: [],
  HINTMSG_REMOVE: ["banish"],
  HINTMSG_REMOVEXYZ: [],
  HINTMSG_DESTROY: ["destroy"],
  // The scripts also say it for a card that is placed.
  HINTMSG_SET: ["set", "place"],
  HINTMSG_DISCARD: ["discard"],
  HINTMSG_NEGATE: ["negate"],
  HINTMSG_TODECK: ["return-to-deck"],
  HINTMSG_RELEASE: ["tribute"],
  HINTMSG_TRIBUTE: ["tribute"],
  HINTMSG_EQUIP: ["equip"],
  HINTMSG_CONTROL: ["control"],
  HINTMSG_POSCHANGE: ["position"],
  HINTMSG_TOFIELD: ["place"],
  HINTMSG_ATTACH: ["attach"],
  HINTMSG_COUNTER: ["counter"],
  HINTMSG_ATKDEF: ["gain-atk", "change-atk", "change-atk-def"],
  HINTMSG_LVRANK: ["level"],
};
const FOR_A_REPLACEMENT = "HINTMSG_DESREPLACE";

const FIELD =
  /^LOCATION_(?:ONFIELD|MZONE|MMZONE|EMZONE|SZONE|STZONE|FZONE|PZONE)$/;
/** The places a card is returned to the Deck from. */
const isReturned = (one) => FIELD.test(one) || /_(?:GRAVE|REMOVED)$/.test(one);
const areAll = (places, test) => places.length > 0 && places.every(test);

/**
 * The calls that do a thing, in what a yes does. Each has the word, or null where its condition isn't met, and `card`,
 * the place among what it is given of the card that it is done to. `does` has what it is given as the tree has it, and
 * asks of it: `isAsked` and `isOther` whose it is, and `places` where a card comes from.
 */
const summons = (card, who, word = "special-summon") => ({
  card,
  word: ({ list, isAsked }) => (isAsked(list[who]) ? word : null),
});
const DONE = {
  "Duel.SendtoHand": {
    card: 0,
    word: ({ list, isAsked, places, hints }) => {
      if (list[1]?.text !== "nil" && !isAsked(list[1])) return null;
      const from = places(list[0]);
      if (isAddedFrom(from, hints.includes("HINTMSG_ATOHAND"))) return "add";
      return areAll(from, (one) => FIELD.test(one)) ? "return-to-hand" : null;
    },
  },
  "Duel.SpecialSummon": summons(0, 2),
  "Duel.SpecialSummonStep": summons(0, 2),
  "Duel.SynchroSummon": summons(1, 0),
  "Duel.XyzSummon": summons(1, 0),
  "Duel.LinkSummon": summons(1, 0),
  "Duel.Summon": summons(1, 0, "normal-summon"),
  // It is given what makes the function, and then what the function is given. More to do afterwards could be anything.
  "Fusion.SummonEffOP()": {
    word: ({ call, list, isAsked, standsFor }) =>
      isAsked(list[1]) && call.of.list.map(standsFor).every(isPlainFusion)
        ? "fusion-summon"
        : null,
  },
  "Duel.SendtoGrave": {
    card: 0,
    word: ({ list, hints }) => {
      const word = sentFor(list[1]?.text);
      return word === "discard" && !hints.includes("HINTMSG_DISCARD")
        ? null
        : word;
    },
  },
  "Duel.DiscardDeck": {
    word: ({ list, isAsked }) => (isAsked(list[0]) ? "to-gy" : null),
  },
  "Duel.DiscardHand": {
    word: ({ list, isAsked }) =>
      isAsked(list[0]) ? sentFor(list[4]?.text) : null,
  },
  "Duel.Remove": { card: 0, word: () => "banish" },
  "aux.RemoveUntil": { card: 0, word: () => "banish" },
  "Duel.Destroy": { card: 0, word: () => "destroy" },
  "Duel.SSet": { card: 1, word: () => "set" },
  "Duel.Draw": {
    word: ({ list, isAsked }) => (isAsked(list[0]) ? "draw" : null),
  },
  "Duel.NegateActivation": { word: () => "negate" },
  "Duel.NegateEffect": { word: () => "negate" },
  "Duel.NegateSummon": { word: () => "negate" },
  "Duel.NegateAttack": { word: () => "negate" },
  // A monster is face-down in Defense Position. Face-down alone is a Spell or Trap that is Set again.
  "Duel.ChangePosition": {
    card: 0,
    word: ({ list }) => (list[1]?.text === "POS_FACEDOWN" ? "set" : "position"),
  },
  "Duel.Overlay": { card: 1, word: () => "attach" },
  "Duel.SendtoDeck": {
    card: 0,
    word: ({ list, places }) =>
      areAll(places(list[0]), isReturned) ? "return-to-deck" : null,
  },
  "Duel.MoveToField": {
    card: 0,
    word: ({ list }) =>
      /^LOCATION_(?:SZONE|FZONE|PZONE)$/.test(list[3]?.text) ? "place" : null,
  },
  "Duel.PlaceFieldSpell": { card: 0, word: () => "place" },
  "Duel.Equip": { card: 1, word: () => "equip" },
  ":EquipByEffectAndLimitRegister": { card: 2, word: () => "equip" },
  "aux.EquipAndLimitRegister": { card: 0, word: () => "equip" },
  "Duel.Damage": {
    word: ({ list, isOther }) => (isOther(list[0]) ? "damage" : null),
  },
  "Duel.Recover": {
    word: ({ list, isAsked }) => (isAsked(list[0]) ? "gain-lp" : null),
  },
  "Duel.GetControl": {
    card: 0,
    word: ({ list, isAsked }) => (isAsked(list[1]) ? "control" : null),
  },
  "Duel.Release": {
    card: 0,
    word: ({ list }) =>
      /REASON_(?:SUMMON|MATERIAL|RITUAL)/.test(list[1]?.text)
        ? null
        : "tribute",
  },
  ":AddCounter": { word: () => "counter" },
};
/** Whether what a Fusion Summon is made with has nothing more to do after it, and only plain things with its materials. */
const isPlainFusion = (one) =>
  one?.kind === "table" &&
  one.keys.every(
    (key, index) =>
      key !== null &&
      key !== "stage2" &&
      (key !== "extraop" ||
        /^Fusion\.(?:Banish|Shuffle)Material$/.test(one.values[index].text)),
  );

/** What an effect that is put on a card changes, by its code. */
const LASTING = {
  negate: /^EFFECT_DISABLE(?:_EFFECT|_TRAPMONSTER)?$/,
  level: /^EFFECT_(?:UPDATE_LEVEL|CHANGE_LEVEL(?:_FINAL)?)$/,
  atk: /^EFFECT_(?:UPDATE_ATTACK|SET_ATTACK(?:_FINAL)?|SET_BASE_ATTACK)$/,
  def: /^EFFECT_(?:UPDATE_DEFENSE|SET_DEFENSE(?:_FINAL)?|SET_BASE_DEFENSE)$/,
};
/** The shared scripts' own calls that put such an effect on a card, with what each one changes. */
const PUTS = {
  ":NegateEffects": ["EFFECT_DISABLE", null],
  ":UpdateAttack": ["EFFECT_UPDATE_ATTACK", 0],
  ":UpdateDefense": ["EFFECT_UPDATE_DEFENSE", 0],
  ":UpdateLevel": ["EFFECT_UPDATE_LEVEL", 0],
};
const ON_A_SUMMONED =
  /^EFFECT_(?:DISABLE(?:_EFFECT)?|CANNOT_(?:ATTACK|ATTACK_ANNOUNCE|DIRECT_ATTACK|TRIGGER|BE_LINK_MATERIAL)|DIRECT_ATTACK|UNRELEASABLE_(?:SUM|NONSUM)|IMMUNE_EFFECT|INDESTRUCTABLE_EFFECT|LEAVE_FIELD_REDIRECT|CHANGE_LEVEL|XYZ_LEVEL|(?:UPDATE|SET)_(?:ATTACK|DEFENSE)|SET_(?:ATTACK|DEFENSE)_FINAL)$/;
/** What is only a detail of a deed, when it is put on the card that it is done to. */
const DETAILS = {
  "special-summon": ON_A_SUMMONED,
  "normal-summon": ON_A_SUMMONED,
  set: /^EFFECT_(?:QP_ACT_IN_SET_TURN|TRAP_ACT_IN_SET_TURN|LEAVE_FIELD_REDIRECT)$/,
  // An Equip Card says what the equipped monster gains.
  equip:
    /^EFFECT_(?:EQUIP_LIMIT|UPDATE_ATTACK|UPDATE_DEFENSE|INDESTRUCTABLE_EFFECT|CANNOT_BE_EFFECT_TARGET)$/,
  place: /^EFFECT_CHANGE_TYPE$/,
};

/** What the engine is told that will be done, as its word, or null where that word's condition isn't met. */
const TOLD = {
  CATEGORY_DESTROY: () => "destroy",
  CATEGORY_REMOVE: () => "banish",
  CATEGORY_TOGRAVE: () => "to-gy",
  CATEGORY_SPECIAL_SUMMON: () => "special-summon",
  CATEGORY_POSITION: () => "position",
  CATEGORY_CONTROL: () => "control",
  CATEGORY_EQUIP: () => "equip",
  CATEGORY_TOHAND: ({ places }) =>
    areAll(places, (one) => LISTED.includes(one))
      ? "add"
      : areAll(places, (one) => FIELD.test(one))
        ? "return-to-hand"
        : null,
  CATEGORY_TODECK: ({ places }) =>
    areAll(places, isReturned) ? "return-to-deck" : null,
};

const FETCHES = {
  ...{ "Duel.SelectMatchingCard": 2, "Duel.SelectTarget": 2 },
  ...{ "Duel.GetMatchingGroup": 1, "Duel.GetFirstMatchingCard": 1 },
  ...{ "Duel.GetTargetGroup": 1, "Duel.GetFieldGroup": 0 },
};
/** What is asked of cards and gives some of the same. */
const SAME =
  /^:(?:GetFirst|GetNext|Iter|Select|FilterSelect|SelectUnselect|RandomSelect|Filter|Match|Clone|GetMinGroup|GetMaxGroup)$/;
const FOUGHT =
  /^(?:Duel\.Get(?:Attacker|AttackTarget|BattleMonster|FieldCard)|:GetBattleTarget|:GetEquipTarget)$/;

/** A call by its name, with what it is asked of. `Card.IsX(c)` is `c:IsX()`, and what a call gave is called as `name()`. */
export function called({ of, method, list }) {
  if (method !== null) return { name: `:${method}`, on: of, list };
  if (of.kind === "call")
    return { name: `${called(of).name}()`, on: null, list };
  const name = (of.name ?? "?").replace(/^Auxiliary\./, "aux.");
  const [, asked] = /^(?:Card|Group|Effect)\.(\w+)$/.exec(name) ?? [];
  return asked === undefined || /^(?:Create|From|New)/.test(asked)
    ? { name, on: null, list }
    : { name: `:${asked}`, on: list[0], list: list.slice(1) };
}

/** What a name was set to before a place in a function: each value, or null where that isn't told. */
function valuesOf(name, { body, given }, before) {
  let found = [];
  const gather = (statements) => {
    const isAround = statements.some(
      ({ from, to }) => from <= before && before < to,
    );
    for (const one of statements) {
      if (one.from >= before) return;
      const index = one.names?.indexOf(name) ?? -1;
      const isOpen = one.kind === "for" && before < one.to;
      if (index >= 0 && one.values.length > 0 && one.to <= before) {
        const each = one.values.length === one.names.length;
        const value = each ? one.values[index] : null;
        if (one.kind === "set" && !one.local) found.push(value);
        else if (one.kind === "set" && isAround) found = [value];
      } else if (index >= 0 && isOpen)
        found = [one.names.length === 1 ? one.values[0] : null];
      bodiesOf(one).forEach(gather);
    }
  };
  gather(body);
  if (found.length > 0)
    return found.map((value) => value && { value, before: value.from });
  const passed = given.get(name);
  return passed === undefined ? [] : [{ ...passed, before: Infinity }];
}

/** Whether cards are put into a group after it was made, so that it isn't only what it was set to. */
function isGrown(name, body) {
  let grown = false;
  eachIn(body, (node) => {
    grown ||=
      node.kind === "call" &&
      /^(?:Merge|AddCard)$/.test(node.method) &&
      node.of.text === name;
  });
  return grown;
}

/** What is asked of the expressions of one question's function. */
export function askingOf(question, own) {
  /** Goes from a name to what it stands for, `go` being asked of each value. Undefined is that it isn't told. */
  const through = (name, { frame, before, steps }, go) => {
    if (steps === 0 || isGrown(name, frame.body)) return undefined;
    const values = valuesOf(name, frame, before);
    if (values.length === 0) return undefined;
    return values.map(
      (one) =>
        one &&
        go(one.value, {
          frame: one.frame ?? frame,
          before: one.before === Infinity ? one.value.from : one.before,
          steps: steps - 1,
        }),
    );
  };

  function placesOfCards(value, at) {
    if (value === undefined) return [];
    if (value.kind === "name") {
      const all = through(value.name, at, placesOfCards) ?? [];
      return all.some((one) => !one || one.length === 0) ? [] : all.flat();
    }
    if (value.kind !== "call") return [];
    const { name, on, list } = called(value);
    const said = value.text.match(/\bLOCATION_\w+/g);
    if (said !== null) return said;
    if (name === "Duel.GetDecktopGroup") return ["LOCATION_DECK"];
    if (FOUGHT.test(name)) return ["LOCATION_MZONE"];
    if (SAME.test(name)) return placesOfCards(on, at);
    if (["aux.Next", "aux.SelectUnselectGroup"].includes(name))
      return placesOfCards(list[0], at);
    return [];
  }

  /** Whose cards an expression has: 1 the asked one's, -1 the other's, or 0 when it isn't told. */
  function sideOf(value, at) {
    if (value === undefined) return 0;
    if (value.kind === "name") {
      const all = through(value.name, at, sideOf) ?? [0];
      return all.every((one) => one && one === all[0]) ? all[0] : 0;
    }
    if (value.kind !== "call") return 0;
    const { name, on, list } = called(value);
    if (value.text === "e:GetHandler()")
      return question.list[0]?.text === "tp" ? 1 : 0;
    if (SAME.test(name)) return sideOf(on, at);
    if (["aux.Next", "aux.SelectUnselectGroup"].includes(name))
      return sideOf(list[0], at);
    if (!Object.hasOwn(FETCHES, name)) return 0;
    const [who, ours, theirs] = list.slice(FETCHES[name]);
    const whose = person(who, at);
    if (whose === 0 || (ours?.text === "0") === (theirs?.text === "0"))
      return 0;
    return theirs.text === "0" ? whose : -whose;
  }

  /** 1 for the one who is asked, -1 for the other, or 0 when it isn't told. */
  function person(value, at) {
    const top = base(question.list[0], asker);
    const one = base(value, at);
    return one !== null && top !== null && one.name === top.name
      ? one.sign * top.sign
      : 0;
  }
  function base(value, at) {
    if (value === undefined) return null;
    const flipped = /^\(?1\s*-\s*(\w+)\)?$/.exec(value.text)?.[1];
    const name = flipped ?? (value.kind === "name" ? value.name : null);
    if (name === null) return null;
    const sign = flipped === undefined ? 1 : -1;
    const values = through(name, at, base);
    if (values === undefined) return { name, sign };
    const [only] = values;
    return values.length === 1 && only
      ? { name: only.name, sign: only.sign * sign }
      : null;
  }

  /** The names that may stand for the same card: through what a group gives of its own. */
  function namesFor(value, at) {
    if (value === undefined) return [];
    if (value.kind === "name") {
      const all = through(value.name, at, namesFor) ?? [];
      return [
        `${at.frame.path}${value.name}`,
        ...all.flatMap((one) => one ?? []),
      ];
    }
    if (value.kind !== "call") return [];
    const { name, on, list } = called(value);
    if (SAME.test(name)) return [`${value.from}`, ...namesFor(on, at)];
    return name === "aux.Next" ? namesFor(list[0], at) : [`${value.from}`];
  }

  /** The one value that a name stands for, or undefined. */
  function standsFor(value, at) {
    if (value.kind !== "name") return value;
    const all = through(value.name, at, standsFor) ?? [];
    return all.length === 1 ? (all[0] ?? undefined) : undefined;
  }

  const asker = { ...own, before: question.from, steps: 5 };
  return {
    standsFor,
    person,
    sideOf,
    placesOfCards,
    isSame: (a, at, b, there) => {
      const names = namesFor(a, at);
      return namesFor(b, there).some((name) => names.includes(name));
    },
  };
}

export const mentions = (text, names) =>
  names.size > 0 &&
  (text.match(/(?<![.:\w])[A-Za-z_]\w*/g) ?? []).some((one) => names.has(one));

/**
 * The names that are something else after a yes than after a no. What both answers come to may do another thing for each
 * of them.
 */
export function changedBy(yes, no, question) {
  const changed = new Set();
  const isIn = ({ from, to }) => from <= question.from && question.to <= to;
  for (const [mine, others] of [
    [yes.sets, no.sets],
    [no.sets, yes.sets],
  ])
    for (const [key, { name, value, known, local }] of mine) {
      const other = others.get(key);
      if (
        other === undefined
          ? !local
          : other.known !== known ||
            isIn(value) ||
            mentions(value.text, changed)
      )
        changed.add(name);
    }
  return changed;
}

const isEmpty = (list) => list.length === 0;

/** What a question's yes does, followed through the function that asks it, or null. */
function followed(question, { functions, own }) {
  const within = functionOf(functions, question);
  if (within === undefined) return null;
  const yes = follow(within, question, true, own);
  const no = follow(within, question, false, own);
  const only = (mine, others) =>
    [...mine].filter(([key]) => !others.has(key)).map(([, one]) => one);
  const mine = only(yes.calls, no.calls);
  const others = only(no.calls, yes.calls);
  const both = [...yes.calls]
    .filter(([key]) => no.calls.has(key))
    .map(([, one]) => one);

  const changed = changedBy(yes, no, question);
  const depends = (node) =>
    mentions(node.text, changed) ||
    (node.from <= question.from && question.to <= node.to);
  const isKnown = ({ call }) =>
    call === question || isHarmless(called(call).name);
  if (both.some((one) => !isKnown(one) && depends(one.call))) return null;
  if ([...yes.tests].some(([key, test]) => no.tests.has(key) && depends(test)))
    return null;

  const frame = { path: "", given: new Map(), body: within.body };
  const asking = askingOf(question, { frame });
  const told = wordOf(mine, yes.sets, asking);
  // It is given back that a destruction is replaced, and that is all it comes to.
  const back = only(yes.leaves, no.leaves);
  if (told.hints.includes(FOR_A_REPLACEMENT))
    return told.word !== null &&
      others.every(isKnown) &&
      back.length === 1 &&
      back[0][0]?.text === "true"
      ? "replace-destruction"
      : null;
  if (!others.every(isKnown)) return null;
  if (others.some(({ call }) => called(call).name === "Duel.SetOperationInfo"))
    return null;
  // A yes that finds nothing to do may stop there. One that always leaves, that gives something back, or that skips what
  // comes after either answer does more than its deed.
  if (
    back.length > 0 &&
    !(yes.ends && back.every(isEmpty) && both.every(isKnown))
  )
    return null;
  if (!only(no.leaves, yes.leaves).every(isEmpty)) return null;
  if ([...yes.leaves].some(([, values]) => values.some(depends))) return null;
  return told.word;
}

/** The one thing that these calls do, or null, with what they say that they pick for. */
function wordOf(calls, sets, asking) {
  const hints = calls.flatMap(
    ({ call }) => call.text.match(/\bHINTMSG_\w+/g) ?? [],
  );
  const none = { word: null, hints };
  const at = ({ call, frame }) => ({ frame, before: call.from, steps: 5 });
  const effects = effectsMade(sets);
  const effectOf = (value, frame) =>
    value?.kind === "name"
      ? effects.get(`${frame.path}${value.name}`)
      : undefined;

  const deeds = [];
  const put = [];
  const infos = [];
  const later = [];
  for (const one of calls) {
    const { call, frame } = one;
    const { name, on, list } = called(call);
    if (/REASON_COST\b/.test(call.text)) return none;
    if (Object.hasOwn(DONE, name)) {
      const word = DONE[name].word({
        ...{ call, list, hints },
        isAsked: (value) => asking.person(value, at(one)) === 1,
        isOther: (value) => asking.person(value, at(one)) === -1,
        places: (value) => asking.placesOfCards(value, at(one)),
        standsFor: (value) => asking.standsFor(value, at(one)),
      });
      if (word === null) return none;
      deeds.push({
        ...{ word, card: list[DONE[name].card], to: list[0], at: at(one) },
        isXyz: /^SUMMON_TYPE_XYZ$/.test(list[1]?.text),
      });
    } else if (Object.hasOwn(PUTS, name)) {
      const [code, value] = PUTS[name];
      put.push({
        ...{ codes: [code], values: value === null ? [] : [list[value]] },
        ...{ types: ["EFFECT_TYPE_SINGLE"], card: on, at: at(one) },
      });
    } else if (name === ":RegisterEffect") {
      const effect = effectOf(list[0], frame);
      if (effect === undefined) return none;
      put.push({ ...effect, effect, card: on, at: at(one) });
    } else if (SETTER.test(name)) {
      const effect = effectOf(on, frame);
      const isNew =
        on?.kind === "call" &&
        /^(?::RegisterFlagEffect|:Clone|Effect\.CreateEffect)$/.test(
          called(on).name,
        );
      if (effect === undefined && !isNew) return none;
      const said = { ":SetCode": "codes", ":SetType": "types" }[name];
      if (said !== undefined) effect?.[said].push(list[0]?.text);
      else if (name === ":SetValue") effect?.values.push(list[0]);
    } else if (name === "Duel.SetOperationInfo") infos.push({ list, one });
    else if (
      ["Duel.NegateRelatedChain", ":CancelToGrave", ":SetMaterial"].includes(
        name,
      )
    )
      later.push({ name, card: on ?? list[0], at: at(one) });
    else if (!isHarmless(name)) return none;
  }
  const lasting = put.map((one) => ({
    ...one,
    ...(one.effect === undefined ? {} : settled(one.effect)),
  }));

  // What an Xyz Monster is Summoned with is attached to it on the way.
  const isMaterial = ({ word, to, at: there }) =>
    word === "attach" &&
    deeds.some(
      ({ card, isXyz, at: other }) =>
        isXyz && asking.isSame(card, other, to, there),
    );
  const words = new Set(
    deeds.filter((one) => !isMaterial(one)).map(({ word }) => word),
  );
  let word = null;
  if (words.size === 1) {
    [word] = words;
    const detail = Object.hasOwn(DETAILS, word) ? DETAILS[word] : null;
    const isDone = (card, there) =>
      deeds.some((deed) => asking.isSame(deed.card, deed.at, card, there));
    if (
      !lasting.every(
        ({ codes, types, card, at: there }) =>
          detail !== null &&
          codes.length > 0 &&
          codes.every((code) => detail.test(code)) &&
          types.every(
            (type) =>
              type === "EFFECT_TYPE_SINGLE" ||
              (word === "equip" && type === "EFFECT_TYPE_EQUIP"),
          ) &&
          isDone(card, there),
      )
    )
      return none;
    if (!later.every(({ card, at: there }) => isDone(card, there))) return none;
  } else if (words.size === 0 && lasting.length > 0) {
    word = changeOf(lasting, asking);
    if (
      word !== "negate"
        ? later.length > 0
        : later.some(({ name }) => name !== "Duel.NegateRelatedChain")
    )
      return none;
  } else if (words.size > 1 || later.length > 0) return none;

  if (infos.length > 0) {
    const [{ list, one }] = infos;
    const kind = list[1]?.text;
    const said =
      infos.length === 1 && Object.hasOwn(TOLD, kind)
        ? TOLD[kind]({ places: asking.placesOfCards(list[2], at(one)) })
        : null;
    if (said === null || (word !== null && word !== said)) return none;
    word = said;
  }
  const isFor = (hint) =>
    !Object.hasOwn(PICKS, hint) || PICKS[hint].includes(word);
  return word !== null && hints.every(isFor) ? { word, hints } : none;
}

/** The effects that are made after the question, by the name each has in its function. */
function effectsMade(sets) {
  const found = new Map();
  for (const { name, value, frame } of sets.values()) {
    if (value.kind !== "call") continue;
    const { name: made, on } = called(value);
    const key = `${frame.path}${name}`;
    const from =
      made === ":Clone" && on.kind === "name"
        ? found.get(`${frame.path}${on.name}`)
        : undefined;
    if (made !== "Effect.CreateEffect" && from === undefined) continue;
    if (!found.has(key))
      found.set(key, { from, codes: [], types: [], values: [] });
  }
  return found;
}
/** What was said of an effect. A copy has what was said of the first, where nothing else was. */
function settled({ from, ...said }) {
  if (from === undefined || from === said) return said;
  const first = settled(from);
  return Object.fromEntries(
    Object.entries(said).map(([key, list]) => [
      key,
      list.length > 0 ? list : first[key],
    ]),
  );
}

/** The one thing that lasting effects change, or null. */
function changeOf(lasting, asking) {
  const kinds = new Set();
  for (const { codes, types } of lasting) {
    if (codes.length === 0) return null;
    if (types.some((type) => type !== "EFFECT_TYPE_SINGLE")) return null;
    for (const code of codes)
      kinds.add(Object.keys(LASTING).find((one) => LASTING[one].test(code)));
  }
  const all = [...kinds].sort().join();
  if (all === "negate")
    return lasting.every(({ card, at }) => asking.sideOf(card, at) === -1)
      ? "negate"
      : null;
  if (all === "level") return "level";
  if (all === "atk,def") return "change-atk-def";
  if (all !== "atk") return null;
  const isGain = lasting.every(
    ({ codes, values, card, at }) =>
      codes.every((code) => code === "EFFECT_UPDATE_ATTACK") &&
      values.length > 0 &&
      values.every((value) => value?.kind === "value" && value.value > 0) &&
      asking.sideOf(card, at) === 1,
  );
  return isGain ? "gain-atk" : "change-atk";
}

/**
 * The script as a tree, with its own functions by name, or null when it can't be read as one. `questions` has each call
 * of `asks`, by where it begins.
 */
export function readTree(text, asks = ASKS) {
  let tree;
  try {
    tree = treeOf(text);
  } catch {
    return null;
  }
  const own = new Map();
  const questions = new Map();
  const look = (body) =>
    eachIn(body, (node) => {
      if (node.kind === "set")
        node.names.forEach((name, index) => {
          const value = node.values[index];
          // A name that is used twice could be either.
          if (value?.kind === "function")
            own.set(name, own.has(name) ? null : value);
        });
      if (node.kind === "call" && asks.includes(node.of?.name))
        questions.set(node.from, node);
    });
  look(tree.body);
  tree.functions.forEach(({ body }) => look(body));
  return { functions: tree.functions, own, questions };
}

// ------------------------------------------------------------- both

/**
 * What a yes does, by the place of the question's words in the card's own list. `code` is the number the script is for.
 * A place has a word only when every question in its words says the same one.
 */
export function yesesOf(code, script) {
  const text = withoutComments(script);
  const words = wordsIn(text);
  const plain = plainYeses({ text, words });
  let tree;
  const found = new Map();
  for (const { name, index, list } of callsIn(text, words, 0, words.length)) {
    if (!ASKS.includes(name)) continue;
    const place = placeOf(code, list[name === ASKS[0] ? 1 : 2]);
    if (place === undefined) {
      // Another card's words. A place that is worked out could be any.
      if (/^(?:aux|Auxiliary)\.Stringid\(\d+,\s*\d+\)$/.test(list.at(-1)))
        continue;
      return new Map();
    }
    if (place === null) continue;
    let word = plain.get(index) ?? null;
    if (word === null) {
      if (tree === undefined) tree = readTree(text);
      const question = tree?.questions.get(words[index].at);
      if (question !== undefined) word = followed(question, tree);
    }
    found.set(
      place,
      found.has(place) && found.get(place) !== word ? null : word,
    );
  }
  return new Map([...found].filter(([, word]) => word !== null));
}
