import { describe, expect, test } from "bun:test"

import { decodeConversationProgress, turnOfRow } from "./conversation-wire"
import type { SentTurn } from "./conversation-pages"

const refuse = (detail: string): never => {
  throw new Error(detail)
}

const said = (text: string) => ({ role: "user" as const, parts: [{ kind: "text" as const, text }] })

const turn: SentTurn = {
  words: "soften 2",
  blocks: [{ name: "selection", text: "[tend selection]\nrow 3" }],
  board: { kind: "file" },
  files: [{ name: "notes.txt" }],
}

describe("a row's sent turn", () => {
  test("travels with its item and reads back whole", () => {
    const event = decodeConversationProgress({ kind: "item", item: said("soften 2\n\n[tend selection]\nrow 3"), turn }, "event", refuse)
    expect(event.kind === "item" ? turnOfRow(event) : undefined).toEqual(turn)
  })

  test("a malformed turn is refused where it stands", () => {
    expect(() => decodeConversationProgress({ kind: "item", item: said("x"), turn: { ...turn, board: { kind: "inline" } } }, "event", refuse)).toThrow("event.turn.board is missing")
    expect(() => decodeConversationProgress({ kind: "item", item: said("x"), turn: { ...turn, extra: 1 } }, "event", refuse)).toThrow("event.turn")
  })

  test("a row recorded before Tend kept turns comes apart from its text", () => {
    expect(turnOfRow({ item: said("look\n\n[tend selection]\nrow 3") })).toEqual({
      words: "look",
      blocks: [{ name: "selection", text: "[tend selection]\nrow 3" }],
      board: null,
      files: [],
    })
  })
})
