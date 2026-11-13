import { expect, test } from "bun:test"

import { NOTE_GAP_PX, NOTE_MARGIN_PX, placeBeside } from "./BoardNotes"

const room = { width: 800, height: 600 }
const card = { width: 280, height: 90 }
const shape = { left: 300, top: 200, width: 120, height: 60 }

test("a card stands to the right of its shape, level with its top, when there is room and nothing is there", () => {
  expect(placeBeside(shape, card, room, [])).toEqual({ left: 300 + 120 + NOTE_GAP_PX, top: 200 })
})

test("a card with no room on the right stands on the left", () => {
  const far = { ...shape, left: 500 }
  expect(placeBeside(far, card, room, [])).toEqual({ left: 500 - NOTE_GAP_PX - 280, top: 200 })
})

test("a card that would cover another shape on the right and on the left stands below", () => {
  const onTheRight = { left: 440, top: 190, width: 100, height: 40 }
  const onTheLeft = { left: 100, top: 210, width: 100, height: 40 }
  expect(placeBeside(shape, card, room, [onTheRight, onTheLeft])).toEqual({ left: 300, top: 200 + 60 + NOTE_GAP_PX })
})

test("a card that would cover a shape on every side it has tried stands where it covers the least, and stays level with a shape at the edge", () => {
  const onTheRight = { left: 440, top: 190, width: 100, height: 40 }
  const onTheLeft = { left: 100, top: 210, width: 100, height: 40 }
  const underItsRight = { left: 450, top: 280, width: 100, height: 60 }
  expect(placeBeside(shape, card, room, [onTheRight, onTheLeft, underItsRight])).toEqual({ left: 300 + 120 - 280, top: 200 + 60 + NOTE_GAP_PX })
  const everywhere = { left: 0, top: 0, width: 800, height: 600 }
  expect(placeBeside(shape, card, room, [everywhere])).toEqual({ left: 300 + 120 + NOTE_GAP_PX, top: 200 })
  const low = { ...shape, top: 560 }
  expect(placeBeside(low, card, room, [])).toEqual({ left: 300 + 120 + NOTE_GAP_PX, top: 600 - 90 - NOTE_MARGIN_PX })
})

test("a card too large for any side is kept on the canvas beside its shape, and one whose shape is off the canvas is not placed", () => {
  const huge = { width: 700, height: 500 }
  expect(placeBeside(shape, huge, room, [])).toEqual({ left: 800 - 700 - NOTE_MARGIN_PX, top: 600 - 500 - NOTE_MARGIN_PX })
  expect(placeBeside({ ...shape, left: 900 }, card, room, [])).toBeNull()
})
