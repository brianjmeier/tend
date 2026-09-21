/**
 * Jev behind the same station. Jev answers typed questions only — a choice
 * among options, a score on an ordered rubric, a noul from 0 to 1 — and
 * writes no text, so every text question here becomes a choice among
 * phrases the station already holds, or a template the station fills. Six
 * questions a row plus one for the page; the render they make is checked by
 * the same contract the model's JSON is.
 */

import type { LifeState } from "../../packages/protocol/src/presentation"
import type { Attempt, Brief, Decider, Decision } from "./decider"
import type { PrFact } from "./fixtures"
import { askJev, jevKey, type JevAnswer, type JevAnswers, type JevQuestion } from "./jev-client"
import { CAN_JEV_ANSWER, type Question } from "./questions"
import { ATTENTION_LEVELS, feedbackOf, LIFE_STATES, validateRender, type Render, type RenderRow } from "./render-schema"

export type JevKind = "choice" | "score" | "noul" | "template"

export type JevStep = {
  readonly id: string
  readonly kind: JevKind
  readonly ask: string
  readonly options: readonly string[]
  readonly filledBy: string
}

export type JevState = { readonly station: string; readonly rows: readonly PrFact[] }

const TEMPLATES: Readonly<Record<string, string>> = {
  word: "the station's word table for the chosen state, or a choice among the words this station prints",
  name: "the row's own title, verbatim from the facts",
  second: "a choice among the reason phrases the facts already hold (the failing check, the worker's `why`, the ask and its age)",
  chip: "a choice among the station's chip vocabulary, kept or dropped by a noul per chip",
  "lead.label": "the station's label for the chosen verb",
  note: "a template over the counts, or left empty",
}

const stepOf = (question: Question): JevStep => {
  const canAnswer = CAN_JEV_ANSWER[question.kind]
  if (question.kind === "choice") {
    return { id: question.id, kind: "choice", ask: question.ask, options: question.options, filledBy: "jev" }
  }
  if (question.kind === "score") {
    return { id: question.id, kind: "score", ask: question.ask, options: question.levels, filledBy: "jev" }
  }
  if (question.kind === "noul") return { id: question.id, kind: "noul", ask: question.ask, options: [], filledBy: "jev" }
  return {
    id: question.id,
    kind: canAnswer ? "choice" : "template",
    ask: question.ask,
    options: [],
    filledBy: TEMPLATES[question.id] ?? "a template the station writes",
  }
}

/** Every question this station asks, and who would answer it under Jev. */
export const planOf = (brief: Brief): readonly JevStep[] =>
  [...brief.rowQuestions, ...brief.stationQuestions].map(stepOf)

export const questionsPerDecision = (brief: Brief): number => {
  const perRow = brief.rowQuestions.filter((question) => CAN_JEV_ANSWER[question.kind]).length
  const once = brief.stationQuestions.filter((question) => CAN_JEV_ANSWER[question.kind]).length
  return perRow * brief.rowIds.length + once
}

const pick = (table: Readonly<Record<string, string>>, key: string, fallback: string): string =>
  table[key] ?? fallback

const PLATE_MEANING: Readonly<Record<string, string>> = {
  "Needs you": "the next move is the person's own",
  Working: "a worker is on it",
  Landed: "it merged or its work is done",
  Later: "it can wait",
  omitted: "not worth a row",
}

const STATE_MEANING: Readonly<Record<LifeState, string>> = {
  working: "a worker is on it right now",
  settled: "its work is done and it landed",
  queued: "it is next in line and not started",
  needs: "it waits on the person",
  returned: "a worker came back with something",
  resting: "it is quiet and nothing is moving it",
  gone: "it is closed or withdrawn",
  broken: "it failed and asks for attention",
  lost: "nobody is holding it anymore",
}

const VERB_MEANING: Readonly<Record<string, string>> = {
  merge: "merge it",
  fix: "fix what is wrong",
  review: "read it and answer",
  open: "open it",
  ask: "answer the ask",
  wait: "wait on it",
  none: "no press — the next move is not the person's",
}

const WORD_OF: Readonly<Record<LifeState, string>> = {
  working: "working",
  settled: "landed",
  queued: "queued",
  needs: "needs you",
  returned: "returned",
  resting: "resting",
  gone: "gone",
  broken: "broken",
  lost: "lost",
}

const LEAD_LABEL: Readonly<Record<string, string>> = {
  merge: "Merge",
  fix: "Fix",
  review: "Review",
  open: "Open",
  ask: "Ask",
  wait: "Wait",
  none: "",
}

const clip = (value: string, bound: number): string => (value.length <= bound ? value : value.slice(0, bound - 1) + "…")

const questionOf = (brief: Brief, id: string): string => {
  const question = [...brief.rowQuestions, ...brief.stationQuestions].find((one) => one.id === id)
  return question === undefined ? id : question.ask
}

const plateCriteria = (brief: Brief): Readonly<Record<string, string>> =>
  Object.fromEntries([...brief.plates, "omitted"].map((label) => [label, pick(PLATE_MEANING, label, "a plate this station reads")]))

const verbCriteria = (brief: Brief): Readonly<Record<string, string>> =>
  Object.fromEntries([...brief.verbs, "none"].map((verb) => [verb, pick(VERB_MEANING, verb, "the row's own move")]))

const workerSentence = (worker: NonNullable<PrFact["worker"]>): string => {
  const doing = worker.role === "review" ? "reviewing" : "fixing"
  if (worker.state === "running") return `a worker is ${doing} it now`
  if (worker.state === "failed") return `the ${doing} worker failed here`
  return `the ${doing} worker stopped`
}

const reviewSentence = (decision: PrFact["reviewDecision"]): string => {
  if (decision === "approved") return "a reviewer approved it"
  if (decision === "changesRequested") return "a reviewer asked for changes"
  return ""
}

/** The reason phrases this row's own facts already hold, in the order they matter. */
const reasonsOf = (fact: PrFact): readonly string[] => {
  const phrases: string[] = []
  const failing = (fact.failingChecks ?? []).join(", ")
  if (failing.length > 0) phrases.push(clip(failing, 140))
  if (fact.ci === "running") phrases.push("CI still running")
  if (fact.ci === "green") phrases.push("CI green")
  if (fact.worker !== undefined) phrases.push(clip(workerSentence(fact.worker), 140))
  if (fact.lastReport !== undefined) phrases.push(clip(fact.lastReport.why, 140))
  const review = reviewSentence(fact.reviewDecision)
  if (review.length > 0) phrases.push(review)
  const hours = fact.waitingHours ?? 0
  if (fact.isReviewAskedOfMe === true) phrases.push(`${fact.author} asked you ${hours}h ago`)
  const asking = (fact.openThreads ?? []).find((thread) => !thread.isResolved)
  if (asking !== undefined) phrases.push(clip(`${asking.by} asked ${hours}h ago: ${asking.asks}`, 140))
  return phrases
}

const phraseKeys = (phrases: readonly string[]): Readonly<Record<string, string>> =>
  Object.fromEntries(phrases.map((phrase, index) => [`why${index}`, phrase]))

const rowQuestions = (brief: Brief, fact: PrFact): Record<string, JevQuestion> => ({
  plate: { type: "choice", instructions: questionOf(brief, "plate"), criteria: plateCriteria(brief) },
  state: { type: "choice", instructions: questionOf(brief, "state"), criteria: STATE_MEANING },
  attention: { type: "score", instructions: questionOf(brief, "attention"), criteria: [...ATTENTION_LEVELS] },
  needsYou: { type: "noul", instructions: questionOf(brief, "needsYou") },
  "lead.verb": { type: "choice", instructions: questionOf(brief, "lead.verb"), criteria: verbCriteria(brief) },
  second: { type: "choice", instructions: questionOf(brief, "second"), criteria: phraseKeys(reasonsOf(fact)) },
})

const pageQuestions = (brief: Brief): Record<string, JevQuestion> => ({
  firstPlate: { type: "choice", instructions: questionOf(brief, "firstPlate"), criteria: plateCriteria(brief) },
})

const clippedRow = (fact: PrFact): PrFact => ({ ...fact, ...(fact.body === undefined ? {} : { body: clip(fact.body, 2000) }) })

const rowsOf = (state: unknown): readonly PrFact[] => {
  const given = state as Partial<JevState> | null | undefined
  if (given === null || given === undefined || typeof given !== "object") return []
  const rows = given.rows
  return Array.isArray(rows) ? rows : []
}

const choiceOf = (answer: JevAnswer | undefined): string | undefined => {
  if (answer === undefined || answer.type !== "choice") return undefined
  return answer.choice
}

const scoreOf = (answer: JevAnswer | undefined): number | undefined => {
  if (answer === undefined || answer.type !== "score") return undefined
  return answer.score
}

const noulOf = (answer: JevAnswer | undefined): number | undefined => {
  if (answer === undefined || answer.type !== "noul") return undefined
  return answer.noul
}

type Answered = { readonly answers: JevAnswers; readonly attempt: Attempt }

const askJevOf = async (
  doFetch: typeof fetch,
  key: string,
  state: unknown,
  questions: Record<string, JevQuestion>,
): Promise<Answered> => {
  const started = Date.now()
  const answers = await askJev({ key, state, questions, fetch: doFetch })
  const latencyMs = Date.now() - started
  return {
    answers,
    attempt: {
      model: answers.model,
      latencyMs,
      usage: {
        prompt: answers.usage.input_tokens,
        completion: answers.usage.output_tokens,
        reasoning: 0,
        total: answers.usage.input_tokens + answers.usage.output_tokens,
      },
      raw: JSON.stringify(answers.answers),
      errors: [],
    },
  }
}

const leadOf = (answers: Readonly<Record<string, JevAnswer>>): RenderRow["lead"] | undefined => {
  const verb = choiceOf(answers["lead.verb"])
  if (verb === undefined || verb === "none") return undefined
  return { verb, label: pick(LEAD_LABEL, verb, verb) }
}

const renderOf = (brief: Brief, facts: readonly PrFact[], page: Answered, perRow: readonly Answered[]): Render => {
  const firstPlate = choiceOf(page.answers.answers.firstPlate)
  const groups = new Map(brief.plates.map((label) => [label, [] as string[]]))
  const rows: Record<string, RenderRow> = {}
  const omitted: { id: string; why: string }[] = []
  facts.forEach((fact, index) => {
    const answers = perRow[index]!.answers.answers
    const phrases = phraseKeys(reasonsOf(fact))
    const secondKey = choiceOf(answers.second)
    const second = secondKey === undefined ? undefined : phrases[secondKey]
    const plate = choiceOf(answers.plate)
    if (plate === undefined || !groups.has(plate)) {
      omitted.push({ id: fact.id, why: clip(second === undefined ? "no home on this page" : second, 80) })
      return
    }
    groups.get(plate)!.push(fact.id)
    const chosen = choiceOf(answers.state)
    const state = (chosen === undefined ? "resting" : chosen) as LifeState
    const attention = scoreOf(answers.attention)
    const needsYou = noulOf(answers.needsYou)
    const lead = leadOf(answers)
    rows[fact.id] = {
      state,
      word: pick(WORD_OF, state, state),
      name: clip(fact.title, 80),
      ...(second === undefined ? {} : { second }),
      attention: attention === undefined ? 0 : attention,
      needsYou: needsYou === undefined ? 0 : needsYou,
      ...(lead === undefined ? {} : { lead }),
    }
  })
  const ordered = [...brief.plates].sort((left, right) => {
    if (left === firstPlate) return -1
    if (right === firstPlate) return 1
    return 0
  })
  const plates = ordered
    .map((label) => ({ label, rowIds: groups.get(label)! }))
    .filter((plate) => plate.rowIds.length > 0)
  return { plates, rows, ...(omitted.length === 0 ? {} : { omitted }) }
}

const notConfigured = (brief: Brief): Error => {
  const templated = planOf(brief)
    .filter((step) => step.kind === "template")
    .map((step) => step.id)
  return new Error(
    `Jev is not configured: set TYPESAFE_API_KEY. This station would ask Jev ${questionsPerDecision(brief)} typed questions for ${brief.rowIds.length} rows, and fill ${templated.length} fields from templates (${templated.join(", ")}).`,
  )
}

export const jevDeciderWith = (doFetch: typeof fetch): Decider => ({
  name: "jev",
  async decide(brief: Brief, state: unknown): Promise<Decision> {
    const key = jevKey()
    if (key === undefined) throw notConfigured(brief)
    const facts = rowsOf(state)
    const [page, perRow] = await Promise.all([
      askJevOf(doFetch, key, { station: brief.station, rows: facts.map(clippedRow) }, pageQuestions(brief)),
      Promise.all(facts.map((fact) => askJevOf(doFetch, key, clippedRow(fact), rowQuestions(brief, fact)))),
    ])
    const render = renderOf(brief, facts, page, perRow)
    const checked = validateRender(render, { verbs: brief.verbs, plates: brief.plates, rowIds: brief.rowIds })
    if (checked.render === null) throw new Error(feedbackOf(checked.errors))
    return { render: checked.render, attempts: [page.attempt, ...perRow.map((answered) => answered.attempt)] }
  },
})

export const jevDecider: Decider = jevDeciderWith(fetch)
