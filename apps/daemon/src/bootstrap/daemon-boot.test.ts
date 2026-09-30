import { expect, test } from "bun:test"

import {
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
