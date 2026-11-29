import { decodeWith, type ProcedureName } from "../../protocol/src/index"
import { answerOf, dataReader, errorFrame, followedOf, lineError, parsedJson, refusal, type Client } from "./index"

export const UNREACHABLE = "nothing answers at the daemon's address"

const refusedStream = async (what: string, response: Response): Promise<Error> => {
  const parsed = parsedJson(await response.text())
  const frame = parsed.kind === "parsed" ? decodeWith(errorFrame, parsed.value) : null
  if (frame?.kind === "decoded") return new Error(`${what} was refused: ${frame.value.error.why}`)
  return new Error(`${what} answered ${response.status}`)
}

const follow = async (what: string, body: ReadableStream<Uint8Array>, signal: AbortSignal, seen: (text: string) => void): Promise<void> => {
  const reader = body.getReader()
  const decoder = new TextDecoder()
  let held = ""
  while (true) {
    const chunk = await reader.read()
    if (chunk.done) {
      if (signal.aborted) return
      throw new Error(`the daemon ended ${what}`)
    }
    const lines = (held + decoder.decode(chunk.value, { stream: true })).split("\n")
    held = lines.pop()!
    for (const text of lines.filter((line) => line.trim().length > 0)) seen(text)
  }
}

const sent = (url: string, init: RequestInit): Promise<Response | null> =>
  fetch(url, init).then(
    (response) => response,
    () => null,
  )

const streamed = async (what: string, sending: Promise<Response | null>, signal: AbortSignal, seen: (text: string) => void): Promise<void> => {
  const response = await sending
  if (signal.aborted) return
  if (response === null) throw new Error(UNREACHABLE)
  if (response.status !== 200 || response.body === null) throw await refusedStream(what, response)
  try {
    await follow(what, response.body, signal, seen)
  } catch (error) {
    if (signal.aborted) return
    throw error
  }
}

export const realClient = (origin: string): Client => ({
  call: async <N extends ProcedureName>(name: N, input: unknown) => {
    const response = await sent(`${origin}/v1/rpc/${name}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(input) })
    if (response === null) return refusal("unreachable", UNREACHABLE)
    const parsed = parsedJson(await response.text())
    if (parsed.kind === "broken") return refusal("undecodable", `${name}: ${parsed.why}`)
    return answerOf(name, response.status, parsed.value)
  },
  data: (signal, seen) => {
    const read = dataReader()
    return streamed("the data stream", sent(`${origin}/v1/data/stream`, { signal }), signal, (text) => {
      const line = read(text)
      if (line.kind === "broken") throw lineError(line)
      seen(line.data)
    })
  },
  live: (ask, signal, seen) =>
    streamed("the line of changes", sent(`${origin}/v1/live`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(ask), signal }), signal, (text) => {
      const followed = followedOf(text)
      if (followed.kind === "broken") throw new Error(followed.why)
      seen(followed.line)
    }),
})
