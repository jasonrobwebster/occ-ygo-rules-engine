// What the words of a yes can't show of the tree: that it is a whole script or an error.
import assert from "node:assert/strict";
import { test } from "node:test";
import { bodiesOf, treeOf } from "./tree.mjs";

test("a script that uses all of the language's parts is read to its end", () => {
  const { body, functions } = treeOf(`local s,id=GetID()
s.list={1,a=2,["b"]=3;f(){}}
function s.op(e,...)
	for i=1,3 do local x,y=i end
	for tc in g:Iter() do if tc then break end end
	while #g>0 and not b do g=nil end
	repeat local x=1|2 until x==~3
	do return -x^2 .. "a",function() return end end
end`);
  assert.deepEqual(
    body.map(({ kind }) => kind),
    ["set", "set", "set"],
  );
  assert.equal(functions.length, 2);
  const outer = functions.find(({ params }) => params.length > 0);
  assert.deepEqual(
    outer.body.map(({ kind }) => kind),
    ["for", "for", "while", "repeat", "do"],
  );
  assert.equal(bodiesOf(outer.body[1]).length, 1);
});

test("a sign binds as tightly as the language says", () => {
  const { body } = treeOf("x=not a==b and c or d");
  const [value] = body[0].values;
  assert.equal(value.kind, "or");
  assert.equal(value.left.kind, "and");
  assert.equal(value.left.left.text, "not a==b");
});

test("a text that stops in the middle, or has something unknown, is an error", () => {
  for (const text of [
    "if a then b()",
    "function s.op(e) return e",
    "f(",
    "local x=",
    "f() end",
    "x=1 +",
    "goto done",
    'f("a',
    "x = $",
    "not a script",
  ])
    assert.throws(() => treeOf(text), text);
});
