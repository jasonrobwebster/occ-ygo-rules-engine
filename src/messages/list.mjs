// The written list, as data: every message, question, event and error that may cross between an app and this program.
// MESSAGES.md says the same in words. A change here is a new VERSION, unless this one already allows it.
import { cardsOf } from "./setup.mjs";
import {
  also,
  anyOf,
  byKey,
  count,
  fits,
  flag,
  is,
  listOf,
  mapOf,
  matching,
  nullOr,
  number,
  object,
  oneOf,
  text,
} from "./shapes.mjs";

export const VERSION = 7;
/** The version of a kept game, which apps hold on to for years. It goes up only when the shape of one changes. */
export const KEPT_VERSION = 1;

/** The most of each thing in one message. */
export const CAPS = {
  /** Cards in one list of a set-up. */
  list: 100,
  /** Ids in one answer. A question that counts repeats an id. */
  ids: 200,
  /** Answers in a kept game. */
  answers: 5000,
  /** Characters in a handle. */
  handle: 64,
  /** Characters in the id of a choice. */
  choice: 200,
  /** Passcodes in one `check` or `effects`: more than two seats' cards come to in any real game. */
  codes: 600,
  /** Anything the program lists by itself, such as cards on a board. */
  many: 10_000,
  /** Bytes in one file: 16 MB. */
  bytes: 1 << 24,
};

/** What a handle begins with when the program made it: a token's, or a hidden card's. The app's own never do. */
export const MADE = "~";

export const ZONES = [
  ...["deck", "hand", "extra", "mz", "emz", "st", "fz"],
  ...["gy", "banished", "under"],
];
/** The zones a card may be in place in at the start, with how many slots a seat has of each. */
export const PLACED = { mz: 5, st: 5, fz: 1, gy: 1 };
export const PHASES = ["draw", "standby", "main1", "battle", "main2", "end"];
export const ATTRIBUTES = [
  ...["dark", "divine", "earth", "fire", "light", "water", "wind"],
];
/** What a move, or an answer, does. */
export const DOES = [
  ...["normal-summon", "tribute-summon", "flip-summon", "special-summon"],
  ...["synchro-summon", "xyz-summon", "link-summon", "pendulum-summon"],
  ...["set", "change-position", "activate", "activate-effect", "attack"],
];
/** How a monster was Summoned. */
export const HOWS = [
  ...["normal", "tribute", "flip", "special", "ritual", "fusion"],
  ...["synchro", "xyz", "link", "pendulum"],
];
/** Why a card moved. */
export const REASONS = [
  ...["cost", "effect", "battle", "rule", "destroy", "tribute"],
  ...["discard", "material", "summon", "return"],
];
/**
 * What a question picks for, what a yes does, or what a choice is between. This list may grow with no new VERSION: an app takes a word it doesn't
 * know as null.
 */
export const WHYS = [
  ...["tribute", "discard", "material", "target", "zone"],
  ...["add", "special-summon", "to-gy", "banish", "destroy", "set"],
  ...["return-to-deck", "return-to-hand", "equip"],
  // Only for a yes-or-no.
  ...["draw", "negate", "activate-now", "replace-destruction"],
  ...["normal-summon", "fusion-summon", "position", "attach", "place"],
  ...["damage", "gain-lp", "gain-atk", "change-atk", "change-atk-def"],
  ...["level", "control", "counter"],
  // Only for a choice between two effects.
  "top-or-bottom",
];
/** The values of a position question. */
export const POSITIONS = ["atk", "atk-down", "def", "def-down"];
/** How a card's effect is activated. */
export const EFFECT_KINDS = [
  "trigger",
  "quick",
  "ignition",
  "activate",
  "flip",
];
/** What a card's effect does. */
export const EFFECT_DOES = [
  ...["to-hand", "search", "special-summon", "fusion-summon"],
  ...["normal-summon", "token", "to-gy", "mill", "discard", "tribute"],
  ...["banish", "destroy", "draw", "negate", "to-deck", "to-extra"],
  ...["leave-gy", "set", "equip", "control", "position", "atk", "def"],
  ...["level", "counter", "damage", "gain-lp", "coin", "die"],
];
/** What sets a card's effect off. */
export const EFFECT_ON = [
  ...["normal-summoned", "special-summoned", "flip-summoned", "flipped"],
  ...["summoning", "set", "sent-to-gy", "left-gy", "banished"],
  ...["added-to-hand", "drawn", "discarded", "returned-to-deck", "tributed"],
  ...["used-as-material", "destroyed", "battle-destroyed"],
  ...["destroys-by-battle", "left-field", "chaining", "targeted"],
  ...["attack-declared", "attacked", "battle", "battle-damage", "damaged"],
  ...["gained-lp", "position-changed", "control-changed", "equipped", "phase"],
];
/** Where a card's effect works from. */
export const EFFECT_FROM = [
  ...["hand", "field", "gy", "banished", "extra", "scale"],
];
/** What a card's effect costs, when that is the card itself. */
export const EFFECT_COSTS = ["banish", "discard", "tribute"];

// ------------------------------------------------------------- small parts

const seat = fits((v) => v === 0 || v === 1, "isn't seat 0 or 1");
const word = text(CAPS.handle);
const handle = word;
const ownHandle = also(
  word,
  (v) => !v.startsWith(MADE),
  `begins with ${MADE}, which is kept for the program's own`,
);
const choiceId = text(CAPS.choice);
const isCode = (v) => Number.isSafeInteger(v) && v > 0 && v <= 0xffffffff;
const code = fits(isCode, "isn't a passcode");
const codeKey = fits(
  (v) => /^[1-9]\d*$/.test(v) && isCode(Number(v)),
  "has a key that isn't a passcode",
);
/** The kind of a counter is the engine's own number for it. */
const kindKey = matching(/^\d{1,10}$/, "has a key that isn't a counter's kind");
const kind = fits((v) => kindKey(String(v)) === null, "isn't a counter's kind");
const hash = matching(/^[0-9a-f]{64}$/, "isn't 64 hex digits");
/** The worker file's name, which is all an app needs to start that very file again. */
const program = matching(
  /^worker\.[0-9a-f]{64}\.js$/,
  "isn't the name of a worker file",
);
/** A data file's name, as it lies beside the worker file. The app makes an address of nothing else. */
const fileName = matching(
  /^(?:(?:cards\/|index\/|release\.|shared\.)[0-9a-f]{64}\.json|engine\.[0-9a-f]{64}\.wasm)$/,
  "isn't the name of a data file",
);
const bytes = fits(
  (v) => v instanceof ArrayBuffer && v.byteLength <= CAPS.bytes,
  "isn't bytes, or too many",
);
const pose = nullOr(oneOf(["atk", "def"]));
const race = matching(
  /^[a-z]{1,20}(-[a-z]{1,20}){0,3}$/,
  "isn't a type's name",
);
const many = (shape, least) => listOf(shape, CAPS.many, least);
const different = (list) => new Set(list).size === list.length;

const place = also(
  object({
    zone: oneOf(ZONES),
    seat,
    slot: count,
    order: count,
    host: nullOr(handle),
  }),
  ({ zone, host }) => (zone === "under") === (host !== null),
  "has a host only for a card under another",
);
/** The words of an effect: the place in that card's own list, or with the code 0 in the engine's. The app looks them up. */
const oneEffect = object({
  code: fits((v) => v === 0 || isCode(v), "isn't a passcode or 0"),
  text: count,
});
const effect = nullOr(oneEffect);
const someOf = (words) => listOf(oneOf(words), words.length);
/** What a card's script says of one of its effects. */
const effectFacts = object({
  text: nullOr(count),
  kind: oneOf(EFFECT_KINDS),
  does: someOf(EFFECT_DOES),
  on: someOf(EFFECT_ON),
  from: someOf(EFFECT_FROM),
  own: flag,
  cost: nullOr(oneOf(EFFECT_COSTS)),
  targets: flag,
});

// ------------------------------------------------------------- a game

const SEATS = [0, 1];
const pile = listOf(object({ id: ownHandle, code }), CAPS.list);
/** The engine drops a card that it can't put somewhere, and says nothing. So all of this is looked at here. */
const placedCard = [
  [({ zone, slot }) => slot < PLACED[zone], "has a slot that its zone hasn't"],
  [
    ({ zone, pose: how }) => (zone === "mz") === (how !== null),
    "has a pose outside a Monster Zone, or none in one",
  ],
  [
    ({ up, pose: how }) => up || how !== "atk",
    "is a face-down monster that isn't in def",
  ],
  [({ zone, up }) => up || zone !== "gy", "is face-down in the GY"],
].reduce(
  (shape, [test, what]) => also(shape, test, what),
  object({
    id: ownHandle,
    code,
    zone: oneOf(Object.keys(PLACED)),
    slot: count,
    up: flag,
    pose,
  }),
);
const field = also(
  listOf(placedCard, CAPS.list),
  (cards) =>
    different(
      cards
        .filter(({ zone }) => zone !== "gy")
        .map(({ zone, slot }) => `${zone} ${slot}`),
    ),
  "has two cards in one zone",
);
const setup = also(
  object({
    seed: also(hash, (v) => /[^0]/.test(v), "is all zeros"),
    sees: also(listOf(seat, 2, 1), different, "names a seat twice"),
    seats: listOf(
      object({ hand: pile, deck: pile, extra: pile }, { field }),
      2,
      2,
    ),
  }),
  ({ seats }) => different(seats.flatMap(cardsOf).map(({ id }) => id)),
  "uses a handle twice",
);
const ids = listOf(choiceId, CAPS.ids);
const played = { auto: flag, sum: word };
const kept = also(
  object({
    v: is(KEPT_VERSION),
    program,
    setup,
    files: object({ shared: hash, cards: mapOf(codeKey, hash, CAPS.many) }),
    answers: listOf(
      anyOf(object({ code, ...played }), object({ ids, ...played })),
      CAPS.answers,
    ),
    at: count,
    responds: flag,
    passing: nullOr(object({ turn: count, cards: many(handle) })),
  }),
  ({ at, answers }) => at <= answers.length,
  "is at an answer it doesn't have",
);

const token = object({
  name: text(200),
  attribute: nullOr(oneOf(ATTRIBUTES)),
  race: nullOr(race),
  level: count,
  atk: number,
  def: number,
});
const card = object({
  id: handle,
  code: nullOr(code),
  owner: seat,
  place,
  up: flag,
  pose,
  atk: nullOr(number),
  def: nullOr(number),
  level: nullOr(count),
  counters: mapOf(kindKey, count, CAPS.many),
  equip: nullOr(handle),
  scale: nullOr(count),
  token: nullOr(token),
});
const board = also(
  object({
    turn: count,
    seat,
    phase: oneOf(PHASES),
    lp: listOf(count, 2, 2),
    cards: many(card),
    chain: many(object({ link: count, id: handle, negated: flag })),
  }),
  ({ cards }) => different(cards.map(({ id }) => id)),
  "has two cards under one handle",
);

// ------------------------------------------------------------- questions

const move = object({
  id: choiceId,
  do: oneOf(DOES),
  card: nullOr(handle),
  effect,
});
const PICK = {
  id: choiceId,
  card: nullOr(handle),
  code: nullOr(code),
  place: nullOr(place),
};
const pick = object(PICK);
const zoneChoice = object({ id: choiceId, place });
const amount = object({ ...PICK, max: count });
/** What an `options` choice's value is, by the question's `as`. */
export const VALUES = {
  "yes-no": flag,
  effect,
  position: oneOf(POSITIONS),
  race,
  attribute: oneOf(ATTRIBUTES),
  number,
  list: number,
};
const options = (value) => many(object({ id: choiceId, value }), 1);

const asked = (kindOf, keys) =>
  object({
    kind: is(kindOf),
    seat,
    card: nullOr(handle),
    why: nullOr(oneOf(WHYS)),
    ...keys,
  });
/** The effect that a question inside one belongs to. */
const of = effect;
/** Every question, by its `kind`. */
export const QUESTIONS = {
  open: asked("open", {
    moves: many(move),
    phases: listOf(object({ id: oneOf(["battle", "main2", "end"]) }), 3),
  }),
  respond: asked("respond", {
    moves: many(move),
    pass: flag,
    link: count,
    trigger: flag,
  }),
  cards: asked("cards", {
    of,
    more: flag,
    choices: many(pick),
    min: count,
    max: count,
    ordered: flag,
    done: flag,
    total: nullOr(
      object({
        need: number,
        exact: flag,
        values: mapOf(choiceId, listOf(number, 2, 1), CAPS.many),
      }),
    ),
  }),
  zones: asked("zones", { of, choices: many(zoneChoice), count }),
  options: anyOf(
    ...Object.entries(VALUES).map(([as, value]) =>
      asked("options", {
        of,
        // Only a yes-or-no can be a trigger's.
        trigger: as === "yes-no" ? flag : is(false),
        as: is(as),
        code: nullOr(code),
        effect,
        choices: options(value),
        count,
      }),
    ),
  ),
  amounts: asked("amounts", { of, choices: many(amount), need: count }),
  name: asked("name", { of, code: nullOr(code) }),
  waiting: asked("waiting", {}),
  over: asked("over", { winner: nullOr(seat) }),
};
const question = also(
  byKey("kind", QUESTIONS),
  (q) =>
    different(
      [...(q.moves ?? []), ...(q.phases ?? []), ...(q.choices ?? [])].map(
        ({ id }) => id,
      ),
    ),
  "has two choices with one id",
);
/** A choice of whichever question would follow a move. */
const nextChoice = anyOf(
  pick,
  move,
  zoneChoice,
  amount,
  ...Object.values(VALUES).map((value) => object({ id: choiceId, value })),
);

// ------------------------------------------------------------- events

const event = (t, keys = {}) => [t, object({ t: is(t), ...keys })];
const handles = many(handle);
const place0 = nullOr(place);
/** Every event, by its `t`. */
export const EVENTS = Object.fromEntries([
  event("move", {
    id: handle,
    from: place0,
    to: place0,
    up: flag,
    pose,
    made: flag,
    why: listOf(oneOf(REASONS), REASONS.length),
  }),
  event("draw", { seat, ids: handles }),
  event("shuffle", { seat, zone: oneOf(ZONES) }),
  event("reveal", { ids: handles }),
  event("summon", { id: handle, how: oneOf(HOWS), materials: handles }),
  event("set", { id: handle }),
  event("turn-over", { id: handle, up: flag, pose }),
  event("swap", { ids: handles }),
  event("activate", { id: handle, link: count, seat, place, effect }),
  event("resolve", { link: count }),
  event("negated", { link: count, what: oneOf(["activation", "effect"]) }),
  event("target", { link: count, ids: handles }),
  event("chain-end"),
  event("stats", {
    id: handle,
    atk: nullOr(number),
    def: nullOr(number),
    level: nullOr(count),
  }),
  event("counter", { id: handle, kind, change: number }),
  event("equip", { id: handle, to: nullOr(handle) }),
  event("lp", {
    seat,
    change: number,
    why: oneOf(["damage", "pay", "gain", "set"]),
  }),
  event("attack", { id: handle, to: nullOr(handle) }),
  event("coin", { seat, results: many(oneOf([0, 1])) }),
  event("die", { seat, results: many(oneOf([1, 2, 3, 4, 5, 6])) }),
  event("random", { ids: handles }),
  event("phase", { to: oneOf(PHASES) }),
  event("turn", { seat, turn: count }),
  event("win", { seat: nullOr(seat) }),
  event("unread", { what: word }),
  event("corrected", {
    what: word,
    card: nullOr(card),
    seat: nullOr(object({ seat, lp: count })),
  }),
]);
const group = object({
  answer: count,
  step: count,
  begins: flag,
  by: object({
    seat,
    auto: flag,
    do: nullOr(oneOf(DOES)),
    card: nullOr(handle),
  }),
  events: many(byKey("t", EVENTS)),
});

// ------------------------------------------------------------- the messages

const game = word;
const n = count;
const message = (t, ...forms) => [
  t,
  anyOf(...forms.map((keys) => object({ t: is(t), ...keys }))),
];
const ask = (t, ...forms) =>
  message(t, ...forms.map((keys) => ({ id: count, ...keys })));

/** From the app to the program. */
export const ASKS = Object.fromEntries([
  ask(
    "hello",
    { v: is(VERSION), release: hash, files: is("app") },
    { v: is(VERSION), release: hash },
  ),
  // It answers a `want`, so it has no id of its own.
  message("file", { name: fileName, bytes: nullOr(bytes) }),
  ask("check", { codes: listOf(code, CAPS.codes) }),
  // An answer, and an opening, is told by the key it has. The more usual one is last, since what is wrong is told of it.
  ask("open", { game, kept }, { game, setup }),
  ask("answer", { game, n, code }, { game, n, ids }),
  ask("look", { game, n, move: choiceId }),
  ask("effects", { game, codes: listOf(code, CAPS.codes) }),
  ask("back", { game, n, to: count }, { game, n }),
  ask("undo", { game, n }),
  ask("redo", { game, n }),
  ask("go", { game, n, step: count }),
  ask("respond", { game, n, on: flag }),
  ask("pass", { game, n, on: flag }),
  ask("close", { game }),
]);

const cant = many(
  object({ code, why: oneOf(["unknown", "no-script", "token"]) }),
);
/** Every error, by its `why`, with what else it has. */
export const ERRORS = Object.fromEntries(
  Object.entries({
    version: {},
    order: {},
    shape: {},
    cards: { cant },
    refused: {},
    stale: {},
    hung: {},
    files: { codes: many(code) },
    differs: { answer: count },
    engine: {},
  }).map(([why, more]) => [
    why,
    object(
      {
        t: is("error"),
        game: nullOr(game),
        why: is(why),
        words: text(500),
        ...more,
      },
      { re: count },
    ),
  ]),
);

/** The positions a monster may choose from: none, or two or more. */
const toChoose = also(
  listOf(oneOf(POSITIONS), POSITIONS.length),
  (list) => list.length !== 1,
  "has one position, which is no choice",
);
/** How a card will lie, in the board's own words. */
const lies = object({ up: flag, pose });
const said = (t, keys, maybe) => object({ t: is(t), ...keys }, maybe);
/** From the program to the app. `re` is left out when nothing was asked. */
export const REPLIES = {
  hello: said("hello", { re: count, v: is(VERSION), program, release: hash }),
  want: said("want", { name: fileName }),
  checked: said("checked", { re: count, cant }),
  state: also(
    said(
      "state",
      {
        game,
        n,
        question,
        board,
        // -1 before the opening, which is answer 0.
        base: fits((v) => Number.isSafeInteger(v) && v >= -1, "is below -1"),
        groups: listOf(group, CAPS.answers + 1),
        step: count,
        steps: count,
        can: object({ back: flag, undo: flag, redo: flag }),
        passing: flag,
        kept: nullOr(kept),
      },
      { re: count },
    ),
    ({ base, groups, step, steps }) =>
      groups.every(({ answer }, at) => answer === base + 1 + at) &&
      step <= steps,
    "has groups that don't follow its base, or a step past its last",
  ),
  looked: also(
    said(
      "looked",
      {
        ...{ game, n, moves: mapOf(choiceId, many(nextChoice), CAPS.many) },
        positions: mapOf(choiceId, toChoose, CAPS.many),
        lies: mapOf(choiceId, lies, CAPS.many),
      },
      { re: count },
    ),
    ({ positions, lies: told }) =>
      Object.keys(told).every(
        (id) => Object.hasOwn(positions, id) && positions[id].length === 0,
      ),
    "says how a card lies whose position is chosen, or isn't known",
  ),
  named: said("named", { game, n, effect: oneEffect }),
  positions: also(
    said("positions", {
      ...{ game, n, code: nullOr(code) },
      ...{ positions: nullOr(toChoose), lies: nullOr(lies) },
    }),
    ({ code: of, positions, lies: told }) => {
      if (positions?.length > 0) return of !== null && told === null;
      // A card may be told by how it lies alone, and never by its number alone.
      return told === null ? of === null : positions !== null;
    },
    "mixes a choice of positions with how a card lies, or has a card with neither",
  ),
  effects: said("effects", {
    re: count,
    cards: listOf(
      object({
        code,
        effects: listOf(effectFacts, CAPS.list),
        // The numbers that each choice in the script offers in all.
        choices: listOf(listOf(count, CAPS.list, 2), CAPS.list),
      }),
      CAPS.codes,
    ),
  }),
  error: byKey("why", ERRORS),
};
