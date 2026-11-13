
import {
  projectSnapshot,
  type StateDocument,
  type WireSnapshot,
} from "./state-document"
import type { SnapshotSource } from "../../../../packages/protocol/src/snapshot-merge"
import {
  createInstallationView,
  type InstallationViewController,
} from "../../../../packages/protocol/src/installation-view"

export type StateDocumentSource = {
  current(): StateDocument
  subscribe(subscriber: (document: StateDocument) => void): () => void
}

type RevisionedSource<T extends { revision: number }> = {
  current(): T
  subscribe(subscriber: (value: T) => void): () => void
}

const deriveSnapshotSource = <Upstream extends { revision: number }>(
  upstream: RevisionedSource<Upstream>,
  project: (value: Upstream) => WireSnapshot,
): SnapshotSource => {
  let projectedRevision = -1
  let projectedSnapshot: WireSnapshot | undefined
  const snapshotFor = (value: Upstream): WireSnapshot => {
    if (
      value.revision !== projectedRevision ||
      projectedSnapshot === undefined
    ) {
      projectedSnapshot = project(value)
      projectedRevision = value.revision
    }
    return projectedSnapshot
  }

  return {
    current: () => snapshotFor(upstream.current()),
    subscribe: (subscriber) =>
      upstream.subscribe((value) => subscriber(snapshotFor(value))),
  }
}

export const createStateSnapshotSource = (
  documents: StateDocumentSource,
): SnapshotSource => deriveSnapshotSource(documents, projectSnapshot)

export type DaemonSnapshotProjections = {
  readonly desktop: SnapshotSource
  readonly phone: SnapshotSource
  readonly mergedSnapshots?: InstallationViewController
}

export const createDaemonSnapshotProjections = (options: {
  readonly machineId: string
  readonly documents: StateDocumentSource
}): DaemonSnapshotProjections => {
  const local = createStateSnapshotSource(options.documents)
  const mergedSnapshots =
    options.machineId === "local"
      ? createInstallationView({ local })
      : undefined

  const ownsStation = (stationId: string): boolean => {
    if (mergedSnapshots === undefined) return true
    const owner = mergedSnapshots.stationOwner(stationId)
    return owner.kind === "machine" && owner.machineId === options.machineId
  }
  const phoneUpdates: SnapshotSource = mergedSnapshots ?? local
  const phone = deriveSnapshotSource(phoneUpdates, (authority) => {
    const snapshot = local.current()
    const machinePins = snapshot.stations
      .filter((station) => ownsStation(station.id))
      .map(
        (station) =>
          authority.machinePins?.find((pin) => pin.stationId === station.id) ?? {
            stationId: station.id,
            machineId: options.machineId,
            isThisMachine: true,
            pinned: options.machineId,
            declared: null,
          },
      )
    const machineUpdates = mergedSnapshots?.updatingMachines() ?? []
    const machinesOutOfReach = mergedSnapshots?.machinesOutOfReach() ?? []
    return {
      ...snapshot,
      revision: authority.revision,
      machinePins,
      ...(machineUpdates.length === 0 ? {} : { machineUpdates }),
      ...(machinesOutOfReach.length === 0 ? {} : { machinesOutOfReach }),
    }
  })

  return {
    desktop: mergedSnapshots ?? local,
    phone,
    ...(mergedSnapshots === undefined ? {} : { mergedSnapshots }),
  }
}
