import { describe, expect, test } from "bun:test"
import { emptyLedger, evaluateObligations } from "../rules-engine"
import { rule } from "../rules-engine/rules"
import { captureAssignment, creditAssignment, type Accounting } from "./bridge"
import { startWorker, type Lane, type LaneIo } from "./lane"
import { emptyMemory, encodeState, type Memory, type Session } from "./memory"
import { makeLaneStore } from "./store"
import { UNWATCHED } from "../tick-watch"
import { SessionGone } from "../find-or-create-session"

type Name = "fix"
type Report = { assignmentId: string }
type Subject = { id: string; scope: string; memory: Memory<null, Name> }

const accounting: Accounting<Subject, null, Name, string, Report> = {
  kind: "obligations",
  assignment: (subject, lane, engine) => {
    const at = { route: `${subject.id}:${lane}`, scope: subject.scope }
    const result = evaluateObligations({ checks: [rule<Subject>("allowed", "", () => true)], obligations: () => ({ owed: [{ id: "A", reason: "A" }], suspended: null }) }, subject, "", engine, at)
    return result.outstanding.length === 0 ? null : { ...at, ids: result.outstanding.map(({ id }) => id) }
  },
  reportIdentity: (report) => ({ kind: "assigned", assignmentId: report.assignmentId, phase: "either" }),
  outcome: () => ({ kind: "none" }),
}

const kept: Session = { id: "sess-old", running: false, heldBy: null, checkout: "/workspaces/old/checkout", startedAt: 1, lastActiveAt: 1, briefedAt: "head-a" }

const finished = (() => {
  const begun = captureAssignment(emptyLedger(), { route: "101:fix", scope: "head-0", ids: ["A"] })
  return { engine: creditAssignment(begun.engine, begun.assignment, "head-0"), id: begun.assignment.id }
})()

const fixture = (how: { isCheckoutThere: boolean; isSeenAtCheck?: boolean; relay?: (session: Session) => Promise<void> }) => {
  const checkouts = new Set<string>(how.isCheckoutThere ? [kept.checkout] : [])
  const created: string[] = []
  const continued: string[] = []
  const briefs: { session: string; body: string }[] = []
  const warnings: string[] = []
  let saved: string | null = encodeState(1, new Map([["101", { ...emptyMemory<null, Name>(), sessions: { fix: kept }, bindings: { fix: { sessionId: kept.id, assignmentId: finished.id, phase: "completed" } } }]]), { working: "off" }, finished.engine)
  const io: LaneIo<Report> = {
    settings: { me: "me", capacity: 3, statePath: "state.json" },
    now: () => 100,
    file: {
      read: async () => saved,
      write: async (_path, text) => { saved = text },
      exists: async (path) => checkouts.has(path) || how.isSeenAtCheck === true,
    },
    roster: async () => [kept],
    workers: {
      findOrCreate: async (remembered, { goal }) => {
        if (remembered !== null && !checkouts.has(remembered.checkout)) throw new Error(`The working directory "${remembered.checkout}" could not be resolved.`)
        if (remembered !== null) { continued.push(remembered.id); return { session: remembered, isNew: false } }
        const session: Session = { id: `sess-new-${created.length + 1}`, running: true, heldBy: null, checkout: `/workspaces/new-${created.length + 1}/checkout`, startedAt: 100, lastActiveAt: 100 }
        checkouts.add(session.checkout)
        created.push(session.id)
        briefs.push({ session: session.id, body: goal })
        return { session, isNew: true }
      },
      send: async (session, body) => { briefs.push({ session: session.id, body }) },
      relay: how.relay ?? (async () => {}),
      stop: async () => {},
      retire: async () => {},
    },
    reports: { take: async () => null, peek: async () => null, ack: async () => {} },
    configuration: () => null, ledger: { append: async () => {} },
    warn: (line) => { warnings.push(line) },
  }
  const lane: Lane<Subject, null, LaneIo<Report>, "working", Name> = {
    name: "fix", switch: "working", needsWorker: true, rebrief: null, hears: [],
    rules: [rule("allowed", "", (subject) => subject.memory.mode === "on" || subject.memory.pressed)],
    work: (subject, io) => startWorker(subject, "fix", io, { brief: `Fix #${subject.id} at ${subject.scope}, from the start.`, instruction: null, stamp: subject.scope, branch: "fix-101" }),
  }
  const store = makeLaneStore({
    watch: UNWATCHED,
    io,
    source: {
      read: async () => [{ id: "101", scope: "head-a" }],
      build: (facts: { id: string; scope: string }[], memories: Map<string, Memory<null, Name>>): Subject[] => facts.map((item) => ({ ...item, memory: memories.get(item.id) ?? emptyMemory<null, Name>() })),
      keyOf: (subject: Subject) => subject.id,
      stampOf: (subject: Subject) => subject.scope,
      ghost: (key: string, before: Subject | undefined, memory: Memory<null, Name>): Subject => ({ id: key, scope: before?.scope ?? "head-a", memory }),
      fingerprint: (subjects: Subject[]) => JSON.stringify(subjects.map(({ id, scope }) => [id, scope])),
      progressOf: ({ id, scope }: Subject) => `${id}@${scope}`,
      label: (key: string) => `#${key}`,
    },
    lanes: [lane], switches: ["working"] as const,
    state: { name: "test", version: 1, keyOf: String },
    ledger: { station: "test", subjectOf: (subject: Subject) => ({ id: subject.id, url: "", title: subject.id }), records: () => true },
    settleCall: { station: "test", keyField: "id" },
    settle: async () => { throw new Error("no reports here") },
    reminder: () => "file your report",
    accounting,
    conditions: { isMet: async () => false },
    keepsConversations: true,
  })
  const memory = () => store.read().memories.get("101")!
  return { store, memory, created: () => [...created], continued: () => [...continued], briefs: () => [...briefs], warnings: () => [...warnings] }
}

const pressed = async (setup: ReturnType<typeof fixture>) => {
  await setup.store.load()
  await setup.store.refresh()
  await setup.store.actions.press("101", "fix")
  await setup.store.tick()
}

describe("a kept worker whose checkout was freed", () => {
  test("a press starts a new worker in a new workspace with the whole brief, and memory names it in place of the old one", async () => {
    const setup = fixture({ isCheckoutThere: false })
    await pressed(setup)
    expect(setup.continued()).toEqual([])
    expect(setup.created()).toEqual(["sess-new-1"])
    expect(setup.briefs()).toEqual([{ session: "sess-new-1", body: "Fix #101 at head-a, from the start." }])
    expect(setup.memory().sessions.fix).toMatchObject({ id: "sess-new-1", checkout: "/workspaces/new-1/checkout" })
    expect(setup.memory().bindings.fix?.sessionId).toBe("sess-new-1")
    expect(setup.memory().actionError).toBeNull()
    expect(setup.warnings()).toContain("fix for #101: its old worker sess-old's checkout was gone, so a new worker starts")
  })

  test("a press with words does not relay them to the dead worker: a new worker starts and hears them", async () => {
    const setup = fixture({ isCheckoutThere: false })
    await setup.store.load()
    await setup.store.refresh()
    await setup.store.actions.press("101", "fix", { by: "user", text: "Address the review." })
    await setup.store.tick()
    expect(setup.created()).toEqual(["sess-new-1"])
    expect(setup.memory().sessions.fix?.id).toBe("sess-new-1")
  })

  test("when the checkout goes between the check and the start, the daemon's refusal drops the old worker and a new one starts, with no failure strike", async () => {
    const setup = fixture({ isCheckoutThere: false, isSeenAtCheck: true })
    await pressed(setup)
    expect(setup.created()).toEqual(["sess-new-1"])
    expect(setup.memory().sessions.fix?.id).toBe("sess-new-1")
    expect(setup.memory().failures).toEqual({})
    expect(setup.memory().troubles).toEqual([])
    expect(setup.memory().actionError).toBeNull()
    expect(setup.warnings()).toContain("fix for #101: its old worker sess-old's checkout was gone, so a new worker starts")
  })

  test("a press with words that meets the daemon's refusal starts a new worker instead of failing the press", async () => {
    const setup = fixture({ isCheckoutThere: false, isSeenAtCheck: true })
    await setup.store.load()
    await setup.store.refresh()
    await setup.store.actions.press("101", "fix", { by: "user", text: "Address the review." })
    await setup.store.tick()
    expect(setup.created()).toEqual(["sess-new-1"])
    expect(setup.memory().sessions.fix?.id).toBe("sess-new-1")
    expect(setup.memory().troubles).toEqual([])
    expect(setup.memory().actionError).toBeNull()
  })

  test("a kept worker whose checkout is still there continues in place", async () => {
    const setup = fixture({ isCheckoutThere: true })
    await pressed(setup)
    expect(setup.created()).toEqual([])
    expect(setup.continued()).toEqual(["sess-old"])
    expect(setup.memory().sessions.fix?.id).toBe("sess-old")
    expect(setup.warnings()).toEqual([])
  })
})

describe("an answer to a question", () => {
  const QUESTION = { text: "Which column?", options: [{ label: "Keep both", consequence: "Both columns stay.", press: null, guidance: null }] }
  const asked = async (relay: (session: Session) => Promise<void>) => {
    const setup = fixture({ isCheckoutThere: true, relay })
    await setup.store.load()
    await setup.store.refresh()
    await setup.store.update("101", (memory) => ({ ...memory, question: QUESTION }))
    return setup
  }

  test("a gone asker: the question closes, the Worker is forgotten, and the answer waits with the question it answers", async () => {
    const setup = await asked(async (session) => { throw new SessionGone(session.id) })
    await setup.store.actions.answer("101", { by: "user", text: "Keep both" })
    expect(setup.memory()).toMatchObject({ question: null, pressed: false, instruction: { text: "You asked: Which column? Brian chose: Keep both. Both columns stay." } })
    expect(setup.memory().sessions.fix).toBeUndefined()
    expect(setup.memory().actionError).toBe("The Worker that asked is gone; your answer goes to the next one")
  })

  test("any other failure throws and leaves the question open", async () => {
    const setup = await asked(async () => { throw new Error("the hook did not answer") })
    await expect(setup.store.actions.answer("101", { by: "user", text: "Keep both" })).rejects.toThrow("the hook did not answer")
    expect(setup.memory()).toMatchObject({ question: QUESTION, instruction: null })
    expect(setup.memory().sessions.fix?.id).toBe("sess-old")
  })

  test("a living asker hears it and the question closes", async () => {
    const heard: string[] = []
    const setup = await asked(async (session) => { heard.push(session.id) })
    await setup.store.actions.answer("101", { by: "user", text: "Keep both" })
    expect(heard).toEqual(["sess-old"])
    expect(setup.memory()).toMatchObject({ question: null, instruction: null, actionError: null })
    expect(setup.memory().sessions.fix?.id).toBe("sess-old")
  })
})
