import { presentFixtureStation } from "../../../../tooling/visual/src/presentation-fixtures"

import { afterEach, describe, expect, test } from "bun:test"
import { act, cleanup, fireEvent, render, waitFor, within, type RenderResult } from "../../test-support/render"

import type { BoardRecord } from "../../../boards/src/board-geometry"
import type { BoardPatchInput } from "../../../tend/src/index"
import { TendApp } from "../app/App"
import { readBoardPreferences, reloadBoardPreferences } from "../boards/board-preferences"
import { resetViewFailures } from "../stations/view-failures"
import { createFakeTendClient, type TendBoardSession, type TendClientState } from "../../../protocol/src/client"
import { detachedWindowLabel, installDetachedWindowPort, type DetachedSubject, type DetachedWindowPort } from "../boards/own-window"
import { type BoardRef } from "../../../boards/src/board-holder"

afterEach(cleanup)
afterEach(() => {
  installDetachedWindowPort()
  window.localStorage.clear()
  reloadBoardPreferences()
  resetViewFailures()
})

const session = (id: string, displayName: string, boards: Record<string, BoardRecord>): TendBoardSession => ({
  id,
  callsign: `called-${id}`,
  identityRevision: 0,
  displayName,
  alive: true,
  machine: "dev-brian",
  terminal: "zellij",
  mail: { revision: 0, count: 0 },
  card: { station: null, agent: null },
  conversation: { program: "pi", status: "idle", revision: 1, epoch: 1, pendingRequests: 0, asks: { waiting: 0, open: 0 }, boards } as unknown as NonNullable<TendBoardSession["conversation"]>,
})

const index: BoardRecord = {
  name: "Index",
  revision: 1,
  shapes: [
    { id: "row-1", kind: "rect", x: 0, y: 0, w: 160, h: 60, text: "row one", link: { to: { session: "w2", board: "explainer" } } },
    { id: "row-2", kind: "rect", x: 0, y: 100, w: 160, h: 60, text: "row two", link: { to: { station: "workers", board: "queue" } } },
  ],
}
const queue: BoardRecord = { name: "Queue", revision: 1, shapes: [{ id: "q", kind: "rect", x: 0, y: 0, w: 100, h: 40, text: "queued" }] }
const other: BoardRecord = { name: "Other", revision: 1, shapes: [{ id: "o", kind: "rect", x: 0, y: 0, w: 10, h: 10 }] }
const explainer: BoardRecord = { name: "Explainer", revision: 1, shapes: [{ id: "intro", kind: "rect", x: 0, y: 0, w: 100, h: 40, text: "intro" }] }

const worldWith = (leadIndex: BoardRecord): TendClientState => ({
  status: "ready",
  settings: { appearance: "light", stationsDirectory: "/Users/sample/.config/tend/stations" },
  snapshot: {
    revision: 1,
    stations: [
      presentFixtureStation({
        id: "workers",
        title: "Workers",
        updatedRevision: 0,
        draw: null,
        view: null,
        frame: null,
        boards: { queue },
        sessions: [session("w1", "Lead", { index: leadIndex }), session("w2", "Explainer worker", { other, explainer })],
      }),
    ],
    machinePins: [{ stationId: "workers", machineId: "dev-brian", isThisMachine: false, pinned: "dev-brian", declared: "dev-brian" }],
  },
})

const world = () => worldWith(index)

const lead = "d:workers/session:w1"
const explainerTab = "d:workers/session:w2"
const active = () => readBoardPreferences().workspace?.active
const shownBoard = (view: RenderResult, tab: string) => {
  const body = view.container.querySelector<HTMLElement>(`[data-pane-body="${tab}"]`)!
  return within(body).getAllByRole("tab").find((pill) => pill.getAttribute("aria-selected") === "true")?.textContent
}
const altArrow = (key: "ArrowLeft" | "ArrowRight") =>
  act(() => {
    fireEvent.keyDown(document.body, { key, altKey: true })
  })

const opened = () => {
  window.localStorage.setItem("tend.board", JSON.stringify({ workspace: { active: lead, tree: { kind: "tile", tabs: [lead], active: lead } } }))
  reloadBoardPreferences()
}

const windowShell = () => {
  const opened: DetachedSubject[] = []
  const told: { label: string; boards: readonly BoardRef[] }[] = []
  const closedListeners = new Set<(label: string) => void>()
  const quiet = async () => () => {}
  const port: DetachedWindowPort = {
    open: async (subject) => {
      opened.push(subject)
    },
    onClosed: async (listener) => {
      closedListeners.add(listener)
      return () => closedListeners.delete(listener)
    },
    closeThis: async () => {},
    setTitle: async () => {},
    frames: async () => [],
    tellBoards: async (label, boards) => {
      told.push({ label, boards })
    },
    focus: async () => {},
    onBoards: quiet,
    carryOut: async () => {},
    onCarryOut: quiet,
    openSession: async () => {},
    onOpenSession: quiet,
    monitorName: async () => "Display 2",
    tellMonitor: async () => {},
    onMonitor: quiet,
  }
  installDetachedWindowPort(port)
  return {
    opened,
    told,
    close: (label: string) => {
      for (const listener of closedListeners) listener(label)
    },
  }
}
const windows = () => windowShell().opened

describe("a board link across workers", () => {
  test("⌘ on the arrow opens a conversation's board in its own window and leaves this pane where it is", async () => {
    const opened = windows()
    window.localStorage.setItem("tend.board", JSON.stringify({ workspace: { active: lead, tree: { kind: "tile", tabs: [lead], active: lead } } }))
    reloadBoardPreferences()
    const view = render(<TendApp client={createFakeTendClient(world())} />)
    fireEvent.click(await view.findByRole("button", { name: "Go to Explainer" }, { timeout: 5_000 }), { metaKey: true })
    await waitFor(() => expect(opened.map((subject) => subject.kind === "boards" ? subject.boards : [])).toEqual([[{ holder: { session: "w2" }, board: "explainer" }]]))
    expect(active()).toBe(lead)
  })

  test("to a station's board lands it in this pane in place, and ⌥← brings this conversation's board back", async () => {
    opened()
    const view = render(<TendApp client={createFakeTendClient(world())} />)
    fireEvent.click(await view.findByRole("button", { name: "Go to Queue" }, { timeout: 5_000 }))
    await waitFor(() => expect(shownBoard(view, lead)).toBe("Queue"))
    expect(active()).toBe(lead)
    await altArrow("ArrowLeft")
    await waitFor(() => expect(shownBoard(view, lead)).toBe("Index"))
    await altArrow("ArrowRight")
    await waitFor(() => expect(shownBoard(view, lead)).toBe("Queue"))
  })

  test("⌘ on the arrow opens a station's board in its own window and leaves this pane where it is", async () => {
    const asked = windows()
    opened()
    const view = render(<TendApp client={createFakeTendClient(world())} />)
    fireEvent.click(await view.findByRole("button", { name: "Go to Queue" }, { timeout: 5_000 }), { metaKey: true })
    await waitFor(() => expect(asked.map((subject) => subject.kind === "boards" ? subject.boards : [])).toEqual([[{ holder: { station: "workers" }, board: "queue" }]]))
    expect(active()).toBe(lead)
    expect(shownBoard(view, lead)).toBe("Index")
  })

  test("Open in window on the island of a box linked to a station's board opens it in its own window and leaves this pane where it is", async () => {
    const asked = windows()
    opened()
    const view = render(<TendApp client={createFakeTendClient(worldWith({ ...index, selection: ["row-2"] }))} />)
    fireEvent.click(await view.findByRole("button", { name: "Open in window" }, { timeout: 5_000 }))
    await waitFor(() => expect(asked.map((subject) => subject.kind === "boards" ? subject.boards : [])).toEqual([[{ holder: { station: "workers" }, board: "queue" }]]))
    expect(active()).toBe(lead)
    expect(shownBoard(view, lead)).toBe("Index")
  })

  test("a station's board landed in this pane carries out from its menu into the same dock a conversation's sheet leaves; the dock brings it back, and a closed window gives it back too", async () => {
    const shell = windowShell()
    opened()
    const view = render(<TendApp client={createFakeTendClient(world())} />)
    fireEvent.click(await view.findByRole("button", { name: "Go to Queue" }, { timeout: 5_000 }))
    await waitFor(() => expect(shownBoard(view, lead)).toBe("Queue"))
    fireEvent.click(view.getByRole("button", { name: "Board menu · Queue" }))
    fireEvent.click(view.getByRole("menuitem", { name: "Open in a window" }))
    await waitFor(() => expect(shell.opened).toHaveLength(1))
    const subject = shell.opened[0]!
    expect(subject).toEqual({ kind: "boards", id: expect.any(String), boards: [{ holder: { station: "workers" }, board: "queue" }] })
    const dock = await view.findByRole("button", { name: "Bring back" })
    fireEvent.click(dock)
    await waitFor(() => expect(shell.told).toEqual([{ label: detachedWindowLabel(subject), boards: [] }]))
    expect(readBoardPreferences().detached).toBeUndefined()
    await waitFor(() => expect(shownBoard(view, lead)).toBe("Queue"))

    fireEvent.click(view.getByRole("button", { name: "Board menu · Queue" }))
    fireEvent.click(view.getByRole("menuitem", { name: "Open in a window" }))
    await waitFor(() => expect(shell.opened).toHaveLength(2))
    await waitFor(() => expect(view.queryByRole("button", { name: "Bring back" })).not.toBeNull())
    shell.close(detachedWindowLabel(shell.opened[1]!))
    await waitFor(() => expect(readBoardPreferences().detached).toBeUndefined())
    await waitFor(() => expect(shownBoard(view, lead)).toBe("Queue"))
    expect(readBoardPreferences().closedBoardSessionIds.size).toBe(0)
  })

  test("lands the other worker's board in this pane, and ⌥← / ⌥→ walk back and forward across workers", async () => {
    window.localStorage.setItem("tend.board", JSON.stringify({ workspace: { active: lead, tree: { kind: "tile", tabs: [lead], active: lead } } }))
    reloadBoardPreferences()
    const patches: BoardPatchInput[] = []
    const client = createFakeTendClient(world(), {
      patchBoard: (input) => {
        patches.push(input)
        return Promise.resolve()
      },
    })
    const view = render(<TendApp client={client} />)
    const go = await view.findByRole("button", { name: "Go to Explainer" }, { timeout: 5_000 })
    fireEvent.click(go)
    await waitFor(() => expect(active()).toBe(explainerTab))
    await waitFor(() => expect(shownBoard(view, explainerTab)).toBe("Explainer"))
    expect(patches.filter((patch) => patch.ops.some((op) => op.op === "select"))).toEqual([])

    await altArrow("ArrowLeft")
    await waitFor(() => expect(active()).toBe(lead))
    expect(shownBoard(view, lead)).toBe("Index")

    await altArrow("ArrowRight")
    await waitFor(() => expect(active()).toBe(explainerTab))
    expect(shownBoard(view, explainerTab)).toBe("Explainer")
  })

  const split = (right: readonly string[]) => {
    window.localStorage.setItem("tend.board", JSON.stringify({
      workspace: {
        active: lead,
        tree: {
          kind: "split",
          direction: "row",
          children: [
            { node: { kind: "tile", tabs: [lead], active: lead }, ratio: 1 },
            { node: { kind: "tile", tabs: right, active: explainerTab }, ratio: 1 },
          ],
        },
      },
    }))
    reloadBoardPreferences()
  }
  const tilesOf = () => {
    const tree = readBoardPreferences().workspace?.tree
    if (tree?.kind !== "split") return [tree === undefined ? [] : (tree as { tabs: readonly string[] }).tabs]
    return tree.children.map((child) => (child.node as { tabs: readonly string[] }).tabs)
  }

  test("to a conversation open in another pane, moves it into this pane, lands there, and ⌥← walks this pane back", async () => {
    split(["workers", explainerTab])
    const view = render(<TendApp client={createFakeTendClient(world())} />)
    fireEvent.click(await view.findByRole("button", { name: "Go to Explainer" }, { timeout: 5_000 }))
    await waitFor(() => expect(tilesOf()).toEqual([[lead, explainerTab], ["workers"]]))
    await waitFor(() => expect(shownBoard(view, explainerTab)).toBe("Explainer"))
    expect(active()).toBe(explainerTab)

    await altArrow("ArrowLeft")
    await waitFor(() => expect(active()).toBe(lead))
    expect(shownBoard(view, lead)).toBe("Index")
    expect(tilesOf()).toEqual([[lead, explainerTab], ["workers"]])
  })

  test("to a conversation that was alone in another pane, the panes fold to one and the landing and trail follow", async () => {
    split([explainerTab])
    const view = render(<TendApp client={createFakeTendClient(world())} />)
    fireEvent.click(await view.findByRole("button", { name: "Go to Explainer" }, { timeout: 5_000 }))
    await waitFor(() => expect(tilesOf()).toEqual([[lead, explainerTab]]))
    await waitFor(() => expect(shownBoard(view, explainerTab)).toBe("Explainer"))

    await altArrow("ArrowLeft")
    await waitFor(() => expect(active()).toBe(lead))
    expect(shownBoard(view, lead)).toBe("Index")
  })
})
