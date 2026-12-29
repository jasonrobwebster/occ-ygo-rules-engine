// The fetched card scripts, and the numbers they name. Every type, archetype and token number comes from the scripts' own
// lists, so a newer set of scripts brings its own.
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { valueOf, withoutComments } from "../../src/scripts/lua.mjs";

const LISTS = [
  "constant.lua",
  "archetype_setcode_constants.lua",
  "card_counter_constants.lua",
];

/**
 * The scripts as the maker of the data wants them:
 * - `shared`: by file name, what every duel loads. The engine also asks for `c0.lua`, for the card it uses as nobody's,
 *   and that is null;
 * - `card(code)`: a card's script, or null;
 * - `constant(name)`: a number the shared lists name, as a BigInt, or null;
 * - `archetypes`: each `SET_` name and its number.
 */
export function scriptsFrom(shared, card) {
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
    constant,
    archetypes: [...constants]
      .filter(([name]) => name.startsWith("SET_"))
      .map(([name, number]) => [name, Number(number)]),
  };
}

/** The scripts in a folder. A card's comes from `official`, and else from `pre-release`. */
export function openScripts(root) {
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
  return scriptsFrom(shared, (code) => {
    const name = `c${code}.lua`;
    const folder = folders.get(name);
    return folder === undefined ? null : read(folder, name);
  });
}
