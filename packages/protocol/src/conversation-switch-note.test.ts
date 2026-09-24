/**
 * Tend's switch note read hostile: the renderer shows each program it names
 * as its mark, model and effort, so the facts beside the words are decoded
 * exactly — a mark is path data or nothing, a name one bounded line.
 */

import { expect, test } from "bun:test"

import { decodeConversationPart } from "./conversation-wire"

const refuse = (message: string): never => {
  throw new Error(message)
}
const decode = (value: unknown) => decodeConversationPart(value, "part", refuse)

const note = {
  kind: "note",
  text: "Switched from House Agent to Claude Code. Claude Code gets this conversation's earlier history with your next message.",
  note: "system",
  switched: {
    from: { program: "house-agent", label: "House Agent", icon: "M4 4h16v16H4z", model: "Opus 5", effort: "High" },
    to: { program: "claude-code", label: "Claude Code" },
    caveats: "",
  },
}

test("a switch note's facts read exactly beside its words; a note without them reads as before", () => {
  expect(decode(note)).toEqual(note as never)
  const { switched: _switched, ...plain } = note
  expect(decode(plain)).toEqual(plain as never)
})

test("a malformed side of a switch is refused by name", () => {
  const side = (from: unknown) => () => decode({ ...note, switched: { ...note.switched, from } })
  expect(side({ program: "pi", label: "" })).toThrow("part.switched.from.label")
  expect(side({ program: "pi", label: "Pi", icon: "<svg/>" })).toThrow("part.switched.from.icon")
  expect(side({ program: "", label: "Pi" })).toThrow("part.switched.from.program")
  expect(side({ program: "pi", label: "Pi", model: 5 })).toThrow("part.switched.from.model")
  expect(side({ program: "pi", label: "Pi", colour: "red" })).toThrow("colour")
  expect(() => decode({ ...note, switched: { from: note.switched.from, to: note.switched.to } })).toThrow("caveats")
})
