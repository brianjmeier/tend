import { describe, expect, test } from "bun:test"
import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

import type { SessionAskRequest } from "tend"

import { createDueDateAsks, DUE_DATES } from "./due-dates"
import type { DueDate } from "./sources/contract"

const TUESDAY_10_PT = Date.parse("2026-10-27T10:00:00-07:00")
const tickets = (count: number) => Array.from({ length: count }, (_, index) => ({ id: `THE-${String(index + 1)}`, title: `Ticket ${String(index + 1)}` }))
const due = (date: string, open: number, project: DueDate["project"] = { id: "p1", name: "Deadlines", lead: "user-me" }): DueDate => ({ project, due: date, open: tickets(open) })

const world = (path = join(mkdtempSync(join(tmpdir(), "backlog-due-")), "due-asks.json")) => {
  const raised: { sessionId: string; request: SessionAskRequest }[] = []
  const asks = createDueDateAsks(path, DUE_DATES, () => TUESDAY_10_PT, () => {})
  const pass = (dues: readonly DueDate[], askerOf = (_project: string): string | null => "lead-1") =>
    asks.pass(dues, askerOf, async (sessionId, request) => { raised.push({ sessionId, request }); return { id: `ask-${String(raised.length)}` } })
  return { path, raised, pass }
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
})
