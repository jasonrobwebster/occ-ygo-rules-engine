// One game: a duel, what happened in it, and the answers that led to it. Going back in any way is a new duel played
// through fewer of the same answers, and so is going on once a card that wasn't here has been fetched.
import {
  NotTaken,
  answerDuel,
  closeDuel,
  fieldOf,
  openInParts,
} from "../engine/duel.mjs";
import { HINT, LOCATION as L, MESSAGE as M } from "../engine/numbers.mjs";
import { effectOf, isUp, poseOf } from "../events/numbers.mjs";
import { cardsOf } from "../messages/setup.mjs";
import { endsOf } from "../scripts/ends.mjs";
import { yesesOf } from "../scripts/yes.mjs";
import { Missing } from "./book.mjs";
import { isSameZone, placeOf } from "./places.mjs";
import { monsterZoneOf, over, questionOf, zoneToTry } from "./questions.mjs";
import { sumOf } from "./sum.mjs";

/** The most answers one game may have. A loop that answers itself for ever ends here too. */
const MOST_ANSWERS = 5000;
/** The most times one change may stop for a card that isn't here. */
const MOST_FETCHES = 100;

/** Thrown for an answer or a change that isn't offered. The game is as it was. */
export class Refused extends Error {
  name = "Refused";
}

const ROWS = {
  [L.HAND]: "hand",
  [L.MZONE]: "monsters",
  [L.SZONE]: "spells",
};
const has = (messages, type) => messages.some((one) => one.type === type);

/**
 * How a card lies once a move message has put it in a zone, in the board's own words, or null when the move goes anywhere
 * else.
 */
function liesIn(place, { to }) {
  const { controller, location, sequence, position } = to;
  if (location !== L.MZONE && location !== L.SZONE) return null;
  // It goes under the card that is there.
  if (to.overlay_sequence !== undefined) return null;
  if (!isSameZone(placeOf(controller, location, sequence), place)) return null;
  const pose = location === L.MZONE ? poseOf(position) : null;
  return { up: isUp(position), pose };
}

/** For each `reveal` among the events, who was shown it: a seat, "all", or null when that isn't known. */
function shownTo(messages, events) {
  const seats = messages
    .filter(({ cards }) => cards?.length > 0)
    .flatMap(({ type, player }) => {
      if (type === M.CONFIRM_CARDS) return [player];
      return [M.CONFIRM_DECKTOP, M.CONFIRM_EXTRATOP].includes(type)
        ? ["all"]
        : [];
    });
  const reveals = events.filter(({ t }) => t === "reveal");
  return reveals.map((_, index) =>
    reveals.length === seats.length ? seats[index] : null,
  );
}

/** A board on which the tokens in `own` have those numbers as their own ATK and DEF. */
const withOwn = (board, own) =>
  own.size === 0
    ? board
    : {
        ...board,
        cards: board.cards.map((card) =>
          own.has(card.id)
            ? { ...card, token: { ...card.token, ...own.get(card.id) } }
            : card,
        ),
      };

/** A duel from its start, played one answer at a time, with no memory of how it got here. */
function openLine({ setup, book, duel, createReader, passcodeOf, words }) {
  const { facts, factsOf } = book;
  const reader = createReader({ setup, facts, factsOf, codeOf: passcodeOf });
  /** `board` is the one that a kept game has sums of, so the tokens' own numbers in `own` stay beside it. */
  const line = { duel, board: null, own: new Map(), asked: null };
  let field = null;
  let find = null;
  /** The card whose move this is, `{ id, code }`, and whether a chain is resolving. */
  let acting = null;
  let resolving = false;
  /** The effect a question would now be inside, and that of each link of the chain. */
  let of = null;
  let linked = [];
  let hint = null;
  let winner = null;

  /** Takes in what the engine just said, and works out the next question. */
  function absorb(by) {
    for (const message of duel.messages) {
      if (message.type === M.CHAIN_SOLVING) {
        resolving = true;
        of = linked[message.chain_size - 1] ?? null;
      } else if (message.type === M.CHAINING) {
        resolving = false;
        // It comes before the effect's cost and targets are asked for.
        of = effectOf(message.description, passcodeOf);
        linked[message.chain_size - 1] = of;
      } else if (message.type === M.CHAIN_END) {
        resolving = false;
        of = null;
        linked = [];
      } else if (
        message.type === M.HINT &&
        message.hint_type === HINT.SELECTMSG
      )
        hint = Number(message.hint);
      else if (message.type === M.WIN)
        winner = message.player < 2 ? message.player : null;
    }
    const was = line.board;
    field = fieldOf(duel);
    const taken = reader.take(duel.messages, field, by);
    book.check();
    ({ find } = taken);
    line.board = taken.board;
    line.own = taken.own ?? new Map();
    const newest = cardOf(line.board.chain.at(-1)?.id);
    if (resolving) acting = newest;
    // The engine activates some effects with nobody's answer.
    else if (newest !== null && has(duel.messages, M.CHAINING)) acting = newest;
    line.asked = duel.ended ? over(winner) : line.ask(duel.prompt);
    // A script that had an error did only a part of what it says, or nothing.
    const absent = [...(duel.absent ?? []), ...book.unread(), ...duel.failed];
    duel.absent = [];
    duel.failed.clear();
    return {
      by,
      events: [
        ...taken.events,
        ...absent.map((what) => ({ t: "unread", what })),
      ],
      was,
      shown: shownTo(duel.messages, taken.events),
    };
  }

  const cardOf = (id) => {
    const card = line.board.cards.find((one) => one.id === id);
    return card === undefined ? null : { id, code: card.code };
  };

  /** A question on the board as it stands: this duel's, or that of a second one tried from here. */
  line.ask = (prompt) => {
    const asked = questionOf(prompt, {
      find,
      ...{ passcodeOf, facts, factsOf },
      now: ({ controller, location, sequence }) => ({
        level: 0,
        position: 0,
        ...field[controller][ROWS[location]]?.[sequence],
      }),
      hint,
      links: line.board.chain.length,
      acting,
      of,
      ...words,
    });
    book.check();
    return asked;
  };

  /**
   * The card that a move from this board takes, `{ card, code }`. `card` is null for one that is made, and for one that
   * isn't where the move says.
   */
  line.movedBy = ({ card: number, from }) => {
    const found = from.location === 0 ? null : find({ ...from, code: number });
    // The number that the app gave this one: a card can have several.
    return found !== null && facts(found.code)?.data.code === number
      ? { card: found.id, code: found.code }
      : { card: null, code: passcodeOf(number) };
  };

  /** Gives one answer, already checked against the question. */
  line.play = (answer, response, auto) => {
    const { question, offer } = line.asked;
    const [id] = answer.ids ?? [];
    const move = question.moves?.find((one) => one.id === id);
    const accepted = offer && id === "yes";
    if (!resolving) {
      if (move !== undefined) acting = cardOf(move.card);
      else if (accepted) acting = cardOf(question.card);
      else if (question.kind === "open") acting = null;
      // An offer's own effect isn't known until the engine says that it was activated.
      if (move !== undefined || accepted || question.kind === "open")
        of = move?.effect ?? null;
    }
    // A hint is for the question right after it, and a pick made one card at a time says it once.
    if (duel.prompt.type !== M.SELECT_UNSELECT_CARD) hint = null;
    answerDuel(duel, response);
    const linked = accepted && has(duel.messages, M.CHAINING);
    return {
      ...absorb({
        seat: question.seat,
        auto,
        do: move?.do ?? (linked ? "activate-effect" : null),
        card: move?.card ?? (linked ? question.card : null),
      }),
      // A move on an open board, or a chain link of one's own. What is then picked for it begins nothing.
      begins:
        !auto && (question.kind === "open" || move !== undefined || linked),
    };
  };
  line.close = () => closeDuel(duel);
  line.opening = absorb({ seat: 0, auto: true, do: null, card: null });
  return line;
}

/**
 * A game, open at its set-up or as it was kept. Its state is every answer with who gave it, how many of them are played,
 * whether the other seat is asked, and what Pass covers this turn.
 *
 * - `core` is a started engine, and `book` has the set-up's cards, which were fetched first and in order (createBook);
 * - `kept`, when there is one, is a kept game. `differs()` then gives the number of the answer from which it no longer
 *   played the same, or null, and the game is open at the board before that answer;
 * - `begin()` is called before each answer the engine is given, and `log` told of trouble in a script.
 *
 * A change that throws leaves the game as it was, unless the engine itself broke.
 */
export async function openSession({
  core,
  book,
  setup,
  kept = null,
  createReader,
  begin = () => {},
  log = () => {},
}) {
  const seats = setup.seats.map((seat) =>
    cardsOf(seat).map((card) => ({
      ...card,
      code: book.facts(card.code).data.code,
    })),
  );
  const passcodeOf = book.codeOf;

  /** A rebuild says the same things again, so only what is new is logged. */
  const told = new Set();
  const sayOnce = (words) => {
    if (told.has(words)) return;
    told.add(words);
    log(words);
  };
  /** What `read` gives for a card's script, by the card's number. Each script is read once, and `none` is for no answer. */
  const readingOf = (read, none, what) => {
    const readings = new Map();
    return (code) => {
      if (!readings.has(code)) {
        const found = book.scriptOf(code);
        // It may come later, and a question doesn't wait for it.
        if (found === null) return none;
        try {
          readings.set(code, read(found.code, found.script));
        } catch {
          // The error is dropped, since it could quote the script.
          readings.set(code, none);
          sayOnce(`${what} can't be read in card ${code}'s script`);
        }
      }
      return readings.get(code);
    };
  };
  const yesesIn = readingOf(yesesOf, new Map(), "What a yes does");
  const endsIn = readingOf(endsOf, new Set(), "Where a choice puts a card");
  const words = {
    yesOf: ({ code, text }) => yesesIn(code).get(text) ?? null,
    isTopOrBottom: (first, second) =>
      first.code === second.code &&
      endsIn(first.code).has(`${first.text},${second.text}`),
  };
  /**
   * One unplayed duel is kept ready, or on its way there, since opening one is most of what going back or looking ahead
   * takes: `{ parts, duel, absent }`, `duel` being null until it is open.
   */
  let spare = null;
  const anotherSpare = () => ({
    parts: openInParts(core, { seed: setup.seed, seats, book, log: sayOnce }),
    duel: null,
    absent: [],
  });
  /** Opens one more part of a duel, and keeps what it asked for in vain apart from any other duel's. */
  function openOn(opening) {
    book.unread();
    const { done, value } = opening.parts.next();
    opening.absent.push(...book.unread());
    if (!done) return;
    opening.duel = value;
    value.absent = opening.absent;
  }
  const newDuel = () => {
    const opening = spare ?? anotherSpare();
    spare = null;
    if (opening.duel === null) begin();
    while (opening.duel === null) openOn(opening);
    return opening.duel;
  };
  function dropSpare() {
    if (spare?.duel) closeDuel(spare.duel);
    else spare?.parts.return();
    spare = null;
  }
  /** The same in parts. The spare may have been taken since the last one, and is then begun anew. */
  function* readySpare() {
    for (;;) {
      spare ??= anotherSpare();
      if (spare.duel !== null) return;
      try {
        openOn(spare);
        book.check();
      } catch (error) {
        dropSpare();
        throw error;
      }
      yield;
    }
  }

  let line = null;
  /** `{ given: { ids } or { code }, response, auto, begins, sum }`, those undone included. */
  let answers = [];
  /** How many of them are played. */
  let at = 0;
  /** What happened, by answer, for the answers played. The first is the opening. */
  let groups = [];
  let responds = kept?.responds ?? true;
  /** The cards Pass covers, and the turn it lasts for. */
  let passing = null;
  let differs = null;

  const stepsIn = (list) => list.filter(({ begins }) => begins).length;
  const groupOf = (done) => ({
    answer: groups.length,
    step: (groups.at(-1)?.step ?? 0) + (done.begins ? 1 : 0),
    begins: done.begins ?? false,
    ...done,
  });

  function reopen() {
    line?.close();
    line = null;
    const duel = newDuel();
    try {
      line = openLine({ setup, book, duel, createReader, passcodeOf, words });
    } catch (error) {
      closeDuel(duel);
      throw error;
    }
    at = 0;
    groups = [];
    groups.push(groupOf(line.opening));
  }

  /** Whether the program answers a question by itself, and with what. */
  function own({ question, alone, decline } = line.asked) {
    if (alone !== null) return alone;
    if (decline === null) return null;
    // On its own turn the person plays the other seat, so there it is asked like anyone.
    if (question.seat === 1 && line.board.seat !== 1 && !responds)
      return decline;
    // Pass is for responses. A trigger is asked for each time.
    if (
      question.kind === "respond" &&
      !question.trigger &&
      passing?.turn === line.board.turn &&
      question.moves.every(({ card }) => passing.cards.includes(card))
    )
      return decline;
    return null;
  }

  function give(given, auto) {
    if (at >= MOST_ANSWERS) throw new Refused("too many answers");
    const response = line.asked.read(given);
    // A card that is named may not be here yet.
    book.check();
    if (response === null) throw new Refused("not offered");
    const named = line.asked.question.kind === "name";
    begin();
    let done;
    try {
      done = line.play(given, response, auto);
    } catch (error) {
      // The engine has the last word on which card may be named.
      if (named && error instanceof NotTaken) throw new Refused("not allowed");
      throw error;
    }
    // A kept game needs the file of a card that was only named, too.
    if (named) book.use(given.code);
    groups.push(groupOf(done));
    answers = [
      ...answers.slice(0, at),
      { given, response, auto, begins: done.begins, sum: sumOf(line.board) },
    ];
    at += 1;
  }

  function settle() {
    for (let ids = own(); ids !== null; ids = own()) give({ ids }, true);
  }

  /** Plays the first `to` answers again, from the start unless they only add to what is played. */
  function playTo(to) {
    if (to < at || line === null) reopen();
    for (; at < to; at += 1) {
      const { given, response, auto } = answers[at];
      begin();
      groups.push(groupOf(line.play(given, response, auto)));
    }
  }
  const beginsBefore = (index) =>
    answers.slice(0, index).findLastIndex(({ begins }) => begins);
  function beginsAfter(index) {
    const next = answers.findIndex((one, i) => i > index && one.begins);
    return next < 0 ? answers.length : next;
  }
  const lastByPerson = () =>
    answers.slice(0, at).findLastIndex(({ auto }) => !auto);
  const canBack = () =>
    ["respond", "cards", "zones", "options", "amounts", "name"].includes(
      line.asked.question.kind,
    ) && lastByPerson() >= 0;

  const CHANGES = {
    answer({ ids, code }) {
      give(ids === undefined ? { code } : { ids }, false);
      settle();
    },
    back({ to = lastByPerson() }) {
      if (!canBack() || to >= at) throw new Refused("nothing to take back");
      const wasOwn = answers[to].auto;
      playTo(to);
      answers = answers.slice(0, to);
      passing = null;
      // What the program answers by itself is never left to ask.
      if (wasOwn) settle();
    },
    undo() {
      const to = beginsBefore(at);
      if (to < 0) throw new Refused("nothing to undo");
      playTo(to);
      passing = null;
      // With the other seat's answers turned off since, its questions aren't stopped at.
      while (own() !== null && beginsBefore(at) >= 0) playTo(beginsBefore(at));
    },
    redo() {
      if (at === answers.length) throw new Refused("nothing to redo");
      passing = null;
      do playTo(beginsAfter(at));
      while (at < answers.length && own() !== null);
    },
    go({ step }) {
      const starts = answers.flatMap(({ begins }, index) =>
        begins ? [index] : [],
      );
      if (step > starts.length) throw new Refused("no such step");
      passing = null;
      playTo(starts[step] ?? answers.length);
    },
    respond({ on }) {
      responds = on;
      if (at === answers.length) settle();
    },
    pass({ on }) {
      if (!on) {
        passing = null;
        return;
      }
      const { question, decline } = line.asked;
      if (question.kind !== "respond" || question.trigger || decline === null)
        throw new Refused("nothing to pass on");
      const { turn } = line.board;
      const covered = passing?.turn === turn ? passing.cards : [];
      const offered = question.moves.map(({ card }) => card);
      passing = { turn, cards: [...new Set([...covered, ...offered])] };
      give({ ids: decline }, false);
      settle();
    },
  };

  /** Does a piece of work again from its start each time a card it lacked has been fetched. */
  async function supplied(work) {
    for (let round = 0; ; round += 1)
      try {
        return work();
      } catch (error) {
        if (!(error instanceof Missing) || round === MOST_FETCHES) throw error;
        await book.fetch(error.codes, error.numbers);
      }
  }

  /**
   * Work beside the game, that a change may come in the middle of. `part()` does a little of it and gives `{ done,
   * value }`. `close()` leaves it where it is, which has to be done once the game has changed.
   */
  function inParts(work) {
    let going = work();
    let rounds = 0;
    return {
      async part() {
        try {
          return going.next();
        } catch (error) {
          if (!(error instanceof Missing) || rounds === MOST_FETCHES)
            throw error;
          rounds += 1;
          await book.fetch(error.codes, error.numbers);
          going = work();
          return { done: false };
        } finally {
          // What it asked for in vain is nothing that happened in the game.
          book.unread();
        }
      },
      close: () => void going.return(),
    };
  }

  /** A kept game's answers, each tested as a live one is, and each board held against its sum. */
  function playKept() {
    for (const [index, { ids, code, auto, sum }] of kept.answers.entries()) {
      try {
        give(ids === undefined ? { code } : { ids }, auto);
      } catch (error) {
        if (!(error instanceof Refused || error instanceof NotTaken))
          throw error;
        differs = index + 1;
      }
      if (differs === null && answers[index].sum !== sum) differs = index + 1;
      if (differs === null) continue;
      answers = answers.slice(0, index);
      // An answer the engine wouldn't take has left the duel unusable.
      at = Infinity;
      return playTo(index);
    }
    playTo(Math.min(kept.at, answers.length));
  }

  /**
   * Gives one answer on a second duel that is brought to the game as it is, and then what `after(trial)` finds there. In
   * parts, and only for the game as it is.
   */
  const trying = (response, after) =>
    inParts(function* () {
      if (response === null) throw new Refused("not offered");
      yield* readySpare();
      const trial = newDuel();
      try {
        for (const one of answers.slice(0, at)) {
          answerDuel(trial, one.response);
          yield;
        }
        answerDuel(trial, response);
        return yield* after(trial);
      } finally {
        closeDuel(trial);
      }
    });

  /**
   * What comes to a zone once a trial was given it: `{ positions, card, code, place, lies }`.
   * - `positions` are those to choose from, none when nobody chooses, and null when something else is asked first;
   * - `code` is the number of the card that then takes one, or that moves there with nothing asked. `card` is its handle
   *   on the board now, or null for one that isn't on it. Both are null when another card moves first;
   * - `lies` is how the card that moves there lies, `{ up, pose }`, or null, and `place` is the zone.
   */
  function* afterZone(trial, place) {
    const nobody = { card: null, code: null, place, lies: null };
    for (;;) {
      yield;
      const first = trial.messages.find(({ type }) => type === M.MOVE);
      const lies = first === undefined ? null : liesIn(place, first);
      if (lies !== null)
        return { positions: [], ...line.movedBy(first), place, lies };
      const none = { ...nobody, positions: [] };
      if (first !== undefined || trial.ended) return none;
      const asked = line.ask(trial.prompt);
      const { as, kind, seat, code, choices } = asked.question;
      if (kind === "open") return none;
      const { alone } = asked;
      // One who is asked for the zone may see that question, and not another seat's.
      if (
        as === "position" &&
        alone === null &&
        seat === line.asked.question.seat
      )
        return {
          ...{ ...nobody, code },
          positions: choices.map(({ value }) => value),
        };
      const ids = as === "position" ? alone : own(asked);
      if (ids === null) return { ...nobody, positions: null };
      answerDuel(trial, asked.read({ ids }));
    }
  }

  let base = -1;
  await supplied(() => {
    answers = [];
    differs = null;
    passing = null;
    reopen();
    if (kept === null) return settle();
    playKept();
    if (differs === null) passing = kept.passing;
  });

  return {
    differs: () => differs,
    /**
     * The game as it is now. `groups` are those after `base`, which is the last one that the board before the last change
     * had too. Beside the message's own keys, a group has `was`, the board before it, and `shown`, who saw each reveal.
     */
    view: () => ({
      question: line.asked.question,
      board: withOwn(line.board, line.own),
      base,
      groups: groups.slice(base + 1),
      step: groups.at(-1).step,
      steps: stepsIn(answers),
      can: {
        back: canBack(),
        undo: beginsBefore(at) >= 0,
        redo: at < answers.length,
      },
      passing: passing?.turn === line.board.turn,
    }),
    /** Makes one change, `{ t }` being its name. */
    async do(change) {
      const saved = { answers, at, responds, passing };
      const restore = () => {
        ({ answers, responds, passing } = saved);
        at = Infinity;
        playTo(saved.at);
      };
      let moved = false;
      try {
        await supplied(() => {
          if (moved) restore();
          moved = true;
          CHANGES[change.t](change);
        });
      } catch (error) {
        // An engine that broke is of no more use. After anything else the game is put back.
        if (error instanceof Refused || error.name === "FileGone")
          await supplied(restore);
        throw error;
      }
      base = Math.min(saved.at, at);
    },
    /** Opens the spare duel, so that the next way back or look ahead needn't wait for it. In parts. */
    prepare: () => inParts(readySpare),
    /**
     * What would follow a move, tried on a second duel: `{ choices, positions, lies }`. The choices are the next
     * question's, and none when a card has moved by then, as after a cost: that question is asked on a board that isn't
     * this one. When it asks for a monster's zone, the positions are those to choose from after it, and `lies` is how the
     * move's own card then lies when there are none. Each is null when it isn't known, and `lies` when another card comes.
     */
    look(id) {
      const { kind, moves } = line.asked.question;
      const raised = moves?.find((move) => move.id === id)?.card;
      return trying(
        kind === "open" ? line.asked.read({ ids: [id] }) : null,
        function* (trial) {
          for (;;) {
            yield;
            const unknown = { positions: null, lies: null };
            if (trial.ended || has(trial.messages, M.MOVE))
              return { ...unknown, choices: [] };
            const asked = line.ask(trial.prompt);
            const { question, read } = asked;
            const ids = question.kind === "respond" ? own(asked) : null;
            if (ids !== null) {
              answerDuel(trial, read({ ids }));
              continue;
            }
            const choices = question.choices ?? question.moves ?? [];
            const zone = monsterZoneOf(question);
            if (zone === null) return { ...unknown, choices };
            answerDuel(trial, read({ ids: [zone.id] }));
            const found = yield* afterZone(trial, zone.place);
            const lies = found.card === raised ? found.lies : null;
            return { choices, positions: found.positions, lies };
          }
        },
      );
    },
    /** What afterZone finds for the zone question that is asked now. Every zone gives the same, so one is tried. */
    lookPastZone() {
      const zone = zoneToTry(line.asked.question);
      return trying(
        zone === null ? null : line.asked.read({ ids: [zone.id] }),
        (trial) => afterZone(trial, zone.place),
      );
    },
    /**
     * The effect that a yes to the single trigger now offered would activate, or null when the engine doesn't say. Its
     * question names the card alone, and the effect is told only once it is activated.
     */
    lookAtYes: () =>
      trying(
        line.asked.question.trigger === true && line.asked.offer
          ? line.asked.read({ ids: ["yes"] })
          : null,
        function* (trial) {
          yield;
          const first = trial.messages.find(({ type }) => type === M.CHAINING);
          return effectOf(first?.description, passcodeOf);
        },
      ),
    /** What brings this game back, but for the program's own version. */
    kept: () => ({
      setup,
      files: book.used(),
      answers: answers.map(({ given, auto, sum }) => ({ ...given, auto, sum })),
      at,
      responds,
      passing,
    }),
    close() {
      line?.close();
      line = null;
      dropSpare();
    },
  };
}
