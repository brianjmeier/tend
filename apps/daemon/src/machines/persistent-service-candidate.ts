/** Stage an inert persistent user service from an exact, healthy transient
 * active pair. Shared by maintenance and ordinary managed setup; it neither
 * stops the transient daemon nor publishes a phone endpoint credential. */

import { createHash } from "node:crypto"

import { LINUX_PHONE_PROBE_BUNDLE_MAX_BYTES, type LinuxArtifactDescriptor } from "./artifact-generation"
import type { SshCommandResult } from "./machine-ssh"
import type { RemoteDaemonPlan } from "./remote-daemon-plan"
import {
  preparePersistentRemoteRootCommand,
  publishPrivateRemoteFileCommand,
  publishPersistentActiveCommand,
} from "./remote-maintenance-commands"
import {
  proveRemoteUserServicePrerequisites,
  remoteUserServiceInstallCommand,
  type RemoteUserServicePlan,
} from "./remote-user-service"

const persistentPhoneProbeSource = (descriptor: LinuxArtifactDescriptor, probeBytes: Uint8Array<ArrayBuffer> | undefined): string | undefined => {
  const probeFact = descriptor.phoneProbeBundle
  if ((probeFact === undefined) !== (probeBytes === undefined)) {
    throw new Error("The phone-only probe bundle does not match its Linux descriptor.")
  }
  let probeSource: string | undefined
  if (probeFact !== undefined && probeBytes !== undefined) {
    if (probeBytes.byteLength !== probeFact.bytes ||
        probeBytes.byteLength === 0 || probeBytes.byteLength > LINUX_PHONE_PROBE_BUNDLE_MAX_BYTES ||
        createHash("sha256").update(probeBytes).digest("hex") !== probeFact.sha256) {
      throw new Error("The phone-only probe bundle does not match its Linux descriptor.")
    }
    try { probeSource = new TextDecoder("utf-8", { fatal: true }).decode(probeBytes) }
    catch { throw new Error("The phone-only probe bundle is not UTF-8 source.") }
    /* The private SSH publisher takes text. A BOM or another non-roundtrip
     * decoding must not silently publish bytes other than the descriptor's. */
    const publishedBytes = new TextEncoder().encode(probeSource)
    if (publishedBytes.byteLength !== probeBytes.byteLength ||
        createHash("sha256").update(publishedBytes).digest("hex") !== probeFact.sha256) {
      throw new Error("The phone-only probe bundle changes when encoded for publication.")
    }
  }
  return probeSource
}

export const publishPersistentPhoneProbeArtifact = async (input: {
  readonly service: RemoteUserServicePlan
  readonly ownerUid: string
  readonly descriptor: LinuxArtifactDescriptor
  readonly phoneProbeBundle?: Uint8Array<ArrayBuffer>
  readonly token: () => string
  readonly runRemote: (argv: readonly string[], options?: { readonly stdin: string }) => Promise<SshCommandResult>
}): Promise<void> => {
  const source = persistentPhoneProbeSource(input.descriptor, input.phoneProbeBundle)
  if (source === undefined) return
  const publication = publishPrivateRemoteFileCommand({
    path: `${input.service.daemon.active.directory}/phone-probe.mjs`, ownerUid: input.ownerUid,
    contents: source, token: input.token(),
  })
  const result = await input.runRemote(publication.argv, { stdin: publication.stdin })
  if (result.exitCode !== 0) throw new Error("The persistent phone-only probe artifact could not be published.")
}

export const preparePersistentServiceCandidate = async (input: {
  readonly source: RemoteDaemonPlan
  readonly service: RemoteUserServicePlan
  readonly ownerUid: string
  readonly descriptor: LinuxArtifactDescriptor
  /** Separately built phone-only entry. Required exactly when the validated
   * descriptor names it; never substitute the full daemon bundle. */
  readonly phoneProbeBundle?: Uint8Array<ArrayBuffer>
  readonly token: () => string
  readonly runRemote: (argv: readonly string[], options?: { readonly stdin: string }) => Promise<SshCommandResult>
}): Promise<void> => {
  const probeSource = persistentPhoneProbeSource(input.descriptor, input.phoneProbeBundle)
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
  if (probeSource !== undefined) {
    const publication = publishPrivateRemoteFileCommand({
      path: `${input.service.daemon.active.directory}/phone-probe.mjs`,
      ownerUid: input.ownerUid,
      contents: probeSource,
      token: input.token(),
    })
    await requireSuccess(publication.argv, publication.stdin)
  }
  await requireSuccess(remoteUserServiceInstallCommand(input.service, input.token(), { replacing: "nothing", reloadManager: false }), input.service.service.unitText)
  await requireSuccess(input.service.lifecycle.daemonReload)
  await requireSuccess(input.service.lifecycle.enable)
  await proveRemoteUserServicePrerequisites(input.service, argv => input.runRemote(argv))
}
