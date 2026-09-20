/**
 * A model behind the station. The system prompt is the station's own
 * instructions, its questions in words, and one small example; the user
 * turn is the facts. A wrong answer comes back with the numbered list of
 * what was wrong, and the model gets two more tries.
 */

import { jsonOf, Undecided, type Attempt, type Brief, type Decider, type Decision } from "./decider"
import { entryOf } from "./models"
import { chat, type ReasoningStyle, type Turn } from "./opencode"
import { wordingOf } from "./questions"
import { feedbackOf, validateRender } from "./render-schema"

const EXAMPLE = {
  plates: [{ label: "Needs you", rowIds: ["pr-12"] }],
  rows: {
    "pr-12": {
      state: "needs",
      word: "asked you",
      name: "fix(daemon): a refused start says which head",
      second: "reviewer-beta asked you 3h ago · CI green",
      chips: ["3h"],
      attention: 3,
      needsYou: 0.9,
      lead: { verb: "review", label: "Review" },
    },
  },
  omitted: [{ id: "pr-13", why: "approved already, and nobody asked you" }],
  note: "",
}

export const systemPromptOf = (brief: Brief): string =>
  [
    `You decide what one station in Tend draws right now. The station is ${brief.station}.`,
    "",
    brief.instructions,
    "",
    "Answer with one JSON object and nothing else. Its shape:",
    '{ "plates": [{ "label": string, "rowIds": string[] }], "rows": { "<row id>": row }, "omitted": [{ "id": string, "why": string }], "note": string }',
    "",
    "A row answers these, and nothing else:",
    ...brief.rowQuestions.filter((question) => question.id !== "plate").map((question) => `- ${wordingOf(question)}`),
    '"second", "chips", "lead" and "note" may be left out when there is nothing true to say.',
    '"chips" is at most four short facts. "lead.verb" and "lead.label" travel together under "lead".',
    "",
    "About the page as a whole:",
    ...brief.stationQuestions.map((question) => `- ${wordingOf(question)}`),
    `Plate labels are yours to choose and to order; these read well here: ${brief.plates.join(", ")}.`,
    "",
    "Hard rules. Every row id you were given stands in exactly one plate, or in omitted — never both, never twice. Every id in a plate has an entry under rows. Invent no id. Leave a plate out when nothing belongs in it.",
    "",
    "An example answer, for two rows:",
    JSON.stringify(EXAMPLE),
  ].join("\n")

const attemptOf = (model: string, latencyMs: number, usage: Attempt["usage"], raw: string, errors: readonly string[]): Attempt => ({
  model,
  latencyMs,
  usage,
  raw,
  errors,
})

export type LlmOptions = { readonly tries?: number; readonly reasoning?: ReasoningStyle }

export const llmDecider = (model: string, options: LlmOptions = {}): Decider => ({
  name: model,
  async decide(brief: Brief, state: unknown): Promise<Decision> {
    const entry = entryOf(model)
    const tries = options.tries ?? 3
    const reasoning = options.reasoning ?? entry.reasoning
    const bounds = { verbs: brief.verbs, plates: brief.plates, rowIds: brief.rowIds }
    const turns: Turn[] = [
      { role: "system", content: systemPromptOf(brief) },
      { role: "user", content: JSON.stringify(state) },
    ]
    const attempts: Attempt[] = []
    for (let attempt = 0; attempt < tries; attempt += 1) {
      const reply = await chat({
        model,
        turns,
        reasoning,
        isJsonMode: entry.isJsonModeOk,
        temperature: entry.temperature,
        maxTokens: 4000,
      })
      if (reply.status !== 200) {
        attempts.push(attemptOf(model, reply.latencyMs, reply.usage, "", [`the endpoint answered ${reply.status}: ${reply.error}`]))
        break
      }
      const parsed = jsonOf(reply.text)
      const checked = parsed === null ? { render: null, errors: ["there was no JSON object in your answer"] } : validateRender(parsed, bounds)
      attempts.push(attemptOf(model, reply.latencyMs, reply.usage, reply.text, checked.errors))
      if (checked.render) return { render: checked.render, attempts }
      turns.push({ role: "assistant", content: reply.text })
      turns.push({
        role: "user",
        content: `Your answer did not match the contract:\n${feedbackOf(checked.errors)}\nReply with the corrected JSON only.`,
      })
    }
    throw new Undecided(attempts)
  },
})
