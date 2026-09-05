import { isAbsolute } from "node:path"

import {
  artifactManifestBytes,
  deriveArtifactGenerationFromManifest,
} from "./artifact-generation"
import { readStableRegularFile } from "../state/stable-regular-file"
import type { ArtifactGeneration } from "../../../../packages/protocol/src/wire-vocabulary"

const canonicalManifestBytes = artifactManifestBytes(
  "0".repeat(64),
  "0".repeat(64),
).byteLength

const invalidManifest = (): Error =>
  new Error("The remote Tend artifact manifest is invalid.")

/** Capture the active generation before the remote daemon publishes anything.
 * Only the opaque generation escapes this function; the opened manifest and
 * its small byte buffer are released when capture returns. */
export const captureRemoteArtifactGeneration = async (
  path: string,
): Promise<ArtifactGeneration> => {
  const uid = process.getuid?.()
  if (!isAbsolute(path) || uid === undefined) throw invalidManifest()
  const bytes = await readStableRegularFile({
    path,
    maximumSize: canonicalManifestBytes,
    accepts: (metadata) =>
      metadata.size === canonicalManifestBytes &&
      metadata.uid === uid &&
      (metadata.mode & 0o777) === 0o600,
    refused: invalidManifest,
  })
  let manifest: string
  try {
    manifest = new TextDecoder("utf-8", { fatal: true }).decode(bytes)
  } catch {
    throw invalidManifest()
  }
  const generation = deriveArtifactGenerationFromManifest(manifest)
  if (generation === undefined) throw invalidManifest()
  return generation
}
