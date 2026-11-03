import { describe, expect, test } from "bun:test"
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { basename, dirname, join } from "node:path"

import type { SessionAskRequest } from "tend"

import { createDueDateAsks, DUE_DATES, dueBoardOf } from "./due-dates"
import type { DueDate } from "./sources/contract"

const TUESDAY_10_PT = Date.parse("2026-10-27T10:00:00-07:00")
const tickets = (count: number) => Array.from({ length: count }, (_, index) => ({ id: `THE-${String(index + 1)}`, title: `Ticket ${String(index + 1)}` }))
const due = (date: string, open: number, project: DueDate["project"] = { id: "p1", name: "Deadlines", lead: "user-me" }): DueDate => ({ project, due: date, open: tickets(open) })

type Open = { holder: string; id: string; question: string }

const world = (path = join(mkdtempSync(join(tmpdir(), "backlog-due-")), "due-asks.json"), options: { withdraws?: boolean; open?: Open[] } = {}) => {
  const raised: { sessionId: string; request: SessionAskRequest }[] = []
  const withdrawn: { holder: string; ask: string; why: string }[] = []
  const open: Open[] = [...(options.open ?? [])]
  const clock = { now: TUESDAY_10_PT }
  const asks = createDueDateAsks(path, DUE_DATES, () => clock.now, () => {})
  const withdraw = async (holder: string, ask: string, why: string) => {
    withdrawn.push({ holder, ask, why })
    open.splice(open.findIndex((each) => each.id === ask), 1)
  }
  const pass = (dues: readonly DueDate[], askerOf = (_project: string): string | null => "lead-1") =>
    asks.pass(dues, askerOf, {
      raise: async (sessionId, request) => {
        raised.push({ sessionId, request })
        const id = `ask-${String(raised.length)}`
        open.push({ holder: sessionId, id, question: request.questions[0]!.question })
        return { id }
      },
      withdraw: options.withdraws === false ? null : withdraw,
      open: [...open],
    })
  return { path, raised, withdrawn, open, clock, pass }
}

describe("Backlog asks Brian about a due date its open work cannot make", () => {
  test("10 open tickets and 8 working hours left raise exactly one ask that does not wait, with its assumption", async () => {
    const { raised, pass } = world()
    await pass([due("2026-10-27", 10)])
    expect(raised).toHaveLength(1)
    const [{ sessionId, request }] = raised as [{ sessionId: string; request: SessionAskRequest }]
    expect(sessionId).toBe("lead-1")
    expect(request.waits).toBe(false)
    expect(request.assumption).toContain("goes on as planned")
    expect(request.context).toContain("Deadlines is due 2026-10-27 with 10 open tickets")
    expect(request.context).toContain("8 working hours are left")
    expect(request.context).toContain("THE-1 Ticket 1")
    const options = request.questions[0]!.options.map((option) => option.label)
    expect(options[0]).toBe("Cut scope")
    expect(options.length).toBeGreaterThanOrEqual(2)
    expect(options.length).toBeLessThanOrEqual(4)
  })

  test("the next pass does not ask again, even after a restart; a moved date asks again", async () => {
    const first = world()
    await first.pass([due("2026-10-27", 10)])
    await first.pass([due("2026-10-27", 10)])
    expect(first.raised).toHaveLength(1)
    const restarted = world(first.path)
    await restarted.pass([due("2026-10-27", 11)])
    expect(restarted.raised).toHaveLength(0)
    await restarted.pass([due("2026-10-28", 10)])
    expect(restarted.raised).toHaveLength(1)
  })

  test("fewer open tickets than when it asked, still at risk, asks again", async () => {
    const { raised, pass } = world()
    await pass([due("2026-10-27", 10)])
    await pass([due("2026-10-27", 6)])
    expect(raised).toHaveLength(2)
  })

  test("a project with enough working hours left raises nothing", async () => {
    const { raised, pass } = world()
    await pass([due("2026-11-06", 10, { id: "p2", name: "Roomy", lead: "user-me" })])
    expect(raised).toEqual([])
  })

  test("with no lead on the board nothing is asked, and it asks once a lead is there", async () => {
    const { raised, pass } = world()
    await pass([due("2026-10-27", 10)], () => null)
    expect(raised).toEqual([])
    await pass([due("2026-10-27", 10)])
    expect(raised).toHaveLength(1)
  })

  test("a standing ask on a project Brian no longer leads is withdrawn on the next pass, and its entry dropped", async () => {
    const { raised, withdrawn, open, pass } = world()
    await pass([due("2026-10-27", 10)])
    await pass([])
    expect(withdrawn).toEqual([{ holder: "lead-1", ask: "ask-1", why: expect.any(String) }])
    expect(open).toEqual([])
    await pass([due("2026-10-27", 10)])
    expect(raised).toHaveLength(2)
  })

  test("a standing ask on a project with enough hours left now is withdrawn", async () => {
    const { withdrawn, pass } = world()
    await pass([due("2026-10-27", 10)])
    await pass([due("2026-10-27", 1)])
    expect(withdrawn.map((each) => each.ask)).toEqual(["ask-1"])
  })

  test("a date already past raises no ask, and a standing one is withdrawn once the date passes", async () => {
    const { raised, withdrawn, clock, pass } = world()
    await pass([due("2026-10-23", 10, { id: "p3", name: "Gone", lead: "user-me" })])
    expect(raised).toEqual([])
    clock.now = Date.parse("2026-10-21T10:00:00-07:00")
    await pass([due("2026-10-23", 30, { id: "p3", name: "Gone", lead: "user-me" })])
    expect(raised).toHaveLength(1)
    clock.now = TUESDAY_10_PT
    await pass([due("2026-10-23", 30, { id: "p3", name: "Gone", lead: "user-me" })])
    expect(withdrawn.map((each) => each.ask)).toEqual(["ask-1"])
    expect(raised).toHaveLength(1)
  })

  test("a re-ask after the open count drops withdraws the earlier ask: one open per project and date", async () => {
    const { withdrawn, open, pass } = world()
    await pass([due("2026-10-27", 10)])
    await pass([due("2026-10-27", 6)])
    expect(withdrawn.map((each) => each.ask)).toEqual(["ask-1"])
    expect(open.map((each) => each.id)).toEqual(["ask-2"])
  })

  test("an unreadable asked file with the ask still open on the board asks nothing again", async () => {
    const first = world()
    await first.pass([due("2026-10-27", 10)])
    writeFileSync(first.path, "not json")
    rmSync(`${first.path}.bak`, { force: true })
    for (const name of readdirSync(dirname(first.path))) if (name !== basename(first.path)) rmSync(join(dirname(first.path), name), { force: true })
    const restarted = world(first.path, { open: first.open })
    await restarted.pass([due("2026-10-27", 10)])
    await restarted.pass([due("2026-10-27", 10)])
    expect(restarted.raised).toEqual([])
    expect(restarted.withdrawn).toEqual([])
  })

  test("duplicate open asks for one project and date are cut to one, and a stray one on no wanted date is withdrawn", async () => {
    const question = "Deadlines will not make 2026-10-27 at this pace. How should it be reprioritized or simplified?"
    const stray = "SALES ENABLEMENT PLANNING will not make 2026-08-28 at this pace. How should it be reprioritized or simplified?"
    const { raised, withdrawn, open, pass } = world(undefined, { open: [
      { holder: "lead-1", id: "old-1", question },
      { holder: "lead-1", id: "old-2", question },
      { holder: "lead-1", id: "old-3", question: stray },
      { holder: "lead-1", id: "other", question: "Something else entirely?" },
    ] })
    await pass([due("2026-10-27", 10)])
    expect(raised).toEqual([])
    expect(withdrawn.map((each) => each.ask).sort()).toEqual(["old-2", "old-3"])
    expect(open.map((each) => each.id)).toEqual(["old-1", "other"])
  })

  test("on a Tend without withdrawAsk it asks as before and withdraws nothing", async () => {
    const { raised, pass } = world(undefined, { withdraws: false })
    await pass([due("2026-10-27", 10)])
    await pass([due("2026-10-27", 6)])
    await pass([])
    expect(raised).toHaveLength(2)
  })
})

describe("the board Backlog's due-date asks read", () => {
  const ask = (id: string, stationId: string, answer: unknown = null) => ({ id, raisedBy: { kind: "station", stationId }, questions: [{ question: `Q ${id}` }], answer })
  const sessions = [
    { id: "lead-1", asks: [ask("a1", "backlog"), ask("a2", "fixers"), ask("a3", "backlog", { values: ["Cut scope"] })] },
    { id: "lead-2" },
  ]

  test("lists only this station's open asks and withdraws on the session that holds one", async () => {
    const withdrawn: unknown[] = []
    const tend = { sessions: { ask: async () => ({ id: "x" }), withdrawAsk: async (id: string, input: unknown) => { withdrawn.push([id, input]) } } }
    const board = dueBoardOf(tend as never, sessions, "backlog")
    expect(board.open).toEqual([{ holder: "lead-1", id: "a1", question: "Q a1" }])
    await board.withdraw!("lead-1", "a1", "why")
    expect(withdrawn).toEqual([["lead-1", { ask: "a1", why: "why" }]])
  })

  test("on a Tend lacking withdrawAsk nothing is withdrawn and asks still raise", async () => {
    const board = dueBoardOf({ sessions: { ask: async () => ({ id: "x" }) } } as never, sessions, "backlog")
    expect(board.withdraw).toBeNull()
    expect(await board.raise("lead-1", {} as never)).toEqual({ id: "x" })
  })
})
