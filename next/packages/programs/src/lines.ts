import type { Input } from "../../world/src/index"

export async function* lines(stream: ReadableStream<Uint8Array>): AsyncGenerator<string> {
  const decoder = new TextDecoder()
  const reader = stream.getReader()
  let held = ""
  try {
    let read = await reader.read()
    while (read.done !== true) {
      held += decoder.decode(read.value, { stream: true })
      let end = held.indexOf("\n")
      while (end >= 0) {
        yield held.slice(0, end).replace(/\r$/, "")
        held = held.slice(end + 1)
        end = held.indexOf("\n")
      }
      read = await reader.read()
    }
  } finally {
    reader.releaseLock()
  }
  held += decoder.decode()
  if (held !== "") yield held
}

export const lineBytes = (line: string): Uint8Array => new TextEncoder().encode(`${line}\n`)

export const lineWriter = (input: Input): ((line: string) => Promise<boolean>) => {
  let written: Promise<boolean> = Promise.resolve(true)
  return (line) => {
    const bytes = lineBytes(line)
    written = written.then(() => input.write(bytes).then(() => true, () => false))
    return written
  }
}
