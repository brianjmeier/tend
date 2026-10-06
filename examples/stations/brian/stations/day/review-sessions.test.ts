import { expect, test } from "bun:test"
import type { SessionSummary, Tend } from "tend"
import { createReviewSessions, type ReviewSubject } from "./review-sessions"
import { reviewSessionScopesOf } from "./review-scopes"

const subject: ReviewSubject = { kind: "planning", id: "2026-10-05", title: "Planning" }
const fixture = () => {
  let count = 0
  const present = new Set<string>()
  const spawns: Parameters<Tend["sessions"]["spawn"]>[0][] = []
  const revived: string[] = []
  const api = {
    spawn: async (input: Parameters<Tend["sessions"]["spawn"]>[0]) => { spawns.push(input); const id = `s-${++count}`; present.add(id); return { id } },
    revive: async (id: string) => { revived.push(id) },
    await: async ({ session }: { session: { id: string } }) => present.has(session.id) ? { kind: "timeout" } : { kind: "session", state: "gone" },
  }
  const tend = { sessions: api } as unknown as Tend
  const reviews = createReviewSessions({ dayId: "day", workersId: "workers", backlogId: "backlog", checkout: "/private/owned", now: () => 1_000, enabled: true })
  const summary = (id: string, alive = true) => ({ id, alive, refs: spawns[0]!.refs }) as SessionSummary
  return { tend, reviews, present, spawns, revived, summary, api }
}

test("same subject coalesces and reuses an authoritative session before snapshot publication", async () => {
  const f = fixture()
  const opened = await Promise.all([f.reviews.open(f.tend, [], subject), f.reviews.open(f.tend, [], subject)])
  expect(opened).toEqual([{ id: "s-1" }, { id: "s-1" }])
  expect(await f.reviews.open(f.tend, [], { ...subject, title: "Renamed planning" })).toEqual({ id: "s-1" })
  expect(f.spawns).toHaveLength(1)
  expect(f.spawns[0]!.conversation!.cwd).toBe("/private/owned")
})

test("a review deleted before publication is replaced, including a stale snapshot", async () => {
  const f = fixture()
  await f.reviews.open(f.tend, [], subject)
  f.present.delete("s-1")
  expect(await f.reviews.open(f.tend, [f.summary("s-1")], subject)).toEqual({ id: "s-2" })
  expect(f.spawns).toHaveLength(2)
})

test("resting reviews revive and a different subject gets its own board conversation", async () => {
  const f = fixture()
  await f.reviews.open(f.tend, [], subject)
  expect(await f.reviews.open(f.tend, [f.summary("s-1", false)], subject)).toEqual({ id: "s-1" })
  expect(f.revived).toEqual(["s-1"])
  expect(await f.reviews.open(f.tend, [], { ...subject, kind: "wrapup" })).toEqual({ id: "s-2" })
})

test("unknown existence errors refuse instead of creating duplicate work", async () => {
  const f = fixture()
  await f.reviews.open(f.tend, [], subject)
  f.api.await = async () => { throw new Error("machine unavailable") }
  await expect(f.reviews.open(f.tend, [], subject)).rejects.toThrow("machine unavailable")
  expect(f.spawns).toHaveLength(1)
})

test("review grants use authored identity and only its own board plus reads and proposals", () => {
  const ordinary = { id: "s-1", refs: [], displayName: "Day Assistant | Planning" }
  expect(reviewSessionScopesOf(ordinary, "day", "backlog")).toEqual([])
  const scopes = reviewSessionScopesOf({ ...ordinary, refs: [{ kind: "day-review", id: "planning:opaque" }] }, "day", "backlog")
  expect(scopes[0].resources).toEqual(["@tool", "s-1"])
  const operations = scopes.flatMap((scope) => scope.operations)
  expect(operations).toContain("actions.day.proposeBlock")
  expect(operations).toContain("actions.day.boardPlace")
  for (const forbidden of ["actions.day.arrange", "actions.day.allowAssistant", "sessions.send", "actions.workers.ask"]) expect(operations).not.toContain(forbidden)
})
