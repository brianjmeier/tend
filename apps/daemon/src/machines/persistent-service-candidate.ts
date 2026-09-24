/** Stage an inert persistent user service from an exact, healthy transient
 * active pair. Shared by maintenance and ordinary managed setup; it neither
 * stops the transient daemon nor publishes a phone endpoint credential. */

import type { LinuxArtifactDescriptor } from "./artifact-generation"
import type { SshCommandResult } from "./machine-ssh"
import type { RemoteDaemonPlan } from "./remote-daemon-plan"
import {
  preparePersistentRemoteRootCommand,
  publishPersistentActiveCommand,
} from "./remote-maintenance-commands"
import {
  proveRemoteUserServicePrerequisites,
  remoteUserServiceInstallCommand,
  type RemoteUserServicePlan,
} from "./remote-user-service"

export const preparePersistentServiceCandidate = async (input: {
  readonly source: RemoteDaemonPlan
  readonly service: RemoteUserServicePlan
  readonly ownerUid: string
  readonly descriptor: LinuxArtifactDescriptor
  readonly token: () => string
  readonly runRemote: (argv: readonly string[], options?: { readonly stdin: string }) => Promise<SshCommandResult>
}): Promise<void> => {
  const requireSuccess = async (argv: readonly string[], stdin?: string) => {
    const result = await input.runRemote(argv, stdin === undefined ? undefined : { stdin })
    if (result.exitCode !== 0) throw new Error(result.stderr.trim() || "The persistent candidate was refused.")
  }
  await requireSuccess(preparePersistentRemoteRootCommand({ daemon: input.service.daemon, ownerUid: input.ownerUid }))
  await requireSuccess(publishPersistentActiveCommand({
    source: input.source,
    target: input.service.daemon,
    ownerUid: input.ownerUid,
    descriptor: input.descriptor,
    token: input.token(),
  }))
  await requireSuccess(remoteUserServiceInstallCommand(input.service, input.token()), input.service.service.unitText)
  await requireSuccess(input.service.lifecycle.daemonReload)
  await requireSuccess(input.service.lifecycle.enable)
  await proveRemoteUserServicePrerequisites(input.service, argv => input.runRemote(argv))
}
