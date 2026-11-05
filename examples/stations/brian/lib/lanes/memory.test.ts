
import { describe, expect, test } from "bun:test"

import { begin, emptyLedger } from "../rules-engine"
import { asReported, decodeState, emptyMemory, encodeState, givenUpAt, hasGivenUp, hasLaneGivenUp, heard, isHeldAt, isStalled, waitingOf, isReleasedAt, isUnresolvedEffect, NO_REFUSAL, refusalOf, refused, remember, presses, unstarted, type Memory, type Session } from "./memory"

type Lane = "fix" | "review" | "cleanup"
const SPEC = { name: "prs.json", path: "/state/prs.json", version: 5, keyOf: Number, switches: ["fixing", "reviewing"] as const }

const session = (id: string, running = false): Session => ({ id, running, heldBy: null, checkout: `/clones/${id}`, startedAt: 1, lastActiveAt: 2 })

describe("today's file", () => {
  test("reads back as written — sessions and stamps per lane, the worker's word on landing, the rest", () => {
    let memory: Memory<null, Lane> = emptyMemory()
    memory = remember(memory, { kind: "started", relayed: null, session: session("fixer", true), stamp: "h1" }, "fix")
    memory = remember(memory, { kind: "handled", session: session("fixer"), stamp: "h1", by: "fix", landing: { land: false, why: "touches the deadline migration", heldFor: ["bigger-than-ask"] } }, "fix")
    memory = presses.mute(memory, "h1")
    const text = encodeState(5, new Map([[7, memory]]), { fixing: "on", reviewing: "off" }, emptyLedger())
    const { memories, switches } = decodeState<null, "fixing" | "reviewing", number, Lane>(text, SPEC)
    expect(memories.get(7)).toEqual(memory)
    expect(memories.get(7)!).toMatchObject({ sessions: { fix: session("fixer") }, handled: { fix: "h1" }, landing: { by: "fix", stamp: "h1", land: false, why: "touches the deadline migration" }, mutedAt: "h1" })
    expect(switches).toEqual({ fixing: "on", reviewing: "off" })
  })

  test("lane state that does not parse is refused naming its file and the byte where the JSON stops", () => {
    const text = encodeState(5, new Map(), { fixing: "on", reviewing: "off" }, emptyLedger())
    expect(() => decodeState(`${text}\0\0`, SPEC)).toThrow(`/state/prs.json is not JSON at byte ${Buffer.byteLength(text)}`)
  })

  test("a question keeps its text and options; one written before it carried options reads with none, and one without text is refused", () => {
    const asked = remember(emptyMemory<null, Lane>(), { kind: "question", session: session("s"), question: { text: "keep both?", options: [] }, draft: null }, "fix")
    const text = encodeState(5, new Map([[7, asked]]), { fixing: "on", reviewing: "off" }, emptyLedger())
    expect(decodeState(text, SPEC).memories.get(7)?.question).toEqual({ text: "keep both?", options: [] })
    const older = JSON.parse(text) as { memories: Record<string, Record<string, unknown>> }
    older.memories["7"]!.question = { text: "keep both?" }
    expect(decodeState(JSON.stringify(older), SPEC).memories.get(7)?.question).toEqual({ text: "keep both?", options: [] })
    older.memories["7"]!.question = { options: [] }
    expect(() => decodeState(JSON.stringify(older), SPEC)).toThrow("Invalid lane question")
  })

  test("a failure keeps whether the station or the worker failed; one written before it said so reads as the worker's, one written before usage limits were told apart says so, and any other is refused", () => {
    const failed = remember(emptyMemory<null, Lane>(), { kind: "failed", session: session("s"), stamp: "h1", why: "report refused", error: { category: "station", message: "report refused", retryable: false } }, "fix")
    const text = encodeState(5, new Map([[7, failed]]), { fixing: "on", reviewing: "off" }, emptyLedger())
    expect(decodeState(text, SPEC).memories.get(7)?.failures.fix).toEqual({ at: "h1", count: 1, why: "report refused", retryable: false, by: "station", limitsKnown: true })
    const older = JSON.parse(text) as { memories: Record<string, { failures: Record<string, Record<string, unknown>> }> }
    delete older.memories["7"]!.failures.fix!.by
    expect(decodeState(JSON.stringify(older), SPEC).memories.get(7)?.failures.fix?.by).toBe("worker")
    delete older.memories["7"]!.failures.fix!.limitsKnown
    expect(decodeState(JSON.stringify(older), SPEC).memories.get(7)?.failures.fix?.limitsKnown).toBe(false)
    older.memories["7"]!.failures.fix!.by = "someone"
    expect(() => decodeState(JSON.stringify(older), SPEC)).toThrow("Invalid lane failure")
  })

  test("an instruction keeps who said it; one written before it named a speaker, or an agent's without its callsign, reads as the station's words", () => {
    const said = encodeState(5, new Map([[7, presses.press(emptyMemory(), "fix", { text: "rebase first", by: "user" })]]), { fixing: "on", reviewing: "off" }, emptyLedger())
    expect(decodeState(said, SPEC).memories.get(7)?.instruction).toEqual({ text: "rebase first", by: "user" })
    const older = JSON.parse(said) as { memories: Record<string, Record<string, unknown>> }
    older.memories["7"]!.instruction = { text: "rebase first", by: "agent", callsign: "amber-otter" }
    expect(decodeState(JSON.stringify(older), SPEC).memories.get(7)?.instruction).toEqual({ text: "rebase first", by: "agent", callsign: "amber-otter", sessionId: null, brian: null })
    older.memories["7"]!.instruction = "rebase first"
    expect(decodeState(JSON.stringify(older), SPEC).memories.get(7)?.instruction).toEqual({ text: "rebase first", by: "station" })
    older.memories["7"]!.instruction = { text: "rebase first", by: "agent" }
    expect(decodeState(JSON.stringify(older), SPEC).memories.get(7)?.instruction).toEqual({ text: "rebase first", by: "station" })
    older.memories["7"]!.instruction = { text: "rebase first", by: "someone" }
    expect(() => decodeState(JSON.stringify(older), SPEC)).toThrow("Invalid lane instruction")
  })

  test("which sessions heard the person's words reads back as written, and a file from before it was kept has none", () => {
    const memory = remember(presses.press(emptyMemory<null, Lane>(), "fix", { text: "rebase first", by: "user" }), { kind: "started", relayed: { text: "rebase first", by: "user" }, session: session("fixer", true), stamp: "h1" }, "fix")
    const text = encodeState(5, new Map([[7, memory]]), { fixing: "on", reviewing: "off" }, emptyLedger())
    expect(decodeState(text, SPEC).memories.get(7)?.heardWords).toEqual({ text: "rebase first", sessions: ["fixer"] })
    const older = JSON.parse(text) as { memories: Record<string, Record<string, unknown>> }
    delete older.memories["7"]!.heardWords
    expect(decodeState(JSON.stringify(older), SPEC).memories.get(7)?.heardWords).toBeNull()
    older.memories["7"]!.heardWords = { text: "rebase first", sessions: [7] }
    expect(() => decodeState(JSON.stringify(older), SPEC)).toThrow("Invalid lane heard words")
  })

  test("missing or malformed execution bindings are refused", () => {
    const modern = JSON.parse(encodeState(5, new Map([[7, emptyMemory()]]), { fixing: "on", reviewing: "off" }, emptyLedger())) as { memories: Record<string, Record<string, unknown>> }
    delete modern.memories["7"]!.bindings
    expect(() => decodeState(JSON.stringify(modern), SPEC)).toThrow("Invalid lane execution bindings")
    modern.memories["7"]!.bindings = { fix: { assignmentId: "unknown", sessionId: "a", phase: "running" } }
    expect(() => decodeState(JSON.stringify(modern), SPEC)).toThrow("Unknown persisted lane assignment")
  })

  test("a worker-card refusal saved in actionError before card errors moved to the roster reads as no error; other errors stay", () => {
    const card = "Could not draw the worker card of sess-x: The station \"prs\" was reloaded; this handle belongs to a retired activation."
    const other = "The rebase was pushed, but the PR was not marked ready."
    const text = encodeState(5, new Map([[7, { ...emptyMemory(), actionError: card }], [8, { ...emptyMemory(), actionError: other }]]), { fixing: "on", reviewing: "off" }, emptyLedger())
    const { memories } = decodeState(text, SPEC)
    expect(memories.get(7)?.actionError).toBeNull()
    expect(memories.get(8)?.actionError).toBe(other)
  })

  test("a saved dead-worker error reads as no error once its lane holds nothing; with its worker running it stays", () => {
    const died = "#7's fix worker died; its work was let go."
    const begun = begin(emptyLedger(), { route: "7:fix", scope: "h1", ids: ["A"] })
    const letGo: Memory<null, Lane> = { ...emptyMemory(), actionError: died, sessions: { fix: session("fixer") }, bindings: { fix: { sessionId: "fixer", assignmentId: begun.assignment.id, phase: "completed" } } }
    const running: Memory<null, Lane> = { ...emptyMemory(), actionError: died, sessions: { fix: session("fixer", true) } }
    const reserved: Memory<null, Lane> = { ...emptyMemory(), actionError: died, reserved: { fix: begun.assignment.id } }
    const bound: Memory<null, Lane> = { ...emptyMemory(), actionError: died, bindings: { fix: { sessionId: "fixer", assignmentId: begun.assignment.id, phase: "running" } } }
    const text = encodeState(5, new Map([[7, letGo], [8, running], [9, reserved], [10, bound]]), { fixing: "on", reviewing: "off" }, begun.state)
    const { memories } = decodeState<null, "fixing" | "reviewing", number, Lane>(text, SPEC)
    expect([7, 8, 9, 10].map((key) => memories.get(key)?.actionError)).toEqual([null, died, died, died])
  })

  test("a manual effect without its exact payload or a report claim without its status is refused", () => {
    const begun = begin(emptyLedger(), { route: "one:fix", scope: "h1", ids: ["A"] })
    const file = JSON.parse(encodeState(5, new Map([[1, emptyMemory()]]), { fixing: "on", reviewing: "off" }, begun.state)) as { memories: Record<string, Record<string, unknown>> }
    file.memories["1"]!.uncertainEffects = { "manual:old": { kind: "manual", lane: "fix", assignmentId: begun.assignment.id, created: true, status: "uncertain" } }
    expect(() => decodeState(JSON.stringify(file), SPEC)).toThrow("Invalid uncertain effect history")
    file.memories["1"]!.uncertainEffects = { "report-1": { kind: "report", lane: "fix", sessionId: "worker", assignmentId: begun.assignment.id } }
    expect(() => decodeState(JSON.stringify(file), SPEC)).toThrow("Invalid uncertain effect history")
  })

  test("an ACK-only report completion roundtrips without becoming unresolved", () => {
    const begun = begin(emptyLedger(), { route: "one:fix", scope: "h1", ids: ["A"] })
    const memory: Memory<null, Lane> = {
      ...emptyMemory(),
      sessions: { fix: session("worker") },
      bindings: { fix: { sessionId: "worker", assignmentId: begun.assignment.id, phase: "running" } },
      uncertainEffects: {
        report: { kind: "report", lane: "fix", sessionId: "worker", assignmentId: begun.assignment.id, status: "acknowledging", claimedAt: 40 },
      },
    }
    const text = encodeState(5, new Map([[1, memory]]), { fixing: "on", reviewing: "off" }, begun.state)
    const restored = decodeState<null, "fixing" | "reviewing", number, Lane>(text, SPEC).memories.get(1)!
    expect(restored.uncertainEffects.report).toEqual(memory.uncertainEffects.report)
    expect(isUnresolvedEffect(restored.uncertainEffects.report!)).toBe(false)

    const ambiguous: Memory<null, Lane> = {
      ...memory,
      uncertainEffects: {
        report: { kind: "report", lane: "fix", sessionId: "worker", assignmentId: begun.assignment.id, status: "committed", claimedAt: null },
      },
    }
    const committedText = encodeState(5, new Map([[1, ambiguous]]), { fixing: "on", reviewing: "off" }, begun.state)
    const committed = decodeState<null, "fixing" | "reviewing", number, Lane>(committedText, SPEC).memories.get(1)?.uncertainEffects.report
    expect(committed).toMatchObject({ status: "committed" })
    expect(isUnresolvedEffect(committed!)).toBe(true)
  })

  test("a file missing its effect claim ledger is refused", () => {
    const modern = JSON.parse(encodeState(5, new Map([[1, emptyMemory()]]), { fixing: "on", reviewing: "off" }, emptyLedger())) as { memories: Record<string, Record<string, unknown>> }
    delete modern.memories["1"]!.uncertainEffects
    expect(() => decodeState(JSON.stringify(modern), SPEC)).toThrow("Invalid uncertain effect history")
  })

  test("a file an older Tend wrote without its rules ledger is refused with the way back, whatever its version", () => {
    const sentence = "prs.json was written by an older Tend and carries no rules ledger. Stop its workers in that build, then rename prs.json away and start this one again."
    expect(() => decodeState(JSON.stringify({ version: 5, switches: {}, memories: {} }), SPEC)).toThrow(sentence)
    expect(() => decodeState(JSON.stringify({ version: 3, switches: {}, memories: { "1": { session: session("a"), handledAt: "h1" } } }), SPEC)).toThrow(sentence)
  })

  test("a newer file is refused rather than misread", () => {
    expect(() => decodeState(JSON.stringify({ version: 6, switches: {}, memories: {} }), SPEC)).toThrow("prs.json is version 6; this build reads 5")
  })
})

describe("how a memory moves", () => {
  test("each lane counts its own failures at a stamp, and gives up on its own", () => {
    let memory: Memory<null, Lane> = emptyMemory()
    for (let failures = 1; failures <= 4; failures += 1) memory = remember(memory, { kind: "failed", session: session("f"), stamp: "h1" }, "fix")
    memory = remember(memory, { kind: "failed", session: session("r"), stamp: "h1" }, "review")
    expect(hasLaneGivenUp(memory, "h1", "fix")).toBe(true)
    expect(hasLaneGivenUp(memory, "h1", "review")).toBe(false)
    expect(givenUpAt(memory, "h1").map(([lane, failure]) => [lane, failure.count])).toEqual([["fix", 4]])
    expect(memory.failures.review).toMatchObject({ at: "h1", count: 1 })
  })

  test("a session handed over from another lane moves there: one session stands in one lane", () => {
    let memory: Memory<null, Lane> = emptyMemory()
    memory = remember(memory, { kind: "started", relayed: null, session: session("s", true), stamp: "h1" }, "fix")
    memory = remember(memory, { kind: "started", relayed: null, session: session("s", true), stamp: "h2", from: "fix" }, "review")
    expect(memory.sessions).toEqual({ review: session("s", true) })
  })

  test("a worker handing the subject back undoes the other lane's work, forgets its own session and leaves its reasons for the next worker", () => {
    let memory: Memory<null, Lane> = emptyMemory()
    memory = remember(memory, { kind: "handled", session: session("specifier"), stamp: "h1", by: "review" }, "review")
    memory = remember(memory, { kind: "started", relayed: null, session: session("builder", true), stamp: "h1" }, "fix")
    memory = remember(memory, { kind: "cleared", session: session("builder"), clears: "review", instruction: { text: "which database?", by: "station" } }, "fix")
    expect(memory).toMatchObject({ sessions: { review: session("specifier") }, handled: {}, instruction: { text: "which database?", by: "station" } })
  })

  test("a start the machine refused leaves the failure count alone: the row says why, the press is let go, the first start that goes through clears it, and refusals never give up where failures do", () => {
    let memory: Memory<null, Lane> = emptyMemory()
    memory = remember(memory, { kind: "failed", session: null, stamp: "h1" }, "fix")
    memory = unstarted({ ...memory, pending: "fix" }, "Could not start fix for #1: No space left on device. Try again.")
    expect(memory).toMatchObject({ pending: null, actionError: "Could not start fix for #1: No space left on device. Try again.", failures: { fix: { at: "h1", count: 1 } } })
    expect(hasGivenUp(unstarted(unstarted(memory, "again"), "and again"), "h1")).toBe(false)
    const woken = remember(memory, { kind: "started", relayed: null, session: session("s", true), stamp: "h1" }, "fix")
    expect(woken).toMatchObject({ actionError: null, failures: { fix: { at: "h1", count: 1 } } })
    expect(hasGivenUp(remember(woken, { kind: "failed", session: null, stamp: "h1" }, "fix"), "h1")).toBe(false)
  })

  test("three failures at a stamp wake the worker again, the fourth gives up — and an error waking cannot fix gives up at once", () => {
    let memory: Memory<null, Lane> = emptyMemory()
    const crashed = { kind: "exited", code: 1 } as const
    for (let failures = 1; failures <= 3; failures += 1) {
      memory = remember(memory, { kind: "failed", session: { ...session("s"), turnEnd: crashed }, stamp: "h1" }, "fix")
      expect(memory).toMatchObject({ failures: { fix: { at: "h1", count: failures, why: "its program exited with code 1" } } })
      expect(hasGivenUp(memory, "h1")).toBe(false)
    }
    memory = remember(memory, { kind: "failed", session: { ...session("s"), turnEnd: crashed }, stamp: "h1" }, "fix")
    expect(hasGivenUp(memory, "h1")).toBe(true)
    expect(hasGivenUp(memory, "h2")).toBe(false)

    let walled: Memory<null, Lane> = emptyMemory()
    walled = remember(walled, { kind: "failed", session: session("s"), stamp: "h1", error: { category: "budget", message: "429: Budget has been exceeded!", retryable: false, httpStatus: 429 } }, "review")
    expect(walled).toMatchObject({ failures: { review: { at: "h1", count: 1, why: "429: Budget has been exceeded!", retryable: false } } })
    expect(hasGivenUp(walled, "h1")).toBe(true)

    let recovered: Memory<null, Lane> = emptyMemory()
    recovered = remember(recovered, { kind: "failed", session: session("s"), stamp: "h1" }, "fix")
    expect(recovered).toMatchObject({ failures: { fix: { count: 1, retryable: true } } })
  })

  test("a worker briefed twice at a stamp that quit without reporting both times gives up: a third brief would land where the second did", () => {
    let memory: Memory<null, Lane> = emptyMemory()
    memory = remember(memory, { kind: "failed", session: session("s"), stamp: "h1" }, "fix")
    expect(memory).toMatchObject({ failures: { fix: { at: "h1", count: 1, why: "quit without reporting" } } })
    expect(hasGivenUp(memory, "h1")).toBe(false)
    memory = remember(memory, { kind: "failed", session: session("s"), stamp: "h1" }, "fix")
    expect(hasGivenUp(memory, "h1")).toBe(true)
    expect(hasGivenUp(memory, "h2")).toBe(false)
  })

  test("a quit keeps the worker's open question the way it keeps the draft and the person's words: the failure is noted, the question still waits", () => {
    let memory: Memory<null, Lane> = emptyMemory()
    memory = remember(memory, { kind: "question", session: session("s"), question: { text: "keep both columns?", options: [] }, draft: null }, "fix")
    memory = remember(memory, { kind: "failed", session: session("s"), stamp: "h1" }, "fix")
    expect(memory).toMatchObject({ question: { text: "keep both columns?" }, failures: { fix: { at: "h1" } }, sessions: { fix: { id: "s", running: false } } })
  })

  test("a question's choices stand with it through a quit and go with it when it is answered", () => {
    const options = [{ label: "Keep both", consequence: "Two columns until the backfill.", press: null, guidance: null }]
    let memory: Memory<null, Lane> = remember(emptyMemory(), { kind: "question", session: session("s"), question: { text: "keep both columns?", options }, draft: null }, "fix")
    memory = remember(memory, { kind: "failed", session: session("s"), stamp: "h1" }, "fix")
    expect(memory).toMatchObject({ question: { text: "keep both columns?", options }, draft: null })
    expect(presses.answer(memory, { text: "Keep both", by: "user" })).toMatchObject({ question: null, instruction: { text: "Keep both", by: "user" } })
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
    expect(presses.press(memory, "review", { text: "again", by: "user" }, "review")).toMatchObject({ handled: {}, instruction: { text: "again", by: "user" } })
  })

  test("the worker's word on landing stands under its lane and stamp — a landing at the next stamp replaces it, another lane's report that says nothing leaves it, the same lane's newer word at that stamp supersedes it, a handing back and a retirement forget it", () => {
    let memory: Memory<null, Lane> = emptyMemory()
    memory = remember(memory, { kind: "handled", session: session("s"), stamp: "h1", by: "fix", landing: { land: false, why: "touches the deadline migration", heldFor: ["bigger-than-ask"] } }, "fix")
    expect(memory.landing).toEqual({ by: "fix", stamp: "h1", land: false, why: "touches the deadline migration", heldFor: ["bigger-than-ask"] })
    memory = remember(memory, { kind: "started", relayed: null, session: session("s", true), stamp: "h1" }, "fix")
    expect(memory.landing).toMatchObject({ land: false })
    memory = remember(memory, { kind: "handled", session: session("s"), stamp: "h2", by: "fix", acted: true, landing: { land: true, why: "one-line version bump, tests green", heldFor: [] } }, "fix")
    expect(memory.landing).toEqual({ by: "fix", stamp: "h2", land: true, why: "one-line version bump, tests green", heldFor: [] })
    memory = remember(memory, { kind: "handled", session: session("s"), stamp: "h2", by: "review" }, "review")
    expect(memory.landing).toMatchObject({ by: "fix", stamp: "h2" })
    expect(remember(memory, { kind: "handled", session: session("s"), stamp: "h2", by: "fix" }, "fix").landing).toBeNull()
    expect(remember(memory, { kind: "handled", session: session("s"), stamp: "h3", by: "fix" }, "fix").landing).toMatchObject({ by: "fix", stamp: "h2" })
    expect(remember(memory, { kind: "cleared", session: session("s"), clears: "fix", instruction: { text: "which database?", by: "station" } }, "review").landing).toBeNull()
    expect(remember(memory, { kind: "retired", session: null }, "cleanup").landing).toBeNull()
  })

  test("a held draft carries the worker's reason beside it", () => {
    const memory = remember(emptyMemory<string, Lane>(), { kind: "drafted", session: session("s"), stamp: "h1", draft: "the review", kept: null, landing: { land: false, why: "it requests changes from a reviewer I have not seen land before", heldFor: ["first-time"] } }, "review")
    expect(memory).toMatchObject({ draft: "the review", kept: null, landing: { by: "review", stamp: "h1", land: false } })
  })

  test("a handling that says keepDraft leaves the draft standing — another lane's push is no answer to the held review, and its word stands too; one without takes both with it", () => {
    let memory = remember(emptyMemory<string, Lane>(), { kind: "drafted", session: session("s"), stamp: "h1", draft: "the review", kept: null, landing: { land: false, why: "why", heldFor: ["first-time"] } }, "review")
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
    memory = remember(memory, { kind: "started", relayed: null, session: session("s", true), stamp: "h1" }, "fix")
    memory = remember(memory, { kind: "handled", session: session("r"), stamp: "h1", by: "review" }, "review")
    expect(isReleasedAt(memory, "h1", "fix")).toBe(true)
    const heldAgain = remember(memory, { kind: "handled", session: session("s"), stamp: "h1", by: "fix", landing: { land: false, why: "the hook refused", heldFor: [] } }, "fix")
    expect([isHeldAt(heldAgain, "h1", "fix"), heldAgain.released]).toEqual([true, null])
    const quit = remember(memory, { kind: "failed", session: session("s"), stamp: "h1" }, "fix")
    expect([isHeldAt(quit, "h1", "fix"), quit.released]).toEqual([true, null])
  })

  test("Stop forgets only the running sessions of the lanes named; a resting one is kept", () => {
    let memory: Memory<null, Lane> = emptyMemory()
    memory = remember(memory, { kind: "started", relayed: null, session: session("ours", true), stamp: "h1" }, "fix")
    memory = remember(memory, { kind: "started", relayed: null, session: session("theirs", true), stamp: "h1" }, "review")
    memory = remember(memory, { kind: "started", relayed: null, session: session("resting", false), stamp: "h1" }, "cleanup")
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
    memory = remember(memory, { kind: "started", relayed: null, session: session("s", true), stamp: "h1" }, "fix")
    expect(memory).toMatchObject({ refusal: { why: "needs `land`" }, failures: { fix: { at: "h1", count: 1 } } })
    expect(refusalOf(memory)).toEqual({ why: "needs `land`" })
    expect(heard(memory)).toMatchObject({ refusal: null })
    expect(refusalOf(heard(memory))).toBe(NO_REFUSAL)
    expect(presses.stopped(memory, ["fix"])).toMatchObject({ refusal: null })
    expect(remember(memory, { kind: "retired", session: null }, "fix")).toMatchObject({ refusal: null })
  })
})

describe("writing a large state", () => {
  const ledgerWith = (count: number) => {
    let engine = emptyLedger()
    for (let index = 0; index < count; index++) engine = begin(engine, { route: `pr:${index}:fix`, scope: `h${index}`, ids: [`thread:${index}`] }).state
    return engine
  }
  const memoriesOf = (keys: readonly (number | string)[]) => new Map(keys.map((key, index) => [key, presses.press(emptyMemory<null, Lane>(), "fix", { text: `rebase ${index}`, by: "user" })] as const))

  test("writes the same text the whole state would stringify to, for any mix of keys and empty parts", () => {
    const switches = { fixing: "on", reviewing: "off" } as const
    for (const [memories, engine] of [[memoriesOf([12, "b", 3, "a"]), ledgerWith(3)], [new Map(), emptyLedger()], [memoriesOf([7]), { ...emptyLedger(), generations: { "pr:7:fix": 2 } }]] as const) {
      const whole = JSON.stringify({ version: 5, switches, memories: Object.fromEntries(memories), engine }, null, 2)
      expect(encodeState(5, memories, switches, engine)).toBe(whole)
    }
  })

  test("a second write after one memory changed reuses the unchanged parts and stays exact", () => {
    const switches = { fixing: "on", reviewing: "off" } as const
    const memories = memoriesOf(Array.from({ length: 300 }, (_, index) => index))
    const engine = ledgerWith(3000)
    encodeState(5, memories, switches, engine)
    const changed = new Map(memories).set(150, presses.press(emptyMemory<null, Lane>(), "fix", { text: "changed", by: "user" }))
    const { state: grown } = begin(engine, { route: "pr:9999:fix", scope: "h", ids: ["thread:new"] })
    const whole = JSON.stringify({ version: 5, switches, memories: Object.fromEntries(changed), engine: grown }, null, 2)
    expect(encodeState(5, changed, switches, grown)).toBe(whole)
    expect(decodeState(encodeState(5, changed, switches, grown), SPEC).memories.get(150)?.instruction?.text).toBe("changed")
  })
})

describe("a session waiting for its agent", () => {
  const MINUTE = 60_000
  const NOW = 10 * 60 * MINUTE
  const waiting = (until: number, alive: boolean, lastActiveAt = NOW - 30 * MINUTE): Session =>
    ({ ...session("held", true), startedAt: NOW - 60 * MINUTE, lastActiveAt, ...waitingOf(alive, { until: new Date(until).toISOString() }) })

  test("stalls once the hold's end has passed and it has been silent twenty minutes", () => {
    expect(isStalled(waiting(NOW - 60 * MINUTE, true), NOW)).toBe(true)
  })

  test("is spared while the hold's end is still ahead and it is alive", () => {
    expect(isStalled(waiting(NOW + 60 * MINUTE, true), NOW)).toBe(false)
    expect(isStalled({ ...session("held", true), startedAt: 0, lastActiveAt: 0, ...waitingOf(true, { until: null }) }, NOW)).toBe(false)
  })

  test("a session no longer alive is reaped past the ceiling even while it reads as waiting", () => {
    expect(isStalled({ ...waiting(NOW + 60 * MINUTE, false, NOW - MINUTE), startedAt: NOW - 3 * 60 * MINUTE }, NOW)).toBe(true)
  })
})
