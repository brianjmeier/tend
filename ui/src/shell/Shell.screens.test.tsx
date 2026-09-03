/**
 * ONE code path across the screens (h7, ledger 178): the same TendApp at
 * 390px is the phone — the sidebar as the Home screen, a row opens the
 * page with its bar and ‹ ›, the back chevron walks the pane's trail and
 * lands on Home; at 820px the tablet's portrait — one pane, the sidebar
 * a slide-over behind its handle; at 1180px the compact desktop folds the
 * sidebar to the rail while a session pane is open (T1). And the trail
 * itself (page 5 G21): ‹ › in the strip, ⌘[ ⌘], persisted with the tree.
 */

import "../test-dom"
import { setScreenWidth } from "../test-dom"

import { afterEach, describe, expect, test } from "bun:test"
import { cleanup, fireEvent, render, within, type RenderResult } from "@testing-library/react"

import { TendApp } from "../App"
import { readBoardPreferences, reloadBoardPreferences } from "../board-preferences"
import { createFakeTendClient, type TendBoardContext, type TendBoardSession, type TendClientState } from "../client"

afterEach(cleanup)
afterEach(() => {
  window.localStorage.clear()
  reloadBoardPreferences()
  setScreenWidth(1440)
})

const session = (id: string, displayName: string): TendBoardSession => ({
  id,
  displayName,
  alive: true,
  machine: "dev-brian",
  terminal: "zellij",
  mail: { revision: 0, count: 0 },
  card: { context: null, agent: null },
  conversation: { program: "pi", status: "idle", revision: 1, epoch: 1, pendingRequests: 0 },
})

const context = (id: string, title: string, sessions: readonly TendBoardSession[] = []): TendBoardContext => ({
  id,
  title,
  updatedRevision: 0,
  draw: null,
  view: null,
  pendingVersion: null,
  sessions,
  frame: null,
})

const world = (): TendClientState => ({
  status: "ready",
  settings: { appearance: "light", contextsDirectory: "/Users/sample/.config/tend/contexts" },
  snapshot: {
    revision: 1,
    contexts: [context("workers", "Workers", [session("w1", "Extract Sprint"), session("w2", "Assess Deadline")]), context("planner", "Planner")],
    machinePins: [{ contextId: "workers", pinned: "dev-brian", declared: "dev-brian" }],
  },
})

const leftAs = (workspace: unknown) => {
  window.localStorage.setItem("tend.board", JSON.stringify({ workspace }))
  reloadBoardPreferences()
}

const mount = () => render(<TendApp client={createFakeTendClient(world())} />)
const home = (view: RenderResult) => view.container.querySelector("[data-phone-home]")
const header = (view: RenderResult) => view.container.querySelector("[data-page-header]") as HTMLElement
const back = (view: RenderResult) => within(header(view)).getByRole("button", { name: "Back" })
const forward = (view: RenderResult) => within(header(view)).getByRole("button", { name: "Forward" })
const rowOf = (view: RenderResult, name: string) => view.getByRole("button", { name: new RegExp(`^${name}( |$)`) })

describe("the phone (390px)", () => {
  test("Home is the sidebar as a screen; a row opens the page under its bar with ‹ ›; ‹ walks back and lands on Home", () => {
    setScreenWidth(390)
    const view = mount()
    expect(home(view)).not.toBeNull()
    expect(view.container.querySelector("[data-pane-path]")).toBeNull()
    /* 44px rows with chevrons; the bar's archive and settings. */
    expect(rowOf(view, "Extract Sprint").className).toContain("h-11")
    expect(view.getByRole("button", { name: "Archive" })).toBeDefined()

    fireEvent.click(rowOf(view, "Extract Sprint"))
    expect(home(view)).toBeNull()
    /* No strip on the phone: the header is the bar, with the trail. */
    expect(view.container.querySelector("[data-pane-strip]")).toBeNull()
    expect(header(view).textContent).toContain("Extract Sprint")
    expect(back(view).getAttribute("title")).toBe("Home · ⌘[")
    expect((forward(view) as HTMLButtonElement).disabled).toBe(true)

    fireEvent.click(back(view))
    expect(home(view)).not.toBeNull()
    /* Home is the stack's base: a second page opened from Home walks back
       to Home, never to the page before it. */
    fireEvent.click(rowOf(view, "Assess Deadline"))
    expect(back(view).getAttribute("title")).toBe("Home · ⌘[")
    fireEvent.click(back(view))
    expect(home(view)).not.toBeNull()
    /* The bar's search press opens the Home PAGE (rulings 4, G19-C). */
    fireEvent.click(view.getByRole("button", { name: "Jump to…" }))
    expect(view.container.querySelector("[data-home-page]")).not.toBeNull()
    expect(view.getByRole("combobox", { name: "Jump to" })).toBeDefined()
  })

  test("every open is in place: no split press, one pane, and the pane's ⋯ is a sheet", () => {
    setScreenWidth(390)
    const view = mount()
    fireEvent.click(rowOf(view, "Extract Sprint"))
    fireEvent.click(back(view))
    fireEvent.click(rowOf(view, "Assess Deadline"))
    const tree = readBoardPreferences().workspace?.tree
    expect(tree?.kind).toBe("tile")
    expect(view.queryByRole("button", { name: "Split right" })).toBeNull()
    fireEvent.click(within(header(view)).getByRole("button", { name: "More" }))
    expect(view.container.querySelector("[data-menu-sheet]")).not.toBeNull()
  })
})

describe("the tablet's portrait (820px)", () => {
  test("one pane with its strip; the sidebar slides over from its handle and closes on a row", () => {
    setScreenWidth(820)
    leftAs({ active: "workers", tree: { kind: "tile", tabs: ["workers"], active: "workers" } })
    const view = mount()
    expect(view.container.querySelector("[data-pane-strip]")).not.toBeNull()
    expect(view.queryByRole("complementary", { name: "Sidebar" })).toBeNull()
    fireEvent.click(view.getByRole("button", { name: "Sidebar" }))
    const sidebar = view.getByRole("complementary", { name: "Sidebar" })
    expect(sidebar.getAttribute("data-slide-over")).toBe("")
    fireEvent.click(within(sidebar).getByRole("button", { name: /^Extract Sprint/ }))
    expect(view.queryByRole("complementary", { name: "Sidebar" })).toBeNull()
    expect(readBoardPreferences().workspace?.active).toBe("s:w1")
  })
})

describe("the compact desktop (1180px)", () => {
  test("the sidebar folds to the rail as soon as a session pane opens (T1)", () => {
    setScreenWidth(1180)
    leftAs({ active: "workers", tree: { kind: "tile", tabs: ["workers"], active: "workers" } })
    const view = mount()
    expect(view.getByRole("complementary", { name: "Sidebar" }).getAttribute("data-rail")).toBeNull()
    fireEvent.click(view.getByRole("button", { name: /^Extract Sprint/ }))
    expect(view.getByRole("complementary", { name: "Sidebar" }).getAttribute("data-rail")).toBe("")
  })
})

describe("the pane's trail (G21)", () => {
  test("‹ › in the strip walk what the pane showed; ⌘[ ⌘] too; the trail persists with the tree", () => {
    leftAs({ active: "workers", tree: { kind: "tile", tabs: ["workers"], active: "workers" } })
    const view = mount()
    const strip = () => view.container.querySelector("[data-pane-strip]") as HTMLElement
    const stripBack = () => within(strip()).getByRole("button", { name: "Back" }) as HTMLButtonElement
    const stripForward = () => within(strip()).getByRole("button", { name: "Forward" }) as HTMLButtonElement
    expect(stripBack().disabled).toBe(true)

    fireEvent.click(view.getByRole("button", { name: /^Extract Sprint/ }))
    fireEvent.click(view.getByRole("button", { name: /^Assess Deadline/ }))
    /* The trail: a session replaced the session before it — the trail keeps both. */
    expect(stripBack().disabled).toBe(false)
    expect(stripBack().getAttribute("title")).toBe("Extract Sprint · ⌘[")
    fireEvent.click(stripBack())
    expect(readBoardPreferences().workspace?.active).toBe("s:w1")
    expect(stripForward().getAttribute("title")).toBe("Assess Deadline · ⌘]")
    fireEvent.keyDown(window, { key: "]", metaKey: true })
    expect(readBoardPreferences().workspace?.active).toBe("s:w2")
    fireEvent.keyDown(window, { key: "[", metaKey: true })
    fireEvent.keyDown(window, { key: "[", metaKey: true })
    expect(readBoardPreferences().workspace?.active).toBe("workers")
    expect(stripBack().disabled).toBe(true)
    const tree = readBoardPreferences().workspace?.tree
    expect(tree?.kind === "tile" ? tree.history : null).toEqual({ entries: ["workers", "s:w1", "s:w2"], at: 0 })
  })
})
