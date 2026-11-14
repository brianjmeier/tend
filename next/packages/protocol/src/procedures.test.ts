import { describe, expect, test } from "bun:test"

import { decodeWith } from "./decode"
import { PROCEDURES } from "./procedures"

const decodes = (decoded: { readonly kind: string }): boolean => decoded.kind === "decoded"

const region = {
  id: "running",
  title: null,
  area: { column: 1, row: 2, columns: 12, rows: 1 },
  component: "always-running",
  source: { name: "garden.running", params: {} },
}

describe("the procedures the acceptance run drives", () => {
  test("a Tendy is spawned with a role in a garden, and the answer names the Tendy it started or why it did not", () => {
    const spawn = PROCEDURES["sessions.spawn"]
    expect(decodes(decodeWith(spawn.input, { role: "builder", garden: "payments", brief: "Go." }))).toBe(true)
    expect(decodes(decodeWith(spawn.input, { role: "builder", garden: "payments", brief: "Go.", machine: "devbox" }))).toBe(false)
    expect(decodes(decodeWith(spawn.answer, { kind: "spawned", session: "s-1" }))).toBe(true)
    expect(decodes(decodeWith(spawn.answer, { kind: "refused", refusal: { kind: { kind: "denied" }, why: "no such role" } }))).toBe(true)
    expect(decodes(decodeWith(spawn.answer, { kind: "spawned" }))).toBe(false)
  })

  test("the person's words reach a Tendy by the Tendy alone", () => {
    const say = PROCEDURES["sessions.say"]
    expect(decodes(decodeWith(say.input, { session: "s-1", words: "hello" }))).toBe(true)
    expect(decodes(decodeWith(say.input, { session: "s-1", words: "hello", machine: "devbox" }))).toBe(false)
  })

  test("a transcript row is the person's words, the agent's words, a tool call or a letter, and nothing else", () => {
    const rows = PROCEDURES["sessions.transcript"].answer
    expect(decodes(decodeWith(rows, [{ kind: "tool", tool: "crew.mail", outcome: "blocked" }]))).toBe(true)
    expect(decodes(decodeWith(rows, [{ kind: "tool", tool: "crew.mail", outcome: "maybe" }]))).toBe(false)
    expect(decodes(decodeWith(rows, [{ kind: "mail", from: { kind: "person" }, words: "hi" }]))).toBe(true)
    expect(decodes(decodeWith(rows, [{ kind: "thinking", words: "hm" }]))).toBe(false)
  })

  test("a tool call names the tool and its input; who calls is the caller, not a field", () => {
    const call = PROCEDURES["tools.call"].input
    expect(decodes(decodeWith(call, { tool: "shelf.put", input: { item: "jam" } }))).toBe(true)
    expect(decodes(decodeWith(call, { tool: "shelf.put", input: { item: "jam" }, as: { kind: "person" } }))).toBe(false)
  })

  test("a board proposal carries one edit the template takes, and keeping one names it", () => {
    const propose = PROCEDURES["boards.propose"]
    expect(decodes(decodeWith(propose.input, { board: { kind: "home" }, edit: { kind: "add", region } }))).toBe(true)
    expect(decodes(decodeWith(propose.input, { board: { kind: "home" }, edit: { kind: "add", region: { ...region, component: "chart" } } }))).toBe(false)
    expect(decodes(decodeWith(propose.input, { board: { kind: "home" }, edit: { kind: "paint", region: "running" } }))).toBe(false)
    expect(decodes(decodeWith(propose.answer, { kind: "refused", reasons: ["The board already holds 24 waiting proposals."] }))).toBe(true)
    expect(decodes(decodeWith(PROCEDURES["boards.keep"].input, { board: { kind: "home" }, proposal: "proposal-1" }))).toBe(true)
    expect(decodes(decodeWith(PROCEDURES["boards.keep"].answer, { kind: "kept" }))).toBe(true)
  })

  test("a Tendy takes another role by naming it", () => {
    const take = PROCEDURES["sessions.takeRole"].input
    expect(decodes(decodeWith(take, { session: "s-1", role: "fixer" }))).toBe(true)
    expect(decodes(decodeWith(take, { session: "s-1", role: "fixer", keep: true }))).toBe(false)
  })
})
