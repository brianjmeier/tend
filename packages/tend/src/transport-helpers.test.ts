
import { describe, expect, test } from "bun:test"

import type { ConversationAnswer, ConversationAskRequest } from "./index"
import { elicitationAsk, elicitationResult, partialJsonOf, selectOf, type Elicitation } from "./transport-helpers"

describe("a JSON text read while it is still being written", () => {
  test("a string being written reads as far as it stands", () => {
    expect(partialJsonOf('{"code": "const a = 1;\\nreturn a')).toEqual({ code: "const a = 1;\nreturn a" })
    expect(partialJsonOf('{"code": "a\\')).toEqual({ code: "a" })
    expect(partialJsonOf('{"code": "a\\u00')).toEqual({ code: "a" })
    expect(partialJsonOf('{"code": "a\\\\')).toEqual({ code: "a\\" })
    expect(partialJsonOf('{"code": "a\\u0041b')).toEqual({ code: "aAb" })
    expect(partialJsonOf('{"code": "say \\"hi\\" then')).toEqual({ code: 'say "hi" then' })
  })

  test("complete members stay, and a member not yet readable is left out", () => {
    expect(partialJsonOf('{"a": 1, "b": tru')).toEqual({ a: 1 })
    expect(partialJsonOf('{"a": [1, {"b": "x"}], "c"')).toEqual({ a: [1, { b: "x" }] })
    expect(partialJsonOf('{"a": {"b": 1}')).toEqual({ a: { b: 1 } })
    expect(partialJsonOf('{"a": ')).toEqual({})
    expect(partialJsonOf('{"co')).toEqual({})
    expect(partialJsonOf('[1, {')).toEqual([1, {}])
  })

  test("a whole text is its value, and nothing readable is undefined", () => {
    expect(partialJsonOf('{"code": "x"}')).toEqual({ code: "x" })
    expect(partialJsonOf("")).toBeUndefined()
    expect(partialJsonOf("tru")).toBeUndefined()
  })
})

const form = (properties: Record<string, unknown>, required: readonly string[] = []): Elicitation => ({
  requestId: "7",
  server: "tracker",
  message: "Tell the tracker.",
  mode: "form",
  form: true,
  schema: { type: "object", properties, required },
  detail: { id: 7 },
})

const answer = (ask: ConversationAskRequest, given: ConversationAnswer) => elicitationResult(given, ask.detail)

describe("an elicitation form is a Tend ask, field by field", () => {
  test("a required text field refuses a blank answer; an optional one leaves its key out", () => {
    const ask = elicitationAsk(form({ title: { type: "string", title: "Title" }, note: { type: "string", description: "Anything else." } }, ["title"]))
    expect(ask).toMatchObject({ kind: "questions", title: "tracker asks", message: "Tell the tracker.", questions: [
      { id: "title", kind: "text", title: "Title", message: "Title" },
      { id: "note", kind: "text", title: "note", message: "Anything else.", placeholder: "Optional" },
    ] })
    expect(ask.detail).toMatchObject({ id: 7 })
    const words = (title: string, note: string): ConversationAnswer => ({ kind: "answers", answers: [
      { questionId: "title", answer: { kind: "text", text: title } },
      { questionId: "note", answer: { kind: "text", text: note } },
    ] })
    expect(answer(ask, words("Crash", ""))).toEqual({ action: "accept", content: { title: "Crash" } })
    expect(answer(ask, words("Crash", "on save"))).toEqual({ action: "accept", content: { title: "Crash", note: "on save" } })
    expect(() => answer(ask, words("", "on save"))).toThrow('The field "title" is required.')
  })

  test("enums take their exact values under their labels — oneOf titles, legacy enumNames, or the value itself", () => {
    const legacy = elicitationAsk(form({ size: { type: "string", enum: ["s", "l"], enumNames: ["Small", "Large"] } }))
    expect(legacy).toMatchObject({ kind: "select", options: [{ value: "s", label: "Small" }, { value: "l", label: "Large" }] })
    expect(answer(legacy, { kind: "choice", value: "l" })).toEqual({ action: "accept", content: { size: "l" } })
    expect(() => answer(legacy, { kind: "choice", value: "Large" })).toThrow("takes one of its options")
    const many = elicitationAsk(form({ tags: { type: "array", items: { type: "string", enum: ["a", "b"] } } }))
    expect(many).toMatchObject({ kind: "select", multiple: true, options: [{ value: "a", label: "a" }, { value: "b", label: "b" }] })
    expect(answer(many, { kind: "choices", values: ["b"] })).toEqual({ action: "accept", content: { tags: ["b"] } })
  })

  test("a boolean is Yes or No; a number or an integer is words that must read as one", () => {
    const flag = elicitationAsk(form({ ok: { type: "boolean" } }))
    expect(flag.options).toEqual([{ value: "true", label: "Yes" }, { value: "false", label: "No" }])
    expect(answer(flag, { kind: "choice", value: "false" })).toEqual({ action: "accept", content: { ok: false } })
    const count = elicitationAsk(form({ n: { type: "integer" } }, ["n"]))
    expect(count).toMatchObject({ kind: "text", placeholder: "A whole number" })
    expect(answer(count, { kind: "text", text: " 3 " })).toEqual({ action: "accept", content: { n: 3 } })
    expect(() => answer(count, { kind: "text", text: "3.5" })).toThrow('The field "n" takes a whole number, not "3.5".')
    expect(() => answer(count, { kind: "text", text: "" })).toThrow('The field "n" is required.')
    const ratio = elicitationAsk(form({ r: { type: "number" } }))
    expect(answer(ratio, { kind: "text", text: "0.25" })).toEqual({ action: "accept", content: { r: 0.25 } })
    expect(() => answer(ratio, { kind: "text", text: "a quarter" })).toThrow('The field "r" takes a number, not "a quarter".')
  })

  test("a form with no fields is a confirmation: accept carries empty content, decline declines", () => {
    const confirm = elicitationAsk(form({}))
    expect(confirm).toMatchObject({ kind: "permission", options: [{ value: "accept", label: "Accept" }, { value: "decline", label: "Decline" }] })
    expect(answer(confirm, { kind: "choice", value: "accept" })).toEqual({ action: "accept", content: {} })
    expect(answer(confirm, { kind: "choice", value: "decline" })).toEqual({ action: "decline" })
  })

  test("every schema name is its own key, __proto__ included", () => {
    const ask = elicitationAsk(form({ ["__proto__"]: { type: "string" }, other: { type: "string" } }))
    const result = answer(ask, { kind: "answers", answers: [
      { questionId: "__proto__", answer: { kind: "text", text: "first" } },
      { questionId: "other", answer: { kind: "text", text: "second" } },
    ] })
    expect(Object.keys(result.content!).sort()).toEqual(["__proto__", "other"])
    expect(JSON.stringify(result.content)).toBe('{"__proto__":"first","other":"second"}')
  })

  test("a whole cancel is cancel; a group must answer every field once", () => {
    const ask = elicitationAsk(form({ a: { type: "string" }, b: { type: "string" } }))
    expect(answer(ask, { kind: "cancelled" })).toEqual({ action: "cancel" })
    expect(() => answer(ask, { kind: "answers", answers: [{ questionId: "a", answer: { kind: "text", text: "x" } }] })).toThrow("every one of its fields")
    expect(() => answer(ask, { kind: "text", text: "x" })).toThrow("answer each one")
    expect(() => elicitationResult({ kind: "cancelled" }, { id: 7 })).toThrow("was not remembered")
  })
})

describe("what Tend cannot render is still the person's to answer", () => {
  test("a nested object, an unknown type or a malformed enum makes the whole form a decline-only card with the server's words", () => {
    for (const property of [{ type: "object", properties: {} }, { type: "date" }, { type: "string", enum: [1, 2] }, "not a schema"]) {
      const ask = elicitationAsk(form({ when: property }))
      expect(ask.kind).toBe("permission")
      expect(ask.message).toStartWith("Tell the tracker.\n\nTend cannot show this request's form")
      expect(ask.options).toEqual([{ value: "decline", label: "Decline" }])
      expect(answer(ask, { kind: "choice", value: "decline" })).toEqual({ action: "decline" })
      expect(answer(ask, { kind: "cancelled" })).toEqual({ action: "cancel" })
    }
  })

  test("a URL mode without an address is asked the same way; with one, the address is carried to open on a press", () => {
    const bare = elicitationAsk({ ...form({}), mode: "url", form: false })
    expect(bare.options).toEqual([{ value: "decline", label: "Decline" }])
    const url = elicitationAsk({ ...form({}), mode: "url", form: false, url: "https://tracker.example/x" })
    expect(url).toMatchObject({ kind: "permission", open: "https://tracker.example/x" })
    expect(answer(url, { kind: "choice", value: "accept" })).toEqual({ action: "accept" })
  })
})

describe("a transcript read in pages", () => {
  const rowsCounted = () => {
    let decodes = 0
    const rowsOf = (lines: readonly unknown[]) => {
      decodes += 1
      return lines.map((line, index) => ({ item: { kind: "note", text: String(line) } as never, cursor: `c${index}` }))
    }
    return { select: selectOf(rowsOf), decodes: () => decodes }
  }

  test("paging through one read decodes its lines once, and the pages join to every row", () => {
    const { select, decodes } = rowsCounted()
    const lines = Array.from({ length: 25 }, (_, index) => index)
    const cursors: string[] = []
    let cursor: string | undefined
    for (;;) {
      const page = select(lines, { ...(cursor === undefined ? {} : { cursor }), limit: 10 })
      cursors.push(...page.items.map((_, index) => `${cursor ?? ""}+${index}`))
      if (page.next === undefined) break
      cursor = page.next
    }
    expect(cursors).toHaveLength(25)
    expect(decodes()).toBe(1)
  })

  test("another read, or lines that grew, decode afresh", () => {
    const { select, decodes } = rowsCounted()
    const lines = [1, 2, 3]
    expect(select(lines, { limit: 10 }).items).toHaveLength(3)
    lines.push(4)
    expect(select(lines, { limit: 10 }).items).toHaveLength(4)
    expect(select([5], { limit: 10 }).items).toHaveLength(1)
    expect(decodes()).toBe(3)
  })
})
