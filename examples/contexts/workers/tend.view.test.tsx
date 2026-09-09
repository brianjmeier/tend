import "./test-dom"

import { afterEach, describe, expect, test } from "bun:test"
import { cleanup, render, within } from "@testing-library/react"
import { TendViewProvider, type TendBoardContext } from "tend/kit"

import WorkersView from "./tend.view"
import type { WorkerCard } from "./types"

afterEach(cleanup)

const boardContext = (sessions: TendBoardContext["sessions"]): TendBoardContext => ({
  id: "workers",
  title: "Workers",
  updatedRevision: 0,
  draw: null,
  view: null,
  pendingVersion: null,
  sessions,
  frame: null,
})

const aWorker = (id: string, displayName: string, card: WorkerCard) => ({
  id,
  displayName,
  alive: true,
  machine: "local",
  terminal: "zellij",
  mail: { revision: 0, count: 0 },
  card: { context: card, agent: null },
})

const stage = { key: null, open: () => {}, close: () => {}, openSession: () => {} }
const viewOf = (sessions: ReturnType<typeof aWorker>[], presentation?: TendBoardContext["presentation"], now?: number) => (
  <TendViewProvider
    runtime={{
      context: { ...boardContext(sessions), ...(presentation === undefined ? {} : { presentation }) },
      titleId: "workers-title",
      ...(now === undefined ? {} : { now }),
    }}
  >
    <WorkersView draw={null} sessions={sessions} frame={null} stage={stage} dispatch={async () => ({})} />
  </TendViewProvider>
)
const mount = (sessions: ReturnType<typeof aWorker>[], presentation?: TendBoardContext["presentation"]) =>
  render(viewOf(sessions, presentation))

describe("the Workers view", () => {
  test("shows its empty state", () => {
    expect(mount([]).getByText("No assigned tickets")).toBeDefined()
  })

  test("workers file under their project's plate, the projectless last", () => {
    const view = mount([
      aWorker("w-1", "TEN-15 · Ship workers", { project: "Canvas", tone: "active" }),
      aWorker("w-2", "TEN-9 · Loose end", {}),
    ])
    const plates = [...view.container.querySelectorAll("[data-plate]")].map((plate) => plate.getAttribute("data-plate"))
    expect(plates).toEqual(["Canvas", "No project"])
    expect(view.getByRole("button", { name: /^TEN-15 · Ship workers/ })).toBeDefined()
    expect(view.container.querySelector("[data-plate='No project']")?.textContent).toContain("TEN-9 · Loose end")
  })

  /* Ledger 119 (a) / 280: one rule on the whole screen — 'N inside' counts
     the LIVE children; a returned one has left the tree. */
  test("'N inside' counts the live children only; a returned one stands as its own row and its plate counts it", () => {
    const extract = aWorker("w-1", "Extract Sprint", { project: "Canvas" })
    const rank = { ...aWorker("w-2", "rank worker", { project: "Canvas" }), parentId: "w-1" }
    const deadline = { ...aWorker("w-3", "deadline worker", { project: "Canvas" }), parentId: "w-1" }
    const spike = { ...aWorker("w-4", "spike worker", { project: "Canvas" }), parentId: "w-1", alive: false }
    const view = mount([extract, rank, deadline, spike], {
      relatedSessions: [
        { id: "s-rank", parent: "w-1", sessionId: "w-2", title: "rank", state: "working", live: true },
        { id: "s-deadline", parent: "w-1", sessionId: "w-3", title: "deadline", state: "working", live: true },
        { id: "s-spike", parent: "w-1", sessionId: "w-4", title: "spike", state: "returned", live: false },
      ],
    })
    expect(view.getByText("2 inside")).toBeDefined()
    expect(view.queryByText("3 inside")).toBeNull()
    /* Two live children ride under Extract; the returned one is a row of
       the plate, so the plate counts Extract and spike — not the two. */
    const plate = view.container.querySelector("[data-plate='Canvas']")!
    expect(within(plate as HTMLElement).getByRole("button", { name: /^Canvas/ }).textContent).toBe("Canvas2")
    expect(view.getByRole("button", { name: /^spike worker/ })).toBeDefined()
  })

  /* Ledger 210 #11: the ages were read off this machine's clock at render,
     so an idle board's '2m' stayed '2m'. The shell's one minute clock
     reaches an authored view as `now` on the runtime. */
  test("a row's age moves when the shell's clock ticks", () => {
    const start = Date.parse("2026-09-09T12:00:00Z")
    const worker = { ...aWorker("w-1", "Extract Sprint", {}), createdAt: new Date(start - 120_000).toISOString() }
    const view = render(viewOf([worker], undefined, start))
    expect(view.getByText("2m")).toBeDefined()
    view.rerender(viewOf([worker], undefined, start + 60_000))
    expect(view.getByText("3m")).toBeDefined()
  })

  test("with no project anywhere, the plain list stands — no noise plate", () => {
    const view = mount([aWorker("w-2", "TEN-9 · Loose end", {})])
    expect(view.container.querySelector("[data-plate]")).toBeNull()
    expect(view.getByRole("button", { name: /^TEN-9 · Loose end/ })).toBeDefined()
  })
})
