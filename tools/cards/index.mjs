// Makes the data in dist/out/ from a facts file (FACTS.md) and the fetched card scripts.
//   node tools/cards/index.mjs [--facts <file>] [--out <folder>] [--decks]
// Without --facts it uses test/facts.json, which has the cards of the test decks only. --decks also prints, for each
// test deck, the archetypes its scripts ask about with the cards that match, for a person to read.
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { gzipSync } from "node:zlib";
import { DECKS } from "../../test/decks/index.mjs";
import { archetypesAsked, makeData } from "./make.mjs";
import { openScripts } from "./scripts.mjs";

const ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../..",
);
const fetchedScripts = () =>
  openScripts(path.join(ROOT, "dist/fetched/scripts"), {
    "pre-errata": path.join(ROOT, "dist/fetched/scripts-pre-errata"),
  });
const OUT = path.join(ROOT, "dist/out");
const readJson = (file) => JSON.parse(readFileSync(file, "utf8"));

/** The versions that the data is played with, without the sources, which nothing is made from. */
const pinned = () =>
  readJson(path.join(ROOT, "pins.json"))
    .entries.filter(({ kind }) => kind !== "source")
    .map(({ name, version, sha256, files256 }) => ({
      name,
      version,
      hash: sha256 ?? files256,
    }));

function put(out, name, text) {
  const file = path.join(out, name);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(`${file}.part`, text);
  renameSync(`${file}.part`, file);
}

/**
 * Writes `release.json`, the only file that changes in place: the worker file, or null when it isn't built yet, and the
 * release. What isn't given stays as it was.
 */
export function writeRelease(out, { worker, release }) {
  const file = path.join(out, "release.json");
  const before = existsSync(file) ? readJson(file) : {};
  put(
    out,
    "release.json",
    `${JSON.stringify({
      v: 1,
      worker: worker ?? before.worker ?? null,
      release: release ?? before.release ?? null,
    })}\n`,
  );
}

/**
 * Makes the data and writes it. Files that are there already have the same bytes, since a name is a hash, and older ones
 * stay for the kept games that name them.
 */
export function writeCards({
  facts = path.join(ROOT, "test/facts.json"),
  out = OUT,
} = {}) {
  const made = makeData({
    facts: readJson(facts),
    scripts: fetchedScripts(),
    byHand: readJson(new URL("./by-hand.json", import.meta.url)),
    pins: pinned(),
  });
  const there = new Set(
    existsSync(out) ? readdirSync(out, { recursive: true }) : [],
  );
  for (const [name, text] of made.files)
    if (!there.has(path.normalize(name))) put(out, name, text);
  writeRelease(out, { release: made.release });
  return made;
}

function report(made, say) {
  const kinds = new Map();
  for (const [name, text] of made.files) {
    const kind = name.split(/[/.]/)[0];
    const sizes = kinds.get(kind) ?? [];
    kinds.set(kind, sizes);
    sizes.push(gzipSync(text).length);
  }
  say(`Release ${made.release}`);
  for (const [kind, sizes] of kinds) {
    sizes.sort((a, b) => a - b);
    const all = sizes.reduce((sum, size) => sum + size, 0);
    say(
      `${kind}: ${sizes.length} files, ${(all / 1000).toFixed(0)} KB gzipped, ` +
        `${sizes[sizes.length >> 1]} bytes at the median and ${sizes.at(-1)} at most`,
    );
  }
  for (const why of ["no-script", "token"]) {
    const cards = made.cant.filter((card) => card.why === why);
    say(`Can't be played, ${why}: ${cards.length}`);
    for (const { code, name } of cards) say(`  ${code} ${name}`);
  }
  for (const by of ["hand", "name"]) {
    const cards = made.joined.filter((card) => card.by === by);
    say(`Script found by ${by}: ${cards.length}`);
    for (const { number, name, code, passed } of cards) {
      const more =
        passed === null ? "" : ` (script ${passed} is another card's)`;
      say(`  ${number} ${name}, by script ${code}${more}`);
    }
  }
  for (const { card, name } of made.unknownNames)
    say(`No archetype for "${name}", which ${card} is treated as`);
}

if (import.meta.main) {
  try {
    const { values } = parseArgs({
      options: {
        facts: { type: "string" },
        out: { type: "string" },
        decks: { type: "boolean" },
      },
    });
    const made = writeCards({
      ...(values.facts && { facts: path.resolve(values.facts) }),
      ...(values.out && { out: path.resolve(values.out) }),
    });
    report(made, console.log);
    if (values.decks)
      for (const [id, { main, extra }] of Object.entries(DECKS)) {
        console.log(`\n${id}`);
        for (const { archetype, cards } of archetypesAsked(
          [...main, ...extra],
          made,
        ))
          console.log(`  ${archetype}: ${cards.join(", ") || "none"}`);
      }
  } catch (error) {
    console.error(`The data wasn't made. ${error.message}`);
    process.exit(1);
  }
}
