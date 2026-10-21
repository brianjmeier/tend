import { expect, test } from "bun:test"
import { settleBoardAnchors, measureBoard, measureBoardAnchor, layoutAnchoredBoard, pageIds } from "./board-anchors"
import type { BoardRecord } from "./board-geometry"
const board: BoardRecord = { revision: 1, shapes: [
  { id: "doc", kind: "html", x: 100, y: 200, w: 744, h: 700, html: '<h1 id="title">Finding</h1><p id="row">Row 3806</p>' },
  { id: "ink", kind: "path", anchor: { page: "doc", element: "row" }, points: [{ x: 4, y: 5 }, { x: 40, y: 5 }] },
] }
test("a measured mark follows its page and retains its last board position when its element disappears", () => {
  const measured = measureBoardAnchor(board, { id: "ink", part: "shape", anchor: { page: "doc", element: "row" }, placement: { x: 32, y: 180, scale: 1 }, gone: false })
  const revised = { ...measured, shapes: measured.shapes.map(shape => shape.kind === "html" ? { ...shape, x: 300, html: '<h1 id="title">Revised</h1>' } : shape) }
  const settled = settleBoardAnchors(revised, measured)
  expect(settled.reports).toEqual([{ id: "ink", element: "row", gone: true }])
  expect(settled.board.shapes[1]).toEqual({ id: "ink", kind: "path", points: [{ x: 336, y: 385 }, { x: 372, y: 385 }] })
})
test("a stale measurement cannot attach a freed or retargeted mark", () => {
  const free: BoardRecord = { ...board, shapes: board.shapes.filter(shape => shape.id !== "ink") }
  expect(measureBoardAnchor(free, { id: "ink", part: "shape", anchor: { page: "doc", element: "row" }, placement: { x: 3, y: 4, scale: 1 }, gone: false })).toBe(free)
})

test("a gone measure for an element the page still holds leaves the shape anchored and the board identical", () => {
  expect(measureBoardAnchor(board, { id: "ink", part: "shape", anchor: { page: "doc", element: "row" }, placement: { x: 3, y: 4, scale: 1 }, gone: true })).toBe(board)
})

test("layout treats each anchored element as its own drawing surface", () => {
  const source: BoardRecord = { revision: 1, shapes: [
    { id: "doc", kind: "html", x: 0, y: 0, w: 744, h: 900, html: '<figure id="flow"></figure>' },
    { id: "label", kind: "text", x: 24, y: 32, text: "Finding", anchor: { page: "doc", element: "flow" } },
  ] }
  expect(layoutAnchoredBoard(source).shapes[1]).toEqual(source.shapes[1])
})

test("ids in comments, removed elements and quoted attributes cannot hold a mark", () => {
  expect([...pageIds(`<!-- <p id="comment"> --><script><p id="script"></script><div data-html="<p id='fake'>" id="real">Words</div>`)]).toEqual(["real"])
})

test("an id written with entity references resolves to its decoded characters", () => {
  expect([...pageIds('<div id="a&amp;b&#x22;c"></div>')]).toEqual(["a&b\"c"])
})

test("an automatic arrow between two doc elements routes in board coordinates after measurement", () => {
  const source: BoardRecord = { revision: 1, shapes: [
    { id: "doc", kind: "html", x: 100, y: 200, w: 744, h: 900, html: '<figure id="first"></figure><figure id="second"></figure>' },
    { id: "a", kind: "rect", x: 24, y: 32, w: 100, h: 40, anchor: { page: "doc", element: "first" }, placement: { x: 32, y: 180, scale: 1 } },
    { id: "b", kind: "rect", x: 240, y: 40, w: 160, h: 56, anchor: { page: "doc", element: "second" }, placement: { x: 32, y: 480, scale: 1 } },
    { id: "obstacle", kind: "rect", x: 250, y: 500, w: 100, h: 160 },
    { id: "link", kind: "arrow", from: "a", to: "b", route: "auto" },
  ] }
  const arrow = layoutAnchoredBoard(source).shapes[4]!
  if (arrow.kind !== "arrow") throw new Error("Expected an arrow")
  expect(arrow.points?.[0]!.x).toBeGreaterThan(100)
  expect(arrow.points?.at(-1)!.y).toBeGreaterThan(600)
})

test("a page's measured height becomes its stored height, so every reader of the board sees the page as tall as it is drawn; the same height, or a shape that is not a page, leaves the board as it was", () => {
  const board: BoardRecord = { revision: 1, shapes: [
    { id: "doc", kind: "html", x: 0, y: 0, w: 900, h: 600, html: "<p>long</p>" },
    { id: "box", kind: "rect", x: 1000, y: 0, w: 100, h: 50 },
  ] }
  const measured = measureBoard(board, { id: "doc", part: "height", h: 2400 })
  expect(measured.shapes[0]).toMatchObject({ id: "doc", h: 2400, w: 900 })
  expect(measured.shapes[1]).toBe(board.shapes[1])
  expect(measureBoard(measured, { id: "doc", part: "height", h: 2400 })).toBe(measured)
  expect(measureBoard(board, { id: "box", part: "height", h: 900 })).toBe(board)
  expect(measureBoard(board, { id: "gone", part: "height", h: 900 })).toBe(board)
})
