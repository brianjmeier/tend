import { randomUUID } from "node:crypto"
import { lstat } from "node:fs/promises"
import { writeOwnerFile } from "../state/owner-file"
import { readStableRegularFile } from "../state/stable-regular-file"

const MAX_DOCUMENT_BYTES = 1024 * 1024
const MAX_ENTRIES = 2_000
const MAX_INPUT_BYTES = 16 * 1024
const MAX_LABEL_LENGTH = 256
const VERSION = 1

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

const decode = (text: string): Document => {
  let value: unknown
  try { value = JSON.parse(text) } catch { throw invalid() }
  if (!value || typeof value !== "object" || Array.isArray(value) || !exactKeys(value as Record<string, unknown>, ["version", "calls"])) throw invalid()
  const document = value as Record<string, unknown>
  if (document.version !== VERSION || !Array.isArray(document.calls) || document.calls.length > MAX_ENTRIES) throw invalid()
  const ids = new Set<string>()
  const calls = document.calls.map((entry): GrantCall => {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) throw invalid()
    const call = entry as Record<string, unknown>
    if (!exactKeys(call, ["id", "grantId", "sessionId", "operation", "resource", "input", "at", "outcome"]) ||
      !validLabel(call.id) || ids.has(call.id) || !validLabel(call.grantId) || !validLabel(call.sessionId) ||
      !validLabel(call.operation) || !validLabel(call.resource) || !validLabel(call.at) || !validInput(call.input) ||
      (call.outcome !== "admitted" && call.outcome !== "succeeded" && call.outcome !== "refused" && call.outcome !== "unknown")) throw invalid()
    ids.add(call.id)
    return { id: call.id, grantId: call.grantId, sessionId: call.sessionId, operation: call.operation, resource: call.resource, input: call.input, at: call.at, outcome: call.outcome }
  })
  return { version: VERSION, calls }
}

const load = async (path: string): Promise<Document> => {
  try { await lstat(path) } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return { version: VERSION, calls: [] }
    throw error
  }
  const bytes = await readStableRegularFile({ path, maximumSize: MAX_DOCUMENT_BYTES,
    accepts: (stat) => stat.nlink === 1 && (stat.mode & 0o777) === 0o600 && (typeof process.getuid !== "function" || stat.uid === process.getuid()), refused: invalid })
  return decode(new TextDecoder("utf-8", { fatal: true }).decode(bytes))
}

/** Serial, private daemon journal. An admission is committed before it is returned. */
export const openGrantJournal = async (options: JournalOptions) => {
  let document = await load(options.path)
  const pending = document.calls.filter((call) => call.outcome === "admitted")
  if (pending.length) {
    document = { version: VERSION, calls: document.calls.map((call) => call.outcome === "admitted" ? { ...call, outcome: "unknown" } : call) }
    const text = JSON.stringify(document)
    await (options.write ?? writeOwnerFile)(options.path, text, 0o600)
  }
  let fenced = false
  let tail: Promise<void> = Promise.resolve()
  const serialize = <T>(work: () => Promise<T>): Promise<T> => {
    const result = tail.then(work)
    tail = result.then(() => undefined, () => undefined)
    return result
  }
  const save = async (next: Document): Promise<void> => {
    const text = JSON.stringify(next)
    if (Buffer.byteLength(text, "utf8") > MAX_DOCUMENT_BYTES || next.calls.length > MAX_ENTRIES) throw new Error("The grant invocation journal is full.")
    try { await (options.write ?? writeOwnerFile)(options.path, text, 0o600) }
    catch (error) { fenced = true; throw error }
    document = next
  }
  return {
    admit: (input: Admission): Promise<GrantCall> => serialize(async () => {
      if (fenced) throw invalid()
      if (!validLabel(input.grantId) || !validLabel(input.sessionId) || !validLabel(input.operation) || !validLabel(input.resource) || !validLabel(input.at) || !validInput(input.input)) throw new Error("Invalid grant invocation.")
      const id = options.id?.() ?? randomUUID()
      if (!validLabel(id) || document.calls.some((call) => call.id === id)) throw new Error("Invocation id must be fresh.")
      const call: GrantCall = { ...input, input: JSON.parse(JSON.stringify(input.input)) as unknown, id, outcome: "admitted" }
      await save({ version: VERSION, calls: [...document.calls, call] })
      return call
    }),
    finish: (id: string, outcome: Exclude<GrantCallOutcome, "admitted">): Promise<void> => serialize(async () => {
      if (fenced) throw invalid()
      const index = document.calls.findIndex((call) => call.id === id)
      if (index < 0 || document.calls[index]!.outcome !== "admitted") throw new Error("Invocation is not unfinished.")
      const calls = document.calls.map((call, i) => i === index ? { ...call, outcome } : call)
      await save({ version: VERSION, calls })
    }),
    list: (): Promise<GrantCall[]> => serialize(async () => {
      if (fenced) throw invalid()
      return JSON.parse(JSON.stringify(document.calls)) as GrantCall[]
    }),
  }
}

export type GrantJournal = Awaited<ReturnType<typeof openGrantJournal>>
