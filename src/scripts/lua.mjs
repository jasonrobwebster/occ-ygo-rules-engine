// The little of Lua that is read here: a call's arguments, and a value made of names and numbers. What is more than that
// is null, and never guessed.

/** A script without its comments. A string that holds two dashes keeps them. */
export const withoutComments = (text) =>
  text.replace(
    /("(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*')|--\[\[[\s\S]*?\]\]|--[^\n]*/g,
    (_, string) => string ?? "",
  );

/** The arguments that begin at `start`, just after the bracket, as they are written, and where they end. */
export function argumentsAt(text, start) {
  const parts = [""];
  let depth = 0;
  let at = start;
  for (; at < text.length; at += 1) {
    const letter = text[at];
    if (")}]".includes(letter)) depth -= 1;
    if (depth < 0) break;
    if ("({[".includes(letter)) depth += 1;
    if (letter === "," && depth === 0) parts.push("");
    else parts[parts.length - 1] += letter;
  }
  return { list: parts.map((part) => part.trim()), end: at + 1 };
}

/** The arguments of each call of a function, as they are written. */
export const callsOf = (text, name) =>
  [...text.matchAll(new RegExp(`\\b${name}\\(`, "g"))].map(
    (found) => argumentsAt(text, found.index + found[0].length).list,
  );

/** What each name is set to, for names that are set once. */
export function assignmentsIn(text) {
  const found = new Map();
  for (const [, name, value] of text.matchAll(
    /(?:^|[\s;])([A-Za-z_]\w*)[ \t]*=(?!=)[ \t]*([^\n;]+)/g,
  ))
    found.set(name, found.has(name) ? null : value.trim());
  return found;
}

const NUMBER = /^(?:0x[0-9a-f]+|\d+)$/i;

/**
 * The value of names and numbers joined by `+`, `|` or `-`, as a BigInt, since a monster's Type can be a very high bit.
 * `lookup` gives a name's value, or null.
 */
export function valueOf(expression, lookup) {
  const text = expression.trim().replace(/^\((.*)\)$/s, "$1");
  const parts = text.split(/([+|-])/).map((part) => part.trim());
  if (parts[0] === "") parts[0] = "0";
  let sum = null;
  for (let at = 0; at < parts.length; at += 2) {
    const part = parts[at];
    const value = NUMBER.test(part)
      ? BigInt(part)
      : /^[A-Za-z_]\w*$/.test(part)
        ? lookup(part)
        : null;
    if (value === null || value === undefined) return null;
    const sign = parts[at - 1];
    if (sum === null) sum = value;
    else if (sign === "+") sum += value;
    else if (sign === "|") sum |= value;
    else sum -= value;
  }
  return sum;
}
