import { describe, expect, test } from "bun:test"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"

import type { TendChatPort, TendChatStreamLine } from "../../../protocol/src/client"
import { createChatController, type ChatController } from "./chat-session"

/** Flip to make the next prompt on the wire refuse. */
let refuseNext = false

const userRows = (w: { controller: ChatController }) =>
  w.controller.getModel().entries.filter((entry) => entry.kind === "user")

/** A hand-cranked port: the test IS the daemon, and the schedule seam makes
 *  every publish deliberate — no frames, no timers. */
const world = (options?: {
  transcript?: () => Promise<unknown>
  configure?: () => Promise<void>
  draft?: (draft: string) => Promise<void>
  draftDebounceMs?: number
  productionReconnect?: boolean
  deliveryRetryDelayMs?: number
  prompt?: (input: Parameters<TendChatPort["prompt"]>[1]) => Promise<void>
}) => {
  let emit: ((line: TendChatStreamLine) => void) | undefined
  let close: (() => void) | undefined
  let subscribes = 0
  const calls: string[] = []
  const prompts: { message: string; mode?: "steer" | "followUp" }[] = []
  const drafts: string[] = []
  const promptInputs: Parameters<TendChatPort["prompt"]>[1][] = []
  const scheduled: (() => void)[] = []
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
      calls.push(`prompt:${input.mode ?? "plain"}`)
      prompts.push({
        message: input.message,
        ...(input.mode === undefined ? {} : { mode: input.mode }),
      })
      promptInputs.push(input)
      await options?.prompt?.(input)
      if (refuseNext) throw new Error("the daemon said no")
    },
    fork: async (_id, entryId) => {
      calls.push(`fork:${entryId}`)
      return { cancelled: false, text: "forked prompt" }
    },
    abort: async () => {
      calls.push("abort")
    },
    respond: async (_id, requestId) => {
      calls.push(`respond:${requestId}`)
    },
    configure: async () => {
      calls.push("configure")
      await options?.configure?.()
    },
    agentInfo: async () => ({}),
  }
  const controller: ChatController = createChatController(port, "sess-1", {
    schedule: (run) => scheduled.push(run),
    ...(options?.productionReconnect === true ? {} : { reconnectDelayMs: 5 }),
    draftDebounceMs: options?.draftDebounceMs ?? 5,
    deliveryRetryDelayMs: options?.deliveryRetryDelayMs ?? 1,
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
    calls,
    prompts,
    drafts,
    promptInputs,
    emit: (line: TendChatStreamLine) => emit!(line),
    close: () => close!(),
    subscribes: () => subscribes,
    flush,
    renders: () => renders,
    pendingFrames: () => scheduled.length,
  }
}

const snapshotAt = (
  revision: number,
  messages: unknown[],
  epoch = 1,
): TendChatStreamLine => ({
  kind: "snapshot",
  state: {
    epoch,
    revision,
    status: "idle",
    messages,
    queue: { steering: [], followUp: [] },
    pendingRequests: [],
    statusLines: {},
    model: { id: "fake", name: "Fake" },
    thinkingLevel: "high",
    stats: null,
    exit: null,
  },
})

test.each([
  { reason: "manual", aborted: false, expected: "idle" },
  { reason: "manual", aborted: true, expected: "idle" },
  { reason: "manual", errorMessage: "summary failed", expected: "idle" },
  { reason: "overflow", aborted: false, willRetry: true, expected: "running" },
])("compaction progress alone controls the loader and releases held messages: %j", async ({ expected, ...outcome }) => {
  const w = world()
  w.emit(snapshotAt(1, []))
  w.emit({ kind: "progress", revision: 2, event: { type: "compaction_start", reason: outcome.reason } })
  expect(w.controller.getModel().status).toBe("compacting")
  // A surrounding turn starting must not hide the compaction indicator.
  w.emit({ kind: "progress", revision: 3, event: { type: "agent_start" } })
  expect(w.controller.getModel().status).toBe("compacting")
  await w.controller.prompt("after the summary")
  expect(w.prompts).toHaveLength(0)
  w.emit({ kind: "progress", revision: 4, event: { type: "compaction_end", ...outcome } })
  expect(w.controller.getModel().status).toBe(expected)
  await new Promise(resolve => setTimeout(resolve, 0))
  expect(w.prompts).toEqual([{ message: "after the summary", mode: "followUp" }])
  expect(w.calls).toContain("transcript")
  w.controller.stop()
})

const textDelta = (revision: number, delta: string): TendChatStreamLine => ({
  kind: "progress",
  revision,
  event: {
    type: "message_update",
    assistantMessageEvent: { type: "text_delta", contentIndex: 0, delta },
  },
})

describe("the chat controller", () => {
  test("a later durable entry ID does not remount the confirmed outgoing row", async () => {
    const w = world()
    w.emit(snapshotAt(1, []))
    w.flush()
    await w.controller.prompt("stable row")
    const key = userRows(w)[0]!.key
    w.emit(snapshotAt(2, [{ role: "user", content: "stable row" }]))
    w.flush()
    w.emit({ kind: "snapshot", state: { epoch: 1, revision: 3, status: "idle", messages: [{ role: "user", content: "stable row" }], messageEntryIds: ["durable-id"] } })
    w.flush()
    expect(userRows(w)).toMatchObject([{ key, entryId: "durable-id" }])
    w.controller.stop()
  })

  test("queue confirmation wins over a late error, and consumption removes its queued row", async () => {
    const delivery = Promise.withResolvers<void>()
    const w = world({ prompt: () => delivery.promise })
    w.emit({ kind: "snapshot", state: { epoch: 1, revision: 1, status: "running", messages: [] } })
    w.flush()
    const sending = w.controller.prompt("next tool please")
    w.emit({ kind: "snapshot", state: { epoch: 1, revision: 2, status: "running", messages: [], queue: { steering: ["next tool please"], followUp: [] } } })
    delivery.reject(new Error("response lost"))
    await expect(sending).resolves.toBeUndefined()
    w.emit({ kind: "progress", revision: 3, event: { type: "message_end", message: { role: "user", content: "next tool please" } } })
    w.flush()
    expect(w.controller.getModel().queued).toEqual([])
    expect(userRows(w).map(row => row.text)).toEqual(["next tool please"])
    w.controller.stop()
  })

  test("a restarted session's old history cannot confirm a send from the previous epoch", async () => {
    const delivery = Promise.withResolvers<void>()
    const w = world({ prompt: () => delivery.promise })
    w.emit(snapshotAt(1, [{ role: "user", content: "again" }]))
    w.flush()
    const sending = w.controller.prompt("again")
    const pendingKey = userRows(w)[1]!.key
    w.emit({ kind: "hello", epoch: 2 })
    w.emit(snapshotAt(1, [{ role: "user", content: "again" }], 2))
    w.flush()
    expect(userRows(w)).toHaveLength(2)
    expect(userRows(w)[1]).toMatchObject({ key: pendingKey, delivery: "sending" })
    delivery.resolve()
    await sending
    /* The daemon took the words while the child restarted: whether pi
       still has them is unknown, so only the person's Retry sends again. */
    expect(userRows(w)[1]).toMatchObject({ key: pendingKey, delivery: "failed", deliveryError: "The session restarted before delivery was confirmed." })
    w.controller.stop()
  })

  test("historical identical words and a snapshot-before-event cannot consume the next submission", async () => {
    const w = world()
    w.emit(snapshotAt(1, [{ role: "user", content: "again" }]))
    w.flush()
    await w.controller.prompt("again")
    const firstKey = userRows(w)[1]!.key
    w.emit({ kind: "snapshot", state: { epoch: 1, revision: 2, status: "running", messages: [{ role: "user", content: "again" }, { role: "user", content: "again" }] } })
    w.flush()
    await w.controller.prompt("again")
    const secondKey = w.controller.getModel().queued[0]!.key
    w.emit({ kind: "progress", revision: 3, event: { type: "message_end", message: { role: "user", content: "again" } } })
    w.flush()
    expect(w.controller.getModel().queued.map(row => row.key)).toEqual([secondKey])
    w.emit({ kind: "progress", revision: 4, event: { type: "message_end", message: { role: "user", content: "again" } } })
    w.flush()
    expect(w.controller.getModel().queued).toEqual([])
    expect(userRows(w).map(row => row.key).slice(1)).toEqual([firstKey, secondKey])
    w.controller.stop()
  })

  test.each(["idle", "reconnect"])("a %s recovery snapshot cannot swallow the next identical message", async (recovery) => {
    const w = world()
    w.emit(snapshotAt(1, []))
    w.flush()
    await w.controller.prompt("again")
    // The first message_end was lost; the daemon catches us up with a snapshot.
    if (recovery === "reconnect") w.emit({ kind: "hello", epoch: 1 })
    w.emit({ kind: "snapshot", state: { epoch: 1, revision: 4, status: recovery === "idle" ? "idle" : "running", messages: [{ role: "user", content: "again" }] } })
    w.flush()
    await w.controller.prompt("again")
    w.emit({ kind: "progress", revision: 5, event: { type: "message_end", message: { role: "user", content: "again" } } })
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
        throw new Error('The machine "dev-brian" is unreachable.')
      },
    })
    w.emit(snapshotAt(1, []))
    w.flush()
    const sending = w.controller.prompt("keep my words")
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(userRows(w)[0]).toMatchObject({ delivery: "sending", deliveryError: 'The machine "dev-brian" is unreachable.' })
    await sending
    expect(userRows(w)[0]).toMatchObject({ delivery: "accepted", text: "keep my words" })
    expect(userRows(w)[0]!.deliveryError).toBeUndefined()
    expect(w.promptInputs).toHaveLength(3)
    const ids = new Set(w.promptInputs.map(input => input.invocationId))
    expect(ids.size).toBe(1)
    expect([...ids][0]).toMatch(/^[0-9a-f-]{36}$/)
    w.controller.stop()
  })

  test("the transcript echoing the words ends the ladder at once, without another send", async () => {
    const w = world({
      deliveryRetryDelayMs: 60_000,
      prompt: async () => { throw new Error("lost response") },
    })
    w.emit(snapshotAt(1, []))
    w.flush()
    const sending = w.controller.prompt("keep my words")
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(userRows(w)[0]).toMatchObject({ delivery: "sending", deliveryError: "lost response" })
    w.emit({ kind: "progress", revision: 2, event: { type: "message_end", message: { role: "user", content: "keep my words" } } })
    w.flush()
    await sending
    expect(userRows(w)).toMatchObject([{ text: "keep my words", local: false }])
    expect(w.prompts).toHaveLength(1)
    w.controller.stop()
  })

  test("stop() ends a ladder's wait at once", async () => {
    const w = world({
      deliveryRetryDelayMs: 60_000,
      prompt: async () => { throw new Error("lost response") },
    })
    w.emit(snapshotAt(1, []))
    w.flush()
    const sending = w.controller.prompt("keep my words")
    await new Promise(resolve => setTimeout(resolve, 0))
    w.controller.stop()
    await sending
    expect(w.prompts).toHaveLength(1)
  })

  test("a spent ladder stands failed with its reason; Retry walks it again under the same id", async () => {
    let reachable = false
    const w = world({
      prompt: async () => { if (!reachable) throw new Error('The machine "dev-brian" is unreachable.') },
    })
    w.emit(snapshotAt(1, []))
    w.flush()
    await expect(w.controller.prompt("keep my words")).rejects.toThrow("unreachable")
    expect(w.prompts).toHaveLength(6)
    const row = userRows(w)[0]!
    expect(row).toMatchObject({ delivery: "failed", deliveryError: 'The machine "dev-brian" is unreachable.' })
    w.controller.draft("a new thought")
    /* Retry while still unreachable spends the ladder again. */
    await expect(w.controller.retryDelivery(row.key)).rejects.toThrow("unreachable")
    expect(w.prompts).toHaveLength(12)
    expect(userRows(w)[0]).toMatchObject({ key: row.key, delivery: "failed" })
    reachable = true
    await w.controller.retryDelivery(row.key)
    expect(w.prompts).toHaveLength(13)
    expect(userRows(w)[0]).toMatchObject({ key: row.key, delivery: "accepted" })
    expect(new Set(w.promptInputs.map(input => input.invocationId)).size).toBe(1)
    expect(w.controller.getModel().draft).toBe("a new thought")
    /* Retry answers nothing for a row that is not failed. */
    await w.controller.retryDelivery(row.key)
    expect(w.prompts).toHaveLength(13)
    w.controller.stop()
  })

  test("a restart mid-ladder is the machine coming back: the ladder keeps walking and the next attempt lands in the new epoch", async () => {
    let reachable = false
    const w = world({
      prompt: async () => { if (!reachable) throw new Error('The machine "dev-brian" is unreachable.') },
    })
    w.emit(snapshotAt(1, [{ role: "user", content: "keep my words" }]))
    w.flush()
    const sending = w.controller.prompt("keep my words")
    await new Promise(resolve => setTimeout(resolve, 0))
    w.emit({ kind: "hello", epoch: 2 })
    /* The old history says the same words; it cannot confirm this send. */
    w.emit(snapshotAt(1, [{ role: "user", content: "keep my words" }], 2))
    w.flush()
    expect(userRows(w)[1]).toMatchObject({ delivery: "sending", local: true })
    reachable = true
    await sending
    expect(userRows(w)[1]).toMatchObject({ delivery: "accepted", local: true })
    w.emit({ kind: "progress", revision: 2, event: { type: "message_end", message: { role: "user", content: "keep my words" } } })
    w.flush()
    expect(userRows(w).map(row => row.local)).toEqual([false, false])
    w.controller.stop()
  })

  test("a restart after the daemon took the words but before pi echoed them needs the person: Retry sends under the same id", async () => {
    const w = world()
    w.emit(snapshotAt(1, []))
    w.flush()
    await w.controller.prompt("keep my words")
    const row = userRows(w)[0]!
    expect(row.delivery).toBe("accepted")
    w.emit({ kind: "hello", epoch: 2 })
    w.emit(snapshotAt(1, [], 2))
    w.flush()
    expect(userRows(w)[0]).toMatchObject({ key: row.key, delivery: "failed", deliveryError: "The session restarted before delivery was confirmed." })
    await w.controller.retryDelivery(row.key)
    expect(userRows(w)[0]).toMatchObject({ key: row.key, delivery: "accepted" })
    expect(new Set(w.promptInputs.map(input => input.invocationId)).size).toBe(1)
    w.controller.stop()
  })

  test("submission consumes an edit once, but two intentional identical messages remain distinct", async () => {
    const w = world()
    w.emit(snapshotAt(1, []))
    w.flush()
    w.controller.draft("yes")
    const input = { draftVersion: w.controller.getModel().draftVersion, message: "yes" }
    const first = w.controller.submit(input)
    expect(w.controller.getModel().draft).toBe("")
    expect(w.controller.submit(input)).toBeNull()
    await first
    w.controller.draft("yes")
    await w.controller.submit({ ...input, draftVersion: w.controller.getModel().draftVersion })
    expect(w.prompts).toHaveLength(2)
    const keys = userRows(w).map(row => row.key)
    w.emit(snapshotAt(2, [{ role: "user", content: "yes" }, { role: "user", content: "yes" }]))
    w.flush()
    expect(userRows(w).map(row => row.key)).toEqual(keys)
    w.controller.stop()
  })

  test("the daemon's attachment manifest confirms the original outgoing row", async () => {
    const w = world()
    w.emit(snapshotAt(1, []))
    w.flush()
    await w.controller.prompt("read this", [{ type: "file", id: "f1", machine: "local", name: "notes.txt", mimeType: "text/plain", sizeBytes: 10 }])
    const key = userRows(w)[0]!.key
    w.emit(snapshotAt(2, [{ role: "user", content: "read this\n\n[tend attachments]\n[Attached file notes.txt]" }]))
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
    const sending = w.controller.prompt("keep this visible")
    expect(userRows(w).map(row => row.text)).toEqual(["keep this visible"])
    w.emit(snapshotAt(2, []))
    w.flush()
    expect(userRows(w).map(row => row.text)).toEqual(["keep this visible"])
    delivery.resolve()
    await sending
    w.emit(snapshotAt(3, []))
    w.flush()
    expect(userRows(w).map(row => row.text)).toEqual(["keep this visible"])
    const key = userRows(w)[0]!.key
    w.emit(snapshotAt(4, [{ role: "user", content: "keep this visible" }]))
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
    const sending = w.controller.prompt("already received")
    w.emit(snapshotAt(2, [{ role: "user", content: "already received" }]))
    w.flush()
    delivery.reject(new Error("response timed out"))
    await expect(sending).resolves.toBeUndefined()
    expect(userRows(w).map(row => row.text)).toEqual(["already received"])
    expect(w.controller.getModel().notices).toEqual([])
    w.controller.stop()
  })

  test("clearing a draft fences a delayed echo of the submitted words", async () => {
    const saving = Promise.withResolvers<void>()
    const w = world({ draft: () => saving.promise, draftDebounceMs: 1 })
    w.emit(snapshotAt(1, []))
    w.flush()
    w.controller.draft("old words")
    await new Promise(resolve => setTimeout(resolve, 5))
    w.controller.draft("")
    w.emit({ kind: "snapshot", state: { epoch: 1, revision: 2, status: "idle", draft: "old words", messages: [] } })
    w.flush()
    expect(w.controller.getModel().draft).toBe("")
    w.controller.draft("next thought")
    saving.resolve()
    await new Promise(resolve => setTimeout(resolve, 5))
    w.emit({ kind: "snapshot", state: { epoch: 1, revision: 3, status: "idle", draft: "", messages: [] } })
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
      w.emit({ kind: "snapshot", state: { epoch: 1, revision, status: "idle", draft, messages: [] } })
      w.flush()
    }
    echo(1, "")
    w.controller.draft("part")
    await Bun.sleep(5)
    echo(2, "part")
    offline = true
    w.close()
    w.controller.draft("part written while offline")
    await Bun.sleep(10)
    expect(w.drafts).toEqual(["part"])
    offline = false
    w.emit({ kind: "hello", epoch: 1 })
    echo(3, "part")
    expect(w.controller.getModel().draft).toBe("part written while offline")
    await Bun.sleep(5)
    expect(w.drafts.filter(text => text === "part written while offline")).toHaveLength(1)
    expect(persisted).toBe("part written while offline")
    echo(4, "part written while offline")
    // Once synchronized, another device can continue this draft normally.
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
    await Bun.sleep(5)
    w.emit({ kind: "snapshot", state: { epoch: 1, revision: 2, draft: "local words" } })
    w.close()
    saving.resolve()
    await Bun.sleep(10)
    w.emit({ kind: "hello", epoch: 2 })
    w.emit({ kind: "snapshot", state: { epoch: 2, revision: 1, draft: "older persisted words" } })
    w.flush()
    expect(w.controller.getModel().draft).toBe("local words")
    await Bun.sleep(5)
    expect(w.drafts).toEqual(["local words", "local words"])
    w.controller.stop()
  })

  test.each(["", "newer local words"])("reconnect saves the latest edit %j after an old write settles", async (latest) => {
    const saving = Promise.withResolvers<void>()
    let writes = 0
    const w = world({ draftDebounceMs: 1, draft: () => ++writes === 1 ? saving.promise : Promise.resolve() })
    w.emit(snapshotAt(1, []))
    w.controller.draft("partial message")
    await Bun.sleep(5)
    w.close()
    w.controller.draft(latest)
    await Bun.sleep(10)
    w.emit({ kind: "hello", epoch: 1 })
    w.emit({ kind: "snapshot", state: { epoch: 1, revision: 2, draft: "partial message" } })
    w.flush()
    expect(w.controller.getModel().draft).toBe(latest)
    expect(w.drafts).toEqual(["partial message"])
    saving.resolve()
    await Bun.sleep(5)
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
    await new Promise((resolve) => setTimeout(resolve, 5))
    expect(w.drafts).toEqual(["one"])

    w.controller.draft("two")
    await new Promise((resolve) => setTimeout(resolve, 5))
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
    await new Promise((resolve) => setTimeout(resolve, 5))
    expect(w.drafts).toEqual(["saved words"])

    w.controller.draft("")
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(w.drafts).toEqual(["saved words", ""])
  })

  test("reload sends the exact extension command without adding a transcript row", async () => {
    const w = world()
    w.emit({ kind: "hello", epoch: 1 })
    w.emit(snapshotAt(1, [{ role: "user", content: "before" }]))
    w.flush()

    const before = userRows(w)
    await w.controller.reload()
    w.flush()

    expect(w.prompts).toEqual([{ message: "/reload" }])
    expect(userRows(w)).toEqual(before)
  })

  test("reload refuses while the agent is running without touching the wire", async () => {
    const w = world()
    w.emit({ kind: "hello", epoch: 1 })
    w.emit({
      kind: "snapshot",
      state: { epoch: 1, revision: 1, status: "running", messages: [] },
    })
    w.flush()

    await expect(w.controller.reload()).rejects.toThrow(
      "Reload after the current run settles.",
    )
    expect(w.prompts).toEqual([])
  })

  test("a snapshot carries durable fork points and the fork verb restores its prompt", async () => {
    const w = world()
    w.emit({ kind: "hello", epoch: 1 })
    w.emit({
      kind: "snapshot",
      state: {
        epoch: 1,
        revision: 1,
        status: "idle",
        messages: [{ role: "user", content: "try this" }],
        messageEntryIds: ["entry-1"],
        forkMessages: [{ entryId: "entry-1", text: "try this" }],
      },
    })
    w.flush()

    expect(w.controller.getModel().entries[0]).toMatchObject({
      kind: "user",
      entryId: "entry-1",
    })
    expect(w.controller.getModel().forkMessages).toEqual([
      { entryId: "entry-1", text: "try this" },
    ])
    expect(await w.controller.fork("entry-1")).toEqual({
      cancelled: false,
      text: "forked prompt",
    })
    expect(w.calls).toContain("fork:entry-1")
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
    /* Ten thousand deltas, ONE pending frame — the storm never outruns the
       scheduler. */
    expect(w.pendingFrames()).toBe(1)
    w.flush()
    expect(w.renders()).toBe(before + 1)
    const live = w.controller.getModel().live
    expect(live?.textParts[0]?.length).toBe(10_000)
  })

  test("completed entries keep identity across snapshots that did not touch them", () => {
    const w = world()
    const userA = { role: "user", content: "first" }
    const assistantA = {
      role: "assistant",
      content: [{ type: "text", text: "answer one" }],
      stopReason: "stop",
    }
    w.emit({ kind: "hello", epoch: 1 })
    w.emit(snapshotAt(1, [userA, assistantA]))
    w.flush()
    const firstEntries = w.controller.getModel().entries
    expect(firstEntries.length).toBe(2)

    /* The next settle re-reads the WHOLE list (fresh JSON, new references)
       and appends a turn; the untouched rows keep their object identity. */
    w.emit(
      snapshotAt(2, [
        JSON.parse(JSON.stringify(userA)),
        JSON.parse(JSON.stringify(assistantA)),
        { role: "user", content: "second" },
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
    w.emit(snapshotAt(5, [{ role: "user", content: "seen" }]))
    w.flush()

    answer = {
      held: true,
      epoch: 1,
      revision: 40,
      status: "idle",
      items: [
        { role: "user", content: "seen" },
        { role: "user", content: "missed" },
      ],
      pendingRequests: [],
      statusLines: {},
      thinkingLevel: "high",
      stats: null,
      exit: null,
    }
    /* Revision 6 was never seen: 5 → 12 is a hole. */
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

  test("a new epoch resets the previous child's caches whole", () => {
    const w = world()
    w.emit({ kind: "hello", epoch: 1 })
    w.emit(snapshotAt(3, [{ role: "user", content: "old life" }]))
    w.flush()
    expect(w.controller.getModel().entries.length).toBe(1)

    w.emit({ kind: "hello", epoch: 2 })
    w.flush()
    expect(w.controller.getModel().entries.length).toBe(0)
    expect(w.controller.getModel().epoch).toBe(2)

    w.emit(snapshotAt(4, [{ role: "user", content: "new life" }], 2))
    w.flush()
    const entries = w.controller.getModel().entries
    expect(entries.length).toBe(1)
    expect(entries[0]?.kind === "user" && entries[0].text).toBe("new life")
  })

  test("snapshot model identity keeps only literal wire facts across reconnect and epoch changes", () => {
    const w = world()
    w.emit({ kind: "hello", epoch: 1 })
    w.emit({
      kind: "snapshot",
      state: {
        epoch: 1,
        revision: 1,
        status: "idle",
        messages: [],
        model: { provider: "openai", id: "gpt-5.6-sol", name: "Sol" },
      },
    })
    expect(w.controller.getModel()).toMatchObject({
      modelName: "Sol",
      modelIdentity: { provider: "openai", id: "gpt-5.6-sol", name: "Sol" },
    })

    w.emit({ kind: "hello", epoch: 1 })
    w.emit({ kind: "snapshot", state: { epoch: 1, revision: 2, status: "idle", messages: [], model: { name: "Display only" } } })
    expect(w.controller.getModel()).toMatchObject({
      modelName: "Display only",
      modelIdentity: { provider: null, id: null, name: "Display only" },
    })

    w.emit({ kind: "hello", epoch: 2 })
    expect(w.controller.getModel().modelIdentity).toBeNull()
    w.emit({ kind: "snapshot", state: { epoch: 2, revision: 1, status: "idle", messages: [], model: "literal-model-id" } })
    expect(w.controller.getModel()).toMatchObject({
      modelName: null,
      modelIdentity: { provider: null, id: "literal-model-id", name: null },
    })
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

  test("snapshot widgets replace wholesale, omission clears them, and stale snapshots cannot restore them", () => {
    const w = world()
    w.emit({ kind: "hello", epoch: 1 })
    w.emit({ kind: "snapshot", state: {
      epoch: 1,
      revision: 3,
      status: "idle",
      messages: [],
      widgets: [
        { key: "branch", placement: "aboveEditor", lines: ["first"] },
        { key: "usage", placement: "belowEditor", lines: ["42%"] },
      ],
    } })
    expect(w.controller.getModel().widgets).toEqual([
      { key: "branch", placement: "aboveEditor", lines: ["first"] },
      { key: "usage", placement: "belowEditor", lines: ["42%"] },
    ])

    w.emit({ kind: "snapshot", state: {
      epoch: 1,
      revision: 4,
      status: "idle",
      messages: [],
      widgets: [{ key: "branch", placement: "belowEditor", lines: ["replacement"] }],
    } })
    expect(w.controller.getModel().widgets).toEqual([
      { key: "branch", placement: "belowEditor", lines: ["replacement"] },
    ])

    w.emit({ kind: "snapshot", state: {
      epoch: 1,
      revision: 3,
      status: "idle",
      messages: [],
      widgets: [{ key: "stale", placement: "aboveEditor", lines: ["old"] }],
    } })
    expect(w.controller.getModel().widgets).toEqual([
      { key: "branch", placement: "belowEditor", lines: ["replacement"] },
    ])

    w.emit({ kind: "snapshot", state: { epoch: 1, revision: 5, status: "idle", messages: [] } })
    expect(w.controller.getModel().widgets).toEqual([])
  })

  test("widget deferral exposes its detail without deferring editor controls", () => {
    const w = world()
    w.emit({ kind: "hello", epoch: 1 })
    w.emit({ kind: "snapshot", state: {
      epoch: 1,
      revision: 1,
      status: "idle",
      messages: [],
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
    } })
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
    w.emit({ kind: "snapshot", state: { epoch: 1, revision: 1, status: "idle", messages: [], widgets: [{ key: "old", placement: "aboveEditor", lines: ["old"] }] } })
    w.emit({ kind: "hello", epoch: 1 })
    expect(w.controller.getModel().widgets).toHaveLength(1)
    w.emit({ kind: "hello", epoch: 2 })
    expect(w.controller.getModel().widgets).toEqual([])
  })

  test("setWidget progress reveals no payload and only an accepted snapshot changes widgets", () => {
    const w = world()
    w.emit({ kind: "hello", epoch: 1 })
    w.emit({ kind: "snapshot", state: {
      epoch: 1,
      revision: 1,
      status: "running",
      messages: [],
      widgets: [{ key: "branch", placement: "aboveEditor", lines: ["main"] }],
    } })
    const before = w.controller.getModel().widgets

    /* Refused and accepted writes have the same bounded progress paint. It
       carries no widget value, so neither can mutate authoritative state. */
    w.emit({ kind: "progress", revision: 2, event: { type: "extension_ui_request", method: "setWidget" } })
    expect(w.controller.getModel().widgets).toBe(before)
    expect(w.controller.getModel().interrupted).toBe(false)

    w.emit({ kind: "progress", revision: 3, event: { type: "extension_ui_request", method: "setWidget" } })
    expect(w.controller.getModel().widgets).toBe(before)
    expect(w.controller.getModel().interrupted).toBe(false)

    w.emit({ kind: "snapshot", state: {
      epoch: 1,
      revision: 3,
      status: "running",
      messages: [],
      widgets: [{ key: "branch", placement: "belowEditor", lines: ["accepted"] }],
    } })
    expect(w.controller.getModel().widgets).toEqual([
      { key: "branch", placement: "belowEditor", lines: ["accepted"] },
    ])
    expect(w.controller.getModel().interrupted).toBe(false)
  })

  test("tool snapshots preserve raw call and result facts with independent completeness", () => {
    const w = world()
    w.emit({ kind: "hello", epoch: 1 })
    w.emit(snapshotAt(1, [
      {
        role: "assistant",
        deferred: true,
        content: [{ type: "toolCall", id: "call-1", name: "opaque_tool", arguments: { nested: { value: 1 }, clipped: "head…" } }],
      },
      {
        role: "toolResult",
        toolCallId: "call-1",
        toolName: "opaque_tool",
        content: [{ type: "text", text: "readable" }, { type: "data", value: [1, 2, 3] }],
        details: ["opaque", { receipt: 7 }],
        isError: true,
      },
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
      resultContent: [{ type: "text", text: "readable" }, { type: "data", value: [1, 2, 3] }],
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
    w.emit({ kind: "snapshot", state: {
      epoch: 1,
      revision: 1,
      status: "idle",
      messages: [
        { role: "assistant", deferred: true, content: [{ type: "toolCall", id: "c", name: "tool", arguments: { value: "head…" } }] },
        { role: "toolResult", deferred: true, toolCallId: "c", content: [{ type: "text", text: "result head" }] },
      ],
      page: {
        timeline: { sessionId: "sess-1", incarnation: "one", epoch: 1, generation: 1 },
        mode: "recent",
        entries: [
          { key: "call-entry", entryId: "assistant-id", order: 0, version: "1", content: { id: "whole-call", byteLength: 200_000 } },
          { key: "result-entry", entryId: "result-id", order: 1, version: "1", content: { id: "whole-result", byteLength: 300_000 } },
        ],
        before: null, after: null, start: 0, end: 2, total: 2, continuedTurn: false,
      },
    } })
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
    w.emit(snapshotAt(1, [{
      role: "toolResult",
      toolCallId: "off-page-call",
      toolName: "literal_name",
      content: { structured: true },
      details: "literal detail",
      isError: false,
    }]))
    w.flush()
    expect(w.controller.getModel().entries).toEqual([expect.objectContaining({
      kind: "tool-result",
      entryId: null,
      tool: expect.objectContaining({
        toolCallId: "off-page-call",
        toolName: "literal_name",
        hasCall: false,
        resultContent: { structured: true },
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
    w.emit({ kind: "snapshot", state: { epoch: 1, revision: 1, status: "running", messages: [] } })
    w.emit({ kind: "progress", revision: 2, event: { type: "message_update", assistantMessageEvent: { type: "toolcall_end", contentIndex: 0, toolCall: { id: "live", name: "literal", arguments: { raw: [1, 2] } } } } })
    w.emit({ kind: "progress", revision: 3, event: { type: "tool_execution_start", toolCallId: "live", toolName: "literal", args: { raw: [1, 2] } } })
    w.emit({ kind: "progress", revision: 4, event: { type: "tool_execution_update", toolCallId: "live", partialResult: { content: [{ type: "text", text: "first" }] } } })
    w.emit({ kind: "progress", revision: 5, event: { type: "tool_execution_update", toolCallId: "live", partialResult: { content: [{ type: "text", text: "replacement" }] } } })
    w.emit({ kind: "progress", revision: 6, event: { type: "tool_execution_end", toolCallId: "live", result: { content: { answer: 42 }, details: 0 }, isError: false } })
    w.flush()
    expect(w.controller.getModel().live?.tools[0]).toMatchObject({
      hasCall: true,
      args: { raw: [1, 2] },
      callCompleteness: "complete",
      partial: "replacement",
      resultContent: { answer: 42 },
      resultDetails: 0,
      resultIsError: false,
      resultCompleteness: "complete",
      done: true,
    })
  })

  test("a streamed result folds once under its actual call and the snapshot keeps one owner", () => {
    const w = world()
    w.emit({ kind: "hello", epoch: 1 })
    w.emit({ kind: "snapshot", state: { epoch: 1, revision: 1, status: "running", messages: [] } })
    const assistant = { role: "assistant", content: [{ type: "toolCall", id: "joined", name: "literal", arguments: { attempt: true } }] }
    const result = { role: "toolResult", toolCallId: "joined", toolName: "literal", content: [{ type: "text", text: "done" }], details: { receipt: 1 } }
    w.emit({ kind: "progress", revision: 2, event: { type: "message_end", message: assistant } })
    w.emit({ kind: "progress", revision: 3, event: { type: "message_end", message: result } })
    w.flush()
    expect(w.controller.getModel().entries).toHaveLength(1)
    const folded = w.controller.getModel().entries[0]
    if (folded?.kind !== "assistant") throw new Error("expected assistant")
    expect(folded.tools).toHaveLength(1)
    expect(folded.tools[0]?.resultContent).toEqual(result.content)

    w.emit({ kind: "snapshot", state: { epoch: 1, revision: 4, status: "idle", messages: [assistant, result] } })
    w.flush()
    expect(w.controller.getModel().entries).toHaveLength(1)
    const settled = w.controller.getModel().entries[0]
    if (settled?.kind !== "assistant") throw new Error("expected assistant")
    expect(settled.tools).toHaveLength(1)
    expect(settled.tools[0]?.resultDetails).toEqual({ receipt: 1 })
    expect(settled.tools[0]?.resultIsError).toBeNull()
  })

  test("a mid-run snapshot cannot manufacture an absent result while adopting a live call", () => {
    const w = world()
    w.emit({ kind: "hello", epoch: 1 })
    w.emit({ kind: "snapshot", state: { epoch: 1, revision: 1, status: "running", messages: [] } })
    w.emit({ kind: "progress", revision: 2, event: { type: "message_update", assistantMessageEvent: { type: "toolcall_end", contentIndex: 0, toolCall: { id: "pending", name: "literal", arguments: { value: 1 } } } } })
    w.emit({ kind: "progress", revision: 3, event: { type: "tool_execution_start", toolCallId: "pending", toolName: "literal", args: { value: 1 } } })
    w.emit({ kind: "snapshot", state: {
      epoch: 1,
      revision: 4,
      status: "running",
      messages: [{ role: "assistant", content: [{ type: "toolCall", id: "pending", name: "literal", arguments: { value: 1 } }] }],
    } })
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

  test("a lost stream knocks again; the fresh greeting re-syncs", async () => {
    const w = world()
    w.emit({ kind: "hello", epoch: 1 })
    w.emit(snapshotAt(1, [{ role: "user", content: "before" }]))
    w.flush()
    expect(w.subscribes()).toBe(1)

    w.close()
    w.flush()
    expect(w.controller.getModel().connection).toBe("live")
    await new Promise((resolve) => setTimeout(resolve, 25))
    expect(w.subscribes()).toBe(2)
    /* The new daemon greets; the panel is live again without a remount. */
    w.emit({ kind: "hello", epoch: 1 })
    w.emit(snapshotAt(2, [{ role: "user", content: "before" }]))
    w.flush()
    expect(w.controller.getModel().connection).toBe("live")
  })

  test("transient losses retry silently with exponential backoff before the banner appears", () => {
    const realSetTimeout = globalThis.setTimeout
    const realClearTimeout = globalThis.clearTimeout
    const waits: number[] = []
    const pending: Array<{ run: () => void; cancelled: boolean }> = []
    globalThis.setTimeout = ((run: () => void, delay?: number) => {
      waits.push(delay ?? 0)
      const task = { run, cancelled: false }
      pending.push(task)
      return task as unknown as ReturnType<typeof setTimeout>
    }) as typeof setTimeout
    globalThis.clearTimeout = ((handle: ReturnType<typeof setTimeout>) => {
      ;(handle as unknown as { cancelled: boolean }).cancelled = true
    }) as typeof clearTimeout

    let w: ReturnType<typeof world> | undefined
    try {
      w = world({ productionReconnect: true })
      w.emit({ kind: "hello", epoch: 1 })
      w.emit(snapshotAt(1, [{ role: "user", content: "still here" }]))
      w.flush()

      for (let failure = 1; failure <= 7; failure += 1) {
        w.close()
        w.flush()
        expect(w.controller.getModel().connection).toBe(
          failure < 7 ? "live" : "lost",
        )
        if (failure < 7) {
          const retry = pending.shift()
          expect(retry?.cancelled).toBe(false)
          retry?.run()
        }
      }

      expect(waits.slice(0, 7)).toEqual([
        250, 500, 1_000, 2_000, 4_000, 8_000, 15_000,
      ])
      expect(w.controller.getModel().entries).toHaveLength(1)
    } finally {
      w?.controller.stop()
      globalThis.setTimeout = realSetTimeout
      globalThis.clearTimeout = realClearTimeout
    }
  })

  test("a mid-run snapshot retires one optimistic copy per NEWLY confirmed one", async () => {
    const w = world()
    w.emit({ kind: "hello", epoch: 1 })
    /* History already contains this exact sentence. */
    w.emit(snapshotAt(1, [{ role: "user", content: "do it" }]))
    w.flush()

    await w.controller.prompt("do it")
    w.flush()
    expect(
      w.controller.getModel().entries.filter((entry) => entry.kind === "user")
        .length,
    ).toBe(2)

    /* A dialog snapshot arrives mid-run WITHOUT the new message folded yet:
       the optimistic copy must survive — history is not confirmation. */
    w.emit({
      kind: "snapshot",
      state: {
        epoch: 1,
        revision: 2,
        status: "running",
        messages: [{ role: "user", content: "do it" }],
      },
    })
    w.flush()
    expect(
      w.controller.getModel().entries.filter((entry) => entry.kind === "user")
        .length,
    ).toBe(2)

    /* And once the daemon folds it, exactly one optimistic copy retires. */
    w.emit({
      kind: "snapshot",
      state: {
        epoch: 1,
        revision: 3,
        status: "running",
        messages: [
          { role: "user", content: "do it" },
          { role: "user", content: "do it" },
        ],
      },
    })
    w.flush()
    expect(
      w.controller.getModel().entries.filter((entry) => entry.kind === "user")
        .length,
    ).toBe(2)
  })

  test("the submitted prompt survives preflight and compaction snapshots until Pi confirms it", async () => {
    let release!: () => void
    const w = world({ prompt: () => new Promise<void>(resolve => { release = resolve }) })
    w.emit({ kind: "hello", epoch: 1 })
    w.emit(snapshotAt(1, []))
    const sent = w.controller.prompt("read today's meeting")
    for (const [index, status] of ["idle", "compacting", "idle", "running"].entries()) {
      w.emit({ kind: "snapshot", state: { epoch: 1, revision: index + 2, status, messages: [] } })
      if (status === "compacting") { release(); await sent }
      w.flush()
      expect(userRows(w).map(row => row.text)).toEqual(["read today's meeting"])
    }
    w.emit({ kind: "snapshot", state: { epoch: 1, revision: 6, status: "running", messages: [{ role: "user", content: "read today's meeting" }] } })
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
    await w.controller.prompt("keep my request")
    w.emit({ kind: "progress", revision: 2, event: { type: "compaction_start", reason: "manual" } })
    w.emit({ kind: "progress", revision: 3, event: { type: "compaction_end", reason: "manual", errorMessage: "summary failed" } })
    w.emit({ kind: "progress", revision: 4, event: { type: "extension_ui_request", method: "set_editor_text", text: "keep my request" } })
    w.emit({ kind: "snapshot", state: { epoch: 1, revision: 5, status: "idle", messages: [], draft: "keep my request" } })
    w.flush()
    expect(userRows(w)).toHaveLength(0)
    expect(w.controller.getModel().draft).toBe("keep my request")
    w.controller.stop()
  })

  test("messages written during compaction wait locally, then send in order", async () => {
    const w = world()
    w.emit({ kind: "hello", epoch: 1 })
    w.emit({
      kind: "snapshot",
      state: { epoch: 1, revision: 1, status: "compacting", messages: [] },
    })
    w.flush()

    expect(w.controller.getModel().status).toBe("compacting")
    const picture = { type: "file" as const, machine: "local", id: "held.png", name: "held.png", mimeType: "image/png", sizeBytes: 2 }
    const first = w.controller.prompt("first after compaction")
    const second = w.controller.prompt("second after compaction", [picture])
    w.flush()

    expect(w.calls.some((call) => call.startsWith("prompt:"))).toBe(false)
    expect(w.controller.getModel().queued.map((queued) => queued.text)).toEqual([
      "first after compaction",
      "second after compaction",
    ])

    w.emit({
      kind: "snapshot",
      state: { epoch: 1, revision: 2, status: "compacting", messages: [] },
    })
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
    expect(w.promptInputs.map((input) => input.mode)).toEqual([
      "followUp",
      "followUp",
    ])
    expect(w.promptInputs[1]).toMatchObject({ attachments: [picture] })
  })

  test("a completed compaction prints the context summary in the transcript", () => {
    const w = world()
    w.emit({ kind: "hello", epoch: 1 })
    w.emit(
      snapshotAt(1, [
        {
          role: "compactionSummary",
          summary: "The user wants the board controls to stay quiet and direct.",
          tokensBefore: 42_100,
        },
      ]),
    )
    w.flush()

    /* The summary rides the model as its own entry (the transcript prints
       it as 'compacted context'). */
    const printed = JSON.stringify(w.controller.getModel().entries)
    expect(printed).toContain("compaction")
    expect(printed).toContain(
      "The user wants the board controls to stay quiet and direct.",
    )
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

    const compact = w.controller.configure({ compact: true })
    expect(w.controller.getModel().status).toBe("compacting")
    refuse(new Error("the daemon could not start compaction"))
    await compact
    expect(w.controller.getModel().status).toBe("idle")
    expect(w.controller.getModel().notices.at(-1)?.message).toContain(
      "could not start compaction",
    )
  })

  test("an answered dialog leaves neither its card nor a persistent receipt", async () => {
    const w = world()
    w.emit({ kind: "hello", epoch: 1 })
    w.emit({
      kind: "snapshot",
      state: {
        epoch: 1,
        revision: 1,
        status: "running",
        messages: [],
        pendingRequests: [
          { id: "req-1", method: "confirm", title: "Push the branch?" },
        ],
      },
    })
    w.flush()

    await w.controller.respond("req-1", { confirmed: true })
    w.flush()
    expect(w.controller.getModel().pendingRequests).toEqual([])
    expect(JSON.stringify(w.controller.getModel().pendingRequests)).not.toContain("Push the branch?")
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
    w.emit({
      kind: "snapshot",
      state: { epoch: 1, revision: 1, status: "running", messages: [] },
    })
    w.flush()

    await w.controller.prompt("also check the tests")
    w.flush()
    const userRows = () =>
      w.controller.getModel().entries.filter((entry) => entry.kind === "user")
    /* Not a turn: the agent has not read it. A queued steer. */
    expect(userRows().length).toBe(0)
    expect(w.controller.getModel().queued).toEqual([
      { key: expect.any(String), text: "also check the tests", mode: "steer" },
    ])
    const key = w.controller.getModel().queued[0]!.key

    /* The daemon's queue catches up: one row, same identity — no double. */
    w.emit({
      kind: "snapshot",
      state: {
        epoch: 1,
        revision: 2,
        status: "running",
        messages: [],
        queue: { steering: ["also check the tests"], followUp: [] },
      },
    })
    w.flush()
    expect(w.controller.getModel().queued.map((q) => q.key)).toEqual([key])

    /* pi pulls it from the queue BEFORE it starts the user message: the
       row holds through that gap. */
    w.emit({
      kind: "snapshot",
      state: {
        epoch: 1,
        revision: 3,
        status: "running",
        messages: [],
        queue: { steering: [], followUp: [] },
      },
    })
    w.flush()
    expect(w.controller.getModel().queued.length).toBe(1)
    expect(userRows().length).toBe(0)

    /* Read: it leaves the queue and prints as a turn. */
    w.emit({
      kind: "progress",
      revision: 4,
      event: {
        type: "message_end",
        message: { role: "user", content: "also check the tests" },
      },
    })
    w.flush()
    expect(w.controller.getModel().queued).toEqual([])
    expect(userRows().map((row) => (row.kind === "user" ? row.text : ""))).toEqual([
      "also check the tests",
    ])
  })

  test("a follow-up queues behind the steers; an unconfirmed error retains its words", async () => {
    const w = world()
    w.emit({ kind: "hello", epoch: 1 })
    w.emit({
      kind: "snapshot",
      state: {
        epoch: 1,
        revision: 1,
        status: "running",
        messages: [],
        queue: { steering: ["first, the lint"], followUp: [] },
      },
    })
    w.flush()

    await w.controller.followUp("then bump the version")
    w.flush()
    expect(w.calls).toContain("prompt:followUp")
    expect(w.controller.getModel().queued.map((q) => [q.mode, q.text])).toEqual([
      ["steer", "first, the lint"],
      ["followUp", "then bump the version"],
    ])

    /* Another client's queue row is a row here too, without a local copy. */
    expect(userRows(w).length).toBe(0)

    const refusing = world()
    refusing.emit({ kind: "hello", epoch: 1 })
    refusing.emit({
      kind: "snapshot",
      state: { epoch: 1, revision: 1, status: "running", messages: [] },
    })
    refusing.flush()
    /* A plain error cannot prove non-delivery: the row stays, its ladder
       spent, with its Retry. */
    refuseNext = true
    await expect(refusing.controller.followUp("never lands")).rejects.toThrow()
    refuseNext = false
    refusing.flush()
    expect(refusing.controller.getModel().queued).toMatchObject([{ text: "never lands", delivery: "failed" }])
  })

  test("prompting mid-run steers, and a picture rides the steer (CH-08)", async () => {
    const w = world()
    w.emit({ kind: "hello", epoch: 1 })
    w.emit({
      kind: "snapshot",
      state: { epoch: 1, revision: 1, status: "running", messages: [] },
    })
    w.flush()

    await w.controller.prompt("steer this")
    expect(w.calls).toContain("prompt:steer")

    /* pi queues images with a steer or follow-up; nothing here refuses them. */
    const picture = {
      type: "file" as const,
      machine: "local",
      id: "picture.png",
      name: "picture.png",
      mimeType: "image/png",
      sizeBytes: 2,
    }
    await w.controller.prompt("with a picture", [picture])
    expect(w.promptInputs).toMatchObject([
      { message: "steer this", mode: "steer" },
      { message: "with a picture", mode: "steer", attachments: [picture] },
    ])
    w.flush()
    expect(w.controller.getModel().notices).toEqual([])
  })

  test("an ordinary prompt carries a staged host attachment reference", async () => {
    const w = world()
    w.emit({ kind: "hello", epoch: 1 })
    w.emit({
      kind: "snapshot",
      state: { epoch: 1, revision: 1, status: "idle", messages: [] },
    })
    w.flush()
    const attachment = {
      type: "file" as const,
      machine: "local",
      id: "hosted-notes.txt",
      name: "notes.txt",
      mimeType: "text/plain",
      sizeBytes: 5,
    }

    await w.controller.prompt("read this", [attachment])

    expect(w.promptInputs).toEqual([
      { message: "read this", attachments: [attachment], invocationId: expect.any(String) },
    ])
  })
})

describe("queued rows (Brian's ruling)", () => {
  const running = (messages: unknown[], queue: { steering: string[]; followUp: string[] }): TendChatStreamLine => {
    const base = snapshotAt(2, messages)
    if (base.kind !== "snapshot") throw new Error("a snapshot")
    return { kind: "snapshot", state: { ...(base.state as Record<string, unknown>), status: "running", queue } }
  }

  test("a follow-up queued with Tab, then a normal send while the run is live: the send is a steer and prints ABOVE", async () => {
    const w = world()
    w.emit(running([], { steering: [], followUp: [] }))
    w.flush()
    await w.controller.followUp("later, also tidy the tests")
    await w.controller.prompt("wait — use the other branch")
    w.flush()
    expect(w.prompts).toEqual([
      { message: "later, also tidy the tests", mode: "followUp" },
      { message: "wait — use the other branch", mode: "steer" },
    ])
    expect(w.controller.getModel().queued.map((row) => [row.mode, row.text])).toEqual([
      ["steer", "wait — use the other branch"],
      ["followUp", "later, also tidy the tests"],
    ])
    /* pi's own queue says the same, whatever order it lists them in. */
    w.emit(running([], { steering: ["wait — use the other branch"], followUp: ["later, also tidy the tests"] }))
    w.flush()
    expect(w.controller.getModel().queued.map((row) => row.mode)).toEqual(["steer", "followUp"])
  })

  test("a consumed steer prints ONCE when the snapshot confirms it before pi's message_end arrives", async () => {
    const w = world()
    w.emit(running([], { steering: [], followUp: [] }))
    w.flush()
    await w.controller.prompt("use that same motivation")
    w.flush()
    expect(w.controller.getModel().queued).toHaveLength(1)
    /* The daemon's coarse snapshot lands first: the steer is a message now. */
    w.emit(running([{ role: "user", content: "use that same motivation" }], { steering: [], followUp: [] }))
    w.flush()
    expect(w.controller.getModel().queued).toHaveLength(0)
    expect(userRows(w)).toHaveLength(1)
    /* Then pi's own event for the same words — not a second turn. */
    w.emit({ kind: "progress", revision: 3, event: { type: "message_end", message: { role: "user", content: "use that same motivation" } } })
    w.flush()
    expect(userRows(w)).toHaveLength(1)
    /* A message the snapshot does not carry (another client's) still folds —
       even one repeating words an OLDER confirmed turn already said. */
    w.emit({ kind: "progress", revision: 4, event: { type: "message_end", message: { role: "user", content: "from the phone" } } })
    w.emit({ kind: "progress", revision: 5, event: { type: "message_end", message: { role: "user", content: "use that same motivation" } } })
    w.flush()
    expect(userRows(w).map((row) => row.text)).toEqual(["use that same motivation", "from the phone", "use that same motivation"])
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
    const w = world({ transcript: () => new Promise((resolve) => (answer = () => resolve({ items: [{ role: "user", content: "old" }] }))) })
    const seeding = w.controller.seed()
    w.emit({ kind: "hello", epoch: 1 })
    w.emit(snapshotAt(3, [{ role: "user", content: "now" }]))
    w.flush()
    answer()
    await seeding
    w.flush()
    expect(w.controller.getModel().entries.map((entry) => ("text" in entry ? entry.text : ""))).toEqual(["now"])
  })
})

test("messages held during extension compaction survive a run starting before its snapshot arrives", async () => {
  let piRunning = false
  const accepted: string[] = []
  const w = world({ prompt: async (input) => {
    if (piRunning && input.mode !== "followUp") throw new Error("already streaming")
    accepted.push(input.message)
    piRunning = true
  } })
  w.emit({ kind: "hello", epoch: 1 })
  w.emit({ kind: "snapshot", state: { epoch: 1, revision: 1, status: "compacting", messages: [] } })
  w.flush()
  await w.controller.prompt("additional one")
  await w.controller.followUp("additional two")
  w.flush()
  expect(accepted).toEqual([])
  expect(w.controller.getModel().queued.map(item => item.text)).toEqual(["additional one", "additional two"])
  piRunning = true // The extension resumed its original message; its agent_start is still in transit.
  w.emit(snapshotAt(2, []))
  w.flush()
  for (let i = 0; i < 12; i++) await Promise.resolve()
  expect(accepted).toEqual(["additional one", "additional two"])
  expect(w.controller.getModel().notices).toEqual([])
})
