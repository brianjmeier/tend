import { expect, test } from "bun:test"

import { preparePersistentServiceCandidate } from "./persistent-service-candidate"
import { createRemoteDaemonPlan } from "./remote-daemon-plan"
import { createRemoteUserServicePlan } from "./remote-user-service"

const legacy = createRemoteDaemonPlan({ remoteUid: "1000", machineId: "brian@devbox" })
const service = createRemoteUserServicePlan({ remoteUid: "1000", remoteHome: "/home/brian", machineId: "brian@devbox" })
const descriptor = {
  version: 1 as const,
  runtimeArchive: { sha256: "c".repeat(64), bytes: 30 },
  runtime: { sha256: "a".repeat(64), bytes: 10 },
  daemonBundle: { sha256: "b".repeat(64), bytes: 20 },
}

test("the inert persistent candidate is staged before manager enable and prerequisite proof", async () => {
  const calls: string[] = []
  await preparePersistentServiceCandidate({
    source: legacy, service, ownerUid: "1000", descriptor,
    token: () => "f".repeat(32),
    runRemote: async (argv, options) => {
      calls.push(`${argv[3] ?? argv[0]}${options?.stdin === undefined ? "" : ":stdin"}`)
      return { exitCode: 0, stdout: argv === service.preflight.linger ? "yes\n" : "", stderr: "" }
    },
  })
  expect(calls.slice(0, 3)).toEqual([
    "tend-maintenance-prepare-persistent-root",
    "tend-maintenance-publish-active",
    "tend-user-service-install:stdin",
  ])
  expect(calls.length).toBeGreaterThan(5)
})

test("a refused inert candidate step does not enable the service", async () => {
  const calls: string[] = []
  await expect(preparePersistentServiceCandidate({
    source: legacy, service, ownerUid: "1000", descriptor,
    token: () => "f".repeat(32),
    runRemote: async (argv) => {
      calls.push(argv[3] ?? argv[0]!)
      return { exitCode: calls.length === 2 ? 1 : 0, stdout: "", stderr: "refused" }
    },
  })).rejects.toThrow("refused")
  expect(calls).toHaveLength(2)
})
