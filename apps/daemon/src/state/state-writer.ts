
import { lstat, mkdir } from "node:fs/promises"

import { TEND_BUILD_ID } from "../../../../packages/protocol/src/wire-vocabulary"
import { daemonLog } from "../runtime/daemon-log"
import type { DaemonScope } from "../runtime/daemon-runtime"
import { closedBoardFilesIn, type ClosedBoardEffect, type ClosedBoardFiles } from "./closed-board-files"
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
import { OwnerFileCommitUncertainError } from "./owner-file"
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

export type StateChange = {
  readonly document: StateDocument
  readonly closedBoards: readonly ClosedBoardEffect[]
}

export type StateWriter = {
  readonly closedBoards: ClosedBoardFiles
  current(): StateDocument
  change(update: (document: StateDocument) => StateChange): Promise<StateDocument>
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
  let filing: readonly ClosedBoardEffect[] = []
  const kept = (effects: readonly ClosedBoardEffect[]) =>
    effects.flatMap((effect) => (effect.kind === "keep" ? [effect] : []))
  const forgotten = (effects: readonly ClosedBoardEffect[]) =>
    effects.flatMap((effect) => (effect.kind === "forget" ? [effect] : []))
  const unkeep = (keeps: readonly { sessionId: string; boardId: string }[]): Promise<unknown> =>
    Promise.allSettled(keeps.map((keep) => closedBoards.remove(keep.sessionId, keep.boardId)))
  const save = async (document: StateDocument): Promise<void> => {
    const effects = filing
    filing = []
    const keeps = kept(effects)
    const written = await Promise.allSettled(keeps.map((keep) => closedBoards.write(keep.sessionId, keep.boardId, keep.board)))
    const refused = written.find((outcome) => outcome.status === "rejected")
    if (refused !== undefined) {
      await unkeep(keeps)
      throw refused.reason
    }
    try {
      await saveStateDocumentFile({ stateDirectory: options.stateDirectory, document, buildId, log })
    } catch (error) {
      if (!(error instanceof OwnerFileCommitUncertainError)) await unkeep(keeps)
      throw error
    }
    await Promise.all(forgotten(effects).map((forget) =>
      closedBoards.remove(forget.sessionId, forget.boardId).catch((error: unknown) => {
        report(`[tend] the closed board "${forget.sessionId}/${forget.boardId}" could not be removed; the next start sweeps it:`, error)
      })))
  }
  const durable = createDurableDocument({
    scope,
    initial: deepFreeze(opened.document),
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
    return durable.update((current) => {
      filing = []
      const changed = update(current)
      if (changed === undefined) return undefined
      filing = changed.closedBoards
      const updated = changed.document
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

  const queueUpdate = (update: ConditionalStateUpdate, beforePublish?: () => void): Promise<StateDocument> =>
    queueChange((current) => {
      const document = update(current)
      return document === undefined ? undefined : { document, closedBoards: [] }
    }, beforePublish)

  if (opened.migrations.length > 0 || opened.generation > 0 || opened.quarantined.length > 0) {
    await queueUpdate((current) => current)
  }

  return {
    closedBoards,
    current: durable.current,
    change: (update) => queueChange(update),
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
