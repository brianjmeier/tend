import { describe, expect, test } from "bun:test"

import type { DayWorkerFeed, DayWorkerLifecycleFact } from "./lib/day-worker-feed"
import { proposalIdOf, tidyAskOf, tidyHeardOf } from "./tidy"

const fact = (sessionId: string, over: Partial<DayWorkerLifecycleFact> = {}): DayWorkerLifecycleFact => ({
  slot: `slot-${sessionId}`, sessionId, title: `Worker ${sessionId}`, work: "working", ownNeeds: false, word: "", hand: "", at: null, lifecycle: "running", children: [], ...over,
})
const FEED: DayWorkerFeed = { status: "fresh", at: 1, workers: [fact("w-1", { children: [fact("w-2")] })] }

describe("a tidy Day asks of Workers", () => {
  test("names each worker by session or slot, children too, and says what it proposes in the Log's words", () => {
    const ask = tidyAskOf(FEED, [{ kind: "stop", workerId: "w-2", reason: " Done   since noon. " }, { kind: "deleteClone", workerId: "slot-w-1", reason: "Archived." }])
    expect(ask.input.proposals).toEqual([
      { id: "stop:w-2", kind: "stop", workerId: "w-2", reason: "Done since noon." },
      { id: "deleteClone:slot-w-1", kind: "deleteClone", workerId: "slot-w-1", reason: "Archived." },
    ])
    expect(ask.words).toBe("Day proposed a tidy · stop Worker w-2 · delete the clone of Worker w-1")
  })

  test("the same proposals make the same request; other words make another", () => {
    const one = tidyAskOf(FEED, [{ kind: "archive", workerId: "w-1", reason: "Returned." }])
    expect(tidyAskOf(FEED, [{ kind: "archive", workerId: "w-1", reason: "Returned." }]).requestId).toBe(one.requestId)
    expect(tidyAskOf(FEED, [{ kind: "archive", workerId: "w-1", reason: "Returned yesterday." }]).requestId).not.toBe(one.requestId)
    expect(one.requestId).toMatch(/^tidy-[0-9a-z]+$/)
  })

  test("a worker id too long to carry whole is carried by its stable id, within the request's bound", () => {
    const long = "w".repeat(150)
    const id = proposalIdOf("archive", long)
    expect(id.length).toBeLessThanOrEqual(128)
    expect(id).toBe(proposalIdOf("archive", long))
    expect(id.startsWith("archive:")).toBe(true)
  })

  test("refuses with no feed, an unknown worker, a kind Workers does not take, and the same proposal twice", () => {
    expect(() => tidyAskOf({ status: "missing", at: null, workers: [] }, [{ kind: "stop", workerId: "w-1", reason: "x" }])).toThrow("nothing to tidy")
    expect(() => tidyAskOf(FEED, [{ kind: "stop", workerId: "w-9", reason: "x" }])).toThrow("not a worker in Workers' feed")
    expect(() => tidyAskOf(FEED, [{ kind: "merge", workerId: "w-1", reason: "x" }])).toThrow("not a tidy Workers takes")
    expect(() => tidyAskOf(FEED, [{ kind: "stop", workerId: "w-1", reason: "x" }, { kind: "stop", workerId: "w-1", reason: "y" }])).toThrow("each once")
  })

  test("Workers' answer reads as the count standing on its page, or its refusal", () => {
    expect(tidyHeardOf({ state: "settled", result: { accepted: 2 }, at: "" })).toBe("Workers shows 2 of Day's tidy proposals for Brian to confirm")
    expect(tidyHeardOf({ state: "refused", refusal: "Only day proposes a tidy.", at: "" })).toBe("Workers refused Day's tidy · Only day proposes a tidy.")
    expect(tidyHeardOf({ state: "settled", result: { nope: 1 }, at: "" })).toContain("not an answer")
  })
})
