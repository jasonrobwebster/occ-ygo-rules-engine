// The app deals, not the program. This is the example's way: a seed, a shuffle, five cards each.

/** The same numbers from the same words, every time. */
export function luckOf(words) {
  let state = 0x811c9dc5;
  for (const letter of words)
    state = Math.imul(state ^ letter.codePointAt(0), 0x01000193) >>> 0;
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = Math.imul(state ^ (state >>> 15), state | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return (mixed ^ (mixed >>> 14)) >>> 0;
  };
  /** A whole number from 0 up to, not including, `count`. */
  const below = (count) => next() % count;
  return {
    below,
    one: (list) => list[below(list.length)],
    shuffled(list) {
      const out = [...list];
      for (let at = out.length - 1; at > 0; at -= 1) {
        const other = below(at + 1);
        [out[at], out[other]] = [out[other], out[at]];
      }
      return out;
    },
    /** 64 hex digits, for the engine's own luck. */
    hex: () =>
      Array.from({ length: 8 }, () =>
        next().toString(16).padStart(8, "0"),
      ).join(""),
  };
}

const HAND = 5;

/** A set-up from two decks, each `{ main, extra }` with lists of passcodes, or from a hand chosen by its passcodes. */
export function dealt(decks, words, { sees = [0, 1], hands = [] } = {}) {
  const luck = luckOf(words);
  const seats = decks.map(({ main, extra }, seat) => {
    const left = luck.shuffled(main);
    const hand = (hands[seat] ?? []).map((code) => {
      const at = left.indexOf(code);
      if (at < 0) throw new Error(`Card ${code} isn't in the deck`);
      return left.splice(at, 1)[0];
    });
    hand.push(...left.splice(0, HAND - hand.length));
    const named = (list, zone) =>
      list.map((code, at) => ({ id: `${seat}-${zone}-${at}`, code }));
    return {
      hand: named(hand, "hand"),
      deck: named(left, "deck"),
      extra: named(extra, "extra"),
    };
  });
  return { seed: luck.hex(), sees, seats };
}
