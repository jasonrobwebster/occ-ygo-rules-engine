// The events as an app would add them up, written apart from the reader, so that whole games can check one against the
// other. The program itself never uses it.

const FIELD = ["mz", "emz", "st", "fz"];
const MONSTERS = ["mz", "emz"];

const key = ({ zone, seat, slot, host }) =>
  zone === "under"
    ? `under ${host}`
    : `${zone} ${zone === "emz" ? "" : seat} ${slot}`;

/**
 * The board after some events, from the board before them. What no event says is left as it was: the order of a Deck or an
 * Extra Deck that was shuffled, and whether a card is a Scale. A card the engine made has only its place, and null for what it is.
 */
export function addUp(before, events) {
  const board = structuredClone(before);
  const card = (id) => board.cards.find((each) => each.id === id);
  const others = (place, id) =>
    board.cards.filter(
      (each) => each.id !== id && each.place && key(each.place) === key(place),
    );

  const lift = (one) => {
    if (one.place === null) return;
    for (const each of others(one.place, one.id))
      if (each.place.order > one.place.order) each.place.order -= 1;
    one.place = null;
  };
  const lay = (one, place) => {
    for (const each of others(place, one.id))
      if (each.place.order >= place.order) each.place.order += 1;
    one.place = { ...place };
    for (const each of board.cards)
      if (each.place?.host === one.id) each.place.seat = place.seat;
  };
  const tidy = (one) => {
    const { place, up } = one;
    const zone = place?.zone;
    if (!FIELD.includes(zone)) one.equip = null;
    if (!FIELD.includes(zone) || !up) one.counters = {};
    if (!MONSTERS.includes(zone) || !up)
      Object.assign(one, { atk: null, def: null, level: null });
  };

  const HOW = {
    move({ id, to, up, pose, made }) {
      if (made)
        board.cards.push({
          ...{ id, code: null, owner: null, token: null, place: null },
          ...{ atk: null, def: null, level: null, counters: {}, equip: null },
        });
      const one = card(id);
      lift(one);
      if (to !== null) lay(one, to);
      Object.assign(one, { up, pose });
      tidy(one);
    },
    draw({ seat, ids }) {
      for (const id of ids) {
        const one = card(id);
        lift(one);
        const place = { zone: "hand", seat, slot: 0, order: 0, host: null };
        lay(one, { ...place, order: others(place, id).length });
        one.up = false;
      }
    },
    "turn-over"({ id, up, pose }) {
      Object.assign(card(id), { up, pose });
      tidy(card(id));
    },
    swap({ ids }) {
      const [one, two] = ids.map(card);
      const [first, second] = [one.place, two.place];
      one.place = null;
      two.place = null;
      lay(one, second);
      lay(two, first);
    },
    activate({ id, link }) {
      board.chain.push({ link, id, negated: false });
    },
    resolve({ link }) {
      board.chain = board.chain.filter((each) => each.link <= link);
    },
    negated({ link }) {
      for (const each of board.chain)
        if (each.link === link) each.negated = true;
    },
    "chain-end"() {
      board.chain = [];
    },
    stats({ id, atk, def, level }) {
      Object.assign(card(id), { atk, def, level });
    },
    counter({ id, kind, change }) {
      const { counters } = card(id);
      counters[kind] = (counters[kind] ?? 0) + change;
      if (counters[kind] <= 0) delete counters[kind];
    },
    equip({ id, to }) {
      card(id).equip = to;
    },
    lp({ seat, change }) {
      board.lp[seat] += change;
    },
    phase({ to }) {
      board.phase = to;
    },
    turn({ seat, turn }) {
      Object.assign(board, { seat, turn });
    },
    corrected({ card: right, seat }) {
      if (seat !== null) board.lp[seat.seat] = seat.lp;
      if (right === null) return;
      if (card(right.id) === undefined)
        board.cards.push({ id: right.id, place: null });
      const one = card(right.id);
      lift(one);
      Object.assign(one, structuredClone(right), { place: null });
      lay(one, right.place);
    },
  };
  for (const event of events) HOW[event.t]?.(event);
  board.cards = board.cards.filter(({ place }) => place !== null);
  return board;
}

/** What two boards of one moment disagree on, in words, but for what no event says. Empty when they are the same. */
export function differences(added, board) {
  const words = [];
  const say = (what, one, two) => {
    const [a, b] = [JSON.stringify(one), JSON.stringify(two)];
    if (a !== b) words.push(`${what}: ${a} and ${b}`);
  };
  const plain = ({ place, up, pose, counters, ...card }) => ({
    place: {
      ...place,
      order: ["deck", "extra"].includes(place.zone) ? null : place.order,
    },
    ...{ up, pose, atk: card.atk, def: card.def, level: card.level },
    counters: Object.entries(counters).sort(),
    equip: card.equip,
  });
  const inOrder = ({ zone, seat, slot, order, host, ...rest }) => ({
    ...{ zone, seat, slot, order, host },
    ...rest,
  });
  for (const part of ["turn", "seat", "phase", "lp", "chain"])
    say(part, added[part], board[part]);
  const there = new Map(board.cards.map((card) => [card.id, card]));
  for (const card of added.cards) {
    const other = there.get(card.id);
    there.delete(card.id);
    if (other === undefined) {
      words.push(`${card.id}: only by the events`);
      continue;
    }
    const [one, two] = [plain(card), plain(other)];
    say(
      card.id,
      { ...one, place: inOrder(one.place) },
      { ...two, place: inOrder(two.place) },
    );
  }
  for (const id of there.keys()) words.push(`${id}: only on the board`);
  return words;
}
