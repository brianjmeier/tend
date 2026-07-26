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
  type TendCanvasSnapshot,
} from "./client"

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
})
