// Which card is where, and how it stands. Only events change it, so what the events add up to is this table by
// construction, and holding it against the engine's own field (align.mjs) checks the events themselves.
//
// What an event doesn't say, because it always follows:
// - a card that leaves the field, or is turned face-down, loses its counters and its numbers, and one that leaves the
//   field is no longer equipped;
// - a card's `order` closes up when one before it leaves its pile.
import { cardsOf } from "../messages/setup.mjs";
import { FIELD, LOCATION, MONSTERS, PILES, zoneOf } from "./numbers.mjs";

const isPile = ({ zone }) => PILES.includes(zone);
const keyOf = ({ zone, seat, slot, host }) => {
  if (zone === "under") return `under:${host}`;
  return zone === "emz" ? `emz:${slot}` : `${seat}:${zone}:${slot}`;
};

/** The engine's lists of a side's field, as `[its list, its location]`. */
export const ROWS = [
  ["monsters", LOCATION.monsters],
  ["spells", LOCATION.spells],
];

/** `numberOf(code)` gives the engine's number for a passcode, which isn't always the same one. */
export function createTable(setup, numberOf) {
  const cards = new Map();
  /** The cards of each place, in the engine's order: a Deck's last card is its top. */
  const held = new Map();
  /** The app's passcode for each of the engine's numbers. */
  const codes = new Map();
  let arrivals = 0;
  const state = {
    ...{ turn: 0, seat: 0, phase: "draw" },
    lp: [8000, 8000],
    chain: [],
  };

  const listAt = (at) => {
    const key = keyOf(at);
    if (!held.has(key)) held.set(key, []);
    return held.get(key);
  };

  function add({ id, code, number, owner, token = null }) {
    const card = {
      ...{ id, code, number, owner, token },
      /** `{ zone, seat, slot, host }`, or null for a card that isn't in the game. */
      at: null,
      ...{ up: false, pose: null, atk: null, def: null, level: null },
      ...{ counters: {}, equip: null, scale: null },
      /** Known to be a Scale, for as long as it stays where it is. */
      isScale: false,
      /** When it came to where it is. A hand is given in this order, whatever order the engine sorts it in. */
      arrived: 0,
    };
    cards.set(id, card);
    return card;
  }

  function take(card) {
    if (card.at === null) return;
    const list = listAt(card.at);
    list.splice(list.indexOf(card.id), 1);
    card.at = null;
  }

  function put(card, { zone, seat, slot, order, host }) {
    const list = listAt({ zone, seat, slot, host });
    let index = order;
    if (zone === "hand") index = list.length;
    if (zone === "deck") index = Math.max(0, list.length - order);
    list.splice(index, 0, card.id);
    card.at = { zone, seat, slot, host };
    card.arrived = arrivals += 1;
  }

  /** Forgets what a card can't have where it is and as it lies. */
  function settle(card) {
    const zone = card.at?.zone;
    if (!FIELD.includes(zone)) card.equip = null;
    if (!FIELD.includes(zone) || !card.up) card.counters = {};
    if (!MONSTERS.includes(zone)) card.pose = null;
    if (!MONSTERS.includes(zone) || !card.up)
      Object.assign(card, { atk: null, def: null, level: null });
  }

  setup.seats.forEach((theirs, seat) => {
    for (const { id, code, zone, slot, order, up, pose } of cardsOf(theirs)) {
      const number = numberOf(code);
      if (!codes.has(number)) codes.set(number, code);
      const card = add({ id, code, number, owner: seat });
      put(card, { zone, seat, slot, order, host: null });
      Object.assign(card, { up, pose });
    }
  });

  /** The seat of a card under another is that of the one above. */
  const seatOf = ({ seat, host }) =>
    host === null ? seat : (cards.get(host).at?.seat ?? seat);

  function orderOf(card) {
    const list = listAt(card.at);
    if (card.at.zone === "hand")
      return list.filter((id) => cards.get(id).arrived < card.arrived).length;
    const index = list.indexOf(card.id);
    return card.at.zone === "deck" ? list.length - 1 - index : index;
  }

  const placeOf = (card) =>
    card.at === null
      ? null
      : { ...card.at, seat: seatOf(card.at), order: orderOf(card) };

  /** One card as the board has it. */
  const shown = (card) => ({
    ...{ id: card.id, code: card.code, owner: card.owner },
    place: placeOf(card),
    ...{ up: card.up, pose: card.pose },
    ...{ atk: card.atk, def: card.def, level: card.level },
    counters: { ...card.counters },
    ...{ equip: card.equip, scale: card.scale, token: card.token },
  });

  function apply(event) {
    const card = cards.get(event.id);
    switch (event.t) {
      case "move":
        take(card);
        if (event.to !== null) put(card, event.to);
        Object.assign(card, { up: event.up, pose: event.pose });
        Object.assign(card, { scale: null, isScale: false });
        return settle(card);
      case "draw":
        for (const drawn of event.ids.map((id) => cards.get(id))) {
          take(drawn);
          put(drawn, { zone: "hand", seat: event.seat, slot: 0, host: null });
          drawn.up = false;
        }
        return;
      case "turn-over":
        Object.assign(card, { up: event.up, pose: event.pose });
        return settle(card);
      case "swap": {
        const [one, two] = event.ids.map((id) => cards.get(id));
        const [first, second] = [placeOf(one), placeOf(two)];
        take(one);
        take(two);
        put(one, second);
        return put(two, first);
      }
      case "activate": {
        const { link, id } = event;
        state.chain = [...state.chain, { link, id, negated: false }];
        return;
      }
      case "resolve":
        // The links above it are done.
        state.chain = state.chain.slice(0, event.link);
        return;
      case "negated":
        state.chain = state.chain.map((each) =>
          each.link === event.link ? { ...each, negated: true } : each,
        );
        return;
      case "chain-end":
        state.chain = [];
        return;
      case "stats": {
        const { atk, def, level } = event;
        Object.assign(card, { atk, def, level });
        return;
      }
      case "counter": {
        const { [event.kind]: had = 0, ...others } = card.counters;
        const count = had + event.change;
        card.counters = count > 0 ? { ...others, [event.kind]: count } : others;
        return;
      }
      case "equip":
        card.equip = event.to;
        return;
      case "lp":
        state.lp[event.seat] += event.change;
        return;
      case "phase":
        state.phase = event.to;
        return;
      case "turn":
        Object.assign(state, { seat: event.seat, turn: event.turn });
    }
  }

  return {
    ...{ state, cards, add, apply, settle, placeOf, listAt, shown },
    /** The app's passcode for an engine's number, or the number itself. */
    codeOf: (number) => codes.get(number) ?? number,

    /**
     * The card at an engine's place, or undefined. `number` settles it in a pile whose order the engine never told us.
     */
    find(where, number = where.code) {
      const at = zoneOf(where);
      if (at === null) return undefined;
      let list = listAt(at);
      let index = isPile(at) ? where.sequence : 0;
      if (where.overlay_sequence !== undefined) {
        list = held.get(`under:${list[index]}`) ?? [];
        index = where.overlay_sequence;
      }
      const told = cards.get(list[index]);
      // On the field its place decides, since a card's number can change there.
      if (told !== undefined && (!isPile(at) || number === undefined))
        return told;
      if (told?.number === number) return told;
      const other = list.findLast((id) => cards.get(id).number === number);
      return other === undefined ? told : cards.get(other);
    },

    /** The place that a card is about to have, from the engine's. Null when it leaves the game. */
    placeFor(to, card) {
      const zone = zoneOf(to);
      if (zone === null) return null;
      const at = { ...zone, host: null };
      if (to.overlay_sequence !== undefined) {
        const host = listAt(at)[isPile(at) ? to.sequence : 0];
        const under = { zone: "under", seat: at.seat, slot: 0, host };
        return { ...under, order: to.overlay_sequence };
      }
      const others = listAt(at).filter((id) => id !== card.id).length;
      const order = {
        hand: others,
        deck: Math.max(0, others - to.sequence),
        ...{ mz: 0, emz: 0, st: 0, fz: 0 },
      }[at.zone];
      return { ...at, order: order ?? Math.min(to.sequence, others) };
    },

    /** Puts a hand in the engine's order, to find its cards by. The board keeps its own. */
    sortHand(seat, numbers) {
      const list = listAt({ zone: "hand", seat, slot: 0, host: null });
      const left = [...list];
      const sorted = numbers.flatMap((number) => {
        const at = left.findIndex((id) => cards.get(id).number === number);
        return at < 0 ? [] : left.splice(at, 1);
      });
      list.splice(0, list.length, ...sorted, ...left);
    },

    /** The whole board. `scale` is the one thing on it that no event says. */
    board: () => ({
      ...{ turn: state.turn, seat: state.seat, phase: state.phase },
      lp: [...state.lp],
      cards: [...cards.values()].filter(({ at }) => at !== null).map(shown),
      chain: [...state.chain],
    }),
  };
}
