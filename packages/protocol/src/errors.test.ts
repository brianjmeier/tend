import { describe, expect, test } from "bun:test"

import { messageOf, speakably, throwFailures } from "./errors"

describe("errors", () => {
  test("speakably throws the sentence as an Error", () => {
    expect(() => speakably("No.")).toThrow(new Error("No."))
  })

  test("messageOf reads an Error's message and stringifies anything else", () => {
    expect(messageOf(new Error("boom"))).toBe("boom")
    expect(messageOf(7)).toBe("7")
  })

  test("throwFailures throws one as itself and many as an AggregateError headed by the first", () => {
    const one = new Error("one")
    expect(() => throwFailures([one], "fallback")).toThrow(one)
    const caught = (() => { try { throwFailures([one, new Error("two")], "fallback") } catch (error) { return error } })()
    expect(caught).toBeInstanceOf(AggregateError)
    expect((caught as AggregateError).message).toBe("one")
    const anonymous = (() => { try { throwFailures(["x", "y"], "fallback") } catch (error) { return error } })()
    expect((anonymous as AggregateError).message).toBe("fallback")
  })
})
