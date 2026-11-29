import { decodeWith, type ProcedureName } from "../../protocol/src/index"
import { answerOf, dataReader, errorFrame, followedOf, lineError, parsedJson, refusal, type Client } from "./index"
import { UNREACHABLE } from "./real"

export type Route = { readonly kind: "data" } | { readonly kind: "live"; readonly ask: string }

export type Bridged =
  | { readonly kind: "answered"; readonly status: number; readonly body: string }
  | { readonly kind: "unreachable" }
  | { readonly kind: "refused"; readonly why: string }

export type Ended =
  | { readonly kind: "closed" }
  | { readonly kind: "stopped" }
  | { readonly kind: "unreachable" }
  | { readonly kind: "refused"; readonly status: number; readonly body: string }
  | { readonly kind: "too-long"; readonly bound: number }

export type Bridge = {
  readonly call: (name: string, body: string) => Promise<Bridged>
  readonly stream: (route: Route, signal: AbortSignal, seen: (line: string) => void) => Promise<Ended>
}

const refusedWords = (what: string, status: number, body: string): string => {
  const parsed = parsedJson(body)
  const frame = parsed.kind === "parsed" ? decodeWith(errorFrame, parsed.value) : null
  if (frame?.kind === "decoded") return `${what} was refused: ${frame.value.error.why}`
  return `${what} answered ${status}`
}

export const endedWords = (what: string, ended: Ended): string => {
  if (ended.kind === "closed") return `the daemon ended ${what}`
  if (ended.kind === "stopped") return `the window stopped reading ${what}`
  if (ended.kind === "unreachable") return UNREACHABLE
  if (ended.kind === "refused") return refusedWords(what, ended.status, ended.body)
  return `a line of ${what} was longer than ${ended.bound} bytes, so the window stopped reading it`
}

type Read = { readonly kind: "read" } | { readonly kind: "broken"; readonly error: Error }

export const bridgeClient = (bridge: Bridge): Client => {
  const followed = (what: string, route: Route, signal: AbortSignal, read: (text: string) => Read): Promise<void> =>
    new Promise<void>((resolve, reject) => {
      const own = new AbortController()
      const quit = (): void => own.abort()
      signal.addEventListener("abort", quit, { once: true })
      if (signal.aborted) own.abort()
      let broken: Error | null = null
      const handed = (text: string): void => {
        if (broken !== null) return
        const line = read(text)
        if (line.kind === "read") return
        broken = line.error
        own.abort()
      }
      const over = (why: string): void => {
        signal.removeEventListener("abort", quit)
        if (broken !== null) return reject(broken)
        if (signal.aborted) return resolve()
        reject(new Error(why))
      }
      bridge.stream(route, own.signal, handed).then(
        (ended) => over(endedWords(what, ended)),
        (error: unknown) => over(error instanceof Error ? error.message : String(error)),
      )
    })

  return {
    call: async <N extends ProcedureName>(name: N, input: unknown) => {
      const called = await bridge.call(name, JSON.stringify(input))
      if (called.kind === "unreachable") return refusal("unreachable", UNREACHABLE)
      if (called.kind === "refused") return refusal("invalid", called.why)
      const parsed = parsedJson(called.body)
      if (parsed.kind === "broken") return refusal("undecodable", `${name}: ${parsed.why}`)
      return answerOf(name, called.status, parsed.value)
    },
    data: (signal, seen) => {
      const read = dataReader()
      return followed("the data stream", { kind: "data" }, signal, (text) => {
        const line = read(text)
        if (line.kind === "broken") return { kind: "broken", error: lineError(line) }
        seen(line.data)
        return { kind: "read" }
      })
    },
    live: (ask, signal, seen) =>
      followed("the line of changes", { kind: "live", ask: JSON.stringify(ask) }, signal, (text) => {
        const line = followedOf(text)
        if (line.kind === "broken") return { kind: "broken", error: new Error(line.why) }
        seen(line.line)
        return { kind: "read" }
      }),
  }
}
