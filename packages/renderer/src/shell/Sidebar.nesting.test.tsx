import "../../test-support/test-dom"
import { afterEach, expect, test } from "bun:test"
import { cleanup, fireEvent, render, within } from "../../test-support/render"
import { Sidebar, type SidebarHandlers } from "./Sidebar"
import type { SidebarSectionModel } from "./sidebar-model"
import { validPresentation } from "../stations/presentation-validation"

afterEach(cleanup)

for (const phone of [false, true]) {
 test(`${phone ? "phone" : "desktop"} renders and independently folds every depth`, () => {
  const opened: string[] = []
  const noop = () => {}
  const handlers: SidebarHandlers = {
   onCollapse: noop, onJump: noop, onHome: noop, onArchive: noop, onQuestions: noop,
   onSettings: noop, onMachines: noop, onAddStation: noop, onRow: row => opened.push(row.tab), onKeepRow: noop,
   onRowMenu: noop, onRowPointerDown: noop, onRowLongPress: noop, onToggleSection: noop,
   onExpandSection: noop, onAdd: noop, onOpenPage: noop, onSectionMore: noop,
   onSectionMenu: noop, onRetryFrame: noop,
  }
  const section: SidebarSectionModel = { stationId: "custom", title: "Custom", icon: "leaf", count: 1, needsYou: 0,
   hidden: 0, add: false, frame: null, reach: null, checksOffSince: null, open: true, expanded: false,
   rows: [{ tab: "d:custom/p", name: "Parent", state: "working", children: [
    { tab: "d:custom/c", name: "Child", state: "working", children: [
     { tab: "d:custom/g", name: "Grandchild", state: "working" },
    ] },
   ] }],
  }
  const view = render(<Sidebar sections={[section]} activeTab={null} machines={1} signIn={null} questions={{ open: 0, waiting: 0 }} openMenu={null} phone={phone} handlers={handlers} />)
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

test("the Backlog header counts what needs Brian under it, and a landed Workers row opens its own desk from under the ticket", () => {
  const opened: string[] = []
  const noop = () => {}
  const handlers: SidebarHandlers = {
    onCollapse: noop, onJump: noop, onHome: noop, onArchive: noop, onQuestions: noop,
    onSettings: noop, onMachines: noop, onAddStation: noop, onRow: row => opened.push(row.tab), onKeepRow: noop,
    onRowMenu: noop, onRowPointerDown: noop, onRowLongPress: noop, onToggleSection: noop,
    onExpandSection: noop, onAdd: noop, onOpenPage: noop, onSectionMore: noop,
    onSectionMenu: noop, onRetryFrame: noop,
  }
  const backlog: SidebarSectionModel = { stationId: "backlog", title: "Backlog", icon: "leaf", count: 2, needsYou: 2,
    hidden: 0, add: false, frame: null, reach: null, checksOffSince: null, open: true, expanded: false,
    rows: [
      { tab: "d:backlog/TEN-12", name: "TEN-12 · Deadline notifications", state: "needs", children: [
        { tab: "d:workers/session:b1", name: "Builder", state: "needs", sessionId: "b1", subtitle: "Asks you" },
      ] },
      { tab: "d:backlog/TEN-13", name: "TEN-13", state: "settled" },
    ],
  }
  const workers: SidebarSectionModel = { stationId: "workers", title: "Workers", icon: "users", count: 1, needsYou: 0,
    hidden: 0, add: true, frame: null, reach: null, checksOffSince: null, open: true, expanded: false,
    rows: [{ tab: "d:workers/session:b2", name: "Other builder", state: "working", sessionId: "b2" }],
  }
  const view = render(<Sidebar sections={[backlog, workers]} activeTab={null} machines={1} signIn={null} questions={{ open: 0, waiting: 0 }} openMenu={null} phone={false} handlers={handlers} />)
  const backlogHeader = view.container.querySelector("[data-sidebar-section='backlog']")!
  expect(backlogHeader.querySelector("[data-section-needs-you]")?.getAttribute("data-section-needs-you")).toBe("2")
  expect(backlogHeader.querySelector("[data-section-needs-you]")?.textContent).toContain("2")
  expect(backlogHeader.querySelector("[data-section-needs-you] [data-state='needs']")).not.toBeNull()
  expect(view.container.querySelector("[data-sidebar-section='workers'] [data-section-needs-you]")).toBeNull()
  const landed = view.getByText("Builder")
  expect(landed.closest("[data-sidebar-depth]")?.getAttribute("data-sidebar-depth")).toBe("1")
  fireEvent.click(landed)
  expect(opened).toEqual(["d:workers/session:b1"])
})

test("an owned station's idle child has no dot beside its connector and folds with the owner", () => {
  const opened: string[] = []
  const noop = () => {}
  const handlers: SidebarHandlers = {
    onCollapse: noop, onJump: noop, onHome: noop, onArchive: noop, onQuestions: noop,
    onSettings: noop, onMachines: noop, onAddStation: noop, onRow: row => opened.push(row.tab), onKeepRow: noop,
    onRowMenu: noop, onRowPointerDown: noop, onRowLongPress: noop, onToggleSection: noop,
    onExpandSection: noop, onAdd: noop, onOpenPage: noop, onSectionMore: noop,
    onSectionMenu: noop, onRetryFrame: noop,
  }
  const workers: SidebarSectionModel = { stationId: "workers", title: "Workers", icon: "users", count: 1, needsYou: 0,
    hidden: 0, add: false, frame: null, reach: null, checksOffSince: null, open: true, expanded: false,
    rows: [{ tab: "d:workers/session:w-extract", name: "Extract", state: "working", sessionId: "w-extract", children: [
      { tab: "review", name: "working · Review", state: "working" },
      { tab: "build", name: "idle · Build", state: "idle" },
    ] }],
  }
  const view = render(<Sidebar sections={[workers]} activeTab={null} machines={1} signIn={null} questions={{ open: 0, waiting: 0 }} openMenu={null} handlers={handlers} />)
  const idle = view.getByText("idle · Build")
  expect(idle.closest("[data-sidebar-depth]")?.getAttribute("data-sidebar-depth")).toBe("1")
  const idleRow = idle.closest("[role=button]")!
  expect(idleRow.querySelector("[data-state]")).toBeNull()
  expect(idleRow.querySelector("[data-dot-space]")?.nextElementSibling?.textContent).toContain("idle · Build")
  expect(view.getByText("working · Review").closest("[role=button]")!.querySelector('[data-state="working"]')?.hasAttribute("data-silent")).toBe(false)
  fireEvent.click(idle)
  expect(opened).toEqual(["build"])
  const owner = view.getByText("Extract").closest("[data-sidebar-depth]") as HTMLElement
  fireEvent.click(within(owner).getAllByRole("button", { name: "Fold" })[0]!)
  expect(view.queryByText("idle · Build")).toBeNull()
  expect(view.queryByText("working · Review")).toBeNull()
})

test("a folded row keeps the path to the open worker, and opening a row scrolls it into view", () => {
  const noop = () => {}
  const handlers: SidebarHandlers = {
    onCollapse: noop, onJump: noop, onHome: noop, onArchive: noop, onQuestions: noop,
    onSettings: noop, onMachines: noop, onAddStation: noop, onRow: noop, onKeepRow: noop,
    onRowMenu: noop, onRowPointerDown: noop, onRowLongPress: noop, onToggleSection: noop,
    onExpandSection: noop, onAdd: noop, onOpenPage: noop, onSectionMore: noop,
    onSectionMenu: noop, onRetryFrame: noop,
  }
  const section: SidebarSectionModel = { stationId: "custom", title: "Custom", icon: "leaf", count: 1, needsYou: 0,
    hidden: 0, add: false, frame: null, reach: null, checksOffSince: null, open: true, expanded: false,
    rows: [{ tab: "d:custom/p", name: "Parent", state: "working", children: [
      { tab: "d:custom/a", name: "Open child", state: "working" },
      { tab: "d:custom/b", name: "Other child", state: "working" },
    ] }],
  }
  const view = render(<Sidebar sections={[section]} activeTab={null} machines={1} signIn={null} questions={{ open: 0, waiting: 0 }} openMenu={null} handlers={handlers} />)
  const open = view.getByText("Open child").closest("[role='button']") as HTMLElement
  const scrolled: string[] = []
  open.scrollIntoView = () => {
    scrolled.push("Open child")
  }
  view.rerender(<Sidebar sections={[section]} activeTab="d:custom/a" machines={1} signIn={null} questions={{ open: 0, waiting: 0 }} openMenu={null} handlers={handlers} />)
  expect(scrolled).toEqual(["Open child"])
  const parent = view.getByText("Parent").closest("[data-sidebar-depth]") as HTMLElement
  fireEvent.click(within(parent).getAllByRole("button", { name: "Fold" })[0]!)
  expect(view.getByText("Open child")).toBeTruthy()
  expect(view.queryByText("Other child")).toBeNull()
})

test("a folded row shows only the path down to the open row, not the rest under it", () => {
  const noop = () => {}
  const handlers: SidebarHandlers = {
    onCollapse: noop, onJump: noop, onHome: noop, onArchive: noop, onQuestions: noop,
    onSettings: noop, onMachines: noop, onAddStation: noop, onRow: noop, onKeepRow: noop,
    onRowMenu: noop, onRowPointerDown: noop, onRowLongPress: noop, onToggleSection: noop,
    onExpandSection: noop, onAdd: noop, onOpenPage: noop, onSectionMore: noop,
    onSectionMenu: noop, onRetryFrame: noop,
  }
  const section: SidebarSectionModel = { stationId: "custom", title: "Custom", icon: "leaf", count: 1, needsYou: 0,
    hidden: 0, add: false, frame: null, reach: null, checksOffSince: null, open: true, expanded: false,
    rows: [{ tab: "d:custom/project", name: "Project", state: "working", children: [
      { tab: "d:custom/pr", name: "Open PR", state: "working", children: [{ tab: "d:custom/fixer", name: "Fixer", state: "working" }] },
      { tab: "d:custom/lead", name: "Lead", state: "working" },
    ] }],
  }
  const view = render(<Sidebar sections={[section]} activeTab="d:custom/pr" machines={1} signIn={null} questions={{ open: 0, waiting: 0 }} openMenu={null} handlers={handlers} />)
  const project = view.getByText("Project").closest("[data-sidebar-depth]") as HTMLElement
  fireEvent.click(within(project).getAllByRole("button", { name: "Fold" })[0]!)
  expect(view.getByText("Open PR")).toBeTruthy()
  expect(view.queryByText("Fixer")).toBeNull()
  expect(view.queryByText("Lead")).toBeNull()
})
