// The built program in Chromium, through the messages alone: random games, a script that never ends, and how quick it is.
//   npm run test:browser    after `npm run build`
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { chromium } from "playwright-core";
import { serve } from "../../example/serve.mjs";
import { codeNamed, deckCodes, PAIRS } from "../decks/index.mjs";

const OUT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../dist/out",
);
const GAMES = 42;
const ANSWERS = 150;
/** All that the games must hold together. */
const WANTED = [
  "pendulum summon of two or more",
  "counter placed",
  "token",
  "ATK changed",
  "equip",
  "card from the deck to the GY",
];

const read = (name) => readFileSync(path.join(OUT, name), "utf8");
const newest = JSON.parse(read("release.json"));
const pairs = PAIRS.map((ids) => ({
  id: ids.join(" and "),
  decks: ids.map(deckCodes),
}));
let browser;
let server;

/** A game that never answers is a failure, not a run that never ends. */
const PATIENCE = 60_000;
function inTime(work) {
  let timer;
  const late = new Promise((_, failed) => {
    timer = setTimeout(() => failed(new Error("It never answered")), PATIENCE);
  });
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
}

/** A page that can call play.mjs, on a server that may give some files another text. */
async function open(instead) {
  const mine = instead ? await serve({ instead }) : server;
  const page = await browser.newPage();
  const problems = [];
  page.on("pageerror", (error) => problems.push(error.message));
  await page.goto(`${mine.url}test/browser/blank.html`);
  const run = (name, ...args) =>
    inTime(
      page.evaluate(
        // The page lies beside this file, so the address is right for both.
        async ([what, list]) => (await import("./play.mjs"))[what](...list),
        [name, args],
      ),
    );
  return {
    ...{ run, problems },
    start: (release = newest) => run("start", "/dist/out", release),
    async close() {
      await page.close();
      if (mine !== server) await mine.close();
    },
  };
}

before(async () => {
  server = await serve();
  browser = await chromium.launch();
});
after(async () => {
  await browser?.close();
  await server?.close();
});

const at = (sorted, part) =>
  sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * part))];
const ms = (time) => `${time.toFixed(1)} ms`;
function spread(times) {
  const sorted = times.toSorted((a, b) => a - b);
  return `from an answer to its state, over ${sorted.length}, median ${ms(at(sorted, 0.5))}, nine in ten ${ms(at(sorted, 0.9))}, slowest ${ms(sorted.at(-1))}`;
}

test("random games end with no error, and each comes back as it was", async (t) => {
  const page = await open();
  await page.start();
  const seen = {};
  const times = [];
  const failed = [];
  for (let count = 0; count < GAMES; count += 1) {
    const pair = pairs[count % pairs.length];
    const name = `${pair.id} ${Math.floor(count / pairs.length)}`;
    try {
      const game = await page.run("playGame", {
        ...{ name, decks: pair.decks, answers: ANSWERS },
      });
      times.push(...game.times);
      for (const [what, much] of Object.entries(game.seen))
        seen[what] = (seen[what] ?? 0) + much;
      t.diagnostic(
        `${name}: ${game.answers} answers to turn ${game.turn}${game.over ? ", to the end" : ""}`,
      );
      for (const [what, held] of Object.entries(game.back))
        if (!held) failed.push(`${name}: another ${what} when given back`);
      failed.push(...game.problems.map((words) => `${name}: ${words}`));
    } catch (error) {
      failed.push(`${name}: ${error.message.split("\n")[0]}`);
      // The next game gets a worker of its own.
      await page.start();
    }
  }
  t.diagnostic(`Together: ${JSON.stringify(seen)}`);
  t.diagnostic(`With each answer given at once: ${spread(times)}`);
  await page.close();
  assert.deepEqual([...failed, ...page.problems], []);
  assert.deepEqual(
    WANTED.filter((what) => !(seen[what] > 0)),
    [],
    "what no game held",
  );
  assert.deepEqual(
    Object.keys(seen).filter((what) => /^(unread|corrected)/.test(what)),
    [],
  );
});

test("in a sandboxed frame that may reach no network it plays whole games, with its files from the page", async (t) => {
  const page = await open();
  const { reached, program } = await page.run(
    ...["startSealed", "/dist/out", newest],
  );
  // The network, the browser's databases and its storage.
  assert.deepEqual(reached, ["TypeError", "SecurityError", "SecurityError"]);
  assert.equal(program, newest.worker);
  for (const { id, decks } of pairs) {
    const game = await page.run("playGame", {
      ...{ name: `sealed ${id}`, decks, answers: ANSWERS },
    });
    t.diagnostic(`${id}: ${game.answers} answers, ${spread(game.times)}`);
    assert.deepEqual(game.back, { board: true, question: true, events: true });
    assert.deepEqual(game.problems, []);
  }
  await page.close();
  assert.deepEqual(page.problems, []);
});

test("how quick it is, and how large", async (t) => {
  const page = await open();
  const times = [];
  for (let count = 0; count < 6; count += 1)
    times.push(
      await page.run("timeFirst", "/dist/out", newest, pairs[0].decks),
    );
  const [cold, ...warm] = times;
  warm.sort((a, b) => a - b);
  t.diagnostic(
    `From starting the worker to the first question: ${ms(at(warm, 0.5))} (${warm.map(ms).join(", ")}), and ${ms(cold)} with an empty cache`,
  );
  // A person takes a moment, in which the program looks ahead and comes to rest.
  await page.start();
  const answers = [];
  for (const { id, decks } of pairs) {
    const game = await page.run("playGame", {
      ...{ name: `rested ${id}`, decks, answers: 60, rest: 200 },
    });
    answers.push(...game.times);
  }
  t.diagnostic(`With a moment before each answer: ${spread(answers)}`);
  const size = (name) => {
    const bytes = readFileSync(path.join(OUT, name));
    return `${Math.round(bytes.length / 1024)} KB, ${Math.round(gzipSync(bytes).length / 1024)} KB gzipped`;
  };
  const names = readdirSync(OUT);
  for (const [what, start] of [
    ["The worker", "worker."],
    ["The engine", "engine."],
    ["The shared scripts", "shared."],
  ])
    t.diagnostic(
      `${what}: ${size(names.find((name) => name.startsWith(start)))}`,
    );
  await page.close();
  assert.deepEqual(page.problems, []);
  assert.ok(times.every((time) => time > 0));
});

// ------------------------------------------------------------- a script that never ends

const FAULTY = "Snake-Eye Ash";
const hashOf = (text) => createHash("sha256").update(text).digest("hex");

/** The release, but for one monster with an effect in the hand that never ends. */
function withEndlessCard(code) {
  const instead = new Map();
  const put = (folder, value) => {
    const text = JSON.stringify(value);
    const hash = hashOf(text);
    instead.set(`dist/out/${folder}${hash}.json`, text);
    return hash;
  };
  const release = JSON.parse(read(`release.${newest.release}.json`));
  const part = code % release.index.length;
  const index = JSON.parse(read(`index/${release.index[part]}.json`));
  const card = JSON.parse(read(`cards/${index[code]}.json`));
  index[code] = put("cards/", {
    ...card,
    script: `local s,id=GetID()
function s.initial_effect(c)
  local e1=Effect.CreateEffect(c)
  e1:SetType(EFFECT_TYPE_IGNITION)
  e1:SetRange(LOCATION_HAND)
  e1:SetOperation(function() while true do end end)
  c:RegisterEffect(e1)
end`,
  });
  release.index[part] = put("index/", index);
  return { instead, release: put("release.", release) };
}

test("a script that never ends costs that one move, and looking ahead at it costs no error", async (t) => {
  const code = codeNamed(FAULTY);
  const pair = pairs.find(({ decks: [first] }) => first.main.includes(code));
  const { instead, release } = withEndlessCard(code);
  const page = await open(instead);
  await page.start({ ...newest, release });
  const result = await page.run("playHang", {
    ...{ decks: pair.decks, hand: [code], code },
  });
  t.diagnostic(`It was ended after ${ms(result.took)}`);
  await page.close();
  const { took, ...rest } = result;
  assert.ok(took < 7000, ms(took));
  assert.deepEqual(rest, {
    ...{ looked: "looked", choices: [], why: "hung", same: true },
    ...{ later: true, playedOn: "state", problems: [] },
  });
});
