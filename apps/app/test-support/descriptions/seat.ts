import type { CanvasSeat } from "../../src/descriptions/selection";

export const seatWith = (
  given: Pick<CanvasSeat, "layer" | "room" | "scale">,
): CanvasSeat => ({
  ...given,
  placed: null,
  at: () => ({ x: 0, y: 0 }),
  placeOf: () => null,
  sheet: null,
  strip: null,
  barOf: () => null,
  besideOf: () => null,
  composerOf: () => null,
  zoomDrawing: () => {},
  bring: () => {},
  bringAbove: () => {},
  bringBeside: () => {},
  makeRoom: () => {},
  roomFor: () => {},
  ask: () => () => {},
  land: () => {},
  stay: () => {},
});
