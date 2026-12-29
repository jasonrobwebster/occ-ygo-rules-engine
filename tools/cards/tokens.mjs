// The tokens a card makes, read from its script: which numbers it makes, and the line where it asks whether such a token
// may be summoned. A token that can't be read is said to be unread, and never made up.
import {
  assignmentsIn,
  callsOf,
  valueOf,
  withoutComments,
} from "../../src/scripts/lua.mjs";

/** Two ways a script sets a value on a token it has made: the token's own function, and an effect given to it. */
const SETTERS = {
  atk: ["Attack", /EFFECT_SET_(?:BASE_)?ATTACK/],
  def: ["Defense", /EFFECT_SET_(?:BASE_)?DEFENSE/],
  level: ["Level", /EFFECT_CHANGE_LEVEL/],
  race: ["Race", /EFFECT_CHANGE_RACE/],
  attribute: ["Attribute", /EFFECT_CHANGE_ATTRIBUTE/],
};

/** Whether a script sets a value on its token by itself, so that what it had before never shows. */
function setLater(script, field) {
  if (SETTERS[field] === undefined) return false;
  const [method, effect] = SETTERS[field];
  return [...script.matchAll(/\b(\w+)\s*=\s*Duel\.CreateToken\(/g)].some(
    ([, token]) =>
      script.includes(`${token}:${method}(`) ||
      (script.includes(`${token}:RegisterEffect(`) && effect.test(script)),
  );
}

const FIELDS = ["setcode", "type", "atk", "def", "level", "race", "attribute"];

function lookupIn(script, code, constant) {
  const own = assignmentsIn(script);
  const look = (name, depth = 0) => {
    if (name === "id") return BigInt(code);
    const value = own.get(name);
    if (value === undefined) return constant(name);
    return value === null || depth > 4
      ? null
      : valueOf(value, (next) => look(next, depth + 1));
  };
  return (name) => look(name);
}

/** The numbers one `CreateToken` can make: one, or one for each turn of its loop, or null. */
function numbersMade(expression, script, value) {
  const one = value(expression);
  if (one !== null) return [Number(one)];
  const counted = /^(.+?)\+\s*([a-z]\w*)$/.exec(expression);
  if (counted === null) return null;
  const [, base, name] = counted;
  const loops = [
    ...script.matchAll(
      new RegExp(
        `\\bfor\\s+${name}\\s*=\\s*([^,\\n]+),([^,\\n]+?)\\s+do\\b`,
        "g",
      ),
    ),
  ];
  if (loops.length !== 1) return null;
  const [start, from, to] = [base, loops[0][1], loops[0][2]].map(value);
  if (start === null || from === null || to === null || to < from) return null;
  return Array.from(
    { length: Number(to - from) + 1 },
    (_, at) => Number(start + from) + at,
  );
}

/** What the script says of each token number when it asks whether the token may be summoned. */
function describedIn(script, value, constant) {
  const TOKEN = constant("TYPE_TOKEN");
  const found = new Map();
  for (const [, code, ...rest] of callsOf(
    script,
    "IsPlayerCanSpecialSummonMonster",
  )) {
    const number = code === undefined ? null : value(code);
    if (number === null || rest.length < FIELDS.length) continue;
    const said = Object.fromEntries(
      FIELDS.map((field, at) => [field, value(rest[at])]),
    );
    if (said.type === null || (said.type & TOKEN) === 0n) continue;
    const before = found.get(Number(number));
    // Two lines may speak of one token. Where they give two values, there is none.
    found.set(
      Number(number),
      before === undefined
        ? said
        : Object.fromEntries(
            FIELDS.map((field) => [
              field,
              before[field] === said[field] ? said[field] : null,
            ]),
          ),
    );
  }
  return found;
}

/**
 * A value that the script sets by itself before anyone can choose anything. The engine wants something there until then,
 * and a monster with no Level at all couldn't be given one.
 */
const UNTIL_SET = { level: 1 };

const noSpace = (text) => text.replace(/\s+/g, "");

/** The entries by hand for a card, whose line is still in its script. */
const byHandFor = (code, script, entries) =>
  entries.filter(
    (entry) =>
      entry.script === code && noSpace(script).includes(noSpace(entry.line)),
  );

/**
 * `{ tokens, unread }` for one card: each token as `{ code, name, facts }`, by number, and whether one can't be read.
 * `names` are the token names the card's own text has.
 */
export function tokensOf({ code, script: text, names, constant, byHand }) {
  const script = withoutComments(text ?? "");
  const made = callsOf(script, "CreateToken").map(([, number]) => number);
  if (made.length === 0) return { tokens: [], unread: false };
  const lookup = lookupIn(script, code, constant);
  const value = (expression) =>
    expression === "nil" ? null : valueOf(expression, lookup);

  const tokens = new Map();
  const TYPES = constant("TYPES_TOKEN");
  for (const entry of byHandFor(code, script, byHand)) {
    const read = (words) => {
      const number = valueOf(words, lookup);
      if (number === null)
        throw new Error(`by-hand.json, ${entry.card}: no ${words}`);
      return number;
    };
    for (const number of entry.numbers)
      tokens.set(number, {
        name: entry.name,
        facts: {
          setcodes: entry.setcode ? [Number(read(entry.setcode))] : [],
          type: Number(entry.type ? read(entry.type) : TYPES),
          level: entry.level,
          race: `${read(entry.race ?? "0")}`,
          attribute: Number(read(entry.attribute ?? "0")),
          attack: entry.atk,
          defense: entry.def,
        },
      });
  }

  const described = describedIn(script, value, constant);
  let unread = false;
  const groups = [];
  for (const expression of new Set(made)) {
    const numbers = numbersMade(expression ?? "", script, value);
    // With an entry by hand, that entry is trusted to have every number that can't be worked out.
    if (numbers === null) unread ||= tokens.size === 0;
    else groups.push(numbers.filter((number) => !tokens.has(number)));
  }
  const open = [...new Set(groups.flatMap((numbers) => numbers.slice(0, 1)))];
  for (const numbers of groups) {
    if (numbers.length === 0) continue;
    const said = described.get(numbers[0]);
    // One name can stand for all of them. Otherwise there must be one each, in the order the script makes them.
    const name =
      names.length === 1
        ? names[0]
        : names.length === open.length
          ? names[open.indexOf(numbers[0])]
          : undefined;
    const known =
      said !== undefined &&
      name !== undefined &&
      FIELDS.every((field) => said[field] !== null || setLater(script, field));
    if (!known) {
      unread = true;
      continue;
    }
    const number = (field) =>
      Math.max(Number(said[field] ?? UNTIL_SET[field] ?? 0), 0);
    for (const one of numbers)
      tokens.set(one, {
        name,
        facts: {
          setcodes: said.setcode === 0n ? [] : [Number(said.setcode)],
          type: Number(said.type),
          level: number("level"),
          race: `${said.race ?? 0n}`,
          attribute: number("attribute"),
          attack: number("atk"),
          defense: number("def"),
        },
      });
  }
  return {
    tokens: [...tokens]
      .sort(([a], [b]) => a - b)
      .map(([number, { name, facts }]) => ({
        code: number,
        name,
        facts: { alias: 0, ...facts, lscale: 0, rscale: 0, link_marker: 0 },
      })),
    unread,
  };
}
