/**
 * What Tend remembers about a subject survives the file it is written to:
 * a file from before sessions and stamps were kept per lane reads as it
 * meant, and today's file reads back as written.
 */

import { describe, expect, test } from "bun:test"

import { decodeState, emptyMemory, encodeState, remember, presses, type Memory, type Session } from "./memory"

type Lane = "fix" | "review" | "cleanup"
const LANES: readonly Lane[] = ["fix", "review", "cleanup"]
const SPEC = { name: "prs.json", version: 3, keyOf: Number, switches: ["fixing", "reviewing"] as const, legacyLanes: LANES, legacyStamps: { nudgedAt: "cleanup" } as const }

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
    expect(switches).toEqual({ fixing: "ask", reviewing: "off" })
  })

  test("a stamp no lane claimed was every lane's; one a lane claimed stays that lane's", () => {
    const { memories } = decodeState<null, "fixing", number, Lane>(v2({
      "1": { session: null, handledAt: "h1", handledBy: null },
      "2": { session: null, handledAt: "h2", handledBy: "fix" },
      "3": { session: null, handledAt: null, handledBy: null, mutedAt: "*" },
    }), { ...SPEC, switches: ["fixing"] as const })
    expect(memories.get(1)!.handled).toEqual({ fix: "h1", review: "h1", cleanup: "h1" })
    expect(memories.get(2)!.handled).toEqual({ fix: "h2" })
    expect(memories.get(3)!).toMatchObject({ handled: {}, sessions: {}, mutedAt: "*", wants: null })
  })

  test("a stamp it kept under its own name is the lane's the spec names, and the old name is gone", () => {
    const { memories } = decodeState<null, "fixing", number, Lane>(v2({ "1": { nudgedAt: "h1", actedAt: 5, watch: "ask" } }), { ...SPEC, switches: ["fixing"] as const })
    expect(memories.get(1)!).toMatchObject({ acted: { cleanup: "h1" }, actedAt: 5, watch: "ask" })
    expect("nudgedAt" in memories.get(1)!).toBe(false)
  })
})

describe("today's file", () => {
  test("reads back as written — sessions and stamps per lane, the proposal, the rest", () => {
    let memory: Memory<null, Lane> = emptyMemory()
    memory = remember(memory, { kind: "started", session: session("fixer", true), stamp: "h1" }, "fix")
    memory = remember(memory, { kind: "handled", session: session("fixer"), stamp: "h1", by: "fix" }, "fix")
    memory = remember(memory, { kind: "wants", by: "review" }, "review")
    memory = presses.mute(memory, "h1")
    const text = encodeState(3, new Map([[7, memory]]), { fixing: "auto", reviewing: "ask" })
    const { memories, switches } = decodeState<null, "fixing" | "reviewing", number, Lane>(text, SPEC)
    expect(memories.get(7)).toEqual(memory)
    expect(memories.get(7)!).toMatchObject({ sessions: { fix: session("fixer") }, handled: { fix: "h1" }, wants: "review", mutedAt: "h1" })
    expect(switches).toEqual({ fixing: "auto", reviewing: "ask" })
  })

  test("a newer file is refused rather than misread", () => {
    expect(() => decodeState(JSON.stringify({ version: 4, switches: {}, memories: {} }), SPEC)).toThrow("prs.json is version 4; this build reads 3")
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

  test("a press ends a waiting proposal, and a press that undoes a lane's standing work forgets its stamp", () => {
    let memory: Memory<null, Lane> = emptyMemory()
    memory = remember(memory, { kind: "handled", session: session("s"), stamp: "h1", by: "review" }, "review")
    memory = remember(memory, { kind: "wants", by: "fix" }, "fix")
    expect(presses.press(memory, "fix", null)).toMatchObject({ wants: null, handled: { review: "h1" }, pressed: true, pressedFor: "fix" })
    expect(presses.press(memory, "review", "again", "review")).toMatchObject({ wants: null, handled: {}, instruction: "again" })
  })

  test("Stop forgets only the running sessions of the lanes named; a resting one is kept", () => {
    let memory: Memory<null, Lane> = emptyMemory()
    memory = remember(memory, { kind: "started", session: session("ours", true), stamp: "h1" }, "fix")
    memory = remember(memory, { kind: "started", session: session("theirs", true), stamp: "h1" }, "review")
    memory = remember(memory, { kind: "started", session: session("resting", false), stamp: "h1" }, "cleanup")
    expect(presses.stopped(memory, ["fix", "cleanup"]).sessions).toEqual({ review: session("theirs", true), cleanup: session("resting", false) })
  })

  test("Watch and Mute are opposite words: each press ends the other", () => {
    const watched = presses.watch(presses.mute(emptyMemory<null, Lane>(), "*"), "auto")
    expect(watched).toMatchObject({ watch: "auto", mutedAt: null })
    expect(presses.mute(watched, "h1")).toMatchObject({ watch: null, mutedAt: "h1" })
  })

  test("a lane that acted remembers the stamp it acted at, under its own name", () => {
    const memory = remember(emptyMemory<null, Lane>(), { kind: "acted", stamp: "h1" }, "cleanup")
    expect(memory.acted).toEqual({ cleanup: "h1" })
    expect(remember(memory, { kind: "acted" }, "fix").acted).toEqual({ cleanup: "h1" })
  })
})
