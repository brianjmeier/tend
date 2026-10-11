import "../../test-support/test-dom"
import { expect, test } from "bun:test"
import { anchoredBoard, anchoredEdits, anchorMeasurements, hitDrawingShape } from "./BoardCanvas"
import { measureBoardAnchor } from "../../../boards/src/board-anchors"
import { pageMirrorOf } from "./page-document"
import type { BoardRecord } from "../../../boards/src/board-geometry"

const board: BoardRecord = { revision: 1, shapes: [
  { id: "doc", kind: "html", x: 100, y: 200, w: 744, h: 900, html: '<figure id="flow"></figure>' },
  { id: "box", kind: "rect", x: 24, y: 32, w: 100, h: 40, anchor: { page: "doc", element: "flow" } },
  { id: "arrow", kind: "arrow", from: { x: 10, y: 20, anchor: { page: "doc", element: "flow" } }, to: { x: 700, y: 800 } },
] }
const mirror = () => {
  const watched: string[][] = []
  const page = pageMirrorOf(selectors => watched.push([...selectors]), () => Promise.resolve(null), (_at, dx) => Promise.resolve(dx), () => Promise.resolve(false))
  page.boxes(new Map([["#flow", { x: 32, y: 180, w: 680, h: 240, text: "Flow" }]]))
  return { page, watched, frames: new Map([["doc", page.frame]]) }
}

test("anchored shapes and independent arrow ends move with watched element boxes without changing stored offsets", () => {
  const { page, frames } = mirror()
  const shown = anchoredBoard(board, frames)
  expect(shown.shapes[1]).toMatchObject({ x: 156, y: 412 })
  expect(shown.shapes[2]).toMatchObject({ from: { x: 142, y: 400 }, to: { x: 700, y: 800 } })
  expect(page.watched()).toContain("#flow")
  page.boxes(new Map([["#flow", { x: 32, y: 280, w: 680, h: 240, text: "Flow" }]]))
  expect(anchoredBoard(board, frames).shapes[1]).toMatchObject({ x: 156, y: 512 })
  expect(board.shapes[1]).toMatchObject({ x: 24, y: 32 })
})

test("moving inside the element stores offsets, and dropping outside frees the shape at its drawn position", () => {
  const { frames } = mirror()
  expect(anchoredEdits([{ op: "set", id: "box", fields: { x: 180, y: 430 } }], board, frames)).toEqual([
    { op: "set", id: "box", fields: { x: 48, y: 50 } },
  ])
  expect(anchoredEdits([{ op: "set", id: "box", fields: { x: 950, y: 430 } }], board, frames)).toEqual([
    { op: "set", id: "box", fields: { x: 950, y: 430, w: 100, h: 40, anchor: null } },
  ])
})

test("an independently anchored arrow end keeps its offset inside and becomes free outside", () => {
  const { frames } = mirror()
  expect(anchoredEdits([{ op: "set", id: "arrow", fields: { from: { x: 170, y: 420 } } }], board, frames)).toEqual([
    { op: "set", id: "arrow", fields: { from: { x: 38, y: 40, anchor: { page: "doc", element: "flow" } } } },
  ])
  expect(anchoredEdits([{ op: "set", id: "arrow", fields: { from: { x: 950, y: 420, anchor: { page: "doc", element: "flow" } } } }], board, frames)).toEqual([
    { op: "set", id: "arrow", fields: { from: { x: 950, y: 420 } } },
  ])
})

test("anchored drawings appear above their page even when the patch added them first", () => {
  const { frames } = mirror()
  const source = { ...board, shapes: [board.shapes[1]!, board.shapes[0]!, board.shapes[2]!] }
  expect(anchoredBoard(source, frames).shapes.map(shape => shape.id)).toEqual(["doc", "box", "arrow"])
})

test("scrolling a region shifts its drawing origin while retaining native shape coordinates", () => {
  const { page, frames } = mirror()
  page.boxes(new Map([["#flow", { x: 32, y: 180, w: 296, h: 120, text: "Flow", region: { origin: { x: -120, y: 180 }, scale: 1, clip: { x: 32, y: 180, w: 296, h: 120 }, stored: { x: 32, y: 180 } } }]]))
  expect(anchoredBoard(board, frames).shapes[1]).toMatchObject({ x: 4, y: 412 })
  expect(board.shapes[1]).toMatchObject({ x: 24, y: 32 })
})

test("a scaled region projects geometry and manual resizing back into native units", () => {
  const { page, frames } = mirror()
  page.boxes(new Map([["#flow", { x: 32, y: 180, w: 296, h: 120, text: "Flow", region: { origin: { x: 32, y: 180 }, scale: .5, clip: { x: 32, y: 180, w: 296, h: 120 }, stored: { x: 32, y: 180 } } }]]))
  expect(anchoredBoard(board, frames).shapes[1]).toMatchObject({ x: 144, y: 396, w: 50, h: 20 })
  expect(anchoredEdits([{ op: "set", id: "box", fields: { x: 152, y: 405, w: 80, h: 30 } }], board, frames)).toEqual([
    { op: "set", id: "box", fields: { x: 40, y: 50, w: 160, h: 60 } },
  ])
})

test("the displayed width of a scaled text label remains selectable", () => {
  const shape = { id: "label", kind: "text" as const, x: 200, y: 200, text: "ABCDEFGHIJ", anchor: { page: "doc", element: "flow" } }
  expect(hitDrawingShape([shape], { x: 300, y: 200 }, () => undefined, 8, () => 1.75)?.id).toBe("label")
})

const regionBoard: BoardRecord = { revision: 1, shapes: [
  { id: "doc", kind: "html", x: 100, y: 200, w: 744, h: 900, html: '<figure id="flow"></figure>' },
  { id: "box", kind: "rect", x: 24, y: 32, w: 100, h: 40, anchor: { page: "doc", element: "flow" } },
] }

const regionBoxes = (origin: { x: number; y: number }, scale: number) => new Map([["#flow", { x: 32, y: 180, w: 296, h: 120, text: "Flow", region: { origin, scale, clip: { x: 32, y: 180, w: 296, h: 120 }, stored: { x: 32, y: 180 } } }]])

test("a region anchor measured across scroll offsets and phone scales sends one stored placement and then none", () => {
  const { page, frames } = mirror()
  page.boxes(regionBoxes({ x: -120, y: 180 }, 1))
  const first = anchorMeasurements(regionBoard, frames)
  expect(first).toEqual([{ id: "box", part: "shape", anchor: { page: "doc", element: "flow" }, placement: { x: 32, y: 180, scale: 1 }, gone: false }])
  const settled = measureBoardAnchor(regionBoard, first[0]!)
  page.boxes(regionBoxes({ x: 32, y: 396 }, 2))
  expect(anchorMeasurements(settled, frames)).toEqual([])
})

test("a frame that cannot locate an element the page source still holds sends no gone measure", () => {
  const { page, frames } = mirror()
  page.boxes(new Map([["#flow", null]]))
  expect(anchorMeasurements(regionBoard, frames)).toEqual([])
})
