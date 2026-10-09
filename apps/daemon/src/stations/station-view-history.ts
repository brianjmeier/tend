export const keepRecentStationViews = <T extends { fingerprint: string }>(
  versions: readonly T[],
  standing: readonly (string | undefined)[],
  recent: number,
): T[] => {
  if (versions.length <= recent) return [...versions]
  const retained = new Set(versions.slice(-recent))
  for (const fingerprint of standing) {
    if (fingerprint === undefined) continue
    const version = versions.find((candidate) => candidate.fingerprint === fingerprint)
    if (version !== undefined) retained.add(version)
  }
  return versions.filter((version) => retained.has(version))
}
