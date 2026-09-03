import "./test-dom"

import { afterEach, describe, expect, test } from "bun:test"
import { cleanup, render } from "@testing-library/react"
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
const mount = (sessions: ReturnType<typeof aWorker>[]) =>
  render(
    <TendViewProvider runtime={{ context: boardContext(sessions), titleId: "workers-title" }}>
      <WorkersView draw={null} sessions={sessions} frame={null} stage={stage} dispatch={async () => ({})} />
    </TendViewProvider>,
  )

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

  test("with no project anywhere, the plain list stands — no noise plate", () => {
    const view = mount([aWorker("w-2", "TEN-9 · Loose end", {})])
    expect(view.container.querySelector("[data-plate]")).toBeNull()
    expect(view.getByRole("button", { name: /^TEN-9 · Loose end/ })).toBeDefined()
  })
})
