// One duel in EDOPro's core, through the package's public functions: open it, answer it, look at it, close it.
import {
  DUEL_MODE,
  LOCATION as L,
  LOG,
  MESSAGE as M,
  POSITION,
  PROCESS,
  QUERY,
} from "./numbers.mjs";

const PILE_AT = { hand: L.HAND, deck: L.DECK, extra: L.EXTRA };
/** Where a card in place at the start goes, by its zone. The Field Zone is the sixth of the Spell & Trap Zones. */
const PLACED_AT = {
  mz: (slot) => [L.MZONE, slot],
  st: (slot) => [L.SZONE, slot],
  fz: () => [L.SZONE, 5],
  gy: () => [L.GRAVE, 0],
};
const positionOf = ({ up, pose }) => {
  if (!up) return POSITION.FACEDOWN_DEFENSE;
  return pose === "def" ? POSITION.FACEUP_DEFENSE : POSITION.FACEUP_ATTACK;
};
const LIFE = { startingLP: 8000, startingDrawCount: 0, drawCountPerTurn: 1 };

const isPrompt = ({ type }) =>
  (type >= M.SELECT_BATTLECMD && type <= M.SELECT_UNSELECT_CARD) ||
  (type >= M.ANNOUNCE_RACE && type <= M.ANNOUNCE_NUMBER) ||
  type === M.ROCK_PAPER_SCISSORS;

/** Thrown when the engine won't take an answer. */
export class NotTaken extends Error {
  name = "NotTaken";
}

/** The set-up's 64 hex digits as the engine's four numbers, each from its lowest byte up. */
const seedOf = (hex) =>
  [0, 16, 32, 48].map((at) =>
    BigInt(
      `0x${hex
        .slice(at, at + 16)
        .match(/../g)
        .reverse()
        .join("")}`,
    ),
  );

/**
 * Opens a duel and runs it to its first question, in parts: it stops after each, so that other work may come in between,
 * and gives the duel at the end. Left half-way with `return()`, it closes what it opened.
 * - `seats`: for each seat its cards, `{ code, zone, slot, up, pose }`, `code` being the engine's number, and a Deck's from
 *   its top card down. Both seats' piles are dealt first, and then the cards in place are put down in the order given;
 * - `book`: the scripts and facts there are. `book.data(number)` and `book.script(name)` answer the engine, and
 *   `book.check()` throws when one it asked for isn't here yet, since the engine would play on with a card that does
 *   nothing. It is called once all the cards are in, and may be called after any part. `book.codeOf(number)` is the app's
 *   own number for a card;
 * - `log`: told of trouble in words that name cards by the app's number and never hold a script's text.
 */
export function* openInParts(core, { seed, seats, book, log = () => {} }) {
  const duel = { core, book, messages: [], prompt: null, ended: false };
  /** The scripts that had an error, in words, since whoever plays the duel last emptied it. */
  duel.failed = new Set();
  /** The scripts that the one being read asks for, put off until after it, or null when they are read at once. */
  let later = null;
  let whole = false;
  duel.handle = core.createDuel({
    flags: DUEL_MODE.MODE_MR5,
    seed: seedOf(seed),
    team1: LIFE,
    team2: LIFE,
    cardReader: (number) => book.data(number),
    scriptReader(name) {
      const text = book.script(name);
      if (later === null || text === null) return text;
      later.push([name, text]);
      // Read as a script with nothing in it. The package takes "" for one that isn't there.
      return " ";
    },
    errorHandler(type, text) {
      // What follows from a script that isn't here yet is played again once it is.
      if (type !== LOG.ERROR || book.lacks()) return;
      if (/script not found/i.test(text)) return;
      // Only which card it was. The rest of the line can quote the script.
      const number = /\bc(\d+)\.lua/.exec(text)?.[1];
      const where =
        number === undefined
          ? "a script"
          : `card ${book.codeOf(Number(number))}'s script`;
      duel.failed.add(`an error in ${where}`);
      log(`An error in ${where}`);
    },
  });
  if (duel.handle === null) throw new Error("The engine made no duel");
  const read = (name, text) => {
    const taken = text !== null && core.loadScript(duel.handle, name, text);
    book.check();
    if (!taken) throw new Error(`The engine refused ${name}`);
  };
  try {
    yield;
    read("constant.lua", book.script("constant.lua"));
    yield;
    // The longest part by far, were it one: its last lines ask for some twenty other files, and nothing comes after
    // them. So those are read one by one after it, in the same order.
    later = [];
    read("utility.lua", book.script("utility.lua"));
    const asked = later;
    later = null;
    for (const [name, text] of asked) {
      yield;
      read(name, text);
    }
    const give = (team, code, [location, sequence], position) =>
      core.duelNewCard(duel.handle, {
        ...{ team, duelist: 0, code, controller: team },
        ...{ location, sequence, position },
      });
    for (const [team, cards] of seats.entries())
      for (const [zone, location] of Object.entries(PILE_AT)) {
        const pile = cards.filter((card) => card.zone === zone);
        // The engine puts each new card on top, so a Deck is given from its bottom card up.
        for (const { code } of zone === "deck" ? pile.toReversed() : pile) {
          yield;
          give(team, code, [location, 0], POSITION.FACEDOWN_DEFENSE);
        }
      }
    for (const [team, cards] of seats.entries())
      for (const card of cards) {
        const placed = PLACED_AT[card.zone]?.(card.slot);
        if (placed === undefined) continue;
        yield;
        give(team, card.code, placed, positionOf(card));
      }
    book.check();
    yield;
    core.startDuel(duel.handle);
    run(duel);
    whole = true;
    return duel;
  } finally {
    if (!whole) closeDuel(duel);
  }
}

/** Runs to the next question. The messages up to it, and it among them, are left in `duel.messages`. */
function run(duel) {
  const { core, handle, book } = duel;
  duel.messages = [];
  duel.prompt = null;
  for (;;) {
    const status = core.duelProcess(handle);
    book.check();
    duel.messages.push(...core.duelGetMessage(handle));
    if (duel.messages.some(({ type }) => type === M.RETRY))
      throw new NotTaken("The engine didn't take an answer");
    if (
      status === PROCESS.END ||
      duel.messages.some(({ type }) => type === M.WIN)
    ) {
      duel.ended = true;
      return;
    }
    if (status === PROCESS.WAITING) {
      duel.prompt = duel.messages.findLast(isPrompt) ?? {
        type: null,
        player: 0,
      };
      return;
    }
  }
}

export function answerDuel(duel, response) {
  duel.core.duelSetResponse(duel.handle, response);
  run(duel);
}

export const closeDuel = (duel) => duel.core.destroyDuel(duel.handle);

const FLAGS = Object.values(QUERY).reduce((bits, flag) => bits | flag, 0);
const PLACES = {
  hand: L.HAND,
  deck: L.DECK,
  extra: L.EXTRA,
  gy: L.GRAVE,
  banished: L.REMOVED,
  monsters: L.MZONE,
  spells: L.SZONE,
};

/**
 * One card's facts, with two of the package's mistakes put right: it gives counters as count to kind, and a number below
 * zero as a huge one. Two kinds of counter with the same count on one card still arrive as one.
 */
function putRight(card) {
  if (card === null) return null;
  const { attack, defense, counters } = card;
  return {
    ...card,
    ...(attack !== undefined && { attack: attack | 0 }),
    ...(defense !== undefined && { defense: defense | 0 }),
    ...(counters !== undefined && {
      counters: Object.fromEntries(
        Object.entries(counters).map(([count, kind]) => [kind, Number(count)]),
      ),
    }),
  };
}

/**
 * Where every card is, asked of the engine and not worked out from its messages. For each seat, `lp` and the lists of
 * PLACES, in the engine's own order, with null for an empty zone.
 */
export function fieldOf({ core, handle }) {
  const { players } = core.duelQueryField(handle);
  return [0, 1].map((controller) => ({
    lp: players[controller].lp,
    ...Object.fromEntries(
      Object.entries(PLACES).map(([zone, location]) => [
        zone,
        core
          .duelQueryLocation(handle, { flags: FLAGS, controller, location })
          .map(putRight),
      ]),
    ),
  }));
}
