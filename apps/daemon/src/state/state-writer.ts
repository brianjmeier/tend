/**
 * One writer owns the state document (§5).
 *
 * Every verb from every caller — a context closure in-process, an agent or
 * the app over the wire — becomes an update queued here, applied strictly in
 * arrival order. Monotonic revisions and immutable snapshots fall out of the
 * queue: the writer bumps the revision itself (an update cannot fake one),
 * deep-freezes what it applied, and only then lets the next update run.
 *
 * A write's promise resolves on accept, and accept means *committed*: the
 * applied document is on disk in the state directory before the caller hears
 * yes. Persistence syncs a private temporary file, atomically replaces the
 * document, then syncs its directory. An unconfirmed replacement fences the
 * writer until it is reopened. A replacement daemon restores the accepted write
 * left — the board survives retirement, draws included.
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

import { lstat, mkdir, readFile } from "node:fs/promises"
import { join } from "node:path"

import { relateBuilds } from "../../../../packages/protocol/src/build-version"
import { TEND_BUILD_ID } from "../../../../packages/protocol/src/wire-vocabulary"
import { daemonLog } from "../runtime/daemon-log"
import type { DaemonScope } from "../runtime/daemon-runtime"
import { createDurableDocument } from "./durable-document"
import { writeOwnerFile } from "./owner-file"

import {
  decodeStateDocument,
  emptyStateDocument,
  projectContext,
  sameVisibleContext,
  type ContextRecord,
  type StateDocument,
} from "./state-document"

export const STATE_DOCUMENT_FILENAME = "state-document.json"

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
 *  launch, token, or terminal custody without perturbing context recency. */
const stampUpdatedContexts = (
  previous: readonly ContextRecord[],
  next: readonly ContextRecord[],
  nextRevision: number,
): ContextRecord[] => {
  const previousById = new Map(previous.map((context) => [context.id, context]))
  return next.map((context) => {
    const standing = previousById.get(context.id)
    if (standing === context) return context
    const changed =
      standing === undefined ||
      !sameVisibleContext(projectContext(standing), projectContext(context))
    return {
      ...context,
      updatedRevision: changed ? nextRevision : standing.updatedRevision,
    }
  })
}

const prepareStateDirectory = async (path: string): Promise<void> => {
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
  /** The build stamped on every committed document; this build unless a
   *  test says otherwise. */
  buildId?: string
}): Promise<StateWriter> => {
  const documentPath = join(options.stateDirectory, STATE_DOCUMENT_FILENAME)
  const buildId = options.buildId ?? TEND_BUILD_ID

  await prepareStateDirectory(options.stateDirectory)

  const restored = await readFile(documentPath, "utf8").then(
    (contents) => {
      let parsed: unknown
      try {
        parsed = JSON.parse(contents)
      } catch {
        throw new Error(
          `The state document at ${documentPath} is not valid JSON.`,
        )
      }
      return decodeStateDocument(parsed)
    },
    (error: NodeJS.ErrnoException) => {
      if (error?.code === "ENOENT") return emptyStateDocument()
      throw new Error(
        `The state document at ${documentPath} could not be read: ${error?.message}`,
      )
    },
  )

  /* An older build must not rewrite what a newer one wrote (CS-04): the
     newer build may have recorded facts this one cannot represent, and a
     write here would drop them silently. Refuse before the first write and
     say which two builds disagree; CS-05 owns the backup and quarantine. */
  if (
    restored.writerBuild !== undefined &&
    relateBuilds(buildId, restored.writerBuild) === "remote-newer"
  ) {
    const message =
      `The state document at ${documentPath} was last written by Tend ${restored.writerBuild}; ` +
      `this Tend is ${buildId} and refuses to write it. Run Tend ${restored.writerBuild} or newer, ` +
      `or restore the state backed up with ${buildId}.`
    daemonLog.error(message)
    throw new Error(message)
  }

  const listeners = new Set<(document: StateDocument) => void>()
  let closed = false
  const scope = options.scope.child(undefined, async () => {
    await durable.close()
    closed = true
    listeners.clear()
  })
  const durable = createDurableDocument({
    scope,
    initial: deepFreeze(restored),
    save: (document) => writeOwnerFile(
      documentPath,
      `${JSON.stringify(document, null, 2)}\n`,
      0o600,
    ),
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
        writerBuild: buildId,
        revision: nextRevision,
        contexts: stampUpdatedContexts(
          current.contexts,
          updated.contexts,
          nextRevision,
        ),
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
          console.error("[tend] a state subscriber failed:", error)
        }
      }
      if (publicationFailed) {
        reportPublicationFailure(publicationFailure)
      }
    })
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
