import { describe, expect, test } from "bun:test"

import { TendyId, type Json } from "../../../../packages/protocol/src/index"
import { fakeWorld, FAKE_START } from "../../../../packages/world/src/fake"
import { nowAt } from "../../../../packages/world/src/index"
import { openWriter } from "../state/index"
import { CALL_NAME_MAX_BYTES, CALLS_KEPT_MAX_BYTES, CALLS_PER_TENDY, OUTCOME_WORDS_MAX_BYTES, RECENT_CALLS, openRecentCalls } from "./calls"

const encoder = new TextEncoder()

describe("recent call tail bounds and persistence", () => {
  test("keeps at most CALLS_PER_TENDY calls in order per Tendy and persists across writer reopen", async () => {
    const world = fakeWorld(FAKE_START).world
    const first = await openWriter(world, "/state", "calls test")
    if (first.kind !== "opened") throw new Error(first.kind)
    const tendy = TendyId.spelled("t-worker")
    const calls = openRecentCalls(first.writer, () => {})
    for (let i = 1; i <= CALLS_PER_TENDY + 5; i += 1) {
      await calls.record(tendy, { call: `echo.call${i}`, at: nowAt(world.clock), outcome: { kind: "done" } })
    }
    const read = calls.of(tendy)
    expect(read).toHaveLength(CALLS_PER_TENDY)
    expect(read[0]?.call).toBe("echo.call6")
    expect(read.at(-1)?.call).toBe(`echo.call${CALLS_PER_TENDY + 5}`)
    await first.writer.close()

    const reopened = await openWriter(world, "/state", "calls test again")
    if (reopened.kind !== "opened") throw new Error(reopened.kind)
    const after = openRecentCalls(reopened.writer, () => {})
    expect(after.of(tendy)).toEqual(read)
    await reopened.writer.close()
  })

  test("caps call names, outcome words, and total kept bytes without splitting multi-byte characters", async () => {
    const world = fakeWorld(FAKE_START).world
    const opened = await openWriter(world, "/state", "calls bytes test")
    if (opened.kind !== "opened") throw new Error(opened.kind)
    const calls = openRecentCalls(opened.writer, () => {})
    const wide = "🌿".repeat(300)
    const tendy = TendyId.spelled("t-wide")
    await calls.record(tendy, { call: wide, at: nowAt(world.clock), outcome: { kind: "refused", why: wide } })
    const recorded = calls.of(tendy)[0]!
    expect(encoder.encode(recorded.call).byteLength).toBeLessThanOrEqual(CALL_NAME_MAX_BYTES)
    expect(recorded.outcome.kind === "refused" ? encoder.encode(recorded.outcome.why).byteLength : 0).toBeLessThanOrEqual(OUTCOME_WORDS_MAX_BYTES)
    expect(recorded.call.endsWith("…")).toBe(true)

    for (let t = 0; t < 20; t += 1) {
      const id = TendyId.spelled(`t-many-${t}`)
      for (let c = 0; c < CALLS_PER_TENDY; c += 1) {
        await calls.record(id, { call: "echo.say", at: nowAt(world.clock), outcome: { kind: "failed", why: "x".repeat(450) } })
      }
    }
    const stored = opened.writer.doc().part(RECENT_CALLS) as Json
    expect(encoder.encode(JSON.stringify(stored)).byteLength).toBeLessThanOrEqual(CALLS_KEPT_MAX_BYTES)
    await opened.writer.close()
  })

  test("reports and starts empty if stored part fails to decode", async () => {
    const world = fakeWorld(FAKE_START).world
    const opened = await openWriter(world, "/state", "calls corrupt test")
    if (opened.kind !== "opened") throw new Error(opened.kind)
    await opened.writer.commit(() => new Map([[RECENT_CALLS, "corrupt" as Json]]))
    const reports: string[] = []
    const calls = openRecentCalls(opened.writer, (what) => reports.push(what))
    expect(calls.of(TendyId.spelled("t-any"))).toEqual([])
    expect(reports).toHaveLength(1)
    await opened.writer.close()
  })
})
