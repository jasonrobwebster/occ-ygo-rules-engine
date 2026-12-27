# Rules engine

A program that plays Yu-Gi-Oh! by EDOPro's rules, in a worker of a web page. An app tells it what is in both hands, Decks and Extra Decks. It then offers only legal moves, does the bookkeeping, and says after each answer what happened and what the board is now.

An app shares nothing with it but messages, which are written down in [MESSAGES.md](MESSAGES.md).

**What the engine allows is an observation, not a ruling.** Rulings come from Konami.

## Build and test

You need Node 22 or later. Nothing here needs an install script.

```bash
npm ci --ignore-scripts
npm run fetch         # the engine and the card scripts, as pins.json says, into dist/fetched/
npm run build         # everything that is served, into dist/out/
npm test              # the quick tests, which need no install and no fetch
npm run test:engine   # with the real engine, in Node
npm run test:browser  # whole games in Chromium, with times and sizes
npm run test:apart    # copies the committed files elsewhere, and does all of the above there
```

- `npm run build -- --facts <file>` builds with the cards of a facts file. Without it, only the cards of the test decks are there. `npm run cards` makes the card files alone.
- `npm run fetch -- --sources` also fetches the sources the engine was built from.
- `node example/serve.mjs` serves the example page to this computer, once there is a build, and prints its address.
- The browser tests use the Chromium of `playwright-core`. Once on each machine: `npx playwright-core install chromium`.

## What is where

| Place                           | What it is                                                                       |
| ------------------------------- | -------------------------------------------------------------------------------- |
| [`pins.json`](pins.json)        | The one place that says which engine and scripts are used, with their hashes     |
| `src/messages/`                 | The list of messages as data, its check, and a sample of each                    |
| `src/engine/`                   | The engine's package, behind one module                                          |
| `src/files/`                    | A data file by its hash                                                          |
| `src/host/`                     | The game: questions, answers, going back, and looking ahead                      |
| `src/events/`                   | Where each card is, and what happened                                            |
| `src/keeper/`, `src/worker.mjs` | What the app starts. It holds the game, and ends a card's script that never ends |
| `tools/`                        | Fetching, building, and in `tools/cards/` the card files                         |
| `example/`                      | A bare page that plays through messages                                          |
| `test/`                         | The engine and browser tests, with their decks                                   |
| `dist/`                         | All that is fetched or built. None of it is committed                            |

## What is served

`dist/out/` can be served as it is. Every file is named by its hash and can be cached for good, but `release.json`, which names the newest worker and data. Keep old files: a game that was kept names the ones it was played with.

## A newer engine or newer scripts

Nothing fetched is ever edited. Change the version and the hash in `pins.json`, and what [NOTICES.md](NOTICES.md) says of that part. For a wrong hash, `npm run fetch` keeps nothing and prints the one it found. Then run every test above.

## Licence

[AGPL-3.0-or-later](LICENSE), as the engine's is. [NOTICES.md](NOTICES.md) names each part, its licence and its exact source.
