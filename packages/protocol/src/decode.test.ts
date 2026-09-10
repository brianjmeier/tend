import { describe, expect, test } from "bun:test"

import { decoderWith, expectExactRecord, expectKeys, expectNonNegativeInteger, expectOneOf, type Refuse } from "./decode"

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
