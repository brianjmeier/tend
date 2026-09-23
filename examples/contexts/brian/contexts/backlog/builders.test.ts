/**
 * The builder as the Backlog sees it: asked of Workers through a request, on
 * the roster by the request's handle until Workers launches it and names its
 * session, resting once Workers says it is done, gone once Workers dismisses
 * it. A refusal or a failed launch is the builder's `failed` report — once —
 * and the request is forgotten with it.
 */

import { describe, expect, test } from "bun:test"

import { requestTestKit } from "tend/testing"

import { buildersOf } from "./builders"
import { launchRequested } from "./lib/delegate-requests"
import { requests, withRequests, type RequestSource } from "./lib/requests"
import type { RosterEntry, WorkerLaunch } from "./lib/worker-roster"
import { EXAMPLE_REPOSITORIES } from "../../example-settings"

const NOW = Date.parse("2026-09-15T10:00:00Z")

/** A Backlog's builders over Tend's requests to Workers (tend/testing's kit
 *  stands for the daemon) and a Workers roster the test writes as Workers
 *  would. Each call is one pass of the context that makes it: its props as
 *  of now, its writes committed when it ends. */
const standing = () => {
  const kit = requestTestKit({ contexts: ["backlog", "workers"] })
  const pass = (contextId: string): RequestSource => ({
    tend: { requests: kit.handle(contextId) },
    ctx: { id: contextId, ...kit.props(contextId) },
    root: "/nonexistent/tend-requests",
  })
  let entries: RosterEntry[] = []
  const inbox = requests("workers")
  let ticks = 0
  const builders = buildersOf({ inbox, me: "backlog", entries: async () => entries, repository: "monorepo", catalog: EXAMPLE_REPOSITORIES, now: () => NOW + ticks++ })
  const asBacklog = <T>(run: () => T | Promise<T>): Promise<T> => withRequests(pass("backlog"), async () => run())
  const asWorkers = <T>(run: () => T | Promise<T>): Promise<T> => withRequests(pass("workers"), async () => run())
  let slots = 0
  return {
    builders: { delegate: (input: Parameters<typeof builders.builders.delegate>[0]) => asBacklog(() => builders.builders.delegate(input)) },
    roster: () => asBacklog(() => builders.roster()),
    take: (session: Parameters<typeof builders.take>[0]) => asBacklog(() => builders.take(session)),
    refsOf: builders.refsOf,
    /** Workers' view of what is asked of it, this moment. */
    inbox: () => requests("workers", pass("workers")),
    /** Backlog's view of what it asked, this moment. */
    asked: () => requests("workers", pass("backlog")),
    /** Workers' pass: every pending request becomes a roster entry, launched later. */
    workersAccept: () => asWorkers(() => launchRequested(inbox, async (request) => {
      slots += 1
      const slot = `slot-${slots}`
      entries = [...entries, { slot, role: "frontline", origin: { kind: "context", contextId: request.from, goal: request.input.goal }, supervisor: null, root: slot, goal: request.input.goal, launch: { workspace: request.input.workspace as WorkerLaunch["workspace"], refs: request.input.refs } }]
      return { slot }
    })),
    workersRefuse: (refusal: string) => asWorkers(() => launchRequested(inbox, async () => { throw new Error(refusal) })),
    workersLaunched: (slot: string, sessionId: string) => { entries = entries.map((entry) => (entry.slot === slot ? { ...entry, sessionId } : entry)) },
    workersFailed: (slot: string, message: string) => { entries = entries.map((entry) => (entry.slot === slot ? { ...entry, launchFailure: { at: "2026-09-15T10:01:00Z", message } } : entry)) },
    workersDone: (slot: string, pr: number) => { entries = entries.map((entry) => (entry.slot === slot ? { ...entry, done: { at: "2026-09-15T11:00:00Z", summary: "PR open", pr } } : entry)) },
    workersDismissed: (slot: string) => { entries = entries.map((entry) => (entry.slot === slot ? { ...entry, archived: true } : entry)) },
  }
}

const delegate = (tend: ReturnType<typeof standing>, ticket = "THE-1") =>
  tend.builders.delegate({ ticket, goal: `Build ticket ${ticket}: the thing.\nThe plan is the last spec comment.`, refs: [{ kind: "ticket", id: ticket, url: `https://linear.app/the/issue/${ticket}` }] })

describe("a builder asked of Workers", () => {
  test("the ask stands in Workers' inbox with the brief, the ticket ref pointing at the Backlog's desk, and a clone of the default branch — the ticket branch is the builder's to create; the session stands by the request's handle until Workers names it", async () => {
    const tend = standing()
    const session = await delegate(tend)
    expect(session).toMatchObject({ handle: session.id, running: true })
    expect(session.id.startsWith("start-the-1-")).toBe(true)
    expect(tend.inbox().pending("delegate")).toMatchObject([{ id: session.id, from: "backlog", to: "workers", input: { role: "frontline", goal: expect.stringContaining("Build ticket THE-1"), refs: [{ kind: "ticket", id: "THE-1", url: "https://linear.app/the/issue/THE-1", target: { context: "backlog", desk: "THE-1" } }], workspace: { mode: "isolated", repository: "monorepo", branch: "main" } } }])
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
    expect(await tend.take(session)).toEqual({ kind: "failed", reason: "Workers refused the builder: The workflow repository is not managed: nowhere." })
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
    expect(await tend.take(session)).toEqual({ kind: "failed", reason: "The builder's launch failed: git clone exited 128" })
    expect(await tend.roster()).toEqual([])
  })

  test("two asks for one ticket are two requests: a builder asked for again after unclear never answers to the old one", async () => {
    const tend = standing()
    const first = await delegate(tend)
    const second = await tend.builders.delegate({ ticket: "THE-1", goal: "Build ticket THE-1: again.", refs: [] })
    expect(first.id).not.toBe(second.id)
    expect(tend.inbox().pending("delegate")).toHaveLength(2)
  })
})
