// The check that every message goes through, on its way in and on its way out. Nothing here is a browser's or Node's.
import { ASKS, REPLIES, VERSION } from "./list.mjs";
import { byKey } from "./shapes.mjs";

export { CAPS, KEPT_VERSION, MADE, VERSION } from "./list.mjs";
export { cardsOf } from "./setup.mjs";

const inWords = (found) =>
  found === null
    ? null
    : `${found.at === "" ? "The message" : found.at.slice(1)} ${found.what}`;
const asks = byKey("t", ASKS);
const replies = byKey("t", REPLIES);

/** What is wrong with a message from the app, in words that repeat nothing of it, or null. */
export const wrongInAsk = (message) => inWords(asks(message));
/** The same for a message from the program. */
export const wrongInReply = (message) => inWords(replies(message));
export const isAsk = (message) => asks(message) === null;
export const isReply = (message) => replies(message) === null;

/** An error about a message, which names its `id` and `game` as far as they can be read. */
export function errorFor(message, why, words, more = {}) {
  const idOf = message?.id;
  const game = message?.game;
  const readable = Number.isSafeInteger(idOf) && idOf >= 0;
  const named =
    typeof game === "string" && game.length > 0 && game.length <= 64;
  return {
    t: "error",
    ...(readable ? { re: idOf } : {}),
    game: named ? game : null,
    why,
    words,
    ...more,
  };
}

/**
 * The way in: the version first, then the list. `take(message)` gives null for a message to act on, or the error to send
 * back, and then nothing else is to be done with the message.
 */
export function createDoor() {
  let greeted = false;
  return {
    take(message) {
      const hello = message?.t === "hello";
      // Told before its shape, since another version's hello may well have another one.
      if (hello && message.v !== VERSION) {
        greeted = false;
        return errorFor(
          message,
          "version",
          `This program speaks version ${VERSION} of the messages, and no other.`,
        );
      }
      if (!hello && !greeted)
        return errorFor(
          message,
          "order",
          "Say hello first, with the version of the messages.",
        );
      const wrong = wrongInAsk(message);
      if (wrong !== null)
        return errorFor(message, "shape", `Not in the written list: ${wrong}.`);
      greeted = true;
      return null;
    },
  };
}
