import { expect, test } from "bun:test"
import { dragRegion } from "./region-drag"

test("a sideways finger swipe gives screen deltas to the region, then incremental deltas", () => {
  const first = dragRegion({ direction: "pending", start: { x: 200, y: 100 }, last: { x: 200, y: 100 } }, { x: 160, y: 103 })
  expect(first).toMatchObject({ kind: "scroll", dx: 40, dy: 3 })
  if (first.kind !== "scroll") throw new Error("Expected a region scroll")
  expect(dragRegion(first.drag, { x: 140, y: 104 })).toMatchObject({ kind: "scroll", dx: 20, dy: 1 })
})
test("a still press waits, while a vertical swipe belongs to the board", () => {
  const drag = { direction: "pending" as const, start: { x: 200, y: 100 }, last: { x: 200, y: 100 } }
  expect(dragRegion(drag, { x: 202, y: 101 })).toEqual({ kind: "waiting" })
  expect(dragRegion(drag, { x: 204, y: 140 })).toEqual({ kind: "board" })
})
