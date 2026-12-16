import { expect, test } from "bun:test"

import { decodeWith } from "./decode"
import { workState, type WorkState } from "./state"
import { workWords } from "./work-words"

test("one sentence says what a Tendy does, waits for or owes, from the state its row, its peers and the phone all read", () => {
  const states: readonly WorkState[] = [
    { kind: "working", verb: "reading" },
    { kind: "waits", forStep: "Fern" },
    { kind: "missed", owedTo: "Juniper" },
    { kind: "missed", owedTo: null },
    { kind: "stalled", silentFor: 18 * 60_000 },
    { kind: "idle" },
  ]
  expect(states.map(workWords)).toEqual([
    "working",
    "waits for Fern",
    "Stalled · No result for Juniper after a reminder",
    "Stalled · No result after a reminder",
    "silent 18 min",
    "idle",
  ])
})

test("a missed result travels on the wire with the name of the Tendy it is owed to, or none", () => {
  const read = (json: unknown) => decodeWith(workState, json)
  expect([read({ kind: "missed", owedTo: "Juniper" }), read({ kind: "missed", owedTo: null })]).toEqual([
    { kind: "decoded", value: { kind: "missed", owedTo: "Juniper" } },
    { kind: "decoded", value: { kind: "missed", owedTo: null } },
  ])
})
