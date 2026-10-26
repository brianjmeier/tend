export class IsolateLineTooLong extends Error {
  constructor(readonly characters: number) {
    super(`A message from the run passed ${characters} characters and was cut.`)
    this.name = "IsolateLineTooLong"
  }
}

/** The newline-ended lines of a stream; a line, or the start of one, longer
 *  than `characters` throws before more of it is read. */
export const linesOf = async function* (stream: ReadableStream<Uint8Array>, characters: number): AsyncGenerator<string> {
  const reader = stream.getReader()
  const decoder = new TextDecoder()
  let buffered = ""
  try {
    for (let read = await reader.read(); !read.done; read = await reader.read()) {
      buffered += decoder.decode(read.value, { stream: true })
      let newline = buffered.indexOf("\n")
      while (newline >= 0) {
        if (newline > characters) throw new IsolateLineTooLong(characters)
        yield buffered.slice(0, newline)
        buffered = buffered.slice(newline + 1)
        newline = buffered.indexOf("\n")
      }
      if (buffered.length > characters) throw new IsolateLineTooLong(characters)
    }
  } finally {
    reader.releaseLock()
  }
}
