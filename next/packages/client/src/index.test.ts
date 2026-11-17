import { describe, expect, test } from "bun:test"

import { TendyId } from "../../protocol/src/index"
import { answerOf, isRefused, isWaits, refusal, waits } from "./index"

describe("what a call's status and body come back as", () => {
  test("a 202 with a waits frame is a marked wait with its id and machine, and no other value is one", () => {
    const answer = answerOf("tendies.say", 202, { waits: { id: "call-7", machine: "devbox" } })
    expect([isWaits(answer), isRefused(answer), answer]).toEqual([true, false, { id: "call-7", machine: "devbox" } as never])
    expect([isWaits({ id: "call-7", machine: "devbox" }), isWaits(refusal("unknown", "no")), isWaits(null), isRefused(waits("call-7", "devbox"))]).toEqual([false, false, false, false])
  })

  test("a 202 that is not a waits frame is a refusal in words naming the procedure", () => {
    const bodies = [{ waits: { id: "call-7" } }, { kind: "done", done: { said: TendyId.spelled("t-moss") } }, null]
    const answers = bodies.map((body) => answerOf("tendies.say", 202, body))
    expect(answers.map((one) => [isRefused(one), isWaits(one)])).toEqual([[true, false], [true, false], [true, false]])
    expect(answers.map((one) => (isRefused(one) ? one : null))).toEqual(bodies.map(() => ({ kind: "undecodable", why: "tendies.say answered 202 without a waits frame" }) as never))
  })
})
