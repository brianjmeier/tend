import { concatBytes } from "../../../../packages/protocol/src/frames"
import { ConversationReadFailure } from "../../../../packages/protocol/src/conversation-pages"
import {
  encodeStreamObject,
  encodeStreamObjectFailure,
  STREAM_INPUT_MAX_BYTES,
  StreamObjectError,
  type EncodeStreamObjectOptions,
} from "../../../../packages/protocol/src/stream-objects"

/** Finite bounded reads fit the existing unary native bridge. Complete encoding
 * stays inside the admitted request lifetime; no encoder survives its response. */
export const encodeFiniteObject = async (
  value: unknown,
  options: EncodeStreamObjectOptions = {},
): Promise<Uint8Array> => {
  const chunks: Uint8Array[] = []
  let length = 0
  for await (const chunk of encodeStreamObject(value, options)) {
    length += chunk.byteLength
    if (length > STREAM_INPUT_MAX_BYTES) throw new StreamObjectError("resource-limit", "The encoded read exceeds the native response budget.")
    chunks.push(chunk)
  }
  return concatBytes(chunks, length)
}

/** Encode logical conversation envelopes once, lazily before the transport seal. */
export const encodeConversationEvents = (
  source: ReadableStream<Record<string, unknown>>,
  options: EncodeStreamObjectOptions,
): ReadableStream<Uint8Array> => {
  const reader = source.getReader()
  const abort = new AbortController()
  let active: AsyncGenerator<Uint8Array> | undefined
  let stopped = false
  let cancellation: Promise<void> | undefined
  const cancel = (): Promise<void> => {
    if (cancellation !== undefined) return cancellation
    stopped = true
    abort.abort()
    cancellation = (async () => {
      const results = await Promise.allSettled([reader.cancel(), active?.return(undefined)])
      active = undefined
      reader.releaseLock()
      const failed = results.find(result => result.status === "rejected")
      if (failed?.status === "rejected") throw failed.reason
    })()
    return cancellation
  }
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        while (!stopped) {
          if (active !== undefined) {
            const next = await active.next()
            if (stopped) return
            if (!next.done) { controller.enqueue(next.value); return }
            active = undefined
          }
          const next = await reader.read()
          if (stopped) return
          if (next.done) { controller.close(); await cancel(); return }
          active = encodeStreamObject(next.value, { ...options, signal: abort.signal })
        }
      } catch (caught) {
        const error = caught instanceof ConversationReadFailure
          ? new StreamObjectError(caught.code === "resource-busy" ? "resource-busy" : "resource-limit", caught.message) : caught
        if (error instanceof StreamObjectError) {
          controller.enqueue(encodeStreamObjectFailure(error))
          controller.close()
        } else controller.error(error)
        await cancel()
      }
    },
    cancel,
  }, { highWaterMark: 0 })
}
