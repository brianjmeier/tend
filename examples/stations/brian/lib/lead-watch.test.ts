import { afterEach, expect, test } from "bun:test"
import { mkdtempSync, realpathSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { REQUEST_ID_PATTERN } from "tend"
import { agentCaller } from "tend/testing"

import { createLeadWatches, WATCH_TAG, type LeadFacts } from "./lead-watch"

const roots: string[] = []
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

const FACTS = {
  fixer: { means: "its fixer", values: ["none", "working", "resting"] },
  gaveUp: { means: "whether fixing was given up", values: ["yes", "no"] },
}

const world = (root = realpathSync(mkdtempSync(join(tmpdir(), "tend-lead-watch-")))) => {
  roots.push(root)
  const standing = new Map<string, Record<string, string>>()
  const facts: LeadFacts = {
    subject: "pull request", facts: FACTS,
    held: async (ids) => ids.filter((id) => standing.has(id)),
    read: async (ids) => new Map(ids.map((id) => [id, standing.get(id) ?? { fixer: "none", gaveUp: "no" }])),
  }
  let ids = 0
  const watches = createLeadWatches({
    root, facts, now: () => "2026-10-15T12:00:00.000Z", newId: () => `watch-${++ids}`,
    leadOf: (caller, sessions) => (caller.kind === "agent" && sessions.some((session) => session.id === caller.sessionId && session.refs?.some((ref) => ref.kind === "desk-lead")) ? caller.sessionId : null),
  })
  const sent: { id: string; body: string; tags: string[] }[] = []
  let refusing = false
  const send = async (input: { id: string; body: string; requestId: string; tags: string[] }) => {
    if (refusing) throw new Error("The daemon is busy.")
    if (!REQUEST_ID_PATTERN.test(input.requestId)) throw new Error("sessions.send.requestId: Letters, digits, dot, dash and underscore, at most 128 characters.")
    sent.push(input)
  }
  const ctx = (caller: Parameters<typeof agentCaller>[0] | "user") => ({
    caller: caller === "user" ? { kind: "user" as const } : agentCaller(caller),
    sessions: [{ id: "sess-lead", refs: [{ kind: "desk-lead" }] }, { id: "sess-worker" }],
  })
  const arm = (subjects: string[], when: { fact: string; in: string[] }[]) => watches.actions.watch.run(undefined, { subjects, when }, ctx("sess-lead"))
  const pass = (sessions = ctx("sess-lead").sessions) => watches.pass(send, sessions)
  return { root, standing, watches, sent, send, arm, ctx, pass, refuse: (on: boolean) => { refusing = on } }
}

const FINISHED = [{ fact: "fixer", in: ["resting", "none"] }, { fact: "gaveUp", in: ["yes"] }]

test("a watch on two pull requests mails its lead exactly once, when both are met, and not before", async () => {
  const w = world()
  w.standing.set("412", { fixer: "working", gaveUp: "no" })
  w.standing.set("413", { fixer: "working", gaveUp: "no" })
  expect(await w.arm(["412", "413"], FINISHED)).toEqual({ id: "watch-1", met: false })
  await w.pass()
  expect(w.sent).toEqual([])
  w.standing.set("412", { fixer: "resting", gaveUp: "no" })
  await w.pass()
  expect(w.sent).toEqual([])
  w.standing.set("413", { fixer: "resting", gaveUp: "no" })
  await w.pass()
  await w.pass()
  expect(w.sent).toHaveLength(1)
  expect(w.sent[0]).toMatchObject({ id: "sess-lead", tags: [WATCH_TAG] })
  expect(w.sent[0]!.body).toContain("- 412: fixer resting, gaveUp no")
})

test("a pull request given up meets the watch as well as a finished fixer does", async () => {
  const w = world()
  w.standing.set("412", { fixer: "working", gaveUp: "no" })
  w.standing.set("413", { fixer: "working", gaveUp: "no" })
  await w.arm(["412", "413"], FINISHED)
  w.standing.set("412", { fixer: "resting", gaveUp: "no" })
  w.standing.set("413", { fixer: "working", gaveUp: "yes" })
  await w.pass()
  expect(w.sent).toHaveLength(1)
})

test("a watch survives a restart, and one that cannot be mailed is kept for the next pass", async () => {
  const w = world()
  w.standing.set("412", { fixer: "working", gaveUp: "no" })
  await w.arm(["412"], FINISHED)
  const after = world(w.root)
  after.standing.set("412", { fixer: "resting", gaveUp: "no" })
  after.refuse(true)
  expect(await after.pass()).toEqual([{ id: "watch-1", message: "The daemon is busy." }])
  after.refuse(false)
  await after.pass()
  expect(after.sent).toHaveLength(1)
})

test("a watch whose lead left the board is let go, met or not, rather than retried on every pass or held forever", async () => {
  const w = world()
  w.standing.set("412", { fixer: "resting", gaveUp: "no" })
  w.standing.set("413", { fixer: "working", gaveUp: "no" })
  await w.arm(["412"], FINISHED)
  await w.arm(["413"], FINISHED)
  w.refuse(true)
  expect(await w.pass([{ id: "sess-worker" }])).toEqual([])
  w.refuse(false)
  w.standing.set("413", { fixer: "resting", gaveUp: "no" })
  await w.pass()
  expect(w.sent).toEqual([])
})

test("only the lead arms a watch, on facts the station declares, with values those facts take; it can drop its own", async () => {
  const w = world()
  w.standing.set("412", { fixer: "working", gaveUp: "no" })
  await expect(w.watches.actions.watch.run(undefined, { subjects: ["412"], when: FINISHED }, w.ctx("sess-worker"))).rejects.toThrow("Only the station's lead arms a watch")
  await expect(w.watches.actions.watch.run(undefined, { subjects: ["412"], when: FINISHED }, w.ctx("user"))).rejects.toThrow("Only the station's lead arms a watch")
  await expect(w.arm(["412"], [{ fact: "merged", in: ["yes"] }])).rejects.toThrow('There is no fact "merged" to watch; the facts are fixer, gaveUp.')
  await expect(w.arm(["412"], [{ fact: "fixer", in: ["done"] }])).rejects.toThrow('"fixer" takes none, working, resting.')
  await expect(w.arm([], FINISHED)).rejects.toThrow("Name at least one pull request")
  const { id } = await w.arm(["412"], [{ fact: "fixer", in: ["resting"] }])
  expect(await w.watches.actions.unwatch.run(undefined, { id }, w.ctx("sess-lead"))).toEqual({ dropped: true })
  w.standing.set("412", { fixer: "resting", gaveUp: "no" })
  await w.pass()
  expect(w.sent).toEqual([])
})

for (const at of ["before", "after"] as const) test(`a station that dies ${at} a met watch's mail is committed mails its lead exactly once when it runs again`, async () => {
  const w = world()
  w.standing.set("412", { fixer: "working", gaveUp: "no" })
  await w.arm(["412"], FINISHED)
  w.standing.set("412", { fixer: "resting", gaveUp: "no" })
  const delivered: string[] = []
  const keys = new Set<string>()
  const commit = (input: { id: string; requestId: string }): void => {
    if (keys.has(input.requestId)) return
    keys.add(input.requestId)
    delivered.push(input.id)
  }
  const reached = Promise.withResolvers<void>()
  const dying = (input: { id: string; requestId: string }): Promise<never> => {
    if (at === "after") commit(input)
    reached.resolve()
    return new Promise<never>(() => {})
  }
  void w.watches.pass(dying, w.ctx("sess-lead").sessions)
  await reached.promise
  const again = world(w.root)
  again.standing.set("412", { fixer: "resting", gaveUp: "no" })
  await again.watches.pass(async (input) => { commit(input) }, again.ctx("sess-lead").sessions)
  await again.watches.pass(async (input) => { commit(input) }, again.ctx("sess-lead").sessions)
  expect(delivered).toEqual(["sess-lead"])
})

test("arming refuses a subject the station does not hold, and arms nothing", async () => {
  const w = world()
  w.standing.set("412", { fixer: "working", gaveUp: "no" })
  await expect(w.arm(["412", "999"], FINISHED)).rejects.toThrow("This station holds no pull request 999.")
  w.standing.set("412", { fixer: "resting", gaveUp: "no" })
  await w.pass()
  expect(w.sent).toEqual([])
})
