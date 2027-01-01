// Each kind of event from the engine's own messages, as recorded in games, with a small stand-in for its field.
import assert from "node:assert/strict";
import { test } from "node:test";
import { addUp, differences } from "./add-up.mjs";
import { createReader } from "./index.mjs";
import { MESSAGE as M, TYPE } from "./numbers.mjs";

const [HAND, DECK, EXTRA, MZ, ST, GY] = [2, 1, 64, 4, 8, 16];
const [ATK, SET_ATK, DEF, SET] = [1, 2, 4, 8];
const [KNIGHT, BLADE, SCALE, TITAN, TOKEN] = [101, 102, 103, 104, 900];
/** A token whose card says "?" for its ATK. */
const CLOUD = 901;
/** Another number of the same card, which an app may give instead. */
const KNIGHT_ART = 111;
/** Two cards, each with the other's passcode as its number in the engine. */
const [RIDER, LAND] = [201, 202];
const REASON = { effect: 0x40, summon: 0x10, special: 0x800, tribute: 0x2 };
const XYZ_MATERIAL = 0x200008;

const plain = { type: 1, attribute: 16, race: "256", level: 4 };
/** By passcode, each with the engine's number in `code`. */
const FACTS = {
  [KNIGHT]: { ...plain, code: KNIGHT },
  [KNIGHT_ART]: { ...plain, code: KNIGHT },
  [BLADE]: { ...plain, code: BLADE, type: 2 },
  [SCALE]: { ...plain, code: SCALE, type: 1 | TYPE.pendulum },
  [TITAN]: { ...plain, code: TITAN, type: 1 | TYPE.xyz },
  [RIDER]: { ...plain, code: LAND, type: 1 | TYPE.xyz },
  [LAND]: { ...plain, code: RIDER, type: 2 },
  [TOKEN]: {
    ...{ ...plain, code: TOKEN, type: 1 | TYPE.token },
    ...{ attack: 500, defense: 400 },
  },
  [CLOUD]: {
    ...{ ...plain, code: CLOUD, type: 1 | TYPE.token },
    ...{ attack: 0, defense: 300 },
  },
};
const TOKENS = {
  [TOKEN]: { name: "Sheep Token", unknown: { atk: false, def: false } },
  [CLOUD]: { name: "Cloud Token", unknown: { atk: true, def: false } },
};
const facts = (code) =>
  code in FACTS ? { name: null, data: FACTS[code], ...TOKENS[code] } : null;
/** The first of these passcodes whose card has a number, or the number itself. */
const codeIn = (codes, number) =>
  codes.find((code) => FACTS[code].code === number) ?? number;
const ALL = Object.keys(FACTS).map(Number);
const factsOf = (number) => facts(codeIn(ALL, number));

const at = (location, sequence, position = ATK, controller = 0) => ({
  ...{ controller, location, sequence, position },
});
const move = (card, from, to, reason = REASON.effect) => ({
  ...{ type: M.MOVE, card, from, to, reason },
});
const NOWHERE = at(0, 0, 0);

const ROWS = { [MZ]: "monsters", [ST]: "spells" };
const LISTS = { [HAND]: "hand", [DECK]: "deck", [EXTRA]: "extra", [GY]: "gy" };

/**
 * A game with seat 0's cards. `field` is the engine's side of it, which a test changes by `put` and `lift`. `take` reads
 * messages, and checks that the events add up to the board. `placed` are seat 1's cards in place at the start, each `{ card,
 * at, now }`: the set-up's, where the engine has it, and as it is there.
 */
function start({
  hand = [],
  deck = [KNIGHT, KNIGHT],
  extra = [],
  placed = [],
} = {}) {
  const pile = (zone, codes) =>
    codes.map((code, index) => ({ id: `${zone}${index}`, code }));
  const seat = {
    ...{ hand: pile("h", hand), deck: pile("d", deck) },
    extra: pile("x", extra),
  };
  const field = placed.map(({ card }) => card);
  const none = { hand: [], deck: [], extra: [], field };
  const dealt = [...Object.values(seat).flat(), ...field];
  const known = [...dealt.map(({ code }) => code), ...ALL];
  const reader = createReader({
    setup: { seats: [seat, none] },
    ...{ facts, factsOf, codeOf: (number) => codeIn(known, number) },
  });
  const cards = (list, position) =>
    list.map(({ code }) => ({ code: FACTS[code].code, position }));
  const side = (piles) => ({
    ...{ lp: 8000, gy: [], banished: [] },
    hand: cards(piles.hand, 10),
    deck: cards(piles.deck, SET).reverse(),
    extra: cards(piles.extra, SET),
    ...{ monsters: Array(7).fill(null), spells: Array(8).fill(null) },
  });
  const game = {
    field: [side(seat), side(none)],
    board: null,
    /** Puts a card in the engine's field, as it is now. */
    put(code, { controller, location, sequence, position }, now = {}) {
      const card = { code, position, ...now };
      const of = game.field[controller];
      if (location in ROWS) of[ROWS[location]][sequence] = card;
      else of[LISTS[location]].splice(sequence, 0, card);
      return card;
    },
    lift({ controller, location, sequence }) {
      const of = game.field[controller];
      if (location in ROWS) of[ROWS[location]][sequence] = null;
      else of[LISTS[location]].splice(sequence, 1);
    },
    /** A card's move, in the field as well. */
    move(code, from, to, reason, now) {
      if (from !== NOWHERE) game.lift(from);
      game.put(code, to, now);
      return move(code, from, to, reason);
    },
    take(messages, by = null) {
      const taken = reader.take(messages, game.field, by);
      if (game.board !== null)
        assert.deepEqual(
          differences(addUp(game.board, taken.events), taken.board),
          [],
        );
      game.board = taken.board;
      game.find = taken.find;
      game.own = taken.own;
      return taken.events;
    },
    card: (id) => game.board.cards.find((card) => card.id === id),
  };
  for (const { card, at: where, now } of placed)
    game.put(FACTS[card.code].code, where, now);
  // Nothing is put right. Only the numbers of a face-up monster are the engine's to say.
  const numbered = placed.filter(({ now }) => now !== undefined);
  assert.deepEqual(
    game.take([]).map(({ t, id }) => [t, id]),
    numbered.map(({ card }) => ["stats", card.id]),
  );
  return game;
}
/** The same with seat 0's first card in hand already on the field, face-up in Attack Position. */
function withKnight(more = {}) {
  const game = start({ ...more, hand: [KNIGHT, ...(more.hand ?? [])] });
  const stats = { attack: 1900, defense: 400, level: 4 };
  game.take([game.move(KNIGHT, at(HAND, 0), at(MZ, 0), 0, stats)]);
  return game;
}
const kinds = (events) => events.map(({ t }) => t);
const only = (events, t) => events.filter((event) => event.t === t);

test("cards in place at the start are on the first board under their own handles, as they were put", () => {
  const now = { attack: 1900, defense: 400, level: 4 };
  const lies = (id, code, zone, slot, up, pose) => ({
    ...{ id, code, zone, slot, up, pose },
  });
  const game = start({
    placed: [
      // By another number of the card than the engine's own.
      {
        card: lies("art", KNIGHT_ART, "mz", 2, true, "def"),
        ...{ at: at(MZ, 2, DEF, 1), now },
      },
      {
        card: lies("down", KNIGHT, "mz", 0, false, "def"),
        at: at(MZ, 0, SET, 1),
      },
      { card: lies("set", BLADE, "st", 4, false, null), at: at(ST, 4, SET, 1) },
      { card: lies("land", BLADE, "fz", 0, true, null), at: at(ST, 5, 5, 1) },
      { card: lies("low", KNIGHT, "gy", 0, true, null), at: at(GY, 0, 5, 1) },
      { card: lies("top", BLADE, "gy", 0, true, null), at: at(GY, 1, 5, 1) },
    ],
  });
  const seen = game.board.cards
    .filter(({ owner }) => owner === 1)
    .map(({ id, code, place: { zone, seat, slot, order }, up, pose, atk }) => [
      ...[id, code, `${seat} ${zone} ${slot} ${order}`, up, pose, atk],
    ]);
  assert.deepEqual(seen, [
    ["art", KNIGHT_ART, "1 mz 2 0", true, "def", 1900],
    ["down", KNIGHT, "1 mz 0 0", false, "def", null],
    ["set", BLADE, "1 st 4 0", false, null, null],
    ["land", BLADE, "1 fz 0 0", true, null, null],
    ["low", KNIGHT, "1 gy 0 0", true, null, null],
    ["top", BLADE, "1 gy 0 1", true, null, null],
  ]);
  assert.equal(game.find(at(ST, 4, SET, 1)).id, "set");
});

test("a turn begins, and its phases and draws follow", () => {
  const game = start({ deck: [BLADE, KNIGHT_ART] });
  game.lift(at(DECK, 1));
  game.put(BLADE, at(HAND, 0, 10));
  const events = game.take([
    { type: M.NEW_TURN, player: 0 },
    { type: M.NEW_PHASE, phase: 1 },
    { type: M.DRAW, player: 0, drawn: [{ code: BLADE, position: 10 }] },
    { type: M.NEW_PHASE, phase: 4 },
    { type: M.NEW_PHASE, phase: 8 },
    { type: M.NEW_PHASE, phase: 128 },
  ]);
  assert.deepEqual(events, [
    { t: "turn", seat: 0, turn: 1 },
    { t: "phase", to: "draw" },
    { t: "draw", seat: 0, ids: ["d0"] },
    { t: "phase", to: "main1" },
    { t: "phase", to: "battle" },
  ]);
  const { turn, seat, phase } = game.board;
  assert.deepEqual([turn, seat, phase], [1, 0, "battle"]);
  // The app's own passcode comes back, whichever of the card's numbers it was.
  assert.equal(game.card("d1").code, KNIGHT_ART);
});

test("a card moves with its reasons, and its numbers are the engine's", () => {
  const game = start({ hand: [KNIGHT] });
  const now = { attack: 1900, defense: 400, level: 4 };
  const events = game.take([
    game.move(KNIGHT, at(HAND, 0), at(MZ, 2), REASON.summon, now),
    { type: M.SUMMONING, code: KNIGHT, ...at(MZ, 2) },
  ]);
  const place = { slot: 0, order: 0, host: null, seat: 0 };
  assert.deepEqual(events, [
    {
      ...{ t: "move", id: "h0", from: { ...place, zone: "hand" } },
      ...{ to: { ...place, zone: "mz", slot: 2 }, up: true, pose: "atk" },
      ...{ made: false, why: ["summon"] },
    },
    { t: "summon", id: "h0", how: "normal", materials: [] },
    { t: "stats", id: "h0", atk: 1900, def: 400, level: 4 },
  ]);

  // An effect changes its ATK, which no message says.
  game.field[0].monsters[2].attack = 2400;
  assert.deepEqual(game.take([]), [
    { t: "stats", id: "h0", atk: 2400, def: 400, level: 4 },
  ]);
  const { atk, def, level, pose } = game.card("h0");
  assert.deepEqual([atk, def, level, pose], [2400, 400, 4, "atk"]);
  assert.deepEqual(game.find(at(MZ, 2)), {
    ...{ id: "h0", code: KNIGHT },
    place: { ...place, zone: "mz", slot: 2 },
  });
  assert.equal(game.find(at(MZ, 3)), null);
});

test("a Summon says its kind and what was used for it", () => {
  const tribute = withKnight({ hand: [KNIGHT] });
  const used = REASON.tribute | REASON.summon;
  const [summon] = only(
    tribute.take([
      tribute.move(KNIGHT, at(MZ, 0), at(GY, 0, 5), used),
      tribute.move(KNIGHT, at(HAND, 0), at(MZ, 0), REASON.summon),
      { type: M.SUMMONING, code: KNIGHT, ...at(MZ, 0) },
    ]),
    "summon",
  );
  assert.deepEqual([summon.how, summon.materials], ["tribute", ["h0"]]);

  const xyz = withKnight({ extra: [TITAN] });
  const under = { ...at(EXTRA, 0), overlay_sequence: 0 };
  xyz.lift(at(MZ, 0));
  const messages = [
    move(KNIGHT, at(MZ, 0), under, XYZ_MATERIAL),
    xyz.move(TITAN, at(EXTRA, 0, SET), at(MZ, 5), REASON.special, {
      ...{ attack: 2500, defense: 2000, level: 0, rank: 4 },
      overlayCards: [KNIGHT],
    }),
    { type: M.SPSUMMONING, code: TITAN, ...at(MZ, 5) },
  ];
  const events = xyz.take(messages, { do: "xyz-summon" });
  assert.deepEqual(only(events, "summon"), [
    { t: "summon", id: "x0", how: "xyz", materials: ["h0"] },
  ]);
  assert.equal(xyz.card("x0").level, 4);
  assert.deepEqual(xyz.card("h0").place, {
    ...{ zone: "under", seat: 0, slot: 0, order: 0, host: "x0" },
  });

  // Nothing says that a Summon is a Pendulum one but the answer that began it.
  for (const [by, how] of [
    [{ do: "pendulum-summon" }, "pendulum"],
    [null, "special"],
  ]) {
    const game = start({ hand: [KNIGHT] });
    game.take([], by);
    const [special] = only(
      game.take([
        game.move(KNIGHT, at(HAND, 0), at(MZ, 0), REASON.special),
        { type: M.SPSUMMONING, code: KNIGHT, ...at(MZ, 0) },
      ]),
      "summon",
    );
    assert.equal(special.how, how);
  }
});

test("two cards that hold each other's number are each told as themselves, also one that nobody dealt", () => {
  const game = withKnight({ extra: [RIDER] });
  const number = FACTS[RIDER].code;
  game.lift(at(MZ, 0));
  const under = { ...at(EXTRA, 0), overlay_sequence: 0 };
  const events = game.take(
    [
      move(KNIGHT, at(MZ, 0), under, XYZ_MATERIAL),
      game.move(number, at(EXTRA, 0, SET), at(MZ, 5), REASON.special, {
        ...{ attack: 2500, defense: 2000, level: 0, rank: 4 },
        overlayCards: [KNIGHT],
      }),
      { type: M.SPSUMMONING, code: number, ...at(MZ, 5) },
      {
        ...{ type: M.CHAINING, code: number, ...at(MZ, 5) },
        triggering_controller: 0,
        description: (BigInt(number) << 20n) | 2n,
      },
    ],
    { do: "xyz-summon" },
  );
  assert.equal(only(events, "summon")[0].how, "xyz");
  assert.equal(game.card("x0").code, RIDER);
  assert.deepEqual(only(events, "activate")[0].effect, {
    ...{ code: RIDER, text: 2 },
  });
  const made = game.move(FACTS[LAND].code, NOWHERE, at(ST, 0, 5));
  const [unread] = only(game.take([made]), "unread");
  assert.equal(game.card("~1").code, LAND);
  assert.ok(unread.what.includes(LAND));
});

test("a card is Set, turned over and Flip Summoned", () => {
  const game = start({ hand: [KNIGHT] });
  const set = at(MZ, 0, SET);
  const first = game.take([
    game.move(KNIGHT, at(HAND, 0), set, 0),
    { type: M.SET, code: KNIGHT, ...set },
  ]);
  assert.deepEqual(kinds(first), ["move", "set"]);
  game.field[0].monsters[0].position = ATK;
  const flip = { type: M.FLIPSUMMONING, code: KNIGHT, ...at(MZ, 0) };
  assert.deepEqual(game.take([flip]), [
    { t: "turn-over", id: "h0", up: true, pose: "atk" },
    { t: "summon", id: "h0", how: "flip", materials: [] },
  ]);
  game.field[0].monsters[0].position = DEF;
  const turned = { ...at(MZ, 0, DEF), prev_position: ATK, code: KNIGHT };
  assert.deepEqual(game.take([{ type: M.POS_CHANGE, ...turned }]), [
    { t: "turn-over", id: "h0", up: true, pose: "def" },
  ]);
});

test("a chain goes from activation to its end", () => {
  const game = withKnight({ hand: [BLADE] });
  game.take([game.move(BLADE, at(HAND, 0), at(ST, 1, SET), 0)]);
  game.field[0].spells[1].position = 5;
  const chaining = (code, where, description) => ({
    ...{ type: M.CHAINING, code, ...where, description },
    triggering_controller: 0,
  });
  const words = (BigInt(BLADE) << 20n) | 2n;
  assert.deepEqual(
    game.take([
      chaining(BLADE, at(ST, 1, 5), words),
      { type: M.BECOME_TARGET, cards: [at(MZ, 0)] },
      { type: M.CHAINED, chain_size: 1 },
    ]),
    [
      { t: "turn-over", id: "h1", up: true, pose: null },
      {
        ...{ t: "activate", id: "h1", link: 1, seat: 0 },
        place: { zone: "st", seat: 0, slot: 1, order: 0, host: null },
        effect: { code: BLADE, text: 2 },
      },
      { t: "target", link: 1, ids: ["h0"] },
    ],
  );
  game.take([chaining(KNIGHT, at(MZ, 0), 0n)]);
  assert.deepEqual(
    game.take([
      { type: M.CHAIN_NEGATED, chain_size: 1 },
      { type: M.CHAIN_SOLVING, chain_size: 2 },
      { type: M.CHAIN_DISABLED, chain_size: 2 },
    ]),
    [
      { t: "negated", link: 1, what: "activation" },
      { t: "resolve", link: 2 },
      { t: "negated", link: 2, what: "effect" },
    ],
  );
  assert.deepEqual(game.board.chain, [
    { link: 1, id: "h1", negated: true },
    { link: 2, id: "h0", negated: true },
  ]);
  const solving = { type: M.CHAIN_SOLVING, chain_size: 1 };
  assert.deepEqual(kinds(game.take([solving, { type: M.CHAIN_END }])), [
    ...["resolve", "chain-end"],
  ]);
  assert.deepEqual(game.board.chain, []);
});

test("counters and equips are put on and go", () => {
  const game = withKnight({ hand: [BLADE] });
  const [knight] = game.field[0].monsters;
  const counter = { counter_type: 1, ...at(MZ, 0) };
  knight.counters = { 1: 1 };
  assert.deepEqual(
    game.take([
      { type: M.ADD_COUNTER, ...counter, count: 3 },
      { type: M.REMOVE_COUNTER, ...counter, count: 2 },
    ]),
    [
      { t: "counter", id: "h0", kind: 1, change: 3 },
      { t: "counter", id: "h0", kind: 1, change: -2 },
    ],
  );
  // The package keeps only one of two kinds that have the same count.
  const other = { ...counter, counter_type: 7, count: 1 };
  assert.deepEqual(kinds(game.take([{ type: M.ADD_COUNTER, ...other }])), [
    "counter",
  ]);
  assert.deepEqual(game.card("h0").counters, { 1: 1, 7: 1 });
  // No message says that a card loses them all.
  knight.counters = {};
  assert.deepEqual(kinds(game.take([])), ["counter", "counter"]);

  const blade = game.move(BLADE, at(HAND, 0), at(ST, 0, 5), 0, {
    equipCard: at(MZ, 0),
  });
  const equip = { card: at(ST, 0), target: at(MZ, 0) };
  const events = game.take([blade, { type: M.EQUIP, ...equip }]);
  assert.deepEqual(events[1], { t: "equip", id: "h1", to: "h0" });
  assert.equal(game.card("h1").equip, "h0");
  game.field[0].spells[0].equipCard = null;
  assert.deepEqual(game.take([]), [{ t: "equip", id: "h1", to: null }]);
});

test("a token comes with what it is, and leaves the game", () => {
  const game = withKnight();
  const made = game.move(TOKEN, NOWHERE, at(MZ, 1, DEF, 1), REASON.special, {
    ...{ attack: 500, defense: 400, level: 4, owner: 0 },
  });
  const [event] = game.take([made]);
  assert.deepEqual([event.t, event.from, event.made], ["move", null, true]);
  const token = game.card(event.id);
  assert.ok(event.id.startsWith("~"));
  assert.deepEqual([token.code, token.owner, token.place.seat], [TOKEN, 0, 1]);
  assert.deepEqual(token.token, {
    ...{ name: "Sheep Token", attribute: "light", race: "rock" },
    ...{ level: 4, atk: 500, def: 400 },
  });
  game.lift(at(MZ, 1, DEF, 1));
  const [gone] = game.take([move(TOKEN, at(MZ, 1, DEF, 1), NOWHERE)]);
  assert.equal(gone.to, null);
  assert.equal(game.card(event.id), undefined);
});

test('a token whose card says "?" has the numbers it has once its Summon is complete', () => {
  const game = withKnight();
  const [one, two] = [at(MZ, 1), at(MZ, 2)];
  const bare = { attack: 0, defense: 0, level: 4 };
  const done = { type: M.SPSUMMONED };
  const lies = (where) => game.field[0].monsters[where.sequence];

  // The next one's zone is asked for before the Summon of both is complete.
  const [first] = game.take([
    game.move(CLOUD, NOWHERE, one, REASON.special, { ...bare, attack: 900 }),
  ]);
  assert.deepEqual([...game.own], [[first.id, { atk: 0, def: 0 }]]);
  // The numbers may still change in what the engine says with it. DEF isn't a "?", so it is the file's.
  const [second] = game.take([
    game.move(CLOUD, NOWHERE, two, REASON.special, bare),
    done,
  ]);
  const made = [
    [first.id, { atk: 900, def: 300 }],
    [second.id, { atk: 0, def: 300 }],
  ];
  assert.deepEqual([...game.own], made);

  // What changes later doesn't count, nor does another Summon. The board itself has the file's all along.
  lies(one).attack = 1600;
  const sheep = { attack: 500, defense: 400, level: 4 };
  game.take([
    game.move(TOKEN, NOWHERE, at(MZ, 3), REASON.special, sheep),
    done,
  ]);
  assert.deepEqual([...game.own], made);
  assert.equal(game.card(first.id).atk, 1600);
  assert.deepEqual(
    [game.card(first.id).token.atk, game.card(first.id).token.def],
    [0, 300],
  );

  game.lift(one);
  game.take([move(CLOUD, one, NOWHERE)]);
  assert.deepEqual([...game.own], made.slice(1));
});

test("life points, attacks, luck and the end of the game", () => {
  const game = withKnight();
  game.field[0].lp = 1500;
  // The engine goes below zero, and writes it as a very large number.
  game.field[1].lp = 2 ** 32 - 200;
  const events = game.take([
    { type: M.ATTACK, card: at(MZ, 0), target: null },
    { type: M.DAMAGE, player: 1, amount: 8200 },
    { type: M.PAY_LPCOST, player: 0, amount: 1000 },
    { type: M.RECOVER, player: 0, amount: 500 },
    { type: M.LPUPDATE, player: 0, lp: 1500 },
    { type: M.TOSS_COIN, player: 0, results: [true, false] },
    { type: M.TOSS_DICE, player: 1, results: [6] },
    { type: M.RANDOM_SELECTED, player: 0, cards: [at(MZ, 0)] },
    { type: M.CONFIRM_CARDS, player: 1, cards: [at(MZ, 0)] },
    { type: M.WIN, player: 0, reason: 1 },
    { type: M.WIN, player: 2, reason: 1 },
  ]);
  assert.deepEqual(events, [
    { t: "attack", id: "h0", to: null },
    { t: "lp", seat: 1, change: -8000, why: "damage" },
    { t: "lp", seat: 0, change: -1000, why: "pay" },
    { t: "lp", seat: 0, change: 500, why: "gain" },
    { t: "lp", seat: 0, change: -6000, why: "set" },
    { t: "coin", seat: 0, results: [1, 0] },
    { t: "die", seat: 1, results: [6] },
    { t: "random", ids: ["h0"] },
    { t: "reveal", ids: ["h0"] },
    { t: "win", seat: 0 },
    { t: "win", seat: null },
  ]);
});

test("cards that change places, and piles that are shuffled", () => {
  const swap = withKnight();
  const titan = at(MZ, 5, ATK, 1);
  swap.take([swap.move(TITAN, NOWHERE, titan, 0)]);
  const [mine, theirs] = [swap.field[0].monsters, swap.field[1].monsters];
  [mine[0], theirs[5]] = [theirs[5], mine[0]];
  const cards = { card1: at(MZ, 0), card2: titan };
  const [event] = swap.take([{ type: M.SWAP, ...cards }]);
  assert.deepEqual(event.ids, ["h0", "~1"]);
  // Seat 1 counts the shared zones from its own left.
  const { zone, seat, slot } = swap.card("h0").place;
  assert.deepEqual([zone, seat, slot], ["emz", 1, 1]);

  // Two Set monsters are shuffled among their zones. Only the field tells which is where.
  const mixed = start({ hand: [KNIGHT, SCALE] });
  const [left, right] = [at(MZ, 0, SET), at(MZ, 1, SET)];
  mixed.take([
    mixed.move(KNIGHT, at(HAND, 0), left, 0),
    mixed.move(SCALE, at(HAND, 0), right, 0),
  ]);
  mixed.field[0].monsters.splice(
    0,
    2,
    ...[mixed.field[0].monsters[1], mixed.field[0].monsters[0]],
  );
  const shuffle = { cards: [{ from: left }, { from: right }] };
  assert.deepEqual(mixed.take([{ type: M.SHUFFLE_SET_CARD, ...shuffle }]), [
    { t: "shuffle", seat: 0, zone: "mz" },
    { t: "swap", ids: ["h0", "h1"] },
  ]);

  const deck = start({ hand: [BLADE, KNIGHT], deck: [KNIGHT, BLADE] });
  deck.field[0].deck.reverse();
  deck.field[0].hand.reverse();
  const events = deck.take([
    { type: M.SHUFFLE_DECK, player: 0 },
    { type: M.SHUFFLE_HAND, player: 0, cards: [KNIGHT, BLADE] },
  ]);
  assert.deepEqual(
    events.map(({ zone }) => zone),
    ["deck", "hand"],
  );
  // The engine sorts a hand. The board keeps it as it was, and still finds a card by the engine's place.
  assert.equal(deck.card("h0").place.order, 0);
  assert.equal(deck.find({ ...at(HAND, 0), code: KNIGHT }).id, "h1");

  // The Deck and the GY change places, and what belongs in the Extra Deck goes there.
  const piles = start({ hand: [TITAN], deck: [KNIGHT, BLADE] });
  piles.take([piles.move(TITAN, at(HAND, 0), at(GY, 0, 5))]);
  const { gy, deck: old, extra } = piles.field[0];
  extra.push({ ...gy.pop(), position: SET });
  gy.push(...old.splice(0).map((card) => ({ ...card, position: 5 })));
  piles.take([{ type: M.SWAP_GRAVE_DECK, player: 0, returned_to_extra: [0] }]);
  assert.equal(piles.card("h0").place.zone, "extra");
  assert.equal(piles.card("d0").place.zone, "gy");
});

test("only a card that is known to be a Scale is said to be one", () => {
  /** A zone question whose free zones are these of seat 0's Spell & Trap row. */
  const zones = (...free) => ({
    ...{ type: M.SELECT_PLACE, player: 0, count: 1 },
    field_mask:
      free.reduce((mask, slot) => mask & ~(1 << (8 + slot)), -1) >>> 0,
  });
  const placed = (question, before = []) => {
    const game = start({ hand: [SCALE, ...before] });
    before.forEach((code, index) =>
      game.take([game.move(code, at(HAND, 1), at(ST, index + 1, SET), 0)]),
    );
    game.take([question]);
    game.take([
      // The engine has a Scale's number for it in either case.
      game.move(SCALE, at(HAND, 0), at(ST, 0, 5), 0, { leftScale: 5 }),
    ]);
    return game;
  };
  assert.equal(placed(zones(0, 4)).card("h0").scale, 5);
  // Offered the whole row, it is there as a Continuous Spell.
  assert.equal(placed(zones(0, 1, 2, 3, 4)).card("h0").scale, null);
  // With the middle full nobody can tell, until it is activated as a Scale.
  const full = placed(zones(0, 4), [BLADE, BLADE, BLADE]);
  assert.equal(full.card("h0").scale, null);
  full.take([
    {
      ...{ type: M.CHAINING, code: SCALE, ...at(ST, 0, 5) },
      ...{ triggering_controller: 0, description: 1160n },
    },
  ]);
  assert.equal(full.card("h0").scale, 5);
});

test("a message with no reading is unread, and one that changes nothing isn't", () => {
  const game = start({ hand: [KNIGHT] });
  assert.deepEqual(
    game.take([
      { type: M.HINT, hint_type: 1, player: 0, hint: 27n },
      { type: M.SELECT_IDLECMD, player: 0 },
      { type: M.REVERSE_DECK },
      { type: 250 },
      // About a card that isn't there.
      { type: M.ATTACK, card: at(MZ, 3), target: null },
    ]),
    [
      { t: "unread", what: "reverse-deck" },
      { t: "unread", what: "message 250" },
      { t: "unread", what: "attack" },
    ],
  );
});

test("where the events are wrong, the engine's field is taken and said", () => {
  const game = withKnight({ hand: [BLADE] });
  const [knight] = game.field[0].monsters;
  const said = (events) =>
    events.map(({ t, what, card, seat }) => [t, what, card?.id, seat]);

  // Life points, a card that moved and one that turned, none with a message.
  game.field[1].lp = 7000;
  game.lift(at(HAND, 0));
  game.put(BLADE, at(GY, 0, 5));
  knight.position = SET_ATK;
  const events = game.take([]);
  assert.deepEqual(said(events), [
    ["corrected", "lp", undefined, { seat: 1, lp: 7000 }],
    ["corrected", "place", "h1", null],
    ["corrected", "place", "h0", null],
  ]);
  assert.deepEqual(events[1].card, game.card("h1"));
  assert.equal(game.card("h1").place.zone, "gy");
  assert.equal(game.card("h0").up, false);

  // Some of a card's counters, and what it is equipped to.
  knight.position = ATK;
  game.take([]);
  Object.assign(knight, { counters: { 1: 2 }, equipCard: at(MZ, 0) });
  assert.deepEqual(said(game.take([])), [
    ["corrected", "counters", "h0", null],
    ["corrected", "equip", "h0", null],
  ]);
  assert.deepEqual(game.card("h0").counters, { 1: 2 });

  // A card that is gone, and one that nobody told of.
  game.lift(at(MZ, 0));
  const [gone, left] = game.take([]);
  assert.deepEqual([gone.what, left.id, left.to], ["gone", "h0", null]);
  game.put(TITAN, at(MZ, 3), { attack: 1, defense: 2, rank: 4 });
  assert.equal(game.take([])[0].card.code, TITAN);
  assert.equal(game.find(at(MZ, 3)).id, "~1");
});
