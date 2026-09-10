import "../../test-support/test-dom"
import { afterEach, expect, test } from "bun:test"
import { cleanup, fireEvent, render, within } from "@testing-library/react"
import { Sidebar, type SidebarHandlers } from "./Sidebar"
import type { SidebarSectionModel } from "./sidebar-model"
import { validPresentation } from "../contexts/presentation-validation"

afterEach(cleanup)

for (const phone of [false, true]) {
 test(`${phone ? "phone" : "desktop"} renders and independently folds every depth`, () => {
  const opened: string[] = []
  const noop = () => {}
  const handlers: SidebarHandlers = {
   onCollapse: noop, onJump: noop, onInbox: noop, onHome: noop, onArchive: noop,
   onSettings: noop, onMachines: noop, onAddContext: noop, onRow: row => opened.push(row.tab),
   onRowMenu: noop, onRowPointerDown: noop, onRowLongPress: noop, onToggleSection: noop,
   onExpandSection: noop, onAdd: noop, onOpenPage: noop, onSectionMore: noop,
   onSectionMenu: noop, onRetryFrame: noop,
  }
  const section: SidebarSectionModel = { contextId: "custom", title: "Custom", icon: "leaf", count: 1,
   hidden: 0, add: false, pending: false, frame: null, open: true, expanded: false,
   rows: [{ tab: "d:custom/p", name: "Parent", state: "working", children: [
    { tab: "d:custom/c", name: "Child", state: "working", children: [
     { tab: "d:custom/g", name: "Grandchild", state: "working" },
    ] },
   ] }],
  }
  const view = render(<Sidebar sections={[section]} activeTab={null} machines={1} openMenu={null} phone={phone} handlers={handlers} />)
  const grandchild = view.getByText("Grandchild")
  expect(grandchild.closest("[data-sidebar-depth]")?.getAttribute("data-sidebar-depth")).toBe("2")
  expect(grandchild.closest("[data-sidebar-depth]")?.classList.contains("ml-3")).toBe(true)
  fireEvent.click(grandchild)
  expect(opened).toEqual(["d:custom/g"])
  const child = view.getByText("Child").closest("[data-sidebar-depth]") as HTMLElement
  fireEvent.click(within(child).getByRole("button", { name: "Fold" }))
  expect(view.queryByText("Grandchild")).toBeNull()
  expect(view.getByText("Child")).toBeTruthy()
  fireEvent.click(within(child).getByRole("button", { name: "Unfold" }))
  expect(view.getByText("Grandchild")).toBeTruthy()
  const parent = view.getByText("Parent").closest("[data-sidebar-depth]") as HTMLElement
  fireEvent.click(within(parent).getAllByRole("button", { name: "Fold" })[0]!)
  expect(view.queryByText("Child")).toBeNull()
  expect(view.queryByText("Grandchild")).toBeNull()
 })
}

test("presentation validates explicit session identity without interpreting desk keys", () => {
 const presentation = (sessionId: unknown) => ({ navigation: { label: "Custom", rows: [
  { id: "row", title: "Files", sessionId, target: { desk: "unrelated-key" } },
 ] } })
 expect(validPresentation(presentation("session"))).toBe(true)
 expect(validPresentation(presentation(undefined))).toBe(true)
 expect(validPresentation(presentation(42))).toBe(false)
})
