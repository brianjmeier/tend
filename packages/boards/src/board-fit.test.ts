import { expect, test } from "bun:test"
import type { BoardShape } from "./board-geometry"
import { boardArrowLabel } from "./board-layout"
import { boardArrowRoute, boardDrawingBounds, boardFitCamera } from "./board-fit"

const box = (id: string, x: number, y: number, w = 100, h = 50): BoardShape => ({ id, kind: "rect", x, y, w, h })

test("an empty drawing fits at the origin, 1:1", () => {
  expect(boardDrawingBounds([])).toBeUndefined()
  expect(boardFitCamera([], { width: 800, height: 600 })).toEqual({ x: 0, y: 0, scale: 1 })
})

test("a small drawing is never magnified; it sits centred at 1:1", () => {
  expect(boardFitCamera([box("a", 0, 0)], { width: 800, height: 600 })).toEqual({ scale: 1, x: 350, y: 275 })
})

test("a drawing wider than the sheet shrinks to the room inside a 40 px margin, centred", () => {
  const camera = boardFitCamera([box("a", 0, 0), box("b", 1900, 0)], { width: 390, height: 844 })
  expect(camera.scale).toBeCloseTo(310 / 2000, 10)
  expect(camera.x).toBeCloseTo((390 - 2000 * camera.scale) / 2, 8)
  expect(camera.y).toBeCloseTo((844 - 50 * camera.scale) / 2, 8)
})

test("the fit never zooms out past a tenth", () => {
  expect(boardFitCamera([box("a", 0, 0, 100_000, 10)], { width: 390, height: 844 }).scale).toBe(0.1)
})

test("an arrow between boxes runs from edge to edge, so it adds nothing beyond them", () => {
  const shapes: BoardShape[] = [box("a", 0, 0), box("b", 300, 0), { id: "e", kind: "arrow", from: "a", to: "b" }]
  expect(boardArrowRoute(shapes[2] as Extract<BoardShape, { kind: "arrow" }>, new Map(shapes.map((s) => [s.id, s])))).toEqual([
    { x: 100, y: 25 }, { x: 300, y: 25 },
  ])
  expect(boardDrawingBounds(shapes)).toEqual({ x: 0, y: 0, w: 400, h: 50 })
})

test("an HTML page has bounds and clips an arrow at its visible edge", () => {
  const page: BoardShape = { id: "page", kind: "html", x: 100, y: 200, w: 500, h: 300, html: "<h1>Plan</h1>" }
  const next = box("next", 900, 325, 100, 50)
  const link: BoardShape = { id: "link", kind: "arrow", from: "page", to: "next" }
  const shapes = [page, next, link]
  expect(boardDrawingBounds([page])).toEqual({ x: 100, y: 200, w: 500, h: 300 })
  expect(boardArrowRoute(link, new Map(shapes.map((shape) => [shape.id, shape])))).toEqual([
    { x: 600, y: 350 }, { x: 900, y: 350 },
  ])
  expect(boardDrawingBounds(shapes)).toEqual({ x: 100, y: 200, w: 900, h: 300 })
})

test("an arrow's label is part of the drawing a fit must show", () => {
  const arrow: BoardShape = { id: "e", kind: "arrow", from: { x: 0, y: 0 }, to: { x: 40, y: 0 }, text: "a label much wider than its arrow" }
  const label = boardArrowLabel(arrow, { x: 20, y: 0 }, [arrow])
  /* The label sits on its shaft, half-way, wider than the shaft is long. */
  expect({ x: label.x, y: label.y }).toEqual({ x: 20, y: 0 })
  expect(boardDrawingBounds([arrow])).toEqual({ x: 20 - label.width / 2, y: -label.height / 2, w: label.width, h: label.height })
})

test("an arrow at a shape the board lacks draws nothing and adds nothing", () => {
  const shapes: BoardShape[] = [box("a", 0, 0), { id: "e", kind: "arrow", from: "a", to: "gone" }]
  expect(boardDrawingBounds(shapes)).toEqual({ x: 0, y: 0, w: 100, h: 50 })
})

test("free text and ink count by their footprint", () => {
  expect(boardDrawingBounds([{ id: "p", kind: "path", points: [{ x: -10, y: 5 }, { x: 30, y: 45 }] }])).toEqual({ x: -10, y: 5, w: 40, h: 40 })
  expect(boardDrawingBounds([{ id: "t", kind: "text", x: 0, y: 0, text: "abc" }])).toEqual({ x: 0, y: -7, w: 21, h: 14 })
})
