import { expect, test } from "bun:test"
import { BOARD_MAX_BYTES, BOARD_MAX_SHAPES, decodeBoard } from "../../../packages/boards/src/board-geometry"
import { getVisualState } from "./visual-fixtures"

test("the many-page cap fixture is a valid board inside the same byte budget, including measured anchors", () => {
  const state = getVisualState("html-pages-many")
  const source = state.snapshot?.stations.flatMap(station => station.sessions).find(session => session.id === "w-extract")?.conversation?.boards?.review
  if (source === undefined) throw new Error("The fixture has no review board")
  const measured = { ...source, shapes: source.shapes.map(shape => shape.anchor === undefined ? shape : { ...shape, placement: { x: 36, y: 175.53125, scale: 1 } }) }
  expect(decodeBoard(measured, "fixture", reason => { throw new Error(reason) }).shapes).toHaveLength(BOARD_MAX_SHAPES)
  expect(new TextEncoder().encode(JSON.stringify(measured)).length).toBeLessThan(BOARD_MAX_BYTES)
})
