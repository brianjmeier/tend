import { createHash } from "node:crypto"

import {
  decodeArtifactGeneration,
  hasExactKeys,
  isRecord,
  type ArtifactGeneration,
} from "../../../../packages/protocol/src/wire-vocabulary"

const digestPattern = /^[0-9a-f]{64}$/
const manifestPattern =
  /^runtime ([0-9a-f]{64})\ndaemon ([0-9a-f]{64})\n$/

type ArtifactFact = Readonly<{
  sha256: string
  bytes: number
}>

export type LinuxArtifactDescriptor = Readonly<{
  version: 1
  runtimeArchive: ArtifactFact
  runtime: ArtifactFact
  daemonBundle: ArtifactFact
  /** Present only when a separately built phone-only entry is packaged. An
   * older two-artifact descriptor cannot authorize a transient phone probe. */
  phoneProbeBundle?: ArtifactFact
}>

export const LINUX_ARTIFACT_DESCRIPTOR_MAX_BYTES = 1024
export const LINUX_RUNTIME_ARCHIVE_MAX_BYTES = 64 * 1024 * 1024
export const LINUX_RUNTIME_MAX_BYTES = 256 * 1024 * 1024
export const LINUX_DAEMON_BUNDLE_MAX_BYTES = 8 * 1024 * 1024
export const LINUX_PHONE_PROBE_BUNDLE_MAX_BYTES = 8 * 1024 * 1024

const decodeArtifactFact = (
  value: unknown,
  maximumBytes: number,
): ArtifactFact | undefined => {
  if (
    !isRecord(value) ||
    !hasExactKeys(value, ["sha256", "bytes"]) ||
    typeof value.sha256 !== "string" ||
    !digestPattern.test(value.sha256) ||
    typeof value.bytes !== "number" ||
    !Number.isSafeInteger(value.bytes) ||
    value.bytes <= 0 ||
    value.bytes > maximumBytes
  ) {
    return undefined
  }
  return { sha256: value.sha256, bytes: value.bytes }
}

const decodeDescriptorValue = (
  value: unknown,
): LinuxArtifactDescriptor | undefined => {
  if (
    !isRecord(value) ||
    !(hasExactKeys(value, [
      "version",
      "runtimeArchive",
      "runtime",
      "daemonBundle",
    ]) || hasExactKeys(value, [
      "version", "runtimeArchive", "runtime", "daemonBundle", "phoneProbeBundle",
    ])) ||
    value.version !== 1
  ) {
    return undefined
  }
  const runtimeArchive = decodeArtifactFact(
    value.runtimeArchive,
    LINUX_RUNTIME_ARCHIVE_MAX_BYTES,
  )
  const runtime = decodeArtifactFact(value.runtime, LINUX_RUNTIME_MAX_BYTES)
  const daemonBundle = decodeArtifactFact(
    value.daemonBundle,
    LINUX_DAEMON_BUNDLE_MAX_BYTES,
  )
  const phoneProbeBundle = value.phoneProbeBundle === undefined ? undefined :
    decodeArtifactFact(value.phoneProbeBundle, LINUX_PHONE_PROBE_BUNDLE_MAX_BYTES)
  return runtimeArchive === undefined ||
    runtime === undefined ||
    daemonBundle === undefined ||
    (value.phoneProbeBundle !== undefined && phoneProbeBundle === undefined)
    ? undefined
    : { version: 1, runtimeArchive, runtime, daemonBundle,
      ...(phoneProbeBundle === undefined ? {} : { phoneProbeBundle }) }
}

const artifactFact = (bytes: Uint8Array): ArtifactFact => ({
  sha256: createHash("sha256").update(bytes).digest("hex"),
  bytes: bytes.byteLength,
})

export const describeLinuxArtifact = (input: {
  readonly runtimeArchive: Uint8Array
  readonly runtime: Uint8Array
  readonly daemonBundle: Uint8Array
  readonly phoneProbeBundle?: Uint8Array
}): LinuxArtifactDescriptor => ({
  version: 1,
  runtimeArchive: artifactFact(input.runtimeArchive),
  runtime: artifactFact(input.runtime),
  daemonBundle: artifactFact(input.daemonBundle),
  ...(input.phoneProbeBundle === undefined ? {} : { phoneProbeBundle: artifactFact(input.phoneProbeBundle) }),
})

export const encodeLinuxArtifactDescriptor = (
  descriptor: LinuxArtifactDescriptor,
): Uint8Array<ArrayBuffer> =>
  new TextEncoder().encode(`${JSON.stringify(descriptor)}\n`)

export const decodeLinuxArtifactDescriptor = (
  bytes: Uint8Array,
): LinuxArtifactDescriptor | undefined => {
  if (
    bytes.byteLength === 0 ||
    bytes.byteLength > LINUX_ARTIFACT_DESCRIPTOR_MAX_BYTES
  ) {
    return undefined
  }
  try {
    return decodeDescriptorValue(
      JSON.parse(
        new TextDecoder("utf-8", { fatal: true }).decode(bytes),
      ) as unknown,
    )
  } catch {
    return undefined
  }
}

export const artifactManifestBytes = (
  runtimeDigest: string,
  bundleDigest: string,
): Uint8Array<ArrayBuffer> => {
  if (!digestPattern.test(runtimeDigest) || !digestPattern.test(bundleDigest)) {
    throw new Error("The Tend artifact generation is invalid.")
  }
  return new TextEncoder().encode(
    `runtime ${runtimeDigest}\ndaemon ${bundleDigest}\n`,
  )
}

/** Derive the opaque deployment identity from the two digests the validated
 * active manifest owns. The manifest's canonical bytes are the preimage, so
 * the transaction record and the running daemon can never use different
 * generation recipes. */
export const deriveArtifactGeneration = (
  runtimeDigest: string,
  bundleDigest: string,
): ArtifactGeneration => {
  const value = createHash("sha256")
    .update(artifactManifestBytes(runtimeDigest, bundleDigest))
    .digest("hex")
  const generation = decodeArtifactGeneration(value)
  if (generation === undefined) {
    throw new Error("The Tend artifact generation is invalid.")
  }
  return generation
}

/** Decode only the exact two-line manifest shape already published by the
 * remote activation transaction. */
export const deriveArtifactGenerationFromManifest = (
  manifest: string,
): ArtifactGeneration | undefined => {
  const match = manifestPattern.exec(manifest)
  if (match === null) return undefined
  return deriveArtifactGeneration(match[1]!, match[2]!)
}
