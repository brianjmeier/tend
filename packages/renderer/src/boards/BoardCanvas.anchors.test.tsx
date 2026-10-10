import "../../test-support/test-dom"
import { expect, test } from "bun:test"
import { anchoredBoard, anchoredEdits } from "./BoardCanvas"
import { pageMirrorOf } from "./page-document"
import type { BoardRecord } from "../../../boards/src/board-geometry"

const board: BoardRecord = { revision: 1, shapes: [
  { id: "doc", kind: "html", x: 100, y: 200, w: 744, h: 900, html: '<figure id="flow"></figure>' },
  { id: "box", kind: "rect", x: 24, y: 32, w: 100, h: 40, anchor: { page: "doc", element: "flow" } },
  { id: "arrow", kind: "arrow", from: { x: 10, y: 20, anchor: { page: "doc", element: "flow" } }, to: { x: 700, y: 800 } },
] }
const mirror = () => {
  const watched: string[][] = []
  const page = pageMirrorOf(selectors => watched.push([...selectors]), () => Promise.resolve(null))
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
    { op: "set", id: "box", fields: { x: 950, y: 430, anchor: null } },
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
