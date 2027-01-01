// The fetched card scripts, and the numbers they name. Every type, archetype and token number comes from the scripts' own
// lists, so a newer set of scripts brings its own.
import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { valueOf, withoutComments } from "../../src/scripts/lua.mjs";

const LISTS = [
  "constant.lua",
  "archetype_setcode_constants.lua",
  "card_counter_constants.lua",
];

/**
 * A name as it is compared: in small letters, with one space for all that is neither a letter nor a digit. Letters of
 * every alphabet count, and accents stay. It is empty for a name of punctuation alone.
 */
export const plainName = (text) =>
  text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

/** The plain names a script may have: its comment lines before the first line of code. */
export function namesIn(script) {
  const lines = script
    .replace(/^\uFEFF/, "")
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "");
  const code = lines.findIndex((line) => !line.startsWith("--"));
  return (code < 0 ? lines : lines.slice(0, code))
    .map(plainName)
    .filter((name) => name !== "");
}

const noSpace = (text) => text.replace(/\s+/g, "");
/** Whether a script still has the line that an entry by hand was written from, comments and spaces apart. */
export const hasLine = (script, line) =>
  noSpace(withoutComments(script)).includes(noSpace(line));

/**
 * The scripts as the maker of the data wants them, from the shared ones, a reader of a card's, the numbers that it has,
 * and a reader of a card's in another folder:
 * - `shared`: by file name, what every duel loads. The engine also asks for `c0.lua`, for the card it uses as nobody's,
 *   and that is null;
 * - `card(code)`: a card's script, or null;
 * - `named(name)`: the numbers of the scripts that have this whole name in their first lines;
 * - `elsewhere(folder, code)`: a script of another folder, or null. `card` and `named` never look there;
 * - `constant(name)`: a number the shared lists name, as a BigInt, or null;
 * - `archetypes`: each `SET_` name and its number.
 */
export function scriptsFrom(shared, card, codes = [], elsewhere = () => null) {
  let byName = null;
  const named = (name) => {
    if (byName === null) {
      byName = new Map();
      for (const code of codes)
        for (const one of new Set(namesIn(card(code))))
          byName.set(one, [...(byName.get(one) ?? []), code]);
    }
    return byName.get(plainName(name)) ?? [];
  };
  const constants = new Map();
  const constant = (name) => constants.get(name) ?? null;
  for (const file of LISTS)
    for (const [, name, value] of withoutComments(shared[file] ?? "").matchAll(
      /^([A-Z][A-Z0-9_]*)[ \t]*=[ \t]*([^\n]+)/gm,
    )) {
      const number = valueOf(value, constant);
      if (number !== null) constants.set(name, number);
    }
  return {
    shared: { "c0.lua": null, ...shared },
    card,
    named,
    elsewhere,
    constant,
    archetypes: [...constants]
      .filter(([name]) => name.startsWith("SET_"))
      .map(([name, number]) => [name, Number(number)]),
  };
}

/**
 * The scripts in a folder. A card's comes from `official`, and else from `pre-release`. `others` has the folders that only
 * an entry by hand can name, each with the place it was fetched to.
 */
export function openScripts(root, others = {}) {
  const folders = new Map();
  for (const folder of ["pre-release", "official"])
    for (const name of readdirSync(path.join(root, folder)))
      if (/^c\d+\.lua$/.test(name)) folders.set(name, folder);
  const read = (...at) => readFileSync(path.join(root, ...at), "utf8");
  const shared = Object.fromEntries(
    readdirSync(root)
      .filter((name) => name.endsWith(".lua"))
      .sort()
      .map((name) => [name, read(name)]),
  );
  const card = (code) => {
    const name = `c${code}.lua`;
    const folder = folders.get(name);
    return folder === undefined ? null : read(folder, name);
  };
  const elsewhere = (folder, code) => {
    if (others[folder] === undefined) return null;
    const file = path.join(others[folder], folder, `c${code}.lua`);
    return existsSync(file) ? readFileSync(file, "utf8") : null;
  };
  const codes = [...folders.keys()].map((name) => Number(name.slice(1, -4)));
  return scriptsFrom(shared, card, codes, elsewhere);
}
