import { MINIMUM_BUN_VERSION } from "../apps/install/src/minimum-bun";

const releaseOf = (version: string): string => version.split(/[-+]/)[0]!;

export const meetsMinimumBun = (version: string): boolean =>
  Bun.semver.order(releaseOf(version), MINIMUM_BUN_VERSION) >= 0;

export const bunVersionRefusal = (version: string): string | undefined =>
  meetsMinimumBun(version)
    ? undefined
    : `bun ${version} is older than ${MINIMUM_BUN_VERSION}, the version CI pins; run with \`mise exec -- ...\` or use \`bun run verify\` / \`bun run test\``;
