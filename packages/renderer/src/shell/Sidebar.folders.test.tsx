/**
 * The column, filed (folders, decided): a station's own groups drawn as
 * headers inside its section, and the edge the hand sizes it by. The shell
 * draws the words the station published and reads nothing else out of them.
 */
import "../../test-support/test-dom"

import { afterEach, describe, expect, test } from "bun:test"
import { cleanup, fireEvent, render, within } from "../../test-support/render"

import { Sidebar, SIDEBAR_MAX, SIDEBAR_MIN, SIDEBAR_WIDTH, type SidebarHandlers } from "./Sidebar"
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

const section = (groups?: SidebarSectionModel["groups"]): SidebarSectionModel => ({
  stationId: "workers",
  title: "Workers",
  icon: "users",
  count: 3,
  needsYou: 0,
  rows: [row("s:1", "Ship worker folders"), row("s:2", "Trace the reconnect"), row("s:3", "Nobody filed me")],
  ...(groups === undefined ? {} : { groups }),
  hidden: 0,
  add: true,
  pending: false,
  frame: null,
  open: true,
  expanded: false,
})

describe("a station's groups in the column", () => {
  test("each group is a header with its rows under it; an unnamed one carries the rest without a header", () => {
    const view = render(
      <Sidebar
        sections={[section([
          { id: "f-deep", label: "Deep links", rows: [row("s:1", "Ship worker folders")] },
          { id: "", label: "", rows: [row("s:3", "Nobody filed me")] },
        ])]}
        activeTab={null}
        machines={1}
        openMenu={null}
        handlers={handlersWith()}
      />,
    )
    const headers = [...view.container.querySelectorAll("[data-sidebar-group-header]")].map((node) => node.getAttribute("data-sidebar-group-header"))
    expect(headers).toEqual(["Deep links"])
    const deep = view.container.querySelector("[data-sidebar-group='f-deep']") as HTMLElement
    expect(within(deep).getByText("Ship worker folders")).toBeDefined()
    expect(within(deep).queryByText("Nobody filed me")).toBeNull()
  })

  test("a section with no groups is the flat list it has always been", () => {
    const view = render(<Sidebar sections={[section()]} activeTab={null} machines={1} openMenu={null} handlers={handlersWith()} />)
    expect(view.container.querySelector("[data-sidebar-group-header]")).toBeNull()
    expect(view.getByText("Nobody filed me")).toBeDefined()
  })
})

describe("the column's own edge", () => {
  const mount = (over: { width?: number; onWidth?: (width: number) => void; onCollapse?: () => void; touch?: boolean } = {}) =>
    render(
      <Sidebar
        sections={[section()]}
        activeTab={null}
        machines={1}
        openMenu={null}
        {...(over.width === undefined ? {} : { width: over.width })}
        {...(over.touch === undefined ? {} : { touch: over.touch })}
        onWidth={over.onWidth ?? noop}
        handlers={handlersWith(over.onCollapse === undefined ? {} : { onCollapse: over.onCollapse })}
      />,
    )

  test("the column wears the width this person pinned it to", () => {
    const view = mount({ width: 324 })
    expect((view.getByLabelText("Sidebar") as HTMLElement).style.width).toBe("324px")
    expect((mount({ width: 4000 }).getAllByLabelText("Sidebar")[1] as HTMLElement).style.width).toBe(`${SIDEBAR_MAX}px`)
  })

  test("dragging the edge moves the width; letting go past the floor folds to the rail", () => {
    const widths: number[] = []
    const folded: string[] = []
    const view = mount({ width: SIDEBAR_WIDTH, onWidth: (width) => widths.push(width), onCollapse: () => folded.push("rail") })
    const edge = view.getByRole("separator", { name: "Sidebar divider" })
    fireEvent.pointerDown(edge, { button: 0, clientX: 244, pointerId: 1 })
    fireEvent.pointerMove(edge, { clientX: 300, pointerId: 1 })
    expect(widths.at(-1)).toBe(300)
    /* Past the floor the column stops following, and the release folds it. */
    fireEvent.pointerMove(edge, { clientX: 40, pointerId: 1 })
    expect(widths.at(-1)).toBe(SIDEBAR_MIN)
    fireEvent.pointerUp(edge, { clientX: 40, pointerId: 1 })
    expect(folded).toEqual(["rail"])
  })

  test("double-click comes back to the drawn width", () => {
    const widths: number[] = []
    const view = mount({ width: 324, onWidth: (width) => widths.push(width) })
    fireEvent.doubleClick(view.getByRole("separator", { name: "Sidebar divider" }))
    expect(widths).toEqual([SIDEBAR_WIDTH])
  })

  test("the keyboard has the whole gesture: arrows step, Shift steps further, End folds, Home resets", () => {
    const widths: number[] = []
    const folded: string[] = []
    const view = mount({ width: 244, onWidth: (width) => widths.push(width), onCollapse: () => folded.push("rail") })
    const edge = view.getByRole("separator", { name: "Sidebar divider" })
    fireEvent.keyDown(edge, { key: "ArrowRight" })
    fireEvent.keyDown(edge, { key: "ArrowLeft", shiftKey: true })
    expect(widths).toEqual([252, 212])
    fireEvent.keyDown(edge, { key: "Home" })
    expect(widths.at(-1)).toBe(SIDEBAR_WIDTH)
    fireEvent.keyDown(edge, { key: "End" })
    expect(folded).toEqual(["rail"])
  })

  test("a finger gets a bigger edge to find (DK-06)", () => {
    const touch = mount({ touch: true }).getByRole("separator", { name: "Sidebar divider" })
    expect(touch.className).toContain("after:-inset-x-5")
  })

  test("no edge is drawn where there is nothing to size: the phone's Home", () => {
    const view = render(<Sidebar sections={[section()]} activeTab={null} machines={1} openMenu={null} phone handlers={handlersWith()} />)
    expect(view.queryByRole("separator", { name: "Sidebar divider" })).toBeNull()
  })
})
