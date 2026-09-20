/**
 * What it takes to put Jev behind the same station. Jev answers typed
 * questions only — a choice among options, a score on an ordered rubric,
 * a noul from 0 to 1 — and writes no text, so every text question here
 * either becomes a choice among phrases the station already holds, or a
 * template the station fills. This file plans that mapping and refuses to
 * pretend it can run.
 */

import { CAN_JEV_ANSWER, type Question } from "./questions"
import type { Brief, Decider, Decision } from "./decider"

export type JevKind = "choice" | "score" | "noul" | "template"

export type JevStep = {
  readonly id: string
  readonly kind: JevKind
  readonly ask: string
  readonly options: readonly string[]
  readonly filledBy: string
}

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

export const jevDecider: Decider = {
  name: "jev",
  async decide(brief: Brief): Promise<Decision> {
    const templated = planOf(brief).filter((step) => step.kind === "template").map((step) => step.id)
    throw new Error(
      `Jev is not configured: set TYPESAFE_API_KEY. This station would ask Jev ${questionsPerDecision(brief)} typed questions for ${brief.rowIds.length} rows, and fill ${templated.length} fields from templates (${templated.join(", ")}).`,
    )
  },
}
