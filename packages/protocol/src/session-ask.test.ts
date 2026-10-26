import { expect, test } from "bun:test"

import { decodeSessionAsks } from "./session-ask"

const refuse = (detail: string): never => {
  throw new Error(detail)
}

const stored = {
  id: "ask:1",
  askedAt: "2026-10-26T14:00:00.000Z",
  raisedBy: { kind: "agent" },
  context: "Writing the spec for R-129",
  questions: [{ question: "Which hours?", options: [], answer: { kind: "words" } }],
  wait: { waits: false, assumption: "9 to 6, SF time" },
  answer: null,
}

test("an ask decodes the work that relies on its assumption", () => {
  expect(decodeSessionAsks([{ ...stored, reliesOn: ["slice 2", "PR #12"] }], "asks", refuse)[0]!.reliesOn).toEqual(["slice 2", "PR #12"])
})

test("an ask stored before reliesOn decodes without it", () => {
  expect("reliesOn" in decodeSessionAsks([stored], "asks", refuse)[0]!).toBe(false)
})

test("reliesOn that is not a list of words is refused", () => {
  expect(() => decodeSessionAsks([{ ...stored, reliesOn: "slice 2" }], "asks", refuse)).toThrow("asks[0].reliesOn must be an array")
  expect(() => decodeSessionAsks([{ ...stored, reliesOn: [""] }], "asks", refuse)).toThrow("asks[0].reliesOn[0]")
})
