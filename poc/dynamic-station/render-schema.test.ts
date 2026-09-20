import { describe, expect, test } from "bun:test"

import { checkRender, feedbackOf, validateRender, type Render } from "./render-schema"
import { PLATES, VERBS } from "./station"

const bounds = { verbs: [...VERBS], plates: [...PLATES], rowIds: ["pr-1", "pr-2"] }

const good: Render = {
  plates: [{ label: "Needs you", rowIds: ["pr-1"] }],
  rows: {
    "pr-1": {
      state: "needs",
      word: "asked you",
      name: "feat(relay): the tunnel keeps its own name",
      second: "reviewer-beta asked you 3h ago · CI green",
      chips: ["3h"],
      attention: 3,
      needsYou: 0.9,
      lead: { verb: "review", label: "Review" },
    },
  },
  omitted: [{ id: "pr-2", why: "approved already, and nobody asked you" }],
}

const withRow = (over: Record<string, unknown>): unknown => ({
  ...good,
  rows: { "pr-1": { ...good.rows["pr-1"], ...over } },
})

const errorsOf = (value: unknown): readonly string[] => validateRender(value, bounds).errors

describe("the contract answers in plain words", () => {
  test("a render that says everything it should carries no errors", () => {
    const checked = validateRender(good, bounds)
    expect(checked.errors).toEqual([])
    expect(checked.render?.rows["pr-1"]?.word).toBe("asked you")
  })

  test("a body that is not the shape at all says so instead of throwing", () => {
    expect(errorsOf({ plates: "Needs you" }).join(" ")).toContain("plates")
    expect(errorsOf(null).length).toBeGreaterThan(0)
    expect(errorsOf("not json at all").length).toBeGreaterThan(0)
  })

  test("a row that was given but never placed is named", () => {
    const missing = { ...good, omitted: [] }
    expect(errorsOf(missing)).toContain('row "pr-2" is in no plate and not omitted — every row you were given needs a home')
  })

  test("a row placed twice, and a row nobody gave it, are both named", () => {
    const twice: Render = {
      ...good,
      plates: [
        { label: "Needs you", rowIds: ["pr-1"] },
        { label: "Later", rowIds: ["pr-1", "pr-9"] },
      ],
    }
    const said = errorsOf(twice).join("\n")
    expect(said).toContain('row "pr-1" appears 2 times')
    expect(said).toContain('"pr-9" is not one of the rows you were given')
  })

  test("a verb the station never declared is named with the ones it did", () => {
    const said = errorsOf(withRow({ lead: { verb: "ship", label: "Ship it" } })).join("\n")
    expect(said).toContain("lead.verb must be one of: merge, fix, review, open, ask, wait")
  })

  test("a word in capitals, and a word too long, are named", () => {
    expect(errorsOf(withRow({ word: "Asked You" })).join("\n")).toContain("word must be lowercase")
    expect(errorsOf(withRow({ word: "asked you a very long time ago" })).join("\n")).toContain(
      "word must be 24 characters or fewer",
    )
  })

  test("a name or a second line past its bound is named", () => {
    expect(errorsOf(withRow({ name: "n".repeat(81) })).join("\n")).toContain("name must be 80 characters or fewer")
    expect(errorsOf(withRow({ second: "s".repeat(141) })).join("\n")).toContain("second must be 140 characters or fewer")
  })

  test("a state outside the dot vocabulary is named", () => {
    expect(errorsOf(withRow({ state: "angry" })).join("\n")).toContain("state must be one of: working, settled, queued")
  })

  test("an attention outside the rubric, and a noul outside 0..1, are named", () => {
    expect(errorsOf(withRow({ attention: 7 })).join("\n")).toContain("attention must be a whole number from 0 to 3")
    expect(errorsOf(withRow({ needsYou: 4 })).join("\n")).toContain("needsYou must be a number from 0 to 1")
  })

  test("an empty plate, and two plates of one name, are named", () => {
    const plates: Render = {
      ...good,
      plates: [
        { label: "Needs you", rowIds: ["pr-1"] },
        { label: "Needs you", rowIds: [] },
      ],
    }
    const said = checkRender(plates, ["pr-1", "pr-2"]).join("\n")
    expect(said).toContain('the plate "Needs you" holds no rows')
    expect(said).toContain('two plates are both called "Needs you"')
  })

  test("the feedback is a numbered list", () => {
    expect(feedbackOf(["first thing", "second thing"])).toBe("1. first thing\n2. second thing")
  })
})
