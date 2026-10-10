import { afterEach, expect, test } from "bun:test"
import { cleanup, fireEvent, render } from "../../test-support/render"
import { Sidebar, type SidebarHandlers } from "./Sidebar"
import type { SidebarSectionModel } from "./sidebar-model"

afterEach(cleanup)

for (const kind of ["arrival-failing", "reload-failing"] as const) {
  test(`sidebar recovery on ${kind} names ${kind === "reload-failing" ? "station reload" : "connection retry"} and invokes the existing station callback`, () => {
    const calls: string[] = []
    const noop = () => {}
    const handlers: SidebarHandlers = {
      onCollapse: noop, onJump: noop, onHome: noop, onArchive: noop, onSettings: noop,
      onMachines: noop, onAddStation: noop, onRow: noop, onKeepRow: noop, onRowMenu: noop, onRowPointerDown: noop,
      onRowLongPress: noop, onToggleSection: noop, onExpandSection: noop, onAdd: noop,
      onOpenPage: noop, onSectionMore: noop, onSectionMenu: noop, onRetryFrame: (id) => calls.push(id),
    }
    const section: SidebarSectionModel = {
      stationId: "custom", title: "Custom", icon: "leaf", count: 0, needsYou: 0, hidden: 0,
      add: false, frame: { kind, detail: "The arrival was refused." },
      open: true, expanded: false, rows: [],
    }
    const view = render(<Sidebar sections={[section]} activeTab={null} machines={1} openMenu={null} handlers={handlers} />)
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
      onCollapse: noop, onJump: noop, onHome: noop, onArchive: noop, onSettings: noop,
      onMachines: noop, onAddStation: noop, onRow: noop, onKeepRow: noop, onRowMenu: noop, onRowPointerDown: noop,
      onRowLongPress: noop, onToggleSection: noop, onExpandSection: noop, onAdd: noop,
      onOpenPage: noop, onSectionMore: noop, onSectionMenu: noop, onRetryFrame: noop,
    }
    const section: SidebarSectionModel = {
      stationId: "pantry", title: "Pantry", icon: "leaf", count: 0, needsYou: 0, hidden: 0,
      add: false, frame: { kind, detail: "../setup → setup, 2,950 files" },
      open: true, expanded: false, rows: [],
    }
    const view = render(<Sidebar sections={[section]} activeTab={null} machines={1} openMenu={null} handlers={handlers} />)
    expect(view.getByRole("status").textContent).toContain(word)
    expect(view.queryByRole("button", { name: "Retry connection" })).toBeNull()
  })
}
