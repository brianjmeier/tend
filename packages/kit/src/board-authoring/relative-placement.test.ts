import { expect, test } from "bun:test"
import type { BoardReadBoard } from "../../../tend/src/handle"
import { relativePlacement } from "./relative-placement"

const board = (): BoardReadBoard => ({ revision: 7, shapes: [
  { id: "plan", kind: "rect", x: 100, y: 50, w: 200, h: 100, text: "Plan" },
  { id: "note", kind: "text", x: -100, y: 0, text: "Keep me" },
] })

test("places implementation below the plan and verification to its right without changing the board", () => {
  const source = board()
  const before = structuredClone(source)
  expect(relativePlacement(source, { anchor: "plan", relation: "below", gap: 30,
    alignment: "center", size: { w: 120, h: 80 } })).toEqual({
    x: 140, y: 180, w: 120, h: 80, basedOnRevision: 7,
  })
  expect(relativePlacement(source, { anchor: "plan", relation: "rightOf", gap: 40,
    alignment: "end", size: { w: 120, h: 60 } })).toEqual({
    x: 340, y: 90, w: 120, h: 60, basedOnRevision: 7,
  })
  expect(source).toEqual(before)
})

test("aligns each side using the supplied current geometry", () => {
  const source = board()
  if (!("shapes" in source)) throw new Error("full board required")
  source.shapes[0] = { id: "plan", kind: "diamond", x: -20, y: -30, w: 60, h: 40 }
  for (const [alignment, x, y] of [["start", -20, -30], ["center", 0, -20], ["end", 20, -10]] as const) {
    expect(relativePlacement(source, { anchor: "plan", relation: "below", gap: 0,
      alignment, size: { w: 20, h: 20 } }).x).toBe(x)
    expect(relativePlacement(source, { anchor: "plan", relation: "rightOf", gap: 0,
      alignment, size: { w: 20, h: 20 } }).y).toBe(y)
  }
})

test("refuses unavailable, ambiguous or non-box anchors before producing geometry", () => {
  const input = { anchor: "missing", relation: "below", gap: 10, alignment: "start", size: { w: 10, h: 10 } } as const
  expect(() => relativePlacement(board(), input)).toThrow("anchor")
  expect(() => relativePlacement(board(), { ...input, anchor: "note" })).toThrow("rect, ellipse or diamond")
  expect(() => relativePlacement({ revision: 7, unchanged: true }, input)).toThrow("full board")
  const source = board()
  if (!("shapes" in source)) throw new Error("full board required")
  source.shapes.push({ ...source.shapes[0]! })
  expect(() => relativePlacement(source, { ...input, anchor: "plan" })).toThrow("anchor")
})

test("refuses invalid spacing, bounds, revisions and overflowing coordinates without mutation", () => {
  const source = board()
  const before = structuredClone(source)
  const input = { anchor: "plan", relation: "below", gap: 10, alignment: "start", size: { w: 10, h: 10 } } as const
  for (const gap of [-1, NaN, Infinity]) expect(() => relativePlacement(source, { ...input, gap })).toThrow()
  expect(() => relativePlacement(source, { ...input, size: { w: 0, h: 10 } })).toThrow()
  expect(() => relativePlacement({ ...source, revision: -1 }, input)).toThrow("revision")
  expect(source).toEqual(before)
  const huge: BoardReadBoard = { revision: 1, shapes: [{ id: "plan", kind: "ellipse", x: 0, y: 1e308, w: 10, h: 1e308 }] }
  expect(() => relativePlacement(huge, input)).toThrow("finite")
})
