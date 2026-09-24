import { describe, expect, test } from "bun:test"

import { BOARD_PATH_WIDTH_DEFAULT, type BoardPoint, type BoardShape } from "./board-geometry"
import { arrowHeadPoints, BOARD_DASH_PATTERN, boardDashArray, boardLineDrawing, headOutline, lineHeadsOf, type BoardDrawnHead } from "./board-line-ends"

/**
 * The one head drawer (BD-58): each head's outline for a tip, a direction
 * and a stroke, the shaft stopping at the base of a closed head, the dash
 * in stroke widths — and an absent field drawing exactly what boards drew
 * before ends existed.
 */

const near = (a: BoardPoint, b: BoardPoint) => Math.hypot(a.x - b.x, a.y - b.y) < 1e-9
const line = (ends: Partial<Extract<BoardShape, { kind: "line" }>> = {}): Extract<BoardShape, { kind: "line" }> => ({ id: "l", kind: "line", from: { x: 0, y: 0 }, to: { x: 100, y: 0 }, ...ends })
const arrow = (ends: Partial<Extract<BoardShape, { kind: "arrow" }>> = {}): Extract<BoardShape, { kind: "arrow" }> => ({ id: "a", kind: "arrow", from: { x: 0, y: 0 }, to: { x: 100, y: 0 }, ...ends })
const straight = [{ x: 0, y: 0 }, { x: 100, y: 0 }]

describe("lineHeadsOf", () => {
  test("absent is today's drawing: an arrow points at its `to` end and a line points nowhere", () => {
    expect(lineHeadsOf(arrow())).toEqual({ from: "none", to: "arrow" })
    expect(lineHeadsOf(line())).toEqual({ from: "none", to: "none" })
    expect(lineHeadsOf(arrow({ fromHead: "diamond", toHead: "none" }))).toEqual({ from: "diamond", to: "none" })
    expect(lineHeadsOf(line({ toHead: "triangle" }))).toEqual({ from: "none", to: "triangle" })
  })
})

describe("headOutline", () => {
  const tip = { x: 100, y: 0 }
  const east = { x: 1, y: 0 }

  test("the open arrow is the head boards have always drawn: 9 back, 4 out, the tip between, the shaft reaching the tip", () => {
    const head = headOutline("arrow", tip, east)
    expect(head.points).toEqual([{ x: 91, y: 4 }, { x: 100, y: 0 }, { x: 91, y: -4 }])
    expect(head.closed).toBe(false)
    expect(head.fill).toBe("none")
    expect(head.base).toEqual(tip)
    expect(arrowHeadPoints(straight)).toEqual(head.points)
  })

  test("a triangle and a diamond are hollow and filled with the paper; a filled diamond wears the stroke; each is closed with its base behind the tip", () => {
    const triangle = headOutline("triangle", tip, east)
    expect(triangle.closed).toBe(true)
    expect(triangle.fill).toBe("paper")
    expect(triangle.points).toEqual([{ x: 100, y: 0 }, { x: 88, y: -5 }, { x: 88, y: 5 }])
    expect(triangle.base).toEqual({ x: 88, y: 0 })
    const diamond = headOutline("diamond", tip, east)
    expect(diamond.fill).toBe("paper")
    expect(diamond.points).toEqual([{ x: 100, y: 0 }, { x: 92, y: -5 }, { x: 84, y: 0 }, { x: 92, y: 5 }])
    expect(diamond.base).toEqual({ x: 84, y: 0 })
    const filled = headOutline("filled-diamond", tip, east)
    expect(filled.fill).toBe("stroke")
    expect(filled.points).toEqual(diamond.points)
    expect(filled.base).toEqual(diamond.base)
  })

  test("every head turns with its direction and scales with the stroke", () => {
    for (const kind of ["arrow", "triangle", "diamond", "filled-diamond"] as const satisfies readonly BoardDrawnHead[]) {
      for (const direction of [{ x: 0, y: 1 }, { x: -1, y: 0 }, { x: Math.SQRT1_2, y: -Math.SQRT1_2 }]) {
        const head = headOutline(kind, tip, direction)
        /* The tip is a corner, and every other corner lies behind it along the direction. */
        expect(head.points.some((point) => near(point, tip))).toBe(true)
        for (const point of head.points) {
          expect((tip.x - point.x) * direction.x + (tip.y - point.y) * direction.y).toBeGreaterThanOrEqual(-1e-9)
        }
        expect((tip.x - head.base.x) * direction.x + (tip.y - head.base.y) * direction.y).toBeGreaterThanOrEqual(0)
      }
      const heavy = headOutline(kind, tip, east, BOARD_PATH_WIDTH_DEFAULT * 2)
      const plain = headOutline(kind, tip, east)
      expect(heavy.base.x).toBeCloseTo(tip.x - (tip.x - plain.base.x) * 2)
    }
  })
})

describe("boardLineDrawing", () => {
  test("a plain arrow and a plain line draw as they always have: the whole route, one open head or none, no dash", () => {
    const plain = boardLineDrawing(arrow(), straight)
    expect(plain.shaft).toEqual(straight)
    expect(plain.to?.points).toEqual(arrowHeadPoints(straight))
    expect(plain.from).toBeUndefined()
    expect(plain.dash).toBeUndefined()
    const bare = boardLineDrawing(line(), straight)
    expect(bare).toEqual({ shaft: straight })
  })

  test("the shaft stops at the base of a closed head at either end, and runs to the tip of an open one", () => {
    const both = boardLineDrawing(line({ fromHead: "diamond", toHead: "triangle" }), straight)
    expect(both.shaft).toEqual([{ x: 16, y: 0 }, { x: 88, y: 0 }])
    expect(both.from?.points[0]).toEqual({ x: 0, y: 0 })
    expect(both.to?.points[0]).toEqual({ x: 100, y: 0 })
    const open = boardLineDrawing(line({ fromHead: "arrow", toHead: "arrow" }), straight)
    expect(open.shaft).toEqual(straight)
    /* The `from` head points back along the route, out of its own end. */
    expect(open.from?.points).toEqual([{ x: 9, y: -4 }, { x: 0, y: 0 }, { x: 9, y: 4 }])
    const filled = boardLineDrawing(arrow({ toHead: "filled-diamond" }), straight)
    expect(filled.shaft).toEqual([{ x: 0, y: 0 }, { x: 84, y: 0 }])
  })

  test("a closed head on a short final leg meets the shaft at its base", () => {
    const bent = [{ x: 0, y: 0 }, { x: 50, y: 0 }, { x: 50, y: 10 }]
    const drawing = boardLineDrawing(arrow({ toHead: "diamond" }), bent)
    /* The 10 px terminal leg cannot hold the 16 px head. The shaft takes a
       direct final leg to its base instead of leaving a visible gap. */
    expect(drawing.shaft).toEqual([{ x: 0, y: 0 }, { x: 50, y: -6 }])
    expect(drawing.to?.points[0]).toEqual({ x: 50, y: 10 })
    expect(drawing.to?.base).toEqual({ x: 50, y: -6 })
    const from = boardLineDrawing(line({ fromHead: "diamond" }), [{ x: 0, y: 0 }, { x: 0, y: 10 }, { x: 50, y: 10 }])
    expect(from.from?.base).toEqual({ x: 0, y: 16 })
    expect(from.shaft).toEqual([{ x: 0, y: 16 }, { x: 50, y: 10 }])
    /* A route shorter than the head keeps its start alone. */
    expect(boardLineDrawing(line({ toHead: "diamond" }), [{ x: 0, y: 0 }, { x: 5, y: 0 }]).shaft).toEqual([{ x: 0, y: 0 }])
  })

  test("the dash is 6 on and 4 off in stroke widths, in board units", () => {
    expect(BOARD_DASH_PATTERN).toEqual([6, 4])
    expect(boardDashArray()).toEqual([7.5, 5])
    expect(boardDashArray(2)).toEqual([12, 8])
    expect(boardLineDrawing(line({ dash: true }), straight).dash).toEqual([7.5, 5])
    expect(boardLineDrawing(arrow({ dash: true }), straight, 2).dash).toEqual([12, 8])
  })

  test("a route with no length has no heads and a point for a shaft", () => {
    const dot = boardLineDrawing(arrow({ fromHead: "triangle" }), [{ x: 3, y: 3 }, { x: 3, y: 3 }])
    expect(dot.from).toBeUndefined()
    expect(dot.to).toBeUndefined()
    expect(arrowHeadPoints([{ x: 0, y: 0 }, { x: 0, y: 0 }])).toEqual([])
  })
})
