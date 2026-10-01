// report.ts — what the retrospective worker files as its last word, and the one schema it files it through: `{findings, edits, facts}`, each list present even when empty. A missing field is refused by name — "Finding 2 needs `subject`." A run on a station's friction (DAY-06) files through its own schema: `{findings, improvements, facts}` — each finding a flow that was awkward or went wrong, each improvement a change staged behind the person's Allow. Imports memory (types and the enums). No Tend import: the schema is a plain declaration.

import { FRICTION_QUESTION, isSeverity, LANDING_QUESTIONS, SEVERITIES, type Edit, type Fact, type Finding, type Improvement, type Report } from "./memory"

const isLandingQuestion = (value: unknown): value is Finding["question"] => typeof value === "number" && (LANDING_QUESTIONS as readonly number[]).includes(value)

const findingInput = {
  type: "object",
  properties: {
    question: { type: "number", enum: LANDING_QUESTIONS, description: "Which of the seven questions this answers, 1 to 7." },
    subject: { type: "string", description: "The PR or ticket, as the ledger names it: #5190, THE-4277." },
    what: { type: "string", description: "What went wrong, one sentence." },
    since: { type: "string", description: "What happened since that says so: the later review, the revert, the comment, the edit — where it is." },
    severity: { type: "string", enum: SEVERITIES, description: "low: worth knowing. medium: a person had to step in. high: something broke or shipped wrong." },
  },
} as const

const editInput = {
  type: "object",
  properties: {
    criterion: { type: "string", description: "The criterion by name: 'It is bigger than the ask.'" },
    current: { type: "string", description: "The line as it stands, quoted verbatim." },
    proposed: { type: "string", description: "The new line." },
    cases: { type: "array", items: "string", description: "The cases that argue it — the PRs and tickets where the same reason landed or held the same kind of thing more than twice and the outcome disagreed." },
  },
} as const

const factInput = {
  type: "object",
  properties: {
    tags: { type: "array", items: "string", description: "The repo and the subject — a reviewer, a ticket, a file." },
    sentence: { type: "string", description: "The fact as you wrote it to shared memory: one self-contained sentence." },
  },
} as const

export const reportInput = {
  findings: { type: "array", items: findingInput, description: "One per finding, naming the PR or ticket; empty when there were none." },
  edits: { type: "array", items: editInput, description: "One per criterion the cases say was called wrong; empty when the criteria held." },
  facts: { type: "array", items: factInput, description: "What you wrote to shared memory; empty when nothing was missing." },
} as const

export type ReportInput = {
  findings?: Partial<Finding>[]
  edits?: Partial<Edit>[]
  facts?: Partial<Fact>[]
}

const text = (value: unknown, owner: string, field: string): string => {
  if (typeof value !== "string" || value.trim() === "") throw new Error(`${owner} needs \`${field}\`.`)
  return value.trim()
}

const lines = (value: unknown, owner: string, field: string): string[] => {
  if (!Array.isArray(value)) throw new Error(`${owner} needs \`${field}\`.`)
  return value.map((line) => text(line, owner, field))
}

const findingOf = (given: Partial<Finding>, index: number): Finding => {
  const owner = `Finding ${index + 1}`
  if (!isLandingQuestion(given.question)) throw new Error(`${owner} needs \`question\`: 1 to 7.`)
  if (!isSeverity(given.severity)) throw new Error(`${owner} needs \`severity\`: ${SEVERITIES.join(", ")}.`)
  return { question: given.question, subject: text(given.subject, owner, "subject"), what: text(given.what, owner, "what"), since: text(given.since, owner, "since"), severity: given.severity }
}

const editOf = (given: Partial<Edit>, index: number): Edit => {
  const owner = `Edit ${index + 1}`
  return { criterion: text(given.criterion, owner, "criterion"), current: text(given.current, owner, "current"), proposed: text(given.proposed, owner, "proposed"), cases: lines(given.cases, owner, "cases") }
}

const factOf = (given: Partial<Fact>, index: number): Fact => {
  const owner = `Fact ${index + 1}`
  return { tags: lines(given.tags, owner, "tags"), sentence: text(given.sentence, owner, "sentence") }
}

const list = <T>(value: T[] | undefined, field: string): T[] => {
  if (!Array.isArray(value)) throw new Error(`The report needs \`${field}\`: a list, empty when there were none.`)
  return value
}

export const reportOf = (input: ReportInput): Report => ({
  findings: list(input.findings, "findings").map(findingOf),
  edits: list(input.edits, "edits").map(editOf),
  facts: list(input.facts, "facts").map(factOf),
})

/* ——— a run on a station's friction (DAY-06) ——— */

const frictionFindingInput = {
  type: "object",
  properties: {
    flow: { type: "string", description: "The flow, and the step when there is one: 'Night · start', 'Tidy', 'Meeting transcript · find'." },
    what: { type: "string", description: "What was awkward or went wrong, one sentence." },
    since: { type: "string", description: "The friction records and facts that show it: the record ids, the refusal, the undo, the error." },
    severity: { type: "string", enum: SEVERITIES, description: "low: worth knowing. medium: a person had to step in. high: something broke or a flow could not go on." },
  },
} as const

const improvementInput = {
  type: "object",
  properties: {
    askId: { type: "string", description: "The askId replaceStation answered when you staged the change." },
    stationId: { type: "string", description: "The station the change replaces." },
    subject: { type: "string", description: "The change's subject, as you wrote it in its commit message." },
    why: { type: "string", description: "Which finding it answers, and how you tested it." },
  },
} as const

export const frictionReportInput = {
  findings: { type: "array", items: frictionFindingInput, description: "One per flow that was awkward or went wrong; empty when the records show none." },
  improvements: { type: "array", items: improvementInput, description: "One per change you staged with replaceStation; empty when you staged none." },
  facts: { type: "array", items: factInput, description: "What you wrote to shared memory; empty when nothing was missing." },
} as const

type FrictionFindingInput = { flow?: string; what?: string; since?: string; severity?: string }
export type FrictionReportInput = { findings?: FrictionFindingInput[]; improvements?: Partial<Improvement>[]; facts?: Partial<Fact>[] }

const frictionFindingOf = (given: FrictionFindingInput, index: number): Finding => {
  const owner = `Finding ${index + 1}`
  if (!isSeverity(given.severity)) throw new Error(`${owner} needs \`severity\`: ${SEVERITIES.join(", ")}.`)
  return { question: FRICTION_QUESTION, subject: text(given.flow, owner, "flow"), what: text(given.what, owner, "what"), since: text(given.since, owner, "since"), severity: given.severity }
}

const improvementOf = (given: Partial<Improvement>, index: number): Improvement => {
  const owner = `Improvement ${index + 1}`
  return { askId: text(given.askId, owner, "askId"), stationId: text(given.stationId, owner, "stationId"), subject: text(given.subject, owner, "subject"), why: text(given.why, owner, "why") }
}

/** A friction run's last word: its findings as the report holds them (the eighth question), and the improvements it staged. */
export const frictionReportOf = (input: FrictionReportInput): { report: Report; improvements: Improvement[] } => ({
  report: { findings: list(input.findings, "findings").map(frictionFindingOf), edits: [], facts: list(input.facts, "facts").map(factOf) },
  improvements: list(input.improvements, "improvements").map(improvementOf),
})
