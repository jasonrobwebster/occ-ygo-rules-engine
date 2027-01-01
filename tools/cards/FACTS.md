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

- **`code`** is the number of the card's script, or else its main passcode. The engine is given that one. It can be another card's passcode, so a program must keep the two kinds of number apart.
- **`facts`** are the engine's own numbers. `race` is text, since it can be a number too large for JSON.
- **`tokens`** is a list of `{ code, name, facts }`.
- **`cant`** is why the card can't be played, or null: `no-script`, or `token` when a token it makes can't be read.

A name is the SHA-256 of the file's bytes. The same input gives the same bytes, and a card's file doesn't depend on which other cards are in the facts, with one exception: whether a script by number is another card's, as below.

## Which script is a card's

A new card's script may still have the number from before its release. So a script is looked for in this order, and the first one found is the card's:

1. **By number:** the first of the card's `numbers` that has a script, in `official/` or else in `pre-release/`.
2. **By hand:** an entry of `scripts` in `by-hand.json` with the card's name. It may name another `folder`, which is never looked in otherwise.
3. **By name:** the one script in those two folders that has the card's whole name as a comment line before its first line of code. Capitals, punctuation and spacing don't count, and accents do. Nothing is found when two scripts have the name, when the line has more words, or when the name has no letter or digit.

**A script by number is passed over when it is surely another card's.** Card data and scripts can have the numbers of two cards the other way round. It is sure when all three hold:

- the script's first lines don't have this card's name;
- they have the name of another card in the facts;
- exactly one script has this card's name.

The card's other numbers aren't tried then, and the search goes on by hand and by name. In any doubt the script by number stays, since many scripts have another translation of the name. So facts for a few cards need both cards of such a pair. With only one of them, it gets the other's script.

The card that another is always treated as is looked for in the same way. The tool prints each card found by hand or by name, with the script's number, and with the number of the script that was passed over, if there was one. Read that list when the facts or the scripts change: a wrong script gives no error, only another card's effect in a game.

## Archetypes, tokens and entries by hand

A card belongs to an archetype when its name has the archetype's words as whole words, or when `treated.as` names it. Words inside a longer word count only when `archetypes` lists it too.

A token is read from the line of the script that asks whether it may be summoned. A value that isn't a number there is left to the script, when the script sets it on the token.

`by-hand.json` has what these rules can't find. Each entry names a script. A token's entry has the line that shows its values, and a card's the line that shows the script is its own. When that line is no longer in the script, the entry isn't used, and the card is reported again.
