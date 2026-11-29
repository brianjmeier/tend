import { describe, expect, test } from "bun:test"

import { TendyId, type Json } from "../../../../packages/protocol/src/index"
import { fakeWorld, FAKE_START } from "../../../../packages/world/src/fake"
import { nowAt } from "../../../../packages/world/src/index"
import { openWriter, type Writer } from "../state/index"
import { CALL_NAME_MAX_BYTES, CALLS_KEPT_MAX_BYTES, CALLS_PER_TENDY, CALLS_WRITTEN_EVERY_MS, OUTCOME_WORDS_MAX_BYTES, RECENT_CALLS, openRecentCalls } from "./calls"

const encoder = new TextEncoder()

const counted = (writer: Writer): { readonly writer: Writer; writes(): number } => {
  let writes = 0
  return {
    writer: {
      ...writer,
      commit: (change) => {
        if (change(writer.doc()).has(RECENT_CALLS)) writes += 1
        return writer.commit(change)
      },
    },
    writes: () => writes,
  }
}

const everyone = (): boolean => true

const flushed = async (writer: Writer): Promise<void> => {
  await writer.commit(() => new Map())
}

describe("recent call tail bounds and persistence", () => {
  test("keeps at most CALLS_PER_TENDY calls in order per Tendy, writes them once its end comes, and a reopened writer reads them back", async () => {
    const world = fakeWorld(FAKE_START).world
    const first = await openWriter(world, "/state", "calls test")
    if (first.kind !== "opened") throw new Error(first.kind)
    const tendy = TendyId.spelled("t-worker")
    const calls = openRecentCalls(first.writer, world.clock, everyone, () => {})
    for (let i = 1; i <= CALLS_PER_TENDY + 5; i += 1) {
      calls.record(tendy, { call: `echo.call${i}`, at: nowAt(world.clock), outcome: { kind: "done" } })
    }
    const read = calls.of(tendy)
    expect(read).toHaveLength(CALLS_PER_TENDY)
    expect(read[0]?.call).toBe("echo.call6")
    expect(read.at(-1)?.call).toBe(`echo.call${CALLS_PER_TENDY + 5}`)
    await calls.end()
    await first.writer.close()

    const reopened = await openWriter(world, "/state", "calls test again")
    if (reopened.kind !== "opened") throw new Error(reopened.kind)
    const after = openRecentCalls(reopened.writer, world.clock, everyone, () => {})
    expect(after.of(tendy)).toEqual(read)
    await reopened.writer.close()
  })

  test("twenty calls inside the interval are written once, when the interval has passed, and nothing before", async () => {
    const faked = fakeWorld(FAKE_START)
    const opened = await openWriter(faked.world, "/state", "calls interval test")
    if (opened.kind !== "opened") throw new Error(opened.kind)
    const { writer, writes } = counted(opened.writer)
    const calls = openRecentCalls(writer, faked.clock, everyone, () => {})
    const tendy = TendyId.spelled("t-worker")
    for (let i = 1; i <= 20; i += 1) calls.record(tendy, { call: `echo.call${i}`, at: nowAt(faked.clock), outcome: { kind: "done" } })
    await flushed(opened.writer)
    const before = [writes(), opened.writer.doc().part(RECENT_CALLS)]
    faked.clock.advance(CALLS_WRITTEN_EVERY_MS)
    await flushed(opened.writer)
    expect([...before, writes(), (opened.writer.doc().part(RECENT_CALLS) as readonly { readonly calls: readonly unknown[] }[])[0]?.calls.length]).toEqual([0, null, 1, 20])
    await opened.writer.close()
  })

  test("the end writes what the interval has not yet written, and leaves no timer waiting", async () => {
    const faked = fakeWorld(FAKE_START)
    const opened = await openWriter(faked.world, "/state", "calls end test")
    if (opened.kind !== "opened") throw new Error(opened.kind)
    const { writer, writes } = counted(opened.writer)
    const calls = openRecentCalls(writer, faked.clock, everyone, () => {})
    const tendy = TendyId.spelled("t-worker")
    calls.record(tendy, { call: "echo.say", at: nowAt(faked.clock), outcome: { kind: "done" } })
    await calls.end()
    expect([writes(), opened.writer.doc().part(RECENT_CALLS), faked.clock.pending()]).toEqual([1, [{ tendy, calls: calls.of(tendy) }] as unknown as Json, []])
    await opened.writer.close()
  })

  test("a Tendy no longer on the roster is left out when the tails are written", async () => {
    const faked = fakeWorld(FAKE_START)
    const opened = await openWriter(faked.world, "/state", "calls roster test")
    if (opened.kind !== "opened") throw new Error(opened.kind)
    const staying = TendyId.spelled("t-staying")
    const leaving = TendyId.spelled("t-leaving")
    const listed = new Set([staying, leaving])
    const calls = openRecentCalls(opened.writer, faked.clock, (tendy) => listed.has(tendy), () => {})
    calls.record(staying, { call: "echo.say", at: nowAt(faked.clock), outcome: { kind: "done" } })
    calls.record(leaving, { call: "echo.say", at: nowAt(faked.clock), outcome: { kind: "done" } })
    listed.delete(leaving)
    await calls.end()
    expect([(opened.writer.doc().part(RECENT_CALLS) as readonly { readonly tendy: string }[]).map((one) => one.tendy), calls.of(leaving)]).toEqual([[staying], []])
    await opened.writer.close()
  })

  test("caps call names, outcome words, and total kept bytes without splitting multi-byte characters", async () => {
    const world = fakeWorld(FAKE_START).world
    const opened = await openWriter(world, "/state", "calls bytes test")
    if (opened.kind !== "opened") throw new Error(opened.kind)
    const calls = openRecentCalls(opened.writer, world.clock, everyone, () => {})
    const wide = "🌿".repeat(300)
    const tendy = TendyId.spelled("t-wide")
    calls.record(tendy, { call: wide, at: nowAt(world.clock), outcome: { kind: "refused", why: wide } })
    const recorded = calls.of(tendy)[0]!
    expect(encoder.encode(recorded.call).byteLength).toBeLessThanOrEqual(CALL_NAME_MAX_BYTES)
    expect(recorded.outcome.kind === "refused" ? encoder.encode(recorded.outcome.why).byteLength : 0).toBeLessThanOrEqual(OUTCOME_WORDS_MAX_BYTES)
    expect(recorded.call.endsWith("…")).toBe(true)

    for (let t = 0; t < 20; t += 1) {
      const id = TendyId.spelled(`t-many-${t}`)
      for (let c = 0; c < CALLS_PER_TENDY; c += 1) {
        calls.record(id, { call: "echo.say", at: nowAt(world.clock), outcome: { kind: "failed", why: "x".repeat(450) } })
      }
    }
    await calls.end()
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
    const calls = openRecentCalls(opened.writer, world.clock, everyone, (what) => reports.push(what))
    expect(calls.of(TendyId.spelled("t-any"))).toEqual([])
    expect(reports).toHaveLength(1)
    await opened.writer.close()
  })
})
