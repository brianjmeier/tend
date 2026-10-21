
import "../../test-support/test-dom"

import { afterEach, describe, expect, test } from "bun:test"
import { cleanup, fireEvent, render, waitFor } from "../../test-support/render"

import { fitCamera } from "../boards/BoardCanvas"
import { reloadBoardPreferences } from "../boards/board-preferences"
import type { BoardRecord, BoardShape } from "../../../boards/src/board-geometry"
import { createFakeTendClient, type TendBoardStation, type TendBoardSession, type TendClientState } from "../../../protocol/src/client"
import { DetachedBoardWindow } from "./DetachedBoardWindow"
import { installDetachedWindowPort, type CarryOutIntent, type DetachedWindowPort } from "../boards/own-window"
import { type BoardRef } from "../../../boards/src/board-holder"

afterEach(cleanup)
afterEach(() => {
  window.localStorage.clear()
  reloadBoardPreferences()
  installDetachedWindowPort()
})

const aSession = (id: string, displayName: string): TendBoardSession => ({
  id,
  callsign: `called-${id}`,
  identityRevision: 0,
  displayName,
  alive: true,
  machine: "brian@local",
  terminal: "zellij",
  mail: { revision: 0, count: 0 },
  card: { station: null, agent: null },
})
const drawing: { id: string; name: string; revision: number; shapes: readonly BoardShape[] } = {
  id: "b1",
  name: "print layout",
  revision: 3,
  shapes: [
    { id: "s1", kind: "rect", x: 10, y: 10, w: 200, h: 100, text: "composer foot" },
    { id: "s2", kind: "rect", x: 300, y: 10, w: 200, h: 100, text: "rank by project", link: { session: "ses_2" } },
  ],
}
const fileCard: BoardShape = { id: "s3", kind: "file", x: 10, y: 200, w: 200, h: 40, source: { machine: "brian@local", root: "tend", path: "apps/focus.ts" } }
const worker = (board: typeof drawing = drawing): TendBoardSession => ({
  ...aSession("ses_1", "tend:abc · the chat prints"),
  conversation: { program: "pi", status: "running", revision: 1, epoch: 1, pendingRequests: 0, asks: { waiting: 0, open: 0 }, boards: { b1: board as never } },
})
const other = (): TendBoardSession => ({
  ...aSession("ses_2", "rank worker"),
  conversation: { program: "pi", status: "running", revision: 1, epoch: 1, pendingRequests: 0, asks: { waiting: 0, open: 0 } },
})
const aStation = (sessions: readonly TendBoardSession[]): TendBoardStation => ({
  id: "workers",
  title: "Workers",
  updatedRevision: 0,
  draw: null,
  view: null,
  sessions,
  frame: null,
})
const ready = (sessions: readonly TendBoardSession[]): TendClientState => ({
  status: "ready",
  settings: { appearance: "light", stationsDirectory: "/tmp/stations" },
  snapshot: { revision: 1, stations: [aStation(sessions)] },
})
const remembered = (boards: readonly object[]) => {
  window.localStorage.setItem(
    "tend.board",
    JSON.stringify({ collapsed: [], orders: {}, detached: [{ subject: { kind: "boards", id: "w1", boards }, frame: { x: 0, y: 0, width: 1000, height: 680 } }] }),
  )
  reloadBoardPreferences()
}

const aPort = () => {
  const titles: string[] = []
  const opened: string[] = []
  const monitors: (string | undefined)[] = []
  const carried: CarryOutIntent[] = []
  let closedThis = 0
  const boardsListeners = new Set<(boards: readonly BoardRef[]) => void>()
  const port: DetachedWindowPort = {
    open: async () => {},
    onClosed: async () => () => {},
    closeThis: async () => {
      closedThis += 1
    },
    setTitle: async (title) => {
      titles.push(title)
    },
    frames: async () => [],
    tellBoards: async () => {},
    focus: async () => {},
    onBoards: async (listener) => {
      boardsListeners.add(listener)
      return () => boardsListeners.delete(listener)
    },
    carryOut: async (intent) => {
      carried.push(intent)
    },
    onCarryOut: async () => () => {},
    openSession: async (sessionId) => {
      opened.push(sessionId)
    },
    onOpenSession: async () => () => {},
    monitorName: async () => "Display 2",
    tellMonitor: async (name) => {
      monitors.push(name)
    },
    onMonitor: async () => () => {},
  }
  return {
    port,
    titles,
    opened,
    monitors,
    carried,
    closedThis: () => closedThis,
    tell: (boards: readonly BoardRef[]) => {
      for (const listener of boardsListeners) listener(boards)
    },
  }
}

describe("the detached window", () => {
  test("its strip keeps the session's literal name and names the window after it", async () => {
    const shell = aPort()
    installDetachedWindowPort(shell.port)
    remembered([{ sessionId: "ses_1", boardId: "b1" }])
    const view = render(<DetachedBoardWindow client={createFakeTendClient(ready([{ ...worker(), subtitle: "Separate description" }, other()]))} windowId="w1" />)
    expect(view.getByText("Separate description")).toBeDefined()
    expect(view.getByText("Tend")).toBeDefined()
    expect(view.getByText("tend:abc · the chat prints")).toBeDefined()
    expect(view.getByText("Workers · local")).toBeDefined()
    await waitFor(() => expect(view.getAllByText("print layout").length).toBeGreaterThanOrEqual(2))
    expect(view.getAllByText("working").length).toBeGreaterThanOrEqual(1)
    expect(view.getByRole("region", { name: "Board" })).toBeDefined()
    expect(view.container.querySelector("[data-desk-surface]")).not.toBeNull()
    await waitFor(() => expect(shell.titles).toEqual(["tend:abc · the chat prints · print layout — Tend"]))
    await waitFor(() => expect(shell.monitors).toEqual(["Display 2"]))
    fireEvent.click(view.getByRole("button", { name: "Bring back" }))
    expect(shell.closedThis()).toBe(1)
    fireEvent.click(view.getByRole("button", { name: "Close" }))
    expect(shell.closedThis()).toBe(2)
    expect(view.container.textContent).not.toMatch(/detach/i)
  })

  test("under the Tauri shell its strip makes room for the traffic lights, at the remembered zoom", () => {
    document.documentElement.dataset.shell = "tauri"
    try {
      const shell = aPort()
      installDetachedWindowPort(shell.port)
      window.localStorage.setItem(
        "tend.board",
        JSON.stringify({ collapsed: [], orders: {}, zoom: 0.5, detached: [{ subject: { kind: "boards", id: "w1", boards: [{ sessionId: "ses_1", boardId: "b1" }] }, frame: { x: 0, y: 0, width: 1000, height: 680 } }] }),
      )
      reloadBoardPreferences()
      const view = render(<DetachedBoardWindow client={createFakeTendClient(ready([worker(), other()]))} windowId="w1" />)
      const strip = view.getByRole("button", { name: "Bring back" }).parentElement as HTMLElement
      expect(strip.style.height).toBe("76px")
      expect(strip.style.paddingLeft).toBe("168px")
    } finally {
      delete document.documentElement.dataset.shell
    }
  })

  test("a linked card's click opens the session in the MAIN window", () => {
    const shell = aPort()
    installDetachedWindowPort(shell.port)
    remembered([{ sessionId: "ses_1", boardId: "b1" }])
    const view = render(<DetachedBoardWindow client={createFakeTendClient(ready([worker(), other()]))} windowId="w1" />)
    fireEvent.click(view.container.querySelector('[data-glance="s2"]')!)
    expect(shell.opened).toEqual(["ses_2"])
  })

  test("a reveal for the board it holds opens the detached desk board and frames the target there", async () => {
    const shell = aPort()
    installDetachedWindowPort(shell.port)
    remembered([{ sessionId: "ses_1", boardId: "b1" }])
    const view = render(<DetachedBoardWindow client={createFakeTendClient(ready([{ ...worker(), reveal: { nonce: 1, target: { kind: "board", board: "b1", shape: "s2", element: null } } }, other()]))} windowId="w1" />)
    await waitFor(() => expect(view.container.querySelector("[data-board-focus]")).not.toBeNull())
    expect(view.container.querySelector('[data-shape="s2"]')).not.toBeNull()
  })

  test("a file card pressed here brings the Worker's desk forward in the MAIN window — and stops there (Brian, 2026-09-11)", async () => {
    const shell = aPort()
    installDetachedWindowPort(shell.port)
    remembered([{ sessionId: "ses_1", boardId: "b1" }])
    const drawn = { ...drawing, shapes: [...drawing.shapes, fileCard] }
    const view = render(<DetachedBoardWindow client={createFakeTendClient(ready([worker(drawn), other()]))} windowId="w1" />)
    await waitFor(() => expect(view.container.querySelector('[data-shape="s3"]')).not.toBeNull())
    const sheet = view.container.querySelector("svg")!
    sheet.setPointerCapture = () => {}
    const camera = fitCamera(drawn.shapes, { width: 800, height: 600 })
    const at = { x: 100 * camera.scale + camera.x, y: 220 * camera.scale + camera.y }
    const card = view.container.querySelector('[data-shape="s3"]')!
    fireEvent.pointerDown(card, { clientX: at.x, clientY: at.y, button: 0, pointerId: 1 })
    fireEvent.pointerUp(card, { clientX: at.x, clientY: at.y, pointerId: 1 })
    expect(shell.opened).toEqual(["ses_1"])
  })

  test("told it holds nothing, it closes; a session that left the board takes the window with it", async () => {
    const shell = aPort()
    installDetachedWindowPort(shell.port)
    remembered([{ sessionId: "ses_1", boardId: "b1" }])
    const view = render(<DetachedBoardWindow client={createFakeTendClient(ready([worker()]))} windowId="w1" />)
    await waitFor(() => expect(shell.monitors).toHaveLength(1))
    shell.tell([])
    await waitFor(() => expect(shell.closedThis()).toBe(1))
    cleanup()
    const gone = aPort()
    installDetachedWindowPort(gone.port)
    remembered([{ sessionId: "ses_gone", boardId: "b1" }])
    const lost = render(<DetachedBoardWindow client={createFakeTendClient(ready([worker()]))} windowId="w1" />)
    expect(lost.getByText("This session left the board")).toBeDefined()
    await waitFor(() => expect(gone.closedThis()).toBe(1))
  })
})

describe("a station's board in its own window", () => {
  const queue = (shapes: BoardShape[]): BoardRecord => ({ name: "Queue", revision: shapes.length, shapes })
  const hosting = (board: BoardRecord | undefined, sessions: readonly TendBoardSession[] = [worker(), other()]): TendClientState => {
    const state = ready(sessions)
    return { ...state, snapshot: { ...state.snapshot!, stations: [{ ...state.snapshot!.stations[0]!, boards: board === undefined ? {} : { queue: board } }] } }
  }
  const queued: BoardShape = { id: "q1", kind: "rect", x: 10, y: 10, w: 200, h: 100, text: "first in line" }

  test("names the station and the board, draws what every hosted session puts there, and brings back", async () => {
    const shell = aPort()
    installDetachedWindowPort(shell.port)
    remembered([{ holder: { station: "workers" }, board: "queue" }])
    const client = createFakeTendClient(hosting(queue([queued])))
    const view = render(<DetachedBoardWindow client={client} windowId="w1" />)
    expect(view.getByText("Workers")).toBeDefined()
    await waitFor(() => expect(view.getAllByText("Queue").length).toBeGreaterThanOrEqual(2))
    expect(view.getByRole("region", { name: "Board" })).toBeDefined()
    await waitFor(() => expect(view.container.querySelector('[data-shape="q1"]')).not.toBeNull())
    await waitFor(() => expect(shell.titles).toEqual(["Workers · Queue — Tend"]))
    client.publish(hosting(queue([queued, { id: "q2", kind: "rect", x: 300, y: 10, w: 200, h: 100, text: "drawn by the other worker" }])))
    await waitFor(() => expect(view.container.querySelector('[data-shape="q2"]')).not.toBeNull())
    expect(view.queryByText("This session left the board")).toBeNull()
    fireEvent.click(view.getByRole("button", { name: "Bring back" }))
    expect(shell.closedThis()).toBe(1)
  })

  test("closes when its board is deleted or its station removed, and a window remembered for a gone one only closes", async () => {
    const shell = aPort()
    installDetachedWindowPort(shell.port)
    remembered([{ holder: { station: "workers" }, board: "queue" }])
    const client = createFakeTendClient(hosting(queue([queued])))
    render(<DetachedBoardWindow client={client} windowId="w1" />)
    await waitFor(() => expect(shell.titles).toHaveLength(1))
    expect(shell.closedThis()).toBe(0)
    client.publish(hosting(undefined))
    await waitFor(() => expect(shell.closedThis()).toBe(1))
    cleanup()

    const removed = aPort()
    installDetachedWindowPort(removed.port)
    const standing = createFakeTendClient(hosting(queue([queued])))
    render(<DetachedBoardWindow client={standing} windowId="w1" />)
    await waitFor(() => expect(removed.titles).toHaveLength(1))
    standing.publish({ ...ready([]), snapshot: { revision: 2, stations: [] } })
    await waitFor(() => expect(removed.closedThis()).toBe(1))
    cleanup()

    const gone = aPort()
    installDetachedWindowPort(gone.port)
    remembered([{ holder: { station: "vanished" }, board: "queue" }])
    const lost = render(<DetachedBoardWindow client={createFakeTendClient(hosting(queue([queued])))} windowId="w1" />)
    await waitFor(() => expect(gone.closedThis()).toBe(1))
    expect(lost.queryByRole("region", { name: "Board" })).toBeNull()
    expect(gone.titles).toEqual([])
  })
})

describe("board links in a detached window", () => {
  test("follow inside the window, to a conversation's board or a station's, and the window keeps its own trail on ⌥← and ⌥→", async () => {
    const shell = aPort()
    installDetachedWindowPort(shell.port)
    remembered([{ sessionId: "ses_1", boardId: "b1" }])
    const linked = {
      ...drawing,
      shapes: [
        { id: "go", kind: "rect", x: 10, y: 10, w: 200, h: 100, text: "the ledger", link: { to: { session: "ses_2", board: "ledger" } } },
        { id: "queue", kind: "rect", x: 300, y: 10, w: 200, h: 100, text: "queue", link: { to: { station: "workers", board: "queue" } } },
      ] as readonly BoardShape[],
    }
    const ledgerWorker: TendBoardSession = { ...other(), conversation: { ...other().conversation!, boards: { ledger: { name: "Ledger", revision: 1, shapes: [] } } } }
    const state = ready([worker(linked), ledgerWorker])
    const stations = [{ ...state.snapshot!.stations[0]!, boards: { queue: { name: "Queue", revision: 1, shapes: [] } } }]
    const view = render(<DetachedBoardWindow client={createFakeTendClient({ ...state, snapshot: { ...state.snapshot!, stations } })} windowId="w1" />)
    const owner = () => view.container.querySelector("[data-board-owner]")?.getAttribute("data-board-owner")
    fireEvent.click(await view.findByRole("button", { name: "Go to Ledger" }))
    await waitFor(() => expect(owner()).toBe("ses_2"))
    fireEvent.keyDown(document.body, { key: "ArrowLeft", altKey: true })
    await waitFor(() => expect(owner()).toBe("ses_1"))
    fireEvent.keyDown(document.body, { key: "ArrowRight", altKey: true })
    await waitFor(() => expect(owner()).toBe("ses_2"))
    fireEvent.keyDown(document.body, { key: "ArrowLeft", altKey: true })
    await waitFor(() => expect(owner()).toBe("ses_1"))
    fireEvent.click(await view.findByRole("button", { name: "Go to Queue" }))
    await waitFor(() => expect(owner()).toBe("workers"))
    await waitFor(() => expect(shell.titles.at(-1)).toBe("Workers · Queue — Tend"))
    fireEvent.keyDown(document.body, { key: "ArrowLeft", altKey: true })
    await waitFor(() => expect(owner()).toBe("ses_1"))
    expect(shell.closedThis()).toBe(0)
    expect(shell.opened).toEqual([])
  })

  test("⌘ on a link carries its board into a window of its own, and this window stays where it is", async () => {
    const shell = aPort()
    installDetachedWindowPort(shell.port)
    remembered([{ sessionId: "ses_1", boardId: "b1" }])
    const linked = {
      ...drawing,
      shapes: [{ id: "go", kind: "rect", x: 10, y: 10, w: 200, h: 100, text: "the ledger", link: { to: { session: "ses_2", board: "ledger" } } }] as readonly BoardShape[],
    }
    const ledgerWorker: TendBoardSession = { ...other(), conversation: { ...other().conversation!, boards: { ledger: { name: "Ledger", revision: 1, shapes: [] } } } }
    const view = render(<DetachedBoardWindow client={createFakeTendClient(ready([worker(linked), ledgerWorker]))} windowId="w1" />)
    fireEvent.click(await view.findByRole("button", { name: "Go to Ledger" }), { metaKey: true })
    await waitFor(() => expect(shell.carried.map((intent) => intent.ref)).toEqual([{ holder: { session: "ses_2" }, board: "ledger" }]))
    expect(shell.carried[0]?.from).toBe("detached-boards-w1")
    expect(view.container.querySelector("[data-board-owner]")?.getAttribute("data-board-owner")).toBe("ses_1")
  })
})
