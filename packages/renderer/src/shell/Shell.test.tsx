import { presentFixtureContext } from "../../../../tooling/visual/src/presentation-fixtures"
/**
 * The shell, driven the way a hand drives it (h12 flows 1, 2, 3, 10): the
 * sidebar's rows open sessions into panes, ⌘-click makes tabs, a row
 * carried to an edge splits, ⌘1/⌘2 focus panes, ⌘K runs verbs, Home
 * replaces the tree, ⌘B folds the sidebar to the rail. Through the app,
 * against the fake client — the same seam every screen meets.
 */

import { overrideWindowDimensions } from "../../test-support/test-dom"

import { afterEach, describe, expect, test } from "bun:test"
import { act, cleanup, fireEvent, render, waitFor, within, type RenderResult } from "@testing-library/react"

import { TendApp } from "../app/App"
import { readBoardPreferences, reloadBoardPreferences } from "../boards/board-preferences"
import {
  createFakeTendClient,
  type TendBoardContext,
  type TendBoardSession,
  type TendClientState,
} from "../../../protocol/src/client"

afterEach(cleanup)
afterEach(() => {
  window.localStorage.clear()
  reloadBoardPreferences()
})

const session = (id: string, displayName: string, alive = true): TendBoardSession => ({
  id,
  displayName,
  alive,
  machine: "dev-brian",
  terminal: "zellij",
  mail: { revision: 0, count: 0 },
  card: { context: null, agent: null },
  conversation: { program: "pi", status: "idle", revision: 1, epoch: 1, pendingRequests: 0 },
})

const context = (
  id: string,
  title: string,
  sessions: readonly TendBoardSession[] = [],
  extra: Partial<TendBoardContext> = {},
): TendBoardContext => presentFixtureContext({
  id,
  title,
  updatedRevision: 0,
  draw: null,
  view: null,
  pendingVersion: null,
  sessions,
  frame: null,
  ...extra,
})

const world = (): TendClientState => ({
  status: "ready",
  settings: { appearance: "light", contextsDirectory: "/Users/sample/.config/tend/contexts" },
  snapshot: {
    revision: 1,
    contexts: [
      context("workers", "Workers", [session("w1", "Extract Sprint"), session("w2", "Assess Deadline"), session("w3", "Old one", false)]),
      context("prs", "Pull requests", [], {
        draw: { yourCall: [{ pr: 3075, title: "workspace document registry" }], reviewing: [], fixing: [], yours: [] },
      }),
      context("planner", "Planner"),
    ],
    machinePins: [
      { contextId: "workers", pinned: "dev-brian", declared: "dev-brian" },
      { contextId: "prs", pinned: "dev-brian", declared: "local" },
    ],
  },
})

const leftAs = (workspace: unknown) => {
  window.localStorage.setItem("tend.board", JSON.stringify({ workspace }))
  reloadBoardPreferences()
}

const tabIds = (view: RenderResult) =>
  [...view.container.querySelectorAll<HTMLElement>("[data-workspace-tab-id]")].map((tab) => tab.dataset.workspaceTabId)
const panes = (view: RenderResult) => view.container.querySelectorAll("[data-pane-path]").length
/* A row's accessible name is its name then its state word (sr-only). */
const rowOf = (view: RenderResult, name: string) =>
  within(view.getByRole("complementary", { name: "Sidebar" })).getByRole("button", {
    name: new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}( |$)`),
  })
const focusedPane = (view: RenderResult) =>
  [...view.container.querySelectorAll<HTMLElement>("[data-pane-path]")].find((pane) =>
    pane.className.includes("inset_0_0_0_1px"),
  )?.dataset.panePath

const box = (left: number, top: number, width: number, height: number) =>
  ({ left, top, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON: () => ({}) }) as DOMRect

describe("the sidebar and the panes", () => {
  test("a row opens the session in the focused pane in front of the page; ⌘-click adds a tab", () => {
    leftAs({ active: "workers", tree: { kind: "tile", tabs: ["workers"], active: "workers" } })
    const view = render(<TendApp client={createFakeTendClient(world())} />)

    fireEvent.click(rowOf(view, "Extract Sprint"))
    expect(tabIds(view)).toEqual(["s:w1", "workers"])
    expect(readBoardPreferences().workspace?.active).toBe("s:w1")
    expect(view.getByRole("tab", { name: /Extract Sprint/ }).getAttribute("aria-selected")).toBe("true")
    /* The sidebar's row wears the selection. */
    expect(rowOf(view, "Extract Sprint").getAttribute("aria-current")).toBe("true")

    fireEvent.click(rowOf(view, "Assess Deadline"), { metaKey: true })
    expect(tabIds(view)).toEqual(["s:w1", "workers", "s:w2"])

    /* A plain click on a session replaces the session tab that stood in front. */
    fireEvent.click(rowOf(view, "Extract Sprint"))
    expect(readBoardPreferences().workspace?.active).toBe("s:w1")
    fireEvent.click(rowOf(view, "Old one"))
    expect(tabIds(view)).toEqual(["s:w3", "workers", "s:w2"])
  })

  test("a Pull requests row opens a desk tab; the section has no +", () => {
    leftAs({ active: "prs", tree: { kind: "tile", tabs: ["prs"], active: "prs" } })
    const view = render(<TendApp client={createFakeTendClient(world())} />)

    expect(view.queryByRole("button", { name: "Add to Pull requests" })).toBeNull()
    expect(view.getByRole("button", { name: "Add to Workers" })).toBeDefined()
    fireEvent.click(rowOf(view, "#3075 workspace document registry"))
    expect(tabIds(view)).toEqual(["d:prs/3075", "prs"])
    expect(view.getByRole("tab", { name: /#3075/ })).toBeDefined()
  })

  test("a row carried to a pane's edge splits it; the wash names only the verb", async () => {
    leftAs({ active: "workers", tree: { kind: "tile", tabs: ["workers"], active: "workers" } })
    const view = render(<TendApp client={createFakeTendClient(world())} />)
    /* The test window is 1024 wide by default; a drop past it would be a
       carry-out, not a split. */
    const restoreDimensions = overrideWindowDimensions(1440, 900)
    try {
      const pane = view.container.querySelector("[data-pane-path]") as HTMLElement
      pane.getBoundingClientRect = () => box(244, 0, 1196, 900)
      ;(view.container.querySelector("[data-pane-strip]") as HTMLElement).getBoundingClientRect = () => box(244, 0, 1196, 40)

      const row = rowOf(view, "Assess Deadline")
      fireEvent.pointerDown(row, { pointerId: 3, button: 0, clientX: 100, clientY: 300 })
      fireEvent.pointerMove(window, { pointerId: 3, clientX: 1420, clientY: 450 })
      await waitFor(() => expect(view.container.querySelector("[data-drag-ghost]")).not.toBeNull())
      expect(view.getByText("Split right")).toBeDefined()
      expect(view.container.querySelector('[data-drop-edge="right"]')).not.toBeNull()

      fireEvent.pointerUp(window, { pointerId: 3, clientX: 1420, clientY: 450 })
      await waitFor(() => expect(panes(view)).toBe(2))
      expect(readBoardPreferences().workspace?.tree).toMatchObject({ kind: "split", direction: "row" })
      expect(tabIds(view)).toEqual(["workers", "s:w2"])
      /* The click that follows the drop opens nothing. */
      fireEvent.click(row)
      expect(tabIds(view)).toEqual(["workers", "s:w2"])
    } finally {
      restoreDimensions()
    }
  })

  test("⌘1 / ⌘2 focus panes in reading order; ⌘⇧] steps tabs; ⌘W closes the focused tab", () => {
    leftAs({
      active: "workers",
      tree: {
        kind: "split",
        direction: "row",
        children: [
          { node: { kind: "tile", tabs: ["workers", "planner"], active: "workers" }, ratio: 1 },
          { node: { kind: "tile", tabs: ["s:w1"], active: "s:w1" }, ratio: 1 },
        ],
      },
    })
    const view = render(<TendApp client={createFakeTendClient(world())} />)
    expect(focusedPane(view)).toBe("0")

    fireEvent.keyDown(window, { key: "2", metaKey: true })
    expect(focusedPane(view)).toBe("1")
    expect(readBoardPreferences().workspace?.active).toBe("s:w1")

    fireEvent.keyDown(window, { key: "1", metaKey: true })
    expect(focusedPane(view)).toBe("0")
    fireEvent.keyDown(window, { key: "]", metaKey: true, shiftKey: true })
    expect(readBoardPreferences().workspace?.active).toBe("planner")

    fireEvent.keyDown(window, { key: "w", metaKey: true })
    expect(tabIds(view)).toEqual(["workers", "s:w1"])
    expect(readBoardPreferences().workspace?.active).toBe("workers")
  })

  test("⌘K runs Split right into an empty pane, and jumps to a session beside with ⌘↵", async () => {
    leftAs({ active: "workers", tree: { kind: "tile", tabs: ["workers"], active: "workers" } })
    const view = render(<TendApp client={createFakeTendClient(world())} />)
    ;(view.container.querySelector("[data-pane-path]") as HTMLElement).getBoundingClientRect = () => box(244, 0, 1196, 900)

    fireEvent.keyDown(window, { key: "k", metaKey: true })
    const field = view.getByRole("combobox", { name: "Jump to" })
    fireEvent.input(field, { target: { value: "split" } })
    expect(view.getByRole("option", { name: /Split right/ }).getAttribute("aria-selected")).toBe("true")
    fireEvent.keyDown(field, { key: "Enter" })
    await waitFor(() => expect(panes(view)).toBe(2))
    expect(view.getByRole("tab", { name: /New tab/ })).toBeDefined()
    expect(view.queryByRole("dialog", { name: "Jump to" })).toBeNull()

    /* The empty pane's press opens ⌘K scoped there; the session fills it. */
    const empty = view.container.querySelector("[data-pane-body^='e:']") as HTMLElement
    fireEvent.click(within(empty).getByRole("button", { name: /Jump to…/ }))
    fireEvent.input(view.getByRole("combobox", { name: "Jump to" }), { target: { value: "assess" } })
    fireEvent.keyDown(view.getByRole("combobox", { name: "Jump to" }), { key: "Enter" })
    await waitFor(() => expect(tabIds(view)).toEqual(["workers", "s:w2"]))
    expect(view.queryByRole("tab", { name: /New tab/ })).toBeNull()
  })

  test("a printed shortcut inside ⌘K selects, scrolls to, and clicks its row before the palette closes", async () => {
    leftAs({ active: "workers", tree: { kind: "tile", tabs: ["workers"], active: "workers" } })
    const view = render(<TendApp client={createFakeTendClient(world())} />)

    fireEvent.keyDown(window, { key: "k", metaKey: true })
    const settings = document.getElementById("palette-settings")
    if (settings === null) throw new Error("Missing Settings palette row")
    let scrolled = false
    let clickedWhileSelected = false
    settings.scrollIntoView = () => {
      scrolled = true
    }
    settings.addEventListener("click", () => {
      clickedWhileSelected = settings.getAttribute("aria-selected") === "true"
    })

    fireEvent.keyDown(view.getByRole("combobox", { name: "Jump to" }), { key: ",", metaKey: true })

    expect(settings.getAttribute("aria-selected")).toBe("true")
    expect(scrolled).toBe(true)
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50))
    })
    expect(view.queryByRole("dialog", { name: "Jump to" }) === null).toBe(true)
    expect(clickedWhileSelected).toBe(true)
    expect(tabIds(view)).toContain("p:settings")
  })

  test("an open ⌘K palette owns its printed shortcuts before the search field takes focus", async () => {
    leftAs({ active: "workers", tree: { kind: "tile", tabs: ["workers"], active: "workers" } })
    const view = render(<TendApp client={createFakeTendClient(world())} />)

    fireEvent.keyDown(window, { key: "k", metaKey: true })
    const settings = document.getElementById("palette-settings")
    if (settings === null) throw new Error("Missing Settings palette row")
    let scrolled = false
    let clickedWhileSelected = false
    settings.scrollIntoView = () => {
      scrolled = true
    }
    settings.addEventListener("click", () => {
      clickedWhileSelected = settings.getAttribute("aria-selected") === "true"
    })

    /* The native webview can deliver the next chord before autoFocus moves
       the target into the palette input. The open palette still owns it. */
    fireEvent.keyDown(window, { key: ",", metaKey: true })

    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50))
    })
    expect(scrolled).toBe(true)
    expect(clickedWhileSelected).toBe(true)
    expect(view.queryByRole("dialog", { name: "Jump to" })).toBeNull()
    expect(tabIds(view)).toContain("p:settings")
  })

  test("the pane's ⋯ menu takes a click: Close others, then Close pane", async () => {
    leftAs({
      active: "workers",
      tree: {
        kind: "split",
        direction: "row",
        children: [
          { node: { kind: "tile", tabs: ["workers", "planner"], active: "workers" }, ratio: 1 },
          { node: { kind: "tile", tabs: ["s:w1"], active: "s:w1" }, ratio: 1 },
        ],
      },
    })
    const view = render(<TendApp client={createFakeTendClient(world())} />)
    const more = view.getAllByRole("button", { name: "Pane menu" })[0]!
    fireEvent.pointerDown(more)
    fireEvent.click(more)
    const closeOthers = view.getByRole("menuitem", { name: "Close others" })
    /* The press lands inside the pane's menu: the pointerdown must not
       dismiss it before the click arrives. */
    fireEvent.pointerDown(closeOthers)
    fireEvent.click(closeOthers)
    await waitFor(() => expect(tabIds(view)).toEqual(["workers", "s:w1"]))
    expect(view.queryByRole("menuitem", { name: "Close others" })).toBeNull()

    fireEvent.click(view.getAllByRole("button", { name: "Pane menu" })[0]!)
    const closePane = view.getByRole("menuitem", { name: "Close pane" })
    fireEvent.pointerDown(closePane)
    fireEvent.click(closePane)
    await waitFor(() => expect(panes(view)).toBe(1))
    expect(tabIds(view)).toEqual(["s:w1"])
  })

  test("open beside from a pane too narrow to split lands in the neighbour pane, not a toast", async () => {
    leftAs({
      active: "workers",
      tree: {
        kind: "split",
        direction: "row",
        children: [
          { node: { kind: "tile", tabs: ["workers"], active: "workers" }, ratio: 1 },
          { node: { kind: "tile", tabs: ["prs"], active: "prs" }, ratio: 1 },
        ],
      },
    })
    const view = render(<TendApp client={createFakeTendClient(world())} />)
    /* Home at 1440: two 595px panes under the 480 floor (ledger 44). */
    for (const pane of view.container.querySelectorAll<HTMLElement>("[data-pane-path]")) {
      pane.getBoundingClientRect = () => box(244, 0, 595, 900)
    }
    fireEvent.keyDown(window, { key: "k", metaKey: true })
    const field = view.getByRole("combobox", { name: "Jump to" })
    fireEvent.input(field, { target: { value: "assess" } })
    fireEvent.keyDown(field, { key: "Enter", metaKey: true })
    await waitFor(() => expect(tabIds(view)).toEqual(["workers", "s:w2", "prs"]))
    expect(panes(view)).toBe(2)
    expect(view.queryByText("Too narrow to open beside")).toBeNull()
    expect(readBoardPreferences().workspace?.active).toBe("s:w2")
  })

  test("'beside' on the tab already in front is the split press: the pane splits, the tab stays (ledger 146)", async () => {
    leftAs({
      active: "s:w2",
      tree: {
        kind: "split",
        direction: "row",
        children: [
          { node: { kind: "tile", tabs: ["p:inbox"], active: "p:inbox" }, ratio: 1 },
          { node: { kind: "tile", tabs: ["s:w2"], active: "s:w2" }, ratio: 1 },
        ],
      },
    })
    const state = world()
    const item = {
      id: "needs:w2:1",
      kind: "needs" as const,
      title: "Assess Deadline",
      what: "asks: two scopes — which one?",
      source: "Workers",
      contextId: "workers",
      at: new Date().toISOString(),
      read: false,
      needsYou: true,
      target: { kind: "session" as const, id: "w2" },
    }
    const view = render(
      <TendApp client={createFakeTendClient({ ...state, snapshot: { ...state.snapshot!, inbox: { items: [item], unread: 1 } } })} />,
    )
    for (const pane of view.container.querySelectorAll<HTMLElement>("[data-pane-path]")) {
      pane.getBoundingClientRect = () => box(244, 0, 1196, 900)
    }
    fireEvent.click(view.getByRole("button", { name: "Open beside" }))
    await waitFor(() => expect(panes(view)).toBe(3))
    expect(tabIds(view)).toEqual(["p:inbox", "s:w2", expect.stringMatching(/^e:/)])
  })

  test("a linked session's header wears the chip 'board › box' that jumps back to the shape (page 4)", async () => {
    const state = world()
    const workers = state.snapshot!.contexts[0]!
    const owner = { ...workers.sessions[0]!, conversation: { ...workers.sessions[0]!.conversation!, boards: { proof: { name: "diagram-proof", revision: 2, shapes: [{ id: "c1", kind: "rect" as const, x: 0, y: 0, w: 200, h: 96, text: "rank by project", link: { session: "w2" } }] } } } }
    const contexts = [{ ...workers, sessions: [owner, ...workers.sessions.slice(1)] }, ...state.snapshot!.contexts.slice(1)]
    const client = createFakeTendClient({ ...state, snapshot: { ...state.snapshot!, contexts } })
    const patches: unknown[] = []
    const patchBoard = client.patchBoard
    ;(client as { patchBoard: typeof patchBoard }).patchBoard = (input) => {
      patches.push(input)
      return patchBoard(input)
    }
    leftAs({ active: "s:w2", tree: { kind: "tile", tabs: ["s:w2"], active: "s:w2" } })
    const view = render(<TendApp client={client} />)
    ;(view.container.querySelector("[data-pane-path]") as HTMLElement).getBoundingClientRect = () => box(244, 0, 1196, 900)
    const chip = view.container.querySelector("[data-link-chip]") as HTMLElement
    expect(chip.textContent).toBe("diagram-proof › rank by project")
    fireEvent.click(chip)
    /* The owner opens beside and the box becomes its selection. */
    await waitFor(() => expect(tabIds(view)).toEqual(["s:w2", "s:w1"]))
    expect(patches).toEqual([{ session: "w1", board: "proof", ops: [{ op: "select", ids: ["c1"] }] }])
  })

  test("a desk tab wears the PR's state dot", () => {
    leftAs({ active: "d:prs/3075", tree: { kind: "tile", tabs: ["d:prs/3075"], active: "d:prs/3075" } })
    const view = render(<TendApp client={createFakeTendClient(world())} />)
    const tab = view.getByRole("tab", { name: /#3075/ })
    expect(tab.querySelector("[data-state]")?.getAttribute("data-state")).toBe("needs")
  })

  test("Home restores the layout saved by ⌘K 'Save layout as Home'; with none saved, one empty pane (ledger 25 c / 51 b)", async () => {
    const saved = { kind: "tile" as const, tabs: ["workers", "prs"], active: "workers" }
    leftAs({ active: "workers", tree: saved })
    const view = render(<TendApp client={createFakeTendClient(world())} />)
    /* Nothing saved yet: the saved layout is one empty pane; the sessions
       stay in the sidebar. The verb lives in ⌘K (rulings 4). */
    const homeLayout = () => {
      fireEvent.keyDown(window, { key: "k", metaKey: true })
      const box = view.getByRole("combobox", { name: "Jump to" })
      fireEvent.input(box, { target: { value: "home layout" } })
      fireEvent.keyDown(box, { key: "Enter" })
    }
    homeLayout()
    await waitFor(() => expect(view.getByRole("tab", { name: /New tab/ })).toBeDefined())
    expect(rowOf(view, "Extract Sprint")).toBeDefined()
    /* Back to the pages, saved as Home, then a different tree; Home brings the saved one back. */
    leftAs({ active: "workers", tree: saved })
    fireEvent.keyDown(window, { key: "k", metaKey: true })
    const field = view.getByRole("combobox", { name: "Jump to" })
    fireEvent.input(field, { target: { value: "save layout" } })
    fireEvent.keyDown(field, { key: "Enter" })
    await waitFor(() => expect(readBoardPreferences().workspace?.home).toEqual(saved))
    fireEvent.click(rowOf(view, "Extract Sprint"))
    await waitFor(() => expect(tabIds(view)).toContain("s:w1"))
    homeLayout()
    await waitFor(() => expect(readBoardPreferences().workspace?.tree).toEqual(saved))
    expect(readBoardPreferences().workspace?.home).toEqual(saved)
  })

  test("⌘B folds the sidebar to the icon rail and back, remembered", () => {
    leftAs({ active: "workers", tree: { kind: "tile", tabs: ["workers"], active: "workers" } })
    const view = render(<TendApp client={createFakeTendClient(world())} />)

    fireEvent.keyDown(window, { key: "b", metaKey: true })
    expect(readBoardPreferences().railFolded).toBe(true)
    const sidebar = () => within(view.getByRole("complementary", { name: "Sidebar" }))
    /* The rail: the leaf alone is the mark and Home's door (rulings 4). */
    expect(sidebar().getByRole("button", { name: "Home" })).toBeDefined()
    expect(sidebar().queryByRole("button", { name: "Jump to…" })).toBeNull()
    expect(sidebar().queryByText("Extract Sprint")).toBeNull()
    /* One icon per context; its press opens the page. */
    fireEvent.click(view.getByRole("button", { name: "Planner" }))
    expect(readBoardPreferences().workspace?.active).toBe("planner")

    fireEvent.click(view.getByRole("button", { name: "Expand" }))
    expect(readBoardPreferences().railFolded).toBeUndefined()
    expect(rowOf(view, "Extract Sprint")).toBeDefined()
  })

  test("a section folds, shows six rows then '+ N more', and its ⋯ opens the page", () => {
    const many = context(
      "shells",
      "Shells",
      Array.from({ length: 8 }, (_, index) => session(`sh${index}`, `Shell ${index}`)),
    )
    const state = world()
    leftAs({ active: "workers", tree: { kind: "tile", tabs: ["workers"], active: "workers" } })
    const view = render(
      <TendApp client={createFakeTendClient({ ...state, snapshot: { ...state.snapshot!, contexts: [...state.snapshot!.contexts, many] } })} />,
    )

    expect(view.queryByText("Shell 7")).toBeNull()
    fireEvent.click(view.getByRole("button", { name: "+ 2 more" }))
    expect(view.getByText("Shell 7")).toBeDefined()
    fireEvent.click(view.getByRole("button", { name: "show less" }))
    expect(view.queryByText("Shell 7")).toBeNull()

    const fold = within(view.container.querySelector('[data-sidebar-section="shells"]') as HTMLElement).getByRole("button", { name: "Fold" })
    fireEvent.click(fold)
    expect(view.queryByText("Shell 0")).toBeNull()
    expect(readBoardPreferences().collapsedContextIds.has("shells")).toBe(true)

    const menu = view.getByRole("button", { name: "Shells menu" })
    fireEvent.click(menu)
    expect(view.getByRole("menu")).toBeDefined()
    fireEvent.pointerDown(menu)
    fireEvent.click(menu)
    expect(view.queryByRole("menu")).toBeNull()
    fireEvent.click(menu)
    fireEvent.click(view.getByRole("menuitem", { name: "Open page" }))
    expect(tabIds(view)).toEqual(["shells", "workers"])
  })

  test("a worker row's ⋯ toggles its menu closed on the second click", () => {
    leftAs({ active: "workers", tree: { kind: "tile", tabs: ["workers"], active: "workers" } })
    const view = render(<TendApp client={createFakeTendClient(world())} />)
    const page = view.container.querySelector("[data-default-view]") as HTMLElement
    const row = within(page).getByText("Extract Sprint").closest("[role='button']") as HTMLElement
    const more = within(row).getByRole("button", { name: "More" })

    fireEvent.pointerDown(more)
    fireEvent.click(more)
    expect(view.getByRole("menu")).toBeDefined()
    fireEvent.pointerDown(more)
    fireEvent.click(more)
    expect(view.queryByRole("menu")).toBeNull()
  })

  test("a session row's right-click offers the header's verbs", async () => {
    const archived: string[] = []
    leftAs({ active: "workers", tree: { kind: "tile", tabs: ["workers"], active: "workers" } })
    const view = render(
      <TendApp
        client={createFakeTendClient(world(), {
          sessions: {
            kill: async () => {},
            revive: async () => {},
            move: async () => {},
            archive: async (id) => {
              archived.push(id)
            },
            restore: async () => {},
            delete: async () => {},
            deleteArchived: async () => ({ deleted: 0, skipped: 0 }),
            rename: async () => {},
            send: async () => {},
            messages: async (_id, afterRevision) => ({ messages: [], nextRevision: afterRevision }),
            archived: async () => [],
          },
        })}
      />,
    )

    fireEvent.contextMenu(rowOf(view, "Old one"))
    expect(view.getByRole("menuitem", { name: "Revive" })).toBeDefined()
    fireEvent.click(view.getByRole("menuitem", { name: /Archive/ }))
    await waitFor(() => expect(archived).toEqual(["w3"]))
  })

  test("the daemon lost keeps the last board under one banner with Retry", async () => {
    let retries = 0
    leftAs({ active: "workers", tree: { kind: "tile", tabs: ["workers"], active: "workers" } })
    const state = world()
    const view = render(
      <TendApp
        client={createFakeTendClient(
          {
            status: "unavailable",
            issue: { code: "daemon-unavailable", message: "Tend lost its local service connection." },
            settings: state.settings,
            snapshot: state.snapshot,
          },
          {
            retry: async () => {
              retries += 1
            },
          },
        )}
      />,
    )
    /* The word, never the daemon's sentence (that is the row's tooltip). */
    expect(view.getByRole("alert").textContent).toContain("daemon lost")
    expect(view.getByRole("alert").getAttribute("title")).toBe("Tend lost its local service connection.")
    expect(rowOf(view, "Extract Sprint")).toBeDefined()
    fireEvent.click(view.getByRole("button", { name: "Retry" }))
    await waitFor(() => expect(retries).toBe(1))
  })

  test("the Inbox: the sidebar chip counts unread, the tab lists the feed, a click opens the target and marks it read", async () => {
    leftAs({ active: "workers", tree: { kind: "tile", tabs: ["workers"], active: "workers" } })
    const state = world()
    const item = {
      id: "needs:w2:1",
      kind: "needs" as const,
      title: "Assess Deadline",
      what: "asks: two scopes — which one?",
      source: "Workers",
      contextId: "workers",
      at: new Date().toISOString(),
      read: false,
      needsYou: true,
      target: { kind: "session" as const, id: "w2" },
    }
    const client = createFakeTendClient({ ...state, snapshot: { ...state.snapshot!, inbox: { items: [item], unread: 1 } } })
    const view = render(<TendApp client={client} />)
    const sidebar = view.getByRole("complementary", { name: "Sidebar" })
    expect(within(sidebar).getByRole("button", { name: /^Inbox/ }).textContent).toContain("1")
    fireEvent.click(within(sidebar).getByRole("button", { name: /^Inbox/ }))
    expect(view.getByText("1 unread · 1 need you")).toBeDefined()
    fireEvent.click(view.getByText("asks: two scopes — which one?"))
    await waitFor(() => expect(tabIds(view)).toContain("s:w2"))
    await waitFor(() => expect(client.getState().snapshot?.inbox?.unread).toBe(0))
  })
})
