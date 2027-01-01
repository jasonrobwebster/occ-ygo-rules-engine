# The messages, version 7

The program is one web worker. An app starts it from an address, posts messages to it and reads the messages it posts back. Nothing else is shared. An app that starts it from a `blob:` address gives the worker the name of the file, `worker.<hash>.js`, since the address no longer says it. No other name is needed, and one that begins with `host:` mustn't be used: the program knows the worker it starts inside itself by that.

The same list, as data, is in [`src/messages/list.mjs`](src/messages/list.mjs), and every message is held to it on its way in and out: every key there, each of its kind and under its cap, and no key that isn't in the list. The samples here are those of [`src/messages/samples.mjs`](src/messages/samples.mjs). `<hash>` stands for 64 hex digits.

## The rules of the exchange

- **The version comes first.** The app's first message is `hello` with `v: 7`, and the program answers with its own. Another version, or any message before a good `hello`, gets an `error` and nothing else is done with it. A kept game has a version of its own.
- **Every request has an `id`,** a whole number the app picks. What answers it has the same number as `re`. A message that nobody asked for has no `re`.
- **`game`** is a name the app picks. A worker holds one game, and opening another closes it.
- **`n`** goes up with every `state` and names its question. A request about a game says which `n` it is about. When that isn't the newest, the answer is the error `stale`.
- **Nothing is dealt or shuffled before the game.** The app sends both hands, Decks and Extra Decks in order, and any cards that are in place at the start.
- **What the engine allows is an observation, not a ruling.** Rulings come from Konami.

### The files

The program needs data files, each named by the hash of its bytes, and it checks every one against its name.

- **Started from an address,** it fetches them itself, from beside the worker file.
- **With `files: "app"` in the `hello`,** it fetches nothing. For each file it sends a `want` with the name, and the app answers with a `file`: the same `name`, and the `bytes` as an `ArrayBuffer`, or null when there is no such file. So it runs where no network can be reached, such as a sandboxed frame. [`example/sealed.mjs`](example/sealed.mjs) does this.
- **A name** is `release.<hash>.json`, `shared.<hash>.json`, `index/<hash>.json`, `cards/<hash>.json` or `engine.<hash>.wasm`. The app should make an address of nothing else.
- A file can be wanted again, after a move that hung or a file that was gone. The time a file takes counts against no move.

## From the app to the program

| `t`            | Also has                                                                   | Answered by         |
| -------------- | -------------------------------------------------------------------------- | ------------------- |
| `hello`        | `v`, `release` (the hash in `release.json`), and `files: "app"` or nothing | `hello`             |
| `file`         | `name`, and `bytes` or null. It has no `id`, and answers a `want`          | nothing             |
| `check`        | `codes`: passcodes                                                         | `checked`           |
| `open`         | `game`, and `setup` for a new game or `kept` for one to give back          | `state`, or `error` |
| `answer`       | `game`, `n`, and `ids` of the choices, or `code` for a `name` question     | `state`             |
| `look`         | `game`, `n`, `move`: look ahead at this move first                         | `looked`            |
| `effects`      | `game`, `codes`: passcodes. It is about cards, so it has no `n`            | `effects`           |
| `back`         | `game`, `n`, and `to` (how many answers to keep) or nothing                | `state`             |
| `undo`, `redo` | `game`, `n`                                                                | `state`             |
| `go`           | `game`, `n`, `step`                                                        | `state`             |
| `respond`      | `game`, `n`, `on`: whether the other seat is asked for its responses       | `state`             |
| `pass`         | `game`, `n`, `on`: pass for the rest of this turn on the cards now offered | `state`             |
| `close`        | `game`                                                                     | nothing             |

```jsonl
{ "t": "hello", "id": 1, "v": 7, "release": "<hash>" }
{ "t": "hello", "id": 1, "v": 7, "release": "<hash>", "files": "app" }
{ "t": "file", "name": "cards/<hash>.json", "bytes": null }
{ "t": "check", "id": 2, "codes": [16178681, 14558127] }
{ "t": "open", "id": 3, "game": "game-1", "setup": { "...": "see The set-up" } }
{ "t": "open", "id": 4, "game": "game-1", "kept": { "...": "see A kept game" } }
{ "t": "answer", "id": 5, "game": "game-1", "n": 7, "ids": ["activate:0"] }
{ "t": "answer", "id": 6, "game": "game-1", "n": 7, "code": 14558127 }
{ "t": "look", "id": 7, "game": "game-1", "n": 7, "move": "activate:0" }
{ "t": "effects", "id": 15, "game": "game-1", "codes": [16178681, 14558127] }
{ "t": "back", "id": 8, "game": "game-1", "n": 7 }
{ "t": "back", "id": 8, "game": "game-1", "n": 7, "to": 3 }
{ "t": "undo", "id": 9, "game": "game-1", "n": 7 }
{ "t": "redo", "id": 10, "game": "game-1", "n": 7 }
{ "t": "go", "id": 11, "game": "game-1", "n": 7, "step": 3 }
{ "t": "respond", "id": 12, "game": "game-1", "n": 7, "on": true }
{ "t": "pass", "id": 13, "game": "game-1", "n": 7, "on": true }
{ "t": "close", "id": 14, "game": "game-1" }
```

- **`back`** works at every question but `open` and `over`, once somebody has answered. Without `to` it goes back to the last answer that the app gave, and takes that one back too. With `to` it keeps that many answers, counted from the first of the game as `answers` in a kept game has them. A `to` that isn't below the number played is `refused`. What the program answers by itself it answers again.
- **`pass`** is for responses. A trigger is always asked for, and there it is `refused`.

### The set-up

```json
{
  "seed": "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
  "sees": [0, 1],
  "seats": [
    {
      "hand": [{ "id": "a1", "code": 16178681 }],
      "deck": [{ "id": "a2", "code": 20409757 }],
      "extra": [{ "id": "a3", "code": 45819647 }]
    },
    {
      "hand": [{ "id": "b1", "code": 14558127 }],
      "deck": [{ "id": "b2", "code": 10045474 }],
      "extra": [],
      "field": [
        {
          "id": "b3",
          "code": 91932350,
          "zone": "mz",
          "slot": 2,
          "up": true,
          "pose": "atk"
        },
        {
          "id": "b4",
          "code": 10045474,
          "zone": "st",
          "slot": 1,
          "up": false,
          "pose": null
        }
      ]
    }
  ]
}
```

- Seat 0 takes the first turn. `deck` runs from the top card down.
- `id` is the app's handle for that copy, unique over both seats. Handles that begin with `~` are the program's own, for tokens and hidden cards, so the app's never do.
- `code` is any passcode of the card, alternate art included. Messages give back the same one.
- `seed` is 64 hex digits and not all zeros. The same set-up and answers always give the same game.
- `sees` lists the seats whose hidden cards may be told: `[0, 1]` for one person playing both.
- In a new game the other seat is asked for its responses, as if `respond` had said so.
- `field` has the cards that are in place on that seat's side before the first turn. It is left out, or empty, when there are none.

#### Cards in place at the start

| Key    | What it is                                                                       |
| ------ | -------------------------------------------------------------------------------- |
| `zone` | `mz` (a Monster Zone), `st` (a Spell & Trap Zone), `fz` (the Field Zone) or `gy` |
| `slot` | From 0 to 4 in `mz` and `st`, from that seat's own left, and 0 in the others     |
| `up`   | Whether it is face-up, which a card in the GY always is                          |
| `pose` | `atk` or `def` in `mz`, and null in the others. A face-down monster is in `def`  |

- A set-up that breaks one of these rules, or has two cards of a seat in one zone, gets the error `shape`, and no game opens. Whether a card's kind belongs in its zone is for the app to see to.
- They are put down in the order given, once both seats' hands and Decks are there. The last one in the GY is its top.
- They are on the first board under their own handles, and no event says that they came. A face-up monster gets a `stats`.
- Nothing was Summoned, Set or activated to put them there, so what happens then doesn't happen, while their continuous effects apply from the start. They were there before turn 1, so a Set card may be activated in it.
- **What such a card hasn't got:** an Xyz Monster has no materials, no card has counters, and an Equip Card is on no monster.
- **A card in the GY doesn't count as properly Summoned.** So a monster that has to be, such as one from the Extra Deck, can't be Special Summoned from there.

**Caps:** 100 cards in a list, 600 passcodes in a `check` or an `effects`, 200 ids in an answer, 5,000 answers in a kept game, 64 characters in a handle or a game's name, 200 in the id of a choice, and 16 MB in a file.

## From the program to the app

| `t`         | Also has                                                                                                                                                                   |
| ----------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `hello`     | `v`, `program` (the worker file's own name), `release`                                                                                                                     |
| `want`      | `name`: the app should give this file. Only after a `hello` with `files: "app"`                                                                                            |
| `checked`   | `cant`: `[{ code, why }]`, `why` being `unknown`, `no-script` or `token` (it makes a token that can't be read)                                                             |
| `state`     | The question and the board after an answer, below                                                                                                                          |
| `looked`    | `game`, `n`, `moves`: for each move's id, the choices of the question that would follow it, or none, and `positions` and `lies`, below. Several at a time, and unasked too |
| `named`     | `game`, `n`, `effect`: which effect the single trigger now offered is. Always unasked, and it may never come                                                               |
| `positions` | `game`, `n`, `code`, `positions`, `lies`: which card comes to the zone now asked for, and which positions it may then choose from or how it will lie. Always unasked       |
| `effects`   | `cards`: `[{ code, effects, choices }]`, facts about each card's effects and its choices, below                                                                            |
| `error`     | `game` or null, `why`, `words`, and what the kind needs                                                                                                                    |

```jsonl
{ "t": "hello", "re": 1, "v": 7, "program": "worker.<hash>.js", "release": "<hash>" }
{ "t": "want", "name": "cards/<hash>.json" }
{ "t": "checked", "re": 2, "cant": [{ "code": 1, "why": "unknown" }] }
{ "t": "looked", "re": 7, "game": "game-1", "n": 7, "moves": { "activate:0": [{ "id": "card:0", "card": "a2", "code": 20409757, "place": { "zone": "deck", "seat": 0, "slot": 0, "order": 0, "host": null } }], "set:0": [] }, "positions": { "special:0": ["atk", "def"], "special:1": [] }, "lies": { "special:1": { "up": true, "pose": "atk" } } }
{ "t": "named", "game": "game-1", "n": 7, "effect": { "code": 16178681, "text": 0 } }
{ "t": "positions", "game": "game-1", "n": 7, "code": 16178681, "positions": ["atk", "def"], "lies": null }
{ "t": "positions", "game": "game-1", "n": 7, "code": 98978921, "positions": [], "lies": { "up": true, "pose": "atk" } }
{ "t": "positions", "game": "game-1", "n": 7, "code": null, "positions": [], "lies": { "up": false, "pose": null } }
{ "t": "effects", "re": 15, "cards": [{ "code": 14558127, "effects": [{ "text": 0, "kind": "quick", "does": ["negate"], "on": ["chaining"], "from": ["hand"], "own": false, "cost": "discard", "targets": false }], "choices": [] }, { "code": 25311006, "effects": [], "choices": [[1, 2, 3]] }] }
```

**An empty list in `looked`** means that no question follows the move, that a card moves before the next question (as after a cost), or that the move can't be looked at. When the next question is a `respond`, the list has its moves.

**`named`** comes after its `state`, once the program has tried a yes on a second duel. No question waits for it. It never comes when the engine doesn't say, when the try fails or hangs, or when an answer is quicker.

**`positions`** comes once after a `state` that asks for one zone of any kind, when the program has tried a zone on a second duel. It says which card comes there: one that is Summoned, activated, Set or placed, or a token that is made. The engine asks for the zone first and a monster's position after it, so this is also that later question, told early. The answers are still given in the engine's order.

- **`code`** is the card's passcode, as the board gives it.
- **`positions`** has two or more of `atk`, `atk-down`, `def` and `def-down` when the player chooses one afterwards. It is empty when nobody is asked.
- **`lies`** is how the card will lie when nobody is asked, in the board's words: `up` for face-up, and `pose`, which is null outside the Monster Zones.

| `positions` | `code`   | `lies` | It means                                                                      |
| ----------- | -------- | ------ | ----------------------------------------------------------------------------- |
| two or more | a number | null   | This monster comes, and its position is then asked for                        |
| empty       | a number | set    | This card comes, and lies so                                                  |
| empty       | null     | set    | A card comes that lies so, and the app may not know which                     |
| empty       | null     | null   | No position is asked, and nobody can say which card comes, if one does at all |
| null        | null     | null   | It can't be told, as when the try fails or hangs                              |

- There is no other mix.
- Nobody can say which card comes when the first card to move goes anywhere but the zone that was tried.
- A card that may not be told, by the set-up's `sees`, has no number. It has one when the app can see it where it was, or can see it where it goes.
- No question waits for it. It doesn't come when an answer is quicker, or for a question that the app may not see.

**In `looked`, `positions` and `lies`** say the same of a move whose next question is for one zone with a Monster Zone among its choices, by the move's id. They are about the card that the move is of, so no number is given.

- `positions` may have an empty list. A move that isn't in it is one whose positions nobody knows yet.
- `lies` has only the moves whose own card then goes to the zone with no position asked. A move whose effect brings another card isn't in it.

### Facts about effects

`effects` says what a card's script declares of the effects that a player activates, in the words of two closed lists and never in the script's own. It says nothing of the game. A card with no file or no script is left out, and so is one whose script can't be read at all, and what can't be read for sure, such as an effect that a shared script makes. So a list may be short of an effect.

| Key       | What it is                                                                                                                                              |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `text`    | The place of its words in the card's own list, as in an `effect`. Null when it has none, or the engine's own                                            |
| `kind`    | `trigger`, `quick`, `ignition`, `activate` (a Spell's or a Trap's activation) or `flip`                                                                 |
| `does`    | What it does. `EFFECT_DOES` in the list has the words, such as `to-hand`, `special-summon`, `to-gy`, `banish`, `destroy`, `draw`, `negate` or `to-deck` |
| `on`      | What sets it off. `EFFECT_ON` has the words, such as `normal-summoned`, `sent-to-gy`, `chaining` or `phase`                                             |
| `from`    | Where it works from: `hand`, `field`, `gy`, `banished`, `extra` or `scale`. Empty when the script doesn't say, as for most triggers                     |
| `own`     | Whether what sets it off happens to the card itself                                                                                                     |
| `cost`    | `banish`, `discard` or `tribute` when the cost is this card itself, and otherwise null                                                                  |
| `targets` | Whether it targets                                                                                                                                      |

Effects that a script has once for each event, with the same words, are one here, with all their events in `on`. Two effects with one `text` differ in something else.

**`choices`** has a list for each time the card's script lets a player choose among the card's own words, in the script's order. The list has the place of each of those words in the card's own list, for everything that the script can offer there. An `options` question with `as: "effect"` offers only what can be chosen at the time, so this says which part of the whole that is.

- A list has two numbers or more, and none twice.
- What can't be read whole is left out: words that are the engine's own or another card's, a number that is worked out, or a choice that a shared script makes. So `choices` may be short of one.
- A list whose numbers are all in another is left out too, since a script often has a shorter one for when not all can be chosen. If two lists have the same numbers in another order, both are left out.

### Errors

`words` is plain English for whoever builds the app. It repeats nothing of a message, and nothing of a script.

| `why`     | When                                                                             | Also has                                    |
| --------- | -------------------------------------------------------------------------------- | ------------------------------------------- |
| `version` | A `hello` of another version                                                     |                                             |
| `order`   | Something before `hello`                                                         |                                             |
| `shape`   | A message that isn't in the list                                                 |                                             |
| `cards`   | The set-up has cards that can't be played. No game was opened                    | `cant`                                      |
| `refused` | The answer isn't offered, or the card named isn't allowed. The game is as it was |                                             |
| `stale`   | The request names another `n`                                                    |                                             |
| `hung`    | A card's script never ended, or a kept game took over a minute to open           |                                             |
| `files`   | Files that are needed are gone                                                   | `codes`: the cards that need them           |
| `differs` | A game given back isn't the same game                                            | `answer`: the first one whose board differs |
| `engine`  | The engine stopped                                                               |                                             |

After `hung`, `differs` or `engine`, a `state` of the last good board follows when there is one. A move that hangs is given up after 5 seconds. Opening a kept game is given up after 60 seconds in all, files aside, and then no `state` follows and no game is open. A game that hangs again while it is given back is closed, and no `state` follows. After `differs`, the answers from that one on are gone, so a Redo doesn't reach them.

```jsonl
{ "t": "error", "re": 5, "game": "game-1", "why": "refused", "words": "What happened, in words." }
{ "t": "error", "re": 5, "game": "game-1", "why": "cards", "words": "What happened, in words.", "cant": [{ "code": 1, "why": "no-script" }] }
{ "t": "error", "re": 5, "game": "game-1", "why": "files", "words": "What happened, in words.", "codes": [16178681] }
{ "t": "error", "re": 5, "game": "game-1", "why": "differs", "words": "What happened, in words.", "answer": 12 }
```

### A state

| Key              | What it is                                                             |
| ---------------- | ---------------------------------------------------------------------- |
| `game`, `n`      | The game, and the number of this question                              |
| `question`       | What is asked now                                                      |
| `board`          | The whole board now                                                    |
| `base`, `groups` | What happened, by answer                                               |
| `step`, `steps`  | The step the game is at, and how many there are with those undone      |
| `can`            | `{ back, undo, redo }`: which of them would do something               |
| `passing`        | Whether `pass` is on                                                   |
| `kept`           | What brings this game back, or null when a card is hidden from the app |

**What happened** is a list of groups, one for each answer played: `{ answer, step, begins, by, events }`. The opening is answer 0.

- **The app's rule:** drop every group after `base`, then add `groups`. It then has exactly the groups that lead to this board. The groups follow `base` with no gap, and before the opening `base` is -1. An Undo sends no groups and a lower `base`, a Redo sends its groups again, and opening a kept game sends them all.
- **`begins`** is true when a person's answer opened a move on an open board, or added a chain link of its own. A zone, a target or a material picked for a move already begun doesn't begin a step.
- **`by`** is `{ seat, auto, do, card }`. `auto` is true for an answer the program gave by itself and for the opening, and `do` is what the answer did, or null.

```json
{
  "answer": 2,
  "step": 2,
  "begins": true,
  "by": { "seat": 0, "auto": false, "do": "activate", "card": "a1" },
  "events": [{ "t": "resolve", "link": 1 }]
}
```

### The board

```json
{
  "turn": 1,
  "seat": 0,
  "phase": "main1",
  "lp": [8000, 7000],
  "cards": [
    {
      "id": "a1",
      "code": 16178681,
      "owner": 0,
      "place": { "zone": "mz", "seat": 0, "slot": 2, "order": 0, "host": null },
      "up": true,
      "pose": "atk",
      "atk": 2500,
      "def": 2000,
      "level": 7,
      "counters": { "1": 2 },
      "equip": "a5",
      "scale": 4,
      "token": null
    }
  ],
  "chain": [{ "link": 1, "id": "a1", "negated": false }]
}
```

- `phase` is `draw`, `standby`, `main1`, `battle`, `main2` or `end`. `seat` is whose turn it is.
- **A place** has a `zone`: `deck`, `hand`, `extra`, `mz` (Monster Zone), `emz` (Extra Monster Zone), `st` (Spell & Trap Zone), `fz` (Field Zone), `gy`, `banished` or `under`. `seat` is who controls it. `slot` counts zones from the left, and the two Extra Monster Zones count from seat 0's left. `order` is the place in a pile, 0 being the top of a Deck. A hand keeps the order its cards arrived in. A card `under` another names it as `host`, and every other card has null there.
- `up` is whether the card is face-up. `pose` is `atk`, `def` or null.
- `atk`, `def` and `level` are what they are now, for a face-up monster, and otherwise null. A Rank or a Link Rating is a `level`.
- `counters` are by the engine's number for their kind.
- `equip` is the card it is equipped to.
- `scale` is the number on a card known to be a Pendulum Scale, or null. The engine never says that a card is one. The program knows it when the card was activated as a Scale, or when only the two ends of the row were offered to it while a zone between them was free. No event says it.
- `token` is null, or `{ name, attribute, race, level, atk, def }`, as in `{ "name": "Primal Being Token", "attribute": "light", "race": "rock", "level": 11, "atk": 3000, "def": 2500 }`. Its `atk` and `def` are those it was made with, and for a "?" those that it had once its Summon was complete. They stay the same for the rest of the game.
- **A card out of sight** has `code: null`, and an `id` that is good for this board only.

## Questions

All have `kind`, `seat` (who is asked), `card` (whose effect or move it is, or null) and `why`: what the choices are picked for, what Yes does for a yes-or-no, what the two are for one choice between effects, or null. An answer is the `id`s of the choices.

| `kind`    | Also has                                                                                                                              | An answer is                                       |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------- |
| `open`    | `moves`, `phases`: `[{ id }]` with `battle`, `main2` or `end`                                                                         | One move or phase                                  |
| `respond` | `moves`, `pass` (whether No is allowed), `link` (how many links the chain has), `trigger`                                             | One move, or `["pass"]`                            |
| `cards`   | `choices`, `min`, `max`, `ordered`, `done` (whether fewer may be given now), `total`: null or `{ need, exact, values }`, `more`, `of` | `min` to `max` cards, in order when `ordered`      |
| `zones`   | `choices`: `[{ id, place }]`, `count`, `of`                                                                                           | `count` zones                                      |
| `options` | `as`, `code`, `effect`, `choices`: `[{ id, value }]`, `count`, `trigger`, `of`                                                        | `count` values                                     |
| `amounts` | `choices`, each with a `max`, `need`, `of`                                                                                            | An id as often as it is taken, `need` in all       |
| `name`    | `code` of the card that asks, `of`                                                                                                    | `code` in place of `ids`: any card the rule allows |
| `waiting` | nothing: a seat that the app may not see is asked                                                                                     |                                                    |
| `over`    | `winner`: a seat, or null for a draw                                                                                                  |                                                    |

- **`why`** is `tribute`, `discard`, `material`, `target`, `zone`, `add` (to the hand), `special-summon`, `to-gy`, `banish`, `destroy`, `set`, `return-to-deck`, `return-to-hand` or `equip`. It is null when the engine doesn't say, or says something that has no word here, such as a text of a card's own script. **This list may grow with no new version,** so an app should take a word it doesn't know as null.
- **The `why` of a `yes-no`** is what Yes does. It is read from the card's script, and is no ruling. The words:
  - `add`, `special-summon`, `normal-summon`, `fusion-summon`, `set`, `draw`, `discard`, `to-gy`, `banish`, `destroy` and `tribute`.
  - `negate`: an activation, an effect, a Summon or an attack, or the effects of the opponent's card for a time.
  - `return-to-hand`, from the field. `return-to-deck`, from the field, the GY or the banished cards.
  - `position` (the battle position), `control` (who is asked takes it), `equip`, `attach` (as material of an Xyz Monster), `place` (on the field, without activating it) and `counter` (one or more are put on).
  - `damage` (to the opponent of who is asked) and `gain-lp` (who is asked gains it).
  - `gain-atk` (a given number, on a monster that who is asked controls), `change-atk` (ATK in any other way), `change-atk-def` (both) and `level`.
  - `replace-destruction`, to do something else in place of a destruction, in a card's own words or in the engine's. `activate-now`, only for the engine's own words: to use an effect of the card as the card itself is activated.
- **It is null whenever what Yes does isn't sure, or No does something too:** when Yes does two kinds of thing, has a cost or limits what a player may do, when it isn't told whose card or LP it is or where a card comes from, when the script asks in a way that isn't read, and when `trigger` is true.
- **The `why` of an `options` question with `as: "effect"`** is `top-or-bottom` or null. `top-or-bottom` means that there are two choices, that the first puts a card on the top of a Deck or leaves it there, and that the second puts it at the bottom. It is never the other way round, and no other question has it. It too is read from the card's script, and is null whenever that isn't sure. Which card it is isn't said: a `reveal` right before may have told it.
- **A move** is `{ id, do, card, effect }`. `do` is `normal-summon`, `tribute-summon`, `flip-summon`, `special-summon`, `synchro-summon`, `xyz-summon`, `link-summon`, `pendulum-summon`, `set`, `change-position`, `activate`, `activate-effect` or `attack`. A `pendulum-summon` names the Scale's card.
- **An `effect`** is null or `{ code, text }`: a card's passcode and the place of the words in that card's own list, counted from 0. With the `code` 0, `text` is a number in the engine's own list of words, which EDOPro's programs call the system strings: "add to hand", say. The program has no words for either, and the app finds them.
- **`trigger`** is true when the engine asks about triggers: several of them in a `respond`, or a single one in a `yes-no`, which names the card and not its effect. Anything else that can be activated is a response. It is false for every other `as`.
- **`of`** is the effect that the question is inside, as an `effect` of the `card`, or null when it is inside none or the engine doesn't say. An offer of an effect is inside none.
- **`more`** is whether another `cards` question may follow for the same pick. When the script doesn't say how many there will be, it is true.
- **The `effect` of an `options` question** is what a `yes-no` asks, in the same form. It is null when the engine doesn't say, and for every other `as`.
- **A card that is picked already** has an `id` that begins with `picked:` in a `cards` question. The engine asks for some cards one at a time, with `min` and `max` 1, and answering with a picked card takes it back.
- **`total`** is for cards that must add up. `values` has one or two numbers for each choice, since a card may count as either.
- **`as`** says what an option's `value` is:

| `as`             | `value`                                                                               |
| ---------------- | ------------------------------------------------------------------------------------- |
| `yes-no`         | true or false                                                                         |
| `effect`         | an `effect`, as above                                                                 |
| `position`       | `atk`, `atk-down`, `def` or `def-down`. `code` is the monster that takes the position |
| `race`           | a monster's Type in lower case, with dashes: `winged-beast`                           |
| `attribute`      | `dark`, `divine`, `earth`, `fire`, `light`, `water` or `wind`                         |
| `number`, `list` | a number: the one declared, or a place in a list the program has no words for         |

```jsonl
{ "kind": "open", "seat": 0, "card": "a1", "why": null, "moves": [{ "id": "activate:0", "do": "activate", "card": "a1", "effect": { "code": 16178681, "text": 0 } }], "phases": [{ "id": "end" }] }
{ "kind": "respond", "seat": 1, "card": null, "why": null, "moves": [{ "id": "activate:0", "do": "activate", "card": "b1", "effect": { "code": 16178681, "text": 0 } }], "pass": true, "link": 1, "trigger": false }
{ "kind": "cards", "seat": 0, "card": "a1", "why": "material", "choices": [{ "id": "card:0", "card": "a2", "code": 20409757, "place": { "zone": "deck", "seat": 0, "slot": 0, "order": 0, "host": null } }], "min": 1, "max": 2, "ordered": false, "done": true, "total": { "need": 8, "exact": true, "values": { "card:0": [4, 8] } }, "more": false, "of": null }
{ "kind": "zones", "seat": 0, "card": "a1", "why": "zone", "choices": [{ "id": "zone:0", "place": { "zone": "st", "seat": 0, "slot": 4, "order": 0, "host": null } }], "count": 1, "of": { "code": 16178681, "text": 0 } }
{ "kind": "options", "seat": 0, "card": "a1", "why": null, "as": "yes-no", "code": 16178681, "effect": { "code": 0, "text": 221 }, "choices": [{ "id": "option:0", "value": true }], "count": 1, "trigger": true, "of": null }
{ "kind": "options", "seat": 0, "card": "a1", "why": null, "as": "position", "code": 16178681, "effect": null, "choices": [{ "id": "option:0", "value": "def" }], "count": 1, "trigger": false, "of": { "code": 16178681, "text": 0 } }
{ "kind": "amounts", "seat": 0, "card": "a1", "why": null, "choices": [{ "id": "card:0", "card": "a2", "code": 20409757, "place": { "zone": "deck", "seat": 0, "slot": 0, "order": 0, "host": null }, "max": 3 }], "need": 2, "of": { "code": 16178681, "text": 0 } }
{ "kind": "name", "seat": 0, "card": "a1", "why": null, "code": 16178681, "of": { "code": 16178681, "text": 0 } }
{ "kind": "waiting", "seat": 1, "card": null, "why": null }
{ "kind": "over", "seat": 0, "card": null, "why": null, "winner": 1 }
```

## Events

After every answer the program holds what its events add up to against the engine's own field. A difference is sent as `corrected`, and an engine message with no reading as `unread`. Neither is ever dropped.

- **No message of the engine's** says that ATK, DEF or a Level changed, that an equip ended, or that all of a card's counters went at once. The program reads these from the field and sends them as `stats`, `equip` and `counter`.
- **Adding events up:** a card that leaves the field or turns face-down loses its counters and its numbers, and one that leaves the field its `equip`. `resolve` drops the links above it. Orders in a pile close up. After a `shuffle` of a Deck or an Extra Deck, the board has the new order.
- **A `target` with the `link` 0** wasn't chosen by a chain link.
- **`unread`** is for a card that comes from nowhere and isn't a token, for a message about a card that isn't where it says, for a card's file or script that no release has, for a script that had an error and so did only a part of what it says (`an error in card 16178681's script`), and for five of the engine's messages that need rules or modes not used here: `reverse-deck`, `tag-swap`, `reload-field`, `match-kill` and `custom-msg`.
- **`corrected` with `gone`** and no card is a card that the engine no longer has. A `move` to null follows.
- **When a seat is hidden from the app,** `unread` and `corrected` come without numbers and true values.

| `t`                                         | Says                                                                                                                                                                                                                                                                                                                  |
| ------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `move`                                      | `id` went `from` a place `to` another. A token that is made comes from null, and one that goes away goes to null. `up` and `pose` are how it lies there, `made` is true for a token being made, and `why` lists `cost`, `effect`, `battle`, `rule`, `destroy`, `tribute`, `discard`, `material`, `summon` or `return` |
| `draw`, `shuffle`, `reveal`                 | `seat` drew `ids`; `seat`'s `zone` was shuffled; `ids` were shown                                                                                                                                                                                                                                                     |
| `summon`                                    | `id` was Summoned. `how` is `normal`, `tribute`, `flip`, `special`, `ritual`, `fusion`, `synchro`, `xyz`, `link` or `pendulum`, and `special` when the engine doesn't say. `materials` are what it was Summoned with                                                                                                  |
| `set`, `turn-over`, `swap`                  | `id` was Set; `id` now lies as `up` and `pose` say; `ids` changed places                                                                                                                                                                                                                                              |
| `activate`                                  | `id` is now chain link `link`, activated by `seat` at `place`, with the `effect` used                                                                                                                                                                                                                                 |
| `resolve`, `negated`, `target`, `chain-end` | `link` resolves; its `activation` or `effect` is negated, as `what` says; it targets `ids`; the chain is over                                                                                                                                                                                                         |
| `stats`                                     | `id` now has this `atk`, `def` and `level`                                                                                                                                                                                                                                                                            |
| `counter`                                   | `change` counters of `kind` on `id`: placed, or removed when below 0                                                                                                                                                                                                                                                  |
| `equip`                                     | `id` is equipped `to` a card, or no longer to any                                                                                                                                                                                                                                                                     |
| `lp`                                        | `seat`'s life points changed by `change`. `why` is `damage`, `pay`, `gain` or `set`                                                                                                                                                                                                                                   |
| `attack`                                    | `id` attacks `to`, or directly when that is null                                                                                                                                                                                                                                                                      |
| `coin`, `die`, `random`                     | `seat` tossed coins, 1 for heads and 0 for tails; rolled dice; `ids` were picked at random                                                                                                                                                                                                                            |
| `phase`, `turn`, `win`                      | The phase is now `to`; turn `turn` is `seat`'s; `seat` won, or nobody                                                                                                                                                                                                                                                 |
| `unread`                                    | `what`: the engine message that has no reading                                                                                                                                                                                                                                                                        |
| `corrected`                                 | `what` differed, with the `card` as it is on the board, or the `seat` and its `lp`, or null for either                                                                                                                                                                                                                |

```jsonl
{ "t": "move", "id": "a2", "from": { "zone": "deck", "seat": 0, "slot": 0, "order": 0, "host": null }, "to": { "zone": "gy", "seat": 0, "slot": 0, "order": 0, "host": null }, "up": true, "pose": null, "made": false, "why": ["effect"] }
{ "t": "draw", "seat": 0, "ids": ["a2"] }
{ "t": "shuffle", "seat": 0, "zone": "deck" }
{ "t": "reveal", "ids": ["a2"] }
{ "t": "summon", "id": "a1", "how": "pendulum", "materials": ["a2"] }
{ "t": "set", "id": "a1" }
{ "t": "turn-over", "id": "a1", "up": true, "pose": "def" }
{ "t": "swap", "ids": ["a1", "b1"] }
{ "t": "activate", "id": "a1", "link": 1, "seat": 0, "place": { "zone": "st", "seat": 0, "slot": 0, "order": 0, "host": null }, "effect": { "code": 16178681, "text": 0 } }
{ "t": "resolve", "link": 1 }
{ "t": "negated", "link": 1, "what": "effect" }
{ "t": "target", "link": 1, "ids": ["b1"] }
{ "t": "chain-end" }
{ "t": "stats", "id": "a1", "atk": 3000, "def": 2000, "level": 7 }
{ "t": "counter", "id": "a1", "kind": 1, "change": -2 }
{ "t": "equip", "id": "a5", "to": "a1" }
{ "t": "lp", "seat": 1, "change": -1000, "why": "damage" }
{ "t": "attack", "id": "a1", "to": null }
{ "t": "coin", "seat": 0, "results": [1, 0] }
{ "t": "die", "seat": 0, "results": [6] }
{ "t": "random", "ids": ["b1"] }
{ "t": "phase", "to": "main1" }
{ "t": "turn", "seat": 1, "turn": 2 }
{ "t": "win", "seat": 0 }
{ "t": "unread", "what": "swap-grave-deck" }
{ "t": "corrected", "what": "counters", "card": null, "seat": { "seat": 0, "lp": 7500 } }
```

## A kept game

```json
{
  "v": 1,
  "program": "worker.<hash>.js",
  "setup": { "...": "as it was sent" },
  "files": { "shared": "<hash>", "cards": { "16178681": "<hash>" } },
  "answers": [
    { "ids": ["activate:0"], "auto": false, "sum": "9c1f03aa" },
    { "code": 14558127, "auto": false, "sum": "77ab20e1" }
  ],
  "at": 2,
  "responds": false,
  "passing": { "turn": 1, "cards": ["b1"] }
}
```

- `v` is the version of a kept game and not of the messages. It goes up only when the shape of a kept game changes.
- It is opened with the files it names, whatever the newest release says. So those files have to stay where they are served for as long as games that name them are kept.
- `files.cards` has a hash for each card that was played with or named, by the app's own passcodes. The engine may have another number for a card, which only the card's file says. An older game may also name a card by that one, and opens as well.
- `at` is how many of the answers are played: the rest were undone. `sum` is a short sum of the board after the answer, which tells whether the game given back is the same one.
- `responds` and `passing` are what `respond` and `pass` last said.
- `program` lets an app start the very worker file it was played on. Another one may play it too, and the sums then judge.
