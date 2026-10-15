import { expect, test } from "bun:test"

import { testClock } from "../../../../packages/protocol/src/test-clock"
import { backoffFrom, cappedExponential } from "../runtime/backoff-schedules"
import { createDaemonRuntime } from "../runtime/daemon-runtime"
import {
  createBootStamps,
  daemonHostingPollInterval,
  reconcileDaemonBeforeServing,
  reconcileStationsAfterServing,
} from "./daemon-boot"

test("local recovery gates serving while remote convergence remains background-owned", async () => {
  let releaseRecovery!: () => void
  const recovery = new Promise<void>((resolve) => {
    releaseRecovery = resolve
  })
  const events: string[] = []
  const boot = reconcileDaemonBeforeServing({
    remoteHosting: {
      ready: async () => {
        events.push("recovery-start")
        await recovery
        events.push("recovery-complete")
      },
    },
    hosting: {
      reconcileBeforeServing: async () => {
        events.push("hosting-local")
      },
    },
    sessions: {
      pollOnce: async () => {
        events.push("sessions-poll")
      },
      startPolling: () => {
        events.push("sessions-start")
      },
    },
  })

  await Promise.resolve()
  expect(events).toEqual(["recovery-start"])
  releaseRecovery()
  await boot
  expect(events).toEqual([
    "recovery-start",
    "recovery-complete",
    "hosting-local",
    "sessions-poll",
    "sessions-start",
  ])
})

test("only reading-daemon discovery owns a background station poll", () => {
  expect(daemonHostingPollInterval("local")).toBeUndefined()
  expect(daemonHostingPollInterval("brian@dev.internal")).toBe(0)
})

const afterServingWorld = () => {
  const runtime = createDaemonRuntime()
  const clock = testClock({ startsAt: 0 })
  const events: string[] = []
  const failures: unknown[] = []
  const live = Promise.withResolvers<void>()
  return {
    runtime,
    clock,
    events,
    failures,
    goLive: () => live.resolve(),
    pass: (hosting: { reconcileBeforeServing(): Promise<void>; tick(): Promise<void> }) => reconcileStationsAfterServing({
      scope: runtime.scope("services"),
      timers: clock.timers,
      backoff: backoffFrom(cappedExponential(1_000, 2, 30_000)),
      hosting: { ...hosting, live: () => live.promise, showBuildFailing: async (error) => { events.push(`shown: ${(error as Error).message}`) } },
      sessions: {
        pollOnce: async () => { events.push("pollOnce") },
        startPolling: () => { events.push("startPolling") },
      },
      onLive: () => { events.push("onLive") },
      onFailure: (error) => { failures.push(error); events.push("onFailure") },
    }),
  }
}

test("the after-serving pass returns while the station build is still open and publishes once it finishes", async () => {
  const world = afterServingWorld()
  const gate = Promise.withResolvers<void>()
  try {
    const running = world.pass({
      reconcileBeforeServing: async () => {
        world.events.push("hosting")
        await gate.promise
      },
      tick: async () => { world.events.push("tick") },
    })

    await Promise.resolve()
    expect(world.events).toEqual(["hosting"])
    gate.resolve()
    await expect(running).resolves.toBe("live")
    expect(world.events).toEqual(["hosting", "pollOnce", "startPolling", "onLive"])
  } finally { await world.runtime.dispose() }
})

test("a failed first pass reports each failure, keeps the session poll, and retries on the clock until the stations go live", async () => {
  const world = afterServingWorld()
  const first = new Error("the station pass failed")
  const second = new Error("the station pass failed again")
  let ticks = 0
  try {
    const running = world.pass({
      reconcileBeforeServing: async () => { world.events.push("hosting"); throw first },
      tick: async () => {
        ticks += 1
        world.events.push("tick")
        if (ticks === 1) throw second
        world.goLive()
      },
    })

    await world.clock.whenPending((pending) => pending.length === 1)
    expect(world.clock.pending()).toEqual([1_000])
    expect(world.events).toEqual(["hosting", "startPolling", "onFailure"])
    await world.clock.advance(1_000)
    await world.clock.whenPending((pending) => pending.length === 1)
    expect(world.clock.pending()).toEqual([2_000])
    await world.clock.advance(2_000)
    await expect(running).resolves.toBe("live")
    expect(world.failures).toEqual([first, second])
    expect(world.events).toEqual(["hosting", "startPolling", "onFailure", "tick", "onFailure", "tick", "onLive"])
    expect(world.clock.armed()).toBe(0)
  } finally { await world.runtime.dispose() }
})

test("a first pass that keeps failing shows the build failure on the stations from its third failure, with the latest error", async () => {
  const world = afterServingWorld()
  let ticks = 0
  try {
    const running = world.pass({
      reconcileBeforeServing: async () => { throw new Error("failure 1") },
      tick: async () => {
        ticks += 1
        if (ticks < 4) throw new Error(`failure ${ticks + 1}`)
        world.goLive()
      },
    })
    for (const delay of [1_000, 2_000, 4_000, 8_000]) {
      await world.clock.whenPending((pending) => pending.length === 1)
      await world.clock.advance(delay)
    }
    await expect(running).resolves.toBe("live")
    expect(world.events.filter((event) => event.startsWith("shown"))).toEqual(["shown: failure 3", "shown: failure 4"])
  } finally { await world.runtime.dispose() }
})

test("stations that go live through another pass end the retry wait at once, without a pass of its own", async () => {
  const world = afterServingWorld()
  try {
    const running = world.pass({
      reconcileBeforeServing: async () => { throw new Error("the station pass failed") },
      tick: async () => { world.events.push("tick") },
    })
    await world.clock.whenPending((pending) => pending.length === 1)
    expect(world.clock.pending()).toEqual([1_000])
    world.goLive()
    await expect(running).resolves.toBe("live")
    expect(world.events).not.toContain("tick")
    expect(world.clock.armed()).toBe(0)
  } finally { await world.runtime.dispose() }
})

test("a daemon that stops while its first pass keeps failing ends the retries and never goes live", async () => {
  const world = afterServingWorld()
  const running = world.pass({
    reconcileBeforeServing: async () => { throw new Error("the station pass failed") },
    tick: async () => { throw new Error("unreachable") },
  })
  await world.clock.whenPending((pending) => pending.length === 1)
  await world.runtime.dispose()
  await expect(running).resolves.toBe("stopped")
  expect(world.clock.armed()).toBe(0)
  expect(world.events).not.toContain("onLive")
})

test("source reservations restore before any discovery and corrupt recovery refuses serving", async () => {
  const events: string[] = []
  const options = {
    sourcePublications: { restoreReservations: async () => { events.push("reservations") } },
    remoteHosting: { ready: async () => { events.push("remote") } },
    hosting: { reconcileBeforeServing: async () => { events.push("discovery") } },
    sessions: { pollOnce: async () => { events.push("sessions") }, startPolling: () => { events.push("polling") } },
  }
  await reconcileDaemonBeforeServing(options)
  expect(events).toEqual(["reservations", "remote", "discovery", "sessions", "polling"])
  events.length = 0
  await expect(reconcileDaemonBeforeServing({ ...options, sourcePublications: { restoreReservations: async () => { throw new Error("invalid journal authority") } } })).rejects.toThrow("invalid journal authority")
  expect(events).toEqual([])
})

test("each boot step logs one line with the milliseconds since the step before it", async () => {
  const clock = testClock({ startsAt: 1_000 })
  const lines: string[] = []
  const stamp = createBootStamps({ clock, log: { info: (message) => { lines.push(message) } } })
  await clock.advance(12)
  stamp("lock claimed")
  await clock.advance(30)
  stamp("state writer opened")
  stamp("program adapters materialized")
  expect(lines).toEqual([
    "Boot: lock claimed in 12 ms.",
    "Boot: state writer opened in 30 ms.",
    "Boot: program adapters materialized in 0 ms.",
  ])
})
