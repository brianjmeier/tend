/** Read-only admission of one already-persistent remote Tend daemon. */

import type { SshCommandResult } from "./machine-ssh"
import {
  decodeRemoteDaemonHealthIdentity,
  remoteDaemonHealthCommand,
} from "./remote-daemon-health"
import { proveRemoteDaemonProcessReceipt } from "./remote-daemon-process-identity"
import {
  proveRemoteUserService,
  proveRemoteUserServiceDuringUnitUpgrade,
  proveRemoteUserServicePrerequisites,
  type RemoteUserServicePlan,
} from "./remote-user-service"
import {
  decodeActiveGenerationIdentity,
  proveActiveGenerationIdentity,
  READ_ACTIVE_GENERATION_IDENTITY,
  type ActiveGenerationIdentity,
} from "./provision-activation-filesystem"
import { deriveArtifactGeneration } from "./artifact-generation"
import type { ArtifactGeneration } from "../../../../packages/protocol/src/wire-vocabulary"

export class PersistentRemoteDaemonAdoptionFailure extends Error {
  readonly name = "PersistentRemoteDaemonAdoptionFailure"

  constructor() {
    super("The persistent remote daemon adoption was refused.")
  }
}

export type PersistentRemoteDaemonObservation = Readonly<{
  mainPid: string
  activeIdentity: ActiveGenerationIdentity
  health: Readonly<{
    buildId: string
    generation: ArtifactGeneration
  }>
}>

const proveStandingService = async (
  service: RemoteUserServicePlan,
  runRemote: (argv: readonly string[]) => Promise<SshCommandResult>,
  expected?: Readonly<{
    mainPid?: string
    activeIdentity?: ActiveGenerationIdentity
  }>,
  proveService: typeof proveRemoteUserService = proveRemoteUserService,
): Promise<Readonly<{ mainPid: string; activeIdentity: ActiveGenerationIdentity }>> => {
  const standing = await proveService(service, runRemote)
  if (
    expected?.mainPid !== undefined &&
    standing.mainPid !== expected.mainPid
  ) {
    throw new PersistentRemoteDaemonAdoptionFailure()
  }
  await proveRemoteDaemonProcessReceipt(
    {
      daemon: service.daemon,
      ownerUid: service.owner.uid,
      mainPid: standing.mainPid,
    },
    runRemote,
  )
  let activeIdentity: ActiveGenerationIdentity
  if (expected?.activeIdentity === undefined) {
    const result = await runRemote([
      "/bin/sh",
      "-c",
      READ_ACTIVE_GENERATION_IDENTITY,
      "tend-active-generation-proof",
      service.daemon.active.directory,
      service.owner.uid,
    ])
    const observed = decodeActiveGenerationIdentity(result)
    if (observed === undefined) {
      throw new PersistentRemoteDaemonAdoptionFailure()
    }
    activeIdentity = observed
  } else {
    activeIdentity = await proveActiveGenerationIdentity(
      {
        activeDirectory: service.daemon.active.directory,
        ownerUid: service.owner.uid,
        expected: expected.activeIdentity,
      },
      runRemote,
    )
  }
  return { mainPid: standing.mainPid, activeIdentity }
}

/**
 * Prove the exact persistent process and active bytes are stable without
 * accepting its health response. Used only to retire an unhealthy desired
 * candidate that still has exact predecessor custody.
 */
export const observePersistentRemoteDaemonStanding = async (
  service: RemoteUserServicePlan,
  runRemote: (argv: readonly string[]) => Promise<SshCommandResult>,
): Promise<Readonly<{
  mainPid: string
  activeIdentity: ActiveGenerationIdentity
}>> => {
  await proveRemoteUserServicePrerequisites(service, runRemote)
  const first = await proveStandingService(service, runRemote)
  await proveStandingService(service, runRemote, first)
  return first
}

/**
 * Admit one internally consistent persistent service without requiring it to
 * already match the caller's desired build. This is the mutation boundary for
 * a normal upgrade: malformed, changing, or unrelated services never reach it.
 */
const observePersistentRemoteDaemonWithServiceProof = async (
  service: RemoteUserServicePlan,
  runRemote: (argv: readonly string[]) => Promise<SshCommandResult>,
  proveService: typeof proveRemoteUserService,
): Promise<PersistentRemoteDaemonObservation> => {
  await proveRemoteUserServicePrerequisites(service, runRemote)
  const first = await proveStandingService(
    service,
    runRemote,
    undefined,
    proveService,
  )
  const healthResult = await runRemote(
    remoteDaemonHealthCommand(service.daemon.socket.path),
  )
  const health = decodeRemoteDaemonHealthIdentity(healthResult)
  const activeGeneration = deriveArtifactGeneration(
    first.activeIdentity.runtimeDigest,
    first.activeIdentity.bundleDigest,
  )
  if (
    health?.artifactGeneration === undefined ||
    health.artifactGeneration !== activeGeneration
  ) {
    throw new PersistentRemoteDaemonAdoptionFailure()
  }
  await proveStandingService(service, runRemote, first, proveService)
  return {
    mainPid: first.mainPid,
    activeIdentity: first.activeIdentity,
    health: { buildId: health.buildId, generation: health.artifactGeneration },
  }
}

export const observePersistentRemoteDaemon = async (
  service: RemoteUserServicePlan,
  runRemote: (argv: readonly string[]) => Promise<SshCommandResult>,
): Promise<PersistentRemoteDaemonObservation> =>
  observePersistentRemoteDaemonWithServiceProof(
    service,
    runRemote,
    proveRemoteUserService,
  )

/**
 * Recover a unit migration interrupted after publication but before its
 * manager reload. Exact desired bytes are still required by prerequisites;
 * only NeedDaemonReload may be either side of the reload boundary.
 */
export const observePersistentRemoteDaemonDuringUnitUpgrade = async (
  service: RemoteUserServicePlan,
  runRemote: (argv: readonly string[]) => Promise<SshCommandResult>,
): Promise<PersistentRemoteDaemonObservation> =>
  observePersistentRemoteDaemonWithServiceProof(
    service,
    runRemote,
    proveRemoteUserServiceDuringUnitUpgrade,
  )

export const provePersistentRemoteDaemonAdoption = async (
  input: Readonly<{
    service: RemoteUserServicePlan
    expectedActiveIdentity: ActiveGenerationIdentity
    expectedHealth: Readonly<{
      buildId: string
      generation: ArtifactGeneration
    }>
  }>,
  runRemote: (argv: readonly string[]) => Promise<SshCommandResult>,
): Promise<Readonly<{ mainPid: string }>> => {
  await proveRemoteUserServicePrerequisites(input.service, runRemote)
  const standing = await proveStandingService(input.service, runRemote, {
    activeIdentity: input.expectedActiveIdentity,
  })
  const healthResult = await runRemote(
    remoteDaemonHealthCommand(input.service.daemon.socket.path),
  )
  const health = decodeRemoteDaemonHealthIdentity(healthResult)
  if (
    health?.buildId !== input.expectedHealth.buildId ||
    health.artifactGeneration !== input.expectedHealth.generation
  ) {
    throw new PersistentRemoteDaemonAdoptionFailure()
  }
  await proveStandingService(input.service, runRemote, {
    mainPid: standing.mainPid,
    activeIdentity: input.expectedActiveIdentity,
  })
  return { mainPid: standing.mainPid }
}
