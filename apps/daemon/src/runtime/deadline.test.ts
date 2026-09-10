import { describe, expect, test } from "bun:test"

import { armDeadline, DeadlineExceeded, withDeadline } from "./deadline"
import type { Timers } from "./timers"

type Scheduled = { callback: () => void; delayMs: number; cleared: boolean }
const fakeTimers = () => {
  const scheduled: Scheduled[] = []
  const timers: Timers = {
    setTimeout: (callback, delayMs) => {
      const entry: Scheduled = { callback, delayMs, cleared: false }
      scheduled.push(entry)
      return entry
    },
    clearTimeout: (handle) => { if (handle) (handle as Scheduled).cleared = true },
  }
  return { scheduled, timers }
}

describe("withDeadline", () => {
  test("work that settles first is the answer and the timer is cleared", async () => {
    const { scheduled, timers } = fakeTimers()
    await expect(withDeadline(Promise.resolve(7), { ms: 50, timers })).resolves.toBe(7)
    expect(scheduled).toHaveLength(1)
    expect(scheduled[0]!.delayMs).toBe(50)
    expect(scheduled[0]!.cleared).toBe(true)
  })

  test("a thunk is started on the next tick, so a synchronous throw is a rejection", async () => {
    const { timers } = fakeTimers()
    await expect(withDeadline(() => { throw new Error("no") }, { ms: 5, timers })).rejects.toThrow("no")
  })

  test("the default expiry refuses with DeadlineExceeded naming the bound", async () => {
    const { scheduled, timers } = fakeTimers()
    const waited = withDeadline(new Promise<never>(() => {}), { ms: 25, timers })
    scheduled[0]!.callback()
    const error = await waited.catch((e: unknown) => e)
    expect(error).toBeInstanceOf(DeadlineExceeded)
    expect((error as DeadlineExceeded).deadlineMs).toBe(25)
  })

  test("`expired` that throws refuses with the caller's own object", async () => {
    const { scheduled, timers } = fakeTimers()
    const mine = new Error("mine")
    const waited = withDeadline(new Promise<never>(() => {}), { ms: 1, timers, expired: () => { throw mine } })
    scheduled[0]!.callback()
    await expect(waited).rejects.toBe(mine)
  })

  test("`expired` that returns answers with its value", async () => {
    const { scheduled, timers } = fakeTimers()
    const waited = withDeadline(new Promise<boolean>(() => {}), { ms: 1, timers, expired: () => false })
    scheduled[0]!.callback()
    await expect(waited).resolves.toBe(false)
  })

  test("a late rejection after the deadline is observed, never unhandled", async () => {
    const { scheduled, timers } = fakeTimers()
    const late = Promise.withResolvers<number>()
    const waited = withDeadline(late.promise, { ms: 1, timers, expired: () => -1 })
    scheduled[0]!.callback()
    await expect(waited).resolves.toBe(-1)
    late.reject(new Error("late"))
    await new Promise((resolve) => setTimeout(resolve, 0))
  })
})

describe("armDeadline", () => {
  test("speaks once when nothing released it, and a release disarms synchronously", () => {
    const { scheduled, timers } = fakeTimers()
    let spoke = 0
    const armed = armDeadline({ ms: 15, timers }, () => { spoke += 1 })
    expect(armed.armed).toBe(true)
    expect(scheduled[0]!.delayMs).toBe(15)
    armed.release()
    expect(armed.armed).toBe(false)
    expect(scheduled[0]!.cleared).toBe(true)
    armed.release()
    const late = armDeadline({ ms: 5, timers }, () => { spoke += 1 })
    scheduled[1]!.callback()
    expect(spoke).toBe(1)
    expect(late.armed).toBe(false)
    late.release()
    expect(scheduled[1]!.cleared).toBe(false)
  })
})
