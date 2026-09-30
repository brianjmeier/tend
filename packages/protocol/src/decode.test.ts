import { describe, expect, test } from "bun:test"

import { decodeSessionRefs, decoderWith, expectExactRecord, expectKeys, expectNonNegativeInteger, expectOneOf, type Refuse } from "./decode"

class Refusal extends Error {}
const refuse: Refuse = (detail) => { throw new Refusal(detail) }

describe("decode primitives", () => {
  test("exact keys: an unknown key and a missing key are named", () => {
    expect(() => expectKeys({ a: 1, z: 2 }, ["a"], [], "row", refuse)).toThrow('row carries an unknown key "z"')
    expect(() => expectKeys({}, ["a"], [], "row", refuse)).toThrow('row is missing "a"')
    expect(() => expectKeys({ a: 1, b: 2 }, ["a"], ["b"], "row", refuse)).not.toThrow()
    expect(expectExactRecord({ a: 1 }, ["a"], "row", refuse)).toEqual({ a: 1 })
    expect(() => expectExactRecord([], ["a"], "row", refuse)).toThrow("row must be an object")
  })

  test("numbers and words refuse with the caller's own refusal", () => {
    expect(() => expectNonNegativeInteger(-1, "n", refuse)).toThrow(Refusal)
    expect(() => expectNonNegativeInteger(1.5, "n", refuse)).toThrow("n must be a non-negative integer")
    expect(expectNonNegativeInteger(0, "n", refuse)).toBe(0)
    expect(expectOneOf("ready", ["ready", "starting"], "status", refuse)).toBe("ready")
    expect(() => expectOneOf("gone", ["ready"], "status", refuse)).toThrow("status is unknown")
  })

  test("decoderWith binds every primitive to one refusal", () => {
    const decode = decoderWith(refuse)
    expect(decode.expectString("x", "s")).toBe("x")
    expect(() => decode.expectBoolean("x", "b")).toThrow("b must be a boolean")
    expect(decode.expectNullableString(null, "s")).toBeNull()
    expect(() => decode.expectNonEmptyString("", "s")).toThrow("s must be a non-empty string")
    expect(() => decode.expectSafeInteger(2 ** 60, "i")).toThrow("i must be an integer")
  })
})

describe("a session's refs on the wire", () => {
  test("a ref is its kind and id, a url and a target when carried, and nothing else", () => {
    const onTicket = { kind: "ticket", id: "TEN-12", url: "https://linear.app/t/TEN-12", target: { station: "backlog", desk: "TEN-12" } }
    expect(decodeSessionRefs([onTicket, { kind: "pr", id: "41" }], "refs", refuse)).toEqual([onTicket, { kind: "pr", id: "41" }])
    expect(decodeSessionRefs([], "refs", refuse)).toEqual([])
    expect(() => decodeSessionRefs({ kind: "pr", id: "41" }, "refs", refuse)).toThrow("refs must be an array")
    expect(() => decodeSessionRefs([{ kind: "pr" }], "refs", refuse)).toThrow('refs[0] is missing "id"')
    expect(() => decodeSessionRefs([{ id: "41" }], "refs", refuse)).toThrow('refs[0] is missing "kind"')
    expect(() => decodeSessionRefs([{ kind: "pr", id: 41 }], "refs", refuse)).toThrow("refs[0].id must be a non-empty string")
    expect(() => decodeSessionRefs([{ kind: "pr", id: "41", note: "x" }], "refs", refuse)).toThrow('refs[0] carries an unknown key "note"')
    expect(() => decodeSessionRefs([{ kind: "pr", id: "41", url: 7 }], "refs", refuse)).toThrow("refs[0].url must be a string")
    expect(() => decodeSessionRefs([{ kind: "pr", id: "41", target: { station: "prs", desk: "41", tab: "x" } }], "refs", refuse)).toThrow('refs[0].target carries an unknown key "tab"')
    expect(() => decodeSessionRefs([{ kind: "pr", id: "41", target: { station: "prs" } }], "refs", refuse)).toThrow('refs[0].target is missing "desk"')
  })
})
