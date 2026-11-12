import { afterEach, expect, test } from "bun:test"
import { cleanup, fireEvent, render } from "../../test-support/render"
import { Sidebar, type SidebarHandlers } from "./Sidebar"
import type { SidebarSectionModel } from "./sidebar-model"
import { MachineRecoveryProvider } from "./machine-recovery"

const desktop = (sidebar: React.ReactElement) => <MachineRecoveryProvider value={{ signIn: async () => {}, retry: async () => {} }}>{sidebar}</MachineRecoveryProvider>

afterEach(cleanup)

for (const kind of ["arrival-failing", "reload-failing"] as const) {
  test(`sidebar recovery on ${kind} names ${kind === "reload-failing" ? "station reload" : "connection retry"} and invokes the existing station callback`, () => {
    const calls: string[] = []
    const noop = () => {}
    const handlers: SidebarHandlers = {
      onCollapse: noop, onJump: noop, onHome: noop, onArchive: noop, onQuestions: noop, onSettings: noop,
      onMachines: noop, onAddStation: noop, onRow: noop, onKeepRow: noop, onRowMenu: noop, onRowPointerDown: noop,
      onRowLongPress: noop, onToggleSection: noop, onExpandSection: noop, onAdd: noop,
      onOpenPage: noop, onSectionMore: noop, onSectionMenu: noop, onRetryFrame: (id) => calls.push(id),
    }
    const section: SidebarSectionModel = {
      stationId: "custom", title: "Custom", icon: "leaf", count: 0, needsYou: 0, hidden: 0,
      add: false, frame: { kind, detail: "The arrival was refused." }, reach: null, checksOffSince: null,
      open: true, expanded: false, rows: [],
    }
    const view = render(desktop(<Sidebar sections={[section]} activeTab={null} machines={1} signIn={null} questions={{ open: 0, waiting: 0 }} openMenu={null} handlers={handlers} />))
    const retry = view.getByRole("button", { name: kind === "reload-failing" ? "Reload station" : "Retry connection" })
    fireEvent.click(retry)
    expect(calls).toEqual(["custom"])
    expect(view.getByRole("status").getAttribute("title")).toBe("The arrival was refused.")
  })
}

for (const [kind, word] of [
  ["carry-refused", "Not carried"],
  ["carry-skipped", "Symlinks skipped"],
  ["carry-declared", "Carry changed"],
  ["carry-conflict", "Changed on the machine"],
  ["carry-run-failed", "Carry step failed"],
  ["carry-failed", "Carry failed"],
] as const) {
  test(`a ${kind} frame reads "${word}" and offers no retry, which would only reconnect`, () => {
    const noop = () => {}
    const handlers: SidebarHandlers = {
      onCollapse: noop, onJump: noop, onHome: noop, onArchive: noop, onQuestions: noop, onSettings: noop,
      onMachines: noop, onAddStation: noop, onRow: noop, onKeepRow: noop, onRowMenu: noop, onRowPointerDown: noop,
      onRowLongPress: noop, onToggleSection: noop, onExpandSection: noop, onAdd: noop,
      onOpenPage: noop, onSectionMore: noop, onSectionMenu: noop, onRetryFrame: noop,
    }
    const section: SidebarSectionModel = {
      stationId: "pantry", title: "Pantry", icon: "leaf", count: 0, needsYou: 0, hidden: 0,
      add: false, frame: { kind, detail: "../setup → setup, 2,950 files" }, reach: null, checksOffSince: null,
      open: true, expanded: false, rows: [],
    }
    const view = render(desktop(<Sidebar sections={[section]} activeTab={null} machines={1} signIn={null} questions={{ open: 0, waiting: 0 }} openMenu={null} handlers={handlers} />))
    expect(view.getByRole("status").textContent).toContain(word)
    expect(view.queryByRole("button", { name: "Retry connection" })).toBeNull()
  })
}

test("a machine away reads once, named by the machine, with Retry only past the window", () => {
  const calls: string[] = []
  const noop = () => {}
  const handlers: SidebarHandlers = {
    onCollapse: noop, onJump: noop, onHome: noop, onArchive: noop, onQuestions: noop, onSettings: noop,
    onMachines: noop, onAddStation: noop, onRow: noop, onKeepRow: noop, onRowMenu: noop, onRowPointerDown: noop,
    onRowLongPress: noop, onToggleSection: noop, onExpandSection: noop, onAdd: noop,
    onOpenPage: noop, onSectionMore: noop, onSectionMenu: noop, onRetryFrame: (id) => calls.push(id),
  }
  const section = (stationId: string, reach: SidebarSectionModel["reach"]): SidebarSectionModel => ({
    stationId, title: stationId, icon: "leaf", machine: "dev-brian", count: 0, needsYou: 0, hidden: 0,
    add: false, frame: null, reach, checksOffSince: null, open: true, expanded: false, rows: [],
  })
  const calm = render(desktop(<Sidebar sections={[section("prs", { machine: "dev-brian", frame: { kind: "reconnecting", detail: "Reconnecting to dev-brian." } }), section("backlog", null)]} activeTab={null} machines={2} signIn={null} questions={{ open: 0, waiting: 0 }} openMenu={null} handlers={handlers} />))
  expect(calm.getAllByRole("status").map(status => status.textContent)).toEqual(["dev-brianReconnecting"])
  expect(calm.queryByRole("button", { name: "Retry connection" })).toBeNull()
  cleanup()
  const sustained = render(desktop(<Sidebar sections={[section("prs", { machine: "dev-brian", frame: { kind: "machine-unreachable", detail: 'The machine "dev-brian" is unreachable.' } }), section("backlog", null)]} activeTab={null} machines={2} signIn={null} questions={{ open: 0, waiting: 0 }} openMenu={null} handlers={handlers} />))
  expect(sustained.getAllByRole("status").map(status => status.textContent)).toEqual(["dev-brianUnreachableRetry"])
  fireEvent.click(sustained.getByRole("button", { name: "Retry connection" }))
  expect(calls).toEqual(["prs"])
  cleanup()
  const signedOut = render(desktop(<Sidebar sections={[section("prs", { machine: "dev-brian", frame: { kind: "machine-sign-in", detail: 'The machine "dev-brian" needs you to sign in again.' } }), section("backlog", null)]} activeTab={null} machines={2} signIn={null} questions={{ open: 0, waiting: 0 }} openMenu={null} handlers={handlers} />))
  expect(signedOut.getAllByRole("status").map(status => status.textContent)).toEqual(["dev-brianSigned outSign in"])
  expect(signedOut.container.querySelector("[data-busy]")).toBeNull()
  fireEvent.click(signedOut.getByRole("button", { name: "Sign in" }))
  expect(calls).toEqual(["prs", "prs"])
})

test("an account that is signed out turns the machine health into Signed out · Sign in, which opens its sign-in", () => {
  const noop = () => {}
  const handlers: SidebarHandlers = {
    onCollapse: noop, onJump: noop, onHome: noop, onArchive: noop, onQuestions: noop, onSettings: noop,
    onMachines: noop, onAddStation: noop, onRow: noop, onKeepRow: noop, onRowMenu: noop, onRowPointerDown: noop,
    onRowLongPress: noop, onToggleSection: noop, onExpandSection: noop, onAdd: noop,
    onOpenPage: noop, onSectionMore: noop, onSectionMenu: noop, onRetryFrame: noop,
  }
  let signIns = 0
  const view = render(desktop(<Sidebar sections={[]} activeTab={null} machines={2} signIn={() => { signIns += 1 }} questions={{ open: 0, waiting: 0 }} openMenu={null} handlers={handlers} />))
  expect(view.queryByText(/2 machines/)).toBeNull()
  fireEvent.click(view.getByRole("button", { name: "Signed out · Sign in" }))
  expect(signIns).toBe(1)
  view.rerender(desktop(<Sidebar sections={[]} activeTab={null} machines={2} signIn={null} questions={{ open: 0, waiting: 0 }} openMenu={null} handlers={handlers} />))
  expect(view.queryByRole("button", { name: "Signed out · Sign in" })).toBeNull()
  expect(view.getByText(/2 machines/)).toBeDefined()
})
