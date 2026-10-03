/**
 * Windows of their own: a station tab carried out of the main window, a
 * worker's board the same — and the way back.
 */

import "../../test-support/test-dom"

import { afterEach, describe, expect, test } from "bun:test"
import { cleanup, fireEvent, render, waitFor, within } from "../../test-support/render"

import { TendApp } from "../app/App"
import {
  readBoardPreferences,
  reloadBoardPreferences,
} from "../boards/board-preferences"
import {
  createFakeTendClient,
  type TendBoardStation,
  type TendBoardSession,
  type TendClientState,
} from "../../../protocol/src/client"
import {
  detachedWindowLabel,
  installDetachedWindowPort,
  type BoardRef,
  type CarryOutIntent,
  type DetachedSubject,
  type DetachedWindowPort,
  type WindowFrame,
} from "../boards/own-window"

afterEach(cleanup)
afterEach(() => {
  window.localStorage.clear()
  reloadBoardPreferences()
  installDetachedWindowPort()
})

const aSession = (id: string, displayName: string): TendBoardSession => ({
  id,
  displayName,
  alive: true,
  machine: "local",
  terminal: "zellij",
  mail: { revision: 0, count: 0 },
  card: { station: null, agent: null },
})

const aStation = (
  id: string,
  title: string,
  sessions: readonly TendBoardSession[] = [],
): TendBoardStation => ({
  id,
  title,
  updatedRevision: 0,
  draw: null,
  view: null,
  pendingVersion: null,
  sessions,
  frame: null,
})

const ready = (stations: readonly TendBoardStation[]): TendClientState => ({
  status: "ready",
  settings: { appearance: "dark", stationsDirectory: "/tmp/stations" },
  snapshot: { revision: 1, stations },
})

const threeStations = () =>
  ready([
    aStation("workers", "Workers"),
    aStation("reviewers", "Reviewers"),
    aStation("planner", "Planner"),
  ])

const boardLeftAs = (document: unknown) => {
  window.localStorage.setItem("tend.board", JSON.stringify(document))
  reloadBoardPreferences()
}

const gathered = (ids: readonly string[], extra: Record<string, unknown> = {}) =>
  boardLeftAs({
    collapsed: [],
    orders: {},
    workspace: { active: ids[0], tree: { kind: "tile", tabs: ids, active: ids[0] } },
    ...extra,
  })

/** A shell that opens windows on paper, knows where they stand, carries
 *  words between them, and can be told one closed. */
const aWindowShell = () => {
  const opened: { subject: DetachedSubject; frame: WindowFrame }[] = []
  const closedListeners = new Set<(label: string) => void>()
  const boardsListeners = new Set<(boards: readonly BoardRef[]) => void>()
  const carryOutListeners = new Set<(intent: CarryOutIntent) => void>()
  const openSessionListeners = new Set<(sessionId: string, how: "replace" | "tab") => void>()
  const monitorListeners = new Set<(report: { readonly label: string; readonly name: string | undefined }) => void>()
  const told: { label: string; boards: readonly BoardRef[] }[] = []
  const asked: CarryOutIntent[] = []
  let frames: { label: string; frame: WindowFrame }[] = []
  let closedThis = 0
  const titles: string[] = []
  const port: DetachedWindowPort = {
    open: async (subject, frame) => {
      opened.push({ subject, frame })
    },
    onClosed: async (listener) => {
      closedListeners.add(listener)
      return () => closedListeners.delete(listener)
    },
    closeThis: async () => {
      closedThis += 1
    },
    setTitle: async (title) => {
      titles.push(title)
    },
    frames: async () => frames,
    tellBoards: async (label, boards) => {
      told.push({ label, boards })
    },
    onBoards: async (listener) => {
      boardsListeners.add(listener)
      return () => boardsListeners.delete(listener)
    },
    carryOut: async (intent) => {
      asked.push(intent)
    },
    onCarryOut: async (listener) => {
      carryOutListeners.add(listener)
      return () => carryOutListeners.delete(listener)
    },
    openSession: async (sessionId, how) => {
      for (const listener of openSessionListeners) listener(sessionId, how)
    },
    onOpenSession: async (listener) => {
      openSessionListeners.add(listener)
      return () => openSessionListeners.delete(listener)
    },
    monitorName: async () => "Display 2",
    tellMonitor: async (name) => {
      const last = opened.at(-1)
      const label = last === undefined ? "detached-boards-test" : detachedWindowLabel(last.subject)
      for (const listener of monitorListeners) listener({ label, name })
    },
    onMonitor: async (listener) => {
      monitorListeners.add(listener)
      return () => monitorListeners.delete(listener)
    },
  }
  return {
    port,
    opened,
    titles,
    told,
    asked,
    standAt: (next: { label: string; frame: WindowFrame }[]) => {
      frames = next
    },
    tell: (boards: readonly BoardRef[]) => {
      for (const listener of boardsListeners) listener(boards)
    },
    ask: (intent: CarryOutIntent) => {
      for (const listener of carryOutListeners) listener(intent)
    },
    close: (label: string) => {
      for (const listener of closedListeners) listener(label)
    },
    closedThis: () => closedThis,
  }
}

const tabIds = (container: HTMLElement) =>
  Array.from(container.querySelectorAll("[data-workspace-tab-id]")).map((tab) =>
    tab.getAttribute("data-workspace-tab-id"),
  )

describe("a station's own window", () => {
  test("shows that station alone — one tab, nothing to close or add, and the way back", () => {
    const shell = aWindowShell()
    installDetachedWindowPort(shell.port)
    gathered(["workers", "reviewers", "planner"])
    const view = render(
      <TendApp
        client={createFakeTendClient(threeStations())}
        detached={{ kind: "station", stationId: "reviewers" }}
      />,
    )

    expect(tabIds(view.container)).toEqual(["reviewers"])
    expect(view.queryByRole("button", { name: "Close Reviewers" })).toBeNull()
    expect(view.queryByRole("button", { name: "Add a station" })).toBeNull()
    expect(view.getByRole("button", { name: "Return to the board" })).toBeDefined()
    /* The main window's tree is not this window's to rewrite. */
    expect(readBoardPreferences().workspace?.tree).toEqual({
      kind: "tile",
      tabs: ["workers", "reviewers", "planner"],
      active: "workers",
    })

    fireEvent.click(view.getByRole("button", { name: "Return to the board" }))
    expect(shell.closedThis()).toBe(1)
  })

  test("under the Tauri shell its strip makes room for the traffic lights, in physical px under ⌘ zoom", () => {
    document.documentElement.dataset.shell = "tauri"
    try {
      const shell = aWindowShell()
      installDetachedWindowPort(shell.port)
      gathered(["reviewers"], { zoom: 0.5 })
      const view = render(
        <TendApp
          client={createFakeTendClient(threeStations())}
          detached={{ kind: "station", stationId: "reviewers" }}
        />,
      )
      const strip = view.getByRole("button", { name: "Return to the board" }).parentElement as HTMLElement
      /* 76 × 168 CSS px × 0.5 = the lights' 38 × 84 physical px. */
      expect(strip.style.height).toBe("76px")
      expect(strip.style.paddingLeft).toBe("168px")
    } finally {
      delete document.documentElement.dataset.shell
    }
  })
})

describe("carrying a tab out", () => {
  test("a tab let go past the window's edge becomes a window at the drop", async () => {
    const shell = aWindowShell()
    installDetachedWindowPort(shell.port)
    gathered(["workers", "reviewers", "planner"])
    const view = render(<TendApp client={createFakeTendClient(threeStations())} />)
    const tab = view.container.querySelector('[data-workspace-tab-id="reviewers"]') as HTMLElement

    fireEvent.pointerDown(tab, { pointerId: 9, button: 0, clientX: 300, clientY: 30 })
    fireEvent.pointerMove(window, { pointerId: 9, clientX: 340, clientY: 60 })
    fireEvent.pointerUp(window, {
      pointerId: 9,
      clientX: -30,
      clientY: 200,
      screenX: 1900,
      screenY: 400,
    })

    await waitFor(() => expect(shell.opened).toHaveLength(1))
    expect(shell.opened[0]).toEqual({
      subject: { kind: "station", stationId: "reviewers" },
      frame: { x: 1900, y: 400, width: 960, height: 720 },
    })
    expect(tabIds(view.container)).toEqual(["workers", "planner"])
  })

  test("the window closing returns the tab and forgets the window", async () => {
    const shell = aWindowShell()
    installDetachedWindowPort(shell.port)
    gathered(["workers", "planner"], {
      detached: [
        {
          subject: { kind: "station", stationId: "reviewers" },
          frame: { x: 10, y: 10, width: 960, height: 720 },
        },
      ],
    })
    const view = render(<TendApp client={createFakeTendClient(threeStations())} />)
    /* Remembered from the last run: reopened at boot. */
    await waitFor(() => expect(shell.opened).toHaveLength(1))
    expect(tabIds(view.container)).toEqual(["workers", "planner"])

    shell.close("detached-station-reviewers")

    await waitFor(() => expect(tabIds(view.container)).toEqual(["workers", "planner", "reviewers"]))
    expect(readBoardPreferences().detached).toBeUndefined()
    expect(readBoardPreferences().workspace?.active).toBe("reviewers")
  })

  test("a remembered window whose station is gone is forgotten, not opened", async () => {
    const shell = aWindowShell()
    installDetachedWindowPort(shell.port)
    gathered(["workers"], {
      detached: [
        {
          subject: { kind: "station", stationId: "vanished" },
          frame: { x: 10, y: 10, width: 960, height: 720 },
        },
      ],
    })
    render(<TendApp client={createFakeTendClient(ready([aStation("workers", "Workers")]))} />)

    await waitFor(() => expect(readBoardPreferences().detached).toBeUndefined())
    expect(shell.opened).toHaveLength(0)
  })

  test("without a shell to give windows, the tab's menu is not offered", () => {
    gathered(["workers", "reviewers"])
    const view = render(<TendApp client={createFakeTendClient(threeStations())} />)

    fireEvent.contextMenu(
      view.container.querySelector('[data-workspace-tab-id="reviewers"]') as HTMLElement,
    )
    expect(view.queryByRole("menuitem", { name: /Detach to a window/ })).toBeNull()
  })
})

describe("the sheet in a window of its own (h4)", () => {
  const drawing = {
    id: "b1",
    name: "print layout",
    revision: 3,
    shapes: [
      { id: "s1", kind: "rect", x: 10, y: 10, w: 120, h: 60, text: "composer foot" },
    ],
  }
  const b1 = { sessionId: "ses_1", boardId: "b1" } as const
  const worker = (): TendBoardSession => ({
    ...aSession("ses_1", "the chat prints"),
    conversation: {
      program: "pi",
      status: "running",
      revision: 1,
      epoch: 1,
      pendingRequests: 0,
      boards: { b1: drawing as never },
    },
  })
  const otherWorker = (): TendBoardSession => ({
    ...aSession("ses_2", "the ledger"),
    conversation: { ...worker().conversation!, boards: {} },
  })
  const windowOf = (id: string, boards: readonly BoardRef[], extra: Record<string, unknown> = {}) =>
    boardLeftAs({
      collapsed: [],
      orders: {},
      workspace: { active: "workers", tree: { kind: "tile", tabs: ["workers"], active: "workers" } },
      detached: [{ subject: { kind: "boards", id, boards }, frame: { x: 0, y: 0, width: 900, height: 640 } }],
      ...extra,
    })
  const openSession = async (view: ReturnType<typeof render>) => {
    fireEvent.click((await view.findAllByRole("button", { name: /the chat prints/ }))[0]!)
    await view.findByRole("region", { name: "Board" })
  }
  const detach = async (view: ReturnType<typeof render>) => {
    fireEvent.click(within(view.container.querySelector("[data-page-header]") as HTMLElement).getByRole("button", { name: "More" }))
    fireEvent.click(view.getByRole("menuitem", { name: "Open in a window" }))
  }
  const sheetOut = (view: ReturnType<typeof render>) =>
    view.getByRole("button", { name: "Board · B" }).parentElement!.querySelector("[data-sheet-out]") !== null

  test("⋯ → Open in a window carries the sheet out; the toggle wears the window glyph and the dock stands; the OS closing the window brings it back silently", async () => {
    const shell = aWindowShell()
    installDetachedWindowPort(shell.port)
    gathered(["workers"])
    const client = createFakeTendClient(ready([aStation("workers", "Workers", [worker()])]))
    const view = render(<TendApp client={client} />)
    await openSession(view)
    expect(sheetOut(view)).toBe(false)
    await detach(view)
    await waitFor(() => expect(shell.opened).toHaveLength(1))
    expect(shell.opened[0]).toEqual({
      subject: { kind: "boards", id: expect.any(String), boards: [b1] },
      frame: { x: window.screenX + 120, y: window.screenY + 120, width: 900, height: 640 },
    })
    expect(readBoardPreferences().detached?.[0]?.subject).toEqual(shell.opened[0]!.subject)
    /* The main pane is the chat with the dock; the sheet's workspace is put away. */
    await waitFor(() => expect(view.queryByRole("region", { name: "Board" })).toBeNull())
    expect(readBoardPreferences().closedBoardSessionIds.has("ses_1")).toBe(true)
    expect(sheetOut(view)).toBe(true)
    expect(view.container.querySelector("[data-dock]")).not.toBeNull()
    /* The window closes (Bring back, ×, or the OS): the sheet is back, nothing asked. */
    shell.close(detachedWindowLabel(shell.opened[0]!.subject))
    await waitFor(() => expect(readBoardPreferences().detached).toBeUndefined())
    expect(readBoardPreferences().closedBoardSessionIds.has("ses_1")).toBe(false)
    await waitFor(() => expect(view.getByRole("region", { name: "Board" })).toBeDefined())
    expect(sheetOut(view)).toBe(false)
    expect(view.container.querySelector("[data-dock]")).toBeNull()
  })

  test("the dock brings the sheet back: the window is told it holds nothing and is forgotten; its tooltip names the display once the window has said", async () => {
    const shell = aWindowShell()
    installDetachedWindowPort(shell.port)
    gathered(["workers"])
    const client = createFakeTendClient(ready([aStation("workers", "Workers", [worker()])]))
    const view = render(<TendApp client={client} />)
    await openSession(view)
    await detach(view)
    await waitFor(() => expect(shell.opened).toHaveLength(1))
    const label = detachedWindowLabel(shell.opened[0]!.subject)
    const dock = await view.findByRole("button", { name: "print layout · in its own window · click to bring back" })
    /* The window reports its display: the tooltip says where. */
    await shell.port.tellMonitor("Display 2")
    await view.findByRole("button", { name: "print layout · Display 2 · click to bring back" })
    fireEvent.click(view.getByRole("button", { name: "print layout · Display 2 · click to bring back" }))
    await waitFor(() => expect(shell.told).toEqual([{ label, boards: [] }]))
    expect(readBoardPreferences().detached).toBeUndefined()
    expect(readBoardPreferences().closedBoardSessionIds.has("ses_1")).toBe(false)
    await waitFor(() => expect(view.getByRole("region", { name: "Board" })).toBeDefined())
    void dock
  })

  test("closing the session's tab closes its window", async () => {
    const shell = aWindowShell()
    installDetachedWindowPort(shell.port)
    gathered(["workers"])
    const client = createFakeTendClient(ready([aStation("workers", "Workers", [worker()])]))
    const view = render(<TendApp client={client} />)
    await openSession(view)
    await detach(view)
    await waitFor(() => expect(shell.opened).toHaveLength(1))
    const label = detachedWindowLabel(shell.opened[0]!.subject)
    fireEvent.click(view.getByRole("button", { name: "Close the chat prints" }))
    await waitFor(() => expect(shell.told).toEqual([{ label, boards: [] }]))
    expect(readBoardPreferences().detached).toBeUndefined()
  })

  test("a remembered window reopens at boot where it stood, its sheet put away; a board window's linked card opens the session here", async () => {
    const shell = aWindowShell()
    installDetachedWindowPort(shell.port)
    windowOf("w1", [b1])
    const client = createFakeTendClient(ready([aStation("workers", "Workers", [worker(), otherWorker()])]))
    const view = render(<TendApp client={client} />)
    await waitFor(() => expect(shell.opened).toHaveLength(1))
    expect(shell.opened[0]!.subject).toEqual({ kind: "boards", id: "w1", boards: [b1] })
    await waitFor(() => expect(readBoardPreferences().closedBoardSessionIds.has("ses_1")).toBe(true))
    /* The window asks for a session in the main window's focused pane. */
    await shell.port.openSession("ses_2", "replace")
    /* Its place, like every other way in (DK-09): the session's own desk. */
    await waitFor(() => expect(tabIds(view.container)).toContain("d:workers/session:ses_2"))
  })

  test("a remembered window whose session is gone is forgotten, not opened", async () => {
    const shell = aWindowShell()
    installDetachedWindowPort(shell.port)
    windowOf("w1", [b1])
    const client = createFakeTendClient(ready([aStation("workers", "Workers", [otherWorker()])]))
    render(<TendApp client={client} />)
    await waitFor(() => expect(readBoardPreferences().detached).toBeUndefined())
    expect(shell.opened).toHaveLength(0)
  })
})
