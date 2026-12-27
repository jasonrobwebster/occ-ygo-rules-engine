// The small language the list of messages is written in. A shape is a function that gives null for a value that fits, or
// what is wrong with it as `{ at, what }`: `at` is a path of our own keys, so nothing a stranger wrote is ever repeated.

const wrong = (what) => ({ at: "", what });
const inside = (key, found) => ({ ...found, at: `.${key}${found.at}` });
const isObject = (value) =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** A shape from a plain test, and the words for a value that fails it. */
export const fits = (test, what) => (value) =>
  test(value) ? null : wrong(what);

export const flag = fits((v) => typeof v === "boolean", "isn't true or false");
export const number = fits(Number.isSafeInteger, "isn't a whole number");
export const count = fits(
  (v) => Number.isSafeInteger(v) && v >= 0,
  "isn't a whole number from 0 up",
);
export const is = (one) => fits((v) => v === one, `isn't ${one}`);
export const oneOf = (list) =>
  fits((v) => list.includes(v), "isn't in its list");
export const matching = (pattern, what) =>
  fits((v) => typeof v === "string" && pattern.test(v), what);
/** Text of at most so many characters. An empty one is refused unless `least` is 0. */
export const text = (most, least = 1) =>
  fits(
    (v) => typeof v === "string" && v.length >= least && v.length <= most,
    `isn't text of ${least} to ${most} characters`,
  );

export const nullOr = (shape) => (value) =>
  value === null ? null : shape(value);

export const listOf =
  (shape, most, least = 0) =>
  (value) => {
    if (!Array.isArray(value)) return wrong("isn't a list");
    if (value.length > most) return wrong(`has more than ${most}`);
    if (value.length < least) return wrong(`has fewer than ${least}`);
    // By number, since a list may have holes.
    for (let index = 0; index < value.length; index += 1) {
      const found = shape(value[index]);
      if (found !== null) return inside(index, found);
    }
    return null;
  };

/** Every key there, each of its shape, and no other. A key in `maybe` may be left out. */
export const object =
  (keys, maybe = {}) =>
  (value) => {
    if (!isObject(value)) return wrong("isn't an object");
    for (const key of Object.keys(value))
      if (!Object.hasOwn(keys, key) && !Object.hasOwn(maybe, key))
        return wrong("has a key that isn't in the list");
    for (const [key, shape] of Object.entries({ ...keys, ...maybe })) {
      if (!Object.hasOwn(value, key)) {
        if (Object.hasOwn(keys, key)) return wrong(`has no ${key}`);
        continue;
      }
      const found = shape(value[key]);
      if (found !== null) return inside(key, found);
    }
    return null;
  };

/** An object whose keys aren't known before, such as counters by their kind. */
export const mapOf = (key, shape, most) => (value) => {
  if (!isObject(value)) return wrong("isn't an object");
  const entries = Object.entries(value);
  if (entries.length > most) return wrong(`has more than ${most}`);
  for (const [name, one] of entries) {
    const found = key(name) ?? shape(one);
    if (found !== null) return { ...found, at: `.*${found.at}` };
  }
  return null;
};

/** One of several objects, told apart by the value of one key. */
export const byKey = (key, shapes) => (value) => {
  if (!isObject(value)) return wrong("isn't an object");
  const name = Object.hasOwn(value, key) ? value[key] : undefined;
  return typeof name === "string" && Object.hasOwn(shapes, name)
    ? shapes[name](value)
    : inside(key, wrong("isn't in its list"));
};

/** Any of several shapes. What is wrong is told of the last one. */
export const anyOf =
  (...shapes) =>
  (value) => {
    let found = null;
    for (const shape of shapes) {
      found = shape(value);
      if (found === null) return null;
    }
    return found;
  };

/** A shape, and then a rule over the whole of it. */
export const also = (shape, test, what) => (value) =>
  shape(value) ?? (test(value) ? null : wrong(what));
