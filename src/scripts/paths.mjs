// What may follow one question in a script's function, when it is answered with yes or with no. The function is gone over
// once for an answer, with every way open that the answer doesn't close.
import { eachIn } from "./tree.mjs";

/** The value of something that isn't known but surely counts as yes, or as no, in a test. */
const SOME = Symbol("some");
const NONE = Symbol("none");
/** The question comes round again. What follows it then belongs to that asking. */
const AGAIN = Symbol("again");
/** How far a script's own functions are followed, from one into the next. */
const DEEPEST = 3;

/** How a body may be left: at its end, out of its loop, or out of its function. 0 is that it goes no further. */
const ON = 1;
const BROKEN = 2;
const LEFT = 4;

/** Whether a value counts as yes in a test. Undefined is that it isn't known. */
const holds = (value) =>
  value === undefined
    ? undefined
    : value !== NONE && value !== false && value !== null;
const COMPARED = {
  "==": (a, b) => a === b,
  "~=": (a, b) => a !== b,
  ...{ "<": (a, b) => a < b, ">": (a, b) => a > b },
  ...{ "<=": (a, b) => a <= b, ">=": (a, b) => a >= b },
};
const isExact = (value) => value !== undefined && typeof value !== "symbol";

/** Whether something of a script has the question in it, and not in a function that is written there. */
const has = (one, question) => {
  let found = false;
  eachIn([one], (node) => (found ||= node === question));
  return found;
};
const anyHas = (body, question) => body.some((one) => has(one, question));
/** The names that a statement sets, at any depth. */
const setIn = (one) => {
  const names = [];
  eachIn([one], (node) => {
    if (node.kind === "set" || node.kind === "for") names.push(...node.names);
  });
  return names;
};

/** The innermost of a script's functions that has a call in it. */
export const functionOf = (functions, call) =>
  functions
    .filter(({ from, to }) => from <= call.from && call.to <= to)
    .sort((a, b) => a.to - a.from - (b.to - b.from))[0];

/**
 * Follows `question`, a call right inside the function `within`, with the answer. `own` has the script's functions by
 * name. It gives, each by a key that is the same for the same place under the other answer:
 *
 * - `calls`: `{ call, frame, values }`, in order. `frame.given` has what a function's own names stand for, as
 *   `{ value, frame }`, with the frame that the value belongs to. `values` has what was known of each thing that the
 *   call was given, and undefined for what wasn't.
 * - `sets`: `{ name, value, known, local, frame }`, for each name that is set. `known` is its value, if that is known.
 * - `tests`: each test whose answer isn't known.
 * - `leaves`: what each `return` of the function itself gives, and `ends`, whether its end can be come to without one.
 */
export function follow(within, question, answer, own) {
  const [calls, sets, tests, leaves] = [1, 2, 3, 4].map(() => new Map());
  let asked = false;
  let env = new Map();

  const forget = (one) => setIn(one).forEach((name) => env.delete(name));
  const keep = (list, key, what) => list.has(key) || list.set(key, what);
  const keepTest = (test, frame) =>
    keep(tests, `${frame.path}${test.from}`, test);
  /** Does something with a copy of what is known, and gives what is known after it. */
  const apart = (go) => {
    const kept = env;
    env = new Map(env);
    go();
    const after = env;
    env = kept;
    return after;
  };

  /** Takes what a test's answer says of the names in it. */
  function learn(test, yes) {
    if (test.kind === "not") learn(test.of, !yes);
    else if (test.kind === (yes ? "and" : "or")) {
      learn(test.left, yes);
      learn(test.right, yes);
    } else if (test.kind === "name" && env.get(test.name) === undefined)
      env.set(test.name, yes ? SOME : NONE);
  }

  function evaluate(node, frame) {
    switch (node.kind) {
      case "name":
        return env.get(node.name);
      case "value":
        return node.value;
      case "call":
        return call(node, frame);
      case "not": {
        const value = evaluate(node.of, frame);
        if (value === AGAIN) return AGAIN;
        const yes = holds(value);
        return yes === undefined ? undefined : !yes;
      }
      case "and":
      case "or":
        return joined(node, frame);
      case "sum":
      case "table": {
        const list = node.kind === "sum" ? node.parts : node.values;
        const parts = list.map((one) => evaluate(one, frame));
        if (parts.includes(AGAIN)) return AGAIN;
        return node.kind === "sum" &&
          Object.hasOwn(COMPARED, node.sign) &&
          parts.every(isExact)
          ? COMPARED[node.sign](...parts)
          : undefined;
      }
      default:
        return undefined;
    }
  }

  /** `and` and `or`: the right side is only come to when the left side leaves it open. */
  function joined({ kind, left, right }, frame) {
    const goesOn = kind === "and";
    const first = evaluate(left, frame);
    if (first === AGAIN) return AGAIN;
    const yes = holds(first);
    if (yes === !goesOn) return first;
    const before = asked;
    let second;
    const after = apart(() => {
      learn(left, goesOn);
      second = evaluate(right, frame);
    });
    // The question was asked on the right, so the left side did leave it open.
    if (asked && !before) env = after;
    if (yes === goesOn || (asked && !before)) return second;
    return second === AGAIN || holds(second) === !goesOn
      ? goesOn
        ? NONE
        : SOME
      : undefined;
  }

  function call(node, frame) {
    if (node === question) {
      if (asked) return AGAIN;
      asked = true;
      return answer;
    }
    const { of, method, list } = node;
    const name = method === null && of.kind === "name" ? of.name : null;
    if (name === null && evaluate(of, frame) === AGAIN) return AGAIN;
    const values = list.map((one) => evaluate(one, frame));
    if (values.includes(AGAIN)) return AGAIN;
    if (!asked) return undefined;
    // What pays a cost is told by its name, so that isn't lost in what it does.
    const goes = name === null || /cost$/i.test(name) ? null : own.get(name);
    if (goes && frame.depth < DEEPEST) {
      into(goes, node, frame, values);
      return undefined;
    }
    // Two calls in a row may begin at one place, but don't end at one.
    const key = `${frame.path}${node.from}-${node.to}`;
    keep(calls, key, { call: node, frame, values });
    if (method === "ForEach" && frame.depth < DEEPEST) {
      // It is given something to do, not something to look with.
      const [done] = list;
      const each = done?.kind === "function" ? done : own.get(done?.name);
      if (each) into(each, { ...node, list: [] }, frame, []);
    }
    return undefined;
  }

  /** Follows a function of the script's own, with what it is given. */
  function into({ params, body }, { from, list }, frame, values) {
    const given = new Map();
    const inner = new Map();
    params.forEach((name, index) => {
      if (list[index] === undefined) return;
      given.set(name, { value: list[index], frame });
      inner.set(name, values[index]);
    });
    const outer = env;
    env = inner;
    run(body, {
      ...{ path: `${frame.path}${from}/`, depth: frame.depth + 1 },
      ...{ given, body },
    });
    env = outer;
  }

  /** Goes over a body, and gives how it may be left. `last` comes after it, and still knows its names. */
  function run(body, frame, last = () => {}) {
    const outer = new Map();
    let ways = ON;
    for (const one of body) {
      if (one.kind === "set" && one.local)
        for (const name of one.names)
          if (!outer.has(name)) outer.set(name, env.get(name));
      const how = step(one, frame);
      ways = (ways & ~ON) | how;
      if (!(how & ON)) break;
    }
    if (ways & ON) last();
    for (const [name, value] of outer) env.set(name, value);
    return ways;
  }

  function step(one, frame) {
    if (!asked && one.kind !== "set" && !has(one, question)) {
      forget(one);
      return ON;
    }
    switch (one.kind) {
      case "call":
        return evaluate(one.call, frame) === AGAIN ? 0 : ON;
      case "set":
        return set(one, frame);
      case "return":
        if (one.values.map((v) => evaluate(v, frame)).includes(AGAIN)) return 0;
        if (frame.depth === 0) leaves.set(one, one.values);
        return LEFT;
      case "break":
        return BROKEN;
      case "do":
        return run(one.body, frame);
      case "if":
        return choice(one, frame);
      default:
        return loop(one, frame);
    }
  }

  function set({ names, values, local }, frame) {
    const all = values.map((value) => evaluate(value, frame));
    if (all.includes(AGAIN)) return 0;
    names.forEach((name, index) => {
      const known =
        values.length === names.length
          ? all[index]
          : values.length === 0
            ? null
            : undefined;
      env.set(name, known);
      const value = values[index] ?? values.at(-1);
      if (asked && value !== undefined)
        keep(sets, `${frame.path}${value.from}=${name}`, {
          ...{ name, value, known, local, frame },
        });
    });
    return ON;
  }

  function choice({ parts }, frame) {
    let ways = 0;
    let open = true;
    const ends = [];
    for (const { test, body } of parts) {
      if (!asked && anyHas(body, question)) {
        if (test !== null) learn(test, true);
        return run(body, frame);
      }
      if (!asked && !has(test, question)) {
        learn(test, false);
        continue;
      }
      const value = test === null ? true : evaluate(test, frame);
      if (value === AGAIN) {
        open = false;
        break;
      }
      const yes = holds(value);
      if (yes === false) continue;
      if (yes === undefined) keepTest(test, frame);
      let how;
      const after = apart(() => {
        if (test !== null) learn(test, true);
        how = run(body, frame);
      });
      ways |= how;
      if (how & ON) ends.push(after);
      if (yes) {
        open = false;
        break;
      }
      learn(test, false);
    }
    if (open) ends.push(env);
    // Only what is the same at every end is still known.
    const [first, ...others] = ends;
    if (first !== undefined)
      env = new Map(
        [...first].filter(([name, value]) =>
          others.every((other) => other.get(name) === value),
        ),
      );
    return open ? ways | ON : ways;
  }

  function loop(one, frame) {
    const { kind, test, body, values } = one;
    let ways = ON;
    if (!asked) {
      forget(one);
      // A `while` ends with a no, and a `repeat` with a yes.
      const ends = () => holds(evaluate(test, frame)) === (kind === "repeat");
      let over = false;
      if (anyHas(body, question))
        ways = run(body, frame, () => {
          if (kind === "repeat") over = ends();
        });
      else if (kind === "for") values.forEach((v) => evaluate(v, frame));
      else {
        over = ends();
        if (!over && kind === "while") ways = run(body, frame);
      }
      if (!(ways & (ON | BROKEN))) return ways;
      if (over) ways &= ~ON;
    }
    if (ways & ON) ways |= around(one, frame);
    forget(one);
    return (ways & LEFT) | ON;
  }

  /** Once more through a loop, with nothing known of what it sets. */
  function around(one, frame) {
    const { kind, test, body, values } = one;
    if (kind === "for") {
      if (values.some((value) => evaluate(value, frame) === AGAIN)) return 0;
    } else if (kind === "while") {
      const value = evaluate(test, frame);
      if (value === AGAIN || holds(value) === false) return 0;
      if (holds(value) === undefined) keepTest(test, frame);
    }
    let ways;
    apart(() => {
      forget(one);
      ways = run(body, frame, () => {
        if (kind === "repeat" && evaluate(test, frame) === undefined)
          keepTest(test, frame);
      });
    });
    return ways;
  }

  const { body } = within;
  const ways = run(body, { path: "", depth: 0, given: new Map(), body });
  return { calls, sets, tests, leaves, ends: (ways & ON) !== 0 };
}
