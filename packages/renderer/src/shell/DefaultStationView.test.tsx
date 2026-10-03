/**
 * The interior a station gets with no view of its own — and the one rule it
 * must speak: 'N inside' counts the LIVE children (ledger 119 a / 280), so
 * this page and the sidebar beside it never print two different rules on one
 * screen. The rows' ages move with the shell's clock (ledger 210 #11).
 */

import "../../test-support/test-dom"

import { afterEach, describe, expect, test } from "bun:test"
import { act, cleanup, fireEvent, render } from "../../test-support/render"

import { presentFixtureStation } from "../../../../tooling/visual/src/presentation-fixtures"
import { TendViewProvider, type RegionStage } from "../../../kit/src/index"
import type { TendBoardStation, TendBoardSession } from "../../../protocol/src/client"
import { ClockContext, makeMinuteClock, MINUTE_MS } from "./clock"
import { DefaultStationView } from "./DefaultStationView"
import { manualTimers } from "./manual-timers.test-support"

afterEach(cleanup)

const START = Date.parse("2026-09-09T12:00:00Z")

const session = (id: string, displayName: string, extra: Partial<TendBoardSession> = {}): TendBoardSession => ({
  id,
  displayName,
  alive: true,
  machine: "local",
  terminal: "zellij",
  mail: { revision: 0, count: 0 },
  card: { station: null, agent: null },
  conversation: { program: "pi", status: "idle", revision: 1, epoch: 1, pendingRequests: 0 },
  ...extra,
})

const station = (sessions: readonly TendBoardSession[], draw: unknown = null): TendBoardStation =>
  presentFixtureStation({
    id: "workers",
    title: "Workers",
    updatedRevision: 0,
    draw,
    view: null,
    pendingVersion: null,
    sessions,
    frame: null,
  })

const mount = (station: TendBoardStation, now?: number, stage?: RegionStage) =>
  render(
    <TendViewProvider runtime={{ station, titleId: "workers-title", now: 0, ...(stage === undefined ? {} : { stage }) }}>
      <DefaultStationView {...(now === undefined ? {} : { now })} />
    </TendViewProvider>,
  )

/** A row's own line, without the children folded under it. */
const rowNames = (view: ReturnType<typeof mount>): string[] =>
  [...view.container.querySelectorAll("[data-default-view] > div[role='button'], [data-default-view] > div")]
    .flatMap((row) => (row.className.includes("pl-3") ? [row.textContent ?? ""] : []))

describe("the default interior's rows", () => {
  test("default rows carry the persisted subtitle independently of the agent line", () => {
    const view = mount(station([session("p", "Literal", { subtitle: "Persisted description", conversation: { program: "pi", status: "idle", revision: 1, epoch: 1, pendingRequests: 0, statusLine: "Agent line" } })]), START)
    expect(view.getByText("Persisted description")).toBeDefined()
    expect(view.getByText("Agent line")).toBeDefined()
  })
  test("a live child rides under its parent as 'N inside'; a returned one stands", () => {
    const parent = session("p", "Extract")
    const rank = session("c1", "rank worker", { parentId: "p" })
    const spike = session("c2", "spike worker", { parentId: "p", alive: false })
    const view = mount(station([parent, rank, spike]), START)
    /* One rule for the whole screen: the chip counts the live child, and
       the child is no peer row of its parent. */
    expect(view.getByText("1 inside")).toBeDefined()
    const top = rowNames(view)
    expect(top.some((row) => row.includes("Extract"))).toBe(true)
    expect(top.some((row) => row.includes("rank worker"))).toBe(false)
    /* A returned child has left the tree and stands on the page. */
    expect(top.some((row) => row.includes("spike worker"))).toBe(true)
  })

  test("a child whose parent is not on this list keeps its own row", () => {
    const orphan = session("c1", "rank worker", { parentId: "gone" })
    expect(rowNames(mount(station([orphan]), START)).some((row) => row.includes("rank worker"))).toBe(true)
  })

  test("every generation stays visible once and the deepest row still opens its session", () => {
    const opened: string[] = []
    const view = mount(station([
      session("g", "Grandchild", { parentId: "c" }),
      session("p", "Parent"),
      session("c", "Child", { parentId: "p" }),
      session("gg", "Great-grandchild", { parentId: "g" }),
    /* The row asks for the session's place; where that lands is the
       shell's to answer — its desk, since DK-09. */
    ]), START, { key: null, open: () => {}, close: () => {}, openSession: (id) => { opened.push(id) } })

    for (const name of ["Parent", "Child", "Grandchild", "Great-grandchild"]) expect(view.getAllByText(name)).toHaveLength(1)
    expect(view.getAllByText("1 inside")).toHaveLength(3)
    fireEvent.click(view.getByText("Great-grandchild"))
    expect(opened).toEqual(["gg"])
  })

  test("a returned child stands at the top with its own live descendants", () => {
    const view = mount(station([
      session("p", "Parent"),
      session("c", "Returned", { parentId: "p", alive: false }),
      session("g", "Grandchild", { parentId: "c" }),
    ]), START)
    expect(rowNames(view).some((row) => row.includes("Returned"))).toBe(true)
    expect(rowNames(view).some((row) => row.includes("Grandchild"))).toBe(false)
    expect(view.getAllByText("Grandchild")).toHaveLength(1)
  })

  test("cyclic relationships keep every session reachable once", () => {
    const view = mount(station([
      session("a", "First", { parentId: "b" }),
      session("b", "Second", { parentId: "a" }),
      session("c", "Descendant", { parentId: "b" }),
      session("s", "Self", { parentId: "s" }),
    ]), START)
    for (const name of ["First", "Second", "Descendant", "Self"]) expect(view.getAllByText(name)).toHaveLength(1)
  })

  test("the ages move on an idle board", async () => {
    const timers = manualTimers()
    let stamp = START
    const clock = makeMinuteClock({ timers: timers.timers, read: () => stamp, period: MINUTE_MS })
    const view = render(
      <ClockContext.Provider value={clock}>
        <TendViewProvider runtime={{ station: station([session("p", "Extract", { createdAt: new Date(START - 2 * MINUTE_MS).toISOString() })]), titleId: "workers-title", now: START }}>
          <DefaultStationView />
        </TendViewProvider>
      </ClockContext.Provider>,
    )
    expect(view.getByText("2m")).toBeDefined()
    stamp += MINUTE_MS
    await act(async () => {
      await timers.fire()
    })
    expect(view.getByText("3m")).toBeDefined()
  })
})
