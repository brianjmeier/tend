import { describe, expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { join } from "node:path"

import { boardArrowRoute, type BoardPoint, type BoardRecord, type BoardShape } from "./board-geometry"
import {
  BOARD_ROUTE_CHANNEL_PX,
  BOARD_ROUTE_MARGIN_PX,
  BOARD_ROUTE_MAX_COORDS,
  routeArrow,
  routeBoard,
  type BoardRouteStats,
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
