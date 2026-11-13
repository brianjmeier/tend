import { expect, test } from "bun:test"

import { askInputOf, decodeSessionAsks } from "./session-ask"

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

test("an ask decodes the thing on a canvas it is about, with or without an element", () => {
  const about = { board: "plan", shape: "doc", element: "intro" }
  expect(decodeSessionAsks([{ ...stored, about }], "asks", refuse)[0]!.about).toEqual(about)
  expect(decodeSessionAsks([{ ...stored, about: { ...about, element: null } }], "asks", refuse)[0]!.about).toEqual({ ...about, element: null })
})

test("an ask stored before about decodes without it", () => {
  expect("about" in decodeSessionAsks([stored], "asks", refuse)[0]!).toBe(false)
})

test("an about that does not name a board, a shape and an element or null is refused", () => {
  expect(() => decodeSessionAsks([{ ...stored, about: { board: "plan", shape: "doc" } }], "asks", refuse)).toThrow("asks[0].about")
  expect(() => decodeSessionAsks([{ ...stored, about: { board: "", shape: "doc", element: null } }], "asks", refuse)).toThrow("asks[0].about.board")
  expect(() => decodeSessionAsks([{ ...stored, about: { board: "plan", shape: "doc", element: null, x: 1 } }], "asks", refuse)).toThrow("asks[0].about")
})

test("an agent's ask names what it is about by board, shape and maybe element", () => {
  const input = { context: "c", questions: [{ question: "q?", options: [] }], waits: true }
  expect(askInputOf({ ...input, about: { board: "plan", shape: "doc", element: "intro" } }, refuse).about).toEqual({ board: "plan", shape: "doc", element: "intro" })
  expect(askInputOf({ ...input, about: { board: "plan", shape: "doc" } }, refuse).about).toEqual({ board: "plan", shape: "doc", element: null })
  expect(askInputOf(input, refuse).about).toBeNull()
  expect(() => askInputOf({ ...input, about: { board: "plan" } }, refuse)).toThrow("about names one of your boards and a shape on it")
  expect(() => askInputOf({ ...input, about: { board: "plan", shape: "doc", element: "#intro" } }, refuse)).toThrow("about element is an element id")
  expect(() => askInputOf({ ...input, about: { board: "plan", shape: "doc", page: 1 } }, refuse)).toThrow("about names one of your boards and a shape on it")
})
