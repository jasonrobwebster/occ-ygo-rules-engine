// A short sum of a board, by which a kept game notices that it no longer plays the same.

/** Everything on the board in one order, whatever order its keys and cards came in. */
function flat(value) {
  if (typeof value !== "object" || value === null) return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(flat).join()}]`;
  const keys = Object.keys(value).sort();
  return `{${keys.map((key) => `${key}:${flat(value[key])}`).join()}}`;
}

/** 14 hex digits: cyrb53, which is quick and spreads well. It guards against change, not against a forger. */
export function sumOf(board) {
  const text = flat({ ...board, cards: board.cards.map(flat).sort() });
  let a = 0xdeadbeef;
  let b = 0x41c6ce57;
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    a = Math.imul(a ^ code, 2654435761);
    b = Math.imul(b ^ code, 1597334677);
  }
  a =
    Math.imul(a ^ (a >>> 16), 2246822507) ^
    Math.imul(b ^ (b >>> 13), 3266489909);
  b =
    Math.imul(b ^ (b >>> 16), 2246822507) ^
    Math.imul(a ^ (a >>> 13), 3266489909);
  const whole = 4294967296 * (2097151 & b) + (a >>> 0);
  return whole.toString(16).padStart(14, "0");
}
