/** Read-only admission of one already-persistent remote Tend daemon. */

import type { SshCommandResult } from "./machine-ssh"
import {
  decodeRemoteDaemonHealthIdentity,
  remoteDaemonHealthCommand,
} from "./remote-daemon-health"
import { proveRemoteDaemonProcessReceipt } from "./remote-daemon-process-identity"
import {
  proveRemoteUserService,
  proveRemoteUserServicePrerequisites,
  type RemoteUserServicePlan,
} from "./remote-user-service"
import {
  proveActiveGenerationIdentity,
  type ActiveGenerationIdentity,
} from "./provision-activation-filesystem"
import type { ArtifactGeneration } from "./wire-vocabulary"

export class PersistentRemoteDaemonAdoptionFailure extends Error {
  readonly name = "PersistentRemoteDaemonAdoptionFailure"

  constructor() {
    super("The persistent remote daemon adoption was refused.")
  }
}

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
  const proveStandingService = async (
    expectedMainPid?: string,
  ): Promise<Readonly<{ mainPid: string }>> => {
    const service = await proveRemoteUserService(input.service, runRemote)
    if (
      expectedMainPid !== undefined &&
      service.mainPid !== expectedMainPid
    ) {
      throw new PersistentRemoteDaemonAdoptionFailure()
    }
    await proveRemoteDaemonProcessReceipt(
      {
        daemon: input.service.daemon,
        ownerUid: input.service.owner.uid,
        mainPid: service.mainPid,
      },
      runRemote,
    )
    await proveActiveGenerationIdentity(
      {
        activeDirectory: input.service.daemon.active.directory,
        ownerUid: input.service.owner.uid,
        expected: input.expectedActiveIdentity,
      },
      runRemote,
    )
    return service
  }

  await proveRemoteUserServicePrerequisites(input.service, runRemote)
  const standing = await proveStandingService()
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
  await proveStandingService(standing.mainPid)
  return standing
}
