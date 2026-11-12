import "./test-dom"

import { afterEach, describe, expect, test } from "bun:test"
import { cleanup, fireEvent, render, waitFor } from "@ui/test-support/render"
import { useState, type ReactNode } from "react"
import { TendViewProvider, type TendBoardStation } from "tend/kit"

import ShellsView from "./tend.view"

afterEach(cleanup)

const station = (sessions: TendBoardStation["sessions"] = []): TendBoardStation => ({
  id: "shells",
  title: "Shells",
  updatedRevision: 0,
  draw: null,
  view: null,
  sessions,
  frame: null,
  childRoles: [],
})

function Page({ children, sessions = [] }: { readonly children: ReactNode; readonly sessions?: TendBoardStation["sessions"] }) {
  const [slot, setSlot] = useState<HTMLElement | null>(null)
  return (
    <TendViewProvider runtime={{ station: station(sessions), titleId: "shells-title", now: 0, titleActions: slot }}>
      <span data-title-actions-for="shells" ref={setSlot} />
      {children}
    </TendViewProvider>
  )
}

const stage = { key: null, open: () => {}, close: () => {}, openSession: () => {} }

describe("the Shells view", () => {
  test("one verb in the header — Open shell — dispatches, waits while pending, then is pressable again", async () => {
    let finish!: (value: object) => void
    const dispatched: Array<[string, object]> = []
    const pending = new Promise<object>((resolve) => {
      finish = resolve
    })
    const view = render(
      <Page>
        <ShellsView draw={null} sessions={[]} frame={null} stage={stage} dispatch={(action, input) => (dispatched.push([action, input]), pending)} />
      </Page>,
    )
    const button = view.getByRole("button", { name: "Open shell" })
    expect(button.closest("[data-title-actions-for]")).not.toBeNull()
    expect(view.getByText("No shell sessions")).toBeDefined()
    fireEvent.click(button)
    expect(dispatched).toEqual([["open-shell", {}]])
    expect((button as HTMLButtonElement).disabled).toBe(true)
    finish({ id: "shell-1" })
    await waitFor(() => expect((button as HTMLButtonElement).disabled).toBe(false))
  })

  test("a spawned shell is a row", () => {
    const shell = { id: "shell-1", callsign: "called-shell-1", identityRevision: 0, displayName: "Shell", alive: true, machine: "local", terminal: "zellij", mail: { revision: 0, count: 0 }, card: { station: null, agent: null }, board: { template: { id: "blank", regions: [] }, proposals: [] } }
    const view = render(
      <Page sessions={[shell]}>
        <ShellsView draw={null} sessions={[shell]} frame={null} stage={stage} dispatch={async () => ({})} />
      </Page>,
    )
    expect(view.getByRole("button", { name: /^Shell/ })).toBeDefined()
    expect(view.queryByText("No shell sessions")).toBeNull()
  })

  test("prints an action failure and allows another attempt", async () => {
    const view = render(
      <Page>
        <ShellsView
          draw={null}
          sessions={[]}
          frame={null}
          stage={stage}
          dispatch={async () => {
            throw new Error("shell failed")
          }}
        />
      </Page>,
    )
    const button = view.getByRole("button", { name: "Open shell" })
    fireEvent.click(button)
    expect((await view.findByRole("alert")).textContent).toBe("shell failed")
    expect((button as HTMLButtonElement).disabled).toBe(false)
  })
})
