import { describe, expect, test } from "bun:test"

import { ALL_FIXTURES } from "./fixtures"
import { llmDecider, systemPromptOf } from "./llm-decider"
import { entryOf, LADDER } from "./models"
import { validateRender } from "./render-schema"
import { briefOf, PLATES, VERBS } from "./station"

const brief = briefOf(ALL_FIXTURES[7]!.rows)

describe("what the model is told", () => {
  const prompt = systemPromptOf(brief)

  test("carries the station's own instructions, verbs and dot vocabulary", () => {
    expect(prompt).toContain("Pull requests")
    expect(prompt).toContain("touches the deadline migration")
    expect(prompt).toContain("lead.verb — the one press the row leads with. One of: merge | fix | review | open | ask | wait.")
    expect(prompt).toContain("state — the dot the row wears. One of: working | settled | queued | needs")
  })

  test("says the bounds a schema would otherwise only say afterwards", () => {
    expect(prompt).toContain("word — the state in the station's own word. Text, 24 characters or fewer, lowercase.")
    expect(prompt).toContain("exactly one plate, or in omitted")
    expect(prompt).toContain("Invent no id")
  })

  test("names the plates the station suggests without making them a taxonomy", () => {
    for (const plate of PLATES) expect(prompt).toContain(plate)
    expect(prompt).toContain("Plate labels are yours to choose")
  })

  test("never asks the model for the plate question a row answers by where it stands", () => {
    expect(prompt).not.toContain("plate — which plate this row reads under")
  })
})

describe("the ladder's table", () => {
  test("holds an entry for every rung, and a fallback for anything else", () => {
    for (const model of LADDER) expect(entryOf(model).id).toBe(model)
    expect(entryOf("a-model-nobody-probed").temperature).toBe(0)
  })

  test("says which models refuse temperature 0", () => {
    expect(entryOf("kimi-k2.7-code").temperature).toBe(1)
    expect(entryOf("glm-5.3-flash").temperature).toBe(0)
  })
})

const isLive = process.env.POC_LIVE === "1"

describe.if(isLive)("a live decision", () => {
  test(
    "comes back inside the contract",
    async () => {
      const fixture = ALL_FIXTURES[0]!
      const decision = await llmDecider("glm-5.3-flash").decide(briefOf(fixture.rows), { rows: fixture.rows })
      const checked = validateRender(decision.render, { verbs: [...VERBS], plates: [...PLATES], rowIds: [fixture.rows[0]!.id] })
      expect(checked.errors).toEqual([])
    },
    60_000,
  )
})
