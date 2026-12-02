import { describe, expect, test } from "bun:test"

import { gateInputRefusal, gateRefusal, liftedFrom, passedGates, withGate, withoutGate, withoutLifted } from "./named-gates"
import type { NamedGate } from "./record"
import type { Names } from "./rules"

const names: Names = (hand) => (hand === "tendy:t-1" ? "fern" : "moss")

const gate = (name: string, check: string, by: string, at: number): NamedGate => ({ name, check, by, at })

describe("named gates (39699bf6d, 2d029d9d8)", () => {
  test("a Tendy replaces only a gate it set, and its refusal names what it can do; the person replaces any", () => {
    const held = [gate("preview", "deploy", "tendy:t-1", 1)]
    expect(withGate(held, gate("preview", "e2e", "tendy:t-2", 2), false, 7, names)).toEqual({
      kind: "refused",
      why: "#7's preview gate was set by fern: only its setter replaces it, so set a gate under another name",
    })
    expect(withGate(held, gate("preview", "e2e", "tendy:t-1", 2), false, 7, names)).toEqual({ kind: "gates", gates: [gate("preview", "e2e", "tendy:t-1", 2)] })
    expect(withGate(held, gate("preview", "e2e", "tendy:t-2", 2), true, 7, names).kind).toBe("gates")
  })

  test("a gate lifts once its check passed at the head", () => {
    const held = [gate("preview", "deploy", "tendy:t-1", 1), gate("e2e", "e2e", "tendy:t-1", 1)]
    expect(passedGates(held, ["deploy", "unit"])).toEqual([gate("preview", "deploy", "tendy:t-1", 1)])
  })

  test("a gate replaced while it was checked is not lifted", () => {
    const read = [gate("preview", "deploy", "tendy:t-1", 1)]
    const replaced = [gate("preview", "deploy", "tendy:t-1", 5)]
    const after = withoutLifted(replaced, passedGates(read, ["deploy"]))
    expect([after, liftedFrom(replaced, after)]).toEqual([replaced, []])
  })

  test("lifting a gate it does not have names the ones it has", () => {
    expect(withoutGate([gate("preview", "deploy", "person", 1)], "e2e")).toEqual({ kind: "unknown", names: ["preview"] })
  })

  test("a refusal names the gate, what it waits for, that it lifts by itself when that check passes, and that lifting it by hand is the person's", () => {
    expect(gateRefusal(7, [gate("preview", "deploy", "person", 1)])).toBe(
      "#7 is gated by preview (until its deploy check passes): it stays a draft with auto-merge off, and it does not merge, until then: it lifts by itself when that check passes at the head, and lifting it by hand is the person's",
    )
    expect(gateRefusal(7, [])).toBeNull()
  })

  test("a gate takes a name and a check, each short", () => {
    expect([gateInputRefusal("", "deploy"), gateInputRefusal("preview", ""), gateInputRefusal("x".repeat(81), "deploy"), gateInputRefusal("preview", "deploy")]).toEqual([
      "a gate takes a name of at most 80 characters",
      "a gate waits for a check named in at most 200 characters",
      "a gate takes a name of at most 80 characters",
      null,
    ])
  })
})
