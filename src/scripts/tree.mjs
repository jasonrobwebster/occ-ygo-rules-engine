// A script as a small tree: its statements, and in them its expressions. It is all of Lua that the card scripts use. A text
// that isn't read to its end is an error, so nobody works with half a script.
//
// A statement is one of:
//   { kind: "call", call }                        { kind: "set", names, values, local }
//   { kind: "if", parts: [{ test, body }] }       the test of an `else` is null
//   { kind: "while", test, body }                 { kind: "repeat", test, body }
//   { kind: "for", names, values, body }          { kind: "do", body }
//   { kind: "return", values }                    { kind: "break" }
// Each has where it begins and ends, as `from` and `to`. An expression has its `text` as well, and is one of:
//   { kind: "name", name }                        `Duel.Draw` is one name
//   { kind: "value", value }                      a number, true, false, null for nil, or undefined for a string or `...`
//   { kind: "call", of, method, list }            `method` is null for a plain call, and `of` is what is called or asked
//   { kind: "function", params, body }            { kind: "table", keys, values }
//   { kind: "not", of }                           { kind: "and" | "or", left, right }
//   { kind: "sum", sign, parts }                  any other sign, or a part of a table

const KEYWORDS = new Set(
  (
    "and break do else elseif end false for function goto if in local nil not or " +
    "repeat return then true until while"
  ).split(" "),
);
/** How tightly each sign between two parts binds. */
const BINDS = {
  ...{ or: 1, and: 2, "<": 3, ">": 3, "<=": 3, ">=": 3, "~=": 3, "==": 3 },
  ...{ "|": 4, "~": 5, "&": 6, "<<": 7, ">>": 7, "..": 8, "+": 9, "-": 9 },
  ...{ "*": 10, "/": 10, "//": 10, "%": 10, "^": 12 },
};
const UNARY = 11;
const FROM_THE_RIGHT = ["..", "^"];
const CONSTANTS = { true: true, false: false, nil: null, "...": undefined };
const ENDS = ["end", "else", "elseif", "until"];

function wordsOf(text) {
  const pattern =
    /\s+|(?<string>"(?:\\[\s\S]|[^"\\])*"|'(?:\\[\s\S]|[^'\\])*'|\[\[[\s\S]*?\]\])|(?<number>0[xX][\da-fA-F]+|\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)|(?<name>[A-Za-z_]\w*)|(?<sign>\.\.\.|\.\.|==|~=|<=|>=|<<|>>|\/\/|[-+*/%^#&~|<>=(){}[\];:,.])/gy;
  const words = [];
  while (pattern.lastIndex < text.length) {
    const from = pattern.lastIndex;
    const { groups } = pattern.exec(text) ?? {};
    if (groups === undefined) throw new Error(`can't be read at ${from}`);
    const kind = Object.keys(groups).find((one) => groups[one] !== undefined);
    if (kind === undefined) continue;
    const word = groups[kind];
    words.push({
      kind: kind === "name" && KEYWORDS.has(word) ? "sign" : kind,
      word,
      from,
      to: from + word.length,
    });
  }
  words.push({ kind: "end", word: "", from: text.length, to: text.length });
  return words;
}

/**
 * The statements of a script without its comments, and every function in it. It throws when the text isn't a whole
 * script.
 */
export function treeOf(text) {
  const words = wordsOf(text);
  const functions = [];
  let at = 0;

  const is = (sign) => words[at].kind === "sign" && words[at].word === sign;
  const take = (sign) => {
    if (!is(sign)) return false;
    at += 1;
    return true;
  };
  const stop = (what) => {
    throw new Error(`has no ${what} at ${words[at].from}`);
  };
  const need = (sign) => take(sign) || stop(sign);
  const name = () => {
    if (words[at].kind !== "name") stop("name");
    at += 1;
    return words[at - 1].word;
  };
  /** Gives what was read from the word at `start` on its text and its place. */
  const placed = (start, made) => {
    const { from } = words[start];
    const { to } = words[at - 1];
    return { ...made, from, to, text: text.slice(from, to) };
  };
  const several = (one) => {
    const list = [one()];
    while (take(",")) list.push(one());
    return list;
  };

  function block() {
    const body = [];
    for (;;) {
      while (take(";"));
      if (words[at].kind === "end" || ENDS.some(is)) return body;
      const { from } = words[at];
      const one = { ...statement(), from, to: 0 };
      one.to = words[at - 1].to;
      body.push(one);
      if (one.kind !== "return") continue;
      while (take(";"));
      return body;
    }
  }
  const upTo = (sign) => {
    const body = block();
    need(sign);
    return body;
  };

  function statement() {
    if (take("if")) return choice();
    if (take("while")) {
      const test = expression();
      need("do");
      return { kind: "while", test, body: upTo("end") };
    }
    if (take("repeat")) {
      const body = upTo("until");
      return { kind: "repeat", body, test: expression() };
    }
    if (take("for")) {
      const names = several(name);
      if (!take("=")) need("in");
      const values = several(expression);
      need("do");
      return { kind: "for", names, values, body: upTo("end") };
    }
    if (take("do")) return { kind: "do", body: upTo("end") };
    if (take("break")) return { kind: "break" };
    if (take("return")) {
      const none = words[at].kind === "end" || is(";") || ENDS.some(is);
      return { kind: "return", values: none ? [] : several(expression) };
    }
    if (is("function")) {
      const start = at;
      at += 1;
      let called = name();
      while (is(".") || is(":")) {
        at += 1;
        called += `.${name()}`;
      }
      return {
        kind: "set",
        names: [called],
        values: [rest(start)],
        local: false,
      };
    }
    if (take("local")) return own();
    const first = suffixed();
    if (!is("=") && !is(",")) {
      if (first.kind !== "call") stop("call");
      return { kind: "call", call: first };
    }
    const to = [first];
    while (take(",")) to.push(suffixed());
    need("=");
    const names = to.map((one) => one.text);
    return { kind: "set", names, values: several(expression), local: false };
  }

  function choice() {
    const parts = [];
    do {
      const test = expression();
      need("then");
      parts.push({ test, body: block() });
    } while (take("elseif"));
    if (take("else")) parts.push({ test: null, body: block() });
    need("end");
    return { kind: "if", parts };
  }

  function own() {
    if (is("function")) {
      const start = at;
      at += 1;
      const names = [name()];
      return { kind: "set", names, values: [rest(start)], local: true };
    }
    const names = several(name);
    const values = take("=") ? several(expression) : [];
    return { kind: "set", names, values, local: true };
  }

  /** A function from its brackets on. `start` is its first word. */
  function rest(start) {
    need("(");
    const params = [];
    while (!is(")")) {
      params.push(take("...") ? "..." : name());
      if (!take(",")) break;
    }
    need(")");
    const made = placed(start, { kind: "function", params, body: upTo("end") });
    functions.push(made);
    return made;
  }

  /** A name or what is in brackets, with everything that is asked of it. */
  function suffixed() {
    const start = at;
    let found;
    if (take("(")) {
      found = expression();
      need(")");
      found = { ...found, text: `(${found.text})` };
    } else found = placed(start, { kind: "name", name: name() });
    for (;;) {
      if (take(".")) {
        const part = name();
        found = placed(
          start,
          found.kind === "name"
            ? { kind: "name", name: `${found.name}.${part}` }
            : { kind: "sum", sign: ".", parts: [found] },
        );
      } else if (take("[")) {
        const key = expression();
        need("]");
        found = placed(start, { kind: "sum", sign: "[", parts: [found, key] });
      } else if (take(":")) {
        const method = name();
        const list = given();
        found = placed(start, { kind: "call", of: found, method, list });
      } else if (is("(") || is("{") || words[at].kind === "string") {
        const list = given();
        found = placed(start, { kind: "call", of: found, method: null, list });
      } else return found;
    }
  }

  function given() {
    if (!is("(")) return [simple()];
    need("(");
    const list = is(")") ? [] : several(expression);
    need(")");
    return list;
  }

  function table(start) {
    const keys = [];
    const values = [];
    while (!is("}")) {
      let key = null;
      if (take("[")) {
        key = expression().text;
        need("]");
        need("=");
      } else if (words[at].kind === "name" && words[at + 1].word === "=") {
        key = name();
        need("=");
      }
      keys.push(key);
      values.push(expression());
      if (!take(",") && !take(";")) break;
    }
    need("}");
    return placed(start, { kind: "table", keys, values });
  }

  function simple() {
    const start = at;
    const { kind, word } = words[at];
    if (kind === "string" || kind === "number") {
      at += 1;
      const value = kind === "number" ? Number(word) : undefined;
      return placed(start, { kind: "value", value });
    }
    if (kind === "sign" && Object.hasOwn(CONSTANTS, word)) {
      at += 1;
      return placed(start, { kind: "value", value: CONSTANTS[word] });
    }
    if (take("function")) return rest(start);
    if (take("{")) return table(start);
    if (take("not"))
      return placed(start, { kind: "not", of: expression(UNARY) });
    if (["-", "#", "~"].some(is)) {
      at += 1;
      const parts = [expression(UNARY)];
      return placed(start, { kind: "sum", sign: word, parts });
    }
    return suffixed();
  }

  function expression(least = 1) {
    const start = at;
    let left = simple();
    while (words[at].kind === "sign" && BINDS[words[at].word] >= least) {
      const sign = words[at].word;
      at += 1;
      const more = FROM_THE_RIGHT.includes(sign) ? 0 : 1;
      const right = expression(BINDS[sign] + more);
      left = placed(
        start,
        sign === "and" || sign === "or"
          ? { kind: sign, left, right }
          : { kind: "sum", sign, parts: [left, right] },
      );
    }
    return left;
  }

  const body = block();
  if (words[at].kind !== "end") stop("end");
  return { body, functions };
}

/** Every expression right inside one, or inside a statement. */
function inside(node) {
  switch (node.kind) {
    case "call":
      return node.call === undefined ? [node.of, ...node.list] : [node.call];
    case "set":
    case "for":
    case "return":
    case "table":
      return node.values;
    case "if":
      return node.parts.flatMap(({ test }) => (test === null ? [] : [test]));
    case "while":
    case "repeat":
      return [node.test];
    case "not":
      return [node.of];
    case "and":
    case "or":
      return [node.left, node.right];
    case "sum":
      return node.parts;
    default:
      return [];
  }
}

/** The bodies right inside a statement. That of a function belongs to the function. */
export const bodiesOf = (one) =>
  one.kind === "if"
    ? one.parts.map(({ body }) => body)
    : one.kind === "function" || one.body === undefined
      ? []
      : [one.body];

/** Goes over every statement and expression of a body, but not into a function that is written in it. */
export function eachIn(body, each) {
  const go = (node) => {
    each(node);
    inside(node).forEach(go);
    bodiesOf(node).forEach((one) => one.forEach(go));
  };
  body.forEach(go);
}
