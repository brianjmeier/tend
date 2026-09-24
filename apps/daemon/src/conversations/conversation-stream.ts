/**
 * One conversation's bounded logical stream source: the coalescing law, extracted so
 * it can be tested without a socket.
 *
 * hello{epoch} → snapshot{state} → progress{revision, event}. When the
 * consumer lags (no room in the queue), progress is DROPPED and the stream
 * marked dirty; the next pull re-sends one whole snapshot instead of a
 * backlog of paint. Every snapshot must be whole — a partial one wipes the
 * renderer (M0's lesson). A revive re-greets with a new hello, and the
 * snapshot behind it always follows before any of its progress.
 *
 * The queue is `CONVERSATION_STREAM_QUEUE_LINES` deep, not one. A one-slot
 * queue read "lagging" into every burst — two deltas off one pi chunk, in
 * one tick, and the second was already dropped, the paint darkened and the
 * chat left "waiting for the completed message" for the rest of that
 * message. A consumer that is behind by a burst is not behind; one that is
 * behind by the whole queue is, and gets the one snapshot as before.
 */

import type {
  ConversationStreamLine,
} from "./conversation-host"
import type { ConversationState } from "./conversation-state"
import type { ConversationProgressEvent } from "../../../../packages/protocol/src/conversation-wire"

export type ConversationStreamSourceOptions<T> = {
  subscribe(listener: (line: ConversationStreamLine) => void): () => void
  /** The authoritative now — what a dirty consumer is caught up with. */
  current(): ConversationState | undefined
  /** The greeting's epoch when the host holds no transcript (a resting
   *  session after a daemon restart): the record's durable summary epoch —
   *  the wire never invents a null one. */
  fallbackEpoch: number
  /** Stamp one wire line: the caller owns the envelope (protocol, stream
   *  identity, sequence) and the encoding. */
  snapshot?(state: ConversationState): unknown
  progress?(event: ConversationProgressEvent): ConversationProgressEvent
  encode(line: Record<string, unknown>): T
}

/** Progress lines held for a consumer between pulls before the coalescing
 *  law collapses them. Each line is already shaped under
 *  CONVERSATION_MESSAGE_PREVIEW_BYTES, so this bounds bytes too. */
export const CONVERSATION_STREAM_QUEUE_LINES = 64

export const createConversationStreamSource = <T>(
  options: ConversationStreamSourceOptions<T>,
): ReadableStream<T> => {
  let unsubscribe = () => {}
  let cancelled = false
  /* Coalescing state: at most one pending hello and one pending snapshot;
     progress is never held here — it is either enqueued now or collapsed
     into dirty. */
  let pendingHello: { epoch: number } | undefined
  let pendingSnapshot: ConversationState | null = null
  let dirty = false
  let greeted = false

  const enqueue = (controller: ReadableStreamDefaultController<T>, line: Record<string, unknown>): void => {
    if (cancelled) return
    try { const projected = line.type === "snapshot" && options.snapshot
        ? { ...line, state: options.snapshot(line.state as ConversationState) }
        : line.type === "progress" && options.progress ? { ...line, event: options.progress(line.event as ConversationProgressEvent) } : line
      controller.enqueue(options.encode(projected)) } catch (error) {
      cancelled = true
      pendingHello = undefined; pendingSnapshot = null; dirty = false
      unsubscribe()
      controller.error(error)
    }
  }

  const flush = (
    controller: ReadableStreamDefaultController<T>,
    /** The start() prime: the first hello/snapshot go out unconditionally —
     *  a consumer that has never been handed a byte may report no demand,
     *  and a stream nobody primed is a stream nobody ever pulls. */
    force = false,
  ): void => {
    /* Take before enqueueing: with room left in the queue, `enqueue` pulls
       again synchronously, and a pending line still standing would go out
       twice — the one-slot queue only ever hid that. */
    while (!cancelled && (force || (controller.desiredSize ?? 0) > 0)) {
      if (pendingHello !== undefined) {
        const hello = pendingHello
        pendingHello = undefined
        enqueue(controller, { type: "hello", epoch: hello.epoch })
        continue
      }
      if (dirty) {
        /* Progress was dropped after whatever snapshot is queued, so the
           queued one is already stale: the authoritative NOW supersedes
           both it and the lost paint. */
        let state: ConversationState | undefined
        try { state = options.current() } catch (error) {
          cancelled = true; pendingHello = undefined; pendingSnapshot = null; dirty = false
          unsubscribe(); controller.error(error); return
        }
        dirty = false
        if (state !== undefined) {
          pendingSnapshot = null
          enqueue(controller, { type: "snapshot", state: { ...state, progressInterrupted: state.status === "running" } })
          continue
        }
      }
      if (pendingSnapshot !== null) {
        const state = pendingSnapshot
        pendingSnapshot = null
        enqueue(controller, { type: "snapshot", state })
        continue
      }
      break
    }
  }

  return new ReadableStream<T>({
    start(controller) {
      unsubscribe = options.subscribe((line) => {
        if (cancelled) return
        switch (line.type) {
          case "hello":
            greeted = true
            pendingHello = { epoch: line.epoch }
            /* A queued snapshot from the previous epoch must not follow the
               new greeting — the new epoch's own snapshot is right behind. */
            pendingSnapshot = null
            flush(controller)
            return
          case "snapshot":
            pendingSnapshot = line.state
            flush(controller)
            return
          case "progress": {
            /* In-order or not at all: paint never overtakes a queued hello
               or snapshot, and a lagging consumer gets one whole snapshot
               later instead of a backlog. */
            if (
              pendingHello === undefined &&
              pendingSnapshot === null &&
              !dirty &&
              (controller.desiredSize ?? 0) > 0
            ) {
              enqueue(controller, { type: "progress", revision: line.revision, event: line.event })
            } else {
              dirty = true
            }
            return
          }
          case "end": {
            /* The conversation left the board: say so ON the wire, then
               close — a bare EOF reads as a lost connection, and this one
               is a verdict. A socket with no idle timeout must not wait on
               it forever. */
            enqueue(controller, { type: "end" })
            cancelled = true
            unsubscribe()
            try {
              controller.close()
            } catch {
              /* already closed by the consumer */
            }
            return
          }
        }
      })
      if (cancelled) { unsubscribe(); return }
      /* A resting session with nothing retained still greets — with the
         record's durable epoch, so a reconnecting client can anchor. A
         later revive re-greets with the next one. */
      if (!greeted) {
        pendingHello = { epoch: options.fallbackEpoch }
      }
      flush(controller, true)
    },
    pull(controller) {
      flush(controller)
    },
    cancel() {
      cancelled = true
      unsubscribe()
    },
  }, new CountQueuingStrategy({ highWaterMark: CONVERSATION_STREAM_QUEUE_LINES }))
}
