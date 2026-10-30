import type { SnapshotSource } from "../../../../packages/protocol/src/snapshot-merge"

type Snapshot = ReturnType<SnapshotSource["current"]>

export const agentToolSourcesOf = (stations: Snapshot["stations"]): string =>
  JSON.stringify(stations.map((station) =>
    [station.id, station.actions ?? null, station.actionsFingerprint ?? null, station.frame?.kind ?? null, station.view?.fingerprint ?? null]))

const agentActionSourcesOf = (stations: Snapshot["stations"]): string =>
  JSON.stringify(stations.map((station) => [station.id, station.actions ?? null, station.actionsFingerprint ?? null]))

export const agentToolInputsOf = (io: {
  readonly surfaceOf: (sessionId: string) => string | undefined
  readonly actionToolsRevision: () => string
  readonly snapshots: SnapshotSource
}): ((sessionId: string) => string | undefined) => {
  const stationSourcesSeen = new WeakMap<Snapshot, string>()
  const stationSourcesOf = (snapshot: Snapshot): string => {
    const seen = stationSourcesSeen.get(snapshot)
    if (seen !== undefined) return seen
    const sources = agentActionSourcesOf(snapshot.stations)
    stationSourcesSeen.set(snapshot, sources)
    return sources
  }
  return (sessionId) => {
    const surface = io.surfaceOf(sessionId)
    if (surface === undefined) return undefined
    return `${surface}\n${io.actionToolsRevision()}\n${stationSourcesOf(io.snapshots.current())}`
  }
}

export const hostedAgentToolInputs = (
  surfaceOf: (sessionId: string) => string | undefined,
  actionToolsRevision: () => string,
): ((sessionId: string) => string | undefined) => (sessionId) => {
  const surface = surfaceOf(sessionId)
  return surface === undefined ? undefined : `${surface}\n${actionToolsRevision()}`
}
