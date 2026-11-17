import { decodeWith, PROCEDURES, type AnswerOf, type Hand, type Health, type InputOf, type ProcedureName, type TendyId } from "../../../../packages/protocol/src/index"
import type { Data } from "../../../../packages/view/src/index"
import type { Arrived, Serve, Served } from "../../../../packages/world/src/index"
import type { Diagnostics } from "../diagnostics/index"
import { mcpMessage, type McpDoor } from "./mcp"
import type { Pulse } from "./pulse"

export type Caller = { readonly kind: "app" } | { readonly kind: "tendy"; readonly tendy: TendyId }

export type Opens = "app" | "tendy"

export const handOf = (caller: Caller): Hand => (caller.kind === "app" ? { kind: "person" } : { kind: "tendy", tendy: caller.tendy })

export type ReadError = "unknown" | "gone" | "machine" | "invalid"

export type Read<T> = { readonly kind: "read"; readonly answer: T } | { readonly kind: "refused"; readonly error: ReadError; readonly why: string }

export type Handler = {
  readonly name: ProcedureName
  readonly opens: Opens
  run(input: unknown, as: Caller, signal: AbortSignal): Promise<Read<unknown>>
}

export const reading = <N extends ProcedureName>(name: N, opens: Opens, run: (input: InputOf<N>, as: Caller, signal: AbortSignal) => Promise<Read<AnswerOf<N>>>): Handler => ({
  name,
  opens,
  run: (input, as, signal) => run(input as InputOf<N>, as, signal),
})

export const procedure = <N extends ProcedureName>(name: N, opens: Opens, run: (input: InputOf<N>, as: Caller, signal: AbortSignal) => Promise<AnswerOf<N>>): Handler =>
  reading(name, opens, async (input, as, signal) => ({ kind: "read", answer: await run(input, as, signal) }))

export const unopened = (handler: Handler, caller: Caller): string | null => (handler.opens === caller.kind ? null : `${handler.name} is the ${handler.opens === "app" ? "app's" : "Tendy's"} to call, with its own credential`)

export type ServeOptions = {
  readonly health: Health
  readonly app: string
  readonly holder: (credential: string) => TendyId | null
  readonly procedures: readonly Handler[]
  readonly mcp: McpDoor
  readonly data: () => Data
  readonly pulse: Pulse
  readonly closing: AbortSignal
  readonly held: Diagnostics["held"]
}

export type ErrorKind = "invalid" | "unauthorized" | "unknown" | "unwired" | "gone" | "machine"

const STATUS: Readonly<Record<ErrorKind, number>> = { invalid: 400, unauthorized: 401, unknown: 404, unwired: 404, gone: 410, machine: 503 }

const JSON_TYPE: readonly (readonly [string, string])[] = [["content-type", "application/json"]]

const encoded = (value: unknown): Uint8Array => new TextEncoder().encode(JSON.stringify(value))

const whole = (status: number, value: unknown): Served => ({ kind: "whole", status, headers: JSON_TYPE, body: encoded(value) })

const refusedWith = (kind: ErrorKind, why: string): Served => whole(STATUS[kind], { error: { kind, why } })

const BEARER = "Bearer "

const credentialOf = (arrived: Arrived): string | null => {
  const header = arrived.headers.find(([name]) => name.toLowerCase() === "authorization")?.[1] ?? null
  if (header === null || !header.startsWith(BEARER)) return null
  return header.slice(BEARER.length).trim()
}

const isProcedure = (name: string): name is ProcedureName => Object.hasOwn(PROCEDURES, name)

const RPC = "/v1/rpc/"

export const serve = (options: ServeOptions): Serve => {
  const { health, app, holder, pulse, closing } = options
  const handlers = new Map(options.procedures.map((handler) => [handler.name, handler]))

  const callerOf = (arrived: Arrived): Caller | null => {
    const credential = credentialOf(arrived)
    if (credential === null) return null
    if (credential === app) return { kind: "app" }
    const tendy = holder(credential)
    return tendy === null ? null : { kind: "tendy", tendy }
  }

  const unheld = (): Served => refusedWith("unauthorized", "no credential, or one this daemon did not draw")

  const rpc = async (arrived: Arrived, name: string): Promise<Served> => {
    if (!isProcedure(name)) return refusedWith("unknown", `no procedure is called ${name}`)
    const caller = callerOf(arrived)
    if (caller === null) return unheld()
    const handler = handlers.get(name)
    if (handler === undefined) return refusedWith("unwired", `${name} is not served by the daemon yet`)
    const closed = unopened(handler, caller)
    if (closed !== null) return refusedWith("unauthorized", closed)
    const read = ((): { readonly kind: "read"; readonly value: unknown } | { readonly kind: "unread" } => {
      try {
        return { kind: "read", value: JSON.parse(new TextDecoder().decode(arrived.body)) }
      } catch {
        return { kind: "unread" }
      }
    })()
    if (read.kind === "unread") return refusedWith("invalid", `the body of ${name} is not JSON`)
    const input = decodeWith(PROCEDURES[name].input, read.value)
    if (input.kind === "refused") return refusedWith("invalid", input.why)
    const ran = await options.held(name, () => handler.run(input.value, caller, arrived.signal))
    return ran.kind === "read" ? whole(200, ran.answer) : refusedWith(ran.error, ran.why)
  }

  const lines = async function* (signal: AbortSignal): AsyncGenerator<Uint8Array> {
    let seen: number | null = pulse.sequence()
    while (seen !== null) {
      yield new TextEncoder().encode(`${JSON.stringify({ sequence: seen, data: options.data() })}\n`)
      seen = await pulse.after(seen, signal)
    }
  }

  const stream = (arrived: Arrived): Served => {
    const caller = callerOf(arrived)
    if (caller === null) return unheld()
    if (caller.kind !== "app") return refusedWith("unauthorized", "the data stream is the app's, with its own credential")
    return { kind: "lines", status: 200, headers: [["content-type", "application/x-ndjson"]], lines: lines(AbortSignal.any([arrived.signal, closing])) }
  }

  const mcp = async (arrived: Arrived): Promise<Served> => {
    const caller = callerOf(arrived)
    if (caller === null) return unheld()
    if (caller.kind !== "tendy") return refusedWith("unauthorized", "Tend's MCP endpoint speaks only for a Tendy, by the credential its run was given")
    const reply = await mcpMessage(options.mcp, caller.tendy, new TextDecoder().decode(arrived.body), arrived.signal)
    if (reply.kind === "accepted") return { kind: "whole", status: 202, headers: [], body: new Uint8Array() }
    return whole(200, reply.message)
  }

  return async (arrived) => {
    const { method, path } = arrived
    if (method === "GET" && path === "/v1/health") return whole(200, health)
    if (method === "POST" && path.startsWith(RPC)) return rpc(arrived, path.slice(RPC.length))
    if (method === "GET" && path === "/v1/data/stream") return stream(arrived)
    if (method === "POST" && path === "/v1/mcp") return mcp(arrived)
    return refusedWith("unknown", `nothing is served at ${method} ${path}`)
  }
}
