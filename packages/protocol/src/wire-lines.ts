/**
 * The wire's lines: how an NDJSON stream is cut into lines on the way in.
 *
 * Every stream Tend speaks — the board stream, a conversation's feed, a
 * remote daemon's snapshots — is UTF-8 text, one JSON document per line,
 * ending with a newline. One framer reads them all, with the rules the
 * strict decoders have always had: text that is not UTF-8 is a protocol
 * failure (the decoder throws), a line that grows past the bound is a
 * refusal, and a stream that ends mid-line ended without saying so.
 */

// Temporary headroom for full conversation and board snapshots until bounded
// transfers replace them. This caps encoded line bytes, not total parser memory.
export const WIRE_LINE_BOUND = 64 * 1024 * 1024

export type LineFramer = {
  /** The complete lines a chunk finished, in order — empty when none. */
  push(chunk: Uint8Array): string[]
  /** The stream is over: anything left unfinished is a refusal. */
  finish(): void
}

export const createLineFramer = (options: {
  /** Spoken when a line outgrows the bound or the stream ends mid-line. */
  refuse: (why: string) => never
  bound?: number
}): LineFramer => {
  const bound = options.bound ?? WIRE_LINE_BOUND
  const decoder = new TextDecoder("utf-8", { fatal: true })
  let buffer = ""
  let residualBytes = 0
  return {
    push: (chunk) => {
      buffer += decoder.decode(chunk, { stream: true })
      const completedBytes: number[] = []
      let start = 0
      for (let index = 0; index < chunk.byteLength; index += 1) {
        if (chunk[index] !== 0x0a) continue
        residualBytes += index - start
        completedBytes.push(residualBytes)
        residualBytes = 0
        start = index + 1
      }
      residualBytes += chunk.byteLength - start
      /* Complete lines are drained before the residual is bounded: a
         maximum-sized record followed by the start of the next is two
         honest lines, not one outgrown one. */
      const lines: string[] = []
      let completedIndex = 0
      for (;;) {
        const newline = buffer.indexOf("\n")
        if (newline === -1) break
        const line = buffer.slice(0, newline)
        buffer = buffer.slice(newline + 1)
        if ((completedBytes[completedIndex++] ?? 0) > bound) {
          options.refuse("a line outgrew the wire's bound")
        }
        lines.push(line)
      }
      if (residualBytes > bound) options.refuse("a line outgrew the wire's bound")
      return lines
    },
    finish: () => {
      buffer += decoder.decode()
      if (buffer.length !== 0) options.refuse("the stream ended without a newline")
    },
  }
}
