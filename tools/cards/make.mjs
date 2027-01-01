// Joins the facts file with the card scripts: one file for each card, one of shared scripts, the index and the release.
// Each is named by its hash. The same input gives the same bytes.
import { createHash } from "node:crypto";
import { withoutComments } from "../../src/scripts/lua.mjs";
import { archetypeFinder, engineFacts } from "./facts.mjs";
import { hasLine, namesIn, plainName } from "./scripts.mjs";
import { tokensOf } from "./tokens.mjs";

export const FACTS_FORM = 1;
export const DATA_FORM = 1;
export const PARTS = 256;

export const hashOf = (bytes) =>
  createHash("sha256").update(bytes).digest("hex");

/** A card needs a script when it has an effect, or a way of its own to be summoned or placed. */
const OWN_WAY = ["fusion", "synchro", "xyz", "link", "ritual", "pendulum"];
const needsScript = (card) =>
  card.effect || card.types.some((type) => OWN_WAY.includes(type));

/**
 * The data, as a map from file name to text, with a report for a person:
 * - `release`: the hash of the release file;
 * - `cant`: `[{ code, name, why }]`, `why` being `no-script` or `token`;
 * - `joined`: `[{ number, name, code, by, passed }]`, the cards whose script was found by `hand` or by `name`, with its
 *   number. `passed` is that of the script by the card's own number that was passed over, or null when there was none;
 * - `unknownNames`: what a card's text says it is treated as, that the scripts have no archetype for;
 * - `cards`: each card's name, number, archetypes and file.
 */
export function makeData({ facts, scripts, byHand, pins }) {
  if (facts.form !== FACTS_FORM)
    throw new Error(`The facts are of form ${facts.form}, not ${FACTS_FORM}`);
  const files = new Map();
  const add = (folder, value, ending = "json") => {
    const text = `${JSON.stringify(value)}\n`;
    const hash = hashOf(text);
    files.set(`${folder}${hash}.${ending}`, text);
    return hash;
  };

  const allNames = new Set(facts.cards.map(({ name }) => plainName(name)));
  /**
   * Whether a script that was found by a card's number is surely another card's: it has the name of another card and not
   * this one's, and exactly one script has this one's. In any doubt it is this card's, since many scripts have another
   * translation of the name.
   */
  const isAnothers = (script, name) => {
    const names = namesIn(script);
    return (
      name !== null &&
      scripts.named(name).length === 1 &&
      !names.includes(plainName(name)) &&
      names.some((one) => allNames.has(one))
    );
  };
  /**
   * A card's script: by the first of its own numbers that has one, unless that is surely another card's, else by an entry
   * by hand, else the one script with its whole name. Gives `{ code, script, by, passed }`, `by` being "number", "hand",
   * "name" or null. With null, `code` is the main number. `passed` is the number of the script that was another card's, or
   * null.
   */
  const scriptOf = ({ numbers, name }) => {
    const own = numbers.find((code) => scripts.card(code) !== null) ?? null;
    if (own !== null) {
      const script = scripts.card(own);
      if (!isAnothers(script, name))
        return { code: own, script, by: "number", passed: null };
    }
    const passed = own;
    for (const entry of byHand.scripts) {
      if (entry.card !== name) continue;
      const { script: code, folder, line } = entry;
      const script =
        folder === undefined
          ? scripts.card(code)
          : scripts.elsewhere(folder, code);
      if (script !== null && hasLine(script, line))
        return { code, script, by: "hand", passed };
    }
    const named = name === null ? [] : scripts.named(name);
    if (named.length === 1) {
      const [code] = named;
      return { code, script: scripts.card(code), by: "name", passed };
    }
    return { code: numbers[0], script: null, by: null, passed };
  };
  const archetypes = archetypeFinder(scripts.archetypes, byHand.archetypes);

  const parts = Array.from({ length: PARTS }, () => []);
  const cant = [];
  const unknownNames = [];
  const joined = [];
  const cards = [];
  for (const card of facts.cards) {
    const { code, script, by, passed } = scriptOf(card);
    if (by === "hand" || by === "name")
      joined.push({
        ...{ number: card.numbers[0], name: card.name },
        ...{ code, by, passed },
      });
    const belongs = archetypes.of(card);
    for (const name of archetypes.unknown(card))
      unknownNames.push({ card: card.name, name });
    const { tokens, unread } = tokensOf({
      code,
      script,
      names: card.tokens,
      constant: scripts.constant,
      byHand: byHand.tokens,
    });
    const why =
      script === null && needsScript(card)
        ? "no-script"
        : unread
          ? "token"
          : null;
    if (why !== null) cant.push({ code, name: card.name, why });
    const hash = add("cards/", {
      v: DATA_FORM,
      code,
      facts: engineFacts({
        card,
        script,
        setcodes: belongs.map(({ number }) => number),
        constant: scripts.constant,
        // The other card may not be in the facts, so its numbers and its name come with this one.
        alias: scriptOf(card.treated).code ?? 0,
      }),
      script,
      tokens: tokens.map(({ facts: token, ...rest }) => ({
        ...rest,
        facts: {
          ...token,
          setcodes: [
            ...new Set([
              ...token.setcodes,
              ...archetypes.ofToken(rest.name).map(({ number }) => number),
            ]),
          ].sort((a, b) => a - b),
        },
      })),
      cant: why,
    });
    for (const number of card.numbers)
      parts[number % PARTS].push([number, hash]);
    cards.push({
      name: card.name,
      code,
      archetypes: belongs.map(({ constant }) => constant),
      hash,
    });
  }

  const index = parts.map((part) =>
    add("index/", Object.fromEntries(part.sort(([a], [b]) => a - b))),
  );
  const shared = add("shared.", scripts.shared);
  const release = add("release.", { v: DATA_FORM, shared, index, pins });
  return { files, release, cant, joined, unknownNames, cards };
}

/**
 * For a person to read, since a wrong archetype gives no error: the archetypes that the scripts of these cards ask about,
 * each with the cards among them that belong to it.
 */
export function archetypesAsked(names, made) {
  const cards = made.cards.filter(({ name }) => names.includes(name));
  const scriptIn = (hash) =>
    JSON.parse(made.files.get(`cards/${hash}.json`)).script ?? "";
  const asked = new Set(
    cards
      .flatMap(({ hash }) => [
        ...withoutComments(scriptIn(hash)).matchAll(/\bSET_\w+/g),
      ])
      .map(([constant]) => constant),
  );
  return [...asked].sort().map((archetype) => ({
    archetype,
    cards: cards
      .filter(({ archetypes }) => archetypes.includes(archetype))
      .map(({ name }) => name),
  }));
}
