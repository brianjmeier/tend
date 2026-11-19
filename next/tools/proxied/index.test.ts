import { describe, expect, test } from "bun:test"

import { defineRole, done, refused, type Answer, type Hand, type Json, type ProxiedAsk } from "tend"
import { garden } from "tend/testing"

import proxied from "./index"

const role = (id: string, tools: readonly string[]) =>
  defineRole({ id, tools, listens: [], skills: [], settings: [], secrets: [], template: "garden", helpers: [], worksIn: { kind: "folder" } })

type Seen = { readonly asked: ProxiedAsk; readonly by: Hand }

const planted = () => {
  const g = garden({ tools: [proxied], roles: [role("prober", ["proxied.search", "proxied.describe", "proxied.call"]), role("narrow", ["proxied.call@notes.run_query"]), role("blind", [])] })
  const seen: Seen[] = []
  g.proxy(async (asked, by) => {
    seen.push({ asked, by })
    if (asked.kind === "call") return done("proxiedResult", { content: [{ type: "text", text: "rows" }], isError: false })
    return done("found", { tools: [], unavailable: [] })
  })
  return { g, seen }
}

const whyOf = (answer: Answer): string => (answer.kind === "refused" ? answer.refusal.why : answer.kind)

describe("proxied", () => {
  test("search, describe and call each reach the machine's proxy as the caller, and the call's arguments are read from their JSON text", async () => {
    const { g, seen } = planted()
    const prober = g.wear("prober")
    await prober.call("proxied.search", { query: "notes query" })
    await prober.call("proxied.describe", { name: "notes.run_query" })
    const called = await prober.call("proxied.call", { target: "notes.run_query", arguments: '{"dataset":"prod"}' })
    expect(called).toEqual(done("proxiedResult", { content: [{ type: "text", text: "rows" }], isError: false }))
    expect(seen).toEqual([
      { asked: { kind: "search", query: "notes query" }, by: prober.caller.who },
      { asked: { kind: "describe", name: "notes.run_query" }, by: prober.caller.who },
      { asked: { kind: "call", name: "notes.run_query", arguments: { dataset: "prod" } }, by: prober.caller.who },
    ] as never)
  })

  test("arguments that are not JSON text are refused before the proxy is asked", async () => {
    const { g, seen } = planted()
    const answer = await g.wear("prober").call("proxied.call", { target: "notes.run_query", arguments: "{dataset" })
    expect([answer.kind === "refused" ? answer.refusal.kind.kind : answer.kind, whyOf(answer).startsWith("the arguments of notes.run_query are a JSON object written out as text, and these do not read:"), seen]).toEqual(["invalid", true, []])
  })

  test("a role narrowed to one <server>.<tool> calls that tool alone, and a role picking nothing proxied is refused", async () => {
    const { g, seen } = planted()
    const narrow = g.wear("narrow")
    const own = await narrow.call("proxied.call", { target: "notes.run_query", arguments: "{}" })
    const other = await narrow.call("proxied.call", { target: "notes.list_boards", arguments: "{}" })
    const search = await narrow.call("proxied.search", { query: "" })
    const blind = await g.wear("blind").call("proxied.search", { query: "" })
    expect([own.kind, whyOf(other), search.kind, blind.kind]).toEqual(["done", "narrow picks proxied.call for notes.run_query alone, and this call's target is not one of them", "refused", "refused"])
    expect(seen.map((one) => one.asked)).toEqual([{ kind: "call", name: "notes.run_query", arguments: {} }] as never)
  })

  test("a refusal from the proxy is handed back as it came", async () => {
    const g = garden({ tools: [proxied], roles: [role("prober", ["proxied.call"])] })
    const signedOut = refused("unreachable", 'The proxied server "notes" is signed out on mac: sign in under Proxied servers in mac\'s settings.')
    g.proxy(async () => signedOut)
    const answer: Json = (await g.wear("prober").call("proxied.call", { target: "notes.run_query", arguments: "{}" })) as unknown as Json
    expect(answer).toEqual(signedOut as unknown as Json)
  })
})
