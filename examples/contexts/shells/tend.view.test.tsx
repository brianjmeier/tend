import "./test-dom"

import { afterEach, describe, expect, test } from "bun:test"
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react"
import { TendViewProvider, type TendBoardContext } from "tend/ui"

import ShellsView from "./tend.view"

afterEach(cleanup)

const context = (sessions: TendBoardContext["sessions"] = []) => ({
  id: "shells",
  title: "Shells",
  updatedRevision: 0,
  draw: null,
  view: null,
  pendingVersion: null,
  sessions,
  frame: null,
})

describe("the Shells view", () => {
  test("offers one button for the action and keeps its label while pending", async () => {
    let finish!: (value: object) => void
    const dispatched: Array<[string, object]> = []
    const pending = new Promise<object>((resolve) => {
      finish = resolve
    })
    const props = {
      draw: null,
      sessions: [],
      frame: null,
      stage: { key: null, open: () => {}, close: () => {} },
      rail: false,
      dispatch: (action: string, input: object) => {
        dispatched.push([action, input])
        return pending
      },
    }
    const view = render(
      <TendViewProvider runtime={{ context: context(), titleId: "shells-title" }}>
        <ShellsView {...props} />
      </TendViewProvider>,
    )

    const button = view.getByRole("button", { name: "Open shell" })
    const emptyState = view.getByText("No shell sessions.")
    expect(button.parentElement?.classList.contains("tend-stack")).toBe(true)
    expect(button.parentElement?.contains(emptyState)).toBe(true)
    fireEvent.click(button)
    expect(dispatched).toEqual([["open-shell", {}]])
    expect(button.textContent).toBe("Open shell")
    expect(button.getAttribute("aria-busy")).toBe("true")
    expect(button.hasAttribute("disabled")).toBe(true)

    finish({ id: "shell-1" })
    await waitFor(() => expect(button.hasAttribute("disabled")).toBe(false))
  })

  test("renders the spawned shell as a standard 0.1.7 card", () => {
    const shell = {
      id: "shell-1",
      displayName: "Shell",
      alive: true,
      machine: "local",
      terminal: "zellij",
      mail: { revision: 0, count: 0 },
      card: { context: null, agent: null },
    }
    const boardContext = context([shell])
    const view = render(
      <TendViewProvider runtime={{ context: boardContext, titleId: "shells-title" }}>
        <ShellsView
          draw={null}
          sessions={[shell]}
          frame={null}
          stage={{ key: null, open: () => {}, close: () => {} }}
          rail={false}
          dispatch={async () => ({})}
        />
      </TendViewProvider>,
    )

    expect(view.getByText("Shell").closest(".session-card")).not.toBeNull()
    expect(view.queryByText("No shell sessions.")).toBeNull()
  })

  test("prints an action failure and allows another attempt", async () => {
    const view = render(
      <TendViewProvider runtime={{ context: context(), titleId: "shells-title" }}>
        <ShellsView
          draw={null}
          sessions={[]}
          frame={null}
          stage={{ key: null, open: () => {}, close: () => {} }}
          rail={false}
          dispatch={async () => {
            throw new Error("shell failed")
          }}
        />
      </TendViewProvider>,
    )

    const button = view.getByRole("button", { name: "Open shell" })
    fireEvent.click(button)
    expect((await view.findByRole("alert")).textContent).toBe("shell failed")
    expect(button.hasAttribute("disabled")).toBe(false)
    expect(button.hasAttribute("aria-busy")).toBe(false)
  })
})
