// One card's facts as the engine wants them, from the plain facts file. FACTS.md says how the file looks.

const plain = (text) =>
  text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
const squash = (text) => plain(text).replace(/[^a-z0-9]/g, "");

const upper = (word) => word.toUpperCase().replaceAll("-", "_");

/**
 * Tells which archetypes a card belongs to. A wrong one gives no error in the engine, only a wrong list of cards.
 * A card belongs when its name has the archetype's words as whole words, or when its text says it is always treated as
 * one. Words inside a longer word count only when the archetype is listed for the card too: the list alone also has
 * archetypes that a card only supports.
 */
export function archetypeFinder(archetypes, byHand) {
  const patterns = archetypes.map(([constant, number]) => {
    const words = constant.slice("SET_".length).toLowerCase().split("_");
    // Marks may sit between letters ("D/D"), anything between words, and a number may follow ("LV5").
    const inside = words
      .map((word) => [...word].join("[./'’]*"))
      .join("[^a-z0-9]*");
    return {
      constant,
      number,
      squashed: words.join(""),
      inside: new RegExp(inside),
      whole: new RegExp(`(?<![a-z0-9])${inside}(?![a-z])`),
    };
  });
  const known = new Set(patterns.map(({ squashed }) => squashed));

  const of = (card) => {
    const name = plain(card.name);
    const letters = squash(card.name);
    const as = new Set(card.treated.as.map(squash));
    const not = new Set(card.treated.not.map(squash));
    const listed = new Set(card.archetypes.map(squash));
    return patterns
      .filter(({ constant, squashed, inside, whole }) => {
        const said = byHand.find(
          (entry) => entry.card === card.name && entry.archetype === constant,
        );
        if (said !== undefined) return said.belongs;
        if (not.has(squashed)) return false;
        return (
          byHand.some(
            (entry) =>
              entry.archetype === constant &&
              entry.inName !== undefined &&
              name.includes(plain(entry.inName)),
          ) ||
          as.has(squashed) ||
          (letters.includes(squashed) &&
            (whole.test(name) || (inside.test(name) && listed.has(squashed))))
        );
      })
      .map(({ constant, number }) => ({ constant, number }));
  };
  /** A token's own, by its name alone. Some scripts leave them out where they ask about the token. */
  const ofToken = (name) =>
    of({ name, treated: { as: [], not: [] }, archetypes: [] });
  /** The names a card's text says it is treated as, that the scripts have no archetype for. */
  const unknown = (card) =>
    card.treated.as.filter((name) => !known.has(squash(name)));
  return { of, ofToken, unknown };
}

/** The most a stat printed as "?" can say. */
const UNKNOWN = -2;
const stat = (value) => (value === "?" ? UNKNOWN : (value ?? 0));

/** A script that gives its card another name does so by itself, and then the card needs none from here. */
const NAMES_ITSELF = /EFFECT_(?:ADD|CHANGE)_CODE/;

/**
 * The engine's facts of a card, but for its number. `alias` is the number of the card whose name it always has, or 0.
 * `race` is text, since it can be a very high bit.
 */
export function engineFacts({ card, script, setcodes, constant, alias }) {
  const bit = (name) => {
    const value = constant(name);
    if (value === null)
      throw new Error(`${card.name}: the scripts have no ${name}`);
    return value;
  };
  const bits = (names) =>
    Number(names.reduce((sum, name) => sum | bit(name), 0n));
  const words = card.kind === "monster" ? card.types : [card.property];
  const race =
    card.race === null
      ? 0n
      : bit(
          card.race === "divine-beast"
            ? "RACE_DIVINE"
            : `RACE_${card.race.toUpperCase().replaceAll("-", "")}`,
        );
  return {
    alias: NAMES_ITSELF.test(script ?? "") ? 0 : alias,
    setcodes,
    type: bits([
      `TYPE_${upper(card.kind)}`,
      ...words
        .filter((word) => card.kind === "monster" || word !== "normal")
        .map((word) => `TYPE_${word.toUpperCase().replaceAll("-", "")}`),
      ...(card.special ? ["TYPE_SPSUMMON"] : []),
    ]),
    level: card.level ?? 0,
    race: `${race}`,
    attribute:
      card.attribute === null
        ? 0
        : bits([`ATTRIBUTE_${upper(card.attribute)}`]),
    attack: stat(card.atk),
    defense: stat(card.def),
    lscale: card.scale ?? 0,
    rscale: card.scale ?? 0,
    link_marker: bits(
      card.arrows.map((arrow) => `LINK_MARKER_${upper(arrow)}`),
    ),
  };
}
