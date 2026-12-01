import { expect, test } from "bun:test"

import type { Box } from "../../../transcript/scroll"
import { barBeside } from "./seen"

const meets = (one: Box, other: Box): boolean => one.x < other.x + other.width && other.x < one.x + one.width && one.y < other.y + other.height && other.y < one.y + one.height

test("a bar with no room beside its ring and a card above it keeps its own card's top-right corner, never over the other card", () => {
  const open = { x: 0, y: 56, width: 380, height: 700 }
  const above = { x: 6, y: 100, width: 368, height: 200 }
  const ring = { x: -1, y: 303, width: 382, height: 434 }
  const bar = { width: 320, height: 84 }
  const placed = barBeside(ring, bar, open, [above, ring], 4)
  expect([placed, meets({ x: placed.left, y: placed.top, ...bar }, above)]).toEqual([{ left: 60, top: 303 }, false])
})

test("a bar with no room beside its ring and no card above it stands above the ring, off it", () => {
  const open = { x: 0, y: 56, width: 380, height: 700 }
  const ring = { x: -1, y: 303, width: 382, height: 434 }
  const bar = { width: 320, height: 84 }
  const placed = barBeside(ring, bar, open, [ring], 4)
  expect([placed, meets({ x: placed.left, y: placed.top, ...bar }, ring)]).toEqual([{ left: 60, top: 215 }, false])
})

test("a ring whose top is above the open part puts its bar below it, inside the open part, not at its corner", () => {
  const open = { x: 0, y: 56, width: 380, height: 700 }
  const ring = { x: -1, y: 13, width: 382, height: 434 }
  const bar = { width: 320, height: 84 }
  expect(barBeside(ring, bar, open, [ring], 4)).toEqual({ left: 60, top: 451 })
})
