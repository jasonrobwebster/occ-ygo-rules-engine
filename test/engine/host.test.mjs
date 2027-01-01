// The host with the real engine and the built data, through messages alone.
//   npm run test:engine    after `npm run fetch` and `npm run build`
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import * as ocg from "../../dist/fetched/ocgcore-wasm/dist/index.js";
import { startCore } from "../../src/engine/core.mjs";
import * as numbers from "../../src/engine/numbers.mjs";
import { createHost } from "../../src/host/index.mjs";
import { VERSION, wrongInReply } from "../../src/messages/index.mjs";
import { codeNamed, deckCodes } from "../decks/index.mjs";
import { isTold, landed, toldIn } from "../landing.mjs";

const OUT = new URL("../../dist/out/", import.meta.url);
const WASM = readFileSync(
  new URL(
    "../../dist/fetched/ocgcore-wasm/lib/ocgcore.sync.wasm",
    import.meta.url,
  ),
);
const RELEASE = JSON.parse(readFileSync(new URL("release.json", OUT))).release;
const PROGRAM = `worker.${"0".repeat(64)}.js`;
const LISTS = ["hand", "deck", "extra"];

const hashOf = (bytes) => createHash("sha256").update(bytes).digest("hex");
const read = (name) => {
  try {
    return readFileSync(new URL(name, OUT));
  } catch {
    return null;
  }
};
const readJson = (name) => JSON.parse(read(name));

// ------------------------------------------------------------- an app

/** An app that knows the messages and nothing else. It keeps its list of events by the written rule. */
function openApp({
  load = read,
  release = RELEASE,
  core = (started) => started,
  log,
} = {}) {
  const loaded = [];
  const inbox = [];
  const app = { state: null, list: [], inbox, loaded };
  const host = createHost({
    startCore: async () => core(await startCore(WASM)),
    ...{ program: PROGRAM, log },
    load: async (name) => {
      loaded.push(name);
      return load(name);
    },
    send({ say }) {
      if (say === undefined) return;
      assert.equal(wrongInReply(say), null);
      inbox.push(say);
      if (say.t !== "state") return;
      app.list = [
        ...app.list.filter(({ answer }) => answer <= say.base),
        ...say.groups,
      ];
      app.state = say;
    },
  });
  let id = 0;
  /** What came back for one message, the last of it first. */
  app.all = async (message) => {
    id += 1;
    await host.take({ id, ...message });
    return inbox.filter(({ re }) => re === id).reverse();
  };
  app.ask = async (message) => (await app.all(message))[0];
  /** The same about the game now. */
  app.do = (t, more) =>
    app.ask({ t, game: app.state.game, n: app.state.n, ...more });
  app.open = async (more) => {
    await app.ask({ t: "hello", v: VERSION, release });
    return app.ask({ t: "open", game: "a game", ...more });
  };
  app.close = () => host.close();
  return app;
}

/** A set-up from lists of names. What a list doesn't have is filled up, so that nobody runs out of cards. */
const FILL = Array(20).fill("Vorse Raider");
function setUp({ mine = {}, theirs = {}, sees = [0, 1], seed = "1" }) {
  const seat = ({ hand = [], deck = [], extra = [] }, who) =>
    Object.fromEntries(
      Object.entries({ hand, deck: [...deck, ...FILL], extra }).map(
        ([zone, names]) => [
          zone,
          names.map((name, at) => ({
            id: `${who} ${zone} ${at}`,
            code: typeof name === "number" ? name : codeNamed(name),
          })),
        ],
      ),
    );
  return {
    ...{ seed: seed.repeat(64).slice(0, 64), sees },
    seats: [seat(mine, "me"), seat(theirs, "you")],
  };
}
/** The same with cards of mine in place: names on the field, face-up in Attack, and in the GY. */
function inPlace({ field = [], gy = [], theirs, ...mine }) {
  const { seats, ...rest } = setUp({ mine, theirs });
  const card = (zone, pose) => (name, at) => ({
    ...{ id: `me ${zone} ${at}`, code: codeNamed(name), zone },
    ...{ slot: zone === "gy" ? 0 : at, up: true, pose },
  });
  const placed = [...field.map(card("mz", "atk")), ...gy.map(card("gy", null))];
  return { ...rest, seats: [{ ...seats[0], field: placed }, seats[1]] };
}
/** Two whole decks, five cards in each hand. */
function twoDecks(one, other, sees) {
  const [mine, theirs] = [one, other].map((id) => {
    const { main, extra } = deckCodes(id);
    // Every seventh card, round and round: spread out, and the same each time.
    const mixed = main.map((_, at) => main[(at * 7) % main.length]);
    return { hand: mixed.slice(0, 5), deck: mixed.slice(5), extra };
  });
  return setUp({ mine, theirs, sees });
}

const cardOf = (state, id) => state.board.cards.find((card) => card.id === id);
const move = (state, what, id) => {
  const found = state.question.moves?.find(
    (one) => one.do === what && one.card === id,
  );
  assert.ok(
    found,
    `${what} of ${id} isn't offered: ${JSON.stringify(state.question)}`,
  );
  return found.id;
};
const places = ({ board }, id) => {
  const { zone, seat, slot, order } = cardOf({ board }, id).place;
  return [zone, seat, slot, order];
};

/** An answer to any question, chosen by a number that goes up. */
function anyAnswer({ question }, turn) {
  const { kind } = question;
  if (kind === "open") {
    const all = [...question.moves, ...question.phases];
    return { ids: [all[turn % all.length].id] };
  }
  if (kind === "respond")
    return question.pass
      ? { ids: ["pass"] }
      : { ids: [question.moves[turn % question.moves.length].id] };
  if (kind === "name") return { code: codeNamed("Dark Hole") };
  const { choices } = question;
  const count = question.count ?? question.need ?? Math.max(question.min, 1);
  return {
    ids: Array.from(
      { length: count },
      (_, at) => choices[(turn + at) % choices.length].id,
    ),
  };
}
/** Plays on, and gives the answers that were taken. */
async function playOn(app, count) {
  const given = [];
  for (let turn = 0; given.length < count && turn < count * 20; turn += 1) {
    if (app.state.question.kind === "over") break;
    const answer = anyAnswer(app.state, turn);
    const reply = await app.do("answer", answer);
    if (reply.t === "state") given.push(answer);
    else assert.equal(reply.why, "refused");
  }
  return given;
}

// ------------------------------------------------------------- the engine's numbers

test("the numbers written out are the package's own", () => {
  const theirs = {
    ...{ MESSAGE: ocg.OcgMessageType, LOCATION: ocg.OcgLocation },
    ...{ POSITION: ocg.OcgPosition, TYPE: ocg.OcgType, RACE: ocg.OcgRace },
    ...{ ATTRIBUTE: ocg.OcgAttribute, PHASE: ocg.OcgPhase },
    ...{ QUERY: ocg.OcgQueryFlags, HINT: ocg.OcgHintType },
    ...{ RESPONSE: ocg.OcgResponseType, OPCODE: ocg.OcgOpCode },
    ...{ IDLE: ocg.SelectIdleCMDAction, BATTLE: ocg.SelectBattleCMDAction },
    ...{ PROCESS: ocg.OcgProcessResult, LOG: ocg.OcgLogType },
    ...{ RPS: ocg.OcgRPS, DUEL_MODE: ocg.OcgDuelMode },
  };
  assert.deepEqual(Object.keys(numbers).sort(), Object.keys(theirs).sort());
  for (const [table, ours] of Object.entries(numbers))
    for (const [name, number] of Object.entries(ours))
      assert.equal(number, theirs[table][name], `${table}.${name}`);
});

// ------------------------------------------------------------- opening a game

test("a game opens with the app's cards, handles and order, and plays the same each time", async () => {
  const setup = twoDecks("snake-eye", "monarchs");
  const [one, other] = [openApp(), openApp()];
  const { board } = await one.open({ setup });
  for (const [seat, piles] of setup.seats.entries())
    for (const zone of LISTS)
      assert.deepEqual(
        board.cards
          .filter(({ place }) => place.zone === zone && place.seat === seat)
          .sort((a, b) => a.place.order - b.place.order)
          .map(({ id, code }) => ({ id, code })),
        piles[zone],
        `${zone} of seat ${seat}`,
      );
  assert.equal(
    board.cards.length,
    setup.seats.flatMap((piles) => LISTS.flatMap((zone) => piles[zone])).length,
  );

  const given = await playOn(one, 40);
  assert.ok(given.length > 10);
  await other.open({ setup });
  for (const answer of given) await other.do("answer", answer);
  assert.deepEqual(other.state.board, one.state.board);
  assert.deepEqual(other.list, one.list);
  one.close();
  other.close();
});

test("cards that can't be played are named, and no game starts", async () => {
  const [unscripted, unread, unknown] = [
    codeNamed("Testament of the Arcane Lords"),
    codeNamed("Power Capsule"),
    4_000_000_001,
  ];
  const app = openApp();
  await app.ask({ t: "hello", v: VERSION, release: RELEASE });
  const codes = [unscripted, unread, unknown, codeNamed("Dark Hole")];
  const { cant } = await app.ask({ t: "check", codes });
  assert.deepEqual(
    cant.map(({ why }) => why),
    ["no-script", "token", "unknown"],
  );
  const mine = { hand: codes };
  const error = await app.ask({
    ...{ t: "open", game: "a game", setup: setUp({ mine }) },
  });
  assert.equal(error.why, "cards");
  assert.deepEqual(error.cant, cant);
  assert.equal(app.state, null);
  app.close();
});

// ------------------------------------------------------------- scripts found by hand or by name

const ENDGAME = "Angelechy Endgame Problem";
const VERDICT = "Angelechy Verdict";
const RED_EYES = "Red-Eyes Darkness Metal Dragon";
const unread = (app) =>
  app.list.flatMap(({ events }) => events).filter(({ t }) => t === "unread");
const inHand = ({ board }, seat) =>
  board.cards.filter(
    ({ place }) => place.zone === "hand" && place.seat === seat,
  ).length;
/** Answers what is asked until `stop` says so, with the first choice, and a pass where nobody has to answer. */
async function until(app, stop, ids = []) {
  for (let turn = 0; !stop(app.state); turn += 1) {
    const { question } = app.state;
    assert.ok(turn < 30, `It never comes to that: ${JSON.stringify(question)}`);
    const wanted = (question.choices ?? question.moves ?? []).find(
      ({ id, card }) => ids.includes(card ?? id),
    );
    const answer = wanted
      ? { ids: [wanted.id] }
      : question.as === "yes-no"
        ? { ids: ["yes"] }
        : anyAnswer(app.state, 0);
    const reply = await app.do("answer", answer);
    assert.equal(reply.t, "state", JSON.stringify(question));
  }
}
const isOpen = ({ question }) => question.kind === "open";

test("a game opens with every card whose script was found by hand or by name, and no script has an error", async () => {
  const deck = [
    ...[ENDGAME, VERDICT, RED_EYES],
    ...["Salamangreat Shrine", "Half Slice of Nickeline"],
  ];
  const extra = [
    "Marincess Blue Crystal Heart",
    "Skyborne Blue Cularsaw",
    "Kumenyo, the Nine-Hued Deer",
    "King of Beasts, Risen from the Valley of Flames",
    "Teardrop the Rikka Sacred Queen",
  ];
  const app = openApp();
  await app.ask({ t: "hello", v: VERSION, release: RELEASE });
  const codes = [...deck, ...extra].map(codeNamed);
  assert.deepEqual((await app.ask({ t: "check", codes })).cant, []);
  const cards = { deck, extra };
  const state = await app.open({
    setup: setUp({ mine: cards, theirs: cards }),
  });
  assert.equal(state.t, "state");
  assert.deepEqual(unread(app), []);
  for (const code of codes)
    assert.equal(
      state.board.cards.filter((card) => card.code === code).length,
      2,
    );
  app.close();
});

test("Angelechy Endgame Problem draws in the opponent's Standby Phase, and Angelechy Verdict negates a face-up card", async () => {
  const setup = inPlace({
    ...{ hand: [ENDGAME, ENDGAME, VERDICT], gy: [VERDICT] },
    extra: ["Angelechy Shatranga"],
    theirs: { hand: ["Effect Veiler"] },
  });
  // Theirs gives their LIGHT monster 500 ATK, for as long as its effects aren't negated.
  const spark = {
    ...{ id: "you fz 0", code: codeNamed("Luminous Spark"), zone: "fz" },
    ...{ slot: 0, up: true, pose: null },
  };
  setup.seats[1].field = [spark];
  const app = openApp();
  await app.open({ setup });
  const play = async (...made) => {
    await app.do("answer", { ids: [move(app.state, ...made)] });
    await until(app, isOpen, ["me hand 1", "me extra 0"]);
  };
  // The Verdict in the GY may be used in every phase, so it is offered before the Main Phase.
  await until(app, isOpen);
  await play("activate", "me hand 0");
  assert.equal(places(app.state, "me hand 0")[0], "fz");
  // The Verdict in the GY sends a card from the hand there, and puts a monster in the Spell & Trap Zone.
  await play("activate-effect", "me gy 0");
  assert.equal(places(app.state, "me gy 0")[0], "banished");
  assert.equal(places(app.state, "me hand 1")[0], "gy");
  assert.equal(places(app.state, "me extra 0")[0], "st");
  await play("set", "me hand 2");

  const offers =
    (card) =>
    ({ question }) =>
      question.kind === "respond" &&
      question.moves.some((one) => one.card === card);
  const held = inHand(app.state, 0);
  await app.do("answer", { ids: ["end"] });
  await until(app, offers("me hand 0"));
  assert.deepEqual(
    [app.state.board.phase, app.state.board.seat, app.state.question.seat],
    ["standby", 1, 0],
  );
  assert.equal(inHand(app.state, 0), held);
  await until(app, isOpen, ["me hand 0"]);
  assert.equal(inHand(app.state, 0), held + 1);

  // Their turn: a monster is Summoned, and the Verdict that was Set answers it.
  await app.do("answer", {
    ids: [move(app.state, "normal-summon", "you hand 0")],
  });
  await until(app, offers("me hand 2"));
  assert.equal(cardOf(app.state, "you hand 0").atk, 500);
  // Once it has done that it is in the GY, where it could be used again.
  const isUsed = (state) => places(state, "me hand 2")[0] === "gy";
  await until(app, isUsed, ["me hand 2", spark.id]);
  assert.equal(cardOf(app.state, spark.id).up, true);
  assert.equal(cardOf(app.state, "you hand 0").atk, 0);
  assert.deepEqual(unread(app), []);
  app.close();
});

test("Red-Eyes Darkness Metal Dragon is Special Summoned by its own way once in a turn", async () => {
  const dragon = "Odd-Eyes Persona Dragon";
  const app = openApp();
  await app.open({
    setup: inPlace({ hand: [RED_EYES, RED_EYES], field: [dragon, dragon] }),
  });
  const ways = () =>
    app.state.question.moves
      .filter(({ do: what }) => what === "special-summon")
      .map(({ card }) => card);
  assert.deepEqual(ways(), ["me hand 0", "me hand 1"]);
  await app.do("answer", {
    ids: [move(app.state, "special-summon", "me hand 0")],
  });
  await until(app, isOpen, ["me mz 0"]);
  assert.equal(places(app.state, "me hand 0")[0], "mz");
  assert.equal(places(app.state, "me mz 0")[0], "banished");
  // There is still a Dragon to banish, and the limit is on the name.
  assert.equal(places(app.state, "me mz 1")[0], "mz");
  assert.deepEqual(ways(), []);
  assert.deepEqual(unread(app), []);
  app.close();
});

// ------------------------------------------------------------- two cards that hold each other's number

const THEOREALIZE = "Theorealize";
const ACROPOLIS = "Artmage Academic Arcane Arts Acropolis";
const MEDIUS = "Medius the Pure";
const asks =
  (kind) =>
  ({ question }) =>
    question.kind === kind;
const offered = ({ question }) => question.choices.map(({ card }) => card);
const activate = (app, id, what = "activate") =>
  app.do("answer", { ids: [move(app.state, what, id)] });

test("Theorealize sends Medius the Pure, shows the opponent's top card and leaves it or puts it at the bottom, also beside the card with its number", async () => {
  for (const both of [
    [THEOREALIZE, ACROPOLIS],
    [ACROPOLIS, THEOREALIZE],
  ])
    for (const [id, order] of [
      ["option:0", 0],
      ["option:1", FILL.length],
    ]) {
      const app = openApp();
      await app.open({
        setup: setUp({
          mine: { hand: [THEOREALIZE], deck: [...both, MEDIUS] },
          theirs: { deck: ["Raigeki"] },
        }),
      });
      await activate(app, "me hand 0");
      await until(app, asks("cards"));
      assert.deepEqual(offered(app.state), ["me deck 2"]);
      await until(app, asks("options"));
      assert.equal(places(app.state, "me deck 2")[0], "gy");
      const shown = app.list
        .flatMap(({ events }) => events)
        .filter(({ t }) => t === "reveal");
      assert.deepEqual(
        shown.map(({ ids }) => ids),
        [["you deck 0"]],
      );
      const code = codeNamed(THEOREALIZE);
      assert.deepEqual(
        app.state.question.choices.map(({ value }) => value.code),
        [code, code],
      );
      assert.equal(app.state.question.why, "top-or-bottom");
      await app.do("answer", { ids: [id] });
      await until(app, isOpen);
      assert.deepEqual(places(app.state, "you deck 0"), ["deck", 1, 0, order]);
      assert.equal(places(app.state, "me hand 0")[0], "gy");
      assert.deepEqual(unread(app), []);
      app.close();
    }
});

test("Time Dimension Hole shows the top card of its own player's Deck, and leaves it there or puts it at the bottom", async () => {
  for (const [id, isLast] of [
    ["option:0", false],
    ["option:1", true],
  ]) {
    // With this seed the card on top after the shuffle is a Spell, which can't be Summoned.
    const mine = { deck: Array(40).fill("Dark Hole") };
    const setup = setUp({ mine, seed: "2" });
    const hole = {
      ...{ id: "me st 0", code: codeNamed("Time Dimension Hole") },
      ...{ zone: "st", slot: 0, up: false, pose: null },
    };
    setup.seats[0].field = [hole];
    const app = openApp();
    await app.open({ setup });
    await activate(app, hole.id);
    await until(app, asks("options"));
    const { question } = app.state;
    assert.deepEqual(
      [question.as, question.why, question.choices.length],
      ["effect", "top-or-bottom", 2],
    );
    const newest = app.list.at(-1).events.at(-1);
    assert.equal(newest.t, "reveal");
    const [shown] = newest.ids;
    assert.equal(newest.ids.length, 1);
    const { code } = cardOf(app.state, shown);
    assert.equal(code, codeNamed("Dark Hole"));
    assert.deepEqual(places(app.state, shown), ["deck", 0, 0, 0]);
    await app.do("answer", { ids: [id] });
    const last = setup.seats[0].deck.length - 1;
    assert.deepEqual(places(app.state, shown), [
      ...["deck", 0, 0],
      isLast ? last : 0,
    ]);
    assert.deepEqual(unread(app), []);
    app.close();
  }
});

test("Artmage Academic Arcane Arts Acropolis goes to the Field Zone and adds the monster that is named, also beside the card with its number", async () => {
  const app = openApp();
  await app.open({
    setup: setUp({
      mine: {
        hand: [ACROPOLIS, "Dark Hole", "Vorse Raider"],
        deck: [THEOREALIZE, MEDIUS, "Artmage Finmel", "Artmage Litera"],
      },
    }),
  });
  await activate(app, "me hand 0");
  // Nothing is asked about a zone.
  assert.ok(isOpen(app.state));
  assert.equal(places(app.state, "me hand 0")[0], "fz");
  await activate(app, "me hand 0", "activate-effect");
  await until(app, asks("cards"));
  assert.deepEqual(offered(app.state), ["me hand 1"]);
  await until(app, asks("name"));
  assert.equal(places(app.state, "me hand 1")[0], "gy");
  const name = (card) => app.do("answer", { code: codeNamed(card) });
  for (const card of [THEOREALIZE, MEDIUS])
    assert.equal((await name(card)).why, "refused");
  assert.equal((await name("Artmage Litera")).t, "state");
  await until(app, asks("cards"));
  assert.deepEqual(offered(app.state), ["me deck 3"]);
  await until(app, isOpen);
  assert.equal(places(app.state, "me deck 3")[0], "hand");
  assert.deepEqual(unread(app), []);
  app.close();
});

test("a card that looks for one of the two by its number finds that one", async () => {
  const app = openApp();
  await app.open({
    setup: setUp({
      mine: {
        hand: ["Artmage Varnish -Alteration-"],
        deck: [THEOREALIZE, ACROPOLIS],
      },
    }),
  });
  await activate(app, "me hand 0");
  await until(app, asks("cards"));
  assert.deepEqual(offered(app.state), ["me deck 1"]);
  await until(app, isOpen);
  assert.equal(places(app.state, "me deck 1")[0], "fz");
  assert.equal(cardOf(app.state, "me deck 1").up, true);
  assert.deepEqual(unread(app), []);
  app.close();
});

/** Activates the Prohibition in hand, and names a card. */
async function prohibit(app, id, name) {
  await activate(app, id);
  await until(app, asks("name"));
  const reply = await app.do("answer", { code: codeNamed(name) });
  assert.equal(reply.t, "state");
  await until(app, isOpen);
}
const isOffered = ({ question }, id) =>
  question.moves.some(
    ({ card, do: what }) => card === id && what === "activate",
  );
/** The hash of a card's file in the newest release. */
function hashNamed(name) {
  const code = codeNamed(name);
  const { index } = readJson(`release.${RELEASE}.json`);
  return readJson(`index/${index[code % 256]}.json`)[code];
}

test("one of the two may be named while only the other was dealt, and a kept game has both files", async () => {
  const mine = { hand: ["Prohibition", THEOREALIZE], deck: [MEDIUS] };
  const app = openApp();
  await app.open({ setup: setUp({ mine }) });
  await prohibit(app, "me hand 0", ACROPOLIS);
  // It is the other one that may not be used.
  assert.ok(isOffered(app.state, "me hand 1"));
  const { cards } = app.state.kept.files;
  for (const name of [THEOREALIZE, ACROPOLIS])
    assert.equal(cards[codeNamed(name)], hashNamed(name));
  const again = openApp();
  await again.open({ kept: app.state.kept });
  assert.deepEqual(again.state.board, app.state.board);
  assert.deepEqual(again.state.question, app.state.question);
  again.close();

  await app.do("undo");
  await prohibit(app, "me hand 0", THEOREALIZE);
  assert.ok(!isOffered(app.state, "me hand 1"));
  app.close();
});

/**
 * The two cards' files as they once were, each with its own passcode as its number and the other's script: `cards` has
 * their hashes by passcode.
 */
function oncePlayed() {
  const files = new Map();
  const fileNamed = (name) => readJson(`cards/${hashNamed(name)}.json`);
  const cards = Object.fromEntries(
    [
      [THEOREALIZE, ACROPOLIS],
      [ACROPOLIS, THEOREALIZE],
    ].map(([name, other]) => {
      const code = codeNamed(name);
      const { script } = fileNamed(other);
      const text = `${JSON.stringify({ ...fileNamed(name), code, script })}\n`;
      files.set(`cards/${hashOf(text)}.json`, Buffer.from(text));
      return [code, hashOf(text)];
    }),
  );
  return { cards, load: (name) => files.get(name) ?? read(name) };
}
const CROSSED = JSON.parse(
  readFileSync(new URL("../kept/crossed.json", import.meta.url)),
);

test("a game that was kept while each of the two had the other's script opens as it was played, and once more", async () => {
  const { cards, load } = oncePlayed();
  // Every other file is the one that is here, so that newer scripts leave this test what it is.
  const { shared } = readJson(`release.${RELEASE}.json`);
  let kept = { ...CROSSED, files: { shared, cards } };
  for (let round = 0; round < 2; round += 1) {
    const app = openApp({ load });
    await app.open({ kept });
    assert.deepEqual(
      app.inbox.filter(({ t }) => t === "error"),
      [],
    );
    ({ kept } = app.state);
    assert.deepEqual(
      kept.answers.map(({ sum }) => sum),
      CROSSED.answers.map(({ sum }) => sum),
    );
    for (const [code, hash] of Object.entries(cards))
      assert.equal(kept.files.cards[code], hash);
    app.close();
  }
});

/** An engine that breaks at the next answer once `breaks` is set, and how many were `started`. */
function breakable() {
  const engine = { breaks: false, started: 0 };
  engine.core = (real) => {
    engine.started += 1;
    return new Proxy(real, {
      get(from, key) {
        if (key !== "duelSetResponse" || !engine.breaks) return from[key];
        engine.breaks = false;
        throw new Error("unreachable");
      },
    });
  };
  return engine;
}

test("a kept game's own card stays when a newer one with its number is named, also once the engine has broken", async () => {
  const { cards, load } = oncePlayed();
  const { shared } = readJson(`release.${RELEASE}.json`);
  const code = codeNamed(THEOREALIZE);
  const engine = breakable();
  const app = openApp({ load, core: engine.core });
  await app.open({
    kept: {
      ...{ ...CROSSED, answers: [], at: 0 },
      setup: setUp({ mine: { hand: [THEOREALIZE, "Prohibition"] } }),
      files: { shared, cards: { [code]: cards[code] } },
    },
  });
  await prohibit(app, "me hand 1", ACROPOLIS);
  const { files } = app.state.kept;
  assert.equal(files.cards[code], cards[code]);
  assert.equal(files.cards[codeNamed(ACROPOLIS)], hashNamed(ACROPOLIS));
  const before = app.state;
  engine.breaks = true;
  await app.do("answer", { ids: ["end"] });
  assert.equal(engine.started, 2);
  assert.deepEqual(app.state.board, before.board);
  assert.deepEqual(app.state.question, before.question);
  assert.deepEqual(app.state.kept.files, files);
  app.close();
});

// ------------------------------------------------------------- hidden cards

test("a listener who sees one seat is told nothing of the other's hidden cards", async () => {
  const setup = twoDecks("endymion", "snake-eye", [0]);
  const app = openApp();
  await app.open({ setup });
  await app.do("respond", { on: false });
  const theirs = new Set(
    LISTS.flatMap((zone) => setup.seats[1][zone].map(({ id }) => id)),
  );
  /** Handles of what was out of sight on the last board. */
  let before = new Set();
  let hiddenSeen = 0;
  const check = () => {
    const { board, kept, question } = app.state;
    assert.equal(kept, null);
    const hidden = board.cards.filter(({ code }) => code === null);
    for (const { id, place, up } of board.cards) {
      const seen =
        ["gy", "under"].includes(place.zone) ||
        (up && place.zone !== "deck") ||
        (place.seat === 0 && place.zone !== "deck");
      const shown = !id.startsWith("~hidden");
      if (seen) assert.ok(shown, `${id} is in sight`);
      if (!seen && shown)
        // Only a card that was just shown, or is a link of the chain, keeps its name out of sight.
        assert.ok(
          app.state.groups.some(({ events }) =>
            events.some(({ t }) => t === "reveal" || t === "activate"),
          ) || board.chain.some((link) => link.id === id),
        );
    }
    for (const { id } of hidden) assert.ok(!before.has(id), "a handle held on");
    before = new Set(hidden.map(({ id }) => id));
    hiddenSeen += hidden.length;
    if (question.seat === 1 && question.kind !== "over")
      assert.deepEqual(question, {
        ...{ kind: "waiting", seat: 1, card: null, why: null },
      });
  };
  check();
  for (let turn = 0; turn < 60; turn += 1) {
    if (["waiting", "over"].includes(app.state.question.kind)) break;
    await app.do("answer", anyAnswer(app.state, turn));
    check();
  }
  // Turn 2 is the other seat's, which this app can't play.
  while (!["waiting", "over"].includes(app.state.question.kind)) {
    const { question } = app.state;
    await app.do(
      "answer",
      question.kind === "open" ? { ids: ["end"] } : anyAnswer(app.state, 0),
    );
    check();
  }
  assert.equal(app.state.question.kind, "waiting");
  assert.equal((await app.do("answer", { ids: ["end"] })).why, "refused");
  assert.ok(hiddenSeen > 0);
  // Nothing of theirs has left its hand, Deck or Extra Deck unseen, so none of its handles was ever said.
  const said = JSON.stringify(app.inbox);
  const shown = new Set(
    app.list.flatMap(({ events }) => JSON.stringify(events)),
  );
  for (const id of theirs)
    if (![...shown].some((text) => text.includes(`"${id}"`)))
      assert.ok(!said.includes(`"${id}"`), id);
  app.close();
});

// ------------------------------------------------------------- naming a card

test("any card may be named that the rule allows, and only its file is fetched", async () => {
  const app = openApp();
  const mine = { hand: ["Prohibition"] };
  await app.open({ setup: setUp({ mine }) });
  const start = app.state;
  await app.do("answer", { ids: [move(start, "activate", "me hand 0")] });
  while (app.state.question.kind === "zones")
    await app.do("answer", { ids: [app.state.question.choices[0].id] });
  const { question, board } = app.state;
  assert.equal(question.kind, "name");
  assert.equal(question.code, codeNamed("Prohibition"));

  // One that doesn't exist, and one whose name is always another card's.
  for (const code of [4_000_000_001, codeNamed("Harpie Lady 1")]) {
    assert.equal((await app.do("answer", { code })).why, "refused");
    assert.deepEqual(app.state.board, board);
  }
  assert.equal((await app.do("answer", { ids: ["pass"] })).why, "refused");

  app.loaded.length = 0;
  const named = codeNamed("Raigeki");
  assert.equal((await app.do("answer", { code: named })).t, "state");
  assert.equal(
    app.loaded.filter((name) => name.startsWith("cards/")).length,
    1,
  );
  assert.ok(app.state.kept.files.cards[named]);
  assert.equal(
    app.state.kept.files.cards[codeNamed("Harpie Lady 1")],
    undefined,
  );

  const again = openApp();
  await again.open({ kept: app.state.kept });
  assert.deepEqual(again.state.board, app.state.board);
  app.close();
  again.close();
});

// ------------------------------------------------------------- back and forth

test("Back, Undo, Redo and going to a step give the boards and events there were", async () => {
  const setup = twoDecks("snake-eye", "monarchs");
  const app = openApp();
  await app.open({ setup });
  /** What the app had after each answer. */
  const seen = [{ state: app.state, list: app.list }];
  for (let turn = 0; seen.length < 40 && turn < 400; turn += 1) {
    if ((await app.do("answer", anyAnswer(app.state, turn))).t !== "state")
      continue;
    seen.push({ state: app.state, list: app.list });
  }
  const { steps } = app.state;
  assert.ok(steps > 5);
  const same = (words) => {
    const answer = app.list.at(-1).answer;
    const then = seen.find(({ list }) => list.at(-1).answer === answer);
    assert.ok(then, `${words}: there was no such board`);
    assert.deepEqual(app.state.board, then.state.board, words);
    assert.deepEqual(app.state.question, then.state.question, words);
    assert.deepEqual(app.list, then.list, words);
  };

  for (let step = steps - 1; step >= 0; step -= 1) {
    await app.do("undo");
    assert.equal(app.state.step, step);
    assert.equal(app.state.steps, steps);
    same(`Undo to step ${step}`);
  }
  assert.equal(app.state.can.undo, false);
  assert.equal((await app.do("undo")).why, "refused");
  for (let step = 1; step <= steps; step += 1) {
    await app.do("redo");
    same(`Redo to step ${step}`);
  }
  assert.equal(app.state.can.redo, false);
  for (const step of [2, steps, 0, 5, 3]) {
    await app.do("go", { step });
    assert.equal(app.state.step, step);
    same(`Going to step ${step}`);
  }
  assert.equal((await app.do("go", { step: steps + 1 })).why, "refused");

  // Back takes one pick back, and what came after it is gone.
  await app.do("go", { step: steps });
  const picking = seen.findLast(({ state }) => state.can.back);
  assert.ok(picking);
  const straight = openApp();
  await straight.open({
    kept: { ...app.state.kept, at: picking.list.at(-1).answer },
  });
  assert.deepEqual(straight.state.board, picking.state.board);
  assert.deepEqual(straight.list, picking.list);
  await straight.do("back");
  assert.equal(straight.state.can.redo, false);
  assert.ok(straight.list.length < picking.list.length);
  const then = seen.find(({ list }) => list.length === straight.list.length);
  assert.deepEqual(straight.state.board, then.state.board);
  assert.deepEqual(straight.list, then.list);

  const [stale] = await app.all({
    ...{ t: "undo", game: "a game", n: app.state.n - 1 },
  });
  assert.equal(stale.why, "stale");
  app.close();
  straight.close();
});

test("the other seat is asked, or passes by itself", async () => {
  // Ash Blossom may answer a card that adds one from the Deck.
  const setup = setUp({
    mine: { hand: ["Bonfire", "Bonfire"], deck: ["Snake-Eye Ash"] },
    theirs: { hand: ["Ash Blossom & Joyous Spring"] },
  });
  const app = openApp();
  await app.open({ setup });
  const activate = async () => {
    await app.do("answer", {
      ids: [
        app.state.question.moves.find(({ do: what }) => what === "activate").id,
      ],
    });
    while (app.state.question.kind === "zones")
      await app.do("answer", { ids: [app.state.question.choices[0].id] });
  };
  await activate();
  assert.equal(app.state.question.kind, "respond");
  assert.equal(app.state.question.seat, 1);
  assert.equal(app.state.question.link, 1);
  const asked = app.state;

  await app.do("respond", { on: false });
  assert.notEqual(app.state.question.seat, 1);
  assert.ok(app.list.some(({ by }) => by.seat === 1 && by.auto));
  await app.do("respond", { on: true });
  await app.do("go", { step: 0 });
  await activate();
  assert.deepEqual(app.state.board, asked.board);
  // Picking the zone for the Spell began nothing, and a chain link of the other seat's does.
  assert.equal(app.state.steps, 1);
  await app.do("answer", { ids: [app.state.question.moves[0].id] });
  assert.equal(app.state.steps, 2);
  assert.deepEqual(app.list.findLast(({ begins }) => begins).by, {
    ...{ seat: 1, auto: false, do: "activate-effect", card: "you hand 0" },
  });
  await app.do("undo");
  assert.deepEqual(app.state.board, asked.board);

  await app.do("pass", { on: true });
  assert.equal(app.state.passing, true);
  assert.notEqual(app.state.question.seat, 1);
  while (app.state.question.kind !== "open")
    await app.do("answer", anyAnswer(app.state, 0));
  await app.do("answer", { ids: ["end"] });
  assert.equal(app.state.passing, false);
  app.close();
});

// ------------------------------------------------------------- a trigger

const ASH = { hand: ["Snake-Eye Ash"], deck: ["Snake-Eyes Poplar"] };
/** A game in which Snake-Eye Ash was just Summoned and its trigger is offered. */
async function triggered(options, theirs = {}) {
  const app = openApp(options);
  await app.open({ setup: setUp({ mine: ASH, theirs }) });
  await app.do("answer", {
    ids: [move(app.state, "normal-summon", "me hand 0")],
  });
  while (app.state.question.kind === "zones")
    await app.do("answer", { ids: [app.state.question.choices[0].id] });
  return app;
}
/** Waits for what nobody asked for about the board now. Gives undefined when it doesn't come. */
async function unasked(app, kind) {
  const found = () =>
    app.inbox.find(({ t, n }) => t === kind && n === app.state.n);
  for (let tries = 0; !found() && tries < 100; tries += 1)
    await new Promise((done) => setTimeout(done, 10));
  return found();
}
const named = (app) => unasked(app, "named");

test("a single trigger is told as one, its effect comes after it, and the search says it is inside that effect", async () => {
  const app = await triggered();
  const { question, n, can } = app.state;
  const effect = { code: codeNamed("Snake-Eye Ash"), text: 0 };
  assert.deepEqual([question.as, question.trigger], ["yes-no", true]);
  assert.deepEqual([question.card, question.of], ["me hand 0", null]);
  assert.equal(can.back, true);
  const { t, ...rest } = await named(app);
  assert.deepEqual([t, rest], ["named", { game: "a game", n, effect }]);

  // One card that has no choice, one that has, one whose choices are in another card's words, and one that isn't there.
  const talent = codeNamed("Triple Tactics Talent");
  const capsule = codeNamed("Power Capsule");
  const { cards } = await app.ask({
    ...{ t: "effects", game: "a game" },
    codes: [effect.code, talent, capsule, 4_000_000_001],
  });
  assert.deepEqual(
    cards.map(({ code, choices }) => [code, choices]),
    [
      [effect.code, []],
      [talent, [[1, 2, 3]]],
      [capsule, []],
    ],
  );
  const facts = cards[0].effects.find(({ text }) => text === effect.text);
  assert.equal(facts.kind, "trigger");
  assert.ok(facts.does.includes("to-hand"));
  assert.deepEqual(app.state.question, question);

  await app.do("answer", { ids: ["yes"] });
  assert.equal(app.state.question.kind, "cards");
  assert.deepEqual(app.state.question.of, effect);
  // The answers are the move, its zone and the yes.
  const { answers } = app.state.kept;
  const yes = answers.findIndex(({ ids }) => ids?.[0] === "yes");
  await app.do("back", { to: yes });
  assert.deepEqual(app.state.question, question);
  app.close();
});

test("a yes-or-no inside an effect says what Yes does, and Yes then does it", async () => {
  const app = openApp();
  const grasp = "Spell Power Grasp";
  await app.open({
    setup: inPlace({
      ...{ hand: [grasp], deck: [grasp] },
      field: ["Endymion, the Mighty Master of Magic"],
    }),
  });
  await app.do("answer", { ids: [move(app.state, "activate", "me hand 0")] });
  for (let turn = 0; app.state.question.as !== "yes-no"; turn += 1) {
    assert.ok(turn < 10, "It is never asked");
    await app.do("answer", anyAnswer(app.state, 0));
  }
  const { why, trigger, effect } = app.state.question;
  assert.deepEqual([why, trigger], ["add", false]);
  assert.deepEqual(effect, { code: codeNamed(grasp), text: 0 });
  await app.do("answer", { ids: ["yes"] });
  assert.equal(places(app.state, "me deck 0")[0], "hand");
  app.close();
});

test("a trigger that breaks the engine when it is looked at is named nowhere, and is still asked", async () => {
  let breaks = 0;
  const app = await triggered({
    core: (engine) =>
      new Proxy(engine, {
        get: (from, key) =>
          key !== "duelSetResponse"
            ? from[key]
            : (duel, response) => {
                // The first Yes is the one that is tried, since nobody has answered.
                if (response.yes && (breaks += 1) === 1)
                  throw new Error("unreachable");
                return from[key](duel, response);
              },
      }),
  });
  const { question } = app.state;
  assert.equal(await named(app), undefined);
  assert.equal(breaks, 1);
  assert.deepEqual(app.state.question, question);
  assert.equal((await app.do("answer", { ids: ["yes"] })).t, "state");
  app.close();
});

// ------------------------------------------------------------- what comes to a zone

const isMonsterZone = ({ place }) => ["mz", "emz"].includes(place.zone);

/**
 * Makes one move and answers all it asks, taking `picks` when they are offered. At each question for one zone it holds what
 * was told against what then happens, and gives `[where the card was, its passcode, how many positions, how it lies]`.
 */
async function summoned(app, id, picks) {
  const found = [];
  await app.do("answer", { ids: [id] });
  while (app.state.question.kind !== "open") {
    const before = app.state;
    const { question, board } = before;
    if (isTold(before)) {
      const told = toldIn(await unasked(app, "positions"));
      const { id } = question.choices[0];
      await app.do("answer", { ids: [id] });
      assert.deepEqual(told, toldIn(landed(before, id, app.state)));
      const { code, positions, lies } = told;
      const from = board.cards
        .filter((card) => card.code === code && !isMonsterZone(card))
        .map(({ place }) => place.zone);
      found.push([[...new Set(from)].join(), code, positions.length, lies]);
      continue;
    }
    const wanted = question.choices?.filter(({ code }) => picks.includes(code));
    const pick =
      question.kind === "cards" && wanted.length > 0
        ? { ids: wanted.slice(0, question.max).map((one) => one.id) }
        : question.as === "yes-no"
          ? { ids: ["yes"] }
          : question.kind === "respond" && question.trigger
            ? { ids: [question.moves[0].id] }
            : anyAnswer(app.state, 0);
    const reply = await app.do("answer", pick);
    assert.equal(reply.t, "state", JSON.stringify(question));
  }
  return found;
}

const SPELL = { up: true, pose: null };
/** Of the first of Scapegoat's four Tokens. The others have the numbers after it. */
const SHEEP = 73915052;
for (const { from, mine, make, picks = [], expected } of [
  {
    from: "the hand, and one that its effect Sets from the Deck",
    mine: {
      hand: ["Diabellstar the Black Witch", "Dark Hole"],
      deck: ["WANTED: Seeker of Sinful Spoils"],
    },
    make: ["special-summon", "me hand 0"],
    picks: ["WANTED: Seeker of Sinful Spoils"],
    expected: [
      ["hand", "Diabellstar the Black Witch", 2, null],
      [
        ...["deck", "WANTED: Seeker of Sinful Spoils", 0],
        { up: false, pose: null },
      ],
    ],
  },
  {
    from: "nowhere, each Token of Scapegoat",
    mine: { hand: ["Scapegoat"] },
    make: ["activate", "me hand 0"],
    expected: [
      ["hand", "Scapegoat", 0, SPELL],
      ...[0, 1, 2, 3].map((at) => [
        ...["", SHEEP + at, 0, { up: true, pose: "def" }],
      ]),
    ],
  },
  {
    from: "the Deck, and two from the GY by one effect",
    mine: {
      hand: ["One for One", "Snake-Eyes Flamberge Dragon"],
      deck: ["Jet Synchron"],
      gy: ["Snake-Eye Ash", "Snake-Eyes Poplar"],
    },
    make: ["activate", "me hand 0"],
    picks: ["Jet Synchron", "Snake-Eye Ash", "Snake-Eyes Poplar"],
    expected: [
      ["hand", "One for One", 0, SPELL],
      ["deck", "Jet Synchron", 2, null],
      ["gy", "Snake-Eye Ash", 2, null],
      ["gy", "Snake-Eyes Poplar", 2, null],
    ],
  },
  {
    from: "the Extra Deck",
    mine: {
      field: ["Vorse Raider", "Vorse Raider"],
      extra: ["Number 39: Utopia"],
    },
    make: ["xyz-summon", "me extra 0"],
    picks: ["Vorse Raider"],
    expected: [["extra", "Number 39: Utopia", 2, null]],
  },
  {
    from: "the Extra Deck, a Link Monster",
    mine: { field: ["Snake-Eye Ash"], extra: ["Linkuriboh"] },
    make: ["link-summon", "me extra 0"],
    picks: ["Snake-Eye Ash"],
    expected: [["extra", "Linkuriboh", 0, { up: true, pose: "atk" }]],
  },
])
  test(`the card that comes to a zone is told before it is there, with how it lies or can be put: from ${from}`, async () => {
    const app = openApp();
    await app.open({ setup: inPlace(mine) });
    const id = move(app.state, ...make);
    const found = await summoned(app, id, picks.map(codeNamed));
    const inNumbers = expected.map(([zone, name, ...rest]) => [
      ...[zone, typeof name === "number" ? name : codeNamed(name), ...rest],
    ]);
    assert.deepEqual(found.sort(), inNumbers.sort());
    app.close();
  });

test("a move tells its Summon's positions, and how a monster lies that nobody chooses one for", async () => {
  const code = codeNamed("Snake-Eye Ash");
  const script = `local s,id=GetID()
function s.initial_effect(c)
  local e1=Effect.CreateEffect(c)
  e1:SetType(EFFECT_TYPE_FIELD)
  e1:SetProperty(EFFECT_FLAG_UNCOPYABLE+EFFECT_FLAG_SPSUM_PARAM)
  e1:SetCode(EFFECT_SPSUMMON_PROC)
  e1:SetTargetRange(POS_FACEUP_ATTACK,0)
  e1:SetRange(LOCATION_HAND)
  c:RegisterEffect(e1)
end`;
  const app = openApp(refreshed(code, { script }));
  // One Special Summon from the hand asks for its zone at once, and one is paid for first.
  const hand = ["Snake-Eye Ash", "Dark Hole", "Diabellstar the Black Witch"];
  await app.open({ setup: setUp({ mine: { hand } }) });
  const told = async (what, at) => {
    const id = move(app.state, what, `me hand ${at}`);
    const { moves, positions, lies } = await app.do("look", { move: id });
    assert.ok(moves[id].length > 0);
    return [positions[id], lies[id]];
  };
  const lies = { up: true, pose: "atk" };
  assert.deepEqual(await told("special-summon", 0), [[], lies]);
  assert.deepEqual(await told("normal-summon", 0), [[], lies]);
  const set = { up: false, pose: "def" };
  assert.deepEqual(await told("set", 0), [[], set]);
  assert.deepEqual(await told("set", 1), [undefined, undefined]);
  assert.deepEqual(await told("special-summon", 2), [undefined, undefined]);
  await app.do("answer", {
    ids: [move(app.state, "special-summon", "me hand 0")],
  });
  assert.deepEqual(toldIn(await unasked(app, "positions")), {
    ...{ code, positions: [], lies },
  });
  app.close();
});

test("positions that can't be found out are told as that, once, and never for a question that was answered", async () => {
  let breaks = 0;
  let zones = 0;
  const app = openApp({
    core: (engine) =>
      new Proxy(engine, {
        get: (from, key) =>
          key !== "duelSetResponse"
            ? from[key]
            : (duel, response) => {
                if (response.places) zones += 1;
                if (response.places && breaks > 0) {
                  breaks -= 1;
                  throw new Error("unreachable");
                }
                return from[key](duel, response);
              },
      }),
  });
  const mine = { field: ["Vorse Raider", "Vorse Raider"] };
  const extra = ["Number 39: Utopia"];
  await app.open({ setup: inPlace({ ...mine, extra }) });
  const toZone = async () => {
    await app.do("answer", {
      ids: [move(app.state, "xyz-summon", "me extra 0")],
    });
    while (app.state.question.kind === "cards")
      await app.do("answer", anyAnswer(app.state, 0));
    assert.equal(app.state.question.kind, "zones");
  };
  // The answer comes at once, so there is no time to tell.
  await toZone();
  const quick = app.state;
  await app.do("answer", { ids: [quick.question.choices[0].id] });
  assert.equal(app.state.question.as, "position");
  await app.do("undo");

  breaks = 1;
  await toZone();
  zones = 0;
  const { question } = app.state;
  assert.deepEqual(toldIn(await unasked(app, "positions")), {
    ...{ code: null, positions: null, lies: null },
  });
  assert.equal(zones, 1);
  assert.deepEqual(app.state.question, question);
  assert.ok(app.inbox.every(({ t, n }) => t !== "positions" || n > quick.n));

  // The same again isn't tried.
  await app.do("undo");
  await toZone();
  zones = 0;
  assert.equal((await unasked(app, "positions")).positions, null);
  assert.equal(zones, 0);
  await app.do("answer", { ids: [question.choices[0].id] });
  assert.equal(app.state.question.as, "position");
  app.close();
});

test("a zone question that may not be seen has no positions told", async () => {
  const setup = setUp({
    mine: { hand: ["Dark Hole"] },
    theirs: { hand: ["Diabellstar the Black Witch", "Dark Hole"] },
  });
  const app = openApp();
  await app.open({ setup });
  await app.do("answer", { ids: ["end"] });
  await app.do("answer", {
    ids: [move(app.state, "special-summon", "you hand 0")],
  });
  while (app.state.question.kind === "cards")
    await app.do("answer", anyAnswer(app.state, 0));
  assert.equal((await unasked(app, "positions")).positions.length, 2);

  // The same game, for one who sees the other seat alone.
  const { kept } = app.state;
  const blind = openApp();
  await blind.open({ kept: { ...kept, setup: { ...kept.setup, sees: [0] } } });
  assert.equal(blind.state.question.kind, "waiting");
  assert.equal(await unasked(blind, "positions"), undefined);
  app.close();
  blind.close();
});

// ------------------------------------------------------------- tokens whose card says "?"

const NIBIRU = "Nibiru, the Primal Being";
/** Each token on the board: its ATK and DEF, and then what it has as its own. */
const tokensOf = ({ board }) =>
  board.cards
    .filter(({ token }) => token !== null)
    .map(({ atk, def, token }) => [atk, def, token.atk, token.def]);
/**
 * Makes one move and answers what it asks, until the board is open again. Nibiru is used as soon as it may be, and a card
 * that is asked for is a token where one can be. Gives the tokens at each question on the way.
 */
async function playMove(app, ...made) {
  const seen = [];
  await app.do("answer", { ids: [move(app.state, ...made)] });
  while (app.state.question.kind !== "open") {
    seen.push(tokensOf(app.state));
    const { question, board } = app.state;
    const is = (test) => (one) =>
      board.cards.some((card) => card.id === one.card && test(card));
    const picked =
      question.kind === "respond"
        ? question.moves.find(is(({ code }) => code === codeNamed(NIBIRU)))
        : question.kind === "cards"
          ? question.choices.find(is(({ token }) => token !== null))
          : undefined;
    const answer = picked ? { ids: [picked.id] } : anyAnswer(app.state, 0);
    assert.equal((await app.do("answer", answer)).t, "state");
  }
  return seen;
}
/** Five Vorse Raiders are Summoned, and Nibiru then Tributes them. `more` is what I have in hand beside them. */
async function meteor(app, more, first = []) {
  const reborn = Array(4).fill("Monster Reborn");
  await app.open({
    setup: inPlace({
      hand: ["Vorse Raider", ...reborn, ...more],
      gy: Array(4).fill("Vorse Raider"),
      theirs: { hand: [NIBIRU] },
    }),
  });
  for (const one of first) await playMove(app, ...one);
  await playMove(app, "normal-summon", "me hand 0");
  for (const at of reborn.keys())
    await playMove(app, "activate", `me hand ${at + 1}`);
}

test('a token whose card says "?" has as its own what its effect gave it, whatever changes it later', async () => {
  const app = openApp();
  await meteor(app, ["Rush Recklessly"]);
  const [atk, def] = [5 * 1900, 5 * 1200];
  assert.deepEqual(tokensOf(app.state), [[atk, def, atk, def]]);
  await playMove(app, "activate", "me hand 5");
  const later = [[atk + 700, def, atk, def]];
  assert.deepEqual(tokensOf(app.state), later);

  await app.do("undo");
  assert.deepEqual(tokensOf(app.state), [[atk, def, atk, def]]);
  await app.do("redo");
  assert.deepEqual(tokensOf(app.state), later);
  const again = openApp();
  assert.equal((await again.open({ kept: app.state.kept })).t, "state");
  assert.deepEqual(again.state.board, app.state.board);
  app.close();
  again.close();
});

test("a change of ATK that is on already as such a token comes is part of its own numbers", async () => {
  const app = openApp();
  const spark = [["activate", "me hand 5"]];
  await meteor(app, ["Luminous Spark", "Magical Citadel of Endymion"], spark);
  const [atk, def] = [5 * 1900 + 500, 5 * 1200 - 400];
  assert.deepEqual(tokensOf(app.state), [[atk, def, atk, def]]);
  // Another Field Spell takes the place of the first.
  await playMove(app, "activate", "me hand 6");
  assert.deepEqual(tokensOf(app.state), [[atk - 500, def + 400, atk, def]]);
  app.close();
});

test("of several such tokens each has its own numbers once all are there, and one that isn't a \"?\" is the file's", async () => {
  const app = openApp();
  const setup = inPlace({ field: ["Number 39: Utopia"] });
  const keys = {
    ...{ id: "me st 0", code: codeNamed("Corrupted Keys"), zone: "st" },
    ...{ slot: 0, up: false, pose: null },
  };
  setup.seats[0].field.push(keys);
  await app.open({ setup });
  const seen = await playMove(app, "activate", keys.id);
  assert.deepEqual(tokensOf(app.state), Array(3).fill([2500, 0, 2500, 0]));
  // Until then both are 0 on each, so that no half of them is ever taken for the whole.
  const early = seen.filter(({ length }) => length > 0);
  assert.ok(early.length > 0);
  for (const [, , ...own] of early.flat()) assert.deepEqual(own, [0, 0]);
  app.close();
});

test("a game with such a token that was kept before its own numbers were told still plays the same", async () => {
  const kept = JSON.parse(
    readFileSync(new URL("../kept/token.json", import.meta.url)),
  );
  // Its cards are the ones that are here, so that newer scripts leave this test what it is.
  const { shared } = readJson(`release.${RELEASE}.json`);
  const app = openApp();
  const reply = await app.open({
    kept: { ...kept, files: { shared, cards: {} } },
  });
  assert.equal(reply.t, "state", reply.why);
  assert.equal(app.list.at(-1).answer, kept.answers.length);
  assert.deepEqual(
    app.state.kept.answers.map(({ sum }) => sum),
    kept.answers.map(({ sum }) => sum),
  );
  assert.deepEqual(tokensOf(app.state), [[10200, 6000, 9500, 6000]]);
  app.close();
});

// ------------------------------------------------------------- kept games

/**
 * The files as a later refresh leaves them: the old ones, and beside them new ones in which one card has other facts or
 * another script.
 */
function refreshed(code, { facts = {}, ...more }) {
  const files = new Map();
  const put = (folder, value) => {
    const text = JSON.stringify(value);
    files.set(`${folder}${hashOf(text)}.json`, Buffer.from(text));
    return hashOf(text);
  };
  const release = readJson(`release.${RELEASE}.json`);
  const part = readJson(`index/${release.index[code % 256]}.json`);
  const card = readJson(`cards/${part[code]}.json`);
  const changed = put("cards/", {
    ...{ ...card, ...more },
    facts: { ...card.facts, ...facts },
  });
  const index = [...release.index];
  index[code % 256] = put("index/", { ...part, [code]: changed });
  return {
    changed,
    release: put("release.", { ...release, index }),
    load: (name) => files.get(name) ?? read(name),
  };
}

test("a kept game opens with its own files, and says what is gone or no longer the same", async () => {
  const raider = codeNamed("Vorse Raider");
  const setup = setUp({
    mine: { hand: ["Vorse Raider", "Dark Hole"] },
  });
  const app = openApp();
  await app.open({ setup });
  await app.do("answer", {
    ids: [move(app.state, "normal-summon", "me hand 0")],
  });
  while (app.state.question.kind !== "open")
    await app.do("answer", anyAnswer(app.state, 0));
  const landed = app.state;
  const [zone] = places(landed, "me hand 0");
  assert.equal(zone, "mz");
  assert.equal(cardOf(landed, "me hand 0").atk, 1900);
  const { kept } = JSON.parse(JSON.stringify(landed));
  assert.ok(kept.answers.every(({ sum }) => typeof sum === "string"));
  app.close();

  const newer = refreshed(raider, { facts: { attack: 2500 } });
  const again = openApp(newer);
  await again.open({ kept });
  assert.deepEqual(again.state.board, landed.board);
  assert.deepEqual(again.state.question, landed.question);
  assert.deepEqual(again.list, app.list);
  again.close();

  const { shared, cards } = kept.files;
  const gone = openApp({
    load: (name) =>
      name === `cards/${cards[raider]}.json` ? null : read(name),
  });
  const lost = await gone.open({ kept });
  assert.equal(lost.why, "files");
  assert.deepEqual(lost.codes, [raider]);
  assert.equal(gone.state, null);
  gone.close();

  // The same answers with another ATK: the first board that isn't the same is the one it lands on.
  const changed = openApp(newer);
  await changed.ask({ t: "hello", v: VERSION, release: newer.release });
  const [state, error] = await changed.all({
    ...{ t: "open", game: "a game" },
    kept: {
      ...kept,
      files: { shared, cards: { ...cards, [raider]: newer.changed } },
    },
  });
  assert.equal(error.why, "differs");
  const answer = app.list.find(({ events }) =>
    events.some(({ t }) => t === "stats"),
  )?.answer;
  assert.equal(error.answer, answer);
  assert.equal(state.t, "state");
  assert.equal(changed.list.at(-1).answer, answer - 1);
  assert.equal(state.can.redo, false);
  changed.close();
});

test("a script that has an error is told as an event, with its card, and the game goes on", async () => {
  const code = codeNamed("Snake-Eye Ash");
  const script = `local s,id=GetID()
function s.initial_effect(c)
  local e1=Effect.CreateEffect(c)
  e1:SetType(EFFECT_TYPE_IGNITION)
  e1:SetRange(LOCATION_HAND)
  e1:SetOperation(function() Duel.NoSuchThing() end)
  c:RegisterEffect(e1)
end`;
  const app = openApp(refreshed(code, { script }));
  const unread = () =>
    app.list
      .flatMap(({ events }) => events)
      .filter(({ t }) => t === "unread")
      .map(({ what }) => what);
  await app.open({ setup: setUp({ mine: { hand: ["Snake-Eye Ash"] } }) });
  assert.deepEqual(unread(), []);
  await app.do("answer", {
    ids: [move(app.state, "activate-effect", "me hand 0")],
  });
  assert.deepEqual(unread(), [`an error in card ${code}'s script`]);
  assert.equal(app.state.question.kind, "open");
  // A step back takes it back, and it is told once each time.
  await app.do("undo");
  assert.deepEqual(unread(), []);
  await app.do("redo");
  assert.equal(unread().length, 1);
  app.close();
});

test("a card whose facts can't be read is left out and logged by its number, and the game goes on", async () => {
  const [one, broken, other] = [
    ...["Dark Hole", "Snake-Eye Ash", "Triple Tactics Talent"].map(codeNamed),
  ];
  const logged = [];
  // It isn't in the game, so only its facts are ever read.
  const app = openApp({
    ...refreshed(broken, { script: ["words of a script"] }),
    log: (words) => logged.push(words),
  });
  await app.open({ setup: setUp({ mine: { hand: ["Dark Hole"] } }) });
  const codes = [one, broken, other];
  const { cards } = await app.ask({ t: "effects", game: "a game", codes });
  assert.deepEqual(
    cards.map(({ code }) => code),
    [one, other],
  );
  assert.equal(logged.length, 1);
  assert.ok(logged[0].includes(String(broken)));
  assert.doesNotMatch(logged[0], /words of|not a function/);
  assert.equal((await app.do("answer", { ids: ["end"] })).t, "state");
  app.close();
});

test("an engine that breaks costs the one move, and the game goes on with another", async () => {
  const engine = breakable();
  const app = openApp({ core: engine.core });
  await app.open({ setup: setUp({ mine: { hand: ["Vorse Raider"] } }) });
  const before = app.state;
  const summon = { ids: [move(before, "normal-summon", "me hand 0")] };
  engine.breaks = true;
  const [state, error] = await app.all({
    ...{ t: "answer", game: before.game, n: before.n, ...summon },
  });
  assert.equal(error.why, "engine");
  assert.equal(engine.started, 2);
  assert.deepEqual(state.board, before.board);
  assert.deepEqual(state.question, before.question);
  assert.equal(app.list.length, before.groups.length);
  assert.equal((await app.do("answer", summon)).t, "state");
  app.close();
});

test("looking ahead gives the choices that then follow, those in piles included", async () => {
  const setup = setUp({
    mine: { hand: ["Monster Reborn", "Vorse Raider", "Dark Hole"] },
    theirs: { hand: ["Dark Hole"] },
  });
  const app = openApp();
  await app.open({ setup });
  // A monster in the GY to choose.
  await app.do("answer", {
    ids: [move(app.state, "normal-summon", "me hand 1")],
  });
  while (app.state.question.kind !== "open")
    await app.do("answer", anyAnswer(app.state, 0));
  await app.do("answer", { ids: [move(app.state, "activate", "me hand 2")] });
  while (app.state.question.kind !== "open")
    await app.do("answer", anyAnswer(app.state, 0));
  assert.deepEqual(places(app.state, "me hand 1").slice(0, 2), ["gy", 0]);

  for (const { id } of app.state.question.moves) {
    const now = app.state;
    const { moves } = await app.do("look", { move: id });
    await app.do("answer", { ids: [id] });
    const { question } = app.state;
    // A move with nothing left to ask is back at an open board.
    if (question.choices !== undefined)
      assert.deepEqual(moves[id], question.choices, id);
    await app.do("undo");
    assert.deepEqual(app.state.board, now.board);
  }
  app.close();
});
