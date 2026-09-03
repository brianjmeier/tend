/**
 * The board companion: the same canvas, a finger's palette, a pinch —
 * and the stroke a pen draws riding the wire exactly as the mouse's does.
 */

import "../test-dom"

import { afterEach, describe, expect, test } from "bun:test"
import { cleanup, fireEvent, render } from "@testing-library/react"

import type { BoardPatchInput } from "../../../src/tend/index"
import { createFakeTendClient, type TendBoardSession } from "../client"
import { BoardCanvas, companionOf, pinchCamera, ZOOM_MAX } from "./BoardCanvas"
import { BoardScreen } from "./BoardScreen"

const TEST_HAND = { kind: "tablet", name: "iPad" } as const

afterEach(cleanup)

const session = (): TendBoardSession => ({
  id: "sess-1",
  displayName: "Notifications rollout",
  alive: true,
  machine: "local",
  terminal: "pi",
  mail: { revision: 0, count: 0 },
  card: { context: null, agent: null },
  conversation: {
    program: "pi",
    status: "idle",
    revision: 1,
    epoch: 1,
    pendingRequests: 0,
    boards: {
      plan: {
        name: "rollout",
        revision: 2,
        shapes: [{ id: "intake", kind: "rect", x: 40, y: 60, w: 160, h: 56, text: "intake" }],
      },
    },
  },
})

const world = () => {
  const patches: BoardPatchInput[] = []
  const client = createFakeTendClient({ status: "ready" } as never, {
    patchBoard: (input) => {
      patches.push(input)
      return Promise.resolve()
    },
  })
  return { client, patches }
}

const toolNames = (toolbar: HTMLElement): string[] =>
  [...toolbar.querySelectorAll("button")].map((button) => button.getAttribute("aria-label") ?? "")

describe("which companion a frame calls for", () => {
  test("a phone under 720px, a rail for a tall tablet, the foot otherwise", () => {
    expect(companionOf({ width: 390, height: 844 })).toBe("phone")
    expect(companionOf({ width: 820, height: 1180 })).toBe("tablet-portrait")
    expect(companionOf({ width: 1180, height: 820 })).toBe("tablet")
  })
})

describe("the pinch", () => {
  test("fingers moving apart magnify around their midpoint, within the zoom bounds", () => {
    const from = { camera: { x: 0, y: 0, scale: 1 }, a: { x: 100, y: 100 }, b: { x: 200, y: 100 } }
    const next = pinchCamera(from, { x: 50, y: 100 }, { x: 250, y: 100 })
    expect(next.scale).toBe(2)
    /* The board point that stood under the first midpoint (150,100) is
       still under the current one. */
    expect(next.x + 150 * next.scale).toBe(150)
    expect(next.y + 100 * next.scale).toBe(100)
    const huge = pinchCamera(from, { x: 0, y: 0 }, { x: 100_000, y: 0 })
    expect(huge.scale).toBe(ZOOM_MAX)
    /* Fingers that have not moved leave the camera alone. */
    expect(pinchCamera(from, from.a, from.b)).toEqual(from.camera)
  })
})

describe("the palette a finger presses", () => {
  test("the tablet keeps every tool in a 40px cell, with no key letters (h4, h7)", () => {
    const it = world()
    const view = render(<BoardScreen viewer={TEST_HAND} client={it.client} session={session()} companion="tablet" />)
    const toolbar = view.getByRole("toolbar", { name: "Tools" })
    expect(toolbar.getAttribute("data-companion")).toBe("tablet")
    expect(toolNames(toolbar)).toEqual([
      "Select", "Hand", "Smart draw", "Rectangle", "Diamond", "Ellipse", "Arrow", "Line", "Pencil", "Text", "Eraser",
      "Colour · ink", "Undo", "Redo",
    ])
    for (const button of [...toolbar.querySelectorAll("button")].slice(0, 12)) {
      expect(button.className).toContain("w-10")
      expect(button.className).toContain("h-10")
    }
    expect(toolbar.querySelector(".text-\\[9px\\]")).toBeNull()
    expect(toolbar.getAttribute("aria-orientation")).toBeNull()
  })

  test("the tablet in portrait keeps the same strip at the sheet's foot — the rail is retired (h7)", () => {
    const it = world()
    const view = render(<BoardScreen viewer={TEST_HAND} client={it.client} session={session()} companion="tablet-portrait" />)
    const toolbar = view.getByRole("toolbar", { name: "Tools" })
    expect(toolbar.getAttribute("aria-orientation")).toBeNull()
    expect(toolbar.className).not.toContain("flex-col")
    expect(toolbar.className).toContain("left-1/2")
    expect(view.container.querySelector("[data-board-companion]")?.getAttribute("data-board-companion")).toBe(
      "tablet-portrait",
    )
  })

  test("the phone keeps Select, both pencils, the colour and undo", () => {
    const it = world()
    const view = render(<BoardScreen viewer={TEST_HAND} client={it.client} session={session()} companion="phone" />)
    const toolbar = view.getByRole("toolbar", { name: "Tools" })
    expect(toolNames(toolbar)).toEqual([
      "Select", "Smart draw", "Pencil", "Colour · ink", "Undo",
    ])
    expect(view.getByRole("button", { name: "Smart draw" }).getAttribute("aria-pressed")).toBe("true")
  })
})

describe("a pen on the sheet", () => {
  test("a stroke drawn with a pen reaches board.patch as one path", () => {
    const it = world()
    const view = render(<BoardScreen viewer={TEST_HAND} client={it.client} session={session()} companion="tablet" />)
    fireEvent.click(view.getByRole("button", { name: "Pencil" }))
    const svg = view.getByRole("img", { name: "rollout" })
    const pen = { pointerId: 7, pointerType: "pen", button: 0 }
    fireEvent.pointerDown(svg, { ...pen, clientX: 300, clientY: 300 })
    fireEvent.pointerMove(svg, { ...pen, clientX: 320, clientY: 330 })
    fireEvent.pointerMove(svg, { ...pen, clientX: 360, clientY: 340 })
    fireEvent.pointerUp(svg, { ...pen, clientX: 360, clientY: 340 })
    expect(it.patches.length).toBe(1)
    const ops = it.patches[0]!.ops
    expect(ops[0]?.op).toBe("add")
    expect((ops[0] as { shape: { kind: string } }).shape.kind).toBe("path")
  })

  test("a second finger turns the stroke into a pinch, and nothing is sent", () => {
    const it = world()
    const view = render(<BoardScreen viewer={TEST_HAND} client={it.client} session={session()} companion="tablet" />)
    fireEvent.click(view.getByRole("button", { name: "Pencil" }))
    const svg = view.getByRole("img", { name: "rollout" })
    const one = { pointerId: 1, pointerType: "touch", button: 0 }
    const two = { pointerId: 2, pointerType: "touch", button: 0 }
    const zoomBefore = view.getByRole("button", { name: "Zoom to 100%" }).getAttribute("data-zoom")
    fireEvent.pointerDown(svg, { ...one, clientX: 100, clientY: 100 })
    fireEvent.pointerMove(svg, { ...one, clientX: 110, clientY: 110 })
    fireEvent.pointerDown(svg, { ...two, clientX: 200, clientY: 100 })
    fireEvent.pointerMove(svg, { ...two, clientX: 300, clientY: 100 })
    fireEvent.pointerUp(svg, { ...two, clientX: 300, clientY: 100 })
    fireEvent.pointerUp(svg, { ...one, clientX: 110, clientY: 110 })
    expect(it.patches.length).toBe(0)
    const zoomAfter = view.getByRole("button", { name: "Zoom to 100%" }).getAttribute("data-zoom")
    expect(Number(zoomAfter)).toBeGreaterThan(Number(zoomBefore))
  })
})

describe("who else is on the board", () => {
  const seen = (): TendBoardSession => {
    const base = session()
    return {
      ...base,
      conversation: {
        ...base.conversation!,
        boardViewers: {
          plan: [
            { kind: "desktop", name: "Brian's MacBook", since: "2026-08-29T00:00:00.000Z" },
            { kind: "tablet", name: "iPad", since: "2026-08-29T00:00:01.000Z" },
          ],
        },
      },
    }
  }
  const quietTimers = { setInterval: () => 1, clearInterval: () => {} }

  test("prints every other hand as a chip, and announces its own", async () => {
    const calls: unknown[] = []
    const client = createFakeTendClient({ status: "ready" } as never, {
      presence: {
        present: (input) => {
          calls.push(input)
          return Promise.resolve({ kind: input.viewer.kind, name: "iPad" })
        },
        absent: () => Promise.resolve(),
      },
    })
    /* The screen announces; its sheet wears no chips (the phone's bar
       prints them) — the canvas alone draws them over its corner. */
    const screen = render(
      <BoardScreen
        client={client}
        session={seen()}
        companion="tablet"
        viewer={{ kind: "tablet", name: "iPad" }}
        presenceTimers={quietTimers}
      />,
    )
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(screen.container.querySelector("[data-board-hands]")).toBeNull()
    screen.unmount()
    const view = render(
      <BoardCanvas
        client={client}
        session={seen()}
        companion="tablet"
        viewer={{ kind: "tablet", name: "iPad" }}
        presenceTimers={quietTimers}
      />,
    )
    const chips = [...view.container.querySelectorAll("[data-board-viewer]")]
    expect(chips.map((chip) => chip.textContent)).toEqual(["mac"])
    expect(chips[0]!.getAttribute("title")).toBe("Brian's MacBook")
    /* The hands stand beside the zoom pill's anchor, below it — never on
       it (Brian's phone chip sat on the pill). */
    const hands = view.container.querySelector("[data-board-hands]")!
    const pill = view.container.querySelector("[data-zoom]")!.closest("div")!
    expect(hands.parentElement).toBe(pill.parentElement)
    expect(hands.className).toContain("top-[48px]")
    expect(pill.className).toContain("top-[10px]")
    expect(calls[0]).toEqual({
      session: "sess-1",
      board: "plan",
      viewer: { kind: "tablet", id: expect.any(String) },
    })
  })

  test("nobody else, no chips", () => {
    const client = createFakeTendClient({ status: "ready" } as never, {
      presence: {
        present: ({ viewer }) => Promise.resolve({ kind: viewer.kind, name: "iPad" }),
        absent: () => Promise.resolve(),
      },
    })
    const view = render(
      <BoardCanvas
        client={client}
        session={session()}
        companion="phone"
        viewer={{ kind: "phone", name: "Android phone" }}
        presenceTimers={quietTimers}
      />,
    )
    expect(view.container.querySelector("[data-board-hands]")).toBeNull()
  })
})
