/** Authored HR proof with orderly reload/restart recovery.
 * Not a reusable store: overlapping generations, expiry and withdrawal remain unproven. */
import { open, readFile, rename, rm } from "node:fs/promises"
import { dirname } from "node:path"
import { defineStation, local, type ActionCaller, type Tend, type Terminal } from "tend"

type RequestRecord = {
  id: string
  version: number
  requesterId: string
  meaning: "choice" | "context"
  question: string
  options: string[]
  createdAt: string
  response?: string
}
type Draw = { requests: RequestRecord[] }
const storePath = process.env.TEND_HR_FIXTURE_STORE
if (storePath === undefined) throw new Error("This proof needs an isolated TEND_HR_FIXTURE_STORE.")
let tail: Promise<unknown> = Promise.resolve()
const serial = <T,>(run: () => Promise<T>): Promise<T> => {
  const result = tail.then(run)
  tail = result.catch(() => {})
  return result
}
const read = async (): Promise<RequestRecord[]> => {
  try { return JSON.parse(await readFile(storePath, "utf8")) as RequestRecord[] }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return []
    throw error
  }
}
const persist = async (records: RequestRecord[]): Promise<void> => {
  const staged = `${storePath}.${crypto.randomUUID()}`
  try {
    const file = await open(staged, "wx", 0o600)
    try {
      await file.writeFile(JSON.stringify(records))
      await file.sync()
    } finally { await file.close() }
    await rename(staged, storePath)
    const directory = await open(dirname(storePath), "r")
    try { await directory.sync() }
    finally { await directory.close() }
  } finally { await rm(staged, { force: true }) }
}
const resultOf = (record: RequestRecord) => ({
  requestId: record.id, version: record.version,
  ...(record.response === undefined ? { status: "pending" } : { status: "answered", response: record.response }),
})
const requester = (caller: ActionCaller): string => {
  if (caller.kind !== "agent") throw new Error("This authored request belongs to an agent.")
  return caller.sessionId
}
const requireOwner = (record: RequestRecord, caller: ActionCaller): void => {
  if (caller.kind !== "user" && caller.sessionId !== record.requesterId) throw new Error("This is another agent's request.")
}
const find = (records: RequestRecord[], id: string): RequestRecord => {
  const record = records.find((candidate) => candidate.id === id)
  if (record === undefined) throw new Error("The request does not exist.")
  return record
}
const register = (tend: Tend<Draw>, caller: ActionCaller, input: { requestId: string; question: string }, options: string[], meaning: RequestRecord["meaning"]) => serial(async () => {
  const requesterId = requester(caller)
  if (input.requestId.trim() === "" || input.question.trim() === "") throw new Error("A request needs an identity and question.")
  const records = await read()
  let record = records.find((candidate) => candidate.id === input.requestId)
  if (record !== undefined) {
    requireOwner(record, caller)
    if (record.meaning !== meaning || record.question !== input.question || JSON.stringify(record.options) !== JSON.stringify(options)) throw new Error("The request identity already has different input.")
  } else {
    record = { id: input.requestId, version: 1, requesterId, meaning, question: input.question, options, createdAt: new Date().toISOString() }
    records.push(record)
    await persist(records)
  }
  await tend.draw({ requests: records })
  return resultOf(record)
})

// The sole system double is a terminal that records no process or provider work.
const terminal: Terminal = {
  id: "human-request-fixture",
  spawn: () => ({ result: Promise.resolve(crypto.randomUUID()), retire: async () => {} }),
  alive: async () => true,
  kill: async () => {},
  attach: () => ({ argv: ["fixture"] }),
}
export default defineStation<Draw>({
  id: "human-requests", title: "Human request proof", machine: local({ terminal }),
  inbox: (draw) => draw.requests.filter((record) => record.response === undefined).map((record) => ({
    id: record.id, kind: "needs", title: record.question,
    what: record.meaning === "choice" ? "Choose one option" : "Supply context",
    at: record.createdAt, target: { kind: "desk", key: record.id },
  })),
  loop: {
    every: "60m",
    run: (tend) => serial(async () => { await tend.draw({ requests: await read() }) }),
  },
  actions: {
    "request-choice": {
      description: "Ask the person to choose one of these options.",
      input: { requestId: "string", question: "string", options: { type: "array", items: "string" } },
      run(tend, input: { requestId: string; question: string; options: string[] }, ctx) {
        if (input.options.length < 2 || input.options.some((option) => option.trim() === "")) throw new Error("Provide at least two nonempty choices.")
        return register(tend, ctx.caller, input, input.options, "choice")
      },
    },
    "request-context": {
      description: "Ask the person for a free-text constraint.",
      input: { requestId: "string", question: "string" },
      run: (tend, input: { requestId: string; question: string }, ctx) => register(tend, ctx.caller, input, [], "context"),
    },
    reply: {
      description: "Answer one authored request at its current version.", access: "user",
      input: { requestId: "string", version: "number", response: "string" },
      run: (tend, input: { requestId: string; version: number; response: string }) => serial(async () => {
        const records = await read()
        const record = find(records, input.requestId)
        if (record.version !== input.version) throw new Error("The request version is stale.")
        if (input.response.trim() === "" || (record.meaning === "choice" && !record.options.includes(input.response))) throw new Error("That response does not answer this request.")
        if (record.response !== undefined && record.response !== input.response) throw new Error("The request already has another answer.")
        if (record.response === undefined) {
          record.response = input.response
          await persist(records)
        }
        await tend.draw({ requests: records })
        return resultOf(record)
      }),
    },
    result: {
      description: "Read this logical request's current result using a fresh tool invocation.",
      input: { requestId: "string" },
      run: (_tend, input: { requestId: string }, ctx) => serial(async () => {
        const record = find(await read(), input.requestId)
        requireOwner(record, ctx.caller)
        return resultOf(record)
      }),
    },
  },
})
