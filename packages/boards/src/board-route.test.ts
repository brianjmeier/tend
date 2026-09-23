import { describe, expect, test } from "bun:test"

import type { BoardPoint, BoardShape } from "./board-geometry"
import {
  BOARD_ROUTE_MARGIN_PX,
  BOARD_ROUTE_MAX_COORDS,
  routeArrow,
  routeBoard,
} from "./board-route"

/**
 * Where an auto-routed arrow actually runs: around the shapes between its
 * ends, with few bends, crossing another arrow only when going round costs
 * more than the crossing does.
 */

const rect = (id: string, x: number, y: number, w: number, h: number): BoardShape => ({
  id,
  kind: "rect",
  x,
  y,
  w,
  h,
})

const auto = (from: string | BoardPoint, to: string | BoardPoint, id = "ab") =>
  ({ id, kind: "arrow", from, to, route: "auto" }) as const

const a = rect("a", 0, 0, 60, 60)
const b = rect("b", 400, 0, 60, 60)

/** How many times the polyline turns, its two ends included. */
const bends = (points: readonly BoardPoint[]): number => {
  let turns = 0
  for (let index = 1; index + 1 < points.length; index += 1) {
    const before = points[index - 1]!
    const point = points[index]!
    const after = points[index + 1]!
    const cross =
      (point.x - before.x) * (after.y - before.y) - (point.y - before.y) * (after.x - before.x)
    if (Math.abs(cross) > 1e-6) turns += 1
  }
  return turns
}

const insideInflated = (point: BoardPoint, shape: BoardShape): boolean => {
  if (shape.kind !== "rect") return false
  const margin = BOARD_ROUTE_MARGIN_PX
  return (
    point.x > shape.x - margin &&
    point.x < shape.x + shape.w + margin &&
    point.y > shape.y - margin &&
    point.y < shape.y + shape.h + margin
  )
}

describe("routeArrow", () => {
  test("a detour never doubles back through its source or destination box", () => {
    const source = rect("contract", 230, 590, 540, 95)
    const target = rect("worker", 40, 435, 295, 105)
    const note: BoardShape = { id: "note", kind: "text", x: 40, y: 560, text: "Orchestrator self-review (Fable died on LiteLLM 24h budget): 4 findings FIXED in 3f6bc15 — prompt↔parser blocker, marker spoof/overwrite, --no-index escape; review posted on PR #3407" }
    const arrow = auto("contract", "worker")
    const route = routeArrow(arrow, [source, target, note, arrow])!
    expect(route).toBeDefined()
    expect(route.length).toBeGreaterThan(0)
    for (let index = 1; index < route.length; index++) {
      const a = route[index - 1]!, b = route[index]!
      for (let step = 0; step <= 100; step++) {
        const t = step / 100
        const point = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }
        for (const box of [source, target]) {
          if (box.kind !== "rect") throw new Error("not a box")
          expect(point.x > box.x && point.x < box.x + box.w && point.y > box.y && point.y < box.y + box.h).toBe(false)
        }
      }
    }
  })

  test("a clear run between two shapes needs no waypoints at all", () => {
    const arrow = auto("a", "b")
    expect(routeArrow(arrow, [a, b, arrow])).toEqual([])
  })

  test("a box in the way is routed around, and no waypoint lands near it", () => {
    const middle = rect("c", 200, -20, 100, 100)
    const arrow = auto("a", "b")
    const route = routeArrow(arrow, [a, b, middle, arrow])!
    expect(route.length).toBeGreaterThan(0)
    for (const point of route) expect(insideInflated(point, middle)).toBe(false)
    /* It leaves a's side square on and meets b's the same way: the first
       and last waypoints are ports, a margin clear of their strokes. */
    expect(route[0]).toEqual({ x: 60 + BOARD_ROUTE_MARGIN_PX, y: 30 })
    expect([
      { x: 400 - BOARD_ROUTE_MARGIN_PX, y: 30 },
      { x: 430, y: -BOARD_ROUTE_MARGIN_PX },
      { x: 430, y: 60 + BOARD_ROUTE_MARGIN_PX },
    ]).toContainEqual(route.at(-1)!)
  })

  test("of the routes that are equally long, the one that turns least wins", () => {
    /* Two shapes on a diagonal with a box on the line between them: every
       monotone staircase is the same length, so only the bend cost decides.
       An L turns once. */
    const far = rect("b", 400, 200, 60, 60)
    const middle = rect("c", 200, 100, 60, 60)
    const arrow = auto("a", "b")
    const route = routeArrow(arrow, [a, far, middle, arrow])!
    expect(bends(route)).toBe(1)
    expect(route).toEqual([
      { x: 76, y: 30 },
      { x: 76, y: 230 },
      { x: 384, y: 230 },
    ])
  })

  test("a crossing is avoided when going round is cheap, and taken when it is not", () => {
    /* c blocks the middle with an equal corridor above and below. */
    const middle = rect("c", 200, -30, 60, 120)
    const arrow = auto("a", "b")
    const below = routeArrow(arrow, [a, b, middle, arrow])!
    expect(below.some((point) => point.y > 90)).toBe(true)

    /* An arrow lying across the lower corridor prices it out; the upper one
       is the same length and free, so the route goes over the top. */
    const across = { id: "cut", kind: "line" as const, from: { x: 230, y: 60 }, to: { x: 230, y: 300 } }
    const above = routeArrow(arrow, [a, b, middle, across, arrow])!
    expect(above.every((point) => point.y < 60)).toBe(true)

    /* Make going round dear — a wall reaching far above — and the route
       crosses the other arrow instead. */
    const wall = rect("c", 200, -400, 60, 490)
    const crossed = routeArrow(arrow, [a, b, wall, across, arrow])!
    expect(crossed.some((point) => point.y > 90)).toBe(true)
  })

  test("a route goes 60 px further round rather than cross an arrow", () => {
    /* c sits a little high: the corridor below is 30 px nearer on each
       side, but an arrow lies across it. Crossing an arrow reads worse than
       a slightly longer way round (BD-26: fixture 05's loop back). */
    const high = rect("c", 200, -45, 60, 120)
    const arrow = auto("a", "b")
    const across = { id: "cut", kind: "line" as const, from: { x: 230, y: 60 }, to: { x: 230, y: 300 } }
    const route = routeArrow(arrow, [a, b, high, across, arrow])!
    expect(route.every((point) => point.y <= 30)).toBe(true)
  })

  test("a free point is the arrow's own end, never a waypoint", () => {
    const middle = rect("c", 200, -20, 100, 100)
    const start = { x: 0, y: 30 }
    const arrow = auto(start, "b")
    const route = routeArrow(arrow, [b, middle, arrow])!
    expect(route.length).toBeGreaterThan(0)
    expect(route[0]).not.toEqual(start)
    for (const point of route) expect(insideInflated(point, middle)).toBe(false)
  })

  test("a shape with nowhere to leave from, a dangling anchor, and too large a board answer nothing", () => {
    const inner = rect("inner", 300, 0, 60, 40)
    const walls = [
      rect("w1", 180, -140, 300, 100),
      rect("w2", 180, 100, 300, 100),
      rect("w3", 160, -140, 40, 340),
      rect("w4", 460, -140, 40, 340),
    ]
    const enclosed = auto("a", "inner")
    expect(routeArrow(enclosed, [a, inner, ...walls, enclosed])).toBeUndefined()

    const dangling = auto("a", "gone")
    expect(routeArrow(dangling, [a, dangling])).toBeUndefined()

    /* Boards are unbounded; past the grid bound the arrow stays straight
       rather than stalling the patch that drew it. */
    const crowd = Array.from({ length: BOARD_ROUTE_MAX_COORDS, }, (_, index) =>
      rect(`m${index}`, 100 + index * 30, 100 + index * 30, 10, 10),
    )
    const arrow = auto("a", "b")
    expect(routeArrow(arrow, [a, b, rect("c", 200, -30, 60, 120), ...crowd, arrow])).toBeUndefined()
  })

  test("the same board routes the same way twice", () => {
    const middle = rect("c", 200, -30, 60, 120)
    const arrow = auto("a", "b")
    const once = routeArrow(arrow, [a, b, middle, arrow])
    const again = routeArrow(arrow, [a, b, middle, arrow])
    expect(again).toEqual(once!)
  })

  /* WB-04: an evidence card is a box to the router — an arrow leaves it
     from a port on its side, and a route goes round one in the way. */
  test("an evidence card anchors an arrow and stands in the way like a box", () => {
    const card: BoardShape = {
      id: "ev",
      kind: "file",
      x: 200,
      y: -20,
      w: 100,
      h: 100,
      source: { machine: "devbox", root: "tend", path: "src/a.ts" },
      range: { from: 1, to: 9 },
    }
    const around = auto("a", "b")
    const route = routeArrow(around, [a, b, card, around])!
    expect(route.length).toBeGreaterThan(0)
    for (const point of route) expect(insideInflated(point, rect("ev", 200, -20, 100, 100))).toBe(false)
    const onto = auto("a", "ev", "aev")
    const straight = routeArrow(onto, [a, card, onto])
    expect(straight).toEqual([])
    const below = rect("c", 100, 10, 40, 40)
    const bent = routeArrow(onto, [a, card, below, onto])!
    expect(bent.at(-1)).toEqual({ x: 200 - BOARD_ROUTE_MARGIN_PX, y: 30 })
  })

  test("free text is an obstacle too", () => {
    const words: BoardShape = { id: "t", kind: "text", x: 180, y: 30, text: "the middle of it all" }
    const arrow = auto("a", "b")
    expect(routeArrow(arrow, [a, b, words, arrow])!.length).toBeGreaterThan(0)
  })
})

describe("routeBoard", () => {
  const middle = rect("c", 200, -20, 100, 100)

  test("only auto arrows are routed, and an unmoved board comes back itself", () => {
    const arrow = auto("a", "b")
    const hand = { id: "hand", kind: "arrow" as const, from: "a", to: "b", points: [{ x: 10, y: 10 }] }
    const board = { revision: 1, shapes: [a, b, middle, arrow, hand] }
    const routed = routeBoard(board)
    expect(routed).not.toBe(board)
    const drawn = routed.shapes.find((shape) => shape.id === "ab")!
    expect(drawn.kind === "arrow" && drawn.points !== undefined).toBe(true)
    /* The author's points are the author's. */
    expect(routed.shapes.find((shape) => shape.id === "hand")).toEqual(hand)
    /* Nothing left to settle: the very same object. */
    expect(routeBoard(routed)).toBe(routed)
  })

  test("a route that clears again drops its points", () => {
    const arrow = auto("a", "b")
    const routed = routeBoard({ revision: 1, shapes: [a, b, middle, arrow] })
    const cleared = routeBoard({ revision: 2, shapes: [a, b, routed.shapes.at(-1)!] })
    expect(cleared.shapes.at(-1)).toEqual({ id: "ab", kind: "arrow", from: "a", to: "b", route: "auto" })
  })

  test("arrows run in stack order, so a later one sees the route the earlier one took", () => {
    /* The first arrow is walled in above and detours below; the second runs
       up past it, and takes a different way once that detour is on the
       board than it would while the first was still straight. */
    const near = rect("b", 250, 0, 60, 60)
    const blocker = rect("c", 120, -30, 60, 120)
    const wall = rect("w", 60, -220, 220, 160)
    const under = rect("p", 0, 120, 60, 60)
    const over = rect("t", 280, -420, 60, 60)
    const first = auto("a", "b", "first")
    const second = auto("p", "t", "second")
    const shapes = [a, near, blocker, wall, under, over, first, second]
    const board = routeBoard({ revision: 1, shapes })
    const drawn = (id: string) => {
      const shape = board.shapes.find((held) => held.id === id)!
      return shape.kind === "arrow" ? shape.points : undefined
    }
    expect(drawn("first")).toEqual(routeArrow(first, shapes)!)
    expect(drawn("second")).not.toEqual(routeArrow(second, shapes)!)
    expect(drawn("second")).toEqual(
      routeArrow(second, board.shapes)!,
    )
  })
})
