// A game on messages recorded from the engine, given back by a false one, so that nothing has to be fetched.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  LOCATION as L,
  MESSAGE as M,
  OPCODE,
  PROCESS,
  TYPE,
} from "../engine/numbers.mjs";
import { createBook } from "./book.mjs";
import { openSession } from "./session.mjs";

const [SCALE, SCALE_ART, MONSTER, HANDTRAP] = [17390179, 5, 14898066, 14558127];
const at = (code, location, sequence, position = 10) => ({
  ...{ code, controller: 0, location, sequence, position },
});
const board = (more) => ({
  ...{ type: M.SELECT_IDLECMD, player: 0, summons: [], special_summons: [] },
  ...{ pos_changes: [], monster_sets: [], spell_sets: [], activates: [] },
  ...{ to_bp: false, to_ep: true, ...more },
});
const HINT = { type: M.HINT, hint_type: 3, player: 0 };
/** Everything but the first and the last Spell & Trap Zone. */
const SCALE_ZONES = 4294962943;

/** A chance to activate the hand trap. */
const chance = (count) => ({
  ...{ type: M.SELECT_CHAIN, player: 0, forced: false, spe_count: count },
  selects: [{ ...at(HANDTRAP, L.HAND, 2), description: 0n }],
});

/** One zone for a monster, the first two Main Monster Zones being free. */
const MONSTER_ZONE = {
  ...{ type: M.SELECT_PLACE, player: 0, count: 1 },
  field_mask: 0xfffffffc,
};
const positions = (bits) => ({
  ...{ type: M.SELECT_POSITION, player: 0, code: MONSTER, positions: bits },
});
/** A card's move between two of the engine's places, `[location, sequence, position]` each. */
const moved = (card, from, to) => {
  const where = ([location, sequence = 0, position = 0]) => ({
    ...{ controller: 0, location, sequence, position },
  });
  return { type: M.MOVE, card, from: where(from), to: where(to), reason: 0 };
};
/** The monster in the hand is Set in the first zone. */
const MOVED = moved(MONSTER, [L.HAND, 1, 10], [L.MZONE, 0, 8]);

/** What the engine says after each run of answers, by those answers. */
const SAID = {
  "": [
    board({
      summons: [at(MONSTER, L.HAND, 1)],
      special_summons: [at(MONSTER, L.HAND, 1)],
      monster_sets: [at(MONSTER, L.HAND, 1)],
      activates: [{ ...at(SCALE, L.HAND, 0), description: 1160n }],
    }),
  ],
  // Placing a Scale: the card, then its zone, and only then the chain link.
  place: [
    { ...HINT, hint: BigInt(SCALE) },
    { type: M.SELECT_PLACE, player: 0, count: 1, field_mask: SCALE_ZONES },
  ],
  "place zone": [
    { type: M.CHAINING, ...at(SCALE, L.SZONE, 0, 5), chain_size: 1 },
    { type: M.CHAIN_SOLVING, chain_size: 1 },
    { type: M.CHAIN_END },
    {
      ...{ type: M.SELECT_EFFECTYN, player: 0, description: 221n },
      ...at(HANDTRAP, L.HAND, 2),
    },
  ],
  "place zone yes": [
    {
      ...{ type: M.CHAINING, ...at(HANDTRAP, L.HAND, 2), chain_size: 1 },
      description: (BigInt(HANDTRAP) << 20n) | 1n,
    },
    { type: M.SELECT_POSITION, player: 0, code: MONSTER, positions: 5 },
  ],
  "place zone no": [board()],
  // A Summon that is paid for with a card in the hand or one in the GY.
  special: [
    { ...HINT, hint: 504n },
    {
      ...{ type: M.SELECT_CARD, player: 0, can_cancel: false, min: 1, max: 1 },
      selects: [at(SCALE, L.HAND, 0), at(MONSTER, L.GRAVE, 0, 5)],
    },
  ],
  // The same card may respond, then triggers, and then may respond again.
  "special pick": [chance(1)],
  "special pick pass": [chance(0x7f)],
  "special pick pass pass": [chance(1)],
  "special pick pass pass pass": [board()],
  // A monster whose zone is asked for, then its position after a question that has one answer, and one that just moves.
  summon: [MONSTER_ZONE],
  "summon zone": [{ ...chance(1), selects: [] }],
  "summon zone pass": [positions(5)],
  set: [MONSTER_ZONE],
  "set zone": [MOVED, board()],
};
const nameOf = (response) => {
  if (response.action === 0) return "summon";
  if (response.action === 3) return "set";
  if (response.action === 5) return "place";
  if (response.action === 1) return "special";
  if (response.places) return "zone";
  if (response.position) return "position";
  if (response.indicies) return "pick";
  if (response.index === null) return "pass";
  return response.yes ? "yes" : "no";
};

/** `more` is what this engine says in place of SAID, or beside it. */
function falseCore(more = {}) {
  const said = { ...SAID, ...more };
  const duels = new Map();
  let count = 0;
  return {
    createDuel() {
      duels.set((count += 1), { path: [], told: false });
      return count;
    },
    destroyDuel: (duel) => duels.delete(duel),
    open: () => duels.size,
    loadScript: () => true,
    duelNewCard() {},
    startDuel() {},
    duelSetResponse(duel, response) {
      duels.get(duel).path.push(nameOf(response));
    },
    duelProcess: () => PROCESS.WAITING,
    duelGetMessage: (duel) => said[duels.get(duel).path.join(" ")],
    duelQueryField: () => ({ players: [{ lp: 8000 }, { lp: 8000 }] }),
    duelQueryLocation: () => [],
  };
}

const HAND = [
  { id: "scale", code: SCALE_ART },
  { id: "monster", code: MONSTER },
  { id: "trap", code: HANDTRAP },
];
const setup = {
  seed: "1".repeat(64),
  sees: [0, 1],
  seats: [
    { hand: HAND, deck: [], extra: [] },
    { hand: [], deck: [], extra: [] },
  ],
};
const PILES = { [L.HAND]: "hand", [L.GRAVE]: "gy", [L.DECK]: "deck" };
/** A reader for cards that never move: the hand, one card in the GY and one in the Deck. */
function stillReader() {
  const cards = [
    ...HAND.map((card, order) => ({
      ...card,
      place: { zone: "hand", seat: 0, slot: 0, order, host: null },
    })),
    {
      ...{ id: "sent", code: MONSTER },
      place: { zone: "gy", seat: 0, slot: 0, order: 0, host: null },
    },
    {
      // The same card as the one in the hand, with another art.
      ...{ id: "kept", code: SCALE },
      place: { zone: "deck", seat: 0, slot: 0, order: 0, host: null },
    },
  ];
  return {
    take: () => ({
      events: [],
      board: {
        turn: 1,
        seat: 0,
        phase: "main1",
        lp: [8000, 8000],
        cards,
        chain: [],
      },
      find: ({ location, sequence }) =>
        cards.filter(({ place }) => place.zone === (PILES[location] ?? "hand"))[
          sequence
        ] ?? null,
    }),
  };
}

/** Two cards that hold each other's number: the first is a Spell. */
const [SPELL, OTHER] = [801, 802];
/** The engine's number for a card, where it isn't the app's. */
const NUMBERS = { [SCALE_ART]: SCALE, [SPELL]: OTHER, [OTHER]: SPELL };

/** `texts` has the scripts of the cards that have one, by number. `more` are cards that are there beside the board's. */
async function openGame(core = falseCore(), texts = {}, more = [], log) {
  const files = {
    card: async (code) => ({
      hash: `${code}`,
      card: {
        code,
        facts: {
          ...{ code: NUMBERS[code] ?? code, alias: 0 },
          type: code === SPELL ? TYPE.SPELL : TYPE.MONSTER,
        },
        ...{ script: texts[code] ?? null, tokens: [], cant: null },
      },
    }),
  };
  const scripts = { "constant.lua": "", "utility.lua": "" };
  const book = createBook({ files, scripts, shared: "shared" });
  await book.fetch([...HAND.map(({ code }) => code), SCALE, ...more]);
  return openSession({ core, book, setup, createReader: stillReader, log });
}
/** All of what is done in parts, and what it came to. */
async function whole(work) {
  for (;;) {
    const { done, value } = await work.part();
    if (done) return value;
  }
}
const answer = (...ids) => ({ t: "answer", ids });

test("two answers that make one move begin one step, and a link of its own begins another", async () => {
  const game = await openGame();
  await game.do(answer("activate:0"));
  await game.do(answer("zone:0:8:0"));
  assert.equal(game.view().step, 1);
  await game.do(answer("yes"));
  const { groups, step } = game.view();
  assert.equal(step, 2);
  assert.deepEqual(groups[0].by, {
    ...{ seat: 0, auto: false, do: "activate-effect", card: "trap" },
  });
  await game.do({ t: "go", step: 0 });
  await game.do({ t: "redo" });
  assert.deepEqual(
    game
      .view()
      .groups.map(({ answer: number, step: of, begins, by }) => [
        ...[number, of, begins, by.do],
      ]),
    [
      [1, 1, true, "activate"],
      [2, 1, false, null],
    ],
  );
});

test("saying no to an effect begins nothing", async () => {
  const game = await openGame();
  for (const id of ["activate:0", "zone:0:8:0", "no"])
    await game.do(answer(id));
  assert.equal(game.view().step, 1);
});

test("a yes-or-no names its card, and a position the monster that takes it", async () => {
  const game = await openGame();
  await game.do(answer("activate:0"));
  assert.equal(game.view().question.card, "scale");
  await game.do(answer("zone:0:8:0"));
  const { question } = game.view();
  assert.deepEqual(
    [question.as, question.card, question.code],
    ["yes-no", "trap", HANDTRAP],
  );
  await game.do(answer("yes"));
  const { question: position } = game.view();
  assert.deepEqual(
    [position.as, position.card, position.code],
    ["position", "trap", MONSTER],
  );
});

test("what Yes does is read once in the card's script, and one that can't be read costs only its word", async () => {
  const asked = {
    ...{ type: M.SELECT_YESNO, player: 0 },
    description: (BigInt(HANDTRAP) << 20n) | 2n,
  };
  const core = () =>
    falseCore({ "place zone": [asked], "place zone no": [asked] });
  const script = `function s.op(e,tp)
	if Duel.SelectYesNo(tp,aux.Stringid(id,2)) then Duel.Draw(tp,1,REASON_EFFECT) end
end`;
  let reads = 0;
  const counted = {
    replace(...given) {
      reads += 1;
      return script.replace(...given);
    },
  };
  const broken = {
    replace() {
      throw new Error("words of a script");
    },
  };
  for (const [text, why] of [
    [counted, "draw"],
    [broken, null],
    [undefined, null],
  ]) {
    const game = await openGame(core(), { [HANDTRAP]: text });
    for (const id of ["activate:0", "zone:0:8:0"]) await game.do(answer(id));
    assert.equal(game.view().question.why, why);
    await game.do(answer("no"));
    const { question } = game.view();
    assert.deepEqual([question.as, question.why], ["yes-no", why]);
  }
  assert.equal(reads, 1);
});

test("a choice between the top and the bottom is read in the card's script, and one that can't be read costs only its word", async () => {
  const words = (text) => (BigInt(HANDTRAP) << 20n) | BigInt(text);
  const asked = {
    ...{ type: M.SELECT_OPTION, player: 0 },
    options: [words(2), words(3)],
  };
  const script = `function s.op(e,tp)
	local op=Duel.SelectOption(tp,aux.Stringid(id,2),aux.Stringid(id,3))
	Duel.SendtoDeck(e:GetHandler(),nil,op,REASON_EFFECT)
end`;
  const broken = {
    replace() {
      throw new Error("words of a script");
    },
  };
  for (const [text, why] of [
    [script, "top-or-bottom"],
    [broken, null],
    [undefined, null],
  ]) {
    const said = [];
    const core = falseCore({ "place zone": [asked] });
    const game = await openGame(core, { [HANDTRAP]: text }, [], (words) =>
      said.push(words),
    );
    for (const id of ["activate:0", "zone:0:8:0"]) await game.do(answer(id));
    const { question } = game.view();
    assert.deepEqual([question.as, question.why], ["effect", why]);
    assert.equal(question.choices.length, 2);
    assert.equal(said.length, text === broken ? 1 : 0);
    assert.ok(!said.join().includes("words of a script"));
  }
});

test("looking ahead gives the choices of the question that follows, cards in piles too", async () => {
  const core = falseCore();
  const game = await openGame(core);
  for (const { id } of game.view().question.moves) {
    const view = game.view();
    const { choices } = await whole(game.look(id));
    assert.deepEqual(game.view(), view);
    await game.do(answer(id));
    assert.deepEqual(choices, game.view().question.choices);
    await game.do({ t: "back" });
  }
  const { choices: paid } = await whole(game.look("special:0"));
  assert.deepEqual(
    paid.map(({ card, code, place }) => [card, code, place.zone]),
    [
      ["scale", SCALE_ART, "hand"],
      ["sent", MONSTER, "gy"],
    ],
  );
  game.close();
  assert.equal(core.open(), 0);
});

test("a change may come after any part of looking ahead, and leaves nothing open", async () => {
  for (let parts = 1, done = false; !done; parts += 1) {
    const core = falseCore();
    const game = await openGame(core);
    const look = game.look("special:0");
    for (let count = 0; count < parts && !done; count += 1)
      ({ done } = await look.part());
    await game.do(answer("activate:0"));
    look.close();
    await game.do({ t: "back" });
    assert.equal(game.view().question.kind, "open");
    assert.equal((await whole(game.look("special:0"))).choices.length, 2);
    game.close();
    assert.equal(core.open(), 0);
    if (done) assert.ok(parts > 5, `only ${parts} parts`);
  }
});

test("a monster's positions are found past its zone, from the move and from the zone question alike", async () => {
  const core = falseCore();
  const game = await openGame(core);
  await assert.rejects(whole(game.lookPastZone()), { name: "Refused" });
  for (const [id, code, positions, lies] of [
    ["summon:0", MONSTER, ["atk", "def"], null],
    ["monster-set:0", MONSTER, [], { up: false, pose: "def" }],
  ]) {
    const early = await whole(game.look(id));
    assert.deepEqual([early.positions, early.lies], [positions, lies]);
    await game.do(answer(id));
    const view = game.view();
    const found = await whole(game.lookPastZone());
    assert.deepEqual([found.code, found.positions], [code, positions]);
    assert.deepEqual(found.lies, lies);
    assert.deepEqual(game.view(), view);
    await game.do({ t: "back" });
  }
  // How a raised Spell lies follows from its move, so nothing is told of it. Neither is it for a move with no zone.
  for (const id of ["activate:0", "special:0"]) {
    const { positions, lies } = await whole(game.look(id));
    assert.deepEqual([positions, lies], [null, null]);
  }
  await game.do(answer("special:0"));
  await assert.rejects(whole(game.lookPastZone()), { name: "Refused" });
  await game.do({ t: "back" });
  // An answer may come in the middle of it.
  await game.do(answer("summon:0"));
  const look = game.lookPastZone();
  await look.part();
  await game.do({ t: "back" });
  look.close();
  game.close();
  assert.equal(core.open(), 0);
});

test("the card that comes to the zone that is asked for is found, with how it lies, and none when another moves first", async () => {
  const TOKEN = 73915052;
  const SPELL_ZONE = { ...MONSTER_ZONE, field_mask: SCALE_ZONES };
  const upright = { up: true, pose: "atk" };
  const fromHand = [L.HAND, 1, 10];
  const nobody = { card: null, code: null, lies: null };
  for (const [what, said, expected, early = expected.lies] of [
    [
      "a Link Monster, or any that is asked no position",
      { "set zone": [moved(MONSTER, fromHand, [L.MZONE, 0, 1]), board()] },
      { card: "monster", code: MONSTER, lies: upright },
    ],
    [
      "a card that is made, which isn't the one that is raised",
      {
        "set zone": [moved(TOKEN, [0], [L.MZONE, 0, 4]), board()],
      },
      { card: null, code: TOKEN, lies: { up: true, pose: "def" } },
      null,
    ],
    [
      "a card Set from the Deck, with the number that the app gave this one",
      {
        set: [SPELL_ZONE],
        "set zone": [moved(SCALE, [L.DECK, 0, 10], [L.SZONE, 0, 8]), board()],
      },
      { card: "kept", code: SCALE, lies: { up: false, pose: null } },
      null,
    ],
    [
      "a card that isn't where its move says",
      { "set zone": [moved(SCALE, fromHand, [L.MZONE, 0, 1]), board()] },
      { card: null, code: SCALE_ART, lies: upright },
      null,
    ],
    [
      "one position, which nobody chooses",
      {
        "set zone": [positions(1)],
        "set zone position": [
          moved(MONSTER, fromHand, [L.MZONE, 0, 1]),
          board(),
        ],
      },
      { card: "monster", code: MONSTER, lies: upright },
    ],
    [
      "another card that moves first",
      {
        "set zone": [
          moved(SCALE, [L.HAND, 0, 10], [L.GRAVE, 0, 1]),
          moved(MONSTER, fromHand, [L.MZONE, 0, 1]),
          board(),
        ],
      },
      nobody,
    ],
    [
      "a card that goes to another zone",
      { "set zone": [moved(MONSTER, fromHand, [L.MZONE, 1, 1]), board()] },
      nobody,
    ],
    [
      "a card that goes under the one in that zone",
      {
        "set zone": [
          {
            ...moved(MONSTER, fromHand, [L.MZONE, 0, 1]),
            to: {
              ...{ controller: 0, location: L.MZONE, sequence: 0, position: 1 },
              overlay_sequence: 0,
            },
          },
          board(),
        ],
      },
      nobody,
    ],
    ["no card at all", { "set zone": [board()] }, nobody],
  ]) {
    const game = await openGame(falseCore(said));
    assert.deepEqual(
      (await whole(game.look("monster-set:0"))).lies,
      early,
      what,
    );
    await game.do(answer("monster-set:0"));
    const {
      card,
      code,
      lies,
      positions: none,
    } = await whole(game.lookPastZone());
    assert.deepEqual({ card, code, lies }, expected, what);
    assert.deepEqual(none, [], what);
    game.close();
  }
});

test("two cards that hold each other's number are each told as themselves", async () => {
  const number = NUMBERS[SPELL];
  const words = {
    ...{ type: M.SELECT_YESNO, player: 0 },
    description: (BigInt(number) << 20n) | 1n,
  };
  const core = falseCore({
    "set zone": [moved(number, [0], [L.MZONE, 0, 1]), words],
    summon: [
      {
        ...{ type: M.ANNOUNCE_CARD, player: 0 },
        opcodes: [BigInt(TYPE.SPELL), OPCODE.ISTYPE],
      },
    ],
    "summon no": [words],
  });
  const game = await openGame(core, {}, [OTHER, SPELL]);
  // What comes to a zone, and whose words are asked.
  await game.do(answer("monster-set:0"));
  assert.equal((await whole(game.lookPastZone())).code, SPELL);
  await game.do(answer("zone:0:4:0"));
  assert.equal(game.view().question.effect.code, SPELL);
  await game.do({ t: "undo" });
  // Naming one takes the facts of that one, and a kept game then has its file.
  await game.do(answer("summon:0"));
  await assert.rejects(game.do({ t: "answer", code: OTHER }), {
    ...{ name: "Refused" },
  });
  await game.do({ t: "answer", code: SPELL });
  assert.deepEqual(game.kept().files.cards, { [SPELL]: `${SPELL}` });
});

test("a question says which effect it is inside, from the engine's word that it was activated", async () => {
  const game = await openGame();
  const inside = () => game.view().question.of;
  await game.do(answer("activate:0"));
  assert.deepEqual(inside(), { code: 0, text: 1160 });
  // The chain is over, and this only offers another.
  await game.do(answer("zone:0:8:0"));
  assert.equal(inside(), null);
  await game.do(answer("yes"));
  assert.deepEqual(inside(), { code: HANDTRAP, text: 1 });
});

test("a single trigger's effect is found by looking at Yes, and only there", async () => {
  const core = falseCore();
  const game = await openGame(core);
  await assert.rejects(whole(game.lookAtYes()), { name: "Refused" });
  for (const id of ["activate:0", "zone:0:8:0"]) await game.do(answer(id));
  const view = game.view();
  assert.equal(view.question.trigger, true);
  assert.deepEqual(await whole(game.lookAtYes()), { code: HANDTRAP, text: 1 });
  assert.deepEqual(game.view(), view);
  // An answer may come in the middle of it.
  const look = game.lookAtYes();
  await look.part();
  await game.do(answer("no"));
  look.close();
  game.close();
  assert.equal(core.open(), 0);
});

test("Pass this turn declines a card's responses, and never its trigger", async () => {
  const game = await openGame();
  for (const id of ["special:0", "card:0"]) await game.do(answer(id));
  await game.do({ t: "pass", on: true });
  const { question, passing } = game.view();
  assert.deepEqual([question.trigger, passing], [true, true]);
  await assert.rejects(game.do({ t: "pass", on: true }), { name: "Refused" });
  await game.do(answer("pass"));
  assert.equal(game.view().question.kind, "open");
  assert.equal(game.view().groups.at(-1).by.auto, true);
});

test("Back works at a trigger and a response, and can keep any number of answers", async () => {
  const game = await openGame();
  await game.do(answer("activate:0"));
  await game.do(answer("zone:0:8:0"));
  assert.equal(game.view().can.back, true);
  await game.do({ t: "back" });
  assert.equal(game.view().question.kind, "zones");
  await game.do({ t: "back" });

  for (const id of ["special:0", "card:0", "pass"]) await game.do(answer(id));
  const before = game.view();
  assert.equal(before.can.back, true);
  for (const to of [3, 4, 99]) {
    await assert.rejects(game.do({ t: "back", to }), { name: "Refused" });
    assert.deepEqual(game.view().question, before.question);
    assert.equal(game.kept().answers.length, 3);
  }
  await game.do({ t: "back", to: 1 });
  const { question, can } = game.view();
  assert.deepEqual([question.kind, question.choices.length], ["cards", 2]);
  assert.equal(can.redo, false);
  assert.equal(game.kept().answers.length, 1);
  await game.do({ t: "back", to: 0 });
  assert.equal(game.view().question.kind, "open");
  await assert.rejects(game.do({ t: "back", to: 0 }), { name: "Refused" });
});

test("what isn't offered is refused, and the game is as it was", async () => {
  const game = await openGame();
  await game.do(answer("activate:0"));
  const { board: before, question } = game.view();
  for (const change of [
    ...[answer("zone:0:8:1"), answer(), answer("zone:0:8:0", "zone:0:8:0")],
    ...[{ t: "answer", code: MONSTER }, { t: "redo" }, { t: "go", step: 9 }],
    { t: "pass", on: true },
  ]) {
    await assert.rejects(game.do(change), { name: "Refused" });
    assert.deepEqual(game.view().board, before);
    assert.deepEqual(game.view().question, question);
  }
  await game.do(answer("zone:0:8:0"));
});
