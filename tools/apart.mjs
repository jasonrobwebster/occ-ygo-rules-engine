// Proves that this folder stands alone: only its committed files are copied to a temporary folder, and there it is
// installed with install scripts off, fetched, built and tested. What isn't committed yet isn't in the copy.
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { untar } from "./fetch.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const STEPS = [
  ["ci", "--ignore-scripts", "--no-audit", "--no-fund"],
  ["run", "fetch"],
  ["run", "build"],
  ["test"],
  ["run", "test:engine"],
  ["run", "test:browser"],
];

// This folder alone, whether it is a repository or sits inside one. Its files come under one folder, as untar expects.
const archive = spawnSync(
  "git",
  ["archive", "--format=tar", "--prefix=copy/", "HEAD", "."],
  { cwd: ROOT, maxBuffer: 1 << 28 },
);
if (archive.status !== 0)
  throw new Error(`git archive failed: ${archive.stderr ?? archive.error}`);

const copy = mkdtempSync(path.join(os.tmpdir(), "rules-engine-apart-"));
try {
  for (const [name, body] of untar(archive.stdout)) {
    const to = path.join(copy, name);
    mkdirSync(path.dirname(to), { recursive: true });
    writeFileSync(to, body);
  }
  for (const step of STEPS) {
    console.log(`\n$ npm ${step.join(" ")}`);
    const { status } = spawnSync("npm", step, { cwd: copy, stdio: "inherit" });
    if (status !== 0) {
      console.error(`npm ${step.join(" ")} failed in the copy`);
      process.exitCode = 1;
      break;
    }
  }
  if (process.exitCode !== 1) console.log("\nThe folder stands alone");
} finally {
  rmSync(copy, { recursive: true, force: true });
}
