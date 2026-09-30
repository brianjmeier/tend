/**
 * One writer owns the state document (§5).
 *
 * Every verb from every caller — a station closure in-process, an agent or
 * the app over the wire — becomes an update queued here, applied strictly in
 * arrival order. Monotonic revisions and immutable snapshots fall out of the
 * queue: the writer bumps the revision itself (an update cannot fake one),
 * deep-freezes what it applied, and only then lets the next update run.
 *
 * A write's promise resolves on accept, and accept means *committed*: the
 * applied document is on disk in the state directory before the caller hears
 * yes. Persistence syncs a private temporary file, atomically replaces the
 * document, then syncs its directory, keeping the last three accepted
 * documents beside it (`state-document-store.ts`). An unconfirmed
 * replacement fences the writer until it is reopened. A replacement daemon
 * restores the newest decodable document — versioned and migrated by
 * `state-document-version.ts`, anything undecodable set aside and logged —
 * so the board survives retirement, draws included.
 *
 * Updates are synchronous pure functions. Anything that needs to wait — a
 * terminal spawn, an action body — waits *outside* the writer and enters only
 * when it has something to say. That is what keeps "applied in order" a fact
 * about this queue rather than a promise about the whole daemon.
 *
 * The values an update returns become the writer's own: they are frozen in
 * place and kept. Callers hand over copies they will not touch again — the
 * verb layer normalizes payloads at its boundary — and a caller that keeps a
 * reference finds it frozen, which is the misuse surfacing loudly.
 */

import { lstat, mkdir } from "node:fs/promises"

import { TEND_BUILD_ID } from "../../../../packages/protocol/src/wire-vocabulary"
import { daemonLog } from "../runtime/daemon-log"
import type { DaemonScope } from "../runtime/daemon-runtime"
import { createDurableDocument } from "./durable-document"

import {
  emptyStateDocument,
  projectStation,
  requestCountsOf,
  sameVisibleStation,
  type StationRecord,
  type StateDocument,
} from "./state-document"
import { reporterOf, type Report } from "../runtime/report"
import {
  openStateDocumentFile,
  saveStateDocumentFile,
  type StateDocumentLog,
} from "./state-document-store"

export { STATE_DOCUMENT_FILENAME } from "./state-document-store"

export type StateUpdate = (document: StateDocument) => StateDocument

export type ConditionalStateUpdate = (
  document: StateDocument,
) => StateDocument | undefined

export type StateWriter = {
  /** The latest committed document. Immutable — hold it as long as you like. */
  current(): StateDocument
  /** Queue an update; resolves with the applied document once it is on disk. */
  write(
    update: StateUpdate,
    /** Synchronous host-state handoff after persistence/current update and
     *  before snapshot subscribers observe the commit. Must not throw. */
    beforePublish?: () => void,
  ): Promise<StateDocument>
  /** Queue a conditional update. Returning undefined decides, against the
   *  serialized current document, that no commit or revision is needed. */
  writeIfChanged(
    update: ConditionalStateUpdate,
    beforePublish?: () => void,
  ): Promise<StateDocument>
  /** Hear every committed document, in order. Returns the unsubscribe. */
  subscribe(listener: (document: StateDocument) => void): () => void
  /** Finish the queued work and stop accepting writes. */
  close(): Promise<void>
}

const deepFreeze = <T>(value: T): T => {
  if (typeof value === "object" && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value)
    for (const property of Object.values(value)) {
      deepFreeze(property)
    }
  }
  return value
}

/** Stamp only changes the board can observe. Callers may replace private
 *  launch, token, or terminal custody without perturbing station recency.
 *  What the board observes of a station is its snapshot projection, request
 *  counts included (SDK-08): a request arriving at, or answered by, a local
 *  station moves it in "Recently updated" as it does a remote one. */
const stampUpdatedStations = (
  previous: StateDocument,
  next: StateDocument,
  nextRevision: number,
): StationRecord[] => {
  const previousById = new Map(previous.stations.map((station) => [station.id, station]))
  const requestsMoved = previous.requests !== next.requests
  const previousCounts = requestsMoved ? requestCountsOf(previous) : undefined
  const nextCounts = requestsMoved ? requestCountsOf(next) : undefined
  const countsMoved = (stationId: string): boolean => {
    if (previousCounts === undefined || nextCounts === undefined) return false
    const before = previousCounts.get(stationId)
    const after = nextCounts.get(stationId)
    return before?.waiting !== after?.waiting || before?.asked !== after?.asked
  }
  return next.stations.map((station) => {
    const standing = previousById.get(station.id)
    const moved = countsMoved(station.id)
    if (standing === station && !moved) return station
    const changed =
      standing === undefined ||
      moved ||
      !sameVisibleStation(projectStation(standing), projectStation(station))
    return {
      ...station,
      updatedRevision: changed ? nextRevision : standing.updatedRevision,
    }
  })
}

/** The private state directory, created if absent and refused if it is
 *  anything but the daemon's own 0700 directory. Bootstrap calls this
 *  before it claims the daemon lock that lives inside it; the writer calls
 *  it again at open, which is idempotent. Neither touches a document. */
export const prepareStateDirectory = async (path: string): Promise<void> => {
  await mkdir(path, { recursive: true, mode: 0o700 })
  const standing = await lstat(path)
  const uid = process.getuid?.()
  if (
    !standing.isDirectory() ||
    (standing.mode & 0o777) !== 0o700 ||
    (uid !== undefined && standing.uid !== uid)
  ) {
    throw new Error("The Tend state directory is not private.")
  }
}

export const openStateWriter = async (options: {
  scope: DaemonScope
  stateDirectory: string
  /** Test seam for a fatal in-process publication handoff defect. Production
   *  rethrows it on the next microtask after publishing the accepted state. */
  onPublicationFailure?: (error: unknown) => void
  /** The build recorded in every file this writer commits; the one this
   *  process runs unless a test says otherwise. */
  buildId?: string
  /** The clock a migration stamps first sightings with and a quarantined
   *  file is named by. */
  now?: () => number
  /** Where refusals, quarantines and migrations are spoken; the daemon's
   *  own sink unless a test listens. */
  log?: StateDocumentLog
  /** Where a failure with no caller left to reject into (a broken
   *  subscriber) is spoken; the daemon log unless the owner hands in its own. */
  report?: Report
}): Promise<StateWriter> => {
  const report = reporterOf(options.report)
  const buildId = options.buildId ?? TEND_BUILD_ID
  const now = options.now ?? Date.now
  const log = options.log ?? daemonLog

  await prepareStateDirectory(options.stateDirectory)

  const opened = await openStateDocumentFile({
    stateDirectory: options.stateDirectory,
    buildId,
    now,
    log,
    emptyDocument: emptyStateDocument,
  })

  const listeners = new Set<(document: StateDocument) => void>()
  let closed = false
  const scope = options.scope.child(undefined, async () => {
    await durable.close()
    closed = true
    listeners.clear()
  })
  const durable = createDurableDocument({
    scope,
    initial: deepFreeze(opened.document),
    save: (document) => saveStateDocumentFile({
      stateDirectory: options.stateDirectory,
      document,
      buildId,
      log,
    }),
  })

  const reportPublicationFailure = (failure: unknown): void => {
    try {
      if (options.onPublicationFailure !== undefined) {
        options.onPublicationFailure(failure)
      } else {
        queueMicrotask(() => {
          throw failure
        })
      }
    } catch (reportingFailure) {
      /* Even a broken injected fatal sink cannot turn an accepted document
         back into a rejected write. Keep the sink failure fatal, but late. */
      queueMicrotask(() => {
        throw reportingFailure
      })
    }
  }

  const queueUpdate = (
    update: ConditionalStateUpdate,
    beforePublish?: () => void,
  ): Promise<StateDocument> => {
    return durable.update((current) => {
      const updated = update(current)
      if (updated === undefined) return undefined
      const nextRevision = current.revision + 1
      return deepFreeze({
        ...updated,
        revision: nextRevision,
        stations: stampUpdatedStations(current, updated, nextRevision),
      })
    }, (next) => {
      let publicationFailed = false
      let publicationFailure: unknown
      try {
        beforePublish?.()
      } catch (error) {
        publicationFailed = true
        publicationFailure = error
      }
      for (const listener of listeners) {
        try {
          listener(next)
        } catch (error) {
          /* The write is committed; one broken subscriber must neither
             reject an accepted verb nor starve the listeners after it.
             Loud, not silent — this names a bug in whoever subscribed. */
          report("[tend] a state subscriber failed:", error)
        }
      }
      if (publicationFailed) {
        reportPublicationFailure(publicationFailure)
      }
    })
  }

  /* Whatever opening changed — a migration, a boot from a kept generation,
     a quarantine that left nothing — is committed now, under this build's
     version, so the next boot reads the current file as itself and a first
     sighting is stamped exactly once. Nobody subscribes yet. */
  if (opened.migrations.length > 0 || opened.generation > 0 || opened.quarantined.length > 0) {
    await queueUpdate((current) => current)
  }

  return {
    current: durable.current,
    /* One queue behind both faces: the StateWriter type is what keeps
       `write`'s callback total — only `writeIfChanged` may answer undefined. */
    write: queueUpdate,
    writeIfChanged: queueUpdate,
    subscribe: (listener) => {
      if (closed) return () => {}
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    close: () => scope.close(),
  }
}
