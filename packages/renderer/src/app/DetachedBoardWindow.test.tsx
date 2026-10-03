/**
 * The sheet in a window of its own (h4): one session, its strip, the sheet
 * beside the narrow chat, Bring back and × — and the ways it belongs to
 * the main window: a linked card opens there, the display is reported,
 * a session that leaves takes the window with it.
 */

import "../../test-support/test-dom"

import { afterEach, describe, expect, test } from "bun:test"
import { cleanup, fireEvent, render, waitFor } from "../../test-support/render"

import { fitCamera } from "../boards/BoardCanvas"
import { reloadBoardPreferences } from "../boards/board-preferences"
import type { BoardShape } from "../../../boards/src/board-geometry"
import { createFakeTendClient, type TendBoardStation, type TendBoardSession, type TendClientState } from "../../../protocol/src/client"
import { DetachedBoardWindow } from "./DetachedBoardWindow"
import { installDetachedWindowPort, type BoardRef, type DetachedWindowPort } from "../boards/own-window"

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
/* A file card an agent drew (DK-04): it names a file on the Worker's
   machine, and the only place Tend can show a file is a desk. */
const fileCard: BoardShape = { id: "s3", kind: "file", x: 10, y: 200, w: 200, h: 40, source: { machine: "brian@local", root: "tend", path: "apps/focus.ts" } }
const worker = (board: typeof drawing = drawing): TendBoardSession => ({
  ...aSession("ses_1", "tend:abc · the chat prints"),
  conversation: { program: "pi", status: "running", revision: 1, epoch: 1, pendingRequests: 0, boards: { b1: board as never } },
})
const other = (): TendBoardSession => ({
  ...aSession("ses_2", "rank worker"),
  conversation: { program: "pi", status: "running", revision: 1, epoch: 1, pendingRequests: 0 },
})
const aStation = (sessions: readonly TendBoardSession[]): TendBoardStation => ({
  id: "workers",
  title: "Workers",
  updatedRevision: 0,
  draw: null,
  view: null,
  pendingVersion: null,
  sessions,
  frame: null,
})
const ready = (sessions: readonly TendBoardSession[]): TendClientState => ({
  status: "ready",
  settings: { appearance: "light", stationsDirectory: "/tmp/stations" },
  snapshot: { revision: 1, stations: [aStation(sessions)] },
})
const remembered = (boards: readonly BoardRef[]) => {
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
    onBoards: async (listener) => {
      boardsListeners.add(listener)
      return () => boardsListeners.delete(listener)
    },
    carryOut: async () => {},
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
    /* The sheet's name stands in the strip and on the boards island alike. */
    await waitFor(() => expect(view.getAllByText("print layout").length).toBeGreaterThanOrEqual(2))
    expect(view.getAllByText("working").length).toBeGreaterThanOrEqual(1)
    expect(view.getByRole("region", { name: "Board" })).toBeDefined()
    expect(view.container.querySelector("[data-sheet-split]")).not.toBeNull()
    await waitFor(() => expect(shell.titles).toEqual(["tend:abc · the chat prints · print layout — Tend"]))
    /* Where it stands, for the main window's dock. */
    await waitFor(() => expect(shell.monitors).toEqual(["Display 2"]))
    fireEvent.click(view.getByRole("button", { name: "Bring back" }))
    expect(shell.closedThis()).toBe(1)
    fireEvent.click(view.getByRole("button", { name: "Close" }))
    expect(shell.closedThis()).toBe(2)
    /* Nothing here says detach. */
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

  test("a file card pressed here brings the Worker's desk forward in the MAIN window — and stops there (Brian, 2026-09-11)", async () => {
    const shell = aPort()
    installDetachedWindowPort(shell.port)
    remembered([{ sessionId: "ses_1", boardId: "b1" }])
    const drawn = { ...drawing, shapes: [...drawing.shapes, fileCard] }
    const view = render(<DetachedBoardWindow client={createFakeTendClient(ready([worker(drawn), other()]))} windowId="w1" />)
    /* The canvas loads on its own beat. */
    await waitFor(() => expect(view.container.querySelector('[data-shape="s3"]')).not.toBeNull())
    /* The open is read at a still release through the sheet's own pointer
       path, the way the canvas's own tests press a card. The fitted camera
       maps a board point to the screen; happy-dom has no pointer capture. */
    const sheet = view.container.querySelector("svg")!
    sheet.setPointerCapture = () => {}
    const camera = fitCamera(drawn.shapes, { width: 800, height: 600 })
    const at = { x: 100 * camera.scale + camera.x, y: 220 * camera.scale + camera.y }
    const card = view.container.querySelector('[data-shape="s3"]')!
    fireEvent.pointerDown(card, { clientX: at.x, clientY: at.y, button: 0, pointerId: 1 })
    fireEvent.pointerUp(card, { clientX: at.x, clientY: at.y, pointerId: 1 })
    /* The OWNING Worker's session — not the card's file, which this window
       has no desk to show; the press lands the person on the desk that
       holds it, one press short of the file, and that is the whole claim. */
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
