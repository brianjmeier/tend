/** Isolated single-writer authored settlement proof. Clock and terminal are doubles;
 * overlapping activations, provider delivery and crash recovery are outside scope. */
import { open, readFile, rename, rm } from "node:fs/promises"
import { dirname } from "node:path"
import { defineContext, local, type ActionCaller, type Tend } from "tend"

type RequestInput = { requestId: string; version: number; question: string; expiresAt: number }
type Key = { requestId: string; version: number }
type RequestRecord = RequestInput & { requesterId: string; status: "pending" | "answered" | "withdrawn" | "expired" | "superseded"; response?: string }
type Draw = { requests: RequestRecord[] }
const store = process.env.TEND_HR_SETTLEMENT_STORE
const clock = process.env.TEND_HR_SETTLEMENT_CLOCK
const stopped = process.env.TEND_HR_SETTLEMENT_STOPPED
if (!store || !clock) throw new Error("The settlement fixture requires private store and clock paths.")
const now = async () => {
  const value: unknown = JSON.parse(await readFile(clock, "utf8"))
  if (typeof value !== "number" || !Number.isFinite(value)) throw new Error("Invalid fixture clock.")
  return value
}
const read = async (): Promise<RequestRecord[]> => {
  try { return JSON.parse(await readFile(store, "utf8")) as RequestRecord[] }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return []
    throw error
  }
}
const persist = async (records: RequestRecord[]) => {
  const staged = `${store}.${crypto.randomUUID()}`
  try {
    const file = await open(staged, "wx", 0o600)
    try { await file.writeFile(JSON.stringify(records)); await file.sync() }
    finally { await file.close() }
    await rename(staged, store)
    const directory = await open(dirname(store), "r")
    try { await directory.sync() }
    finally { await directory.close() }
  } finally { await rm(staged, { force: true }) }
}
let tail: Promise<unknown> = Promise.resolve()
const transact = <T,>(tend: Tend<Draw>, run: (records: RequestRecord[], time: number) => T) => {
  const result = tail.then(async () => {
    const records = await read()
    const time = await now()
    // Expiry is authored and lazy: reconcile before every action and on activation.
    // Persist it even if the attempted late mutation will be refused.
    let expired = false
    for (const record of records) if (record.status === "pending" && time >= record.expiresAt) {
      record.status = "expired"
      expired = true
    }
    if (expired) {
      await persist(records)
      await tend.draw({ requests: records })
    }
    const before = JSON.stringify(records)
    const output = run(records, time)
    if (JSON.stringify(records) !== before) await persist(records)
    await tend.draw({ requests: records })
    return output
  })
  tail = result.catch(() => {})
  return result
}
const resultOf = (record: RequestRecord) => ({ requestId: record.requestId, version: record.version, status: record.status, ...(record.response === undefined ? {} : { response: record.response }) })
const owner = (caller: ActionCaller, record?: RequestRecord) => {
  if (caller.kind !== "agent" || (record && record.requesterId !== caller.sessionId)) throw new Error("Only the requesting agent owns this request.")
  return caller.sessionId
}
const find = (records: RequestRecord[], key: Key) => {
  const record = records.find((entry) => entry.requestId === key.requestId && entry.version === key.version)
  if (!record) throw new Error("Unknown request revision.")
  return record
}
const settle = (record: RequestRecord, status: "answered" | "withdrawn", response?: string) => {
  if (record.status === status && record.response === response) return resultOf(record)
  if (record.status !== "pending") throw new Error("This request revision is already terminal.")
  record.status = status
  if (response !== undefined) record.response = response
  return resultOf(record)
}
export default defineContext<Draw>({
  id: "human-request-settlement", title: "Settlement proof", machine: local({ terminal: {
    id: "fixture", spawn: () => ({ result: Promise.resolve(crypto.randomUUID()), retire: async () => {} }),
    alive: async (id) => stopped === undefined || !(JSON.parse(await readFile(stopped, "utf8")) as string[]).includes(id),
    kill: async () => {}, attach: () => ({ argv: ["fixture"] }),
  } }),
  inbox: (draw) => draw.requests.filter((record) => record.status === "pending").map((record) => ({
    id: `${record.requestId}:${record.version}`, kind: "needs", title: record.question, what: "Supply context",
    at: new Date(record.expiresAt).toISOString(), target: { kind: "desk", key: record.requestId },
  })),
  loop: { every: "60m", run: (tend) => transact(tend, () => {}) },
  actions: {
    request: {
      description: "Register or replace an authored request revision.",
      input: { requestId: "string", version: "number", question: "string", expiresAt: "number" },
      run: (tend, input: RequestInput, ctx) => transact(tend, (records, time) => {
        const requesterId = owner(ctx.caller)
        if (!input.requestId.trim() || !input.question.trim() || !Number.isSafeInteger(input.version) || input.version < 1 || !Number.isFinite(new Date(input.expiresAt).getTime())) throw new Error("Invalid request identity, version or deadline.")
        const revisions = records.filter((record) => record.requestId === input.requestId)
        const previous = revisions.at(-1)
        if (previous) owner(ctx.caller, previous)
        const existing = revisions.find((record) => record.version === input.version)
        if (existing) {
          if (existing.question !== input.question || existing.expiresAt !== input.expiresAt) throw new Error("This revision already has different input.")
          return resultOf(existing)
        }
        if (input.version !== (previous?.version ?? 0) + 1 || input.expiresAt <= time) throw new Error("A new revision needs the next version and a future deadline.")
        if (previous?.status === "pending") previous.status = "superseded"
        const record: RequestRecord = { ...input, requesterId, status: "pending" }
        records.push(record)
        return resultOf(record)
      }),
    },
    reply: {
      description: "Answer a pending authored revision.", access: "user",
      input: { requestId: "string", version: "number", response: "string" },
      run: (tend, input: Key & { response: string }) => transact(tend, (records) => {
        if (!input.response.trim()) throw new Error("The response must not be blank.")
        return settle(find(records, input), "answered", input.response)
      }),
    },
    withdraw: {
      description: "Withdraw the requesting agent's pending revision.",
      input: { requestId: "string", version: "number" },
      run: (tend, input: Key, ctx) => transact(tend, (records) => {
        const record = find(records, input)
        owner(ctx.caller, record)
        return settle(record, "withdrawn")
      }),
    },
    result: {
      // All contexts may reach this action; the stamped requester identity still owns the result.
      access: "all",
      description: "Recover the requesting agent's durable result for one revision.",
      input: { requestId: "string", version: "number" },
      run: (tend, input: Key, ctx) => transact(tend, (records) => {
        const record = find(records, input)
        owner(ctx.caller, record)
        return resultOf(record)
      }),
    },
  },
})
