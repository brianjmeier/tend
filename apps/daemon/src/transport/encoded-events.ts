import {
  encodeStreamObject,
  encodeStreamObjectFailure,
  STREAM_CHAT_MAX_BYTES,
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
  const result = new Uint8Array(length)
  let offset = 0
  for (const chunk of chunks) { result.set(chunk, offset); offset += chunk.byteLength }
  return result
}

/** The conversation source emits one logical NDJSON event per chunk. Encode it
 * lazily before the transport seal, holding at most one event plus one pending
 * source event. This is deliberately not a general arbitrary-chunk line parser. */
export const encodeConversationEvents = (
  source: ReadableStream<Uint8Array>,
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
          if (next.value.byteLength > (options.maxObjectBytes ?? STREAM_CHAT_MAX_BYTES) + 1) {
            throw new StreamObjectError("resource-limit", "A conversation event exceeds its decoded object budget.")
          }
          const text = new TextDecoder("utf-8", { fatal: true }).decode(next.value)
          if (!text.endsWith("\n")) throw new StreamObjectError("malformed-transfer", "Conversation source ended a record without a newline.")
          active = encodeStreamObject(JSON.parse(text), { ...options, signal: abort.signal })
        }
      } catch (error) {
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
