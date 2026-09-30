/** One installation's runtime-neutral board and ownership view.
 *
 * Snapshot federation and mutation targeting must agree about ambiguity.
 * Callers therefore resolve an owner in one operation instead of checking a
 * collision and looking up a machine through separate interfaces.
 */

import {
  createSnapshotMerger,
  type SnapshotMerger,
  type SnapshotSource,
} from "../state/snapshot-merge"

export type InstallationOwner =
  | { readonly kind: "machine"; readonly machineId: string }
  | { readonly kind: "ambiguous" }
  | { readonly kind: "unknown" }

export type InstallationView = SnapshotSource & {
  stationOwner(stationId: string): InstallationOwner
  sessionOwner(sessionId: string): InstallationOwner
}

export type InstallationViewController = SnapshotMerger & InstallationView

const resolveOwner = (
  ambiguous: boolean,
  machineId: string | undefined,
): InstallationOwner => {
  if (ambiguous) return { kind: "ambiguous" }
  return machineId === undefined
    ? { kind: "unknown" }
    : { kind: "machine", machineId }
}

export const createInstallationView = (options: {
  readonly local: SnapshotSource
}): InstallationViewController => {
  const snapshots = createSnapshotMerger(options)
  return Object.assign(snapshots, {
    stationOwner: (stationId: string) =>
      resolveOwner(
        snapshots.stationIsAmbiguous(stationId),
        snapshots.machineForStation(stationId),
      ),
    sessionOwner: (sessionId: string) =>
      resolveOwner(
        snapshots.sessionIsAmbiguous(sessionId),
        snapshots.machineForSession(sessionId),
      ),
  })
}
