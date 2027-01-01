// Which numbers of a token are a "?" on its card. The card files have an unknown number as 0, so a "?" is told from a true
// 0 by the script's own line about the token. What can't be read is no "?".
import { argumentsAt, valueOf, withoutComments } from "./lua.mjs";

const ASKS = /\bIsPlayerCanSpecialSummonMonster\(/g;
/** Where the line has the token's number, its ATK and its DEF. */
const [NUMBER, ATK, DEF] = [1, 4, 5];

/** Tokens whose line has a plain 0 though the card says "?", by the card's number and then the token's. */
const BY_HAND = {
  // Its ATK and DEF are its Level when it is Summoned x 500.
  14957440: { 14957441: { atk: true, def: true } },
};

const NONE = { atk: false, def: false };
/** A name may be set from another, and that one from a third. More than this isn't followed. */
const DEEPEST = 5;

const isCall = (value) => /[\w)\]]\s*\(/.test(value);
const isPlain = (value) => valueOf(value, () => null) !== null;

/** The value at a place of a list. A call at the end of a list gives all that is left of it. */
function placed(list, at) {
  if (at < list.length) return list[at];
  const last = list.at(-1);
  return last !== undefined && isCall(last) ? last : null;
}

/** What a name is first set to in a piece of a script, or null. */
function firstSet(name, text) {
  for (const [, names, values] of text.matchAll(
    /(?:^|[\s;])([A-Za-z_]\w*(?:[ \t]*,[ \t]*[A-Za-z_]\w*)*)[ \t]*=(?!=)[ \t]*([^\n;]+)/g,
  )) {
    const at = names.split(",").findIndex((one) => one.trim() === name);
    if (at >= 0) return placed(argumentsAt(values, 0).list, at);
  }
  return null;
}

/** Whether a value is the scripts' own sign for a "?", which is below 0, or is worked out in play. */
function isUnknown(value, text, depth = 0) {
  if (value === null || depth > DEEPEST) return false;
  if (isPlain(value)) return valueOf(value, () => null) < 0n;
  if (isCall(value)) return true;
  return [...value.matchAll(/[A-Za-z_]\w*/g)].some(([name]) =>
    isUnknown(firstSet(name, text), text, depth + 1),
  );
}

function read({ code, script, token }) {
  const text = withoutComments(script);
  const lookup = (name, depth = 0) => {
    if (name === "id") return BigInt(code);
    const value = depth > DEEPEST ? null : firstSet(name, text);
    return value && valueOf(value, (next) => lookup(next, depth + 1));
  };
  const found = { ...NONE };
  for (const line of text.matchAll(ASKS)) {
    const { list } = argumentsAt(text, line.index + line[0].length);
    const number = valueOf(list[NUMBER] ?? "", (name) => lookup(name));
    if (number !== BigInt(token.code)) continue;
    // Another function may use the same name for something else.
    const before = text.slice(0, line.index);
    const own = before.slice(before.lastIndexOf("\nfunction ") + 1);
    found.atk ||= isUnknown(placed(list, ATK), own);
    found.def ||= isUnknown(placed(list, DEF), own);
  }
  return found;
}

/**
 * `{ atk, def }`, each whether that number is a "?" on the card. `code` and `script` are the card's that makes the token,
 * and `token` is what the card file has of it: `{ code, attack, defense }`.
 */
export function unknownOf({ code, script, token }) {
  let found = BY_HAND[code]?.[token.code];
  try {
    found ??= read({ code, script, token });
  } catch {
    // The error is dropped, since it could quote the script.
    return NONE;
  }
  return {
    atk: found.atk && token.attack === 0,
    def: found.def && token.defense === 0,
  };
}
