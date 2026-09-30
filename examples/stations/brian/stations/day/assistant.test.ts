import { describe, expect, test } from "bun:test"

import { assistantBriefOf, assistantScopesOf, decodeAssistant, encodeAssistant, GRANTED_WORKERS_AT_MOST, grantedWorkersOf, grantStepOf, isAssistantCaller, NO_ASSISTANT, standingAssistant, workersProseOf, type AssistantRecord } from "./assistant"
import type { DayWorkerFeed, DayWorkerLifecycleFact } from "./lib/day-worker-feed"
import { EMPTY_STATE } from "./memory"

const fact = (sessionId: string | null, over: Partial<DayWorkerLifecycleFact> = {}): DayWorkerLifecycleFact => ({
  slot: `slot-${sessionId}`, sessionId, title: `Worker ${sessionId}`, work: "working", ownNeeds: false, word: "", hand: "", at: null, lifecycle: "running", children: [], ...over,
})
const feedOf = (workers: DayWorkerLifecycleFact[], status: DayWorkerFeed["status"] = "fresh"): DayWorkerFeed => ({ status, at: 1, workers })

const assistantSession = { id: "s-day", displayName: "Day assistant", alive: true, refs: [{ kind: "day-assistant", id: "day" }] }

describe("the one assistant", () => {
  test("is the session the board holds by its ref, alive first, else the one Day just spawned", () => {
    const dead = { ...assistantSession, id: "s-old", alive: false }
    expect(standingAssistant([dead, assistantSession], NO_ASSISTANT, 10)).toEqual({ id: "s-day", alive: true })
    expect(standingAssistant([dead], NO_ASSISTANT, 10)).toEqual({ id: "s-old", alive: false })
    const spawned: AssistantRecord = { ...NO_ASSISTANT, sessionId: "s-new", spawnedAt: 1_000 }
    expect(standingAssistant([], spawned, 30_000)).toEqual({ id: "s-new", alive: true })
    expect(standingAssistant([], spawned, 1_000 + 60_000)).toBeNull()
  })

  test("a caller is the assistant only as an agent whose session wears the ref", () => {
    expect(isAssistantCaller({ kind: "agent", sessionId: "s-day" }, [assistantSession])).toBe(true)
    expect(isAssistantCaller({ kind: "agent", sessionId: "w-1" }, [assistantSession, { id: "w-1", displayName: "W", alive: true }])).toBe(false)
    expect(isAssistantCaller({ kind: "user" }, [assistantSession])).toBe(false)
  })

  test("its brief keeps the rulings: proposals only, Goals read from disk, prose, and never where Brian is", () => {
    const brief = assistantBriefOf("day", "workers")
    expect(brief).toContain("actions.day.recall")
    expect(brief).toContain("proposal Brian takes or drops")
    expect(brief).toContain("Goals live on disk")
    expect(brief).toContain("Never tell a worker where Brian is")
    expect(brief).toContain("Never paste JSON")
  })
})

describe("the grant over every worker", () => {
  test("covers each standing worker session once, children included, retired and unsessioned ones left out", () => {
    const feed = feedOf([fact("w-2", { children: [fact("w-1"), fact(null)] }), fact("w-3", { lifecycle: "retired" }), fact("w-2")])
    expect(grantedWorkersOf(feed)).toEqual({ workers: ["w-1", "w-2"], leftOut: 0 })
    expect(grantedWorkersOf(feedOf([], "missing")).workers).toEqual([])
  })

  test("is capped at the grant's 128 resources, the rest counted as left out", () => {
    const many = Array.from({ length: GRANTED_WORKERS_AT_MOST + 3 }, (_, index) => fact(`w-${String(index).padStart(3, "0")}`))
    const granted = grantedWorkersOf(feedOf(many))
    expect(granted.workers).toHaveLength(GRANTED_WORKERS_AT_MOST)
    expect(granted.leftOut).toBe(3)
  })

  test("a first mint takes epoch 1; the same set mints nothing again; a changed set takes the next epoch and revokes the old", () => {
    const first = grantStepOf(NO_ASSISTANT, "s-day", ["w-1"])
    expect(first).toMatchObject({ kind: "mint", grant: { sessionId: "s-day", epoch: "assistant-1", resources: ["w-1"], isMinted: false }, revoke: null })
    if (first.kind !== "mint") throw new Error("expected a mint")
    const minted = { ...first.record, grant: { ...first.grant, isMinted: true } }
    expect(grantStepOf(minted, "s-day", ["w-1"])).toEqual({ kind: "none" })
    const changed = grantStepOf(minted, "s-day", ["w-1", "w-2"])
    expect(changed).toMatchObject({ kind: "mint", grant: { epoch: "assistant-2", resources: ["w-1", "w-2"] }, revoke: { epoch: "assistant-1" } })
  })

  test("a mint saved but never answered is retried under the same epoch, never a new one", () => {
    const pending = { ...NO_ASSISTANT, epochs: 1, grant: { sessionId: "s-day", epoch: "assistant-1", resources: ["w-1"], isMinted: false } }
    expect(grantStepOf(pending, "s-day", ["w-1"])).toMatchObject({ kind: "mint", grant: { epoch: "assistant-1" }, revoke: null })
  })

  test("a respawned assistant gets a fresh epoch; no workers or no assistant revokes the standing grant", () => {
    const standing = { ...NO_ASSISTANT, epochs: 1, grant: { sessionId: "s-old", epoch: "assistant-1", resources: ["w-1"], isMinted: true } }
    expect(grantStepOf(standing, "s-new", ["w-1"])).toMatchObject({ kind: "mint", grant: { sessionId: "s-new", epoch: "assistant-2" }, revoke: { sessionId: "s-old" } })
    expect(grantStepOf(standing, "s-old", [])).toMatchObject({ kind: "revoke", record: { grant: null }, revoke: { epoch: "assistant-1" } })
    expect(grantStepOf(standing, null, ["w-1"])).toMatchObject({ kind: "revoke" })
    expect(grantStepOf(NO_ASSISTANT, null, [])).toEqual({ kind: "none" })
  })

  test("as a session it reaches Day's verbs and mail to exactly the workers in the feed", () => {
    const scopes = assistantScopesOf("day", ["w-1", "w-2"])
    expect(scopes[0]).toEqual({ resources: ["@action"], operations: expect.arrayContaining(["actions.day.read", "actions.day.recall", "actions.day.proposeCut", "actions.day.proposeGoal"]) })
    expect(scopes[1]).toEqual({ operations: ["sessions.send"], resources: ["w-1", "w-2"] })
    expect(assistantScopesOf("day", [])).toHaveLength(1)
  })
})

test("the workers read as one line each: id · title · state · Day block · needs you", () => {
  const state = { ...EMPTY_STATE,
    blocks: [{ id: "b-1", name: { kind: "text" as const, line: "Close the loop", isResolving: false }, start: 1, end: 2, reason: "", repository: "" }],
    starts: [{ state: "started" as const, requestId: "r-1", slot: "slot-w-1", sessionId: "w-1", via: "delegate" as const, block: "b-1", at: 1 }] }
  const prose = workersProseOf(feedOf([fact("w-1", { ownNeeds: true, lifecycle: "resting" }), fact("w-2")]), state, 2)
  expect(prose.split("\n")).toEqual([
    "2 workers.",
    "w-1 · Worker w-1 · resting · block Close the loop · needs you",
    "w-2 · Worker w-2 · running · no block",
    "2 more are not in your grant.",
  ])
  expect(workersProseOf(feedOf([], "missing"), state, 0)).toContain("no workers are known")
})

test("the assistant record reads back as written, and an older store has none", () => {
  const record: AssistantRecord = { sessionId: "s-day", spawnedAt: Date.parse("2026-09-30T08:00:00Z"), epochs: 3, grant: { sessionId: "s-day", epoch: "assistant-3", resources: ["w-1"], isMinted: true } }
  expect(decodeAssistant(JSON.parse(JSON.stringify(encodeAssistant(record))))).toEqual(record)
  expect(decodeAssistant(undefined)).toEqual(NO_ASSISTANT)
  expect(() => decodeAssistant({ sessionId: 3 })).toThrow("assistant record")
})
