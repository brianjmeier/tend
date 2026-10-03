import "./test-dom"

import { afterEach, describe, expect, test } from "bun:test"
import { cleanup, fireEvent, render, waitFor, within } from "@ui/test-support/render"
import { useState } from "react"
import { TendViewProvider, type IntakeRequest, type RegionProps, type TendBoardStation } from "tend/kit"

import WorkersView, { present } from "./tend.view"
import type { WorkerCard } from "./types"

afterEach(cleanup)

const boardStation = (sessions: TendBoardStation["sessions"]): TendBoardStation => ({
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
  card: { station: card, agent: null },
})

const stage = { key: null, open: () => {}, close: () => {}, openSession: () => {} }
const viewOf = (sessions: ReturnType<typeof aWorker>[], presentation?: TendBoardStation["presentation"], now?: number) => (
  <TendViewProvider
    runtime={{
      station: { ...boardStation(sessions), ...(presentation === undefined ? {} : { presentation }) },
      titleId: "workers-title",
      now: 0,
      ...(now === undefined ? {} : { now }),
    }}
  >
    <WorkersView draw={null} sessions={sessions} frame={null} stage={stage} dispatch={async () => ({})} />
  </TendViewProvider>
)
const mount = (sessions: ReturnType<typeof aWorker>[], presentation?: TendBoardStation["presentation"]) =>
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

/* WB-01: the shell's Delegate… on a whiteboard shape (and ⌘K's New worker…)
   asks this page for its intake with a prefill. The view's intake is a
   kit `RegionIntake` in the shell's title slot; the harness lends one. */
function Harness({
  intakeRequest,
  dispatch,
  consumed,
}: {
  readonly intakeRequest?: IntakeRequest
  readonly dispatch: RegionProps["dispatch"]
  readonly consumed?: () => void
}) {
  const [host, setHost] = useState<HTMLElement | null>(null)
  return (
    <TendViewProvider
      runtime={{
        station: boardStation([]),
        titleId: "workers-title",
        now: 0,
        titleActions: host,
        addsSessions: true,
        ...(intakeRequest === undefined ? {} : { intakeRequest }),
        ...(consumed === undefined ? {} : { consumeIntake: consumed }),
      }}
    >
      <span data-title-actions-for="workers" ref={setHost} />
      <WorkersView draw={null} sessions={[]} frame={null} stage={stage} dispatch={dispatch} />
    </TendViewProvider>
  )
}

const recorder = (answer: () => Promise<object> = async () => ({ id: "sess-new" })) => {
  const calls: Array<{ action: string; input: object }> = []
  return { calls, dispatch: async (action: string, input: object) => { calls.push({ action, input }); return answer() } }
}

describe("the Workers intake", () => {
  const link = { session: "sess-owner", board: "plan", shape: "deliver" }

  test("Delegate… from a shape opens the intake on the box's words and dispatches goal and link exactly", async () => {
    const { calls, dispatch } = recorder()
    let consumed = 0
    const boardIntake = present({ draw: null, sessions: [], now: 0 }).boardIntake!
    const prefill = boardIntake({ session: link.session, board: link.board, shape: { id: link.shape, kind: "rect", x: 0, y: 0, w: 120, h: 80, text: "  Deliver the diff  " } }) as NonNullable<IntakeRequest["prefill"]>
    expect(prefill).toEqual({ prompt: "Deliver the diff", link })
    expect(boardIntake({ session: link.session, board: link.board, shape: { id: "empty", kind: "rect", x: 0, y: 0, w: 120, h: 80, text: "  " } })).toEqual({ link: { ...link, shape: "empty" } })
    const view = render(<Harness intakeRequest={{ id: 1, prefill }} dispatch={dispatch} consumed={() => { consumed++ }} />)

    const goal = view.getByRole("textbox", { name: "Goal" }) as HTMLTextAreaElement
    expect(goal.value).toBe("Deliver the diff")
    expect(view.container.querySelector("[data-intake-link='deliver']")?.textContent).toContain("plan")
    expect(consumed).toBe(1)

    fireEvent.input(goal, { target: { value: "Deliver the diff, then report" } })
    fireEvent.click(view.getByRole("button", { name: "Start" }))
    await waitFor(() => expect(calls).toHaveLength(1))
    expect(calls).toEqual([{ action: "delegate", input: { goal: "Deliver the diff, then report", link } }])

    /* The link was that request's alone: the next + carries none. */
    await waitFor(() => expect(view.queryByRole("dialog")).toBeNull())
    fireEvent.click(view.getByRole("button", { name: "New worker" }))
    expect((view.getByRole("textbox", { name: "Goal" }) as HTMLTextAreaElement).value).toBe("")
    expect(view.container.querySelector("[data-intake-link]")).toBeNull()
  })

  test("⌘K's request carries no shape: the goal alone is dispatched, and a refusal prints in the card", async () => {
    const answers: Array<() => Promise<object>> = [() => Promise.reject(new Error('The board "plan" holds no shape "ghost".'))]
    const { calls, dispatch } = recorder(() => answers.shift()!())
    const view = render(<Harness intakeRequest={{ id: 1 }} dispatch={dispatch} />)

    expect((view.getByRole("button", { name: "Start" }) as HTMLButtonElement).disabled).toBe(true)
    fireEvent.input(view.getByRole("textbox", { name: "Goal" }), { target: { value: " Fix the build " } })
    fireEvent.click(view.getByRole("button", { name: "Start" }))
    await waitFor(() => expect(view.getByText('The board "plan" holds no shape "ghost".')).toBeDefined())
    expect(calls).toEqual([{ action: "delegate", input: { goal: "Fix the build" } }])
  })

  test("renders no + where the shell lends no title slot, and the roster still stands", () => {
    const view = mount([])
    expect(view.queryByRole("button", { name: "New worker" })).toBeNull()
    expect(view.getByText("No assigned tickets")).toBeDefined()
  })
})
