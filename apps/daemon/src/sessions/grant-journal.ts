import { createHash } from "node:crypto"
import { lstat, mkdir, readdir, rename, rm } from "node:fs/promises"
import { dirname, join } from "node:path"
import { OwnerFileCommitUncertainError, syncOwnerDirectory, writeOwnerFile } from "../state/owner-file"
import { readStableRegularFile } from "../state/stable-regular-file"
import { reporterOf, type Report } from "../runtime/report"
import { canonicalJson } from "../../../../packages/tend/src/canonical-json"
import type { CallVia, GrantCallReview } from "../../../../packages/tend/src/handle"

export type { CallVia, GrantCallReview }

const MAX_LEGACY_BYTES = 1024 * 1024
const MAX_LEGACY_ENTRIES = 2_000
const MAX_CALL_BYTES = 32 * 1024
const MAX_INPUT_BYTES = 16 * 1024
const MAX_LABEL_LENGTH = 256
const RETAINED_CALLS = 2_000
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
type JournalOptions = {
  path: string
  write?: typeof writeOwnerFile
  id: () => string
  observeRead?: (kind: "visited" | "cloned") => void
  retainedCalls?: number
  report?: Report
}
type Admission = Omit<GrantCall, "id" | "outcome" | "answer">

const invalid = (): Error => new Error("The grant invocation journal is invalid or unsafe.")
const validLabel = (value: unknown): value is string => typeof value === "string" && value.length > 0 && value.length <= MAX_LABEL_LENGTH && !/[\u0000-\u001f\u007f]/u.test(value)
const exactKeys = (value: Record<string, unknown>, keys: string[]): boolean => Object.keys(value).length === keys.length && keys.every((key) => Object.hasOwn(value, key))
const validInput = (value: unknown): boolean => {
  try { return Buffer.byteLength(JSON.stringify(value), "utf8") <= MAX_INPUT_BYTES } catch { return false }
}
const isPlainObject = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value)
const validReview = (value: unknown): value is GrantCallReview => {
  if (!isPlainObject(value)) return false
  const review = value
  if (review.verdict === "allowed") return exactKeys(review, ["verdict"])
  return (review.verdict === "refused" || review.verdict === "failed") && exactKeys(review, ["verdict", "reason"]) &&
    typeof review.reason === "string" && review.reason.length > 0 && review.reason.length <= MAX_REVIEW_REASON_LENGTH
}
const ANSWER_FILE = /^([0-9a-f]{64})\.json$/u
const answerName = (id: string): string => `${createHash("sha256").update(id).digest("hex")}.json`
const onDisk = (entry: JournalEntry): Omit<JournalEntry, "answer"> => {
  const { answer: _answer, ...rest } = entry
  return rest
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
  const marks = ["review", "via"].filter((key) => Object.hasOwn(call, key))
  if (!exactKeys(call, [...keys, ...marks]) || (call.review !== undefined && !validReview(call.review)) || (call.via !== undefined && !validVia(call.via)) ||
    !validLabel(call.id) || !validLabel(call.grantId) || !validLabel(call.sessionId) ||
    !validLabel(call.operation) || !validLabel(call.resource) || !validLabel(call.at) || !validInput(call.input) ||
    (call.outcome !== "admitted" && call.outcome !== "succeeded" && call.outcome !== "refused" && call.outcome !== "unknown")) throw invalid()
  return { id: call.id, grantId: call.grantId, sessionId: call.sessionId, operation: call.operation, resource: call.resource, input: call.input, at: call.at, outcome: call.outcome, answer: null,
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
const loadLegacy = async (path: string): Promise<Document> => {
  try { await lstat(path) } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return { version: VERSION, calls: [] }
    throw error
  }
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
  let stat
  try { stat = await lstat(path) } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return false
    throw error
  }
  if (!stat.isDirectory() || (stat.mode & 0o777) !== 0o700 ||
    (typeof process.getuid === "function" && stat.uid !== process.getuid())) throw invalid()
  return true
}
const loadCalls = async (directory: string): Promise<{ calls: JournalEntry[]; paths: string[] }> => {
  if (!await privateDirectory(directory)) return { calls: [], paths: [] }
  const names = (await readdir(directory)).filter((name) => !TEMP_FILE.test(name)).sort()
  const calls: JournalEntry[] = []
  const paths: string[] = []
  for (const [index, name] of names.entries()) {
    const match = CALL_FILE.exec(name)
    if (!match || Number(match[1]) !== index) throw invalid()
    const path = join(directory, name)
    const call = decodeEntry(parse(await privateFile(path, MAX_CALL_BYTES)))
    if (callName(index, call.id) !== name) throw invalid()
    calls.push(call)
    paths.push(path)
  }
  return { calls, paths }
}

const loadAnswers = async (directory: string): Promise<Map<string, string>> => {
  const answers = new Map<string, string>()
  if (!await privateDirectory(directory)) return answers
  for (const name of await readdir(directory)) {
    if (!ANSWER_FILE.test(name)) continue
    const value = parse(await privateFile(join(directory, name), MAX_CALL_BYTES))
    if (!value || typeof value !== "object" || Array.isArray(value) || !exactKeys(value as Record<string, unknown>, ["answer"])) throw invalid()
    const answer = (value as Record<string, unknown>).answer
    if (typeof answer !== "string" || answer.length > MAX_ANSWER_LENGTH) throw invalid()
    answers.set(name, answer)
  }
  return answers
}

const recoverPrune = async (directory: string): Promise<void> => {
  const next = `${directory}.next`
  if (!await privateDirectory(directory) && await privateDirectory(next)) {
    await rename(next, directory)
    await syncOwnerDirectory(dirname(directory))
  }
  await rm(next, { recursive: true, force: true })
  await rm(`${directory}.old`, { recursive: true, force: true })
}

export const openGrantJournal = async (options: JournalOptions) => {
  const directory = `${options.path}.calls`
  const answersDirectory = `${options.path}.answers`
  await recoverPrune(directory)
  const legacy = await loadLegacy(options.path)
  const stored = await loadCalls(directory)
  const answers = await loadAnswers(answersDirectory)
  const calls = [...legacy.calls, ...stored.calls].map((call) => ({ ...call, answer: answers.get(answerName(call.id)) ?? null }))
  const ids = new Set(calls.map((call) => call.id))
  if (ids.size !== calls.length) throw invalid()
  const paths = [...legacy.calls.map(() => options.path), ...stored.paths]
  const write = options.write ?? writeOwnerFile
  const recovered = calls.map((call) => call.outcome === "admitted" ? { ...call, outcome: "unknown" as const } : call)
  if (legacy.calls.some((call) => call.outcome === "admitted")) {
    await write(options.path, JSON.stringify({ version: VERSION, calls: recovered.slice(0, legacy.calls.length).map(onDisk) }), 0o600)
  }
  for (let index = legacy.calls.length; index < calls.length; index++) {
    if (calls[index]!.outcome === "admitted") await write(paths[index]!, JSON.stringify(onDisk(recovered[index]!)), 0o600)
  }
  const history = recovered
  const positionById = new Map(history.map((call, index) => [call.id, index]))
  let issuerOfGrant: ((grantId: string) => { issuer: string; epoch: string } | undefined) | undefined
  let positionsByIssuer: Map<string, number[]> | undefined
  let cursorById: Map<string, { issuer: string; position: number }> | undefined
  const indexCall = (call: JournalEntry, index: number, knownIdentity?: { issuer: string; epoch: string }): void => {
    if (isPersonCall(call)) return
    const identity = knownIdentity ?? issuerOfGrant?.(call.grantId)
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
  const references = new Map<string, number>()
  const indexReference = (call: JournalEntry): void => {
    if (isPersonCall(call)) return
    references.set(call.grantId, (references.get(call.grantId) ?? 0) + 1)
  }
  history.forEach((call, index) => { indexStation(call, index); indexCaller(call, index); indexReference(call) })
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
  const retainedCalls = options.retainedCalls ?? RETAINED_CALLS
  const report = reporterOf(options.report)
  const pruneIfDue = async (): Promise<void> => {
    const recorded = history.slice(legacy.calls.length)
    if (recorded.length < 2 * retainedCalls) return
    const firstUnfinished = recorded.findIndex((call) => call.outcome === "admitted")
    const cut = firstUnfinished < 0
      ? recorded.length - retainedCalls
      : Math.min(recorded.length - retainedCalls, firstUnfinished)
    if (cut < retainedCalls) return
    const retained = recorded.slice(cut)
    const next = `${directory}.next`
    const retainedPaths = retained.map((call, sequence) => join(directory, callName(sequence, call.id)))
    try {
      await rm(next, { recursive: true, force: true })
      await mkdir(next, { mode: 0o700 })
      for (const [sequence, call] of retained.entries()) {
        await write(join(next, callName(sequence, call.id)), JSON.stringify(onDisk(call)), 0o600)
      }
      await syncOwnerDirectory(next)
    } catch (error) {
      report("[tend] the grant-call journal could not be pruned; it keeps every call and tries again:", error)
      await rm(next, { recursive: true, force: true }).catch(() => undefined)
      return
    }
    try {
      await rename(directory, `${directory}.old`)
      await rename(next, directory)
      await syncOwnerDirectory(dirname(directory))
    } catch (error) { fenced = true; throw error }
    const dropped = recorded.slice(0, cut)
    history.splice(legacy.calls.length, history.length, ...retained)
    paths.splice(legacy.calls.length, paths.length, ...retainedPaths)
    stored.paths.splice(0, stored.paths.length, ...retainedPaths)
    for (const call of dropped) ids.delete(call.id)
    reindex()
    await rm(`${directory}.old`, { recursive: true, force: true })
    for (const call of dropped) await rm(join(answersDirectory, answerName(call.id)), { force: true })
  }
  const commit = async (entry: JournalEntry, identity?: { issuer: string; epoch: string }): Promise<void> => {
    const text = JSON.stringify(onDisk(entry))
    if (Buffer.byteLength(text, "utf8") > MAX_CALL_BYTES) throw new Error("Invalid grant invocation.")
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
    paths.push(path)
    ids.add(entry.id)
    history.push(entry)
    positionById.set(entry.id, history.length - 1)
    indexStation(entry, history.length - 1)
    indexCaller(entry, history.length - 1)
    if (positionsByIssuer !== undefined) indexCall(entry, history.length - 1, identity)
    await pruneIfDue()
  }
  const freshId = (): string => {
    const id = options.id()
    if (!validLabel(id) || ids.has(id)) throw new Error("Invocation id must be fresh.")
    return id
  }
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
      if (!validLabel(input.grantId) || !validLabel(input.sessionId) || !validLabel(input.operation) || !validLabel(input.resource) || !validLabel(input.at) || !validInput(input.input) ||
        (input.review !== undefined && !validReview(input.review)) || (input.via !== undefined && !validVia(input.via))) throw new Error("Invalid grant invocation.")
      const id = freshId()
      const identity = issuerOfGrant?.(input.grantId)
      if (issuerOfGrant !== undefined && identity === undefined) throw new Error(`The grant-call journal references a missing grant: ${input.grantId}.`)
      const answer = outcome === "refused" && input.review !== undefined && input.review.verdict !== "allowed" ? input.review.reason : null
      const call: GrantCall = { ...input, input: JSON.parse(JSON.stringify(input.input)) as unknown, id, outcome, answer, ...callMarksOf(input) }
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
      if (index < legacy.calls.length) {
        const next = history.slice(0, legacy.calls.length).map((entry, i) => onDisk(i === index ? call : entry))
        await save(options.path, JSON.stringify({ version: VERSION, calls: next }))
      } else {
        await save(paths[index]!, JSON.stringify(onDisk(call)))
      }
      await keepAnswer(id, call.answer)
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
