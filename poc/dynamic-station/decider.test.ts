import { describe, expect, test } from "bun:test"

import { jsonOf } from "./decider"
import { ALL_FIXTURES } from "./fixtures"
import { jevDecider, planOf, questionsPerDecision } from "./jev-decider"
import { rulesDecider } from "./rules-decider"
import { validateRender } from "./render-schema"
import { briefOf, plateKindOf, PLATES, VERBS } from "./station"

const bounds = (rowIds: readonly string[]) => ({ verbs: [...VERBS], plates: [...PLATES], rowIds })

describe("the JSON inside whatever a model wrote", () => {
  test("comes out of a fenced block", () => {
    expect(jsonOf('```json\n{"a":1}\n```')).toEqual({ a: 1 })
    expect(jsonOf("```\n{\"a\":1}\n```")).toEqual({ a: 1 })
  })

  test("comes out of prose on either side", () => {
    expect(jsonOf('Sure! Here is the render:\n{"a":{"b":[1,2]}}\nHope that helps.')).toEqual({ a: { b: [1, 2] } })
  })

  test("survives a brace inside a string", () => {
    expect(jsonOf('text {"why":"a } inside","ok":true} more')).toEqual({ why: "a } inside", ok: true })
  })

  test("is null when there is none", () => {
    expect(jsonOf("I could not do that.")).toBeNull()
  })
})

describe("the rules baseline", () => {
  test("answers every fixture inside the contract", async () => {
    for (const fixture of ALL_FIXTURES) {
      const brief = briefOf(fixture.rows)
      const decision = await rulesDecider.decide(brief, { rows: fixture.rows })
      const checked = validateRender(decision.render, bounds(brief.rowIds))
      expect([fixture.name, checked.errors]).toEqual([fixture.name, []])
    }
  })

  test("keeps a title longer than the contract allows inside it", async () => {
    const long = [{ ...ALL_FIXTURES[0]!.rows[0]!, title: "feat(everything): " + "a very long title ".repeat(12) }]
    const decision = await rulesDecider.decide(briefOf(long), { rows: long })
    expect(validateRender(decision.render, bounds(["pr-3473"])).errors).toEqual([])
    expect(decision.render.rows["pr-3473"]!.name.length).toBeLessThanOrEqual(80)
  })

  test("puts an ask, a held fix and a failing PR of yours where they need you", async () => {
    const fixture = ALL_FIXTURES.find((one) => one.name === "a board with all of it at once")!
    const decision = await rulesDecider.decide(briefOf(fixture.rows), { rows: fixture.rows })
    const plateOf = (id: string) =>
      plateKindOf(decision.render.plates.find((plate) => plate.rowIds.includes(id))?.label ?? "")
    expect(plateOf("pr-3473")).toBe("needsYou")
    expect(plateOf("pr-3260")).toBe("needsYou")
    expect(plateOf("pr-3462")).toBe("working")
    expect(plateOf("pr-3261")).toBe("landed")
    expect(plateOf("pr-3600")).toBe("later")
  })
})

describe("the plan for Jev", () => {
  const brief = briefOf(ALL_FIXTURES[0]!.rows)
  const plan = planOf(brief)
  const kindOf = (id: string) => plan.find((step) => step.id === id)?.kind

  test("sends the typed questions to Jev and leaves the writing to templates", () => {
    expect(kindOf("plate")).toBe("choice")
    expect(kindOf("state")).toBe("choice")
    expect(kindOf("lead.verb")).toBe("choice")
    expect(kindOf("attention")).toBe("score")
    expect(kindOf("needsYou")).toBe("noul")
    expect(kindOf("word")).toBe("template")
    expect(kindOf("name")).toBe("template")
    expect(kindOf("second")).toBe("template")
  })

  test("counts what one decision would cost in questions", () => {
    expect(questionsPerDecision(brief)).toBe(5 * brief.rowIds.length + 1)
  })

  test("refuses to run, and says what it would need", async () => {
    expect(jevDecider.decide(brief, {})).rejects.toThrow(/Jev is not configured: set TYPESAFE_API_KEY/)
  })
})
