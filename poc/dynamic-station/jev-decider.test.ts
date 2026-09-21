import { afterEach, describe, expect, test } from "bun:test"

import { ALL_FIXTURES } from "./fixtures"
import { askJev } from "./jev-client"
import { jevDecider, jevDeciderWith } from "./jev-decider"
import { briefOf } from "./station"

const heldFix = ALL_FIXTURES.find((fixture) => fixture.name === "a fix held for your eyes")!.rows[0]!
const asked = ALL_FIXTURES.find((fixture) => fixture.name === "asked for a review")!.rows[0]!
const rows = [asked, heldFix]
const brief = briefOf(rows)

const CANNED = {
  "pr-3473": { plate: "Needs you", state: "needs", attention: 3, needsYou: 0.95, verb: "review", second: "asked you" },
  "pr-3260": { plate: "Needs you", state: "broken", attention: 3, needsYou: 0.9, verb: "fix", second: "touches the deadline migration" },
}

const keyForPhrase = (criteria: Readonly<Record<string, string>>, fragment: string): string => {
  const found = Object.entries(criteria).find(([, phrase]) => phrase.includes(fragment))
  return found === undefined ? Object.keys(criteria)[0]! : found[0]
}

const answerBody = (answers: Record<string, unknown>) =>
  new Response(JSON.stringify({ model: "jev-1.0-test", answers, usage: { input_tokens: 100, output_tokens: 20 } }), {
    status: 200,
    headers: { "content-type": "application/json" },
  })

const answeringFetch: typeof fetch = async (_input, init) => {
  const request = JSON.parse(String(init!.body)) as {
    state: { id?: string }
    questions: Record<string, { criteria?: Readonly<Record<string, string>> }>
  }
  if (request.questions.firstPlate !== undefined) {
    return answerBody({ firstPlate: { type: "choice", choice: "Needs you", confidence: 0.9, probabilities: { "Needs you": 0.9 } } })
  }
  const plan = CANNED[request.state.id as keyof typeof CANNED]!
  const secondCriteria = request.questions.second!.criteria!
  return answerBody({
    plate: { type: "choice", choice: plan.plate, confidence: 0.8, probabilities: {} },
    state: { type: "choice", choice: plan.state, confidence: 0.7, probabilities: {} },
    attention: { type: "score", score: plan.attention, confidence: 0.5, legend: {}, probabilities: {} },
    needsYou: { type: "noul", noul: plan.needsYou },
    "lead.verb": { type: "choice", choice: plan.verb, confidence: 0.6, probabilities: {} },
    second: { type: "choice", choice: keyForPhrase(secondCriteria, plan.second), confidence: 0.5, probabilities: {} },
  })
}

const refusingFetch = (status: number): typeof fetch => async () =>
  new Response(`{"error":"${status === 422 ? "the questions were not understood" : "slow down"}"}`, { status })

const held = process.env.TYPESAFE_API_KEY

afterEach(() => {
  if (held === undefined) delete process.env.TYPESAFE_API_KEY
  else process.env.TYPESAFE_API_KEY = held
})

describe("Jev behind the station", () => {
  test("answers every row and the page, and the render lands where the answers said", async () => {
    process.env.TYPESAFE_API_KEY = "test-key"
    const decision = await jevDeciderWith(answeringFetch).decide(brief, { station: brief.station, rows })
    expect(decision.render.plates).toEqual([{ label: "Needs you", rowIds: ["pr-3473", "pr-3260"] }])
    expect(decision.render.rows["pr-3473"]).toMatchObject({
      state: "needs",
      word: "needs you",
      name: "feat(relay): the tunnel keeps its own name",
      second: "reviewer-beta asked you 3h ago",
      attention: 3,
      needsYou: 0.95,
      lead: { verb: "review", label: "Review" },
    })
    expect(decision.render.rows["pr-3260"]).toMatchObject({
      state: "broken",
      word: "broken",
      second: "touches the deadline migration",
      lead: { verb: "fix", label: "Fix" },
    })
    expect(decision.attempts).toHaveLength(3)
    expect(decision.attempts[0]).toMatchObject({ model: "jev-1.0-test", usage: { prompt: 100, completion: 20, reasoning: 0, total: 120 }, errors: [] })
  })

  test("a 422 rejects with the refusal, naming the status", async () => {
    process.env.TYPESAFE_API_KEY = "test-key"
    await expect(jevDeciderWith(refusingFetch(422)).decide(brief, { station: brief.station, rows })).rejects.toThrow(
      /Jev refused \(422\): /,
    )
  })

  test("a 429 is retried once, and the second answer stands", async () => {
    let calls = 0
    const flaky: typeof fetch = async () => {
      calls += 1
      if (calls === 1) return new Response("slow down", { status: 429 })
      return answerBody({ asked: { type: "choice", choice: "yes" } })
    }
    const answers = await askJev({
      key: "test-key",
      state: {},
      questions: { asked: { type: "choice", instructions: "answer it", criteria: { yes: "yes" } } },
      fetch: flaky,
    })
    expect(calls).toBe(2)
    expect(answers.answers.asked).toEqual({ type: "choice", choice: "yes" })
  })

  test("without a key it says what it is not configured with", async () => {
    delete process.env.TYPESAFE_API_KEY
    await expect(jevDecider.decide(brief, { station: brief.station, rows })).rejects.toThrow(
      /Jev is not configured: set TYPESAFE_API_KEY/,
    )
  })
})
