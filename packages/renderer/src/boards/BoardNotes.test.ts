import { expect, test } from "bun:test"

import { NOTE_GAP_PX, NOTE_MARGIN_PX, placeNoteBeside } from "./BoardNotes"

const room = { width: 800, height: 600 }
const card = { width: 280, height: 90 }
const shape = { x: 300, y: 200, w: 120, h: 60 }

test("a card stands to the right of its shape, level with its top, when there is room and nothing is there", () => {
  expect(placeNoteBeside(shape, card, room, [])).toEqual({ left: 300 + 120 + NOTE_GAP_PX, top: 200 })
})

test("a card with no room on the right stands on the left", () => {
  const far = { ...shape, x: 500 }
  expect(placeNoteBeside(far, card, room, [])).toEqual({ left: 500 - NOTE_GAP_PX - 280, top: 200 })
})

test("a card that would cover another shape on the right and on the left stands below", () => {
  const onTheRight = { x: 440, y: 190, w: 100, h: 40 }
  const onTheLeft = { x: 100, y: 210, w: 100, h: 40 }
  expect(placeNoteBeside(shape, card, room, [onTheRight, onTheLeft])).toEqual({ left: 300, top: 200 + 60 + NOTE_GAP_PX })
})

test("a card that would cover a shape on every side it has tried stands where it covers the least, and stays level with a shape at the edge", () => {
  const onTheRight = { x: 440, y: 190, w: 100, h: 40 }
  const onTheLeft = { x: 100, y: 210, w: 100, h: 40 }
  const underItsRight = { x: 450, y: 280, w: 100, h: 60 }
  expect(placeNoteBeside(shape, card, room, [onTheRight, onTheLeft, underItsRight])).toEqual({ left: 300 + 120 - 280, top: 200 + 60 + NOTE_GAP_PX })
  const everywhere = { x: 0, y: 0, w: 800, h: 600 }
  expect(placeNoteBeside(shape, card, room, [everywhere])).toEqual({ left: 300 + 120 + NOTE_GAP_PX, top: 200 })
  const low = { ...shape, y: 560 }
  expect(placeNoteBeside(low, card, room, [])).toEqual({ left: 300 + 120 + NOTE_GAP_PX, top: 600 - 90 - NOTE_MARGIN_PX })
})

test("a card too large for any side is kept on the canvas beside its shape, and one whose shape is off the canvas is not placed", () => {
  const huge = { width: 700, height: 500 }
  expect(placeNoteBeside(shape, huge, room, [])).toEqual({ left: 800 - 700 - NOTE_MARGIN_PX, top: 600 - 500 - NOTE_MARGIN_PX })
  expect(placeNoteBeside({ ...shape, x: 900 }, card, room, [])).toBeNull()
})
