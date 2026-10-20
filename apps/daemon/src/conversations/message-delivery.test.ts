import { describe, expect, test } from "bun:test"
import type { MessageDelivery } from "../../../../packages/tend/src/index"
import { deliveryPlanOf, firstTurnOf, type DeliveryPlan } from "./message-delivery"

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

const files = (count: number, mimeType = "text/plain") => Array.from({ length: count }, () => ({ mimeType }))
const LIMITS = { attachments: 8, images: 4 }

type Held = { readonly message: string; readonly attachments: readonly { readonly mimeType: string }[] }
const joinedWords = (turn: readonly Held[]): string => turn.map(held => held.message).join("\n\n")
const firstTurn = (held: readonly Held[]): number => firstTurnOf(held, LIMITS, joinedWords)

describe("firstTurnOf: how many held messages the next turn carries", () => {
  test("everything that fits goes together", () => {
    expect(firstTurn([{ message: "a", attachments: [] }, { message: "b", attachments: files(2) }])).toBe(2)
  })

  test("the turn stops before the message that would pass the attachment limit", () => {
    expect(firstTurn([{ message: "a", attachments: files(3) }, { message: "b", attachments: files(3) }, { message: "c", attachments: files(3) }])).toBe(2)
  })

  test("the turn stops before the message that would pass the image limit", () => {
    expect(firstTurn([{ message: "a", attachments: files(3, "image/png") }, { message: "b", attachments: files(2, "image/png") }])).toBe(1)
  })

  test("the turn stops before the message whose join would be too long to stay inline", () => {
    const half = "x".repeat(9_000)
    expect(firstTurn([{ message: half, attachments: [] }, { message: half, attachments: [] }])).toBe(1)
    expect(firstTurn([{ message: "short", attachments: [] }, { message: half, attachments: [] }, { message: half, attachments: [] }])).toBe(2)
  })

  test("a message past the limits on its own still goes, alone", () => {
    expect(firstTurn([{ message: "a", attachments: files(9) }, { message: "b", attachments: [] }])).toBe(1)
  })
})
