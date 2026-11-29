import { expect, test } from "bun:test"

import { TendyId } from "../../../../../../packages/protocol/src/index"

import { cameraOf, cameraKey, firstCamera, fitCamera, keptOf, pinchCamera, readCamera, regrown, showsAny, wheelCamera, wheelPixels, WHEEL_LINE_PX, ZOOM_MAX, ZOOM_MIN, type Camera, type Kept } from "./camera"
import type { Size } from "../../../kit/measure"
import { writeKept } from "../../../composer/stash"

const placeOf = (held: { text: string | null }) => ({ read: () => held.text, write: (text: string) => void (held.text = text) })

const PANE: Size = { width: 800, height: 600 }

const centreOf = (camera: Camera, pane: Size) => ({ x: (pane.width / 2 - camera.x) / camera.scale, y: (pane.height / 2 - camera.y) / camera.scale })

test("the wheel pans; ⌘-wheel zooms about the cursor, a few notches doubling it, within 0.1–10", () => {
  const at = { x: 100, y: 100 }
  expect(wheelCamera({ x: 0, y: 0, scale: 1 }, { deltaX: 10, deltaY: 20, zoom: false, at })).toEqual({ x: -10, y: -20, scale: 1 })
  const once = wheelCamera({ x: 0, y: 0, scale: 1 }, { deltaX: 0, deltaY: -100, zoom: true, at })
  expect(once.scale).toBeCloseTo(1.2, 10)
  expect((at.x - once.x) / once.scale).toBeCloseTo(100, 8)
  const four = [1, 2, 3, 4].reduce((camera) => wheelCamera(camera, { deltaX: 0, deltaY: -100, zoom: true, at }), { x: 0, y: 0, scale: 1 })
  expect(four.scale).toBeGreaterThan(2)
  expect(wheelCamera({ x: 0, y: 0, scale: 9.9 }, { deltaX: 0, deltaY: -1000, zoom: true, at }).scale).toBe(ZOOM_MAX)
  expect(wheelCamera({ x: 0, y: 0, scale: 0.11 }, { deltaX: 0, deltaY: 1000, zoom: true, at }).scale).toBe(ZOOM_MIN)
})

test("a wheel's lines and pages are pixels before the canvas moves by them", () => {
  expect(wheelPixels({ deltaX: 3, deltaY: -40, deltaMode: 0 }, 600)).toEqual({ x: 3, y: -40 })
  expect(wheelPixels({ deltaX: 0, deltaY: 3, deltaMode: 1 }, 600)).toEqual({ x: 0, y: 3 * WHEEL_LINE_PX })
  expect(wheelPixels({ deltaX: 0, deltaY: 1, deltaMode: 2 }, 600)).toEqual({ x: 0, y: 600 })
})

test("two fingers moving apart zoom about their middle, and moving together pan", () => {
  const from = { camera: { x: 0, y: 0, scale: 1 }, a: { x: 100, y: 100 }, b: { x: 200, y: 100 } }
  const wider = pinchCamera(from, { x: 50, y: 100 }, { x: 250, y: 100 })
  expect([wider.scale, (150 - wider.x) / wider.scale]).toEqual([2, 150])
  expect(pinchCamera(from, { x: 110, y: 120 }, { x: 210, y: 120 })).toEqual({ x: 10, y: 20, scale: 1 })
})

test("Fit shows the whole content inside the pane, never past 100 %", () => {
  const tall = fitCamera({ width: 720, height: 2400 }, PANE)
  expect(tall.scale).toBeCloseTo((600 - 48) / 2400, 10)
  expect(fitCamera({ width: 200, height: 100 }, PANE).scale).toBe(1)
  expect(centreOf(fitCamera({ width: 200, height: 100 }, PANE), PANE)).toEqual({ x: 100, y: 50 })
})

test("a canvas opens at 100 % at the top left, or at the content's width when it is wider than the pane", () => {
  expect(firstCamera({ width: 600, height: 900 }, PANE)).toEqual({ x: 24, y: 24, scale: 1 })
  const narrow = firstCamera({ width: 600, height: 900 }, { width: 380, height: 700 })
  expect([narrow.scale, narrow.x, narrow.y]).toEqual([(380 - 48) / 600, 24, 24])
})

test("what is kept is the content's point at the pane's centre as shares of the content, and the zoom as a multiple of the width that fits", () => {
  const extent = { width: 720, height: 1800 }
  const camera = { x: 400 - 360 * 1.5, y: 300 - 900 * 1.5, scale: 1.5 }
  const kept = keptOf(camera, extent, PANE)
  expect(kept.across).toBeCloseTo(0.5, 10)
  expect(kept.down).toBeCloseTo(0.5, 10)
  expect(kept.zoom).toBeCloseTo(1.5 / (800 / 720), 10)
  const back = cameraOf(kept, extent, PANE)
  expect([back.x, back.y, back.scale].map((one) => Math.round(one * 1e6) / 1e6)).toEqual([camera.x, camera.y, camera.scale])
})

test("on a wider or narrower pane the same point stays centred and the same share of the content's width stays visible", () => {
  const extent = { width: 720, height: 1800 }
  const kept: Kept = { across: 0.25, down: 0.6, zoom: 2 }
  const shareShown = (camera: Camera, pane: Size) => pane.width / (extent.width * camera.scale)
  const big = { width: 1600, height: 1000 }
  const small = { width: 380, height: 700 }
  const [onBig, onSmall] = [cameraOf(kept, extent, big), cameraOf(kept, extent, small)]
  expect(shareShown(onBig, big)).toBeCloseTo(0.5, 10)
  expect(shareShown(onSmall, small)).toBeCloseTo(0.5, 10)
  expect(centreOf(onBig, big).x / extent.width).toBeCloseTo(0.25, 10)
  expect(centreOf(onSmall, small).y / extent.height).toBeCloseTo(0.6, 10)
})

test("a camera that shows none of the content is told apart from one that shows some", () => {
  const extent = { width: 720, height: 900 }
  expect(showsAny({ x: 24, y: 24, scale: 1 }, extent, PANE)).toBe(true)
  expect(showsAny({ x: -5000, y: 24, scale: 1 }, extent, PANE)).toBe(false)
  expect(showsAny({ x: 24, y: 700, scale: 1 }, extent, PANE)).toBe(false)
  expect(showsAny(cameraOf({ across: 4, down: 0.5, zoom: 1 }, extent, PANE), extent, PANE)).toBe(false)
})

test("a kept camera is read back as shares, and anything else kept there reads as nothing kept", () => {
  const held = { text: null as string | null }
  writeKept(placeOf(held), { across: 0.5, down: 0.25, zoom: 1.2 })
  expect([JSON.parse(held.text!), readCamera(placeOf(held))]).toEqual([
    { across: 0.5, down: 0.25, zoom: 1.2 },
    { across: 0.5, down: 0.25, zoom: 1.2 },
  ])
  for (const text of [null, "not json", "[]", '{"across":0.5,"down":0.2}', '{"across":0.5,"down":0.2,"zoom":0}', '{"x":10,"y":20,"scale":1}']) expect(readCamera(placeOf({ text }))).toBeNull()
  expect(readCamera({ read: () => { throw new Error("storage is off") }, write: () => {} })).toBeNull()
})

test("when the content grows or shrinks, the shares kept move so the same content point stays where it was on screen", () => {
  const pane = { width: 658, height: 600 }
  const from = { width: 600, height: 900 }
  const to = { width: 720, height: 1800 }
  const kept: Kept = { across: 0.5, down: 0.25, zoom: 1 }
  const before = cameraOf(kept, from, pane)
  const after = cameraOf(regrown(kept, from, to), to, pane)
  expect([after.x, after.y, after.scale].map((one) => Math.round(one * 1e6) / 1e6)).toEqual([before.x, before.y, before.scale].map((one) => Math.round(one * 1e6) / 1e6))
  expect(regrown(kept, { width: 0, height: 0 }, to)).toEqual(kept)
})

test("each garden keeps its camera under its own key", () => {
  expect(cameraKey(TendyId.spelled("t-moss"))).toBe("tend.canvas.camera.t-moss")
})
