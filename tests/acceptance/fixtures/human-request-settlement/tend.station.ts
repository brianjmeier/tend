/** Authored settlement across overlapping activations. Clock and terminal are doubles;
 * provider delivery and process/crash recovery remain outside this proof. */
import { mkdir, open, readFile, realpath, rename, rm, rmdir, writeFile } from "node:fs/promises"
import { basename, dirname, join } from "node:path"
import { setTimeout as delay } from "node:timers/promises"
import { defineStation, local, type ActionCaller, type Tend } from "tend"

type RequestInput = { requestId: string; version: number; question: string; expiresAt: number }
type Key = { requestId: string; version: number }
type RequestRecord = RequestInput & { requesterId: string; status: "pending" | "answered" | "withdrawn" | "expired" | "superseded"; response?: string }
type Draw = { requests: RequestRecord[] }
const store = process.env.TEND_HR_SETTLEMENT_STORE
const clock = process.env.TEND_HR_SETTLEMENT_CLOCK
const stopped = process.env.TEND_HR_SETTLEMENT_STOPPED
const commitBarrier = process.env.TEND_HR_SETTLEMENT_COMMIT_BARRIER
if (!store || !clock) throw new Error("The settlement fixture requires private store and clock paths.")
const now = async () => {
  const value: unknown = JSON.parse(await readFile(clock, "utf8"))
  if (typeof value !== "number" || !Number.isFinite(value)) throw new Error("Invalid fixture clock.")
  return value
}
const read = async (path: string): Promise<RequestRecord[]> => {
  try { return JSON.parse(await readFile(path, "utf8")) as RequestRecord[] }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return []
    throw error
  }
}
// Proof-only one-shot pauses around the durable commit. The post-commit pause
// deliberately ignores cancellation: retirement must join already-issued work.
const pauseCommit = async (phase: "before-commit" | "after-commit", signal: AbortSignal, proof: { claimed: boolean }) => {
  if (!commitBarrier) return
  try {
    const armed = await readFile(`${commitBarrier}.armed`, "utf8")
    if ((armed || "before-commit") !== phase) return
    await rename(`${commitBarrier}.armed`, `${commitBarrier}.claimed`)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return
    throw error
  }
  proof.claimed = true
  await writeFile(`${commitBarrier}.entered`, "")
  const deadline = Date.now() + 10_000
  for (;;) {
    if (phase === "before-commit") signal.throwIfAborted()
    try { await readFile(`${commitBarrier}.release`); return }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error }
    if (Date.now() >= deadline) throw new Error("The proof commit barrier timed out.")
    await delay(5, undefined, phase === "before-commit" ? { signal } : undefined)
  }
}
const persist = async (path: string, records: RequestRecord[], signal: AbortSignal) => {
  const staged = `${path}.${crypto.randomUUID()}`
  const proof = { claimed: false }
  try {
    signal.throwIfAborted()
    const file = await open(staged, "wx", 0o600)
    try { await file.writeFile(JSON.stringify(records)); await file.sync() }
    finally { await file.close() }
    await pauseCommit("before-commit", signal, proof)
    signal.throwIfAborted()
    await rename(staged, path)
    const directory = await open(dirname(path), "r")
    try { await directory.sync() }
    finally { await directory.close() }
    await pauseCommit("after-commit", signal, proof)
  } finally {
    await rm(staged, { force: true })
    if (proof.claimed) await writeFile(`${commitBarrier}.drained`, "")
  }
}
const transact = <T,>(tend: Tend<Draw>, run: (records: RequestRecord[], time: number) => T) => tend.manage(() => {
  const cancellation = new AbortController()
  const { signal } = cancellation
  const result = (async () => {
    const path = join(await realpath(dirname(store)), basename(store))
    const lock = `${path}.lock`
    let deadline: number | undefined
    // Every activation uses the same private lock. Never steal a stale lock;
    // process-death recovery is deliberately outside this fixture's contract.
    // A holder is waited out for two seconds of the fixture's clock, which
    // moves only when the proof moves it.
    for (;;) {
      signal.throwIfAborted()
      try { await mkdir(lock, { mode: 0o700 }); break }
      catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error
        if (deadline === undefined) {
          deadline = (await now()) + 2_000
          if (commitBarrier) await writeFile(`${commitBarrier}.waiting`, "")
        }
        if ((await now()) >= deadline) throw new Error("The authored request store is busy.")
        await delay(5, undefined, { signal })
      }
    }
    try {
      signal.throwIfAborted()
      const records = await read(path)
      const time = await now()
      signal.throwIfAborted()
      // Expiry is durable even when the attempted mutation is refused.
      let expired = false
      for (const record of records) if (record.status === "pending" && time >= record.expiresAt) {
        record.status = "expired"
        expired = true
      }
      if (expired) {
        await persist(path, records, signal)
        signal.throwIfAborted()
        await tend.draw({ requests: records })
      }
      const before = JSON.stringify(records)
      signal.throwIfAborted()
      const output = run(records, time)
      if (JSON.stringify(records) !== before) await persist(path, records, signal)
      signal.throwIfAborted()
      await tend.draw({ requests: records })
      return output
    } finally { await rmdir(lock) }
  })()
  return { result, teardown: async () => {
    cancellation.abort()
    // Releasing the lock belongs to raw completion, never to cancellation.
    await result.catch(() => {})
  } }
})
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
export default defineStation<Draw>({
  id: "human-request-settlement", title: "Settlement proof", machine: local({ terminal: {
    id: "fixture", spawn: () => ({ result: Promise.resolve(crypto.randomUUID()), retire: async () => {} }),
    alive: async (id) => stopped === undefined || !(JSON.parse(await readFile(stopped, "utf8")) as string[]).includes(id),
    kill: async () => {}, attach: () => ({ argv: ["fixture"] }),
  } }),
  sessionCapabilities: { forSession: () => [{
    resources: ["@action"],
    operations: [
      "actions.human-request-settlement.request",
      "actions.human-request-settlement.withdraw",
      "actions.human-request-settlement.result",
    ],
  }] },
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
      // All stations may reach this action; the stamped requester identity still owns the result.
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
