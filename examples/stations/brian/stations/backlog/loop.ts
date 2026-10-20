import { isRunning } from "./lib/lanes/memory"
import { loopHeadline, MAX_ROUNDS, stageOf, type LoopNouns, type Stage } from "./lib/revision-loop"
import type { Memory, Report, SpecReview, Subject } from "./memory"

export const SPEC_REVIEW_NOUNS: LoopNouns = { subject: "ticket", review: "spec review" }

export const SIMPLE_ESTIMATE = 2

export type LoopRow = { readonly stage: Stage; readonly rounds: number; readonly findings: readonly string[]; readonly headline: string }

export const isSimpleTicket = (subject: Pick<Subject, "ticket">): boolean => {
  const { parent, estimate } = subject.ticket
  return parent !== null || (estimate !== null && estimate <= SIMPLE_ESTIMATE)
}

export const reviewOf = (memory: Memory): SpecReview | null => (memory.kept !== null && memory.kept.kind === "spec-review" ? memory.kept : null)

export const isInLoop = (subject: Subject): boolean => {
  const stage = loopOf(subject)?.stage
  return stage === "reviewing" || stage === "revising" || stage === "waiting"
}

export const isAwaitingReview = (subject: Subject): boolean => reviewOf(subject.memory)?.verdict === "pending"
export const isRevisionDue = (subject: Subject): boolean => reviewOf(subject.memory)?.verdict === "changes"

export const nextRoundOf = (subject: Subject): number => {
  const review = reviewOf(subject.memory)
  return review !== null && review.verdict === "changes" ? review.round + 1 : 1
}

const roundsDoneOf = (review: SpecReview): number => (review.verdict === "pending" ? review.round - 1 : review.round)
const hasFindings = (review: SpecReview): boolean => review.verdict === "changes" || review.verdict === "out-of-rounds"

export const loopOf = (subject: Subject): LoopRow | null => {
  const review = reviewOf(subject.memory)
  if (review === null) return null
  const rounds = roundsDoneOf(review)
  const stage = stageOf({ hasQuestion: subject.memory.question !== null, isReviewing: isRunning(subject.memory.sessions["spec-review"]), hasFindings: hasFindings(review), isApproved: review.verdict === "approved", rounds })
  return { stage, rounds, findings: review.findings, headline: loopHeadline(SPEC_REVIEW_NOUNS, { stage, rounds, findings: review.findings.length }) }
}

export type ReviewDecision = { readonly kind: "changes"; readonly kept: SpecReview } | { readonly kind: "lands"; readonly body: string; readonly kept: SpecReview }

export const withOpenFindings = (body: string, findings: readonly string[]): string => [body, "## Open findings", findings.map((finding) => `- ${finding}`).join("\n")].join("\n\n")

export const decisionOf = (review: SpecReview, report: Extract<Report, { kind: "reviewed" }>): ReviewDecision => {
  if (report.verdict === "approved") return { kind: "lands", body: review.spec.body, kept: { ...review, verdict: "approved" } }
  if (review.round < MAX_ROUNDS) return { kind: "changes", kept: { ...review, verdict: "changes", findings: report.findings } }
  return { kind: "lands", body: withOpenFindings(review.spec.body, report.findings), kept: { ...review, verdict: "out-of-rounds", findings: report.findings } }
}
