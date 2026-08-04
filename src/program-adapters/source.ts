/** Internal source custody for program adapters Tend carries in its daemon. */

import { readRepositorySource } from "../read-source.macro" with { type: "macro" }

const pi = Object.freeze(
  readRepositorySource("src/program-adapters/pi-extension.ts"),
)

export const INTERNAL_PROGRAM_ADAPTER_SOURCES = Object.freeze({ pi })

/**
 * A daemon-start assertion makes the embedded bytes a live sidecar dependency,
 * not an accessor a bundler may discard as unused.
 */
export const assertEmbeddedProgramAdapterSources = () => {
  if (
    !pi.source.includes("TEND_PI_PROGRAM_ADAPTER_V1") ||
    !pi.source.includes("export default createTendPiExtension()")
  ) {
    throw new Error("The embedded Pi program adapter source is unavailable.")
  }
  return INTERNAL_PROGRAM_ADAPTER_SOURCES
}
