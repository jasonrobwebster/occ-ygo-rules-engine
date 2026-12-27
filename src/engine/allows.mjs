// Whether a question that names any card allows this one. The engine writes its rule as a list of numbers and words, to
// be worked out on a stack. The package has a function for it too, but that one compares an attribute with the card's
// number.
import { OPCODE as O, TYPE } from "./numbers.mjs";

const flag = (value) => (value ? 1n : 0n);
const signed = (value) => BigInt.asIntN(64, value);

const TWO = new Map([
  [O.ADD, (a, b) => signed(a + b)],
  [O.SUB, (a, b) => signed(a - b)],
  [O.MUL, (a, b) => signed(a * b)],
  [O.DIV, (a, b) => (b === 0n ? 0n : signed(a / b))],
  [O.AND, (a, b) => flag(a !== 0n && b !== 0n)],
  [O.OR, (a, b) => flag(a !== 0n || b !== 0n)],
  [O.BAND, (a, b) => signed(a & b)],
  [O.BOR, (a, b) => signed(a | b)],
  [O.BXOR, (a, b) => signed(a ^ b)],
  [O.LSHIFT, (a, b) => signed(a << (b & 63n))],
  [O.RSHIFT, (a, b) => signed(a >> (b & 63n))],
]);

/** An archetype's low 12 bits name it, and its high 4 a part of it. */
const belongs = (setcodes, wanted) =>
  setcodes.some(
    (code) =>
      (code & 0xfff) === (wanted & 0xfff) &&
      (code & wanted & 0xf000) === (wanted & 0xf000),
  );

const ONE = new Map([
  [O.NEG, (a) => signed(-a)],
  [O.NOT, (a) => flag(a === 0n)],
  [O.BNOT, (a) => signed(~a)],
  [O.ISCODE, (a, card) => flag(BigInt(card.code) === a)],
  [O.ISSETCARD, (a, card) => flag(belongs(card.setcodes, Number(a)))],
  [O.ISTYPE, (a, card) => flag((BigInt(card.type) & a) !== 0n)],
  [O.ISRACE, (a, card) => flag((card.race & a) !== 0n)],
  [O.ISATTRIBUTE, (a, card) => flag((BigInt(card.attribute) & a) !== 0n)],
]);

const NONE = new Map([
  [O.GETCODE, (card) => BigInt(card.code)],
  [O.GETTYPE, (card) => BigInt(card.type)],
  [O.GETRACE, (card) => card.race],
  [O.GETATTRIBUTE, (card) => BigInt(card.attribute)],
]);

/** Two cards that the engine lets be named whatever else holds. */
const ALWAYS = [78734254, 13857930];

/** `card` is what the engine is given of it: `{ code, alias, setcodes, type, race, attribute }`. */
export function allows(rule, card) {
  const stack = [];
  for (const word of rule) {
    if (TWO.has(word)) {
      if (stack.length < 2) continue;
      const b = stack.pop();
      stack.push(TWO.get(word)(stack.pop(), b));
    } else if (ONE.has(word)) {
      if (stack.length > 0) stack.push(ONE.get(word)(stack.pop(), card));
    } else if (NONE.has(word)) stack.push(NONE.get(word)(card));
    else if (![O.ALLOW_ALIASES, O.ALLOW_TOKENS, O.GETSETCARD].includes(word))
      stack.push(word);
  }
  if (stack.length !== 1 || stack[0] === 0n) return false;
  if (ALWAYS.includes(card.code)) return true;
  if (card.alias !== 0 && !rule.includes(O.ALLOW_ALIASES)) return false;
  return (card.type & TYPE.TOKEN) === 0 || rule.includes(O.ALLOW_TOKENS);
}
