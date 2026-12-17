import { expect, test } from "bun:test"

import { decodeWith } from "./decode"
import { workState, type WorkState } from "./state"
import { workWords } from "./work-words"

const AT = "2026-12-17T09:00:00.000Z"

const IDLE_AGAIN = "it went idle again with no result after its reminder"

test("one sentence says what a Tendy does, waits for or owes, from the state its row, its peers and the phone all read", () => {
  const states: readonly WorkState[] = [
    { kind: "working", verb: "reading" },
    { kind: "waits", forStep: "Fern" },
    { kind: "missed", owes: "garden.leaveResult", owedTo: "Juniper", failure: IDLE_AGAIN, at: AT },
    { kind: "missed", owes: "review.post", owedTo: null, failure: "its reminder could not be delivered: the mail was refused", at: AT },
    { kind: "stalled", silentFor: 18 * 60_000 },
    { kind: "idle" },
  ]
  expect(states.map(workWords)).toEqual([
    "working",
    "waits for Fern",
    `Stalled · owes garden.leaveResult to Juniper · ${IDLE_AGAIN}`,
    "Stalled · owes review.post · its reminder could not be delivered: the mail was refused",
    "silent 18 min",
    "idle",
  ])
})

test("a missed result travels on the wire with what is owed, to whom or nobody, why it stalled and when", () => {
  const read = (json: unknown) => decodeWith(workState, json)
  const owed: WorkState = { kind: "missed", owes: "build.handIn or build.stop", owedTo: "Juniper", failure: IDLE_AGAIN, at: AT }
  expect([read(owed), read({ ...owed, owedTo: null }), read({ kind: "missed", owedTo: "Juniper" }).kind]).toEqual([
    { kind: "decoded", value: owed },
    { kind: "decoded", value: { ...owed, owedTo: null } },
    "refused",
  ])
})
