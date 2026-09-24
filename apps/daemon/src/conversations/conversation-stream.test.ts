import { describe, expect, test } from "bun:test"

import type {
  ConversationStreamLine,
} from "./conversation-host"
import {
  initialConversationState,
  type ConversationState,
} from "./conversation-state"
import { CONVERSATION_STREAM_QUEUE_LINES, createConversationStreamSource } from "./conversation-stream"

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
      event: { kind: "delta", delta: { part: 0, op: "append", text: "x" } },
    })
    expect(await w.read()).toMatchObject({ type: "progress", revision: 2 })
  })

  test("a widget is current-epoch snapshot state and an epoch greeting discards an older queued snapshot", async () => {
    const old = { ...stateAt(2), widgets: [{ key: "old", placement: "aboveEditor" as const, lines: ["old"] }] }
    const fresh = { ...stateAt(1, 2), widgets: [{ key: "fresh", placement: "belowEditor" as const, lines: ["fresh"] }] }
    const w = world({ greeting: [{ type: "hello", epoch: 1 }, { type: "snapshot", state: old }] })
    expect(await w.read()).toMatchObject({ type: "hello", epoch: 1 })
    expect(await w.read()).toMatchObject({ type: "snapshot", state: { widgets: old.widgets } })
    w.emit({ type: "snapshot", state: old })
    w.emit({ type: "hello", epoch: 2 })
    w.emit({ type: "snapshot", state: fresh })
    /* Already-enqueued bytes remain ordered before the new greeting. */
    expect(await w.read()).toMatchObject({ type: "snapshot", state: { widgets: old.widgets } })
    expect(await w.read()).toMatchObject({ type: "hello", epoch: 2 })
    expect(await w.read()).toMatchObject({ type: "snapshot", state: { epoch: 2, widgets: fresh.widgets } })
    await w.cancel()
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
    /* Nothing read yet: the hello and the greeting snapshot hold two of the
       queue's slots. Paint floods in past the rest and must be dropped, not
       buffered without end. */
    const flood = CONVERSATION_STREAM_QUEUE_LINES + 20
    for (let revision = 2; revision <= flood; revision += 1) {
      w.emit({ type: "progress", revision, event: { kind: "delta", delta: { part: 0, op: "append", text: "x" } } })
    }

    expect(await w.read()).toMatchObject({ type: "hello", epoch: 1 })
    /* The greeting snapshot went out with the prime… */
    expect(await w.read()).toMatchObject({
      type: "snapshot",
      state: { revision: 1 },
    })
    /* …the paint the queue had room for (its slots less the two the
       greeting held) is delivered in order… */
    let revision = 2
    for (; revision < CONVERSATION_STREAM_QUEUE_LINES; revision += 1) {
      expect(await w.read()).toMatchObject({ type: "progress", revision })
    }
    /* …and everything dropped past it collapses to ONE catch-up: the
       authoritative NOW, not a backlog of the remaining lines. */
    expect(await w.read()).toMatchObject({
      type: "snapshot",
      state: { revision: 9 },
    })
    /* And no progress backlog follows: the next line is fresh work. */
    w.emit({ type: "progress", revision: flood + 1, event: { kind: "settled" } })
    expect(await w.read()).toMatchObject({ type: "progress", revision: flood + 1 })
  })

  test("a burst is not a lag: paint that lands in one tick on a caught-up consumer is delivered whole, in order", async () => {
    const w = world({
      current: () => ({ ...stateAt(9), status: "running" }),
      greeting: [
        { type: "hello", epoch: 1 },
        { type: "snapshot", state: stateAt(1) },
      ],
    })
    await w.read()
    await w.read()
    /* Two deltas off one pi chunk arrive in the same tick, before the
       consumer has pulled again. Before the queue this was already a
       "lag": the second dropped and the paint darkened. */
    w.emit({ type: "progress", revision: 2, event: { kind: "delta", delta: { part: 0, op: "append", text: "x" } } })
    w.emit({ type: "progress", revision: 3, event: { kind: "delta", delta: { part: 0, op: "append", text: "x" } } })
    w.emit({ type: "progress", revision: 4, event: { kind: "delta", delta: { part: 0, op: "append", text: "x" } } })
    expect(await w.read()).toMatchObject({ type: "progress", revision: 2 })
    expect(await w.read()).toMatchObject({ type: "progress", revision: 3 })
    expect(await w.read()).toMatchObject({ type: "progress", revision: 4 })
    /* No catch-up snapshot follows a burst that was never lost. */
    w.emit({ type: "progress", revision: 5, event: { kind: "settled" } })
    expect(await w.read()).toMatchObject({ type: "progress", revision: 5 })
  })

  test("a greeting that lands on a caught-up consumer goes out once: the queue's room does not double it", async () => {
    const w = world({
      greeting: [
        { type: "hello", epoch: 1 },
        { type: "snapshot", state: stateAt(1) },
      ],
    })
    await w.read()
    await w.read()
    /* Everything read, nothing waiting: enqueueing a line re-pulls at once,
       and a hello or snapshot still marked pending would go out again. */
    w.emit({ type: "hello", epoch: 2 })
    w.emit({ type: "snapshot", state: stateAt(1, 2) })
    w.emit({ type: "progress", revision: 2, event: { kind: "settled" } })
    expect(await w.read()).toMatchObject({ type: "hello", epoch: 2 })
    expect(await w.read()).toMatchObject({ type: "snapshot", state: { epoch: 2 } })
    expect(await w.read()).toMatchObject({ type: "progress", revision: 2 })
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
  /* Fill the queue's remaining slots and one more: the one more is the lost paint. */
  for (let revision = 3; revision <= CONVERSATION_STREAM_QUEUE_LINES + 2; revision += 1) {
    w.emit({ type: "progress", revision, event: { kind: "delta", delta: { part: 0, op: "append", text: "x" } } })
  }
  await w.read(); await w.read()
  for (let revision = 3; revision < CONVERSATION_STREAM_QUEUE_LINES + 1; revision += 1) await w.read()
  expect(await w.read()).toMatchObject({ type: "snapshot", state: { progressInterrupted: true } })
  await w.cancel()
})
