import { describe, expect, test } from "bun:test"
import { Effect } from "effect"
import { createDaemonRuntime, PhaseAbandoned } from "./daemon-runtime"
import { PHASE_BUDGET_MS, SHUTDOWN_GRACE_MS } from "./shutdown-budget"
import { testClock } from "../../../../packages/protocol/src/test-clock"

describe("daemon runtime ownership", () => {
  test("closes independent admission immediately and joins dependency layers in order", async () => {
    const runtime = createDaemonRuntime()
    const gate = Promise.withResolvers<void>()
    const events: string[] = []
    runtime.own(() => { events.push("writer") }, "writer")
    runtime.own(() => { events.push("merger") }, "merger")
    runtime.own(() => { events.push("sessions") }, "sessions")
    runtime.own(() => { events.push("hosting") }, "hosting")
    runtime.own(() => { events.push("remote"); return gate.promise })
    runtime.own(() => { events.push("server") })
    const stopping = runtime.dispose()
    expect(events).toEqual(["remote", "server"])
    expect(runtime.dispose()).toBe(stopping)
    gate.resolve()
    await stopping
    expect(events).toEqual(["remote", "server", "hosting", "sessions", "merger", "writer"])
  })

  test("drain progress names the phase an unsettled owner holds open and the phases still behind it", async () => {
    const runtime = createDaemonRuntime()
    const hosting = Promise.withResolvers<void>()
    runtime.own(() => {})
    runtime.own(() => hosting.promise, "hosting")
    expect(runtime.drainProgress()).toEqual({ draining: [], waiting: [] })

    const stopping = runtime.dispose()
    await Bun.sleep(0)
    expect(runtime.drainProgress()).toEqual({ draining: ["hosting"], waiting: ["sessions", "merger", "writer"] })

    hosting.resolve()
    await stopping
    expect(runtime.drainProgress()).toEqual({ draining: [], waiting: [] })
  })

  test("a shutdown abandons a phase that overruns its deadline and still drains every phase after it, the writer last", async () => {
    const runtime = createDaemonRuntime()
    const clock = testClock({ startsAt: 0 })
    const events: string[] = []
    runtime.own(() => { events.push("services") })
    runtime.own(() => new Promise<never>(() => {}), "hosting")
    runtime.own(() => { events.push("sessions") }, "sessions")
    runtime.own(() => { events.push("writer") }, "writer")

    const stopping = runtime.shutdown(clock.timers)
    const outcome = stopping.then(() => undefined, (error: unknown) => error)
    await Bun.sleep(0)
    await clock.advance(PHASE_BUDGET_MS.services + PHASE_BUDGET_MS.hosting - 1)
    expect(events).toEqual(["services"])

    await clock.advance(1)
    const error = await outcome as AggregateError
    expect(events).toEqual(["services", "sessions", "writer"])
    expect(error.message).toBe("Daemon cleanup did not finish cleanly in the hosting phase.")
    expect(error.errors).toHaveLength(1)
    expect(error.errors[0]).toBeInstanceOf(PhaseAbandoned)
    expect((error.errors[0] as Error).message).toContain("The hosting phase did not drain by its deadline")
    expect(runtime.drainProgress()).toEqual({ draining: ["hosting"], waiting: [] })
  })

  test("a phase that drains early leaves its unused time to the phases after it", async () => {
    const runtime = createDaemonRuntime()
    const clock = testClock({ startsAt: 0 })
    const writer = Promise.withResolvers<void>()
    let written = false
    runtime.own(() => writer.promise.then(() => { written = true }), "writer")

    const stopping = runtime.shutdown(clock.timers)
    await Bun.sleep(0)
    await clock.advance(SHUTDOWN_GRACE_MS - PHASE_BUDGET_MS.services)
    writer.resolve()
    await stopping
    expect(written).toBe(true)
  })

  test("a shutdown whose phases fail names each failing phase and keeps every failure", async () => {
    const runtime = createDaemonRuntime()
    const clock = testClock({ startsAt: 0 })
    const servicesFailure = new Error("services")
    const writerFailure = new Error("writer")
    runtime.own(() => { throw servicesFailure })
    runtime.own(() => { throw writerFailure }, "writer")

    const error = await runtime.shutdown(clock.timers).then(() => undefined, (failure: unknown) => failure) as AggregateError
    expect(error.message).toBe("Daemon cleanup did not finish cleanly in the services and writer phases.")
    expect(error.errors).toEqual([servicesFailure, writerFailure])
    expect(clock.armed()).toBe(0)
  })

  test("an ordinary stop already under way hears the shutdown begin, once, so it can switch to the shutdown bounds", async () => {
    const runtime = createDaemonRuntime()
    const heard: string[] = []
    const held = Promise.withResolvers<void>()
    const resting = runtime.scope("sessions").child()
    resting.own((reason) => {
      heard.push(`stop ${reason}`)
      resting.onShutdown(() => { heard.push("tightened") })
      return held.promise
    })
    const forgotten = runtime.scope("sessions").onShutdown(() => { heard.push("forgotten") })
    forgotten()
    const closing = resting.close()
    expect(heard).toEqual(["stop ordinary"])
    const draining = runtime.dispose()
    expect(heard).toEqual(["stop ordinary", "tightened"])
    held.resolve()
    await closing
    await draining
    expect(heard).toEqual(["stop ordinary", "tightened"])
  })

  test("a listener for a shutdown that has already begun hears it at once", async () => {
    const runtime = createDaemonRuntime()
    const scope = runtime.scope("sessions")
    const draining = runtime.dispose()
    let heard = 0
    scope.onShutdown(() => { heard += 1 })
    expect(heard).toBe(1)
    await draining
  })

  test("a stop hears whether it is part of the shutdown drain or an ordinary close", async () => {
    const runtime = createDaemonRuntime()
    const heard: string[] = []
    const closedAlone = runtime.scope("sessions").child(
      (reason) => heard.push(`alone admission ${reason}`),
      (reason) => { heard.push(`alone before ${reason}`) },
    )
    closedAlone.own((reason) => { heard.push(`alone owner ${reason}`) })
    await closedAlone.close()
    const drained = runtime.scope("sessions").child(
      (reason) => heard.push(`drained admission ${reason}`),
      (reason) => { heard.push(`drained before ${reason}`) },
    )
    drained.own((reason) => { heard.push(`drained owner ${reason}`) })
    runtime.own((reason) => { heard.push(`phase owner ${reason}`) }, "sessions")
    await runtime.dispose()
    expect(heard).toEqual([
      "alone admission ordinary", "alone before ordinary", "alone owner ordinary",
      "drained admission shutdown", "drained before shutdown", "phase owner shutdown", "drained owner shutdown",
    ])
  })

  test("joins boot and retires late acquisition before releasing its writer", async () => {
    const runtime = createDaemonRuntime()
    const acquired = Promise.withResolvers<void>()
    const retired = Promise.withResolvers<void>()
    const events: string[] = []
    const boot = runtime.boot(async () => {
      runtime.own(() => { events.push("writer") }, "writer")
      await acquired.promise
      runtime.own(() => { events.push("late"); return retired.promise })
      runtime.checkpoint()
    })
    void boot.catch(() => undefined)
    const stopping = runtime.dispose()
    acquired.resolve()
    await Promise.resolve()
    expect(events).toEqual(["late"])
    retired.resolve()
    await expect(boot).rejects.toThrow("interrupted")
    await stopping
    expect(events).toEqual(["late", "writer"])
  })

  test("keeps every cleanup failure and still closes the writer", async () => {
    const runtime = createDaemonRuntime()
    const failureA = new Error("service failure")
    const failureB = new Error("writer failure")
    runtime.own(() => { throw failureA })
    runtime.own(async () => { throw failureB }, "writer")
    try { await runtime.dispose(); throw new Error("unexpected success") }
    catch (error) { expect((error as AggregateError).errors).toEqual([failureA, failureB]) }
  })

  test("refuses work after admission closes and joins interrupted work", async () => {
    const runtime = createDaemonRuntime()
    const entered = Promise.withResolvers<void>()
    const released = Promise.withResolvers<void>()
    const work = runtime.runPromise(Effect.acquireUseRelease(
      Effect.sync(() => { entered.resolve(); return undefined }),
      () => Effect.never,
      () => Effect.promise(() => released.promise),
    ))
    void work.catch(() => undefined)
    await entered.promise
    let done = false
    const stopping = runtime.dispose().then(() => { done = true })
    await expect(runtime.runPromise(Effect.void)).rejects.toThrow("stopping")
    await Promise.resolve()
    expect(done).toBe(false)
    released.resolve()
    await stopping
    await expect(work).rejects.toThrow()
  })
})

test("a stop callback reentering disposal sees the same joined promise", async () => {
  const runtime = createDaemonRuntime()
  let reentered: Promise<void> | undefined
  runtime.own(() => { reentered = runtime.dispose() })
  const disposed = runtime.dispose()
  expect(reentered).toBe(disposed)
  await disposed
})

test("interrupted job cleanup failure remains owned until root disposal observes it", async () => {
  const runtime = createDaemonRuntime()
  const failure = new Error("child cleanup failed")
  const work = runtime.runPromise(Effect.never.pipe(Effect.ensuring(Effect.die(failure))))
  void work.catch(() => undefined)
  const outcome = await runtime.dispose().then(() => undefined, (error: unknown) => error)
  expect(outcome).toBeInstanceOf(AggregateError)
  expect(String(outcome)).toContain("cleanup")
  await expect(work).rejects.toThrow("child cleanup failed")
})

test("hosting child scopes close admission and join foreign cleanup before the writer", async () => {
  const runtime = createDaemonRuntime()
  const events: string[] = []
  const release = Promise.withResolvers<void>()
  const hosting = runtime.scope("hosting")
  const activation = hosting.child(() => { events.push("revoked") })
  activation.own(() => { events.push("cleanup"); return release.promise })
  runtime.own(() => { events.push("writer") }, "writer")
  const drain = runtime.dispose()
  await Promise.resolve()
  while (!events.includes("revoked")) await Promise.resolve()
  expect(events).toEqual(["revoked", "cleanup"])
  expect(() => activation.child()).toThrow("closed")
  release.resolve()
  await drain
  expect(events).toEqual(["revoked", "cleanup", "writer"])
})

test("a scope close is one joined promise for every caller, including a reentrant stop", async () => {
  const runtime = createDaemonRuntime()
  const scope = runtime.scope("hosting")
  let reentered: Promise<void> | undefined
  scope.own(() => { reentered = scope.close() })
  const closing = scope.close()
  expect(reentered).toBe(closing)
  expect(scope.close()).toBe(closing)
  await closing
  await runtime.dispose()
})

test("completed child scopes detach while failed cleanup remains owned", async () => {
  const runtime = createDaemonRuntime()
  const hosting = runtime.scope("hosting")
  for (let index = 0; index < 100; index++) {
    const activation = hosting.child()
    activation.own(() => {})
    await activation.close()
  }
  expect(hosting.activeChildren).toBe(0)
  const failed = hosting.child()
  const primary = new Error("retired loop cleanup failed")
  failed.own(() => { throw primary })
  await expect(failed.close()).rejects.toBe(primary)
  expect(hosting.activeChildren).toBe(1)
  await expect(runtime.dispose()).rejects.toThrow("cleanup")
})

test("root shutdown refuses child acquisition while an earlier dependency layer drains", async () => {
  const runtime = createDaemonRuntime()
  const hosting = runtime.scope("hosting")
  const release = Promise.withResolvers<void>()
  runtime.own(() => release.promise)
  const disposal = runtime.dispose()
  try {
    expect(() => hosting.child()).toThrow("interrupted")
    expect(() => hosting.own(() => {})).toThrow("interrupted")
    expect(() => hosting.runFork(Effect.void)).toThrow("interrupted")
  } finally { release.resolve(); await disposal }
})

test("parent retirement immediately closes descendant admission before cleanup callbacks", async () => {
  const runtime = createDaemonRuntime()
  const parent = runtime.scope("hosting")
  let child!: ReturnType<typeof parent.child>
  let ran = false
  parent.own(() => {
    expect(child.accepting).toBe(false)
    expect(() => child.child()).toThrow("closed")
    expect(() => child.own(() => {})).toThrow("closed")
    expect(() => child.runFork(Effect.sync(() => { ran = true }))).toThrow("closed")
  })
  child = parent.child().child()
  try { await parent.close(); expect(ran).toBe(false) }
  finally { await runtime.dispose().catch(() => undefined) }
})

test("a synchronously started fiber can retire its owner without escaping custody", async () => {
  const runtime = createDaemonRuntime()
  const owner = runtime.scope("hosting")
  let closing!: Promise<void>
  let cleaned = false
  expect(() => owner.runFork(Effect.sync(() => { closing = owner.close() }).pipe(
    Effect.zipRight(Effect.never),
    Effect.ensuring(Effect.sync(() => { cleaned = true })),
  ))).not.toThrow()
  await closing
  expect(cleaned).toBe(true)
  await runtime.dispose()
})

test("child cleanup preserves every sibling failure through parent disposal", async () => {
  const runtime = createDaemonRuntime()
  const scope = runtime.scope("hosting")
  const a = new Error("first cleanup")
  const b = new Error("second cleanup")
  scope.own(() => { throw a })
  scope.own(() => { throw b })
  const error = await scope.close().then(() => undefined, error => error)
  expect(error).toBeInstanceOf(AggregateError)
  expect(error.errors).toEqual([a, b])
  const rootError = await runtime.dispose().then(() => undefined, error => error)
  expect(rootError.errors).toEqual([error])
})

test("an interrupted child fiber preserves multiple failing release finalizers", async () => {
  const runtime = createDaemonRuntime()
  const owner = runtime.scope("hosting")
  const a = new Error("first fiber release")
  const b = new Error("second fiber release")
  owner.runFork(Effect.never.pipe(Effect.ensuring(Effect.die(a)), Effect.ensuring(Effect.die(b))))
  const error = await owner.close().then(() => undefined, error => error)
  expect(error).toBeInstanceOf(AggregateError)
  expect(error.errors).toHaveLength(2)
  expect(error.errors).toContain(a)
  expect(error.errors).toContain(b)
  const rootError = await runtime.dispose().then(() => undefined, error => error)
  expect(rootError.errors).toEqual([error])
})

test("a drain gate closes descendant admission while explicit child retirement stays independent", async () => {
  const runtime = createDaemonRuntime()
  const gate = Promise.withResolvers<void>()
  const released = Promise.withResolvers<void>()
  const events: string[] = []
  let reentered: Promise<void> | undefined
  const parent = runtime.scope("services").child(
    () => { events.push("closed") },
    () => { reentered = parent.close(); events.push("gate"); return gate.promise },
  )
  const explicit = parent.child()
  const descendant = explicit.child()
  const sibling = parent.child()
  explicit.own(() => { events.push("explicit"); return released.promise })
  sibling.own(() => { events.push("sibling") })
  try {
    const closing = parent.close()
    expect(parent.close()).toBe(closing)
    expect(reentered).toBe(closing)
    expect(events).toEqual(["closed", "gate"])
    expect(descendant.accepting).toBe(false)
    expect(() => descendant.child()).toThrow("closed")
    expect(() => descendant.own(() => {})).toThrow("closed")
    expect(() => descendant.runFork(Effect.void)).toThrow("closed")
    const retiring = explicit.close()
    expect(events).toEqual(["closed", "gate", "explicit"])
    released.resolve()
    await retiring
    expect(events).not.toContain("sibling")
    gate.resolve()
    await closing
    expect(events).toEqual(["closed", "gate", "explicit", "sibling"])
    expect(parent.activeChildren).toBe(0)
  } finally { released.resolve(); gate.resolve(); await runtime.dispose() }
})

test("a rejected drain gate still joins real child cleanup and preserves both failures", async () => {
  const runtime = createDaemonRuntime()
  const gate = Promise.withResolvers<void>()
  const entered = Promise.withResolvers<void>()
  const released = Promise.withResolvers<void>()
  const gateError = new Error("poll drain failed")
  const cleanupError = new Error("terminal retirement failed")
  const parent = runtime.scope("services").child(undefined, () => gate.promise)
  parent.child().own(async () => {
    entered.resolve()
    await released.promise
    throw cleanupError
  })
  let finished = false
  const closing = parent.close().then(() => undefined, error => { finished = true; return error })
  gate.reject(gateError)
  try {
    await entered.promise
    expect(finished).toBe(false)
    released.resolve()
    const error = await closing
    expect(error).toBeInstanceOf(AggregateError)
    expect(error.errors).toHaveLength(2)
    expect(error.errors).toContain(gateError)
    expect(error.errors).toContain(cleanupError)
  } finally { released.resolve(); await runtime.dispose().catch(() => undefined) }
})

test("a synchronously throwing drain gate preserves its failure after successful cleanup", async () => {
  const runtime = createDaemonRuntime()
  const failure = new Error("gate failed before awaiting")
  let cleaned = false
  const parent = runtime.scope("services").child(undefined, () => { throw failure })
  parent.child().own(() => { cleaned = true })
  try {
    await expect(parent.close()).rejects.toBe(failure)
    expect(cleaned).toBe(true)
  } finally { await runtime.dispose().catch(() => undefined) }
})
