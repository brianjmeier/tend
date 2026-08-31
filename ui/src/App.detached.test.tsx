/**
 * Windows of their own: a context tab carried out of the main window, a
 * worker's board the same — and the way back.
 */

import "./test-dom"

import { afterEach, describe, expect, test } from "bun:test"
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react"

import { TendApp } from "./App"
import {
  readBoardPreferences,
  reloadBoardPreferences,
} from "./board-preferences"
import {
  createFakeTendClient,
  type TendBoardContext,
  type TendBoardSession,
  type TendClientState,
} from "./client"
import { DetachedBoardWindow } from "./DetachedBoardWindow"
import {
  detachedWindowLabel,
  installDetachedWindowPort,
  type BoardRef,
  type CarryOutIntent,
  type DetachedSubject,
  type DetachedWindowPort,
  type WindowFrame,
} from "./own-window"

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
  card: { context: null, agent: null },
})

const aContext = (
  id: string,
  title: string,
  sessions: readonly TendBoardSession[] = [],
): TendBoardContext => ({
  id,
  title,
  updatedRevision: 0,
  draw: null,
  view: null,
  pendingVersion: null,
  sessions,
  frame: null,
})

const ready = (contexts: readonly TendBoardContext[]): TendClientState => ({
  status: "ready",
  settings: { appearance: "dark", contextsDirectory: "/tmp/contexts" },
  snapshot: { revision: 1, contexts },
})

const threeContexts = () =>
  ready([
    aContext("workers", "Workers"),
    aContext("reviewers", "Reviewers"),
    aContext("planner", "Planner"),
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

describe("a context's own window", () => {
  test("shows that context alone — one tab, nothing to close or add, and the way back", () => {
    const shell = aWindowShell()
    installDetachedWindowPort(shell.port)
    gathered(["workers", "reviewers", "planner"])
    const view = render(
      <TendApp
        client={createFakeTendClient(threeContexts())}
        detached={{ kind: "context", contextId: "reviewers" }}
      />,
    )

    expect(tabIds(view.container)).toEqual(["reviewers"])
    expect(view.queryByRole("button", { name: "Close Reviewers" })).toBeNull()
    expect(view.queryByRole("button", { name: "Add a context" })).toBeNull()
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
})

describe("carrying a tab out", () => {
  test("a tab let go past the window's edge becomes a window at the drop", async () => {
    const shell = aWindowShell()
    installDetachedWindowPort(shell.port)
    gathered(["workers", "reviewers", "planner"])
    const view = render(<TendApp client={createFakeTendClient(threeContexts())} />)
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
      subject: { kind: "context", contextId: "reviewers" },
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
          subject: { kind: "context", contextId: "reviewers" },
          frame: { x: 10, y: 10, width: 960, height: 720 },
        },
      ],
    })
    const view = render(<TendApp client={createFakeTendClient(threeContexts())} />)
    /* Remembered from the last run: reopened at boot. */
    await waitFor(() => expect(shell.opened).toHaveLength(1))
    expect(tabIds(view.container)).toEqual(["workers", "planner"])

    shell.close("detached-context-reviewers")

    await waitFor(() => expect(tabIds(view.container)).toEqual(["workers", "planner", "reviewers"]))
    expect(readBoardPreferences().detached).toBeUndefined()
    expect(readBoardPreferences().workspace?.active).toBe("reviewers")
  })

  test("a remembered window whose context is gone is forgotten, not opened", async () => {
    const shell = aWindowShell()
    installDetachedWindowPort(shell.port)
    gathered(["workers"], {
      detached: [
        {
          subject: { kind: "context", contextId: "vanished" },
          frame: { x: 10, y: 10, width: 960, height: 720 },
        },
      ],
    })
    render(<TendApp client={createFakeTendClient(ready([aContext("workers", "Workers")]))} />)

    await waitFor(() => expect(readBoardPreferences().detached).toBeUndefined())
    expect(shell.opened).toHaveLength(0)
  })

  test("without a shell to give windows, the tab's menu is not offered", () => {
    gathered(["workers", "reviewers"])
    const view = render(<TendApp client={createFakeTendClient(threeContexts())} />)

    fireEvent.contextMenu(
      view.container.querySelector('[data-workspace-tab-id="reviewers"]') as HTMLElement,
    )
    expect(view.queryByRole("menuitem", { name: /Detach to a window/ })).toBeNull()
  })
})

describe("a worker's board in its own window", () => {
  const drawing = {
    id: "b1",
    name: "print layout",
    revision: 3,
    shapes: [
      { id: "s1", kind: "rect", x: 10, y: 10, w: 120, h: 60, text: "composer foot" },
    ],
  }
  const b1 = { sessionId: "ses_1", boardId: "b1" } as const
  const b2 = { sessionId: "ses_1", boardId: "b2" } as const
  const c1 = { sessionId: "ses_2", boardId: "c1" } as const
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
  const twoBoards = (): TendBoardSession => ({
    ...worker(),
    conversation: {
      ...worker().conversation!,
      boards: { b1: drawing as never, b2: { ...drawing, id: "b2", name: "second" } as never },
    },
  })
  const otherWorker = (): TendBoardSession => ({
    ...aSession("ses_2", "the ledger"),
    conversation: {
      ...worker().conversation!,
      boards: { c1: { ...drawing, id: "c1", name: "notes" } as never },
    },
  })
  const windowOf = (id: string, boards: readonly BoardRef[]) =>
    boardLeftAs({
      collapsed: [],
      orders: {},
      detached: [{ subject: { kind: "boards", id, boards }, frame: { x: 0, y: 0, width: 900, height: 640 } }],
    })
  const carryOut = async (
    view: ReturnType<typeof render>,
    name: string,
    pointerId: number,
    screen: { x: number; y: number },
  ) => {
    const tab = await view.findByRole("tab", { name })
    fireEvent.pointerDown(tab, { pointerId, button: 0, clientX: 120, clientY: 90 })
    fireEvent.pointerMove(tab, { pointerId, clientX: 160, clientY: 120 })
    fireEvent.pointerUp(tab, {
      pointerId,
      clientX: 2000,
      clientY: 120,
      screenX: screen.x,
      screenY: screen.y,
    })
  }

  test("draws the board it holds, named in the bar, with the way back", () => {
    const shell = aWindowShell()
    installDetachedWindowPort(shell.port)
    windowOf("w1", [b1])
    const client = createFakeTendClient(ready([aContext("workers", "Workers", [worker()])]))
    const view = render(<DetachedBoardWindow client={client} windowId="w1" />)

    expect(view.getByText("the chat prints")).toBeDefined()
    /* Whose board: the worker, its context, its machine — and the window
       named after the board and the worker. */
    expect(view.getByText("Workers")).toBeDefined()
    expect(view.container.querySelector('[data-machine="local"]')?.textContent).toBe("local")
    expect(shell.titles).toEqual(["print layout — the chat prints"])
    expect(view.getByRole("region", { name: "Board" })).toBeDefined()
    expect(view.getByRole("tab", { name: "print layout" }).getAttribute("aria-selected")).toBe("true")
    /* No press carries the board out of its own window, and nothing here
       says "detach" — the gesture is the whole affordance. */
    expect(view.container.textContent).not.toMatch(/detach/i)
    fireEvent.click(view.getByRole("button", { name: "Return to the session" }))
    expect(shell.closedThis()).toBe(1)
  })

  test("a board tab let go past the window's edge is carried out at the drop", async () => {
    const shell = aWindowShell()
    installDetachedWindowPort(shell.port)
    gathered(["workers"])
    const client = createFakeTendClient(ready([aContext("workers", "Workers", [worker()])]))
    const view = render(<TendApp client={client} />)
    fireEvent.click(await view.findByRole("button", { name: /^Open the chat prints/ }))
    const tab = await view.findByRole("tab", { name: "print layout" })

    fireEvent.pointerDown(tab, { pointerId: 4, button: 0, clientX: 120, clientY: 90 })
    fireEvent.pointerMove(tab, { pointerId: 4, clientX: 160, clientY: 120 })
    expect(view.container.querySelector("[data-board-tab-ghost]")).not.toBeNull()
    fireEvent.pointerUp(tab, {
      pointerId: 4,
      clientX: 2000,
      clientY: 120,
      screenX: 2400,
      screenY: 300,
    })

    await waitFor(() => expect(shell.opened).toHaveLength(1))
    expect(shell.opened[0]).toEqual({
      subject: { kind: "boards", id: expect.any(String), boards: [b1] },
      frame: { x: 2400, y: 300, width: 900, height: 640 },
    })
    expect(view.container.querySelector("[data-board-tab-ghost]")).toBeNull()
    expect(readBoardPreferences().detached?.[0]?.subject).toEqual(shell.opened[0]!.subject)
    /* Carrying a board out puts the main workspace away. The one pen is
       how it comes back; closing the detached window does not move it. */
    expect(view.queryByRole("region", { name: "Board" })).toBeNull()
    expect(view.getByRole("button", { name: "Open board" }).querySelector(".lucide-pen-tool")).not.toBeNull()
    expect(view.getByRole("button", { name: "print layout — the chat prints in its own window" })).toBeDefined()

    shell.close(detachedWindowLabel(shell.opened[0]!.subject))
    await waitFor(() => expect(readBoardPreferences().detached).toBeUndefined())
    expect(view.queryByRole("region", { name: "Board" })).toBeNull()
    fireEvent.click(view.getByRole("button", { name: "Open board" }))
    expect(view.getByRole("tab", { name: "print layout" })).toBeDefined()
  })

  test("two boards of one worker carried out apart are two windows, each marked by its board", async () => {
    const shell = aWindowShell()
    installDetachedWindowPort(shell.port)
    gathered(["workers"])
    const client = createFakeTendClient(ready([aContext("workers", "Workers", [twoBoards()])]))
    const view = render(<TendApp client={client} />)
    fireEvent.click(await view.findByRole("button", { name: /^Open the chat prints/ }))
    await carryOut(view, "print layout", 5, { x: 2400, y: 300 })
    await waitFor(() => expect(shell.opened).toHaveLength(1))
    fireEvent.click(view.getByRole("button", { name: "Open board" }))
    await carryOut(view, "second", 6, { x: 4000, y: 300 })
    await waitFor(() => expect(shell.opened).toHaveLength(2))
    expect(shell.opened.map((entry) => entry.subject.kind === "boards" && entry.subject.boards)).toEqual([[b1], [b2]])
    const [first, second] = shell.opened.map((entry) => entry.subject)
    expect(first).not.toEqual(second)
    expect(readBoardPreferences().detached?.map((entry) => entry.subject)).toEqual([first, second])
    expect(await view.findByRole("button", { name: "second — the chat prints in its own window" })).toBeDefined()
    expect(view.getByRole("button", { name: "print layout — the chat prints in its own window" })).toBeDefined()
  })

  test("a board tab let go inside a standing board window joins it", async () => {
    const shell = aWindowShell()
    installDetachedWindowPort(shell.port)
    gathered(["workers"])
    const client = createFakeTendClient(ready([aContext("workers", "Workers", [twoBoards()])]))
    const view = render(<TendApp client={client} />)
    fireEvent.click(await view.findByRole("button", { name: /^Open the chat prints/ }))
    await carryOut(view, "print layout", 5, { x: 2400, y: 300 })
    await waitFor(() => expect(shell.opened).toHaveLength(1))
    fireEvent.click(view.getByRole("button", { name: "Open board" }))
    const standing = shell.opened[0]!
    shell.standAt([{ label: detachedWindowLabel(standing.subject), frame: standing.frame }])
    await carryOut(view, "second", 6, { x: 2500, y: 400 })
    await waitFor(() => expect(shell.told).toHaveLength(1))
    expect(shell.opened).toHaveLength(1)
    expect(shell.told[0]).toEqual({ label: detachedWindowLabel(standing.subject), boards: [b1, b2] })
    expect(readBoardPreferences().detached?.[0]?.subject).toEqual({
      kind: "boards",
      id: (standing.subject as { id: string }).id,
      boards: [b1, b2],
    })
    expect(await view.findByRole("button", { name: "print layout +1 — the chat prints in its own window" })).toBeDefined()
  })

  test("a board window asking to carry a tab out is answered: it leaves, and lands in a window of its own", async () => {
    const shell = aWindowShell()
    installDetachedWindowPort(shell.port)
    gathered(["workers"])
    boardLeftAs({
      collapsed: [],
      orders: {},
      workspace: { active: "workers", tree: { kind: "tile", tabs: ["workers"], active: "workers" } },
      detached: [
        { subject: { kind: "boards", id: "w1", boards: [b1, c1] }, frame: { x: 0, y: 0, width: 900, height: 640 } },
      ],
    })
    const client = createFakeTendClient(
      ready([aContext("workers", "Workers", [twoBoards(), otherWorker()])]),
    )
    const view = render(<TendApp client={client} />)
    /* At boot the remembered window reopens where it stood. */
    await waitFor(() => expect(shell.opened).toHaveLength(1))
    expect(shell.opened[0]!.subject).toEqual({ kind: "boards", id: "w1", boards: [b1, c1] })
    shell.ask({ from: "detached-boards-w1", ref: c1, screen: { x: 3000, y: 100 } })
    await waitFor(() => expect(shell.opened).toHaveLength(2))
    expect(shell.told).toEqual([{ label: "detached-boards-w1", boards: [b1] }])
    expect(shell.opened[1]!.subject).toEqual({ kind: "boards", id: expect.any(String), boards: [c1] })
    expect(shell.opened[1]!.frame).toEqual({ x: 3000, y: 100, width: 900, height: 640 })
    /* The last board leaving empties the window: told so, it closes. */
    shell.ask({ from: "detached-boards-w1", ref: b1, screen: { x: 5000, y: 100 } })
    await waitFor(() => expect(shell.told).toHaveLength(2))
    expect(shell.told[1]).toEqual({ label: "detached-boards-w1", boards: [] })
    expect(readBoardPreferences().detached?.map((entry) => entry.subject.kind === "boards" && entry.subject.boards)).toEqual([[c1], [b1]])
    expect(view.container.querySelector("[data-board-tab-ghost]")).toBeNull()
  })

  test("a window of two workers' boards names each tab's worker, and follows the bar to the active one", async () => {
    const shell = aWindowShell()
    installDetachedWindowPort(shell.port)
    windowOf("w1", [b1, c1])
    const client = createFakeTendClient(
      ready([aContext("workers", "Workers", [worker(), otherWorker()])]),
    )
    const view = render(<DetachedBoardWindow client={client} windowId="w1" />)
    expect(view.getByRole("tab", { name: "print layout · the chat prints" })).toBeDefined()
    fireEvent.click(view.getByRole("tab", { name: "notes · the ledger" }))
    await waitFor(() => expect(shell.titles.at(-1)).toBe("notes — the ledger"))
    expect(view.container.querySelector("[data-board-owner]")?.getAttribute("data-board-owner")).toBe("ses_2")
    /* Told it holds one board of one worker, the strip drops the worker's
       name; told it holds none, it closes. */
    shell.tell([c1])
    await waitFor(() => expect(view.getByRole("tab", { name: "notes" })).toBeDefined())
    shell.tell([])
    await waitFor(() => expect(shell.closedThis()).toBe(1))
  })

  test("a tab dragged out of a board window past its edge asks the main window to carry it", async () => {
    const shell = aWindowShell()
    installDetachedWindowPort(shell.port)
    windowOf("w1", [b1, b2])
    const client = createFakeTendClient(ready([aContext("workers", "Workers", [twoBoards()])]))
    const view = render(<DetachedBoardWindow client={client} windowId="w1" />)
    const tab = view.getByRole("tab", { name: "second" })
    fireEvent.pointerDown(tab, { pointerId: 7, button: 0, clientX: 120, clientY: 90 })
    fireEvent.pointerMove(tab, { pointerId: 7, clientX: 160, clientY: 120 })
    expect(view.container.querySelector("[data-board-tab-ghost]")?.textContent).toBe("second")
    fireEvent.pointerUp(tab, { pointerId: 7, clientX: -10, clientY: 120, screenX: -400, screenY: 300 })
    await waitFor(() => expect(shell.asked).toHaveLength(1))
    expect(shell.asked[0]).toEqual({ from: "", ref: b2, screen: { x: -400, y: 300 } })
    expect(view.container.querySelector("[data-board-tab-ghost]")).toBeNull()
    /* Let go inside its own window, a tab just stays. */
    fireEvent.pointerDown(tab, { pointerId: 8, button: 0, clientX: 120, clientY: 90 })
    fireEvent.pointerMove(tab, { pointerId: 8, clientX: 160, clientY: 120 })
    fireEvent.pointerUp(tab, { pointerId: 8, clientX: 300, clientY: 120, screenX: 300, screenY: 120 })
    expect(shell.asked).toHaveLength(1)
  })

  test("says so when the session has left the board", () => {
    windowOf("w9", [{ sessionId: "ses_gone", boardId: "b1" }])
    const client = createFakeTendClient(ready([aContext("workers", "Workers")]))
    const view = render(<DetachedBoardWindow client={client} windowId="w9" />)
    expect(view.getByText("This session left the board.")).toBeDefined()
  })
})
