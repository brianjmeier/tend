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
