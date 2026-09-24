import { describe, expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { join } from "node:path"

import { boardArrowRoute, type BoardPoint, type BoardRecord, type BoardShape } from "./board-geometry"
import { arrowHeadPoints, boardLineDrawing } from "./board-line-ends"
import {
  BOARD_ROUTE_CHANNEL_PX,
  BOARD_ROUTE_HEAD_GAP_PX,
  BOARD_ROUTE_MARGIN_PX,
  BOARD_ROUTE_MAX_COORDS,
  routeArrow,
  routeBoard,
  type BoardRouteStats,
} from "./board-route"
import { scoreDrawing } from "./drawing-scorecard"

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

describe("the ends on a routed arrow (BD-58)", () => {
  test("the shaft stops at the base of a hollow head, off the box's side, and the router leaves the head room", () => {
    const shapes: BoardShape[] = [a, b, { ...auto("a", "b"), toHead: "triangle", fromHead: "diamond" }]
    const board = routeBoard({ revision: 1, shapes })
    const arrow = board.shapes[2] as Extract<BoardShape, { kind: "arrow" }>
    expect(arrow).toMatchObject({ toHead: "triangle", fromHead: "diamond" })
    const route = boardArrowRoute(arrow, new Map(board.shapes.map((shape) => [shape.id, shape])))!
    const drawing = boardLineDrawing(arrow, route)
    /* The route itself still reaches both boxes' sides. */
    expect(route[0]!.x).toBe(60)
    expect(route.at(-1)!.x).toBe(400)
    /* The shaft ends 12 short of b's side and starts 16 clear of a's. */
    expect(drawing.shaft.at(-1)!.x).toBe(388)
    expect(drawing.shaft[0]!.x).toBe(76)
    expect(drawing.to?.base).toEqual({ x: 388, y: 30 })
    expect(drawing.from?.base).toEqual({ x: 76, y: 30 })
  })

  test("on bent routes every head lies on its last straight leg: the stem the router keeps is room for the longest head, at either end", () => {
    /* Each head at each end, on arrows forced around a wall: the head's
       whole outline — its base included — stands on the straight leg into
       its tip, never across a rounded bend. (The open arrow at `to` is
       today's drawing and rounds as it always has.) */
    let checked = 0
    for (const head of ["triangle", "diamond", "filled-diamond"] as const) {
      for (const [wallY, wallH] of [[-40, 140], [-100, 150], [-20, 200]] as const) {
        const wall = rect("wall", 150, wallY, 40, wallH)
        const shapes: BoardShape[] = [a, b, wall, { ...auto("a", "b"), fromHead: head, toHead: head }]
        const board = routeBoard({ revision: 1, shapes })
        const arrow = board.shapes[3] as Extract<BoardShape, { kind: "arrow" }>
        const route = boardArrowRoute(arrow, new Map(board.shapes.map((shape) => [shape.id, shape])))!
        expect(bends(route)).toBeGreaterThan(0)
        const drawing = boardLineDrawing(arrow, route)
        for (const [outline, tip, before] of [[drawing.to!, route.at(-1)!, route.at(-2)!], [drawing.from!, route[0]!, route[1]!]] as const) {
          const leg = Math.hypot(tip.x - before.x, tip.y - before.y)
          /* How far back along the leg the outline reaches from its tip. */
          const reach = Math.max(...outline.points.map((point) => ((tip.x - point.x) * (tip.x - before.x) + (tip.y - point.y) * (tip.y - before.y)) / leg))
          expect({ head, wallY, leg, fits: reach <= leg + 1e-6 }).toEqual({ head, wallY, leg, fits: true })
          checked += 1
        }
      }
    }
    expect(checked).toBe(18)
  })

  test("ends that wear a diamond on one side of a box stand far enough apart for their heads not to touch; today's heads keep the channel", () => {
    /* Two arrows routed around a wall and one straight shaft all end on
       the hub's left side. */
    const shapes = (head?: "diamond"): BoardShape[] => [
      rect("hub", 400, 100, 120, 60), rect("wall", 200, -100, 30, 180), rect("s", 0, 110, 60, 40),
      rect("s0", 0, -60, 60, 40), rect("s1", 0, 0, 60, 40),
      ...["s0", "s1", "s"].map((from, index): BoardShape => ({ ...auto(from, "hub", `e${index}`), ...(head === undefined ? {} : { toHead: head }) })),
    ]
    const ends = (board: BoardRecord) => {
      const byId = new Map(board.shapes.map((shape) => [shape.id, shape]))
      return board.shapes.filter((shape) => shape.kind === "arrow").map((shape) => boardArrowRoute(shape as Extract<BoardShape, { kind: "arrow" }>, byId)!.at(-1)!)
    }
    const today = ends(routeBoard({ revision: 1, shapes: shapes() }))
    expect(today.map((end) => [end.x, Math.round(end.y)])).toEqual([[400, 110], [400, 120], [400, 130]])
    const dressed = ends(routeBoard({ revision: 1, shapes: shapes("diamond") }))
    const ys = dressed.map((end) => end.y).sort((p, q) => p - q)
    expect(dressed.every((end) => end.x === 400)).toBe(true)
    for (let index = 1; index < ys.length; index += 1) {
      expect(ys[index]! - ys[index - 1]!).toBeGreaterThanOrEqual(10 + BOARD_ROUTE_HEAD_GAP_PX)
    }
  })

  test("a bent route's head follows its last leg and its shaft is cut back along the polyline", () => {
    const wall = rect("wall", 150, -40, 40, 140)
    const shapes: BoardShape[] = [a, b, wall, { ...auto("a", "b"), toHead: "diamond" }]
    const board = routeBoard({ revision: 1, shapes })
    const arrow = board.shapes[3] as Extract<BoardShape, { kind: "arrow" }>
    expect(arrow.points?.length).toBeGreaterThan(0)
    const route = boardArrowRoute(arrow, new Map(board.shapes.map((shape) => [shape.id, shape])))!
    const drawing = boardLineDrawing(arrow, route)
    const tip = route.at(-1)!
    const last = drawing.shaft.at(-1)!
    expect(Math.hypot(tip.x - last.x, tip.y - last.y)).toBeCloseTo(16, 6)
    expect(drawing.to?.points[0]).toEqual(tip)
  })
})

describe("routeBoard", () => {
  test("parallel labelled return loops leave a readable branch label on the routed lifecycle", () => {
    const stored = JSON.parse(readFileSync(join(import.meta.dir, "drawing-scorecard-fixtures/13-worker-lifecycle.json"), "utf8")) as BoardRecord
    const routed = routeBoard(stored)
    expect(scoreDrawing(routed).strays).toBe(0)
    expect(scoreDrawing(routed).crossings).toBe(0)
    expect(scoreDrawing(routed).through).toBe(0)
  })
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

/* ————— BD-28: ports along a side, and channels of their own ————— */

const segmentsOf = (route: readonly BoardPoint[]) =>
  route.slice(1).map((to, index) => [route[index]!, to] as const)

const properlyCross = (a: BoardPoint, b: BoardPoint, c: BoardPoint, d: BoardPoint): boolean => {
  const side = (p: BoardPoint, q: BoardPoint, r: BoardPoint) => (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x)
  const d1 = side(a, b, c), d2 = side(a, b, d), d3 = side(c, d, a), d4 = side(c, d, b)
  return ((d1 > 1e-6 && d2 < -1e-6) || (d1 < -1e-6 && d2 > 1e-6)) && ((d3 > 1e-6 && d4 < -1e-6) || (d3 < -1e-6 && d4 > 1e-6))
}

/** Each arrow as the canvas paints it: clipped ends, then its waypoints. */
const painted = (board: BoardRecord): Map<string, BoardPoint[]> => {
  const byId = new Map(board.shapes.map((shape) => [shape.id, shape]))
  return new Map(board.shapes.flatMap((shape) =>
    shape.kind === "arrow" ? [[shape.id, [boardArrowRoute(shape, byId)![0]!, ...(shape.points ?? []), boardArrowRoute(shape, byId)!.at(-1)!]] as const] : []))
}

/** The least distance between two parallel runs of two routes that overlap
 *  along their length, or Infinity when no run of one lies beside the other. */
const closestParallel = (one: readonly BoardPoint[], other: readonly BoardPoint[]): number => {
  let closest = Number.POSITIVE_INFINITY
  for (const [a, b] of segmentsOf(one)) for (const [c, d] of segmentsOf(other)) {
    const overlap = (p0: number, p1: number, q0: number, q1: number) =>
      Math.min(Math.max(p0, p1), Math.max(q0, q1)) - Math.max(Math.min(p0, p1), Math.min(q0, q1))
    if (a.y === b.y && c.y === d.y && overlap(a.x, b.x, c.x, d.x) > 1) closest = Math.min(closest, Math.abs(a.y - c.y))
    if (a.x === b.x && c.x === d.x && overlap(a.y, b.y, c.y, d.y) > 1) closest = Math.min(closest, Math.abs(a.x - c.x))
  }
  return closest
}

describe("ports and channels (BD-28)", () => {
  test("three arrows into one side land at three distinct points, ordered so they do not cross", () => {
    /* t is walled in on three sides, so all three arrows come in on its
       left: the one level with it straight, the ones from far above and
       below routed round the walls. Before BD-28 all three landed on the
       side's midpoint. */
    const shapes: BoardShape[] = [
      rect("t", 400, 100, 60, 120),
      rect("top", 380, 70, 120, 20), rect("right", 470, 80, 20, 160), rect("bottom", 380, 230, 120, 20),
      rect("s1", 0, -200, 60, 60), rect("s2", 0, 130, 60, 60), rect("s3", 0, 460, 60, 60),
      auto("s1", "t", "a1"), auto("s2", "t", "a2"), auto("s3", "t", "a3"),
    ]
    const routes = painted(routeBoard({ revision: 1, shapes }))
    const heads = ["a1", "a2", "a3"].map((id) => routes.get(id)!.at(-1)!)
    for (const head of heads) expect(head.x).toBe(400)
    expect(new Set(heads.map((head) => head.y)).size).toBe(3)
    /* In the order their sources stand, so none crosses another. */
    expect(heads[0]!.y).toBeLessThan(heads[1]!.y)
    expect(heads[1]!.y).toBeLessThan(heads[2]!.y)
    for (const head of heads) expect(head.y > 100 && head.y < 220).toBe(true)
    const ids = [...routes.keys()]
    for (const [index, id] of ids.entries()) for (const other of ids.slice(index + 1)) {
      const crossings = segmentsOf(routes.get(id)!).flatMap(([a, b]) => segmentsOf(routes.get(other)!).filter(([c, d]) => properlyCross(a, b, c, d)))
      expect({ id, other, crossings: crossings.length }).toEqual({ id, other, crossings: 0 })
    }
  })

  test("an end leaving a side where another arrow arrives takes its own point on it", () => {
    /* Fixture 09's outer children: the fan's head and the join's tail both
       used the side's midpoint, so one shaft read as two-way. */
    const shapes: BoardShape[] = [
      rect("plan", 300, 0, 120, 44), rect("docs", 0, 100, 96, 44), rect("ship", 300, 200, 120, 44),
      rect("mid", 150, 60, 100, 130),
      auto("plan", "docs", "fan"), auto("docs", "ship", "join"),
    ]
    const routes = painted(routeBoard({ revision: 1, shapes }))
    const head = routes.get("fan")!.at(-1)!
    const tail = routes.get("join")![0]!
    expect(Math.hypot(head.x - tail.x, head.y - tail.y)).toBeGreaterThanOrEqual(BOARD_ROUTE_CHANNEL_PX)
  })

  test("two elbows that meet end to end on one line take channels of their own", () => {
    /* The fan's leg down to docs and the join's leg down from it ran on
       one vertical, 14 px apart end to end: one trunk with two hooks. */
    const shapes: BoardShape[] = [
      rect("plan", 300, 0, 120, 44), rect("docs", 0, 100, 96, 44), rect("ship", 300, 200, 120, 44),
      rect("mid", 150, 60, 100, 130),
      auto("plan", "docs", "fan"), auto("docs", "ship", "join"),
    ]
    const routes = painted(routeBoard({ revision: 1, shapes }))
    const vertical = (id: string) => segmentsOf(routes.get(id)!).find(([p, q]) => p.x === q.x && Math.abs(q.y - p.y) > 40)!
    const [fan, join] = [vertical("fan"), vertical("join")]
    expect(Math.abs(fan[0].x - join[0].x)).toBeGreaterThanOrEqual(BOARD_ROUTE_CHANNEL_PX)
  })

  test("setting those elbows apart never shortens the leg into a head, on either side", () => {
    /* The fan came into docs from the inner of the two channels, 12 px
       out: the corner took half of that and the head was drawn across the
       bend. Mirrored, into notes, it had the outer one. Either side, the
       head's leg is at least the stem the router gives every end. */
    const shapes: BoardShape[] = [
      rect("plan", 300, 0, 120, 44), rect("ship", 300, 200, 120, 44),
      rect("docs", 0, 100, 96, 44), rect("mid", 150, 60, 100, 130),
      rect("notes", 624, 100, 96, 44), rect("mid2", 470, 60, 100, 130),
      auto("plan", "docs", "fan"), auto("docs", "ship", "join"),
      auto("plan", "notes", "fan2"), auto("notes", "ship", "join2"),
    ]
    const routes = painted(routeBoard({ revision: 1, shapes }))
    const intoHead = (id: string) => {
      const [tip, ...before] = [...routes.get(id)!].reverse()
      const corner = before.find((point) => Math.hypot(point.x - tip!.x, point.y - tip!.y) > 1e-6)!
      return Math.hypot(tip!.x - corner.x, tip!.y - corner.y)
    }
    expect(intoHead("fan")).toBeGreaterThanOrEqual(BOARD_ROUTE_MARGIN_PX)
    expect(intoHead("fan2")).toBeGreaterThanOrEqual(BOARD_ROUTE_MARGIN_PX)
    expect(intoHead("fan")).toBe(intoHead("fan2"))
    const vertical = (id: string) => segmentsOf(routes.get(id)!).find(([p, q]) => p.x === q.x && Math.abs(q.y - p.y) > 40)!
    expect(Math.abs(vertical("fan")[0].x - vertical("join")[0].x)).toBeGreaterThanOrEqual(BOARD_ROUTE_CHANNEL_PX)
    expect(Math.abs(vertical("fan2")[0].x - vertical("join2")[0].x)).toBeGreaterThanOrEqual(BOARD_ROUTE_CHANNEL_PX)
  })

  test("two arrows through the same corridor run at least 8 px apart", () => {
    /* The gap between the walls leaves one grid line, so both routes take
       it; the nudge sets them a channel apart. */
    const shapes: BoardShape[] = [
      rect("top", 200, -300, 40, 300), rect("bottom", 200, 32, 40, 300),
      rect("a", 0, -100, 60, 60), rect("b", 400, -100, 60, 60), rect("c", 0, 100, 60, 60), rect("d", 400, 100, 60, 60),
      auto("a", "b", "ab"), auto("c", "d", "cd"),
    ]
    const routes = painted(routeBoard({ revision: 1, shapes }))
    const through = (route: readonly BoardPoint[]) =>
      segmentsOf(route).filter(([p, q]) => p.y === q.y && Math.min(p.x, q.x) < 200 && Math.max(p.x, q.x) > 240)
    expect(through(routes.get("ab")!).length).toBe(1)
    expect(through(routes.get("cd")!).length).toBe(1)
    expect(closestParallel(routes.get("ab")!, routes.get("cd")!)).toBeGreaterThanOrEqual(BOARD_ROUTE_CHANNEL_PX)
  })

  test("A → B and B → A between the same boxes do not overlap, straight or routed", () => {
    const straight = painted(routeBoard({ revision: 1, shapes: [a, b, auto("a", "b", "ab"), auto("b", "a", "ba")] }))
    const [go, back] = [straight.get("ab")!, straight.get("ba")!]
    /* Two parallel shafts a channel apart, each still straight. */
    expect(go.every((point) => point.y === go[0]!.y)).toBe(true)
    expect(back.every((point) => point.y === back[0]!.y)).toBe(true)
    expect(Math.abs(go[0]!.y - back[0]!.y)).toBe(BOARD_ROUTE_CHANNEL_PX)
    /* Each head lands clear of the other's tail. */
    expect(Math.hypot(go.at(-1)!.x - back[0]!.x, go.at(-1)!.y - back[0]!.y)).toBeGreaterThanOrEqual(BOARD_ROUTE_CHANNEL_PX)

    const middle = rect("c", 150, -20, 100, 100)
    const routed = painted(routeBoard({ revision: 1, shapes: [a, b, middle, auto("a", "b", "ab"), auto("b", "a", "ba")] }))
    expect(closestParallel(routed.get("ab")!, routed.get("ba")!)).toBeGreaterThanOrEqual(BOARD_ROUTE_CHANNEL_PX)
    expect(routed.get("ab")!.at(-1)).not.toEqual(routed.get("ba")![0])
  })

  test("a straight shaft keeps its side's place, and the routed ends either side of it are spread around it", () => {
    /* As in the three-arrow test, t is walled in and every arrow comes in
       on its left, but s2's straight shaft now leaves above the side's
       middle, at 152. It used to be counted into a slot it never moved to:
       s1's port took the middle one, 160, eight pixels from it. Now the
       shaft splits the side, and each routed end is spread over its part. */
    const shapes: BoardShape[] = [
      rect("t", 400, 100, 60, 120),
      rect("top", 380, 70, 120, 20), rect("right", 470, 80, 20, 160), rect("bottom", 380, 230, 120, 20),
      rect("s1", 0, -200, 60, 60), rect("s2", 0, 23, 60, 60), rect("s3", 0, 460, 60, 60),
      auto("s1", "t", "a1"), auto("s2", "t", "a2"), auto("s3", "t", "a3"),
    ]
    const board = routeBoard({ revision: 1, shapes })
    const routes = painted(board)
    expect(board.shapes.find((shape) => shape.id === "a2")).not.toHaveProperty("points")
    const straightAt = routes.get("a2")!.at(-1)!
    expect(straightAt.x).toBe(400)
    const heads = ["a1", "a3"].map((id) => routes.get(id)!.at(-1)!)
    for (const head of heads) expect(head.x).toBe(400)
    const along = [straightAt.y, ...heads.map((head) => head.y)].sort((p, q) => p - q)
    /* Three points on the side, each a third or so of what is left apart. */
    expect(along[1]! - along[0]!).toBeGreaterThanOrEqual(2 * BOARD_ROUTE_CHANNEL_PX)
    expect(along[2]! - along[1]!).toBeGreaterThanOrEqual(2 * BOARD_ROUTE_CHANNEL_PX)
    const crossings = segmentsOf(routes.get("a1")!).flatMap(([a, b]) => segmentsOf(routes.get("a3")!).filter(([c, d]) => properlyCross(a, b, c, d)))
    expect(crossings.length).toBe(0)
  })

  test("a routed end never lands where a straight shaft a hair off level leaves the same side, nor runs along it", () => {
    /* The review's board: e8 runs straight out of b4's left side, a pixel
       off level. e9's head used to land on e8's tail, 0.06 px away, and
       its last leg ran along e8's shaft. */
    const shapes: BoardShape[] = [
      rect("b0", 132, 62, 74, 57), rect("b2", 674, 164, 89, 48), rect("b4", 686, 65, 70, 53),
      { id: "b6", kind: "diamond", x: 531, y: 239, w: 118, h: 53 },
      auto("b4", "b0", "e8"), auto("b6", "b4", "e9"), auto("b4", "b6", "e10"),
    ]
    const routes = painted(routeBoard({ revision: 1, shapes }))
    const tail = routes.get("e8")![0]!
    const head = routes.get("e9")!.at(-1)!
    expect(Math.hypot(head.x - tail.x, head.y - tail.y)).toBeGreaterThanOrEqual(BOARD_ROUTE_CHANNEL_PX)
    const [p0, p1] = [tail, routes.get("e8")!.at(-1)!]
    const fromShaft = (p: BoardPoint) => {
      const dx = p1.x - p0.x, dy = p1.y - p0.y
      const t = Math.max(0, Math.min(1, ((p.x - p0.x) * dx + (p.y - p0.y) * dy) / (dx * dx + dy * dy)))
      return Math.hypot(p.x - (p0.x + t * dx), p.y - (p0.y + t * dy))
    }
    /* No stretch of e9 longer than a pixel or two lies within a channel of e8. */
    for (const [p, q] of segmentsOf(routes.get("e9")!)) {
      const steps = Math.ceil(Math.hypot(q.x - p.x, q.y - p.y))
      let run = 0
      for (let step = 0; step <= steps; step += 1) {
        const at = { x: p.x + ((q.x - p.x) * step) / steps, y: p.y + ((q.y - p.y) * step) / steps }
        run = fromShaft(at) < BOARD_ROUTE_CHANNEL_PX - 1e-6 ? run + 1 : 0
        expect(run).toBeLessThanOrEqual(2)
      }
    }
  })

  test("a shaft a pixel off level is run along no more than a level one is", () => {
    /* The way round below c is taken by a line: level, or a pixel off it.
       Either way the route goes round above rather than run along it. */
    const c = rect("c", 150, -20, 100, 100)
    const arrow = auto("a", "b")
    for (const tilt of [0, 1, -1]) {
      const line: BoardShape = { id: "l", kind: "line", from: { x: 90, y: 96 }, to: { x: 310, y: 96 + tilt } }
      const route = routeArrow(arrow, [a, b, c, line, arrow])!
      expect({ tilt, above: route.every((point) => point.y <= 30) }).toEqual({ tilt, above: true })
    }
  })

  test("the nudge sets a run a channel clear of a straight shaft a pixel off level", () => {
    /* A gap between two walls leaves one corridor. A straight line runs
       through it a pixel off level, and the routed arrow has to take it
       too: the nudge moves the route, never the line, a channel apart. */
    const walls: BoardShape[] = [rect("top", 200, -300, 40, 300), rect("bottom", 200, 32, 40, 300)]
    for (const tilt of [0, 1]) {
      const line: BoardShape = { id: "l", kind: "line", from: { x: 120, y: 16 }, to: { x: 320, y: 16 + tilt } }
      const shapes: BoardShape[] = [...walls, rect("c", 0, 100, 60, 60), rect("d", 400, 100, 60, 60), line, auto("c", "d", "cd")]
      const route = painted(routeBoard({ revision: 1, shapes })).get("cd")!
      const through = segmentsOf(route).filter(([p, q]) => p.y === q.y && Math.min(p.x, q.x) < 200 && Math.max(p.x, q.x) > 240)
      expect(through.length).toBe(1)
      const across = Math.min(Math.abs(through[0]![0].y - 16), Math.abs(through[0]![0].y - 16 - tilt))
      expect({ tilt, apart: across >= BOARD_ROUTE_CHANNEL_PX / 2 + tilt }).toEqual({ tilt, apart: true })
    }
  })

  test("an offset pair into an ellipse or a diamond points each head along its own shaft, at its target", () => {
    /* The pair's points sit on the outlines. Rounded to hundredths, the
       painted end was clipped again a thousandth of a pixel off that point,
       and the head followed that sliver instead of the shaft: into an
       ellipse it pointed backwards. `boardArrowRoute` clips exactly as the
       canvas does; tooling/visual/src/board-canvas-heads.test.ts asks the
       canvas itself. */
    const kinds = ["rect", "ellipse", "diamond"] as const
    for (const from of kinds) for (const to of kinds) for (let dy = 0; dy < 200; dy += 37) {
      const shapes: BoardShape[] = [
        { id: "a", kind: from, x: 0, y: 0, w: 100, h: 60 }, { id: "b", kind: to, x: 300, y: dy, w: 90, h: 50 },
        auto("a", "b", "ab"), auto("b", "a", "ba"),
      ]
      const board = routeBoard({ revision: 1, shapes })
      const byId = new Map(board.shapes.map((shape) => [shape.id, shape]))
      for (const id of ["ab", "ba"]) {
        const arrow = byId.get(id)!
        if (arrow.kind !== "arrow") throw new Error("an arrow")
        const [start, end] = arrow.points!
        const shaft = Math.atan2(end!.y - start!.y, end!.x - start!.x)
        const [left, tip, right] = arrowHeadPoints(boardArrowRoute(arrow, byId)!)
        const head = Math.atan2(tip!.y - (left!.y + right!.y) / 2, tip!.x - (left!.x + right!.x) / 2)
        const off = Math.abs((((head - shaft) * 180) / Math.PI + 540) % 360 - 180)
        expect({ from, to, dy, id, off: off < 1 }).toEqual({ from, to, dy, id, off: true })
      }
    }
  })

  test("routing a routed board changes nothing: the routes come from the boxes, never from the routes stored before", () => {
    const shapes: BoardShape[] = [
      rect("top", 200, -300, 40, 300), rect("bottom", 200, 32, 40, 300),
      rect("a", 0, -100, 60, 60), rect("b", 400, -100, 60, 60), rect("c", 0, 100, 60, 60), rect("d", 400, 100, 60, 60),
      auto("a", "b", "ab"), auto("c", "d", "cd"), auto("b", "a", "ba"),
    ]
    const once = routeBoard({ revision: 1, shapes })
    expect(routeBoard(once)).toBe(once)
    /* A stale route is thrown away, not steered around. */
    const stale = { ...once, shapes: once.shapes.map((shape) => (shape.id === "ab" ? { ...shape, points: [{ x: 76, y: -500 }] } : shape)) }
    expect(routeBoard(stale).shapes).toEqual(once.shapes)
  })

  test("routing the 133-shape board stays within the router's cap, and searches no more than it did before", () => {
    /* The audit's timing board (timing.ts): a 60-node flowchart with a loop
       back every fourth step, drawn through tend/kit. Before BD-28 the
       router ran 14 searches and expanded 266 grid states for it. Every
       loop still routes (none is refused by the grid bound), each arrow
       searches at most twice (once more when its port moved), and the
       search expands no more states than before. */
    const big = JSON.parse(readFileSync(join(import.meta.dir, "board-route-133-shapes.json"), "utf8")) as BoardRecord
    expect(big.shapes.length).toBe(133)
    const bare = { ...big, shapes: big.shapes.map((shape) => {
      if (shape.kind !== "arrow") return shape
      const { points: _points, ...rest } = shape
      return rest
    }) }
    const stats: BoardRouteStats = { searches: 0, expansions: 0 }
    const routed = routeBoard(bare, stats)
    const loops = routed.shapes.filter((shape) => shape.kind === "arrow" && shape.points !== undefined)
    expect(loops.length).toBe(14)
    expect(stats.searches).toBeLessThanOrEqual(loops.length * 2)
    expect(stats.expansions).toBeLessThanOrEqual(266)
    expect(routed.shapes).toEqual(big.shapes)
  })
})
