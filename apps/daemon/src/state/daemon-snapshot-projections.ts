/** Snapshot projections at one daemon boundary.
 *
 * A Mac desktop may federate remote snapshots, but its relay arm speaks only
 * for contexts the Mac owns. A devbox has one local projection on both arms.
 */

import {
  projectSnapshot,
  type StateDocument,
  type WireSnapshot,
} from "./state-document"
import type { SnapshotSource } from "./snapshot-merge"
import {
  createInstallationView,
  type InstallationViewController,
} from "../bootstrap/installation-view"

export type StateDocumentSource = {
  current(): StateDocument
  subscribe(subscriber: (document: StateDocument) => void): () => void
}

export const createStateSnapshotSource = (
  documents: StateDocumentSource,
): SnapshotSource => {
  let projectedRevision = -1
  let projectedSnapshot: WireSnapshot | undefined
  const snapshotFor = (document: StateDocument): WireSnapshot => {
    if (
      document.revision !== projectedRevision ||
      projectedSnapshot === undefined
    ) {
      projectedSnapshot = projectSnapshot(document)
      projectedRevision = document.revision
    }
    return projectedSnapshot
  }

  return {
    current: () => snapshotFor(documents.current()),
    subscribe: (subscriber) =>
      documents.subscribe((document) => subscriber(snapshotFor(document))),
  }
}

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
      ? createInstallationView({
          local,
          /* The reader's read marks reach every merged item (inbox.ts). */
          readMarks: () =>
            new Set(Object.keys(options.documents.current().inbox?.read ?? {})),
        })
      : undefined

  return {
    desktop: mergedSnapshots ?? local,
    phone: local,
    ...(mergedSnapshots === undefined ? {} : { mergedSnapshots }),
  }
}
