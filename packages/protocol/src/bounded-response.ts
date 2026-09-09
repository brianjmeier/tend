/** Bound the encoded response before parsing or object decompression. Native
 * unary responses enforce the same ceiling in Rust; browser and remote reads
 * need a byte counter rather than trusting Content-Length. */
export const readBoundedResponseText = async (response: Response, limit: number): Promise<string> => {
  if (response.body === null) return ""
  const reader = response.body.getReader()
  const decoder = new TextDecoder("utf-8", { fatal: true })
  const chunks: string[] = []
  let bytes = 0
  try {
    for (;;) {
      const next = await reader.read()
      if (next.done) break
      bytes += next.value.byteLength
      if (bytes > limit) throw new Error("The response exceeds its encoded byte budget.")
      chunks.push(decoder.decode(next.value, { stream: true }))
    }
    chunks.push(decoder.decode())
    return chunks.join("")
  } finally {
    try { await reader.cancel() } finally { reader.releaseLock() }
  }
}
