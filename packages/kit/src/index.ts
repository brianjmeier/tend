export {
  drawsAs,
  heldBy,
  readDescription,
  toldIn,
  type Problem,
  type Told,
} from "./check";
export { KIT, KIT_ROOT, TENDS_OWN, type PartName, type Writer } from "./kit";
export {
  Do,
  drawnProblems,
  placedIn,
  pressedIn,
  withDone,
  withWord,
  type Done,
  type Pressed,
  type Value,
} from "./language";
export { KIT_DESCRIBER, staticNote } from "./describer";
export { partsIn } from "./presses";
export { merged, refusedIn } from "./merge";
export { actOf, type ActionKey, type Part } from "./part";
export {
  problemPieces,
  problemsGrouped,
  problemWords,
  type Grouped,
  type Piece,
} from "./said";
export { KIT_VERSION } from "./version";
export { LAYOUTS } from "./parts/stack/stack";
export { diagramOf } from "./parts/diagram/diagram";
export { askOfFact } from "./facts";
