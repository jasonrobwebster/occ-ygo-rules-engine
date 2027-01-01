import assert from "node:assert/strict";
import { test } from "node:test";
import { unknownOf } from "./tokens.mjs";

const NONE = { atk: false, def: false };
const ATK = { atk: true, def: false };
const DEF = { atk: false, def: true };
const BOTH = { atk: true, def: true };

/** A line that asks for a token with these numbers. */
const asks = (numbers, token = "id+1") =>
  `if Duel.IsPlayerCanSpecialSummonMonster(tp,${token},0,TYPES_TOKEN,${numbers},4,RACE_ROCK,ATTRIBUTE_LIGHT) then return end`;
const inside = (...lines) =>
  `local s,id=GetID()\nfunction s.operation(e,tp)\n${lines.join("\n")}\nend\n`;
/** Of the token 101, which the card 100 makes. The card file has it at 0/0 unless `file` says more. */
const told = (script, file = {}) =>
  unknownOf({
    ...{ code: 100, script },
    token: { code: 101, attack: 0, defense: 0, ...file },
  });

for (const [what, script, expected] of [
  ["the scripts' own sign", inside(asks("-2,-2")), BOTH],
  ["the sign for ATK alone", inside(asks("-2,0")), ATK],
  ["a call for DEF alone", inside(asks("0,tc:GetDefense()")), DEF],
  ["plain numbers", inside(asks("0,0")), NONE],
  [
    "names that are set from calls",
    inside("local atk=og:GetSum(s.value)", "local def=0", asks("atk,def")),
    ATK,
  ],
  [
    "names that are set together",
    inside("local atk,def=tc:GetAttack(),tc:GetDefense()", asks("atk,def")),
    BOTH,
  ],
  [
    "a sum of a name that is set from a call",
    inside(
      "local count=Duel.Destroy(g,REASON_EFFECT)",
      "local each=(count-1)*700",
      asks("each,0"),
    ),
    ATK,
  ],
  [
    "a name that starts as a plain number and may become another",
    inside(
      "local atk=0",
      "if Duel.GetMatchingGroupCount(nil,tp,1,0,nil)>=3 then",
      "atk=1500",
      "end",
      asks("atk,atk"),
    ),
    NONE,
  ],
  [
    "a name that another function sets from a call",
    `function s.other(e)\nlocal atk=e:GetLabel()\nend\n${inside(
      "local atk=0",
      asks("atk,0"),
    )}`,
    NONE,
  ],
  [
    "one call that gives all that is left",
    inside(
      "return Duel.IsPlayerCanSpecialSummonMonster(tp,id+1,0,TYPES_TOKEN,s.numbers(c))",
    ),
    BOTH,
  ],
  [
    "two lines of which one has a plain number",
    inside(asks("-2,0"), "local atk=0", asks("atk,0")),
    ATK,
  ],
  [
    "a token that has a name of its own",
    `local TOKEN=id+1\n${inside(asks("-2,-2", "TOKEN"))}`,
    BOTH,
  ],
  ["another token's line", inside(asks("-2,-2", "id+2")), NONE],
  ["a line in a comment", inside(`--${asks("-2,-2")}`), NONE],
  ["a name that nothing sets", inside(asks("atk,def")), NONE],
  [
    "names that are set from each other",
    inside("a=b", "b=a", asks("a,b")),
    NONE,
  ],
  ["no line", inside("Duel.CreateToken(tp,id+1)"), NONE],
  [
    "a line that stops",
    inside("Duel.IsPlayerCanSpecialSummonMonster(tp,"),
    NONE,
  ],
  ["no script", null, NONE],
  ["a script that isn't text", ["words"], NONE],
])
  test(`which numbers of a token are a "?": ${what}`, () => {
    assert.deepEqual(told(script), expected);
  });

test('a number that the card file has is never a "?"', () => {
  const script = inside(asks("-2,tc:GetDefense()"));
  assert.deepEqual(told(script, { attack: 500 }), DEF);
  assert.deepEqual(told(script, { attack: 500, defense: 400 }), NONE);
});

test('a card whose script has 0 where the card has "?" is known by its number', () => {
  const script = inside(asks("0,0"));
  const token = { code: 14957441, attack: 0, defense: 0 };
  assert.deepEqual(unknownOf({ code: 14957440, script, token }), BOTH);
});
