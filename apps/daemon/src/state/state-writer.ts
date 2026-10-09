
import { lstat, mkdir } from "node:fs/promises"

import { TEND_BUILD_ID } from "../../../../packages/protocol/src/wire-vocabulary"
import { daemonLog } from "../runtime/daemon-log"
import type { DaemonScope } from "../runtime/daemon-runtime"
import { closedBoardFilesIn, type ClosedBoardFiles } from "./closed-board-files"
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
  readonly closedBoards: ClosedBoardFiles
  current(): StateDocument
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
}): Promise<StateWriter> => {
  const report = reporterOf(options.report)
  const buildId = options.buildId ?? TEND_BUILD_ID
  const now = options.now
  const log = options.log ?? daemonLog

  await prepareStateDirectory(options.stateDirectory)

  const closedBoards = closedBoardFilesIn(options.stateDirectory)
  const opened = await openStateDocumentFile({
    stateDirectory: options.stateDirectory,
    buildId,
    now,
    log,
    emptyDocument: emptyStateDocument,
    closedBoards,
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
          report("[tend] a state subscriber failed:", error)
        }
      }
      if (publicationFailed) {
        reportPublicationFailure(publicationFailure)
      }
    })
  }

  if (opened.migrations.length > 0 || opened.generation > 0 || opened.quarantined.length > 0) {
    await queueUpdate((current) => current)
  }

  return {
    closedBoards,
    current: durable.current,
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
