import { describe, expect, test } from "bun:test"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"

import type { TendChatPort, TendChatStreamLine } from "../../../protocol/src/client"
import type { ConversationPreview, ConversationProgressEvent } from "../../../protocol/src/conversation-wire"
import { CONVERSATION_MAX_PARALLEL_READS, ConversationReadFailure, spokenFingerprint, withOpenQuestions, type Said, type SentTurn } from "../../../protocol/src/conversation-pages"
import type { ConversationAskRequest, ConversationItem, ConversationPart, ConversationProgramsAnswer, ConversationPromptAnswer, ProgramDescription, UsageLimit } from "../../../tend/src/index"
import { createChatController, type ChatController } from "./chat-session"
import { testClock, type TestClock } from "../../../protocol/src/test-clock"
import { TransientFailure, UNREACHABLE_AFTER_MS } from "../../../protocol/src/connection-state"

const loopTurn = (): Promise<void> => new Promise(resolve => setTimeout(resolve, 0))

const until = async <T>(clock: TestClock, work: Promise<T>): Promise<T> => {
  let done = false
  const watched = work.finally(() => { done = true })
  watched.catch(() => {})
  while (!done) {
    if (!(await clock.next())) await loopTurn()
  }
  return watched
}

let refuseNext = false

const dropUntilLost = async (w: { controller: ChatController; close: () => void; flush: () => void; clock: TestClock }): Promise<{ waits: number[]; liveThrough: number }> => {
  const waits: number[] = []
  let liveThrough = 0
  for (let drop = 0; drop < 40 && w.controller.getModel().connection !== "lost"; drop += 1) {
    w.close()
    w.flush()
    if (w.controller.getModel().connection === "lost") break
    liveThrough += 1
    waits.push(...w.clock.pending())
    await w.clock.next()
  }
  return { waits, liveThrough }
}

const userRows = (w: { controller: ChatController }) =>
  w.controller.getModel().entries.filter((entry) => entry.kind === "user")


const user = (text: string): ConversationItem => ({ role: "user", parts: [{ kind: "text", text }] })
const agent = (...parts: ConversationPart[]): ConversationItem => ({ role: "agent", parts })
const say = (text: string): ConversationItem => agent({ kind: "text", text })
const result = (callId: string, name: string, output: string, extra: { detail?: unknown; failed?: boolean } = {}): ConversationItem =>
  ({ role: "tool", parts: [{ kind: "tool", callId, name, state: extra.failed ? "failed" : "done", output, ...(extra.detail === undefined ? {} : { detail: extra.detail }) }] })
const compaction = (summary: string): ConversationItem => ({ role: "note", parts: [{ kind: "note", text: summary, note: "compaction" }] })
const yesNo = [{ value: "yes", label: "Yes" }, { value: "no", label: "No" }]
const PROGRAM: ProgramDescription = {
  settings: [
    { id: "model", label: "Model", kind: "choice", value: "fake/fake", options: [{ value: "fake/fake", label: "Fake" }] },
    { id: "effort", label: "Thinking", kind: "choice", value: "high", options: [{ value: "low", label: "low" }, { value: "high", label: "high" }] },
    { id: "compact", label: "Compact the context", kind: "action" },
  ],
  commands: [],
  chips: [],
}

const world = (options?: {
  transcript?: () => Promise<unknown>
  configure?: () => Promise<void>
  programs?: () => Promise<ConversationProgramsAnswer>
  draft?: (draft: string) => Promise<void>
  draftDebounceMs?: number
  productionReconnect?: boolean
  reconnectDelayMs?: number
  deliveryRetryDelayMs?: number
  prompt?: (input: Parameters<TendChatPort["prompt"]>[1]) => Promise<ConversationPromptAnswer | void>
  respond?: TendChatPort["respond"]
  withdraw?: TendChatPort["withdraw"]
  steer?: TendChatPort["steer"]
  preparePrompt?: (input: Parameters<TendChatPort["prompt"]>[1]) => Promise<Parameters<TendChatPort["prompt"]>[1]>
}) => {
  let emit: ((line: TendChatStreamLine) => void) | undefined
  let close: (() => void) | undefined
  let subscribes = 0
  const calls: string[] = []
  const prompts: { message: string; delivery: string }[] = []
  const drafts: string[] = []
  const promptInputs: Parameters<TendChatPort["prompt"]>[1][] = []
  const scheduled: (() => void)[] = []
  const clock = testClock({ startsAt: 0, settle: loopTurn })
  let invocations = 0
  const port: TendChatPort = {
    subscribe: (_sessionId, handlers) => {
      subscribes += 1
      emit = handlers.onLine
      close = handlers.onClosed
      return () => {
        calls.push("unsubscribe")
      }
    },
    transcript: () => {
      calls.push("transcript")
      return (options?.transcript ?? (() => Promise.resolve({})))()
    },
    draft: async (_id, draft) => {
      calls.push(`draft:${draft}`)
      drafts.push(draft)
      await options?.draft?.(draft)
    },
    prompt: async (_id, input) => {
      calls.push(`prompt:${input.delivery}`)
      prompts.push({ message: input.message, delivery: input.delivery })
      promptInputs.push(input)
      const answer = await options?.prompt?.(input)
      if (refuseNext) throw new Error("the daemon said no")
      return answer ?? { turn: "started" }
    },
    fork: async (_id, entryId) => {
      calls.push(`fork:${entryId}`)
      return { cancelled: false, text: "forked prompt", id: "forked-session" }
    },
    abort: async () => {
      calls.push("abort")
    },
    steer: async (_id, message) => {
      calls.push(`steer:${message}`)
      await options?.steer?.(_id, message)
    },
    withdraw: async (_id, message) => {
      calls.push(`withdraw:${message ?? "all"}`)
      return options?.withdraw === undefined ? { withdrawn: [] } : options.withdraw(_id, message)
    },
    recall: async () => {
      calls.push("recall")
      return { stopping: true, withdrawn: [] }
    },
    respond: async (_id, requestId, answer) => {
      calls.push(`respond:${requestId}`)
      await options?.respond?.(_id, requestId, answer)
    },
    configure: async () => {
      calls.push("configure")
      await options?.configure?.()
    },
    programs: options?.programs ?? (async () => ({ currentProgram: "", programs: [] })),
  }
  const controller: ChatController = createChatController(port, "sess-1", {
    timers: clock,
    mintId: () => `invocation-${++invocations}`,
    schedule: (run) => scheduled.push(run),
    ...(options?.productionReconnect === true ? {} : { reconnectDelayMs: options?.reconnectDelayMs ?? 5 }),
    draftDebounceMs: options?.draftDebounceMs ?? 5,
    deliveryRetryDelayMs: options?.deliveryRetryDelayMs ?? 1,
    preparePrompt: options?.preparePrompt,
  })
  let renders = 0
  controller.subscribe(() => {
    renders += 1
  })
  const flush = (): void => {
    while (scheduled.length > 0) scheduled.shift()!()
  }
  return {
    controller,
    clock,
    until: <T>(work: Promise<T>) => until(clock, work),
    pass: async (ms: number) => {
      await clock.advance(ms)
      await loopTurn()
    },
    calls,
    prompts,
    drafts,
    promptInputs,
    emit: (line: TendChatStreamLine) => emit!(line),
    progress: (revision: number, event: ConversationProgressEvent) => emit!({ kind: "progress", revision, event }),
    close: () => close!(),
    subscribes: () => subscribes,
    flush,
    renders: () => renders,
    pendingFrames: () => scheduled.length,
  }
}

test("a settled message shows the turn the daemon kept for it, and one recorded before reads from its text", () => {
  const typed = "what does\n\n[tend note]\nmean?"
  const text = `${typed}\n\n[tend selection]\nrow 3`
  const turn: SentTurn = { words: typed, blocks: [{ name: "selection", text: "[tend selection]\nrow 3" }], board: null, files: [] }
  const w = world()
  w.emit(snapshotOf(1, [{ item: user(text), cursor: "a", turn }, { item: user(text), cursor: "b" }]))
  w.flush()
  expect(userRows(w).map(row => row.turn.words)).toEqual([typed, "what does"])
  w.progress(2, { kind: "item", item: user(text), cursor: "c", turn })
  w.flush()
  expect(userRows(w).map(row => row.turn.words)).toEqual([typed, "what does", typed])
  expect(w.controller.getModel().forkMessages.map(choice => choice.words)).toEqual([typed, "what does"])
  w.controller.stop()
})

test("a folded prompt prepares once, retries identical bytes and matches its attachment echo", async () => {
  const file = { type: "file" as const, machine: "local", id: "long-message", name: "message.txt", mimeType: "text/plain", sizeBytes: 40_000 }
  let preparations = 0, attempts = 0
  const w = world({
    preparePrompt: async input => { preparations++; return { ...input, message: "Read message.txt", recall: "Read message.txt", attachments: [file] } },
    prompt: async () => { if (++attempts === 1) throw new TransientFailure("lost response") },
  })
  w.emit(snapshotOf(1, []))
  await w.until(w.controller.prompt("x".repeat(40_000), null))
  expect(preparations).toBe(1)
  expect(w.promptInputs).toHaveLength(2)
  expect(w.promptInputs[1]).toEqual(w.promptInputs[0])
  expect(userRows(w)[0]).toMatchObject({ text: "Read message.txt", turn: { files: [{ name: "message.txt" }] } })
  w.progress(2, { kind: "item", item: user("Read message.txt\n\n[tend attachments]\n[Attached file message.txt]") })
  w.flush()
  expect(userRows(w)).toHaveLength(1)
  expect(userRows(w)[0]?.local).toBe(false)
  w.controller.stop()
})

test("deleting a failed delivery preserves newer words and cannot retry the removed row", async () => {
  const w = world({ prompt: async () => { throw new Error("offline") } })
  await expect(w.until(w.controller.prompt("failed message", null))).rejects.toThrow("offline")
  const key = userRows(w)[0]!.key
  w.controller.draft("newer draft")
  w.controller.deleteFailedDelivery(key)
  expect(userRows(w)).toHaveLength(0)
  expect(w.controller.getModel().draft).toBe("newer draft")
  const count = w.promptInputs.length
  await w.controller.retryDelivery(key)
  expect(w.promptInputs).toHaveLength(count)
  w.controller.stop()
})

test("closing a chat during text-file preparation never starts a provider prompt", async () => {
  const prepared = Promise.withResolvers<Parameters<TendChatPort["prompt"]>[1]>()
  const w = world({ preparePrompt: () => prepared.promise })
  const sent = w.controller.prompt("x".repeat(40_000), null)
  w.controller.stop()
  prepared.resolve({ message: "Read the attached message", delivery: "queue", recall: null })
  await sent
  expect(w.promptInputs).toHaveLength(0)
})

type SnapshotFacts = {
  status?: string
  busy?: string | null
  draft?: string
  queue?: { delivery: "queue" | "steer"; message: string }[]
  pendingRequests?: ConversationAskRequest[]
  widgets?: unknown[]
  program?: ProgramDescription
  chips?: { label: string; value: string }[]
  page?: unknown
  progressInterrupted?: boolean
  limit?: UsageLimit
  deliveries?: ("queue" | "steer")[]
}

const snapshotOf = (
  revision: number,
  items: (ConversationItem | { item: ConversationItem; cursor?: string; preview?: ConversationPreview; turn?: SentTurn; said?: Said })[],
  epoch = 1,
  facts: SnapshotFacts = {},
): TendChatStreamLine => ({
  kind: "snapshot",
  state: {
    epoch,
    revision,
    status: facts.status ?? "idle",
    busy: facts.busy ?? null,
    draft: facts.draft ?? "",
    items: items.map((entry) => ("item" in entry ? entry : { item: entry })),
    queue: facts.queue ?? [],
    pendingRequests: facts.pendingRequests ?? [],
    statusLine: null,
    chips: facts.chips ?? [],
    widgets: facts.widgets ?? [],
    deliveries: facts.deliveries ?? ["queue", "steer"],
    program: facts.program ?? PROGRAM,
    exit: null,
    ...(facts.page === undefined ? {} : { page: facts.page }),
    ...(facts.progressInterrupted === undefined ? {} : { progressInterrupted: facts.progressInterrupted }),
    ...(facts.limit === undefined ? {} : { limit: facts.limit }),
  },
})

const snapshotAt = (revision: number, items: ConversationItem[], epoch = 1): TendChatStreamLine =>
  snapshotOf(revision, items, epoch)

const textDelta = (revision: number, text: string): TendChatStreamLine => ({
  kind: "progress",
  revision,
  event: { kind: "delta", delta: { part: 0, op: "append", text } },
})

test.each([
  { manual: true, expected: "idle" },
  { manual: false, expected: "running" },
])("a busy program alone controls the loader and releases held messages: %j", async ({ manual, expected }) => {
  const w = world()
  w.emit(snapshotAt(1, []))
  w.progress(2, { kind: "status", status: "running", busy: "compacting" })
  expect(w.controller.getModel().busy).toBe("compacting")
  w.progress(3, { kind: "status", status: "running", busy: "compacting" })
  expect(w.controller.getModel().busy).toBe("compacting")
  await w.controller.prompt("after the summary", null)
  expect(w.prompts).toHaveLength(0)
  w.progress(4, { kind: "status", status: manual ? "idle" : "running" })
  expect(w.controller.getModel().status).toBe(expected)
  expect(w.controller.getModel().busy).toBeNull()
  await new Promise(resolve => setTimeout(resolve, 0))
  expect(w.prompts).toEqual([{ message: "after the summary", delivery: "steer" }])
  w.controller.stop()
})

test("words sent before the conversation syncs wait as sent and go out on its first snapshot, never refused", async () => {
  const w = world()
  w.controller.draft("hello early")
  const sent = w.controller.submit({ recall: null, delivery: "queue", draftVersion: w.controller.getModel().draftVersion, message: "hello early" })
  await sent
  expect(w.prompts).toHaveLength(0)
  expect(userRows(w).map(row => row.delivery)).toEqual(["sending"])
  expect(w.controller.getModel().notices).toEqual([])
  w.emit({ kind: "hello", epoch: 1 })
  w.emit(snapshotAt(1, []))
  w.flush()
  await new Promise(resolve => setTimeout(resolve, 0))
  expect(w.prompts.map(prompt => prompt.message)).toEqual(["hello early"])
  w.controller.stop()
})

test("words held for a conversation that is lost past the sustained window before it ever syncs stand as not delivered, never held unseen", async () => {
  const w = world({ reconnectDelayMs: UNREACHABLE_AFTER_MS / 2 })
  w.controller.draft("hello early")
  await w.controller.submit({ recall: null, delivery: "queue", draftVersion: w.controller.getModel().draftVersion, message: "hello early" })
  expect(userRows(w).map(row => row.delivery)).toEqual(["sending"])
  for (let attempt = 0; attempt < 20 && w.controller.getModel().connection !== "lost"; attempt += 1) {
    w.close()
    if (w.controller.getModel().connection !== "lost") expect(userRows(w).map(row => row.delivery)).toEqual(["sending"])
    await w.pass(UNREACHABLE_AFTER_MS / 2)
  }
  expect(w.controller.getModel().connection).toBe("lost")
  w.flush()
  expect(userRows(w).map(row => row.delivery)).toEqual(["failed"])
  expect(w.prompts).toHaveLength(0)
  w.controller.stop()
})

test("a new epoch keeps the visible transcript until its replacement snapshot arrives", () => {
  const w = world()
  w.emit({ kind: "hello", epoch: 1 })
  w.emit(snapshotAt(1, [user("Keep these words"), say("Keep this reply")]))
  w.flush()
  const entries = w.controller.getModel().entries
  w.controller.draft("Keep my draft")
  w.emit({ kind: "hello", epoch: 2 })
  w.flush()
  expect(w.controller.getModel().entries).toEqual(entries)
  expect(w.controller.getModel().draft).toBe("Keep my draft")
  expect(w.controller.getModel().synced).toBe(false)
  w.emit(snapshotAt(1, [user("Replacement")], 2))
  w.flush()
  expect(userRows(w).map(row => row.text)).toEqual(["Replacement"])
  w.controller.stop()
})

test("words sent while the program switches wait for the new program instead of failing with the old one", async () => {
  const switched = Promise.withResolvers<void>()
  const w = world({ configure: () => switched.promise })
  w.emit({ kind: "hello", epoch: 1 })
  w.emit(snapshotAt(1, []))
  w.flush()
  const switching = w.controller.configure({ setting: "program", value: "codex" })
  w.controller.draft("on the new one")
  await w.controller.submit({ recall: null, delivery: "queue", draftVersion: w.controller.getModel().draftVersion, message: "on the new one" })
  expect(w.prompts).toHaveLength(0)
  w.emit({ kind: "hello", epoch: 2 })
  expect(w.controller.getModel().hasSynced).toBe(true)
  w.emit(snapshotAt(1, [], 2))
  w.flush()
  expect(w.prompts).toHaveLength(0)
  switched.resolve()
  await switching
  await new Promise(resolve => setTimeout(resolve, 0))
  expect(w.prompts.map(prompt => prompt.message)).toEqual(["on the new one"])
  expect(userRows(w).map(row => row.delivery)).not.toContain("failed")
  w.controller.stop()
})

test("messages wait for every queued program choice, and releasing a hold twice does not send twice", async () => {
  const switched = Promise.withResolvers<void>()
  const w = world({ configure: () => switched.promise })
  w.emit({ kind: "hello", epoch: 1 })
  w.emit(snapshotAt(1, []))
  w.flush()
  const release = w.controller.holdInputs()
  const switching = w.controller.configure({ setting: "program", value: "codex" })
  await w.controller.prompt("after all choices", null)
  switched.resolve()
  await switching
  expect(w.prompts).toHaveLength(0)
  w.emit({ kind: "hello", epoch: 2 })
  w.emit(snapshotAt(1, [], 2))
  w.flush()
  release()
  release()
  await loopTurn()
  expect(w.prompts.map(prompt => prompt.message)).toEqual(["after all choices"])
  w.controller.stop()
})

test("an acknowledged rewind keeps sends held across old-epoch draft snapshots until its replacement snapshot", async () => {
  const answer = Promise.withResolvers<void>()
  const w = world({ configure: () => answer.promise })
  w.emit(snapshotOf(1, [user("original")]))
  const configured = w.controller.configure({ setting: "fork", value: "entry" })
  answer.resolve()
  await configured
  expect(w.controller.getModel().synced).toBe(false)
  w.emit(snapshotOf(2, [user("original")], 1, { draft: "old epoch draft echo" }))
  w.flush()
  expect(w.controller.getModel().synced).toBe(false)
  await w.controller.prompt("wait for the rewound history", "wait for the rewound history")
  expect(w.prompts).toEqual([])
  w.emit({ kind: "hello", epoch: 2 })
  await w.controller.prompt("also wait after the greeting", "also wait after the greeting")
  expect(w.prompts).toEqual([])
  w.emit({ kind: "snapshot", state: { epoch: 2, revision: 1, status: "idle", items: [], draft: "original", program: PROGRAM } })
  await w.pass(1)
  expect(w.prompts.map(prompt => prompt.message)).toEqual(["wait for the rewound history", "also wait after the greeting"])
  w.controller.stop()
})

for (const targetModel of [undefined, { value: "fake/fake" }]) {
  test(`an acknowledged current-program ${targetModel === undefined ? "selection" : "and model selection"} admits held words after authoritative same-epoch reconciliation`, async () => {
    const acknowledgement = Promise.withResolvers<void>()
    const current = Promise.withResolvers<unknown>()
    const programFacts = Promise.withResolvers<ConversationProgramsAnswer>()
    const w = world({ configure: () => acknowledgement.promise, transcript: () => current.promise, programs: () => programFacts.promise })
    w.emit(snapshotOf(1, [user("standing history")]))
    const change = w.controller.configure({ setting: "program", value: "fake", ...(targetModel === undefined ? {} : { targetModel }) })
    await w.controller.prompt("held across a no-op", "held across a no-op")
    expect(w.prompts).toEqual([])
    acknowledgement.resolve()
    expect(await change).toBe(true)
    w.emit(snapshotOf(2, [user("standing history")], 1, { draft: "unsolicited old-epoch echo" }))
    w.flush()
    expect(w.controller.getModel().synced).toBe(false)
    expect(w.prompts).toEqual([])
    current.resolve({ epoch: 1, revision: 2, status: "idle", items: [{ item: user("standing history") }], program: PROGRAM })
    programFacts.resolve({ currentProgram: "fake", programs: [] })
    await w.pass(1)
    w.flush()
    expect(w.controller.getModel().synced).toBe(true)
    expect(w.prompts.map(prompt => prompt.message)).toEqual(["held across a no-op"])
    expect(userRows(w).map(row => row.text)).toEqual(["standing history", "held across a no-op"])
    w.controller.stop()
  })
}

test("a delayed no-op program reconciliation cannot release a newer rewind's epoch gate", async () => {
  const snapshot = Promise.withResolvers<unknown>()
  const facts = Promise.withResolvers<ConversationProgramsAnswer>()
  let reads = 0
  const w = world({
    transcript: () => ++reads === 1 ? snapshot.promise : Promise.resolve({}),
    programs: () => facts.promise,
  })
  w.emit(snapshotOf(1, [user("original")]))
  await w.controller.configure({ setting: "program", value: "fake", targetModel: { value: "fake/fake" } })
  snapshot.resolve({ epoch: 1, revision: 1, status: "idle", items: [{ item: user("original") }], program: PROGRAM })
  await w.pass(1)
  await w.controller.configure({ setting: "fork", value: "earlier-entry" })
  facts.resolve({ currentProgram: "fake", programs: [] })
  await w.pass(1)
  w.flush()
  expect(w.controller.getModel().synced).toBe(false)
  await w.controller.prompt("keep waiting for the rewind", "keep waiting for the rewind")
  expect(w.prompts).toEqual([])
  w.emit({ kind: "hello", epoch: 2 })
  w.emit(snapshotOf(1, [], 2))
  await w.pass(1)
  expect(w.prompts.map(prompt => prompt.message)).toEqual(["keep waiting for the rewind"])
  w.controller.stop()
})

test("a newer same-epoch draft snapshot cannot strand a no-op while program facts are read", async () => {
  const current = Promise.withResolvers<unknown>()
  const facts = Promise.withResolvers<ConversationProgramsAnswer>()
  const w = world({ transcript: () => current.promise, programs: () => facts.promise })
  w.emit(snapshotOf(1, [user("standing history")]))
  await w.controller.configure({ setting: "program", value: "fake", targetModel: { value: "fake/fake" } })
  await w.controller.prompt("held for the unchanged program", "held for the unchanged program")
  current.resolve({ epoch: 1, revision: 2, status: "idle", draft: "older draft", items: [{ item: user("standing history") }], program: PROGRAM })
  await w.pass(1)
  w.emit(snapshotOf(3, [user("standing history"), say("newer visible reply")], 1, { draft: "newer draft" }))
  w.flush()
  expect(w.controller.getModel().synced).toBe(false)
  expect(w.prompts).toEqual([])
  facts.resolve({ currentProgram: "fake", programs: [] })
  await w.pass(1)
  w.flush()
  expect(w.controller.getModel().synced).toBe(true)
  expect(w.controller.getModel().draft).toBe("newer draft")
  expect(w.controller.getModel().entries.some(entry => entry.kind === "assistant" && entry.textParts.includes("newer visible reply"))).toBe(true)
  expect(w.prompts.map(prompt => prompt.message)).toEqual(["held for the unchanged program"])
  w.controller.stop()
})

test("a refused newer rewind does not strand an acknowledged no-op reconciliation", async () => {
  const current = Promise.withResolvers<unknown>()
  const facts = Promise.withResolvers<ConversationProgramsAnswer>()
  let configurations = 0
  const w = world({
    configure: async () => { if (++configurations === 2) throw new Error("The selected message is no longer available.") },
    transcript: () => current.promise,
    programs: () => facts.promise,
  })
  w.emit(snapshotOf(1, [user("standing history")]))
  await w.controller.configure({ setting: "program", value: "fake", targetModel: { value: "fake/fake" } })
  current.resolve({ epoch: 1, revision: 2, status: "idle", items: [{ item: user("standing history") }], program: PROGRAM })
  await w.pass(1)
  expect(await w.controller.configure({ setting: "fork", value: "missing-entry" })).toBe(false)
  await w.controller.prompt("after the refused rewind", "after the refused rewind")
  expect(w.prompts).toEqual([])
  facts.resolve({ currentProgram: "fake", programs: [] })
  await w.pass(1)
  w.flush()
  expect(w.controller.getModel().synced).toBe(true)
  expect(w.prompts.map(prompt => prompt.message)).toEqual(["after the refused rewind"])
  expect(userRows(w).map(row => row.text)).toEqual(["standing history", "after the refused rewind"])
  w.controller.stop()
})

describe("the chat controller", () => {
  test("a long live tool input replaces its preview without exhausting the paint budget or creating results", () => {
    const w = world()
    w.emit({ kind: "hello", epoch: 1 })
    w.emit(snapshotOf(1, [], 1, { status: "running" }))
    for (let i = 1; i <= 200; i++) {
      w.progress(i + 1, { kind: "delta", delta: { part: 0, op: "open", body: { kind: "tool", callId: "cm", name: "codemode", input: { code: "x".repeat(i * 80) }, inputCompleteness: "preview", state: "running" } } })
    }
    w.flush()
    expect(w.controller.getModel().interrupted).not.toBe(true)
    expect(w.controller.getModel().live?.tools[0]).toMatchObject({ args: { code: "x".repeat(16000) }, callCompleteness: "preview", done: false, resultText: null })
    w.progress(202, { kind: "delta", delta: { part: 0, op: "open", body: { kind: "tool", callId: "cm", name: "codemode", input: { code: "text(1);" }, state: "running" } } })
    w.flush()
    expect(w.controller.getModel().live?.tools[0]).toMatchObject({ args: { code: "text(1);" }, callCompleteness: "complete", resultText: null })
    w.controller.stop()
  })

  test("a running call carries the program's detail as it stands, and its result's detail replaces it", () => {
    const w = world()
    w.emit({ kind: "hello", epoch: 1 })
    w.emit(snapshotOf(1, [], 1, { status: "running" }))
    const running = { codeMode: { outcome: { kind: "running" }, logs: [], calls: [], elapsedMs: null } }
    const returned = { codeMode: { outcome: { kind: "returned", text: "ok" }, logs: [], calls: [], elapsedMs: null } }
    w.progress(2, { kind: "delta", delta: { part: 0, op: "open", body: { kind: "tool", callId: "cm", name: "run", input: { code: "text(1)" }, state: "running", detail: running } } })
    w.flush()
    expect(w.controller.getModel().live?.tools[0]).toMatchObject({ details: running, done: false })
    w.progress(3, { kind: "delta", delta: { part: 0, op: "close", body: { kind: "tool", callId: "cm", name: "run", state: "done", output: "ok", detail: returned } } })
    w.flush()
    expect(w.controller.getModel().live?.tools[0]).toMatchObject({ details: returned, done: true })
    w.controller.stop()
  })

  test("a later durable cursor does not remount the confirmed outgoing row", async () => {
    const w = world()
    w.emit(snapshotAt(1, []))
    w.flush()
    await w.controller.prompt("stable row", null)
    const key = userRows(w)[0]!.key
    w.emit(snapshotAt(2, [user("stable row")]))
    w.flush()
    w.emit(snapshotOf(3, [{ item: user("stable row"), cursor: "durable-id" }]))
    w.flush()
    expect(userRows(w)).toMatchObject([{ key, entryId: "durable-id" }])
    w.controller.stop()
  })

  test("queue confirmation wins over a late error, and consumption removes its queued row", async () => {
    const delivery = Promise.withResolvers<void>()
    const w = world({ prompt: () => delivery.promise })
    w.emit(snapshotOf(1, [], 1, { status: "running" }))
    w.flush()
    const sending = w.controller.prompt("next tool please", null)
    w.emit(snapshotOf(2, [], 1, { status: "running", queue: [{ delivery: "steer", message: "next tool please" }] }))
    delivery.reject(new Error("response lost"))
    await expect(sending).resolves.toBeUndefined()
    w.progress(3, { kind: "item", item: user("next tool please") })
    w.flush()
    expect(w.controller.getModel().queued).toEqual([])
    expect(userRows(w).map(row => row.text)).toEqual(["next tool please"])
    w.controller.stop()
  })

  test("a send held by the daemon is confirmed through the batch row that carries it, and survives a restart", async () => {
    const w = world({ prompt: async () => undefined })
    w.emit(snapshotAt(1, []))
    w.flush()
    await w.until(w.controller.prompt("typed while waiting", null))
    const said: Said = { letters: [
      { from: { kind: "tend" }, mail: null, content: { kind: "words", body: "a notice" } },
      { from: { kind: "user" }, mail: null, content: { kind: "words", body: "typed while waiting" } },
    ] }
    w.emit({ kind: "hello", epoch: 2 })
    w.emit(snapshotOf(2, [{ item: user("batch text"), said }], 2))
    w.flush()
    expect(userRows(w)).toEqual([])
    w.controller.stop()
  })

  test("a restarted session's old history cannot confirm a send from the previous epoch", async () => {
    const delivery = Promise.withResolvers<void>()
    const w = world({ prompt: () => delivery.promise })
    w.emit(snapshotAt(1, [user("again")]))
    w.flush()
    const sending = w.controller.prompt("again", null)
    const pendingKey = userRows(w)[1]!.key
    w.emit({ kind: "hello", epoch: 2 })
    w.emit(snapshotAt(1, [user("again")], 2))
    w.flush()
    expect(userRows(w)).toHaveLength(2)
    expect(userRows(w)[1]).toMatchObject({ key: pendingKey, delivery: "sending" })
    delivery.resolve()
    await w.until(sending)
    expect(userRows(w)[1]).toMatchObject({ key: pendingKey, delivery: "failed", deliveryError: "The session restarted before delivery was confirmed." })
    w.controller.stop()
  })

  test("historical identical words and a snapshot-before-event cannot consume the next submission", async () => {
    const w = world()
    w.emit(snapshotAt(1, [user("again")]))
    w.flush()
    await w.controller.prompt("again", null)
    const firstKey = userRows(w)[1]!.key
    w.emit(snapshotOf(2, [user("again"), user("again")], 1, { status: "running" }))
    w.flush()
    await w.controller.prompt("again", null)
    const secondKey = w.controller.getModel().queued[0]!.key
    w.progress(3, { kind: "item", item: user("again") })
    w.flush()
    expect(w.controller.getModel().queued.map(row => row.key)).toEqual([secondKey])
    w.progress(4, { kind: "item", item: user("again") })
    w.flush()
    expect(w.controller.getModel().queued).toEqual([])
    expect(userRows(w).map(row => row.key).slice(1)).toEqual([firstKey, secondKey])
    w.controller.stop()
  })

  test.each(["idle", "reconnect"])("a %s recovery snapshot cannot swallow the next identical message", async (recovery) => {
    const w = world()
    w.emit(snapshotAt(1, []))
    w.flush()
    await w.controller.prompt("again", null)
    if (recovery === "reconnect") w.emit({ kind: "hello", epoch: 1 })
    w.emit(snapshotOf(4, [user("again")], 1, { status: recovery === "idle" ? "idle" : "running" }))
    w.flush()
    await w.controller.prompt("again", null)
    w.progress(5, { kind: "item", item: user("again") })
    w.flush()
    expect(w.controller.getModel().queued).toEqual([])
    expect(userRows(w)).toHaveLength(2)
    expect(userRows(w).every(row => row.local === false)).toBe(true)
    w.controller.stop()
  })

  test("a failed send walks the ladder under one invocation id and lands when the machine answers", async () => {
    let refusals = 2
    const w = world({
      prompt: async () => {
        if (refusals === 0) return
        refusals -= 1
        throw new TransientFailure('The machine "dev-brian" is unreachable.')
      },
    })
    w.emit(snapshotAt(1, []))
    w.flush()
    const sending = w.controller.prompt("keep my words", null)
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(userRows(w)[0]).toMatchObject({ delivery: "sending" })
    expect(userRows(w)[0]!.deliveryError).toBeUndefined()
    await w.until(sending)
    expect(userRows(w)[0]).toMatchObject({ delivery: "accepted", text: "keep my words" })
    expect(userRows(w)[0]!.deliveryError).toBeUndefined()
    expect(w.promptInputs).toHaveLength(3)
    const ids = new Set(w.promptInputs.map(input => input.invocationId))
    expect(ids.size).toBe(1)
    expect([...ids]).toEqual(["invocation-1"])
    w.controller.stop()
  })

  test("a send through a minute-long redeploy stays sending under one invocation id and lands, with no failure shown", async () => {
    let awayFor = 75_000
    const w = world({
      deliveryRetryDelayMs: 15_000,
      prompt: async () => {
        if (awayFor <= 0) return
        awayFor -= 15_000
        throw new TransientFailure('The machine "dev-brian" is unreachable.')
      },
    })
    w.emit(snapshotAt(1, []))
    w.flush()
    const sending = w.controller.prompt("keep my words", null)
    const shown = new Set<string>()
    const unsubscribe = w.controller.subscribe(() => { for (const row of userRows(w)) shown.add(`${row.delivery}:${row.deliveryError ?? ""}`) })
    await w.until(sending)
    unsubscribe()
    expect([...shown]).not.toContainEqual(expect.stringMatching(/^failed/))
    expect(userRows(w)[0]).toMatchObject({ delivery: "accepted", text: "keep my words" })
    expect(w.prompts).toHaveLength(6)
    expect(new Set(w.promptInputs.map(input => input.invocationId)).size).toBe(1)
    expect(w.controller.getModel().notices).toEqual([])
    w.controller.stop()
  })

  test("a definitive refusal fails the send at once, with its reason, without walking the ladder", async () => {
    const w = world({ deliveryRetryDelayMs: 15_000, prompt: async () => { throw new Error("The session is archived.") } })
    w.emit(snapshotAt(1, []))
    w.flush()
    await expect(w.until(w.controller.prompt("keep my words", null))).rejects.toThrow("archived")
    expect(w.prompts).toHaveLength(1)
    expect(userRows(w)[0]).toMatchObject({ delivery: "failed", deliveryError: "The session is archived." })
    w.controller.stop()
  })

  test("the transcript echoing the words ends the ladder at once, without another send", async () => {
    const w = world({
      deliveryRetryDelayMs: 60_000,
      prompt: async () => { throw new TransientFailure("lost response") },
    })
    w.emit(snapshotAt(1, []))
    w.flush()
    const sending = w.controller.prompt("keep my words", null)
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(userRows(w)[0]).toMatchObject({ delivery: "sending" })
    expect(userRows(w)[0]!.deliveryError).toBeUndefined()
    w.emit({ kind: "progress", revision: 2, event: { kind: "item", item: user("keep my words") } })
    w.flush()
    await w.until(sending)
    expect(userRows(w)).toMatchObject([{ text: "keep my words", local: false }])
    expect(w.prompts).toHaveLength(1)
    w.controller.stop()
  })

  test("a later send waits behind an earlier retrying one, so the program hears them in the order they were pressed", async () => {
    let reachable = false
    const w = world({
      deliveryRetryDelayMs: 60_000,
      prompt: async () => { if (!reachable) throw new TransientFailure('The machine "dev-brian" is unreachable.') },
    })
    w.emit(snapshotAt(1, []))
    w.flush()
    const first = w.controller.prompt("first", null)
    const second = w.controller.prompt("second", null)
    await new Promise(resolve => setTimeout(resolve, 0))
    w.flush()

    expect(w.promptInputs.map(input => input.message)).toEqual(["first"])
    expect(userRows(w).map(row => [row.text, row.delivery])).toEqual([["first", "sending"], ["second", "sending"]])
    expect(userRows(w)[0]!.deliveryError).toBeUndefined()
    reachable = true
    await w.until(Promise.all([first, second]))
    expect(w.promptInputs.map(input => input.message)).toEqual(["first", "first", "second"])
    expect(new Set(w.promptInputs.slice(0, 2).map(input => input.invocationId)).size).toBe(1)
    w.controller.stop()
  })

  test("a later send goes as soon as the transcript shows the earlier one, without waiting on the earlier send's answer", async () => {
    const answer = Promise.withResolvers<void>()
    const w = world({ prompt: async input => { if (input.message === "first") await answer.promise } })
    w.emit(snapshotAt(1, []))
    w.flush()
    const first = w.controller.prompt("first", null)
    await loopTurn()
    w.progress(2, { kind: "item", item: user("first") })
    w.flush()
    const second = w.controller.prompt("second", null)
    await loopTurn()
    w.flush()
    expect(w.promptInputs.map(input => input.message)).toEqual(["first", "second"])
    expect(userRows(w).map(row => [row.text, row.delivery])).toEqual([["first", undefined], ["second", "accepted"]])
    answer.resolve()
    await w.until(Promise.all([first, second]))
    expect(w.promptInputs.map(input => input.message)).toEqual(["first", "second"])
    w.controller.stop()
  })

  test("the program's reply stays after the words it answers even before his words are echoed", async () => {
    const w = world()
    w.emit(snapshotAt(1, [user("earlier"), say("earlier reply")]))
    w.flush()
    await w.controller.prompt("next", null)
    w.progress(2, { kind: "status", status: "running" })
    w.progress(3, { kind: "item", item: say("the answer to next") })
    w.flush()
    const order = () => w.controller.getModel().entries.map(entry => entry.kind === "user" ? entry.text : entry.kind === "assistant" ? entry.textParts.join("") : entry.kind)
    expect(order()).toEqual(["earlier", "earlier reply", "next", "the answer to next"])
    w.emit(snapshotAt(4, [user("earlier"), say("earlier reply"), user("next"), say("the answer to next")]))
    w.flush()
    expect(order()).toEqual(["earlier", "earlier reply", "next", "the answer to next"])
    expect(userRows(w).map(row => row.local)).toEqual([false, false])
    w.controller.stop()
  })

  test("a send carries the time it was pressed on the sender's clock", async () => {
    const w = world()
    w.emit(snapshotAt(1, []))
    w.flush()
    await w.clock.advance(90_000)
    const sending = w.controller.prompt("now", null)
    expect(userRows(w)[0]).toMatchObject({ text: "now", at: new Date(w.clock.now()).toISOString() })
    await w.until(sending)
    w.controller.stop()
  })

  test("words that wake a resting conversation stand at once, cross the revive's new epoch and are accepted there", async () => {
    const delivery = Promise.withResolvers<void>()
    const w = world({ prompt: () => delivery.promise })
    w.emit(snapshotAt(1, [user("before rest"), say("rested")]))
    w.flush()
    const sending = w.controller.prompt("wake up", "wake up", undefined, { wakes: true })
    w.flush()
    expect(userRows(w).map(row => [row.text, row.delivery])).toEqual([["before rest", undefined], ["wake up", "sending"]])
    w.emit({ kind: "hello", epoch: 2 })
    w.emit(snapshotAt(1, [user("before rest"), say("rested")], 2))
    w.flush()
    expect(userRows(w).map(row => [row.text, row.delivery])).toEqual([["before rest", undefined], ["wake up", "sending"]])
    delivery.resolve()
    await w.until(sending)
    w.flush()
    expect(userRows(w)[1]).toMatchObject({ text: "wake up", delivery: "accepted" })
    w.progress(2, { kind: "status", status: "running" })
    w.progress(3, { kind: "item", item: user("wake up") })
    w.progress(4, { kind: "item", item: say("awake") })
    w.flush()
    expect(w.controller.getModel().entries.map(entry => entry.kind === "user" ? `${entry.text}:${entry.local}` : entry.kind)).toEqual(["before rest:false", "assistant", "wake up:false", "assistant"])
    expect(new Set(w.promptInputs.map(input => input.invocationId)).size).toBe(1)
    w.controller.stop()
  })

  test("a later echo cannot jump ahead of an earlier pending send", async () => {
    const delivery = Promise.withResolvers<void>()
    const w = world({ prompt: async (input) => { if (input.message === "first") await delivery.promise } })
    w.emit(snapshotAt(1, []))
    w.flush()
    const first = w.controller.prompt("first", null)
    w.emit(snapshotAt(2, [user("second")]))
    w.flush()
    expect(userRows(w).map(row => [row.text, row.local])).toEqual([["first", true], ["second", false]])
    delivery.resolve()
    await w.until(first)
    w.controller.stop()
  })

  test("stop() ends a ladder's wait at once", async () => {
    const w = world({
      deliveryRetryDelayMs: 60_000,
      prompt: async () => { throw new TransientFailure("lost response") },
    })
    w.emit(snapshotAt(1, []))
    w.flush()
    const sending = w.controller.prompt("keep my words", null)
    await new Promise(resolve => setTimeout(resolve, 0))
    w.controller.stop()
    await w.until(sending)
    expect(w.prompts).toHaveLength(1)
  })

  test("attempts that each hang for minutes count toward the sustained window, so the send stands failed instead of sending for as long as the machine stalls", async () => {
    let attempts = 0
    const stall = { clock: undefined as TestClock | undefined }
    const w = world({
      deliveryRetryDelayMs: 1_000,
      prompt: async () => {
        attempts += 1
        if (attempts > 4) return
        await new Promise<void>(resolve => { stall.clock!.setTimeout(resolve, 3 * 60_000) })
        throw new TransientFailure('The machine "dev-brian" is unreachable. (deadline) the channel request timed out')
      },
    })
    stall.clock = w.clock
    w.emit(snapshotAt(1, []))
    w.flush()
    await expect(w.until(w.controller.prompt("keep my words", null))).rejects.toThrow("unreachable")
    expect(attempts).toBe(1)
    expect(userRows(w)[0]).toMatchObject({ delivery: "failed", deliveryError: expect.stringContaining("unreachable") })
    w.controller.stop()
  })

  test("a machine away past the sustained window stands failed with its reason; Retry walks it again under the same id", async () => {
    let reachable = false
    const w = world({
      deliveryRetryDelayMs: UNREACHABLE_AFTER_MS / 2,
      prompt: async () => { if (!reachable) throw new TransientFailure('The machine "dev-brian" is unreachable.') },
    })
    w.emit(snapshotAt(1, []))
    w.flush()
    await expect(w.until(w.controller.prompt("keep my words", null))).rejects.toThrow("unreachable")
    expect(w.prompts).toHaveLength(3)
    const row = userRows(w)[0]!
    expect(row).toMatchObject({ delivery: "failed", deliveryError: 'The machine "dev-brian" is unreachable.' })
    w.controller.draft("a new thought")
    await expect(w.until(w.controller.retryDelivery(row.key))).rejects.toThrow("unreachable")
    expect(w.prompts).toHaveLength(6)
    expect(userRows(w)[0]).toMatchObject({ key: row.key, delivery: "failed" })
    reachable = true
    await w.until(w.controller.retryDelivery(row.key))
    expect(w.prompts).toHaveLength(7)
    expect(userRows(w)[0]).toMatchObject({ key: row.key, delivery: "accepted" })
    expect(new Set(w.promptInputs.map(input => input.invocationId)).size).toBe(1)
    expect(w.controller.getModel().draft).toBe("a new thought")
    await w.until(w.controller.retryDelivery(row.key))
    expect(w.prompts).toHaveLength(7)
    w.controller.stop()
  }, 30_000)

  test("a restart mid-ladder is the machine coming back: the ladder keeps walking and the next attempt lands in the new epoch", async () => {
    let reachable = false
    const w = world({
      prompt: async () => { if (!reachable) throw new TransientFailure('The machine "dev-brian" is unreachable.') },
    })
    w.emit(snapshotAt(1, [user("keep my words")]))
    w.flush()
    const sending = w.controller.prompt("keep my words", null)
    await new Promise(resolve => setTimeout(resolve, 0))
    w.emit({ kind: "hello", epoch: 2 })
    w.emit(snapshotAt(1, [user("keep my words")], 2))
    w.flush()
    expect(userRows(w)[1]).toMatchObject({ delivery: "sending", local: true })
    reachable = true
    await w.until(sending)
    expect(userRows(w)[1]).toMatchObject({ delivery: "accepted", local: true })
    w.emit({ kind: "progress", revision: 2, event: { kind: "item", item: user("keep my words") } })
    w.flush()
    expect(userRows(w).map(row => row.local)).toEqual([false, false])
    w.controller.stop()
  }, 30_000)

  test("a restart after the daemon took the words but before pi echoed them needs the person: Retry sends under the same id", async () => {
    const w = world()
    w.emit(snapshotAt(1, []))
    w.flush()
    await w.controller.prompt("keep my words", null)
    const row = userRows(w)[0]!
    expect(row.delivery).toBe("accepted")
    w.emit({ kind: "hello", epoch: 2 })
    w.emit(snapshotAt(1, [], 2))
    w.flush()
    expect(userRows(w)[0]).toMatchObject({ key: row.key, delivery: "failed", deliveryError: "The session restarted before delivery was confirmed." })
    await w.until(w.controller.retryDelivery(row.key))
    expect(userRows(w)[0]).toMatchObject({ key: row.key, delivery: "accepted" })
    expect(new Set(w.promptInputs.map(input => input.invocationId)).size).toBe(1)
    w.controller.stop()
  }, 30_000)

  test("a send the restart failed resolves to delivered once the new session's transcript shows it", async () => {
    const w = world()
    w.emit(snapshotAt(1, [user("earlier words")]))
    w.flush()
    await w.controller.prompt("keep my words", null)
    const row = userRows(w)[1]!
    w.emit({ kind: "hello", epoch: 2 })
    w.emit(snapshotAt(1, [user("earlier words")], 2))
    w.flush()
    expect(userRows(w)[1]).toMatchObject({ key: row.key, delivery: "failed" })
    w.progress(2, { kind: "item", item: user("keep my words") })
    w.flush()
    expect(userRows(w).map(entry => ({ text: entry.text, local: entry.local, delivery: entry.delivery }))).toEqual([
      { text: "earlier words", local: false, delivery: undefined },
      { text: "keep my words", local: false, delivery: undefined },
    ])
    expect(userRows(w)[1]!.key).toBe(row.key)
    w.controller.stop()
  })

  test("a new session whose first transcript already holds the accepted send shows it once, delivered", async () => {
    const w = world()
    w.emit(snapshotAt(1, [user("again")]))
    w.flush()
    await w.controller.prompt("again", null)
    w.emit({ kind: "hello", epoch: 2 })
    w.emit(snapshotAt(1, [user("again"), user("again"), say("Noted.")], 2))
    w.flush()
    expect(userRows(w).map(entry => ({ text: entry.text, local: entry.local, delivery: entry.delivery }))).toEqual([
      { text: "again", local: false, delivery: undefined },
      { text: "again", local: false, delivery: undefined },
    ])
    w.controller.stop()
  })

  test("a new session repeating only the old history leaves the accepted send for the person to retry", async () => {
    const w = world()
    w.emit(snapshotAt(1, [user("again")]))
    w.flush()
    await w.controller.prompt("again", null)
    const row = userRows(w)[1]!
    w.emit({ kind: "hello", epoch: 2 })
    w.emit(snapshotAt(1, [user("again")], 2))
    w.flush()
    expect(userRows(w)).toHaveLength(2)
    expect(userRows(w)[1]).toMatchObject({ key: row.key, delivery: "failed", local: true })
    w.controller.stop()
  })

  test("a send whose acceptance lands after the restart is delivered when the new transcript shows it", async () => {
    const delivery = Promise.withResolvers<void>()
    const w = world({ prompt: () => delivery.promise })
    w.emit(snapshotAt(1, []))
    w.flush()
    const sending = w.controller.prompt("keep my words", null)
    w.emit({ kind: "hello", epoch: 2 })
    w.emit(snapshotAt(1, [user("keep my words")], 2))
    w.flush()
    delivery.resolve()
    await w.until(sending)
    expect(userRows(w).map(entry => ({ local: entry.local, delivery: entry.delivery }))).toEqual([{ local: false, delivery: undefined }])
    w.controller.stop()
  })

  test("submission consumes an edit once, but two intentional identical messages remain distinct", async () => {
    const w = world()
    w.emit(snapshotAt(1, []))
    w.flush()
    w.controller.draft("yes")
    const input = { draftVersion: w.controller.getModel().draftVersion, message: "yes", delivery: "queue" as const, recall: "yes" }
    const first = w.controller.submit(input)
    expect(w.controller.getModel().draft).toBe("")
    expect(w.controller.submit(input)).toBeNull()
    await first
    w.controller.draft("yes")
    await w.controller.submit({ ...input, draftVersion: w.controller.getModel().draftVersion })
    expect(w.prompts).toHaveLength(2)
    const keys = userRows(w).map(row => row.key)
    w.emit(snapshotAt(2, [user("yes"), user("yes")]))
    w.flush()
    expect(userRows(w).map(row => row.key)).toEqual(keys)
    w.controller.stop()
  })

  test("the daemon's attachment manifest confirms the original outgoing row", async () => {
    const w = world()
    w.emit(snapshotAt(1, []))
    w.flush()
    await w.controller.prompt("read this", null, [{ type: "file", id: "f1", machine: "local", name: "notes.txt", mimeType: "text/plain", sizeBytes: 10 }])
    const key = userRows(w)[0]!.key
    w.emit(snapshotAt(2, [user("read this\n\n[tend attachments]\n[Attached file notes.txt]")]))
    w.flush()
    expect(userRows(w)).toMatchObject([{ key, local: false }])
    expect(userRows(w)).toHaveLength(1)
    w.controller.stop()
  })

  test("an idle draft snapshot cannot erase an in-flight prompt, even before its first paint", async () => {
    const delivery = Promise.withResolvers<void>()
    const w = world({ prompt: () => delivery.promise })
    w.emit(snapshotAt(1, []))
    w.flush()
    const sending = w.controller.prompt("keep this visible", null)
    expect(userRows(w).map(row => row.text)).toEqual(["keep this visible"])
    w.emit(snapshotAt(2, []))
    w.flush()
    expect(userRows(w).map(row => row.text)).toEqual(["keep this visible"])
    delivery.resolve()
    await w.until(sending)
    w.emit(snapshotAt(3, []))
    w.flush()
    expect(userRows(w).map(row => row.text)).toEqual(["keep this visible"])
    const key = userRows(w)[0]!.key
    w.emit(snapshotAt(4, [user("keep this visible")]))
    w.flush()
    expect(userRows(w)).toHaveLength(1)
    expect(userRows(w)[0]!.key).toBe(key)
    expect(userRows(w)[0]!.local).toBe(false)
    w.controller.stop()
  })

  test("a late transport error cannot undo transcript confirmation", async () => {
    const delivery = Promise.withResolvers<void>()
    const w = world({ prompt: () => delivery.promise })
    w.emit(snapshotAt(1, []))
    w.flush()
    const sending = w.controller.prompt("already received", null)
    w.emit(snapshotAt(2, [user("already received")]))
    w.flush()
    delivery.reject(new Error("response timed out"))
    await expect(sending).resolves.toBeUndefined()
    expect(userRows(w).map(row => row.text)).toEqual(["already received"])
    expect(w.controller.getModel().notices).toEqual([])
    w.controller.stop()
  })

  test("a command a handler consumes settles without ever being reported as a restart failure", async () => {
    const w = world({ prompt: async () => ({ turn: "handled" }) })
    w.emit(snapshotAt(1, []))
    w.flush()
    await w.controller.prompt("/clear", null)
    expect(userRows(w)).toEqual([])
    expect(w.prompts).toEqual([{ message: "/clear", delivery: "steer" }])
    w.emit({ kind: "hello", epoch: 2 })
    w.emit(snapshotAt(1, [], 2))
    w.flush()
    expect(userRows(w)).toEqual([])
    expect(w.controller.getModel().notices).toEqual([])
    w.controller.stop()
  })

  test("a prompt the program started stays until the transcript carries it", async () => {
    const w = world({ prompt: async () => ({ turn: "started" }) })
    w.emit(snapshotAt(1, []))
    w.flush()
    await w.controller.prompt("hello handler", null)
    expect(userRows(w)).toMatchObject([{ text: "hello handler", local: true, delivery: "accepted" }])
    w.emit(snapshotAt(2, [user("hello handler")]))
    w.flush()
    expect(userRows(w)).toMatchObject([{ text: "hello handler", local: false }])
    w.controller.stop()
  })

  test("clearing a draft fences a delayed echo of the submitted words", async () => {
    const saving = Promise.withResolvers<void>()
    const w = world({ draft: () => saving.promise, draftDebounceMs: 1 })
    w.emit(snapshotAt(1, []))
    w.flush()
    w.controller.draft("old words")
    await w.pass(5)
    w.controller.draft("")
    w.emit(snapshotOf(2, [], 1, { draft: "old words" }))
    w.flush()
    expect(w.controller.getModel().draft).toBe("")
    w.controller.draft("next thought")
    saving.resolve()
    await w.pass(5)
    w.emit(snapshotOf(3, [], 1, { draft: "" }))
    w.flush()
    expect(w.controller.getModel().draft).toBe("next thought")
    w.controller.stop()
  })

  test("reconnecting preserves offline typing and saves it without another keystroke", async () => {
    let offline = false
    let persisted = ""
    const w = world({ draftDebounceMs: 1, draft: async (text) => {
      if (offline) throw new Error("offline")
      persisted = text
    } })
    const echo = (revision: number, draft: string) => {
      w.emit(snapshotOf(revision, [], 1, { draft }))
      w.flush()
    }
    echo(1, "")
    w.controller.draft("part")
    await w.pass(5)
    echo(2, "part")
    offline = true
    w.close()
    w.controller.draft("part written while offline")
    await w.pass(10)
    expect(w.drafts).toEqual(["part"])
    offline = false
    w.emit({ kind: "hello", epoch: 1 })
    echo(3, "part")
    expect(w.controller.getModel().draft).toBe("part written while offline")
    await w.pass(5)
    expect(w.drafts.filter(text => text === "part written while offline")).toHaveLength(1)
    expect(persisted).toBe("part written while offline")
    echo(4, "part written while offline")
    echo(5, "continued on the phone")
    expect(w.controller.getModel().draft).toBe("continued on the phone")
    w.controller.stop()
  })

  test("a save response from a disconnected channel cannot release the local draft", async () => {
    const saving = Promise.withResolvers<void>()
    let writes = 0
    const w = world({ draftDebounceMs: 1, draft: () => ++writes === 1 ? saving.promise : Promise.resolve() })
    w.emit(snapshotAt(1, []))
    w.controller.draft("local words")
    await w.pass(5)
    w.emit({ kind: "snapshot", state: { epoch: 1, revision: 2, draft: "local words" } })
    w.close()
    saving.resolve()
    await w.pass(10)
    w.emit({ kind: "hello", epoch: 2 })
    w.emit({ kind: "snapshot", state: { epoch: 2, revision: 1, draft: "older persisted words" } })
    w.flush()
    expect(w.controller.getModel().draft).toBe("local words")
    await w.pass(5)
    expect(w.drafts).toEqual(["local words", "local words"])
    w.controller.stop()
  })

  test.each(["", "newer local words"])("reconnect saves the latest edit %j after an old write settles", async (latest) => {
    const saving = Promise.withResolvers<void>()
    let writes = 0
    const w = world({ draftDebounceMs: 1, draft: () => ++writes === 1 ? saving.promise : Promise.resolve() })
    w.emit(snapshotAt(1, []))
    w.controller.draft("partial message")
    await w.pass(5)
    w.close()
    w.controller.draft(latest)
    await w.pass(10)
    w.emit({ kind: "hello", epoch: 1 })
    w.emit({ kind: "snapshot", state: { epoch: 1, revision: 2, draft: "partial message" } })
    w.flush()
    expect(w.controller.getModel().draft).toBe(latest)
    expect(w.drafts).toEqual(["partial message"])
    saving.resolve()
    await w.pass(5)
    expect(w.drafts).toEqual(["partial message", latest])
    w.emit({ kind: "snapshot", state: { epoch: 1, revision: 3, draft: latest } })
    w.flush()
    expect(w.controller.getModel().draft).toBe(latest)
    w.controller.stop()
  })

  test("draft writes debounce, coalesce behind a slow write, and flush on stop", async () => {
    let releaseFirst: (() => void) | undefined
    let first = true
    const w = world({
      draftDebounceMs: 1,
      draft: () => {
        if (!first) return Promise.resolve()
        first = false
        return new Promise<void>((resolve) => {
          releaseFirst = resolve
        })
      },
    })

    w.controller.draft("o")
    w.controller.draft("one")
    await w.pass(5)
    expect(w.drafts).toEqual(["one"])

    w.controller.draft("two")
    await w.pass(5)
    w.controller.draft("three")
    w.controller.stop()
    expect(w.drafts).toEqual(["one"])

    releaseFirst!()
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(w.drafts).toEqual(["one", "three"])
  })

  test("clearing an accepted draft writes immediately", async () => {
    const w = world({ draftDebounceMs: 1 })
    w.controller.draft("saved words")
    await w.pass(5)
    expect(w.drafts).toEqual(["saved words"])

    w.controller.draft("")
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(w.drafts).toEqual(["saved words", ""])
  })

  const reloading: ProgramDescription = { ...PROGRAM, commands: [{ id: "reload", label: "/reload", description: "Reload extensions and resources" }] }

  test("reload sends the program's own reload command, when it declares one, without adding a transcript row", async () => {
    const w = world()
    w.emit({ kind: "hello", epoch: 1 })
    w.emit(snapshotOf(1, [user("before")], 1, { program: reloading }))
    w.flush()

    const before = userRows(w)
    await w.controller.reload()
    w.flush()

    expect(w.prompts).toEqual([{ message: "/reload", delivery: "queue" }])
    expect(userRows(w)).toEqual(before)
  })

  test("reload refuses, off the wire, when the program declares no reload command: no program's word is sent as the person's", async () => {
    const w = world()
    w.emit({ kind: "hello", epoch: 1 })
    w.emit(snapshotAt(1, [user("before")]))
    w.flush()

    await expect(w.controller.reload()).rejects.toThrow("The program declares no reload command.")
    expect(w.prompts).toEqual([])
    expect(w.controller.getModel().notices.at(-1)?.message).toBe("The program declares no reload command.")
  })

  test("reload refuses while the agent is running without touching the wire", async () => {
    const w = world()
    w.emit({ kind: "hello", epoch: 1 })
    w.emit(snapshotOf(1, [], 1, { status: "running", program: reloading }))
    w.flush()

    await expect(w.controller.reload()).rejects.toThrow(
      "Reload after the current run settles.",
    )
    expect(w.prompts).toEqual([])
  })

  test("a snapshot's user items with cursors are the fork points, and the fork verb restores its prompt", async () => {
    const w = world()
    w.emit({ kind: "hello", epoch: 1 })
    w.emit(snapshotOf(1, [{ item: user("try this"), cursor: "entry-1" }, say("ok")]))
    w.flush()

    expect(w.controller.getModel().entries[0]).toMatchObject({
      kind: "user",
      entryId: "entry-1",
    })
    expect(w.controller.getModel().forkMessages).toEqual([
      { entryId: "entry-1", text: "try this", words: "try this" },
    ])
    expect(await w.controller.fork("entry-1")).toEqual({
      cancelled: false,
      text: "forked prompt",
      id: "forked-session",
    })
    expect(w.calls).toContain("fork:entry-1")
  })

  test("what somebody else said into the conversation is its own entry and never a fork point", () => {
    const w = world()
    const mail = { letters: [{ from: { kind: "station" as const, stationId: "prs", title: "Pull Requests" }, mail: { via: null, tags: [], revision: 4 }, content: { kind: "words" as const, body: "PR #12 is green." } }] }
    w.emit({ kind: "hello", epoch: 1 })
    w.emit(snapshotOf(1, [{ item: user("[tend mail] Coordination messages.\n\nfrom station prs · message 4\nPR #12 is green."), cursor: "entry-1", said: mail }, { item: user("try this"), cursor: "entry-2" }]))
    w.flush()

    expect(w.controller.getModel().entries.map(entry => entry.kind)).toEqual(["said", "user"])
    expect(w.controller.getModel().entries[0]).toMatchObject({ kind: "said", said: mail, entryId: "entry-1" })
    expect(w.controller.getModel().forkMessages.map(choice => choice.entryId)).toEqual(["entry-2"])
  })

  test("a 10k-delta storm coalesces to one publish per frame", () => {
    const w = world()
    w.emit({ kind: "hello", epoch: 1 })
    w.emit(snapshotAt(1, []))
    w.flush()
    const before = w.renders()

    for (let i = 0; i < 10_000; i += 1) {
      w.emit(textDelta(2 + i, "x"))
    }
    expect(w.pendingFrames()).toBe(1)
    w.flush()
    expect(w.renders()).toBe(before + 1)
    const live = w.controller.getModel().live
    expect(live?.textParts[0]?.length).toBe(10_000)
  })

  test("completed entries keep identity across snapshots that did not touch them", () => {
    const w = world()
    const userA = user("first")
    const assistantA = say("answer one")
    w.emit({ kind: "hello", epoch: 1 })
    w.emit(snapshotAt(1, [userA, assistantA]))
    w.flush()
    const firstEntries = w.controller.getModel().entries
    expect(firstEntries.length).toBe(2)

    w.emit(
      snapshotAt(2, [
        JSON.parse(JSON.stringify(userA)),
        JSON.parse(JSON.stringify(assistantA)),
        user("second"),
      ]),
    )
    w.flush()
    const nextEntries = w.controller.getModel().entries
    expect(nextEntries.length).toBe(3)
    expect(nextEntries[0]).toBe(firstEntries[0]!)
    expect(nextEntries[1]).toBe(firstEntries[1]!)
  })

  test("a revision gap pulls the transcript once and applies it as the snapshot it is", async () => {
    let answer: Record<string, unknown> = {}
    const w = world({ transcript: () => Promise.resolve(answer) })
    w.emit({ kind: "hello", epoch: 1 })
    w.emit(snapshotAt(5, [user("seen")]))
    w.flush()

    answer = {
      held: true,
      epoch: 1,
      revision: 40,
      status: "idle",
      items: [{ item: user("seen") }, { item: user("missed") }],
      pendingRequests: [],
      exit: null,
    }
    w.emit(textDelta(12, "lost paint"))
    await Promise.resolve()
    await Promise.resolve()
    w.flush()

    expect(w.calls).toContain("transcript")
    expect(
      w.controller
        .getModel()
        .entries.some((entry) => entry.kind === "user" && entry.text === "missed"),
    ).toBe(true)
  })

  test("a new epoch replaces the previous child's display at the first new snapshot", () => {
    const w = world()
    w.emit({ kind: "hello", epoch: 1 })
    w.emit(snapshotAt(3, [user("old life")]))
    w.flush()
    expect(w.controller.getModel().entries.length).toBe(1)

    w.emit({ kind: "hello", epoch: 2 })
    w.flush()
    expect(w.controller.getModel().entries.length).toBe(1)
    expect(w.controller.getModel().synced).toBe(false)
    expect(w.controller.getModel().epoch).toBe(2)

    w.emit(snapshotAt(4, [user("new life")], 2))
    w.flush()
    const entries = w.controller.getModel().entries
    expect(entries.length).toBe(1)
    expect(entries[0]?.kind === "user" && entries[0].text).toBe("new life")
  })

  test("the model fact is the program's own — its reserved setting, else its chip — and never survives an epoch", () => {
    const w = world()
    w.emit({ kind: "hello", epoch: 1 })
    w.emit(snapshotOf(1, [], 1, { program: {
      settings: [{ id: "model", label: "Model", kind: "choice", value: "openai/gpt-5.6-sol", options: [{ value: "openai/gpt-5.6-sol", label: "Sol" }] }],
      commands: [], chips: [],
    } }))
    expect(w.controller.getModel()).toMatchObject({ modelName: "Sol", modelValue: "openai/gpt-5.6-sol" })

    w.emit({ kind: "hello", epoch: 1 })
    w.emit(snapshotOf(2, [], 1, { program: { settings: [], commands: [], chips: [] }, chips: [{ label: "model", value: "Display only" }] }))
    expect(w.controller.getModel()).toMatchObject({ modelName: null, modelValue: null, chips: [{ label: "model", value: "Display only" }] })
    w.emit(snapshotOf(3, [], 1, { program: { settings: [{ id: "model", label: "Model", kind: "text", value: "Worn at rest" }, { id: "effort", label: "Effort", kind: "text", value: "xhigh" }], commands: [], chips: [] } }))
    expect(w.controller.getModel()).toMatchObject({ modelName: "Worn at rest", modelValue: "Worn at rest", effort: "xhigh" })

    w.emit({ kind: "hello", epoch: 2 })
    expect(w.controller.getModel().modelName).toBeNull()
    expect(w.controller.getModel().modelValue).toBeNull()
    w.emit(snapshotOf(1, [], 2, { program: { settings: [{ id: "model", label: "Model", kind: "choice", value: "literal-model-id", options: [] }], commands: [], chips: [] } }))
    expect(w.controller.getModel()).toMatchObject({ modelName: "literal-model-id", modelValue: "literal-model-id" })
  })

  test("the snapshot's last reply is the provider's output rate; an absent or unrateable one is no rate", () => {
    const w = world()
    w.emit({ kind: "hello", epoch: 1 })
    expect(w.controller.getModel().outputRate).toBeNull()
    w.emit({ kind: "snapshot", state: {
      epoch: 1, revision: 2, status: "idle", messages: [],
      lastReply: { outputTokens: 480, responseStartedAt: 1_000, endedAt: 11_000 },
    } })
    expect(w.controller.getModel().outputRate).toBe(48)
    w.emit({ kind: "snapshot", state: {
      epoch: 1, revision: 3, status: "idle", messages: [],
      lastReply: { outputTokens: 12, responseStartedAt: 1_000, endedAt: 11_000 },
    } })
    expect(w.controller.getModel().outputRate).toBeNull()
    w.emit({ kind: "snapshot", state: { epoch: 1, revision: 4, status: "idle", messages: [], lastReply: "48 tok/s" } })
    expect(w.controller.getModel().outputRate).toBeNull()
  })

  test("the snapshot's usage limit is the model's until a snapshot drops it or the epoch turns", () => {
    const limit = { window: "five_hour", resetsAt: "2026-09-30T14:10:00Z", utilization: 1, exhausted: true, detail: "Claude Code's five_hour limit is reached." }
    const w = world()
    w.emit({ kind: "hello", epoch: 1 })
    expect(w.controller.getModel().limit).toBeNull()
    w.emit(snapshotOf(2, [], 1, { limit }))
    expect(w.controller.getModel().limit).toEqual(limit)
    w.emit(snapshotOf(3, [], 1))
    expect(w.controller.getModel().limit).toBeNull()

    w.emit(snapshotOf(4, [], 1, { limit }))
    w.emit({ kind: "hello", epoch: 2 })
    expect(w.controller.getModel().limit).toBeNull()
  })

  test("snapshot widgets replace wholesale, omission clears them, and stale snapshots cannot restore them", () => {
    const w = world()
    w.emit({ kind: "hello", epoch: 1 })
    w.emit(snapshotOf(3, [], 1, { widgets: [
      { key: "branch", placement: "aboveEditor", lines: ["first"] },
      { key: "usage", placement: "belowEditor", lines: ["42%"] },
    ] }))
    expect(w.controller.getModel().widgets).toEqual([
      { key: "branch", placement: "aboveEditor", lines: ["first"] },
      { key: "usage", placement: "belowEditor", lines: ["42%"] },
    ])

    w.emit(snapshotOf(4, [], 1, { widgets: [{ key: "branch", placement: "belowEditor", lines: ["replacement"] }] }))
    expect(w.controller.getModel().widgets).toEqual([
      { key: "branch", placement: "belowEditor", lines: ["replacement"] },
    ])

    w.emit(snapshotOf(3, [], 1, { widgets: [{ key: "stale", placement: "aboveEditor", lines: ["old"] }] }))
    expect(w.controller.getModel().widgets).toEqual([
      { key: "branch", placement: "belowEditor", lines: ["replacement"] },
    ])

    w.emit({ kind: "snapshot", state: { epoch: 1, revision: 5, status: "idle", items: [] } })
    expect(w.controller.getModel().widgets).toEqual([])
  })

  test("widget deferral exposes its detail without deferring editor controls", () => {
    const w = world()
    w.emit({ kind: "hello", epoch: 1 })
    w.emit(snapshotOf(1, [], 1, {
      draft: "ordinary draft",
      widgets: [],
      page: {
        timeline: { sessionId: "sess-1", incarnation: "one", epoch: 1, generation: 1 },
        mode: "recent",
        entries: [],
        before: null,
        after: null,
        start: 0,
        end: 0,
        total: 0,
        continuedTurn: false,
        details: [{ field: "widgets", content: { id: "widgets", byteLength: 200_000 } }],
      },
    }))
    expect(w.controller.getModel()).toMatchObject({
      widgets: [],
      draft: "ordinary draft",
      controlsDeferred: false,
      details: [{ field: "widgets", content: { id: "widgets", byteLength: 200_000 } }],
    })
  })

  test("a new epoch clears widgets before its authoritative snapshot", () => {
    const w = world()
    w.emit({ kind: "hello", epoch: 1 })
    w.emit(snapshotOf(1, [], 1, { widgets: [{ key: "old", placement: "aboveEditor", lines: ["old"] }] }))
    w.emit({ kind: "hello", epoch: 1 })
    expect(w.controller.getModel().widgets).toHaveLength(1)
    w.emit({ kind: "hello", epoch: 2 })
    expect(w.controller.getModel().widgets).toEqual([])
  })

  test("progress never carries a widget: only an accepted snapshot changes them", () => {
    const w = world()
    w.emit({ kind: "hello", epoch: 1 })
    w.emit(snapshotOf(1, [], 1, { status: "running", widgets: [{ key: "branch", placement: "aboveEditor", lines: ["main"] }] }))
    const before = w.controller.getModel().widgets

    w.progress(2, { kind: "statusLine", text: "writing the widget" })
    expect(w.controller.getModel().widgets).toBe(before)
    expect(w.controller.getModel().interrupted).toBe(false)

    w.progress(3, { kind: "chips", chips: [{ label: "context", value: "3%" }] })
    expect(w.controller.getModel().widgets).toBe(before)
    expect(w.controller.getModel().interrupted).toBe(false)

    w.emit(snapshotOf(3, [], 1, { status: "running", widgets: [{ key: "branch", placement: "belowEditor", lines: ["accepted"] }] }))
    expect(w.controller.getModel().widgets).toEqual([
      { key: "branch", placement: "belowEditor", lines: ["accepted"] },
    ])
    expect(w.controller.getModel().interrupted).toBe(false)
  })

  test("tool snapshots preserve raw call and result facts with independent completeness", () => {
    const w = world()
    w.emit({ kind: "hello", epoch: 1 })
    w.emit(snapshotOf(1, [
      {
        item: agent({ kind: "tool", callId: "call-1", name: "opaque_tool", input: { nested: { value: 1 }, clipped: "head…" }, state: "running" }),
        preview: { omitted: { bytes: 9, lines: 0 } },
      },
      result("call-1", "opaque_tool", "readable", { detail: ["opaque", { receipt: 7 }], failed: true }),
    ]))
    w.flush()
    const entry = w.controller.getModel().entries[0]
    expect(entry?.kind).toBe("assistant")
    if (entry?.kind !== "assistant") throw new Error("expected assistant")
    expect(entry.tools).toHaveLength(1)
    expect(entry.tools[0]).toMatchObject({
      toolCallId: "call-1",
      toolName: "opaque_tool",
      hasCall: true,
      args: { nested: { value: 1 }, clipped: "head…" },
      callCompleteness: "preview",
      resultContent: "readable",
      resultDetails: ["opaque", { receipt: 7 }],
      resultIsError: true,
      resultCompleteness: "complete",
      resultText: "readable",
      isError: true,
      done: true,
    })
  })

  test("preview references stay attached to the call and result that owns them", () => {
    const w = world()
    w.emit({ kind: "hello", epoch: 1 })
    w.emit(snapshotOf(1, [
      { item: agent({ kind: "tool", callId: "c", name: "tool", input: { value: "head…" }, state: "running" }), cursor: "assistant-id", preview: {} },
      { item: result("c", "tool", "result head"), cursor: "result-id", preview: {} },
    ], 1, {
      page: {
        timeline: { sessionId: "sess-1", incarnation: "one", epoch: 1, generation: 1 },
        mode: "recent",
        entries: [
          { key: "call-entry", entryId: "assistant-id", order: 0, version: "1", content: { id: "whole-call", byteLength: 200_000 } },
          { key: "result-entry", entryId: "result-id", order: 1, version: "1", content: { id: "whole-result", byteLength: 300_000 } },
        ],
        before: null, after: null, start: 0, end: 2, total: 2, continuedTurn: false,
      },
    }))
    w.flush()
    const entry = w.controller.getModel().entries[0]
    if (entry?.kind !== "assistant") throw new Error("expected assistant")
    expect(entry.tools[0]).toMatchObject({
      callCompleteness: "preview",
      callContent: { id: "whole-call", byteLength: 200_000 },
      resultCompleteness: "preview",
      content: { id: "whole-result", byteLength: 300_000 },
    })
  })

  test("orphan tool results retain identity and opaque result facts as their own row", () => {
    const w = world()
    w.emit({ kind: "hello", epoch: 1 })
    w.emit(snapshotAt(1, [result("off-page-call", "literal_name", "structured", { detail: "literal detail" })]))
    w.flush()
    expect(w.controller.getModel().entries).toEqual([expect.objectContaining({
      kind: "tool-result",
      entryId: null,
      tool: expect.objectContaining({
        toolCallId: "off-page-call",
        toolName: "literal_name",
        hasCall: false,
        resultContent: "structured",
        resultDetails: "literal detail",
        resultIsError: false,
        resultCompleteness: "complete",
        done: true,
      }),
    })])
  })

  test("streaming tools keep raw complete args and result while partial paint remains cumulative", () => {
    const w = world()
    w.emit({ kind: "hello", epoch: 1 })
    w.emit(snapshotOf(1, [], 1, { status: "running" }))
    w.progress(2, { kind: "delta", delta: { part: 0, op: "open", body: { kind: "tool", callId: "live", name: "literal", input: { raw: [1, 2] }, state: "running" } } })
    w.progress(3, { kind: "delta", delta: { part: 0, op: "open", body: { kind: "tool", callId: "live", name: "literal", input: { raw: [1, 2] }, state: "running", output: "first" } } })
    w.progress(4, { kind: "delta", delta: { part: 0, op: "open", body: { kind: "tool", callId: "live", name: "literal", input: { raw: [1, 2] }, state: "running", output: "replacement" } } })
    w.progress(5, { kind: "delta", delta: { part: 0, op: "close", body: { kind: "tool", callId: "live", name: "literal", state: "done", output: "42", detail: 0 } } })
    w.flush()
    expect(w.controller.getModel().live?.tools[0]).toMatchObject({
      hasCall: true,
      args: { raw: [1, 2] },
      callCompleteness: "complete",
      partial: null,
      resultContent: "42",
      resultDetails: 0,
      resultIsError: false,
      resultCompleteness: "complete",
      done: true,
    })
    const again = world()
    again.emit({ kind: "hello", epoch: 1 })
    again.emit(snapshotOf(1, [], 1, { status: "running" }))
    again.progress(2, { kind: "delta", delta: { part: 0, op: "open", body: { kind: "tool", callId: "live", name: "literal", state: "running", output: "first" } } })
    again.progress(3, { kind: "delta", delta: { part: 0, op: "open", body: { kind: "tool", callId: "live", name: "literal", state: "running", output: "replacement" } } })
    again.flush()
    expect(again.controller.getModel().live?.tools[0]).toMatchObject({ partial: "replacement", done: false })
  })

  test("a streamed result folds once under its actual call and the snapshot keeps one owner", () => {
    const w = world()
    w.emit({ kind: "hello", epoch: 1 })
    w.emit(snapshotOf(1, [], 1, { status: "running" }))
    const assistant = agent({ kind: "tool", callId: "joined", name: "literal", input: { attempt: true }, state: "running" })
    const done = result("joined", "literal", "done", { detail: { receipt: 1 } })
    w.progress(2, { kind: "item", item: assistant })
    w.progress(3, { kind: "item", item: done })
    w.flush()
    expect(w.controller.getModel().entries).toHaveLength(1)
    const folded = w.controller.getModel().entries[0]
    if (folded?.kind !== "assistant") throw new Error("expected assistant")
    expect(folded.tools).toHaveLength(1)
    expect(folded.tools[0]?.resultContent).toEqual("done")

    w.emit(snapshotAt(4, [assistant, done]))
    w.flush()
    expect(w.controller.getModel().entries).toHaveLength(1)
    const settled = w.controller.getModel().entries[0]
    if (settled?.kind !== "assistant") throw new Error("expected assistant")
    expect(settled.tools).toHaveLength(1)
    expect(settled.tools[0]?.resultDetails).toEqual({ receipt: 1 })
    expect(settled.tools[0]?.resultIsError).toBe(false)
  })

  test("a mid-run snapshot cannot manufacture an absent result while adopting a live call", () => {
    const w = world()
    w.emit({ kind: "hello", epoch: 1 })
    w.emit(snapshotOf(1, [], 1, { status: "running" }))
    w.progress(2, { kind: "delta", delta: { part: 0, op: "open", body: { kind: "tool", callId: "pending", name: "literal", input: { value: 1 }, state: "running" } } })
    w.emit(snapshotOf(4, [agent({ kind: "tool", callId: "pending", name: "literal", input: { value: 1 }, state: "running" })], 1, { status: "running" }))
    w.flush()
    const entry = w.controller.getModel().entries[0]
    if (entry?.kind !== "assistant") throw new Error("expected assistant")
    const tool = entry.tools[0]!
    expect(tool.done).toBe(false)
    expect(Object.hasOwn(tool, "resultContent")).toBe(false)
    expect(Object.hasOwn(tool, "resultDetails")).toBe(false)
    expect(Object.hasOwn(tool, "resultIsError")).toBe(false)
    expect(Object.hasOwn(tool, "resultCompleteness")).toBe(false)
  })

  test("a tool the transcript already owns keeps painting there: its execution never opens a second tail", () => {
    const w = world()
    w.emit({ kind: "hello", epoch: 1 })
    w.emit(snapshotOf(1, [], 1, { status: "running" }))
    w.progress(2, { kind: "item", item: agent({ kind: "text", text: "Reading." }, { kind: "tool", callId: "t1", name: "read", input: { path: "a" }, state: "running" }) })
    w.progress(3, { kind: "delta", delta: { part: 2, op: "open", body: { kind: "tool", callId: "t1", name: "read", state: "running", output: "half" } } })
    w.flush()
    expect(w.controller.getModel().live).toBeNull()
    const folded = w.controller.getModel().entries[0]
    if (folded?.kind !== "assistant") throw new Error("expected assistant")
    expect(folded.tools[0]).toMatchObject({ partial: "half", done: false })
    w.progress(4, { kind: "delta", delta: { part: 2, op: "close", body: { kind: "tool", callId: "t1", name: "read", state: "done", output: "whole" } } })
    w.flush()
    const ended = w.controller.getModel().entries[0]
    if (ended?.kind !== "assistant") throw new Error("expected assistant")
    expect(ended.tools[0]).toMatchObject({ partial: null, resultText: "whole", done: true })
    expect(w.controller.getModel().live).toBeNull()
  })

  test("a lost stream knocks again; the fresh greeting re-syncs", async () => {
    const w = world()
    w.emit({ kind: "hello", epoch: 1 })
    w.emit(snapshotAt(1, [user("before")]))
    w.flush()
    expect(w.subscribes()).toBe(1)

    w.close()
    w.flush()
    expect(w.controller.getModel().connection).toBe("live")
    await w.pass(25)
    expect(w.subscribes()).toBe(2)
    w.emit({ kind: "hello", epoch: 1 })
    w.emit(snapshotAt(2, [user("before")]))
    w.flush()
    expect(w.controller.getModel().connection).toBe("live")
  })

  test("transient losses retry silently with exponential backoff until the machine has been away past the sustained window", async () => {
    const w = world({ productionReconnect: true })
    w.emit({ kind: "hello", epoch: 1 })
    w.emit(snapshotAt(1, [user("still here")]))
    w.flush()

    const { waits } = await dropUntilLost(w)

    expect(w.controller.getModel().connection).toBe("lost")
    expect(waits.slice(0, 8)).toEqual([
      250, 500, 1_000, 2_000, 4_000, 8_000, 15_000, 15_000,
    ])
    const total = waits.reduce((sum, wait) => sum + wait, 0)
    expect(total).toBeGreaterThanOrEqual(UNREACHABLE_AFTER_MS)
    expect(total - waits.at(-1)!).toBeLessThan(UNREACHABLE_AFTER_MS)
    expect(w.controller.getModel().entries).toHaveLength(1)
    w.controller.stop()
  })

  test("a reconnect after the banner goes live once the conversation answers a read, though an idle conversation sends no snapshot", async () => {
    const w = world({ productionReconnect: true })
    w.emit({ kind: "hello", epoch: 1 })
    w.emit(snapshotAt(1, [user("still here")]))
    w.flush()

    await dropUntilLost(w)
    expect(w.controller.getModel().connection).toBe("lost")

    expect(await w.clock.next()).toBe(true)
    w.emit({ kind: "hello", epoch: 1 })
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(w.controller.getModel().connection).toBe("live")
    w.controller.stop()
  })

  test("a reconnect that drops again before its read answers stays behind the banner", async () => {
    let answer: (value: unknown) => void = () => {}
    const w = world({ productionReconnect: true, transcript: () => new Promise(resolve => { answer = resolve }) })
    w.emit({ kind: "hello", epoch: 1 })
    w.emit(snapshotAt(1, [user("still here")]))
    w.flush()

    await dropUntilLost(w)
    expect(await w.clock.next()).toBe(true)
    w.emit({ kind: "hello", epoch: 1 })
    w.close()
    w.flush()
    answer({})
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(w.controller.getModel().connection).toBe("lost")
    w.controller.stop()
  })

  test("a mid-run snapshot retires one optimistic copy per NEWLY confirmed one", async () => {
    const w = world()
    w.emit({ kind: "hello", epoch: 1 })
    w.emit(snapshotAt(1, [user("do it")]))
    w.flush()

    await w.controller.prompt("do it", null)
    w.flush()
    expect(
      w.controller.getModel().entries.filter((entry) => entry.kind === "user")
        .length,
    ).toBe(2)

    w.emit(snapshotOf(2, [user("do it")], 1, { status: "running" }))
    w.flush()
    expect(
      w.controller.getModel().entries.filter((entry) => entry.kind === "user")
        .length,
    ).toBe(2)

    w.emit(snapshotOf(3, [user("do it"), user("do it")], 1, { status: "running" }))
    w.flush()
    expect(
      w.controller.getModel().entries.filter((entry) => entry.kind === "user")
        .length,
    ).toBe(2)
  })

  test("the submitted prompt survives preflight and busy snapshots until the program confirms it", async () => {
    let release!: () => void
    const w = world({ prompt: () => new Promise<void>(resolve => { release = resolve }) })
    w.emit({ kind: "hello", epoch: 1 })
    w.emit(snapshotAt(1, []))
    const sent = w.controller.prompt("read today's meeting", null)
    for (const [index, facts] of [{ status: "idle" }, { status: "running", busy: "compacting" }, { status: "idle" }, { status: "running" }].entries()) {
      w.emit(snapshotOf(index + 2, [], 1, facts))
      if (facts.busy !== undefined) { release(); await sent }
      w.flush()
      expect(userRows(w).map(row => row.text)).toEqual(["read today's meeting"])
    }
    w.emit(snapshotOf(6, [user("read today's meeting")], 1, { status: "running" }))
    w.flush()
    expect(userRows(w)).toHaveLength(1)
    expect(userRows(w)[0]?.local).not.toBe(true)
    release()
    await sent
    w.controller.stop()
  })

  test("a failed compaction removes the held transcript copy when its prompt is restored", async () => {
    const w = world()
    w.emit({ kind: "hello", epoch: 1 })
    w.emit(snapshotAt(1, []))
    await w.controller.prompt("keep my request", null)
    w.progress(2, { kind: "status", status: "running", busy: "compacting" })
    w.progress(3, { kind: "status", status: "idle" })
    w.progress(4, { kind: "draft", text: "keep my request" })
    w.emit(snapshotOf(5, [], 1, { draft: "keep my request" }))
    w.flush()
    expect(userRows(w)).toHaveLength(0)
    expect(w.controller.getModel().draft).toBe("keep my request")
    w.controller.stop()
  })

  test("messages written while the program is busy wait locally, then send in order", async () => {
    const w = world()
    w.emit({ kind: "hello", epoch: 1 })
    w.emit(snapshotOf(1, [], 1, { status: "running", busy: "compacting" }))
    w.flush()

    expect(w.controller.getModel().busy).toBe("compacting")
    const picture = { type: "file" as const, machine: "local", id: "held.png", name: "held.png", mimeType: "image/png", sizeBytes: 2 }
    const first = w.controller.prompt("first after compaction", null)
    const second = w.controller.prompt("second after compaction", null, [picture])
    w.flush()

    expect(w.calls.some((call) => call.startsWith("prompt:"))).toBe(false)
    expect(w.controller.getModel().queued.map((queued) => queued.text)).toEqual([
      "first after compaction",
      "second after compaction",
    ])

    w.emit(snapshotOf(2, [], 1, { status: "running", busy: "compacting" }))
    w.flush()
    expect(w.calls.some((call) => call.startsWith("prompt:"))).toBe(false)

    w.emit(snapshotAt(3, []))
    w.flush()
    await Promise.all([first, second])
    await new Promise(resolve => setTimeout(resolve, 0))

    expect(w.promptInputs.map((input) => input.message)).toEqual([
      "first after compaction",
      "second after compaction",
    ])
    expect(w.promptInputs.map((input) => input.delivery)).toEqual([
      "steer",
      "steer",
    ])
    expect(w.promptInputs[1]).toMatchObject({ attachments: [picture] })
  })

  test("a completed compaction prints the context summary in the transcript", () => {
    const w = world()
    w.emit({ kind: "hello", epoch: 1 })
    w.emit(snapshotAt(1, [compaction("The user wants the board controls to stay quiet and direct.")]))
    w.flush()

    const printed = JSON.stringify(w.controller.getModel().entries)
    expect(printed).toContain("compaction")
    expect(printed).toContain(
      "The user wants the board controls to stay quiet and direct.",
    )
  })

  test("a system note — the switch's own sentence — rides the model as Tend's note entry, whole (C1)", () => {
    const w = world()
    w.emit({ kind: "hello", epoch: 1 })
    const sentence = "Switched from Pi to Claude Code. Claude Code gets this conversation's earlier history with your next message. The earlier history is long: the most recent part rides inline and all of it is in /state/tend-history.md, which Claude Code can read."
    w.emit(snapshotAt(1, [
      user("earlier words"),
      { role: "note", parts: [{ kind: "note", text: sentence, note: "system" }] },
      { role: "note", parts: [{ kind: "note", text: "a note with no tag" }] },
    ]))
    w.flush()
    const entries = w.controller.getModel().entries
    expect(entries.map(entry => entry.kind)).toEqual(["user", "note", "receipt"])
    expect(entries[1]).toMatchObject({ kind: "note", text: sentence })
    expect(entries[1]).not.toHaveProperty("switched")
  })

  test("a switch note's programs ride its entry beside the sentence, so the renderer can draw them as marks", () => {
    const w = world()
    w.emit({ kind: "hello", epoch: 1 })
    const switched = { from: { program: "pi", label: "Pi", model: "Kimi K3", effort: "high" }, to: { program: "claude-code", label: "Claude Code" }, caveats: "" }
    w.emit(snapshotAt(1, [
      { role: "note", parts: [{ kind: "note", text: "Switched from Pi to Claude Code.", note: "system", switched }] },
    ]))
    w.flush()
    expect(w.controller.getModel().entries[0]).toMatchObject({ kind: "note", text: "Switched from Pi to Claude Code.", switched })
  })

  test("starting compaction paints immediately and a failed-to-start call clears it", async () => {
    let refuse!: (error: Error) => void
    const held = new Promise<void>((_resolve, reject) => {
      refuse = reject
    })
    const w = world({ configure: () => held })
    w.emit({ kind: "hello", epoch: 1 })
    w.emit(snapshotAt(1, []))
    w.flush()

    const compact = w.controller.configure({ setting: "compact", value: null })
    expect(w.controller.getModel().busy).toBe("Compact the context")
    refuse(new Error("the daemon could not start compaction"))
    await compact
    expect(w.controller.getModel().busy).toBeNull()
    expect(w.controller.getModel().notices.at(-1)?.message).toContain(
      "could not start compaction",
    )
  })

  test("an answered dialog leaves neither its card nor a persistent receipt", async () => {
    const w = world()
    w.emit({ kind: "hello", epoch: 1 })
    w.emit(snapshotOf(1, [], 1, { status: "running", pendingRequests: [{ requestId: "req-1", kind: "permission", title: "Push the branch?", options: yesNo }] }))
    w.flush()

    await w.controller.respond("req-1", { kind: "choice", value: "yes" })
    w.flush()
    expect(w.controller.getModel().pendingRequests).toEqual([])
    expect(JSON.stringify(w.controller.getModel().pendingRequests)).not.toContain("Push the branch?")
  })

  test("an answer is not dismissed until the daemon acknowledges it", async () => {
    const ack = Promise.withResolvers<void>()
    const w = world({ respond: async () => { await ack.promise } })
    w.emit({ kind: "hello", epoch: 1 })
    w.emit(snapshotOf(1, [], 1, { status: "running", pendingRequests: [{ requestId: "req-1", kind: "permission", title: "Push the branch?", options: yesNo }] }))
    w.flush()
    const sending = w.controller.respond("req-1", { kind: "choice", value: "yes" })
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(w.controller.getModel().pendingRequests.map((ask) => ask.requestId)).toEqual(["req-1"])
    ack.resolve()
    await w.until(sending)
    expect(w.controller.getModel().pendingRequests).toEqual([])
    w.controller.stop()
  })

  test("a refused answer keeps the request and reports the refusal", async () => {
    const w = world({ respond: async () => { throw new Error("the daemon said no") } })
    w.emit({ kind: "hello", epoch: 1 })
    w.emit(snapshotOf(1, [], 1, { status: "running", pendingRequests: [{ requestId: "req-1", kind: "permission", title: "Push the branch?", options: yesNo }] }))
    w.flush()
    await expect(w.controller.respond("req-1", { kind: "choice", value: "yes" })).rejects.toThrow("the daemon said no")
    expect(w.controller.getModel().pendingRequests.map((ask) => ask.requestId)).toEqual(["req-1"])
    expect(w.controller.getModel().notices.at(-1)?.message).toContain("the daemon said no")
    w.controller.stop()
  })

  test("an answer that outlives its epoch never clears the next epoch's request", async () => {
    const ack = Promise.withResolvers<void>()
    const w = world({ respond: async () => { await ack.promise } })
    w.emit({ kind: "hello", epoch: 1 })
    w.emit(snapshotOf(1, [], 1, { status: "running", pendingRequests: [{ requestId: "req-1", kind: "permission", title: "Push the branch?", options: yesNo }] }))
    w.flush()
    const sending = w.controller.respond("req-1", { kind: "choice", value: "yes" })
    w.emit({ kind: "hello", epoch: 2 })
    w.emit(snapshotOf(1, [], 2, { status: "running", pendingRequests: [{ requestId: "req-2", kind: "permission", title: "Push again?", options: yesNo }] }))
    w.flush()
    ack.resolve()
    await w.until(sending)
    expect(w.controller.getModel().epoch).toBe(2)
    expect(w.controller.getModel().pendingRequests.map((ask) => ask.requestId)).toEqual(["req-2"])
    w.controller.stop()
  })

  test("a request arrives as its own event and leaves on `answered`, whoever answered", () => {
    const w = world()
    w.emit({ kind: "hello", epoch: 1 })
    w.emit(snapshotOf(1, [], 1, { status: "running" }))
    w.progress(2, { kind: "request", ask: { requestId: "r1", kind: "select", options: [{ value: "a", label: "A" }] } })
    w.flush()
    expect(w.controller.getModel().pendingRequests.map((ask) => ask.requestId)).toEqual(["r1"])
    w.progress(3, { kind: "request", ask: { requestId: "r1", kind: "select", options: [{ value: "b", label: "B" }] } })
    w.flush()
    expect(w.controller.getModel().pendingRequests).toHaveLength(1)
    expect(w.controller.getModel().pendingRequests[0]?.options?.[0]?.value).toBe("b")
    w.progress(4, { kind: "answered", requestId: "r1" })
    w.flush()
    expect(w.controller.getModel().pendingRequests).toEqual([])
  })

  test("an end line marks the conversation over; stop unsubscribes", () => {
    const w = world()
    w.emit({ kind: "hello", epoch: 1 })
    w.emit({ kind: "end" })
    w.flush()
    expect(w.controller.getModel().connection).toBe("over")
    w.controller.stop()
    expect(w.calls).toContain("unsubscribe")
  })

  test("a mid-run send waits BELOW the work until the agent reads it", async () => {
    const w = world()
    w.emit({ kind: "hello", epoch: 1 })
    w.emit(snapshotOf(1, [], 1, { status: "running" }))
    w.flush()

    await w.controller.prompt("also check the tests", null)
    w.flush()
    const userRows = () =>
      w.controller.getModel().entries.filter((entry) => entry.kind === "user")
    expect(userRows().length).toBe(0)
    expect(w.controller.getModel().queued).toEqual([
      { key: expect.any(String), text: "also check the tests", queued: "steer", turn: { words: "also check the tests", blocks: [], board: null, files: [] } },
    ])
    const key = w.controller.getModel().queued[0]!.key

    w.emit(snapshotOf(2, [], 1, { status: "running", queue: [{ delivery: "steer", message: "also check the tests" }] }))
    w.flush()
    expect(w.controller.getModel().queued.map((q) => q.key)).toEqual([key])

    w.emit(snapshotOf(3, [], 1, { status: "running", queue: [] }))
    w.flush()
    expect(w.controller.getModel().queued.length).toBe(1)
    expect(userRows().length).toBe(0)

    w.progress(4, { kind: "item", item: user("also check the tests") })
    w.flush()
    expect(w.controller.getModel().queued).toEqual([])
    expect(userRows().map((row) => (row.kind === "user" ? row.text : ""))).toEqual([
      "also check the tests",
    ])
  })

  const OPEN_ASK = 'ask:cac90d4e "Can the reviewer read Linear?"'
  const steeredWhileRunning = async (words: string, told: string, times = 1) => {
    const w = world()
    w.emit({ kind: "hello", epoch: 1 })
    w.emit(snapshotOf(1, [], 1, { status: "running" }))
    w.flush()
    for (let sent = 0; sent < times; sent++) await w.controller.prompt(words, null)
    w.flush()
    const queue = Array.from({ length: times }, () => ({ delivery: "steer" as const, message: told }))
    w.emit(snapshotOf(2, [], 1, { status: "running", queue }))
    w.flush()
    w.emit(snapshotOf(3, [], 1, { status: "running", queue: [] }))
    w.flush()
    return w
  }
  const wordsOfRows = (w: { controller: ChatController }) => userRows(w).map((row) => (row.kind === "user" ? row.turn.words : ""))

  test("a steer Tend told the agent about its open questions is one bubble of the person's words once the program records it", async () => {
    const words = "Anyone should be allowed to read linear"
    const told = withOpenQuestions(words, OPEN_ASK)
    const w = await steeredWhileRunning(words, told)
    w.progress(4, { kind: "item", item: user(told) })
    w.flush()
    expect(w.controller.getModel().queued).toEqual([])
    expect(wordsOfRows(w)).toEqual([words])
  })

  test("the program's settled row of a steer Tend told about open questions claims the send through the daemon's witness", async () => {
    const words = "Anyone should be allowed to read linear"
    const told = withOpenQuestions(words, OPEN_ASK)
    const w = await steeredWhileRunning(words, told)
    w.emit(snapshotOf(4, [{ item: user(told), cursor: "a", preview: { fingerprint: spokenFingerprint(told) } }], 1, { status: "running" }))
    w.flush()
    expect(w.controller.getModel().queued).toEqual([])
    expect(wordsOfRows(w)).toEqual([words])
  })

  test("the same words steered twice with the open-questions line are two bubbles", async () => {
    const words = "again"
    const told = withOpenQuestions(words, OPEN_ASK)
    const w = await steeredWhileRunning(words, told, 2)
    w.progress(4, { kind: "item", item: user(told) })
    w.progress(5, { kind: "item", item: user(told) })
    w.flush()
    expect(w.controller.getModel().queued).toEqual([])
    expect(wordsOfRows(w)).toEqual([words, words])
  })

  test("a steer with no open question is one bubble", async () => {
    const w = await steeredWhileRunning("plain words", "plain words")
    w.progress(4, { kind: "item", item: user("plain words") })
    w.flush()
    expect(w.controller.getModel().queued).toEqual([])
    expect(wordsOfRows(w)).toEqual(["plain words"])
  })

  test("a follow-up queues behind the steers; an unconfirmed error retains its words", async () => {
    const w = world()
    w.emit({ kind: "hello", epoch: 1 })
    w.emit(snapshotOf(1, [], 1, { status: "running", queue: [{ delivery: "steer", message: "first, the lint" }] }))
    w.flush()

    await w.controller.followUp("then bump the version", null)
    w.flush()
    expect(w.calls).toContain("prompt:queue")
    expect(w.controller.getModel().queued.map((q) => [q.queued, q.text])).toEqual([
      ["steer", "first, the lint"],
      ["queue", "then bump the version"],
    ])

    expect(userRows(w).length).toBe(0)

    const refusing = world()
    refusing.emit({ kind: "hello", epoch: 1 })
    refusing.emit(snapshotOf(1, [], 1, { status: "running" }))
    refusing.flush()
    refuseNext = true
    await expect(refusing.until(refusing.controller.followUp("never lands", null))).rejects.toThrow()
    refuseNext = false
    refusing.flush()
    expect(refusing.controller.getModel().queued).toMatchObject([{ text: "never lands", delivery: "failed" }])
  })

  test("prompting mid-run steers, and a picture rides the steer (CH-08)", async () => {
    const w = world()
    w.emit({ kind: "hello", epoch: 1 })
    w.emit(snapshotOf(1, [], 1, { status: "running" }))
    w.flush()

    await w.controller.prompt("steer this", null)
    expect(w.calls).toContain("prompt:steer")

    const picture = {
      type: "file" as const,
      machine: "local",
      id: "picture.png",
      name: "picture.png",
      mimeType: "image/png",
      sizeBytes: 2,
    }
    await w.controller.prompt("with a picture", null, [picture])
    expect(w.promptInputs).toMatchObject([
      { message: "steer this", delivery: "steer" },
      { message: "with a picture", delivery: "steer", attachments: [picture] },
    ])
    w.flush()
    expect(w.controller.getModel().notices).toEqual([])
  })

  test("a program that declares no deliveries is still asked to steer mid-run; the daemon decides what to hold", async () => {
    const w = world()
    w.emit({ kind: "hello", epoch: 1 })
    w.emit({ kind: "snapshot", state: { epoch: 1, revision: 1, status: "running", items: [], deliveries: [] } })
    w.flush()
    await w.controller.prompt("no deliveries here", null)
    expect(w.prompts).toEqual([{ message: "no deliveries here", delivery: "steer" }])
  })

  test("an ordinary prompt carries a staged host attachment reference", async () => {
    const w = world()
    w.emit({ kind: "hello", epoch: 1 })
    w.emit(snapshotAt(1, []))
    w.flush()
    const attachment = {
      type: "file" as const,
      machine: "local",
      id: "hosted-notes.txt",
      name: "notes.txt",
      mimeType: "text/plain",
      sizeBytes: 5,
    }

    await w.controller.prompt("read this", null, [attachment])

    expect(w.promptInputs).toEqual([
      { message: "read this", attachments: [attachment], delivery: "steer", invocationId: expect.any(String), recall: null },
    ])
  })
})

describe("queued rows (Brian's ruling)", () => {
  const running = (items: ConversationItem[], queue: { delivery: "queue" | "steer"; message: string }[]): TendChatStreamLine =>
    snapshotOf(2, items, 1, { status: "running", queue })

  test("a follow-up queued with Tab, then a normal send while the run is live: the send is a steer and prints ABOVE", async () => {
    const w = world()
    w.emit(running([], []))
    w.flush()
    await w.controller.followUp("later, also tidy the tests", null)
    await w.controller.prompt("wait — use the other branch", null)
    w.flush()
    expect(w.prompts).toEqual([
      { message: "later, also tidy the tests", delivery: "queue" },
      { message: "wait — use the other branch", delivery: "steer" },
    ])
    expect(w.controller.getModel().queued.map((row) => [row.queued, row.text])).toEqual([
      ["steer", "wait — use the other branch"],
      ["queue", "later, also tidy the tests"],
    ])
    w.emit(running([], [{ delivery: "queue", message: "later, also tidy the tests" }, { delivery: "steer", message: "wait — use the other branch" }]))
    w.flush()
    expect(w.controller.getModel().queued.map((row) => row.queued)).toEqual(["steer", "queue"])
  })

  test("a consumed steer prints ONCE when the snapshot confirms it before the program's item arrives", async () => {
    const w = world()
    w.emit(running([], []))
    w.flush()
    await w.controller.prompt("use that same motivation", null)
    w.flush()
    expect(w.controller.getModel().queued).toHaveLength(1)
    w.emit(running([user("use that same motivation")], []))
    w.flush()
    expect(w.controller.getModel().queued).toHaveLength(0)
    expect(userRows(w)).toHaveLength(1)
    w.progress(3, { kind: "item", item: user("use that same motivation") })
    w.flush()
    expect(userRows(w)).toHaveLength(1)
    w.progress(4, { kind: "item", item: user("from the phone") })
    w.progress(5, { kind: "item", item: user("use that same motivation") })
    w.flush()
    expect(userRows(w).map((row) => row.text)).toEqual(["use that same motivation", "from the phone", "use that same motivation"])
  })
})

describe("reads past the parallel limit", () => {
  test("a read beyond the limit waits for a free slot instead of failing", async () => {
    const pending: ((error: Error) => void)[] = []
    const w = world({ transcript: () => new Promise((_resolve, reject) => { pending.push(reject) }) })
    const reference = { id: "c-1", byteLength: 10 }
    const reads = Array.from({ length: CONVERSATION_MAX_PARALLEL_READS + 1 }, () => w.controller.readContent(reference, 0).then(() => "read", (error: Error) => error.message))
    await loopTurn()
    expect(pending).toHaveLength(CONVERSATION_MAX_PARALLEL_READS)
    pending[0]!(new Error("the first read failed"))
    await loopTurn()
    expect(pending).toHaveLength(CONVERSATION_MAX_PARALLEL_READS + 1)
    for (const reject of pending.slice(1)) reject(new Error("done"))
    expect(await Promise.all(reads)).not.toContain("Too many conversation reads are in progress")
  })
})

describe("a resting session's seed (h8, ledger 255)", () => {
  test("an empty record still answers: 'connecting' resolves to the empty read-only transcript", async () => {
    const w = world({ transcript: () => Promise.resolve({}) })
    expect(w.controller.getModel().connection).toBe("connecting")
    await w.controller.seed()
    w.flush()
    expect(w.controller.getModel().connection).toBe("live")
    expect(w.controller.getModel().entries).toEqual([])
  })

  test("a record that cannot be read answers with the notice, and resolves the same way", async () => {
    const w = world({ transcript: () => Promise.reject(new Error("the store is gone")) })
    await w.controller.seed()
    w.flush()
    expect(w.controller.getModel().connection).toBe("live")
    expect(w.controller.getModel().notices.map((notice) => notice.message)).toEqual(["the store is gone"])
  })

  test("a live snapshot outranks a seed that resolves late", async () => {
    let answer: () => void = () => {}
    const w = world({ transcript: () => new Promise((resolve) => (answer = () => resolve({ items: [{ item: user("old") }] }))) })
    const seeding = w.controller.seed()
    w.emit({ kind: "hello", epoch: 1 })
    w.emit(snapshotAt(3, [user("now")]))
    w.flush()
    answer()
    await seeding
    w.flush()
    expect(w.controller.getModel().entries.map((entry) => ("text" in entry ? entry.text : ""))).toEqual(["now"])
  })

  test("a view holding a live snapshot adopts the resting answer's rows and exit null", async () => {
    const w = world({ transcript: () => Promise.resolve({
      held: false, epoch: 1, revision: 5, status: "exited", exit: null, program: PROGRAM,
      items: [{ item: user("A") }, { item: user("B") }, { item: user("C") }],
    }) })
    w.emit({ kind: "hello", epoch: 1 })
    w.emit(snapshotAt(5, [user("A"), user("B")]))
    w.flush()
    expect(w.controller.getModel().entries).toHaveLength(2)
    await w.controller.seed()
    w.flush()
    expect(w.controller.getModel().entries.map((entry) => ("text" in entry ? entry.text : ""))).toEqual(["A", "B", "C"])
    expect(w.controller.getModel().status).toBe("exited")
    expect(w.controller.getModel().exit).toBeNull()
    w.controller.stop()
  })

  test("a stale-cursor on an older read after rest re-syncs through the resting answer", async () => {
    let reads = 0
    const w = world({ transcript: () => {
      if (++reads === 1) return Promise.reject(new ConversationReadFailure("stale-cursor", "The conversation changed while history was loading."))
      return Promise.resolve({
        held: false, epoch: 1, revision: 6, status: "exited", exit: null, program: PROGRAM,
        items: [{ item: user("A"), cursor: "e0" }, { item: user("B"), cursor: "e1" }],
      })
    } })
    w.emit({ kind: "hello", epoch: 1 })
    w.emit(snapshotOf(5, [{ item: user("A"), cursor: "e0" }], 1, { page: {
      timeline: { sessionId: "sess-1", incarnation: "one", epoch: 1, generation: 1 },
      mode: "recent",
      entries: [{ key: "k0", entryId: "e0", version: "1", order: 0 }],
      before: "before-0", after: null, start: 0, end: 1, total: 1, continuedTurn: false,
    } }))
    w.flush()
    const loading = w.controller.loadHistory("older")
    for (let i = 0; i < 8; i += 1) { w.flush(); await Promise.resolve() }
    await loading
    w.flush()
    expect(w.controller.getModel().entries.map((entry) => ("text" in entry ? entry.text : ""))).toEqual(["A", "B"])
    expect(w.controller.getModel().status).toBe("exited")
    expect(w.controller.getModel().exit).toBeNull()
    w.controller.stop()
  })
})

test("messages held while the program is busy survive a run starting before its snapshot arrives", async () => {
  const accepted: string[] = []
  const w = world({ prompt: async (input) => {
    accepted.push(input.message)
  } })
  w.emit({ kind: "hello", epoch: 1 })
  w.emit(snapshotOf(1, [], 1, { status: "running", busy: "compacting" }))
  w.flush()
  await w.controller.prompt("additional one", null)
  await w.controller.followUp("additional two", null)
  w.flush()
  expect(accepted).toEqual([])
  expect(w.controller.getModel().queued.map(item => item.text)).toEqual(["additional one", "additional two"])
  w.emit(snapshotAt(2, []))
  w.flush()
  for (let i = 0; i < 12; i++) await Promise.resolve()
  expect(accepted).toEqual(["additional one", "additional two"])
  expect(w.controller.getModel().notices).toEqual([])
})

test("the render model is plain data a component can paint", () => {
  const w = world()
  w.emit({ kind: "hello", epoch: 1 })
  w.emit(snapshotAt(1, [user("hello"), say("hi")]))
  w.flush()
  const html = renderToStaticMarkup(createElement("pre", null, JSON.stringify(w.controller.getModel().entries.map((entry) => entry.kind))))
  expect(html).toContain("user")
  expect(html).toContain("assistant")
})

describe("steering a queued message", () => {
  const file = { type: "file" as const, machine: "local", id: "f1", name: "shot.png", mimeType: "image/png", sizeBytes: 4 }

  test("the model says whether the program takes a steer mid-turn", () => {
    const w = world()
    w.emit(snapshotOf(1, [], 1, { status: "running" }))
    w.flush()
    expect(w.controller.getModel().steers).toBe(true)
    w.emit(snapshotOf(2, [], 1, { status: "running", deliveries: [] }))
    w.flush()
    expect(w.controller.getModel().steers).toBe(false)
    w.controller.stop()
  })

  test("it asks the daemon to steer it by its words, and takes nothing back", async () => {
    const w = world({})
    w.emit(snapshotOf(1, [], 1, { status: "running", queue: [{ delivery: "queue", message: "later spoken" }] }))
    w.flush()
    await w.until(w.controller.steerQueued("later spoken"))
    expect(w.calls).toContain("steer:later spoken")
    expect(w.calls).not.toContain("withdraw:later spoken")
    w.controller.stop()
  })

  test("a message this device queued and then steered is shown once, as the steer", async () => {
    const w = world({ withdraw: async () => ({ withdrawn: [{ message: "later", recall: "later", attachments: [] }] }) })
    w.emit(snapshotOf(1, [], 1, { status: "running" }))
    w.flush()
    await w.until(w.controller.followUp("later", "later"))
    w.emit(snapshotOf(2, [], 1, { status: "running", queue: [{ delivery: "queue", message: "later" }] }))
    w.flush()
    await w.until(w.controller.steerQueued("later"))
    w.emit(snapshotOf(3, [], 1, { status: "running", queue: [] }))
    w.flush()
    expect(w.controller.getModel().queued.map(row => [row.queued, row.text])).toEqual([["steer", "later"]])
    w.controller.stop()
  })
})

describe("queued messages delivered together", () => {
  test("messages queued here that the turn's end delivers as one turn leave the queue for that one turn", async () => {
    const w = world()
    w.emit(snapshotOf(1, [], 1, { status: "running" }))
    w.flush()
    await w.until(w.controller.followUp("first", "first"))
    await w.until(w.controller.followUp("second\n\nwith a second paragraph", "second"))
    w.emit(snapshotOf(2, [], 1, { status: "running", queue: [{ delivery: "queue", message: "first" }, { delivery: "queue", message: "second\n\nwith a second paragraph" }] }))
    w.flush()
    w.emit(snapshotOf(3, [], 1, { status: "running", queue: [] }))
    w.flush()
    expect(w.controller.getModel().queued.map(row => row.text)).toEqual(["first", "second\n\nwith a second paragraph"])
    w.progress(4, { kind: "item", item: user("first\n\nsecond\n\nwith a second paragraph") })
    w.flush()
    expect(w.controller.getModel().queued).toEqual([])
    expect(userRows(w).map(row => row.text)).toEqual(["first\n\nsecond\n\nwith a second paragraph"])
    w.controller.stop()
  })

  test("queued messages the turn's end sends as one attachment leave the queue for that turn", async () => {
    const w = world()
    w.emit(snapshotOf(1, [], 1, { status: "running" }))
    w.flush()
    await w.until(w.controller.followUp("first", "first"))
    await w.until(w.controller.followUp("second", "second"))
    w.emit(snapshotOf(2, [], 1, { status: "running", queue: [{ delivery: "queue", message: "first" }, { delivery: "queue", message: "second" }] }))
    w.flush()
    w.emit(snapshotOf(3, [], 1, { status: "running", queue: [] }))
    w.flush()
    w.progress(4, { kind: "item", item: user("My message is attached as message-x.txt. Read the complete file and respond to it.\n\n[tend attachments]\n[Attached file]") })
    w.flush()
    expect(w.controller.getModel().queued).toEqual([])
    expect(userRows(w)).toHaveLength(1)
    w.controller.stop()
  })

  test("a message still waiting in the queue is not taken for part of another turn", async () => {
    const w = world()
    w.emit(snapshotOf(1, [], 1, { status: "running" }))
    w.flush()
    await w.until(w.controller.followUp("yes", "yes"))
    w.emit(snapshotOf(2, [], 1, { status: "running", queue: [{ delivery: "queue", message: "yes" }] }))
    w.flush()
    w.progress(3, { kind: "item", item: user("no\n\nyes") })
    w.flush()
    expect(w.controller.getModel().queued.map(row => row.text)).toEqual(["yes"])
    w.controller.stop()
  })
})

test("a rested chat opened fresh shows its transcript though the stream's hello names the epoch before the resting read answers", async () => {
  let answer: () => void = () => {}
  const w = world({ transcript: () => new Promise((resolve) => (answer = () => resolve({
    held: false, epoch: 4, revision: 8, status: "exited", exit: null, program: PROGRAM,
    items: [{ item: user("A"), cursor: "e0" }, { item: user("B"), cursor: "e1" }],
  }))) })
  const seeding = w.controller.seed()
  w.emit({ kind: "hello", epoch: 4 })
  w.flush()
  answer()
  await seeding
  w.flush()
  expect(w.controller.getModel().hasSynced).toBe(true)
  expect(w.controller.getModel().entries).toHaveLength(2)
})

test("a resting read that answers for an older epoch than the stream's hello is not drawn", async () => {
  let answer: () => void = () => {}
  const w = world({ transcript: () => new Promise((resolve) => (answer = () => resolve({
    held: false, epoch: 4, revision: 8, status: "exited", exit: null, program: PROGRAM,
    items: [{ item: user("A"), cursor: "e0" }],
  }))) })
  const seeding = w.controller.seed()
  w.emit({ kind: "hello", epoch: 5 })
  w.flush()
  answer()
  await seeding
  w.flush()
  expect(w.controller.getModel().entries).toHaveLength(0)
})

describe("a resting chat whose first read fails reads again", () => {
  const resting = { held: false, epoch: 13, revision: 145, status: "exited", exit: null, program: PROGRAM,
    items: [{ item: user("A"), cursor: "e0" }, { item: user("B"), cursor: "e1" }] }

  test("a read refused while the machine redeploys is read again when the stream comes back", async () => {
    let reads = 0
    const w = world({ transcript: () => ++reads === 1
      ? Promise.reject(new TransientFailure("The machine \"dev-brian\" is unreachable."))
      : Promise.resolve(resting) })
    await w.controller.seed()
    w.flush()
    w.close()
    await w.pass(10)
    w.emit({ kind: "hello", epoch: 13 })
    await w.pass(10)
    w.flush()
    expect(reads).toBe(2)
    expect(w.controller.getModel().hasSynced).toBe(true)
    expect(w.controller.getModel().entries).toHaveLength(2)
  })

  test("after the lost banner, the reconnect's read draws the resting transcript", async () => {
    const w = world({ productionReconnect: true, transcript: () => Promise.resolve(resting) })
    await dropUntilLost(w)
    expect(await w.clock.next()).toBe(true)
    w.emit({ kind: "hello", epoch: 13 })
    await new Promise(resolve => setTimeout(resolve, 0))
    w.flush()
    expect(w.controller.getModel().connection).toBe("live")
    expect(w.controller.getModel().hasSynced).toBe(true)
  })

  test("a hello naming a new epoch while the first read is out reads the new epoch's transcript", async () => {
    let answers: (() => void)[] = []
    const w = world({ transcript: () => new Promise(resolve => answers.push(() => resolve(resting))) })
    w.emit({ kind: "hello", epoch: 12 })
    const seeding = w.controller.seed()
    w.emit({ kind: "hello", epoch: 13 })
    answers.shift()!()
    await new Promise(resolve => setTimeout(resolve, 0))
    answers.shift()!()
    await seeding
    w.flush()
    expect(w.controller.getModel().hasSynced).toBe(true)
  })
})

describe("a send stands in the transcript the moment it is pressed", () => {
  test("the person's words appear at once, as his own turn marked pending", () => {
    const w = world({ prompt: () => new Promise<void>(() => {}) })
    w.emit(snapshotAt(1, [user("earlier"), say("earlier reply")]))
    w.flush()
    void w.controller.prompt("new words", null).catch(() => {})
    expect(userRows(w).map(row => [row.text, row.local, row.delivery])).toEqual([["earlier", false, undefined], ["new words", true, "sending"]])
    w.controller.stop()
  })

  test("the daemon's echo becomes the same row in place: one row, the same key, in the order pressed", async () => {
    const w = world()
    w.emit(snapshotAt(1, [user("earlier"), say("earlier reply")]))
    w.flush()
    await w.until(w.controller.prompt("new words", null))
    const pending = userRows(w)[1]!
    w.progress(2, { kind: "item", item: user("new words") })
    w.flush()
    const rows = userRows(w)
    expect(rows.map(row => [row.key, row.text, row.local])).toEqual([[rows[0]!.key, "earlier", false], [pending.key, "new words", false]])
    w.controller.stop()
  })

  test("a second send stands at once while a slow first holds it, and the program hears first then second", async () => {
    const firstAnswer = Promise.withResolvers<void>()
    const w = world({ prompt: async input => { if (input.message === "first") await firstAnswer.promise } })
    w.emit(snapshotAt(1, []))
    w.flush()
    const first = w.controller.prompt("first", null)
    await loopTurn()
    const second = w.controller.prompt("second", null)
    await loopTurn()
    expect(userRows(w).map(row => [row.text, row.local, row.delivery])).toEqual([["first", true, "sending"], ["second", true, "sending"]])
    expect(w.promptInputs.map(input => input.message)).toEqual(["first"])
    firstAnswer.resolve()
    await w.until(first)
    await w.until(second)
    expect(w.promptInputs.map(input => input.message)).toEqual(["first", "second"])
    w.controller.stop()
  })

  test("a failed first send holds a second behind its Retry, and the program still hears first then second", async () => {
    let isRefusing = true
    const w = world({ prompt: async input => { if (isRefusing && input.message === "first") throw new Error("the daemon said no") } })
    w.emit(snapshotAt(1, []))
    w.flush()
    const first = w.controller.prompt("first", null)
    first.catch(() => {})
    await loopTurn()
    const second = w.controller.prompt("second", null)
    await expect(w.until(first)).rejects.toThrow("said no")
    await loopTurn()
    expect(userRows(w).map(row => [row.text, row.delivery])).toEqual([["first", "failed"], ["second", "sending"]])
    expect(w.promptInputs.map(input => input.message)).toEqual(["first"])
    isRefusing = false
    const failed = userRows(w)[0]!
    await w.until(w.controller.retryDelivery(failed.key))
    await w.until(second)
    expect(w.promptInputs.map(input => input.message)).toEqual(["first", "first", "second"])
    w.controller.stop()
  })

  test("discarding a failed first send lets the second go", async () => {
    const w = world({ prompt: async input => { if (input.message === "first") throw new Error("the daemon said no") } })
    w.emit(snapshotAt(1, []))
    w.flush()
    const first = w.controller.prompt("first", null)
    first.catch(() => {})
    await loopTurn()
    const second = w.controller.prompt("second", null)
    await expect(w.until(first)).rejects.toThrow("said no")
    await loopTurn()
    expect(w.promptInputs.map(input => input.message)).toEqual(["first"])
    w.controller.deleteFailedDelivery(userRows(w)[0]!.key)
    await w.until(second)
    expect(w.promptInputs.map(input => input.message)).toEqual(["first", "second"])
    w.controller.stop()
  })

  test("a failed send stands with Retry under its own id, and a retry after its late echo sends nothing twice", async () => {
    let isRefusing = true
    const w = world({ prompt: async () => { if (isRefusing) throw new Error("the daemon said no") } })
    w.emit(snapshotAt(1, []))
    w.flush()
    await expect(w.until(w.controller.prompt("keep my words", null))).rejects.toThrow("said no")
    const row = userRows(w)[0]!
    expect(row).toMatchObject({ delivery: "failed", local: true })
    isRefusing = false
    w.progress(2, { kind: "item", item: user("keep my words") })
    w.flush()
    await w.until(w.controller.retryDelivery(row.key))
    expect(w.promptInputs).toHaveLength(1)
    expect(userRows(w).map(row => [row.text, row.local])).toEqual([["keep my words", false]])
    w.controller.stop()
  })

  test("a Retry after a refusal sends under a fresh invocation id, so the daemon does not answer it with the refusal it stored", async () => {
    let isRefusing = true
    const w = world({ prompt: async () => { if (isRefusing) throw new Error("The session is archived.") } })
    w.emit(snapshotAt(1, []))
    w.flush()
    await expect(w.until(w.controller.prompt("keep my words", null))).rejects.toThrow("archived")
    isRefusing = false
    await w.until(w.controller.retryDelivery(userRows(w)[0]!.key))
    const [refused, retried] = w.promptInputs.map(input => input.invocationId)
    expect(retried).not.toBe(refused)
    w.controller.stop()
  })

  test("a Retry after the machine stayed away keeps the send's invocation id, so an attempt that landed unanswered applies once", async () => {
    let isAway = true
    const w = world({
      deliveryRetryDelayMs: UNREACHABLE_AFTER_MS,
      prompt: async () => { if (isAway) throw new TransientFailure('The machine "dev-brian" is unreachable.') },
    })
    w.emit(snapshotAt(1, []))
    w.flush()
    await expect(w.until(w.controller.prompt("keep my words", null))).rejects.toThrow("unreachable")
    expect(userRows(w)[0]).toMatchObject({ delivery: "failed" })
    isAway = false
    await w.until(w.controller.retryDelivery(userRows(w)[0]!.key))
    expect(new Set(w.promptInputs.map(input => input.invocationId)).size).toBe(1)
    w.controller.stop()
  })
})
