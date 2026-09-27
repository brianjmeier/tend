import { createHash, randomUUID } from "node:crypto"
import { lstat, mkdir, readdir } from "node:fs/promises"
import { dirname, join } from "node:path"
import { syncOwnerDirectory, writeOwnerFile } from "../state/owner-file"
import { readStableRegularFile } from "../state/stable-regular-file"

// Legacy bounds remain for validating existing files; history has no admission cap.
const MAX_LEGACY_BYTES = 1024 * 1024
const MAX_LEGACY_ENTRIES = 2_000
const MAX_CALL_BYTES = 32 * 1024
const MAX_INPUT_BYTES = 16 * 1024
const MAX_LABEL_LENGTH = 256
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
}
type Document = { version: 1; calls: GrantCall[] }
type JournalOptions = { path: string; write?: typeof writeOwnerFile; id?: () => string }
type Admission = Omit<GrantCall, "id" | "outcome">

const invalid = (): Error => new Error("The grant invocation journal is invalid or unsafe.")
const validLabel = (value: unknown): value is string => typeof value === "string" && value.length > 0 && value.length <= MAX_LABEL_LENGTH && !/[\u0000-\u001f\u007f]/u.test(value)
const exactKeys = (value: Record<string, unknown>, keys: string[]): boolean => Object.keys(value).length === keys.length && keys.every((key) => Object.hasOwn(value, key))
const validInput = (value: unknown): boolean => {
  try { return Buffer.byteLength(JSON.stringify(value), "utf8") <= MAX_INPUT_BYTES } catch { return false }
}
const parse = (text: string): unknown => {
  try { return JSON.parse(text) as unknown } catch { throw invalid() }
}
const decodeCall = (entry: unknown): GrantCall => {
  if (!entry || typeof entry !== "object" || Array.isArray(entry)) throw invalid()
  const call = entry as Record<string, unknown>
  if (!exactKeys(call, ["id", "grantId", "sessionId", "operation", "resource", "input", "at", "outcome"]) ||
    !validLabel(call.id) || !validLabel(call.grantId) || !validLabel(call.sessionId) ||
    !validLabel(call.operation) || !validLabel(call.resource) || !validLabel(call.at) || !validInput(call.input) ||
    (call.outcome !== "admitted" && call.outcome !== "succeeded" && call.outcome !== "refused" && call.outcome !== "unknown")) throw invalid()
  return { id: call.id, grantId: call.grantId, sessionId: call.sessionId, operation: call.operation, resource: call.resource, input: call.input, at: call.at, outcome: call.outcome }
}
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
const loadCalls = async (directory: string): Promise<{ calls: GrantCall[]; paths: string[] }> => {
  if (!await privateDirectory(directory)) return { calls: [], paths: [] }
  // An interrupted atomic replacement can leave its uncommitted temp behind.
  const names = (await readdir(directory)).filter((name) => !TEMP_FILE.test(name)).sort()
  const calls: GrantCall[] = []
  const paths: string[] = []
  for (const [index, name] of names.entries()) {
    const match = CALL_FILE.exec(name)
    if (!match || Number(match[1]) !== index) throw invalid()
    const path = join(directory, name)
    const call = decodeCall(parse(await privateFile(path, MAX_CALL_BYTES)))
    if (callName(index, call.id) !== name) throw invalid()
    calls.push(call)
    paths.push(path)
  }
  return { calls, paths }
}

/** Serial, private daemon journal. An admission is committed before it is returned. */
export const openGrantJournal = async (options: JournalOptions) => {
  const directory = `${options.path}.calls`
  const legacy = await loadLegacy(options.path)
  const stored = await loadCalls(directory)
  const calls = [...legacy.calls, ...stored.calls]
  const ids = new Set(calls.map((call) => call.id))
  if (ids.size !== calls.length) throw invalid()
  const paths = [...legacy.calls.map(() => options.path), ...stored.paths]
  const write = options.write ?? writeOwnerFile
  // A crash after admission may have run the action; persist unknown before serving reads.
  const recovered = calls.map((call) => call.outcome === "admitted" ? { ...call, outcome: "unknown" as const } : call)
  if (legacy.calls.some((call) => call.outcome === "admitted")) {
    await write(options.path, JSON.stringify({ version: VERSION, calls: recovered.slice(0, legacy.calls.length) }), 0o600)
  }
  for (let index = legacy.calls.length; index < calls.length; index++) {
    if (calls[index]!.outcome === "admitted") await write(paths[index]!, JSON.stringify(recovered[index]), 0o600)
  }
  const history = recovered
  let fenced = false
  let tail: Promise<void> = Promise.resolve()
  const serialize = <T>(work: () => Promise<T>): Promise<T> => {
    const result = tail.then(work)
    tail = result.then(() => undefined, () => undefined)
    return result
  }
  const save = async (path: string, text: string): Promise<void> => {
    try { await write(path, text, 0o600) }
    catch (error) { fenced = true; throw error }
  }
  return {
    admit: (input: Admission): Promise<GrantCall> => serialize(async () => {
      if (fenced) throw invalid()
      if (!validLabel(input.grantId) || !validLabel(input.sessionId) || !validLabel(input.operation) || !validLabel(input.resource) || !validLabel(input.at) || !validInput(input.input)) throw new Error("Invalid grant invocation.")
      const id = options.id?.() ?? randomUUID()
      if (!validLabel(id) || ids.has(id)) throw new Error("Invocation id must be fresh.")
      const call: GrantCall = { ...input, input: JSON.parse(JSON.stringify(input.input)) as unknown, id, outcome: "admitted" }
      const text = JSON.stringify(call)
      if (Buffer.byteLength(text, "utf8") > MAX_CALL_BYTES) throw new Error("Invalid grant invocation.")
      try {
        if (!await privateDirectory(directory)) {
          await mkdir(directory, { mode: 0o700 })
          await syncOwnerDirectory(dirname(directory))
        }
      } catch (error) { fenced = true; throw error }
      const path = join(directory, callName(stored.paths.length, id))
      await save(path, text)
      stored.paths.push(path)
      paths.push(path)
      ids.add(id)
      history.push(call)
      return call
    }),
    finish: (id: string, outcome: Exclude<GrantCallOutcome, "admitted">): Promise<void> => serialize(async () => {
      if (fenced) throw invalid()
      const index = history.findIndex((call) => call.id === id)
      if (index < 0 || history[index]!.outcome !== "admitted") throw new Error("Invocation is not unfinished.")
      const call = { ...history[index]!, outcome }
      if (index < legacy.calls.length) {
        const next = history.slice(0, legacy.calls.length).map((entry, i) => i === index ? call : entry)
        await save(options.path, JSON.stringify({ version: VERSION, calls: next }))
      } else {
        await save(paths[index]!, JSON.stringify(call))
      }
      history[index] = call
    }),
    list: (): Promise<GrantCall[]> => serialize(async () => {
      if (fenced) throw invalid()
      return JSON.parse(JSON.stringify(history)) as GrantCall[]
    }),
  }
}

export type GrantJournal = Awaited<ReturnType<typeof openGrantJournal>>
