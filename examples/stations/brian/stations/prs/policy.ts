import { differingLeaves, evaluateObligations, generationOf, minted, obligations, withReads, wouldOpen, type Move, type Ledger, type ObligationEvaluation, type ObligationRow, type Owed, type Rule } from "./lib/rules-engine"
import { asSeenBy } from "./lib/lanes/lane"
import { presses } from "./lib/lanes/memory"
import { threadsAwaitingAuthor } from "./facts"
import type { Lane } from "./lanes"
import type { LaneName, PullRequest, Switches } from "./memory"
import { READS } from "./rules.reads"
import { explainRow } from "./view"

const EXTERNAL_CUTOFF = "external-review-cutoff:"

export const routeOf = (number: number, lane: LaneName): string => `pr:${number}:${lane}`

type OwedFacts = { pr: PullRequest; me: string; ledger: Ledger }
type SelfReviewFacts = OwedFacts & { fix: ObligationEvaluation }

const manualReview = (lane: LaneName): ObligationRow<OwedFacts> => ({
  name: "pressed", when: (f) => f.pr.memory.pressed && f.pr.memory.pressedFor === lane, owed: () => [{ id: minted("manual-review:"), reason: "you asked for another review" }],
})

const promotionOf = (f: OwedFacts) => {
  if (f.pr.gh.promoteFrom !== null && !f.pr.gh.promoteOccurrence) throw new Error(`PR #${f.pr.gh.number} has no promotion occurrence`)
  return f.pr.gh.promoteOccurrence
}

const FIX_OWED = obligations<OwedFacts>([
  { name: "promotion", when: (f) => promotionOf(f) !== null, owed: (f) => [{ id: `promotion:${promotionOf(f)}`, reason: "stack rebase" }] },
  { name: "conflict", when: (f) => f.pr.gh.hasConflicts, owed: (f) => [{ id: `conflict:${f.pr.gh.baseHead}`, reason: "conflict with base" }] },
  { name: "ci", when: (f) => f.pr.gh.isCiFailing, owed: (f) => [{ id: `ci:${f.pr.gh.head}`, reason: "failing CI" }] },
  { name: "changes", when: () => true, owed: (f) => f.pr.gh.changeRequestsAtHead.map((review) => ({ id: `change:${review.id}`, reason: "changes requested" })) },
  { name: "threads", when: () => true, owed: (f) => threadsAwaitingAuthor(f.pr.gh, f.me).map((thread) => ({ id: `thread:${thread.id}:${thread.lastId}`, reason: "thread awaits author" })) },
  { name: "drop", when: () => true, owed: (f) => (f.pr.gh.dequeued === null ? [] : [{ id: `drop:${f.pr.gh.dequeued.id}`, reason: "removed from merge queue" }]) },
], [], () => [])

const cutoffOf = (f: OwedFacts): number | null => {
  const { gh } = f.pr
  const route = routeOf(gh.number, "review")
  const frozen = f.ledger.assignments.find((assignment) => assignment.route === route && assignment.scope === gh.head)?.ids.find((id) => id.startsWith(EXTERNAL_CUTOFF))
  if (frozen === undefined) return gh.myLastReviewSubmittedAt
  if (frozen === `${EXTERNAL_CUTOFF}none`) return null
  const parsed = Number(frozen.slice(EXTERNAL_CUTOFF.length))
  if (!Number.isSafeInteger(parsed) || parsed < 0 || frozen !== `${EXTERNAL_CUTOFF}${parsed}`) throw new Error(`PR #${gh.number} has an invalid external review cutoff`)
  return parsed
}
const wantsReview = (f: OwedFacts) => f.pr.gh.requestedReviewers.includes(f.me) || f.pr.gh.approvalsShort > 0 || f.pr.gh.myLastVerdict?.state === "CHANGES_REQUESTED"
const asksOwed = (f: OwedFacts) => {
  const cutoff = cutoffOf(f)
  return f.pr.gh.reviewAsks.filter((ask) => cutoff === null || ask.createdAt > cutoff)
}

const REVIEW_OWED = obligations<OwedFacts>([
  { name: "wanted", when: (f) => wantsReview(f) && f.pr.gh.myLastReviewAt !== f.pr.gh.head, owed: (f) => [{ id: `review-head:${f.pr.gh.head}`, reason: "review wanted" }] },
  { name: "asks", when: () => true, owed: (f) => asksOwed(f).map((ask) => ({ id: `ask:${ask.id}`, reason: "review asked again" })) },
  manualReview("review"),
], [], () => [])

const isCreditedOn = (f: OwedFacts, lane: LaneName, scope: (scope: string) => boolean) => {
  const route = routeOf(f.pr.gh.number, lane)
  return f.ledger.receipts.some((receipt) => receipt.route === route && receipt.generation === generationOf(f.ledger, route) && scope(receipt.scope))
}
const isSelfReviewed = (f: OwedFacts) => isCreditedOn(f, "self-review", () => true)
const fixAssignmentIds = (f: SelfReviewFacts) => f.fix.assigned.flatMap((standing) => standing.assignmentIds)
const SELF_REVIEW_OWED = obligations<SelfReviewFacts>([
  { name: "once", when: (f) => !isSelfReviewed(f), owed: (f) => [{ id: `self-review:${f.pr.gh.head}`, reason: "self-review as it opens" }] },
  manualReview("self-review"),
], [{
  name: "fixNotOwed",
  holds: (f) => f.pr.gh.isDraft || (f.fix.outstanding.length === 0 && f.fix.assigned.length === 0),
  reason: (f) => fixAssignmentIds(f).length === 0 ? "self-review waits: fix owed" : `self-review waits: fix owed (assignment ${fixAssignmentIds(f).join(", ")})`,
}], fixAssignmentIds)

const HELD_REPLY_OWED = obligations<OwedFacts>([
  { name: "asks", when: () => true, owed: (f) => f.pr.gh.heldReplyAsks.map((ask) => ({ id: `reply:${ask.id}`, reason: "reply while review held" })) },
], [], () => [])
const isFixedAtHead = (f: OwedFacts) => isCreditedOn(f, "fix", (scope) => scope === f.pr.gh.head)
const REREQUEST_OWED = obligations<OwedFacts>([
  { name: "answered", when: isFixedAtHead, owed: (f) => f.pr.gh.rereviewOwedBy.map((login) => ({ id: `rerequest:${f.pr.gh.head}:${login}`, reason: `@${login}'s change request answered` })) },
], [], () => [])
const NUDGE_OWED = obligations<OwedFacts>([
  { name: "head", when: () => true, owed: (f) => [{ id: `nudge:${f.pr.gh.head}`, reason: "ask review bot" }] },
], [], () => [])
const CLEANUP_OWED = obligations<OwedFacts>([
  { name: "sessions", when: () => true, owed: (f) => Object.values(f.pr.memory.sessions).filter((session) => session !== undefined).map((session) => ({ id: `cleanup:${session.id}`, reason: "retire merged session" })) },
], [], () => [])

const OWED: Readonly<Record<LaneName, (f: OwedFacts) => Owed>> = {
  fix: FIX_OWED,
  review: REVIEW_OWED,
  "self-review": (f) => SELF_REVIEW_OWED({ ...f, fix: evaluate(f.pr, "fix", f.me, f.ledger, []) }),
  "held-reply": HELD_REPLY_OWED,
  nudge: NUDGE_OWED,
  rerequest: REREQUEST_OWED,
  cleanup: CLEANUP_OWED,
}

export const obligationsOf = (pr: PullRequest, lane: LaneName, me: string, ledger: Ledger): Owed => OWED[lane]({ pr, me, ledger })

const evaluate = (pr: PullRequest, lane: LaneName, me: string, ledger: Ledger, checks: readonly Rule<PullRequest, string>[]): ObligationEvaluation =>
  evaluateObligations({ checks, obligations: (subject, reviewer) => obligationsOf(subject, lane, reviewer, ledger) }, pr, me, ledger, { route: routeOf(pr.gh.number, lane), scope: lane === "cleanup" ? "merged" : pr.gh.head })

export const standingOf = (pr: PullRequest, lane: LaneName, me: string, ledger: Ledger, checks: readonly Rule<PullRequest, string>[]): ObligationEvaluation =>
  evaluate(pr, lane, me, { ...ledger, assignments: ledger.assignments.filter((assignment) => assignment.route.startsWith(`pr:${pr.gh.number}:`)) }, checks)

export const assignmentOf = (pr: PullRequest, lane: LaneName, me: string, ledger: Ledger, checks: readonly Rule<PullRequest, string>[]) => {
  const evaluation = standingOf(pr, lane, me, ledger, checks)
  if (evaluation.outstanding.length === 0) return null
  const ids = evaluation.outstanding.map((entry) => entry.id)
  if (lane === "review" && !ledger.assignments.some((assignment) => assignment.route === evaluation.route && assignment.scope === evaluation.scope))
    ids.push(`${EXTERNAL_CUTOFF}${pr.gh.myLastReviewSubmittedAt ?? "none"}`)
  return { route: evaluation.route, scope: evaluation.scope, ids }
}

export type PrExplanation = ReturnType<typeof explainPr>
type ExplanationState = { pr: PullRequest; me: string; switches: Switches }

export const MOVES: readonly Move<ExplanationState>[] = [
  { name: "Fixing on", apply: (state) => ({ ...state, switches: { ...state.switches, fixing: "on" } }) },
  { name: "Reviewing on", apply: (state) => ({ ...state, switches: { ...state.switches, reviewing: "on" } }) },
  { name: "Press Fix", apply: (state) => ({ ...state, pr: { ...state.pr, memory: presses.press(state.pr.memory, "fix", null) } }) },
  { name: "Press Review", apply: (state) => ({ ...state, pr: { ...state.pr, memory: presses.press(state.pr.memory, state.pr.gh.author === state.me ? "self-review" : "review", null) } }) },
]

const starts = (evaluation: ObligationEvaluation) => evaluation.decision.kind === "start" && evaluation.outstanding.length > 0

export const explainPr = (pr: PullRequest, me: string, ledger: Ledger, lanes: readonly Lane[], switches: Switches) => {
  const state: ExplanationState = { pr, me, switches }
  const evaluate = (laneName: LaneName) => {
    const lane = lanes.find((item) => item.name === laneName)
    if (lane === undefined) throw new Error(`Unknown PR lane: ${laneName}`)
    const subjectOf = (state: ExplanationState) => asSeenBy(state.pr, laneName, lane.switch === null ? "off" : state.switches[lane.switch])
    const evaluationOf = (state: ExplanationState) => {
      const subject = subjectOf(state)
      const evaluation = standingOf(subject, laneName, state.me, ledger, lane.rules)
      return { ...evaluation, checks: withReads(evaluation.checks, READS, subject, state.me) }
    }
    const evaluation = evaluationOf(state)
    return {
      ...evaluation,
      wouldOpen: wouldOpen(state, MOVES, evaluationOf, starts, evaluation.checks.filter((check) => !check.passed).flatMap((check) => check.reads.map((read) => read.path)), (before, after) => differingLeaves(subjectOf(before), subjectOf(after))),
    }
  }
  const history = ledger.receipts.filter((receipt) => receipt.route.startsWith(`pr:${pr.gh.number}:`))
  return {
    number: pr.gh.number,
    head: pr.gh.head,
    row: explainRow(pr, me, switches, ledger),
    lanes: {
      fix: evaluate("fix"), review: evaluate("review"), "self-review": evaluate("self-review"),
      nudge: evaluate("nudge"), rerequest: evaluate("rerequest"), "held-reply": evaluate("held-reply"), cleanup: evaluate("cleanup"),
    },
    history: { total: history.length, recent: history.slice(-100) },
  }
}

