import type { LaneName, Outcome, PullRequest, Report } from "./memory"
import { isRebaseOnlyDraft } from "./obligations"
import { SECOND_PASS_WHY } from "./second-pass"

/** A fix round an agent session pressed with words, as it stood when its last report came in; `round` names the assignment it pressed. */
export type FixRound = { sessionId: string; pr: number; round: string; summary: string; rebaseOnly: boolean }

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

const fixRoundOf = (pr: PullRequest, report: Report, round: string): FixRound | null => {
  const said = pr.memory.instruction
  if (said === null || said.by !== "agent" || said.sessionId === null) return null
  return { sessionId: said.sessionId, pr: pr.gh.number, round, summary: summaryOf(report).slice(0, SUMMARY_CHARS), rebaseOnly: isRebaseOnlyDraft(pr) }
}

type Next = (carried: FixRound | undefined, pressed: () => FixRound | null, summary: string) => FixRound | null
const keep: Next = (carried) => carried ?? null
/** Which round a lane's report belongs to: the first line's report starts the round its words pressed; the second pass finishes the round it was handed, or one pressed on it. */
const NEXT: Readonly<Partial<Record<LaneName, Next>>> = {
  fix: (_carried, pressed) => pressed(),
  "second-pass": (carried, pressed, summary) => (carried === undefined ? pressed() : { ...carried, summary }),
}
export const fixRoundAt = (carried: FixRound | undefined, pr: PullRequest, report: Report, lane: LaneName, round: string): FixRound | null =>
  (NEXT[lane] ?? keep)(carried, () => fixRoundOf(pr, report, round), summaryOf(report).slice(0, SUMMARY_CHARS))

const ENDED: Readonly<Record<Outcome["kind"], string | null>> = {
  handled: "done", drafted: "drafted", question: "asks a question", failed: "failed", parked: "waiting", cleared: "cleared",
  started: null, noted: null, retired: null, acted: null,
}

const isHandedToSecondPass = (outcome: Outcome) => outcome.kind === "handled" && outcome.landing?.why === SECOND_PASS_WHY
/** The one mail that tells the pressing session how its fix round ended, or null when the round has not ended. */
export const fixRoundMail = (round: FixRound, outcome: Outcome, station: string): { body: string; requestId: string } | null => {
  const ended = isHandedToSecondPass(outcome) ? null : ENDED[outcome.kind]
  if (ended === null) return null
  const how = round.rebaseOnly
    ? `It was a rebase-only pass on a draft, so your words were not done: Safety found no words of Brian's asking for them. To have them done, ask Brian for them with mcp__tend__sessions_ask, then call actions.${station}.fix again.`
    : "It was a full fix round with your words."
  return {
    body: `#${String(round.pr)}: the fix round you pressed ended — ${ended}. The fixer reported: ${round.summary}\n${how}`,
    requestId: `fix-round-${String(round.pr)}-${round.round}`,
  }
}
