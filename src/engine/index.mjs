// The engine's side of a game. Starting a core is in core.mjs, apart, since that needs the fetched package.
export { allows } from "./allows.mjs";
export {
  NotTaken,
  answerDuel,
  closeDuel,
  fieldOf,
  openInParts,
} from "./duel.mjs";
