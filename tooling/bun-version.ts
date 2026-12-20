export const MINIMUM_BUN_VERSION = "1.5.0";

const releaseOf = (version: string): string => version.split(/[-+]/)[0]!;

export const bunVersionRefusal = (version: string): string | undefined =>
  Bun.semver.order(releaseOf(version), MINIMUM_BUN_VERSION) < 0
    ? `bun ${version} is older than ${MINIMUM_BUN_VERSION}, the version CI pins; run the suite on ${MINIMUM_BUN_VERSION} or newer`
    : undefined;
