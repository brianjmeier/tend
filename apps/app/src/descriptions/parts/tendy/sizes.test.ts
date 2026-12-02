import { expect, test } from "bun:test"

import { TendyId } from "../../../../../../packages/protocol/src/index"
import { bubbleKey, CLOSED, coversPane, draggedTo, firstBubbleIn, keptBubbleOf, pixelsOf, roomOf, stepOf, type Kept } from "./sizes"

const WIDE = { width: 1180, height: 760 }

const PHONE = { width: 388, height: 700 }

const rounded = (kept: Kept): Kept => ({ open: kept.open, width: Math.round(kept.width * 1000) / 1000, height: Math.round(kept.height * 1000) / 1000 })

const steps = (from: Kept, pane: typeof WIDE, count: number): readonly Kept[] => {
  const all: Kept[] = []
  let at = from
  for (let left = count; left > 0; left -= 1) {
    at = stepOf(at, pane).to
    all.push(rounded(at))
  }
  return all
}

test("each garden keeps its bubble under its own key", () => {
  expect([bubbleKey(TendyId.spelled("t-moss")), bubbleKey(TendyId.spelled("t-fern"))]).toEqual(["tend.bubble.t-moss", "tend.bubble.t-fern"])
})

test("the room is the pane less its insets and the Tendy standing under the bubble", () => {
  expect([roomOf(WIDE), roomOf({ width: 20, height: 20 })]).toEqual([
    { width: 1148, height: 672 },
    { width: 0, height: 0 },
  ])
})

test("on a wide pane the step press goes from the composer alone to the last exchange, reading size, wide and tall and the whole pane, then back to the composer alone", () => {
  const composer = { open: true, width: 400 / 1148, height: 0 }
  expect(steps(composer, WIDE, 5)).toEqual([
    rounded({ open: true, width: 400 / 1148, height: 0.4 }),
    rounded({ open: true, width: 400 / 1148, height: 1 }),
    rounded({ open: true, width: 2 / 3, height: 1 }),
    { open: true, width: 1, height: 1 },
    rounded(composer),
  ])
})

test("the step press says it makes the bubble bigger, and at the whole pane that it makes it smaller", () => {
  expect([stepOf({ open: true, width: 0.3, height: 0.2 }, WIDE).words, stepOf({ open: true, width: 1, height: 1 }, WIDE).words]).toEqual(["Make it bigger", "Make it smaller"])
})

test("a size dragged between the steps steps to the first one that holds it whole", () => {
  expect(rounded(stepOf({ open: true, width: 0.9, height: 0.2 }, WIDE).to)).toEqual({ open: true, width: 1, height: 1 })
})

test("on a phone the steps are the composer alone, half the room under the head strip and the whole screen, each the screen's width", () => {
  expect(steps({ open: true, width: 1, height: 0 }, PHONE, 3)).toEqual([
    { open: true, width: 1, height: 0.572 },
    { open: true, width: 1, height: 1 },
    { open: true, width: 1, height: 0 },
  ])
})

test("a kept bubble is shares of the room, so the same shares give other pixels on another pane", () => {
  const kept = { open: true, width: 0.5, height: 0.25 }
  expect([pixelsOf(kept, WIDE), pixelsOf(kept, { width: 632, height: 400 })]).toEqual([
    { width: 574, height: 168 },
    { width: 400, height: 78 },
  ])
})

test("the bubble is never narrower than its composer needs, nor wider than the room", () => {
  expect([pixelsOf({ open: true, width: 0, height: 0 }, WIDE).width, pixelsOf({ open: true, width: 0, height: 0 }, { width: 200, height: 400 }).width]).toEqual([400, 168])
})

test("a drag on the free corner grows the bubble by the pointer's travel, up and to the left, kept as shares and held inside the room", () => {
  const from = { from: { open: true, width: 0.5, height: 0.25 }, least: 0 }
  expect([rounded(draggedTo(from, WIDE, { x: -100, y: -168 }, "corner")), draggedTo(from, WIDE, { x: -5000, y: -5000 }, "corner"), rounded(draggedTo(from, WIDE, { x: -100, y: -168 }, "top")), rounded(draggedTo(from, WIDE, { x: -100, y: -168 }, "side"))]).toEqual([
    { open: true, width: 0.587, height: 0.5 },
    { open: true, width: 1, height: 1 },
    { open: true, width: 0.5, height: 0.5 },
    { open: true, width: 0.587, height: 0.25 },
  ])
})

test("what the store holds is read as a bubble only when it is one, and anything else is nothing kept", () => {
  expect([
    keptBubbleOf({ open: true, width: 0.5, height: 0.25 }),
    keptBubbleOf({ open: false, width: 0.5, height: 0.25 }),
    keptBubbleOf({ open: true, width: 600, height: 0.25 }),
    keptBubbleOf({ open: "yes", width: 0.5, height: 0.25 }),
    keptBubbleOf(null),
    keptBubbleOf([1, 2]),
  ]).toEqual([{ open: true, width: 0.5, height: 0.25 }, { open: false, width: 0.5, height: 0.25 }, null, null, null, null])
})

test("with nothing kept the bubble is open at reading size, and folded on a phone where it would cover the whole board", () => {
  expect([firstBubbleIn({ width: 1440, height: 900 }), firstBubbleIn({ width: 390, height: 844 }), coversPane({ ...CLOSED, open: true }, { width: 390, height: 844 })]).toEqual([{ ...CLOSED, open: true }, CLOSED, true])
})

test("on a pane of a two-pane split the step press skips a step that would change the bubble by less than 24 px", () => {
  const pane = { width: 640, height: 700 }
  const reading = { ...CLOSED, open: true }
  expect([pixelsOf(reading, pane), pixelsOf(stepOf(reading, pane).to, pane)]).toEqual([
    { width: 400, height: 612 },
    { width: 608, height: 612 },
  ])
})
