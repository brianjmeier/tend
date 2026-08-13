import "./test-dom"

import { act, cleanup, fireEvent, render } from "@testing-library/react"
import { afterEach, describe, expect, test } from "bun:test"
import { createRef } from "react"

import {
  AttachmentWindowManager,
  type AttachmentWindowClosed,
  type AttachmentWindowManagerHandle,
  type OpenAttachmentWindowInput,
} from "./AttachmentWindowManager"
import {
  asProductionRepublishes,
  createFakeTendClient,
  type TendCanvasSnapshot,
} from "./client"

afterEach(cleanup)

/** One context holding one session. `displayName` is the knob the rename test
 * turns; everything else is the same canvas twice. */
const snapshot = (
  revision: number,
  contextTitle: string,
  displayName = "fix-login",
): TendCanvasSnapshot =>
  asProductionRepublishes({
    revision,
    contexts: [
      {
        id: contextTitle.toLowerCase(),
        title: contextTitle,
        updatedRevision: revision,
        draw: null,
        view: null,
        pendingVersion: null,
        sessions: [
          {
            id: "fix-login",
            displayName,
            alive: true,
            machine: "here",
            terminal: "zellij",
            mail: { revision: 0, count: 0 },
            card: { context: null, agent: null },
          },
        ],
        frame: null,
      },
    ],
  })

const emptyCanvas: TendCanvasSnapshot = { revision: 9, contexts: [] }

/* A PTY that answers and then says nothing. The fake client's stand-in port
   rejects every attach, and a failed attachment terminates the window holding
   it — every window in here would close the instant it opened. */
const attachingClient = () =>
  createFakeTendClient(
    { status: "connecting" },
    {
      attachment: {
        attach: async () => {},
        write: async () => {},
        resize: async () => {},
        detach: async () => {},
      },
    },
  )

// What a window opens at, computed the way the manager computes it, so the
// assertions read against this viewport rather than a hard-coded 1024×768.
const defaultWidth = () =>
  Math.min(
    680,
    window.innerWidth - 64,
    Math.max(560, Math.round(window.innerWidth * 0.38)),
  )

const mount = (canvas: TendCanvasSnapshot) => {
  const manager = createRef<AttachmentWindowManagerHandle>()
  const closed: AttachmentWindowClosed[] = []
  const counts: number[] = []
  const client = attachingClient()
  // Stable identity: an inline callback is a new function every render, so the
  // count effect would re-fire and report counts that had not changed.
  const onWindowCountChange = (count: number) => counts.push(count)
  const element = (shown: TendCanvasSnapshot) => (
    <AttachmentWindowManager
      ref={manager}
      client={client}
      appearance="light"
      appVisible
      snapshot={shown}
      onWindowCountChange={onWindowCountChange}
      onClosed={(event) => closed.push(event)}
    />
  )
  const view = render(element(canvas))
  return {
    view,
    closed,
    counts,
    show: (next: TendCanvasSnapshot) => view.rerender(element(next)),
    open: async (input: OpenAttachmentWindowInput) => {
      act(() => {
        manager.current?.open(input)
      })
      await act(async () => {
        await Promise.resolve()
      })
    },
  }
}

const fixLogin = {
  attachmentId: "fix-login",
  title: "fix-login",
  contextTitle: "Workers",
  retention: "canvas",
} as const

const builder = {
  attachmentId: "builder",
  title: "Context Builder",
  retention: "independent",
} as const

describe("attachment window manager", () => {
  test("opens a session full-screen, shrinks to its prepared floating size, and reuses it", async () => {
    const canvas = mount(snapshot(1, "Workers"))
    await canvas.open(fixLogin)

    const windowElement = canvas.view.getByRole("dialog", {
      name: "Session fix-login",
    })
    expect(windowElement.classList.contains("session-window--maximized")).toBe(
      true,
    )
    fireEvent.click(
      canvas.view.getByRole("button", {
        name: "Shrink fix-login to floating window",
      }),
    )
    expect(
      canvas.view.getByRole("button", { name: "Open fix-login full screen" }),
    ).toBeTruthy()
    expect(windowElement.style.width).toBe(`${defaultWidth()}px`)
    expect(windowElement.style.height).toBe(
      `${Math.min(490, window.innerHeight - 138, Math.max(380, Math.round(window.innerHeight * 0.49)))}px`,
    )
    expect(
      canvas.view.getByRole("heading", { name: "Workers / fix-login" }),
    ).toBeTruthy()

    // Minimized is still open: asking again raises the window that is there
    // rather than growing a second one, and the title it is asked with does not
    // overwrite the one the snapshot keeps current.
    fireEvent.click(
      canvas.view.getByRole("button", {
        name: "Return to canvas from fix-login",
      }),
    )
    expect(windowElement.hidden).toBe(true)

    await canvas.open({
      ...fixLogin,
      title: "ignored replacement title",
      contextTitle: "Reviewers",
      retention: "independent",
    })
    expect(
      canvas.view.container.querySelectorAll('[data-attachment-id="fix-login"]'),
    ).toHaveLength(1)
    expect(windowElement.hidden).toBe(false)
    expect(
      canvas.view.getByRole("heading", { name: "Workers / fix-login" }),
    ).toBeTruthy()
  })

  test("follows a rename, drops a canvas window when its session leaves, and keeps an independent one", async () => {
    const canvas = mount(snapshot(1, "Workers"))
    await canvas.open(fixLogin)
    await canvas.open(builder)

    // A canvas window wears whatever the snapshot last said about its session.
    canvas.show(snapshot(2, "Reviewers", "Review login"))
    expect(
      canvas.view.getByRole("heading", { name: "Reviewers / Review login" }),
    ).toBeTruthy()

    // The session leaves. Its window goes with it, silently — nobody asked for
    // this close, so nothing is reported. The independent window is not the
    // canvas's to take; it never stood on a snapshot to begin with.
    canvas.show(emptyCanvas)
    expect(
      canvas.view.queryByRole("dialog", { name: "Session Review login" }),
    ).toBeNull()
    expect(
      canvas.view.getByRole("dialog", { name: "Session Context Builder" }),
    ).toBeTruthy()
    expect(canvas.closed).toEqual([])

    // A hand close was asked for, so it is reported — once, however many times
    // the button is pressed.
    const closeButton = canvas.view.getByRole("button", {
      name: "Close Context Builder window; the session keeps running",
    })
    act(() => {
      closeButton.click()
      closeButton.click()
    })
    expect(canvas.closed).toEqual([
      { attachmentId: "builder", retention: "independent" },
    ])
  })

  test("reports how many windows are open as they come and go", async () => {
    const canvas = mount(snapshot(1, "Workers"))
    expect(canvas.counts).toEqual([0])

    await canvas.open(fixLogin)
    await canvas.open(builder)
    expect(canvas.counts).toEqual([0, 1, 2])

    // Both routes out of the list are counted: a hand close, and a canvas
    // window whose session left the snapshot.
    fireEvent.click(
      canvas.view.getByRole("button", {
        name: "Close Context Builder window; the session keeps running",
      }),
    )
    canvas.show(emptyCanvas)
    expect(canvas.counts).toEqual([0, 1, 2, 1, 0])
  })

  test("keeps one full-screen take-over while other sessions remain floating", async () => {
    const canvas = mount(snapshot(1, "Workers"))
    await canvas.open(fixLogin)
    await canvas.open(builder)

    expect(
      canvas.view.container.querySelectorAll(".session-window--maximized"),
    ).toHaveLength(1)
    expect(
      canvas.view
        .getByRole("dialog", { name: "Session Context Builder" })
        .classList.contains("session-window--maximized"),
    ).toBe(true)
  })

  test("resizes from the west edge against its anchor and stops at the minimum", async () => {
    const canvas = mount(snapshot(1, "Workers"))
    await canvas.open(fixLogin)
    fireEvent.click(
      canvas.view.getByRole("button", {
        name: "Shrink fix-login to floating window",
      }),
    )

    const sessionWindow = canvas.view.getByRole("dialog", {
      name: "Session fix-login",
    })
    const box = () => ({
      x: Number.parseInt(sessionWindow.style.left, 10),
      y: Number.parseInt(sessionWindow.style.top, 10),
      width: Number.parseInt(sessionWindow.style.width, 10),
      height: Number.parseInt(sessionWindow.style.height, 10),
    })
    const opened = box()

    // The origin follows the pointer west and the right edge stays put.
    fireEvent.pointerDown(
      sessionWindow.querySelector<HTMLElement>('[data-resize-edge="w"]')!,
      { pointerId: 7, button: 0, clientX: opened.x, clientY: 300 },
    )
    fireEvent.pointerMove(window, {
      pointerId: 7,
      clientX: opened.x - 60,
      clientY: 300,
    })
    const widened = box()
    expect(widened.x).toBe(opened.x - 60)
    expect(widened.width).toBe(opened.width + 60)
    expect(widened.x + widened.width).toBe(opened.x + opened.width)
    expect(widened.height).toBe(opened.height)

    // Dragging the same edge far past the minimum clamps instead of inverting.
    fireEvent.pointerMove(window, {
      pointerId: 7,
      clientX: opened.x + 5_000,
      clientY: 300,
    })
    const clamped = box()
    expect(clamped.width).toBe(420)
    expect(clamped.x).toBe(opened.x + opened.width - 420)

    // Releasing ends the gesture: later movement no longer resizes.
    fireEvent.pointerUp(window, { pointerId: 7 })
    fireEvent.pointerMove(window, {
      pointerId: 7,
      clientX: opened.x - 400,
      clientY: 300,
    })
    expect(box()).toEqual(clamped)
  })

  test("keeps a maximized window fixed and restores the size it was resized to", async () => {
    const canvas = mount(snapshot(1, "Workers"))
    await canvas.open(fixLogin)
    fireEvent.click(
      canvas.view.getByRole("button", {
        name: "Shrink fix-login to floating window",
      }),
    )
    const sessionWindow = canvas.view.getByRole("dialog", {
      name: "Session fix-login",
    })

    // Shift-arrow on the frame resizes. That size is what a restore returns to,
    // and a drag while maximized must not disturb it.
    fireEvent.keyDown(
      canvas.view.getByRole("group", { name: /^Window frame for fix-login/ }),
      { key: "ArrowRight", shiftKey: true },
    )
    const resizedWidth = Number.parseInt(sessionWindow.style.width, 10)
    expect(resizedWidth).toBe(defaultWidth() + 16)

    fireEvent.click(
      canvas.view.getByRole("button", { name: "Open fix-login full screen" }),
    )
    expect(sessionWindow.classList.contains("session-window--maximized")).toBe(
      true,
    )
    fireEvent.pointerDown(
      sessionWindow.querySelector<HTMLElement>('[data-resize-edge="e"]')!,
      { pointerId: 11, button: 0, clientX: 400, clientY: 300 },
    )
    fireEvent.pointerMove(window, { pointerId: 11, clientX: 700, clientY: 300 })
    fireEvent.pointerUp(window, { pointerId: 11 })

    fireEvent.click(
      canvas.view.getByRole("button", {
        name: "Shrink fix-login to floating window",
      }),
    )
    expect(sessionWindow.style.width).toBe(`${resizedWidth}px`)
  })
})
