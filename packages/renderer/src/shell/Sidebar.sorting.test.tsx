/**
 * The column, sorted (stations, decided): a person drags a station up and
 * down the column to say what order their stations stand in. The gesture is
 * the kit's carry — the column only says what it holds and what a drop means
 * — and the phone's Home, stack navigation rather than a column, never draws
 * a handle.
 */
import "../../test-support/test-dom"

import { afterEach, describe, expect, test } from "bun:test"
import { cleanup, fireEvent, render } from "../../test-support/render"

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

const section = (stationId: string, title: string): SidebarSectionModel => ({
  stationId,
  title,
  icon: "users",
  count: 0,
  needsYou: 0,
  rows: [],
  hidden: 0,
  add: true,
  pending: false,
  frame: null,
  open: true,
  expanded: false,
})

const stations = (): readonly SidebarSectionModel[] => [
  section("workers", "Workers"),
  section("backlog", "Backlog"),
  section("review", "Review"),
]

const mount = (over: { readonly phone?: boolean; readonly onSortStations?: (stationIds: readonly string[]) => void } = {}) =>
  render(
    <Sidebar
      sections={stations()}
      activeTab={null}
      machines={1}
      openMenu={null}
      phone={over.phone === true}
      {...(over.onSortStations === undefined ? {} : { onSortStations: over.onSortStations })}
      handlers={handlersWith()}
    />,
  )

const grips = (container: HTMLElement): readonly HTMLElement[] =>
  [...container.querySelectorAll<HTMLElement>("[data-carry-grip]")]

describe("sorting the stations", () => {
  test("a column that cannot be sorted draws no handle", () => {
    expect(grips(mount().container)).toEqual([])
  })

  test("every station wears a grip, named for what it carries", () => {
    const view = mount({ onSortStations: noop })
    expect(grips(view.container).map((grip) => grip.getAttribute("aria-label"))).toEqual([
      "Carry Workers",
      "Carry Backlog",
      "Carry Review",
    ])
  })

  test("the keyboard moves a station down: Space picks it up, ArrowDown walks it, Enter leaves it there", () => {
    const orders: (readonly string[])[] = []
    const view = mount({ onSortStations: (stationIds) => orders.push(stationIds) })
    const grip = grips(view.container)[0]!
    fireEvent.keyDown(grip, { key: " " })
    fireEvent.keyDown(grip, { key: "ArrowDown" })
    fireEvent.keyDown(grip, { key: "Enter" })
    expect(orders).toEqual([["backlog", "workers", "review"]])
  })

  test("Escape puts the station back and reports no move", () => {
    const orders: (readonly string[])[] = []
    const view = mount({ onSortStations: (stationIds) => orders.push(stationIds) })
    const grip = grips(view.container)[0]!
    fireEvent.keyDown(grip, { key: " " })
    fireEvent.keyDown(grip, { key: "ArrowDown" })
    fireEvent.keyDown(grip, { key: "Escape" })
    expect(orders).toEqual([])
  })

  test("the phone's Home is not a column: no handles even when a sort is offered", () => {
    expect(grips(mount({ phone: true, onSortStations: noop }).container)).toEqual([])
  })
})
