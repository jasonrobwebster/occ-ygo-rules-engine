// Serves the example and the built program to this computer alone.
//   node example/serve.mjs [port]
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { deckCodes, NAMES, codeNamed, PAIRS } from "../test/decks/index.mjs";

const FOLDER = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
/** What a page may ask for. */
const OPEN = ["example", "dist/out", "src/messages", "test"];
const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript",
  ".mjs": "text/javascript",
  ".json": "application/json",
  ".wasm": "application/wasm",
};
/** A name with a hash in it always holds the same bytes. */
const FOR_GOOD = /[0-9a-f]{64}\.(js|json|wasm)$/;

/** A page that shuts itself in: an origin of its own, no network, and nothing but its script and the engine to run. */
const SEALED = "test/browser/sealed.html";
const NO_NETWORK = [
  "sandbox allow-scripts",
  "default-src 'none'",
  "script-src 'unsafe-inline' 'wasm-unsafe-eval'",
  "worker-src blob:",
].join("; ");

/** The test decks as passcodes, and their cards' names, for the page. */
const decks = () =>
  JSON.stringify({
    pairs: PAIRS.map((ids) => ({
      id: ids.join(" and "),
      decks: ids.map(deckCodes),
    })),
    names: Object.fromEntries(NAMES.map((name) => [codeNamed(name), name])),
  });

/**
 * `instead` is a map from a path, such as `dist/out/release.json`, to the text that stands in for that file. Gives
 * `{ url, close }`.
 */
export function serve({ port = 0, instead = new Map() } = {}) {
  const made = new Map([["decks.json", decks()], ...instead]);
  const server = createServer(async (request, response) => {
    const { pathname } = new URL(request.url, "http://localhost");
    const name = pathname === "/" ? "example/index.html" : pathname.slice(1);
    const file = path.resolve(FOLDER, name);
    const open = OPEN.some((one) =>
      file.startsWith(path.join(FOLDER, one) + path.sep),
    );
    const body =
      made.get(name) ?? (open ? await readFile(file).catch(() => null) : null);
    if (body === null) return response.writeHead(404).end();
    response
      .writeHead(200, {
        "content-type": TYPES[path.extname(name)] ?? "text/plain",
        "cache-control": FOR_GOOD.test(name)
          ? "public, max-age=31536000, immutable"
          : "no-cache",
        ...(name === SEALED && { "content-security-policy": NO_NETWORK }),
      })
      .end(body);
  });
  return new Promise((done, failed) => {
    server.once("error", failed);
    server.listen(port, "127.0.0.1", () =>
      done({
        url: `http://127.0.0.1:${server.address().port}/`,
        close: () =>
          new Promise((closed) => {
            server.close(closed);
            server.closeAllConnections();
          }),
      }),
    );
  });
}

if (import.meta.main) {
  const { url } = await serve({ port: Number(process.argv[2] ?? 0) });
  console.log(url);
}
