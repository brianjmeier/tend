import { expect, test } from "bun:test"
import { measureBoard } from "./board-anchors"
import { decodeBoardShape, type BoardRecord, type BoardShape } from "./board-geometry"
import { boardPlaceProblem, geometryChanges, settlePlaced } from "./board-place"

const page: BoardShape = { id: "decide", kind: "html", x: 0, y: 0, w: 600, h: 386, html: "<p>decide</p>" }
const board = (...shapes: BoardShape[]): BoardRecord => ({ revision: 3, shapes })
const at = (record: BoardRecord, id: string) => record.shapes.find(shape => shape.id === id) as Extract<BoardShape, { x: number }>

test("a box placed below a page keeps its gap when the page's measured height grows", () => {
  const legend: BoardShape = { id: "legend", kind: "rect", x: 20, y: 426, w: 120, h: 60, place: { below: "decide", gap: 40 } }
  const grown = measureBoard(board(page, legend), { id: "decide", part: "height", h: 701 })
  expect(at(grown, "legend")).toMatchObject({ x: 20, y: 741 })
})

test("a chain of three moves in order, each once", () => {
  const one: BoardShape = { id: "one", kind: "rect", x: 0, y: 426, w: 100, h: 50, place: { below: "decide", gap: 40 } }
  const two: BoardShape = { id: "two", kind: "rect", x: 0, y: 516, w: 100, h: 50, place: { below: "one", gap: 40 } }
  const three: BoardShape = { id: "three", kind: "rect", x: 300, y: 516, w: 100, h: 50, place: { right: "two", gap: 20 } }
  const grown = board(three, two, { ...page, h: 500 }, one)
  const settled = settlePlaced(grown, ["decide"])
  expect(at(settled, "one").y).toBe(540)
  expect(at(settled, "two").y).toBe(630)
  expect(at(settled, "three")).toMatchObject({ x: 120, y: 516 })
})

test("a box without place stays where it is", () => {
  const free: BoardShape = { id: "free", kind: "rect", x: 0, y: 426, w: 100, h: 50 }
  const grown = board({ ...page, h: 701 }, free)
  expect(settlePlaced(grown, ["decide"])).toBe(grown)
})

test("a box placed right of another follows its width", () => {
  const plan: BoardShape = { id: "plan", kind: "rect", x: 10, y: 10, w: 100, h: 50 }
  const next: BoardShape = { id: "next", kind: "rect", x: 150, y: 80, w: 100, h: 50, place: { right: "plan", gap: 40 } }
  const settled = settlePlaced(board({ ...plan, w: 260 }, next), ["plan"])
  expect(at(settled, "next")).toMatchObject({ x: 310, y: 80 })
})

test("a shape whose own place changed snaps to it", () => {
  const plan: BoardShape = { id: "plan", kind: "rect", x: 0, y: 0, w: 100, h: 50 }
  const next: BoardShape = { id: "next", kind: "rect", x: 0, y: 900, w: 100, h: 50, place: { below: "plan", gap: 10 } }
  const { place: _unplaced, ...unplaced } = next
  const before = board(plan, unplaced)
  const after = board(plan, next)
  expect(at(settlePlaced(after, geometryChanges(before, after)), "next").y).toBe(60)
})

test("place decodes with a default gap, bounds the gap and is only for bounded shapes", () => {
  const refuse = (reason: string): never => { throw new Error(reason) }
  expect(decodeBoardShape({ id: "a", kind: "rect", x: 0, y: 0, w: 1, h: 1, place: { below: "b" } }, "shape", refuse))
    .toMatchObject({ place: { below: "b", gap: 40 } })
  expect(() => decodeBoardShape({ id: "a", kind: "rect", x: 0, y: 0, w: 1, h: 1, place: { below: "b", gap: 401 } }, "shape", refuse)).toThrow("gap")
  expect(() => decodeBoardShape({ id: "a", kind: "rect", x: 0, y: 0, w: 1, h: 1, place: { below: "b", right: "c" } }, "shape", refuse)).toThrow("one of")
  expect(() => decodeBoardShape({ id: "a", kind: "text", x: 0, y: 0, text: "t", place: { below: "b" } }, "shape", refuse)).toThrow("place")
})

test("a place naming itself, a missing shape or a cycle is a problem", () => {
  const a: BoardShape = { id: "a", kind: "rect", x: 0, y: 0, w: 1, h: 1, place: { below: "b", gap: 40 } }
  const b: BoardShape = { id: "b", kind: "rect", x: 0, y: 0, w: 1, h: 1, place: { right: "a", gap: 40 } }
  expect(boardPlaceProblem(board(a, b))).toContain("cycle")
  expect(boardPlaceProblem(board({ ...a, place: { below: "a", gap: 40 } }))).toContain("itself")
  expect(boardPlaceProblem(board(a))).toContain("does not hold")
  expect(boardPlaceProblem(board(a, { id: "b", kind: "text", x: 0, y: 0, text: "t" }))).toContain("box, page, card or diagram")
  expect(boardPlaceProblem(board(page, { ...a, place: { below: "decide", gap: 40 } }))).toBeUndefined()
})

test("a settle that would leave the finite range leaves the shape where it is", () => {
  const huge: BoardShape = { id: "huge", kind: "rect", x: 0, y: 1e308, w: 10, h: 1e308 }
  const under: BoardShape = { id: "under", kind: "rect", x: 0, y: 5, w: 10, h: 10, place: { below: "huge", gap: 40 } }
  const settled = settlePlaced(board(huge, under), ["huge"])
  expect(at(settled, "under").y).toBe(5)
})
