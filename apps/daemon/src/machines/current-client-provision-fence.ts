
import type { SshCommandResult } from "./machine-ssh"
import {
  createRemoteUserServicePlan,
  type RemoteUserServicePlan,
} from "./remote-user-service"
import {
  decodeRemoteStateAuthorityProbe,
  remoteStateAuthorityProbeCommand,
  type RemoteStateAuthorityProbe,
} from "./remote-state-authority"

export type CurrentClientProvisionFence = Readonly<{
  authority: RemoteStateAuthorityProbe
  service: RemoteUserServicePlan
}>

export class CurrentClientProvisionFenceFailure extends Error {
  readonly name = "CurrentClientProvisionFenceFailure"

  constructor(cause?: unknown) {
    super("The current client provision fence was refused.", { cause })
  }
}

export const prepareCurrentClientProvisionFence = async (input: {
  readonly remoteUid: string
  readonly remoteHome: string
  readonly machineId: string
  readonly runRemote: (
    argv: readonly string[],
  ) => Promise<SshCommandResult>
  readonly sealStandingLegacyGate: (service: RemoteUserServicePlan) => Promise<void>
}): Promise<CurrentClientProvisionFence> => {
  let service: RemoteUserServicePlan
  try {
    service = createRemoteUserServicePlan(input)
  } catch (error) {
    throw new CurrentClientProvisionFenceFailure(error)
  }
  const observed = await input.runRemote(
    remoteStateAuthorityProbeCommand({
      remoteUid: input.remoteUid,
      legacyStateDirectory: service.daemon.runtimeDirectory,
      persistentStateDirectory: service.daemon.stateDirectory,
    }),
  )
  const authority = decodeRemoteStateAuthorityProbe(
    observed.exitCode,
    observed.stdout,
  )
  if (authority === undefined) {
    throw new CurrentClientProvisionFenceFailure()
  }
  if (authority === "persistent") {
    const prepared = await input.runRemote(service.service.runtimePreparation)
    if (prepared.exitCode !== 0) {
      throw new CurrentClientProvisionFenceFailure()
    }
    await input.sealStandingLegacyGate(service)
    const reconstructed = await input.runRemote(
      service.service.legacyFencePreparation,
    )
    if (reconstructed.exitCode !== 0) {
      throw new CurrentClientProvisionFenceFailure()
    }
  }
  return { authority, service }
}
