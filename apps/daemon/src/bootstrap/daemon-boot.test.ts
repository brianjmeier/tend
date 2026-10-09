import { expect, test } from "bun:test"

import { testClock } from "../../../../packages/protocol/src/test-clock"
import {
  createBootStamps,
  daemonHostingPollInterval,
  reconcileDaemonBeforeServing,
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
