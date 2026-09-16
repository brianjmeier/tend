// presentation.ts — the words and the looks the page prints over the draw: a severity as the dot's state, a question's short name, a run's state word, what a proposed edit reads as when copied, the shell's subtitle. Imports view (types), the kit's presenter type. Nothing here reaches node.

import type { ContextPresenter, DotState } from "tend/kit"

import type { Question, Severity } from "./memory"
import type { DrawnEdit, DrawnRun, RetrospectiveDraw, RunState } from "./view"

/** The dot a finding wears: low at rest, medium amber, high red. */
export const SEVERITY_DOT: Readonly<Record<Severity, DotState>> = { low: "resting", medium: "needs", high: "broken" }

/** The seven questions, by their short names — the row says `Q2`, the title says which. */
export const QUESTION_WORD: Readonly<Record<Question, string>> = {
  1: "Another reviewer caught what we missed",
  2: "A PR we pushed or approved introduced a bug",
  3: "A decision we made alone did not hold",
  4: "A builder reported a gap the spec should have covered",
  5: "We were not aligned with what the ticket asked",
  6: "We changed for a reviewer's comment that was wrong",
  7: "A fix blew past the scope of its ticket",
}

export const RUN_WORD: Readonly<Record<RunState, string>> = { working: "Running", reported: "Reported", gone: "Gone" }
export const RUN_DOT: Readonly<Record<RunState, DotState>> = { working: "working", reported: "settled", gone: "gone" }

export const dateWordOf = (at: string): string => at.slice(0, 10)

const count = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`
export const findingsWordOf = (run: DrawnRun): string => (run.state === "reported" ? count(run.findings.length, "finding", "findings") : RUN_WORD[run.state].toLowerCase())

/** The proposal as it would be filed under `.scratch/criteria-proposals/<date>.md`: the criterion, the line as it stands, the new line, the cases. */
export const proposalMarkdown = (edit: DrawnEdit, run: DrawnRun): string => [
  `# Criteria proposal · ${dateWordOf(run.at)}`,
  "",
  `## ${edit.criterion}`,
  "",
  "Current:",
  "",
  `> ${edit.current}`,
  "",
  "Proposed:",
  "",
  `> ${edit.proposed}`,
  "",
  "Cases:",
  "",
  ...edit.cases.map((one) => `- ${one}`),
  "",
].join("\n")

const subtitleOf = (draw: RetrospectiveDraw): string => {
  const latest = draw.runs[0]
  if (latest === undefined) return "No run yet"
  return [count(draw.runs.length, "run", "runs"), `last ${dateWordOf(latest.at)}`, findingsWordOf(latest)].join(" · ")
}

export const presentRetrospective: ContextPresenter<RetrospectiveDraw | null> = ({ draw }) => (draw === null ? {} : { subtitle: subtitleOf(draw) })

export { presentRetrospective as present }
