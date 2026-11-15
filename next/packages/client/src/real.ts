import { decodeWith, type ProcedureName } from "../../protocol/src/index"
import type { Data } from "../../view/src/index"
import { answerOf, errorFrame, lineOf, parsedJson, refusal, type Client } from "./index"

const UNREACHABLE = "nothing answers at the daemon's address"

const refusedStream = async (response: Response): Promise<Error> => {
  const parsed = parsedJson(await response.text())
  const frame = parsed.kind === "parsed" ? decodeWith(errorFrame, parsed.value) : null
  if (frame?.kind === "decoded") return new Error(`the data stream was refused: ${frame.value.error.why}`)
  return new Error(`the data stream answered ${response.status}`)
}

const follow = async (body: ReadableStream<Uint8Array>, signal: AbortSignal, seen: (data: Data) => void): Promise<void> => {
  const reader = body.getReader()
  const decoder = new TextDecoder()
  let held = ""
  while (true) {
    const chunk = await reader.read()
    if (chunk.done) {
      if (signal.aborted) return
      throw new Error("the daemon ended the data stream")
    }
    const lines = (held + decoder.decode(chunk.value, { stream: true })).split("\n")
    held = lines.pop()!
    for (const text of lines.filter((line) => line.trim().length > 0)) {
      const line = lineOf(text)
      if (line.kind === "broken") throw new Error(line.why)
      seen(line.data)
    }
  }
}

const sent = (url: string, init: RequestInit): Promise<Response | null> =>
  fetch(url, init).then(
    (response) => response,
    () => null,
  )

export const realClient = (origin: string): Client => ({
  call: async <N extends ProcedureName>(name: N, input: unknown) => {
    const response = await sent(`${origin}/v1/rpc/${name}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(input) })
    if (response === null) return refusal("unreachable", UNREACHABLE)
    const parsed = parsedJson(await response.text())
    if (parsed.kind === "broken") return refusal("undecodable", `${name}: ${parsed.why}`)
    return answerOf(name, response.status, parsed.value)
  },
  data: async (signal, seen) => {
    const response = await sent(`${origin}/v1/data/stream`, { signal })
    if (signal.aborted) return
    if (response === null) throw new Error(UNREACHABLE)
    if (response.status !== 200 || response.body === null) throw await refusedStream(response)
    try {
      await follow(response.body, signal, seen)
    } catch (error) {
      if (signal.aborted) return
      throw error
    }
  },
})
