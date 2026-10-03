/**
 * The rail, peeking (⌘B): the pointer resting on the folded column draws
 * the full column over it, fixed — the rail keeps its place in the row, so
 * the stage never moves for a look at a name. The peek is the shell's own
 * state, forgotten when the window closes.
 */
import "../../test-support/test-dom"

import { afterEach, describe, expect, test } from "bun:test"
import { cleanup, render, within } from "../../test-support/render"

import { Sidebar, type SidebarHandlers } from "./Sidebar"
import type { SidebarSectionModel } from "./sidebar-model"

afterEach(cleanup)

const noop = () => {}
const handlersWith = (over: Partial<SidebarHandlers> = {}): SidebarHandlers => ({
  onCollapse: noop, onJump: noop, onHome: noop, onArchive: noop,
  onSettings: noop, onMachines: noop, onAddStation: noop, onRow: noop,
  onRowMenu: noop, onRowPointerDown: noop, onRowLongPress: noop, onToggleSection: noop,
  onExpandSection: noop, onAdd: noop, onOpenPage: noop, onSectionMore: noop,
  onSectionMenu: noop, onRetryFrame: noop, ...over,
})

const row = (tab: string, name: string): SidebarSectionModel["rows"][number] => ({ tab, name, state: "working" })

const section = (): SidebarSectionModel => ({
  stationId: "workers",
  title: "Workers",
  icon: "users",
  count: 3,
  needsYou: 0,
  rows: [row("s:1", "Ship worker folders")],
  hidden: 0,
  add: true,
  pending: false,
  frame: null,
  open: true,
  expanded: false,
})

const mount = (over: { readonly folded?: boolean; readonly peeking?: boolean; readonly onSortStations?: (stationIds: readonly string[]) => void } = {}) =>
  render(
    <Sidebar
      sections={[section()]}
      activeTab={null}
      machines={1}
      openMenu={null}
      {...(over.folded === undefined ? {} : { folded: over.folded })}
      {...(over.peeking === undefined ? {} : { peeking: over.peeking })}
      {...(over.onSortStations === undefined ? {} : { onSortStations: over.onSortStations })}
      onWidth={noop}
      handlers={handlersWith()}
    />,
  )

describe("the rail's peek", () => {
  test("folded without the pointer, the rail alone is drawn", () => {
    const view = mount({ folded: true })
    expect(view.container.querySelectorAll("[data-rail]")).toHaveLength(1)
    expect(view.container.querySelector("[data-peek]")).toBeNull()
  })

  test("the pointer resting, the rail keeps its place and the column stands over it", () => {
    const view = mount({ folded: true, peeking: true })
    expect(view.container.querySelectorAll("[data-rail]")).toHaveLength(1)
    const peek = view.container.querySelector("[data-peek]") as HTMLElement
    expect(peek.tagName).toBe("ASIDE")
    expect(within(peek).getByText("Workers")).toBeDefined()
  })

  test("a column that is not folded has nothing to peek out of", () => {
    const view = mount({ peeking: true })
    expect(view.container.querySelector("[data-peek]")).toBeNull()
  })

  test("a peek is a look, not a workbench: no station wears a handle in it", () => {
    const peeked = mount({ folded: true, peeking: true, onSortStations: noop })
    expect(peeked.container.querySelector("[data-carry-grip]")).toBeNull()
    cleanup()
    const column = mount({ onSortStations: noop })
    expect(column.container.querySelector("[data-carry-grip]")).not.toBeNull()
  })

  test("the peeked column carries no divider: there is nothing beside it to size", () => {
    const view = mount({ folded: true, peeking: true })
    const peek = view.container.querySelector("[data-peek]") as HTMLElement
    expect(within(peek).queryByRole("separator", { name: "Sidebar divider" })).toBeNull()
    expect(view.container.querySelector("[data-sidebar-divider]")).toBeNull()
  })
})
