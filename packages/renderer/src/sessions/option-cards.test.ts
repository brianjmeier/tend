import { describe, expect, test } from "bun:test"

import { askOf, nextCardOf } from "./option-cards"

describe("a pi ask as option cards", () => {
  test("a select lists its options as lettered cards; the agent's lean wears the chip", () => {
    const ask = askOf({
      id: "r1",
      method: "select",
      title: "Two honest scopes",
      options: ["Emit only — ~1 day", "Emit + deliver: ~3 days, touches RLS", "Neither"],
      default: "Emit only — ~1 day",
    })
    expect(ask.cards.map((card) => [card.letter, card.title, card.body ?? null, card.lean ?? false])).toEqual([
      ["A", "Emit only", "~1 day", true],
      ["B", "Emit + deliver", "~3 days, touches RLS", false],
      ["C", "Neither", null, false],
    ])
    expect(ask.cards[1]!.answer).toEqual({ value: "Emit + deliver: ~3 days, touches RLS" })
    expect(ask.composerAnswers).toBe(false)
  })

  test("a confirm is two cards; an input is answered by the composer", () => {
    const confirm = askOf({ id: "r2", method: "confirm", message: "Touch RLS?" })
    expect(confirm.cards.map((card) => card.title)).toEqual(["Yes", "No"])
    expect(confirm.cards[0]!.answer).toEqual({ confirmed: true })
    const input = askOf({ id: "r3", method: "input", prefill: "main" })
    expect(input.cards).toEqual([])
    expect(input.composerAnswers).toBe(true)
    expect(input.prefill).toBe("main")
    expect(input.title).toBe("input")
  })

  test("↑↓ walk the cards and wrap; a letter jumps to its card; the rest is not theirs (null)", () => {
    expect(nextCardOf("ArrowDown", null, 3)).toBe(0)
    expect(nextCardOf("ArrowDown", 2, 3)).toBe(0)
    expect(nextCardOf("ArrowUp", null, 3)).toBe(2)
    expect(nextCardOf("ArrowUp", 0, 3)).toBe(2)
    expect(nextCardOf("b", 0, 3)).toBe(1)
    expect(nextCardOf("z", 0, 3)).toBeNull()
    expect(nextCardOf("b", 1, 3)).toBe(1)
    expect(nextCardOf("Enter", 1, 3)).toBeNull()
    expect(nextCardOf("ArrowDown", 0, 0)).toBeNull()
  })
})
