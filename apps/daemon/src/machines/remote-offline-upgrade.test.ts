import { expect, test } from "bun:test"

import {
  ALPHA_47_GENERATION,
  OfflineUpgradeRecoveryRequired,
  runOfflineRemoteUpgrade,
  type OfflineRemoteUpgradePort,
} from "./remote-offline-upgrade"
import { deriveArtifactGeneration } from "./artifact-generation"

const target = {
  buildId: "0.0.1-alpha.48",
  generation: deriveArtifactGeneration("d".repeat(64), "e".repeat(64)),
  runtimeArchiveDigest: "c".repeat(64),
  runtimeArchiveBytes: 123,
  runtimeDigest: "d".repeat(64),
  runtimeBytes: 456,
  bundleDigest: "e".repeat(64),
  bundleBytes: 789,
} as const

const source = {
  buildId: "0.0.1-alpha.47",
  generation: ALPHA_47_GENERATION,
  mainPid: "1234",
  unitName: "dev.michiadas.tend.daemon.service",
  stateSchemaVersion: 2,
} as const

const fixture = () => {
  const calls: string[] = []
  const port: OfflineRemoteUpgradePort = {
    proveSource: async () => { calls.push("source"); return source },
    proveMacClosed: async () => { calls.push("mac") },
    stageTarget: async () => { calls.push("stage"); return target },
    proveManualStopAndBackup: async () => { calls.push("backup"); return { path: "/home/test/.local/share/dev.michiadas.tend.alpha47-backup", stateDigest: "a".repeat(64) } },
    proveStoppedSource: async () => { calls.push("stopped") },
    moveSourceToPrevious: async () => { calls.push("move") },
    promoteTarget: async () => { calls.push("promote") },
    restoreBeforeStart: async () => { calls.push("restore") },
    startTarget: async () => { calls.push("start") },
    proveTarget: async () => { calls.push("target") },
  }
  return { calls, port }
}

test("admits only exact alpha.47 source and alpha.48 target, in offline order", async () => {
  const { calls, port } = fixture()
  await expect(runOfflineRemoteUpgrade(port, target)).resolves.toEqual({
    status: "ready",
    backupPath: "/home/test/.local/share/dev.michiadas.tend.alpha47-backup",
  })
  expect(calls).toEqual(["source", "mac", "stage", "backup", "stopped", "move", "promote", "start", "target"])
})

test("refuses a different source before the Mac boundary or staging", async () => {
  const { calls, port } = fixture()
  await expect(runOfflineRemoteUpgrade({
    ...port,
    proveSource: async () => ({ ...source, generation: "b".repeat(64) }),
  }, target)).rejects.toThrow("source identity")
  expect(calls).toEqual([])
})

test("refuses an expected generation that disagrees with the target manifest", async () => {
  const { calls, port } = fixture()
  await expect(runOfflineRemoteUpgrade(port, { ...target, generation: "f".repeat(64) })).rejects.toThrow("expected alpha.48 artifact")
  expect(calls).toEqual([])
})

test("refuses a different target before manual stop and backup", async () => {
  const { calls, port } = fixture()
  await expect(runOfflineRemoteUpgrade({
    ...port,
    stageTarget: async () => ({ ...target, generation: "f".repeat(64) }),
  }, target)).rejects.toThrow("target identity")
  expect(calls).toEqual(["source", "mac"])
})

test("refuses a target whose bundle bytes differ despite its claimed generation", async () => {
  const { calls, port } = fixture()
  await expect(runOfflineRemoteUpgrade({
    ...port,
    stageTarget: async () => ({ ...target, bundleBytes: 1 }),
  }, target)).rejects.toThrow("target identity")
  expect(calls).toEqual(["source", "mac"])
})

test("refuses an invalid backup proof without examining or changing active", async () => {
  const { calls, port } = fixture()
  await expect(runOfflineRemoteUpgrade({
    ...port,
    proveManualStopAndBackup: async () => ({ path: "/tmp/../relative-backup", stateDigest: "a".repeat(64) }),
  }, target)).rejects.toThrow("backup proof")
  expect(calls).toEqual(["source", "mac", "stage"])
})

test("does not change active if stopped-source proof fails", async () => {
  const { calls, port } = fixture()
  await expect(runOfflineRemoteUpgrade({
    ...port,
    proveStoppedSource: async () => { throw new Error("writer remains") },
  }, target)).rejects.toThrow("writer remains")
  expect(calls).toEqual(["source", "mac", "stage", "backup"])
})

test("recovers a partial active swap only before a target start was attempted", async () => {
  const { calls, port } = fixture()
  await expect(runOfflineRemoteUpgrade({
    ...port,
    promoteTarget: async () => { calls.push("promote"); throw new Error("promotion failed") },
  }, target)).rejects.toThrow("promotion failed")
  expect(calls).toEqual(["source", "mac", "stage", "backup", "stopped", "move", "promote", "restore"])
})

test("keeps both errors if pre-start recovery cannot prove a safe topology", async () => {
  const { calls, port } = fixture()
  const failure = await runOfflineRemoteUpgrade({
    ...port,
    moveSourceToPrevious: async () => { calls.push("move"); throw new Error("SSH lost") },
    restoreBeforeStart: async () => { calls.push("restore"); throw new Error("topology uncertain") },
  }, target).catch((error: unknown) => error)
  expect(failure).toBeInstanceOf(AggregateError)
  expect((failure as AggregateError).errors.map((error: Error) => error.message)).toEqual(["SSH lost", "topology uncertain"])
  expect(calls).toEqual(["source", "mac", "stage", "backup", "stopped", "move", "restore"])
})

test("a failed start retains candidate and state for manual recovery", async () => {
  const { calls, port } = fixture()
  await expect(runOfflineRemoteUpgrade({
    ...port,
    startTarget: async () => { calls.push("start"); throw new Error("start timed out") },
  }, target)).rejects.toBeInstanceOf(OfflineUpgradeRecoveryRequired)
  expect(calls).toEqual(["source", "mac", "stage", "backup", "stopped", "move", "promote", "start"])
})

test("failed target proof never swaps old binaries onto candidate-written state", async () => {
  const { calls, port } = fixture()
  await expect(runOfflineRemoteUpgrade({
    ...port,
    proveTarget: async () => { calls.push("target"); throw new Error("wrong generation") },
  }, target)).rejects.toBeInstanceOf(OfflineUpgradeRecoveryRequired)
  expect(calls).toEqual(["source", "mac", "stage", "backup", "stopped", "move", "promote", "start", "target"])
})
