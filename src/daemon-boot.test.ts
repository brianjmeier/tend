import { expect, test } from "bun:test"

import {
  daemonHostingPollInterval,
  reconcileDaemonBeforeServing,
} from "./daemon-boot"

test("remote recovery gates every initial hosting and session publication", async () => {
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
      tick: async () => {
        events.push("hosting-tick")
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
    "hosting-tick",
    "sessions-poll",
    "sessions-start",
  ])
})

test("only reading-daemon discovery owns a background context poll", () => {
  expect(daemonHostingPollInterval("local")).toBeUndefined()
  expect(daemonHostingPollInterval("brian@dev.internal")).toBe(0)
})
