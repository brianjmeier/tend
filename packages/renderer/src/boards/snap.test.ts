import { describe, expect, test } from "bun:test"

import { snapBounds, snapPoint, snapTargets } from "./snap"

const rank = { id: "rank", x: 200, y: 100, w: 100, h: 80 }

describe("board alignment snapping", () => {
  test("uses six screen pixels at every zoom and returns finite guide segments", () => {
    const moving = { x: 103, y: 97, w: 100, h: 80 }
    const atOne = snapBounds(moving, [rank], 1)
    expect(atOne.delta).toEqual({ x: -3, y: 3 })
    expect(atOne.guides).toEqual([
      { axis: "x", at: 200, from: 100, to: 180 },
      { axis: "y", at: 100, from: 100, to: 300 },
    ])
    expect(snapBounds(moving, [rank], 2).delta).toEqual({ x: -3, y: 3 })
    expect(snapBounds({ ...moving, x: 103.1 }, [rank], 2).delta.x).toBe(0)
    expect(snapBounds({ ...moving, x: 109 }, [rank], 0.5).delta.x).toBe(-9)
  })

  test("takes the nearest line per axis, ignores moving shapes, and bypasses both axes", () => {
    const moving = { x: 104, y: 96, w: 100, h: 80 }
    const nearer = { id: "near", x: 101, y: 106, w: 100, h: 80 }
    const far = { id: "far", x: 100, y: 100, w: 100, h: 80 }
    expect(snapBounds(moving, [far, nearer], 1).delta).toEqual({ x: -3, y: 4 })
    expect(snapBounds(moving, [far, nearer], 1, new Set(["near"])).delta).toEqual({ x: -4, y: 4 })
    expect(snapBounds(moving, [far, nearer], 1, new Set(), true)).toEqual({ delta: { x: 0, y: 0 }, guides: [] })
  })

  test("a moving corner snaps independently to other shapes' edge or centre lines", () => {
    const moving = { x: 20, y: 20, w: 176, h: 76 }
    const snap = snapPoint({ x: 196, y: 96 }, moving, [rank], 1)
    expect(snap.delta).toEqual({ x: 4, y: 4 })
    expect(snap.guides.map((guide) => [guide.axis, guide.at])).toEqual([["x", 200], ["y", 100]])
    expect(snapPoint({ x: 196, y: 96 }, moving, [rank], 2).delta).toEqual({ x: 0, y: 0 })
  })

  test("candidate bounds include boxes, free text, paths and explicit lines", () => {
    expect(snapTargets([
      { id: "box", kind: "rect", x: 1, y: 2, w: 3, h: 4 },
      { id: "path", kind: "path", points: [{ x: 9, y: 8 }, { x: 11, y: 12 }] },
      { id: "line", kind: "line", from: { x: 20, y: 30 }, to: { x: 40, y: 50 } },
    ])).toEqual([
      { id: "box", x: 1, y: 2, w: 3, h: 4 },
      { id: "path", x: 9, y: 8, w: 2, h: 4 },
      { id: "line", x: 20, y: 30, w: 20, h: 20 },
    ])
  })
})
