import "../../test-support/test-dom"
import { expect, test } from "bun:test"
import { drawingLayers } from "./drawing-layer"
import type { BoardShape } from "../../../boards/src/board-geometry"

test("paint surfaces retain a drawing before a page and drawings after it", () => {
  const shapes: BoardShape[] = [
    { id: "before", kind: "rect", x: 0, y: 0, w: 100, h: 40 },
    { id: "doc", kind: "html", x: 0, y: 0, w: 744, h: 700, html: "Finding" },
    { id: "after", kind: "rect", x: 24, y: 40, w: 160, h: 56, anchor: { page: "doc", element: "flow" } },
  ]
  expect(drawingLayers(shapes).map(layer => layer.kind === "page" ? layer.shape.id : layer.shapes.map(shape => shape.id))).toEqual([["before"], "doc", ["after"]])
})
