/** The oldest Bun the suite runs on: every workflow pins it, and an older one
 *  lacks APIs the tree relies on (1.3.2 has no CompressionStream), which
 *  surfaces as unrelated timeouts rather than as a missing global. */
export const MINIMUM_BUN_VERSION = "1.4.2"

/** A prerelease of a version counts as that version: a 1.4.2 canary runs. */
const releaseOf = (version: string): string => version.split(/[-+]/)[0]!

export const bunVersionRefusal = (version: string): string | undefined =>
  Bun.semver.order(releaseOf(version), MINIMUM_BUN_VERSION) < 0
    ? `bun ${version} is older than ${MINIMUM_BUN_VERSION}, the version CI pins; run the suite on ${MINIMUM_BUN_VERSION} or newer`
    : undefined
