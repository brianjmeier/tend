
import {
  deriveArtifactGeneration,
  LINUX_DAEMON_BUNDLE_MAX_BYTES,
  LINUX_RUNTIME_ARCHIVE_MAX_BYTES,
  LINUX_RUNTIME_MAX_BYTES,
} from "./artifact-generation"

export const ALPHA_47_GENERATION =
  "d6581f89cb1d849d33e2292a533b313568601e446291861256819744126fe773"

export type OfflineSourceProof = Readonly<{
  buildId: string
  generation: string
  mainPid: string
  unitName: string
  stateSchemaVersion: number
}>

export type OfflineTargetProof = Readonly<{
  buildId: string
  generation: string
  runtimeArchiveDigest: string
  runtimeArchiveBytes: number
  runtimeDigest: string
  runtimeBytes: number
  bundleDigest: string
  bundleBytes: number
}>

export type OfflineBackupProof = Readonly<{
  path: string
  stateDigest: string
}>

export type OfflineRemoteUpgradePort = Readonly<{
  proveSource(): Promise<OfflineSourceProof>
  proveMacClosed(): Promise<void>
  stageTarget(): Promise<OfflineTargetProof>
  proveManualStopAndBackup(): Promise<OfflineBackupProof>
  proveStoppedSource(source: OfflineSourceProof, backup: OfflineBackupProof): Promise<void>
  moveSourceToPrevious(): Promise<void>
  promoteTarget(): Promise<void>
  restoreBeforeStart(source: OfflineSourceProof, backup: OfflineBackupProof): Promise<void>
  startTarget(): Promise<void>
  proveTarget(target: OfflineTargetProof, backup: OfflineBackupProof): Promise<void>
}>

export class OfflineUpgradeRecoveryRequired extends Error {
  readonly name = "OfflineUpgradeRecoveryRequired"

  constructor(
    readonly backupPath: string,
    readonly originalFailure: unknown,
  ) {
    super(
      "The alpha.48 start or health proof failed. Candidate code may have " +
        "written schema-8 state; retain active, previous, and the private " +
        `backup at ${backupPath} for state-aware manual recovery.`,
      { cause: originalFailure },
    )
  }
}

const exactSource = (source: OfflineSourceProof): boolean =>
  source.buildId === "0.0.1-alpha.47" &&
  source.generation === ALPHA_47_GENERATION &&
  /^[1-9][0-9]{0,6}$/.test(source.mainPid) &&
  Number(source.mainPid) < 4_194_304 &&
  source.unitName === "dev.michiadas.tend.daemon.service" &&
  source.stateSchemaVersion === 2

const exactTarget = (
  target: OfflineTargetProof,
  expected: OfflineTargetProof,
): boolean =>
  target.buildId === "0.0.1-alpha.48" &&
  target.buildId === expected.buildId &&
  target.generation === expected.generation &&
  target.runtimeArchiveDigest === expected.runtimeArchiveDigest &&
  target.runtimeArchiveBytes === expected.runtimeArchiveBytes &&
  target.runtimeDigest === expected.runtimeDigest &&
  target.runtimeBytes === expected.runtimeBytes &&
  target.bundleDigest === expected.bundleDigest &&
  target.bundleBytes === expected.bundleBytes

const exactBackup = (backup: OfflineBackupProof): boolean =>
  backup.path.startsWith("/") &&
  !backup.path.split("/").includes("..") &&
  /^[0-9a-f]{64}$/.test(backup.stateDigest)

export const runOfflineRemoteUpgrade = async (
  port: OfflineRemoteUpgradePort,
  expectedTarget: OfflineTargetProof,
): Promise<Readonly<{ status: "ready"; backupPath: string }>> => {
  if (
    expectedTarget.buildId !== "0.0.1-alpha.48" ||
    !/^[0-9a-f]{64}$/.test(expectedTarget.runtimeArchiveDigest) ||
    !/^[0-9a-f]{64}$/.test(expectedTarget.runtimeDigest) ||
    !/^[0-9a-f]{64}$/.test(expectedTarget.bundleDigest) ||
    !Number.isSafeInteger(expectedTarget.runtimeArchiveBytes) ||
    expectedTarget.runtimeArchiveBytes <= 0 ||
    expectedTarget.runtimeArchiveBytes > LINUX_RUNTIME_ARCHIVE_MAX_BYTES ||
    !Number.isSafeInteger(expectedTarget.runtimeBytes) ||
    expectedTarget.runtimeBytes <= 0 ||
    expectedTarget.runtimeBytes > LINUX_RUNTIME_MAX_BYTES ||
    !Number.isSafeInteger(expectedTarget.bundleBytes) ||
    expectedTarget.bundleBytes <= 0 ||
    expectedTarget.bundleBytes > LINUX_DAEMON_BUNDLE_MAX_BYTES ||
    expectedTarget.generation !== deriveArtifactGeneration(
      expectedTarget.runtimeDigest,
      expectedTarget.bundleDigest,
    )
  ) {
    throw new Error("The expected alpha.48 artifact was refused.")
  }
  const source = await port.proveSource()
  if (!exactSource(source)) throw new Error("The alpha.47 source identity was refused.")

  await port.proveMacClosed()
  const target = await port.stageTarget()
  if (!exactTarget(target, expectedTarget)) throw new Error("The alpha.48 target identity was refused.")

  const backup = await port.proveManualStopAndBackup()
  if (!exactBackup(backup)) throw new Error("The private backup proof was refused.")
  await port.proveStoppedSource(source, backup)

  try {
    await port.moveSourceToPrevious()
    await port.promoteTarget()
  } catch (primaryFailure) {
    try {
      await port.restoreBeforeStart(source, backup)
    } catch (restoreFailure) {
      throw new AggregateError(
        [primaryFailure, restoreFailure],
        "The offline activation and its pre-start recovery both failed.",
      )
    }
    throw primaryFailure
  }

  try {
    await port.startTarget()
    await port.proveTarget(target, backup)
  } catch (failure) {
    throw new OfflineUpgradeRecoveryRequired(backup.path, failure)
  }

  return { status: "ready", backupPath: backup.path }
}
