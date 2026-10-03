import { describe, expect, test } from "bun:test"
import { testClock } from "../../../../packages/protocol/src/test-clock"
import { createLivenessLedger, createPeriodicSweep } from "./liveness"

describe("createLivenessLedger", () => {
  test("an entry expires exactly when its TTL ends", async () => {
    const clock = testClock({ startsAt: 1_000 })
    const ledger = createLivenessLedger<string, string>({ ttlMs: 100, reaping: { kind: "caller" } })
    ledger.heard("a", "A", clock.now())
    await clock.advance(50)
    ledger.heard("b", "B", clock.now())
    expect(ledger.expire(clock.now() + 49)).toEqual([])
    expect(ledger.expire(clock.now() + 50)).toEqual([["a", "A"]])
    expect(ledger.has("a")).toBe(false)
    expect(ledger.get("b")).toBe("B")
    expect(ledger.nextExpiry()).toBe(clock.now() + 100)
  })

  test("timed reaping expires each entry at its own bound", async () => {
    const clock = testClock({ startsAt: 0 })
    const expired: string[] = []
    const ledger = createLivenessLedger<string>({ ttlMs: 100, reaping: { kind: "timer", clock,
      onExpired: rows => expired.push(...rows.map(([key]) => key)),
    } })
    ledger.heard("a", undefined, clock.now())
    await clock.advance(40)
    ledger.heard("b", undefined, clock.now())
    await clock.advance(59)
    expect(expired).toEqual([])
    expect([...ledger.keys()]).toEqual(["a", "b"])
    await clock.advance(1)
    expect(expired).toEqual(["a"])
    expect([...ledger.keys()]).toEqual(["b"])
    ledger.forget("b")
    await clock.advance(40)
    expect(expired).toEqual(["a"])
    expect(ledger.size).toBe(0)
  })

  test("clear forgets entries and never reaps a later arrival", async () => {
    const clock = testClock({ startsAt: 0 })
    const ledger = createLivenessLedger<string>({ ttlMs: 10, reaping: { kind: "timer", clock, onExpired: () => {} } })
    ledger.heard("a", undefined, clock.now())
    ledger.clear()
    expect(ledger.size).toBe(0)
    ledger.heard("late", undefined, clock.now())
    await clock.advance(10)
    expect(ledger.has("late")).toBe(true)
  })
})

describe("createPeriodicSweep", () => {
  test("reports a failed sweep and performs the next wanted sweep", async () => {
    const clock = testClock({ startsAt: 0 })
    const reported: unknown[] = []
    const failure = new Error("first")
    let mustFail = true
    let completed = false
    let wanted = true
    const sweep = createPeriodicSweep({
      timers: clock.timers, everyMs: 500, report: error => reported.push(error), again: () => wanted,
      sweep: async () => {
        if (mustFail) throw failure
        completed = true
      },
    })
    sweep.arm()
    sweep.arm()
    await clock.advance(500)
    expect(reported).toEqual([failure])
    expect(completed).toBe(false)
    expect(sweep.armed).toBe(true)
    mustFail = false
    wanted = false
    await clock.advance(500)
    expect(completed).toBe(true)
    expect(sweep.armed).toBe(false)
  })

  test("stop prevents a pending sweep and refuses another arm", async () => {
    const clock = testClock({ startsAt: 0 })
    let completed = false
    const sweep = createPeriodicSweep({ timers: clock.timers, everyMs: 5,
      sweep: async () => { completed = true }, report: () => {}, again: () => true,
    })
    sweep.arm()
    sweep.stop()
    sweep.arm()
    await clock.advance(5)
    expect(completed).toBe(false)
    expect(sweep.armed).toBe(false)
  })
})
