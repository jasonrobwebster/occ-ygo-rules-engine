// Fetches the engine and the card scripts as pins.json says, into dist/fetched/<name>/. Each is checked against its hash
// before a file of it is kept. Nothing is installed, and nothing fetched runs here.
//   node tools/fetch.mjs            what is missing for building and playing
//   node tools/fetch.mjs --sources  and the sources the engine was built from
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
/** Where everything fetched is, each entry in a folder by its name. */
export const FETCHED = path.join(ROOT, "dist/fetched");
export const readPins = () =>
  JSON.parse(readFileSync(path.join(ROOT, "pins.json"), "utf8"));

const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");

/** The regular files of a tar archive, by name, without the one folder everything in it sits under. */
export function untar(bytes) {
  const files = new Map();
  let long = null;
  for (let at = 0; at + 512 <= bytes.length;) {
    const text = (from, length) =>
      bytes
        .subarray(at + from, at + from + length)
        .toString("utf8")
        .replace(/\0.*$/s, "");
    if (text(0, 100) === "") break;
    const size = parseInt(text(124, 12).trim(), 8);
    const type = text(156, 1);
    const body = bytes.subarray(at + 512, at + 512 + size);
    const prefix = text(345, 155);
    const name =
      long ?? (prefix === "" ? text(0, 100) : `${prefix}/${text(0, 100)}`);
    // A name too long for the header comes in a record before its file. `g` is a note about the whole archive.
    if (type !== "g") long = null;
    if (type === "x")
      long = /\d+ path=(.*)\n/.exec(body.toString("utf8"))?.[1] ?? null;
    else if (type === "L") long = body.toString("utf8").replace(/\0.*$/s, "");
    else if (type === "" || type === "0")
      files.set(name.split("/").slice(1).join("/"), body);
    at += 512 + Math.ceil(size / 512) * 512;
  }
  return files;
}

/** One hash for many files: over the sorted lines of each file's path and its own hash. */
export const hashOfFiles = (files) =>
  sha256(
    [...files]
      .map(([name, body]) => `${name} ${sha256(body)}\n`)
      .sort()
      .join(""),
  );

const ORIGINS = ["https://registry.npmjs.org", "https://codeload.github.com"];

async function download(address) {
  const url = new URL(address);
  if (!ORIGINS.includes(url.origin))
    throw new Error(`${url.origin} isn't one of the pinned sources`);
  const response = await fetch(url, { redirect: "error" });
  if (!response.ok) throw new Error(`${address}: HTTP ${response.status}`);
  return Buffer.from(await response.arrayBuffer());
}

function check(found, expected) {
  if (typeof expected !== "string") throw new Error("it has no hash");
  if (found !== expected)
    throw new Error(
      `it has another hash, so nothing of it was kept.\n  expected ${expected}\n  found    ${found}`,
    );
}

/**
 * What each kind of entry keeps of its archive. A package's archive has a hash of its own. GitHub doesn't promise an
 * archive's bytes, so what comes from there is checked by the files kept. An entry of scripts that lists its `files` keeps
 * those alone.
 */
const checked = (files, entry) => {
  check(hashOfFiles(files), entry.files256);
  return files;
};
const KEEP = {
  package: (bytes, entry) => {
    check(sha256(bytes), entry.sha256);
    return untar(gunzipSync(bytes));
  },
  scripts: (bytes, entry) =>
    checked(
      new Map(
        [...untar(gunzipSync(bytes))].filter(([name]) =>
          entry.files === undefined
            ? /^((official|pre-release)\/)?[^/]+\.lua$/.test(name)
            : entry.files.includes(name),
        ),
      ),
      entry,
    ),
  source: (bytes, entry) => checked(untar(gunzipSync(bytes)), entry),
};

/** Fetches one entry unless it is there already. It is unpacked beside its place, so a failure leaves nothing. */
async function fetchOne(entry, folder, get) {
  const pin = JSON.stringify(entry);
  const mark = path.join(folder, ".checked");
  if (existsSync(mark) && readFileSync(mark, "utf8") === pin) return false;
  rmSync(folder, { recursive: true, force: true });
  const part = `${folder}.part`;
  rmSync(part, { recursive: true, force: true });
  try {
    const files = KEEP[entry.kind](await get(entry.archive), entry);
    for (const [name, body] of files) {
      const to = path.resolve(part, name);
      if (!to.startsWith(part + path.sep))
        throw new Error(`${name} is outside its folder`);
      mkdirSync(path.dirname(to), { recursive: true });
      writeFileSync(to, body);
    }
    writeFileSync(path.join(part, ".checked"), pin);
    renameSync(part, folder);
  } catch (error) {
    rmSync(part, { recursive: true, force: true });
    throw new Error(`${entry.name}: ${error.message}`, { cause: error });
  }
  return true;
}

/** Everything a build needs, and with `sources` what the engine was built from. With it all there, nothing is asked for. */
export async function fetchAll({
  entries = readPins().entries,
  folder = FETCHED,
  sources = false,
  get = download,
  say = () => {},
} = {}) {
  /** By address, since two entries may share an archive. */
  const archives = new Map();
  const getOnce = async (address) => {
    if (!archives.has(address)) archives.set(address, await get(address));
    return archives.get(address);
  };
  for (const entry of entries) {
    if (entry.kind === "source" && !sources) continue;
    if (await fetchOne(entry, path.join(folder, entry.name), getOnce))
      say(`Fetched ${entry.name} ${entry.version}`);
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    await fetchAll({
      sources: process.argv.includes("--sources"),
      say: console.log,
    });
    console.log("Everything is fetched and checked");
  } catch (error) {
    console.error(`Fetch stopped. ${error.message}`);
    process.exitCode = 1;
  }
}
