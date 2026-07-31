import "./test-dom"

import { act, cleanup, fireEvent, render } from "@testing-library/react"
import { afterEach, describe, expect, test } from "bun:test"
import { createRef } from "react"

import {
  AttachmentWindowManager,
  type AttachmentWindowClosed,
  type AttachmentWindowManagerHandle,
} from "./AttachmentWindowManager"
import {
  createFakeTendClient,
  type TendArtifactDocument,
  type TendArtifactView,
  type TendCanvasSnapshot,
} from "./client"
import type { SessionWindowArtifacts } from "./SessionAttachmentWindow"

afterEach(cleanup)

const snapshot = (
  revision: number,
  contextTitle: string,
  displayName?: string,
): TendCanvasSnapshot => ({
  revision,
  contexts: [
    {
      id: contextTitle.toLowerCase(),
      title: contextTitle,
      availability: "active",
      sessions: [
        {
          id: "fix-login",
          ...(displayName === undefined ? {} : { displayName }),
          attachmentId: "attachment-fix-login",
          lifecycle: "alive",
        },
      ],
    },
  ],
})

const client = () =>
  createFakeTendClient({
    status: "connecting",
  })

// A board is one canvas; a still canvas of nothing but text renders its
// marks as glance lines, so that is what these tests read the board's
// identity from.
const boardDocument = (text: string): TendArtifactDocument => ({
  version: 1,
  rootComponentId: "root",
  components: [
    { id: "root", type: "stack", children: ["surface"] },
    {
      id: "surface",
      type: "canvas",
      properties: {
        elements: [{ kind: "text", x: 20, y: 20, text, size: 18 }],
      },
    },
  ],
  data: {},
})

const boardView = (revision: number, text: string): TendArtifactView => ({
  sessionId: "fix-login",
  artifactId: "board",
  title: "Board",
  lifecycle: "active",
  revision,
  updatedAt: "2026-07-26T09:00:00.000Z",
  document: boardDocument(text),
})

// What the canvas advertises for `fix-login`. An empty `views` stands for a
// fingerprint whose lazy fetch has not landed yet.
const boards = (
  revision: number,
  text = "Board note",
  loaded = true,
): Readonly<Record<string, SessionWindowArtifacts>> => ({
  "attachment-fix-login": {
    sessionId: "fix-login",
    fingerprint: `board:${revision}`,
    views: loaded ? [boardView(revision, text)] : [],
  },
})

describe("attachment window manager", () => {
  test("opens one default window and reuses a minimized attachment", async () => {
    const manager = createRef<AttachmentWindowManagerHandle>()
    const closed: AttachmentWindowClosed[] = []
    const view = render(
      <AttachmentWindowManager
        ref={manager}
        client={client()}
        appearance="light"
        appVisible
        snapshot={snapshot(1, "Workers")}
        onClosed={(event) => closed.push(event)}
      />,
    )

    act(() => {
      manager.current?.open({
        attachmentId: "attachment-fix-login",
        title: "fix-login",
        contextTitle: "Workers",
        retention: "canvas",
      })
    })
    await act(async () => {
      await Promise.resolve()
    })
    const windowElement = view.getByRole("dialog", {
      name: "Session fix-login",
    })
    expect(windowElement.style.width).toBe(
      `${Math.min(680, window.innerWidth - 64, Math.max(560, Math.round(window.innerWidth * 0.38)))}px`,
    )
    expect(windowElement.style.height).toBe(
      `${Math.min(490, window.innerHeight - 138, Math.max(380, Math.round(window.innerHeight * 0.49)))}px`,
    )

    fireEvent.click(
      view.getByRole("button", { name: "Return to canvas from fix-login" }),
    )
    expect(windowElement.hidden).toBe(true)
    act(() => {
      manager.current?.open({
        attachmentId: "attachment-fix-login",
        title: "ignored replacement title",
        contextTitle: "Reviewers",
        retention: "independent",
      })
    })
    expect(
      view.container.querySelectorAll(
        '[data-attachment-id="attachment-fix-login"]',
      ),
    ).toHaveLength(1)
    expect(
      view.getByRole("heading", { name: "Workers / fix-login" }),
    ).toBeTruthy()

    const closeButton = view.getByRole("button", {
      name: "Close fix-login window; the session keeps running",
    })
    act(() => {
      closeButton.click()
      closeButton.click()
    })
    expect(closed).toEqual([
      { attachmentId: "attachment-fix-login", retention: "canvas" },
    ])
  })

  test("reconciles canvas windows without closing independent windows or notifying the parent", async () => {
    const manager = createRef<AttachmentWindowManagerHandle>()
    const closed: AttachmentWindowClosed[] = []
    const tendClient = client()
    const view = render(
      <AttachmentWindowManager
        ref={manager}
        client={tendClient}
        appearance="light"
        appVisible
        snapshot={snapshot(1, "Workers")}
        onClosed={(event) => closed.push(event)}
      />,
    )

    act(() => {
      manager.current?.open({
        attachmentId: "attachment-fix-login",
        title: "fix-login",
        contextTitle: "Workers",
        retention: "canvas",
      })
      manager.current?.open({
        attachmentId: "attachment-builder",
        title: "Context Builder",
        retention: "independent",
      })
    })
    await act(async () => {
      await Promise.resolve()
    })

    view.rerender(
      <AttachmentWindowManager
        ref={manager}
        client={tendClient}
        appearance="light"
        appVisible
        snapshot={snapshot(2, "Reviewers", "Review login")}
        onClosed={(event) => closed.push(event)}
      />,
    )
    expect(
      view.getByRole("heading", { name: "Reviewers / Review login" }),
    ).toBeTruthy()
    expect(
      view.getByRole("dialog", { name: "Session Context Builder" }),
    ).toBeTruthy()

    view.rerender(
      <AttachmentWindowManager
        ref={manager}
        client={tendClient}
        appearance="light"
        appVisible
        snapshot={{ revision: 3, contexts: [] }}
        onClosed={(event) => closed.push(event)}
      />,
    )
    expect(
      view.queryByRole("dialog", { name: "Session Review login" }),
    ).toBeNull()
    expect(
      view.getByRole("dialog", { name: "Session Context Builder" }),
    ).toBeTruthy()
    expect(closed).toEqual([])

    fireEvent.click(
      view.getByRole("button", {
        name: "Close Context Builder window; the session keeps running",
      }),
    )
    expect(closed).toEqual([
      { attachmentId: "attachment-builder", retention: "independent" },
    ])
  })

  test("resizes west, north, and southeast, anchoring the opposite edge and clamping to the minimum", async () => {
    const manager = createRef<AttachmentWindowManagerHandle>()
    const view = render(
      <AttachmentWindowManager
        ref={manager}
        client={client()}
        appearance="light"
        appVisible
        snapshot={snapshot(1, "Workers")}
        onClosed={() => {}}
      />,
    )
    act(() => {
      manager.current?.open({
        attachmentId: "attachment-fix-login",
        title: "fix-login",
        contextTitle: "Workers",
        retention: "canvas",
      })
    })
    await act(async () => {
      await Promise.resolve()
    })
    const sessionWindow = view.getByRole("dialog", { name: "Session fix-login" })
    const grip = (edge: string) =>
      sessionWindow.querySelector<HTMLElement>(`[data-resize-edge="${edge}"]`)!
    const box = () => ({
      x: Number.parseInt(sessionWindow.style.left, 10),
      y: Number.parseInt(sessionWindow.style.top, 10),
      width: Number.parseInt(sessionWindow.style.width, 10),
      height: Number.parseInt(sessionWindow.style.height, 10),
    })
    const opened = box()

    // West edge: the origin follows the pointer and the right edge stays put.
    fireEvent.pointerDown(grip("w"), {
      pointerId: 7,
      button: 0,
      clientX: opened.x,
      clientY: 300,
    })
    fireEvent.pointerMove(window, {
      pointerId: 7,
      clientX: opened.x - 60,
      clientY: 300,
    })
    const widened = box()
    expect(widened.x).toBe(opened.x - 60)
    expect(widened.width).toBe(opened.width + 60)
    expect(widened.x + widened.width).toBe(opened.x + opened.width)
    expect(widened.y).toBe(opened.y)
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
    fireEvent.pointerUp(window, { pointerId: 7 })

    // Releasing ends the gesture: later movement no longer resizes.
    fireEvent.pointerMove(window, {
      pointerId: 7,
      clientX: opened.x - 400,
      clientY: 300,
    })
    expect(box()).toEqual(clamped)

    // North edge: the origin rises and the bottom edge stays put.
    fireEvent.pointerDown(grip("n"), {
      pointerId: 8,
      button: 0,
      clientX: 500,
      clientY: clamped.y,
    })
    fireEvent.pointerMove(window, {
      pointerId: 8,
      clientX: 500,
      clientY: clamped.y - 30,
    })
    const taller = box()
    expect(taller.y).toBe(clamped.y - 30)
    expect(taller.height).toBe(clamped.height + 30)
    expect(taller.y + taller.height).toBe(clamped.y + clamped.height)
    expect(taller.x).toBe(clamped.x)
    expect(taller.width).toBe(clamped.width)
    fireEvent.pointerMove(window, {
      pointerId: 8,
      clientX: 500,
      clientY: clamped.y + 5_000,
    })
    expect(box().height).toBe(260)
    expect(box().y).toBe(clamped.y + clamped.height - 260)
    fireEvent.pointerUp(window, { pointerId: 8 })

    // South-east corner: both trailing edges grow, the origin never moves.
    const corner = box()
    fireEvent.pointerDown(grip("se"), {
      pointerId: 9,
      button: 0,
      clientX: corner.x + corner.width,
      clientY: corner.y + corner.height,
    })
    fireEvent.pointerMove(window, {
      pointerId: 9,
      clientX: corner.x + corner.width + 24,
      clientY: corner.y + corner.height + 18,
    })
    const grown = box()
    expect(grown.x).toBe(corner.x)
    expect(grown.y).toBe(corner.y)
    expect(grown.width).toBe(corner.width + 24)
    expect(grown.height).toBe(corner.height + 18)
    fireEvent.pointerUp(window, { pointerId: 9 })
  })

  test("keeps a maximized window fixed and restores its stored size", async () => {
    const manager = createRef<AttachmentWindowManagerHandle>()
    const view = render(
      <AttachmentWindowManager
        ref={manager}
        client={client()}
        appearance="light"
        appVisible
        snapshot={snapshot(1, "Workers")}
        onClosed={() => {}}
      />,
    )
    act(() => {
      manager.current?.open({
        attachmentId: "attachment-fix-login",
        title: "fix-login",
        contextTitle: "Workers",
        retention: "canvas",
      })
    })
    await act(async () => {
      await Promise.resolve()
    })
    const sessionWindow = view.getByRole("dialog", { name: "Session fix-login" })
    const openedWidth = Number.parseInt(sessionWindow.style.width, 10)

    fireEvent.click(view.getByRole("button", { name: "Maximize fix-login" }))
    expect(
      sessionWindow.classList.contains("session-window--maximized"),
    ).toBe(true)
    fireEvent.pointerDown(
      sessionWindow.querySelector<HTMLElement>('[data-resize-edge="e"]')!,
      { pointerId: 11, button: 0, clientX: 400, clientY: 300 },
    )
    fireEvent.pointerMove(window, {
      pointerId: 11,
      clientX: 700,
      clientY: 300,
    })
    fireEvent.pointerUp(window, { pointerId: 11 })

    fireEvent.click(view.getByRole("button", { name: "Restore fix-login" }))
    expect(sessionWindow.style.width).toBe(`${openedWidth}px`)
  })

  // The board sidebar. A window has room for it maximized always, and floating
  // only when the terminal keeps its minimum beside a full board column — the
  // default floating window is narrower than that, so these maximize first
  // except where the narrow path is what is under test.
  const openMaximized = async (
    manager: React.RefObject<AttachmentWindowManagerHandle | null>,
    view: ReturnType<typeof render>,
  ) => {
    act(() => {
      manager.current?.open({
        attachmentId: "attachment-fix-login",
        title: "fix-login",
        contextTitle: "Workers",
        retention: "canvas",
      })
    })
    await act(async () => {
      await Promise.resolve()
    })
    fireEvent.click(view.getByRole("button", { name: "Maximize fix-login" }))
  }

  /* No board, no chip — the landing's rule for session rows. A toggle over
     empty views opens onto nothing, which reads as a dead click. */
  test("a session with no board yet shows no toggle until one arrives", async () => {
    const manager = createRef<AttachmentWindowManagerHandle>()
    const tendClient = client()
    const managerWith = (
      sessionArtifacts: Readonly<Record<string, SessionWindowArtifacts>>,
    ) => (
      <AttachmentWindowManager
        ref={manager}
        client={tendClient}
        appearance="light"
        appVisible
        snapshot={snapshot(1, "Workers")}
        sessionArtifacts={sessionArtifacts}
        onClosed={() => {}}
      />
    )
    const view = render(managerWith(boards(4, "First board", false)))
    await openMaximized(manager, view)
    expect(
      view.queryByRole("button", { name: "Show the board for fix-login" }),
    ).toBeNull()

    view.rerender(managerWith(boards(4, "First board")))
    expect(
      view.getByRole("button", { name: "Show the board for fix-login" }),
    ).toBeTruthy()
  })

  /* Arriving is not being called. A drawing holds no "come look" the UI can
     read, so work that was already there when the window opened stays behind
     the toggle — the reveal belongs to writes the user has not seen, and only
     to those. */
  test("arrives onto already-written work with the board closed and quiet", async () => {
    const manager = createRef<AttachmentWindowManagerHandle>()
    const view = render(
      <AttachmentWindowManager
        ref={manager}
        client={client()}
        appearance="light"
        appVisible
        snapshot={snapshot(1, "Workers")}
        sessionArtifacts={boards(4, "Which branch?")}
        onClosed={() => {}}
      />,
    )
    await openMaximized(manager, view)

    expect(view.queryByText("Which branch?")).toBeNull()
    const toggle = view.getByRole("button", {
      name: "Show the board for fix-login",
    })
    expect(toggle.classList.contains("board-chip--call")).toBe(false)
    expect(toggle.getAttribute("aria-pressed")).toBe("false")

    // It is still one click away, and the click widens nothing it need not.
    fireEvent.click(toggle)
    expect(view.getByText("Which branch?")).toBeTruthy()
  })

  test("slides in on a write and stays dismissed until the next one", async () => {
    const manager = createRef<AttachmentWindowManagerHandle>()
    const tendClient = client()
    const managerWith = (
      sessionArtifacts: Readonly<Record<string, SessionWindowArtifacts>>,
    ) => (
      <AttachmentWindowManager
        ref={manager}
        client={tendClient}
        appearance="light"
        appVisible
        snapshot={snapshot(1, "Workers")}
        sessionArtifacts={sessionArtifacts}
        onClosed={() => {}}
      />
    )
    const view = render(managerWith(boards(4, "Quiet board")))
    await openMaximized(manager, view)
    expect(view.queryByText("Quiet board")).toBeNull()

    view.rerender(managerWith(boards(5, "Fresh ink")))
    expect(view.getByText("Fresh ink")).toBeTruthy()

    fireEvent.click(
      view.getByRole("button", { name: "Hide the board for fix-login" }),
    )
    expect(view.queryByText("Fresh ink")).toBeNull()

    // A snapshot that carries the same revision is not news, however often it
    // arrives — the dismissal holds.
    view.rerender(managerWith(boards(5, "Fresh ink")))
    expect(view.queryByText("Fresh ink")).toBeNull()

    view.rerender(managerWith(boards(6, "Newer ink")))
    expect(view.getByText("Newer ink")).toBeTruthy()
  })

  test("a move that lands where the window already is changes nothing downstream", async () => {
    // `resizeWindow` and `resizeBoard` each bail to the value they were given
    // when a pointer past a clamp keeps reporting the same result, and each
    // says in a comment why: re-rendering a window mid-drag re-renders the
    // terminal inside it. `moveWindow` did the `current.map(...)` without the
    // check, so every pointermove against a clamp produced a fresh array and a
    // fresh window object.
    //
    // A fresh array is a state change, so the manager re-renders and everything
    // downstream of it does too — including the terminal.
    //
    // The inline `onWindowCountChange` below is the probe: it is a new function
    // on every render of the manager, so its effect re-fires exactly when the
    // manager re-rendered. A drag against a clamp must produce no report.
    const manager = createRef<AttachmentWindowManagerHandle>()
    const reports: number[] = []
    const view = render(
      <AttachmentWindowManager
        ref={manager}
        client={client()}
        appearance="light"
        appVisible
        snapshot={snapshot(1, "Workers")}
        onWindowCountChange={(count) => reports.push(count)}
        onClosed={() => {}}
      />,
    )
    act(() => {
      manager.current?.open({
        attachmentId: "attachment-fix-login",
        title: "fix-login",
        contextTitle: "Workers",
        retention: "independent",
      })
    })
    await act(async () => {
      await Promise.resolve()
    })

    const frame = view.getByRole("group", {
      name: /^Window frame for fix-login/,
    })
    const windowElement = view.getByRole("dialog", {
      name: "Session fix-login",
    })
    fireEvent.pointerDown(frame, {
      pointerId: 7,
      button: 0,
      clientX: 400,
      clientY: 400,
    })
    // Far past the top-left clamp, three times. Every one of these resolves to
    // the same clamped origin.
    fireEvent.pointerMove(window, { pointerId: 7, clientX: -9000, clientY: -9000 })
    const clamped = {
      left: windowElement.style.left,
      top: windowElement.style.top,
    }
    const reportsAfterClamping = reports.length

    fireEvent.pointerMove(window, { pointerId: 7, clientX: -9100, clientY: -9100 })
    fireEvent.pointerMove(window, { pointerId: 7, clientX: -9200, clientY: -9200 })
    fireEvent.pointerUp(window, { pointerId: 7 })

    // The window has not moved...
    expect(windowElement.style.left).toBe(clamped.left)
    expect(windowElement.style.top).toBe(clamped.top)
    // ...so the manager never re-rendered on account of it.
    expect(reports.length).toBe(reportsAfterClamping)
  })

  test("a move that actually moves still moves", async () => {
    const manager = createRef<AttachmentWindowManagerHandle>()
    const view = render(
      <AttachmentWindowManager
        ref={manager}
        client={client()}
        appearance="light"
        appVisible
        snapshot={snapshot(1, "Workers")}
        onClosed={() => {}}
      />,
    )
    act(() => {
      manager.current?.open({
        attachmentId: "attachment-fix-login",
        title: "fix-login",
        contextTitle: "Workers",
        retention: "independent",
      })
    })
    await act(async () => {
      await Promise.resolve()
    })

    const frame = view.getByRole("group", {
      name: /^Window frame for fix-login/,
    })
    const windowElement = view.getByRole("dialog", {
      name: "Session fix-login",
    })
    const before = windowElement.style.left
    fireEvent.pointerDown(frame, {
      pointerId: 8,
      button: 0,
      clientX: 400,
      clientY: 400,
    })
    fireEvent.pointerMove(window, { pointerId: 8, clientX: 460, clientY: 400 })
    fireEvent.pointerUp(window, { pointerId: 8 })

    expect(windowElement.style.left).not.toBe(before)
  })

  test("drags the board wider, clamps it, and carries the width to the next window", async () => {
    const manager = createRef<AttachmentWindowManagerHandle>()
    const view = render(
      <AttachmentWindowManager
        ref={manager}
        client={client()}
        appearance="light"
        appVisible
        snapshot={snapshot(1, "Workers")}
        sessionArtifacts={{
          ...boards(4, "Which branch?"),
          "attachment-second": {
            sessionId: "second",
            fingerprint: "board:1",
            views: [
              {
                ...boardView(1, "Second board"),
                sessionId: "second",
              },
            ],
          },
        }}
        onClosed={() => {}}
      />,
    )
    await openMaximized(manager, view)
    fireEvent.click(
      view.getByRole("button", { name: "Show the board for fix-login" }),
    )
    const board = view.container.querySelector<HTMLElement>(
      ".session-window__board",
    )!
    expect(board.style.width).toBe("320px")

    // Leftward is wider: the board grows toward the terminal.
    const grip = view.getByRole("separator", {
      name: "Board width for fix-login",
    })
    fireEvent.pointerDown(grip, { pointerId: 3, button: 0, clientX: 800 })
    fireEvent.pointerMove(window, { pointerId: 3, clientX: 690 })
    expect(board.style.width).toBe("430px")

    // Past the clamp the terminal keeps its minimum and the width stops.
    fireEvent.pointerMove(window, { pointerId: 3, clientX: -4000 })
    fireEvent.pointerUp(window, { pointerId: 3 })
    const clamped = window.innerWidth - 420
    expect(board.style.width).toBe(`${clamped}px`)

    // Arrow keys move the splitter the same way the pointer does.
    fireEvent.keyDown(grip, { key: "ArrowRight" })
    expect(board.style.width).toBe(`${clamped - 16}px`)

    // A window opened afterwards agrees with the width the user settled on.
    act(() => {
      manager.current?.open({
        attachmentId: "attachment-second",
        title: "second",
        contextTitle: "Workers",
        retention: "independent",
      })
    })
    await act(async () => {
      await Promise.resolve()
    })
    fireEvent.click(view.getByRole("button", { name: "Maximize second" }))
    fireEvent.click(
      view.getByRole("button", { name: "Show the board for second" }),
    )
    expect(
      view.container.querySelector<HTMLElement>(
        '[data-attachment-id="attachment-second"] .session-window__board',
      )?.style.width,
    ).toBe(`${clamped - 16}px`)
  })

  test("pulses the toggle when a write lands in a floating window too narrow to hold it", async () => {
    const manager = createRef<AttachmentWindowManagerHandle>()
    const tendClient = client()
    const managerWith = (
      sessionArtifacts: Readonly<Record<string, SessionWindowArtifacts>>,
    ) => (
      <AttachmentWindowManager
        ref={manager}
        client={tendClient}
        appearance="light"
        appVisible
        snapshot={snapshot(1, "Workers")}
        sessionArtifacts={sessionArtifacts}
        onClosed={() => {}}
      />
    )
    const view = render(managerWith(boards(4, "Quiet board")))
    act(() => {
      manager.current?.open({
        attachmentId: "attachment-fix-login",
        title: "fix-login",
        contextTitle: "Workers",
        retention: "canvas",
      })
    })
    await act(async () => {
      await Promise.resolve()
    })

    // The write asks for the board; the floating window cannot hold it, so the
    // call arrives as a pulse on the toggle instead of a column nobody can see.
    view.rerender(managerWith(boards(5, "Which branch?")))

    const sessionWindow = view.getByRole("dialog", { name: "Session fix-login" })
    expect(Number.parseInt(sessionWindow.style.width, 10)).toBeLessThan(740)
    expect(view.queryByText("Which branch?")).toBeNull()
    const toggle = view.getByRole("button", {
      name: "Show the board for fix-login, needs you",
    })
    expect(toggle.classList.contains("board-chip--call")).toBe(true)

    fireEvent.click(toggle)
    expect(Number.parseInt(sessionWindow.style.width, 10)).toBe(
      Math.min(740, window.innerWidth - 24),
    )
    expect(view.getByText("Which branch?")).toBeTruthy()
  })
})
