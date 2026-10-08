
import { describe, expect, test } from "bun:test"

import { asReported, decodeState, emptyMemory, encodeState, hasGivenUp, heard, isHeldAt, isReleasedAt, NO_REFUSAL, refusalOf, refused, remember, presses, unstarted, type Memory, type Session } from "./memory"

type Lane = "fix" | "review" | "cleanup"
const LANES: readonly Lane[] = ["fix", "review", "cleanup"]
const SPEC = { name: "prs.json", version: 4, keyOf: Number, switches: ["fixing", "reviewing"] as const, legacyLanes: LANES, legacyStamps: { nudgedAt: "cleanup" } as const }

const session = (id: string, running = false): Session => ({ id, running, checkout: `/clones/${id}`, startedAt: 1, lastActiveAt: 2 })

describe("a file from before lanes kept their own sessions and stamps", () => {
  const v2 = (memories: Record<string, object>) => JSON.stringify({ version: 2, switches: { fixing: true }, memories })

  test("its one session is filed under the lane that handled the subject, else the lane it was pressed for, else the first lane", () => {
    const { memories, switches } = decodeState<null, "fixing" | "reviewing", number, Lane>(v2({
      "1": { session: session("a"), handledAt: "h1", handledBy: "review" },
      "2": { session: session("b"), pending: "review" },
      "3": { session: session("c") },
    }), SPEC)
    expect(memories.get(1)!.sessions).toEqual({ review: session("a") })
    expect(memories.get(2)!.sessions).toEqual({ review: session("b") })
    expect(memories.get(3)!.sessions).toEqual({ fix: session("c") })
    expect(switches).toEqual({ fixing: "on", reviewing: "off" })
  })

  test("a stamp no lane claimed was every lane's; one a lane claimed stays that lane's", () => {
    const { memories } = decodeState<null, "fixing", number, Lane>(v2({
      "1": { session: null, handledAt: "h1", handledBy: null },
      "2": { session: null, handledAt: "h2", handledBy: "fix" },
      "3": { session: null, handledAt: null, handledBy: null, mutedAt: "*" },
    }), { ...SPEC, switches: ["fixing"] as const })
    expect(memories.get(1)!.handled).toEqual({ fix: "h1", review: "h1", cleanup: "h1" })
    expect(memories.get(2)!.handled).toEqual({ fix: "h2" })
    expect(memories.get(3)!).toMatchObject({ handled: {}, sessions: {}, mutedAt: "*", landing: null })
  })

  test("a stamp it kept under its own name is the lane's the spec names, and the old name is gone", () => {
    const { memories } = decodeState<null, "fixing", number, Lane>(v2({ "1": { nudgedAt: "h1", actedAt: 5 } }), { ...SPEC, switches: ["fixing"] as const })
    expect(memories.get(1)!).toMatchObject({ acted: { cleanup: "h1" }, actedAt: 5 })
    expect("nudgedAt" in memories.get(1)!).toBe(false)
  })
})

describe("a file from the three-stop rail", () => {
  const v3 = (switches: object, memories: Record<string, object>) => JSON.stringify({ version: 3, switches, memories })

  test("a switch at ask or auto is on, off stays off; a watch and a waiting proposal are gone with the rail, the rest reads as written", () => {
    const { memories, switches } = decodeState<null, "fixing" | "reviewing", number, Lane>(v3({ fixing: "ask", reviewing: "auto" }, {
      "1": { ...emptyMemory(), watch: "auto", wants: "review", mutedAt: "h1", handled: { fix: "h1" } },
    }), SPEC)
    expect(switches).toEqual({ fixing: "on", reviewing: "on" })
    expect(memories.get(1)).toEqual({ ...emptyMemory(), mutedAt: "h1", handled: { fix: "h1" } })
    expect(decodeState<null, "fixing" | "reviewing", number, Lane>(v3({ fixing: "off" }, {}), SPEC).switches).toEqual({ fixing: "off", reviewing: "off" })
  })

  test("a waiting draft is brought to today's shape by the spec's `draftOf`; one that says nothing about it reads as written", () => {
    const memories = { "1": { ...emptyMemory(), draft: { body: "the review" } }, "2": { ...emptyMemory(), draft: null } }
    const brought = decodeState<{ body: string; why: string }, "fixing", number, Lane>(v3({}, memories), { ...SPEC, switches: ["fixing"] as const, draftOf: (draft) => ({ why: "", ...(draft as { body: string }) }) }).memories
    expect(brought.get(1)!.draft).toEqual({ body: "the review", why: "" })
    expect(brought.get(2)!.draft).toBeNull()
    expect(decodeState<{ body: string }, "fixing", number, Lane>(v3({}, memories), { ...SPEC, switches: ["fixing"] as const }).memories.get(1)!.draft).toEqual({ body: "the review" })
  })
})

describe("today's file", () => {
  test("reads back as written — sessions and stamps per lane, the worker's word on landing, the rest", () => {
    let memory: Memory<null, Lane> = emptyMemory()
    memory = remember(memory, { kind: "started", session: session("fixer", true), stamp: "h1" }, "fix")
    memory = remember(memory, { kind: "handled", session: session("fixer"), stamp: "h1", by: "fix", landing: { land: false, why: "touches the deadline migration", heldFor: ["bigger-than-ask"] } }, "fix")
    memory = presses.mute(memory, "h1")
    const text = encodeState(4, new Map([[7, memory]]), { fixing: "on", reviewing: "off" })
    const { memories, switches } = decodeState<null, "fixing" | "reviewing", number, Lane>(text, SPEC)
    expect(memories.get(7)).toEqual(memory)
    expect(memories.get(7)!).toMatchObject({ sessions: { fix: session("fixer") }, handled: { fix: "h1" }, landing: { by: "fix", stamp: "h1", land: false, why: "touches the deadline migration" }, mutedAt: "h1" })
    expect(switches).toEqual({ fixing: "on", reviewing: "off" })
  })

  test("a report's read moment and a refusal's moment, which only the Inbox row read, are gone; the refusal's why stands", () => {
    const text = JSON.stringify({ version: 4, switches: {}, memories: {
      "1": { ...emptyMemory(), reportedAt: 9, refusal: { why: "needs `land`", at: 5 } },
      "2": { ...emptyMemory(), reportedAt: 9, refusal: null },
    } })
    const { memories } = decodeState<null, "fixing" | "reviewing", number, Lane>(text, SPEC)
    expect(memories.get(1)).toEqual({ ...emptyMemory(), refusal: { why: "needs `land`" } })
    expect(memories.get(2)).toEqual(emptyMemory())
  })

  test("a newer file is refused rather than misread", () => {
    expect(() => decodeState(JSON.stringify({ version: 5, switches: {}, memories: {} }), SPEC)).toThrow("prs.json is version 5; this build reads 4")
  })
})

describe("how a memory moves", () => {
  test("a session handed over from another lane moves there: one session stands in one lane", () => {
    let memory: Memory<null, Lane> = emptyMemory()
    memory = remember(memory, { kind: "started", session: session("s", true), stamp: "h1" }, "fix")
    memory = remember(memory, { kind: "started", session: session("s", true), stamp: "h2", from: "fix" }, "review")
    expect(memory.sessions).toEqual({ review: session("s", true) })
  })

  test("a worker handing the subject back undoes the other lane's work, forgets its own session and leaves its reasons for the next worker", () => {
    let memory: Memory<null, Lane> = emptyMemory()
    memory = remember(memory, { kind: "handled", session: session("specifier"), stamp: "h1", by: "review" }, "review")
    memory = remember(memory, { kind: "started", session: session("builder", true), stamp: "h1" }, "fix")
    memory = remember(memory, { kind: "cleared", session: session("builder"), clears: "review", instruction: "which database?" }, "fix")
    expect(memory).toMatchObject({ sessions: { review: session("specifier") }, handled: {}, instruction: "which database?" })
  })

  test("a start the machine refused leaves the failure count alone: the row says why, the press is let go, the first start that goes through clears it, and refusals never give up where failures do", () => {
    let memory: Memory<null, Lane> = emptyMemory()
    memory = remember(memory, { kind: "failed", session: null, stamp: "h1" }, "fix")
    memory = unstarted({ ...memory, pending: "fix" }, "Could not start fix for #1: No space left on device. Try again.")
    expect(memory).toMatchObject({ pending: null, actionError: "Could not start fix for #1: No space left on device. Try again.", failedAt: "h1", failedCount: 1 })
    expect(hasGivenUp(unstarted(unstarted(memory, "again"), "and again"), "h1")).toBe(false)
    const woken = remember(memory, { kind: "started", session: session("s", true), stamp: "h1" }, "fix")
    expect(woken).toMatchObject({ actionError: null, failedAt: "h1", failedCount: 1 })
    expect(hasGivenUp(remember(woken, { kind: "failed", session: null, stamp: "h1" }, "fix"), "h1")).toBe(false)
  })

  test("three failures at a stamp wake the worker again, the fourth gives up — and an error waking cannot fix gives up at once", () => {
    let memory: Memory<null, Lane> = emptyMemory()
    for (let failures = 1; failures <= 3; failures += 1) {
      memory = remember(memory, { kind: "failed", session: session("s"), stamp: "h1" }, "fix")
      expect(memory).toMatchObject({ failedAt: "h1", failedCount: failures, failedWhy: "quit without reporting" })
      expect(hasGivenUp(memory, "h1")).toBe(false)
    }
    memory = remember(memory, { kind: "failed", session: session("s"), stamp: "h1" }, "fix")
    expect(hasGivenUp(memory, "h1")).toBe(true)
    expect(hasGivenUp(memory, "h2")).toBe(false)

    let walled: Memory<null, Lane> = emptyMemory()
    walled = remember(walled, { kind: "failed", session: session("s"), stamp: "h1", error: { category: "budget", message: "429: Budget has been exceeded!", retryable: false, httpStatus: 429 } }, "review")
    expect(walled).toMatchObject({ failedAt: "h1", failedCount: 1, failedWhy: "429: Budget has been exceeded!", failedRetryable: false })
    expect(hasGivenUp(walled, "h1")).toBe(true)

    let recovered: Memory<null, Lane> = emptyMemory()
    recovered = remember(recovered, { kind: "failed", session: session("s"), stamp: "h1" }, "fix")
    expect(recovered).toMatchObject({ failedCount: 1, failedRetryable: true })
  })

  test("a file from the one-retry days reads its failedAt and retriedAt as failures counted: given up where they matched, one failure otherwise", () => {
    const text = JSON.stringify({ version: 4, switches: { fixing: "on" }, memories: { "7": { failedAt: "h1", retriedAt: "h1" }, "8": { failedAt: "h1", retriedAt: null }, "9": {} } })
    const { memories } = decodeState<null, "fixing", number, Lane>(text, { ...SPEC, switches: ["fixing"] as const })
    expect(memories.get(7)).toMatchObject({ failedAt: "h1", failedCount: 2 })
    expect(memories.get(8)).toMatchObject({ failedAt: "h1", failedCount: 1 })
    expect(memories.get(9)).toMatchObject({ failedAt: null, failedCount: 0 })
    expect(hasGivenUp(memories.get(7)!, "h1")).toBe(false)
  })

  test("a quit keeps the worker's open question the way it keeps the draft and the person's words: the failure is noted, the question still waits", () => {
    let memory: Memory<null, Lane> = emptyMemory()
    memory = remember(memory, { kind: "question", session: session("s"), question: { text: "keep both columns?", options: [] }, draft: null }, "fix")
    memory = remember(memory, { kind: "failed", session: session("s"), stamp: "h1" }, "fix")
    expect(memory).toMatchObject({ question: { text: "keep both columns?" }, failedAt: "h1", sessions: { fix: { id: "s", running: false } } })
  })

  test("a question's choices stand with it through a quit, go with it when it is answered, and a file from before choices or criteria were kept reads as none of either", () => {
    const options = [{ label: "Keep both", consequence: "Two columns until the backfill.", press: null, guidance: null }]
    let memory: Memory<null, Lane> = remember(emptyMemory(), { kind: "question", session: session("s"), question: { text: "keep both columns?", options }, draft: null }, "fix")
    memory = remember(memory, { kind: "failed", session: session("s"), stamp: "h1" }, "fix")
    expect(memory).toMatchObject({ question: { text: "keep both columns?", options } })
    expect(presses.answer(memory, "Keep both")).toMatchObject({ question: null })
    const text = JSON.stringify({ version: 4, switches: {}, memories: { "7": { question: "keep both columns?", landing: { by: "fix", stamp: "h1", land: false, why: "touches the migration" } } } })
    expect(decodeState<null, "fixing", number, Lane>(text, { ...SPEC, switches: ["fixing"] as const }).memories.get(7)).toMatchObject({ question: { text: "keep both columns?", options: [] }, landing: { land: false, why: "touches the migration", heldFor: [] } })
    const beforePresses = JSON.stringify({ version: 4, switches: {}, memories: { "7": { question: { text: "keep both columns?", options: [{ label: "Keep both", consequence: "Two columns." }] } } } })
    expect(decodeState<null, "fixing", number, Lane>(beforePresses, { ...SPEC, switches: ["fixing"] as const }).memories.get(7)?.question).toEqual({ text: "keep both columns?", options: [{ label: "Keep both", consequence: "Two columns.", press: null, guidance: null }] })
  })

  test("a report's outcome marks its session as having had its say, a start clears the mark, and a retirement carries no session to mark", () => {
    const filed = asReported<null, Lane, string>({ kind: "question", session: session("s", true), question: { text: "?", options: [] }, draft: null })
    expect(filed).toMatchObject({ kind: "question", session: { id: "s", reported: true } })
    expect(asReported<null, Lane, string>({ kind: "failed", session: null, stamp: "h1" })).toEqual({ kind: "failed", session: null, stamp: "h1" })
    expect(asReported<null, Lane, string>({ kind: "retired", session: null })).toEqual({ kind: "retired", session: null })
  })

  test("a press is for its lane, and a press that undoes a lane's standing work forgets its stamp", () => {
    let memory: Memory<null, Lane> = emptyMemory()
    memory = remember(memory, { kind: "handled", session: session("s"), stamp: "h1", by: "review" }, "review")
    expect(presses.press(memory, "fix", null)).toMatchObject({ handled: { review: "h1" }, pressed: true, pressedFor: "fix" })
    expect(presses.press(memory, "review", "again", "review")).toMatchObject({ handled: {}, instruction: "again" })
  })

  test("the worker's word on landing stands under its lane and stamp — a landing at the next stamp replaces it, another lane's report that says nothing leaves it, the same lane's newer word at that stamp supersedes it, a handing back and a retirement forget it", () => {
    let memory: Memory<null, Lane> = emptyMemory()
    memory = remember(memory, { kind: "handled", session: session("s"), stamp: "h1", by: "fix", landing: { land: false, why: "touches the deadline migration", heldFor: ["bigger-than-ask"] } }, "fix")
    expect(memory.landing).toEqual({ by: "fix", stamp: "h1", land: false, why: "touches the deadline migration", heldFor: ["bigger-than-ask"] })
    memory = remember(memory, { kind: "started", session: session("s", true), stamp: "h1" }, "fix")
    expect(memory.landing).toMatchObject({ land: false })
    memory = remember(memory, { kind: "handled", session: session("s"), stamp: "h2", by: "fix", acted: true, landing: { land: true, why: "one-line version bump, tests green", heldFor: [] } }, "fix")
    expect(memory.landing).toEqual({ by: "fix", stamp: "h2", land: true, why: "one-line version bump, tests green", heldFor: [] })
    memory = remember(memory, { kind: "handled", session: session("s"), stamp: "h2", by: "review" }, "review")
    expect(memory.landing).toMatchObject({ by: "fix", stamp: "h2" })
    expect(remember(memory, { kind: "handled", session: session("s"), stamp: "h2", by: "fix" }, "fix").landing).toBeNull()
    expect(remember(memory, { kind: "handled", session: session("s"), stamp: "h3", by: "fix" }, "fix").landing).toMatchObject({ by: "fix", stamp: "h2" })
    expect(remember(memory, { kind: "cleared", session: session("s"), clears: "fix", instruction: "which database?" }, "review").landing).toBeNull()
    expect(remember(memory, { kind: "retired", session: null }, "cleanup").landing).toBeNull()
  })

  test("a held draft carries the worker's reason beside it", () => {
    const memory = remember(emptyMemory<string, Lane>(), { kind: "drafted", session: session("s"), stamp: "h1", draft: "the review", landing: { land: false, why: "it requests changes from a reviewer I have not seen land before", heldFor: ["first-time"] } }, "review")
    expect(memory).toMatchObject({ draft: "the review", landing: { by: "review", stamp: "h1", land: false } })
  })

  test("a handling that says keepDraft leaves the draft standing — another lane's push is no answer to the held review, and its word stands too; one without takes both with it", () => {
    let memory = remember(emptyMemory<string, Lane>(), { kind: "drafted", session: session("s"), stamp: "h1", draft: "the review", landing: { land: false, why: "why", heldFor: ["first-time"] } }, "review")
    memory = remember(memory, { kind: "handled", session: session("a"), stamp: "h2", by: "fix", acted: true, landing: { land: true, why: "pushed", heldFor: [] }, keepDraft: true }, "fix")
    expect(memory).toMatchObject({ draft: "the review", handled: { fix: "h2" }, landing: { by: "review", land: false } })
    memory = remember(memory, { kind: "handled", session: session("s"), stamp: "h2", by: "review" }, "review")
    expect(memory).toMatchObject({ draft: null })
  })

  test("held work a person let go asks nothing until its lane's worker speaks again: a wake and another lane's word leave the release, the lane's next report or failure ends it, and a new hold asks afresh", () => {
    const held = remember(emptyMemory<null, Lane>(), { kind: "handled", session: session("s"), stamp: "h1", by: "fix", landing: { land: false, why: "touches the migration", heldFor: [] } }, "fix")
    expect(isHeldAt(held, "h1", "fix")).toBe(true)
    let memory = presses.release(held, "fix", "h1")
    expect([isHeldAt(memory, "h1", "fix"), isReleasedAt(memory, "h1", "fix")]).toEqual([false, true])
    memory = remember(memory, { kind: "started", session: session("s", true), stamp: "h1" }, "fix")
    memory = remember(memory, { kind: "handled", session: session("r"), stamp: "h1", by: "review" }, "review")
    expect(isReleasedAt(memory, "h1", "fix")).toBe(true)
    const heldAgain = remember(memory, { kind: "handled", session: session("s"), stamp: "h1", by: "fix", landing: { land: false, why: "the hook refused", heldFor: [] } }, "fix")
    expect([isHeldAt(heldAgain, "h1", "fix"), heldAgain.released]).toEqual([true, null])
    const quit = remember(memory, { kind: "failed", session: session("s"), stamp: "h1" }, "fix")
    expect([isHeldAt(quit, "h1", "fix"), quit.released]).toEqual([true, null])
  })

  test("Stop forgets only the running sessions of the lanes named; a resting one is kept", () => {
    let memory: Memory<null, Lane> = emptyMemory()
    memory = remember(memory, { kind: "started", session: session("ours", true), stamp: "h1" }, "fix")
    memory = remember(memory, { kind: "started", session: session("theirs", true), stamp: "h1" }, "review")
    memory = remember(memory, { kind: "started", session: session("resting", false), stamp: "h1" }, "cleanup")
    expect(presses.stopped(memory, ["fix", "cleanup"]).sessions).toEqual({ review: session("theirs", true), cleanup: session("resting", false) })
  })

  test("a lane that acted remembers the stamp it acted at, under its own name", () => {
    const memory = remember(emptyMemory<null, Lane>(), { kind: "acted", stamp: "h1" }, "cleanup")
    expect(memory.acted).toEqual({ cleanup: "h1" })
    expect(remember(memory, { kind: "acted" }, "fix").acted).toEqual({ cleanup: "h1" })
  })

  test("a report the station could not read stands through the quit and the wake that follow it — the worker writes its word in chat and quits — and a report read takes it off; a stop and a retirement take it off too", () => {
    let memory: Memory<null, Lane> = refused(emptyMemory(), "needs `land`")
    memory = remember(memory, { kind: "failed", session: session("s"), stamp: "h1" }, "fix")
    memory = remember(memory, { kind: "started", session: session("s", true), stamp: "h1" }, "fix")
    expect(memory).toMatchObject({ refusal: { why: "needs `land`" }, failedAt: "h1", failedCount: 1 })
    expect(refusalOf(memory)).toEqual({ why: "needs `land`" })
    expect(heard(memory)).toMatchObject({ refusal: null })
    expect(refusalOf(heard(memory))).toBe(NO_REFUSAL)
    expect(presses.stopped(memory, ["fix"])).toMatchObject({ refusal: null })
    expect(remember(memory, { kind: "retired", session: null }, "fix")).toMatchObject({ refusal: null })
  })
})
