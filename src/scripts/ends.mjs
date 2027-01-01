// Which choices between two of a card's own words are between the top and the bottom of a Deck, read from its script. The
// function that asks is followed for each answer, and a choice is told only when the first is surely the top and the second
// surely the bottom: a choice with no word is better than one with the two the wrong way round.
import { placeOf } from "./effects.mjs";
import { withoutComments } from "./lua.mjs";
import { follow, functionOf } from "./paths.mjs";
import { bodiesOf, eachIn } from "./tree.mjs";
import {
  askingOf,
  called,
  changedBy,
  isHarmless,
  mentions,
  readTree,
} from "./yes.mjs";

const PLAIN = "Duel.SelectOption";
/** It offers the same words, each with whether it may be chosen, and isn't read. */
const WITH_TESTS = "Duel.SelectEffect";
const [TOP, BOTTOM] = [0, 1];

/** The calls that put a card at a place of a Deck. Each has that place, or where among what it is given the place is. */
const PLACES = {
  "Duel.SendtoDeck": { at: 2 },
  "Duel.MoveSequence": { at: 1 },
  "Duel.MoveToDeckTop": { end: TOP },
  "Duel.MoveToDeckBottom": { end: BOTTOM },
};
/** What is harmless to a yes, but not to where a card is, to which card a name stands for, or when it isn't followed. */
const UNSETTLES =
  /^(?:Duel\.Shuffle(?:Deck|Extra)|:(?:Match|Merge|Sub|AddCard|RemoveCard|Remove|Clear|DeleteGroup|ForEach))$/;
const isSafe = ({ call }) => {
  const { name } = called(call);
  return isHarmless(name) && !UNSETTLES.test(name);
};
const isPlacing = ({ call }) => Object.hasOwn(PLACES, called(call).name);
/** What changes the order of a Deck after a card was placed in it. */
const isMixing = ({ call }) =>
  /^Duel\.S(?:huffle|ort)Deck/.test(called(call).name);

const only = (mine, others) =>
  [...mine].filter(([key]) => !others.has(key)).map(([, one]) => one);
const isAround = ({ from, to }, question) =>
  from <= question.from && question.to <= to;

/**
 * Every call on the way to the question in its function, or null when the question is in a loop, and so may come again
 * after anything that is in it.
 */
function before(body, question) {
  const found = [];
  const gather = (nodes) =>
    eachIn(nodes, (node) => {
      if (node.kind === "call" && node.of !== undefined && node !== question)
        found.push(node);
    });
  const index = body.findIndex((one) => isAround(one, question));
  gather(body.slice(0, index));
  const one = body[index];
  if (["for", "while", "repeat"].includes(one.kind)) return null;
  const isInBody = (list) => list.some((part) => isAround(part, question));
  const inner = bodiesOf(one).find(isInBody);
  if (one.kind === "if") {
    const asks = one.parts.findIndex(
      ({ test, body: then }) =>
        then === inner || (test !== null && isAround(test, question)),
    );
    const tests = one.parts.slice(0, asks + 1).map(({ test }) => test);
    gather(tests.filter((test) => test !== null));
  } else if (inner === undefined) gather([one]);
  if (inner === undefined) return found;
  const more = before(inner, question);
  return more && [...found, ...more];
}

/** Whether a question's first answer surely puts a card on top of a Deck, and its second the same one at the bottom. */
function isBetweenEnds(question, { functions, own }) {
  const within = functionOf(functions, question);
  if (within === undefined) return false;
  // What its caller does afterwards isn't followed.
  const name = [...own].find(([, one]) => one === within)?.[0];
  if (name !== undefined && isCalled(name, functions)) return false;

  const [top, bottom] = [TOP, BOTTOM].map((answer) =>
    follow(within, question, answer, own),
  );
  const first = only(top.calls, bottom.calls);
  const second = only(bottom.calls, top.calls);
  const both = [...top.calls].filter(([key]) => bottom.calls.has(key));
  const placed = [first, second].map((list) => list.filter(isPlacing));
  const shared = both.filter(([, one]) => isPlacing(one));

  if (![...first, ...second].every((one) => isPlacing(one) || isSafe(one)))
    return false;
  if (both.some(([, one]) => isMixing(one))) return false;
  const places = [...placed[0], ...placed[1], ...shared.map(([, one]) => one)];
  if (!isTheOnlyChange(top, bottom, question, places)) return false;

  const frame = { path: "", given: new Map(), body: within.body };
  const asking = askingOf(question, { frame });
  const cardOf = ({ call, frame: inner }) => {
    const at = { frame: inner, before: call.from, steps: 5 };
    return { value: resolved(called(call).list[0], at, asking), at, call };
  };

  if (shared.length === 1 && placed.flat().length === 0) {
    const [[key, one]] = shared;
    return (
      endOf(one) === TOP &&
      endOf(bottom.calls.get(key)) === BOTTOM &&
      isInDeck(cardOf(one), asking)
    );
  }
  if (shared.length > 0 || placed[1].length !== 1) return false;
  const [down] = placed[1];
  if (endOf(down) !== BOTTOM) return false;
  if (placed[0].length === 1) {
    const [up] = placed[0];
    const cards = [cardOf(up), cardOf(down)];
    return (
      endOf(up) === TOP &&
      isSameCard(...cards.map(({ value }) => value)) &&
      cards.every((card) => isInDeck(card, asking))
    );
  }
  return (
    placed[0].length === 0 &&
    both.every(([, one]) => isSafe(one)) &&
    isOnTop(cardOf(down), within.body, question, asking)
  );
}

/** Whether a card surely is the top one of a Deck when the question comes: fetched as that, and nothing moved since. */
function isOnTop({ value, at }, body, question, asking) {
  if (value?.kind !== "call" || at.frame.path !== "") return false;
  const { name, on } = called(value);
  const fetched =
    name === ":GetFirst"
      ? resolved(on, { ...at, before: value.from }, asking)
      : value;
  if (fetched?.kind !== "call") return false;
  const { name: fetch, list } = called(fetched);
  if (fetch !== "Duel.GetDecktopGroup" || list[1]?.value !== 1) return false;
  return (
    before(body, question)?.every(
      (call) => call.from < fetched.to || isSafe({ call }),
    ) ?? false
  );
}

/** Where a call puts its card: 0, 1, or anything else when that isn't known. */
const endOf = ({ call, values }) => {
  const { at, end } = PLACES[called(call).name];
  return end ?? values[at];
};

/** Whether nothing else than these calls is another for the other answer. */
function isTheOnlyChange(top, bottom, question, places) {
  const changed = changedBy(top, bottom, question);
  const depends = (node) => {
    // What a placing call is given is told by its place.
    const rest = places.reduce(
      (text, { call }) => text.replace(call.text, ""),
      node.text,
    );
    return (
      mentions(rest, changed) ||
      (isAround(node, question) && rest.includes(question.text))
    );
  };
  return (
    ![...top.calls].some(
      ([key, one]) =>
        bottom.calls.has(key) && !isSafe(one) && depends(one.call),
    ) &&
    ![...top.tests].some(
      ([key, test]) => bottom.tests.has(key) && depends(test),
    ) &&
    [top, bottom].every(({ leaves }) =>
      [...leaves].every(([, values]) => values.length === 0),
    )
  );
}

/** What a card's expression stands for, or undefined when it may be one of several. */
function resolved(value, at, asking) {
  if (value?.kind !== "name") return value;
  return asking.standsFor(value, at);
}

const isHandler = (value) => value.text === "e:GetHandler()";
/** Whether two expressions are surely the same card: one that was fetched once, or the card whose effect it is. */
const isSameCard = (one, other) =>
  one !== undefined &&
  other !== undefined &&
  (one === other || (isHandler(one) && isHandler(other)));

/** Whether what a call puts somewhere ends in a Deck: a place on the field is a number, too. */
const isInDeck = ({ call, at }, asking) => {
  const { name, list } = called(call);
  if (name !== "Duel.MoveSequence") return true;
  const from = asking.placesOfCards(list[0], at);
  return from.length > 0 && from.every((one) => one === "LOCATION_DECK");
};

/** Whether a question's function is also called by its name. */
function isCalled(name, functions) {
  let found = false;
  for (const { body } of functions)
    eachIn(body, (node) => {
      found ||= node.kind === "call" && node.of?.name === name;
    });
  return found;
}

/**
 * The pairs of choices that are the top and the bottom of a Deck, each as `first,second`, the places of their words in the
 * card's own list, in the order offered. `code` is the number the script is for. A pair is there only when every question
 * with its words is sure.
 */
export function endsOf(code, script) {
  const text = withoutComments(script)
    .replace(/\bSEQ_DECKTOP\b/g, `${TOP}`)
    .replace(/\bSEQ_DECKBOTTOM\b/g, `${BOTTOM}`);
  const found = new Map();
  if (!text.includes(PLAIN)) return new Set();
  const tree = readTree(text, [PLAIN, WITH_TESTS]);
  if (tree === null) return new Set();
  const note = (places, sure) => {
    const key = places.join();
    found.set(key, sure() && found.get(key) !== false);
  };
  for (const question of tree.questions.values()) {
    const offered = question.list.slice(1);
    if (question.of.name === WITH_TESTS) {
      const places = offered.map((one) =>
        one.kind === "table" ? placeOf(code, one.values[1]?.text) : undefined,
      );
      if (places.includes(undefined)) return new Set();
      places.forEach((first, index) =>
        places.slice(index + 1).forEach((second) => {
          note([first, second], () => false);
        }),
      );
      continue;
    }
    const places = offered.map((one) => placeOf(code, one.text));
    // The last may be a list that is worked out, with any words in it.
    if (places.at(-1) === undefined) return new Set();
    if (places.length !== 2 || places.some((one) => typeof one !== "number"))
      continue;
    note(places, () => isBetweenEnds(question, tree));
  }
  return new Set([...found].filter(([, sure]) => sure).map(([key]) => key));
}
