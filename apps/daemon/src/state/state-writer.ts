
import { lstat, mkdir } from "node:fs/promises"

import { TEND_BUILD_ID } from "../../../../packages/protocol/src/wire-vocabulary"
import { daemonLog } from "../runtime/daemon-log"
import { UNWATCHED, type MainThreadWatch } from "../runtime/main-thread-watch"
import type { DaemonScope } from "../runtime/daemon-runtime"
import { NODE_SESSION_DISK, sessionFilesIn, type SessionFileKeep, type SessionFileReads } from "./session-files"
import { createDurableDocument } from "./durable-document"
import { tendiesOfRole, tendyIn } from "./tendies"

import {
  emptyStateDocument,
  expectTendiesHeld,
  projectStation,
  requestCountsOf,
  sameVisibleStation,
  type RequestRecord,
  type SessionRecord,
  type StationRecord,
  type StateDocument,
} from "./state-document"
import { reporterOf, type Report } from "../runtime/report"
import { OwnerFileCommitUncertainError } from "./owner-file"
import { openStateDocumentStore, type StateDocumentLog } from "./state-document-store"
import { withSettledMailKept } from "./mail-tail"
import { withArchivedAsksClosed } from "./archived-asks"

export { STATE_DOCUMENT_FILENAME } from "./state-document-store"

export type StateUpdate = (document: StateDocument) => StateDocument

export type ConditionalStateUpdate = (
  document: StateDocument,
) => StateDocument | undefined

export type StateChange = {
  readonly document: StateDocument
  readonly keeps: readonly SessionFileKeep[]
}

export type StateWriter = {
  readonly files: SessionFileReads
  current(): StateDocument
  change(
    update: (document: StateDocument) => StateChange | undefined,
    beforePublish?: () => void,
  ): Promise<StateDocument>
  write(
    update: StateUpdate,
    beforePublish?: () => void,
  ): Promise<StateDocument>
  writeIfChanged(
    update: ConditionalStateUpdate,
    beforePublish?: () => void,
  ): Promise<StateDocument>
  subscribe(listener: (document: StateDocument) => void): () => void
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

/** The stations that read a pending request whose progress note changed:
 *  the one it is addressed to, and its sender — a station, or the station
 *  holding the session that opened it. */
const progressedStations = (previous: StateDocument, next: StateDocument): Set<string> => {
  const before = new Map(previous.requests.map((request) => [request.id, request.outcome]))
  const isProgressed = ({ id, outcome }: RequestRecord): boolean => {
    const standing = before.get(id)
    return standing?.state === "pending" && outcome.state === "pending" && standing.progress !== outcome.progress
  }
  const senderOf = ({ from }: RequestRecord): string | undefined => {
    if (from.kind === "station") return from.stationId
    if (from.kind === "agent") return tendyIn(next, from.sessionId)?.stationId
    return undefined
  }
  return new Set(next.requests.filter(isProgressed).flatMap((request) => [request.to, senderOf(request)].filter((id) => id !== undefined)))
}

const sameTendies = (left: readonly SessionRecord[], right: readonly SessionRecord[]): boolean =>
  left.length === right.length && left.every((session, index) => session === right[index])

const stampUpdatedStations = (
  previous: StateDocument,
  next: StateDocument,
  nextRevision: number,
): StationRecord[] => {
  const previousById = new Map(previous.stations.map((station) => [station.id, station]))
  const requestsMoved = previous.requests !== next.requests
  const previousCounts = requestsMoved ? requestCountsOf(previous) : undefined
  const nextCounts = requestsMoved ? requestCountsOf(next) : undefined
  const progressed = requestsMoved ? progressedStations(previous, next) : new Set<string>()
  const countsMoved = (stationId: string): boolean => {
    if (previousCounts === undefined || nextCounts === undefined) return false
    const before = previousCounts.get(stationId)
    const after = nextCounts.get(stationId)
    return before?.waiting !== after?.waiting || before?.asked !== after?.asked
  }
  const tendiesMoved = previous.tendies !== next.tendies
  return next.stations.map((station) => {
    const standing = previousById.get(station.id)
    const moved = countsMoved(station.id) || progressed.has(station.id)
    if (standing === station && !moved && !tendiesMoved) return station
    const before = tendiesOfRole(previous, station.id)
    const after = tendiesOfRole(next, station.id)
    if (standing === station && !moved && sameTendies(before, after)) return station
    const changed =
      standing === undefined ||
      moved ||
      !sameVisibleStation(
        projectStation(standing, before),
        projectStation(station, after),
      )
    return {
      ...station,
      updatedRevision: changed ? nextRevision : standing.updatedRevision,
    }
  })
}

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
  onPublicationFailure?: (error: unknown) => void
  buildId?: string
  now: () => number
  log?: StateDocumentLog
  report?: Report
  mainThread?: MainThreadWatch
}): Promise<StateWriter> => {
  const report = reporterOf(options.report)
  const mainThread = options.mainThread ?? UNWATCHED
  const buildId = options.buildId ?? TEND_BUILD_ID
  const now = options.now
  const log = options.log ?? daemonLog

  await prepareStateDirectory(options.stateDirectory)

  const files = sessionFilesIn(options.stateDirectory, log, NODE_SESSION_DISK)
  const store = await openStateDocumentStore({
    stateDirectory: options.stateDirectory,
    buildId,
    now,
    log,
    emptyDocument: emptyStateDocument,
    files,
    mainThread,
  })
  const { opened } = store
  const mailKept = withSettledMailKept(opened.document) ?? opened.document
  const settledKept = withArchivedAsksClosed(mailKept, new Date(now()).toISOString()) ?? (mailKept === opened.document ? undefined : mailKept)

  const listeners = new Set<(document: StateDocument) => void>()
  let closed = false
  const scope = options.scope.child(undefined, async () => {
    await durable.close()
    closed = true
    listeners.clear()
  })
  const takeBack = (keeps: readonly SessionFileKeep[]): Promise<unknown> =>
    Promise.allSettled(keeps.map((keep) => files.takeBack(keep)))
  const save = async ({ document, keeps }: StateChange): Promise<void> => {
    const before = durable.current().document
    const written = await Promise.allSettled(keeps.map((keep) => files.keep(keep)))
    const refused = written.find((outcome) => outcome.status === "rejected")
    if (refused !== undefined) {
      await takeBack(keeps)
      throw refused.reason
    }
    try {
      await mainThread.holding("the state document save", () => store.save(document))
    } catch (error) {
      if (!(error instanceof OwnerFileCommitUncertainError)) await takeBack(keeps)
      throw error
    }
    await files.settle(before, document).catch((error: unknown) => {
      report("[tend] a session's files the state no longer names could not be removed; the next start sweeps them:", error)
    })
  }
  const durable = createDurableDocument<StateChange>({
    scope,
    initial: { document: deepFreeze(settledKept ?? opened.document), keeps: [] },
    save,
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
      queueMicrotask(() => {
        throw reportingFailure
      })
    }
  }

  const queueChange = (
    update: (document: StateDocument) => StateChange | undefined,
    beforePublish?: () => void,
  ): Promise<StateDocument> => {
    return durable.update(({ document: current }) => mainThread.holding("the state document write", () => {
      const changed = update(current)
      if (changed === undefined) return undefined
      const updated = changed.document
      expectTendiesHeld(updated)
      const nextRevision = current.revision + 1
      return {
        document: deepFreeze({
          ...updated,
          revision: nextRevision,
          stations: stampUpdatedStations(current, updated, nextRevision),
        }),
        keeps: changed.keeps,
      }
    }), ({ document: next }) => mainThread.holding("the state document subscribers", () => {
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
          report("[tend] a state subscriber failed:", error)
        }
      }
      if (publicationFailed) {
        reportPublicationFailure(publicationFailure)
      }
    })).then((filed) => filed.document)
  }

  const queueUpdate = (update: ConditionalStateUpdate, beforePublish?: () => void): Promise<StateDocument> =>
    queueChange((current) => {
      const document = update(current)
      return document === undefined ? undefined : { document, keeps: [] }
    }, beforePublish)

  if (opened.migrations.length > 0 || opened.generation > 0 || opened.quarantined.length > 0 || settledKept !== undefined) {
    await queueUpdate((current) => current)
  }

  return {
    files,
    current: () => durable.current().document,
    change: queueChange,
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
