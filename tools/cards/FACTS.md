# The card facts file

The engine needs numbers for each card that the card scripts don't have. They come from one plain JSON file, which anyone with card data can write. It has no card texts: whoever writes it reads what is needed out of them.

```
{ "form": 1, "cards": [ <card>, ... ] }
```

Cards are sorted by their main passcode. A token isn't a card here: the scripts describe those.

| Field        | Holds                                                                                                                                                                  |
| ------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `numbers`    | Every passcode of the card, alternate art included, the main one first                                                                                                 |
| `name`       | Its English name                                                                                                                                                       |
| `kind`       | `monster`, `spell` or `trap`                                                                                                                                           |
| `property`   | `normal`, `quick-play`, `continuous`, `equip`, `field`, `ritual` or `counter`, and null for a monster                                                                  |
| `types`      | A monster's: `normal`, `effect`, `fusion`, `ritual`, `synchro`, `xyz`, `pendulum`, `link`, `tuner`, `flip`, `gemini`, `spirit`, `toon`, `union`                        |
| `attribute`  | `dark`, `light`, `earth`, `water`, `fire`, `wind`, `divine`, or null                                                                                                   |
| `race`       | A monster's Type, in small letters with a hyphen, such as `sea-serpent`, or null                                                                                       |
| `level`      | A Level, a Rank or a Link Rating, or null                                                                                                                              |
| `atk`, `def` | A number, `"?"`, or null                                                                                                                                               |
| `scale`      | A Pendulum Scale, or null                                                                                                                                              |
| `arrows`     | A Link Monster's, such as `top-left` and `bottom`                                                                                                                      |
| `archetypes` | Names of archetypes it is listed under. It may be listed under one that it only supports                                                                               |
| `effect`     | Whether it has an effect. A Spell or a Trap always does                                                                                                                |
| `special`    | Whether it can't be Normal Summoned or Set. A Ritual or an Extra Deck monster is known by its `types`, and has false here                                              |
| `treated`    | What its text says it always is: `name`, a card's name or null, with that card's `numbers`; `as`, archetypes that it belongs to; and `not`, archetypes that it doesn't |
| `tokens`     | The names of the tokens its text speaks of, in the order of the text                                                                                                   |

A new field, or another meaning, needs another `form`. The tool refuses a form it doesn't know.

## What is made from it

`npm run cards` joins the file with the fetched scripts and writes `dist/out/`. It uses `test/facts.json`, the cards of the test decks, unless `--facts <file>` names another. `--decks` also prints the archetypes that each test deck's scripts ask about, with the cards that match. Read that list when the decks or the scripts change: a wrong archetype gives no error, only a wrong list of cards in a game.

| File                  | Holds                                                                                |
| --------------------- | ------------------------------------------------------------------------------------ |
| `cards/<hash>.json`   | `{ v, code, facts, script, tokens, cant }`                                           |
| `index/<hash>.json`   | One of 256 parts, by `passcode % 256`: each passcode and the hash of its card's file |
| `shared.<hash>.json`  | The scripts that every duel loads, by file name                                      |
| `release.<hash>.json` | `{ v, shared, index, pins }`: the hashes of the two above, and the pinned versions   |
| `release.json`        | `{ v, worker, release }`, the only file that changes in place                        |

- **`code`** is the card's first passcode that has a script, or else its main one. The engine is given that one.
- **`facts`** are the engine's own numbers. `race` is text, since it can be a number too large for JSON.
- **`tokens`** is a list of `{ code, name, facts }`.
- **`cant`** is why the card can't be played, or null: `no-script`, or `token` when a token it makes can't be read.

A name is the SHA-256 of the file's bytes. The same input gives the same bytes, and a card's file doesn't depend on which other cards are in the facts.

## Archetypes and tokens

A card belongs to an archetype when its name has the archetype's words as whole words, or when `treated.as` names it. Words inside a longer word count only when `archetypes` lists it too.

A token is read from the line of the script that asks whether it may be summoned. A value that isn't a number there is left to the script, when the script sets it on the token.

`by-hand.json` has what these rules can't find. Each entry names a script, and a token's entry has the line that shows its values. When that line is no longer in the script, the entry isn't used, and the card is reported again.
