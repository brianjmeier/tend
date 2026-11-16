import { describe, expect, test } from "bun:test"

import { BuildId, TendyId, type Json, type WorkState } from "../../../../packages/protocol/src/index"
import { done } from "../../../../packages/tend/src/answers"
import { CallName } from "../../../../packages/tend/src/ids"
import type { Data } from "../../../../packages/view/src/index"
import type { Arrived, Served } from "../../../../packages/world/src/index"
import { procedure, reading, serve, type Read } from "./index"
import { pulse } from "./pulse"

const APP = "app-credential"
const TENDY_TOKEN = "tendy-credential"
const BUILDER = TendyId.spelled("t-builder")
const GONE = TendyId.spelled("t-gone")
const AWAY = TendyId.spelled("t-away")

const DATA: Data = { roles: [], tendies: [], asks: [], drawn: [], pages: [], threads: [], published: [] }

const made = () => {
  const changes = pulse()
  const closing = new AbortController()
  const calls: string[] = []
  const signals: AbortSignal[] = []
  const door = serve({
    held: (_name, work) => work(),
    health: { status: "ready", instance: "instance-1", build: BuildId.spelled("next-7"), startedAt: "2026-11-16T09:00:00.000Z" },
    app: APP,
    holder: (credential) => (credential === TENDY_TOKEN ? BUILDER : null),
    procedures: [
      procedure("roles.list", "app", async () => []),
      reading("tendies.state", "app", async (input): Promise<Read<WorkState>> => {
        if (input.tendy === BUILDER) return { kind: "read", answer: { kind: "idle" } }
        if (input.tendy === AWAY) return { kind: "refused", error: "machine", why: "the link to devbox is down, so tendies.state got no answer" }
        return input.tendy === GONE ? { kind: "refused", error: "gone", why: "builder 2 has ended" } : { kind: "refused", error: "unknown", why: `no Tendy ${input.tendy} is on the roster` }
      }),
      procedure("tools.call", "tendy", async (input, as, signal) => {
        signals.push(signal)
        calls.push(`${as.kind === "tendy" ? as.tendy : "app"} ${input.call}`)
        return done("items", ["jam"])
      }),
    ],
    mcp: {
      list: async () => [{ call: CallName.spelled("shelf.put"), mcp: "shelf_put", says: "Puts an item on the shelf.", input: { type: "object", properties: {}, required: [], additionalProperties: false } as never }],
      call: async (tendy, call, input, signal) => {
        signals.push(signal)
        calls.push(`${tendy} ${call} ${JSON.stringify(input)}`)
        return done("items", ["jam"])
      },
    },
    data: () => DATA,
    pulse: changes,
    closing: closing.signal,
  })
  return { door, changes, closing, calls, signals }
}

const arrived = (method: string, path: string, credential: string | null, body: string): Arrived => ({
  method,
  path,
  headers: credential === null ? [] : [["authorization", `Bearer ${credential}`]],
  body: new TextEncoder().encode(body),
  signal: new AbortController().signal,
})

const read = (served: Served): { readonly status: number; readonly body: Json } => {
  if (served.kind !== "whole") throw new Error("a whole answer was expected")
  const text = new TextDecoder().decode(served.body)
  return { status: served.status, body: text === "" ? null : JSON.parse(text) }
}

const mcp = (message: Json) => JSON.stringify({ jsonrpc: "2.0", ...(message as object) })

describe("the door", () => {
  test("answers health to anyone, naming its build and when it began to listen, and nothing at a route it does not serve", async () => {
    const { door } = made()
    expect([read(await door(arrived("GET", "/v1/health", null, ""))), read(await door(arrived("GET", "/v1/nothing", APP, ""))).status]).toEqual([{ status: 200, body: { status: "ready", instance: "instance-1", build: "next-7", startedAt: "2026-11-16T09:00:00.000Z" } }, 404])
  })

  test("refuses a call with no credential or one it did not draw, and a Tendy's credential on the app's procedures", async () => {
    const { door } = made()
    const answers = await Promise.all([
      door(arrived("POST", "/v1/rpc/roles.list", null, "{}")),
      door(arrived("POST", "/v1/rpc/roles.list", "made-up", "{}")),
      door(arrived("POST", "/v1/rpc/roles.list", TENDY_TOKEN, "{}")),
      door(arrived("POST", "/v1/rpc/tools.call", APP, '{"call":"shelf.peek","input":{}}')),
      door(arrived("GET", "/v1/data/stream", TENDY_TOKEN, "")),
      door(arrived("POST", "/v1/mcp", APP, mcp({ id: 1, method: "ping" }))),
    ])
    expect(answers.map((one) => read(one).status)).toEqual([401, 401, 401, 401, 401, 401])
    expect(read(answers[0]!).body).toEqual({ error: { kind: "unauthorized", why: "no credential, or one this daemon did not draw" } })
  })

  test("decodes at the door: a body that is not JSON or not the procedure's input is refused before anything runs", async () => {
    const { door, calls } = made()
    const answers = await Promise.all([
      door(arrived("POST", "/v1/rpc/tools.call", TENDY_TOKEN, "not json")),
      door(arrived("POST", "/v1/rpc/tools.call", TENDY_TOKEN, '{"call":3,"input":{}}')),
      door(arrived("POST", "/v1/rpc/no.such", APP, "{}")),
      door(arrived("POST", "/v1/rpc/asks.list", APP, "{}")),
    ])
    expect(answers.map((one) => [read(one).status, (read(one).body as { error: { kind: string } }).error.kind])).toEqual([
      [400, "invalid"],
      [400, "invalid"],
      [404, "unknown"],
      [404, "unwired"],
    ])
    expect(calls).toEqual([])
  })

  test("a procedure answers its value as its caller", async () => {
    const { door, calls } = made()
    const answer = read(await door(arrived("POST", "/v1/rpc/tools.call", TENDY_TOKEN, '{"call":"shelf.peek","input":{}}')))
    expect([answer, calls]).toEqual([{ status: 200, body: { kind: "done", done: { items: ["jam"] } } }, [`${BUILDER} shelf.peek`]])
  })

  test("a read answers what it found, and says in an error frame that what was asked about is unknown, gone, or on a machine that did not answer", async () => {
    const { door } = made()
    const ask = async (tendy: string) => read(await door(arrived("POST", "/v1/rpc/tendies.state", APP, JSON.stringify({ tendy }))))
    expect([await ask(BUILDER), await ask(GONE), await ask(AWAY), await ask("t-nobody")]).toEqual([
      { status: 200, body: { kind: "idle" } },
      { status: 410, body: { error: { kind: "gone", why: "builder 2 has ended" } } },
      { status: 503, body: { error: { kind: "machine", why: "the link to devbox is down, so tendies.state got no answer" } } },
      { status: 404, body: { error: { kind: "unknown", why: "no Tendy t-nobody is on the roster" } } },
    ])
  })

  test("a request the caller drops cancels the call it made, through a procedure and through the MCP door", async () => {
    const { door, signals } = made()
    const dropped = [new AbortController(), new AbortController()]
    await door({ ...arrived("POST", "/v1/rpc/tools.call", TENDY_TOKEN, JSON.stringify({ call: "shelf.peek", input: {} })), signal: dropped[0]!.signal })
    await door({ ...arrived("POST", "/v1/mcp", TENDY_TOKEN, mcp({ id: 2, method: "tools/call", params: { name: "shelf_put", arguments: {} } })), signal: dropped[1]!.signal })
    const before = signals.map((signal) => signal.aborted)
    dropped.forEach((one) => one.abort())
    expect([before, signals.map((signal) => signal.aborted)]).toEqual([[false, false], [true, true]])
  })

  test("speaks MCP for a Tendy: a notification is accepted, its tools are listed and a call is mapped back from the listing", async () => {
    const { door, calls } = made()
    const notified = await door(arrived("POST", "/v1/mcp", TENDY_TOKEN, mcp({ method: "notifications/initialized" })))
    const listed = read(await door(arrived("POST", "/v1/mcp", TENDY_TOKEN, mcp({ id: 1, method: "tools/list" }))))
    const called = read(await door(arrived("POST", "/v1/mcp", TENDY_TOKEN, mcp({ id: 2, method: "tools/call", params: { name: "shelf_put", arguments: { item: "jam" } } }))))
    const stranger = read(await door(arrived("POST", "/v1/mcp", TENDY_TOKEN, mcp({ id: 3, method: "tools/call", params: { name: "shelf_burn", arguments: {} } }))))
    expect(read(notified).status).toBe(202)
    expect((listed.body as { result: { tools: { name: string }[] } }).result.tools.map((tool) => tool.name)).toEqual(["shelf_put"])
    expect(called.body).toEqual({
      jsonrpc: "2.0",
      id: 2,
      result: { content: [{ type: "text", text: JSON.stringify({ kind: "done", done: { items: ["jam"] } }) }], structuredContent: { kind: "done", done: { items: ["jam"] } }, isError: false },
    })
    expect([(stranger.body as { result: { isError: boolean } }).result.isError, calls]).toEqual([true, [`${BUILDER} shelf.put {"item":"jam"}`]])
  })

  test("streams the whole data once at the start and again on every change, and ends when the door closes", async () => {
    const { door, changes, closing } = made()
    const served = await door(arrived("GET", "/v1/data/stream", APP, ""))
    if (served.kind !== "lines") throw new Error("a stream was expected")
    const reading = served.lines[Symbol.asyncIterator]()
    const first = await reading.next()
    changes.touch()
    const second = await reading.next()
    closing.abort()
    const last = await reading.next()
    const lineOf = (chunk: IteratorResult<Uint8Array>) => JSON.parse(new TextDecoder().decode(chunk.value as Uint8Array))
    expect([lineOf(first), lineOf(second).sequence, last.done]).toEqual([{ sequence: 0, data: DATA }, 1, true])
  })
})
