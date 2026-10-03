
import type { ChipTone, StationPresenter, DotState } from "tend/kit"

import { countWord } from "./lib/text"
import type { Question, Severity } from "./memory"
import { latestRun, type DiscussionState, type DrawnEdit, type DrawnRun, type RetrospectiveDraw, type RunState } from "./view"

export const SEVERITY_TONE: Readonly<Record<Severity, ChipTone>> = { low: "neutral", medium: "amber", high: "red" }
export const SEVERITY_WORD: Readonly<Record<Severity, string>> = { low: "Low", medium: "Medium", high: "High" }

export const QUESTION_WORD: Readonly<Record<Question, string>> = {
  1: "Another reviewer caught what we missed",
  2: "A PR we pushed or approved introduced a bug",
  3: "A decision we made alone did not hold",
  4: "A builder reported a gap the spec should have covered",
  5: "We were not aligned with what the ticket asked",
  6: "We changed for a reviewer's comment that was wrong",
  7: "A fix blew past the scope of its ticket",
  8: "A flow was awkward or went wrong",
}

export const RUN_WORD: Readonly<Record<RunState, string>> = { working: "Running", reported: "Reported", gone: "Gone" }
export const RUN_DOT: Readonly<Record<RunState, DotState>> = { working: "working", reported: "returned", gone: "gone" }
export const RUN_DETAIL: Readonly<Record<RunState, string>> = {
  working: "The worker is reading the ledger and what happened since.",
  reported: "The worker filed its report.",
  gone: "The worker left without filing a report.",
}
const GONE_SESSION = "session no longer on the daemon"

export const DISCUSSION_WORD: Readonly<Record<DiscussionState, string>> = { working: "Discussing", returned: "Discussed", gone: "Discussion gone" }
export const DISCUSSION_DOT: Readonly<Record<DiscussionState, DotState>> = { working: "working", returned: "returned", gone: "gone" }

export const dateWordOf = (at: string): string => at.slice(0, 10)

const findingsWordOf = (run: DrawnRun): string => countWord(run.findings.length, "finding")

export const runWordOf = (run: DrawnRun): string => {
  if (run.state === "reported") return `${RUN_WORD.reported} · ${findingsWordOf(run)}`
  if (run.state === "gone") return `${RUN_WORD.gone} · ${GONE_SESSION}`
  return RUN_WORD.working
}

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

const latestWordOf = (run: DrawnRun): string => (run.state === "reported" ? findingsWordOf(run) : RUN_WORD[run.state].toLowerCase())

const subtitleOf = (draw: RetrospectiveDraw): string => {
  const latest = latestRun(draw)
  if (latest === null) return "No run yet"
  return [countWord(draw.runs.length, "run"), `last ${dateWordOf(latest.at)}`, latestWordOf(latest)].join(" · ")
}

export const presentRetrospective: StationPresenter<RetrospectiveDraw | null> = ({ draw }) => (draw === null ? {} : { subtitle: subtitleOf(draw) })
