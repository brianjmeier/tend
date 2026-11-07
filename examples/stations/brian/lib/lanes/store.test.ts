import { describe, expect, test } from "bun:test"
import { evaluateObligations } from "../rules-engine"
import type { Accounting } from "./bridge"
import type { Lane, LaneIo } from "./lane"
import { emptyMemory, hasGivenUp, type Memory, type Outcome, type Session } from "./memory"
import { rule } from "../rules-engine/rules"
import { CannotRetry, makeLaneStore, Resting, seededRefusal, SettlementNotApplied, type Effect, type Verified } from "./store"
import { UNWATCHED } from "../tick-watch"
import { validateActionInput } from "../../../../../packages/tend/src/action-schema"
import { settleCallsIn } from "../../testing/settle-call"

type Name = "fix" | "cleanup"
type Report = { kind: "done" | "ready" | "drafted" | "unclear" | "question" | "stationFails" | "failed"; assignmentId?: string; phase?: "initial" | "continuation" | "either"; scope?: string }
type Subject = { id: string; scope: string; ids: string[]; memory: Memory<null, Name>; readAt?: number }
type Facts = { id: string; scope: string; ids: string[] }
const session = (id: string): Session => ({ id, running: true, heldBy: null, checkout: `/work/${id}`, startedAt: 1, lastActiveAt: 1 })

const deferred = () => {
  let resolve!: () => void
  const promise = new Promise<void>((done) => { resolve = done })
  return { promise, resolve }
}

const defaultAccounting: Accounting<Subject, null, Name, string, Report> = {
  kind: "obligations",
  assignment: (subject, lane, engine) => {
    const at = { route: `${subject.id}:${lane}`, scope: subject.scope }
    const result = evaluateObligations({ checks: [rule<Subject>("allowed", "", () => true)], obligations: (item) => ({ owed: item.ids.map((id) => ({ id, reason: id })), suspended: null }) }, subject, "", engine, at)
    return result.outstanding.length === 0 ? null : { ...at, ids: result.outstanding.map(({ id }) => id) }
  },
  reportIdentity: (report) => {
    if (report.assignmentId !== undefined) return { kind: "assigned", assignmentId: report.assignmentId, phase: report.phase ?? (report.kind === "ready" ? "initial" : "either") }
    return { kind: "missing" }
  },
  outcome: (subject, outcome) => {
    if (outcome.kind === "acted") return { kind: "complete", scope: subject.scope }
    if (outcome.kind === "drafted") return { kind: "retain", phase: "drafted" }
    if (outcome.kind === "handled" && outcome.landing?.land === false) return { kind: "retain", phase: "ready" }
    if (outcome.kind === "handled") return { kind: "complete", scope: outcome.sourceVersion ?? outcome.stamp }
    return { kind: "none" }
  },
}
const fixture = (accounting: Accounting<Subject, null, Name, string, Report> = defaultAccounting, keepsConversations = false, identityLane = false, afterAct: "read" | "wait" = "wait") => {
  let saved: string | null = null
  let failNext = false
  let delayNext: ReturnType<typeof deferred> | null = null
  let settleDelay: ReturnType<typeof deferred> | null = null
  let settling: (() => void) | null = null
  let writing: (() => void) | null = null
  let now = 100
  let facts: Facts[] = [{ id: "one", scope: "head-a", ids: ["A"] }]
  let roster: Session[] = []
  let duringRead: (() => void | Promise<void>) | null = null
  let rosterHold: ReturnType<typeof deferred> | null = null
  let duringPeek: (() => Promise<void>) | null = null
  let verifyRefusal: Error | null = null
  let settlements = 0
  const messages: { kind: "brief" | "words"; session: string; body: string }[] = []
  let beforeSend: ((body: string) => Promise<void>) | null = null
  let settleRefusal: Error | null = null
  const refusalsBySubject = new Map<string, Error>()
  let afterSettleError: Error | null = null
  let verdict: Verified = "unknown"
  let startsAreChecked = false
  let checks = 0
  const handedOn: string[] = []
  let handOffRefusal: Error | null = null
  let followUps = 0
  const warnings: string[] = []
  let started = 0
  let startRefusal: string | null = null
  let stopRefusal: string | null = null
  let stops = 0
  let refusedStarts = 0
  let configuration: string | null = null
  const reports: { id: string; session: string; report: Report }[] = []
  const io: LaneIo<Report> = {
    settings: { me: "me", capacity: 3, statePath: "state.json" },
    configuration: () => configuration,
    now: () => now,
    file: {
      read: async () => saved,
      exists: async () => true,
      write: async (_path, text) => {
        writing?.()
        writing = null
        if (delayNext !== null) {
          const gate = delayNext
          delayNext = null
          await gate.promise
        }
        if (failNext) { failNext = false; throw new Error("disk refused") }
        saved = text
      },
    },
    roster: async () => {
      const read = roster
      const hold = rosterHold
      rosterHold = null
      if (hold !== null) await hold.promise
      return read
    },
    workers: {
      findOrCreate: async (remembered) => ({ session: remembered ?? session("worker"), isNew: remembered === null }),
      send: async (worker, body) => { if (beforeSend !== null) await beforeSend(body); messages.push({ kind: "brief", session: worker.id, body }) },
      relay: async (worker, said) => { messages.push({ kind: "words", session: worker.id, body: said.text }) },
      stop: async () => {
        if (stopRefusal !== null) throw new Error(stopRefusal)
        stops += 1
      },
      retire: async () => {},
    },
    reports: {
      take: async (worker) => reports.splice(reports.findIndex((entry) => entry.session === worker.id), 1)[0]?.report ?? null,
      peek: async (worker) => {
        const meanwhile = duringPeek
        duringPeek = null
        if (meanwhile !== null) await meanwhile()
        return reports.find((entry) => entry.session === worker.id) ?? null
      },
      ack: async (id) => { const index = reports.findIndex((entry) => entry.id === id); if (index >= 0) reports.splice(index, 1) },
    },
    ledger: { append: async () => {} }, warn: (line) => { warnings.push(line) },
  }
  const source = {
    read: async () => {
      const read = facts
      const meanwhile = duringRead
      duringRead = null
      if (meanwhile !== null) await meanwhile()
      return read
    },
    build: (read: Facts[], memories: Map<string, Memory<null, Name>>): Subject[] => read.map((item) => ({ ...item, memory: memories.get(item.id) ?? emptyMemory<null, Name>() })),
    keyOf: (subject: Subject) => subject.id,
    stampOf: (subject: Subject) => subject.scope,
    ghost: (key: string, before: Subject | undefined, memory: Memory<null, Name>): Subject => ({ id: key, scope: before?.scope ?? "head-a", ids: before?.ids ?? [], memory }),
    fingerprint: (subjects: Subject[]) => JSON.stringify(subjects.map(({ id, scope, ids }) => [id, scope, ids])),
    progressOf: ({ id, scope, ids }: Subject) => JSON.stringify([id, scope, ids]),
    label: (key: string) => key,
  }
  let rebrief: Lane<Subject, null, LaneIo<Report>, "working", Name>["rebrief"] = null
  const lane: Lane<Subject, null, LaneIo<Report>, "working", Name> = {
    name: "fix", switch: "working", needsWorker: true, get rebrief() { return rebrief }, hears: [], rules: [rule("allowed", "", (subject) => subject.memory.mode === "on" || subject.memory.pressed), rule("retry", "gave up", (subject) => !hasGivenUp(subject.memory, subject.scope))],
    work: async (subject, io, _handoff, execution) => {
      if (startRefusal !== null) { refusedStarts += 1; throw new Error(startRefusal) }
      started += 1
      const worker = session(subject.id === "one" ? "worker" : `worker-${subject.id}`)
      roster = [...roster.filter((entry) => entry.id !== worker.id), worker]
      if (execution.kind === "assignment") await io.workers.send(worker, `Fix ${subject.id} at ${subject.scope}. File with assignmentId: "${execution.assignment.id}"`, ["brief"], `brief-${execution.assignment.id}`)
      return { kind: "started", relayed: null, session: rebrief === null ? worker : { ...worker, briefedAt: subject.scope }, stamp: subject.scope }
    },
  }
  const identity: Lane<Subject, null, LaneIo<Report>, "working", Name> = {
    name: "cleanup", switch: null, needsWorker: false, rebrief: null, hears: [], rules: [rule("hasSession", "", (subject) => subject.memory.sessions.cleanup !== undefined)],
    work: async () => ({ kind: "retired", session: null }),
  }
  const create = () => makeLaneStore({
    watch: UNWATCHED,
    io, source, lanes: identityLane ? [lane, identity] : [lane], switches: ["working"] as const,
    state: { name: "test", version: 5, keyOf: String },
    ledger: { station: "test", subjectOf: (subject: Subject) => ({ id: subject.id, url: "", title: subject.id }), records: () => true },
    settleCall: { station: "test", keyField: "id" },
    reminder: (subject, lane) => `remind ${subject.id} ${lane}`,
    settle: async (subject, report, filed): Promise<Outcome<null, Name>> => {
      settling?.()
      settling = null
      if (settleDelay !== null) {
        const gate = settleDelay
        settleDelay = null
        await gate.promise
      }
      if (settleRefusal !== null) throw settleRefusal
      const refusedHere = refusalsBySubject.get(subject.id)
      if (refusedHere !== undefined) throw refusedHere
      settlements += 1
      if (report.kind === "question") return { kind: "question", session: filed.session, question: { text: "Need a choice", options: [] }, draft: null }
      if (report.kind === "stationFails") return { kind: "failed", session: filed.session, stamp: subject.scope, why: "Tend could not verify the push.", error: { category: "station", message: "Tend could not verify the push.", retryable: false } }
      if (report.kind === "failed") return { kind: "failed", session: filed.session, stamp: subject.scope, why: "the tests would not pass" }
      if (report.kind === "ready") return { kind: "handled", session: filed.session, stamp: "head-a", by: filed.lane, landing: { land: false, why: "held for Push", heldFor: [] } }
      if (report.kind === "drafted") return { kind: "drafted", session: filed.session, stamp: subject.scope, draft: null, kept: null }
      if (report.kind === "unclear") return { kind: "cleared", session: filed.session, clears: "fix", instruction: { text: "Re-spec with questions", by: "station" } }
      return { kind: "handled", session: filed.session, stamp: subject.scope, sourceVersion: report.scope, by: filed.lane }
    },
    accounting,
    conditions: { isMet: async () => false },
    pace: { afterAct },
    keepsConversations,
    afterSettle: async () => { followUps += 1; if (afterSettleError !== null) throw afterSettleError },
    verify: async (_subject, _uncertain, _io, neverRan) => {
      checks += 1
      if (verifyRefusal !== null) throw verifyRefusal
      return startsAreChecked && await neverRan() ? "absent" : verdict
    },
    onStuck: async (subject, trouble) => {
      if (handOffRefusal !== null) throw handOffRefusal
      handedOn.push(`${subject?.id ?? "pass"} ${trouble.kind}:${trouble.lane} after ${trouble.attempts}: ${trouble.why}`)
    },
  })
  return {
    create, io, source, lane,
    setFacts: (next: Facts[]) => { facts = next },
    holdRoster: () => { const gate = deferred(); rosterHold = gate; return { release: gate.resolve } },
    onPeek: (meanwhile: () => Promise<void>) => { duringPeek = meanwhile },
    setRoster: (next: Session[]) => { roster = next },
    onRead: (meanwhile: () => void | Promise<void>) => { duringRead = meanwhile },
    verifyRefuses: (error: Error | null) => { verifyRefusal = error },
    file: () => saved,
    seedFile: (text: string) => { saved = text },
    delay: () => { const gate = deferred(); delayNext = gate; return { gate, entered: new Promise<void>((resolve) => { writing = resolve }) } },
    delaySettle: () => { const gate = deferred(); settleDelay = gate; return { gate, entered: new Promise<void>((resolve) => { settling = resolve }) } },
    fail: () => { failNext = true },
    report: (item: Report, id = "report", worker = "worker") => reports.push({ id, session: worker, report: item }),
    effects: () => settlements,
    followUps: () => followUps,
    pendingReportIds: () => reports.map(({ id }) => id),
    messages: () => [...messages],
    clearMessages: () => { messages.length = 0 },
    onBeforeSend: (inspect: (body: string) => Promise<void>) => { beforeSend = inspect },
    rebriefWith: (next: NonNullable<typeof rebrief>) => { rebrief = next },
    failAfterSettle: (error: Error | null) => { afterSettleError = error },
    failSettlement: (error: Error | null) => { settleRefusal = error },
    failSettlementOf: (id: string, error: Error | null) => { if (error === null) refusalsBySubject.delete(id); else refusalsBySubject.set(id, error) },
    starts: () => started,
    refuseStarts: (why: string | null) => { startRefusal = why },
    configureAgents: (fingerprint: string | null) => { configuration = fingerprint },
    refuseStops: (why: string | null) => { stopRefusal = why },
    stops: () => stops,
    verifyAs: (next: Verified) => { verdict = next },
    checkStarts: () => { startsAreChecked = true },
    checks: () => checks,
    handedOn: () => [...handedOn],
    refuseHandOff: (error: Error | null) => { handOffRefusal = error },
    refusedStarts: () => refusedStarts,
    warnings: () => [...warnings],
    now: (value: number) => { now = value },
  }
}

const troublesOf = (store: { read: () => { memories: Map<unknown, Memory<null, Name>> } }): string =>
  [...store.read().memories.values()].flatMap((memory) => memory.troubles.map((trouble) => `${trouble.kind}: ${trouble.why}`)).join("\n")

const start = async (setup: ReturnType<typeof fixture>) => {
  const store = setup.create()
  await store.refresh()
  await store.actions.setSwitch("working", "on")
  await store.tick()
  const assignment = store.read().engine.assignments.at(-1)!
  expect(assignment).toBeDefined()
  return { store, assignment }
}

const noted = (scope: string, credit: "confirm" | "complete"): Effect<LaneIo<Report>, Memory<null, Name>, string> => ({
  intent: (effectId) => ({ kind: "note", payload: `note:${effectId}` }),
  scope,
  reopenRoute: null,
  run: async (_io, effectId) => `posted-${effectId}`,
  then: (memory, posted) => ({ ...memory, handledSources: { ...memory.handledSources, fix: posted } }),
  credit,
})

describe("one subject's failure stays with that subject", () => {
  test("a settlement that throws is written on its own subject as trouble; the other subject's report settles in the same pass, and the pass that settles it clears the trouble", async () => {
    const setup = fixture()
    setup.setFacts([{ id: "one", scope: "head-a", ids: ["A"] }, { id: "two", scope: "head-b", ids: ["B"] }])
    const { store } = await start(setup)
    const assignmentOf = (route: string) => store.read().engine.assignments.find((entry) => entry.route === route)!.id
    setup.report({ kind: "done", assignmentId: assignmentOf("one:fix") }, "a-report", "worker")
    setup.report({ kind: "done", assignmentId: assignmentOf("two:fix") }, "b-report", "worker-two")
    setup.failSettlementOf("one", new SettlementNotApplied("the source refused the comment"))
    await store.tick()
    expect(troublesOf(store)).toBe("settle: the source refused the comment")
    expect(setup.warnings()).toContain("one: settle on the fix lane failed: the source refused the comment")
    expect(setup.pendingReportIds()).toEqual(["a-report"])
    expect(store.read().engine.receipts.map(({ id }) => id)).toEqual(["B"])
    setup.failSettlementOf("one", null)
    await store.tick()
    await store.tick()
    expect(troublesOf(store)).toBe("")
    expect(setup.pendingReportIds()).toEqual([])
    expect(store.read().engine.receipts.map(({ id }) => id)).toEqual(["B", "A"])
  })

  test("a failed step runs again after 1, 2, 4 and 8 passes, and a refused start counts on the same ladder instead of retrying every pass", async () => {
    const setup = fixture()
    const store = setup.create()
    await store.refresh()
    setup.refuseStarts("the workspace policy refuses this branch")
    await store.actions.setSwitch("working", "on")
    const tried: number[] = []
    for (let pass = 1; pass <= 8; pass += 1) {
      const before = setup.refusedStarts()
      await store.tick()
      if (setup.refusedStarts() > before) tried.push(pass)
    }
    expect(tried).toEqual([1, 2, 4, 8])
    expect(troublesOf(store)).toContain("start: Could not start fix for one: the workspace policy refuses this branch")
    setup.refuseStarts(null)
    for (let pass = 9; pass <= 16; pass += 1) await store.tick()
    expect(troublesOf(store)).toBe("")
    expect(setup.starts()).toBe(1)
  })

  test("GitHub answering a 5xx with an HTML page reads as one line, is retried every pass, and is never a strike", async () => {
    const setup = fixture()
    const store = setup.create()
    await store.refresh()
    setup.refuseStarts("gh exited with status 1. non-200 OK status code: 502 Bad Gateway body: \"<html>\r\n<head><title>502 Bad Gateway</title></head>\r\n<body><center><h1>502 Bad Gateway</h1></center><hr><center>nginx</center></body></html>\"")
    await store.actions.setSwitch("working", "on")
    const tried: number[] = []
    for (let pass = 1; pass <= 6; pass += 1) {
      const before = setup.refusedStarts()
      await store.tick()
      if (setup.refusedStarts() > before) tried.push(pass)
    }
    expect(tried).toEqual([1, 2, 3, 4, 5, 6])
    expect(setup.handedOn()).toEqual([])
    const remembered = JSON.stringify(store.memoryOf("one"))
    expect(remembered).toContain("GitHub answered 502; retrying")
    expect(remembered).not.toContain("<html")
    expect(remembered).not.toContain("Try again")
    expect(store.memoryOf("one").troubles.every((trouble) => trouble.attempts === 0 && trouble.retryable)).toBe(true)
  })

  test("a start refused because its message body is too large is handed on after one try, since retrying cannot shrink it", async () => {
    const setup = fixture()
    const store = setup.create()
    await store.refresh()
    setup.refuseStarts("A message body is at most 16 KiB; this one is 17782 bytes.")
    await store.actions.setSwitch("working", "on")
    await store.tick()
    expect(setup.handedOn()).toHaveLength(1)
    for (let pass = 2; pass <= 9; pass += 1) await store.tick()
    expect(setup.refusedStarts()).toBe(1)
    expect(setup.handedOn()).toEqual(["one start:fix after 1: Could not start fix for one: A message body is at most 16 KiB; this one is 17782 bytes.. Retrying cannot fix it."])
  })

  test("a start the agent configuration refuses is tried once, handed on once, and tried again only once that configuration changes", async () => {
    const setup = fixture()
    const store = setup.create()
    await store.refresh()
    setup.configureAgents("policy-1 accounts-3")
    setup.refuseStarts('No Claude Code account is named "personal" on this machine.')
    await store.actions.setSwitch("working", "on")
    for (let pass = 1; pass <= 40; pass += 1) await store.tick()
    expect(setup.refusedStarts()).toBe(1)
    expect(setup.handedOn()).toEqual(['one start:fix after 1: Could not start fix for one: No Claude Code account is named "personal" on this machine.. It starts again once the agent settings or accounts change.'])

    setup.configureAgents("policy-1 accounts-4")
    await store.tick()
    expect(setup.refusedStarts()).toBe(2)
    for (let pass = 1; pass <= 20; pass += 1) await store.tick()
    expect(setup.refusedStarts()).toBe(2)

    setup.refuseStarts(null)
    setup.configureAgents("policy-2 accounts-4")
    await store.tick()
    expect(setup.refusedStarts()).toBe(2)
    expect(troublesOf(store)).toBe("")
  })

  test("a fence crossing and a program not installed are configuration refusals too", async () => {
    for (const why of ['The station "PRs" may not run claude-code: the agent "claude-code" is outside its fence.', "Codex is not installed on this machine."]) {
      const setup = fixture()
      const store = setup.create()
      await store.refresh()
      setup.configureAgents("policy-1 accounts-1")
      setup.refuseStarts(why)
      await store.actions.setSwitch("working", "on")
      for (let pass = 1; pass <= 20; pass += 1) await store.tick()
      expect(setup.refusedStarts()).toBe(1)
    }
  })

  test("on a daemon that does not say its agent configuration, a configuration refusal climbs the ladder as before", async () => {
    const setup = fixture()
    const store = setup.create()
    await store.refresh()
    setup.refuseStarts('No Claude Code account is named "personal" on this machine.')
    await store.actions.setSwitch("working", "on")
    for (let pass = 1; pass <= 16; pass += 1) await store.tick()
    expect(setup.refusedStarts()).toBe(5)
    expect(setup.handedOn()).toEqual(['one start:fix after 5: Could not start fix for one: No Claude Code account is named "personal" on this machine.. Try again.'])
  })

  test("two steps failing on one subject each climb their own ladder, and both are handed on", async () => {
    const setup = fixture()
    const store = setup.create()
    await store.refresh()
    setup.refuseStarts("the workspace policy refuses this branch")
    await store.actions.setSwitch("working", "on")
    for (let pass = 1; pass <= 20; pass += 1) {
      await store.step("one", "fix", async () => { throw new Error("the source refused the label") }, "clears")
      await store.tick()
    }
    expect([...setup.handedOn()].sort()).toEqual([
      "one start:fix after 5: Could not start fix for one: the workspace policy refuses this branch. Try again.",
      "one station:fix after 5: the source refused the label",
    ])
  })

  test("an uncertain report the check finds absent is freed: the next pass reads it again and its settled assignment acknowledges it", async () => {
    const setup = fixture()
    const { store, assignment } = await start(setup)
    setup.report({ kind: "done", assignmentId: assignment.id }, "follow-on")
    setup.failAfterSettle(new Error("follow-on refused"))
    await store.tick()
    expect(troublesOf(store)).toContain("after follow-on refused")
    setup.failAfterSettle(null)
    setup.verifyAs("absent")
    await store.tick()
    await store.tick()
    expect(setup.pendingReportIds()).toEqual([])
    expect([setup.effects(), setup.followUps()]).toEqual([1, 1])
    expect(troublesOf(store)).toBe("")
  })

  test("an uncertain effect the check cannot tell about is checked again on the ladder, never left for a person", async () => {
    const setup = fixture()
    const { store, assignment } = await start(setup)
    setup.report({ kind: "done", assignmentId: assignment.id }, "follow-on")
    setup.failAfterSettle(new Error("follow-on refused"))
    await store.tick()
    const checked: number[] = []
    for (let pass = 1; pass <= 8; pass += 1) {
      const before = setup.checks()
      await store.tick()
      if (setup.checks() > before) checked.push(pass)
    }
    expect(checked).toEqual([1, 3, 7])
    expect(troublesOf(store)).toContain("effect: Tend cannot tell whether one's fix report reached its source")
  })

  test("an effect the check says it can never verify is handed on at once", async () => {
    const setup = fixture()
    const { store, assignment } = await start(setup)
    setup.report({ kind: "done", assignmentId: assignment.id }, "follow-on")
    setup.failAfterSettle(new Error("follow-on refused"))
    await store.tick()
    setup.verifyRefuses(new CannotRetry("the report left its mailbox"))
    await store.tick()
    expect(setup.handedOn()).toEqual(["one effect:fix after 2: the report left its mailbox"])
  })

  test("a step whose ladder runs out is handed on once, keeps its trouble, and is not handed on again", async () => {
    const setup = fixture()
    const store = setup.create()
    await store.refresh()
    setup.refuseStarts("the workspace policy refuses this branch")
    await store.actions.setSwitch("working", "on")
    for (let pass = 1; pass <= 15; pass += 1) await store.tick()
    expect(setup.handedOn()).toEqual([])
    await store.tick()
    expect(setup.handedOn()).toEqual(["one start:fix after 5: Could not start fix for one: the workspace policy refuses this branch. Try again."])
    for (let pass = 17; pass <= 40; pass += 1) await store.tick()
    expect(setup.handedOn()).toHaveLength(1)
    expect(troublesOf(store)).toContain("start: ")
  })

  test("a worker that fails until the lane gives up is handed on at once, and the trouble ends when the subject moves on", async () => {
    const setup = fixture()
    const { store, assignment } = await start(setup)
    for (let failures = 1; failures <= 4; failures += 1) {
      setup.report({ kind: "failed", assignmentId: assignment.id }, `failure-${failures}`)
      await store.tick()
    }
    expect(setup.handedOn()).toEqual([expect.stringMatching(/^one worker:fix after 1: its worker failed 4 times/)])
    setup.setFacts([{ id: "one", scope: "head-b", ids: ["A"] }])
    await store.refresh()
    await store.tick()
    expect(troublesOf(store)).toBe("")
  })

  test("a worker that never reports is briefed at most twice, then the station stops and says it may lack its actions", async () => {
    const setup = fixture(defaultAccounting, true)
    const { store } = await start(setup)
    const briefed = () => setup.messages().filter((message) => message.kind === "brief" && message.session === "worker").length
    for (let pass = 1; pass <= 4; pass += 1) {
      setup.setRoster([{ ...session("worker"), running: false, turnEnd: { kind: "ended" } }])
      await store.refresh()
      await store.tick()
    }
    expect(briefed()).toBeLessThanOrEqual(2)
    expect(setup.handedOn()).toEqual(["one worker:fix after 1: worker received the brief but never reported: its turn ended without a report"])
  })

  test("a worker missing from the live listing is unknown, not quit: two ticks without it count no failure", async () => {
    const setup = fixture(defaultAccounting, true)
    const { store } = await start(setup)
    setup.setRoster([session("worker")])
    await store.refresh()
    await store.tick()
    expect(store.memoryOf("one").sessions.fix).toMatchObject({ running: true, seenLive: true })
    setup.setRoster([])
    for (let pass = 1; pass <= 2; pass += 1) {
      await store.refresh()
      await store.tick()
    }
    expect(store.memoryOf("one").failures).toEqual({})
    expect(setup.handedOn()).toEqual([])
  })

  test("a worker seen gone without a report is a quit, and the give-up names that its session ended", async () => {
    const setup = fixture(defaultAccounting, true)
    const { store } = await start(setup)
    for (let pass = 1; pass <= 4; pass += 1) {
      setup.setRoster([{ ...session("worker"), running: false, alive: false, offBoard: true }])
      await store.refresh()
      await store.tick()
      setup.setRoster([session("worker")])
      await store.refresh()
      await store.tick()
    }
    expect(store.memoryOf("one").failures.fix).toMatchObject({ why: "quit without reporting", count: 2 })
    expect(setup.handedOn()).toEqual(["one worker:fix after 1: worker received the brief but never reported: its session ended without a report"])
  })

  test("a report filed after a never-reported give-up at the same head is accepted and settles the lane", async () => {
    const setup = fixture(defaultAccounting, true)
    const { store, assignment } = await start(setup)
    for (let pass = 1; pass <= 4; pass += 1) {
      setup.setRoster([{ ...session("worker"), running: false, alive: false, offBoard: true }])
      await store.refresh()
      await store.tick()
      setup.setRoster([session("worker")])
      await store.refresh()
      await store.tick()
    }
    expect(hasGivenUp(store.memoryOf("one"), "head-a")).toBe(true)
    setup.report({ kind: "done", assignmentId: assignment.id }, "late")
    await store.tick()
    expect(setup.pendingReportIds()).toEqual([])
    expect(store.memoryOf("one").handled.fix).toBe("head-a")
    expect(store.read().engine.assignments.find(({ id }) => id === assignment.id)?.status).toBe("completed")
  })

  test("a worker that gives up in the same pass another step fails on its subject is still handed on", async () => {
    const setup = fixture()
    const { store, assignment } = await start(setup)
    for (let failures = 1; failures <= 3; failures += 1) {
      setup.report({ kind: "failed", assignmentId: assignment.id }, `failure-${failures}`)
      await store.tick()
    }
    setup.failAfterSettle(new Error("follow-on refused"))
    setup.report({ kind: "failed", assignmentId: assignment.id }, "failure-4")
    await store.tick()
    expect(setup.handedOn()).toEqual([expect.stringMatching(/^one worker:fix after 1: its worker failed 4 times/)])
  })

  test("a lane that gave up before trouble was kept is handed on by the first pass that reads it", async () => {
    const setup = fixture()
    const { store, assignment } = await start(setup)
    for (let failures = 1; failures <= 4; failures += 1) {
      setup.report({ kind: "failed", assignmentId: assignment.id }, `failure-${failures}`)
      await store.tick()
    }
    const saved = JSON.parse(setup.file()!) as { memories: Record<string, Record<string, unknown>> }
    setup.seedFile(JSON.stringify({ ...saved, memories: { one: { ...saved.memories.one, troubles: [] } } }))
    const restarted = setup.create()
    await restarted.load()
    await restarted.refresh()
    await restarted.tick()
    expect(setup.handedOn()).toHaveLength(2)
    expect(setup.handedOn()[1]).toMatch(/^one worker:fix after 1: its worker failed 4 times/)
  })

  test("a failure the station meets while settling, which retrying cannot fix, gives the lane up at this stamp and is handed on", async () => {
    const setup = fixture()
    const { store, assignment } = await start(setup)
    setup.report({ kind: "stationFails", assignmentId: assignment.id }, "station-fails")
    await store.tick()
    expect(store.memoryOf("one").question).toBeNull()
    expect(setup.handedOn()).toEqual(["one report:fix after 1: Tend could not verify the push."])
  })

  test("a hand-off that throws is warned about and tried again next pass", async () => {
    const setup = fixture()
    const { store, assignment } = await start(setup)
    setup.refuseHandOff(new Error("the lead is not reachable"))
    for (let failures = 1; failures <= 4; failures += 1) {
      setup.report({ kind: "failed", assignmentId: assignment.id }, `failure-${failures}`)
      await store.tick()
    }
    expect(setup.handedOn()).toEqual([])
    expect(setup.warnings().join("\n")).toContain("could not be handed on: the lead is not reachable")
    setup.refuseHandOff(null)
    await store.tick()
    await store.tick()
    expect(setup.handedOn()).toHaveLength(1)
  })

  test("trouble outlives a restart, and a file that carries a malformed trouble is refused", async () => {
    const setup = fixture()
    const { store, assignment } = await start(setup)
    setup.report({ kind: "done", assignmentId: assignment.id }, "a-report")
    setup.failSettlementOf("one", new Error("refused"))
    await store.tick()
    const restarted = setup.create()
    await restarted.load()
    expect(troublesOf(restarted)).toBe("settle: refused")
    setup.seedFile(setup.file()!.replace('"kind": "settle"', '"kind": "nonsense"'))
    await expect(setup.create().load()).rejects.toThrow("Invalid lane trouble")
  })

  test("a worker that refuses to stop is stopped again on the ladder until it does", async () => {
    const setup = fixture()
    const { store } = await start(setup)
    setup.refuseStops("the pane did not answer")
    await store.actions.stop("one")
    await store.tick()
    expect(troublesOf(store)).toBe("stop: Could not stop one's worker: the pane did not answer.")
    setup.refuseStops(null)
    await store.tick()
    await store.tick()
    expect(setup.stops()).toBe(1)
    expect(troublesOf(store)).toBe("")
  })

  test("a settlement handed on as stuck ends with its lane's session: once the worker is gone nothing more is owed", async () => {
    const setup = fixture()
    const { store, assignment } = await start(setup)
    setup.report({ kind: "done", assignmentId: assignment.id }, "a-report")
    setup.failSettlementOf("one", new SettlementNotApplied("the source refused the comment"))
    for (let pass = 1; pass <= 16; pass += 1) await store.tick()
    expect(setup.handedOn()).toEqual(["one settle:fix after 5: the source refused the comment"])
    await store.update("one", (memory) => ({ ...memory, sessions: {} }))
    await store.tick()
    expect(troublesOf(store)).toBe("")
    expect(setup.handedOn()).toHaveLength(1)
  })

  test("a refused stop outlives a restart: the restarted store keeps stopping the worker and hands it on when the ladder runs out", async () => {
    const setup = fixture()
    const { store } = await start(setup)
    setup.refuseStops("the pane did not answer")
    await store.actions.stop("one")
    await store.tick()
    const restarted = setup.create()
    await restarted.load()
    await restarted.refresh()
    for (let pass = 1; pass <= 20; pass += 1) await restarted.tick()
    expect(setup.handedOn()).toEqual(["one stop:null after 5: Could not stop one's worker: the pane did not answer."])
    setup.refuseStops(null)
    for (let pass = 1; pass <= 20; pass += 1) await restarted.tick()
    expect(setup.stops()).toBe(1)
    expect(troublesOf(restarted)).toBe("")
  })

  test("a worker that never stops but leaves the board ends the stop trouble with it", async () => {
    const setup = fixture()
    const { store } = await start(setup)
    setup.refuseStops("the pane did not answer")
    await store.actions.stop("one")
    await store.tick()
    setup.setRoster([])
    await store.refresh()
    await store.tick()
    expect(troublesOf(store)).toBe("")
    expect(setup.handedOn()).toEqual([])
  })

  test("a question saved before questions carried options or who asked loads as the worker's question with no options", async () => {
    const setup = fixture()
    const { store } = await start(setup)
    await store.tick()
    const saved = JSON.parse(setup.file()!) as { memories: Record<string, Record<string, unknown>> }
    setup.seedFile(JSON.stringify({ ...saved, memories: { one: { ...saved.memories.one, question: { text: "Which base?" } } } }))
    const restarted = setup.create()
    await restarted.load()
    expect(restarted.memoryOf("one").question).toEqual({ text: "Which base?", options: [] })
  })

  test("a pass that hangs past the deadline is let go: the next tick runs a whole pass and the hung one is handed on", async () => {
    const setup = fixture()
    const { store } = await start(setup)
    const hung = deferred()
    const reached = deferred()
    setup.onRead(async () => { reached.resolve(); await hung.promise })
    setup.now(1_000_000)
    void store.tick()
    await reached.promise
    setup.now(1_000_000 + 11 * 60_000)
    await store.tick()
    expect(setup.handedOn()).toEqual(["pass pass:null after 1: a pass begun 11 minutes ago never finished, so the station let it go and began another"])
    hung.resolve()
  })

  test("a let-go pass that finishes after the pass that replaced it keeps the newer facts and acts on nothing", async () => {
    const setup = fixture()
    const { store } = await start(setup)
    const hung = deferred()
    const reached = deferred()
    setup.onRead(async () => { reached.resolve(); await hung.promise })
    setup.now(1_000_000)
    const abandoned = store.tick()
    await reached.promise
    setup.setFacts([{ id: "one", scope: "head-b", ids: ["A"] }])
    setup.now(1_000_000 + 11 * 60_000)
    await store.tick()
    const after = { starts: setup.starts(), messages: setup.messages().length, refreshedAt: store.read().refreshedAt }
    hung.resolve()
    await abandoned
    expect(store.read().subjects.map((subject) => subject.scope)).toEqual(["head-b"])
    expect({ starts: setup.starts(), messages: setup.messages().length, refreshedAt: store.read().refreshedAt }).toEqual(after)
  })

  test("a station that keeps hanging tells the lead once per hang, and again only after a pass has finished", async () => {
    const setup = fixture()
    const { store } = await start(setup)
    const forever = new Promise<void>(() => {})
    let now = 1_000_000
    const hangAt = async () => {
      const reached = deferred()
      setup.onRead(async () => { reached.resolve(); await forever })
      setup.now(now)
      void store.tick()
      await reached.promise
      now += 11 * 60_000
      setup.now(now)
    }
    await hangAt()
    await hangAt()
    await hangAt()
    expect(setup.handedOn()).toHaveLength(1)
    await store.tick()
    expect(setup.handedOn()).toHaveLength(1)
    now += 11 * 60_000
    await hangAt()
    await hangAt()
    expect(setup.handedOn()).toHaveLength(2)
  })

  test("a hang the lead could not be told of is told on the next let-go, once", async () => {
    const setup = fixture()
    const { store } = await start(setup)
    const forever = new Promise<void>(() => {})
    let now = 1_000_000
    const hangAt = async () => {
      const reached = deferred()
      setup.onRead(async () => { reached.resolve(); await forever })
      setup.now(now)
      void store.tick()
      await reached.promise
      now += 11 * 60_000
      setup.now(now)
    }
    setup.refuseHandOff(new Error("the lead is not reachable"))
    await hangAt()
    await hangAt()
    expect(setup.handedOn()).toEqual([])
    setup.refuseHandOff(null)
    await hangAt()
    await hangAt()
    expect(setup.handedOn()).toHaveLength(1)
  })

  test("a pass that ends on a store only seeded still ends the hang it followed, so the next hang is told", async () => {
    const setup = fixture()
    const store = setup.create()
    await store.seed([{ id: "one", scope: "head-a", ids: ["A"] }])
    const forever = new Promise<void>(() => {})
    let now = 1_000_000
    const hangAt = async () => {
      const reached = deferred()
      setup.onRead(async () => { reached.resolve(); await forever })
      setup.now(now)
      void store.tick()
      await reached.promise
      now += 11 * 60_000
      setup.now(now)
    }
    await hangAt()
    await hangAt()
    setup.onRead(() => { throw new Resting(now + 1) })
    await store.tick()
    expect(store.isSeeded()).toBe(true)
    now += 11 * 60_000
    await hangAt()
    await hangAt()
    expect(setup.handedOn()).toHaveLength(2)
  })

  test("a roster read by a let-go pass that lands after its replacement's refresh is ignored: the new worker stays on the board", async () => {
    const setup = fixture(defaultAccounting, true)
    const store = setup.create()
    await store.refresh()
    const stale = setup.holdRoster()
    const abandoned = store.tick()
    await store.actions.setSwitch("working", "on")
    setup.now(100 + 11 * 60_000)
    await store.tick()
    stale.release()
    await abandoned
    expect(store.memoryOf("one").sessions.fix).toMatchObject({ id: "worker", running: true })
    expect(store.memoryOf("one").sessions.fix?.offBoard).toBeUndefined()
  })

  test("a roster read by a let-go pass that lands after its replacement's roster sync is ignored: no quit is recorded against the live worker", async () => {
    const setup = fixture(defaultAccounting, true)
    const store = setup.create()
    await store.refresh()
    const stale = setup.holdRoster()
    const abandoned = store.tick()
    await store.actions.setSwitch("working", "on")
    const now = 100 + 11 * 60_000
    setup.now(now)
    setup.onRead(() => { throw new Resting(now + 60 * 60_000) })
    await store.tick()
    await store.tick()
    expect(store.memoryOf("one").sessions.fix).toMatchObject({ id: "worker", running: true, seenLive: true })
    stale.release()
    await abandoned
    await store.tick()
    expect(store.memoryOf("one").sessions.fix).toMatchObject({ id: "worker", running: true })
    expect(store.memoryOf("one").failures.fix).toBeUndefined()
  })

  test("a roster read by a let-go pass that lands mid-pass leaves a worker still to stop on the list", async () => {
    const setup = fixture(defaultAccounting, true)
    setup.setFacts([{ id: "one", scope: "head-a", ids: ["A"] }, { id: "two", scope: "head-b", ids: ["B"] }])
    const store = setup.create()
    await store.refresh()
    const stale = setup.holdRoster()
    const abandoned = store.tick()
    await store.actions.setSwitch("working", "on")
    setup.now(100 + 11 * 60_000)
    await store.tick()
    setup.refuseStops("the pane did not answer")
    await store.actions.stop("one")
    await store.tick()
    expect(store.memoryOf("one").unstopped.map((session) => session.id)).toEqual(["worker"])
    setup.onPeek(async () => {
      stale.release()
      await abandoned
    })
    await store.tick()
    expect(store.memoryOf("one").unstopped.map((session) => session.id)).toEqual(["worker"])
  })
})

describe("lane runtime commits and assignments", () => {
  test("a station can choose an effect bypass while automatic work remains suspended and no press is stored", async () => {
    if (defaultAccounting.kind !== "obligations") throw new Error("Expected obligation accounting")
    const setup = fixture({ ...defaultAccounting, assignment: (subject, lane, engine, use) => subject.memory.pressed || use === "effect" ? defaultAccounting.assignment(subject, lane, engine, use) : null })
    const store = setup.create()
    await store.refresh()
    await store.actions.setSwitch("working", "on")
    await store.tick()
    expect(setup.starts()).toBe(0)
    const posted = await store.effect("one", "fix", noted("head-a", "complete"))
    expect(posted).toStartWith("posted-")
    expect(store.memoryOf("one").handledSources.fix).toBe(posted)
    expect(store.memoryOf("one")).toMatchObject({ pressed: false, pending: null })
    await store.tick()
    expect(setup.starts()).toBe(0)
  })

  test("missing work or a missing worker states the absence without promising refresh will restore it", async () => {
    const setup = fixture()
    const store = setup.create()
    await store.refresh()
    const refusal = async (call: Promise<unknown>): Promise<string> => { try { await call; return "No refusal" } catch (error) { return error instanceof Error ? error.message : String(error) } }
    expect(await refusal(store.perform("gone", "fix", setup.lane.work))).toBe("gone is no longer on the board.")
    expect(await refusal(store.actions.press("gone", "fix"))).toBe("gone is no longer on the board.")
    expect(await refusal(store.actions.tell("one", "fix", "Send this"))).toBe("one has no fix worker to tell.")
  })

  test("a pending file write is not published and cannot overwrite a later action when writes complete", async () => {
    const setup = fixture({ kind: "identity" })
    const store = setup.create()
    await store.refresh()
    const { gate, entered } = setup.delay()
    const first = store.actions.mute("one", "head-a")
    await entered
    const second = store.actions.setSwitch("working", "on")
    expect(store.memoryOf("one").mutedAt).toBeNull()
    gate.resolve()
    await Promise.all([first, second])
    const restarted = setup.create()
    await restarted.load()
    expect(restarted.memoryOf("one").mutedAt).toBe("head-a")
    expect(restarted.read().switches.working).toBe("on")
  })

  test("a failed write refuses publication and a retry keeps the last durable state", async () => {
    const setup = fixture({ kind: "identity" })
    const store = setup.create()
    await store.refresh()
    setup.fail()
    await expect(store.actions.mute("one", "head-a")).rejects.toThrow("disk refused")
    expect(store.memoryOf("one").mutedAt).toBeNull()
    await store.actions.mute("one", "head-b")
    const restarted = setup.create()
    await restarted.load()
    expect(restarted.memoryOf("one").mutedAt).toBe("head-b")
  })

  test("a failed assignment write refuses dispatch and retry captures one durable ID", async () => {
    const setup = fixture()
    const store = setup.create()
    await store.refresh()
    setup.fail()
    await expect(store.perform("one", "fix", setup.lane.work)).rejects.toThrow("disk refused")
    expect(setup.starts()).toBe(0)
    expect(store.read().engine.assignments).toEqual([])
    const restarted = setup.create()
    await restarted.refresh()
    await restarted.perform("one", "fix", setup.lane.work)
    expect(restarted.read().engine.assignments).toHaveLength(1)
    expect(setup.starts()).toBe(1)
  })

  test("a refused external start keeps an abandoned history entry and retries in a new assignment", async () => {
    const setup = fixture()
    const store = setup.create()
    await store.refresh()
    const refused = await store.perform("one", "fix", async () => { throw new Error("worker refused") })
    expect(refused).toBeNull()
    expect(store.memoryOf("one").actionError).toContain("worker refused")
    expect(store.read().engine.assignments).toMatchObject([{ status: "abandoned", ids: ["A"] }])
    const assignmentId = store.read().engine.assignments[0]!.id
    await store.perform("one", "fix", setup.lane.work)
    expect(store.read().engine.assignments.map(({ status }) => status)).toEqual(["abandoned", "assigned"])
    const nextId = store.read().engine.assignments[1]!.id
    expect(nextId).not.toBe(assignmentId)
    expect(store.memoryOf("one").bindings.fix).toMatchObject({ assignmentId: nextId })
  })

  test("credit at accepted delegation does not swallow its first worker report", async () => {
    if (defaultAccounting.kind !== "obligations") throw new Error("Expected obligation accounting")
    const setup = fixture({ ...defaultAccounting, outcome: (subject, outcome, assignment) => outcome.kind === "started" ? { kind: "complete", scope: assignment.scope } : defaultAccounting.outcome(subject, outcome, assignment) })
    const { store, assignment } = await start(setup)
    expect(store.read().engine.receipts.map(({ id }) => id)).toEqual(["A"])
    setup.report({ kind: "done", assignmentId: assignment.id }, "worker-finished")
    await store.tick()
    expect(setup.effects()).toBe(1)
    expect(store.memoryOf("one").bindings.fix).toMatchObject({ assignmentId: assignment.id, phase: "completed" })
    setup.report({ kind: "done", assignmentId: assignment.id }, "duplicate")
    await store.tick()
    expect(setup.effects()).toBe(1)
  })

  test("a workerless direct action completes its captured IDs through the same bridge", async () => {
    const setup = fixture()
    const store = setup.create()
    await store.refresh()
    const outcome = await store.perform("one", "fix", async () => ({ kind: "acted", stamp: "head-a" }))
    expect(outcome).toEqual({ kind: "acted", stamp: "head-a" })
    expect(store.read().engine.receipts).toMatchObject([{ scope: "head-a", id: "A" }])
    expect(store.memoryOf("one").sessions).toEqual({})
    const restarted = setup.create()
    await restarted.load()
    expect(restarted.read().engine.receipts).toHaveLength(1)
  })

  test("captures durable assignment and immutable IDs before worker work begins", async () => {
    const setup = fixture()
    const store = setup.create()
    await store.refresh()
    await store.actions.setSwitch("working", "on")
    const outcome = await store.perform("one", "fix", async (subject, _io, _handoff, execution) => {
      expect(execution.kind).toBe("assignment")
      const reloaded = setup.create()
      await reloaded.load()
      expect(reloaded.read().engine.assignments).toMatchObject([{ scope: "head-a", ids: ["A"] }])
      setup.setFacts([{ id: "one", scope: "head-a", ids: ["A", "B"] }])
      return { kind: "started", relayed: null, session: session("worker"), stamp: subject.scope }
    })
    expect(outcome?.kind).toBe("started")
    expect(store.read().engine.assignments[0]?.ids).toEqual(["A"])
    await store.refresh()
    expect(store.read().engine.assignments).toHaveLength(1)
    expect(store.read().subjects[0]?.ids).toEqual(["A", "B"])
  })

  test("A's uncertain report stays visible and unacknowledged while B starts and settles across restart", async () => {
    const setup = fixture()
    const { store, assignment: a } = await start(setup)
    setup.report({ kind: "done", assignmentId: a.id }, "uncertain-a")
    const { gate, entered } = setup.delaySettle()
    const first = store.tick()
    await entered
    setup.fail()
    gate.resolve()
    await first
    expect(troublesOf(store)).toContain("disk refused")
    expect(setup.effects()).toBe(1)
    setup.setFacts([{ id: "one", scope: "head-a", ids: ["A"] }, { id: "two", scope: "head-b", ids: ["B"] }])
    await store.refresh()
    await store.tick()
    expect(store.memoryOf("one").uncertainEffects["uncertain-a"]).toMatchObject({ kind: "report", assignmentId: a.id, status: "uncertain" })
    expect(store.memoryOf("one").actionError).toContain("next pass")
    await store.write("one", { ...store.memoryOf("one"), actionError: null })
    expect(store.memoryOf("one").actionError).toContain("next pass")
    await expect(store.perform("one", "fix", setup.lane.work)).rejects.toThrow("Tend can't tell whether it ran")
    await expect(store.actions.press("one", "fix", { text: "Try A again", by: "user" })).rejects.toThrow("Tend can't tell whether it ran")
    expect(setup.starts()).toBe(2)
    const b = store.read().engine.assignments.find(({ route }) => route === "two:fix")!
    setup.report({ kind: "done", assignmentId: b.id }, "b-report", "worker-two")
    await store.tick()
    const restarted = setup.create()
    await restarted.load()
    await restarted.refresh()
    await restarted.tick()
    expect(setup.effects()).toBe(2)
    expect(restarted.read().engine.receipts.map(({ id }) => id)).toEqual(["B"])
    expect(restarted.memoryOf("one").uncertainEffects["uncertain-a"]).toMatchObject({ assignmentId: a.id })
    await restarted.reconcileReport("one", "fix", "uncertain-a", { kind: "settled", outcome: { kind: "handled", session: session("worker"), stamp: "head-a", by: "fix" } })
    expect(restarted.read().engine.receipts.map(({ id }) => id)).toEqual(["B", "A"])
    expect(restarted.memoryOf("one").actionError).toBeNull()
  })

  test("unclassified mailbox failure still stops the pass rather than being treated as uncertainty", async () => {
    const setup = fixture()
    setup.setFacts([{ id: "one", scope: "head-a", ids: ["A"] }, { id: "two", scope: "head-b", ids: ["B"] }])
    const { store } = await start(setup)
    setup.io.reports.peek = async () => { throw new Error("mailbox unreadable") }
    await store.tick(); expect(troublesOf(store)).toContain("mailbox unreadable")
    expect(store.memoryOf("one").uncertainEffects).toEqual({})
    expect(store.memoryOf("two").uncertainEffects).toEqual({})
  })

  test("a declared no-effect refusal leaves the queued report retryable", async () => {
    const setup = fixture()
    const { store, assignment } = await start(setup)
    setup.report({ kind: "done", assignmentId: assignment.id }, "read-refused")
    setup.failSettlement(new SettlementNotApplied("The current head could not be read"))
    await store.tick(); expect(troublesOf(store)).toContain("current head")
    expect(store.memoryOf("one").uncertainEffects).toEqual({})
    setup.failSettlement(null)
    await store.tick()
    expect(setup.effects()).toBe(1)
    expect(store.read().engine.receipts.map(({ id }) => id)).toEqual(["A"])
  })

  test("effects with an uncommitted outcome stay uncertain across restart until explicit reconciliation", async () => {
    const setup = fixture()
    const { store, assignment } = await start(setup)
    setup.report({ kind: "done", assignmentId: assignment.id }, "uncertain")
    const { gate, entered } = setup.delaySettle()
    const reporting = store.tick()
    await entered
    setup.fail()
    gate.resolve()
    await reporting; expect(troublesOf(store)).toContain("disk refused")
    expect(setup.effects()).toBe(1)
    const restarted = setup.create()
    await restarted.load()
    await restarted.refresh()
    expect(restarted.memoryOf("one").uncertainEffects.uncertain).toMatchObject({ lane: "fix", assignmentId: assignment.id })
    await restarted.tick()
    expect(restarted.memoryOf("one").actionError).toContain("next pass")
    expect(setup.effects()).toBe(1)
    await restarted.reconcileReport("one", "fix", "uncertain", { kind: "settled", outcome: { kind: "handled", session: session("worker"), stamp: "head-a", by: "fix" } })
    expect(restarted.read().engine.receipts.map(({ id }) => id)).toEqual(["A"])
    expect(restarted.memoryOf("one").uncertainEffects).toEqual({})
    await restarted.tick()
    expect(setup.effects()).toBe(1)
  })

  test("a persisted committed report fails closed on restart until explicit reconciliation", async () => {
    const setup = fixture()
    const { store, assignment } = await start(setup)
    const persisted = JSON.parse(setup.file()!) as { memories: Record<string, Record<string, unknown>> }
    const savedMemory = persisted.memories.one!
    savedMemory.uncertainEffects = {
      interrupted: {
        kind: "report",
        lane: "fix",
        sessionId: "worker",
        assignmentId: assignment.id,
        status: "committed",
      },
    }
    setup.seedFile(JSON.stringify(persisted))
    const restarted = setup.create()
    await restarted.load()
    await restarted.refresh()
    await expect(restarted.perform("one", "fix", setup.lane.work)).rejects.toThrow("Tend can't tell whether it ran")
    expect(restarted.memoryOf("one").uncertainEffects.interrupted).toMatchObject({ status: "committed" })
    expect(setup.effects()).toBe(0)
  })

  test("a failed follow-on effect keeps the report uncertain instead of replaying settlement", async () => {
    const setup = fixture()
    const { store, assignment } = await start(setup)
    setup.report({ kind: "done", assignmentId: assignment.id }, "follow-on")
    setup.failAfterSettle(new Error("follow-on refused"))
    await store.tick(); expect(troublesOf(store)).toContain("follow-on refused")
    expect(store.read().engine.receipts.map(({ id }) => id)).toEqual(["A"])
    expect(store.memoryOf("one").uncertainEffects["follow-on"]).toMatchObject({ assignmentId: assignment.id })
    setup.failAfterSettle(null)
    await store.tick()
    expect(store.memoryOf("one").actionError).toContain("next pass")
    expect(setup.effects()).toBe(1)
  })

  test("an uncertain report can retry only after explicit source verification", async () => {
    const setup = fixture()
    const { store, assignment } = await start(setup)
    setup.report({ kind: "done", assignmentId: assignment.id }, "retry")
    const { gate, entered } = setup.delaySettle()
    const reporting = store.tick()
    await entered
    setup.fail()
    gate.resolve()
    await reporting; expect(troublesOf(store)).toContain("disk refused")
    await store.reconcileReport("one", "fix", "retry", { kind: "retry" })
    await store.tick()
    expect(setup.effects()).toBe(2)
    expect(store.read().engine.receipts.map(({ id }) => id)).toEqual(["A"])
  })

  test("failed report acknowledgement retries ACK after restart without repeating settlement or its follow-up", async () => {
    const setup = fixture()
    const { store, assignment } = await start(setup)
    setup.report({ kind: "done", assignmentId: assignment.id }, "first")
    const acknowledge = setup.io.reports.ack!
    let refuse = true
    let activeStore = store
    const observedPhases: unknown[] = []
    setup.io.reports.ack = async (id) => {
      observedPhases.push(activeStore.memoryOf("one").uncertainEffects[id]?.status)
      if (refuse) { refuse = false; throw new Error("ack refused") }
      await acknowledge(id)
    }
    await store.tick(); expect(troublesOf(store)).toContain("ack refused")
    expect(store.read().engine.receipts.map(({ id }) => id)).toEqual(["A"])
    expect(store.memoryOf("one").uncertainEffects.first).toMatchObject({ status: "acknowledging" })
    expect(store.memoryOf("one").actionError).toBeNull()
    expect(setup.effects()).toBe(1)
    expect(setup.followUps()).toBe(1)

    const restarted = setup.create()
    await restarted.load()
    await restarted.refresh()
    activeStore = restarted
    await restarted.tick()
    expect(setup.effects()).toBe(1)
    expect(setup.followUps()).toBe(1)
    expect(restarted.read().engine.receipts.map(({ id }) => id)).toEqual(["A"])
    expect(restarted.memoryOf("one").uncertainEffects.first).toBeUndefined()
    expect(setup.pendingReportIds()).toEqual([])
    expect(observedPhases).toEqual(["acknowledging", "acknowledging"])
  })

  test("retry-if-uncertain refuses a report still settling and frees it once it is uncertain", async () => {
    const setup = fixture()
    const { store, assignment } = await start(setup)
    setup.report({ kind: "done", assignmentId: assignment.id }, "uncertain")
    const { gate, entered } = setup.delaySettle()
    const reporting = store.tick()
    await entered
    setup.fail()
    gate.resolve()
    await reporting; expect(troublesOf(store)).toContain("disk refused")
    const restarted = setup.create()
    await restarted.load()
    await restarted.refresh()
    expect(restarted.memoryOf("one").uncertainEffects.uncertain).toMatchObject({ status: "processing" })
    await expect(restarted.reconcileReport("one", "fix", "uncertain", { kind: "retry-if-uncertain" })).rejects.toThrow("still settling")
    expect(restarted.memoryOf("one").uncertainEffects.uncertain).toBeDefined()
    await restarted.tick()
    expect(restarted.memoryOf("one").uncertainEffects.uncertain).toMatchObject({ status: "uncertain" })
    await restarted.reconcileReport("one", "fix", "uncertain", { kind: "retry-if-uncertain" })
    expect(restarted.memoryOf("one").uncertainEffects.uncertain).toBeUndefined()
    expect(restarted.memoryOf("one").actionError).toBeNull()
  })

  test("reconcile on an ACK-only report performs acknowledgement without retrying settlement", async () => {
    const setup = fixture()
    const { store, assignment } = await start(setup)
    setup.report({ kind: "done", assignmentId: assignment.id }, "reconcile-ack")
    const acknowledge = setup.io.reports.ack!
    setup.io.reports.ack = async () => { throw new Error("ack refused") }
    await store.tick(); expect(troublesOf(store)).toContain("ack refused")
    setup.io.reports.ack = acknowledge

    await store.reconcileReport("one", "fix", "reconcile-ack", { kind: "retry" })
    expect(setup.effects()).toBe(1)
    expect(setup.followUps()).toBe(1)
    expect(setup.pendingReportIds()).toEqual([])
    expect(store.memoryOf("one").uncertainEffects["reconcile-ack"]).toBeUndefined()
  })

  test("an ACKed report retains its completion receipt if durable claim cleanup fails, and the next pass lets the claim and its trouble go", async () => {
    const setup = fixture()
    const { store, assignment } = await start(setup)
    setup.report({ kind: "done", assignmentId: assignment.id }, "cleanup-failed")
    const acknowledge = setup.io.reports.ack!
    setup.io.reports.ack = async (id) => {
      await acknowledge(id)
      setup.fail()
    }
    await store.tick(); expect(troublesOf(store)).toContain("disk refused")
    expect(setup.pendingReportIds()).toEqual([])
    expect(setup.effects()).toBe(1)
    expect(setup.followUps()).toBe(1)

    const restarted = setup.create()
    await restarted.load()
    await restarted.refresh()
    await restarted.tick()
    expect(setup.effects()).toBe(1)
    expect(setup.followUps()).toBe(1)
    expect(troublesOf(restarted)).toBe("")
    expect(restarted.read().engine.receipts.map(({ id }) => id)).toEqual(["A"])
  })

  test("an acknowledged completion stays retained when its owning session leaves the roster", async () => {
    const setup = fixture()
    const { store, assignment } = await start(setup)
    setup.report({ kind: "done", assignmentId: assignment.id }, "stopped")
    const acknowledge = setup.io.reports.ack!
    setup.io.reports.ack = async () => { throw new Error("ack refused") }
    await store.tick(); expect(troublesOf(store)).toContain("ack refused")
    setup.io.reports.ack = acknowledge
    setup.setRoster([])

    const restarted = setup.create()
    await restarted.load()
    await restarted.refresh()
    await restarted.tick()
    expect(restarted.memoryOf("one").sessions.fix).toBeUndefined()
    expect(restarted.memoryOf("one").uncertainEffects.stopped).toMatchObject({ sessionId: "worker", status: "acknowledging" })
    expect(setup.pendingReportIds()).toEqual(["stopped"])
    expect(setup.effects()).toBe(1)
    expect(setup.followUps()).toBe(1)
  })

  test("reconciling a retired report can ACK from its stored owner without inventing a live session", async () => {
    const setup = fixture()
    const { store, assignment } = await start(setup)
    setup.report({ kind: "done", assignmentId: assignment.id }, "retired")
    setup.failAfterSettle(new Error("follow-up refused"))
    await store.tick(); expect(troublesOf(store)).toContain("follow-up refused")
    expect(store.memoryOf("one").uncertainEffects.retired).toMatchObject({ status: "uncertain", sessionId: "worker" })
    expect(setup.effects()).toBe(1)
    expect(setup.followUps()).toBe(1)

    await store.reconcileReport("one", "fix", "retired", { kind: "settled", outcome: { kind: "retired", session: null } })
    expect(store.memoryOf("one").sessions.fix).toBeUndefined()
    expect(store.memoryOf("one").uncertainEffects.retired).toBeUndefined()
    expect(setup.pendingReportIds()).toEqual([])
    expect(setup.effects()).toBe(1)
    expect(setup.followUps()).toBe(1)
  })

  test("a duplicate or delayed A report cannot cause effects for B after session reuse or restart", async () => {
    const setup = fixture()
    const { store, assignment: a } = await start(setup)
    setup.report({ kind: "done", assignmentId: a.id, scope: "head-a" }, "a")
    await store.tick()
    expect(store.read().engine.receipts.map(({ id }) => id)).toEqual(["A"])
    setup.setFacts([{ id: "one", scope: "head-a", ids: ["A", "B"] }])
    await store.refresh()
    await store.tick()
    const b = store.read().engine.assignments.at(-1)!
    expect(b.id).not.toBe(a.id)
    setup.report({ kind: "done", assignmentId: a.id, scope: "head-a" }, "late-a")
    await store.tick()
    expect(setup.effects()).toBe(1)
    const restarted = setup.create()
    await restarted.load()
    await restarted.refresh()
    setup.report({ kind: "done", assignmentId: a.id, scope: "head-a" }, "repeat-a")
    await restarted.tick()
    expect(setup.effects()).toBe(1)
    expect(restarted.read().engine.receipts.map(({ id }) => id)).toEqual(["A"])
    setup.report({ kind: "done", assignmentId: b.id, scope: "head-a" }, "b")
    await restarted.tick()
    expect(restarted.read().engine.receipts.map(({ id }) => id)).toEqual(["A", "B"])
  })

  test("questions and failures do not credit; an unknown or missing modern identity cannot settle", async () => {
    const setup = fixture()
    const { store, assignment } = await start(setup)
    setup.report({ kind: "question", assignmentId: assignment.id }, "question")
    await store.tick()
    expect(store.read().engine.receipts).toEqual([])
    setup.report({ kind: "done" }, "missing")
    setup.report({ kind: "done", assignmentId: "wrong" }, "unknown")
    await store.tick()
    await store.tick()
    expect(setup.effects()).toBe(1)
    expect(store.read().engine.receipts).toEqual([])
    setup.report({ kind: "failed", assignmentId: assignment.id }, "failed")
    await store.tick()
    expect(store.read().engine.receipts).toEqual([])
    expect(store.read().engine.assignments[0]?.status).toBe("assigned")
    expect(store.memoryOf("one").bindings.fix).toMatchObject({ assignmentId: assignment.id, phase: "running" })
  })

  test("a report and a direct action commit against current state, retaining both effects on restart", async () => {
    const setup = fixture()
    const { store, assignment } = await start(setup)
    setup.report({ kind: "done", assignmentId: assignment.id }, "a")
    const { gate, entered } = setup.delay()
    const action = store.actions.mute("one", "head-a")
    await entered
    const reporting = store.tick()
    const otherAction = store.actions.unmute("one")
    gate.resolve()
    await Promise.all([action, reporting, otherAction])
    const restarted = setup.create()
    await restarted.load()
    expect(restarted.read().engine.receipts.map(({ id }) => id)).toEqual(["A"])
    expect(restarted.memoryOf("one").mutedAt).toBeNull()
  })

  test("a new direct start waits for report settlement before capturing newly owed IDs", async () => {
    const setup = fixture()
    const { store, assignment } = await start(setup)
    await store.actions.setSwitch("working", "off")
    setup.report({ kind: "done", assignmentId: assignment.id }, "a")
    const { gate, entered } = setup.delaySettle()
    const reporting = store.tick()
    await entered
    setup.setFacts([{ id: "one", scope: "head-a", ids: ["A", "B"] }])
    await store.refresh()
    const next = store.perform("one", "fix", async (subject) => ({ kind: "started", relayed: null, session: session("worker"), stamp: subject.scope }))
    gate.resolve()
    await Promise.all([reporting, next])
    const assignments = store.read().engine.assignments
    expect(assignments.map(({ ids }) => ids)).toEqual([["A"], ["B"]])
    expect(store.read().engine.receipts.map(({ id }) => id)).toEqual(["A"])
  })

  test("a refused start restores only its own press while another subject completes", async () => {
    const setup = fixture()
    setup.setFacts([{ id: "one", scope: "head-a", ids: ["A"] }, { id: "two", scope: "head-a", ids: ["C"] }])
    setup.io.settings.capacity = 1
    const { store, assignment } = await start(setup)
    await store.actions.setSwitch("working", "off")
    setup.report({ kind: "done", assignmentId: assignment.id }, "a")
    await store.actions.press("two", "fix")
    const { gate, entered } = setup.delay()
    const blocked = store.perform("two", "fix", async () => { throw new Error("refused") })
    await entered
    const reporting = store.tick()
    gate.resolve()
    await Promise.all([blocked, reporting])
    expect(store.memoryOf("two").actionError).toContain("refused")
    expect(store.memoryOf("two").pending).toBeNull()
    const restarted = setup.create()
    await restarted.load()
    expect(restarted.read().engine.assignments.some(({ route }) => route === "two:fix")).toBe(true)
    expect(restarted.read().engine.receipts.map(({ id }) => id)).toEqual(["A"])
  })

  test("malformed modern history refuses to load rather than silently forgetting assignments", async () => {
    const setup = fixture()
    const { store, assignment } = await start(setup)
    setup.report({ kind: "done", assignmentId: assignment.id }, "done")
    await store.tick()
    const invalid = JSON.parse(setup.file()!) as { engine: { receipts: { id: string }[] } }
    invalid.engine.receipts[0]!.id = "unknown"
    setup.io.file.read = async () => JSON.stringify(invalid)
    await expect(setup.create().load()).rejects.toThrow("Invalid rules engine ledger")
  })

  test("Push continuation preserves held identity across a question and another attempt", async () => {
    const setup = fixture()
    const { store, assignment } = await start(setup)
    setup.report({ kind: "ready", assignmentId: assignment.id }, "ready")
    await store.tick()
    expect(store.memoryOf("one").bindings.fix).toMatchObject({ phase: "ready" })
    await store.actions.tellContinuation("one", "fix", assignment.id, "Push it.", (memory) => memory, async (session, words) => { await setup.io.workers.send(session, words, ["brief"], "push") })
    expect(store.memoryOf("one").bindings.fix).toMatchObject({ phase: "ready" })
    setup.report({ kind: "question", assignmentId: assignment.id, phase: "continuation" }, "push-question")
    await store.tick()
    expect(store.memoryOf("one").question?.text).toBe("Need a choice")
    expect(store.memoryOf("one").bindings.fix).toMatchObject({ phase: "ready" })
    await store.actions.tellContinuation("one", "fix", assignment.id, "Push it.", (memory) => memory, async (session, words) => { await setup.io.workers.send(session, words, ["brief"], "push") })
    setup.report({ kind: "done", assignmentId: assignment.id, phase: "continuation" }, "push")
    await store.tick()
    expect(store.read().engine.receipts.map(({ id }) => id)).toEqual(["A"])
  })

  test("a held continuation remains available after repeated failed Push attempts", async () => {
    const setup = fixture()
    const { store, assignment } = await start(setup)
    setup.report({ kind: "ready", assignmentId: assignment.id }, "ready")
    await store.tick()
    for (let attempt = 1; attempt <= 4; attempt += 1) {
      setup.report({ kind: "failed", assignmentId: assignment.id, phase: "continuation" }, `push-failed-${attempt}`)
      await store.tick()
    }
    expect(store.memoryOf("one").bindings.fix).toMatchObject({ phase: "ready", assignmentId: assignment.id })
    expect(store.read().engine.assignments[0]?.status).toBe("completed")
    await store.effect("one", "fix", noted("head-b", "complete"))
    expect(store.read().engine.receipts).toMatchObject([{ scope: "head-a", id: "A" }, { scope: "head-b", id: "A" }])
  })

  test("a turn ending without a report gets one reminder in the same session before it is counted", async () => {
    const quiet = fixture()
    const { store } = await start(quiet)
    quiet.clearMessages()
    quiet.setRoster([{ ...session("worker"), running: false, turnEnd: { kind: "ended" } }])
    await store.refresh()
    await store.tick()
    expect(store.memoryOf("one").failures).toEqual({})
    expect(quiet.messages()).toEqual([{ kind: "brief", session: "worker", body: "remind one fix" }])
    expect(store.memoryOf("one").sessions.fix).toMatchObject({ running: true })
  })

  test("a worker whose turn ends by itself again after its reminder, with nothing moved, takes a strike that counts toward giving up and names it", async () => {
    const quiet = fixture()
    const { store } = await start(quiet)
    for (let pass = 1; pass <= 2; pass += 1) {
      quiet.setRoster([{ ...session("worker"), running: false, turnEnd: { kind: "ended" } }])
      await store.refresh()
      await store.tick()
    }
    expect(quiet.messages().filter(({ body }) => body === "remind one fix")).toHaveLength(1)
    expect(store.memoryOf("one")).toMatchObject({ failures: { fix: { at: "head-a", count: 1, why: "its turn ended with nothing changed after a reminder" } } })
  })

  test("a turn that ends while the facts are being read waits for a read begun after it: what that read missed is no strike", async () => {
    const moved = fixture()
    const { store } = await start(moved)
    moved.onRead(() => {
      moved.now(150)
      moved.setFacts([{ id: "one", scope: "head-a", ids: ["A", "B"] }])
      moved.setRoster([{ ...session("worker"), running: false, turnEnd: { kind: "ended" } }])
    })
    await store.refresh()
    await store.tick()
    expect(store.memoryOf("one").failures).toEqual({})
    moved.now(400)
    await store.refresh()
    await store.tick()
    expect(store.memoryOf("one").failures).toEqual({})
  })

  test("a worker whose turn ends by itself having moved the facts is no failure: its assignment is let go and the facts decide whether it is woken", async () => {
    const owed = fixture()
    const { store, assignment } = await start(owed)
    owed.setFacts([{ id: "one", scope: "head-a", ids: ["A", "B"] }])
    owed.setRoster([{ ...session("worker"), running: false, turnEnd: { kind: "ended" } }])
    await store.refresh()
    await store.tick()
    expect(store.memoryOf("one").failures).toEqual({})
    expect(store.read().engine.assignments.map(({ id, status }) => [id, status])).toEqual([[assignment.id, "abandoned"], [expect.any(String), "assigned"]])
    expect(store.memoryOf("one").sessions.fix?.running).toBe(true)

    const done = fixture()
    const finished = await start(done)
    done.setFacts([{ id: "one", scope: "head-a", ids: [] }])
    done.setRoster([{ ...session("worker"), running: false, turnEnd: { kind: "exited", code: 0 } }])
    await finished.store.refresh()
    await finished.store.tick()
    expect(finished.store.memoryOf("one").failures).toEqual({})
    expect(finished.store.read().engine.assignments.map(({ status }) => status)).toEqual(["abandoned"])
    expect(done.starts()).toBe(1)
  })

  test.each([
    ["interrupted", { kind: "interrupted" as const, by: "tend" as const }, "its turn was interrupted"],
    ["crashed", { kind: "exited" as const, code: 2 }, "its program exited with code 2"],
  ])("a worker whose turn was %s counts toward giving up, naming how it ended", async (_how, turnEnd, why) => {
    const setup = fixture()
    const { store } = await start(setup)
    setup.setRoster([{ ...session("worker"), running: false, turnEnd }])
    await store.refresh()
    await store.tick()
    expect(store.memoryOf("one")).toMatchObject({ failures: { fix: { at: "head-a", count: 1, why: why } } })
  })

  test("a turn the person interrupted is no failure", async () => {
    const setup = fixture()
    const { store } = await start(setup)
    setup.setRoster([{ ...session("worker"), running: false, turnEnd: { kind: "interrupted", by: "person" } }])
    await store.refresh()
    await store.tick()
    expect(store.memoryOf("one").failures).toEqual({})
  })

  test("a worker seen gone from the roster without a word still counts as a failure", async () => {
    const setup = fixture(defaultAccounting, true)
    const { store } = await start(setup)
    await store.refresh()
    setup.setRoster([{ ...session("worker"), running: false, alive: false, offBoard: true }])
    await store.refresh()
    await store.tick()
    expect(store.memoryOf("one")).toMatchObject({ failures: { fix: { at: "head-a", count: 1, why: "quit without reporting" } } })
  })

  test("four reports of failure remain bound to one worker assignment until it gives up", async () => {
    const setup = fixture()
    const { store, assignment } = await start(setup)
    for (let failures = 1; failures <= 4; failures += 1) {
      setup.report({ kind: "failed", assignmentId: assignment.id }, `failure-${failures}`)
      await store.tick()
      expect(store.memoryOf("one").failures.fix?.count ?? 0).toBe(failures)
      expect(store.read().engine.receipts).toEqual([])
      if (failures < 4) expect(store.read().engine.assignments[0]?.status).toBe("assigned")
    }
    expect(store.read().engine.assignments[0]?.status).toBe("abandoned")
    expect(store.read().engine.assignments).toHaveLength(1)
  })

  test("Stop abandons only live assignments and keeps completed receipts through restart", async () => {
    const setup = fixture()
    const { store, assignment: a } = await start(setup)
    await store.actions.stop("one")
    expect(store.read().engine.assignments[0]?.status).toBe("abandoned")
    expect(store.read().engine.receipts).toEqual([])
    const restarted = setup.create()
    await restarted.load()
    await restarted.refresh()
    await restarted.perform("one", "fix", setup.lane.work)
    const b = restarted.read().engine.assignments.at(-1)!
    expect(b.id).not.toBe(a.id)
    await restarted.effect("one", "fix", noted("head-a", "complete"))
    await restarted.actions.stop("one")
    expect(restarted.read().engine.receipts.map(({ id }) => id)).toEqual(["A"])
  })

  test("an archived active worker resumes its frozen assignment rather than making new debt", async () => {
    const setup = fixture(defaultAccounting, true)
    const { store, assignment } = await start(setup)
    setup.setRoster([])
    await store.refresh()
    expect(store.memoryOf("one").sessions.fix?.offBoard).toBe(true)
    await store.tick()
    expect(setup.starts()).toBe(2)
    expect(store.read().engine.assignments.map(({ id }) => id)).toEqual([assignment.id])
    expect(store.memoryOf("one").bindings.fix).toMatchObject({ assignmentId: assignment.id })
  })

  const orphaned = async (keepsSession: boolean) => {
    const setup = fixture()
    const { assignment } = await start(setup)
    const saved = JSON.parse(setup.file()!) as { memories: Record<string, Record<string, unknown>> }
    const forgotten = keepsSession ? { reserved: {} } : { reserved: {}, bindings: {}, heldBindings: {}, sessions: {} }
    setup.seedFile(JSON.stringify({ ...saved, memories: { one: { ...saved.memories.one, ...forgotten } } }))
    if (!keepsSession) setup.setRoster([])
    setup.setFacts([{ id: "one", scope: "head-a", ids: ["A", "B"] }])
    const store = setup.create()
    await store.load()
    await store.refresh()
    return { setup, store, orphan: assignment }
  }

  test("an assignment that stands at the head with nothing holding it is given up and one worker starts for everything owed, not refused as already standing", async () => {
    const { setup, store, orphan } = await orphaned(false)
    await store.tick()
    expect(troublesOf(store)).toBe("")
    expect(setup.starts()).toBe(2)
    const assignments = store.read().engine.assignments
    expect(assignments.find(({ id }) => id === orphan.id)).toMatchObject({ status: "abandoned", abandonedFor: "given-up" })
    const fresh = assignments.find(({ status }) => status === "assigned")!
    expect(fresh.ids).toEqual(["A", "B"])
    expect(store.memoryOf("one").bindings.fix).toMatchObject({ assignmentId: fresh.id, phase: "running" })
    for (let pass = 0; pass < 3; pass += 1) await store.tick()
    expect(setup.starts()).toBe(2)
    expect(store.read().engine.assignments.filter(({ status }) => status === "assigned").map(({ id }) => id)).toEqual([fresh.id])
    expect(troublesOf(store)).toBe("")
  })

  test("an assignment that stands at the head with its live worker bound keeps the lane busy: nothing starts and no trouble is kept", async () => {
    const { setup, store, orphan } = await orphaned(true)
    await store.tick()
    await store.tick()
    expect(setup.starts()).toBe(1)
    expect(store.read().engine.assignments.map(({ id, status }) => [id, status])).toEqual([[orphan.id, "assigned"]])
    expect(troublesOf(store)).toBe("")
  })

  test("a delayed abandoned report cannot settle the new worker on the same session", async () => {
    const setup = fixture()
    const store = setup.create()
    await store.refresh()
    await store.perform("one", "fix", async () => { throw new Error("refused start") })
    const a = store.read().engine.assignments[0]!
    expect(a.status).toBe("abandoned")
    await store.perform("one", "fix", setup.lane.work)
    const b = store.read().engine.assignments.at(-1)!
    setup.report({ kind: "done", assignmentId: a.id }, "late-a")
    await store.tick()
    expect(setup.effects()).toBe(0)
    expect(store.read().engine.receipts).toEqual([])
    setup.report({ kind: "done", assignmentId: b.id }, "b")
    await store.tick()
    expect(store.read().engine.receipts.map(({ id }) => id)).toEqual(["A"])
  })

  test("an effect claims its assignment before the outside call, then applies its memory and credit in one write", async () => {
    const setup = fixture()
    const store = setup.create()
    await store.refresh()
    const posted = await store.effect("one", "fix", { ...noted("head-a", "complete"), run: async (_io, effectId) => {
      const during = setup.create()
      await during.load()
      expect(during.memoryOf("one").uncertainEffects).toMatchObject({ [`manual:${effectId}`]: { kind: "manual", status: "uncertain", intent: { kind: "note", payload: `note:${effectId}` } } })
      expect(during.read().engine.receipts).toEqual([])
      return `posted-${effectId}`
    } })
    const restarted = setup.create()
    await restarted.load()
    expect(restarted.memoryOf("one").handledSources.fix).toBe(posted)
    expect(restarted.read().engine.receipts).toMatchObject([{ scope: "head-a", id: "A" }])
    expect(Object.values(restarted.memoryOf("one").uncertainEffects)).toMatchObject([{ status: "resolved" }])
  })

  test("an interrupted effect stays uncertain across restart; a second effect on its lane is refused by the assignment that stands", async () => {
    const setup = fixture()
    const store = setup.create()
    await store.refresh()
    await expect(store.effect("one", "fix", { ...noted("head-a", "complete"), run: async () => { throw new Error("response lost") } })).rejects.toThrow("response lost")
    const restarted = setup.create()
    await restarted.load()
    await restarted.refresh()
    const [assignment] = restarted.read().engine.assignments
    await expect(restarted.effect("one", "fix", noted("head-a", "complete"))).rejects.toThrow(`Assignment ${assignment!.id} already stands at one:fix for head-a`)
    expect(restarted.read().engine.assignments).toMatchObject([{ status: "assigned" }])
    expect(restarted.read().engine.receipts).toEqual([])
  })

  test("retract drops a manual effect that never ran, freeing its claim, assignment and reservation", async () => {
    const setup = fixture()
    const store = setup.create()
    await store.refresh()
    await expect(store.effect("one", "fix", { ...noted("head-a", "complete"), run: async () => { throw new Error("response lost") } })).rejects.toThrow("response lost")
    const [effectId] = Object.keys(store.memoryOf("one").uncertainEffects).map((key) => key.slice("manual:".length))
    const assignment = store.read().engine.assignments[0]!
    expect(store.memoryOf("one").reserved.fix).toBe(assignment.id)
    await expect(store.actions.press("one", "fix", { text: "Try again", by: "user" })).rejects.toThrow("Tend can't tell whether it ran")
    await store.retract("one", "fix", effectId!)
    expect(store.memoryOf("one").uncertainEffects).toEqual({})
    expect(store.memoryOf("one").reserved.fix).toBeUndefined()
    expect(store.read().engine.assignments.find(({ id }) => id === assignment.id)?.status).toBe("abandoned")
    await store.retract("one", "fix", "missing")
    expect(store.memoryOf("one").uncertainEffects).toEqual({})
    await store.actions.press("one", "fix", { text: "Try again", by: "user" })
    expect(store.memoryOf("one").pressedFor).toBe("fix")
  })

  test("holdLanes stands a subject's lanes down through the pass that follows, read or no read", async () => {
    const setup = fixture()
    const store = setup.create()
    await store.refresh()
    const read = store.subjectOf("one")!.readAt!
    store.holdLanes("one")
    await store.tick()
    expect(store.memoryOf("one").actedAt).toBeGreaterThan(store.subjectOf("one")!.readAt!)
    expect(store.subjectOf("one")!.readAt!).toBeGreaterThanOrEqual(read)
    expect(store.memoryOf("one").sessions).toEqual({})
  })

  test("settle handed a different effect than the one that ran is refused before any credit; the same effect closes it from the verified result", async () => {
    const setup = fixture()
    const store = setup.create()
    await store.refresh()
    await expect(store.effect("one", "fix", { ...noted("head-a", "complete"), run: async () => { throw new Error("response lost") } })).rejects.toThrow("response lost")
    const [effectId] = Object.keys(store.memoryOf("one").uncertainEffects).map((key) => key.slice("manual:".length))
    const kept = { ...noted("head-a", "complete"), intent: () => ({ kind: "kept", payload: "one" }), then: (memory: Memory<null, Name>) => ({ ...memory, handledSources: { fix: "kept" } }) }
    await expect(store.settle("one", "fix", effectId!, kept, { kind: "verified", result: "kept" })).rejects.toThrow("not the one that ran")
    await expect(store.settle("one", "fix", effectId!, noted("head-a", "complete"), { kind: "absent", why: "No note is on the source." })).rejects.toThrow("No note is on the source.")
    expect(store.memoryOf("one").handledSources.fix).toBeUndefined()
    expect(store.read().engine.receipts).toEqual([])
    await store.settle("one", "fix", effectId!, noted("head-a", "complete"), { kind: "verified", result: "posted-on-source" })
    expect(store.memoryOf("one").handledSources.fix).toBe("posted-on-source")
    expect(store.read().engine.receipts).toMatchObject([{ scope: "head-a", id: "A" }])
    await expect(store.settle("one", "fix", effectId!, noted("head-a", "complete"), { kind: "verified", result: "again" })).rejects.toThrow("no uncertain fix effect")
  })

  test("an effect whose credit write fails stays uncertain and is settled after restart without a second outside call", async () => {
    const setup = fixture()
    const store = setup.create()
    await store.refresh()
    await expect(store.effect("one", "fix", { ...noted("head-a", "complete"), run: async (_io, effectId) => { setup.fail(); return `posted-${effectId}` } })).rejects.toThrow("disk refused")
    const restarted = setup.create()
    await restarted.load()
    await restarted.refresh()
    expect(restarted.read().engine.receipts).toEqual([])
    const [effectId] = Object.keys(restarted.memoryOf("one").uncertainEffects).map((key) => key.slice("manual:".length))
    await restarted.settle("one", "fix", effectId!, noted("head-a", "complete"), { kind: "verified", result: "posted-on-source" })
    expect(restarted.memoryOf("one").handledSources.fix).toBe("posted-on-source")
    expect(restarted.read().engine.receipts.map(({ id }) => id)).toEqual(["A"])
  })

  test("a confirmed effect leaves its assignment to the lane's worker under a fresh read; interrupted, it is settled before the worker starts", async () => {
    const setup = fixture(defaultAccounting, false, false, "read")
    setup.setFacts([{ id: "one", scope: "head-a", ids: ["A"] }, { id: "two", scope: "head-b", ids: ["B"] }])
    const store = setup.create()
    await store.refresh()
    const oldRead = store.subjectOf("one")!.readAt!
    await expect(store.effect("one", "fix", { ...noted("head-a", "confirm"), run: async () => { throw new Error("response lost") } })).rejects.toThrow("response lost")
    const restarted = setup.create()
    await restarted.load()
    await restarted.refresh()
    await restarted.actions.setSwitch("working", "on")
    const claimed = restarted.read().engine.assignments.find(({ route }) => route === "one:fix")!
    expect(restarted.memoryOf("one").reserved.fix).toBe(claimed.id)
    await restarted.tick()
    expect(restarted.memoryOf("one").bindings.fix).toBeUndefined()
    expect(restarted.read().engine.assignments.some(({ route }) => route === "two:fix")).toBe(true)
    const [effectId] = Object.keys(restarted.memoryOf("one").uncertainEffects).map((key) => key.slice("manual:".length))
    await restarted.settle("one", "fix", effectId!, noted("head-a", "confirm"), { kind: "verified", result: "moved" })
    expect(restarted.memoryOf("one").actedAt).toBeGreaterThan(oldRead)
    await restarted.tick()
    expect(restarted.memoryOf("one").bindings.fix).toMatchObject({ assignmentId: claimed.id })
    expect(restarted.read().engine.receipts).toEqual([])
  })

  test("a held Post completes only its captured assignment and clears its draft in one commit", async () => {
    const setup = fixture()
    const { store, assignment } = await start(setup)
    setup.report({ kind: "drafted", assignmentId: assignment.id }, "drafted")
    await store.tick()
    setup.setFacts([{ id: "one", scope: "head-b", ids: ["A", "B"] }])
    await store.refresh()
    await store.effect("one", "fix", { ...noted("head-b", "complete"), then: (memory) => ({ ...memory, draft: null, handledSources: { ...memory.handledSources, fix: "posted-comment" } }) })
    const restarted = setup.create()
    await restarted.load()
    expect(restarted.memoryOf("one").handledSources.fix).toBe("posted-comment")
    expect(restarted.read().engine.receipts).toMatchObject([{ assignmentId: assignment.id, scope: "head-b", id: "A" }])
    expect(restarted.read().engine.receipts).toHaveLength(1)
  })

  test("word-bearing Fix on a completed session captures new debt before separate brief and words", async () => {
    const setup = fixture()
    const { store, assignment: a } = await start(setup)
    setup.report({ kind: "done", assignmentId: a.id }, "a")
    await store.tick()
    setup.setFacts([{ id: "one", scope: "head-a", ids: ["A", "B"] }])
    await store.refresh()
    setup.clearMessages()
    setup.onBeforeSend(async (body) => {
      const id = /assignmentId: "([^"]+)"/.exec(body)?.[1]
      if (id === undefined || id === a.id) throw new Error("New work sent no distinct assignment ID")
      const restarted = setup.create()
      await restarted.load()
      expect(restarted.read().engine.assignments.at(-1)).toMatchObject({ id, ids: ["B"], status: "assigned" })
      expect(restarted.memoryOf("one").bindings.fix).toMatchObject({ assignmentId: id })
    })
    await store.actions.press("one", "fix", { text: "Resolve the new base conflict", by: "user" })
    const b = store.read().engine.assignments.at(-1)!
    expect(b.id).not.toBe(a.id)
    expect(b.ids).toEqual(["B"])
    expect(store.memoryOf("one").bindings.fix).toMatchObject({ assignmentId: b.id, phase: "running" })
    expect(setup.messages()).toEqual([
      { kind: "brief", session: "worker", body: `Fix one at head-a. File with assignmentId: "${b.id}"` },
      { kind: "words", session: "worker", body: "Resolve the new base conflict" },
    ])
    setup.report({ kind: "done", assignmentId: b.id }, "b")
    await store.tick()
    const restarted = setup.create()
    await restarted.load()
    expect(restarted.read().engine.receipts.map(({ id }) => id)).toEqual(["A", "B"])
  })

  test("words that start new work on a worker briefed at this stamp send its short re-brief first, then the person's own words, never the brief again", async () => {
    const setup = fixture()
    setup.rebriefWith((subject, said, assignment) => `New work at ${subject.scope}${said === null ? "" : `: ${said.text}`}. File with assignmentId: "${assignment.id}"`)
    const { store, assignment: a } = await start(setup)
    setup.report({ kind: "done", assignmentId: a.id }, "a")
    await store.tick()
    setup.setFacts([{ id: "one", scope: "head-a", ids: ["A", "B"] }])
    await store.refresh()
    setup.clearMessages()
    await store.actions.press("one", "fix", { text: "Resolve the new base conflict", by: "user" })
    const b = store.read().engine.assignments.at(-1)!
    expect(b.id).not.toBe(a.id)
    expect(setup.starts()).toBe(1)
    expect(setup.messages()).toEqual([
      { kind: "brief", session: "worker", body: `New work at head-a. File with assignmentId: "${b.id}"` },
      { kind: "words", session: "worker", body: "Resolve the new base conflict" },
    ])
    expect(store.memoryOf("one").bindings.fix).toMatchObject({ assignmentId: b.id, phase: "running" })
  })

  test("a re-brief that cannot be sent refuses the start and gives its assignment back, as a full brief would", async () => {
    const setup = fixture()
    setup.rebriefWith((_subject, _said, assignment) => `File with assignmentId: "${assignment.id}"`)
    const { store, assignment: a } = await start(setup)
    setup.report({ kind: "done", assignmentId: a.id }, "a")
    await store.tick()
    setup.setFacts([{ id: "one", scope: "head-a", ids: ["A", "B"] }])
    await store.refresh()
    setup.clearMessages()
    setup.onBeforeSend(async () => { throw new Error("worker unreachable") })
    await expect(store.actions.press("one", "fix", { text: "Resolve the new base conflict", by: "user" })).rejects.toThrow("worker unreachable")
    expect(setup.messages()).toEqual([])
    expect(store.read().engine.assignments.at(-1)).toMatchObject({ ids: ["B"], status: expect.not.stringMatching(/^assigned$/) })
    expect(JSON.stringify(store.memoryOf("one"))).toContain("Could not start fix for one: worker unreachable")
  })

  test("ordinary words with no new debt do not invent an assignment", async () => {
    const setup = fixture()
    const { store, assignment } = await start(setup)
    setup.report({ kind: "done", assignmentId: assignment.id }, "a")
    await store.tick()
    setup.clearMessages()
    await store.actions.press("one", "fix", { text: "Ordinary mail", by: "user" })
    expect(store.read().engine.assignments).toHaveLength(1)
    expect(setup.messages()).toEqual([{ kind: "words", session: "worker", body: "Ordinary mail" }])
  })

  test("word Fix waits for A's in-flight report before capturing new B", async () => {
    const setup = fixture()
    const { store, assignment: a } = await start(setup)
    await store.actions.setSwitch("working", "off")
    setup.report({ kind: "done", assignmentId: a.id }, "a")
    const { gate, entered } = setup.delaySettle()
    const reporting = store.tick()
    await entered
    setup.setFacts([{ id: "one", scope: "head-a", ids: ["A", "B"] }])
    await store.refresh()
    setup.clearMessages()
    const words = store.actions.press("one", "fix", { text: "Fix the new conflict", by: "user" })
    gate.resolve()
    await Promise.all([reporting, words])
    const b = store.read().engine.assignments.at(-1)!
    expect(b.id).not.toBe(a.id)
    expect(b.ids).toEqual(["B"])
    expect(setup.messages()).toEqual([{ kind: "brief", session: "worker", body: `Fix one at head-a. File with assignmentId: "${b.id}"` }, { kind: "words", session: "worker", body: "Fix the new conflict" }])
  })

  test("words to an active assignment do not recapture debt that arrived mid-run", async () => {
    const setup = fixture()
    const { store, assignment: a } = await start(setup)
    setup.setFacts([{ id: "one", scope: "head-a", ids: ["A", "B"] }])
    await store.refresh()
    setup.clearMessages()
    await store.actions.press("one", "fix", { text: "Continue A", by: "user" })
    expect(store.read().engine.assignments.map(({ id }) => id)).toEqual([a.id])
    expect(store.memoryOf("one").bindings.fix).toMatchObject({ assignmentId: a.id })
    expect(setup.messages()).toEqual([{ kind: "words", session: "worker", body: "Continue A" }])
  })

  test("an unclear report reopens Spec and Start generations and captures Spec atomically", async () => {
    if (defaultAccounting.kind !== "obligations") throw new Error("Expected obligation accounting")
    const setup = fixture({ ...defaultAccounting, outcome: (subject, outcome, assignment) => outcome.kind === "cleared"
      ? { kind: "reopen", routes: ["one:fix", "one:start"], nextLane: "fix" }
      : defaultAccounting.outcome(subject, outcome, assignment) })
    const { store, assignment } = await start(setup)
    await store.actions.setSwitch("working", "off")
    setup.report({ kind: "unclear", assignmentId: assignment.id }, "unclear")
    await store.tick()
    const restarted = setup.create()
    await restarted.load()
    expect(restarted.read().engine.generations).toMatchObject({ "one:fix": 1, "one:start": 1 })
    expect(restarted.read().engine.assignments.map(({ generation }) => generation)).toEqual([0, 1])
    expect(restarted.memoryOf("one").reserved.fix).toBe(restarted.read().engine.assignments[1]?.id)
    expect(restarted.memoryOf("one").instruction).toEqual({ text: "Re-spec with questions", by: "station" })
  })

  test("explicit reopen retires an old hold while retaining its earlier scoped receipt", async () => {
    const setup = fixture()
    const { store, assignment: a } = await start(setup)
    setup.report({ kind: "ready", assignmentId: a.id }, "ready-a")
    await store.tick()
    await store.actions.press("one", "fix", null, { undoes: true, reopen: { route: "one:fix", relay: async () => {} } })
    expect(store.memoryOf("one").heldBindings.fix).toBeUndefined()
    expect(store.memoryOf("one").landing).toBeNull()
    expect(store.read().engine.receipts).toMatchObject([{ assignmentId: a.id, scope: "head-a", id: "A" }])
    expect(store.read().engine.generations["one:fix"]).toBe(1)
  })

  test("an explicit press reopens and captures its next assignment in one durable transition", async () => {
    const setup = fixture()
    const store = setup.create()
    await store.refresh()
    await store.actions.press("one", "fix", null, { undoes: true, reopen: { route: "one:fix", relay: async () => {} } })
    const restarted = setup.create()
    await restarted.load()
    expect(restarted.read().engine.generations["one:fix"]).toBe(1)
    const assigned = restarted.read().engine.assignments[0]!
    expect(restarted.memoryOf("one").reserved.fix).toBe(assigned.id)
    expect(restarted.memoryOf("one").pending).toBe("fix")
  })

  test("explicit word relay binds the new generation before delivery and refuses the old queued report", async () => {
    const setup = fixture()
    const { store, assignment: before } = await start(setup)
    const delivered: string[] = []
    await store.actions.press("one", "fix", { text: "Spec again", by: "user" }, { undoes: true, reopen: {
      route: "one:fix",
      relay: async (worker, said, assignment) => {
        expect(said.text).toBe("Spec again")
        expect(worker.id).toBe("worker")
        expect(store.read().engine.assignments.at(-1)?.id).toBe(assignment.id)
        delivered.push(assignment.id)
      },
    } })
    const after = store.read().engine.assignments.at(-1)!
    expect(after.id).not.toBe(before.id)
    expect(store.memoryOf("one").bindings.fix).toMatchObject({ assignmentId: after.id })
    expect(delivered).toEqual([after.id])
    setup.report({ kind: "done", assignmentId: before.id }, "queued-before-reopen")
    await store.tick()
    expect(setup.effects()).toBe(0)
  })

  test("an explicit identity lane executes cleanup beside obligation lanes without capturing debt", async () => {
    if (defaultAccounting.kind !== "obligations") throw new Error("Expected obligation accounting")
    const setup = fixture({ ...defaultAccounting, assignment: (subject, lane, engine) => lane === "cleanup" ? { kind: "identity" } : defaultAccounting.assignment(subject, lane, engine, "work") }, false, true)
    setup.setFacts([{ id: "one", scope: "head-a", ids: [] }])
    const store = setup.create()
    await store.refresh()
    const worker = session("cleanup-worker")
    setup.setRoster([worker])
    await store.actions.adopt("one", "cleanup", worker)
    await store.tick()
    expect(store.memoryOf("one").sessions).toEqual({})
    expect(store.read().engine.assignments).toEqual([])
    const restarted = setup.create()
    await restarted.load()
    expect(restarted.read().engine.receipts).toEqual([])
  })

  test("a held assignment follows its worker handle to the host session ID", async () => {
    const setup = fixture()
    const { store, assignment } = await start(setup)
    setup.report({ kind: "ready", assignmentId: assignment.id }, "ready")
    await store.tick()
    await store.update("one", (memory) => ({ ...memory, sessions: { ...memory.sessions, fix: { ...memory.sessions.fix!, handle: "builder-handle" } } }))
    setup.setRoster([{ ...session("host-session"), handle: "builder-handle" }])
    await store.refresh()
    expect(store.memoryOf("one").heldBindings.fix).toMatchObject({ sessionId: "host-session", assignmentId: assignment.id })
    setup.report({ kind: "done", assignmentId: assignment.id, phase: "continuation" }, "pushed", "host-session")
    await store.tick()
    expect(store.read().engine.receipts.map(({ id }) => id)).toEqual(["A"])
  })

  test("a worker handle changing to its host session ID preserves report correlation", async () => {
    const setup = fixture()
    const { store, assignment } = await start(setup)
    await store.update("one", (memory) => ({ ...memory, sessions: { ...memory.sessions, fix: { ...memory.sessions.fix!, handle: "builder-handle" } } }))
    setup.setRoster([{ ...session("host-session"), handle: "builder-handle" }])
    await store.refresh()
    expect(store.memoryOf("one").sessions.fix?.id).toBe("host-session")
    expect(store.memoryOf("one").bindings.fix).toMatchObject({ assignmentId: assignment.id, sessionId: "host-session" })
    setup.report({ kind: "done", assignmentId: assignment.id }, "done", "host-session")
    await store.tick()
    expect(store.read().engine.receipts.map(({ id }) => id)).toEqual(["A"])
  })

  test("a queued quit for A cannot fail B when the same session is reused", async () => {
    const setup = fixture()
    const { store, assignment: a } = await start(setup)
    setup.setRoster([{ ...session("worker"), running: false }])
    await store.refresh()
    setup.setFacts([{ id: "one", scope: "head-b", ids: ["A", "B"] }])
    await store.refresh()
    await store.perform("one", "fix", setup.lane.work)
    const b = store.read().engine.assignments.at(-1)!
    expect(b.id).not.toBe(a.id)
    await store.tick()
    expect(store.memoryOf("one").sessions.fix?.running).toBe(true)
    expect(store.memoryOf("one").failures.fix?.count ?? 0).toBe(0)
    expect(store.memoryOf("one").bindings.fix).toMatchObject({ assignmentId: b.id })
  })

  test("A held fix survives B's no-op and Push completes only A after restart", async () => {
    const setup = fixture()
    const { store, assignment: a } = await start(setup)
    setup.report({ kind: "ready", assignmentId: a.id }, "ready-a")
    await store.tick()
    expect(store.memoryOf("one").heldBindings.fix).toMatchObject({ assignmentId: a.id, phase: "ready" })
    setup.setFacts([{ id: "one", scope: "head-a", ids: ["A", "B"] }])
    await store.refresh()
    await store.tick()
    const b = store.read().engine.assignments.at(-1)!
    expect(b.id).not.toBe(a.id)
    setup.report({ kind: "done", assignmentId: b.id }, "nothing-b")
    await store.tick()
    expect(store.memoryOf("one").landing).toMatchObject({ land: false, why: "held for Push" })
    expect(store.memoryOf("one").heldBindings.fix).toMatchObject({ assignmentId: a.id })
    expect(store.memoryOf("one").bindings.fix).toMatchObject({ assignmentId: b.id, phase: "completed" })
    const restarted = setup.create()
    await restarted.load()
    await restarted.refresh()
    const delivered: string[] = []
    await restarted.actions.tellContinuation("one", "fix", a.id, "Push it.", (memory) => ({ ...memory, released: { by: "fix", stamp: "head-a" } }), async (_session, words, assignment) => { expect(words).toBe("Push it."); delivered.push(assignment.id) })
    expect(delivered).toEqual([a.id])
    setup.report({ kind: "done", assignmentId: a.id, phase: "continuation", scope: "head-b" }, "pushed-a")
    await restarted.tick()
    expect(restarted.read().engine.receipts).toMatchObject([{ id: "A", scope: "head-a" }, { id: "B", scope: "head-a" }, { id: "A", scope: "head-b" }])
    expect(restarted.memoryOf("one").heldBindings.fix).toBeUndefined()
    expect(restarted.memoryOf("one").landing).toBeNull()
  })

  test("B's question and failed turn preserve A's held Push identity", async () => {
    const setup = fixture()
    const { store, assignment: a } = await start(setup)
    setup.report({ kind: "ready", assignmentId: a.id }, "ready-a")
    await store.tick()
    setup.setFacts([{ id: "one", scope: "head-a", ids: ["A", "B"] }])
    await store.refresh()
    await store.tick()
    const b = store.read().engine.assignments.at(-1)!
    setup.report({ kind: "question", assignmentId: b.id }, "question-b")
    await store.tick()
    expect(store.memoryOf("one").heldBindings.fix).toMatchObject({ assignmentId: a.id })
    expect(store.memoryOf("one").landing).toMatchObject({ land: false })
    setup.report({ kind: "failed", assignmentId: b.id }, "failed-b")
    await store.tick()
    const restarted = setup.create()
    await restarted.load()
    await restarted.refresh()
    expect(restarted.memoryOf("one").heldBindings.fix).toMatchObject({ assignmentId: a.id })
    expect(restarted.memoryOf("one").landing).toMatchObject({ land: false })
    expect(restarted.read().engine.receipts).toMatchObject([{ id: "A", scope: "head-a" }])
  })

  test("B's explicit ready replaces A's held token without crediting uncaptured identities", async () => {
    const setup = fixture()
    const { store, assignment: a } = await start(setup)
    setup.report({ kind: "ready", assignmentId: a.id }, "ready-a")
    await store.tick()
    setup.setFacts([{ id: "one", scope: "head-a", ids: ["A", "B"] }])
    await store.refresh()
    await store.tick()
    const b = store.read().engine.assignments.at(-1)!
    setup.report({ kind: "ready", assignmentId: b.id }, "ready-b")
    await store.tick()
    const restarted = setup.create()
    await restarted.load()
    expect(restarted.read().engine.assignments.find(({ id }) => id === a.id)?.status).toBe("completed")
    expect(restarted.read().engine.receipts.map(({ id }) => id)).toEqual(["A", "B"])
    expect(restarted.memoryOf("one").heldBindings.fix).toMatchObject({ assignmentId: b.id, phase: "ready" })
    expect(restarted.memoryOf("one").landing).toMatchObject({ land: false, why: "held for Push" })
    expect(restarted.read().engine.assignments.filter(({ status }) => status === "assigned")).toEqual([])
  })

  test("a held Ready report is idempotent while Push can complete its original IDs at a new scope", async () => {
    const setup = fixture()
    const { store, assignment } = await start(setup)
    setup.report({ kind: "ready", assignmentId: assignment.id }, "ready")
    await store.tick()
    expect(store.read().engine.receipts).toMatchObject([{ scope: "head-a", id: "A" }])
    expect(store.memoryOf("one").bindings.fix).toMatchObject({ phase: "ready", assignmentId: assignment.id })
    setup.report({ kind: "ready", assignmentId: assignment.id }, "duplicate-ready")
    await store.tick()
    expect(setup.effects()).toBe(1)
    setup.setFacts([{ id: "one", scope: "head-b", ids: ["A", "B"] }])
    await store.refresh()
    setup.report({ kind: "done", assignmentId: assignment.id, scope: "head-b" }, "push")
    await store.tick()
    expect(setup.effects()).toBe(2)
    expect(store.read().engine.receipts).toMatchObject([{ scope: "head-a", id: "A" }, { scope: "head-b", id: "A" }])
    expect(store.read().engine.receipts).toHaveLength(2)
  })

  test("a held assignment completes only captured IDs at the explicit continuation scope", async () => {
    const setup = fixture()
    const { store, assignment } = await start(setup)
    setup.report({ kind: "drafted", assignmentId: assignment.id }, "drafted")
    await store.tick()
    await store.actions.stop("one")
    expect(store.read().engine.assignments[0]?.status).toBe("assigned")
    setup.setFacts([{ id: "one", scope: "head-b", ids: ["A", "B"] }])
    await store.refresh()
    await store.effect("one", "fix", noted("head-b", "complete"))
    expect(store.read().engine.receipts).toMatchObject([{ scope: "head-b", id: "A" }])
    expect(store.read().engine.receipts).toHaveLength(1)
    await store.effect("one", "fix", noted("head-b", "complete"))
    expect(store.read().engine.receipts).toHaveLength(1)
  })

  test("retained history survives stop, explicit reopen, and restart", async () => {
    const setup = fixture()
    const { store, assignment } = await start(setup)
    setup.report({ kind: "done", assignmentId: assignment.id }, "handled")
    await store.tick()
    await store.actions.stop("one")
    await store.actions.press("one", "fix", null, { undoes: true, reopen: { route: "one:fix", relay: async () => {} } })
    const restarted = setup.create()
    await restarted.load()
    expect(restarted.read().engine.receipts).toHaveLength(1)
    expect(restarted.read().engine.generations["one:fix"]).toBe(1)
  })
})

describe("a tick judges each subject once, from the view its lane reads", () => {
  test("a subject no longer owed when its start runs is skipped with one line while the others start", async () => {
    if (defaultAccounting.kind !== "obligations") throw new Error("Expected obligation accounting")
    let readsOfOne = 0
    const setup = fixture({ ...defaultAccounting, assignment: (subject, lane, engine, use) => {
      const result = defaultAccounting.assignment(subject, lane, engine, use)
      if (subject.id !== "one") return result
      readsOfOne += 1
      return readsOfOne === 1 ? result : null
    } })
    setup.setFacts([{ id: "one", scope: "head-a", ids: ["A"] }, { id: "two", scope: "head-a", ids: ["B"] }])
    const store = setup.create()
    await store.refresh()
    await store.actions.setSwitch("working", "on")
    await store.tick()
    expect(setup.starts()).toBe(1)
    expect(store.memoryOf("two").bindings.fix).toBeDefined()
    expect(store.memoryOf("one").bindings.fix).toBeUndefined()
    expect(setup.warnings()).toEqual(["one needs no fix now: nothing is owed"])
  })

  test("a direct start for a subject that is not owed keeps its refusal", async () => {
    if (defaultAccounting.kind !== "obligations") throw new Error("Expected obligation accounting")
    const setup = fixture({ ...defaultAccounting, assignment: () => null })
    const store = setup.create()
    await store.refresh()
    await expect(store.perform("one", "fix", setup.lane.work)).rejects.toThrow("one needs no fix now: nothing is owed")
    expect(setup.warnings()).toEqual([])
  })

  test("the start reads the subject as the tick did, hiding a press made for another lane", async () => {
    if (defaultAccounting.kind !== "obligations") throw new Error("Expected obligation accounting")
    const setup = fixture({ ...defaultAccounting, assignment: (subject, lane, engine, use) => subject.memory.pressed ? null : defaultAccounting.assignment(subject, lane, engine, use) })
    const store = setup.create()
    await store.refresh()
    await store.actions.setSwitch("working", "on")
    await store.update("one", (memory) => ({ ...memory, pressed: true, pressedFor: "cleanup" }))
    await store.tick()
    expect(setup.starts()).toBe(1)
    expect(setup.warnings()).toEqual([])
  })

  test("a bound worker found dead without its stop ever seen is let go, and a running lane then starts the work again", async () => {
    const setup = fixture()
    const { store, assignment } = await start(setup)
    const dead = { ...store.memoryOf("one").sessions.fix!, running: false }
    setup.setRoster([dead])
    await store.update("one", (memory) => ({ ...memory, sessions: { fix: dead } }))
    await store.tick()
    expect(store.memoryOf("one").bindings.fix).toMatchObject({ assignmentId: assignment.id, phase: "running" })
    setup.now(100 + 21 * 60_000)
    await store.tick()
    expect(store.memoryOf("one").bindings.fix).toMatchObject({ assignmentId: assignment.id, phase: "completed" })
    await store.tick()
    expect(setup.starts()).toBe(2)
    expect(store.memoryOf("one").bindings.fix).toMatchObject({ phase: "running" })
    expect(store.memoryOf("one").bindings.fix?.assignmentId).not.toBe(assignment.id)
  })

  test("a bound worker found dead that nothing revives is let go, so its binding leaves running", async () => {
    const setup = fixture()
    const { store, assignment } = await start(setup)
    const dead = { ...store.memoryOf("one").sessions.fix!, running: false }
    setup.setRoster([dead])
    await store.update("one", (memory) => ({ ...memory, sessions: { fix: dead } }))
    await store.actions.setSwitch("working", "off")
    setup.now(100 + 21 * 60_000)
    await store.tick()
    expect(store.memoryOf("one").bindings.fix).toMatchObject({ assignmentId: assignment.id, phase: "completed" })
    expect(store.read().engine.assignments.find(({ id }) => id === assignment.id)?.status).toBe("abandoned")
    expect(setup.starts()).toBe(1)
  })

  test("a dead worker whose report still waits is not let go", async () => {
    const setup = fixture()
    const { store, assignment } = await start(setup)
    const dead = { ...store.memoryOf("one").sessions.fix!, running: false }
    setup.setRoster([dead])
    await store.update("one", (memory) => ({ ...memory, sessions: { fix: dead } }))
    setup.report({ kind: "done", assignmentId: assignment.id, scope: "head-a" })
    setup.now(100 + 21 * 60_000)
    await store.tick()
    expect(store.memoryOf("one").bindings.fix?.assignmentId).toBe(assignment.id)
    expect(store.read().engine.assignments.find(({ id }) => id === assignment.id)?.status).not.toBe("abandoned")
  })

  test("a let-go worker leaves the subject saying why", async () => {
    const setup = fixture()
    const { store } = await start(setup)
    const dead = { ...store.memoryOf("one").sessions.fix!, running: false }
    setup.setRoster([dead])
    await store.update("one", (memory) => ({ ...memory, sessions: { fix: dead } }))
    setup.now(100 + 21 * 60_000)
    await store.actions.setSwitch("working", "off")
    await store.tick()
    expect(store.memoryOf("one").actionError).toBe("one's fix worker died; its work was let go.")
  })

  test("a let-go worker's words clear when the lane starts a new worker for that subject", async () => {
    const setup = fixture()
    const { store } = await start(setup)
    const dead = { ...store.memoryOf("one").sessions.fix!, running: false }
    setup.setRoster([dead])
    await store.update("one", (memory) => ({ ...memory, sessions: { fix: dead } }))
    setup.now(100 + 21 * 60_000)
    await store.actions.setSwitch("working", "off")
    await store.tick()
    expect(store.memoryOf("one").actionError).toBe("one's fix worker died; its work was let go.")
    await store.actions.setSwitch("working", "on")
    await store.tick()
    expect(setup.starts()).toBe(2)
    expect(store.memoryOf("one").actionError).toBeNull()
  })

  test("a let-go worker's words clear when the subject's head moves", async () => {
    const setup = fixture()
    const { store } = await start(setup)
    const dead = { ...store.memoryOf("one").sessions.fix!, running: false }
    setup.setRoster([dead])
    await store.update("one", (memory) => ({ ...memory, sessions: { fix: dead } }))
    setup.now(100 + 21 * 60_000)
    await store.actions.setSwitch("working", "off")
    await store.tick()
    expect(store.memoryOf("one").actionError).toBe("one's fix worker died; its work was let go.")
    setup.setFacts([{ id: "one", scope: "head-b", ids: ["A"] }])
    await store.refresh()
    expect(store.memoryOf("one").actionError).toBeNull()
  })

  test("a quit waiting to be settled is decided by its settlement, not released in the same pass", async () => {
    const setup = fixture()
    const { store, assignment } = await start(setup)
    const quit = { ...store.memoryOf("one").sessions.fix!, running: false, lastActiveAt: -21 * 60_000, progress: JSON.stringify(["one", "head-a", ["A"]]), turnEnd: { kind: "ended" as const } }
    setup.setRoster([quit])
    await store.update("one", (memory) => ({ ...memory, sessions: { fix: { ...memory.sessions.fix!, progress: quit.progress, lastActiveAt: -21 * 60_000 } } }))
    setup.now(101)
    await store.actions.setSwitch("working", "off")
    await store.tick()
    expect(store.read().engine.assignments.find(({ id }) => id === assignment.id)?.status).toBe("assigned")
    expect(store.memoryOf("one").actionError).toBeNull()
  })

  test("words sent to a dead bound worker count as its activity, so the pass does not let it go", async () => {
    const setup = fixture()
    const { store, assignment } = await start(setup)
    const dead = { ...store.memoryOf("one").sessions.fix!, running: false }
    setup.setRoster([dead])
    await store.update("one", (memory) => ({ ...memory, sessions: { fix: dead } }))
    setup.now(100 + 21 * 60_000)
    await store.actions.say("one", "fix", { by: "user", text: "carry on" })
    await store.actions.setSwitch("working", "off")
    await store.tick()
    expect(store.memoryOf("one").bindings.fix).toMatchObject({ assignmentId: assignment.id, phase: "running" })
  })

  test("a session that has moved to another lane is not let go for the lane it left", async () => {
    const setup = fixture()
    const { store, assignment } = await start(setup)
    const dead = { ...store.memoryOf("one").sessions.fix!, running: false }
    setup.setRoster([dead])
    await store.update("one", (memory) => ({ ...memory, sessions: { cleanup: dead } }))
    setup.now(100 + 21 * 60_000)
    await store.actions.setSwitch("working", "off")
    await store.tick()
    expect(store.read().engine.assignments.find(({ id }) => id === assignment.id)?.status).toBe("assigned")
  })
})

test("a refusal before the first read says nothing was queued and when the next read is due", () => {
  const now = Date.parse("2026-10-20T19:05:00Z")
  expect(seededRefusal(now + 9 * 60_000 + 1, now)).toBe("Refused, nothing was queued: this board has not read its source since Tend restarted. Its next read is due at 19:14 UTC (in 10 min); ask again after it.")
  expect(seededRefusal(null, now)).toBe("Refused, nothing was queued: this board has not read its source since Tend restarted. Its next read is due within a minute; ask again after it.")
})

describe("a cut-off write is settled by Tend when it can tell, and by the person or a lead when it cannot", () => {
  const interrupted = async (setup: ReturnType<typeof fixture>) => {
    const store = setup.create()
    await store.refresh()
    await expect(store.effect("one", "fix", { ...noted("head-a", "complete"), run: async () => { throw new Error("response lost") } })).rejects.toThrow("response lost")
    const [key] = Object.keys(store.memoryOf("one").uncertainEffects)
    return { store, key: key! }
  }
  const committedReport = async (setup: ReturnType<typeof fixture>, claimedAt: number | null = null) => {
    const { assignment } = await start(setup)
    const persisted = JSON.parse(setup.file()!) as { memories: Record<string, Record<string, unknown>> }
    persisted.memories.one!.uncertainEffects = { interrupted: { kind: "report", lane: "fix", sessionId: "worker", assignmentId: assignment.id, status: "committed", ...(claimedAt === null ? {} : { claimedAt }) } }
    setup.seedFile(JSON.stringify(persisted))
    const restarted = setup.create()
    await restarted.load()
    await restarted.refresh()
    return restarted
  }

  test("a start no session holds, at an unchanged head, is settled as never ran on the next pass, and the next call starts a worker", async () => {
    const setup = fixture()
    setup.checkStarts()
    const { store } = await interrupted(setup)
    setup.setRoster([])
    await store.tick()
    expect(store.memoryOf("one").uncertainEffects).toEqual({})
    await store.perform("one", "fix", setup.lane.work)
    expect(setup.starts()).toBe(1)
  })

  test("a start still held by a session, or at a moved head, stays for the check to decide", async () => {
    const held = fixture()
    held.checkStarts()
    const { store, key } = await interrupted(held)
    await held.create().load()
    const assignmentId = store.read().engine.assignments[0]!.id
    await store.update("one", (memory) => ({ ...memory, lastAssignments: { worker: { lane: "fix", assignmentId, head: "head-a" } } }))
    held.setRoster([session("worker")])
    await store.tick()
    expect(store.memoryOf("one").uncertainEffects[key]).toMatchObject({ status: "uncertain" })

    const moved = fixture()
    moved.checkStarts()
    const second = await interrupted(moved)
    moved.setRoster([])
    moved.setFacts([{ id: "one", scope: "head-b", ids: ["A"] }])
    await second.store.refresh()
    await second.store.tick()
    expect(second.store.memoryOf("one").uncertainEffects[second.key]).toMatchObject({ status: "uncertain" })
  })

  test("a write the check can verify still settles on its own", async () => {
    const setup = fixture()
    const { store } = await interrupted(setup)
    setup.setRoster([session("worker")])
    setup.verifyAs("absent")
    await store.tick()
    expect(store.memoryOf("one").uncertainEffects).toEqual({})
  })

  test("the refusal names the settle action and the press, with the claim and its age", async () => {
    const setup = fixture()
    const { store, key } = await interrupted(setup)
    setup.now(100 + 12 * 60_000)
    await expect(store.perform("one", "fix", setup.lane.work)).rejects.toThrow(`one's last fix write was cut off and Tend can't tell whether it ran (claim ${key}, 12 min old). Settle it with actions.test.settleEffect({ id: 'one', lane: 'fix', outcome: 'never-ran', reason: '<what you checked>' }) or the Settle press on its row.`)
  })

  test("the refusal's settle call can be made as written", async () => {
    const setup = fixture()
    const { store } = await interrupted(setup)
    const refusal = await store.perform("one", "fix", setup.lane.work).then(() => "", (error: Error) => error.message)
    const input = { id: { type: "string" }, lane: { type: "string" }, outcome: { type: "string", enum: ["never-ran", "ran"] }, reason: { type: "string" } } as const
    const calls = settleCallsIn(refusal)
    expect(calls.map(({ station }) => station)).toEqual(["test"])
    expect(validateActionInput(input, calls[0]!.input)).toEqual({ id: "one", lane: "fix", outcome: "never-ran", reason: "<what you checked>" })
  })

  test("never-ran drops the claim and lets the lane start again; the settler and reason are recorded", async () => {
    const setup = fixture()
    const { store } = await interrupted(setup)
    const says = await store.settleEffect("one", "fix", { outcome: "never-ran", by: "sage-yak on Brian's word", reason: "the devbox froze before the start" })
    expect(says).toBe("one's fix write is settled: it never ran, so the lane may start again.")
    expect(setup.warnings()).toContain("sage-yak on Brian's word settled one's fix write: it never ran. Reason: the devbox froze before the start")
    expect(store.memoryOf("one").uncertainEffects).toEqual({})
    await store.perform("one", "fix", setup.lane.work)
    expect(setup.starts()).toBe(1)
  })

  test("ran accepts the claim without running it again", async () => {
    const setup = fixture()
    const { store, key } = await interrupted(setup)
    const assignment = store.read().engine.assignments[0]!
    expect(await store.settleEffect("one", "fix", { outcome: "ran", by: "Brian", reason: "I saw it land" })).toBe("one's fix write is settled: it ran.")
    expect(store.memoryOf("one").uncertainEffects[key]).toMatchObject({ status: "resolved" })
    expect(store.read().engine.assignments.find(({ id }) => id === assignment.id)?.status).toBe("assigned")
  })

  test("a report cut off mid-settle: never-ran settles it again, ran acknowledges it without settling", async () => {
    const retried = fixture()
    const again = await committedReport(retried)
    const assignmentId = again.read().engine.assignments.at(-1)!.id
    retried.report({ kind: "done", assignmentId }, "interrupted")
    await again.settleEffect("one", "fix", { outcome: "never-ran", by: "Brian", reason: "it did not post" })
    await again.tick()
    expect(retried.effects()).toBe(1)

    const accepted = fixture()
    const kept = await committedReport(accepted)
    accepted.report({ kind: "done", assignmentId: kept.read().engine.assignments.at(-1)!.id }, "interrupted")
    await kept.settleEffect("one", "fix", { outcome: "ran", by: "Brian", reason: "it posted" })
    await kept.tick()
    expect(accepted.effects()).toBe(0)
    expect(accepted.pendingReportIds()).toEqual([])
    expect(kept.memoryOf("one").uncertainEffects).toEqual({})
  })

  test("there is nothing to settle on a lane with no cut-off write", async () => {
    const setup = fixture()
    const store = setup.create()
    await store.refresh()
    await expect(store.settleEffect("one", "fix", { outcome: "never-ran", by: "Brian", reason: "checking" })).rejects.toThrow("one has no cut-off fix write to settle.")
  })

  test("a cut-off write nobody holds for over 30 minutes reaches the lead once, naming the way to settle it", async () => {
    const setup = fixture()
    const store = await committedReport(setup, 100)
    setup.setRoster([])
    await store.tick()
    expect(setup.handedOn()).toEqual([])
    setup.now(100 + 31 * 60_000)
    await store.tick()
    await store.tick()
    expect(setup.handedOn()).toHaveLength(1)
    expect(setup.handedOn()[0]).toContain("actions.test.settleEffect({ id: 'one', lane: 'fix', outcome: 'never-ran', reason: '<what you checked>' })")
  })
})
