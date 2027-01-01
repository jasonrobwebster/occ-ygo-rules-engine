// What happened, from the engine's messages: plain events, and the board they add up to. No document and no words are
// written here, and nothing is hidden: what a seat may not see is the host's to leave out.
import { align } from "./align.mjs";
import {
  FIELD,
  MESSAGE as M,
  MONSTERS,
  PHASES,
  QUIET,
  SCALE_WORDS,
  TYPE,
  attributeOf,
  effectOf,
  isOpenBoard,
  isQuestion,
  isUp,
  nameOf,
  poseOf,
  raceOf,
  reasonsOf,
  summonsOf,
} from "./numbers.mjs";
import { createTable } from "./table.mjs";

/** A message about a card that isn't where it says. */
class Lost extends Error {}

/** The two ends of the Spell & Trap row, where Scales go. */
const isEnd = (place) =>
  place?.zone === "st" && (place.slot === 0 || place.slot === 4);

/** A move that names the kind of Summon it is, and the kind. */
const HOW = {
  "synchro-summon": "synchro",
  "xyz-summon": "xyz",
  "link-summon": "link",
};

/**
 * Reads one game, from its opening on. Going back is a new reader that is given fewer answers.
 * - `setup`: the message's own;
 * - `facts(code)`: `{ name, data }` by the app's passcode for a card, or null. `data` is what the engine is given for the
 *   card, `data.code` being the engine's own number for it. Only a token's name is used. A token may have `unknown` too,
 *   `{ atk, def }`: whether its card says "?" there;
 * - `factsOf(number)`: the same by the engine's number, which can be another card's passcode;
 * - `codeOf(number)`: the app's passcode for an engine's number, or the number itself.
 */
export function createReader({ setup, facts, factsOf, codeOf }) {
  const numberOf = (code) => facts(code)?.data.code ?? code;
  const table = createTable(setup, { numberOf, codeOf });
  const { state } = table;
  let made = 0;
  /** A handle for a card the engine makes. An app's own never begins with the mark. */
  const newHandle = () => `~${(made += 1)}`;

  /** What is known of the next Summon: the move that began it, and the cards used for it. */
  const next = { move: null, used: new Set(), kinds: new Set() };
  const unused = () => {
    next.used = new Set();
    next.kinds = new Set();
  };
  const summoned = () => {
    next.move = null;
    unused();
  };

  const tokenOf = (number) => {
    const known = factsOf(number);
    if (!known || (known.data.type & TYPE.token) === 0) return null;
    const { attribute, race, level, attack, defense } = known.data;
    return {
      ...{ name: known.name, attribute: attributeOf(attribute) },
      ...{ race: raceOf(race), level, atk: attack, def: defense },
    };
  };
  /**
   * The tokens that have a "?" on their card: what is told as their own ATK and DEF, by handle. Each is 0/0 while it is
   * `open`, until the engine says that its Summon is complete. It is `closing` from there to the end of what the engine
   * says with that, and then has its numbers for good.
   */
  const own = new Map();
  const open = new Map();
  const closing = new Map();
  /** Gives the tokens that are closing the numbers the field now has. */
  const close = () => {
    for (const [id, unknown] of closing) {
      const { token, atk, def, at } = table.cards.get(id);
      if (at === null) continue;
      own.set(id, {
        atk: unknown.atk ? Math.max(atk ?? 0, 0) : token.atk,
        def: unknown.def ? Math.max(def ?? 0, 0) : token.def,
      });
    }
    closing.clear();
  };
  /** Those on the board, as a map of its own. */
  const ownNow = () =>
    new Map([...own].filter(([id]) => table.cards.get(id).at !== null));

  /** A card that wasn't dealt. */
  const add = (number, owner) => {
    const id = newHandle();
    const token = tokenOf(number);
    const unknown = token && factsOf(number).unknown;
    if (unknown?.atk || unknown?.def) {
      own.set(id, { atk: 0, def: 0 });
      open.set(id, unknown);
    }
    return table.add({ id, code: codeOf(number), number, owner, token });
  };

  /** An effect's words, by the app's own passcode for the card. */
  const wordsOf = (description) => effectOf(description, codeOf);

  /** The last question about a zone, and the zones that can't be used, both as the engine's bits. */
  let asked = null;
  let blocked = 0;
  /**
   * Whether a Pendulum Monster that comes to a zone comes as a Scale. No message says so, and one that is only treated as
   * a Continuous Spell can lie in the same two zones. But it was offered the zones between them as well, so it is a
   * Scale when one of those was free and only the ends were offered.
   */
  const comesAsScale = (card, place) => {
    const isPendulum =
      ((factsOf(card.number)?.data.type ?? 0) & TYPE.pendulum) !== 0;
    if (!isPendulum || !isEnd(place) || asked === null) return false;
    const { seat } = place;
    const has = (mask, half, slot) =>
      ((mask >>> (half * 16 + 8 + slot)) & 1) === 1;
    const offered = (slot) =>
      !has(asked.field_mask, seat === asked.player ? 0 : 1, slot);
    const free = (slot) =>
      !has(blocked, seat, slot) &&
      table.listAt({ zone: "st", seat, slot, host: null }).length === 0;
    return [1, 2, 3].some(free) && ![1, 2, 3].some(offered);
  };

  function read(messages, field) {
    const events = [];
    const say = (t, body = {}) => {
      const event = { t, ...body };
      table.apply(event);
      events.push(event);
    };
    const unread = (what) => events.push({ t: "unread", what });
    const cardAt = (where) => {
      const card = table.find(where);
      if (card === undefined) throw new Lost();
      return card;
    };
    const idsAt = (list) => [...new Set(list.map((at) => cardAt(at).id))];

    /** A card to an engine's place. */
    const move = (card, to, why, isMade = false) => {
      const place = table.placeFor(to, card);
      const zone = place?.zone;
      const up =
        zone === "under" ||
        (place !== null && zone !== "hand" && isUp(to.position));
      const isScale =
        up && ((card.isScale && isEnd(place)) || comesAsScale(card, place));
      say("move", {
        ...{ id: card.id, from: table.placeOf(card), to: place, up },
        pose: MONSTERS.includes(zone) ? poseOf(to.position) : null,
        ...{ made: isMade, why },
      });
      card.isScale = isScale;
      // The answer has been used.
      if (FIELD.includes(zone)) asked = null;
    };

    const moved = ({ card: number, from, to, reason }) => {
      const why = reasonsOf(reason);
      if (from.location === 0) {
        const { controller, location, sequence } = to;
        const there =
          location === 4 ? field[controller].monsters[sequence] : null;
        const card = add(number, there?.owner ?? controller);
        if (card.token === null) unread(`a new card, ${card.code}`);
        return move(card, to, why, true);
      }
      const card = cardAt({ ...from, code: number });
      if (
        why.includes("material") ||
        (why.includes("tribute") && why.includes("summon"))
      ) {
        next.used.add(card.id);
        for (const kind of summonsOf(reason)) next.kinds.add(kind);
      }
      move(card, to, why);
    };

    const summon = (type, card) => {
      const bits = factsOf(card.number)?.data.type ?? 0;
      const ofKind = [...next.kinds, HOW[next.move]].find(
        (kind) => (bits & TYPE[kind]) !== 0,
      );
      let how = ofKind ?? "special";
      if (next.move === "pendulum-summon") how = "pendulum";
      if (type === M.FLIPSUMMONING) how = "flip";
      if (type === M.SUMMONING) how = next.used.size > 0 ? "tribute" : "normal";
      const uses = !["special", "pendulum", "flip"].includes(how);
      say("summon", {
        ...{ id: card.id, how },
        materials: uses ? [...next.used] : [],
      });
      unused();
    };

    const life = (seat, change, why) => {
      const real = Math.max(0, state.lp[seat] + change) - state.lp[seat];
      if (real !== 0) say("lp", { seat, change: real, why });
    };

    const turnOver = (card, up, pose) => {
      if (up !== card.up || pose !== card.pose)
        say("turn-over", { id: card.id, up, pose });
    };

    const pile = (zone, seat) =>
      table.listAt({ zone, seat, slot: 0, host: null });

    const draw = (seat, numbers) => {
      const ids = [];
      for (const number of numbers) {
        const left = pile("deck", seat).filter((id) => !ids.includes(id));
        // The Deck's order may have been changed with no message.
        const id =
          left.findLast((id) => table.cards.get(id).number === number) ??
          left.at(-1);
        if (id === undefined) throw new Lost();
        ids.push(id);
      }
      if (ids.length > 0) say("draw", { seat, ids });
    };

    /** Set cards shuffled among their zones. The message doesn't say how, so the field does. */
    const mix = (cards) => {
      const { seat, zone } = cards[0].at;
      say("shuffle", { seat, zone });
      const row = field[seat][zone === "mz" ? "monsters" : "spells"];
      const there = ({ at }) => row[at.slot]?.code;
      for (const card of cards) {
        const number = there(card);
        if (card.number === number) continue;
        const other = cards.find(
          (each) => each.number === number && there(each) !== number,
        );
        if (other !== undefined) say("swap", { ids: [card.id, other.id] });
      }
    };

    /** A Deck and a GY that change places. `extra` says which of the GY's cards go to the Extra Deck, by their order. */
    const swapPiles = (controller, extra) => {
      const [fromGy, fromDeck] = ["gy", "deck"].map((zone) =>
        pile(zone, controller).map((id) => table.cards.get(id)),
      );
      const send = (card, zone, location, position) =>
        move(
          card,
          {
            ...{ controller, location, position },
            sequence: pile(zone, controller).length,
          },
          ["effect"],
        );
      for (const card of fromDeck) send(card, "gy", 16, 1);
      fromGy.forEach((card, index) =>
        extra.includes(index)
          ? send(card, "extra", 64, 8)
          : send(card, "deck", 1, 8),
      );
    };

    const readOne = (message) => {
      const { type, player: seat } = message;
      switch (type) {
        case M.MOVE:
          return moved(message);
        case M.DRAW:
          return draw(
            seat,
            message.drawn.map(({ code }) => code),
          );
        case M.DECK_TOP: {
          // A card that an effect turns face-up in the Deck.
          const list = pile("deck", seat);
          const id = list[list.length - 1 - message.count];
          const card = table.cards.get(id);
          if (card?.number === message.code)
            turnOver(card, isUp(message.position), null);
          return;
        }
        case M.SHUFFLE_DECK:
          return say("shuffle", { seat, zone: "deck" });
        case M.SHUFFLE_EXTRA:
          return say("shuffle", { seat, zone: "extra" });
        case M.SHUFFLE_HAND:
          table.sortHand(seat, message.cards);
          return say("shuffle", { seat, zone: "hand" });
        case M.SHUFFLE_SET_CARD:
          return mix(message.cards.map(({ from }) => cardAt(from)));
        case M.SWAP_GRAVE_DECK:
          return swapPiles(seat, message.returned_to_extra);
        case M.CONFIRM_CARDS:
        case M.CONFIRM_DECKTOP:
        case M.CONFIRM_EXTRATOP: {
          const ids = idsAt(message.cards);
          if (ids.length > 0) say("reveal", { ids });
          return;
        }
        case M.NEW_TURN:
          return say("turn", { seat, turn: state.turn + 1 });
        case M.NEW_PHASE: {
          const to = PHASES[message.phase];
          if (to === undefined) return unread(`phase ${message.phase}`);
          // The Battle Phase's steps are all the Battle Phase.
          if (to !== state.phase || to === "draw") say("phase", { to });
          return;
        }
        case M.POS_CHANGE: {
          const card = cardAt(message);
          const pose = card.pose === null ? null : poseOf(message.position);
          return turnOver(card, isUp(message.position), pose);
        }
        case M.SET:
          unused();
          return say("set", { id: cardAt(message).id });
        case M.FLIPSUMMONING:
          turnOver(cardAt(message), true, poseOf(message.position));
          return summon(type, cardAt(message));
        case M.SUMMONING:
        case M.SPSUMMONING:
          return summon(type, cardAt(message));
        case M.SPSUMMONED:
          for (const [id, unknown] of open) closing.set(id, unknown);
          open.clear();
          return summoned();
        case M.SUMMONED:
        case M.FLIPSUMMONED:
          return summoned();
        case M.SWAP:
          return say("swap", { ids: idsAt([message.card1, message.card2]) });
        case M.CHAINING: {
          const card = cardAt(message);
          // A Set card is turned face-up by being activated, with no message of its own.
          if (FIELD.includes(card.at.zone)) turnOver(card, true, card.pose);
          if (message.description === SCALE_WORDS) card.isScale = true;
          summoned();
          return say("activate", {
            ...{ id: card.id, link: state.chain.length + 1 },
            ...{ seat: message.triggering_controller },
            place: table.placeOf(card),
            effect: wordsOf(message.description),
          });
        }
        case M.CHAIN_SOLVING:
          unused();
          return say("resolve", { link: message.chain_size });
        case M.CHAIN_NEGATED:
          return say("negated", {
            ...{ link: message.chain_size, what: "activation" },
          });
        case M.CHAIN_DISABLED:
          return say("negated", {
            ...{ link: message.chain_size, what: "effect" },
          });
        case M.CHAIN_END:
          return say("chain-end");
        case M.BECOME_TARGET: {
          const ids = idsAt(message.cards);
          // Link 0 is a target that no chain link chose.
          const link = state.chain.at(-1)?.link ?? 0;
          if (ids.length > 0) say("target", { link, ids });
          return;
        }
        case M.RANDOM_SELECTED:
          return say("random", { ids: idsAt(message.cards) });
        case M.TOSS_COIN:
          return say("coin", { seat, results: message.results.map(Number) });
        case M.TOSS_DICE:
          return say("die", { seat, results: message.results });
        case M.DAMAGE:
          return life(seat, -message.amount, "damage");
        case M.PAY_LPCOST:
          return life(seat, -message.amount, "pay");
        case M.RECOVER:
          return life(seat, message.amount, "gain");
        case M.LPUPDATE:
          return life(seat, message.lp - state.lp[seat], "set");
        case M.EQUIP:
          return say("equip", {
            ...{ id: cardAt(message.card).id, to: cardAt(message.target).id },
          });
        case M.ADD_COUNTER:
        case M.REMOVE_COUNTER: {
          const { counter_type: kind, count } = message;
          const change = type === M.ADD_COUNTER ? count : -count;
          return say("counter", { id: cardAt(message).id, kind, change });
        }
        case M.ATTACK: {
          const to = message.target && cardAt(message.target).id;
          return say("attack", { id: cardAt(message.card).id, to });
        }
        case M.WIN:
          return say("win", { seat: seat < 2 ? seat : null });
        case M.REMOVE_CARDS:
          for (const id of idsAt(message.cards))
            move(table.cards.get(id), { location: 0 }, ["rule"]);
          return;
        case M.SELECT_PLACE:
          asked = message;
          return;
        case M.FIELD_DISABLED:
          blocked = message.field_mask;
          return;
        default:
          if (!QUIET.has(type) && !isQuestion(type)) unread(nameOf(type));
      }
    };

    for (const message of messages)
      try {
        readOne(message);
      } catch (error) {
        if (!(error instanceof Lost)) throw error;
        unread(nameOf(message.type));
      }
    return events;
  }

  const find = (where) => {
    const card = table.find(where);
    return card === undefined
      ? null
      : { id: card.id, code: card.code, place: table.placeOf(card) };
  };

  return {
    /**
     * Takes what the engine said since the last answer, its field now, and what that answer was, which is the group's own
     * `by` or null. Gives
     * - `events`: what happened, which adds up to
     * - `board`: the board now, with nothing hidden;
     * - `own`: what the tokens on it whose card says "?" have as their own, `{ atk, def }` by handle. The board has the
     *   card file's 0 for a "?", and stays so, since a kept game has a sum of it;
     * - `find(where)`: the card at an engine's place on the board now, as `{ id, code, place }`, or null. `where` has
     *   `controller`, `location` and `sequence`, and `code` and `overlay_sequence` when the engine gave them.
     */
    take(messages, field, by = null) {
      if (by !== null && by.do !== null) next.move = by.do;
      const events = read(messages, field);
      events.push(...align(table, field, add));
      if (messages.some(({ type }) => isOpenBoard(type))) summoned();
      close();
      return { events, board: table.board(), own: ownNow(), find };
    },
  };
}
