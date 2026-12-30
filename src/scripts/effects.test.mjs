// The reader of scripts, on made-up ones that have the shapes the pinned ones have.
import assert from "node:assert/strict";
import { test } from "node:test";
import { EFFECT_DOES, EFFECT_ON } from "../messages/list.mjs";
import { choicesOf, DOES, effectsOf, factsOf, ON } from "./effects.mjs";

const CODE = 1234;
/** The facts of a script whose first function has these lines, with others after it. */
const read = (lines, after = "") =>
  effectsOf(
    CODE,
    `--A name
local s,id=GetID()
function s.initial_effect(c)
	${lines.trim()}
end
${after}`,
  );
const PLAIN = {
  ...{ text: null, kind: "ignition", does: [], on: [], from: [] },
  ...{ own: false, cost: null, targets: false },
};

test("the reader says the words of the written list, and every one of them", () => {
  const words = (table) => [...new Set(Object.values(table))].sort();
  assert.deepEqual(words(DOES), EFFECT_DOES.toSorted());
  assert.deepEqual(words(ON), EFFECT_ON.toSorted());
});

test("a card whose script can't be read costs its own facts, and no other card's", () => {
  const script = `local s,id=GetID()
function s.initial_effect(c)
	local e1=Effect.CreateEffect(c)
	e1:SetType(EFFECT_TYPE_IGNITION)
	c:RegisterEffect(e1)
end`;
  const broken = {
    replace() {
      throw new Error("words of a script");
    },
  };
  const { cards, unread } = factsOf([
    { code: 1, own: CODE, script },
    { code: 2, own: CODE, script: broken },
    { code: 3, own: CODE, script },
  ]);
  const facts = { effects: [PLAIN], choices: [] };
  assert.deepEqual(cards, [
    { code: 1, ...facts },
    { code: 3, ...facts },
  ]);
  assert.deepEqual(unread, [2]);
});

test("an effect's facts are read, and a copy for another event is the same effect", () => {
  const facts = read(`
	--Add 1 secret card from your Deck to your hand
	local e1=Effect.CreateEffect(c)
	e1:SetDescription(aux.Stringid(id,0))
	e1:SetCategory(CATEGORY_TOHAND+CATEGORY_SEARCH|CATEGORY_SPECIAL_SUMMON)
	e1:SetType(EFFECT_TYPE_SINGLE+EFFECT_TYPE_TRIGGER_O)
	e1:SetProperty(EFFECT_FLAG_DELAY+EFFECT_FLAG_CARD_TARGET)
	e1:SetCode(EVENT_SUMMON_SUCCESS)
	e1:SetOperation(s.op)
	c:RegisterEffect(e1)
	local e2=e1:Clone()
	e2:SetCode(EVENT_SPSUMMON_SUCCESS)
	c:RegisterEffect(e2)
	local e3=Effect.CreateEffect(c)
	e3:SetDescription(aux.Stringid(id,1))
	e3:SetCategory(CATEGORY_TODECK)
	e3:SetType(EFFECT_TYPE_IGNITION)
	e3:SetRange(LOCATION_GRAVE|LOCATION_HAND)
	e3:SetCost(Cost.AND(Cost.PayLP(500),Cost.SelfBanish))
	c:RegisterEffect(e3)`);
  assert.deepEqual(facts, [
    {
      ...{ text: 0, kind: "trigger", own: true, cost: null, targets: true },
      does: ["to-hand", "search", "special-summon"],
      ...{ on: ["normal-summoned", "special-summoned"], from: [] },
    },
    {
      ...{ ...PLAIN, text: 1, does: ["to-deck"], from: ["gy", "hand"] },
      cost: "banish",
    },
  ]);
  assert.doesNotMatch(JSON.stringify(facts), /secret/);
});

test("each kind of activated effect is told, and what isn't activated is left out", () => {
  const typed = (type) =>
    read(`
	local e1=Effect.CreateEffect(c)
	e1:SetType(${type})
	c:RegisterEffect(e1)`).map(({ kind }) => kind);
  for (const [type, kinds] of [
    ["EFFECT_TYPE_ACTIVATE", ["activate"]],
    ["EFFECT_TYPE_QUICK_O", ["quick"]],
    ["EFFECT_TYPE_FIELD+EFFECT_TYPE_TRIGGER_F", ["trigger"]],
    ["EFFECT_TYPE_SINGLE+EFFECT_TYPE_FLIP+EFFECT_TYPE_TRIGGER_O", ["flip"]],
    ["EFFECT_TYPE_FIELD+EFFECT_TYPE_CONTINUOUS", []],
    ["EFFECT_TYPE_SINGLE", []],
    ["s.typeof(c)", []],
  ])
    assert.deepEqual(typed(type), kinds, type);
});

test("a cost and a condition are read in the script's own functions", () => {
  const facts = read(
    `
	local e1=Effect.CreateEffect(c)
	e1:SetType(EFFECT_TYPE_FIELD+EFFECT_TYPE_TRIGGER_O)
	e1:SetCode(EVENT_TO_GRAVE)
	e1:SetDescription(aux.Stringid(id,0))
	e1:SetCondition(s.mine)
	e1:SetCost(s.cost)
	c:RegisterEffect(e1)
	local e2=e1:Clone()
	e2:SetDescription(aux.Stringid(id,1))
	e2:SetCondition(function(e,tp,eg) return not eg:IsContains(e:GetHandler()) end)
	e2:SetCost(s.other)
	c:RegisterEffect(e2)`,
    `function s.mine(e,tp,eg)
	local c=e:GetHandler()
	return eg:IsContains(c)
end
function s.cost(e,tp,eg,ep,ev,re,r,rp,chk)
	local c=e:GetHandler()
	if chk==0 then return c:IsDiscardable() end
	Duel.SendtoGrave(c,REASON_COST|REASON_DISCARD)
end
function s.other(e,tp,eg,ep,ev,re,r,rp,chk)
	Duel.Release(Duel.GetAttacker(),REASON_COST)
end`,
  );
  assert.deepEqual(
    facts.map(({ own, cost }) => [own, cost]),
    [
      [true, "discard"],
      [false, null],
    ],
  );
});

test("the shared helpers that make an activation are known, and no other's effect is guessed", () => {
  const facts = read(`
	Fusion.RegisterSummonEff{handler=c,fusfilter=s.filter,desc=aux.Stringid(id,2)}
	local e2=Ritual.CreateProc(c,RITPROC_EQUAL,s.filter)
	e2:SetRange(LOCATION_HAND)
	c:RegisterEffect(e2)
	local e3=aux.SomethingElse(c)
	c:RegisterEffect(e3)`);
  assert.deepEqual(
    facts.map(({ text, kind, does }) => [text, kind, does]),
    [
      [2, "activate", ["special-summon", "fusion-summon"]],
      [null, "activate", ["special-summon"]],
    ],
  );
});

test("what can't be read is left out", () => {
  const one = (lines) =>
    read(`
	local e1=Effect.CreateEffect(c)
	e1:SetType(EFFECT_TYPE_IGNITION)
	${lines}
	c:RegisterEffect(e1)`);
  // The engine's own words aren't the card's.
  assert.deepEqual(one("e1:SetDescription(1131)"), [PLAIN]);
  // A number that is worked out, or that is another card's, would be a guess.
  assert.deepEqual(one("e1:SetDescription(aux.Stringid(id,n))"), []);
  assert.deepEqual(one("e1:SetDescription(aux.Stringid(77,1))"), []);
  assert.deepEqual(
    one("e1:SetCategory(CATEGORY_DRAW+CATEGORY_NEW)\n\te1:SetRange(s.where)"),
    [{ ...PLAIN, does: ["draw"] }],
  );
  // What is made inside another function isn't this card's own.
  assert.deepEqual(
    one(`e1:SetOperation(function(e,tp)
		local e1=Effect.CreateEffect(c)
		e1:SetType(EFFECT_TYPE_QUICK_O)
		c:RegisterEffect(e1)
	end)`),
    [PLAIN],
  );
  assert.deepEqual(effectsOf(CODE, "not a script"), []);
});

test("a card's choices are the numbers that each offers in all, in the script's order", () => {
  for (const [what, lines, choices] of [
    [
      "effects with their conditions, over several lines",
      `local op=Duel.SelectEffect(tp,
		{b1,aux.Stringid(id,1)}, --Destroy secret cards
		{s.can(e,tp,1) and b2,aux.Stringid(id,2)})`,
      [[1, 2]],
    ],
    [
      "options in branches, of which the longest has them all",
      `if b1 and b2 then op=Duel.SelectOption(tp,aux.Stringid(id,3),aux.Stringid(id,4),aux.Stringid(id,5))
	elseif b1 then op=Duel.SelectOption(tp,aux.Stringid(id,3),aux.Stringid(id,5))
	else op=Duel.SelectOption(tp,aux.Stringid(id,4))+1 end`,
      [[3, 4, 5]],
    ],
    [
      "two choices that share a number, and one of them again",
      `Duel.SelectOption(tp,aux.Stringid(id,2),aux.Stringid(id,1))
	Duel.SelectEffect(1-tp,{true,aux.Stringid(${CODE},2)},{b,aux.Stringid(${CODE},3)})
	Duel.SelectOption(tp,aux.Stringid(id,2),aux.Stringid(id,1))`,
      [
        [2, 1],
        [2, 3],
      ],
    ],
    [
      "the same numbers in another order, so neither is sure",
      `Duel.SelectOption(tp,aux.Stringid(id,1),aux.Stringid(id,2))
	Duel.SelectOption(tp,aux.Stringid(id,2),aux.Stringid(id,1))`,
      [],
    ],
    ...[
      ["the engine's own words", "aux.Stringid(id,1),1131"],
      ["another card's words", "aux.Stringid(id,1),aux.Stringid(77,2)"],
      ["a number that is worked out", "aux.Stringid(id,1),aux.Stringid(id,n)"],
      ["a list that is worked out", "table.unpack(ops)"],
      ["one alone", "aux.Stringid(id,1)"],
      ["one twice", "aux.Stringid(id,1),aux.Stringid(id,1)"],
    ].map(([name, list]) => [name, `Duel.SelectOption(tp,${list})`, []]),
    [
      "an effect that isn't written in place",
      "Duel.SelectEffect(tp,{b1,aux.Stringid(id,1)},{b2,aux.Stringid(id,2)},more)",
      [],
    ],
    [
      "a comment",
      "--Duel.SelectOption(tp,aux.Stringid(id,1),aux.Stringid(id,2))",
      [],
    ],
  ])
    assert.deepEqual(
      choicesOf(
        CODE,
        `local s,id=GetID()\nfunction s.op(e,tp)\n\t${lines}\nend`,
      ),
      choices,
      what,
    );
});
