import { describe, expect, test } from "bun:test"
import type { MessageDelivery } from "../../../../packages/tend/src/index"
import { deliveryPlanOf, type DeliveryPlan } from "./message-delivery"

const PI: readonly MessageDelivery[] = ["queue", "steer"]
const CODEX: readonly MessageDelivery[] = ["steer"]
const CLAUDE_CODE: readonly MessageDelivery[] = []

const cases: readonly [string, MessageDelivery, readonly MessageDelivery[], boolean, DeliveryPlan][] = [
  ["a settled pi conversation takes a queue as its next turn", "queue", PI, false, { kind: "send", delivery: "start" }],
  ["a settled claude-code conversation takes a steer as its next turn", "steer", CLAUDE_CODE, false, { kind: "send", delivery: "start" }],
  ["pi queues mid-turn itself", "queue", PI, true, { kind: "send", delivery: "queue" }],
  ["pi steers mid-turn itself", "steer", PI, true, { kind: "send", delivery: "steer" }],
  ["codex steers mid-turn itself", "steer", CODEX, true, { kind: "send", delivery: "steer" }],
  ["codex cannot queue, so Tend holds", "queue", CODEX, true, { kind: "hold" }],
  ["claude-code cannot queue mid-turn, so Tend holds", "queue", CLAUDE_CODE, true, { kind: "hold" }],
  ["claude-code cannot steer, so Tend holds", "steer", CLAUDE_CODE, true, { kind: "hold" }],
]

describe("deliveryPlanOf", () => {
  for (const [name, asked, native, turnRuns, plan] of cases) {
    test(name, () => {
      expect(deliveryPlanOf(asked, native, turnRuns)).toEqual(plan)
    })
  }
})
