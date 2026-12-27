// Builds everything that is served into dist/out/: the card files, the engine and the one worker file, each named by its
// hash, and release.json, which names the newest worker and data. Older files stay, for the kept games
// that name them. Run `npm run fetch` first.
//   node tools/build.mjs                  with the cards of the test decks
//   node tools/build.mjs --facts <file>   with the cards of another facts file
//   node tools/build.mjs --release        only the worker and the engine, into release/, which is committed
import {
  copyFileSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { build as bundle } from "esbuild";
import { writeCards, writeRelease } from "./cards/index.mjs";
import { FETCHED, readPins } from "./fetch.mjs";
import { hashOf, RELEASE, sources } from "./made-from.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT = path.join(ROOT, "dist/out");
const WASM = path.join(FETCHED, "ocgcore-wasm/lib/ocgcore.sync.wasm");
/** More than any code of the package has. */
const TEXT_COPY = 1_000_000;

/**
 * The engine's package has copies of its .wasm as text, over a megabyte each. It loads one only when it is given no
 * .wasm, which never happens here, so they are left out.
 */
const noTextCopies = {
  name: "no text copies",
  setup: (within) =>
    within.onLoad(
      { filter: /[\\/]ocgcore-wasm[\\/].*\.js$/ },
      ({ path: at }) => {
        const contents = readFileSync(at, "utf8");
        return {
          contents:
            contents.length > TEXT_COPY ? "export default null;" : contents,
        };
      },
    ),
};

/** The program in one script. An import of anything Node's fails it. `__ENGINE_HASH__` in it is the engine's hash. */
async function buildWorker(engine) {
  const { outputFiles } = await bundle({
    entryPoints: [path.join(ROOT, "src/worker.mjs")],
    bundle: true,
    write: false,
    minify: true,
    format: "iife",
    target: "es2022",
    logLevel: "error",
    define: { __ENGINE_HASH__: JSON.stringify(engine) },
    banner: { js: "/* AGPL-3.0-or-later. See LICENSE and NOTICES.md. */" },
    plugins: [noTextCopies],
  });
  return outputFiles[0].contents;
}

const { values } = parseArgs({
  options: {
    facts: { type: "string", default: path.join(ROOT, "test/facts.json") },
    release: { type: "boolean" },
  },
});
const wasm = readFileSync(WASM);
const hash = hashOf(wasm);
const { wasm256 } = readPins().entries.find(({ kind }) => kind === "package");
if (hash !== wasm256)
  throw new Error(`The engine isn't the one pins.json has as wasm256: ${hash}`);
const engine = `engine.${hash}.wasm`;
const code = await buildWorker(hash);
const worker = `worker.${hashOf(code)}.js`;
/** The two, where they are to be served from or committed. */
function put(folder) {
  copyFileSync(WASM, path.join(folder, engine));
  writeFileSync(path.join(folder, worker), code);
}

if (values.release) {
  rmSync(RELEASE, { recursive: true, force: true });
  mkdirSync(RELEASE);
  put(RELEASE);
  const made = { worker, engine, from: sources() };
  writeFileSync(
    path.join(RELEASE, "made-from.json"),
    `${JSON.stringify(made, null, 2)}\n`,
  );
} else {
  mkdirSync(OUT, { recursive: true });
  writeCards({ facts: path.resolve(values.facts), out: OUT });
  put(OUT);
  // Last, so that it never names a file that isn't there yet.
  writeRelease(OUT, { worker });
}
console.log(
  `${worker}: ${Math.round(code.length / 1024)} KB, and the engine ${Math.round(wasm.length / 1024)} KB`,
);
