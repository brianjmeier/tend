// presentation.ts — the words and the looks the page prints over the draw: a severity as a chip's tone and word, a question's short name, a run's state word and dot, a discussion's, what a proposed edit reads as when copied, the shell's subtitle. Imports view (types), the kit's presenter and look types. Nothing here reaches node.

import type { ChipTone, ContextPresenter, DotState } from "tend/kit"

import type { Question, Severity } from "./memory"
import { latestRun, type DiscussionState, type DrawnEdit, type DrawnRun, type RetrospectiveDraw, type RunState } from "./view"

/** A finding's severity is its own vocabulary, never a state dot: a chip — low neutral, medium amber, high red. */
export const SEVERITY_TONE: Readonly<Record<Severity, ChipTone>> = { low: "neutral", medium: "amber", high: "red" }
export const SEVERITY_WORD: Readonly<Record<Severity, string>> = { low: "Low", medium: "Medium", high: "High" }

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
/** A finished run is quiet: reported is the green ✓ before the word, gone is silent; only a run still working draws a live dot. */
export const RUN_DOT: Readonly<Record<RunState, DotState>> = { working: "working", reported: "returned", gone: "gone" }
/** What stands under the run's word: the worker on it, its report filed, or its session no longer on the daemon. */
export const RUN_DETAIL: Readonly<Record<RunState, string>> = {
  working: "The worker is reading the ledger and what happened since.",
  reported: "The worker filed its report.",
  gone: "The worker left without filing a report.",
}
const GONE_SESSION = "session no longer on the daemon"

export const DISCUSSION_WORD: Readonly<Record<DiscussionState, string>> = { working: "Discussing", returned: "Discussed", gone: "Discussion gone" }
export const DISCUSSION_DOT: Readonly<Record<DiscussionState, DotState>> = { working: "working", returned: "returned", gone: "gone" }

export const dateWordOf = (at: string): string => at.slice(0, 10)

const count = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`
const findingsWordOf = (run: DrawnRun): string => count(run.findings.length, "finding", "findings")

/** The run's state word as the row and the header print it beside the dot: `Reported · 2 findings`, `Running`, `Gone · session no longer on the daemon`. */
export const runWordOf = (run: DrawnRun): string => {
  if (run.state === "reported") return `${RUN_WORD.reported} · ${findingsWordOf(run)}`
  if (run.state === "gone") return `${RUN_WORD.gone} · ${GONE_SESSION}`
  return RUN_WORD.working
}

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

/** What the latest run is at, in the subtitle: its findings once reported, its state word otherwise. */
const latestWordOf = (run: DrawnRun): string => (run.state === "reported" ? findingsWordOf(run) : RUN_WORD[run.state].toLowerCase())

const subtitleOf = (draw: RetrospectiveDraw): string => {
  const latest = latestRun(draw)
  if (latest === null) return "No run yet"
  return [count(draw.runs.length, "run", "runs"), `last ${dateWordOf(latest.at)}`, latestWordOf(latest)].join(" · ")
}

export const presentRetrospective: ContextPresenter<RetrospectiveDraw | null> = ({ draw }) => (draw === null ? {} : { subtitle: subtitleOf(draw) })
