import { describe, expect, test } from "bun:test"

import { createLivenessLedger, createPeriodicSweep } from "./liveness"
import type { Timers } from "./timers"

type Scheduled = { callback: () => void; delayMs: number; cleared: boolean; fired: boolean }
const fakeTimers = () => {
  const scheduled: Scheduled[] = []
  const timers: Timers = {
    setTimeout: (callback, delayMs) => {
      const entry: Scheduled = { callback: () => { entry.fired = true; callback() }, delayMs, cleared: false, fired: false }
      scheduled.push(entry)
      return entry
    },
    clearTimeout: (handle) => { if (handle) (handle as Scheduled).cleared = true },
  }
  const live = () => scheduled.filter((entry) => !entry.cleared && !entry.fired)
  return { scheduled, timers, live }
}

describe("createLivenessLedger", () => {
  test("an entry expires once its TTL has passed, exactly at the bound", () => {
    let clock = 1_000
    const ledger = createLivenessLedger<string, string>({ ttlMs: 100, now: () => clock })
    ledger.heard("a", "A")
    clock = 1_050
    ledger.heard("b", "B")
    expect(ledger.expire(1_099)).toEqual([])
    expect(ledger.expire(1_100)).toEqual([["a", "A"]])
    expect(ledger.has("a")).toBe(false)
    expect(ledger.get("b")).toBe("B")
    expect(ledger.nextExpiry()).toBe(1_150)
  })

  test("with timers, the reaper is armed at the earliest expiry and re-armed after each change", () => {
    let clock = 0
    const { live, timers } = fakeTimers()
    const expired: string[] = []
    const ledger = createLivenessLedger<string>({ ttlMs: 100, now: () => clock, timers, onExpired: (rows) => expired.push(...rows.map(([key]) => key)) })
    expect(live()).toHaveLength(0)
    ledger.heard("a", undefined)
    clock = 40
    ledger.heard("b", undefined)
    expect(live().map((entry) => entry.delayMs)).toEqual([60])
    clock = 100
    live()[0]!.callback()
    expect(expired).toEqual(["a"])
    expect(live().map((entry) => entry.delayMs)).toEqual([40])
    ledger.forget("b")
    expect(live()).toHaveLength(0)
  })

  test("clear forgets everything and disarms", () => {
    const { live, timers } = fakeTimers()
    const ledger = createLivenessLedger<string>({ ttlMs: 10, now: () => 0, timers })
    ledger.heard("a", undefined)
    ledger.clear()
    expect(ledger.size).toBe(0)
    expect(live()).toHaveLength(0)
    ledger.heard("late", undefined)
    expect(live()).toHaveLength(0)
  })
})

describe("createPeriodicSweep", () => {
  test("one pending pass at a time; a failure is reported and the chain goes on while wanted", async () => {
    const { live, timers } = fakeTimers()
    const reported: unknown[] = []
    let passes = 0
    let wanted = true
    const sweep = createPeriodicSweep({
      timers, everyMs: 500, report: (error) => reported.push(error), again: () => wanted,
      sweep: async () => { passes += 1; if (passes === 1) throw new Error("first") },
    })
    sweep.arm(); sweep.arm()
    expect(live()).toHaveLength(1)
    live()[0]!.callback()
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(reported.map((error) => (error as Error).message)).toEqual(["first"])
    expect(live()).toHaveLength(1)
    wanted = false
    live()[0]!.callback()
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(passes).toBe(2)
    expect(live()).toHaveLength(0)
  })

  test("stop clears the pending pass and refuses to arm again", () => {
    const { live, timers } = fakeTimers()
    const sweep = createPeriodicSweep({ timers, everyMs: 5, sweep: async () => {}, report: () => {} })
    sweep.arm()
    sweep.stop()
    expect(live()).toHaveLength(0)
    sweep.arm()
    expect(sweep.armed).toBe(false)
  })
})
