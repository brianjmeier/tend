import { expect, test } from "bun:test"
import { cloneBoardShape, decodeBoardShape } from "./board-geometry"
import { boardShapeBounds } from "./board-layout"

const shape = { id: "page", kind: "html" as const, x: 20, y: 30, w: 640, h: 480, html: '<h1 id="title">Hello</h1>' }
const decode = (value: unknown) => decodeBoardShape(value, "shape", (message) => { throw new Error(message) })
test("HTML survives decoding, cloning and participates in board geometry", () => {
  const decoded = decode(shape)
  expect(decoded).toEqual(shape)
  expect(cloneBoardShape(decoded)).toEqual(shape)
  expect(boardShapeBounds(decoded)).toEqual({ x0: 20, y0: 30, x1: 660, y1: 510 })
})
test("HTML refuses invalid dimensions, oversized source and unknown fields", () => {
  for (const fields of [{ w: 0 }, { h: -1 }, { html: "x".repeat(131073) }, { script: "no" }]) {
    expect(() => decode({ ...shape, ...fields })).toThrow()
  }
})
