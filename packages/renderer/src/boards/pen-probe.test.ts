/**
 * The Pencil probe's summary (BD-42), folded over recorded streams: a
 * stroke's pointermove rate plain and coalesced, whether the coalesced and
 * predicted APIs were there, the pressure and tilt a pen ran through, a
 * Pencil hovering with no button, a fingertip's and a palm's contact, two
 * taps that made a dblclick, the animation frame's rate, and the chrome
 * pinching or rubber-banding — each from the samples alone.
 */

import { describe, expect, test } from "bun:test"

import { PROBE_SCRIPT, PROBE_START, probeFromSearch, probeStep, probeSummary, RUN_GAP_MS, scrollSample, summarizeProbe, type ProbeSample } from "./pen-probe"

type Pointer = Extract<ProbeSample, { kind: "pointer" }>

const pointer = (type: Pointer["type"], pointerType: string, t: number, extra: Partial<Pointer> = {}): Pointer => ({
  kind: "pointer",
  type,
  pointerType,
  pointerId: pointerType === "pen" ? 7 : 1,
  t,
  buttons: type === "pointerup" || type === "pointercancel" ? 0 : 1,
  pressure: 0,
  tiltX: 0,
  tiltY: 0,
  width: 1,
  height: 1,
  coalesced: null,
  predicted: null,
  ...extra,
})

/** A pen stroke recorded at `hz`, `moves` moves long from `from`, each move
 *  carrying `coalesced` events and `predicted` predictions; the pressure
 *  rises from 0.2 to 0.9 along it, the tilt stays at 30/10. */
const stroke = (from: number, moves: number, hz: number, { coalesced = null, predicted = null }: { coalesced?: number | null; predicted?: number | null } = {}): ProbeSample[] => {
  const step = 1000 / hz
  const samples: ProbeSample[] = [pointer("pointerdown", "pen", from, { pressure: 0.2, tiltX: 30, tiltY: 10 })]
  for (let index = 0; index < moves; index += 1) {
    samples.push(pointer("pointermove", "pen", from + index * step, { pressure: 0.2 + (0.7 * index) / (moves - 1), tiltX: 30, tiltY: 10, coalesced, predicted }))
  }
  samples.push(pointer("pointerup", "pen", from + moves * step, { pressure: 0, tiltX: 30, tiltY: 10 }))
  return samples
}

const touch = (id: number, at: number, width: number, height: number): ProbeSample[] => [
  pointer("pointerdown", "touch", at, { pointerId: id, width, height }),
  pointer("pointerup", "touch", at + 40, { pointerId: id, width, height }),
]

describe("the Pencil probe's summary", () => {
  test("nothing yet: no pointer, no rate, no contact, nothing pinched", () => {
    expect(summarizeProbe([])).toEqual({
      pointerTypes: [],
      moves: {},
      coalescedApi: "unseen",
      predicted: { api: "unseen", moves: 0, most: 0 },
      frameHz: null,
      pressure: null,
      tilt: null,
      hover: { moves: 0, plainHz: null, coalescedHz: null },
      contacts: 0,
      fingertip: null,
      palm: null,
      taps: 0,
      doubleClicks: 0,
      chrome: { pinched: false, maxScale: 1, gesture: { seen: false, maxScale: 1 }, rubberBanded: false, maxOverscroll: 0, scrolled: false, viewportShrank: null },
    })
  })

  test("a 120 Hz stroke whose moves each carry two coalesced events reads 120 Hz plain and 240 Hz coalesced, with the pressure and tilt it ran through", () => {
    const summary = summarizeProbe(stroke(1000, 25, 120, { coalesced: 2, predicted: 3 }))
    expect(summary.pointerTypes).toEqual(["pen"])
    expect(summary.moves).toEqual({ pen: { moves: 25, plainHz: 120, coalescedHz: 240 } })
    expect(summary.coalescedApi).toBe("present")
    expect(summary.predicted).toEqual({ api: "present", moves: 25, most: 3 })
    expect(summary.pressure).toEqual({ min: 0.2, max: expect.closeTo(0.9, 6) })
    expect(summary.tilt).toEqual({ x: { min: 30, max: 30 }, y: { min: 10, max: 10 } })
    expect(summary.hover.moves).toBe(0)
  })

  test("a browser without the coalesced and predicted methods reads them absent, and the coalesced rate is not guessed", () => {
    const summary = summarizeProbe(stroke(0, 13, 60))
    expect(summary.coalescedApi).toBe("absent")
    expect(summary.predicted).toEqual({ api: "absent", moves: 0, most: 0 })
    expect(summary.moves).toEqual({ pen: { moves: 13, plainHz: 60, coalescedHz: null } })
  })

  test("the pause between two strokes counts in no rate, and a pen that lifts and lands again starts a fresh run", () => {
    const paused = [...stroke(0, 13, 60), ...stroke(5000, 13, 60)]
    expect(summarizeProbe(paused).moves.pen).toEqual({ moves: 26, plainHz: 60, coalescedHz: null })
    /* Two strokes closer than the gap, still parted by the lift. */
    const close = [...stroke(0, 13, 60), ...stroke(300, 13, 60)]
    expect(summarizeProbe(close).moves.pen).toEqual({ moves: 26, plainHz: 60, coalescedHz: null })
    /* One stroke that stalls for longer than the gap, mid-air without a lift: the stall is left out too. */
    const stalled: ProbeSample[] = [
      pointer("pointerdown", "pen", 0),
      pointer("pointermove", "pen", 0),
      pointer("pointermove", "pen", 10),
      pointer("pointermove", "pen", 10 + RUN_GAP_MS + 1),
      pointer("pointermove", "pen", 10 + RUN_GAP_MS + 11),
      pointer("pointerup", "pen", 10 + RUN_GAP_MS + 20),
    ]
    expect(summarizeProbe(stalled).moves.pen).toEqual({ moves: 4, plainHz: 100, coalescedHz: null })
  })

  test("a single move has no rate", () => {
    expect(summarizeProbe(stroke(0, 1, 60)).moves.pen).toEqual({ moves: 1, plainHz: null, coalescedHz: null })
  })

  test("a Pencil in the air is a pen pointermove with no button: hover, at its own rate, counted apart from the strokes", () => {
    const hover: ProbeSample[] = Array.from({ length: 31 }, (_, index) => pointer("pointermove", "pen", 2000 + index * (1000 / 60), { buttons: 0, pressure: 0 }))
    const summary = summarizeProbe([...stroke(0, 25, 120), ...hover])
    expect(summary.hover).toEqual({ moves: 31, plainHz: 60, coalescedHz: null })
    expect(summary.moves.pen?.moves).toBe(25)
    /* Hovering touches neither the pressure range nor the tilt. */
    expect(summary.pressure).toEqual({ min: 0.2, max: expect.closeTo(0.9, 6) })
    expect(summarizeProbe(stroke(0, 25, 120)).hover).toEqual({ moves: 0, plainHz: null, coalescedHz: null })
  })

  test("a fingertip and a palm: the smallest and the widest touch contact that lifted, by the widest reading each gave while down", () => {
    const palm: ProbeSample[] = [
      pointer("pointerdown", "touch", 500, { pointerId: 3, width: 20, height: 30 }),
      pointer("pointermove", "touch", 520, { pointerId: 3, width: 44, height: 58 }),
      pointer("pointermove", "touch", 540, { pointerId: 3, width: 40, height: 50 }),
      pointer("pointerup", "touch", 2500, { pointerId: 3, width: 40, height: 50 }),
    ]
    const summary = summarizeProbe([...touch(1, 0, 8, 9), ...palm, ...touch(2, 3000, 9, 9)])
    expect(summary.contacts).toBe(3)
    expect(summary.fingertip).toEqual({ width: 8, height: 9 })
    expect(summary.palm).toEqual({ width: 44, height: 58 })
    expect(summary.pointerTypes).toEqual(["touch"])
    /* A contact still down is not yet a contact; a cancel closes one like a lift. */
    const held = summarizeProbe([pointer("pointerdown", "touch", 0, { pointerId: 9, width: 30, height: 30 })])
    expect(held.contacts).toBe(0)
    expect(held.palm).toBeNull()
    const cancelled = summarizeProbe([pointer("pointerdown", "touch", 0, { pointerId: 9, width: 30, height: 30 }), pointer("pointercancel", "touch", 10, { pointerId: 9, width: 30, height: 30 })])
    expect(cancelled.contacts).toBe(1)
    expect(cancelled.fingertip).toEqual({ width: 30, height: 30 })
  })

  test("two taps and the dblclick the browser made of them; a mouse press is not a tap", () => {
    const summary = summarizeProbe([...touch(1, 0, 8, 8), ...touch(1, 200, 8, 8), { kind: "dblclick", t: 245 }, pointer("pointerdown", "mouse", 1000), pointer("pointerup", "mouse", 1050)])
    expect(summary.taps).toBe(2)
    expect(summary.doubleClicks).toBe(1)
    expect(summary.pointerTypes).toEqual(["mouse", "touch"])
    expect(summarizeProbe([...touch(1, 0, 8, 8), ...touch(1, 900, 8, 8)]).doubleClicks).toBe(0)
  })

  test("the animation frame's rate is the median of the last intervals, a stall left out", () => {
    const frames: ProbeSample[] = Array.from({ length: 61 }, (_, index) => ({ kind: "frame", t: index * (1000 / 120) }))
    expect(summarizeProbe(frames).frameHz).toBe(120)
    const stalled: ProbeSample[] = [...frames, { kind: "frame", t: 500 + 400 }, { kind: "frame", t: 900 + 1000 / 120 }]
    expect(summarizeProbe(stalled).frameHz).toBe(120)
    expect(summarizeProbe([{ kind: "frame", t: 0 }]).frameHz).toBeNull()
    const sixty: ProbeSample[] = Array.from({ length: 200 }, (_, index) => ({ kind: "frame", t: index * (1000 / 60) }))
    expect(summarizeProbe(sixty).frameHz).toBe(60)
  })

  test("the chrome: a visual viewport whose scale left 1 is a pinch, and its height while pinched is no keyboard; a scroll past the edge is a rubber-band", () => {
    const still = summarizeProbe([{ kind: "viewport", t: 0, scale: 1, width: 1366, height: 1024 }, { kind: "scroll", t: 10, x: 0, y: 0, overX: 0, overY: 0 }])
    expect(still.chrome).toEqual({ pinched: false, maxScale: 1, gesture: { seen: false, maxScale: 1 }, rubberBanded: false, maxOverscroll: 0, scrolled: false, viewportShrank: 0 })
    const pinched = summarizeProbe([{ kind: "viewport", t: 0, scale: 1, width: 1366, height: 1024 }, { kind: "viewport", t: 50, scale: 1.37, width: 997, height: 747 }])
    expect(pinched.chrome.pinched).toBe(true)
    expect(pinched.chrome.maxScale).toBe(1.37)
    /* The pinch shrank the visual viewport by 1/1.37; that is not a keyboard. */
    expect(pinched.chrome.viewportShrank).toBe(0)
    const banded = summarizeProbe([{ kind: "scroll", t: 0, x: 0, y: -32, overX: 0, overY: -32 }, { kind: "scroll", t: 20, x: 0, y: 0, overX: 0, overY: 0 }])
    expect(banded.chrome.rubberBanded).toBe(true)
    expect(banded.chrome.maxOverscroll).toBe(32)
    expect(banded.chrome.scrolled).toBe(true)
    const scrolled = summarizeProbe([{ kind: "scroll", t: 0, x: 0, y: 12, overX: 0, overY: 0 }])
    expect(scrolled.chrome).toMatchObject({ rubberBanded: false, scrolled: true })
  })

  test("a WebKit gesture is the fingers' pinch, printed on its own line: it does not say the chrome zoomed, since the page may have cancelled it", () => {
    const cancelled = summarizeProbe([{ kind: "viewport", t: 0, scale: 1, width: 1194, height: 760 }, { kind: "gesture", t: 10, scale: 1.8 }, { kind: "gesture", t: 20, scale: 1.4 }])
    expect(cancelled.chrome.pinched).toBe(false)
    expect(cancelled.chrome.maxScale).toBe(1)
    expect(cancelled.chrome.gesture).toEqual({ seen: true, maxScale: 1.8 })
    expect(summarizeProbe([{ kind: "gesture", t: 0, scale: 1 }]).chrome.gesture).toEqual({ seen: false, maxScale: 1 })
    /* Both: the fingers pinched and the chrome zoomed on it. */
    const zoomed = summarizeProbe([{ kind: "gesture", t: 0, scale: 1.8 }, { kind: "viewport", t: 5, scale: 1.8, width: 663, height: 422 }])
    expect(zoomed.chrome).toMatchObject({ pinched: true, maxScale: 1.8, gesture: { seen: true, maxScale: 1.8 } })
  })

  test("the viewport's fall is measured from its height at the mount, unzoomed only: a pinch and then a keyboard reads the keyboard", () => {
    const mounted: ProbeSample = { kind: "viewport", t: 0, scale: 1, width: 1194, height: 760 }
    const pinch: ProbeSample[] = [
      { kind: "viewport", t: 100, scale: 2.5, width: 478, height: 304 },
      { kind: "viewport", t: 200, scale: 1, width: 1194, height: 760 },
    ]
    const keyboard: ProbeSample = { kind: "viewport", t: 300, scale: 1, width: 1194, height: 440 }
    expect(summarizeProbe([mounted, ...pinch]).chrome.viewportShrank).toBe(0)
    expect(summarizeProbe([mounted, ...pinch, keyboard]).chrome.viewportShrank).toBe(320)
    expect(summarizeProbe([mounted, keyboard, ...pinch]).chrome.viewportShrank).toBe(320)
    /* The first sample is the baseline, so a keyboard already open when the probe mounts is not counted. */
    expect(summarizeProbe([keyboard]).chrome.viewportShrank).toBe(0)
    /* A scale within a hundredth of 1 is unzoomed. */
    expect(summarizeProbe([mounted, { kind: "viewport", t: 50, scale: 1.005, width: 1188, height: 440 }]).chrome.viewportShrank).toBe(320)
    expect(summarizeProbe([]).chrome.viewportShrank).toBeNull()
    /* Mounted while pinched, the first unzoomed height is the baseline. */
    expect(summarizeProbe([pinch[0]!, mounted, keyboard]).chrome.viewportShrank).toBe(320)
  })

  test("a viewport that grows past its height at the mount is no keyboard: the fall is from the mount's height, never from the tallest since", () => {
    const mounted: ProbeSample = { kind: "viewport", t: 0, scale: 1, width: 1194, height: 760 }
    /* A keyboard open at the mount and then closed: the viewport only rose. */
    expect(summarizeProbe([{ kind: "viewport", t: 0, scale: 1, width: 1194, height: 440 }, mounted]).chrome.viewportShrank).toBe(0)
    /* A desk window made taller. */
    expect(summarizeProbe([{ kind: "viewport", t: 0, scale: 1, width: 1440, height: 900 }, { kind: "viewport", t: 100, scale: 1, width: 1440, height: 1000 }]).chrome.viewportShrank).toBe(0)
    /* A rotation to portrait, then a keyboard: the fall is from the mount's 760, not the portrait's 1194. */
    const portrait: ProbeSample = { kind: "viewport", t: 100, scale: 1, width: 834, height: 1194 }
    expect(summarizeProbe([mounted, portrait]).chrome.viewportShrank).toBe(0)
    expect(summarizeProbe([mounted, portrait, { kind: "viewport", t: 200, scale: 1, width: 1194, height: 440 }]).chrome.viewportShrank).toBe(320)
    /* Grown, then fallen a little short of the mount: only the part below the mount's height. */
    expect(summarizeProbe([mounted, portrait, { kind: "viewport", t: 200, scale: 1, width: 1194, height: 560 }]).chrome.viewportShrank).toBe(200)
  })

  test("a scroll sample measures the scroller against its own edges: the document, or an element such as the mobile page's root", () => {
    const root = { scrollLeft: 0, scrollTop: 0, scrollWidth: 1194, scrollHeight: 1400, clientWidth: 1194, clientHeight: 760 }
    expect(scrollSample(10, root)).toEqual({ kind: "scroll", t: 10, x: 0, y: 0, overX: 0, overY: 0 })
    expect(scrollSample(20, { ...root, scrollTop: 300 })).toEqual({ kind: "scroll", t: 20, x: 0, y: 300, overX: 0, overY: 0 })
    /* Past the top and past the bottom: a rubber-band, by how far. */
    expect(scrollSample(30, { ...root, scrollTop: -48 })).toMatchObject({ y: -48, overY: -48 })
    expect(scrollSample(40, { ...root, scrollTop: 700 })).toMatchObject({ y: 700, overY: 60 })
    expect(scrollSample(50, { ...root, scrollLeft: -9 })).toMatchObject({ x: -9, overX: -9 })
    /* A scroller with nothing to scroll: any offset is past its edge. */
    expect(scrollSample(60, { ...root, scrollHeight: 760, scrollTop: 5 })).toMatchObject({ overY: 5 })
    const banded = summarizeProbe([scrollSample(0, { ...root, scrollTop: -48 }), scrollSample(1, root)])
    expect(banded.chrome).toMatchObject({ rubberBanded: true, maxOverscroll: 48, scrolled: true })
  })

  test("the fold is the reduction: stepping the samples one by one summarises as the whole recording does", () => {
    const samples: ProbeSample[] = [...stroke(0, 25, 120, { coalesced: 2 }), ...touch(1, 400, 8, 8), { kind: "dblclick", t: 450 }, { kind: "frame", t: 0 }, { kind: "frame", t: 8 }]
    expect(probeSummary(samples.reduce(probeStep, PROBE_START))).toEqual(summarizeProbe(samples))
  })
})

describe("the probe's switch", () => {
  test("?probe=pen turns it on; nothing else does", () => {
    expect(probeFromSearch("?probe=pen")).toBe("pen")
    expect(probeFromSearch("?state=whiteboard&probe=pen")).toBe("pen")
    expect(probeFromSearch("")).toBeUndefined()
    expect(probeFromSearch("?state=whiteboard")).toBeUndefined()
    expect(probeFromSearch("?probe=touch")).toBeUndefined()
  })

  test("the printed script is the ticket's five minutes, in order", () => {
    expect(PROBE_SCRIPT.map((step) => step.split(":")[0])).toEqual(["Handwriting", "A resting palm", "A fingertip tap", "Hover", "A double-tap edit", "A pinch on the chrome"])
  })
})
