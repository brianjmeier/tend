import { describe, expect, test } from "bun:test"

import { assistantSkillOf, assistantOperationsOf, assistantScopesOf, dayProseOf, decodeAssistant, encodeAssistant, GRANT_RESOURCES_AT_MOST, grantedChunksOf, grantPlanOf, isAssistantCaller, NO_ASSISTANT, standingAssistant, workersProseOf, type AssistantGrant, type AssistantRecord } from "./assistant"
import { textName } from "./block"
import { NO_ITEMS } from "./lib/published-items"
import { planningClockOf } from "./time"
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
    const brief = assistantSkillOf("day", "workers", "backlog")
    expect(brief).toContain("actions.day.recall")
    expect(brief).toContain("proposal Brian takes or drops")
    expect(brief).toContain("Goals live on disk")
    expect(brief).toContain("Never tell a worker where Brian is")
    expect(brief).toContain("Never paste JSON")
  })

  test("its brief sends every folder act and every tidy through proposeTidy, names folders by name, and keeps tickets, Land blocks and tidies as proposals", () => {
    const brief = assistantSkillOf("day", "workers", "backlog")
    expect(brief).not.toContain("granted")
    expect(brief).toContain("Folders are Workers'")
    expect(brief).toContain("Name a folder exactly as actions.day.workers lists it")
    expect(brief).toContain("kind fresh")
    expect(brief).toContain("actions.day.proposeTidy")
    expect(brief).toContain("actions.day.fileAndSpec")
    expect(brief).toContain("once Brian takes it")
    expect(brief).toContain("actions.day.proposeLand")
    expect(brief).toContain("never ask for a land")
    expect(brief).toContain("To close")
  })
})

const minted = (plan: { record: AssistantRecord }): AssistantRecord => ({ ...plan.record, grants: plan.record.grants.map((grant) => ({ ...grant, isMinted: true })) })
const grant = (epoch: string, resources: string[], over: Partial<AssistantGrant> = {}): AssistantGrant => ({ sessionId: "s-day", epoch, resources, isMinted: true, isReviewed: true, ...over })

describe("the grants over every worker (ruling 15)", () => {
  test("cover each standing worker session once, sorted, children included, retired and unsessioned ones left out", () => {
    const feed = feedOf([fact("w-2", { children: [fact("w-1"), fact(null)] }), fact("w-3", { lifecycle: "retired" }), fact("w-2")])
    expect(grantedChunksOf(feed)).toEqual([["w-1", "w-2"]])
    expect(grantedChunksOf(feedOf([], "missing"))).toEqual([])
  })

  test("leave no worker out: past 128, the workers split across as many grants as it takes", () => {
    const many = Array.from({ length: 2 * GRANT_RESOURCES_AT_MOST + 3 }, (_, index) => fact(`w-${String(index).padStart(3, "0")}`))
    const chunks = grantedChunksOf(feedOf(many))
    expect(chunks.map((chunk) => chunk.length)).toEqual([128, 128, 3])
    expect(chunks.flat()).toHaveLength(many.length)
    const plan = grantPlanOf(NO_ASSISTANT, "s-day", chunks)
    expect(plan.mints.map((each) => each.epoch)).toEqual(["assistant-1", "assistant-2", "assistant-3"])
    expect(plan.revokes).toEqual([])
  })

  test("a first mint takes epoch 1; the same set mints nothing again; a changed chunk takes the next epoch and revokes the one it replaces, an unchanged one stands", () => {
    const first = grantPlanOf(NO_ASSISTANT, "s-day", [["w-1"]])
    expect(first).toMatchObject({ mints: [{ sessionId: "s-day", epoch: "assistant-1", resources: ["w-1"], isMinted: false, isReviewed: true }], revokes: [] })
    const standing = minted(first)
    expect(grantPlanOf(standing, "s-day", [["w-1"]])).toEqual({ record: standing, mints: [], revokes: [] })
    const grown = grantPlanOf(standing, "s-day", [["w-1"], ["w-2"]])
    expect(grown).toMatchObject({ mints: [{ epoch: "assistant-2", resources: ["w-2"] }], revokes: [] })
    const changed = grantPlanOf(minted(grown), "s-day", [["w-0"], ["w-2"]])
    expect(changed).toMatchObject({ mints: [{ epoch: "assistant-3", resources: ["w-0"] }], revokes: [{ epoch: "assistant-1" }] })
    expect(changed.record.grants.map((each) => each.epoch)).toEqual(["assistant-3", "assistant-2"])
  })

  test("a chunk no longer needed is revoked; a mint saved but never answered is retried under the same epoch", () => {
    const two = { ...NO_ASSISTANT, epochs: 2, grants: [grant("assistant-1", ["w-1"]), grant("assistant-2", ["w-2"])] }
    expect(grantPlanOf(two, "s-day", [["w-1"]])).toMatchObject({ record: { grants: [{ epoch: "assistant-1" }] }, mints: [], revokes: [{ epoch: "assistant-2" }] })
    const pending = { ...NO_ASSISTANT, epochs: 1, grants: [grant("assistant-1", ["w-1"], { isMinted: false })] }
    expect(grantPlanOf(pending, "s-day", [["w-1"]])).toEqual({ record: pending, mints: [pending.grants[0]!], revokes: [] })
  })

  test("a respawned assistant gets fresh epochs; no workers or no assistant revokes every standing grant", () => {
    const standing = { ...NO_ASSISTANT, epochs: 1, grants: [grant("assistant-1", ["w-1"], { sessionId: "s-old" })] }
    expect(grantPlanOf(standing, "s-new", [["w-1"]])).toMatchObject({ mints: [{ sessionId: "s-new", epoch: "assistant-2" }], revokes: [{ sessionId: "s-old" }] })
    expect(grantPlanOf(standing, "s-old", [])).toMatchObject({ record: { grants: [] }, mints: [], revokes: [{ epoch: "assistant-1" }] })
    expect(grantPlanOf(standing, null, [["w-1"]])).toMatchObject({ record: { grants: [] }, revokes: [{ epoch: "assistant-1" }] })
    expect(grantPlanOf(NO_ASSISTANT, null, [])).toEqual({ record: NO_ASSISTANT, mints: [], revokes: [] })
  })

  test("as a session it reaches Day's verbs and Backlog's reads; mail to workers is no capability (answer 2): it rides the reviewed grants", () => {
    const scopes = assistantScopesOf("day", "backlog")
    expect(scopes[0]).toEqual({ resources: ["@action"], operations: expect.arrayContaining(["actions.day.read", "actions.day.recall", "actions.day.proposeCut", "actions.day.proposeGoal", "actions.day.proposeRepository"]) })
    expect(scopes[1]).toEqual({ resources: ["@action"], operations: ["actions.backlog.read", "actions.backlog.search"] })
    expect(scopes).toHaveLength(2)
    expect(scopes.flatMap((scope) => scope.operations)).not.toContain("sessions.send")
    expect(assistantOperationsOf("workers")).toEqual(["actions.workers.readWorkerTranscript", "sessions.send"])
  })

  test("a grant minted before review stands for nothing: it is replaced under a fresh epoch and revoked", () => {
    const unreviewed = { ...NO_ASSISTANT, epochs: 1, grants: [grant("assistant-1", ["w-1"], { isReviewed: undefined })] }
    expect(grantPlanOf(unreviewed, "s-day", [["w-1"]])).toMatchObject({ mints: [{ epoch: "assistant-2", resources: ["w-1"], isReviewed: true }], revokes: [{ epoch: "assistant-1" }] })
  })

  test("the refusal audit: its brief says how it works round what holds a thing back tonight, and that Brian takes the act", () => {
    const brief = assistantSkillOf("day", "workers", "backlog")
    expect(brief).toContain("actions.backlog.read")
    expect(brief).toContain("anyway")
    expect(brief).toContain("proposeRepository")
  })
})

test("the workers read as one line each: id · title · state · Day block · needs you", () => {
  const state = { ...EMPTY_STATE,
    blocks: [{ id: "b-1", name: { kind: "text" as const, line: "Close the loop", isResolving: false }, start: 1, end: 2, reason: "", repository: "" }],
    starts: [{ state: "started" as const, requestId: "r-1", slot: "slot-w-1", sessionId: "w-1", via: "delegate" as const, block: "b-1", at: 1 }] }
  const prose = workersProseOf(feedOf([fact("w-1", { ownNeeds: true, lifecycle: "resting" }), fact("w-2")]), state)
  expect(prose.split("\n")).toEqual([
    "2 workers.",
    "w-1 · Worker w-1 · resting · block Close the loop · needs you",
    "w-2 · Worker w-2 · running · no block",
  ])
  expect(workersProseOf(feedOf([], "missing"), state)).toContain("no workers are known")
  expect(workersProseOf(feedOf([fact("w-3", { tidy: [{ id: "archive:w-3", kind: "archive", state: "pending" }, { id: "fresh:w-3", kind: "fresh", state: "dismissed" }] })]), state).split("\n")[1])
    .toBe("w-3 · Worker w-3 · running · no block · your archive waits on Brian · your fresh start Brian dismissed")
})

test("the workers read with each one's folder, and the folders Workers has listed by name", () => {
  const feed: DayWorkerFeed = { ...feedOf([fact("w-1", { folder: "Reviews" }), fact("w-2")]), folders: [{ id: "f-1", name: "Reviews", workers: ["slot-w-1"] }, { id: "f-2", name: "Chores", workers: [] }] }
  expect(workersProseOf(feed, EMPTY_STATE).split("\n")).toEqual([
    "2 workers.",
    "Folders (name one exactly so in proposeTidy): Reviews · 1 worker; Chores · empty",
    "w-1 · Worker w-1 · running · no block · folder Reviews",
    "w-2 · Worker w-2 · running · no block · unfiled",
  ])
  expect(workersProseOf({ ...feed, folders: [] }, EMPTY_STATE).split("\n")[1]).toBe("Folders: none yet.")
})

test("the day reads what is left to close: back-burner blocks past a day and Later rows older than yesterday", () => {
  const clock = planningClockOf({ zone: "Europe/Madrid" })
  const now = Date.parse("2026-09-30T10:00:00Z")
  const state = { ...EMPTY_STATE,
    blocks: [{ id: "b-old", name: textName("Old review", false), start: now - 3 * 86_400_000, end: now - 3 * 86_400_000 + 3_600_000, reason: "", repository: "" }],
    closure: [{ block: "b-old", leftFocusAt: now - 2 * 86_400_000 - 1, listedAt: now }],
    later: [{ id: "l-old", name: textName("Stale idea", false), at: Date.parse("2026-09-25T10:00:00Z"), isParked: false, isFiling: false, reason: "" }, { id: "l-new", name: textName("Fresh idea", false), at: now, isParked: false, isFiling: false, reason: "" }] }
  const prose = dayProseOf(state, clock, now, NO_ITEMS, [], { repository: "", publishedAt: 0, items: [], lands: [], status: "missing" })
  const toClose = prose.split("\n").slice(prose.split("\n").indexOf("To close:") + 1, prose.split("\n").indexOf("To close:") + 3)
  expect(toClose).toEqual(["  b-old · Old review · back-burner 2d", `  l-old · Stale idea · in Later since ${clock.dateOf(Date.parse("2026-09-25T10:00:00Z"))}`])
  expect(prose).toContain("PRs has published nothing yet.")
})

test("the assistant record reads back as written; an older store has none, and one written with a single grant and a shelf reads as that grant alone", () => {
  const record: AssistantRecord = { sessionId: "s-day", spawnedAt: Date.parse("2026-09-30T08:00:00Z"), epochs: 3, grants: [grant("assistant-3", ["w-1"]), grant("assistant-2", ["w-2"], { isMinted: false })] }
  expect(decodeAssistant(JSON.parse(JSON.stringify(encodeAssistant(record))))).toEqual(record)
  const older = { sessionId: "s-day", spawnedAt: "2026-09-30T08:00:00.000Z", epochs: 2, grant: grant("assistant-1", ["w-1"]), shelf: grant("assistant-shelf-2", ["@action"]) }
  expect(decodeAssistant(older).grants).toEqual([grant("assistant-1", ["w-1"])])
  expect(decodeAssistant(undefined)).toEqual(NO_ASSISTANT)
  expect(() => decodeAssistant({ sessionId: 3 })).toThrow("assistant record")
})

test("answer 2: its brief says a message to a worker is in Brian's own voice and reviewed before delivery", () => {
  const brief = assistantSkillOf("day", "workers", "backlog")
  expect(brief).toContain("Write as Brian would himself, in the first person: never name Brian, never say you are an assistant or that you pass a message on.")
  expect(brief).toContain("Each message is reviewed before it is delivered; a refusal tells you why.")
})
