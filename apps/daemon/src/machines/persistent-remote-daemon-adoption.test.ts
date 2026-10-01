import { describe, expect, test } from "bun:test"

import { remoteDaemonHealthCommand } from "./remote-daemon-health"
import { remoteDaemonProcessReceiptCommand } from "./remote-daemon-process-identity"
import {
  createRemoteUserServicePlan,
  createRemoteUserServicePlanAtRung,
  remoteUserServiceUnitIdentity,
  type UnitRungName,
} from "./remote-user-service"
import { decodeArtifactGeneration } from "../../../../packages/protocol/src/wire-vocabulary"
import { READ_ACTIVE_GENERATION_IDENTITY } from "./provision-activation-filesystem"
import { deriveArtifactGeneration } from "./artifact-generation"
import {
  observePersistentRemoteDaemon,
  observePersistentRemoteDaemonDuringUnitUpgrade,
  observePersistentRemoteDaemonStanding,
  provePersistentRemoteDaemonAdoption,
} from "./persistent-remote-daemon-adoption"

const generation = decodeArtifactGeneration("a".repeat(64))!
const activeIdentity = {
  runtimeDigest: "b".repeat(64),
  runtimeBytes: 12_345,
  bundleDigest: "c".repeat(64),
  bundleBytes: 6_789,
}
const observedGeneration = deriveArtifactGeneration(
  activeIdentity.runtimeDigest,
  activeIdentity.bundleDigest,
)

const serviceProofSnapshot = (
  plan: ReturnType<typeof createRemoteUserServicePlan>,
  mainPid = "4242",
): string =>
  [
    "UnitFileState=enabled",
    "LoadState=loaded",
    `FragmentPath=${plan.service.unitPath}`,
    "DropInPaths=",
    "NeedDaemonReload=no",
    "ActiveState=active",
    "SubState=running",
    `MainPID=${mainPid}`,
  ]
    .map((line) => `${line}\n`)
    .join("")

const health = (
  overrides: Readonly<Record<string, unknown>> = {},
): string =>
  `${JSON.stringify({
    protocolVersion: 1,
    daemonInstanceId: "persistent-daemon",
    buildId: "0.1.8",
    artifactGeneration: generation,
    status: "ready",
    ...overrides,
  })}\n200\n`

const activeWire = (
  overrides: Partial<typeof activeIdentity> = {},
): string => {
  const identity = { ...activeIdentity, ...overrides }
  return `active-generation-v1\nruntime ${identity.runtimeDigest} ${identity.runtimeBytes}\ndaemon ${identity.bundleDigest} ${identity.bundleBytes}\n`
}

const fixtureAt = (rung: UnitRungName) => {
  const service = createRemoteUserServicePlanAtRung(
    { remoteUid: "1000", remoteHome: "/home/brian", machineId: "brian@dev.internal" },
    rung,
  )
  const unit = remoteUserServiceUnitIdentity(service)
  const activeCommand = [
    "/bin/sh",
    "-c",
    READ_ACTIVE_GENERATION_IDENTITY,
    "tend-active-generation-proof",
    service.daemon.active.directory,
    service.owner.uid,
  ]
  const processCommand = remoteDaemonProcessReceiptCommand({
    daemon: service.daemon,
    ownerUid: service.owner.uid,
    mainPid: "4242",
  })
  const expectedCalls = [
    service.preflight.linger,
    service.preflight.manager,
    service.preflight.unit,
    service.lifecycle.proof,
    processCommand,
    activeCommand,
    remoteDaemonHealthCommand(service.daemon.socket.path),
    service.lifecycle.proof,
    processCommand,
    activeCommand,
  ]
  const answers = [
    { exitCode: 0, stdout: "yes\n", stderr: "" },
    { exitCode: 0, stdout: "", stderr: "" },
    { exitCode: 0, stdout: `${unit.digest} ${unit.bytes}\n`, stderr: "" },
    { exitCode: 0, stdout: serviceProofSnapshot(service), stderr: "" },
    { exitCode: 0, stdout: "", stderr: "" },
    { exitCode: 0, stdout: activeWire(), stderr: "" },
    { exitCode: 0, stdout: health(), stderr: "" },
    { exitCode: 0, stdout: serviceProofSnapshot(service), stderr: "" },
    { exitCode: 0, stdout: "", stderr: "" },
    { exitCode: 0, stdout: activeWire(), stderr: "" },
  ]
  return { answers, expectedCalls, service }
}

const fixture = () => fixtureAt("current")

describe("persistent remote daemon adoption", () => {
  test("one stable service, process, active generation, and health identity is adopted", async () => {
    const { answers, expectedCalls, service } = fixture()
    const calls: Array<readonly string[]> = []

    await expect(
      provePersistentRemoteDaemonAdoption(
        {
          service,
          expectedActiveIdentity: activeIdentity,
          expectedHealth: { buildId: "0.1.8", generation },
        },
        async (argv) => {
          calls.push(argv)
          const answer = answers.shift()
          if (answer === undefined) throw new Error("unexpected command")
          return answer
        },
      ),
    ).resolves.toEqual({ mainPid: "4242" })
    expect(calls).toEqual(expectedCalls)
    expect(answers).toHaveLength(0)
  })

  test("a daemon standing under an older rung is proved by that rung's launch argv", async () => {
    const { answers, expectedCalls, service } = fixtureAt("before-station-rename-v1")
    answers[6] = {
      exitCode: 0,
      stdout: health({ buildId: "0.1.7", artifactGeneration: observedGeneration }),
      stderr: "",
    }
    const calls: Array<readonly string[]> = []

    await expect(
      observePersistentRemoteDaemon(service, async (argv) => {
        calls.push(argv)
        const answer = answers.shift()
        if (answer === undefined) throw new Error("unexpected command")
        return answer
      }),
    ).resolves.toMatchObject({ mainPid: "4242" })
    expect(calls).toEqual(expectedCalls)
    const receipts = calls.filter((argv) => argv[3] === "tend-daemon-process-receipt")
    expect(receipts).toHaveLength(2)
    for (const receipt of receipts) {
      expect(receipt).toContain("--contexts-directory")
      expect(receipt).not.toContain("--stations-directory")
    }
  })

  test("one internally consistent older service is observable without desired-build equality", async () => {
    const { answers, expectedCalls, service } = fixture()
    answers[6] = {
      exitCode: 0,
      stdout: health({
        buildId: "0.1.7",
        artifactGeneration: observedGeneration,
      }),
      stderr: "",
    }
    const calls: Array<readonly string[]> = []

    await expect(
      observePersistentRemoteDaemon(service, async (argv) => {
        calls.push(argv)
        const answer = answers.shift()
        if (answer === undefined) throw new Error("unexpected command")
        return answer
      }),
    ).resolves.toEqual({
      mainPid: "4242",
      activeIdentity,
      health: { buildId: "0.1.7", generation: observedGeneration },
    })
    expect(calls).toEqual(expectedCalls)
    expect(answers).toHaveLength(0)
  })

  test("an interrupted unit reload retains full process, artifact, and health proof", async () => {
    const current = fixture()
    current.answers[3] = {
      exitCode: 0,
      stdout: serviceProofSnapshot(current.service).replace(
        "NeedDaemonReload=no\n",
        "NeedDaemonReload=yes\n",
      ),
      stderr: "",
    }
    current.answers[7] = current.answers[3]
    current.answers[6] = {
      exitCode: 0,
      stdout: health({ artifactGeneration: observedGeneration }),
      stderr: "",
    }
    const calls: Array<readonly string[]> = []

    await expect(
      observePersistentRemoteDaemonDuringUnitUpgrade(
        current.service,
        async (argv) => {
          calls.push(argv)
          const answer = current.answers.shift()
          if (answer === undefined) throw new Error("unexpected command")
          return answer
        },
      ),
    ).resolves.toEqual({
      mainPid: "4242",
      activeIdentity,
      health: { buildId: "0.1.8", generation: observedGeneration },
    })
    expect(calls).toEqual(current.expectedCalls)
    expect(current.answers).toHaveLength(0)
  })

  test("standing observation proves a stable service and active generation without trusting health", async () => {
    const current = fixture()
    const standingAnswers = [
      ...current.answers.slice(0, 6),
      ...current.answers.slice(7),
    ]
    const standingCalls = [
      ...current.expectedCalls.slice(0, 6),
      ...current.expectedCalls.slice(7),
    ]
    const calls: Array<readonly string[]> = []

    await expect(
      observePersistentRemoteDaemonStanding(current.service, async (argv) => {
        calls.push(argv)
        const answer = standingAnswers.shift()
        if (answer === undefined) throw new Error("unexpected command")
        return answer
      }),
    ).resolves.toEqual({ mainPid: "4242", activeIdentity })
    expect(calls).toEqual(standingCalls)
    expect(standingAnswers).toHaveLength(0)
  })

  test("active and health generation disagreement is refused before mutation admission", async () => {
    const { answers, expectedCalls, service } = fixture()
    answers[6] = {
      exitCode: 0,
      stdout: health({ artifactGeneration: "d".repeat(64) }),
      stderr: "",
    }
    const calls: Array<readonly string[]> = []

    await expect(
      observePersistentRemoteDaemon(service, async (argv) => {
        calls.push(argv)
        const answer = answers.shift()
        if (answer === undefined) throw new Error("unexpected command")
        return answer
      }),
    ).rejects.toThrow()
    expect(calls).toEqual(expectedCalls.slice(0, 7))
  })

  test.each([
    [
      "prerequisite unit",
      2,
      { exitCode: 1, stdout: "", stderr: "" },
      3,
    ],
    [
      "pre-health service",
      3,
      { exitCode: 1, stdout: "", stderr: "" },
      4,
    ],
    [
      "pre-health process receipt",
      4,
      { exitCode: 1, stdout: "", stderr: "" },
      5,
    ],
    [
      "pre-health active generation",
      5,
      {
        exitCode: 0,
        stdout: activeWire({ bundleDigest: "d".repeat(64) }),
        stderr: "",
      },
      6,
    ],
    [
      "health build",
      6,
      { exitCode: 0, stdout: health({ buildId: "0.1.7" }), stderr: "" },
      7,
    ],
    [
      "health generation",
      6,
      {
        exitCode: 0,
        stdout: health({ artifactGeneration: "d".repeat(64) }),
        stderr: "",
      },
      7,
    ],
    [
      "post-health service pid",
      7,
      {
        exitCode: 0,
        stdout: serviceProofSnapshot(fixture().service, "4343"),
        stderr: "",
      },
      8,
    ],
    [
      "post-health process receipt",
      8,
      { exitCode: 1, stdout: "", stderr: "" },
      9,
    ],
    [
      "post-health active generation",
      9,
      {
        exitCode: 0,
        stdout: activeWire({ runtimeDigest: "d".repeat(64) }),
        stderr: "",
      },
      10,
    ],
  ] as const)(
    "refuses changed %s without issuing a later command",
    async (_label, answerIndex, replacement, expectedCalls) => {
      const current = fixture()
      current.answers[answerIndex] = replacement
      const calls: Array<readonly string[]> = []

      await expect(
        provePersistentRemoteDaemonAdoption(
          {
            service: current.service,
            expectedActiveIdentity: activeIdentity,
            expectedHealth: { buildId: "0.1.8", generation },
          },
          async (argv) => {
            calls.push(argv)
            const answer = current.answers.shift()
            if (answer === undefined) throw new Error("unexpected command")
            return answer
          },
        ),
      ).rejects.toThrow()
      expect(calls).toEqual(current.expectedCalls.slice(0, expectedCalls))
    },
  )

  test.each(Array.from({ length: 10 }, (_, index) => [index] as const))(
    "cancellation at remote call %i stays recognizable and stops the proof",
    async (failureIndex) => {
      const current = fixture()
      const calls: Array<readonly string[]> = []
      const cancellation = new Error(`cancelled at ${failureIndex}`)

      await expect(
        provePersistentRemoteDaemonAdoption(
          {
            service: current.service,
            expectedActiveIdentity: activeIdentity,
            expectedHealth: { buildId: "0.1.8", generation },
          },
          async (argv) => {
            calls.push(argv)
            if (calls.length === failureIndex + 1) throw cancellation
            const answer = current.answers.shift()
            if (answer === undefined) throw new Error("unexpected command")
            return answer
          },
        ),
      ).rejects.toBe(cancellation)
      expect(calls).toEqual(current.expectedCalls.slice(0, failureIndex + 1))
    },
  )
})
