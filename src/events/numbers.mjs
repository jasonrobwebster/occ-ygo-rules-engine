// The engine's numbers for its messages, places, positions, reasons and kinds of card, as this folder reads them. The
// engine itself is never loaded here: it hands over plain messages.
import { MESSAGE as M } from "../engine/numbers.mjs";

export { M as MESSAGE };

const NAMES = new Map(Object.entries(M).map(([name, type]) => [type, name]));
/** A message's name in lower case with dashes, for `unread`. */
export const nameOf = (type) =>
  NAMES.get(type)?.toLowerCase().replaceAll("_", "-") ?? `message ${type}`;

/** A question for a player. It changes nothing on the table. */
export const isQuestion = (type) =>
  (type >= 10 && type <= 26) || type === 132 || (type >= 140 && type <= 143);

/** The question at an open board: what to do next in the Main Phase or the Battle Phase. */
export const isOpenBoard = (type) =>
  type === M.SELECT_BATTLECMD || type === M.SELECT_IDLECMD;

/** Messages that change nothing on the board and say nothing a reader needs. Any other one without a reading is `unread`. */
export const QUIET = new Set([
  // For the screen of the program the engine was written for.
  ...[M.HINT, M.WAITING, M.START, M.UPDATE_DATA, M.UPDATE_CARD],
  ...[M.CARD_HINT, M.PLAYER_HINT, M.SHOW_HINT, M.AI_NAME, M.CARD_SELECTED],
  // Said again by the messages around them.
  ...[M.CHAINED, M.CHAIN_SOLVED, M.BE_CHAIN_TARGET],
  ...[M.BATTLE, M.DAMAGE_STEP_START, M.DAMAGE_STEP_END, M.HAND_RES],
  // Only the order of a Deck, which the engine's field gives.
  M.REFRESH_DECK,
  // What an effect holds on to, or stops, with no card moved.
  ...[M.CARD_TARGET, M.CANCEL_TARGET, M.CREATE_RELATION, M.RELEASE_RELATION],
  ...[M.ATTACK_DISABLED, M.MISSED_EFFECT],
]);

export const LOCATION = {
  deck: 1,
  hand: 2,
  monsters: 4,
  spells: 8,
  gy: 16,
  banished: 32,
  extra: 64,
};
const PILE_AT = { 1: "deck", 2: "hand", 16: "gy", 32: "banished", 64: "extra" };
export const PILES = Object.values(PILE_AT);
export const MONSTERS = ["mz", "emz"];
export const FIELD = ["mz", "emz", "st", "fz"];

/** The engine's place as a zone, a seat and a slot, or null for no place. */
export function zoneOf({ controller: seat, location, sequence }) {
  if (PILE_AT[location] !== undefined)
    return { zone: PILE_AT[location], seat, slot: 0 };
  if (location === LOCATION.monsters)
    return sequence < 5
      ? { zone: "mz", seat, slot: sequence }
      : // The two Extra Monster Zones are shared, and each player counts them from their own left.
        { zone: "emz", seat, slot: seat === 0 ? sequence - 5 : 6 - sequence };
  if (location === LOCATION.spells)
    return sequence === 5
      ? { zone: "fz", seat, slot: 0 }
      : // 6 and 7 are the old rules' Pendulum Zones, which are now the row's two ends.
        {
          zone: "st",
          seat,
          slot: sequence < 5 ? sequence : sequence === 6 ? 0 : 4,
        };
  return null;
}

export const PHASES = {
  1: "draw",
  2: "standby",
  4: "main1",
  // The Battle Phase and its steps.
  8: "battle",
  16: "battle",
  32: "battle",
  64: "battle",
  128: "battle",
  256: "main2",
  512: "end",
};

export const isUp = (position) => (position & 0x5) !== 0;
export const poseOf = (position) => ((position & 0x3) !== 0 ? "atk" : "def");

const has = (table) => (bits) =>
  Object.keys(table).filter((name) => (bits & table[name]) !== 0);

/** Why a card moved, as a list. */
export const reasonsOf = has({
  cost: 0x80,
  effect: 0x40,
  battle: 0x20,
  rule: 0x400,
  destroy: 0x1,
  tribute: 0x2,
  discard: 0x4000,
  material: 0x8,
  // A Normal Summon and a Special Summon.
  summon: 0x10 | 0x800,
  return: 0x20000,
});

/** The Summons that a material's reason names. */
export const summonsOf = has({
  fusion: 0x40000,
  synchro: 0x80000,
  ritual: 0x100000,
  xyz: 0x200000,
  link: 0x10000000,
});

/** A card's type, one bit for each word. A monster of each Summon above has that Summon's. */
export const TYPE = {
  pendulum: 0x1000000,
  ritual: 0x80,
  fusion: 0x40,
  synchro: 0x2000,
  xyz: 0x800000,
  link: 0x4000000,
  token: 0x4000,
};

const ATTRIBUTES = {
  0x1: "earth",
  0x2: "water",
  0x4: "fire",
  0x8: "wind",
  0x10: "light",
  0x20: "dark",
  0x40: "divine",
};
export const attributeOf = (bits) => ATTRIBUTES[bits] ?? null;

/** In the order of their bits. */
const RACES = [
  ...["warrior", "spellcaster", "fairy", "fiend", "zombie", "machine"],
  ...["aqua", "pyro", "rock", "winged-beast", "plant", "insect", "thunder"],
  ...["dragon", "beast", "beast-warrior", "dinosaur", "fish", "sea-serpent"],
  ...["reptile", "psychic", "divine-beast", "creator-god", "wyrm", "cyberse"],
  "illusion",
];
/** The engine gives a race as a BigInt, since it has more than 32 of them. */
export const raceOf = (bits) =>
  RACES.find((_, at) => BigInt(bits) === 1n << BigInt(at)) ?? null;

/** The engine's own words for activating a Pendulum Monster as a Scale. */
export const SCALE_WORDS = 1160n;

/**
 * Which words: a card's number, as `codeOf` gives it, and their place in that card's list. The code is 0 when they are
 * in the engine's own list, and it is null when nothing is said.
 */
export function effectOf(description, codeOf) {
  if (!description) return null;
  const number = Number(description >> 20n);
  return {
    code: number === 0 ? 0 : codeOf(number),
    text: Number(description & 0xfffffn),
  };
}
