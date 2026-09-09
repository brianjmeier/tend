import { describe, expect, test } from "bun:test"

import type {
  ConversationStreamLine,
} from "./conversation-host"
import {
  initialConversationState,
  type ConversationState,
} from "./conversation-state"
import { createConversationStreamSource } from "./conversation-stream"

const stateAt = (revision: number, epoch = 1): ConversationState => ({
  ...initialConversationState(epoch),
  revision,
  status: "idle",
})

/** A hand-cranked consumer: nothing is read until the test reads, so the
 *  queue really fills and the coalescing law really fires. */
const world = (options?: {
  current?: () => ConversationState | undefined
  /** Emitted synchronously inside subscribe — exactly how the host greets
   *  a live session. */
  greeting?: ConversationStreamLine[]
}) => {
  let emit: ((line: ConversationStreamLine) => void) | undefined
  let unsubscribed = 0
  const source = createConversationStreamSource({
    subscribe: (listener) => {
      emit = listener
      for (const line of options?.greeting ?? []) listener(line)
      return () => {
        unsubscribed += 1
      }
    },
    current: options?.current ?? (() => undefined),
    fallbackEpoch: 7,
    encode: (line) => new TextEncoder().encode(`${JSON.stringify(line)}\n`),
  })
  const reader = source.getReader()
  const read = async (): Promise<Record<string, unknown>> => {
    const { value, done } = await reader.read()
    if (done || value === undefined) throw new Error("the stream ended")
    return JSON.parse(new TextDecoder().decode(value).trim()) as Record<
      string,
      unknown
    >
  }
  return {
    emit: (line: ConversationStreamLine) => emit!(line),
    read,
    readDone: async (): Promise<boolean> => (await reader.read()).done,
    cancel: () => reader.cancel(),
    unsubscribed: () => unsubscribed,
  }
}

describe("the conversation stream source", () => {
  test("a live session greets, snapshots, then paints in order", async () => {
    const w = world({
      greeting: [
        { type: "hello", epoch: 1 },
        { type: "snapshot", state: stateAt(1) },
      ],
    })

    expect(await w.read()).toMatchObject({ type: "hello", epoch: 1 })
    expect(await w.read()).toMatchObject({
      type: "snapshot",
      state: { revision: 1 },
    })

    w.emit({
      type: "progress",
      revision: 2,
      event: { type: "message_update" },
    })
    expect(await w.read()).toMatchObject({ type: "progress", revision: 2 })
  })

  test("a resting session with nothing retained greets with the record's epoch", async () => {
    const w = world()
    expect(await w.read()).toMatchObject({ type: "hello", epoch: 7 })
  })

  test("a kill says end ON the wire, then closes — never a bare EOF", async () => {
    const w = world({
      greeting: [
        { type: "hello", epoch: 1 },
        { type: "snapshot", state: stateAt(1) },
      ],
    })
    await w.read()
    await w.read()
    w.emit({ type: "end" })
    expect(await w.read()).toMatchObject({ type: "end" })
    expect(await w.readDone()).toBe(true)
    expect(w.unsubscribed()).toBe(1)
  })

  test("the coalescing law: a lagging consumer gets one whole snapshot, not a backlog", async () => {
    const now = stateAt(9)
    const w = world({
      current: () => now,
      greeting: [
        { type: "hello", epoch: 1 },
        { type: "snapshot", state: stateAt(1) },
      ],
    })
    /* Nothing read yet: the hello holds the queue's one slot. Paint floods
       in and must be dropped, not buffered. */
    for (let revision = 2; revision <= 8; revision += 1) {
      w.emit({ type: "progress", revision, event: { type: "message_update" } })
    }

    expect(await w.read()).toMatchObject({ type: "hello", epoch: 1 })
    /* The greeting snapshot went out with the prime… */
    expect(await w.read()).toMatchObject({
      type: "snapshot",
      state: { revision: 1 },
    })
    /* …and the dropped paint collapses to ONE catch-up: the authoritative
       NOW, not a backlog of seven progress lines. */
    expect(await w.read()).toMatchObject({
      type: "snapshot",
      state: { revision: 9 },
    })
    /* And no progress backlog follows: the next line is fresh work. */
    w.emit({ type: "progress", revision: 10, event: { type: "x" } })
    expect(await w.read()).toMatchObject({ type: "progress", revision: 10 })
  })

  test("a revive re-greets, and the old epoch's queued snapshot never follows it", async () => {
    const w = world({
      current: () => stateAt(3, 2),
      greeting: [
        { type: "hello", epoch: 1 },
        { type: "snapshot", state: stateAt(5, 1) },
      ],
    })
    /* The child dies and a revive greets before anyone read. */
    w.emit({ type: "hello", epoch: 2 })
    w.emit({ type: "snapshot", state: stateAt(3, 2) })

    expect(await w.read()).toMatchObject({ type: "hello", epoch: 1 })
    /* The old epoch's greeting snapshot went out before the new hello… */
    expect(await w.read()).toMatchObject({
      type: "snapshot",
      state: { epoch: 1 },
    })
    /* …and after the re-greeting, only the new epoch's snapshot follows. */
    expect(await w.read()).toMatchObject({ type: "hello", epoch: 2 })
    expect(await w.read()).toMatchObject({
      type: "snapshot",
      state: { epoch: 2 },
    })
  })

  test("cancel unsubscribes", async () => {
    const w = world()
    await w.read()
    await w.cancel()
    expect(w.unsubscribed()).toBe(1)
  })

  test("cancel discards a queued epoch change and ignores later paint", async () => {
    const w = world({ greeting: [{ type: "hello", epoch: 1 }] })
    w.emit({ type: "hello", epoch: 2 })
    w.emit({ type: "snapshot", state: stateAt(1, 2) })
    await w.cancel()
    await w.cancel()
    w.emit({ type: "snapshot", state: stateAt(10, 2) })
    expect(await w.readDone()).toBe(true)
    expect(w.unsubscribed()).toBe(1)
  })
})

test("an encoding refusal errors the stream and releases a synchronous subscription", async () => {
  let released = 0
  const source = createConversationStreamSource({ subscribe: listener => { listener({ type: "hello", epoch: 1 }); return () => { released++ } }, current: () => undefined, fallbackEpoch: 1, encode: () => { throw new Error("resource-limit") } })
  await expect(source.getReader().read()).rejects.toThrow("resource-limit")
  expect(released).toBe(1)
})

test("lost running paint is marked interrupted on the coalesced authoritative snapshot", async () => {
  const w = world({ current: () => ({ ...stateAt(3), status: "running" }), greeting: [{ type: "hello", epoch: 1 }, { type: "snapshot", state: stateAt(1) }] })
  w.emit({ type: "progress", revision: 3, event: { type: "message_update" } })
  await w.read(); await w.read()
  expect(await w.read()).toMatchObject({ type: "snapshot", state: { progressInterrupted: true } })
  await w.cancel()
})
