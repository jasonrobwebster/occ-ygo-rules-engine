// What the words of a yes can't show of the ways through a function: that they end, and how it is left.
import assert from "node:assert/strict";
import { test } from "node:test";
import { follow, functionOf } from "./paths.mjs";
import { eachIn, treeOf } from "./tree.mjs";

/** What follows the question `ask()` in the function that has it. `after` has it by the names of the calls. */
function followed(script, answer) {
  const { body, functions } = treeOf(script);
  const own = new Map();
  eachIn(body, (one) => {
    if (one.kind === "set" && one.values[0]?.kind === "function")
      own.set(one.names[0], one.values[0]);
  });
  let question;
  for (const { body: inner } of functions)
    eachIn(inner, (one) => {
      if (one.kind === "call" && one.of?.name === "ask") question = one;
    });
  const within = functionOf(functions, question);
  return follow(within, question, answer, own);
}
function after(script, answer) {
  const { calls, leaves, ends } = followed(script, answer);
  return {
    calls: [...calls.values()].map(({ call }) => call.text),
    leaves: leaves.size,
    ends,
  };
}

test("only what may come after the answer is followed", () => {
  const script = `function s.op()
	before()
	if not ask() then return end
	if x then a() else b() end
	c()
end`;
  assert.deepEqual(after(script, true), {
    calls: ["a()", "b()", "c()"],
    leaves: 0,
    ends: true,
  });
  assert.deepEqual(after(script, false), {
    calls: [],
    leaves: 1,
    ends: false,
  });
});

test("an answer may be a number, and a call keeps what was known of each thing it is given", () => {
  const script = `function s.op()
	local op=ask()
	if op==0 then a(x,op) else b(op,op==1 and 5 or 6) end
	s.more(op)
end
function s.more(n) c(n,nil) end`;
  const given = (answer) =>
    [...followed(script, answer).calls.values()].map(({ call, values }) => [
      call.of.name,
      ...values,
    ]);
  assert.deepEqual(given(0), [
    ["a", undefined, 0],
    ["c", 0, null],
  ]);
  assert.deepEqual(given(1), [
    ["b", 1, 5],
    ["c", 1, null],
  ]);
});

test("a function that calls itself, or a loop with no end, is followed only so far", () => {
  const own = after(`function s.op() if ask() then s.op() end end`, true);
  assert.equal(own.ends, true);
  assert.ok(own.calls.length < 10);
  const loop = after(
    `function s.op() while true do if ask() then a() else b() end end end`,
    false,
  );
  assert.deepEqual(loop.calls, ["b()"]);
});

test("a question that ends a loop goes round for one answer only", () => {
  const script = `function s.op() repeat a() until not ask() c() end`;
  assert.deepEqual(after(script, true).calls, ["a()", "c()"]);
  assert.deepEqual(after(script, false).calls, ["c()"]);
});
