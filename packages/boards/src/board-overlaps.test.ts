import { expect, test } from "bun:test"
import { overlapsOf } from "./board-overlaps"
import type { BoardRecord } from "./board-geometry"

test("two boxes overlapping by 10 are found with the overlap's size", () => {
  const board: BoardRecord = { revision: 1, shapes: [
    { id: "a", kind: "rect", x: 0, y: 0, w: 100, h: 50 },
    { id: "b", kind: "rect", x: 90, y: 20, w: 100, h: 50 },
    { id: "c", kind: "rect", x: 400, y: 0, w: 100, h: 50 },
  ] }
  expect(overlapsOf(board, ["a"])).toEqual([{ id: "a", covers: [{ id: "b", w: 10, h: 30 }] }])
  expect(overlapsOf(board, ["c"])).toEqual([])
})

test("a shape anchored to the page, a group member, an arrow and a frame holding a shape are not overlaps", () => {
  const board: BoardRecord = { revision: 1, shapes: [
    { id: "page", kind: "html", x: 0, y: 0, w: 400, h: 300, html: '<figure id="flow"></figure>' },
    { id: "on-page", kind: "rect", x: 10, y: 10, w: 80, h: 40, anchor: { page: "page", element: "flow" } },
    { id: "arrow", kind: "arrow", from: { x: 0, y: 0 }, to: { x: 300, y: 200 } },
    { id: "box", kind: "rect", x: 500, y: 0, w: 100, h: 100, group: "g" },
    { id: "mate", kind: "rect", x: 550, y: 50, w: 100, h: 100, group: "g" },
    { id: "frame", kind: "rect", x: 800, y: 0, w: 300, h: 300 },
    { id: "held", kind: "rect", x: 850, y: 50, w: 100, h: 100 },
  ] }
  expect(overlapsOf(board, ["page", "box", "frame", "held"])).toEqual([])
})

test("a page that grows over a whole box covers it: a page is not a frame", () => {
  const board: BoardRecord = { revision: 1, shapes: [
    { id: "decide", kind: "html", x: 0, y: 0, w: 600, h: 701, html: "<p>Decide</p>" },
    { id: "n-2", kind: "rect", x: 0, y: 591, w: 200, h: 110 },
  ] }
  expect(overlapsOf(board, ["decide"])).toEqual([{ id: "decide", covers: [{ id: "n-2", w: 200, h: 110 }] }])
})
