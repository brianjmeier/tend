
import type {
  ConversationStreamLine,
} from "./conversation-host"
import type { ConversationState } from "./conversation-state"
import type { ConversationProgressEvent } from "../../../../packages/protocol/src/conversation-wire"

export type ConversationStreamSourceOptions<T> = {
  subscribe(listener: (line: ConversationStreamLine) => void): () => void
  current(): ConversationState | undefined
  fallbackEpoch: number
  snapshot?(state: ConversationState): unknown
  progress?(event: ConversationProgressEvent): ConversationProgressEvent
  encode(line: Record<string, unknown>): T
}

export const CONVERSATION_STREAM_QUEUE_LINES = 64

export const createConversationStreamSource = <T>(
  options: ConversationStreamSourceOptions<T>,
): ReadableStream<T> => {
  let unsubscribe = () => {}
  let cancelled = false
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
    force = false,
  ): void => {
    while (!cancelled && (force || (controller.desiredSize ?? 0) > 0)) {
      if (pendingHello !== undefined) {
        const hello = pendingHello
        pendingHello = undefined
        enqueue(controller, { type: "hello", epoch: hello.epoch })
        continue
      }
      if (dirty) {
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
            pendingSnapshot = null
            flush(controller)
            return
          case "snapshot":
            pendingSnapshot = line.state
            flush(controller)
            return
          case "progress": {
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
            enqueue(controller, { type: "end" })
            cancelled = true
            unsubscribe()
            try {
              controller.close()
            } catch {
            }
            return
          }
        }
      })
      if (cancelled) { unsubscribe(); return }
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
