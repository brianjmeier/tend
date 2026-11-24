import { describe, expect, test } from "bun:test"

import type { InputField, Json } from "../../protocol/src/index"
import { openFieldsOf, sentOf, type PressShown } from "./press"

const merge = (input: Json, open: readonly string[]): PressShown => ({ at: 0, label: "Merge", glyph: null, tool: "pr.merge", input, runs: { line: "Runs pr.merge", whole: null }, open })

const TAKEN: readonly InputField[] = [
  { name: "pr", required: true, says: null, takes: { kind: "number" } },
  { name: "method", required: true, says: null, takes: { kind: "choice", of: ["squash", "rebase"] } },
  { name: "size", required: false, says: null, takes: { kind: "choice", of: [1, 2] } },
  { name: "note", required: false, says: null, takes: { kind: "text" } },
  { name: "draft", required: true, says: null, takes: { kind: "toggle" } },
  { name: "labels", required: false, says: null, takes: { kind: "json" } },
]

const open = ["method", "size", "note", "draft", "labels"]

const sent = (typed: Readonly<Record<string, string | boolean>>) => {
  const press = merge({ pr: 42 }, open)
  return sentOf(press, openFieldsOf(press, TAKEN), typed)
}

describe("what a press sends", () => {
  test("a press with nothing left open sends the input drawn, whole", () => {
    const press = merge({ pr: 42 }, [])
    expect(sentOf(press, openFieldsOf(press, null), {})).toEqual({ kind: "ready", input: { pr: 42 } })
  })

  test("sends the fixed part as drawn with what is typed in the open fields, each read as its field takes it", () => {
    expect(sent({ method: "rebase", size: "2", note: "ship it", draft: true, labels: '["a"]' })).toEqual({ kind: "ready", input: { pr: 42, method: "rebase", size: 2, note: "ship it", draft: true, labels: ["a"] } })
  })

  test("leaves out an optional field left empty, and sends a toggle left alone as off", () => {
    expect(sent({ method: "squash" })).toEqual({ kind: "ready", input: { pr: 42, method: "squash", draft: false } })
  })

  test("says in words what is still missing or does not read, and sends nothing", () => {
    expect([sent({}), sent({ method: "merge" }), sent({ method: "squash", labels: "[a" })]).toEqual([
      { kind: "unready", words: "Pick one for method." },
      { kind: "unready", words: "Pick one for method." },
      { kind: "unready", words: "labels takes JSON, and what is typed in it is not JSON." },
    ])
  })

  test("a field the tool does not take, or a tool not loaded, is said in words and nothing is sent", () => {
    const ghost = merge({ pr: 42 }, ["colour"])
    expect([sentOf(ghost, openFieldsOf(ghost, TAKEN), {}), sentOf(ghost, openFieldsOf(ghost, null), {})]).toEqual([
      { kind: "unready", words: "pr.merge takes no field colour, so this press cannot be sent." },
      { kind: "unready", words: "No tool pr.merge is loaded where this board runs, so this press cannot be filled in." },
    ])
  })
})
