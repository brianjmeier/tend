import { createHash } from "node:crypto"
import type { Stats } from "node:fs"
import { lstat, mkdir, readdir, rename, rm } from "node:fs/promises"
import { dirname, join } from "node:path"
import { OwnerFileCommitUncertainError, syncOwnerDirectory, writeOwnerFile } from "../state/owner-file"
import { readStableRegularFile } from "../state/stable-regular-file"
import { recoverDirectorySwap } from "../state/directory-swap"
import { reporterOf, type Report } from "../runtime/report"
import { FILE_READ_CONCURRENCY, mapConcurrent } from "../runtime/map-concurrent"
import { canonicalJson } from "../../../../packages/tend/src/canonical-json"
import type { CallVia, GrantCallReview } from "../../../../packages/tend/src/handle"

export type { CallVia, GrantCallReview }

const MAX_HISTORY_BYTES = 8 * 1024 * 1024
const MAX_LEGACY_BYTES = 1024 * 1024
const MAX_LEGACY_ENTRIES = 2_000
const MAX_INPUT_BYTES = 16 * 1024
const INPUT_PREVIEW_BYTES = 1024
const MAX_LABEL_LENGTH = 256
export const GRANT_JOURNAL_BOUNDS = { keptCalls: 2_000, compactAt: 256 } as const
export const MAX_REVIEW_REASON_LENGTH = 2_000
export const MAX_ANSWER_LENGTH = 2_000
const VERSION = 1
const CALL_FILE = /^([0-9]{16})-([0-9a-f]{64})\.json$/u
const TEMP_FILE = /^[0-9]{16}-[0-9a-f]{64}\.json\.[0-9a-f-]{36}\.tmp$/u

export type GrantCallOutcome = "admitted" | "succeeded" | "refused" | "unknown"
export type GrantCall = {
  id: string
  grantId: string
  sessionId: string
  operation: string
  resource: string
  input: unknown
  inputHash: string
  at: string
  outcome: GrantCallOutcome
  answer: string | null
  review?: GrantCallReview
  via?: CallVia
}
export type PersonCall = {
  id: string
  by: "person"
  operation: string
  inputHash: string
  at: string
  outcome: GrantCallOutcome
  answer: string | null
}
export type JournalEntry = GrantCall | PersonCall
type Document = { version: 1; calls: GrantCall[] }
type History = { through: string; calls: JournalEntry[] }
type JournalOptions = {
  path: string
  write?: typeof writeOwnerFile
  id: () => string
  observeRead?: (kind: "visited" | "cloned") => void
  keptCalls: number
  compactAt: number
  report?: Report
}
type Admission = Omit<GrantCall, "id" | "outcome" | "answer" | "inputHash">

const invalid = (): Error => new Error("The grant invocation journal is invalid or unsafe.")
const validLabel = (value: unknown): value is string => typeof value === "string" && value.length > 0 && value.length <= MAX_LABEL_LENGTH && !/[\u0000-\u001f\u007f]/u.test(value)
const exactKeys = (value: Record<string, unknown>, keys: string[]): boolean => Object.keys(value).length === keys.length && keys.every((key) => Object.hasOwn(value, key))
const validInput = (value: unknown): boolean => {
  try { return Buffer.byteLength(JSON.stringify(value), "utf8") <= MAX_INPUT_BYTES } catch { return false }
}
const hashOfInput = (input: unknown): string => createHash("sha256").update(canonicalJson(input)).digest("hex")
const previewOf = (text: string): string => {
  let bytes = 0
  let preview = ""
  for (const point of text) {
    bytes += Buffer.byteLength(point, "utf8")
    if (bytes > INPUT_PREVIEW_BYTES) return preview
    preview += point
  }
  return preview
}
const recordedInput = (input: unknown): unknown => {
  const text = JSON.stringify(input)
  const bytes = Buffer.byteLength(text, "utf8")
  return bytes <= MAX_INPUT_BYTES ? JSON.parse(text) as unknown : { omitted: "input too large to keep in the journal", bytes, preview: previewOf(text) }
}
const serializable = (value: unknown): boolean => {
  try { return JSON.stringify(value) !== undefined } catch { return false }
}
const isPlainObject = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value)
const validReview = (value: unknown): value is GrantCallReview => {
  if (!isPlainObject(value)) return false
  const review = value
  if (review.verdict === "allowed") return exactKeys(review, ["verdict"])
  return (review.verdict === "refused" || review.verdict === "failed") && exactKeys(review, ["verdict", "reason"]) &&
    typeof review.reason === "string" && review.reason.length > 0 && review.reason.length <= MAX_REVIEW_REASON_LENGTH
}
const labelProblem = (name: string, value: unknown): string | null => validLabel(value) ? null : `The grant call's ${name} must be 1 to ${MAX_LABEL_LENGTH} characters with no control characters.`
const refusalOf = (input: Admission): string | null => {
  const problems = [labelProblem("grant id", input.grantId), labelProblem("session id", input.sessionId), labelProblem("operation", input.operation),
    labelProblem("resource", input.resource), labelProblem("timestamp", input.at)]
  const first = problems.find((problem) => problem !== null)
  if (first !== undefined) return first
  if (!serializable(input.input)) return "The grant call's input cannot be written as JSON."
  if (input.review !== undefined && !validReview(input.review)) return "The grant call's review is malformed."
  if (input.via !== undefined && !validVia(input.via)) return "The grant call's on-behalf station is malformed."
  return null
}
const ANSWER_FILE = /^([0-9a-f]{64})\.json$/u
const answerName = (id: string): string => `${createHash("sha256").update(id).digest("hex")}.json`
const onDisk = (entry: JournalEntry): Record<string, unknown> => {
  if (isPersonCall(entry)) {
    const { answer: _answer, ...person } = entry
    return person
  }
  const { answer: _answer, inputHash, ...call } = entry
  return inputHash === hashOfInput(entry.input) ? call : { ...call, inputHash }
}

const validVia = (value: unknown): value is CallVia =>
  isPlainObject(value) && exactKeys(value, ["kind", "stationId"]) && value.kind === "on-behalf" && validLabel(value.stationId)
export const callMarksOf = (call: { review?: GrantCallReview; via?: CallVia }): { review?: GrantCallReview; via?: CallVia } => ({
  ...(call.review === undefined ? {} : { review: { ...call.review } }),
  ...(call.via === undefined ? {} : { via: { ...call.via } }),
})
const parse = (text: string): unknown => {
  try { return JSON.parse(text) as unknown } catch { throw invalid() }
}
const decodeCall = (entry: unknown): GrantCall => {
  if (!isPlainObject(entry)) throw invalid()
  const call = entry
  const keys = ["id", "grantId", "sessionId", "operation", "resource", "input", "at", "outcome"]
  const marks = ["review", "via", "inputHash"].filter((key) => Object.hasOwn(call, key))
  if (!exactKeys(call, [...keys, ...marks]) || (call.inputHash !== undefined && !isHash(call.inputHash)) || (call.review !== undefined && !validReview(call.review)) || (call.via !== undefined && !validVia(call.via)) ||
    !validLabel(call.id) || !validLabel(call.grantId) || !validLabel(call.sessionId) ||
    !validLabel(call.operation) || !validLabel(call.resource) || !validLabel(call.at) || !validInput(call.input) ||
    (call.outcome !== "admitted" && call.outcome !== "succeeded" && call.outcome !== "refused" && call.outcome !== "unknown")) throw invalid()
  return { id: call.id, grantId: call.grantId, sessionId: call.sessionId, operation: call.operation, resource: call.resource, input: call.input,
    inputHash: isHash(call.inputHash) ? call.inputHash : hashOfInput(call.input), at: call.at, outcome: call.outcome, answer: null,
    ...callMarksOf(call as { review?: GrantCallReview; via?: CallVia }) }
}
const isHash = (value: unknown): value is string => typeof value === "string" && /^[0-9a-f]{64}$/u.test(value)
const isOutcome = (value: unknown): value is GrantCallOutcome =>
  value === "admitted" || value === "succeeded" || value === "refused" || value === "unknown"
const isPersonEntry = (entry: unknown): boolean =>
  !!entry && typeof entry === "object" && !Array.isArray(entry) && (entry as Record<string, unknown>).by === "person"
const decodePersonCall = (entry: Record<string, unknown>): PersonCall => {
  if (!exactKeys(entry, ["id", "by", "operation", "inputHash", "at", "outcome"]) || !validLabel(entry.id) || !validLabel(entry.operation) ||
    !isHash(entry.inputHash) || !validLabel(entry.at) || !isOutcome(entry.outcome)) throw invalid()
  return { id: entry.id, by: "person", operation: entry.operation, inputHash: entry.inputHash, at: entry.at, outcome: entry.outcome, answer: null }
}
const decodeEntry = (entry: unknown): JournalEntry =>
  isPersonEntry(entry) ? decodePersonCall(entry as Record<string, unknown>) : decodeCall(entry)
export const isPersonCall = (entry: JournalEntry): entry is PersonCall => "by" in entry
const ACTION_OPERATION = /^actions\.([^.]+)\.([^.]+)$/u
export const parseActionOperation = (operation: string): { readonly station: string; readonly action: string } | null => {
  const [, station, action] = ACTION_OPERATION.exec(operation) ?? []
  return station === undefined || action === undefined ? null : { station, action }
}
export const stationOfOperation = (operation: string): string | null => parseActionOperation(operation)?.station ?? null
const privateFile = async (path: string, maximumSize: number): Promise<string> => {
  const bytes = await readStableRegularFile({ path, maximumSize,
    accepts: (stat) => stat.nlink === 1 && (stat.mode & 0o777) === 0o600 && (typeof process.getuid !== "function" || stat.uid === process.getuid()), refused: invalid })
  try { return new TextDecoder("utf-8", { fatal: true }).decode(bytes) } catch { throw invalid() }
}
const statOf = async (path: string): Promise<Stats | undefined> => {
  try { return await lstat(path) } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined
    throw error
  }
}
const loadLegacy = async (path: string): Promise<Document> => {
  if (await statOf(path) === undefined) return { version: VERSION, calls: [] }
  const value = parse(await privateFile(path, MAX_LEGACY_BYTES))
  if (!value || typeof value !== "object" || Array.isArray(value) || !exactKeys(value as Record<string, unknown>, ["version", "calls"])) throw invalid()
  const document = value as Record<string, unknown>
  if (document.version !== VERSION || !Array.isArray(document.calls) || document.calls.length > MAX_LEGACY_ENTRIES) throw invalid()
  const calls = document.calls.map(decodeCall)
  if (new Set(calls.map((call) => call.id)).size !== calls.length) throw invalid()
  return { version: VERSION, calls }
}
const callName = (sequence: number, id: string): string =>
  `${String(sequence).padStart(16, "0")}-${createHash("sha256").update(id).digest("hex")}.json`
const privateDirectory = async (path: string): Promise<boolean> => {
  const stat = await statOf(path)
  if (stat === undefined) return false
  if (!stat.isDirectory() || (stat.mode & 0o777) !== 0o700 ||
    (typeof process.getuid === "function" && stat.uid !== process.getuid())) throw invalid()
  return true
}
const loadCalls = async (directory: string): Promise<{ calls: JournalEntry[]; paths: string[] }> => {
  if (!await privateDirectory(directory)) return { calls: [], paths: [] }
  const names = (await readdir(directory)).filter((name) => !TEMP_FILE.test(name)).sort()
  for (const [index, name] of names.entries()) {
    const match = CALL_FILE.exec(name)
    if (!match || Number(match[1]) !== index) throw invalid()
  }
  const paths = names.map((name) => join(directory, name))
  const calls = await mapConcurrent([...names.keys()], FILE_READ_CONCURRENCY, async (index) => {
    const call = decodeEntry(parse(await privateFile(paths[index]!, MAX_HISTORY_BYTES)))
    if (callName(index, call.id) !== names[index]) throw invalid()
    return call
  })
  return { calls, paths }
}

const loadAnswers = async (directory: string): Promise<Map<string, string>> => {
  if (!await privateDirectory(directory)) return new Map()
  const names = (await readdir(directory)).filter((name) => ANSWER_FILE.test(name))
  return new Map(await mapConcurrent(names, FILE_READ_CONCURRENCY, async (name): Promise<[string, string]> => {
    const value = parse(await privateFile(join(directory, name), MAX_HISTORY_BYTES))
    if (!value || typeof value !== "object" || Array.isArray(value) || !exactKeys(value as Record<string, unknown>, ["answer"])) throw invalid()
    const answer = (value as Record<string, unknown>).answer
    if (typeof answer !== "string" || answer.length > MAX_ANSWER_LENGTH) throw invalid()
    return [name, answer]
  }))
}

const inHistory = (entry: JournalEntry): Record<string, unknown> =>
  entry.answer === null ? onDisk(entry) : { ...onDisk(entry), answer: entry.answer }
const historyText = (through: string, calls: readonly JournalEntry[]): string =>
  JSON.stringify({ version: VERSION, through, calls: calls.map(inHistory) })
const decodeHistoryEntry = (value: unknown): JournalEntry => {
  if (!isPlainObject(value)) throw invalid()
  const { answer, ...rest } = value
  if (Object.hasOwn(value, "answer") && (typeof answer !== "string" || answer.length > MAX_ANSWER_LENGTH)) throw invalid()
  return { ...decodeEntry(rest), answer: typeof answer === "string" ? answer : null }
}
const loadHistory = async (path: string): Promise<History | undefined> => {
  if (await statOf(path) === undefined) return undefined
  const value = parse(await privateFile(path, MAX_HISTORY_BYTES))
  if (!isPlainObject(value) || !exactKeys(value, ["version", "through", "calls"]) || value.version !== VERSION ||
    !validLabel(value.through) || !Array.isArray(value.calls)) throw invalid()
  return { through: value.through, calls: value.calls.map(decodeHistoryEntry) }
}
const retainedOf = (calls: readonly JournalEntry[], through: string, keptCalls: number): JournalEntry[] | undefined => {
  const size = (call: JournalEntry): number => Buffer.byteLength(JSON.stringify(inHistory(call)), "utf8") + 1
  const finishedAtMost = (call: JournalEntry): number => size({ ...call, outcome: "succeeded", answer: "\u0000".repeat(MAX_ANSWER_LENGTH) })
  const running = calls.filter((call) => call.outcome === "admitted")
  let count = running.length
  let bytes = running.reduce((sum, call) => sum + finishedAtMost(call), Buffer.byteLength(historyText(through, []), "utf8"))
  if (count > keptCalls || bytes > MAX_HISTORY_BYTES) return undefined
  const kept = new Set<JournalEntry>(running)
  let index = calls.length - 1
  let fits = true
  while (index >= 0 && fits) {
    const call = calls[index]!
    if (call.outcome !== "admitted") {
      fits = count < keptCalls && bytes + size(call) <= MAX_HISTORY_BYTES
      if (fits) {
        kept.add(call)
        count += 1
        bytes += size(call)
      }
    }
    index -= 1
  }
  return calls.filter((call) => kept.has(call))
}
type Paths = { path: string; directory: string; compacting: string; historyPath: string; answersDirectory: string }
const foldCompacting = async (paths: Paths, held: History | undefined, moved: readonly JournalEntry[], through: string, keptCalls: number): Promise<string> => {
  const [legacy, answers] = await Promise.all([loadLegacy(paths.path), loadAnswers(paths.answersDirectory)])
  const withAnswer = (call: JournalEntry): JournalEntry => ({ ...call, answer: answers.get(answerName(call.id)) ?? null })
  const calls = [...legacy.calls.map(withAnswer), ...held?.calls ?? [], ...moved.map(withAnswer)]
    .map((call) => call.outcome === "admitted" ? { ...call, outcome: "unknown" as const } : call)
  const retained = retainedOf(calls, through, keptCalls)
  if (retained === undefined) throw invalid()
  return historyText(through, retained)
}
const recoverCompaction = async (paths: Paths, write: typeof writeOwnerFile, keptCalls: number): Promise<void> => {
  if (!await privateDirectory(paths.compacting)) return
  const moved = (await loadCalls(paths.compacting)).calls
  const through = moved.at(-1)?.id
  const held = await loadHistory(paths.historyPath)
  const finished = held?.through === through
  if (through === undefined) {
    await rm(paths.compacting, { recursive: true, force: true })
  } else if (!finished && !await privateDirectory(paths.directory)) {
    await rename(paths.compacting, paths.directory)
  } else {
    if (!finished) await write(paths.historyPath, await foldCompacting(paths, held, moved, through, keptCalls), 0o600)
    await rm(paths.path, { force: true })
    await rm(paths.compacting, { recursive: true, force: true })
  }
  await syncOwnerDirectory(dirname(paths.path))
}

export const openGrantJournal = async (options: JournalOptions) => {
  const paths: Paths = { path: options.path, directory: `${options.path}.calls`, compacting: `${options.path}.calls.compacting`,
    historyPath: `${options.path}.history`, answersDirectory: `${options.path}.answers` }
  const { directory, compacting, historyPath, answersDirectory } = paths
  const write = options.write ?? writeOwnerFile
  const keptCalls = options.keptCalls
  await recoverCompaction(paths, write, keptCalls)
  await recoverDirectorySwap(directory, privateDirectory)
  const legacy = await loadLegacy(options.path)
  const [held, stored, answers] = await Promise.all([loadHistory(historyPath), loadCalls(directory), loadAnswers(answersDirectory)])
  let historyThrough = held?.through
  let historyCount = held?.calls.length ?? 0
  const withAnswer = (call: JournalEntry): JournalEntry => ({ ...call, answer: answers.get(answerName(call.id)) ?? null })
  const calls = [...legacy.calls.map(withAnswer), ...held?.calls ?? [], ...stored.calls.map(withAnswer)]
  const ids = new Set(calls.map((call) => call.id))
  if (ids.size !== calls.length) throw invalid()
  const recovered = calls.map((call) => call.outcome === "admitted" ? { ...call, outcome: "unknown" as const } : call)
  const bounds = (): { historyStart: number; storedStart: number } => ({ historyStart: legacy.calls.length, storedStart: legacy.calls.length + historyCount })
  const { historyStart, storedStart } = bounds()
  if (legacy.calls.some((call) => call.outcome === "admitted")) {
    await write(options.path, JSON.stringify({ version: VERSION, calls: recovered.slice(0, historyStart).map(onDisk) }), 0o600)
  }
  if (held !== undefined && held.calls.some((call) => call.outcome === "admitted")) {
    await write(historyPath, historyText(held.through, recovered.slice(historyStart, storedStart)), 0o600)
  }
  for (let index = storedStart; index < calls.length; index++) {
    if (calls[index]!.outcome === "admitted") await write(stored.paths[index - storedStart]!, JSON.stringify(onDisk(recovered[index]!)), 0o600)
  }
  const answerable = new Set([...legacy.calls, ...stored.calls].map((call) => answerName(call.id)))
  for (const name of answers.keys()) if (!answerable.has(name)) await rm(join(answersDirectory, name), { force: true })
  const history = recovered
  const positionById = new Map<string, number>()
  let issuerOfGrant: ((grantId: string) => { issuer: string; epoch: string } | undefined) | undefined
  let positionsByIssuer: Map<string, number[]> | undefined
  let cursorById: Map<string, { issuer: string; position: number }> | undefined
  const indexCall = (call: JournalEntry, index: number, knownIdentity?: { issuer: string; epoch: string }): void => {
    if (isPersonCall(call)) return
    const identity = knownIdentity ?? issuerOfGrant?.(call.grantId)
    const { historyStart, storedStart } = bounds()
    if (identity === undefined && index >= historyStart && index < storedStart) return
    if (identity === undefined) throw new Error(`The grant-call journal references a missing grant: ${call.grantId}.`)
    const positions = positionsByIssuer!.get(identity.issuer) ?? []
    cursorById!.set(call.id, { issuer: identity.issuer, position: positions.length })
    positions.push(index)
    positionsByIssuer!.set(identity.issuer, positions)
  }
  const positionsByStation = new Map<string, number[]>()
  const stationCursorById = new Map<string, { station: string; position: number }>()
  const indexStation = (call: JournalEntry, index: number): void => {
    const station = stationOfOperation(call.operation)
    if (station === null) return
    const positions = positionsByStation.get(station) ?? []
    stationCursorById.set(call.id, { station, position: positions.length })
    positions.push(index)
    positionsByStation.set(station, positions)
  }
  const positionsBySession = new Map<string, number[]>()
  const indexCaller = (call: JournalEntry, index: number): void => {
    if (isPersonCall(call)) return
    const positions = positionsBySession.get(call.sessionId) ?? []
    positions.push(index)
    positionsBySession.set(call.sessionId, positions)
  }
  const references = new Set<string>()
  const indexReference = (call: JournalEntry): void => {
    if (isPersonCall(call)) return
    references.add(call.grantId)
  }
  const reindex = (): void => {
    positionById.clear()
    positionsByStation.clear()
    stationCursorById.clear()
    positionsBySession.clear()
    references.clear()
    if (positionsByIssuer !== undefined) {
      positionsByIssuer = new Map()
      cursorById = new Map()
    }
    history.forEach((call, index) => {
      positionById.set(call.id, index)
      indexStation(call, index)
      indexCaller(call, index)
      indexReference(call)
      if (positionsByIssuer !== undefined) indexCall(call, index)
    })
  }
  reindex()
  const tailOf = (positions: readonly number[], limit: number): JournalEntry[] =>
    positions.slice(Math.max(0, positions.length - limit)).map((index) => JSON.parse(JSON.stringify(history[index])) as JournalEntry)
  let fenced = false
  let tail: Promise<void> = Promise.resolve()
  const fenceIfUncertain = (error: unknown): void => {
    if (error instanceof OwnerFileCommitUncertainError) fenced = true
  }
  const serialize = <T>(work: () => Promise<T>): Promise<T> => {
    const result = tail.then(work)
    tail = result.then(() => undefined, () => undefined)
    return result
  }
  const save = async (path: string, text: string): Promise<void> => {
    try { await write(path, text, 0o600) }
    catch (error) { fenceIfUncertain(error); throw error }
  }
  const keepAnswer = async (id: string, answer: string | null): Promise<void> => {
    if (answer === null) return
    try {
      if (!await privateDirectory(answersDirectory)) {
        await mkdir(answersDirectory, { mode: 0o700 })
        await syncOwnerDirectory(dirname(answersDirectory))
      }
    } catch (error) { fenceIfUncertain(error); throw error }
    await save(join(answersDirectory, answerName(id)), JSON.stringify({ answer }))
  }
  const compactAt = options.compactAt
  const report = reporterOf(options.report)
  const notCompacted = (error: unknown): void => {
    report("[tend] the grant-call journal could not be compacted; it keeps every call and tries again:", error)
  }
  const compactIfDue = async (): Promise<void> => {
    if (stored.paths.length < compactAt) return
    const through = history.at(-1)!.id
    const retained = retainedOf(history, through, keptCalls)
    if (retained === undefined) return notCompacted(new Error("The running calls alone exceed what the journal keeps."))
    try { await rename(directory, compacting) } catch (error) { return notCompacted(error) }
    try {
      await syncOwnerDirectory(dirname(directory))
      await write(historyPath, historyText(through, retained), 0o600)
    } catch (error) {
      if (error instanceof OwnerFileCommitUncertainError) { fenced = true; throw error }
      try {
        await rename(compacting, directory)
        await syncOwnerDirectory(dirname(directory))
      } catch (restoreError) { fenced = true; throw new AggregateError([error, restoreError], "The grant-call journal could not be compacted or restored.") }
      return notCompacted(error)
    }
    try {
      await rm(options.path, { force: true })
      await rm(compacting, { recursive: true, force: true })
      await syncOwnerDirectory(dirname(options.path))
    } catch (error) { fenced = true; throw error }
    legacy.calls.splice(0)
    stored.paths.splice(0)
    historyThrough = through
    historyCount = retained.length
    history.splice(0, history.length, ...retained)
    ids.clear()
    for (const call of retained) ids.add(call.id)
    reindex()
    try { await rm(answersDirectory, { recursive: true, force: true }) } catch (error) { notCompacted(error) }
  }
  const commit = async (entry: JournalEntry, identity?: { issuer: string; epoch: string }): Promise<void> => {
    const text = JSON.stringify(onDisk(entry))
    indexReference(entry)
    try {
      if (!await privateDirectory(directory)) {
        await mkdir(directory, { mode: 0o700 })
        await syncOwnerDirectory(dirname(directory))
      }
    } catch (error) { fenceIfUncertain(error); throw error }
    const path = join(directory, callName(stored.paths.length, entry.id))
    await save(path, text)
    await keepAnswer(entry.id, entry.answer)
    stored.paths.push(path)
    ids.add(entry.id)
    history.push(entry)
    positionById.set(entry.id, history.length - 1)
    indexStation(entry, history.length - 1)
    indexCaller(entry, history.length - 1)
    if (positionsByIssuer !== undefined) indexCall(entry, history.length - 1, identity)
    await compactIfDue()
  }
  const freshId = (): string => {
    const id = options.id()
    if (!validLabel(id) || ids.has(id)) throw new Error("Invocation id must be fresh.")
    return id
  }
  await compactIfDue()
  return {
    indexIssuers: (lookup: (grantId: string) => { issuer: string; epoch: string } | undefined): void => {
      issuerOfGrant = lookup
      positionsByIssuer = new Map()
      cursorById = new Map()
      try { history.forEach((call, index) => indexCall(call, index)) }
      catch (error) {
        issuerOfGrant = undefined
        positionsByIssuer = undefined
        cursorById = undefined
        throw error
      }
    },
    admit: (input: Admission, outcome: "admitted" | "refused" = "admitted"): Promise<GrantCall> => serialize(async () => {
      if (fenced) throw invalid()
      const refusal = refusalOf(input)
      if (refusal !== null) throw new Error(refusal)
      const id = freshId()
      const identity = issuerOfGrant?.(input.grantId)
      if (issuerOfGrant !== undefined && identity === undefined) throw new Error(`The grant-call journal references a missing grant: ${input.grantId}.`)
      const answer = outcome === "refused" && input.review !== undefined && input.review.verdict !== "allowed" ? input.review.reason : null
      const call: GrantCall = { ...input, input: recordedInput(input.input), inputHash: hashOfInput(input.input), id, outcome, answer, ...callMarksOf(input) }
      await commit(call, identity)
      return call
    }),
    admitPerson: (input: { operation: string; input: unknown; at: string }): Promise<PersonCall> => serialize(async () => {
      if (fenced) throw invalid()
      if (!validLabel(input.operation) || !validLabel(input.at)) throw new Error("Invalid person invocation.")
      const call: PersonCall = { id: freshId(), by: "person", operation: input.operation,
        inputHash: createHash("sha256").update(canonicalJson(input.input)).digest("hex"), at: input.at, outcome: "admitted", answer: null }
      await commit(call)
      return call
    }),
    finish: (id: string, outcome: Exclude<GrantCallOutcome, "admitted">, answer: string | null): Promise<void> => serialize(async () => {
      if (fenced) throw invalid()
      const index = positionById.get(id)
      if (index === undefined || history[index]!.outcome !== "admitted") throw new Error("Invocation is not unfinished.")
      const call = { ...history[index]!, outcome, answer: answer === null ? null : answer.slice(0, MAX_ANSWER_LENGTH) }
      const { historyStart, storedStart } = bounds()
      if (index < historyStart) {
        const next = history.slice(0, historyStart).map((entry, i) => onDisk(i === index ? call : entry))
        await save(options.path, JSON.stringify({ version: VERSION, calls: next }))
        await keepAnswer(id, call.answer)
      } else if (index < storedStart) {
        const next = history.slice(historyStart, storedStart).map((entry, i) => i === index - historyStart ? call : entry)
        await save(historyPath, historyText(historyThrough!, next))
      } else {
        await save(stored.paths[index - storedStart]!, JSON.stringify(onDisk(call)))
        await keepAnswer(id, call.answer)
      }
      history[index] = call
    }),
    issuerPage: (issuer: string, after: string | undefined, limit: number): Promise<{ calls: GrantCall[]; next: string | null }> => serialize(async () => {
      if (fenced) throw invalid()
      if (positionsByIssuer === undefined || cursorById === undefined) throw new Error("The grant-call issuer index is unavailable.")
      const cursor = after === undefined ? undefined : cursorById.get(after)
      if (after !== undefined && cursor?.issuer !== issuer) throw new Error("The issuer has an unknown grant-call cursor.")
      const positions = positionsByIssuer.get(issuer) ?? []
      const start = cursor === undefined ? 0 : cursor.position + 1
      const selected = positions.slice(start, start + limit)
      const calls = selected.map((index) => {
        options.observeRead?.("visited")
        const clone = JSON.parse(JSON.stringify(history[index])) as GrantCall
        options.observeRead?.("cloned")
        return clone
      })
      return { calls, next: start + calls.length < positions.length ? calls.at(-1)!.id : null }
    }),
    stationPage: (station: string, after: string | undefined, limit: number): Promise<{ calls: JournalEntry[]; next: string | null }> => serialize(async () => {
      if (fenced) throw invalid()
      const cursor = after === undefined ? undefined : stationCursorById.get(after)
      if (after !== undefined && cursor?.station !== station) throw new Error("The station has an unknown station-call cursor.")
      const positions = positionsByStation.get(station) ?? []
      const start = cursor === undefined ? 0 : cursor.position + 1
      const calls = positions.slice(start, start + limit).map((index) => JSON.parse(JSON.stringify(history[index])) as JournalEntry)
      return { calls, next: start + calls.length < positions.length ? calls.at(-1)!.id : null }
    }),
    sessionTail: (sessionId: string, limit: number): Promise<GrantCall[]> => serialize(async () => {
      if (fenced) throw invalid()
      return tailOf(positionsBySession.get(sessionId) ?? [], limit) as GrantCall[]
    }),
    references: (grantId: string): boolean => references.has(grantId),
    list: (): Promise<JournalEntry[]> => serialize(async () => {
      if (fenced) throw invalid()
      return JSON.parse(JSON.stringify(history)) as JournalEntry[]
    }),
  }
}

export type GrantJournal = Awaited<ReturnType<typeof openGrantJournal>>
