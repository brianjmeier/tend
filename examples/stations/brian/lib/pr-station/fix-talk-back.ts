import type { Outcome, PullRequest, Report } from "./memory"
import { isRebaseOnlyDraft } from "./obligations"

/** A fix round an agent session pressed with words, as it stood when its report came in. */
export type FixRound = { sessionId: string; pr: number; worker: string; summary: string; rebaseOnly: boolean }

const SUMMARY_CHARS = 600

const summaryOf = (report: Report): string => {
  switch (report.kind) {
    case "pushed":
    case "committed":
    case "second-pass":
    case "ready":
    case "reviewed": return report.summary
    case "question": return report.question
    case "nothing":
    case "failed":
    case "blocked": return report.reason
    case "escalate":
    case "ejection": return report.why
    case "followups": return `${String(report.followups.length)} follow-ups`
  }
}

export const fixRoundOf = (pr: PullRequest, report: Report, worker: string): FixRound | null => {
  const said = pr.memory.instruction
  if (said === null || said.by !== "agent" || said.sessionId === null) return null
  return { sessionId: said.sessionId, pr: pr.gh.number, worker, summary: summaryOf(report).slice(0, SUMMARY_CHARS), rebaseOnly: isRebaseOnlyDraft(pr) }
}

const ENDED: Readonly<Record<Outcome["kind"], string | null>> = {
  handled: "done", drafted: "drafted", question: "asks a question", failed: "failed", parked: "waiting", cleared: "cleared",
  started: null, noted: null, retired: null, acted: null,
}

/** The one mail that tells the pressing session how its fix round ended, or null when the round has not ended. */
export const fixRoundMail = (round: FixRound, outcome: Outcome, station: string): { body: string; requestId: string } | null => {
  const ended = ENDED[outcome.kind]
  if (ended === null) return null
  const how = round.rebaseOnly
    ? `It was a rebase-only pass on a draft, so your words were not done: Safety found no words of Brian's asking for them. To have them done, ask Brian for them with mcp__tend__sessions_ask, then call actions.${station}.fix again.`
    : "It was a full fix round with your words."
  return {
    body: `#${String(round.pr)}: the fix round you pressed ended — ${ended}. The fixer reported: ${round.summary}\n${how}`,
    requestId: `fix-round-${String(round.pr)}-${round.worker}-${outcome.kind}`,
  }
}
