// The engine's own field, which has the last word after every answer. What the engine never sends a message for (a
// monster's ATK, DEF and Level, an equip that ends, and counters that go with nothing said) becomes an ordinary event
// here. Anything else that differs is put right and said to be `corrected`.
import { MONSTERS, isUp, poseOf, zoneOf } from "./numbers.mjs";
import { ROWS } from "./table.mjs";

/** Every place of the field that the engine lists, with its cards in the engine's order. */
function placesOf(field) {
  const places = [];
  field.forEach((side, seat) => {
    for (const zone of ["hand", "deck", "extra", "gy", "banished"])
      places.push({
        at: { zone, seat, slot: 0, host: null },
        cards: side[zone].filter(Boolean),
      });
    for (const [row, location] of ROWS)
      side[row].forEach((card, sequence) => {
        const at = { ...zoneOf({ controller: seat, location, sequence }) };
        // The old rules' Pendulum Zones, and an Extra Monster Zone that the other seat's monster is in.
        const twice =
          (location === 8 && sequence > 5) ||
          (at.zone === "emz" &&
            field[1 - seat].monsters[sequence === 5 ? 6 : 5]);
        if (card === null && twice) return;
        places.push({
          at: { ...at, host: null },
          cards: card === null ? [] : [card],
        });
      });
  });
  return places;
}

/**
 * Makes the table the engine's field, and returns the events that did it. `mint(number, owner)` puts a card on the table
 * that no message told of.
 */
export function align(table, field, mint) {
  const { cards, listAt, state } = table;
  const events = [];
  const correct = (what, card, seat = null) =>
    events.push({
      ...{ t: "corrected", what, card: card && table.shown(card) },
      seat,
    });
  const change = (event) => {
    table.apply(event);
    events.push(event);
  };

  field.forEach(({ lp: theirs }, seat) => {
    // The engine lets life points run below zero, which it writes as a very large number.
    const lp = theirs >= 2 ** 31 ? 0 : theirs;
    if (lp === state.lp[seat]) return;
    state.lp[seat] = lp;
    correct("lp", null, { seat, lp });
  });

  /** The cards that weren't where the engine has them, or as it has them. */
  const moved = new Set();
  /** The engine's card for each of ours. */
  const theirs = new Map();

  /** Makes places hold what the engine says they hold, `[{ at, cards: [{ code, … }] }]`. */
  function fit(places) {
    const open = [];
    const loose = new Set();
    const wanted = places.map(({ at, cards: list }) => {
      const mine = listAt(at);
      const is = (id, their) => cards.get(id)?.number === their.code;
      // One of two copies may lie face-up in a Deck or an Extra Deck.
      const isAsIs = (id, their) =>
        is(id, their) &&
        (at.zone === "hand" ||
          their.position === undefined ||
          cards.get(id).up === isUp(their.position));
      const found = list.map((their, index) =>
        isAsIs(mine[index], their) ? mine[index] : null,
      );
      const left = mine.filter((id, index) => found[index] !== id);
      // Two of the same card keep the order we had. The engine can't tell them apart either.
      for (const same of [isAsIs, is])
        list.forEach((their, index) => {
          if (found[index] !== null) return;
          const other = left.findIndex((id) => same(id, their));
          if (other >= 0) [found[index]] = left.splice(other, 1);
        });
      list.forEach((their, index) => {
        if (found[index] === null) open.push({ found, index, their, at });
      });
      for (const id of left) loose.add(id);
      return { at, found, list };
    });
    for (const { found, index, their, at } of open) {
      const is = (id) => cards.get(id).number === their.code;
      let id =
        [...loose].find(is) ??
        [...cards.keys()].find((id) => cards.get(id).at === null && is(id));
      const old = listAt(at)[index];
      if (id === undefined && loose.has(old)) {
        // The same card, whose number has changed where it lies.
        const code = table.codeOf(their.code);
        Object.assign(cards.get(old), { number: their.code, code });
        id = old;
      }
      id ??= mint(their.code, their.owner ?? at.seat).id;
      found[index] = id;
      loose.delete(id);
      moved.add(id);
    }
    for (const id of loose) {
      cards.get(id).at = null;
      moved.add(id);
    }
    for (const { at, found, list } of wanted) {
      listAt(at).splice(0, Infinity, ...found);
      found.forEach((id, index) => {
        const card = cards.get(id);
        // A shared Extra Monster Zone is one place, whoever controls the monster in it.
        if (at.zone === "emz" && card.at?.seat !== at.seat) moved.add(id);
        card.at = { ...at };
        theirs.set(id, list[index]);
      });
    }
  }

  const places = placesOf(field);
  fit(places);
  // Materials are listed with their monster, so they are looked at once every monster has its place.
  fit(
    places
      .filter(
        ({ at, cards: { length } }) => MONSTERS.includes(at.zone) && length,
      )
      .map(({ at, cards: [their] }) => ({
        at: { zone: "under", seat: at.seat, slot: 0, host: listAt(at)[0] },
        cards: (their.overlayCards ?? []).map((code) => ({ code })),
      })),
  );

  for (const [id, their] of theirs) {
    const card = cards.get(id);
    const { zone } = card.at;
    const up =
      zone === "under" || (zone !== "hand" && isUp(their.position ?? 0));
    const pose = MONSTERS.includes(zone) ? poseOf(their.position) : null;
    if (up === card.up && pose === card.pose) continue;
    Object.assign(card, { up, pose });
    moved.add(id);
  }
  for (const id of moved) {
    const card = cards.get(id);
    table.settle(card);
    if (card.at !== null) correct("place", card);
    // No board has it any more, so the correction is that it left.
    else {
      correct("gone", null);
      events.push({
        ...{ t: "move", id, from: null, to: null, up: false, pose: null },
        ...{ made: false, why: [] },
      });
    }
  }

  for (const [row, location] of ROWS)
    field.forEach((side, controller) =>
      side[row].forEach((their, sequence) => {
        if (their === null) return;
        const card = table.find({ controller, location, sequence });
        // A card that is about to leave its zone loses them all at once, and the engine only says so of some.
        if (Object.keys(their.counters ?? {}).length === 0)
          for (const [kind, count] of Object.entries(card.counters))
            change({
              ...{ t: "counter", id: card.id },
              ...{ kind: Number(kind), change: -count },
            });
        else if (readCounters(card, their)) correct("counters", card);

        const to =
          their.equipCard == null
            ? null
            : (table.find(their.equipCard)?.id ?? null);
        if (to === null && card.equip !== null)
          change({ t: "equip", id: card.id, to });
        else if (to !== card.equip) {
          card.equip = to;
          correct("equip", card);
        }

        // The engine gives this number for a Pendulum Monster that only lies there as a Continuous Spell, too.
        card.scale = card.isScale ? (their.leftScale ?? null) : null;

        if (location !== 4 || !card.up) return;
        const link = their.link?.rating > 0;
        const now = {
          atk: their.attack ?? null,
          def: link ? null : (their.defense ?? null),
          level: link ? their.link.rating : their.rank || their.level || null,
        };
        if (Object.keys(now).some((key) => now[key] !== card[key]))
          change({ t: "stats", id: card.id, ...now });
      }),
    );
  return events;
}

/**
 * Whether a card's counters weren't the engine's, which they are afterwards. The engine package keeps one of two kinds of
 * counter that have the same count on one card, so a kind that is missing beside such a one is believed.
 */
function readCounters(card, { counters }) {
  const counts = Object.values(counters);
  const right = { ...counters };
  for (const [kind, count] of Object.entries(card.counters))
    if (!(kind in right) && counts.includes(count)) right[kind] = count;
  const kinds = new Set([...Object.keys(right), ...Object.keys(card.counters)]);
  const same = [...kinds].every(
    (kind) => (right[kind] ?? 0) === (card.counters[kind] ?? 0),
  );
  if (!same) card.counters = right;
  return !same;
}
