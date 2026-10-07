import { expect, test } from "bun:test"
import { decodeConversationDelta } from "./conversation-wire"

const refuse = (reason: string): never => { throw new Error(reason) }

test("live argument previews cross the wire as literal incomplete values", () => {
  const delta = { part: 1, op: "open", body: { kind: "tool", callId: "cm", name: "codemode", input: { code: 'const value = "unfinished' }, inputCompleteness: "preview", state: "running" } } as const
  expect(decodeConversationDelta(delta, "delta", refuse)).toEqual(delta)
  expect(() => decodeConversationDelta({ ...delta, body: { ...delta.body, inputCompleteness: "invented" } }, "delta", refuse)).toThrow("inputCompleteness")
})

test("older complete tool calls keep their existing wire shape", () => {
  const delta = { part: 1, op: "open", body: { kind: "tool", callId: "c", name: "read", input: { path: "file.ts" }, state: "running" } } as const
  expect(decodeConversationDelta(delta, "delta", refuse)).toEqual(delta)
})
