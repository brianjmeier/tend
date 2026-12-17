import { describe, expect, test } from "bun:test"

import { ModelId, ProgramName, type Json, type Picked } from "../../protocol/src/index"
import { laddersFor } from "./set-up"
import { reviewerLadders } from "./safety-setup"

const PICKED: Picked = { program: ProgramName.spelled("pi"), credential: { kind: "own" }, model: ModelId.spelled("fern-large"), effort: null }

const REVIEWER_MAPS = [
  { kind: "accounts", name: "safety-reviewer", applies: { kind: "roles", roles: ["safety-reviewer"] }, start: "account-1", cards: [{ id: "account-1", program: "pi", credential: { kind: "own" }, serves: [{ kind: "model", model: "fern-large" }], restore: true, at: { x: 0, y: 0 } }], lines: [] },
  { kind: "models", name: "safety-reviewer", applies: { kind: "roles", roles: ["safety-reviewer"] }, start: "model-1", cards: [{ id: "model-1", target: { kind: "model", model: "fern-large" }, effort: null, at: { x: 0, y: 0 } }], lines: [] },
]

const REVIEWER_POOL = { kind: "fallbacks", name: "safety-reviewer", applies: { kind: "roles", roles: ["safety-reviewer"] }, accounts: [{ program: "pi", credential: { kind: "own" } }], models: [{ target: { kind: "model", model: "fern-large" }, effort: null }] }

describe("what the Safety step writes so a reviewer can start", () => {
  test("a map for the role safety-reviewer alone, on the program and model picked, beside every map kept, and a pool of its own beside kept fallback pools", () => {
    const main = laddersFor([], "pi") as readonly Json[]
    expect(reviewerLadders([], PICKED)).toEqual(REVIEWER_MAPS)
    expect(reviewerLadders(null, PICKED)).toEqual(REVIEWER_MAPS)
    expect(reviewerLadders(main, PICKED)).toEqual([...main, REVIEWER_POOL])
  })

  test("picked again, it takes the place of the reviewer's map kept before", () => {
    const earlier = reviewerLadders([], { ...PICKED, model: ModelId.spelled("fern-small") }) as readonly Json[]
    expect(reviewerLadders(earlier, PICKED)).toEqual(REVIEWER_MAPS)
  })
})
