import { concatBytes } from "./frames"
/** Read at most `bound` request-body bytes, cancelling as soon as it grows. */

export type BoundedBody =
  | { readonly kind: "read"; readonly bytes: Uint8Array }
  | { readonly kind: "too-large" }
  | { readonly kind: "unreadable" }

export const readBoundedBody = async (
  request: { readonly body: ReadableStream<Uint8Array> | null },
  bound: number,
): Promise<BoundedBody> => {
  if (request.body === null) return { kind: "read", bytes: new Uint8Array() }

  let reader: ReadableStreamDefaultReader<Uint8Array>
  try {
    reader = request.body.getReader()
  } catch {
    return { kind: "unreadable" }
  }
  const chunks: Uint8Array[] = []
  let length = 0
  let finished = false
  try {
    while (true) {
      const next = await reader.read()
      if (next.done) { finished = true; break }
      if (!(next.value instanceof Uint8Array)) return { kind: "unreadable" }
      length += next.value.byteLength
      if (length > bound) {
        return { kind: "too-large" }
      }
      chunks.push(next.value)
    }
  } catch {
    return { kind: "unreadable" }
  } finally {
    if (!finished) await reader.cancel("body read ended before completion").catch(() => {})
    reader.releaseLock()
  }

  return { kind: "read", bytes: concatBytes(chunks, length) }
}
