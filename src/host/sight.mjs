// What the listener may see. The game itself knows every card. When the set-up doesn't let the listener see both seats,
// this takes the numbers and handles of hidden cards out of everything that is sent.
import { cardsOf } from "../messages/setup.mjs";

const ALWAYS = ["gy", "under"];
const OWN = ["hand", "extra", "mz", "emz", "st", "fz", "banished"];

/** The board after an event, as far as sight goes: where a card is, whose, and which way up. */
function follow(cards, event) {
  if (event.t === "move")
    cards.set(event.id, { place: event.to, up: event.up });
  else if (event.t === "draw")
    for (const id of event.ids)
      cards.set(id, { place: { zone: "hand", seat: event.seat }, up: false });
  else if (event.t === "turn-over")
    cards.set(event.id, { ...cards.get(event.id), up: event.up });
  else if (event.t === "swap") {
    const [one, two] = event.ids.map((id) => cards.get(id));
    if (one === undefined || two === undefined) return;
    cards.set(event.ids[0], { ...one, place: two.place });
    cards.set(event.ids[1], { ...two, place: one.place });
  }
}

const inOrder = ({ place: a }, { place: b }) =>
  a.zone.localeCompare(b.zone) ||
  a.seat - b.seat ||
  a.slot - b.slot ||
  a.order - b.order ||
  `${a.host}`.localeCompare(`${b.host}`);

export function createSight(setup) {
  const { sees } = setup;
  if (sees.includes(0) && sees.includes(1))
    return {
      all: true,
      board: (board) => board,
      groups: (groups) => groups.map(({ was: _, shown: _s, ...rest }) => rest),
      question: (question) => question,
      choices: (choices) => choices,
      effect: (effect) => effect,
      code: ({ code }) => code,
    };

  let count = 0;
  /** A handle that has never been used before, and never is again. The app's own never begin with a tilde. */
  const newHandle = () => `~hidden-${(count += 1)}`;

  const start = () =>
    new Map(
      setup.seats.flatMap((theirs, seat) =>
        cardsOf(theirs).map(({ id, zone, up }) => [
          id,
          { place: { zone, seat }, up },
        ]),
      ),
    );
  const canSee = (card) =>
    card !== undefined &&
    card.place !== null &&
    (ALWAYS.includes(card.place.zone) ||
      (card.up && card.place.zone !== "deck") ||
      (OWN.includes(card.place.zone) && sees.includes(card.place.seat)));

  /** Names for one stretch of the game. Hidden cards get new ones at each shuffle, and at each board. */
  function names(cards) {
    let hidden = new Map();
    /** Cards that aren't in sight where they lie, but were shown or have been activated. */
    const open = new Set();
    const known = (id) => open.has(id) || canSee(cards.get(id));
    const name = (id) => {
      if (id === null || known(id)) return id;
      if (!hidden.has(id)) hidden.set(id, newHandle());
      return hidden.get(id);
    };
    return {
      cards,
      open,
      known,
      name,
      shuffled() {
        hidden = new Map();
        open.clear();
      },
    };
  }
  let now = names(start());

  const placed = (place, name) =>
    place === null ? null : { ...place, host: name(place.host) };

  function eventFor(event, shown, own) {
    if (event.t === "unread" || event.t === "corrected")
      // Its words and true values could be a hidden card's.
      return {
        ...event,
        what: event.what.replace(/\d+/g, "?"),
        ...(event.t === "corrected" && { card: null, seat: null }),
      };
    const seenBefore = event.id !== undefined && own.known(event.id);
    follow(own.cards, event);
    if (event.t === "shuffle") own.shuffled();
    if (event.t === "activate") own.open.add(event.id);
    if (event.t === "reveal" && (shown === "all" || sees.includes(shown)))
      for (const id of event.ids) own.open.add(id);
    const out = { ...event };
    if (out.id !== undefined && !seenBefore) out.id = own.name(event.id);
    for (const key of ["ids", "materials"])
      if (out[key] !== undefined) out[key] = event[key].map(own.name);
    if (event.t === "equip" || event.t === "attack")
      out.to = own.name(event.to);
    if (event.t === "move") {
      out.from = placed(event.from, own.name);
      out.to = placed(event.to, own.name);
    }
    if (event.t === "activate") out.place = placed(event.place, own.name);
    return out;
  }

  function groupFor({ was, shown, ...group }) {
    now = names(
      was === null
        ? start()
        : new Map(was.cards.map(({ id, place, up }) => [id, { place, up }])),
    );
    for (const { id } of was?.chain ?? []) now.open.add(id);
    const reveals = [...shown];
    const events = group.events.map((event) =>
      eventFor(event, event.t === "reveal" ? reveals.shift() : null, now),
    );
    return {
      ...group,
      by: { ...group.by, card: now.name(group.by.card) },
      events,
    };
  }

  const cardIds = (choice) => {
    const { card } = choice;
    if (card === undefined) return choice;
    if (choice.code === undefined) return { ...choice, card: now.name(card) };
    // What a seat picks from its own Deck it is shown, though its handle still says nothing.
    const mine = choice.place !== null && sees.includes(choice.place.seat);
    return {
      ...choice,
      card: now.name(card),
      code: mine || (card !== null && now.known(card)) ? choice.code : null,
      place: placed(choice.place, now.name),
    };
  };

  /** An effect of this card. It names the card, so it is told only of one in sight. */
  const effectFor = (effect, id) =>
    id !== null && now.known(id) ? effect : null;

  return {
    all: false,
    /** `groups` first, since what they showed is still in sight on the board after them. */
    groups(groups) {
      now = names(new Map());
      return groups.map(groupFor);
    },
    board(board) {
      const { open } = now;
      now = names(
        new Map(board.cards.map(({ id, place, up }) => [id, { place, up }])),
      );
      for (const id of open) now.open.add(id);
      for (const { id } of board.chain) now.open.add(id);
      const { name, known } = now;
      return {
        ...board,
        cards: board.cards
          .map((card) => ({
            ...card,
            id: name(card.id),
            code: known(card.id) ? card.code : null,
            token: known(card.id) ? card.token : null,
            place: placed(card.place, name),
            equip: name(card.equip),
          }))
          // The order cards were made in would tell one hidden card from another.
          .sort(inOrder),
        chain: board.chain.map((link) => ({ ...link, id: name(link.id) })),
      };
    },
    question(question) {
      if (question.kind === "over") return question;
      if (!sees.includes(question.seat))
        return { kind: "waiting", seat: question.seat, card: null, why: null };
      const out = { ...question, card: now.name(question.card) };
      if (question.moves !== undefined) out.moves = question.moves.map(cardIds);
      if (question.choices !== undefined)
        out.choices = question.choices.map(cardIds);
      if (question.of !== undefined)
        out.of = effectFor(question.of, question.card);
      return out;
    },
    /** What a card in the last question would activate, or null when that isn't to be told. */
    effect: effectFor,
    /** Of a question looked ahead at, on the board last sent. */
    choices: (choices) => choices.map(cardIds),
    /**
     * The number of a card that comes to a zone, or null when it can be seen neither where it is, on the board last sent,
     * nor where it goes. With no `lies` its position is asked for, and that question names it to the one who chooses.
     */
    code: ({ card, code, place, lies }) =>
      lies === null ||
      (card !== null && now.known(card)) ||
      canSee({ place, up: lies.up })
        ? code
        : null,
  };
}
