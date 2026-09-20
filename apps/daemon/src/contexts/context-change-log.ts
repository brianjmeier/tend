/**
 * The git-styled record of every in-place change to a context (WC-08): one
 * bounded private file per context under the state directory, beside the
 * ownership ledger. An entry names when, who, the digests it moved between,
 * the file delta of the two manifests, and the commit message the change
 * carried. The log keeps the first entry and the last `recent` entries; the
 * last reading of the tree stays with it so a Reload from disk can be
 * diffed against what the daemon activated before.
 *
 * A hosting daemon has no reading of the owner's tree: it adopts the
 * history the owner ships beside every `host.sync`, so `contexts.history`
 * answers the same entries on a devbox.
 */
import { mkdir, readFile } from "node:fs/promises"
import { join } from "node:path"
import { STATION_ID } from "../../../../packages/protocol/src/wire-vocabulary"
import { decodeTendToolInput, type StationChange, type StationChangeAuthor, type StationChangeFiles, type StationChangeMessage, type StationHistoryInput, type StationHistoryReceipt, type StationLoadManifest } from "../../../../packages/tend/src/index"
import type { DaemonScope } from "../runtime/daemon-runtime"
import { createSerialWorker } from "../runtime/serial-worker"
import { syncOwnerDirectory, writeOwnerFile } from "../state/owner-file"
import { decodeContextSourceManifest } from "./context-source-snapshot"

export const contextChangeLimits = {
  recent: 200,
  subjectCharacters: 72,
  bodyBytes: 4096,
  listedPaths: 128,
  requestIdBytes: 128,
  /** What one context's shipped history may weigh on the wire. */
  shippedBytes: 2 * 1024 * 1024,
} as const

const DIRECTORY = "context-changes"
const DIGEST = /^[0-9a-f]{64}$/
const REQUEST_ID = /^[A-Za-z0-9_-]+$/

export type ContextSourceReading = { readonly sourceDigest: string; readonly manifest: StationLoadManifest }

export type ContextChangeRecordInput = {
  readonly contextId: string
  readonly requestId: string
  readonly author: StationChangeAuthor
  readonly subject: string
  readonly body: string
  readonly from: ContextSourceReading | null
  readonly to: ContextSourceReading | null
}

type LogFile = {
  readonly version: 1
  readonly contextId: string
  readonly reading: ContextSourceReading | null
  readonly first: StationChange | null
  readonly recent: readonly StationChange[]
}

const invalid = (detail: string): never => { throw new Error(`The context change log is invalid: ${detail}.`) }
const record = (value: unknown, what: string): Record<string, unknown> => {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return invalid(`${what} is not an object`)
  return value as Record<string, unknown>
}
const text = (value: unknown, what: string, maximumBytes: number): string => {
  if (typeof value !== "string" || Buffer.byteLength(value) > maximumBytes || value.includes("\0")) return invalid(`${what} is not text within ${maximumBytes} bytes`)
  return value
}
const pathList = (value: unknown, what: string): readonly string[] => {
  if (!Array.isArray(value) || value.length > contextChangeLimits.listedPaths) return invalid(`${what} is not a bounded path list`)
  return Object.freeze(value.map(path => text(path, what, 4096)))
}
const subjectLine = (value: unknown): string => {
  const subject = text(value, "subject", contextChangeLimits.subjectCharacters * 4)
  if (subject.trim().length === 0 || subject.length > contextChangeLimits.subjectCharacters || /[\r\n]/.test(subject)) return invalid("subject is not one line of at most 72 characters")
  return subject
}

export const decodeContextChangeAuthor = (value: unknown): StationChangeAuthor => {
  const author = record(value, "author")
  if (author.kind === "user") {
    if (Object.keys(author).length !== 1) return invalid("the user author carries extra keys")
    return Object.freeze({ kind: "user" })
  }
  if (author.kind === "session") {
    if (Object.keys(author).length !== 3) return invalid("the session author carries extra keys")
    return Object.freeze({ kind: "session", id: text(author.id, "author.id", 128), machine: text(author.machine, "author.machine", 512) })
  }
  if (author.kind === "context") {
    if (Object.keys(author).length !== 2 || !STATION_ID.test(String(author.id))) return invalid("the context author is malformed")
    return Object.freeze({ kind: "context", id: author.id as string })
  }
  return invalid("the author kind is unknown")
}

/** A replacement's message as the daemon carries it durably: the subject and
 *  body the caller wrote, the author the daemon stamped. */
export type StampedContextChange = { readonly subject: string; readonly body: string; readonly author: StationChangeAuthor }

export const decodeStampedContextChange = (value: unknown): StampedContextChange => {
  const change = record(value, "change")
  if (Object.keys(change).length !== 3) return invalid("the change carries the wrong keys")
  return Object.freeze({ subject: subjectLine(change.subject), body: text(change.body, "body", contextChangeLimits.bodyBytes), author: decodeContextChangeAuthor(change.author) })
}

export const stampContextChange = (message: StationChangeMessage, author: StationChangeAuthor): StampedContextChange =>
  ({ subject: message.subject, body: message.body === undefined ? "" : message.body, author })

/** Who a load from context code is authored as: the caller its action ran
 *  for when the host knows one, the context itself otherwise. */
export const contextChangeAuthorOf = (contextId: string, actor: StationChangeAuthor | undefined): StationChangeAuthor =>
  actor === undefined ? { kind: "context", id: contextId } : actor

const digestOrNull = (value: unknown, what: string): string | null => {
  if (value === null) return null
  const digest = text(value, what, 64)
  if (!DIGEST.test(digest)) return invalid(`${what} is not a digest`)
  return digest
}

export const decodeContextChange = (value: unknown): StationChange => {
  const entry = record(value, "entry")
  const keys = ["at", "requestId", "contextId", "from", "to", "files", "author", "subject", "body"]
  if (Object.keys(entry).length !== keys.length || keys.some(key => !Object.hasOwn(entry, key))) return invalid("an entry has the wrong keys")
  const at = text(entry.at, "at", 64)
  if (Number.isNaN(Date.parse(at))) return invalid("at is not a time")
  const requestId = text(entry.requestId, "requestId", contextChangeLimits.requestIdBytes)
  if (!REQUEST_ID.test(requestId)) return invalid("requestId is malformed")
  if (!STATION_ID.test(String(entry.contextId))) return invalid("contextId is malformed")
  const files = record(entry.files, "files")
  if (Object.keys(files).length !== 4 || !Number.isSafeInteger(files.omitted) || (files.omitted as number) < 0) return invalid("files is malformed")
  return Object.freeze({
    at, requestId, contextId: entry.contextId as string,
    from: digestOrNull(entry.from, "from"), to: digestOrNull(entry.to, "to"),
    files: Object.freeze({ added: pathList(files.added, "files.added"), changed: pathList(files.changed, "files.changed"), removed: pathList(files.removed, "files.removed"), omitted: files.omitted as number }),
    author: decodeContextChangeAuthor(entry.author),
    subject: subjectLine(entry.subject), body: text(entry.body, "body", contextChangeLimits.bodyBytes),
  })
}

/** The owner's shipped history as a hosting daemon accepts it: bounded in
 *  count and bytes, every entry naming the context it arrived for. */
export const decodeShippedContextHistory = (value: unknown, contextId: string): readonly StationChange[] => {
  if (!Array.isArray(value) || value.length > contextChangeLimits.recent + 1) return invalid("the shipped history is not a bounded list")
  if (Buffer.byteLength(JSON.stringify(value)) > contextChangeLimits.shippedBytes) return invalid("the shipped history is too large")
  const changes = value.map(decodeContextChange)
  if (changes.some(change => change.contextId !== contextId)) return invalid("a shipped entry names another context")
  return Object.freeze(changes)
}

/** The owner's history as it fits on the wire: the oldest entries leave
 *  until the list weighs at most `shippedBytes`, the first entry staying
 *  last as the log keeps it. The owner never ships what the host refuses. */
export const shippableContextHistory = (changes: readonly StationChange[]): readonly StationChange[] => {
  if (changes.length < 2) return changes
  const weights = changes.map(change => Buffer.byteLength(JSON.stringify(change)))
  let total = weights.reduce((sum, weight) => sum + weight + 1, 1)
  let recent = changes.length - 1
  while (recent > 0 && total > contextChangeLimits.shippedBytes) {
    recent -= 1
    total -= weights[recent]! + 1
  }
  return Object.freeze([...changes.slice(0, recent), changes.at(-1)!])
}

/** `git diff --stat` between two manifests: paths only in `to` were added,
 *  paths only in `from` removed, paths whose hash moved changed. Each list
 *  is bounded; what did not fit is counted in `omitted`. */
export const contextChangeFiles = (from: StationLoadManifest | null, to: StationLoadManifest | null): StationChangeFiles => {
  const before = new Map((from === null ? [] : from.files).map(file => [file.path, file.sha256]))
  const after = new Map((to === null ? [] : to.files).map(file => [file.path, file.sha256]))
  const added: string[] = [], changed: string[] = [], removed: string[] = []
  for (const [path, sha256] of after) {
    if (!before.has(path)) added.push(path)
    else if (before.get(path) !== sha256) changed.push(path)
  }
  for (const path of before.keys()) {
    if (!after.has(path)) removed.push(path)
  }
  let omitted = 0
  const bounded = (paths: string[]): readonly string[] => {
    const kept = paths.sort().slice(0, contextChangeLimits.listedPaths)
    omitted += paths.length - kept.length
    return Object.freeze(kept)
  }
  const files = { added: bounded(added), changed: bounded(changed), removed: bounded(removed) }
  return Object.freeze({ ...files, omitted })
}

const digestOf = (reading: ContextSourceReading | null): string | null => (reading === null ? null : reading.sourceDigest)
const manifestOf = (reading: ContextSourceReading | null): StationLoadManifest | null => (reading === null ? null : reading.manifest)

const emptyLog = (contextId: string): LogFile => ({ version: 1, contextId, reading: null, first: null, recent: [] })

const decodeLog = (value: unknown, contextId: string): LogFile => {
  const file = record(value, "file")
  if (file.version !== 1 || file.contextId !== contextId || !Array.isArray(file.recent)) return invalid("the file header is malformed")
  const reading = file.reading === null ? null : (() => {
    const read = record(file.reading, "reading")
    return Object.freeze({ sourceDigest: digestOrNull(read.sourceDigest, "reading.sourceDigest") as string, manifest: decodeContextSourceManifest(read.manifest) })
  })()
  return Object.freeze({ version: 1, contextId, reading,
    first: file.first === null ? null : decodeContextChange(file.first),
    recent: Object.freeze(file.recent.map(decodeContextChange)) })
}

/** Newest first: the recent entries reversed, then the first entry when it
 *  has already left the recent window. */
const newestFirst = (log: LogFile): readonly StationChange[] => {
  const recent = [...log.recent].reverse()
  if (log.first === null || recent.some(change => change.requestId === log.first!.requestId)) return recent
  return [...recent, log.first]
}

export type ContextChangeLog = {
  /** Append one entry; the same requestId answers the entry already written. */
  record(input: ContextChangeRecordInput, at?: string): Promise<StationChange>
  history(contextId: string, limit?: number): Promise<readonly StationChange[]>
  find(contextId: string, requestId: string): Promise<StationChange | undefined>
  /** The tree as the log last saw it activated, for the next Reload's delta. */
  reading(contextId: string): Promise<ContextSourceReading | null>
  /** A hosting daemon adopts the history its owner shipped, whole. */
  receive(contextId: string, changes: readonly StationChange[]): Promise<void>
}

export const createContextChangeLog = (options: { scope: DaemonScope; stateDirectory: string; now?: () => string }): ContextChangeLog => {
  const directory = join(options.stateDirectory, DIRECTORY)
  const now = options.now ?? (() => new Date().toISOString())
  const worker = createSerialWorker({ parent: options.scope, closedMessage: "The context change log is closed." })
  let prepared: Promise<void> | undefined
  const prepare = () => prepared ??= (async () => {
    await mkdir(directory, { recursive: true, mode: 0o700 })
    await syncOwnerDirectory(options.stateDirectory)
  })()
  const pathOf = (contextId: string) => {
    if (!STATION_ID.test(contextId)) return invalid(`"${contextId}" is not a context id`)
    return join(directory, `${contextId}.json`)
  }
  const read = async (contextId: string): Promise<LogFile> => {
    await prepare()
    const path = pathOf(contextId)
    try { return decodeLog(JSON.parse(await readFile(path, "utf8")), contextId) }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return emptyLog(contextId)
      throw error
    }
  }
  const write = async (log: LogFile) => {
    await prepare()
    await writeOwnerFile(pathOf(log.contextId), JSON.stringify(log), 0o600)
  }
  const appended = (log: LogFile, change: StationChange, reading: ContextSourceReading | null): LogFile => {
    const recent = [...log.recent, change]
    return { version: 1, contextId: log.contextId, reading,
      first: log.first === null ? change : log.first,
      recent: recent.slice(Math.max(0, recent.length - contextChangeLimits.recent)) }
  }
  return {
    record: (input, at = now()) => worker.serialize(async () => {
      const log = await read(input.contextId)
      const standing = newestFirst(log).find(change => change.requestId === input.requestId)
      if (standing !== undefined) return standing
      const change = decodeContextChange({
        at, requestId: input.requestId, contextId: input.contextId,
        from: digestOf(input.from), to: digestOf(input.to),
        files: contextChangeFiles(manifestOf(input.from), manifestOf(input.to)),
        author: input.author, subject: input.subject, body: input.body,
      })
      await write(appended(log, change, input.to === null ? log.reading : input.to))
      return change
    }),
    history: (contextId, limit = contextChangeLimits.recent + 1) => worker.serialize(async () => newestFirst(await read(contextId)).slice(0, limit)),
    find: (contextId, requestId) => worker.serialize(async () => newestFirst(await read(contextId)).find(change => change.requestId === requestId)),
    reading: contextId => worker.serialize(async () => (await read(contextId)).reading),
    receive: (contextId, changes) => worker.serialize(async () => {
      const log = await read(contextId)
      const oldestFirst = [...changes].reverse()
      const adopted = oldestFirst.reduce((standing, change) => appended(standing, change, log.reading), { ...emptyLog(contextId), reading: log.reading })
      if (JSON.stringify(adopted) === JSON.stringify(log)) return
      await write(adopted)
    }),
  }
}

/** `contexts.history` as the wire asks it, answered from the log. */
export const answerContextHistory = async (log: ContextChangeLog, raw: unknown): Promise<StationHistoryReceipt> => {
  const input = decodeTendToolInput("stations.history", raw) as StationHistoryInput
  return { contextId: input.contextId, changes: await log.history(input.contextId, input.limit) }
}
