// Which choices are between the top and the bottom of a Deck, read from made-up scripts that have the shapes the pinned
// ones have.
import assert from "node:assert/strict";
import { test } from "node:test";
import { endsOf } from "./ends.mjs";

const CODE = 1234;
/** The pairs of a script whose one function has these lines, each as `first,second`. */
const read = (lines) => [
  ...endsOf(
    CODE,
    `--A name
local s,id=GetID()
function s.op(e,tp,eg,ep,ev,re,r,rp)
	local c=e:GetHandler()
	${lines}
end
function s.place(sg,seq)
	Duel.SendtoDeck(sg,nil,seq,REASON_EFFECT)
end
function s.kill(sg)
	Duel.Destroy(sg,REASON_EFFECT)
end`,
  ),
];
const words = (...places) =>
  places.map((place) => `aux.Stringid(id,${place})`).join();
const ASK = `Duel.SelectOption(tp,${words(1, 2)})`;
const TOP = "Duel.SendtoDeck(g,nil,SEQ_DECKTOP,REASON_EFFECT)";
const BOTTOM = "Duel.SendtoDeck(g,nil,SEQ_DECKBOTTOM,REASON_EFFECT)";
const HAND =
  "local g=Duel.SelectMatchingCard(tp,nil,tp,LOCATION_HAND,0,1,1,nil)";
const DECKTOP = `local g=Duel.GetDecktopGroup(1-tp,1)
	Duel.ConfirmCards(tp,g)`;
const MOVE = "Duel.MoveSequence(g:GetFirst(),1)";

test("a choice is between the two ends when the script surely has the top first and the bottom second", () => {
  for (const lines of [
    `${HAND} if ${ASK}==0 then ${TOP} else ${BOTTOM} end Duel.ShuffleHand(tp)`,
    `${HAND} if ${ASK}==1 then ${BOTTOM} return end ${TOP}`,
    `${HAND} if c:IsType(TYPE_FUSION) or ${ASK}==0 then ${TOP} else ${BOTTOM} end`,
    // The answer is given on as the place, and what comes after doesn't depend on it.
    `${HAND} local op=${ASK} Duel.SendtoDeck(g,nil,op,REASON_EFFECT) Duel.Draw(tp,1,REASON_EFFECT)`,
    `${HAND} local op=0
	if #g>0 then op=${ASK} end
	if Duel.SendtoDeck(g,nil,op,REASON_EFFECT)>0 then Duel.Draw(tp,1,REASON_EFFECT) end`,
    `${HAND} local op=#g>0 and ${ASK} or 0
	Duel.SendtoDeck(g,nil,op==0 and SEQ_DECKTOP or SEQ_DECKBOTTOM,REASON_EFFECT)`,
    `local op=${ASK} Duel.SendtoDeck(e:GetHandler(),nil,op,REASON_EFFECT)`,
    `${HAND} if ${ASK}==0 then s.place(g,0) else s.place(g,1) end`,
    `local g=Duel.GetMatchingGroup(nil,tp,LOCATION_DECK,0,nil):GetFirst()
	if ${ASK}==0 then Duel.MoveToDeckTop(g) else Duel.MoveToDeckBottom(g) end`,
    // Only the second moves the card, which is on top.
    `${DECKTOP} local op=${ASK} if op==1 then ${MOVE} end`,
    `${DECKTOP} local tc=g:GetFirst() local op=${ASK} if op==1 then Duel.MoveSequence(tc,op) end`,
    `${DECKTOP} if ${ASK}==0 then return end Duel.MoveToDeckBottom(g)`,
    `${DECKTOP} if c:IsFaceup() then Duel.SendtoGrave(g,REASON_EFFECT) else
	if ${ASK}==1 then ${MOVE} end end`,
  ])
    assert.deepEqual(read(lines), ["1,2"], lines);
});

test("any doubt leaves a choice without it", () => {
  for (const lines of [
    // The other order, and the same place twice.
    `${HAND} if ${ASK}==0 then ${BOTTOM} else ${TOP} end`,
    `${HAND} if ${ASK}==0 then ${TOP} else ${TOP} end`,
    `${HAND} Duel.SendtoDeck(g,nil,1-${ASK},REASON_EFFECT)`,
    // Three words, and words that aren't the card's.
    `${HAND} if Duel.SelectOption(tp,${words(1, 2, 3)})==0 then ${TOP} else ${BOTTOM} end`,
    `${HAND} if Duel.SelectOption(tp,70,71)==0 then ${TOP} else ${BOTTOM} end`,
    // A place that isn't known.
    `${HAND} if ${ASK}==0 then ${TOP} else Duel.SendtoDeck(g,nil,SEQ_DECKSHUFFLE,REASON_EFFECT) end`,
    `${HAND} if ${ASK}==0 then ${TOP} else Duel.SendtoDeck(g,nil,e:GetLabel(),REASON_EFFECT) end`,
    // A call that does more, for one answer, or that isn't known.
    `${HAND} if ${ASK}==0 then ${TOP} else ${BOTTOM} Duel.Draw(tp,1,REASON_EFFECT) end`,
    `${HAND} if ${ASK}==0 then ${TOP} s.kill(c) else ${BOTTOM} end`,
    `${HAND} if ${ASK}==0 then ${TOP} s.unknown(c) else ${BOTTOM} end`,
    `${HAND} local op=${ASK} Duel.SendtoDeck(g,nil,op,REASON_EFFECT) Duel.Draw(tp,op,REASON_EFFECT)`,
    // The Deck is shuffled, or another card is placed, after it.
    `${HAND} if ${ASK}==0 then ${TOP} else ${BOTTOM} end Duel.ShuffleDeck(tp)`,
    `${HAND} if ${ASK}==0 then ${TOP} else ${BOTTOM} end Duel.SendtoDeck(c,nil,0,REASON_EFFECT)`,
    // Not surely the same card.
    `${HAND} if ${ASK}==0 then ${TOP} else Duel.SendtoDeck(c,nil,1,REASON_EFFECT) end`,
    `${HAND} if ${ASK}==0 then ${TOP} else g=c ${BOTTOM} end`,
    `${HAND} if ${ASK}==0 then ${TOP} else Duel.SendtoDeck(g:GetNext(),nil,1,REASON_EFFECT) end`,
    // A row on the field has places with the same numbers.
    `local op=${ASK} Duel.MoveSequence(c,op)`,
    // Not surely on top: from the bottom, several, shuffled since, or moved on its own.
    `local g=Duel.GetFieldGroup(tp,LOCATION_DECK,0):GetMinGroup(Card.GetSequence)
	if ${ASK}==1 then ${MOVE} end`,
    `local g=Duel.GetFieldGroup(tp,LOCATION_DECK,0):GetMinGroup(Card.GetSequence)
	if ${ASK}==0 then Duel.MoveSequence(g:GetFirst(),0) end`,
    `local g=Duel.GetDecktopGroup(tp,3) if ${ASK}==1 then ${MOVE} end`,
    `${DECKTOP} Duel.ShuffleDeck(1-tp) if ${ASK}==1 then ${MOVE} end`,
    `${DECKTOP} s.place(c,0) if ${ASK}==1 then ${MOVE} end`,
    `${DECKTOP} local op=${ASK} Duel.ShuffleDeck(1-tp) if op==1 then ${MOVE} end`,
    `${DECKTOP} repeat local op=${ASK} if op==1 then ${MOVE} end until op==0`,
    // The same words are asked again where it isn't sure.
    `${DECKTOP} if ${ASK}==1 then ${MOVE} end if ${ASK}==1 then s.kill(c) end`,
    `${DECKTOP} if ${ASK}==1 then ${MOVE} end
	Duel.SelectEffect(tp,{true,aux.Stringid(id,1)},{true,aux.Stringid(id,2)})`,
    `${DECKTOP} if ${ASK}==1 then ${MOVE} end Duel.SelectOption(tp,table.unpack(c.ops))`,
  ])
    assert.deepEqual(read(lines), [], lines);
});

test("two questions of a script with their own words are each told, and a text that isn't a script tells nothing", () => {
  const other = `Duel.SelectOption(tp,${words(4, 3)})`;
  assert.deepEqual(
    read(`${HAND} local op=e:GetLabel()
	if op==1 then op=${ASK} ${"Duel.SendtoDeck(g,nil,op,REASON_EFFECT)"}
	else op=${other} ${"Duel.SendtoDeck(g,nil,op,REASON_EFFECT)"} end`),
    ["1,2", "4,3"],
  );
  assert.deepEqual([...endsOf(CODE, `function s.op( ${ASK}`)], []);
});
