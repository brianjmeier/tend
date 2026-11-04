import { differingLeaves, evaluateObligations, generationOf, minted, onRoute, obligations, traceRule, wouldOpen, type Move, type Ledger, type Obligation, type ObligationEvaluation, type Owed, type Rule } from "../rules-engine"
import { doesPass } from "../rules-engine/rules"
import { asSeenBy } from "../lanes/lane"
import { presses } from "../lanes/memory"
import { BOT_ONLY_ROUND } from "./bot-rounds"
import { approvalIdOf, EJECTION, MANUAL_FOLLOWUPS, SELF_REVIEW_ROUND_AT, ejectionEventOf, ejectionIdOf, fixObligations, FLAKY, manualReview, owesOnlyBots, REAL, reviewObligations, reviseObligations, waitingBotFindingsOf } from "./obligations"
import { isFixable, isFixSwitchedOn, reviewBotAskStampOf } from "./rules"
import { flakeFilingOf } from "./filings"
import { APPROVED, roundsIn } from "../revision-loop"
import type { Lane } from "./lanes"
import { secondPassObligations } from "./second-pass"
import type { LaneName, PullRequest, Switches } from "./memory"

const EXTERNAL_CUTOFF = "external-review-cutoff:"
const DRAFT_AT_START = "draft-at-start:"
const SELF_REVIEW_ROUND = "self-review:"
export const SELF_REVIEW_APPROVED = APPROVED

export const routeOf = (number: number, lane: LaneName): string => `pr:${number}:${lane}`

type OwedFacts = { pr: PullRequest; me: string; ledger: Ledger }
type SelfReviewFacts = OwedFacts & { fix: ObligationEvaluation; revise: ObligationEvaluation }

const cutoffOf = (f: OwedFacts): number | null => {
  const { gh } = f.pr
  const route = routeOf(gh.number, "review")
  const frozen = onRoute(f.ledger, route).assignments.find((assignment) => assignment.scope === gh.head)?.ids.find((id) => id.startsWith(EXTERNAL_CUTOFF))
  if (frozen === undefined) return gh.myLastReviewSubmittedAt
  if (frozen === `${EXTERNAL_CUTOFF}none`) return null
  const parsed = Number(frozen.slice(EXTERNAL_CUTOFF.length))
  if (!Number.isSafeInteger(parsed) || parsed < 0 || frozen !== `${EXTERNAL_CUTOFF}${parsed}`) throw new Error(`PR #${gh.number} has an invalid external review cutoff`)
  return parsed
}
const receiptsOn = (f: OwedFacts, lane: LaneName) => {
  const route = routeOf(f.pr.gh.number, lane)
  const generation = generationOf(f.ledger, route)
  return onRoute(f.ledger, route).receipts.filter((receipt) => receipt.generation === generation)
}
const isCreditedOn = (f: OwedFacts, lane: LaneName, scope: (scope: string) => boolean) => receiptsOn(f, lane).some((receipt) => scope(receipt.scope))
const selfReviewRoundsOf = (f: OwedFacts) => roundsIn(receiptsOn(f, "self-review"))
const hasReturned = (f: OwedFacts) => generationOf(f.ledger, routeOf(f.pr.gh.number, "self-review")) > 0
const hasRound = (f: OwedFacts) => {
  const route = routeOf(f.pr.gh.number, "self-review")
  const generation = generationOf(f.ledger, route)
  return onRoute(f.ledger, route).assignments.some((assignment) => assignment.generation === generation && assignment.status !== "abandoned")
}
const isFixTaken = (f: OwedFacts) => f.pr.memory.pending === "fix" || f.pr.memory.instruction?.by === "station" || doesPass([isFixable, isFixSwitchedOn], f.pr, f.me)
const isFixWaitedOn = (f: SelfReviewFacts) => f.fix.assigned.length > 0 || (f.fix.outstanding.length > 0 && isFixTaken(f))
const fixAssignmentIds = (f: SelfReviewFacts) => f.fix.assigned.flatMap((standing) => standing.assignmentIds)
const isReviseWaitedOn = (f: SelfReviewFacts) => f.revise.assigned.length > 0 || f.revise.outstanding.length > 0
const reviseAssignmentIds = (f: SelfReviewFacts) => f.revise.assigned.flatMap((standing) => standing.assignmentIds)
const waitedIdsOf = (f: SelfReviewFacts) => [...fixAssignmentIds(f), ...reviseAssignmentIds(f)]
const SELF_REVIEW_OWED = obligations<SelfReviewFacts>([
  { name: "round", when: (f) => !hasRound(f), owed: (f) => [{ id: `${SELF_REVIEW_ROUND}${f.pr.gh.head}`, reason: hasReturned(f) ? "self-review of the work back from Workers" : "self-review as it opens" }] },
  manualReview("self-review"),
], [{
  name: "fixNotOwed",
  holds: (f) => !isFixWaitedOn(f) && !isReviseWaitedOn(f),
  reason: (f) => waitedIdsOf(f).length === 0 ? "self-review waits: fix owed or findings going back to Workers" : `self-review waits: fix owed or findings going back to Workers (assignment ${waitedIdsOf(f).join(", ")})`,
}], waitedIdsOf)

const HELD_REPLY_OWED = obligations<OwedFacts>([
  { name: "asks", when: () => true, owed: (f) => f.pr.gh.heldReplyAsks.map((ask) => ({ id: `reply:${ask.id}`, reason: "reply while review held" })) },
], [], () => [])
const isFixedAtHead = (f: OwedFacts) => isCreditedOn(f, "fix", (scope) => scope === f.pr.gh.head)
const REREQUEST_OWED = obligations<OwedFacts>([
  { name: "answered", when: isFixedAtHead, owed: (f) => [
    ...f.pr.gh.rereviewOwedBy.map((login) => ({ id: `rerequest:${f.pr.gh.head}:${login}`, reason: `@${login}'s change request answered` })),
    ...f.pr.gh.offHoursDismissals.map((review) => ({ id: `dismiss:${review.id}`, reason: `@${review.by}'s off-hours change request fixed: dismissed` })),
  ] },
], [], () => [])
const NUDGE_OWED = obligations<OwedFacts>([
  { name: "head", when: () => true, owed: (f) => [{ id: `nudge:${reviewBotAskStampOf(f.pr)}`, reason: "ask review bot" }] },
], [], () => [])
const CLEANUP_OWED = obligations<OwedFacts>([
  { name: "sessions", when: () => true, owed: (f) => Object.values(f.pr.memory.sessions).filter((session) => session !== undefined).map((session) => ({ id: `cleanup:${session.id}`, reason: "retire merged session" })) },
], [], () => [])

type Judged = { event: string; isFlaky: boolean }
const isVerdict = (scope: string) => scope === FLAKY || scope === REAL
const judgedOf = (f: OwedFacts): Judged[] => {
  const last = receiptsOn(f, "verdict").filter((receipt) => receipt.id.startsWith(EJECTION) && isVerdict(receipt.scope)).at(-1)
  return last === undefined ? [] : [{ event: ejectionEventOf(last.id), isFlaky: last.scope === FLAKY }]
}
const owedOnce = (f: OwedFacts, lane: LaneName, owed: readonly Obligation[]) => {
  const credited = new Set(receiptsOn(f, lane).map((receipt) => receipt.id))
  return owed.filter((obligation) => typeof obligation.id !== "string" || !credited.has(obligation.id))
}
const hasRebaseMovedOn = (f: OwedFacts, judged: Judged) => receiptsOn(f, "rebase").some((receipt) => receipt.id === `rebase:${judged.event}` && receipt.scope !== f.pr.gh.head)
const isFlakeFiled = (f: OwedFacts, judged: Judged) => {
  const flake = flakeFilingOf(f.pr.filings)
  return flake?.event === judged.event && flake.state === "accepted"
}
const isRequeueDue = (f: OwedFacts) => (judged: Judged) => (judged.isFlaky && isFlakeFiled(f, judged)) || (!judged.isFlaky && hasRebaseMovedOn(f, judged))

type VerdictFacts = SelfReviewFacts & { selfReview: ObligationEvaluation }
const isSelfReviewWaitedOn = (f: VerdictFacts) => f.selfReview.assigned.length > 0 || f.selfReview.outstanding.length > 0
const waitedOnIds = (f: VerdictFacts) => [...fixAssignmentIds(f), ...reviseAssignmentIds(f), ...f.selfReview.assigned.flatMap((standing) => standing.assignmentIds)]
const VERDICT_OWED = obligations<VerdictFacts>([
  { name: "ejected", when: () => true, owed: (f) => owedOnce(f, "verdict", (f.pr.gh.dequeued === null ? [] : [f.pr.gh.dequeued]).map((ejected) => ({ id: ejectionIdOf(ejected.id), reason: "the merge queue ejected it" }))) },
], [{
  name: "fixAndSelfReviewIdle",
  holds: (f) => !isFixWaitedOn(f) && !isReviseWaitedOn(f) && !isSelfReviewWaitedOn(f),
  reason: (f) => waitedOnIds(f).length === 0 ? "the verdict waits: fix or self-review owed" : `the verdict waits: fix or self-review owed (assignment ${waitedOnIds(f).join(", ")})`,
}], waitedOnIds)
const FOLLOWUPS_OWED = obligations<OwedFacts>([
  { name: "approved", when: () => true, owed: (f) => owedOnce(f, "followups", f.pr.gh.approvals.map((approval) => ({ id: approvalIdOf(approval), reason: `@${approval.by} approved it` }))) },
  { name: "pressed", when: (f) => f.pr.memory.pressed && f.pr.memory.pressedFor === "followups", owed: () => [{ id: minted(MANUAL_FOLLOWUPS), reason: "you asked to read the approvals again" }] },
], [], () => [])
const REBASE_OWED = obligations<OwedFacts>([
  { name: "real", when: () => true, owed: (f) => owedOnce(f, "rebase", judgedOf(f).filter((judged) => !judged.isFlaky).map((judged) => ({ id: `rebase:${judged.event}`, reason: "a real failure: rebase it on GitHub" }))) },
], [], () => [])
const REQUEUE_OWED = obligations<OwedFacts>([
  { name: "judged", when: () => true, owed: (f) => owedOnce(f, "requeue", judgedOf(f).filter(isRequeueDue(f)).map((judged) => ({ id: `requeue:${judged.event}`, reason: "back in the merge queue" }))) },
  { name: "dropped", when: () => true, owed: (f) => (f.pr.droppedAutoMerge === null ? [] : owedOnce(f, "requeue", [{ id: `auto-merge:${f.pr.droppedAutoMerge.at}:${f.pr.gh.head}`, reason: "auto merge Tend dropped goes back on" }])) },
], [], () => [])

const OWED: Readonly<Record<LaneName, (f: OwedFacts) => Owed>> = {
  fix: fixObligations,
  "second-pass": secondPassObligations,
  review: (f) => reviewObligations({ ...f, cutoff: cutoffOf(f) }),
  revise: reviseObligations,
  "self-review": (f) => SELF_REVIEW_OWED({ ...f, fix: evaluate(f.pr, "fix", f.me, f.ledger, []), revise: evaluate(f.pr, "revise", f.me, f.ledger, []) }),
  verdict: (f) => VERDICT_OWED({ ...f, fix: evaluate(f.pr, "fix", f.me, f.ledger, []), revise: evaluate(f.pr, "revise", f.me, f.ledger, []), selfReview: evaluate(f.pr, "self-review", f.me, f.ledger, []) }),
  followups: FOLLOWUPS_OWED,
  rebase: REBASE_OWED,
  requeue: REQUEUE_OWED,
  "held-reply": HELD_REPLY_OWED,
  nudge: NUDGE_OWED,
  rerequest: REREQUEST_OWED,
  cleanup: CLEANUP_OWED,
}

export const obligationsOf = (pr: PullRequest, lane: LaneName, me: string, ledger: Ledger): Owed => OWED[lane]({ pr, me, ledger })

const evaluate = (pr: PullRequest, lane: LaneName, me: string, ledger: Ledger, checks: readonly Rule<PullRequest, string>[]): ObligationEvaluation =>
  evaluateObligations({ checks, obligations: (subject, reviewer) => obligationsOf(subject, lane, reviewer, ledger) }, pr, me, ledger, { route: routeOf(pr.gh.number, lane), scope: lane === "cleanup" ? "merged" : pr.gh.head })

export const standingOf = (pr: PullRequest, lane: LaneName, me: string, ledger: Ledger, checks: readonly Rule<PullRequest, string>[]): ObligationEvaluation =>
  evaluate(pr, lane, me, ledger, checks)

export const assignmentOf = (pr: PullRequest, lane: LaneName, me: string, ledger: Ledger, checks: readonly Rule<PullRequest, string>[]) => {
  const evaluation = standingOf(pr, lane, me, ledger, checks)
  if (evaluation.outstanding.length === 0) return null
  const waiting = new Set(lane === "fix" ? waitingBotFindingsOf(pr, me).map((finding) => finding.id) : [])
  const ids = evaluation.outstanding.map((entry) => entry.id).filter((id) => !waiting.has(String(id)))
  if (ids.length === 0) return null
  if (lane === "review" && !onRoute(ledger, evaluation.route).assignments.some((assignment) => assignment.scope === evaluation.scope))
    ids.push(`${EXTERNAL_CUTOFF}${pr.gh.myLastReviewSubmittedAt ?? "none"}`)
  if (lane === "fix" && !pr.memory.pressed && pr.memory.instruction === null && owesOnlyBots(pr, me)) ids.push(BOT_ONLY_ROUND)
  if (lane === "self-review") ids.push(`${DRAFT_AT_START}${pr.gh.isDraft}`, `${SELF_REVIEW_ROUND_AT}${selfReviewRoundsOf({ pr, me, ledger }) + 1}`)
  return { route: evaluation.route, scope: evaluation.scope, ids }
}

export const wasDraftWhenAssigned = (ledger: Ledger, assignmentId: string | null): boolean =>
  ledger.assignments.some((assignment) => assignment.id === assignmentId && assignment.ids.includes(`${DRAFT_AT_START}true`))

type ExplanationState = { pr: PullRequest; me: string; switches: Switches }

const MOVES: readonly Move<ExplanationState>[] = [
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
    const evaluationOf = (state: ExplanationState) => standingOf(subjectOf(state), laneName, state.me, ledger, lane.rules)
    const subject = subjectOf(state)
    const evaluation = evaluationOf(state)
    return {
      ...evaluation,
      checks: evaluation.checks.map((check, index) => ({ ...check, reads: traceRule(lane.rules[index]!, subject, me).reads })),
      wouldOpen: wouldOpen(state, MOVES, evaluationOf, starts, (before, after) => differingLeaves(subjectOf(before), subjectOf(after)), 2),
    }
  }
  const history = ledger.receipts.filter((receipt) => receipt.route.startsWith(`pr:${pr.gh.number}:`))
  return {
    number: pr.gh.number,
    head: pr.gh.head,
    lanes: {
      fix: evaluate("fix"), "second-pass": evaluate("second-pass"), revise: evaluate("revise"), review: evaluate("review"), "self-review": evaluate("self-review"), verdict: evaluate("verdict"), followups: evaluate("followups"), rebase: evaluate("rebase"), requeue: evaluate("requeue"),
      nudge: evaluate("nudge"), rerequest: evaluate("rerequest"), "held-reply": evaluate("held-reply"), cleanup: evaluate("cleanup"),
    },
    history: { total: history.length, recent: history.slice(-100) },
  }
}

