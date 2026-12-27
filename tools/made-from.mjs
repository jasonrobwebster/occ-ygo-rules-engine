// What the worker in release/ was made from: a hash of each file that has a part in it. A quick test compares the list
// with the folder as it is now, so that a changed source and an old worker are never committed together.
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const RELEASE = path.join(ROOT, "release");
/** Beside src/: which engine and wrapper, which bundler, and how it is bundled. */
const BESIDE = ["package-lock.json", "pins.json", "tools/build.mjs"];

export const hashOf = (bytes) =>
  createHash("sha256").update(bytes).digest("hex");

/** Each source's path, with forward slashes, and its hash. */
export function sources() {
  const inSrc = readdirSync(path.join(ROOT, "src"), {
    recursive: true,
    withFileTypes: true,
  })
    .filter((one) => one.isFile() && /(?<!\.test)\.mjs$/.test(one.name))
    .map((one) =>
      path
        .relative(ROOT, path.join(one.parentPath, one.name))
        .split(path.sep)
        .join("/"),
    );
  return Object.fromEntries(
    [...BESIDE, ...inSrc]
      .sort()
      .map((name) => [name, hashOf(readFileSync(path.join(ROOT, name)))]),
  );
}
