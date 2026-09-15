// report.ts — what a spec worker or a builder files as its last word, and the one schema it files it through: spec{body} · done{summary, pr?} · nothing{reason} · failed{reason} · unclear{questions}. A missing field is refused by name. Imports memory (a type). No Tend import: the schema is a plain declaration.

import type { Report } from "./memory"

export const REPORT_KINDS = ["spec", "done", "nothing", "failed", "unclear"] as const

export const reportInput = {
  kind: { type: "string", enum: REPORT_KINDS, description: "spec (the spec is written; body carries it), done (the pull request is open; summary and pr), nothing (nothing to do; reason), failed (could not finish; reason), unclear (the scope is not pinned; questions — the ticket goes back to Spec with them)." },
  body: { type: "string", optional: true, description: "spec: the spec, in markdown. It goes onto the ticket as a comment." },
  summary: { type: "string", optional: true, description: "done: what you did, one paragraph." },
  pr: { type: "string", optional: true, description: "done: the pull request, as `#212` or its url." },
  reason: { type: "string", optional: true, description: "nothing and failed: why." },
  questions: { type: "array", items: "string", optional: true, description: "unclear: the concrete questions the spec has to answer, one each." },
} as const

export type ReportInput = {
  kind: (typeof REPORT_KINDS)[number]
  body?: string
  summary?: string
  pr?: string
  reason?: string
  questions?: string[]
}

const required = (value: string | undefined, field: string): string => {
  if (value === undefined || value.trim() === "") throw new Error(`The report needs \`${field}\`.`)
  return value.trim()
}

const questionsOf = (value: string[] | undefined): string[] => {
  const questions = (value ?? []).map((question) => question.trim()).filter((question) => question !== "")
  if (questions.length === 0) throw new Error("The report needs `questions`: at least one.")
  return questions
}

const REPORT_OF: { [K in ReportInput["kind"]]: (input: ReportInput) => Report } = {
  spec: (input) => ({ kind: "spec", body: required(input.body, "body") }),
  done: (input) => ({ kind: "done", summary: required(input.summary, "summary"), ...(input.pr === undefined || input.pr.trim() === "" ? {} : { pr: input.pr.trim() }) }),
  nothing: (input) => ({ kind: "nothing", reason: required(input.reason, "reason") }),
  failed: (input) => ({ kind: "failed", reason: required(input.reason, "reason") }),
  unclear: (input) => ({ kind: "unclear", questions: questionsOf(input.questions) }),
}

export const reportOf = (input: ReportInput): Report => {
  const decode = REPORT_OF[input.kind]
  if (decode === undefined) throw new Error(`A report is one of ${REPORT_KINDS.join(", ")}, not "${String(input.kind)}".`)
  return decode(input)
}
