/** Snapshot projections at one daemon boundary.
 *
 * The configuration daemon may federate remote snapshots, but its relay arm
 * speaks only for contexts it owns. A remote daemon has one local projection
 * on both arms.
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

type RevisionedSource<T extends { revision: number }> = {
  current(): T
  subscribe(subscriber: (value: T) => void): () => void
}

/** A snapshot source derived from another, re-projected once per upstream
 *  revision so `current()` readers and subscribers share one object. */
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
      ? createInstallationView({
          local,
          /* The reader's read marks reach every merged item (inbox.ts). */
          readMarks: () =>
            new Set(Object.keys(options.documents.current().inbox?.read ?? {})),
        })
      : undefined

  /* Phone routes serve this daemon's local views, pinned only where this
     machine is the one owner. A configuration host asks its installation
     ledger — a remote or ambiguous claim takes no pin — and carries the
     ledger's declaration once it has published one. Before that first
     publication, and on a daemon without a ledger, an owned context is pinned
     to this machine's own id with nothing declared. */
  const ownsContext = (contextId: string): boolean => {
    if (mergedSnapshots === undefined) return true
    const owner = mergedSnapshots.contextOwner(contextId)
    return owner.kind === "machine" && owner.machineId === options.machineId
  }
  const phoneUpdates: SnapshotSource = mergedSnapshots ?? local
  const phone = deriveSnapshotSource(phoneUpdates, (authority) => {
    const snapshot = local.current()
    const machinePins = snapshot.contexts
      .filter((context) => ownsContext(context.id))
      .map(
        (context) =>
          authority.machinePins?.find((pin) => pin.contextId === context.id) ?? {
            contextId: context.id,
            pinned: options.machineId,
            declared: null,
          },
      )
    return { ...snapshot, revision: authority.revision, machinePins }
  })

  return {
    desktop: mergedSnapshots ?? local,
    phone,
    ...(mergedSnapshots === undefined ? {} : { mergedSnapshots }),
  }
}
