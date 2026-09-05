import { describe, expect, test } from "bun:test"

import type { PersistentRemoteDaemonObservation } from "./persistent-remote-daemon-adoption"
import {
  runRemoteUserServiceUnitUpgrade,
  type RemoteUserServiceUnitUpgradePort,
} from "./remote-user-service-upgrade"
import { decodeArtifactGeneration } from "../../../../packages/protocol/src/wire-vocabulary"

const observation = (
  overrides: Partial<PersistentRemoteDaemonObservation> = {},
): PersistentRemoteDaemonObservation => ({
  mainPid: "4242",
  activeIdentity: {
    runtimeDigest: "a".repeat(64),
    runtimeBytes: 123,
    bundleDigest: "b".repeat(64),
    bundleBytes: 456,
  },
  health: {
    buildId: "0.1.93",
    generation: decodeArtifactGeneration("c".repeat(64))!,
  },
  ...overrides,
})

const fixture = (input?: {
  readonly predecessorFailure?: Error
  readonly after?: PersistentRemoteDaemonObservation
}) => {
  const calls: string[] = []
  const before = observation()
  const port: RemoteUserServiceUnitUpgradePort = {
    observePredecessor: async () => {
      calls.push("observe-predecessor")
      if (input?.predecessorFailure !== undefined) {
        throw input.predecessorFailure
      }
      return before
    },
    observePublishedDuringUpgrade: async () => {
      calls.push("observe-published-recovery")
      return before
    },
    proveMacClientClosed: async () => {
      calls.push("prove-mac-closed")
    },
    publishAndReload: async () => {
      calls.push("publish-and-reload")
    },
    observePublished: async () => {
      calls.push("observe-published")
      return input?.after ?? before
    },
  }
  return { before, calls, port }
}

describe("remote user-service unit upgrade", () => {
  test("replaces one stable predecessor without restarting its daemon", async () => {
    const { before, calls, port } = fixture()

    await expect(runRemoteUserServiceUnitUpgrade(port)).resolves.toEqual(before)
    expect(calls).toEqual([
      "observe-predecessor",
      "prove-mac-closed",
      "publish-and-reload",
      "observe-published",
    ])
  })

  test("recovers desired bytes published before an interrupted manager reload", async () => {
    const { before, calls, port } = fixture({
      predecessorFailure: new Error("predecessor absent"),
    })

    await expect(runRemoteUserServiceUnitUpgrade(port)).resolves.toEqual(before)
    expect(calls).toEqual([
      "observe-predecessor",
      "observe-published-recovery",
      "prove-mac-closed",
      "publish-and-reload",
      "observe-published",
    ])
  })

  test.each([
    ["pid", observation({ mainPid: "4343" })],
    [
      "active generation",
      observation({
        activeIdentity: {
          ...observation().activeIdentity,
          bundleDigest: "d".repeat(64),
        },
      }),
    ],
    [
      "health",
      observation({
        health: { ...observation().health, buildId: "0.1.94" },
      }),
    ],
  ] as const)("refuses a changed %s after reload", async (_label, after) => {
    const { calls, port } = fixture({ after })

    await expect(runRemoteUserServiceUnitUpgrade(port)).rejects.toThrow(
      "standing daemon changed",
    )
    expect(calls).toEqual([
      "observe-predecessor",
      "prove-mac-closed",
      "publish-and-reload",
      "observe-published",
    ])
  })
})
