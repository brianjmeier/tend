/** Typed requests to the descriptor-pinned Linux runtime's fixed phone
 * maintenance allowlist. No SSH argument is executable source. */

import { LINUX_PHONE_PROBE_BUNDLE_MAX_BYTES } from "./artifact-generation"
import { decodeMachineSealBindingRequest, type MachineSealBindingRequest } from "./machine-endpoint"
import { isRouteId } from "../../../../packages/protocol/src/route-relay-wire"

const DIGEST = /^[0-9a-f]{64}$/
const FINGERPRINT = /^[a-z2-7]{32}$/
const UID = /^(0|[1-9][0-9]{0,9})$/
const PRIVATE_PATH = /^\/[A-Za-z0-9_./-]{1,1023}$/
const MODE = "--managed-phone-maintenance-v1"
const safeAbsolute = (path: string): boolean => PRIVATE_PATH.test(path) &&
  !path.split("/").some((part, index) => index > 0 && (part === "" || part === "." || part === ".."))

const runtime = (path: string): string => {
  if (!safeAbsolute(path)) throw new Error("The managed phone maintenance runtime was refused.")
  return path
}

export const PHONE_PROBE_ARTIFACT_PROVED = "tend-phone-probe-artifact-v1\n"
export const PHONE_FILES_PROVED = "phone-files-proved-v1\n"

export const phoneProbeArtifactProofCommand = (input: {
  readonly runtimePath: string
  readonly activeDirectory: string
  readonly ownerUid: string
  readonly digest: string
  readonly bytes: number
}): readonly string[] => {
  if (!safeAbsolute(input.activeDirectory) || !input.activeDirectory.endsWith("/active") ||
      !UID.test(input.ownerUid) || !DIGEST.test(input.digest) ||
      !Number.isSafeInteger(input.bytes) || input.bytes <= 0 ||
      input.bytes > LINUX_PHONE_PROBE_BUNDLE_MAX_BYTES) {
    throw new Error("The phone-only probe artifact proof was refused.")
  }
  return [runtime(input.runtimePath), MODE, "probe-artifact", input.activeDirectory,
    input.ownerUid, input.digest, String(input.bytes)]
}

/** The phone-only process has a distinct private control socket. The fixed
 * operation checks socket custody and returns bounded JSON for the caller's
 * exact marker/binding comparison. */
export const transientPhoneBindingReadCommand = (input: {
  readonly runtimePath: string
  readonly runtimeDirectory: string
  readonly controlSocketPath: string
  readonly request: MachineSealBindingRequest
}): readonly string[] => {
  const prefix = `${input.runtimeDirectory}/phone-probe-`
  if (!safeAbsolute(input.runtimeDirectory) ||
      !input.controlSocketPath.startsWith(prefix) ||
      !/^[0-9a-f]{32}[.]sock$/.test(input.controlSocketPath.slice(prefix.length)) ||
      decodeMachineSealBindingRequest(input.request) === undefined) {
    throw new Error("The transient binding read was refused.")
  }
  return [runtime(input.runtimePath), MODE, "transient-binding", input.controlSocketPath,
    JSON.stringify(input.request)]
}

/** A persistent daemon restarted under the marker may host stations but
 * must refuse the machine phone binding until exact marker clearance. */
export const inertPersistentBindingProofCommand = (input: {
  readonly runtimePath: string
  readonly socketPath: string
  readonly request: MachineSealBindingRequest
}): readonly string[] => {
  if (!safeAbsolute(input.socketPath) || decodeMachineSealBindingRequest(input.request) === undefined) {
    throw new Error("The inert persistent phone binding proof was refused.")
  }
  return [runtime(input.runtimePath), MODE, "inert-binding", input.socketPath,
    JSON.stringify(input.request)]
}

/** A pending saved pin with no marker is retried only after these standing
 * owner-private phone files and the seal fingerprint have been proved.
 * Nothing is published or replaced by this operation. */
type PinnedPhoneFileInput = Readonly<{
  readonly runtimePath: string
  readonly stateDirectory: string
  readonly ownerUid: string
  readonly fingerprint: string
  readonly gateway: string
  readonly relay: string
  readonly route: string
}>

export const publishedPhoneFilesProofCommand = (
  input: PinnedPhoneFileInput,
): Readonly<{ argv: readonly string[]; stdin: string }> => {
  if (!safeAbsolute(input.stateDirectory) || !input.stateDirectory.endsWith("/state") ||
      !UID.test(input.ownerUid) || !FINGERPRINT.test(input.fingerprint) ||
      Buffer.byteLength(input.gateway) > 1_048_576 || Buffer.byteLength(input.relay) > 4_096 ||
      !isRouteId(input.route)) {
    throw new Error("The standing machine phone file proof was refused.")
  }
  return {
    argv: [runtime(input.runtimePath), MODE, "phone-files-prove", input.stateDirectory,
      input.ownerUid, input.fingerprint],
    stdin: JSON.stringify({ gateway: input.gateway, relay: input.relay, route: input.route }),
  }
}
