
import type { LaneName, Report } from "./memory"

const REPORT_KINDS = ["spec", "done", "ready", "nothing", "failed", "unclear"] as const

const LANE_REPORTS: Readonly<Record<LaneName, readonly Report["kind"][]>> = {
  spec: ["spec", "nothing", "failed"],
  start: ["done", "ready", "nothing", "failed", "unclear"],
  cleanup: [],
}

export const reportRefusalOf = (lane: LaneName, report: Report): string | null =>
  LANE_REPORTS[lane].includes(report.kind) ? null : `cannot file ${report.kind} from the ${lane} assignment`

export const reportInput = {
  assignmentId: { type: "string", optional: true, description: "The exact assignment ID in the brief. Required for current work; only a previously migrated worker may omit it." },
  kind: { type: "string", enum: REPORT_KINDS, description: "spec (the spec is written; body, land, why), done (the pull request is open — the build landed; summary, pr, why), ready (the branch is pushed and the pull request held for a person to open; summary, branch, why), nothing (nothing to do; reason), failed (could not finish; reason), unclear (the scope is not pinned; questions — the ticket goes back to Spec with them)." },
  body: { type: "string", optional: true, description: "spec: the spec, in markdown. It goes onto the ticket as a comment." },
  land: { type: "boolean", optional: true, description: "spec: true comments the spec on the ticket as filed; false holds it as a draft for a person to post. Required for spec." },
  why: { type: "string", optional: true, description: "One specific sentence on why the work landed or held — the fact, not the category. Required for spec, done and ready." },
  summary: { type: "string", optional: true, description: "done and ready: what you did, one paragraph." },
  pr: { type: "string", optional: true, description: "done: the pull request, as `#212` or its url." },
  branch: { type: "string", optional: true, description: "ready: the branch you pushed." },
  reason: { type: "string", optional: true, description: "nothing and failed: why." },
  questions: { type: "array", items: "string", optional: true, description: "unclear: the concrete questions the spec has to answer, one each." },
} as const

export type ReportInput = {
  assignmentId?: string
  kind: (typeof REPORT_KINDS)[number]
  body?: string
  land?: boolean
  why?: string
  summary?: string
  pr?: string
  branch?: string
  reason?: string
  questions?: string[]
}

const required = (value: string | undefined, field: string): string => {
  if (value === undefined || value.trim() === "") throw new Error(`The report needs \`${field}\`.`)
  return value.trim()
}

const requiredFlag = (value: boolean | undefined, field: string): boolean => {
  if (value === undefined) throw new Error(`The report needs \`${field}\`.`)
  return value
}

const questionsOf = (value: string[] | undefined): string[] => {
  const questions = (value ?? []).map((question) => question.trim()).filter((question) => question !== "")
  if (questions.length === 0) throw new Error("The report needs `questions`: at least one.")
  return questions
}

const REPORT_OF: { [K in ReportInput["kind"]]: (input: ReportInput) => Report } = {
  spec: (input) => ({ kind: "spec", body: required(input.body, "body"), land: requiredFlag(input.land, "land"), why: required(input.why, "why") }),
  done: (input) => ({ kind: "done", summary: required(input.summary, "summary"), ...(input.pr === undefined || input.pr.trim() === "" ? {} : { pr: input.pr.trim() }), why: required(input.why, "why") }),
  ready: (input) => ({ kind: "ready", summary: required(input.summary, "summary"), branch: required(input.branch, "branch"), why: required(input.why, "why") }),
  nothing: (input) => ({ kind: "nothing", reason: required(input.reason, "reason") }),
  failed: (input) => ({ kind: "failed", reason: required(input.reason, "reason") }),
  unclear: (input) => ({ kind: "unclear", questions: questionsOf(input.questions) }),
}

export const reportOf = (input: ReportInput): Report => {
  const decode = REPORT_OF[input.kind]
  if (decode === undefined) throw new Error(`A report is one of ${REPORT_KINDS.join(", ")}, not "${String(input.kind)}".`)
  const report = decode(input)
  return input.assignmentId === undefined ? report : { ...report, assignmentId: required(input.assignmentId, "assignmentId") }
}
