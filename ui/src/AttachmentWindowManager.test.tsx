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
})
