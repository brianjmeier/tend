import { describe, expect, test } from "bun:test"
import type { MessageDelivery } from "../../../../packages/tend/src/index"
import { deliveryPlanOf, type DeliveryPlan } from "./message-delivery"

const STEERS: readonly MessageDelivery[] = ["steer"]
const QUEUES_ITSELF: readonly MessageDelivery[] = ["queue", "steer"]
const NEITHER: readonly MessageDelivery[] = []

const cases: readonly [string, MessageDelivery, readonly MessageDelivery[], boolean, DeliveryPlan][] = [
  ["a settled conversation takes a queue as its next turn", "queue", STEERS, false, { kind: "send", delivery: "start" }],
  ["a settled conversation takes a steer as its next turn", "steer", NEITHER, false, { kind: "send", delivery: "start" }],
  ["a program that steers takes a steer mid-turn itself", "steer", STEERS, true, { kind: "send", delivery: "steer" }],
  ["Tend holds a queued message mid-turn", "queue", STEERS, true, { kind: "hold" }],
  ["Tend holds a queued message even for a program that declares its own queue", "queue", QUEUES_ITSELF, true, { kind: "hold" }],
  ["a program that cannot steer has Tend hold the steer", "steer", NEITHER, true, { kind: "hold" }],
]

describe("deliveryPlanOf", () => {
  for (const [name, asked, native, turnRuns, plan] of cases) {
    test(name, () => {
      expect(deliveryPlanOf(asked, native, turnRuns)).toEqual(plan)
    })
  }
})
