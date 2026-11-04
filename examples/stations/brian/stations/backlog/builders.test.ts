
import { describe, expect, test } from "bun:test"

import { requestTestKit } from "tend/testing"

import { buildersOf } from "./builders"
import { launchRequested } from "./lib/delegate-requests"
import { refsOnTicket } from "./lib/projects"
import type { RequestPass } from "./lib/request-pass"
import type { RosterEntry, WorkerLaunch } from "./lib/worker-roster"
import { EXAMPLE_REPOSITORIES } from "../../example-settings"

const NOW = Date.parse("2026-09-15T10:00:00Z")

const standing = () => {
  const kit = requestTestKit({ stations: ["backlog", "workers"] })
  const pass = (stationId: string): RequestPass => ({
    tend: { requests: kit.handle(stationId) },
    ctx: { id: stationId, ...kit.props(stationId) },
  })
  let entries: RosterEntry[] = []
  let ticks = 0
  const builders = buildersOf({ pass: () => pass("backlog"), workers: "workers", entries: async () => entries, repository: "monorepo", catalog: EXAMPLE_REPOSITORIES, now: () => NOW + ticks++ })
  let slots = 0
  const kindOf = (kind: string) => (request: { kind: string }) => request.kind === kind
  return {
    ...builders,
    inbox: () => ({ pending: (kind: string) => kit.props("workers").requests.filter(kindOf(kind)).map((request) => ({ ...request, from: request.from.kind === "station" ? request.from.stationId : "" })) }),
    asked: () => ({ status: (id: string) => kit.props("backlog").asked.find((request) => request.id === id) ?? null }),
    workersAccept: () => launchRequested(pass("workers"), async (request) => {
      slots += 1
      const slot = `slot-${slots}`
      entries = [...entries, { slot, role: "frontline", origin: { kind: "station", stationId: request.from.kind === "station" ? request.from.stationId : "", goal: request.input.goal }, supervisor: null, root: slot, goal: request.input.goal, launch: { workspace: request.input.workspace as WorkerLaunch["workspace"], refs: request.input.refs } }]
      return { slot }
    }),
    workersRefuse: (refusal: string) => launchRequested(pass("workers"), async () => { throw new Error(refusal) }),
    workersLaunched: (slot: string, sessionId: string) => { entries = entries.map((entry) => (entry.slot === slot ? { ...entry, sessionId } : entry)) },
    workersFailed: (slot: string, message: string) => { entries = entries.map((entry) => (entry.slot === slot ? { ...entry, launchFailure: { at: "2026-09-15T10:01:00Z", message } } : entry)) },
    workersDone: (slot: string, pr: number) => { entries = entries.map((entry) => (entry.slot === slot ? { ...entry, done: { at: "2026-09-15T11:00:00Z", summary: "PR open", pr, inputRevision: null } } : entry)) },
    workersBatched: () => launchRequested(pass("workers"), async (request) => {
      const queued = { ticket: (request.input.refs[0]?.id ?? "").toUpperCase(), requestId: request.id, brief: request.input.goal, told: true }
      const batch = entries.find((entry) => entry.batch !== undefined)
      if (batch !== undefined) {
        entries = entries.map((entry) => (entry === batch ? { ...entry, tickets: [...(entry.tickets ?? []), queued.ticket], batch: { project: entry.batch!.project, queue: [...entry.batch!.queue, queued] } } : entry))
        return { slot: batch.slot }
      }
      entries = [...entries, { slot: "batch-1", role: "frontline", origin: { kind: "station", stationId: "backlog", goal: request.input.goal }, supervisor: null, root: "batch-1", goal: request.input.goal, launch: { workspace: request.input.workspace as WorkerLaunch["workspace"], refs: request.input.refs }, tickets: [queued.ticket], batch: { project: request.input.batch!.project, queue: [queued] } }]
      return { slot: "batch-1" }
    }),
    workersDismissed: (slot: string) => { entries = entries.map((entry) => (entry.slot === slot ? { ...entry, archived: true } : entry)) },
  }
}

const delegate = (tend: ReturnType<typeof standing>, ticket = "THE-1", batch: { project: string } | null = null) =>
  tend.builders.delegate({ ticket, goal: `Build ticket ${ticket}: the thing.\nThe plan is the last spec comment.`, instruction: null, refs: refsOnTicket({ id: ticket, url: `https://linear.app/the/issue/${ticket}`, project: null }, "backlog"), assignmentId: "42", batch })

describe("a builder asked of Workers", () => {
  test("the ask stands in Workers' inbox with the brief, the ticket ref pointing at the Backlog's desk, and a clone of the default branch — the ticket branch is the builder's to create; the session stands by the request's handle until Workers names it", async () => {
    const tend = standing()
    const session = await delegate(tend)
    expect(session).toMatchObject({ handle: session.id, running: true })
    expect(session.id.startsWith("start-the-1-")).toBe(true)
    expect(tend.inbox().pending("delegate")).toMatchObject([{ id: session.id, from: "backlog", to: "workers", input: { role: "frontline", goal: expect.stringContaining("Build ticket THE-1"), refs: [{ kind: "ticket", id: "THE-1", url: "https://linear.app/the/issue/THE-1", target: { station: "backlog", desk: "THE-1" } }], workspace: { mode: "isolated", repository: "monorepo", branch: "main" } } }])
    expect(await tend.roster()).toMatchObject([{ id: session.id, handle: session.id, running: true }])

    await tend.workersAccept()
    expect(await tend.roster()).toMatchObject([{ id: session.id, handle: session.id, running: true }])
    tend.workersLaunched("slot-1", "sess-builder")
    expect(await tend.roster()).toMatchObject([{ id: "sess-builder", handle: session.id, running: true }])
    expect(tend.refsOf("sess-builder")).toEqual([{ kind: "ticket", id: "THE-1", url: "https://linear.app/the/issue/THE-1" }])
    expect(await tend.take({ ...session, id: "sess-builder" })).toBeNull()
  })

  test("once Workers says the builder is done it rests and wears its pull request; once Workers dismisses it, it is gone and the request forgotten", async () => {
    const tend = standing()
    const session = await delegate(tend)
    await tend.workersAccept()
    tend.workersLaunched("slot-1", "sess-builder")
    tend.workersDone("slot-1", 212)
    await tend.roster()
    expect(await tend.roster()).toMatchObject([{ id: "sess-builder", running: false }])
    expect(tend.refsOf("sess-builder")).toEqual([{ kind: "ticket", id: "THE-1", url: "https://linear.app/the/issue/THE-1" }, { kind: "pr", id: "#212" }])
    tend.workersDismissed("slot-1")
    expect(await tend.roster()).toEqual([])
    expect(tend.asked().status(session.id)).toBeNull()
    expect(tend.refsOf("sess-builder")).toEqual([])
  })

  test("a refusal is listed resting once, files as the builder's failed report, and the request is forgotten with it", async () => {
    const tend = standing()
    const session = await delegate(tend)
    await tend.workersRefuse("The workflow repository is not managed: nowhere.")
    expect(await tend.roster()).toMatchObject([{ id: session.id, running: false }])
    expect(await tend.take(session)).toEqual({ kind: "failed", reason: "Workers refused the builder: The workflow repository is not managed: nowhere.", assignmentId: "42" })
    expect(await tend.take(session)).toBeNull()
    expect(await tend.roster()).toEqual([])
    expect(tend.asked().status(session.id)).toBeNull()
  })

  test("a launch that failed on Workers' side is the same: one failed report, then forgotten — the failed entry stays Workers' to dismiss", async () => {
    const tend = standing()
    const session = await delegate(tend)
    await tend.workersAccept()
    tend.workersFailed("slot-1", "git clone exited 128")
    expect(await tend.roster()).toMatchObject([{ id: session.id, running: false }])
    expect(await tend.take(session)).toEqual({ kind: "failed", reason: "The builder's launch failed: git clone exited 128", assignmentId: "42" })
    expect(await tend.roster()).toEqual([])
  })

  test("a refused builder keeps its assignment-bearing failure until Backlog acknowledges it", async () => {
    const tend = standing()
    const session = await delegate(tend)
    await tend.workersRefuse("No available worker")
    await tend.roster()
    const pending = await tend.peek(session)
    expect(pending?.report).toEqual({ kind: "failed", reason: "Workers refused the builder: No available worker", assignmentId: "42" })
    expect(await tend.peek(session)).toEqual(pending)
    expect(tend.asked().status(session.id)).not.toBeNull()
    await tend.ack(pending!.id)
    expect(await tend.peek(session)).toBeNull()
    expect(tend.asked().status(session.id)).toBeNull()
  })

  test("a small ticket asks Workers to batch it on its project; each ticket in the batch keeps its own builder handle, a report from the batch Worker lands on the ticket it names, and one naming none is refused; Backlog mails each handle's batch Worker", async () => {
    const tend = standing()
    const first = await delegate(tend, "THE-1", { project: "p-upkeep" })
    const second = await delegate(tend, "THE-2", { project: "p-upkeep" })
    expect(tend.inbox().pending("delegate").map((request) => (request.input as { batch?: unknown }).batch)).toEqual([{ project: "p-upkeep" }, { project: "p-upkeep" }])
    await tend.workersBatched()
    tend.workersLaunched("batch-1", "sess-batch")
    expect(await tend.roster()).toMatchObject([{ id: first.id, handle: first.id, running: true }, { id: second.id, handle: second.id, running: true }])
    expect(tend.reportingAs("sess-batch", ["the-2"])).toBe(second.id)
    expect(tend.reportingAs("sess-batch", ["THE-9", "THE-1"])).toBe(first.id)
    expect(() => tend.reportingAs("sess-batch", [])).toThrow("You work a batch of tickets: name the ticket this report is on, as `ticket`.")
    expect(tend.reportingAs("sess-other", [])).toBe("sess-other")
    expect([tend.builders.workerOf(first.id), tend.builders.workerOf(second.id), tend.builders.workerOf("sess-other")]).toEqual(["sess-batch", "sess-batch", "sess-other"])
    tend.workersDone("batch-1", 300)
    expect(await tend.roster()).toMatchObject([{ id: first.id, running: false }, { id: second.id, running: false }])
  })

  test("a ticket that is not small asks Workers for its own builder, no batch", async () => {
    const tend = standing()
    await delegate(tend, "THE-7")
    expect((tend.inbox().pending("delegate")[0]!.input as { batch?: unknown }).batch).toBeUndefined()
  })

  test("two asks for one ticket are two requests: a builder asked for again after unclear never answers to the old one", async () => {
    const tend = standing()
    const first = await delegate(tend)
    const second = await tend.builders.delegate({ ticket: "THE-1", goal: "Build ticket THE-1: again.", instruction: null, refs: [], assignmentId: "43", batch: null })
    expect(first.id).not.toBe(second.id)
    expect(tend.inbox().pending("delegate")).toHaveLength(2)
  })
})
