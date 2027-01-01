// One sample of every message, question, event and error. The tests hold the list to them, and MESSAGES.md shows them.
import { KEPT_VERSION, VERSION } from "./list.mjs";

const HASH = "3f".repeat(32);
const PROGRAM = `worker.${HASH}.js`;
const at = (zone, seat = 0, slot = 0, order = 0, host = null) => ({
  ...{ zone, seat, slot, order, host },
});

const setup = {
  seed: "0123456789abcdef".repeat(4),
  sees: [0, 1],
  seats: [
    {
      hand: [{ id: "a1", code: 16178681 }],
      deck: [{ id: "a2", code: 20409757 }],
      extra: [{ id: "a3", code: 45819647 }],
    },
    {
      hand: [{ id: "b1", code: 14558127 }],
      deck: [{ id: "b2", code: 10045474 }],
      extra: [],
      field: [
        {
          ...{ id: "b3", code: 91932350, zone: "mz", slot: 2 },
          ...{ up: true, pose: "atk" },
        },
        {
          ...{ id: "b4", code: 10045474, zone: "st", slot: 1 },
          ...{ up: false, pose: null },
        },
      ],
    },
  ],
};
const kept = {
  v: KEPT_VERSION,
  program: PROGRAM,
  setup,
  files: { shared: HASH, cards: { 16178681: HASH } },
  answers: [
    { ids: ["activate:0"], auto: false, sum: "9c1f03aa" },
    { code: 14558127, auto: false, sum: "77ab20e1" },
  ],
  at: 2,
  responds: false,
  passing: { turn: 1, cards: ["b1"] },
};

const move = {
  id: "activate:0",
  do: "activate",
  card: "a1",
  effect: { code: 16178681, text: 0 },
};
const pick = { id: "card:0", card: "a2", code: 20409757, place: at("deck") };
const about = { seat: 0, card: "a1", why: null };
const effect = { code: 16178681, text: 0 };

/** By the question's kind, with one `options` for each `as`. */
export const questions = {
  open: { kind: "open", ...about, moves: [move], phases: [{ id: "end" }] },
  respond: {
    ...{ kind: "respond", seat: 1, card: null, why: null },
    ...{ moves: [{ ...move, card: "b1" }], pass: true, link: 1 },
    trigger: false,
  },
  cards: {
    ...{ kind: "cards", ...about, why: "material", of: null, more: false },
    choices: [pick, { ...pick, id: "card:1", card: "a4", code: null }],
    ...{ min: 1, max: 2, ordered: false, done: true },
    total: { need: 8, exact: true, values: { "card:0": [4, 8] } },
  },
  zones: {
    ...{ kind: "zones", ...about, why: "zone", of: effect },
    choices: [{ id: "zone:0", place: at("st", 0, 4) }],
    count: 1,
  },
  amounts: {
    ...{ kind: "amounts", ...about, of: effect },
    choices: [{ ...pick, max: 3 }],
    need: 2,
  },
  name: { kind: "name", ...about, of: effect, code: 16178681 },
  waiting: { kind: "waiting", seat: 1, card: null, why: null },
  over: { kind: "over", seat: 0, card: null, why: null, winner: 1 },
};
export const options = Object.fromEntries(
  Object.entries({
    "yes-no": true,
    effect: { code: 16178681, text: 1 },
    position: "def",
    race: "winged-beast",
    attribute: "dark",
    number: 4,
    list: 0,
  }).map(([as, value]) => [
    as,
    {
      ...{ kind: "options", ...about, as, code: 16178681 },
      // Only a trigger's own offer isn't inside an effect.
      ...{ trigger: as === "yes-no", of: as === "yes-no" ? null : effect },
      effect: as === "yes-no" ? { code: 0, text: 221 } : null,
      ...{ choices: [{ id: "option:0", value }], count: 1 },
      ...(as === "effect" && {
        why: "top-or-bottom",
        choices: [1, 2].map((text, index) => ({
          id: `option:${index}`,
          value: { ...effect, text },
        })),
      }),
    },
  ]),
);

const card = {
  ...{ id: "a1", code: 16178681, owner: 0, place: at("mz", 0, 2), up: true },
  ...{ pose: "atk", atk: 2500, def: 2000, level: 7 },
  ...{ counters: { 1: 2 }, equip: "a5", scale: 4 },
  token: null,
};
const made = {
  ...{ ...card, id: "~1", code: 27204312, counters: {}, scale: null },
  token: {
    ...{ name: "Primal Being Token", attribute: "light", race: "rock" },
    ...{ level: 11, atk: 0, def: 0 },
  },
};

/** By the event's `t`. */
export const events = {
  move: {
    ...{ t: "move", id: "a2", from: at("deck"), to: at("gy") },
    ...{ up: true, pose: null, made: false, why: ["effect"] },
  },
  draw: { t: "draw", seat: 0, ids: ["a2"] },
  shuffle: { t: "shuffle", seat: 0, zone: "deck" },
  reveal: { t: "reveal", ids: ["a2"] },
  summon: { t: "summon", id: "a1", how: "pendulum", materials: ["a2"] },
  set: { t: "set", id: "a1" },
  "turn-over": { t: "turn-over", id: "a1", up: true, pose: "def" },
  swap: { t: "swap", ids: ["a1", "b1"] },
  activate: {
    ...{ t: "activate", id: "a1", link: 1, seat: 0, place: at("st") },
    effect: { code: 16178681, text: 0 },
  },
  resolve: { t: "resolve", link: 1 },
  negated: { t: "negated", link: 1, what: "effect" },
  target: { t: "target", link: 1, ids: ["b1"] },
  "chain-end": { t: "chain-end" },
  stats: { t: "stats", id: "a1", atk: 3000, def: 2000, level: 7 },
  counter: { t: "counter", id: "a1", kind: 1, change: -2 },
  equip: { t: "equip", id: "a5", to: "a1" },
  lp: { t: "lp", seat: 1, change: -1000, why: "damage" },
  attack: { t: "attack", id: "a1", to: null },
  coin: { t: "coin", seat: 0, results: [1, 0] },
  die: { t: "die", seat: 0, results: [6] },
  random: { t: "random", ids: ["b1"] },
  phase: { t: "phase", to: "main1" },
  turn: { t: "turn", seat: 1, turn: 2 },
  win: { t: "win", seat: 0 },
  unread: { t: "unread", what: "swap-grave-deck" },
  corrected: {
    ...{ t: "corrected", what: "counters", card },
    seat: { seat: 0, lp: 7500 },
  },
};

const game = "game-1";
const n = 7;
/** By the message's `t`, each with one sample or more. */
export const asks = {
  hello: [
    { t: "hello", id: 1, v: VERSION, release: HASH },
    { t: "hello", id: 1, v: VERSION, release: HASH, files: "app" },
  ],
  file: [
    { t: "file", name: `cards/${HASH}.json`, bytes: null },
    { t: "file", name: `engine.${HASH}.wasm`, bytes: new ArrayBuffer(2) },
  ],
  check: [{ t: "check", id: 2, codes: [16178681, 14558127] }],
  open: [
    { t: "open", id: 3, game, setup },
    { t: "open", id: 4, game, kept },
  ],
  answer: [
    { t: "answer", id: 5, game, n, ids: ["activate:0"] },
    { t: "answer", id: 6, game, n, code: 14558127 },
  ],
  look: [{ t: "look", id: 7, game, n, move: "activate:0" }],
  effects: [{ t: "effects", id: 15, game, codes: [16178681, 14558127] }],
  back: [
    { t: "back", id: 8, game, n },
    { t: "back", id: 8, game, n, to: 3 },
  ],
  undo: [{ t: "undo", id: 9, game, n }],
  redo: [{ t: "redo", id: 10, game, n }],
  go: [{ t: "go", id: 11, game, n, step: 3 }],
  respond: [{ t: "respond", id: 12, game, n, on: true }],
  pass: [{ t: "pass", id: 13, game, n, on: true }],
  close: [{ t: "close", id: 14, game }],
};

const state = {
  ...{ t: "state", re: 5, game, n: 8, question: questions.open },
  board: {
    ...{ turn: 1, seat: 0, phase: "main1", lp: [8000, 7000] },
    cards: [card, made],
    chain: [{ link: 1, id: "a1", negated: false }],
  },
  base: 1,
  groups: [
    {
      ...{ answer: 2, step: 2, begins: true },
      by: { seat: 0, auto: false, do: "activate", card: "a1" },
      events: Object.values(events),
    },
  ],
  ...{ step: 2, steps: 3, passing: false, kept },
  can: { back: false, undo: true, redo: true },
};
export const replies = {
  hello: [{ t: "hello", re: 1, v: VERSION, program: PROGRAM, release: HASH }],
  want: [
    ...["cards/", "index/", "release.", "shared."].map((folder) => ({
      ...{ t: "want", name: `${folder}${HASH}.json` },
    })),
    { t: "want", name: `engine.${HASH}.wasm` },
  ],
  checked: [{ t: "checked", re: 2, cant: [{ code: 1, why: "unknown" }] }],
  state: [
    state,
    ...[...Object.values(questions), ...Object.values(options)].map(
      (question) => ({ ...state, question }),
    ),
  ],
  looked: [
    {
      ...{ t: "looked", re: 7, game, n },
      moves: { "activate:0": [pick], "set:0": [] },
      positions: { "special:0": ["atk", "def"], "special:1": [] },
      lies: { "special:1": { up: true, pose: "atk" } },
    },
  ],
  named: [{ t: "named", game, n, effect }],
  positions: [
    { code: 16178681, positions: ["atk", "def"], lies: null },
    { code: 98978921, positions: [], lies: { up: true, pose: "atk" } },
    { code: null, positions: [], lies: { up: false, pose: null } },
    { code: null, positions: [], lies: null },
    { code: null, positions: null, lies: null },
  ].map((told) => ({ t: "positions", game, n, ...told })),
  effects: [
    {
      ...{ t: "effects", re: 15 },
      cards: [
        {
          code: 14558127,
          effects: [
            {
              ...{ text: 0, kind: "quick", does: ["negate"], on: ["chaining"] },
              ...{ from: ["hand"], own: false, cost: "discard" },
              targets: false,
            },
          ],
          choices: [],
        },
        { code: 25311006, effects: [], choices: [[1, 2, 3]] },
      ],
    },
  ],
  error: Object.entries({
    version: {},
    order: {},
    shape: {},
    cards: { cant: [{ code: 1, why: "no-script" }] },
    refused: {},
    stale: {},
    hung: {},
    files: { codes: [16178681] },
    differs: { answer: 12 },
    engine: {},
  }).map(([why, more]) => ({
    ...{ t: "error", re: 5, game, why, words: "What happened, in words." },
    ...more,
  })),
};
