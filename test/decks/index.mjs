// The test decks, by name and by passcode. Run by itself it prints every name in them, one on a line, which is what an
// exporter of facts is asked for:
//   node test/decks/index.mjs > dist/names.txt
import { readFileSync } from "node:fs";

const read = (name) =>
  JSON.parse(readFileSync(new URL(name, import.meta.url), "utf8"));
const { pairs, decks, others } = read("./decks.json");

const listed = (lines) =>
  lines.flatMap((line) => {
    const [, count, name] = /^(\d+) (.+)$/.exec(line);
    return Array.from({ length: Number(count) }, () => name);
  });

/** Which decks play each other. */
export const PAIRS = pairs;
export const DECKS = Object.fromEntries(
  Object.entries(decks).map(([id, { main, extra }]) => [
    id,
    { main: listed(main), extra: listed(extra) },
  ]),
);
/** Every name, once each, sorted. */
export const NAMES = [
  ...new Set([
    ...Object.values(DECKS).flatMap(({ main, extra }) => [...main, ...extra]),
    ...others,
  ]),
].sort();

/** The passcode of a named card, from the test facts. */
export function codeNamed(name) {
  codeNamed.known ??= new Map(
    read("../facts.json").cards.map((card) => [card.name, card.numbers[0]]),
  );
  const code = codeNamed.known.get(name);
  if (code === undefined) throw new Error(`No test facts for ${name}`);
  return code;
}

/** A deck as `{ main, extra }`, each a list of passcodes. */
export const deckCodes = (id) => ({
  main: DECKS[id].main.map(codeNamed),
  extra: DECKS[id].extra.map(codeNamed),
});

if (import.meta.main) console.log(NAMES.join("\n"));
