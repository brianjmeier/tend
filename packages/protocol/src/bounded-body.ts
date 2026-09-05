/** Read at most `bound` request-body bytes, cancelling as soon as it grows. */

export type BoundedBody =
  | { readonly kind: "read"; readonly bytes: Uint8Array }
  | { readonly kind: "too-large" }
  | { readonly kind: "unreadable" }

export const readBoundedBody = async (
  request: Request,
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
  try {
    while (true) {
      const next = await reader.read()
      if (next.done) break
      if (!(next.value instanceof Uint8Array)) return { kind: "unreadable" }
      length += next.value.byteLength
      if (length > bound) {
        try {
          await reader.cancel("request body exceeds its relay bound")
        } catch {
          // The refusal is already determined; a failed cancel adds no authority.
        }
        return { kind: "too-large" }
      }
      chunks.push(next.value)
    }
  } catch {
    return { kind: "unreadable" }
  } finally {
    reader.releaseLock()
  }

  const bytes = new Uint8Array(length)
  let offset = 0
  for (const chunk of chunks) {
    bytes.set(chunk, offset)
    offset += chunk.byteLength
  }
  return { kind: "read", bytes }
}
