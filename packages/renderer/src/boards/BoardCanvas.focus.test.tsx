
import "../../test-support/test-dom"
import { CANVAS_TEST_PROPS, shownBoard, shownBoardText } from "../../test-support/board-canvas"

import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { act, cleanup, fireEvent, render, waitFor } from "../../test-support/render"

import type { BoardRecord } from "../../../boards/src/board-geometry"
import { createFakeTendClient, type TendBoardSession } from "../../../protocol/src/client"
import type { BoardFocus } from "../../../kit/src/index"
import { BoardCanvas, fitCamera, frameCamera, paddedBox, widthCamera, type DiagramTimers } from "./BoardCanvas"
import { FOCUS_GLIDE_FRAMES, FOCUS_MARK_MS } from "./use-board-focus"

afterEach(cleanup)

const far = { id: "far", kind: "rect", x: 3000, y: 2000, w: 120, h: 60, text: "far" } as const
const page = { id: "page", kind: "html", x: 0, y: 400, w: 600, h: 400, html: "<h1 id='t'>Title</h1><p>Body</p>" } as const
const drawing: BoardRecord = {
  name: "review",
  revision: 1,
  shapes: [{ id: "near", kind: "rect", x: 0, y: 0, w: 100, h: 40, text: "near" }, far, page],
}

const session = (boards: Record<string, BoardRecord>): TendBoardSession => ({
  id: "sess-plan",
  callsign: "called-sess-plan",
  identityRevision: 0,
  displayName: "Planner",
  alive: true,
  machine: "local",
  terminal: "rpc",
  mail: { revision: 0, count: 0 },
  card: { station: null, agent: null },
  conversation: { program: "pi", status: "idle", revision: 1, epoch: 1, pendingRequests: 0, boards } as unknown as NonNullable<TendBoardSession["conversation"]>,
})

const SHEET = { width: 800, height: 600 }

const timersByHand = () => {
  let now = 0
  const waiting: { fn: () => void; at: number }[] = []
  const timers: DiagramTimers = {
    now: () => now,
    schedule: (fn, ms) => {
      const entry = { fn, at: now + ms }
      waiting.push(entry)
      return () => {
        const at = waiting.indexOf(entry)
        if (at >= 0) waiting.splice(at, 1)
      }
    },
  }
  const advance = (ms: number) => {
    now += ms
    const due = waiting.filter((entry) => entry.at <= now)
    act(() => {
      for (const entry of due) {
        waiting.splice(waiting.indexOf(entry), 1)
        entry.fn()
      }
    })
  }
  return { timers, advance }
}

const framesByHand = () => {
  const waiting: (() => void)[] = []
  const frames = (callback: () => void) => {
    waiting.push(callback)
    return () => {
      const at = waiting.indexOf(callback)
      if (at >= 0) waiting.splice(at, 1)
    }
  }
  const play = () => {
    const due = waiting.splice(0)
    act(() => {
      for (const callback of due) callback()
    })
  }
  return { frames, play, waiting }
}

const mount = (focus: BoardFocus | undefined, extra: Partial<Parameters<typeof BoardCanvas>[0]> = {}) => {
  const client = createFakeTendClient({ status: "ready" } as never)
  const hand = timersByHand()
  const props = (next: BoardFocus | undefined, record: BoardRecord = drawing) => ({
    client,
    session: session({ plan: record }),
    diagramTimers: hand.timers,
    ...(next === undefined ? {} : { focus: next }),
    ...extra,
  })
  const view = render(<BoardCanvas {...CANVAS_TEST_PROPS} {...props(focus)} />)
  const svg = view.getByRole("img", { name: "review" })
  const shown = () => [...shownBoard(svg)] as [number, number, number, number]
  const shows = (box: { x: number; y: number; w: number; h: number }) => {
    const [x, y, w, h] = shown()
    return x <= box.x && y <= box.y && x + w >= box.x + box.w && y + h >= box.y + box.h
  }
  const mark = () => view.container.querySelector("[data-board-focus]")
  return { view, shown, shows, mark, advance: hand.advance, rerender: (next: BoardFocus | undefined, record: BoardRecord = drawing) => view.rerender(<BoardCanvas {...CANVAS_TEST_PROPS} {...props(next, record)} />) }
}

const shownOf = (camera: { x: number; y: number; scale: number }) => [
  -camera.x / camera.scale,
  -camera.y / camera.scale,
  SHEET.width / camera.scale,
  SHEET.height / camera.scale,
]

describe("a shape the host points at", () => {
  test("is framed with a margin and marked for a moment", () => {
    const it = mount({ shape: "far", element: null, nonce: 1 })
    expect(it.shows(far)).toBe(true)
    expect(it.shown()).toEqual([far.x + far.w / 2 - 400, far.y + far.h / 2 - 300, 800, 600])
    expect(it.mark()?.getAttribute("data-board-focus")).toBe("shape")
    it.advance(FOCUS_MARK_MS - 1)
    expect(it.mark()).not.toBeNull()
    it.advance(1)
    expect(it.mark()).toBeNull()
  })

  test("is framed once per nonce: the same nonce again leaves the person's camera, a new one frames it again", () => {
    const it = mount({ shape: "far", element: null, nonce: 1 })
    fireEvent.click(it.view.getByRole("button", { name: "Fit the drawing" }))
    const fitted = it.shown()
    expect(it.shows(far)).toBe(true)
    expect(fitted[2]).toBeGreaterThan(800)
    it.rerender({ shape: "far", element: null, nonce: 1 }, { ...drawing, revision: 2 })
    expect(it.shown()).toEqual(fitted)
    it.rerender({ shape: "far", element: null, nonce: 2 })
    expect(it.shown()).toEqual([far.x + far.w / 2 - 400, far.y + far.h / 2 - 300, 800, 600])
  })

  test("wears the selection's colour, not the app's accent", () => {
    const it = mount({ shape: "far", element: null, nonce: 1 })
    expect(it.mark()?.getAttribute("class")).toContain("stroke-board-selection")
    expect(it.mark()?.getAttribute("class")).not.toContain("stroke-accent")
  })

  test("in a group brings its group: its caption frames and marks the whole group", () => {
    const caption = { id: "caption", kind: "text", x: 3000, y: 2000, text: "caption", group: "g1" } as const
    const member = { id: "member", kind: "rect", x: 3000, y: 2040, w: 400, h: 200, text: "member", group: "g1" } as const
    const grouped: BoardRecord = { ...drawing, shapes: [...drawing.shapes, caption, member] }
    const it = mount(undefined)
    it.rerender({ shape: "caption", element: null, nonce: 1 }, grouped)
    expect(it.shows({ x: member.x, y: member.y, w: member.w, h: member.h })).toBe(true)
    expect(Number(it.mark()!.getAttribute("width"))).toBeGreaterThanOrEqual(member.w)
    expect(Number(it.mark()!.getAttribute("height"))).toBeGreaterThan(member.h)
  })

  test("that the board does not hold is nothing: the opening camera stands and nothing is marked", () => {
    const it = mount({ shape: "nowhere", element: null, nonce: 1 })
    expect(it.shown().map((value) => Number(value.toFixed(6)))).toEqual(shownOf(fitCamera(drawing.shapes, SHEET)).map((value) => Number(value.toFixed(6))))
    expect(it.mark()).toBeNull()
  })

  test("names an element inside an HTML page: once the page has loaded, the element is framed and marked, not the page", async () => {
    const it = mount({ shape: "page", element: { selector: "#t" }, nonce: 1 })
    await waitFor(() => expect(it.mark()?.getAttribute("data-board-focus")).toBe("element"))
    expect(it.shown()).toEqual([page.x - 400, page.y - 300, 800, 600])
    expect(Number(it.mark()!.getAttribute("x"))).toBe(page.x - 4)
    expect(Number(it.mark()!.getAttribute("y"))).toBe(page.y - 4)
  })

  test("an element the page does not have frames the page itself", async () => {
    const it = mount({ shape: "page", element: { selector: "#gone" }, nonce: 1 })
    await waitFor(() => expect(it.mark()?.getAttribute("data-board-focus")).toBe("shape"))
    expect(it.shows(page)).toBe(true)
  })

  test("glides there over frames where motion is welcome, and a hand's move stops the glide", () => {
    const hand = framesByHand()
    const it = mount({ shape: "far", element: null, nonce: 1 }, { prefersReducedMotion: () => false, liveFrames: hand.frames })
    const goal = [far.x + far.w / 2 - 400, far.y + far.h / 2 - 300, 800, 600]
    expect(it.shown()).not.toEqual(goal)
    for (let frame = 0; frame < FOCUS_GLIDE_FRAMES; frame++) hand.play()
    expect(it.shown().map((value) => Number(value.toFixed(6)))).toEqual(goal)
    expect(hand.waiting).toHaveLength(0)

    it.rerender({ shape: "near", element: null, nonce: 2 })
    hand.play()
    fireEvent.click(it.view.getByRole("button", { name: "Fit the drawing" }))
    const fitted = it.shown()
    expect(hand.waiting).toHaveLength(0)
    hand.play()
    expect(it.shown()).toEqual(fitted)
  })
})

describe("a board opened to its width", () => {
  const tall: BoardRecord = {
    name: "tall",
    revision: 1,
    shapes: [
      { id: "top", kind: "rect", x: 0, y: 0, w: 1440, h: 100 },
      { id: "bottom", kind: "rect", x: 0, y: 3000, w: 1440, h: 100 },
    ],
  }

  test("fits the drawing's width to the sheet and opens at its top, so only its height overflows", () => {
    const opened = widthCamera(tall.shapes, SHEET)
    expect(opened.scale).toBeCloseTo(720 / 1440, 10)
    expect(opened.x).toBeCloseTo(40, 8)
    expect(opened.y).toBeCloseTo(40, 8)
    expect(widthCamera([{ id: "a", kind: "rect", x: 0, y: 0, w: 1440, h: 100 }], SHEET)).toEqual({ scale: 0.5, x: 40, y: 275 })
    expect(widthCamera([], SHEET)).toEqual({ x: 0, y: 0, scale: 1 })

    const client = createFakeTendClient({ status: "ready" } as never)
    const view = render(<BoardCanvas {...CANVAS_TEST_PROPS} fitting="width" client={client} session={session({ tall, other: { revision: 1, shapes: [] } })} />)
    const svg = () => view.getByRole("img", { name: /tall|other/ })
    const shown = () => shownBoard(svg()).map((value) => Number(value.toFixed(6)))
    expect(shown()).toEqual(shownOf(opened).map((value) => Number(value.toFixed(6))))
    fireEvent.click(view.getByRole("button", { name: "Zoom to 100%" }))
    expect(shown()).not.toEqual(shownOf(opened).map((value) => Number(value.toFixed(6))))
    fireEvent.click(view.getByRole("button", { name: "Fit the drawing" }))
    expect(shown()).toEqual(shownOf(opened).map((value) => Number(value.toFixed(6))))
  })

  test("keeps a camera the board already has: the person's own move outlives a trip to another board", () => {
    const client = createFakeTendClient({ status: "ready" } as never)
    const view = render(<BoardCanvas {...CANVAS_TEST_PROPS} fitting="width" client={client} session={session({ tall, other: { revision: 1, shapes: [] } })} />)
    const shown = () => shownBoardText(view.getByRole("img", { name: /tall|other/ }))
    const opened = shown()
    fireEvent.click(view.getByRole("button", { name: "Zoom to 100%" }))
    const moved = shown()
    expect(moved).not.toBe(opened)
    const tabs = view.getAllByRole("tab")
    fireEvent.click(tabs[1]!)
    fireEvent.click(tabs[0]!)
    expect(shown()).toBe(moved)
  })
})

describe("framing a target with room", () => {
  test("a small box keeps scale 1 and its padded box stays centred", () => {
    const box = { x: 0, y: 0, w: 100, h: 40 }
    const padded = paddedBox(box)
    expect(padded).toEqual({ x: -32, y: -32, w: 164, h: 104 })
    const camera = frameCamera(padded, SHEET, "both")
    expect(camera.scale).toBe(1)
    expect(camera.x + (padded.x + padded.w / 2) * camera.scale).toBeCloseTo(SHEET.width / 2, 8)
    expect(camera.y + (padded.y + padded.h / 2) * camera.scale).toBeCloseTo(SHEET.height / 2, 8)
  })

  test("a tall doc framed by width is top-aligned with its padding above it", () => {
    const box = { x: 0, y: 0, w: 2000, h: 4000 }
    const padded = paddedBox(box)
    expect(padded).toEqual({ x: -300, y: -300, w: 2600, h: 4600 })
    const camera = frameCamera(padded, SHEET, "width")
    expect(camera.scale).toBeCloseTo(720 / 2600, 8)
    const top = camera.y + padded.y * camera.scale
    expect(top).toBeCloseTo(40, 6)
    expect(camera.y + box.y * camera.scale).toBeGreaterThan(top)
  })
})

describe("a target a narrow board cannot show at a readable size", () => {
  const wide: BoardRecord = { name: "review", revision: 1, shapes: [{ id: "far", kind: "rect", x: 0, y: 0, w: 2000, h: 200 }] }
  const original = globalThis.ResizeObserver
  let report: (() => void) | null = null
  class TestResizeObserver {
    constructor(private readonly announce: ResizeObserverCallback) {}
    observe() {
      report = () => {
        act(() => {
          this.announce([], this as unknown as ResizeObserver)
        })
      }
    }
    unobserve() {}
    disconnect() {
      report = null
    }
  }
  beforeEach(() => {
    report = null
    ;(globalThis as Record<string, unknown>).ResizeObserver = TestResizeObserver
  })
  afterEach(() => {
    ;(globalThis as Record<string, unknown>).ResizeObserver = original
  })
  const size = (surface: HTMLElement, width: number) => {
    surface.getBoundingClientRect = () => ({ width, height: 600, x: 0, y: 0, top: 0, left: 0, right: width, bottom: 600, toJSON: () => ({}) }) as DOMRect
    report?.()
  }

  test("asks the desk for room once, and frames only after the board has widened", () => {
    const asked: number[] = []
    const it = mount(undefined, { onNeedsRoom: (px) => asked.push(px) })
    const surface = it.view.getByRole("img", { name: "review" }).parentElement as HTMLElement
    size(surface, 300)
    it.rerender({ shape: "far", element: null, nonce: 1 }, wide)
    expect(asked).toEqual([1732])
    expect(it.mark()).toBeNull()
    size(surface, 2000)
    expect(it.mark()?.getAttribute("data-board-focus")).toBe("shape")
    expect(asked).toEqual([1732])
  })

  test("a target already readable asks for nothing", () => {
    const asked: number[] = []
    const it = mount({ shape: "near", element: null, nonce: 1 }, { onNeedsRoom: (px) => asked.push(px) })
    expect(asked).toEqual([])
    expect(it.mark()?.getAttribute("data-board-focus")).toBe("shape")
  })

  test("a board that never widens is framed against it anyway once the wait is up", () => {
    const asked: number[] = []
    const it = mount(undefined, { onNeedsRoom: (px) => asked.push(px) })
    const surface = it.view.getByRole("img", { name: "review" }).parentElement as HTMLElement
    size(surface, 300)
    it.rerender({ shape: "far", element: null, nonce: 1 }, wide)
    expect(it.mark()).toBeNull()
    it.advance(400)
    expect(it.mark()?.getAttribute("data-board-focus")).toBe("shape")
    expect(asked).toEqual([1732])
  })
})
