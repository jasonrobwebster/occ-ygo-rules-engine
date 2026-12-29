// Reading a set-up: the one place that knows which lists a seat has.

/** The lists of a seat that are only cards in order. Its `field`, which may be left out, says where each one lies. */
export const PILES = ["hand", "deck", "extra"];

/**
 * Every card of one seat, in one form: `{ id, code, zone, slot, order, up, pose }`. Those of the piles come first, and
 * then those in place. `order` counts from 0 in the card's own zone, the first card to be put there being 0, but for a
 * Deck, where 0 is the top.
 */
export function cardsOf(seat) {
  let sent = 0;
  return [
    ...PILES.flatMap((zone) =>
      seat[zone].map(({ id, code }, order) => ({
        ...{ id, code, zone, slot: 0, order, up: false, pose: null },
      })),
    ),
    ...(seat.field ?? []).map((card) => ({
      ...card,
      order: card.zone === "gy" ? sent++ : 0,
    })),
  ];
}
