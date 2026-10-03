import { describe, expect, test } from "bun:test"

import { DAY, HOUR, MINUTE, SECOND, WEEK, testClock } from "./test-clock"

describe("the test clock", () => {
  test("relative instants keep their named start after time moves", async () => {
    const startsAt = 13 * DAY
    const clock = testClock({ startsAt })
    expect(clock.now()).toBe(startsAt)
    expect(clock.at(-HOUR)).toBe(startsAt - HOUR)
    await clock.advance(WEEK)
    expect(clock.now()).toBe(startsAt + WEEK)
    expect(clock.at(2 * MINUTE)).toBe(startsAt + 2 * MINUTE)
    expect(SECOND).toBe(1_000)
    expect(clock.setTimeout).toBe(clock.timers.setTimeout)
  })

  test("a synchronous caller settles rearmed timers in the same turn", async () => {
    const clock = testClock({ startsAt: 7, settle: () => {} })
    const seen: number[] = []
    clock.setTimeout(() => {
      seen.push(clock.now())
      clock.setTimeout(() => seen.push(clock.now()), 2)
    }, 3)
    const completed = clock.advance(5)
    expect(seen).toEqual([10, 12])
    expect(clock.now()).toBe(12)
    await completed
  })
  test("a callback failure rejects advancement without losing its rearmed work", async () => {
    const clock = testClock({ startsAt: 0, settle: () => {} })
    const failure = new Error("callback failed")
    const seen: number[] = []
    clock.setTimeout(() => {
      clock.setTimeout(() => { seen.push(clock.now()) }, 5)
      throw failure
    }, 10)
    await expect(clock.advance(10)).rejects.toBe(failure)
    await clock.advance(5)
    expect(seen).toEqual([15])
  })

  test("now moves only when the test advances it", async () => {
    const clock = testClock({ startsAt: 0 })
    expect(clock.now()).toBe(0)
    await clock.advance(0)
    expect(clock.now()).toBe(0)
    await clock.advance(1_000)
    expect(clock.now()).toBe(1_000)
    const started = testClock({ startsAt: 1_700_000_000_000 })
    expect(started.now()).toBe(1_700_000_000_000)
  })

  test("pending observations wake on arming, clearing and advancing without polling", async () => {
    const clock = testClock({ startsAt: 100 })
    const armed = clock.whenPending(pending => pending.includes(20))
    const handle = clock.setTimeout(() => {}, 20)
    await armed
    const remaining = clock.whenPending(pending => pending.includes(10))
    await clock.advance(10)
    await remaining
    const empty = clock.whenPending(pending => pending.length === 0)
    clock.clearTimeout(handle)
    await empty
    await clock.whenPending(pending => pending.length === 0)
    expect(clock.pending()).toEqual([])
  })

  test("a wait resolves when now reaches its deadline and not before", async () => {
    const clock = testClock({ startsAt: 0 })
    let settled = false
    const waiting = clock.wait(100).then(() => { settled = true })
    await clock.advance(99)
    expect(settled).toBe(false)
    expect(clock.pending()).toEqual([1])
    await clock.advance(1)
    await waiting
    expect(settled).toBe(true)
    expect(clock.armed()).toBe(0)
  })

  test("a wait rejects with the signal's reason when aborted first, and arms nothing more", async () => {
    const clock = testClock({ startsAt: 0 })
    const abort = new AbortController()
    const waiting = clock.wait(100, abort.signal)
    abort.abort(new Error("owner stopped"))
    await expect(waiting).rejects.toThrow("owner stopped")
    expect(clock.armed()).toBe(0)
    const already = new AbortController()
    already.abort()
    await expect(clock.wait(1, already.signal)).rejects.toBeDefined()
  })

  test("timers fire on advance, earliest first, ties in arming order", async () => {
    const clock = testClock({ startsAt: 0 })
    const fired: string[] = []
    clock.timers.setTimeout(() => fired.push("late"), 300)
    clock.timers.setTimeout(() => fired.push("first"), 100)
    clock.timers.setTimeout(() => fired.push("second"), 100)
    const cleared = clock.timers.setTimeout(() => fired.push("cleared"), 200)
    clock.timers.clearTimeout(cleared)
    expect(clock.pending()).toEqual([100, 100, 300])
    await clock.advance(250)
    expect(fired).toEqual(["first", "second"])
    expect(clock.now()).toBe(250)
    await clock.advance(50)
    expect(fired).toEqual(["first", "second", "late"])
    expect(clock.armed()).toBe(0)
  })

  test("a callback's own re-arm fires within the same advance", async () => {
    const clock = testClock({ startsAt: 0 })
    const beats: number[] = []
    const arm = () => {
      clock.timers.setTimeout(() => { beats.push(clock.now()); arm() }, 20)
    }
    arm()
    await clock.advance(100)
    expect(beats).toEqual([20, 40, 60, 80, 100])
    expect(clock.pending()).toEqual([20])
  })

  test("a wait chained after another wait is reached by one advance", async () => {
    const clock = testClock({ startsAt: 0 })
    const steps: number[] = []
    const chain = (async () => {
      await clock.wait(20)
      steps.push(clock.now())
      await clock.wait(1_000)
      steps.push(clock.now())
    })()
    await clock.advance(1_020)
    await chain
    expect(steps).toEqual([20, 1_020])
  })

  test("next jumps to the earliest deadline and reports when nothing is armed", async () => {
    const clock = testClock({ startsAt: 0 })
    let fired = 0
    clock.timers.setTimeout(() => { fired += 1 }, 5_000)
    expect(await clock.next()).toBe(true)
    expect(clock.now()).toBe(5_000)
    expect(fired).toBe(1)
    expect(await clock.next()).toBe(false)
  })

  test("a zero, negative or non-finite delay is due on the next advance", async () => {
    const clock = testClock({ startsAt: 0 })
    const fired: string[] = []
    clock.timers.setTimeout(() => fired.push("zero"), 0)
    clock.timers.setTimeout(() => fired.push("negative"), -5)
    clock.timers.setTimeout(() => fired.push("nan"), Number.NaN)
    expect(fired).toEqual([])
    await clock.advance(0)
    expect(fired).toEqual(["zero", "negative", "nan"])
  })
})
