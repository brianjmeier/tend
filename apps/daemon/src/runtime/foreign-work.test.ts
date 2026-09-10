import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { Cause, Effect, Exit, Fiber } from "effect"

import { createDaemonRuntime, type DaemonRuntime } from "./daemon-runtime"
import { ForeignWorkUnjoinedError, foreignCallback, foreignPromise } from "./foreign-work"
import type { Timers } from "./timers"

let runtime: DaemonRuntime
beforeEach(() => { runtime = createDaemonRuntime() })
afterEach(() => runtime.dispose().catch(() => undefined))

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

const settle = () => new Promise(resolve => setTimeout(resolve, 0))

describe("foreignPromise", () => {
  test("the work's fulfilment is the fiber's success", async () => {
    const value = await runtime.runPromise(foreignPromise(async () => 42, "settled"))
    expect(value).toBe(42)
  })

  test("primary-error precedence: a synchronous start throw is the typed failure and nothing is joined", async () => {
    const primary = new Error("start refused")
    let aborted = false
    const exit = await runtime.runPromise(Effect.exit(foreignPromise((signal) => {
      signal.addEventListener("abort", () => { aborted = true })
      throw primary
    }, { boundMs: 10 })))
    expect(Exit.isFailure(exit) && [...Cause.failures(exit.cause)]).toEqual([primary])
    expect(aborted).toBe(false)
  })

  test("primary-error precedence: the work's rejection is the typed failure, never a defect", async () => {
    const primary = new Error("work failed")
    const exit = await runtime.runPromise(Effect.exit(foreignPromise(() => Promise.reject(primary), "settled")))
    expect(Exit.isFailure(exit) && [...Cause.failures(exit.cause)]).toEqual([primary])
    expect(Exit.isFailure(exit) && [...Cause.defects(exit.cause)]).toEqual([])
  })

  test("interruption aborts the real work and joins its settlement", async () => {
    let aborted = false
    let release!: () => void
    const scope = runtime.scope("services")
    const fiber = scope.runFork(foreignPromise((signal) => new Promise<void>((resolve) => {
      release = resolve
      signal.addEventListener("abort", () => { aborted = true })
    }), "settled"))
    await settle()
    let closed = false
    const closing = scope.close().then(() => { closed = true })
    await settle()
    expect(aborted).toBe(true)
    expect(closed).toBe(false)
    release()
    await closing
    const exit = await runtime.runPromise(Fiber.await(fiber))
    expect(Exit.isFailure(exit) && Cause.isInterruptedOnly(exit.cause)).toBe(true)
  })

  test("a rejection after cancellation is the cancelled work's acknowledgement, not a cleanup failure", async () => {
    const scope = runtime.scope("services")
    scope.runFork(foreignPromise((signal) => new Promise<void>((_, reject) => {
      signal.addEventListener("abort", () => reject(new Error("aborted")))
    }), { boundMs: 1_000 }))
    await settle()
    await expect(scope.close()).resolves.toBeUndefined()
  })

  test("a bounded join releases interruption at the bound and reports the unjoined work to the scope", async () => {
    const { scheduled, timers } = fakeTimers()
    let lateResolve!: () => void
    const scope = runtime.scope("services")
    scope.runFork(foreignPromise(() => new Promise<void>((resolve) => { lateResolve = resolve }), { boundMs: 5_000, timers }))
    await settle()
    let closed: PromiseSettledResult<void> | undefined
    const closing = scope.close().then(
      () => { closed = { status: "fulfilled", value: undefined } },
      (reason) => { closed = { status: "rejected", reason } },
    )
    await settle()
    expect(closed).toBeUndefined()
    expect(scheduled.map((entry) => entry.delayMs)).toEqual([5_000])
    scheduled[0]!.callback()
    await closing
    expect(closed?.status).toBe("rejected")
    const reason = (closed as PromiseRejectedResult).reason
    expect(reason).toBeInstanceOf(ForeignWorkUnjoinedError)
    expect((reason as Error).message).toContain("5000 ms")
    // The late settlement stays observed and changes nothing.
    lateResolve()
    await settle()
  })

  test("a settlement inside the bound completes the join and clears the bounding timer", async () => {
    const { scheduled, timers } = fakeTimers()
    let release!: () => void
    const scope = runtime.scope("services")
    scope.runFork(foreignPromise(() => new Promise<void>((resolve) => { release = resolve }), { boundMs: 5_000, timers }))
    await settle()
    const closing = scope.close()
    await settle()
    release()
    await expect(closing).resolves.toBeUndefined()
    expect(scheduled.map((entry) => entry.cleared)).toEqual([true])
  })

  test("a fulfilment is not cancelled and does not run a join", async () => {
    let aborted = false
    const value = await runtime.runPromise(foreignPromise(async (signal) => {
      signal.addEventListener("abort", () => { aborted = true })
      return "done"
    }, { boundMs: 1 }))
    expect(value).toBe("done")
    await settle()
    expect(aborted).toBe(false)
  })
})

describe("foreignCallback", () => {
  test("settling inside registration is the fiber's outcome", async () => {
    expect(await runtime.runPromise(foreignCallback<number>((settle) => { settle.succeed(7) }))).toBe(7)
    const primary = new Error("callback failure")
    const exit = await runtime.runPromise(Effect.exit(foreignCallback<number>((settle) => { settle.fail(primary) })))
    expect(Exit.isFailure(exit) && [...Cause.failures(exit.cause)]).toEqual([primary])
  })

  test("a registration throw is the typed failure and no cancel exists to run", async () => {
    const primary = new Error("setTimeout refused")
    const exit = await runtime.runPromise(Effect.exit(foreignCallback<void>(() => { throw primary })))
    expect(Exit.isFailure(exit) && [...Cause.failures(exit.cause)]).toEqual([primary])
  })

  test("interruption runs the cancel and a later settle is ignored", async () => {
    const { scheduled, timers } = fakeTimers()
    const scope = runtime.scope("services")
    const fiber = scope.runFork(foreignCallback<void>((settle) => {
      const timer = timers.setTimeout(() => settle.succeed(undefined), 100)
      return () => timers.clearTimeout(timer)
    }))
    await settle()
    await scope.close()
    expect(scheduled.map((entry) => entry.cleared)).toEqual([true])
    scheduled[0]!.callback()
    const exit = await runtime.runPromise(Fiber.await(fiber))
    expect(Exit.isFailure(exit) && Cause.isInterruptedOnly(exit.cause)).toBe(true)
  })

  test("a cancel that throws is a cleanup failure the scope reports", async () => {
    const scope = runtime.scope("services")
    scope.runFork(foreignCallback<void>(() => () => { throw new Error("clearTimeout refused") }))
    await settle()
    await expect(scope.close()).rejects.toThrow("clearTimeout refused")
  })

  test("an asynchronous cancel is joined within its bound; the bound expiring reports the unjoined cancel", async () => {
    const { scheduled, timers } = fakeTimers()
    const scope = runtime.scope("services")
    scope.runFork(foreignCallback<void>(() => () => new Promise<void>(() => {}), { boundMs: 250, timers }))
    await settle()
    let closed = false
    const closing = scope.close().catch((error: unknown) => { closed = true; return error })
    await settle()
    expect(closed).toBe(false)
    expect(scheduled.map((entry) => entry.delayMs)).toEqual([250])
    scheduled[0]!.callback()
    expect(await closing).toBeInstanceOf(ForeignWorkUnjoinedError)
  })

  test("a rejected cancel is a cleanup failure and its rejection completes the join", async () => {
    const { scheduled, timers } = fakeTimers()
    const scope = runtime.scope("services")
    scope.runFork(foreignCallback<void>(() => () => Promise.reject(new Error("kill refused")), { boundMs: 250, timers }))
    await settle()
    const closing = scope.close().catch((error: unknown) => error)
    await settle()
    const error = await closing
    expect(error).toBeInstanceOf(Error)
    expect((error as Error).message).toBe("kill refused")
    expect(scheduled.map((entry) => entry.cleared)).toEqual([true])
  })
})
