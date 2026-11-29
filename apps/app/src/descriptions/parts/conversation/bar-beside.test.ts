import { expect, test } from "bun:test"

import { barBeside } from "./seen"

test("a bar with no room beside its card, above it or below it stands at its own card's top-right corner inside the open part, never over the card above", () => {
  const open = { x: 0, y: 56, width: 380, height: 700 }
  const above = { x: 6, y: 100, width: 368, height: 200 }
  const card = { x: 6, y: 310, width: 368, height: 420 }
  const bar = { width: 320, height: 84 }
  expect(barBeside(card, bar, open, [above, card], 4)).toEqual({ left: 374 - 320, top: 310 })
  expect(barBeside({ ...card, y: 20 }, bar, open, [card], 4)).toEqual({ left: 374 - 320, top: 56 })
})
