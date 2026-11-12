import { presentFixtureStation } from "../../../../tooling/visual/src/presentation-fixtures"

import { overrideWindowDimensions, setScreenWidth } from "../../test-support/test-dom"

import { afterEach, describe, expect, test } from "bun:test"
import { act, cleanup, fireEvent, render, waitFor, within, type RenderResult } from "../../test-support/render"

import { TendApp } from "../app/App"
import { readBoardPreferences, reloadBoardPreferences } from "../boards/board-preferences"
import { ClockContext, makeMinuteClock, MINUTE_MS } from "./clock"
import { manualClock } from "../../../kit/test-support/manual-timers"
import { standKit } from "../../../kit/test-support/render-on-clock"
import { INFO_NOTICE_MS } from "./station-notices"
import type { StationNotice } from "../../../protocol/src/presentation"
import { manualTimers } from "./manual-timers.test-support"
import { resetViewFailures } from "../stations/view-failures"
import { installExternalLinkPort } from "../platform/external-links"
import { DOCS_HREF } from "./palette-index"
import {
  createFakeTendClient,
  type TendBoardMachinePin,
  type TendBoardStation,
  type TendBoardSession,
  type TendChatPort,
  type TendClientState,
  type TendSessionVerbsPort,
} from "../../../protocol/src/client"
import { boardSession, boardSnapshot, boardStation as fixtureStation } from "../../../protocol/test-support/board-snapshots"

afterEach(cleanup)
afterEach(() => {
  window.localStorage.clear()
  reloadBoardPreferences()
  resetViewFailures()
  setScreenWidth(1440)
  installExternalLinkPort()
})

const session = (id: string, displayName: string, alive = true): TendBoardSession => boardSession(id, {
  displayName,
  alive,
  machine: "dev-brian",
  conversation: { program: "pi", status: "idle", revision: 1, epoch: 1, pendingRequests: 0, asks: { waiting: 0, open: 0 } },
})

const boardStation = (
  id: string,
  title: string,
  sessions: readonly TendBoardSession[] = [],
  extra: Partial<TendBoardStation> = {},
): TendBoardStation => presentFixtureStation(fixtureStation(id, { title, sessions, ...extra }))

const world = (): TendClientState => ({
  status: "ready",
  settings: { appearance: "light", stationsDirectory: "/Users/sample/.config/tend/stations" },
  snapshot: boardSnapshot({
    revision: 1,
    stations: [
      boardStation("workers", "Workers", [session("w1", "Extract Sprint"), session("w2", "Assess Deadline"), session("w3", "Old one", false)]),
      boardStation("fixers", "Pull requests", [], {
        draw: { yourCall: [{ pr: 3075, title: "workspace document registry" }], reviewing: [], fixing: [], yours: [] },
      }),
      boardStation("planner", "Planner"),
    ],
    machinePins: [
      { stationId: "workers", machineId: "dev-brian", isThisMachine: false, pinned: "dev-brian", declared: "dev-brian" },
      { stationId: "fixers", machineId: "dev-brian", isThisMachine: false, pinned: "dev-brian", declared: "local" },
    ],
  }),
})

const leftAs = (workspace: unknown) => {
  window.localStorage.setItem("tend.board", JSON.stringify({ workspace }))
  reloadBoardPreferences()
}

const twoFrames = () =>
  act(async () => {
    for (let frame = 0; frame < 2; frame += 1) await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))
  })

const tabIds = (view: RenderResult) =>
  [...view.container.querySelectorAll<HTMLElement>("[data-workspace-tab-id]")].map((tab) => tab.dataset.workspaceTabId)
const panes = (view: RenderResult) => view.container.querySelectorAll("[data-pane-path]").length
const rowOf = (view: RenderResult, name: string) =>
  within(view.getByRole("complementary", { name: "Sidebar" })).getByRole("button", {
    name: new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}( |$)`),
  })
const focusedPane = (view: RenderResult) =>
  [...view.container.querySelectorAll<HTMLElement>("[data-pane-path]")].find((pane) =>
    pane.className.includes("inset_0_0_0_1px"),
  )?.dataset.panePath
const pickFromTabMenu = async (view: RenderResult, tab: HTMLElement, verb: string | RegExp) => {
  fireEvent.contextMenu(tab)
  const item = view.getByRole("menuitem", { name: verb })
  fireEvent.pointerDown(item)
  fireEvent.click(item)
  await waitFor(() => expect(view.queryByRole("menuitem", { name: verb })).toBeNull())
}
const archivingSessions = (archived: string[]): TendSessionVerbsPort => ({
  revive: async () => {},
  restart: async () => {},
  move: async () => {},
  archive: async (id) => {
    archived.push(id)
  },
  restore: async () => {},
  delete: async () => {},
  deleteArchived: async () => ({ deleted: 0, alreadyDeleting: 0, refused: [] }),
  desk: async () => {},
  pin: async () => {},
  unpin: async () => {},
  answerAsk: async () => {},
  reveal: async () => {},
  askOpen: async () => ({ url: "https://example.test/sign-in" }),
  openAsks: async () => ({ hosts: [], unreachable: [] }),
  files: { list: async () => { throw new Error("no files here") }, read: async () => { throw new Error("no files here") } },
  rename: async () => {},
  send: async () => {},
  messages: async (_id, afterRevision) => ({ messages: [], nextRevision: afterRevision }),
  archived: async () => [],
  archivedSince: async () => ({ sessions: [] }),
})

const box = (left: number, top: number, width: number, height: number) =>
  ({ left, top, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON: () => ({}) }) as DOMRect

describe("the sidebar and the panes", () => {
  test.each(["s:w1", "d:workers/session:w1"])("persisted subtitles reach sidebar, session tabs and headers as separate text: %s", (tab) => {
    const state = world()
    const workers = boardStation("workers", "Workers", [{ ...session("w1", "Literal"), subtitle: "Persisted description" }])
    const client = createFakeTendClient({ ...state, snapshot: { ...state.snapshot!, stations: [workers] } })
    leftAs({ active: tab, tree: { kind: "tile", tabs: [tab], active: tab } })
    const view = render(<TendApp client={client} />)
    expect(within(view.getByRole("complementary", { name: "Sidebar" })).getByText("Persisted description")).toBeDefined()
    expect(within(view.getByRole("tab", { name: /Literal/ })).getByText("Persisted description")).toBeDefined()
    expect(view.container.querySelector('[data-page-header] [data-session-subtitle]')?.textContent).toBe("Persisted description")
  })
  test("an arbitrary desk key matching a session id acquires no subtitle", () => {
    const state = world()
    const workers = boardStation("workers", "Workers", [{ ...session("w1", "Literal"), subtitle: "Persisted description" }])
    const tab = "d:workers/w1"
    leftAs({ active: tab, tree: { kind: "tile", tabs: [tab], active: tab } })
    const view = render(<TendApp client={createFakeTendClient({ ...state, snapshot: { ...state.snapshot!, stations: [workers] } })} />)
    expect(view.getByRole("tab", { name: /Literal/ }).querySelector("[data-session-subtitle]")).toBeNull()
  })
  test("every supplied station appears in default navigation without a hidden-station control", () => {
    const workers = boardStation("workers", "Workers", [session("w1", "Extract Sprint")])
    const remote = boardStation("planner", "Planner", [session("p1", "Remote planning")])
    const state = world()
    const snapshot = { ...state.snapshot!, stations: [workers, remote] }
    const client = createFakeTendClient({ ...state, status: "connecting", snapshot })
    leftAs({ active: "s:p1", tree: { kind: "tile", tabs: ["s:p1"], active: "s:p1" } })
    const view = render(<TendApp client={client} />)

    const sidebar = within(view.getByRole("complementary", { name: "Sidebar" }))
    expect(view.getByRole("tab", { name: /Remote planning/ })).toBeDefined()
    expect(sidebar.getByText("Workers")).toBeDefined()
    expect(sidebar.getByText("Planner")).toBeDefined()
    expect(sidebar.queryByRole("button", { name: /show (other|selected) stations/i })).toBeNull()
  })

  test("a row opens the session in the pane's preview tab, right of a kept page; ⌘-click adds a kept tab", () => {
    leftAs({ active: "workers", tree: { kind: "tile", tabs: ["workers"], active: "workers" } })
    const view = render(<TendApp client={createFakeTendClient(world())} />)

    fireEvent.click(rowOf(view, "Extract Sprint"))
    expect(tabIds(view)).toEqual(["workers", "d:workers/session:w1"])
    expect(readBoardPreferences().workspace?.active).toBe("d:workers/session:w1")
    expect(view.getByRole("tab", { name: /Extract Sprint/ }).getAttribute("aria-selected")).toBe("true")
    expect(view.getByRole("tab", { name: /Extract Sprint/ }).className).toContain("italic")
    expect(rowOf(view, "Extract Sprint").getAttribute("aria-current")).toBe("true")

    fireEvent.click(rowOf(view, "Assess Deadline"), { metaKey: true })
    expect(tabIds(view)).toEqual(["workers", "d:workers/session:w1", "d:workers/session:w2"])
    expect(view.getByRole("tab", { name: /Assess Deadline/ }).className).not.toContain("italic")

    fireEvent.click(rowOf(view, "Extract Sprint"))
    expect(readBoardPreferences().workspace?.active).toBe("d:workers/session:w1")
    fireEvent.click(rowOf(view, "Old one"))
    expect(tabIds(view)).toEqual(["workers", "d:workers/session:w3", "d:workers/session:w2"])
  })

  test("typing in the preview tab's composer keeps it; a right-click offers Keep open only while it is the preview", async () => {
    leftAs({ active: "workers", tree: { kind: "tile", tabs: ["workers"], active: "workers" } })
    const view = render(<TendApp client={createFakeTendClient(world())} />)

    fireEvent.click(rowOf(view, "Extract Sprint"))
    const panel = view.container.querySelector("[data-pane-body='d:workers/session:w1']") as HTMLElement
    const composer = await waitFor(() => {
      const found = panel.querySelector("textarea")
      if (found === null) throw new Error("no composer yet")
      return found
    })
    fireEvent.input(composer, { target: { value: "h" } })
    expect(view.getByRole("tab", { name: /Extract Sprint/ }).className).not.toContain("italic")

    fireEvent.click(rowOf(view, "Assess Deadline"))
    expect(tabIds(view)).toEqual(["workers", "d:workers/session:w1", "d:workers/session:w2"])
    fireEvent.contextMenu(view.getByRole("tab", { name: /Assess Deadline/ }))
    fireEvent.click(view.getByRole("menuitem", { name: "Keep open" }))
    expect(view.getByRole("tab", { name: /Assess Deadline/ }).className).not.toContain("italic")
    fireEvent.contextMenu(view.getByRole("tab", { name: /Assess Deadline/ }))
    expect(view.queryByRole("menuitem", { name: "Keep open" })).toBeNull()
  })

  test("a kept tab stays when the next row opens; double-click keeps from the tab or the row", () => {
    leftAs({ active: "workers", tree: { kind: "tile", tabs: ["workers"], active: "workers" } })
    const view = render(<TendApp client={createFakeTendClient(world())} />)

    fireEvent.click(rowOf(view, "Extract Sprint"))
    fireEvent.doubleClick(view.getByRole("tab", { name: /Extract Sprint/ }))
    expect(view.getByRole("tab", { name: /Extract Sprint/ }).className).not.toContain("italic")
    fireEvent.click(rowOf(view, "Assess Deadline"))
    expect(tabIds(view)).toEqual(["workers", "d:workers/session:w1", "d:workers/session:w2"])

    fireEvent.doubleClick(rowOf(view, "Assess Deadline"))
    fireEvent.click(rowOf(view, "Old one"))
    expect(tabIds(view)).toEqual(["workers", "d:workers/session:w1", "d:workers/session:w2", "d:workers/session:w3"])

    fireEvent.click(rowOf(view, "Extract Sprint"))
    fireEvent.click(rowOf(view, "Assess Deadline"))
    expect(tabIds(view)).toEqual(["workers", "d:workers/session:w1", "d:workers/session:w2", "d:workers/session:w3"])
    expect(readBoardPreferences().workspace?.active).toBe("d:workers/session:w2")
  })


  test("the page's own row, the sidebar's row and ⌘K all land on one tab — the session's desk", () => {
    leftAs({ active: "workers", tree: { kind: "tile", tabs: ["workers"], active: "workers" } })
    const view = render(<TendApp client={createFakeTendClient(world())} />)
    const place = "d:workers/session:w1"
    const sidebar = view.getByRole("complementary", { name: "Sidebar" })
    const pageRow = view
      .getAllByRole("button", { name: /^Extract Sprint/ })
      .find((node) => !sidebar.contains(node))!

    fireEvent.click(pageRow)
    expect(tabIds(view)).toEqual(["workers", place])

    fireEvent.click(rowOf(view, "Extract Sprint"))
    expect(tabIds(view)).toEqual(["workers", place])

    fireEvent.keyDown(window, { key: "k", metaKey: true })
    const field = view.getByRole("combobox", { name: "Jump to" })
    fireEvent.input(field, { target: { value: "extract" } })
    fireEvent.keyDown(field, { key: "Enter" })
    expect(tabIds(view)).toEqual(["workers", place])
    expect(readBoardPreferences().workspace?.active).toBe(place)
    expect(tabIds(view).some((id) => id?.startsWith("s:"))).toBe(false)
  })

  test("a row pressed on the station page takes the pane, even under a later sheet's .flex; Back brings the page back; ⌘\\ still splits", () => {
    const stationSheet = document.createElement("style")
    stationSheet.textContent = ".flex { display: flex } .hidden { display: none }"
    const laterSheet = document.createElement("style")
    laterSheet.textContent = ".flex { display: flex }"
    document.head.append(stationSheet, laterSheet)
    try {
      leftAs({ active: "workers", tree: { kind: "tile", tabs: ["workers"], active: "workers" } })
      const view = render(<TendApp client={createFakeTendClient(world())} />)
      const sidebar = view.getByRole("complementary", { name: "Sidebar" })
      const panel = (tabId: string) => view.container.querySelector<HTMLElement>(`[data-pane-body="${tabId}"]`)!
      const inSight = (tabId: string) => !panel(tabId).hidden && getComputedStyle(panel(tabId)).display !== "none"

      fireEvent.click(view.getAllByRole("button", { name: /^Extract Sprint/ }).find((node) => !sidebar.contains(node))!)
      expect(panes(view)).toBe(1)
      expect(inSight("d:workers/session:w1")).toBe(true)
      expect(inSight("workers")).toBe(false)
      expect(getComputedStyle(panel("workers")).display).not.toBe("flex")

      fireEvent.click(within(view.container.querySelector("[data-pane-strip]") as HTMLElement).getByRole("button", { name: "Back" }))
      expect(inSight("workers")).toBe(true)
      expect(inSight("d:workers/session:w1")).toBe(false)

      fireEvent.keyDown(window, { key: "\\", metaKey: true })
      expect(panes(view)).toBe(2)
    } finally {
      stationSheet.remove()
      laterSheet.remove()
    }
  })

  test("a pane tree saved before DK-09 still holds its session tab, and still renders it", () => {
    leftAs({ active: "s:w1", tree: { kind: "tile", tabs: ["s:w1", "workers"], active: "s:w1" } })
    const view = render(<TendApp client={createFakeTendClient(world())} />)
    expect(tabIds(view)).toEqual(["s:w1", "workers"])
    expect(view.getByRole("region", { name: "Extract Sprint on stage" })).toBeDefined()
    expect(view.getByRole("tab", { name: /Extract Sprint/ }).getAttribute("aria-selected")).toBe("true")
    fireEvent.contextMenu(view.getByRole("tab", { name: /Extract Sprint/ }))
    expect(view.getByRole("menuitem", { name: /Archive/ })).toBeDefined()
  })

  const editingChat = (configure: TendChatPort["configure"]) => {
    let stream: Parameters<TendChatPort["subscribe"]>[1] | undefined
    const port: TendChatPort = {
      subscribe: (_sessionId, handlers) => {
        stream = handlers
        queueMicrotask(() => {
          handlers.onLine({ kind: "hello", epoch: 1 })
          handlers.onLine({ kind: "snapshot", state: {
            epoch: 1, revision: 1, status: "idle", draft: "",
            items: [
              { item: { role: "user", parts: [{ kind: "text", text: "first words" }] }, cursor: "e1" },
              { item: { role: "agent", parts: [{ kind: "text", text: "ok" }] } },
            ],
          } })
        })
        return () => {}
      },
      transcript: async () => ({}),
      draft: async () => {},
      prompt: async () => ({ turn: "started" }),
      fork: async () => { throw new Error("Editing must not create a branch") },
      abort: async () => {},
      withdraw: async () => ({ withdrawn: [] }), recall: async () => ({ stopping: false, withdrawn: [] }), steer: async () => {},
      respond: async () => {},
      configure,
      programs: async () => ({ currentProgram: "pi", programs: [] }),
    }
    return { port, rewind: () => {
      stream!.onLine({ kind: "hello", epoch: 2 })
      stream!.onLine({ kind: "snapshot", state: { epoch: 2, revision: 2, status: "idle", draft: "first words", items: [] } })
    } }
  }

  test.each([1440, 390])("editing rewinds the original chat when acknowledgement arrives before the stream, on a %dpx screen", async (width) => {
    setScreenWidth(width)
    const phone = width < 600
    const state = world()
    const changes: unknown[] = []
    const chat = editingChat(async (id, change) => { changes.push({ id, ...change }) })
    const workers = boardStation("workers", "Workers", [session("w1", "Extract Sprint")])
    const client = createFakeTendClient({ ...state, snapshot: { ...state.snapshot!, stations: [workers] } }, { chat: chat.port })
    const original = "d:workers/session:w1"
    leftAs({ active: original, tree: { kind: "tile", tabs: [original], active: original } })
    const view = render(<TendApp client={client} />)
    if (phone) fireEvent.click(view.getAllByRole("button", { name: /^Extract Sprint( |$)/ })[0]!)

    fireEvent.click(await view.findByRole("button", { name: "Edit message" }))
    await waitFor(() => expect(changes).toEqual([{ id: "w1", setting: "fork", value: "e1" }]))
    expect(readBoardPreferences().workspace?.active).toBe(original)
    expect((view.getByRole("textbox", { name: "Message" }) as HTMLTextAreaElement).value).toBe("first words")
    expect(view.queryByText("ok", { exact: true })).toBeNull()

    act(() => chat.rewind())
    await waitFor(() => expect(view.queryByText("Restoring earlier message…")).toBeNull())
    expect(readBoardPreferences().workspace?.active).toBe(original)
    expect(view.getByRole("region", { name: "Extract Sprint on stage" })).toBeDefined()
    expect((view.getByRole("textbox", { name: "Message" }) as HTMLTextAreaElement).value).toBe("first words")
    expect(client.getState().snapshot?.stations[0]?.sessions.map(held => held.id)).toEqual(["w1"])
    if (!phone) expect(tabIds(view)).toEqual([original])
  })

  test.each([1440, 390])("editing stays in the original chat and preserves newer words when the stream arrives before acknowledgement, on a %dpx screen", async (width) => {
    setScreenWidth(width)
    const phone = width < 600
    const state = world()
    const gate = Promise.withResolvers<void>()
    const changes: unknown[] = []
    const chat = editingChat(async (id, change) => { changes.push({ id, ...change }); await gate.promise })
    const workers = boardStation("workers", "Workers", [session("w1", "Extract Sprint")])
    const client = createFakeTendClient({ ...state, snapshot: { ...state.snapshot!, stations: [workers] } }, { chat: chat.port })
    const original = "d:workers/session:w1"
    leftAs({ active: original, tree: { kind: "tile", tabs: [original], active: original } })
    const view = render(<TendApp client={client} />)
    if (phone) fireEvent.click(view.getAllByRole("button", { name: /^Extract Sprint( |$)/ })[0]!)

    fireEvent.click(await view.findByRole("button", { name: "Edit message" }))
    expect(changes).toEqual([{ id: "w1", setting: "fork", value: "e1" }])
    act(() => chat.rewind())
    const field = view.getByRole("textbox", { name: "Message" }) as HTMLTextAreaElement
    fireEvent.input(field, { target: { value: "Edited words" } })
    expect(readBoardPreferences().workspace?.active).toBe(original)
    expect(view.getByRole("region", { name: "Extract Sprint on stage" })).toBeDefined()

    await act(async () => gate.resolve())
    await waitFor(() => expect(view.queryByText("Restoring earlier message…")).toBeNull())
    expect(field.value).toBe("Edited words")
    expect(readBoardPreferences().workspace?.active).toBe(original)
    expect(client.getState().snapshot?.stations[0]?.sessions.map(held => held.id)).toEqual(["w1"])
    if (!phone) expect(tabIds(view)).toEqual([original])
  })

  test("the ⋯ on a session row splits and renames the desk the row itself opens", () => {
    leftAs({ active: "workers", tree: { kind: "tile", tabs: ["workers"], active: "workers" } })
    const view = render(<TendApp client={createFakeTendClient(world())} />)
    ;(view.container.querySelector("[data-pane-path]") as HTMLElement).getBoundingClientRect = () => box(244, 0, 1196, 900)
    fireEvent.contextMenu(rowOf(view, "Extract Sprint"))
    fireEvent.click(view.getByRole("menuitem", { name: /Open beside/ }))
    expect(tabIds(view)).toEqual(["workers", "d:workers/session:w1"])
  })

  test("a wide iPad can keep its station page beside the Worker desk", () => {
    setScreenWidth(1024)
    leftAs({ active: "workers", tree: { kind: "tile", tabs: ["workers"], active: "workers" } })
    const view = render(<TendApp client={createFakeTendClient(world())} />)
    ;(view.container.querySelector("[data-pane-path]") as HTMLElement).getBoundingClientRect = () => box(0, 0, 1024, 900)
    fireEvent.click(view.getByRole("button", { name: "Sidebar" }))
    fireEvent.contextMenu(rowOf(view, "Extract Sprint"))
    fireEvent.click(view.getByRole("menuitem", { name: /Open beside/ }))
    expect(panes(view)).toBe(2)
    expect(tabIds(view)).toEqual(["workers", "d:workers/session:w1"])
  })

  test("a narrow iPad keeps one pane and opens the Worker through its tab trail", () => {
    setScreenWidth(834)
    leftAs({ active: "workers", tree: { kind: "tile", tabs: ["workers"], active: "workers" } })
    const view = render(<TendApp client={createFakeTendClient(world())} />)
    fireEvent.click(view.getByRole("button", { name: "Sidebar" }))
    fireEvent.click(rowOf(view, "Extract Sprint"))
    expect(panes(view)).toBe(1)
    expect(readBoardPreferences().workspace?.active).toBe("d:workers/session:w1")
    expect(tabIds(view)).toContain("workers")
  })


  test("a session on a subject wears its chip; pressing it opens that subject's desk in another station, beside on ⌘", () => {
    const onPr = { kind: "pr", id: "#3075", url: "https://github.com/o/r/pull/3075", target: { station: "fixers", desk: "3075" } }
    const builder = { ...session("w1", "Extract Sprint"), refs: [onPr] }
    const state: TendClientState = {
      ...world(),
      snapshot: boardSnapshot({
        revision: 1,
        stations: [
          boardStation("workers", "Workers", [builder, session("w2", "Assess Deadline")]),
          boardStation("fixers", "Pull requests", [], { icon: "git", draw: { yourCall: [{ pr: 3075, title: "workspace document registry" }], reviewing: [], fixing: [], yours: [] } }),
        ],
        machinePins: [],
      }),
    }
    leftAs({ active: "d:workers/session:w1", tree: { kind: "tile", tabs: ["d:workers/session:w1"], active: "d:workers/session:w1" } })
    const view = render(<TendApp client={createFakeTendClient(state)} />)
    ;(view.container.querySelector("[data-pane-path]") as HTMLElement).getBoundingClientRect = () => box(244, 0, 1196, 900)

    const chip = view.container.querySelector<HTMLElement>("[data-ref-chip]")!
    expect(chip.textContent).toBe("#3075")
    expect(chip.title).toBe("https://github.com/o/r/pull/3075")
    expect(chip.querySelector("svg")?.classList.contains("lucide-git-fork")).toBe(true)

    fireEvent.click(chip, { metaKey: true })
    expect(tabIds(view)).toEqual(["d:workers/session:w1", "d:fixers/3075"])
    expect(panes(view)).toBe(2)
  })

  test("refs opening the same desk of the same station wear one chip, the first; refs opening other places keep theirs", () => {
    const desk = { station: "fixers", desk: "3075" }
    const builder = { ...session("w1", "Extract Sprint"), refs: [{ kind: "pr", id: "#3075", target: desk }, { kind: "role", id: "#3075", target: desk }, { kind: "pr", id: "#3076", target: { station: "fixers", desk: "3076" } }, { kind: "run", id: "wf-7" }, { kind: "run", id: "wf-8" }] }
    const state: TendClientState = {
      ...world(),
      snapshot: boardSnapshot({ revision: 1, stations: [boardStation("workers", "Workers", [builder]), boardStation("fixers", "Pull requests", [], { icon: "git" })], machinePins: [] }),
    }
    leftAs({ active: "d:workers/session:w1", tree: { kind: "tile", tabs: ["d:workers/session:w1"], active: "d:workers/session:w1" } })
    const view = render(<TendApp client={createFakeTendClient(state)} />)

    expect([...view.container.querySelectorAll<HTMLElement>("[data-ref-chip]")].map((chip) => chip.textContent)).toEqual(["#3075", "#3076", "wf-7", "wf-8"])
  })

  test("a chip with only a url opens the browser, and a ref with neither is a chip that says its id", () => {
    const opened: string[] = []
    installExternalLinkPort({ open: async (href) => { opened.push(href) } })
    const builder = { ...session("w1", "Extract Sprint"), refs: [{ kind: "ticket", id: "TEN-12", url: "https://linear.app/t/TEN-12" }, { kind: "run", id: "wf-7" }] }
    const state: TendClientState = {
      ...world(),
      snapshot: boardSnapshot({ revision: 1, stations: [boardStation("workers", "Workers", [builder])], machinePins: [] }),
    }
    leftAs({ active: "d:workers/session:w1", tree: { kind: "tile", tabs: ["d:workers/session:w1"], active: "d:workers/session:w1" } })
    const view = render(<TendApp client={createFakeTendClient(state)} />)

    const [linear, run] = [...view.container.querySelectorAll<HTMLElement>("[data-ref-chip]")]
    expect(linear!.querySelector("svg")?.classList.contains("lucide-external-link")).toBe(true)
    fireEvent.click(linear!)
    expect(opened).toEqual(["https://linear.app/t/TEN-12"])
    expect(tabIds(view)).toEqual(["d:workers/session:w1"])
    expect(run!.textContent).toBe("wf-7")
    fireEvent.click(run!)
    expect(opened).toEqual(["https://linear.app/t/TEN-12"])
    expect(tabIds(view)).toEqual(["d:workers/session:w1"])
  })

  test("a Pull requests row opens a desk tab; the section has no +", () => {
    leftAs({ active: "fixers", tree: { kind: "tile", tabs: ["fixers"], active: "fixers" } })
    const view = render(<TendApp client={createFakeTendClient(world())} />)

    expect(view.queryByRole("button", { name: "Add to Pull requests" })).toBeNull()
    expect(view.getByRole("button", { name: "Add to Workers" })).toBeDefined()
    fireEvent.click(rowOf(view, "#3075 workspace document registry"))
    expect(tabIds(view)).toEqual(["fixers", "d:fixers/3075"])
    expect(view.getByRole("tab", { name: /#3075/ })).toBeDefined()
  })

  const viewless = (dispatchAction: (stationId: string, action: string, input: object) => Promise<object>) => {
    const state = world()
    const station = boardStation("claude-board", "Claude board", [], {
      actions: [{ name: "new-conversation", title: "New conversation", primary: true, takesInput: false }],
    })
    return createFakeTendClient({ ...state, snapshot: { ...state.snapshot!, stations: [...state.snapshot!.stations, station] } }, { dispatchAction })
  }

  test("a view-less station's + runs its primary action, which takes no input, and opens its page", async () => {
    const dispatched: [string, string, object][] = []
    const client = viewless(async (stationId, action, input) => {
      dispatched.push([stationId, action, input])
      return {}
    })
    const view = render(<TendApp client={client} />)
    fireEvent.click(view.getByRole("button", { name: "Add to Claude board" }))
    await waitFor(() => expect(dispatched).toEqual([["claude-board", "new-conversation", {}]]))
    expect(tabIds(view)).toContain("claude-board")
  })

  test("a view-less station that declares an agent starts through the same provider picker every start has: its + opens the default interior's intake, and the pick rides the start (AG-03)", async () => {
    const dispatched: Array<{ action: string; input: object; start: { program: string } | undefined }> = []
    const state = world()
    const station = boardStation("claude-board", "Claude board", [], {
      agent: "claude-code",
      agentLabel: "Claude Code",
      actions: [{ name: "new-conversation", title: "New conversation", primary: true, takesInput: false }],
    })
    const client = createFakeTendClient({ ...state, snapshot: { ...state.snapshot!, stations: [...state.snapshot!.stations, station] } }, {
      dispatchAction: async (_stationId, action, input, start) => {
        dispatched.push({ action, input, start })
        return {}
      },
      stationPrograms: async () => ({
        currentProgram: "claude-code",
        programs: [
          { id: "pi", label: "Pi", state: "ready", available: true },
          { id: "claude-code", label: "Claude Code", state: "installed", available: true },
        ],
      }),
    })
    const view = render(<TendApp client={client} />)
    fireEvent.click(view.getByRole("button", { name: "Add to Claude board" }))
    const intake = await view.findByRole("dialog", { name: "New conversation" })
    expect(dispatched).toEqual([])
    fireEvent.click(within(intake).getByRole("button", { name: "Provider: Claude Code" }))
    fireEvent.click(await within(intake).findByRole("menuitemradio", { name: "Pi" }))
    fireEvent.click(within(intake).getByRole("button", { name: "New conversation" }))
    await waitFor(() => expect(dispatched).toEqual([{ action: "new-conversation", input: {}, start: { program: "pi" } }]))
    expect(tabIds(view)).toContain("claude-board")
  })

  test("a view-less station's + shows the action's refusal, never swallows it", async () => {
    const client = viewless(async () => {
      throw new Error("Claude Code is not installed on this machine.")
    })
    const view = render(<TendApp client={client} />)
    fireEvent.click(view.getByRole("button", { name: "Add to Claude board" }))
    expect(await view.findByText("Claude Code is not installed on this machine.")).toBeDefined()
  })

  test("a view-less station whose primary action needs input says nothing can ask for it, and runs nothing", async () => {
    const dispatched: string[] = []
    const state = world()
    const station = boardStation("claude-board", "Claude board", [], {
      actions: [{ name: "delegate", title: "Delegate…", primary: true, takesInput: true }],
    })
    const client = createFakeTendClient({ ...state, snapshot: { ...state.snapshot!, stations: [station] } }, {
      dispatchAction: async (_stationId, action) => {
        dispatched.push(action)
        return {}
      },
    })
    const view = render(<TendApp client={client} />)
    fireEvent.click(view.getByRole("button", { name: "Add to Claude board" }))
    expect(await view.findByText("\"Delegate…\" needs input, and Claude board has no view of its own to ask for it.")).toBeDefined()
    expect(dispatched).toEqual([])
  })

  test("a row carried to a pane's edge splits it; the wash names only the verb", async () => {
    leftAs({ active: "workers", tree: { kind: "tile", tabs: ["workers"], active: "workers" } })
    const view = render(<TendApp client={createFakeTendClient(world())} />)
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
      expect(tabIds(view)).toEqual(["workers", "d:workers/session:w2"])
      fireEvent.click(row)
      expect(tabIds(view)).toEqual(["workers", "d:workers/session:w2"])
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

    const empty = view.container.querySelector("[data-pane-body^='e:']") as HTMLElement
    fireEvent.click(within(empty).getByRole("button", { name: /Jump to…/ }))
    fireEvent.input(view.getByRole("combobox", { name: "Jump to" }), { target: { value: "assess" } })
    fireEvent.keyDown(view.getByRole("combobox", { name: "Jump to" }), { key: "Enter" })
    await waitFor(() => expect(tabIds(view)).toEqual(["workers", "d:workers/session:w2"]))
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
    await twoFrames()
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

    fireEvent.keyDown(window, { key: ",", metaKey: true })

    await twoFrames()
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

  test("a desk tab's right-click keeps the session's verbs and adds the close block; Close to the right hands focus to the clicked tab", async () => {
    leftAs({
      active: "p:settings",
      tree: { kind: "tile", tabs: ["workers", "d:workers/session:w1", "p:home", "p:settings"], active: "p:settings" },
    })
    const view = render(<TendApp client={createFakeTendClient(world())} />)
    const desk = view.getByRole("tab", { name: /Extract Sprint/ })
    expect(desk.getAttribute("aria-selected")).toBe("false")
    fireEvent.contextMenu(desk)
    expect(view.getByRole("menuitem", { name: /Archive/ })).toBeDefined()
    expect(view.getByRole("menuitem", { name: "Close all" }).getAttribute("title")).toBe("Every tab in this pane")
    fireEvent.keyDown(document.activeElement as HTMLElement, { key: "Escape" })

    await pickFromTabMenu(view, desk, "Close to the right")
    expect(tabIds(view)).toEqual(["workers", "d:workers/session:w1"])
    expect(view.getByRole("tab", { name: /Extract Sprint/ }).getAttribute("aria-selected")).toBe("true")
    expect(readBoardPreferences().workspace?.active).toBe("d:workers/session:w1")

    await pickFromTabMenu(view, view.getByRole("tab", { name: /Workers/ }), "Close others")
    expect(tabIds(view)).toEqual(["workers"])
    expect(view.getByRole("tab", { name: /Workers/ }).getAttribute("aria-selected")).toBe("true")

    fireEvent.contextMenu(view.getByRole("tab", { name: /Workers/ }))
    for (const verb of ["Close others", "Close to the right", "Close all"]) {
      expect((view.getByRole("menuitem", { name: verb }) as HTMLButtonElement).disabled).toBe(true)
    }
    expect((view.getByRole("menuitem", { name: /^Close tab/ }) as HTMLButtonElement).disabled).toBe(false)
  })

  test("Home and Settings tabs take the close block alone: Close tab closes the inactive one, Close all empties only its pane", async () => {
    leftAs({
      active: "p:home",
      tree: {
        kind: "split",
        direction: "row",
        children: [
          { node: { kind: "tile", tabs: ["p:home", "p:settings", "p:archive"], active: "p:home" }, ratio: 1 },
          { node: { kind: "tile", tabs: ["workers"], active: "workers" }, ratio: 1 },
        ],
      },
    })
    const view = render(<TendApp client={createFakeTendClient(world())} />)
    fireEvent.contextMenu(view.getByRole("tab", { name: /Settings/ }))
    expect(view.queryByRole("menuitem", { name: /Archive/ })).toBeNull()
    expect(view.getAllByRole("menuitem").map((item) => item.textContent)).toEqual(["Close tab⌘W", "Close others", "Close to the right", "Close all"])
    fireEvent.keyDown(document.activeElement as HTMLElement, { key: "Escape" })

    await pickFromTabMenu(view, view.getByRole("tab", { name: /Settings/ }), /^Close tab/)
    expect(tabIds(view)).toEqual(["p:home", "p:archive", "workers"])
    expect(view.getByRole("tab", { name: /Home/ }).getAttribute("aria-selected")).toBe("true")

    await pickFromTabMenu(view, view.getByRole("tab", { name: /Home/ }), "Close all")
    await waitFor(() => expect(panes(view)).toBe(1))
    expect(tabIds(view)).toEqual(["workers"])
    expect(readBoardPreferences().workspace?.active).toBe("workers")
  })

  test("open beside from a pane too narrow to split lands in the neighbour pane, not a toast", async () => {
    leftAs({
      active: "workers",
      tree: {
        kind: "split",
        direction: "row",
        children: [
          { node: { kind: "tile", tabs: ["workers"], active: "workers" }, ratio: 1 },
          { node: { kind: "tile", tabs: ["fixers"], active: "fixers" }, ratio: 1 },
        ],
      },
    })
    const view = render(<TendApp client={createFakeTendClient(world())} />)
    for (const pane of view.container.querySelectorAll<HTMLElement>("[data-pane-path]")) {
      pane.getBoundingClientRect = () => box(244, 0, 595, 900)
    }
    fireEvent.keyDown(window, { key: "k", metaKey: true })
    const field = view.getByRole("combobox", { name: "Jump to" })
    fireEvent.input(field, { target: { value: "assess" } })
    fireEvent.keyDown(field, { key: "Enter", metaKey: true })
    await waitFor(() => expect(tabIds(view)).toEqual(["workers", "fixers", "d:workers/session:w2"]))
    expect(panes(view)).toBe(2)
    expect(view.queryByText("Too narrow to open beside")).toBeNull()
    expect(readBoardPreferences().workspace?.active).toBe("d:workers/session:w2")
  })

  test("'beside' on the tab already in front is the split press: the pane splits, the tab stays (ledger 146)", async () => {
    leftAs({
      active: "d:workers/session:w2",
      tree: {
        kind: "split",
        direction: "row",
        children: [
          { node: { kind: "tile", tabs: ["p:settings"], active: "p:settings" }, ratio: 1 },
          { node: { kind: "tile", tabs: ["d:workers/session:w2"], active: "d:workers/session:w2" }, ratio: 1 },
        ],
      },
    })
    const view = render(<TendApp client={createFakeTendClient(world())} />)
    for (const pane of view.container.querySelectorAll<HTMLElement>("[data-pane-path]")) {
      pane.getBoundingClientRect = () => box(244, 0, 1196, 900)
    }
    fireEvent.keyDown(window, { key: "k", metaKey: true })
    const field = view.getByRole("combobox", { name: "Jump to" })
    fireEvent.input(field, { target: { value: "assess" } })
    fireEvent.keyDown(field, { key: "Enter", metaKey: true })
    await waitFor(() => expect(panes(view)).toBe(3))
    expect(tabIds(view)).toEqual(["p:settings", "d:workers/session:w2", expect.stringMatching(/^e:/)])
  })

  test("a linked session's header wears the chip 'board › box' that jumps back to the shape (page 4)", async () => {
    const state = world()
    const workers = state.snapshot!.stations[0]!
    const owner = { ...workers.sessions[0]!, conversation: { ...workers.sessions[0]!.conversation!, boards: { proof: { name: "diagram-proof", revision: 2, shapes: [{ id: "c1", kind: "rect" as const, x: 0, y: 0, w: 200, h: 96, text: "rank by project", link: { session: "w2" } }] } } } }
    const stations = [{ ...workers, sessions: [owner, ...workers.sessions.slice(1)] }, ...state.snapshot!.stations.slice(1)]
    const client = createFakeTendClient({ ...state, snapshot: { ...state.snapshot!, stations } })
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
    await waitFor(() => expect(tabIds(view)).toEqual(["s:w2", "d:workers/session:w1"]))
    expect(patches).toEqual([
      { session: "w2", board: expect.any(String), create: true, ops: [{ op: "clear" }, { op: "rename", name: "Board 1" }] },
      { session: "w1", board: "proof", ops: [{ op: "select", ids: ["c1"] }] },
    ])
  })

  test("Delegate… on a box opens the station's intake beside the sheet with the authored prefill: the box's words and { session, board, shape } exactly (WB-01)", async () => {
    const state = world()
    const workers = state.snapshot!.stations[0]!
    const owner = { ...workers.sessions[0]!, conversation: { ...workers.sessions[0]!.conversation!, boards: { proof: { name: "diagram-proof", revision: 2, selection: ["c1"], shapes: [{ id: "c1", kind: "rect" as const, x: 0, y: 0, w: 200, h: 96, text: "rank by project" }] } } } }
    const stations = [
      { ...workers, agent: "pi", agentLabel: "Pi", sessions: [owner, ...workers.sessions.slice(1)], view: { href: "/v1/views/workers/intakefp", fingerprint: "intakefp" } },
      ...state.snapshot!.stations.slice(1),
    ]
    const client = createFakeTendClient({ ...state, snapshot: { ...state.snapshot!, stations } }, {
      fetchViewBundle: async () => [
        `const runtime = globalThis[globalThis.Symbol.for("tend.view.react")]`,
        `const ui = globalThis[globalThis.Symbol.for("tend.view.tend/kit")]`,
        `export const present = () => ({ boardIntake: ({ session, board, shape }) => ({ prompt: shape.text, link: { session, board, shape: shape.id } }) })`,
        `export default () => {`,
        `  const [prefill, setPrefill] = runtime.useState(null)`,
        `  return runtime.createElement("div", { "data-workers-view": "", ...(prefill === null ? {} : { "data-intake-prefill": JSON.stringify(prefill) }) },`,
        `    runtime.createElement(ui.RegionIntake, { label: "New worker", submitLabel: "Delegate", onSubmit: () => Promise.resolve({}), onRequest: (given) => setPrefill(given ?? null) },`,
        `      runtime.createElement("p", null, "fields")))`,
        `}`,
      ].join("\n"),
    })
    leftAs({ active: "s:w1", tree: { kind: "tile", tabs: ["s:w1"], active: "s:w1" } })
    const view = render(<TendApp client={client} />)
    ;(view.container.querySelector("[data-pane-path]") as HTMLElement).getBoundingClientRect = () => box(244, 0, 1196, 900)
    await waitFor(() => expect(view.getByRole("button", { name: "Delegate…" })).toBeDefined())
    fireEvent.click(view.getByRole("button", { name: "Delegate…" }))
    await waitFor(() => expect(tabIds(view)).toEqual(["s:w1", "workers"]))
    await waitFor(() => expect(view.container.querySelector("[data-intake-prefill]")).not.toBeNull())
    expect(JSON.parse(view.container.querySelector("[data-intake-prefill]")!.getAttribute("data-intake-prefill")!)).toEqual({
      prompt: "rank by project",
      link: { session: "w1", board: "proof", shape: "c1" },
    })
    expect(view.getByRole("dialog", { name: "New worker" })).toBeDefined()
    const picker = view.getByRole("dialog", { name: "New worker" }).querySelector("[data-start-picker] button")
    expect(picker?.getAttribute("aria-label")).toBe("Provider: Pi")
    expect(picker?.querySelector("[data-program-mark]")?.getAttribute("data-program-mark")).toBe("pi")
    expect(view.container.querySelector("[data-link-chip]")).toBeNull()
  })

  test("a desk tab wears the PR's state dot", () => {
    leftAs({ active: "d:fixers/3075", tree: { kind: "tile", tabs: ["d:fixers/3075"], active: "d:fixers/3075" } })
    const view = render(<TendApp client={createFakeTendClient(world())} />)
    const tab = view.getByRole("tab", { name: /#3075/ })
    expect(tab.querySelector("[data-state]")?.getAttribute("data-state")).toBe("needs")
  })

  test("Home restores the layout saved by ⌘K 'Save layout as Home'; with none saved, one empty pane (ledger 25 c / 51 b)", async () => {
    const saved = { kind: "tile" as const, tabs: ["workers", "fixers"], active: "workers" }
    leftAs({ active: "workers", tree: saved })
    const view = render(<TendApp client={createFakeTendClient(world())} />)
    const homeLayout = () => {
      fireEvent.keyDown(window, { key: "k", metaKey: true })
      const box = view.getByRole("combobox", { name: "Jump to" })
      fireEvent.input(box, { target: { value: "home layout" } })
      fireEvent.keyDown(box, { key: "Enter" })
    }
    homeLayout()
    await waitFor(() => expect(view.getByRole("tab", { name: /New tab/ })).toBeDefined())
    expect(rowOf(view, "Extract Sprint")).toBeDefined()
    leftAs({ active: "workers", tree: saved })
    fireEvent.keyDown(window, { key: "k", metaKey: true })
    const field = view.getByRole("combobox", { name: "Jump to" })
    fireEvent.input(field, { target: { value: "save layout" } })
    fireEvent.keyDown(field, { key: "Enter" })
    await waitFor(() => expect(readBoardPreferences().workspace?.home).toEqual(saved))
    fireEvent.click(rowOf(view, "Extract Sprint"))
    await waitFor(() => expect(tabIds(view)).toContain("d:workers/session:w1"))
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
    expect(sidebar().getByRole("button", { name: "Home" })).toBeDefined()
    expect(sidebar().queryByRole("button", { name: "Jump to…" })).toBeNull()
    expect(sidebar().queryByText("Extract Sprint")).toBeNull()
    fireEvent.click(view.getByRole("button", { name: "Planner" }))
    expect(readBoardPreferences().workspace?.active).toBe("planner")

    fireEvent.click(view.getByRole("button", { name: "Expand" }))
    expect(readBoardPreferences().railFolded).toBeUndefined()
    expect(rowOf(view, "Extract Sprint")).toBeDefined()
  })

  test("a section folds, shows six rows then '+ N more', and its ⋯ opens the page", () => {
    const many = boardStation(
      "shells",
      "Shells",
      Array.from({ length: 8 }, (_, index) => session(`sh${index}`, `Shell ${index}`)),
    )
    const state = world()
    leftAs({ active: "workers", tree: { kind: "tile", tabs: ["workers"], active: "workers" } })
    const view = render(
      <TendApp client={createFakeTendClient({ ...state, snapshot: { ...state.snapshot!, stations: [...state.snapshot!.stations, many] } })} />,
    )

    expect(view.queryByText("Shell 7")).toBeNull()
    fireEvent.click(view.getByRole("button", { name: "+ 2 more" }))
    expect(view.getByText("Shell 7")).toBeDefined()
    fireEvent.click(view.getByRole("button", { name: "show less" }))
    expect(view.queryByText("Shell 7")).toBeNull()

    const fold = within(view.container.querySelector('[data-sidebar-section="shells"]') as HTMLElement).getByRole("button", { name: "Fold" })
    fireEvent.click(fold)
    expect(view.queryByText("Shell 0")).toBeNull()
    expect(readBoardPreferences().collapsedStationIds.has("shells")).toBe(true)

    const menu = view.getByRole("button", { name: "Shells menu" })
    fireEvent.click(menu)
    expect(view.getByRole("menu")).toBeDefined()
    fireEvent.pointerDown(menu)
    fireEvent.click(menu)
    expect(view.queryByRole("menu")).toBeNull()
    fireEvent.click(menu)
    fireEvent.click(view.getByRole("menuitem", { name: "Open page" }))
    expect(tabIds(view)).toEqual(["workers", "shells"])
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
        client={createFakeTendClient(world(), { sessions: archivingSessions(archived) })}
      />,
    )

    fireEvent.contextMenu(rowOf(view, "Old one"))
    expect(view.getByRole("menuitem", { name: "Revive" })).toBeDefined()
    fireEvent.click(view.getByRole("menuitem", { name: /Archive/ }))
    await waitFor(() => expect(archived).toEqual(["w3"]))
  })

  test("Rename from a session row edits its name without opening the chat", async () => {
    const renames: [string, string][] = []
    leftAs({ active: "workers", tree: { kind: "tile", tabs: ["workers"], active: "workers" } })
    const view = render(
      <TendApp
        client={createFakeTendClient(world(), {
          sessions: {
            ...archivingSessions([]),
            rename: async (id, identity) => { renames.push([id, identity.displayName]) },
          },
        })}
      />,
    )

    fireEvent.contextMenu(rowOf(view, "Extract Sprint"))
    const rename = view.getByRole("menuitem", { name: /^Rename/ })
    fireEvent.pointerDown(rename)
    fireEvent.click(rename)
    const field = view.getByRole("textbox", { name: "Session name" }) as HTMLInputElement
    expect(field.value).toBe("Extract Sprint")
    expect(tabIds(view)).toEqual(["workers"])
    fireEvent.change(field, { target: { value: "Extract renamed" } })
    fireEvent.click(view.getByRole("button", { name: "Save" }))
    await waitFor(() => expect(renames).toEqual([["w1", "Extract renamed"]]))
    expect(tabIds(view)).toEqual(["workers"])
    expect(view.queryByRole("dialog", { name: "Rename session" })).toBeNull()
  })

  test("a session pane's ⋯ → Move to… swaps the verbs for the other stations, and a press on one sends the move", async () => {
    const moved: [string, string][] = []
    leftAs({ active: "s:w1", tree: { kind: "tile", tabs: ["s:w1"], active: "s:w1" } })
    const view = render(
      <TendApp
        client={createFakeTendClient(world(), {
          sessions: {
            ...archivingSessions([]),
            move: async (id, stationId) => {
              moved.push([id, stationId])
            },
          },
        })}
      />,
    )
    const header = view.container.querySelector("[data-page-header]") as HTMLElement
    const more = within(header).getByRole("button", { name: "More" })
    fireEvent.pointerDown(more)
    fireEvent.click(more)
    const menu = view.getByRole("menu")
    const moveTo = within(menu).getByRole("menuitem", { name: "Move to…" })
    fireEvent.pointerDown(moveTo)
    fireEvent.click(moveTo)
    expect(within(view.getByRole("menu")).queryByRole("menuitem", { name: "Move to…" })).toBeNull()
    expect(within(view.getByRole("menu")).getAllByRole("menuitem").map((item) => item.textContent)).toEqual(["Pull requests", "Planner"])
    const planner = within(view.getByRole("menu")).getByRole("menuitem", { name: "Planner" })
    expect(document.activeElement).toBe(within(view.getByRole("menu")).getByRole("menuitem", { name: "Pull requests" }))
    fireEvent.pointerDown(planner)
    fireEvent.click(planner)
    await waitFor(() => expect(moved).toEqual([["w1", "planner"]]))
    expect(view.queryByRole("menu")).toBeNull()
  })

  test("⌘E and ⌫ archive the focused board row, not the focused pane's session; a blurred row is forgotten", async () => {
    const archived: string[] = []
    const refusing: TendSessionVerbsPort = {
      ...archivingSessions(archived),
      archive: async (id) => {
        archived.push(id)
        throw new Error("The clone holds unpushed work.")
      },
    }
    leftAs({
      active: "s:w2",
      tree: {
        kind: "split",
        direction: "row",
        children: [
          { node: { kind: "tile", tabs: ["workers"], active: "workers" }, ratio: 1 },
          { node: { kind: "tile", tabs: ["s:w2"], active: "s:w2" }, ratio: 1 },
        ],
      },
    })
    const view = render(
      <TendApp
        client={createFakeTendClient(world(), { sessions: refusing })}
      />,
    )
    fireEvent.keyDown(window, { key: "2", metaKey: true })
    expect(focusedPane(view)).toBe("1")
    const page = view.container.querySelector("[data-default-view]") as HTMLElement
    const row = () => within(page).getByText("Extract Sprint").closest("[role='button']") as HTMLElement

    fireEvent.keyDown(window, { key: "Backspace" })
    expect(archived).toEqual([])

    row().focus()
    expect(document.activeElement).toBe(row())
    fireEvent.keyDown(row(), { key: "e", metaKey: true })
    expect(within(page).queryByText("Extract Sprint")).toBeNull()
    await waitFor(() => expect(archived).toEqual(["w1"]))
    await waitFor(() => expect(within(page).queryByText("Extract Sprint")).not.toBeNull())
    row().focus()
    fireEvent.keyDown(row(), { key: "Backspace" })
    await waitFor(() => expect(archived).toEqual(["w1", "w1"]))
    await waitFor(() => expect(within(page).queryByText("Extract Sprint")).not.toBeNull())

    row().blur()
    fireEvent.keyDown(window, { key: "Backspace" })
    expect(archived).toEqual(["w1", "w1"])
    fireEvent.keyDown(window, { key: "e", metaKey: true })
    await waitFor(() => expect(archived).toEqual(["w1", "w1", "w2"]))
  })

  test("⌘K's Archive verb archives the focused board row; with no row, the focused pane's session; Close tab is the tab menu's", async () => {
    const archived: string[] = []
    leftAs({
      active: "s:w2",
      tree: {
        kind: "split",
        direction: "row",
        children: [
          { node: { kind: "tile", tabs: ["workers"], active: "workers" }, ratio: 1 },
          { node: { kind: "tile", tabs: ["s:w2", "planner"], active: "s:w2" }, ratio: 1 },
        ],
      },
    })
    const view = render(
      <TendApp
        client={createFakeTendClient(world(), { sessions: archivingSessions(archived) })}
      />,
    )
    fireEvent.keyDown(window, { key: "2", metaKey: true })
    expect(focusedPane(view)).toBe("1")
    const page = view.container.querySelector("[data-default-view]") as HTMLElement
    const row = within(page).getByText("Extract Sprint").closest("[role='button']") as HTMLElement
    row.focus()
    fireEvent.keyDown(row, { key: "k", metaKey: true })
    const field = view.getByRole("combobox", { name: "Jump to" })
    fireEvent.input(field, { target: { value: "arch" } })
    const options = view.getAllByRole("option").map((option) => option.textContent)
    expect(options[0]).toContain("Archive")
    expect(options[0]).toContain("Extract Sprint")
    fireEvent.click(view.getByRole("option", { name: /^Archive/ }))
    await waitFor(() => expect(archived).toEqual(["w1"]))
    expect(view.queryByRole("dialog", { name: "Jump to" })).toBeNull()

    ;(document.activeElement as HTMLElement | null)?.blur()
    fireEvent.keyDown(window, { key: "k", metaKey: true })
    fireEvent.input(view.getByRole("combobox", { name: "Jump to" }), { target: { value: "arch" } })
    expect(view.getAllByRole("option")[0]?.textContent).toContain("Assess Deadline")
    fireEvent.click(view.getByRole("option", { name: /^Archive/ }))
    await waitFor(() => expect(archived).toEqual(["w1", "w2"]))

    await waitFor(() => expect(tabIds(view)).toEqual(["workers", "planner"]))
    fireEvent.keyDown(window, { key: "k", metaKey: true })
    fireEvent.input(view.getByRole("combobox", { name: "Jump to" }), { target: { value: "close tab" } })
    fireEvent.click(view.getByRole("option", { name: /^Close tab/ }))
    await waitFor(() => expect(tabIds(view)).toEqual(["workers"]))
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
    expect(view.getByRole("alert").textContent).toContain("daemon lost")
    expect(view.getByRole("alert").getAttribute("title")).toBe("Tend lost its local service connection.")
    expect(rowOf(view, "Extract Sprint")).toBeDefined()
    fireEvent.click(view.getByRole("button", { name: "Retry" }))
    await waitFor(() => expect(retries).toBe(1))
  })

  test("a daemon the shell restarted says so while the board reconnects, with no Retry to press", () => {
    leftAs({ active: "workers", tree: { kind: "tile", tabs: ["workers"], active: "workers" } })
    const state = world()
    const view = render(
      <TendApp
        client={createFakeTendClient({
          status: "connecting",
          recovery: "daemon-restarted",
          settings: state.settings,
          snapshot: state.snapshot,
        })}
      />,
    )
    const banner = view.getAllByRole("status").find((element) => element.textContent?.includes("daemon restarted"))
    expect(banner).toBeDefined()
    expect(banner!.getAttribute("title")).toContain("started again")
    expect(view.queryByRole("alert")).toBeNull()
    expect(view.queryByRole("button", { name: "Retry" })).toBeNull()
    expect(rowOf(view, "Extract Sprint")).toBeDefined()
  })

  for (const width of [1440, 390]) {
    test(`native Inbox is absent at ${width}px and nothing is dispatched for it`, async () => {
      setScreenWidth(width)
      const { client, dispatched } = dispatchSpy()
      const before = client.getState().snapshot
      const view = render(<TendApp client={client} />)
      expect(view.queryByRole("button", { name: /^Inbox/ })).toBeNull()
      if (width === 1440) {
        fireEvent.click(view.getByRole("button", { name: "Collapse" }))
        expect(view.queryByRole("button", { name: /^Inbox/ })).toBeNull()
      }
      await act(async () => {})
      expect(dispatched).toEqual([])
      expect(client.getState().snapshot).toEqual(before)
    })
  }

  test("a saved Inbox pane disappears while the session pane and its history survive", async () => {
    leftAs({ active: "p:inbox", tree: {
      kind: "split", direction: "row", children: [
        { node: { kind: "tile", tabs: ["p:inbox"], active: "p:inbox" }, ratio: 1 },
        { node: { kind: "tile", tabs: ["workers", "d:workers/session:w1"], active: "d:workers/session:w1",
          history: { entries: ["workers", "p:inbox", "d:workers/session:w1"], at: 2 } }, ratio: 2 },
      ],
    } })
    const { client, dispatched } = dispatchSpy()
    const before = client.getState().snapshot
    const view = render(<TendApp client={client} />)
    expect(tabIds(view)).toEqual(["workers", "d:workers/session:w1"])
    expect(panes(view)).toBe(1)
    fireEvent.keyDown(window, { key: "[", metaKey: true })
    await waitFor(() => expect(readBoardPreferences().workspace?.active).toBe("workers"))
    expect(view.queryByRole("tab", { name: /Inbox/ })).toBeNull()
    expect(dispatched).toEqual([])
    expect(client.getState().snapshot).toEqual(before)
  })

  test("a workspace containing only Inbox returns to the resting stage", () => {
    leftAs({ active: "p:inbox", tree: { kind: "tile", tabs: ["p:inbox"], active: "p:inbox" } })
    const view = render(<TendApp client={createFakeTendClient(world())} />)
    expect(tabIds(view)).toEqual([])
    expect(view.container.querySelector("[data-resting-stage]")).not.toBeNull()
    expect(rowOf(view, "Extract Sprint")).toBeDefined()
  })

  test("the session header's 'N inside' counts the live children, the same ones the sidebar hangs under the row", () => {
    const parent = session("p", "Extract Sprint")
    const rank = { ...session("c1", "rank worker"), parentId: "p" }
    const deadline = { ...session("c2", "deadline worker"), parentId: "p" }
    const spike = { ...session("c3", "spike worker", false), parentId: "p" }
    const state = world()
    const workers = boardStation("workers", "Workers", [parent, rank, deadline, spike])
    const client = createFakeTendClient({ ...state, snapshot: { ...state.snapshot!, stations: [workers] } })
    leftAs({ active: "workers", tree: { kind: "tile", tabs: ["workers"], active: "workers" } })
    const view = render(<TendApp client={client} />)

    fireEvent.click(rowOf(view, "Extract Sprint"))
    expect(view.getAllByText("2 inside").length).toBe(2)
    expect(view.queryByText("3 inside")).toBeNull()
    const sidebar = within(view.getByRole("complementary", { name: "Sidebar" }))
    expect(sidebar.getByRole("button", { name: /^rank worker/ })).toBeDefined()
    expect(sidebar.queryByRole("button", { name: /^spike worker/ })).toBeNull()
  })

  test("'N inside' counts a live child whose seat is not open yet", () => {
    const parent = session("p", "Extract Sprint")
    const rank = { ...session("c1", "rank worker"), parentId: "p" }
    const draw = {
      workers: [
        { slot: "s-p", sessionId: "p", supervisor: null, goal: "Extract Sprint", state: "running" },
        { slot: "s-rank", sessionId: "c1", supervisor: "p", goal: "rank", state: "running" },
        { slot: "s-deadline", sessionId: null, supervisor: "p", goal: "deadline", state: "pending" },
      ],
    }
    const state = world()
    const workers = boardStation("workers", "Workers", [parent, rank], { draw })
    const client = createFakeTendClient({ ...state, snapshot: { ...state.snapshot!, stations: [workers] } })
    leftAs({ active: "workers", tree: { kind: "tile", tabs: ["workers"], active: "workers" } })
    const view = render(<TendApp client={client} />)

    fireEvent.click(rowOf(view, "Extract Sprint"))
    const chip = view.getAllByText(/^\d+ inside$/).find((node) => node.tagName === "SPAN")
    expect(chip?.textContent).toBe("2 inside")
  })

  test("a sidebar row's age moves on an idle board, off the shell's one minute clock", async () => {
    const start = Date.parse("2026-09-09T12:00:00Z")
    const timers = manualTimers({ startsAt: 0 })
    let stamp = start
    const clock = makeMinuteClock({ timers: timers.timers, read: () => stamp, period: MINUTE_MS })
    const state = world()
    const workers = boardStation("workers", "Workers", [
      { ...session("w1", "Extract Sprint"), createdAt: new Date(start - 2 * MINUTE_MS).toISOString() },
    ])
    const client = createFakeTendClient({ ...state, snapshot: { ...state.snapshot!, stations: [workers] } })
    const view = render(
      <ClockContext.Provider value={clock}>
        <TendApp client={client} />
      </ClockContext.Provider>,
    )
    const sidebar = within(view.getByRole("complementary", { name: "Sidebar" }))
    expect(sidebar.getByText("2m")).toBeDefined()

    stamp += MINUTE_MS
    await act(async () => {
      await timers.next()
    })
    expect(sidebar.getByText("3m")).toBeDefined()
  })

  const dispatchSpy = () => {
    const dispatched: [string, string, object][] = []
    const client = createFakeTendClient(world(), {
      dispatchAction: async (stationId, action, input) => {
        dispatched.push([stationId, action, input])
        return {}
      },
    })
    return { client, dispatched }
  }

})

describe("the resting stage", () => {
  const withStations = (stations: readonly TendBoardStation[], pins: readonly TendBoardMachinePin[] = []): TendClientState => {
    const state = world()
    return { ...state, snapshot: { ...state.snapshot!, stations, machinePins: pins } }
  }
  const stage = (view: RenderResult) => view.container.querySelector<HTMLElement>("[data-resting-stage]")
  const hint = (view: RenderResult) => view.container.querySelector("[data-resting-hint]")?.textContent ?? ""

  test("many stations: Home layout beside Open a station ⌄, whose menu opens an existing page; no link stands on the stage", () => {
    const view = render(<TendApp client={createFakeTendClient(world())} />)
    expect(stage(view)?.dataset.restingStage).toBe("stations")
    expect(stage(view)?.querySelector("a")).toBeNull()
    expect(view.queryByRole("button", { name: /Add a station/ })).toBeNull()
    expect(hint(view)).toContain("No Home saved yet")

    fireEvent.click(view.getByRole("button", { name: "Open a station" }))
    const planner = view.getByRole("menuitem", { name: /Planner/ })
    expect(planner.textContent).toContain("0")
    fireEvent.click(planner)
    expect(tabIds(view)).toEqual(["planner"])
    expect(view.queryByRole("menu")).toBeNull()
  })

  test("the Open a station trigger is a menu button: a press (pointer down, then click) toggles once each way", () => {
    const view = render(<TendApp client={createFakeTendClient(world())} />)
    const trigger = view.getByRole("button", { name: "Open a station" })
    expect(trigger.getAttribute("aria-haspopup")).toBe("menu")
    expect(trigger.getAttribute("aria-expanded")).toBe("false")
    fireEvent.pointerDown(trigger)
    fireEvent.click(trigger)
    expect(view.getByRole("menu")).toBeDefined()
    expect(trigger.getAttribute("aria-expanded")).toBe("true")
    fireEvent.pointerDown(trigger)
    fireEvent.click(trigger)
    expect(view.queryByRole("menu") === null).toBe(true)
    expect(trigger.getAttribute("aria-expanded")).toBe("false")
    expect(tabIds(view)).toEqual([])
  })

  test("the keyboard: ↓ opens onto the first item, ↓ ↑ walk the items, Esc closes and hands focus back, ↵ on an item opens its page", async () => {
    const view = render(<TendApp client={createFakeTendClient(world())} />)
    const trigger = view.getByRole("button", { name: "Open a station" })
    trigger.focus()
    fireEvent.keyDown(trigger, { key: "ArrowDown" })
    const items = view.getAllByRole("menuitem")
    await waitFor(() => expect(document.activeElement).toBe(items[0]))
    fireEvent.keyDown(items[0]!, { key: "ArrowDown" })
    expect(document.activeElement).toBe(items[1])
    fireEvent.keyDown(items[1]!, { key: "ArrowUp" })
    expect(document.activeElement).toBe(items[0])
    fireEvent.keyDown(items[0]!, { key: "End" })
    expect(document.activeElement).toBe(items[items.length - 1])

    fireEvent.keyDown(document.activeElement!, { key: "Escape" })
    await waitFor(() => expect(view.queryByRole("menu")).toBeNull())
    expect(document.activeElement).toBe(trigger)
    expect(tabIds(view)).toEqual([])

    fireEvent.keyDown(trigger, { key: "ArrowDown" })
    await waitFor(() => expect(document.activeElement?.getAttribute("role")).toBe("menuitem"))
    fireEvent.keyDown(document.activeElement!, { key: "ArrowDown" })
    fireEvent.click(document.activeElement!)
    expect(tabIds(view)).toEqual(["fixers"])
    expect(view.queryByRole("menu")).toBeNull()
  })

  test("one station: Open <title> opens it straight away, no menu", () => {
    const view = render(<TendApp client={createFakeTendClient(withStations([boardStation("workers", "Workers", [session("w1", "Extract Sprint")])]))} />)
    expect(view.queryByRole("button", { name: "Open a station" })).toBeNull()
    fireEvent.click(view.getByRole("button", { name: "Open Workers" }))
    expect(tabIds(view)).toEqual(["workers"])
    expect(view.queryByRole("menu")).toBeNull()
  })

  test("Home layout restores the saved panes; the one mono line is the ⌘K hint", () => {
    const saved = { kind: "tile" as const, tabs: ["workers", "fixers"], active: "workers" }
    leftAs({ active: null, home: saved })
    const view = render(<TendApp client={createFakeTendClient(world())} />)
    expect(hint(view)).toBe("⌘K jumps anywhere")
    fireEvent.click(view.getByRole("button", { name: "Home layout" }))
    expect(readBoardPreferences().workspace?.tree).toEqual(saved)
    expect(tabIds(view)).toEqual(["workers", "fixers"])
  })

  test("Home layout with nothing saved is one empty pane (ledger 25 c / 51 b), said on the stage first", () => {
    const view = render(<TendApp client={createFakeTendClient(world())} />)
    expect(hint(view)).toBe("No Home saved yet · ⌘K › Save layout as Home")
    fireEvent.click(view.getByRole("button", { name: "Home layout" }))
    expect(view.getByRole("tab", { name: /New tab/ })).toBeDefined()
  })

  test("zero stations: 'No stations yet' and New station… lands on Settings › Stations, where the shipped builder is offered as a copy and the docs stand (CB-01)", async () => {
    const view = render(<TendApp client={createFakeTendClient(withStations([]), {
      listStations: async () => ({ directory: "/Users/sample/.config/tend/stations", stations: [] }),
    })} />)
    expect(stage(view)?.dataset.restingStage).toBe("empty")
    expect(view.getByText("No stations yet")).toBeDefined()
    expect(view.queryByRole("button", { name: /Home layout|Open|Add a station/ })).toBeNull()

    fireEvent.click(view.getByRole("button", { name: "New station…" }))
    expect(tabIds(view)).toEqual(["p:settings"])
    expect(view.container.querySelector("[data-settings-section='stations']")).not.toBeNull()
    const offer = view.container.querySelector("[data-new-station]") as HTMLElement
    expect(offer.dataset.newStation).toBe("absent")
    expect((within(offer).getByRole("button", { name: "New station…" }) as HTMLButtonElement).disabled).toBe(true)
    expect(within(offer).getByRole("combobox", { name: "Shipped template" })).toBeDefined()
    await waitFor(() => expect(offer.textContent).toContain("/Users/sample/.config/tend/stations/station-builder"))
    expect(within(offer).getByRole("link", { name: "docs" }).getAttribute("href")).toBe(DOCS_HREF)
    expect(within(view.container.querySelector("[data-discovered-stations]") as HTMLElement).getByText("No stations yet")).toBeDefined()
  })

  test("a failing station's page wears the press another station lends it; the press runs that station's action with the failing station and its machine, and opens the session it answers", async () => {
    const failed = boardStation("fixers", "Pull requests", [], { frame: { kind: "loop-failing", detail: "Its loop threw." } })
    const upkeep = boardStation("upkeep", "Upkeep", [], { icon: "wrench", actions: [{ name: "fix", title: "Fix in Upkeep", takesInput: true, offers: "station-failure" }] })
    const dispatched: [string, string, object][] = []
    const state = withStations([failed, upkeep], [{ stationId: "fixers", machineId: "brian@dev-brian", isThisMachine: false, pinned: "brian@dev-brian", declared: "brian@dev-brian" }])
    const client = createFakeTendClient(state, {
      dispatchAction: async (stationId, action, input) => {
        dispatched.push([stationId, action, input])
        return { fix: "F-1", session: "w-fix-prs", open: { session: "w-fix-prs" } }
      },
    })
    const view = render(<TendApp client={client} />)
    fireEvent.click(view.getByRole("button", { name: "Open a station" }))
    fireEvent.click(view.getByRole("menuitem", { name: /Pull requests/ }))
    fireEvent.click(await view.findByRole("button", { name: "Fix in Upkeep" }))
    await waitFor(() => expect(dispatched).toEqual([["upkeep", "fix", { stationId: "fixers", machine: "brian@dev-brian" }]]))
    act(() => client.publish({
      ...client.getState(),
      snapshot: { ...state.snapshot!, revision: 2, stations: [failed, { ...upkeep, sessions: [session("w-fix-prs", "F-1 · fix · Pull requests")] }] },
    }))
    await waitFor(() => expect(tabIds(view)).toContain("d:upkeep/session:w-fix-prs"))
  })

  test("a stations.list refusal leaves ownership unclassified until Retry succeeds (ST-27)", async () => {
    const workers = boardStation("workers", "Workers", [])
    let available = false
    const client = createFakeTendClient(withStations([workers]), {
      listStations: () => available
        ? Promise.resolve({ directory: "/Users/sample/.config/tend/stations", stations: [{ name: "workers", origin: "native" as const, stationId: "workers", title: "Workers" }] })
        : Promise.reject(new Error("The daemon answered stations.list with an unknown shape.")),
    })
    const view = render(<TendApp client={client} />)
    fireEvent.keyDown(window, { key: "k", metaKey: true })
    const field = view.getByRole("combobox", { name: "Jump to" })
    fireEvent.input(field, { target: { value: "add a station" } })
    fireEvent.keyDown(field, { key: "Enter" })
    await waitFor(() => expect(view.container.querySelector("[data-settings-section='stations']")).not.toBeNull())
    const shipped = await waitFor(() => {
      const section = view.container.querySelector("[data-shipped-stations]") as HTMLElement
      expect(section.textContent).toContain("Tend could not list the stations: The daemon answered stations.list with an unknown shape.")
      return section
    })
    expect(within(shipped).queryByText("Shipped")).toBeNull()
    expect(view.container.querySelector("[data-discovered-stations]")).toBeNull()
    available = true
    fireEvent.click(within(shipped).getByRole("button", { name: "Retry" }))
    await waitFor(() => expect(shipped.textContent).toContain("Workers"))
    expect(shipped.textContent).toContain("Shipped")
    expect(view.container.querySelector("[data-discovered-stations] [data-station-row='workers']")).toBeNull()
  })

  test("with the shipped builder discovered, ⌘K's Add a station… opens the builder's page itself (CB-01)", async () => {
    const builder = boardStation("station-builder", "Station builder", [], {
      actions: [{ name: "start", title: "Start builder…", primary: true, takesInput: true }],
    })
    const view = render(<TendApp client={createFakeTendClient(withStations([builder]))} />)
    fireEvent.keyDown(window, { key: "k", metaKey: true })
    const field = view.getByRole("combobox", { name: "Jump to" })
    fireEvent.input(field, { target: { value: "add a station" } })
    expect(view.getByRole("option", { name: /Add a station…/ }).textContent).toContain("the Station builder")
    fireEvent.keyDown(field, { key: "Enter" })
    await waitFor(() => expect(tabIds(view)).toEqual(["station-builder"]))
    expect(view.container.querySelector("[data-settings-section]")).toBeNull()
  })

  test("⌘K's Add a station… lands on Settings › Stations as well, and the Home page's Stations rows open existing pages", async () => {
    leftAs({ active: "workers", tree: { kind: "tile", tabs: ["workers"], active: "workers" } })
    const view = render(<TendApp client={createFakeTendClient(world())} />)
    fireEvent.keyDown(window, { key: "k", metaKey: true })
    const field = view.getByRole("combobox", { name: "Jump to" })
    fireEvent.input(field, { target: { value: "add a station" } })
    fireEvent.keyDown(field, { key: "Enter" })
    await waitFor(() => expect(tabIds(view)).toEqual(["workers", "p:settings"]))
    expect(view.container.querySelector("[data-settings-section='stations']")).not.toBeNull()

    fireEvent.click(within(view.getByRole("complementary", { name: "Sidebar" })).getByRole("button", { name: "Home" }))
    const planner = view.getByRole("option", { name: /^Planner/ })
    expect(planner.textContent).toContain("0 sessions")
    fireEvent.click(planner)
    await waitFor(() => expect(readBoardPreferences().workspace?.active).toBe("planner"))
  })
})

describe("the rail's cue for a failed view", () => {
  test("a crashed view turns the section's dot red with the reason; Retry that draws clears it", async () => {
    const crashing = globalThis as { __tendShellViewCrashes?: boolean }
    crashing.__tendShellViewCrashes = true
    leftAs({ active: "workers", tree: { kind: "tile", tabs: ["workers"], active: "workers" } })
    const state = world()
    const workers = { ...state.snapshot!.stations[0]!, view: { href: "/v1/views/workers/fp1", fingerprint: "fp1" } }
    const client = createFakeTendClient(
      { ...state, snapshot: { ...state.snapshot!, stations: [workers, ...state.snapshot!.stations.slice(1)] } },
      {
        fetchViewBundle: async () =>
          [
            `const runtime = globalThis[globalThis.Symbol.for("tend.view.react")]`,
            `export default () => {`,
            `  if (globalThis.__tendShellViewCrashes) throw new Error("stacks is not iterable")`,
            `  return runtime.createElement("p", null, "Workers drawn")`,
            `}`,
          ].join("\n"),
      },
    )
    const view = render(<TendApp client={client} />)

    const cueOf = () => view.container.querySelector("[data-sidebar-section='workers'] [data-section-cue]") as HTMLElement | null
    await waitFor(() => expect(cueOf()).not.toBeNull())
    expect(cueOf()!.getAttribute("data-section-cue")).toBe("broken")
    expect(cueOf()!.title).toBe("stacks is not iterable")
    expect(cueOf()!.textContent).toBe("view crashed")
    expect(within(view.getByRole("complementary", { name: "Sidebar" })).queryByRole("alert")).toBeNull()
    expect(view.container.querySelector("[data-view-failure='crash']")).not.toBeNull()

    crashing.__tendShellViewCrashes = false
    fireEvent.click(view.getByRole("button", { name: "Retry" }))
    await waitFor(() => expect(view.getByText("Workers drawn")).toBeDefined())
    expect(cueOf()).toBeNull()
    expect(view.container.querySelector("[data-view-failure]")).toBeNull()
  })
})

describe("recovering a failed view through the shell", () => {
  const viewSource = (text: string) =>
    [
      `const runtime = globalThis[globalThis.Symbol.for("tend.view.react")]`,
      `export default () => runtime.createElement("p", null, ${JSON.stringify(text)})`,
    ].join("\n")
  const headerSlot = (view: RenderResult) => view.container.querySelector("[data-page-header] [data-view-failure]") as HTMLElement | null
  const cueOf = (view: RenderResult) => view.container.querySelector("[data-sidebar-section='workers'] [data-section-cue]") as HTMLElement | null

  test("an authored reload that fixes the view clears the slot and the cue; the view returns and the focus goes to its heading", async () => {
    leftAs({ active: "workers", tree: { kind: "tile", tabs: ["workers"], active: "workers" } })
    const state = world()
    const [workers, ...others] = state.snapshot!.stations
    const broken: TendBoardStation = { ...workers!, view: { href: "/v1/views/workers/not-a-component", fingerprint: "not-a-component" } }
    const fixed: TendBoardStation = { ...broken, view: { href: "/v1/views/workers/fixed", fingerprint: "fixed" } }
    const reloads: string[] = []
    const client = createFakeTendClient(
      { ...state, snapshot: { ...state.snapshot!, stations: [broken, ...others] } },
      {
        fetchViewBundle: async (href) => (href.endsWith("/not-a-component") ? "export default 42" : viewSource("Workers drawn again")),
        reloadStation: async (stationId) => {
          reloads.push(stationId)
          client.publish({ ...state, snapshot: boardSnapshot({ revision: 2, stations: [fixed, ...others], machinePins: state.snapshot!.machinePins }) })
          return { fingerprint: "fixed", revision: 2 }
        },
      },
    )
    const view = render(<TendApp client={client} />)

    await waitFor(() => expect(headerSlot(view)?.getAttribute("data-view-failure")).toBe("module"))
    await waitFor(() => expect(cueOf(view)?.textContent).toBe("view invalid"))
    const reload = within(headerSlot(view)!).getByRole("button", { name: "Reload" })
    reload.focus()
    fireEvent.click(reload)

    await waitFor(() => expect(view.getByText("Workers drawn again")).toBeDefined())
    expect(reloads).toEqual(["workers"])
    expect(headerSlot(view)).toBeNull()
    expect(view.container.querySelector("[data-view-failure]")).toBeNull()
    expect(cueOf(view)).toBeNull()
    const heading = view.container.querySelector("[data-station-id='workers'] h2") as HTMLElement
    expect(heading.textContent).toBe("Workers")
    expect(document.activeElement).toBe(heading)
  })

  test("daemon loss while a view failure stands is said once, at the shell; the station's slot is unchanged", async () => {
    leftAs({ active: "workers", tree: { kind: "tile", tabs: ["workers"], active: "workers" } })
    const state = world()
    const [workers, ...others] = state.snapshot!.stations
    const crashing: TendBoardStation = { ...workers!, view: { href: "/v1/views/workers/crash-then-lost", fingerprint: "crash-then-lost" } }
    const snapshot = { ...state.snapshot!, stations: [crashing, ...others] }
    const client = createFakeTendClient(
      { ...state, snapshot },
      { fetchViewBundle: async () => `export default () => { throw new Error("stacks is not iterable") }` },
    )
    const view = render(<TendApp client={client} />)
    await waitFor(() => expect(headerSlot(view)?.getAttribute("data-view-failure")).toBe("crash"))
    const slot = headerSlot(view)!
    expect(view.getAllByRole("alert")).toHaveLength(1)

    act(() =>
      client.publish({
        status: "unavailable",
        issue: { code: "daemon-unavailable", message: "Tend lost its local service connection. Retry to reconnect." },
        settings: state.settings!,
        snapshot,
      }),
    )

    const alerts = view.getAllByRole("alert")
    const banners = alerts.filter((alert) => alert.textContent?.includes("daemon lost"))
    expect(banners).toHaveLength(1)
    expect(banners[0]!.title).toBe("Tend lost its local service connection. Retry to reconnect.")
    expect(headerSlot(view)).toBe(slot)
    expect(slot.textContent).toContain("view crashed")
    expect(slot.textContent).not.toContain("daemon")
    expect(alerts).toHaveLength(2)
    expect(cueOf(view)?.textContent).toBe("view crashed")
    expect(view.container.querySelectorAll("[data-header-state]")).toHaveLength(1)
  })
})

describe("a station's presentation speaks through the shell's own furniture", () => {
  test("its icon stands on the page tab, and a ⋯ entry that opens reaches the view as a standing request it consumes", async () => {
    leftAs({ active: "workers", tree: { kind: "tile", tabs: ["workers"], active: "workers" } })
    const state = world()
    const workers = { ...state.snapshot!.stations[0]!, view: { href: "/v1/views/workers/opensfp", fingerprint: "opensfp" } }
    const client = createFakeTendClient(
      { ...state, snapshot: { ...state.snapshot!, stations: [workers, ...state.snapshot!.stations.slice(1)] } },
      {
        fetchViewBundle: async () =>
          [
            `const runtime = globalThis[globalThis.Symbol.for("tend.view.react")]`,
            `export const present = () => ({ icon: "sun", menu: [{ id: "sheet", label: "Open the sheet", opens: "sheet" }] })`,
            `export default ({ stage }) => {`,
            `  const [opened, setOpened] = runtime.useState([])`,
            `  const request = stage?.openRequest`,
            `  runtime.useEffect(() => {`,
            `    if (request === undefined) return`,
            `    setOpened((held) => [...held, request.key])`,
            `    stage.consumeOpenRequest(request.id)`,
            `  }, [request?.id])`,
            `  return runtime.createElement("p", { "data-opened": opened.join(",") }, "Workers drawn")`,
            `}`,
          ].join("\n"),
      },
    )
    const view = render(<TendApp client={client} />)
    await waitFor(() => expect(view.getByText("Workers drawn")).toBeDefined())
    await waitFor(() => expect(view.getByRole("tab", { name: /Workers/ }).querySelector("svg.lucide-sun")).not.toBeNull())
    fireEvent.click(view.getByRole("button", { name: "Context menu" }))
    fireEvent.click(view.getByRole("menuitem", { name: "Open the sheet" }))
    await waitFor(() => expect(view.container.querySelector("[data-opened]")?.getAttribute("data-opened")).toBe("sheet"))
    fireEvent.click(view.getByRole("button", { name: "Context menu" }))
    fireEvent.click(view.getByRole("menuitem", { name: "Open the sheet" }))
    await waitFor(() => expect(view.container.querySelector("[data-opened]")?.getAttribute("data-opened")).toBe("sheet,sheet"))
  })
})

describe("a view opens a session with words waiting in its composer", () => {
  const composingChat = (drafts: [string, string][], prompts: string[]): TendChatPort => {
    const held = new Map<string, string>()
    return {
      subscribe: (sessionId, handlers) => {
        queueMicrotask(() => {
          handlers.onLine({ kind: "hello", epoch: 1 })
          handlers.onLine({ kind: "snapshot", state: { epoch: 1, revision: 1, status: "idle", draft: held.get(sessionId) ?? "", items: [] } })
        })
        return () => {}
      },
      transcript: async () => ({}),
      draft: async (sessionId, text) => {
        drafts.push([sessionId, text])
        held.set(sessionId, text)
      },
      prompt: async (_sessionId, input) => {
        prompts.push(input.message)
        return { turn: "started" }
      },
      fork: async () => { throw new Error("Fork is unavailable in this fixture.") },
      abort: async () => {},
      withdraw: async () => ({ withdrawn: [] }), recall: async () => ({ stopping: false, withdrawn: [] }), steer: async () => {},
      respond: async () => {},
      configure: async () => {},
      programs: async () => ({ currentProgram: "pi", programs: [] }),
    }
  }

  test.each([
    { how: "replace", snapshotFirst: true }, { how: "replace", snapshotFirst: false },
    { how: "tab", snapshotFirst: true }, { how: "tab", snapshotFirst: false },
    { how: "beside", snapshotFirst: true }, { how: "beside", snapshotFirst: false },
  ] as const)("an original station stage opens a spawned session once with %o", async ({ how, snapshotFirst }) => {
    leftAs({ active: "workers", tree: { kind: "tile", tabs: ["workers"], active: "workers" } })
    const state = world()
    const workers = { ...state.snapshot!.stations[0]!, view: { href: `/v1/views/workers/async-${how}-${snapshotFirst}`, fingerprint: `async-${how}-${snapshotFirst}` } }
    const drafts: [string, string][] = []
    const prompts: string[] = []
    const result = Promise.withResolvers<object>()
    const client = createFakeTendClient({ ...state, snapshot: { ...state.snapshot!, stations: [workers, ...state.snapshot!.stations.slice(1)] } }, {
      chat: composingChat(drafts, prompts),
      dispatchAction: () => result.promise,
      fetchViewBundle: async () => [
        `const runtime = globalThis[globalThis.Symbol.for("tend.view.react")]`,
        `export default ({ stage, dispatch }) => runtime.createElement("button", {`,
        `  onClick: async () => { const reply = await dispatch("spawn", {}); stage.openSession(reply.sessionId, ${JSON.stringify(how)}, { compose: "Review these words" }); },`,
        `}, "Start and open")`,
      ].join("\n"),
    })
    const view = render(<TendApp client={client} />)
    fireEvent.click(await view.findByRole("button", { name: "Start and open" }))
    const publish = (revision: number) => act(async () => { client.publish({ ...client.getState(), snapshot: {
      ...state.snapshot!, revision, stations: [workers, boardStation("fixers", "Pull requests", [session("spawned", "New review")]), ...state.snapshot!.stations.slice(2)],
    } }); })
    if (snapshotFirst) await publish(2)
    await act(async () => result.resolve({ sessionId: "spawned" }))
    if (!snapshotFirst) {
      expect(tabIds(view)).toEqual(["workers"])
      expect(drafts).toEqual([])
      await publish(2)
    }
    await waitFor(() => expect(tabIds(view)).toEqual(["workers", "d:fixers/session:spawned"]))
    expect(panes(view)).toBe(how === "beside" ? 2 : 1)
    expect(readBoardPreferences().workspace?.active).toBe("d:fixers/session:spawned")
    expect(drafts).toEqual([["spawned", "Review these words"]])
    expect(prompts).toEqual([])
    await publish(3)
    await twoFrames()
    expect(tabIds(view)).toEqual(["workers", "d:fixers/session:spawned"])
    expect(panes(view)).toBe(how === "beside" ? 2 : 1)
    expect(drafts).toHaveLength(1)
  })
  test("an original station stage uses the current owner of a moved session", async () => {
    leftAs({ active: "workers", tree: { kind: "tile", tabs: ["workers"], active: "workers" } })
    const state = world()
    const workers = { ...state.snapshot!.stations[0]!, view: { href: "/v1/views/workers/moved-stage", fingerprint: "moved-stage" } }
    const result = Promise.withResolvers<object>()
    const client = createFakeTendClient({ ...state, snapshot: { ...state.snapshot!, stations: [workers, ...state.snapshot!.stations.slice(1)] } }, {
      dispatchAction: () => result.promise,
      fetchViewBundle: async () => [
        `const runtime = globalThis[globalThis.Symbol.for("tend.view.react")]`,
        `export default ({ stage, dispatch }) => runtime.createElement("button", { onClick: async () => { await dispatch("hold", {}); stage.openSession("w1", "tab"); } }, "Wait then open")`,
      ].join("\n"),
    })
    const view = render(<TendApp client={client} />)
    fireEvent.click(await view.findByRole("button", { name: "Wait then open" }))
    act(() => client.publish({ ...client.getState(), snapshot: { ...state.snapshot!, revision: 2, stations: [
      { ...workers, sessions: workers.sessions.filter(value => value.id !== "w1") },
      boardStation("fixers", "Pull requests", [session("w1", "Moved review")]), ...state.snapshot!.stations.slice(2),
    ] } }))
    await act(async () => result.resolve({}))
    await waitFor(() => expect(tabIds(view)).toEqual(["workers", "d:fixers/session:w1"]))
  })

  test("a retired session in an original stage receives no draft and no navigation", async () => {
    leftAs({ active: "workers", tree: { kind: "tile", tabs: ["workers"], active: "workers" } })
    const state = world()
    const workers = { ...state.snapshot!.stations[0]!, view: { href: "/v1/views/workers/retired-stage", fingerprint: "retired-stage" } }
    const drafts: [string, string][] = []
    const result = Promise.withResolvers<object>()
    const client = createFakeTendClient({ ...state, snapshot: { ...state.snapshot!, stations: [workers, ...state.snapshot!.stations.slice(1)] } }, {
      chat: composingChat(drafts, []), dispatchAction: () => result.promise,
      fetchViewBundle: async () => [
        `const runtime = globalThis[globalThis.Symbol.for("tend.view.react")]`,
        `export default ({ stage, dispatch }) => runtime.createElement("button", { onClick: async () => { await dispatch("hold", {}); stage.openSession("w1", "beside", { compose: "Retired words" }); } }, "Wait then open")`,
      ].join("\n"),
    })
    const view = render(<TendApp client={client} />)
    fireEvent.click(await view.findByRole("button", { name: "Wait then open" }))
    act(() => client.publish({ ...client.getState(), snapshot: { ...state.snapshot!, revision: 2,
      stations: [{ ...workers, sessions: workers.sessions.filter(value => value.id !== "w1") }, ...state.snapshot!.stations.slice(1)],
    } }))
    await act(async () => result.resolve({}))
    expect(tabIds(view)).toEqual(["workers"])
    expect(readBoardPreferences().workspace?.active).toBe("workers")
    expect(drafts).toEqual([])
  })

  test("an unknown station-session request cannot open an unrelated snapshot or overtake a later known target", async () => {
    leftAs({ active: "workers", tree: { kind: "tile", tabs: ["workers"], active: "workers" } })
    const state = world()
    const workers = { ...state.snapshot!.stations[0]!, view: { href: "/v1/views/workers/unknown-stage", fingerprint: "unknown-stage" } }
    const drafts: [string, string][] = []
    const client = createFakeTendClient({ ...state, snapshot: { ...state.snapshot!, stations: [workers, ...state.snapshot!.stations.slice(1)] } }, {
      chat: composingChat(drafts, []),
      fetchViewBundle: async () => [
        `const runtime = globalThis[globalThis.Symbol.for("tend.view.react")]`,
        `export default ({ stage }) => runtime.createElement("div", null,`,
        `  runtime.createElement("button", { onClick: () => stage.openSession("not-yet-known", "beside", { compose: "Unknown words" }) }, "Open unknown"),`,
        `  runtime.createElement("button", { onClick: () => stage.openSession("w2", "tab") }, "Open known"))`,
      ].join("\n"),
    })
    const view = render(<TendApp client={client} />)
    fireEvent.click(await view.findByRole("button", { name: "Open unknown" }))
    const publish = (id: string, revision: number) => act(async () => { client.publish({ ...client.getState(), snapshot: {
      ...state.snapshot!, revision, stations: [workers, boardStation("fixers", "Pull requests", [session(id, "Other result")]), ...state.snapshot!.stations.slice(2)],
    } }); })
    await publish("unrelated", 2)
    expect(tabIds(view)).toEqual(["workers"])
    expect(drafts).toEqual([])
    fireEvent.click(view.getByRole("button", { name: "Open known" }))
    await waitFor(() => expect(tabIds(view)).toEqual(["workers", "d:workers/session:w2"]))
    await publish("not-yet-known", 3)
    await twoFrames()
    expect(tabIds(view)).toEqual(["workers", "d:workers/session:w2"])
    expect(panes(view)).toBe(1)
    expect(drafts).toEqual([])
  })

  test("openSession with compose puts the words in the session's composer beside the page, and sends nothing", async () => {
    leftAs({ active: "workers", tree: { kind: "tile", tabs: ["workers"], active: "workers" } })
    const state = world()
    const workers = { ...state.snapshot!.stations[0]!, view: { href: "/v1/views/workers/composefp", fingerprint: "composefp" } }
    const drafts: [string, string][] = []
    const prompts: string[] = []
    const client = createFakeTendClient(
      { ...state, snapshot: { ...state.snapshot!, stations: [workers, ...state.snapshot!.stations.slice(1)] } },
      {
        chat: composingChat(drafts, prompts),
        fetchViewBundle: async () =>
          [
            `const runtime = globalThis[globalThis.Symbol.for("tend.view.react")]`,
            `export default ({ stage }) => runtime.createElement("button", {`,
            `  onClick: () => stage.openSession("w1", "beside", { compose: "About THE-12: why is it held?" }),`,
            `}, "Talk to the worker")`,
          ].join("\n"),
      },
    )
    const view = render(<TendApp client={client} />)
    fireEvent.click(await view.findByRole("button", { name: "Talk to the worker" }))
    await waitFor(() => expect(tabIds(view)).toEqual(["workers", "d:workers/session:w1"]))
    expect(drafts).toEqual([["w1", "About THE-12: why is it held?"]])
    await waitFor(() => expect(view.getByRole("region", { name: "Extract Sprint on stage" }).querySelector("textarea")?.value).toBe("About THE-12: why is it held?"))
    expect(prompts).toEqual([])
  })

  test("openSession at a shape opens the session and asks the daemon to put the board that holds that shape in front of the person; a session with no such shape just opens", async () => {
    leftAs({ active: "workers", tree: { kind: "tile", tabs: ["workers"], active: "workers" } })
    const state = world()
    const holder = { ...session("w1", "Extract Sprint"), conversation: { ...session("w1", "Extract Sprint").conversation!, boards: { b1: { revision: 2, shapes: [{ id: "box", kind: "rect", x: 0, y: 0, w: 10, h: 10 }] }, b2: { revision: 1, shapes: [{ id: "tend-asks", kind: "html", x: 0, y: 0, w: 480, h: 400, html: "<p>q</p>" }] } } as never } }
    const workers = { ...state.snapshot!.stations[0]!, view: { href: "/v1/views/workers/shapefp", fingerprint: "shapefp" }, sessions: [holder, session("w2", "Assess Deadline")] }
    const revealed: [string, { board: string; shape: string }][] = []
    const client = createFakeTendClient(
      { ...state, snapshot: { ...state.snapshot!, stations: [workers, ...state.snapshot!.stations.slice(1)] } },
      {
        sessions: { ...archivingSessions([]), reveal: async (id, what) => { revealed.push([id, what]) } },
        fetchViewBundle: async () =>
          [
            `const runtime = globalThis[globalThis.Symbol.for("tend.view.react")]`,
            `export default ({ stage }) => runtime.createElement("div", null,`,
            `  runtime.createElement("button", { onClick: () => stage.openSession("w1", "beside", { atShape: "tend-asks" }) }, "Answer w1"),`,
            `  runtime.createElement("button", { onClick: () => stage.openSession("w2", "beside", { atShape: "tend-asks" }) }, "Answer w2"))`,
          ].join("\n"),
      },
    )
    const view = render(<TendApp client={client} />)
    fireEvent.click(await view.findByRole("button", { name: "Answer w1" }))
    await waitFor(() => expect(tabIds(view)).toEqual(["workers", "d:workers/session:w1"]))
    expect(revealed).toEqual([["w1", { board: "b2", shape: "tend-asks" }]])
    fireEvent.click(view.getByRole("button", { name: "Answer w2" }))
    await waitFor(() => expect(tabIds(view)).toContain("d:workers/session:w2"))
    expect(revealed).toHaveLength(1)
  })

  test("openSession at a mail revision opens the session beside the page with its transcript aimed at that letter, and drafts nothing", async () => {
    leftAs({ active: "workers", tree: { kind: "tile", tabs: ["workers"], active: "workers" } })
    const state = world()
    const workers = { ...state.snapshot!.stations[0]!, view: { href: "/v1/views/workers/mailfp", fingerprint: "mailfp" } }
    const drafts: [string, string][] = []
    const letter = (revision: number, body: string) => ({
      item: { role: "user", parts: [{ kind: "text", text: `[tend mail] ${body}` }] },
      cursor: `c${revision}`,
      said: { letters: [{ from: { kind: "session", name: "called-w2" }, mail: { via: null, tags: [], revision }, content: { kind: "words", body } }] },
    })
    const composing = composingChat(drafts, [])
    const subscribed: Parameters<TendChatPort["subscribe"]>[1][] = []
    const lettered: TendChatPort = {
      ...composing,
      subscribe: (_sessionId, handlers) => {
        subscribed.push(handlers)
        return () => {}
      },
    }
    const client = createFakeTendClient(
      { ...state, snapshot: { ...state.snapshot!, stations: [workers, ...state.snapshot!.stations.slice(1)] } },
      {
        chat: lettered,
        fetchViewBundle: async () =>
          [
            `const runtime = globalThis[globalThis.Symbol.for("tend.view.react")]`,
            `export default ({ stage }) => runtime.createElement("button", { onClick: () => stage.openSession("w1", "beside", { atMail: 7 }) }, "Open at the message")`,
          ].join("\n"),
      },
    )
    const view = render(<TendApp client={client} />)
    fireEvent.click(await view.findByRole("button", { name: "Open at the message" }))
    await waitFor(() => expect(tabIds(view)).toEqual(["workers", "d:workers/session:w1"]))
    await waitFor(() => expect(subscribed.length).toBeGreaterThan(0))
    await act(async () => {
      for (const handlers of subscribed) {
        handlers.onLine({ kind: "hello", epoch: 1 })
        handlers.onLine({ kind: "snapshot", state: { epoch: 1, revision: 1, status: "idle", draft: "", items: [letter(6, "Earlier words."), letter(7, "Rebase onto main first.")] } })
      }
    })
    expect(view.container.querySelector('[data-mail-revision="7"] [data-folded-body]')?.textContent).toContain("Rebase onto main first.")
    expect(view.container.querySelector('[data-mail-revision="6"] [data-folded-body]')).toBeNull()
    expect(drafts).toEqual([])
  })

  test("openSession without compose leaves the session's draft alone", async () => {
    leftAs({ active: "workers", tree: { kind: "tile", tabs: ["workers"], active: "workers" } })
    const state = world()
    const workers = { ...state.snapshot!.stations[0]!, view: { href: "/v1/views/workers/plainfp", fingerprint: "plainfp" } }
    const drafts: [string, string][] = []
    const client = createFakeTendClient(
      { ...state, snapshot: { ...state.snapshot!, stations: [workers, ...state.snapshot!.stations.slice(1)] } },
      {
        chat: composingChat(drafts, []),
        fetchViewBundle: async () =>
          [
            `const runtime = globalThis[globalThis.Symbol.for("tend.view.react")]`,
            `export default ({ stage }) => runtime.createElement("button", { onClick: () => stage.openSession("w1", "beside") }, "Open the worker")`,
          ].join("\n"),
      },
    )
    const view = render(<TendApp client={client} />)
    fireEvent.click(await view.findByRole("button", { name: "Open the worker" }))
    await waitFor(() => expect(tabIds(view)).toEqual(["workers", "d:workers/session:w1"]))
    expect(drafts).toEqual([])
  })
})

describe("a station's notice reaches the person from another screen", () => {
  const withDay = (notices: readonly StationNotice[], revision = 1): TendClientState => {
    const state = world()
    return {
      ...state,
      snapshot: {
        ...state.snapshot!,
        revision,
        stations: [...state.snapshot!.stations, boardStation("day", "Day", [], { icon: "sun", presentation: { notices } })],
      },
    }
  }
  const notices = (view: RenderResult) => [...view.container.querySelectorAll<HTMLElement>("[data-station-notice]")]
  const startOnWorkers = (initial: readonly StationNotice[] = []) => {
    leftAs({ active: "workers", tree: { kind: "tile", tabs: ["workers"], active: "workers" } })
    const clock = manualClock()
    const client = createFakeTendClient(withDay(initial))
    const view = render(standKit(<TendApp client={client} />, { timers: clock.timers }))
    const publish = (next: readonly StationNotice[], revision: number) => act(() => { client.publish(withDay(next, revision)) })
    return { view, clock, publish }
  }

  test("a new needs notice raises bottom-right while Day is out of view; Open takes the person to Day's page and the card stands until Cleared", async () => {
    const { view, clock, publish } = startOnWorkers()
    expect(notices(view)).toHaveLength(0)
    publish([{ id: "held:THE-12", headline: "THE-12 is blocked on you", severity: "needs" }], 2)
    await waitFor(() => expect(notices(view)).toHaveLength(1))
    expect(notices(view)[0]!.textContent).toContain("THE-12 is blocked on you")
    expect(notices(view)[0]!.querySelector("svg.lucide-sun")).not.toBeNull()
    act(() => clock.advance(24 * 60 * MINUTE_MS))
    expect(notices(view)).toHaveLength(1)
    fireEvent.click(within(notices(view)[0]!).getByRole("button", { name: "Open" }))
    await waitFor(() => expect(readBoardPreferences().workspace?.active).toBe("day"))
    act(() => clock.advance(60_000))
    publish([{ id: "held:THE-12", headline: "THE-12 is blocked on you", severity: "needs" }], 3)
    expect(notices(view)).toHaveLength(1)
    fireEvent.click(within(notices(view)[0]!).getByRole("button", { name: "Clear" }))
    act(() => clock.advance(1_000))
    await waitFor(() => expect(notices(view)).toHaveLength(0))
    publish([{ id: "held:THE-12", headline: "THE-12 is blocked on you", severity: "needs" }], 4)
    expect(notices(view)).toHaveLength(0)
  })

  test("an info notice fades after 15 s; a dismissed one never comes back for the same id", async () => {
    const { view, clock, publish } = startOnWorkers()
    publish([{ id: "landed:3480", headline: "#3480 Landed", severity: "info" }, { id: "held:THE-4", headline: "THE-4 is blocked", severity: "needs" }], 2)
    await waitFor(() => expect(notices(view)).toHaveLength(2))
    act(() => clock.advance(INFO_NOTICE_MS))
    await waitFor(() => expect(notices(view).map((notice) => notice.textContent)).toEqual([expect.stringContaining("THE-4 is blocked")]))
    fireEvent.click(within(notices(view)[0]!).getByRole("button", { name: "Clear" }))
    act(() => clock.advance(1_000))
    await waitFor(() => expect(notices(view)).toHaveLength(0))
    publish([{ id: "landed:3480", headline: "#3480 Landed", severity: "info" }, { id: "held:THE-4", headline: "THE-4 is blocked", severity: "needs" }], 3)
    expect(notices(view)).toHaveLength(0)
  })

  test("a notice that opens a session puts that session beside what is in front", async () => {
    const { view, publish } = startOnWorkers()
    publish([{ id: "ask:w1", headline: "Extract Sprint asks", severity: "needs", opens: { sessionId: "w1" } }], 2)
    await waitFor(() => expect(notices(view)).toHaveLength(1))
    fireEvent.click(within(notices(view)[0]!).getByRole("button", { name: "Open" }))
    await waitFor(() => expect(tabIds(view)).toEqual(["workers", "d:workers/session:w1"]))
  })

  test("while Day's page is in view nothing is raised, and the facts it showed stay seen", async () => {
    leftAs({ active: "day", tree: { kind: "tile", tabs: ["day"], active: "day" } })
    const client = createFakeTendClient(withDay([]))
    const view = render(<TendApp client={client} />)
    act(() => { client.publish(withDay([{ id: "held:THE-12", headline: "THE-12 is blocked on you", severity: "needs" }], 2)) })
    await waitFor(() => expect(view.getAllByRole("tab", { name: /Day/ }).length).toBeGreaterThan(0))
    expect(notices(view)).toHaveLength(0)
  })

  test("what stood at the last launch does not raise again at this one", async () => {
    const standing = [{ id: "held:THE-12", headline: "THE-12 is blocked on you", severity: "needs" as const }]
    const first = startOnWorkers(standing)
    await waitFor(() => expect(notices(first.view)).toHaveLength(1))
    cleanup()
    const second = startOnWorkers(standing)
    await waitFor(() => expect(second.view.getByRole("complementary", { name: "Sidebar" })).toBeDefined())
    expect(notices(second.view)).toHaveLength(0)
  })
})

describe("a session that moves to another station", () => {
  test("keeps its open tab: the tab follows it to its new station's desk and stays in view", async () => {
    leftAs({ active: "d:fixers/session:p1", tree: { kind: "tile", tabs: ["workers", "d:fixers/session:p1"], active: "d:fixers/session:p1" } })
    const state = world()
    const stations = state.snapshot!.stations
    const before = stations.map((station) => (station.id === "fixers" ? { ...station, sessions: [session("p1", "Fix #3075")] } : station))
    const client = createFakeTendClient({ ...state, snapshot: { ...state.snapshot!, stations: before } })
    const view = render(<TendApp client={client} />)
    expect(tabIds(view)).toEqual(["workers", "d:fixers/session:p1"])

    const after = stations.map((station) => (station.id === "workers" ? { ...station, sessions: [...station.sessions, session("p1", "Fix #3075")] } : station))
    act(() => client.publish({ ...state, snapshot: { ...state.snapshot!, revision: 2, stations: after } }))

    await waitFor(() => expect(tabIds(view)).toEqual(["workers", "d:workers/session:p1"]))
    expect(view.getByRole("tab", { name: /Fix #3075/ }).getAttribute("aria-selected")).toBe("true")
  })
})
