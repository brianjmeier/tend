import { expect, test } from "bun:test"
import { arrowRoute } from "../../../packages/renderer/src/boards/BoardCanvas"
import { boardArrowRoute, type BoardPoint, type BoardShape } from "../../../packages/boards/src/board-geometry"
import { arrowHeadPoints } from "../../../packages/boards/src/board-line-ends"
import { routeBoard } from "../../../packages/boards/src/board-route"

/**
 * What the router stores, as the canvas people look at paints it. The
 * router lives in packages/boards and the canvas clips an arrow's ends with
 * its own code, so the heads are asked of the canvas's `arrowRoute` itself:
 * a head that follows its shaft in `boardArrowRoute` alone proves nothing
 * about the screen.
 */

const auto = (from: string, to: string, id: string): BoardShape => ({ id, kind: "arrow", from, to, route: "auto" })
const angle = (from: BoardPoint, to: BoardPoint) => Math.atan2(to.y - from.y, to.x - from.x)
const degreesApart = (a: number, b: number) => Math.abs((((a - b) * 180) / Math.PI + 540) % 360 - 180)

/** Where the painted head points: from the middle of its barbs to its tip. */
const headOf = (route: readonly BoardPoint[]): number => {
  const [left, tip, right] = arrowHeadPoints(route)
  return angle({ x: (left!.x + right!.x) / 2, y: (left!.y + right!.y) / 2 }, tip!)
}

test("an offset pair into a rect, an ellipse or a diamond: the canvas points each head along its own shaft", () => {
  /* The pair's points used to be rounded to hundredths; the canvas clipped
     each end again toward that point, a thousandth of a pixel off it, and
     drew the head along the sliver: into an ellipse, backwards. */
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
      const off = degreesApart(headOf(arrowRoute(arrow, byId)!), angle(start!, end!))
      expect({ from, to, dy, id, off: off < 1 }).toEqual({ from, to, dy, id, off: true })
    }
  }
})

test("on seeded boards of mixed boxes, every routed head on the canvas follows the shaft into it, as the image's does", () => {
  /* 60 boards of six boxes and seven arrows, some of them pairs. The shaft
     is the route's last run at least two pixels long; the canvas's route and
     `boardArrowRoute`, which the image and the scorecard read, agree. */
  let seed = 7
  const next = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648
  const kinds = ["rect", "ellipse", "diamond"] as const
  let pairs = 0
  for (let board = 0; board < 60; board += 1) {
    const boxes: Extract<BoardShape, { kind: "rect" | "ellipse" | "diamond" }>[] = []
    while (boxes.length < 6) {
      const w = 80 + Math.floor(next() * 80), h = 40 + Math.floor(next() * 50)
      const x = Math.floor(next() * 700), y = Math.floor(next() * 500)
      if (boxes.some((o) => x < o.x + o.w + 30 && o.x < x + w + 30 && y < o.y + o.h + 30 && o.y < y + h + 30)) continue
      boxes.push({ id: `n${boxes.length}`, kind: kinds[Math.floor(next() * 3)]!, x, y, w, h })
    }
    const arrows: BoardShape[] = []
    for (let index = 0; index < 7; index += 1) {
      const from = Math.floor(next() * 6)
      const to = (from + 1 + Math.floor(next() * 5)) % 6
      arrows.push(auto(`n${from}`, `n${to}`, `e${index}`))
      if (next() < 0.4 && index < 6) { index += 1; arrows.push(auto(`n${to}`, `n${from}`, `e${index}`)) }
    }
    const routed = routeBoard({ revision: 1, shapes: [...boxes, ...arrows] })
    const byId = new Map(routed.shapes.map((shape) => [shape.id, shape]))
    for (const arrow of routed.shapes) {
      if (arrow.kind !== "arrow" || arrow.points === undefined) continue
      if (arrow.points.length === 2) pairs += 1
      const canvas = arrowRoute(arrow, byId)!
      const image = boardArrowRoute(arrow, byId)!
      expect(canvas).toEqual(image)
      const tip = canvas.at(-1)!
      const shaftFrom = [...canvas].reverse().find((point) => Math.hypot(point.x - tip.x, point.y - tip.y) >= 2)!
      const off = degreesApart(headOf(canvas), angle(shaftFrom, tip))
      expect({ board, id: arrow.id, off: off < 5 }).toEqual({ board, id: arrow.id, off: true })
    }
  }
  expect(pairs).toBeGreaterThan(50)
})
