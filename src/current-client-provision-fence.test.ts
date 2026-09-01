import { expect, test } from "bun:test"

import { prepareCurrentClientProvisionFence } from "./current-client-provision-fence"
import type { SshCommandResult } from "./machine-ssh"
import { createRemoteUserServicePlan } from "./remote-user-service"
import { remoteStateAuthorityProbeCommand } from "./remote-state-authority"

const answer = (
  exitCode: number,
  stdout = "",
  stderr = "",
): SshCommandResult => ({ exitCode, stdout, stderr })

const input = {
  remoteUid: "1000",
  remoteHome: "/home/brian",
  machineId: "brian@dev.internal",
} as const

const service = createRemoteUserServicePlan(input)
const authorityProbe = remoteStateAuthorityProbeCommand({
  remoteUid: input.remoteUid,
  legacyStateDirectory: service.daemon.runtimeDirectory,
  persistentStateDirectory: service.daemon.stateDirectory,
})

test("fresh and legacy clients retain the existing provision path without mutation", async () => {
  for (const observed of ["fresh-v1\n", "legacy-v1\n"] as const) {
    const calls: string[][] = []
    const result = await prepareCurrentClientProvisionFence({
      ...input,
      runRemote: async (argv) => {
        calls.push([...argv])
        return answer(0, observed)
      },
    })

    expect(result.authority).toBe(observed === "fresh-v1\n" ? "fresh" : "legacy")
    expect(calls).toEqual([[...authorityProbe]])
  }
})

test("persistent authority reconstructs the runtime fence before returning", async () => {
  const calls: string[][] = []
  const result = await prepareCurrentClientProvisionFence({
    ...input,
    runRemote: async (argv) => {
      calls.push([...argv])
      if (calls.length === 1) return answer(0, "persistent-v1\n")
      return answer(0)
    },
  })

  expect(result).toEqual({ authority: "persistent", service })
  expect(calls).toEqual([
    [...authorityProbe],
    [...service.service.runtimePreparation],
    [...service.service.legacyFencePreparation],
  ])
})

test("conflict and failed preparation stop before later mutation", async () => {
  const conflictCalls: string[][] = []
  await expect(
    prepareCurrentClientProvisionFence({
      ...input,
      runRemote: async (argv) => {
        conflictCalls.push([...argv])
        return answer(1)
      },
    }),
  ).rejects.toThrow("current client provision fence")
  expect(conflictCalls).toEqual([[...authorityProbe]])

  const preparationCalls: string[][] = []
  await expect(
    prepareCurrentClientProvisionFence({
      ...input,
      runRemote: async (argv) => {
        preparationCalls.push([...argv])
        return preparationCalls.length === 1
          ? answer(0, "persistent-v1\n")
          : answer(1)
      },
    }),
  ).rejects.toThrow("current client provision fence")
  expect(preparationCalls).toEqual([
    [...authorityProbe],
    [...service.service.runtimePreparation],
  ])
})

test("transport cancellation crosses the authority seam unchanged", async () => {
  const cancellation = new Error("stopped authority probe")

  await expect(
    prepareCurrentClientProvisionFence({
      ...input,
      runRemote: async () => {
        throw cancellation
      },
    }),
  ).rejects.toBe(cancellation)
})
