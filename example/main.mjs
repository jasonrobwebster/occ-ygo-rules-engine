// A bare page that plays the test decks through the messages alone: a button for each choice, and the board and the
// events as text.
import { createClient } from "./client.mjs";
import { dealt } from "./deal.mjs";

const find = (id) => document.getElementById(id);
const json = async (address) =>
  (await fetch(address, { cache: "no-cache" })).json();

const { pairs, names } = await json("/decks.json");
const { worker, release } = await json("/dist/out/release.json");
const client = createClient(`/dist/out/${worker}`, { heard });
const form = find("start");
const picked = new Set();

for (const { id } of pairs) form.pair.add(new Option(id));
form.addEventListener("submit", (event) => {
  event.preventDefault();
  const { decks } = pairs[form.pair.selectedIndex];
  const setup = dealt(decks, form.seed.value);
  void client.ask({ t: "open", game: `game ${Date.now()}`, setup });
});
form.addEventListener("click", ({ target }) => {
  if (target.dataset.act && client.state) void client.act(target.dataset.act);
});
form.on.addEventListener("change", () => {
  if (client.state) void client.act("respond", { on: form.on.checked });
});

await client.hello(release);
form.inert = false;

function heard(message) {
  if (message.t === "error") find("error").textContent = message.words;
  if (message.t !== "state") return;
  find("error").textContent = "";
  picked.clear();
  draw(message);
}

const cardOn = (board, id) => board.cards.find((card) => card.id === id);
const named = (board, id, code = cardOn(board, id)?.code) =>
  names[code] ?? cardOn(board, id)?.token?.name ?? "";
const zoneOf = ({ zone, seat, slot }) => `${zone} ${seat}:${slot + 1}`;

/** The words of one choice, from whatever it has. */
function wordsOf(board, choice) {
  const isEffect = choice.value?.text !== undefined;
  const effect = choice.effect ?? (isEffect ? choice.value : null);
  const value = effect === choice.value ? undefined : choice.value;
  return [
    choice.do ?? (value === undefined ? "" : String(value)),
    choice.card || choice.code ? named(board, choice.card, choice.code) : "",
    choice.place ? zoneOf(choice.place) : "",
    effect ? `effect ${effect.text}` : "",
  ]
    .filter(Boolean)
    .join(" · ");
}

function draw({ question, board }) {
  const { kind, seat, card } = question;
  find("asked").textContent = [`Seat ${seat}`, kind, named(board, card)]
    .filter(Boolean)
    .join(" · ");
  const answer = (more) => void client.act("answer", more);
  const button = (words, press) => {
    const one = document.createElement("button");
    one.textContent = words;
    one.addEventListener("click", () => press(one));
    return one;
  };
  const once = ["open", "respond"].includes(kind) || question.count === 1;
  const list = [
    ...(question.moves ?? question.choices ?? []),
    ...(question.phases ?? []),
  ].map((choice) =>
    button(wordsOf(board, choice) || choice.id, (one) => {
      if (once) return answer({ ids: [choice.id] });
      if (!picked.delete(choice.id)) picked.add(choice.id);
      one.ariaPressed = String(picked.has(choice.id));
    }),
  );
  if (question.pass) list.push(button("Pass", () => answer({ ids: ["pass"] })));
  if (["cards", "zones", "options", "amounts"].includes(kind) && !once)
    list.push(button("Done", () => answer({ ids: [...picked] })));
  if (kind === "name") {
    const code = document.createElement("input");
    code.ariaLabel = "Passcode";
    list.push(
      code,
      button("Name", () => answer({ code: Number(code.value) })),
    );
  }
  find("choices").replaceChildren(...list);

  find("board").textContent = [
    `Turn ${board.turn}, seat ${board.seat}, ${board.phase}, ${board.lp.join(" : ")}`,
    ...board.cards
      .filter(({ place }) => !["deck", "extra"].includes(place.zone))
      .map(
        (one) =>
          `${zoneOf(one.place)}  ${named(board, one.id)}${one.atk === null ? "" : `  ${one.atk}/${one.def ?? "-"}`}`,
      )
      .sort(),
  ].join("\n");
  find("events").textContent = client.groups
    .flatMap(({ answer: at, events }) =>
      events.map(({ t, id, ...rest }) =>
        [at, t, id ? named(board, id) : "", JSON.stringify(rest)].join("  "),
      ),
    )
    .slice(-60)
    .join("\n");
}
