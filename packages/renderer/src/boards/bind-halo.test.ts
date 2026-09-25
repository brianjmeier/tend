import { expect, test } from "bun:test"

import { strokeHaloOf } from "./bind-halo"

test("a bind halo follows a diagonal line and a zigzag path, with a three-pixel gap and two-pixel ring at either zoom", () => {
  const diagonal = { id: "diagonal", kind: "line" as const, from: { x: 460, y: 180 }, to: { x: 540, y: 260 } }
  const zigzag = { id: "zigzag", kind: "path" as const, points: [{ x: 460, y: 300 }, { x: 500, y: 340 }, { x: 540, y: 300 }], width: 2.5 }
  for (const scale of [0.5, 2]) {
    for (const [shape, route, expected, ink] of [
      [diagonal, [diagonal.from, diagonal.to], "460,180 540,260", 1.5],
      [zigzag, undefined, "460,300 500,340 540,300", 2.5],
    ] as const) {
      const halo = strokeHaloOf(shape, route, scale)!
      expect(halo.parts[0]).toBe(expected)
      expect((halo.cutWidth - ink) * scale / 2).toBeCloseTo(3, 6)
      expect((halo.ringWidth - halo.cutWidth) * scale / 2).toBeCloseTo(2, 6)
      expect(halo.mask.x).toBeLessThan(460)
      expect(halo.mask.y).toBeLessThan(shape.kind === "line" ? 180 : 300)
    }
  }
})

test("an arrow's halo follows its shaft and open head, rather than a bounding rectangle", () => {
  const arrow = { id: "arrow", kind: "arrow" as const, from: { x: 0, y: 0 }, to: { x: 100, y: 0 } }
  const halo = strokeHaloOf(arrow, [arrow.from, arrow.to], 1)!
  expect(halo.parts).toEqual(["0,0 100,0", "91,4 100,0 91,-4"])
  expect(halo.mask.y).toBeLessThan(-4)
})

test("a bind halo follows both closed heads and the shortened shaft they actually draw", () => {
  const arrow = { id: "closed", kind: "arrow" as const, from: { x: 0, y: 0 }, to: { x: 100, y: 0 }, fromHead: "triangle" as const, toHead: "diamond" as const }
  const halo = strokeHaloOf(arrow, [arrow.from, arrow.to], 1)!
  expect(halo.parts).toEqual([
    "12,0 84,0",
    "0,0 12,5 12,-5 0,0",
    "100,0 92,-5 84,0 92,5 100,0",
  ])
  expect(halo.mask.x).toBeLessThan(0)
  expect(halo.mask.x + halo.mask.w).toBeGreaterThan(100)
})
