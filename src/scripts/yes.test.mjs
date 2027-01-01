// What a yes does, read from made-up scripts that have the shapes the pinned ones have.
import assert from "node:assert/strict";
import { test } from "node:test";
import { WHYS } from "../messages/list.mjs";
import { yesesOf } from "./yes.mjs";

const CODE = 1234;
/** The words of a script whose one function has these lines, as `[place, word]`. */
const read = (lines) => [
  ...yesesOf(
    CODE,
    `--A name
local s,id=GetID()
function s.op(e,tp,eg,ep,ev,re,r,rp)
	local c=e:GetHandler()
	${lines}
end
function s.more(e,tp)
	Duel.Draw(tp,1,REASON_EFFECT)
end
function s.kill(sg)
	Duel.Destroy(sg,REASON_EFFECT)
end`,
  ),
];
const ASK = "Duel.SelectYesNo(tp,aux.Stringid(id,1))";
/** The word for a yes that is followed by these lines, or null. */
const after = (body, condition = `#g>0 and ${ASK}`) => {
  const found = read(`if ${condition} then
		${body}
	end`);
  assert.ok(found.length < 2);
  return found[0]?.[1] ?? null;
};
const hint = (name) => `Duel.Hint(HINT_SELECTMSG,tp,HINTMSG_${name})`;
const DESTROY = "Duel.Destroy(g,REASON_EFFECT)";

test("a yes that does one thing has its word", () => {
  for (const [body, word] of [
    [
      `${hint("ATOHAND")}
		local sg=g:Select(tp,1,1,nil)
		Duel.BreakEffect()
		Duel.SendtoHand(sg,nil,REASON_EFFECT)
		Duel.ConfirmCards(1-tp,sg)`,
      "add",
    ],
    [
      `local tc=Duel.SelectMatchingCard(tp,s.filter,tp,LOCATION_DECK|LOCATION_GRAVE,0,1,1,nil):GetFirst()
		if tc then Duel.SendtoHand(tc,nil,REASON_EFFECT) end`,
      "add",
    ],
    [
      `${hint("SPSUMMON")}
		for sc in g:Iter() do Duel.SpecialSummonStep(sc,0,tp,tp,false,false,POS_FACEUP) end
		Duel.SpecialSummonComplete()`,
      "special-summon",
    ],
    [
      `${hint("TOGRAVE")}
		Duel.SendtoGrave(g:Select(tp,1,1,nil),REASON_EFFECT)`,
      "to-gy",
    ],
    ["Duel.DiscardDeck(tp,3,REASON_EFFECT)", "to-gy"],
    ["Duel.Remove(g,POS_FACEUP,REASON_EFFECT)", "banish"],
    [DESTROY, "destroy"],
    ["Duel.SSet(tp,g)", "set"],
    [
      "Duel.DiscardHand(tp,nil,1,1,REASON_EFFECT|REASON_DISCARD,nil)",
      "discard",
    ],
    ["Duel.Draw(tp,1,REASON_EFFECT)", "draw"],
    ["Duel.NegateEffect(ev)", "negate"],
  ]) {
    assert.equal(after(body), word, body);
    // A word that isn't on the list would never leave the program.
    assert.ok(WHYS.includes(word));
  }
});

test("the place is the card's own, in either call, and over several lines", () => {
  const own = (call) => read(`if ${call} then ${DESTROY} end`);
  for (const call of [
    `Duel.SelectEffectYesNo(tp,c,aux.Stringid(id,3))`,
    `#g>0\n\t\tand Duel.SelectYesNo(tp,aux.Stringid(${CODE},3))`,
    `(b1 or b2) and not b3 and Duel.SelectYesNo(tp,aux.Stringid(id,3)) and #g>1`,
    `g:IsExists(function(c) return c:IsFaceup() or b end,1,nil) and Duel.SelectYesNo(tp,aux.Stringid(id,3))`,
  ])
    assert.deepEqual(own(call), [[3, "destroy"]], call);
  for (const call of [
    "Duel.SelectYesNo(tp,94)",
    "Duel.SelectEffectYesNo(tp,c)",
    "Duel.SelectYesNo(tp,aux.Stringid(77,1))",
    "Duel.SelectYesNo(tp,aux.Stringid(id,n))",
  ])
    assert.deepEqual(own(call), [], call);
});

test("a question has its word in whatever way the script asks it", () => {
  for (const lines of [
    `if not ${ASK} then return end\n\t${DESTROY}`,
    `if #g==0 or not ${ASK} then return end\n\t${DESTROY}`,
    `if not (#g>0 and ${ASK}) then return end\n\t${DESTROY}`,
    `if #g==0 or ${ASK} then ${DESTROY} end`,
    `if #g>0 and (b or ${ASK}) then ${DESTROY} end`,
    `if ${ASK} then ${DESTROY} elseif b then return end`,
    `if ${ASK} then ${DESTROY} else Duel.ShuffleHand(tp) end`,
    `if b then return elseif ${ASK} then ${DESTROY} end`,
    `local yes=${ASK}\n\tif yes then ${DESTROY} end`,
    `local yes=#g>0 and ${ASK}\n\tif not yes then return end\n\t${DESTROY}`,
    // What is done after both answers is neither's.
    `if ${ASK} then ${DESTROY} else Duel.ShuffleHand(tp) end\n\tDuel.Draw(tp,1,REASON_EFFECT)`,
    // The script's own function does it.
    `if ${ASK} and b~=1 then s.kill(g) end`,
    // The question ends a loop.
    `repeat ${DESTROY} until #g==0 or not ${ASK}`,
    `local go=true\n\twhile go do\n\t\t${DESTROY}\n\t\tif not ${ASK} then go=false end\n\tend`,
    `for i=1,3 do\n\t\t${DESTROY}\n\t\tif i<3 and not ${ASK} then break end\n\tend`,
  ])
    assert.deepEqual(read(lines), [[1, "destroy"]], lines);
});

test("a no that does something, or an answer that goes elsewhere, leaves no word", () => {
  for (const lines of [
    `if not ${ASK} then ${DESTROY} end`,
    `if ${ASK}==false then ${DESTROY} end`,
    `if ${ASK} then ${DESTROY} else Duel.Draw(tp,1,REASON_EFFECT) end`,
    `if ${ASK} then ${DESTROY} else Duel.Destroy(c,REASON_EFFECT) end`,
    `if not ${ASK} then return false end\n\t${DESTROY}`,
    `if s.can(${ASK}) then ${DESTROY} end`,
    `return ${ASK}`,
    `if ${ASK} then ${DESTROY} end\n\te:SetLabel(1)\n\tif b then return end\n\tDuel.Draw(tp,${ASK} and 2 or 1,REASON_EFFECT)`,
    // What comes after both does another thing for each.
    `local n=1\n\tif ${ASK} then\n\t\t${DESTROY}\n\t\tn=2\n\telse n=3 end\n\tDuel.Draw(tp,n,REASON_EFFECT)`,
  ])
    assert.deepEqual(read(lines), [], lines);
});

test("an else that belongs to an if inside costs nothing", () => {
  assert.equal(
    after(`if b then ${DESTROY} else Duel.Destroy(c,REASON_EFFECT) end`),
    "destroy",
  );
});

test("a yes that does more than one thing, or something that has no word, has none", () => {
  for (const more of [
    "Duel.Draw(tp,1,REASON_EFFECT)",
    hint("SPSUMMON"),
    "Duel.Damage(1-tp,500,REASON_EFFECT)",
    "Duel.GetControl(tc,tp)",
    "c:AddCounter(COUNTER_SPELL,1)",
    "s.more(e,tp)",
    // A lasting effect.
    `local e1=Effect.CreateEffect(c)
		e1:SetType(EFFECT_TYPE_SINGLE)
		tc:RegisterEffect(e1)`,
    "Duel.RegisterEffect(e1,tp)",
    "Card.RegisterEffect(tc,e1)",
    "tc:CancelToGrave()",
    "aux.DelayedOperation(g,PHASE_END,id,e,tp,s.back)",
  ])
    assert.equal(after(`${DESTROY}\n\t\t${more}`), null, more);
  // What is done in the condition, once yes was said, is a part of it.
  assert.equal(after(DESTROY, `${ASK} and Duel.Draw(tp,1,r)>0`), null);
  assert.equal(after(DESTROY, `Duel.Draw(tp,1,r)>0 and ${ASK}`), "destroy");
  assert.equal(after("Duel.BreakEffect()"), null);
});

/** The word for a yes that is followed by these lines, with `g` from these places of the asked one and of the other. */
const from = (ours, theirs, body) =>
  read(`local g=Duel.GetMatchingGroup(s.filter,tp,${ours},${theirs},nil)
	if #g>0 and ${ASK} then
		local sg=g:Select(tp,1,1,nil)
		local tc=sg:GetFirst()
		${body}
	end`)[0]?.[1] ?? null;
/** An effect that is made and put on a card. */
const put = (
  code,
  value = "500",
  card = "tc",
) => `local e1=Effect.CreateEffect(c)
		e1:SetType(EFFECT_TYPE_SINGLE)
		e1:SetCode(${code})
		e1:SetValue(${value})
		${card}:RegisterEffect(e1)`;

test("each word has its condition", () => {
  const FIELD = "LOCATION_ONFIELD";
  const GY = "LOCATION_GRAVE";
  const back = "Duel.SendtoDeck(sg,nil,SEQ_DECKSHUFFLE,REASON_EFFECT)";
  const fusion = (params) =>
    `Fusion.SummonEffOP(${params})(e,tp,eg,ep,ev,re,r,rp)`;
  for (const [word, body, ours = "LOCATION_MZONE", theirs = "0"] of [
    ["normal-summon", "Duel.Summon(tp,tc,true,nil)", "LOCATION_HAND"],
    [null, "Duel.Summon(1-tp,tc,true,nil)", "LOCATION_HAND"],
    ["fusion-summon", fusion("")],
    ["fusion-summon", fusion("{fusfilter=s.filter,matfilter=s.mat}")],
    [null, fusion("{stage2=s.stage}")],
    [null, fusion("params")],
    ["position", "Duel.ChangePosition(tc,POS_FACEDOWN_DEFENSE)"],
    // A Spell or Trap is Set again.
    ["set", "Duel.ChangePosition(tc,POS_FACEDOWN)", "LOCATION_SZONE"],
    ["attach", "Duel.Overlay(c,sg)", GY],
    ["return-to-deck", back, GY],
    ["return-to-deck", back, "0", FIELD],
    [null, back, "LOCATION_HAND"],
    [null, back, "LOCATION_HAND|LOCATION_GRAVE"],
    ["return-to-hand", "Duel.SendtoHand(sg,nil,REASON_EFFECT)"],
    [
      "place",
      "Duel.MoveToField(tc,tp,tp,LOCATION_SZONE,POS_FACEUP,true)",
      "LOCATION_DECK",
    ],
    [
      null,
      "Duel.MoveToField(tc,tp,tp,LOCATION_MZONE,POS_FACEUP,true)",
      "LOCATION_DECK",
    ],
    ["equip", "Duel.Equip(tp,tc,c)", GY],
    ["damage", "Duel.Damage(1-tp,500,REASON_EFFECT)"],
    [null, "Duel.Damage(tp,500,REASON_EFFECT)"],
    ["gain-lp", "Duel.Recover(tp,500,REASON_EFFECT)"],
    [null, "Duel.Recover(1-tp,500,REASON_EFFECT)"],
    ["gain-atk", put("EFFECT_UPDATE_ATTACK")],
    ["gain-atk", "tc:UpdateAttack(500)"],
    ["change-atk", put("EFFECT_UPDATE_ATTACK"), "0", "LOCATION_MZONE"],
    ["change-atk", put("EFFECT_UPDATE_ATTACK", "-500")],
    ["change-atk", put("EFFECT_UPDATE_ATTACK", "tc:GetLevel()*100")],
    ["change-atk", put("EFFECT_SET_ATTACK_FINAL", "0")],
    [
      "change-atk-def",
      `${put("EFFECT_UPDATE_ATTACK")}
		local e2=e1:Clone()
		e2:SetCode(EFFECT_UPDATE_DEFENSE)
		tc:RegisterEffect(e2)`,
    ],
    ["level", put("EFFECT_CHANGE_LEVEL", "4")],
    [null, `${put("EFFECT_CHANGE_LEVEL")}\n\t\ttc:UpdateAttack(500)`],
    ["control", "Duel.GetControl(tc,tp)", "0", "LOCATION_MZONE"],
    [null, "Duel.GetControl(tc,1-tp)"],
    ["tribute", "Duel.Release(sg,REASON_EFFECT)"],
    [null, "Duel.Release(sg,REASON_COST)"],
    ["counter", "c:AddCounter(COUNTER_SPELL,1)"],
    [null, "c:RemoveCounter(tp,COUNTER_SPELL,1,REASON_EFFECT)"],
    ["negate", "tc:NegateEffects(c)", "0", "LOCATION_MZONE"],
    ["negate", put("EFFECT_DISABLE"), "0", "LOCATION_MZONE"],
    [null, "tc:NegateEffects(c)"],
  ]) {
    assert.equal(from(ours, theirs, body), word, `${ours} ${theirs} ${body}`);
    if (word !== null) assert.ok(WHYS.includes(word), word);
  }
});

test("whose card or LP it is, is told by who is asked", () => {
  const other = "Duel.SelectYesNo(1-tp,aux.Stringid(id,1))";
  assert.equal(after("Duel.Damage(tp,500,REASON_EFFECT)", other), "damage");
  assert.equal(after("Duel.Damage(1-tp,500,REASON_EFFECT)", other), null);
  assert.equal(after("Duel.Recover(p,500,REASON_EFFECT)"), null);
});

test("what is put on the card that is Summoned is a detail, and on another it isn't", () => {
  const summon = "Duel.SpecialSummonStep(tc,0,tp,tp,false,false,POS_FACEUP)";
  const on = (card, code) =>
    from("LOCATION_GRAVE", "0", `${summon}\n\t\t${put(code, "1", card)}`);
  assert.equal(on("tc", "EFFECT_DISABLE"), "special-summon");
  assert.equal(on("c", "EFFECT_DISABLE"), null);
  assert.equal(on("tc", "EFFECT_TO_GRAVE_REDIRECT"), null);
});

test("a cost, a limit on the person and a change of the effect in hand leave no word", () => {
  // The first reading doesn't know this shape, so these are the second's.
  const reversed = (more) =>
    read(`if not ${ASK} then return end\n\t${DESTROY}\n\t${more}`);
  assert.equal(reversed("Duel.BreakEffect()").length, 1);
  for (const more of [
    "Duel.PayLPCost(tp,500)",
    "Duel.SendtoGrave(c,REASON_COST)",
    "s.lpcost(e,tp)",
    "Duel.RegisterEffect(e1,tp)",
    "e:SetLabel(1)",
    "e:SetOperation(s.op)",
    "s.unknown(e,tp)",
    "return true",
    `return`,
  ])
    assert.deepEqual(reversed(more), [], more);
});

test("where yes only picks a target, the word is what the script says that it will do", () => {
  const picks = (more) =>
    from("LOCATION_GRAVE", "0", `Duel.SetTargetCard(sg)\n\t\t${more}`);
  const says = (kind) => `Duel.SetOperationInfo(0,${kind},sg,1,0,0)`;
  assert.equal(picks(says("CATEGORY_TOHAND")), "add");
  assert.equal(picks(says("CATEGORY_SPECIAL_SUMMON")), "special-summon");
  for (const more of [
    "",
    says("CATEGORY_DRAW"),
    says("CATEGORY_TOHAND").replace("Set", "SetPossible"),
    `${says("CATEGORY_TOHAND")}\n\t\t${says("CATEGORY_DESTROY")}`,
    `${says("CATEGORY_TOHAND")}\n\t\te:SetCategory(CATEGORY_TOHAND)`,
  ])
    assert.equal(picks(more), null, more);
  assert.deepEqual(
    read(`if ${ASK} then ${says("CATEGORY_DESTROY")}
	else ${says("CATEGORY_REMOVE")} end`),
    [],
  );
});

test("a yes that replaces a destruction says so, and never what it does for it", () => {
  const replaces = (yes, no = "return false") =>
    read(`if ${ASK} then
		${hint("DESREPLACE")}
		local sg=g:Select(tp,1,1,nil)
		${yes}
	else ${no} end`);
  const banish = "Duel.Remove(sg,POS_FACEUP,REASON_EFFECT)";
  assert.deepEqual(replaces(`${banish}\n\t\treturn true`), [
    [1, "replace-destruction"],
  ]);
  assert.deepEqual(replaces(banish), []);
  assert.deepEqual(replaces(`s.unknown(sg)\n\t\treturn true`), []);
});

test("a script that can't be followed keeps the words of its plain questions", () => {
  assert.deepEqual(
    read(`if ${ASK} then ${DESTROY} end
	if not Duel.SelectYesNo(tp,aux.Stringid(id,2)) then goto done end
	${DESTROY}
	::done::`),
    [[1, "destroy"]],
  );
});

test("a card that returns to the hand isn't added, and one from an unknown place isn't told", () => {
  const send = "Duel.SendtoHand(g,nil,REASON_EFFECT)";
  assert.equal(after(`${hint("RTOHAND")}\n\t\t${send}`), null);
  assert.equal(after(send), null);
  const moved = send.replace("(g", "(sg");
  assert.equal(from("LOCATION_REMOVED", "0", moved), "add");
  assert.equal(from("LOCATION_MZONE", "0", moved), "return-to-hand");
  assert.equal(from("LOCATION_GRAVE|LOCATION_MZONE", "0", moved), null);
});

test("cards that another player draws or discards aren't the asked one's", () => {
  assert.equal(after("Duel.Draw(1-tp,1,REASON_EFFECT)"), null);
  assert.equal(
    after("Duel.DiscardHand(1-tp,nil,1,1,REASON_EFFECT|REASON_DISCARD)"),
    null,
  );
  // Nobody is asked to pick this one, so it can be from any hand.
  const discard = "Duel.SendtoGrave(sg,REASON_EFFECT|REASON_DISCARD)";
  assert.equal(after(discard), null);
  assert.equal(after(`${hint("DISCARD")}\n\t\t${discard}`), "discard");
});

test("a yes that also leaves the function has none, since what comes after is then not done", () => {
  assert.equal(after(`${DESTROY}\n\t\treturn`), null);
  assert.equal(after(`${DESTROY}\n\t\treturn true`), null);
  assert.equal(after(`if #g==0 then return end\n\t\t${DESTROY}`), "destroy");
});

test("a place that is asked twice has a word only when both say the same", () => {
  const first = `if ${ASK} then ${DESTROY} end`;
  assert.deepEqual(read(`${first}\n\t${first}`), [[1, "destroy"]]);
  for (const second of [
    `if ${ASK} then Duel.Draw(tp,1,REASON_EFFECT) end`,
    `if not ${ASK} then return end`,
    // It could be the same place.
    "if Duel.SelectYesNo(tp,aux.Stringid(id,n)) then return end",
  ])
    assert.deepEqual(read(`${first}\n\t${second}`), [], second);
  assert.deepEqual(
    read(`${first}
	if Duel.SelectYesNo(tp,aux.Stringid(id,2)) then Duel.SSet(tp,g) end
	--if ${ASK} then Duel.SSet(tp,g) end`),
    [
      [1, "destroy"],
      [2, "set"],
    ],
  );
});

test("a text that isn't a script, or stops in the middle, has no words", () => {
  for (const text of ["", "not a script", `if ${ASK} then ${DESTROY}`])
    assert.equal(yesesOf(CODE, text).size, 0);
});
