import { MAXIMUM_RECENT_STATION_VIEWS } from "../../../../packages/protocol/src/station-view-surface"

/** Keep recent immutable view versions and any older version still active or
 * ready to publish. The caller owns when to replace its history with this. */
export const keepRecentStationViews = <T extends { fingerprint: string }>(
  versions: readonly T[],
  standing: readonly (string | undefined)[],
): T[] => {
  if (versions.length <= MAXIMUM_RECENT_STATION_VIEWS) return [...versions]
  const retained = new Set(versions.slice(-MAXIMUM_RECENT_STATION_VIEWS))
  for (const fingerprint of standing) {
    if (fingerprint === undefined) continue
    const version = versions.find((candidate) => candidate.fingerprint === fingerprint)
    if (version !== undefined) retained.add(version)
  }
  return versions.filter((version) => retained.has(version))
}
