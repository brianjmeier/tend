
import type { LaneName, Report } from "./memory"
import { readWaitsOn, WAITS_ON_SHAPE, waitsOnInput, type WaitsOn, type WaitsOnInput } from "./lib/lanes/parking"

const REPORT_KINDS = ["spec", "done", "ready", "nothing", "failed", "blocked", "unclear", "reviewed"] as const

const LANE_REPORTS: Readonly<Record<LaneName, readonly Report["kind"][]>> = {
  spec: ["spec", "nothing", "failed", "blocked"],
  "spec-review": ["reviewed", "failed"],
  start: ["done", "ready", "nothing", "failed", "blocked", "unclear"],
  cleanup: [],
}

const NOTHING_OWED = ["When nothing is owed here after all, file kind `nothing` with a one-line `reason`: the station closes the assignment."]
export const reminderOf = (ticket: string, lane: LaneName): string => [
  `Your turn on ${ticket} ended without a report, and nothing changed. File \`actions.backlog.report\` now, as your brief names it: ${LANE_REPORTS[lane].map((kind) => `\`${kind}\``).join(", ")}.`,
  ...(LANE_REPORTS[lane].includes("nothing") ? NOTHING_OWED : []),
  "Another turn without a report counts as giving up.",
].join("\n")

export const reportRefusalOf = (lane: LaneName, report: Report): string | null =>
  LANE_REPORTS[lane].includes(report.kind) ? null : `cannot file ${report.kind} from the ${lane} assignment`

export const reportInput = {
  kind: { type: "string", enum: REPORT_KINDS, description: "spec (the spec is written; body, land, why), done (the pull request is open — the build landed; summary, pr, why), ready (the branch is pushed and the pull request held for a person to open; summary, branch, why), nothing (nothing to do; reason), failed (could not finish; reason), blocked (the work waits on something outside your reach that the station can check — another pull request merging, or a database you asked for; reason, waitsOn), unclear (the scope is not pinned; questions — the ticket goes back to Spec with them), reviewed (a spec review is done; verdict, findings, why)." },
  body: { type: "string", optional: true, description: "spec: the spec, in markdown. It goes onto the ticket as a comment." },
  land: { type: "boolean", optional: true, description: "spec: true comments the spec on the ticket as filed; false holds it as a draft for a person to post. Required for spec." },
  why: { type: "string", optional: true, description: "One specific sentence on why the work landed or held — the fact, not the category. Required for spec, done and ready." },
  summary: { type: "string", optional: true, description: "done and ready: what you did, one paragraph." },
  pr: { type: "string", optional: true, description: "done: the pull request, as `#212` or its url." },
  branch: { type: "string", optional: true, description: "ready: the branch you pushed." },
  reason: { type: "string", optional: true, description: "nothing, failed and blocked: why." },
  waitsOn: waitsOnInput,
  questions: { type: "array", items: "string", optional: true, description: "unclear: the concrete questions the spec has to answer, one each." },
  verdict: { type: "string", optional: true, description: "reviewed: approved when a builder could start from the spec as it stands, changes when it needs work." },
  findings: { type: "array", items: "string", optional: true, description: "reviewed: what a builder would find unclear, wrong or missing, one each; at least one with changes." },
  ticket: { type: "string", optional: true, description: "The ticket this report is on, when you work a batch of tickets: THE-4335." },
  skipped: { type: "array", items: "string", optional: true, description: "done on a collecting ticket: each follow-up you skipped because it needs a product decision, as \"THE-7122: why\"." },
  left: { type: "array", items: "string", optional: true, description: "done on a collecting ticket: the follow-ups you did not reach, for the next collecting ticket." },
} as const

export type ReportInput = {
  kind: (typeof REPORT_KINDS)[number]
  body?: string
  land?: boolean
  why?: string
  summary?: string
  pr?: string
  branch?: string
  reason?: string
  waitsOn?: WaitsOnInput
  questions?: string[]
  verdict?: string
  findings?: string[]
  ticket?: string
  skipped?: string[]
  left?: string[]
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

const waitsOnOf = (value: WaitsOnInput | undefined): WaitsOn => {
  const waitsOn = readWaitsOn(value)
  if (waitsOn === null) throw new Error(`The report needs ${WAITS_ON_SHAPE}.`)
  return waitsOn
}

const VERDICTS = ["approved", "changes"] as const

const verdictOf = (value: string | undefined): (typeof VERDICTS)[number] => {
  const verdict = required(value, "verdict")
  const known = VERDICTS.find((each) => each === verdict)
  if (known === undefined) throw new Error(`A review's verdict is one of ${VERDICTS.join(", ")}, not "${verdict}".`)
  return known
}

const findingsOf = (verdict: (typeof VERDICTS)[number], value: string[] | undefined): string[] => {
  const findings = (value ?? []).map((finding) => finding.trim()).filter((finding) => finding !== "")
  if (verdict === "changes" && findings.length === 0) throw new Error("The report needs `findings`: at least one with changes.")
  return findings
}

const REPORT_OF: { [K in ReportInput["kind"]]: (input: ReportInput) => Report } = {
  spec: (input) => ({ kind: "spec", body: required(input.body, "body"), land: requiredFlag(input.land, "land"), why: required(input.why, "why") }),
  done: (input) => ({ kind: "done", summary: required(input.summary, "summary"), ...(input.pr === undefined || input.pr.trim() === "" ? {} : { pr: input.pr.trim() }), why: required(input.why, "why") }),
  ready: (input) => ({ kind: "ready", summary: required(input.summary, "summary"), branch: required(input.branch, "branch"), why: required(input.why, "why") }),
  nothing: (input) => ({ kind: "nothing", reason: required(input.reason, "reason") }),
  failed: (input) => ({ kind: "failed", reason: required(input.reason, "reason") }),
  blocked: (input) => ({ kind: "blocked", reason: required(input.reason, "reason"), waitsOn: waitsOnOf(input.waitsOn) }),
  unclear: (input) => ({ kind: "unclear", questions: questionsOf(input.questions) }),
  reviewed: (input) => {
    const verdict = verdictOf(input.verdict)
    return { kind: "reviewed", verdict, findings: findingsOf(verdict, input.findings), why: required(input.why, "why") }
  },
}

export const reportOf = (input: ReportInput): Report => {
  const decode = REPORT_OF[input.kind]
  if (decode === undefined) throw new Error(`A report is one of ${REPORT_KINDS.join(", ")}, not "${String(input.kind)}".`)
  return decode(input)
}
