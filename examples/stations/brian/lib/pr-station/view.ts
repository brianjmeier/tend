import { CI_GAP_WORDS, type CiGap } from "./head-checks"
import { doesPass } from "../rules-engine/rules"

import type { IconName, LifeState } from "tend/kit"

import type { RuleLine } from "../merge-rules"
import { commentedBy, isReadyToLand, isStacked, myLastReviewOf, short, threadsAwaitingAuthor, type GitHubFacts, type Head, type MyReview, type Queue } from "./facts"
import { fixLane, followupsLane, lanes, reviewLane, routeOf, verdictLane, type Lane } from "./lanes"
import { droppedWords } from "./auto-merge-drops"
import { blockedWords, type ScopeVerb } from "./workflow-scope"
import { isFollowupOfFollowup, PURPOSE, refusedFilingsOf, type Refused } from "./filings"
import type { Mode, SwitchName } from "./memory"
import { cardRefusalOf, currentSession, workersOf, hasLandedAt, HELD_SECTION, type HeldSection, reviewOnDeskOf, heldWordOf, isHeldAt, isReleasedAt, presses, refusalOf, underMode, wordOf, type HeldFor, type Landed, type LaneName, type PullRequest, type Question, type Review, type Session, type Switches, type Verdict, type Departure } from "./memory"
import { HELD_FOR } from "../landing-judgment"
import type { Holder } from "../pr-leases"
import { listOf } from "../text"

import type { SessionPeerRef } from "tend"
import { NO_PROJECTS, projectFiled, type Project, type ProjectIndex, type TicketKey } from "../projects"
import type { FiledAs } from "../item-shapes"
import { pick, pickAll } from "../rules-engine/rules"
import { isUnresolvedEffect, isWaitingForMemory, troubleOf, type Failure, type Trouble } from "../lanes/memory"
import { stationTroubleHeadline, stationTroubleOf } from "../lanes/station-trouble"
import { isParkedAt, waitingWordOf } from "../lanes/parking"
import { engineFor, trace, type Table, type Branch, type Check, type Ledger, type ObligationEvaluation, type Rule, type Shown } from "../rules-engine"
import { standingOf } from "./policy"
import { isClimbable, isStallAskOpen, progressOf, stationWriteOf, type Progress } from "./progress"
import { stalledWords, stepOf } from "./ladder"
import type { ReviewerRule } from "./reviewer-rule"
import { findingsOpenWord } from "../revision-loop"
import { botFindingsOf, findingsAtHeadOf, isFixerPaused, type BotFinding } from "./obligations"
import { leaseTargetsOf, type LeaseTarget } from "./lease-targets"
import { blockersOf, blockerWords } from "../pr-gates"
import { GATE_LABEL, VERB, isOnlyWaiting, placed, VERDICT_WORD, WAIT_ID, type Plate, type Press } from "./view-presentation"
export type { Plate, Press } from "./view-presentation"
export { GATE_LABEL, VERB, isOnlyWaiting, placed, PLATE, PLATES, PRESS, VERDICT_WORD, WAIT_ID } from "./view-presentation"
import { isSecondPassOwed, givenUpLaneOf, givenUpReadingOf, givenUpWorkOf, isHeldByRules, hasGivenUp, hasGivenUpReading, hasMyChangeRequest, isNotAdr, isAsked, isAuthor, isBusy, isCiGreenForReview, isClaimedByAnother, isMine, isMuted, isNotReviewedAtHead, isNotWaitingOnSubWorker, isOpenForReview, isRunning, isStopping, isUnreviewedAtHead, leadingRefusal, liveClaimerOf, owesFix as isFixOwed, stops, waits, wantsReview, type Holds } from "./rules"

export type LaterGroup = "waiting" | "with-author" | "drafts" | "muted"
export type Tone = "bad" | "warn" | "ok" | "none"
export type GateId = "ci" | "review" | "rebase" | "land"
export type Gate = { id: GateId; tone: Tone; facts: string[] }

export type Held = { side: "review" | "fix"; conversation: string | null; heldFor: readonly HeldFor[]; explains: Head }

export type Verb = { readonly id: string; readonly label: string; readonly icon: IconName; readonly action: string; readonly input: object; readonly danger?: true; readonly title?: string }

export type Choice = { id: string; label: string; consequence: string; act: { verb: Verb; doing: string } | null }
export type Decision = { eyebrow: string; question: string; reasons: string[]; stale: string | null; choices: Choice[]; conversation: string | null; section: HeldSection }

export type BotPause = { rounds: number; findings: readonly BotFinding[] }
export const botPauseWords = (pause: BotPause) => `Fixer paused after ${pause.rounds} bot-only rounds: ${pause.findings.length === 1 ? "1 bot finding waits" : `${pause.findings.length} bot findings wait`} for you`
const botPauseOf = (pr: PullRequest, me: string): BotPause | null => (isAuthor(pr, me) && isFixerPaused(pr, me) ? { rounds: pr.botRounds.limit, findings: botFindingsOf(pr, me) } : null)

export type WorkEvidence = { owed: string[]; inProgress: string[]; handled: string[]; suspended: string | null }
const workOf = (evaluation: ObligationEvaluation): WorkEvidence => ({
  owed: evaluation.outstanding.map((entry) => entry.reason),
  inProgress: evaluation.assigned.map((entry) => entry.reason),
  handled: evaluation.satisfied.map((entry) => entry.reason),
  suspended: evaluation.suspended?.reason ?? null,
})

export type LeaseSession = { id: string; name: string }
export type OtherSession = LeaseSession & { title: string | null }
export type { LeaseTarget }
export type RowLease = { holder: { kind: "station"; name: string } | { kind: "session"; id: string; name: string } | null; asks: { id: string; name: string; why: string }[]; idleSince: string | null; targets: LeaseTarget[]; blockers: { id: string; words: string }[] }
export type Row = {
  number: number; title: string; url: string; author: string; head: Head; branch: string; base: string
  ticket: TicketKey | null; project: Project | null
  isMine: boolean; isDraft: boolean; isMuted: boolean
  isStopping: boolean
  isLanding: boolean
  landing: Landed<LaneName> | null
  pending: LaneName | null
  waits: string[]
  leaseSession: LeaseSession | null
  lease: RowLease | null
  actionError: string | null
  waitingHours: number
  parent: number | null
  stackedOn: number | null
  alsoAsked: string[]
  commentsNeedingNoWork: string[]
  botPause: BotPause | null
  rulings: readonly string[]
  mergeRules: readonly RuleLine[]
  mergeRulesNotice: string | null
  preview: string | null
  followupsForSpec: string[]
  plate: Plate; plateLabel: string; isWorking: boolean; isLanded: boolean; state: LifeState; laterGroup: LaterGroup | null
  headline: string
  headlineTone: Tone
  headlineGate: GateId | null
  press: Press
  next: string | null; then: string[]
  gates: Gate[]
  question: Question | null
  draft: Review | null
  held: Held | null
  decision: Decision | null
  reviewOnDesk: Review | null
  isReviewPublic: boolean; session: Session | null; instruction: string | null
  /** The PR's one author Worker and one reviewer, by session id. */
  workers: { author: string | null; reviewer: string | null }
  /** A fixer stands on the board and none is already on its way: Send to Workers would move it. */
  canSendToWorkers: boolean
  /** Lanes whose last write was cut off before Tend recorded whether it ran: each takes a Settle press. */
  settleLanes: readonly string[]
  /** A fixer sent to Workers: leaving once it rests, or gone, and who sent it and why. */
  departure: (Departure & { left: boolean }) | null
  whyNot: { fix: string[]; review: string[] }
  why: Shown<Situation>["passedOver"]
  work: { fix: WorkEvidence; review: WorkEvidence }
}

const wasDequeued = (gh: GitHubFacts) => gh.dequeued !== null
const isLanding = (gh: GitHubFacts) => gh.isQueued || gh.isAutoMergeOn
const isOnItsWay = (gh: GitHubFacts) => gh.isQueued || (gh.isAutoMergeOn && !gh.isDraft && isReadyToLand(gh))
const hasReviewedAnOlderHead = (gh: GitHubFacts) => gh.myLastReviewAt !== null && gh.myLastReviewAt !== gh.head

type OnFacts = (gh: GitHubFacts, me: string) => boolean
const always: OnFacts = () => true

type GateRule = { readonly tone: Tone; readonly holds: OnFacts; readonly says: (gh: GitHubFacts, me: string) => string }
const gate = (tone: Tone, holds: OnFacts, says: GateRule["says"]): GateRule => ({ tone, holds, says })
const mentions = (logins: string[]) => logins.map((login) => `@${login}`).join(", ")
const threadsReason = (gh: GitHubFacts, me: string) => `${threadsAwaitingAuthor(gh, me).length} threads await you`
const asksReason = (gh: GitHubFacts) => `asked ${mentions(gh.requestedReviewers)}`
const hasStaleChangeRequest: OnFacts = (gh) => gh.changesRequestedAtOlderHeadBy.length > 0
const rereviewWaitReason = (gh: GitHubFacts) => {
  const isReasked = (login: string) => gh.requestedReviewers.includes(login)
  const waitedOn = gh.changesRequestedAtOlderHeadBy.filter((login) => !isReasked(login))
  const reasked = gh.changesRequestedAtOlderHeadBy.filter(isReasked)
  return [
    ...(waitedOn.length > 0 ? [`waiting for ${mentions(waitedOn)} to re-review`] : []),
    ...(reasked.length > 0 ? [`re-review asked of ${mentions(reasked)}`] : []),
  ].join(" · ")
}
const CI: readonly GateRule[] = [
  gate("bad", (gh) => gh.isCiFailing, () => "✕ failing"),
  gate("warn", (gh) => gh.ciGap === "unknown", () => CI_GAP_WORDS.unknown),
  gate("warn", (gh) => gh.ciGap === "not-run", () => CI_GAP_WORDS["not-run"]),
  gate("ok", (gh) => gh.isCiGreen, () => "✓ green"),
  gate("warn", always, () => "running"),
]
const REVIEW: readonly GateRule[] = [
  gate("bad", (gh) => gh.hasChangesRequested, () => "changes requested"),
  gate("bad", (gh) => gh.commentedReviewsAtHead.length > 0, () => "review comments"),
  gate("bad", (gh, me) => threadsAwaitingAuthor(gh, me).length > 0, threadsReason),
  gate("warn", hasStaleChangeRequest, rereviewWaitReason),
  gate("ok", (gh) => gh.isApproved, () => "approved"),
  gate("warn", (gh) => gh.requestedReviewers.length > 0, asksReason),
  gate("warn", always, () => "waiting for a review"),
]
const REBASE: readonly GateRule[] = [
  gate("bad", (gh) => gh.hasConflicts, (gh) => `${gh.headRef} → ${gh.baseRef} · conflict`),
  gate("ok", always, (gh) => `${gh.headRef} → ${gh.baseRef}`),
]
const LAND: readonly GateRule[] = [
  gate("bad", wasDequeued, (gh) => `dropped from the merge queue · ${gh.dequeued?.reason}`),
  gate("ok", (gh) => gh.isQueued, () => "in the merge queue"),
  gate("ok", (gh) => gh.isAutoMergeOn, () => "auto merge on"),
  gate("warn", isReadyToLand, () => "ready"),
  gate("none", always, () => "auto merge off"),
]
const GATES: readonly { readonly id: GateId; readonly table: readonly GateRule[] }[] = [{ id: "ci", table: CI }, { id: "review", table: REVIEW }, { id: "rebase", table: REBASE }, { id: "land", table: LAND }]

export const gatesOf = (gh: GitHubFacts, me: string): Gate[] =>
  GATES.map(({ id, table }) => {
    const picked = pick(table, gh, me)
    return { id, tone: picked.tone, facts: [picked.says(gh, me)] }
  })

const SCOPE_GATE: Readonly<Record<ScopeVerb, GateId>> = { "auto-merge": "land", rebase: "rebase" }
const withWorkflowScope = (gates: Gate[], pr: PullRequest): Gate[] => {
  const block = pr.workflowScope
  if (block === null) return gates
  return gates.map((gate) => (gate.id === SCOPE_GATE[block.verb] ? { id: gate.id, tone: "bad", facts: [blockedWords] } : gate))
}

const withRulesHold = (gates: Gate[], pr: PullRequest, me: string): Gate[] =>
  isHeldByRules(pr, me) && isReadyToLand(pr.gh) ? gates.map((gate) => (gate.id === "land" ? { id: gate.id, tone: "warn", facts: ["held"] } : gate)) : gates
const withDroppedAutoMerge = (gates: Gate[], pr: PullRequest): Gate[] => {
  const dropped = pr.droppedAutoMerge
  if (dropped === null || pr.gh.isAutoMergeOn) return gates
  return gates.map((gate) => (gate.id === "land" ? { id: gate.id, tone: "bad", facts: [droppedWords(dropped)] } : gate))
}

type Next = { tone: Tone; gate: GateId; holds: OnFacts; says: (pr: PullRequest, me: string) => string }
const rebaseTarget = (pr: PullRequest) => (pr.parent === null ? pr.gh.baseRef : `#${pr.parent.gh.number}`)
const byClause = (logins: string[]) => (logins.length === 0 ? "" : ` by ${mentions(logins)}`)
const NEXT: Next[] = [
  { tone: "bad",  gate: "land",   holds: wasDequeued,                                  says: (pr) => `dropped from the merge queue — ${pr.gh.dequeued?.reason}` },
  { tone: "bad",  gate: "rebase", holds: (gh) => gh.hasConflicts,                      says: (pr) => `conflict with ${rebaseTarget(pr)}` },
  { tone: "bad",  gate: "ci",     holds: (gh) => gh.isCiFailing,                       says: () => "failing" },
  { tone: "bad",  gate: "review", holds: (gh) => gh.hasChangesRequested,               says: (pr) => `changes requested${byClause(pr.gh.changesRequestedAtHeadBy)}` },
  { tone: "bad",  gate: "review", holds: (gh) => !isReadyToLand(gh) && gh.commentedReviewsAtHead.length > 0, says: (pr) => `review comments${byClause(commentedBy(pr.gh))}` },
  { tone: "bad",  gate: "review", holds: (gh, me) => !isReadyToLand(gh) && threadsAwaitingAuthor(gh, me).length > 0, says: (pr, me) => `answer ${threadsAwaitingAuthor(pr.gh, me).length} threads` },
  { tone: "warn", gate: "review", holds: hasStaleChangeRequest,                        says: (pr) => rereviewWaitReason(pr.gh) },
  { tone: "warn", gate: "review", holds: (gh) => !gh.isApproved,                       says: () => "waiting for approval" },
  { tone: "warn", gate: "land",   holds: (gh) => isStacked(gh),                        says: (pr) => `lands after ${rebaseTarget(pr)}` },
]
const LANDING: Next[] = [
  { tone: "ok",   gate: "land",   holds: (gh) => gh.isQueued,                          says: () => "in the merge queue" },
  { tone: "ok",   gate: "land",   holds: (gh) => gh.isAutoMergeOn,                     says: () => "auto merge on" },
  { tone: "ok",   gate: "land",   holds: always,                                       says: () => "ready — turn auto merge on" },
]
const gateSentence = (entry: Next, pr: PullRequest, me: string): string => `${GATE_LABEL[entry.gate]} · ${entry.says(pr, me)}`
const nextsOf = (pr: PullRequest, me: string): [Next, ...Next[]] => {
  const [first, ...rest] = pickAll(NEXT, pr.gh, me)
  if (first !== undefined) return [first, ...rest]
  return [isHeldByRules(pr, me) ? { tone: "warn", gate: "land", holds: always, says: heldWords } : pick(LANDING, pr.gh, me)]
}

const asksYou: Holds        = (pr) => pr.memory.question !== null
const wasRefused: Holds     = (pr) => pr.memory.refusal !== null
const refusedHeadline = (pr: PullRequest) => `report refused · ${refusalOf(pr.memory).why} · asked again at its next wake`
const refusedFilingOf = (pr: PullRequest): Refused | null => refusedFilingsOf(pr.filings, pr.gh.dequeued)[0] ?? null
const isTicketRefused: Holds = (pr, me) => isAuthor(pr, me) && refusedFilingOf(pr) !== null
const ticketRefusedHeadline = (pr: PullRequest) => {
  const refused = refusedFilingOf(pr)
  return refused === null ? "" : `${PURPOSE[refused.purpose].ticket} refused · ${refused.refusal}`
}
const isDraftReleased: Holds = (pr, me) => pr.memory.draft !== null && isReleasedAt(pr.memory, pr.memory.draft.head, routeOf(pr, me).lane)
const hasDraft: Holds       = (pr, me) => pr.memory.draft !== null && !isDraftReleased(pr, me)
const hasDraftToPost: Holds = (pr, me) => hasDraft(pr, me) && routeOf(pr, me).isPublic
const isWorking: Holds      = (pr) => isBusy(pr.memory)
const waitsForMemory: Holds = (pr) => isWaitingForMemory(pr.memory)
const isMutedByMe: Holds    = (pr, me) => isAuthor(pr, me) && isMuted(pr)
const isMutedForMe: Holds   = (pr, me) => !isAuthor(pr, me) && isMuted(pr)
const isMyDraft: Holds      = (pr, me) => isAuthor(pr, me) && pr.gh.isDraft
const workerTroubleOf = (isReading: boolean) => (pr: PullRequest): Trouble<LaneName> | undefined => troubleOf(pr.memory, "worker", givenUpLaneOf(pr, isReading))
const hasStationTrouble: Holds = (pr) => stationTroubleOf(pr.memory) !== undefined
const stuckHeadline = (reason: (pr: PullRequest, me: string) => string, stuck: (pr: PullRequest) => Trouble<LaneName> | undefined) => (pr: PullRequest, me: string): string =>
  stationTroubleHeadline(reason(pr, me), stuck(pr)?.routed === true, "lead")
const stationTroubleOn = (pr: PullRequest): Trouble<LaneName> | undefined => stationTroubleOf(pr.memory)
const troubleHeadline = stuckHeadline((pr) => stationTroubleOn(pr)?.why ?? "", stationTroubleOn)
const gaveUpOnMine: Holds   = (pr, me) => isAuthor(pr, me) && hasGivenUp(pr)
const gaveUpOnTheirs: Holds = (pr, me) => !isAuthor(pr, me) && hasGivenUp(pr)
const gaveUpReadingMine: Holds = (pr, me) => isAuthor(pr, me) && hasGivenUpReading(pr)
const pressed = (pr: PullRequest, lane: LaneName): PullRequest => ({ ...pr, memory: presses.press(pr.memory, lane, null) })
const refusalsOf = (lane: Lane, pr: PullRequest, me: string): string[] => stops(lane.rules, pressed(pr, lane.name), me).map((rule) => rule.reason)
const failureReason = (failure: Failure | null): string => {
  if (failure === null) return ""
  const times = failure.count === 1 ? "once" : `${failure.count} times`
  return [`failed ${times} at this head`, failure.retryable ? null : "retrying cannot fix it", failure.why].filter((part) => part !== null && part !== "").join(" · ")
}
const gaveUpReason = (pr: PullRequest): string => failureReason(givenUpWorkOf(pr))
const gaveUpReadingReason = (pr: PullRequest): string => failureReason(givenUpReadingOf(pr))
const gaveUpHeadline = (lane: Lane) => (pr: PullRequest, me: string) => [gaveUpReason(pr), ...refusalsOf(lane, pr, me)].join(" · ")
const gaveUpOnMineRefused: Holds   = (pr, me) => gaveUpOnMine(pr, me) && refusalsOf(fixLane, pr, me).length > 0
const gaveUpOnTheirsRefused: Holds = (pr, me) => gaveUpOnTheirs(pr, me) && refusalsOf(reviewLane, pr, me).length > 0
const isFixParked: Holds = (pr, me) => isAuthor(pr, me) && pr.memory.parked?.lane === "fix" && isParkedAt(pr.memory.parked, pr.gh.head)
const isReviewParked: Holds = (pr, me) => !isAuthor(pr, me) && pr.memory.parked?.lane === "review" && isParkedAt(pr.memory.parked, pr.gh.head)
const parkedHeadline = (pr: PullRequest): string => (pr.memory.parked === null ? "" : waitingWordOf(pr.memory.parked.waitsOn))
const isLeftToYou: Holds    = (pr, me) => isAuthor(pr, me) && isFixOwed(pr, me) && !pr.memory.pressed && pr.memory.mode === "off"
const isSelfReviewing: Holds = (pr) => isRunning(pr.memory.sessions["self-review"])
const isJudgingEjection: Holds = (pr) => isRunning(pr.memory.sessions.verdict)
const isReadingApprovals: Holds = (pr) => isRunning(pr.memory.sessions.followups)
const isFixing: Holds       = (pr, me) => isWorking(pr, me) && isAuthor(pr, me)
const wouldLand: Holds      = (pr, me) => isAuthor(pr, me) && isReadyToLand(pr.gh) && !isLanding(pr.gh)
const canLand: Holds        = (pr, me) => wouldLand(pr, me) && !isHeldByRules(pr, me)
const isLandingHeld: Holds  = (pr, me) => wouldLand(pr, me) && isHeldByRules(pr, me)
const heldWords = (pr: PullRequest): string => `held — ${(pr.lease?.rules ?? []).filter((rule) => !rule.met).map((rule) => rule.words).join("; ")}`
const isLandedAtHead = (pr: PullRequest) => pr.memory.landing !== null && pr.memory.landing.land && pr.memory.landing.heldFor.length === 0 && pr.memory.landing.stamp === pr.gh.head
const isChainArming: Holds  = (pr, me) => canLand(pr, me) && (pr.lease?.chain === "runs" || pr.lease?.chain === "armed") && isLandedAtHead(pr)
const isChainArmed: Holds   = (pr, me) => isAuthor(pr, me) && pr.gh.isAutoMergeOn && pr.lease?.chain === "armed"
const isTheirsToReview: Holds = (pr, me) => !isAuthor(pr, me) && isOpenForReview(pr, me) && isUnreviewedAtHead(pr, me)
const needsManualReview = (pr: PullRequest) => pr.memory.mode === "off" || pr.gh.isAdr
const isAskedOfMe: Holds    = (pr, me) => isTheirsToReview(pr, me) && isCiGreenForReview(pr, me) && needsManualReview(pr) && isAsked(pr, me)
const isRereviewDue: Holds  = (pr, me) => isTheirsToReview(pr, me) && isCiGreenForReview(pr, me) && needsManualReview(pr) && hasReviewedAnOlderHead(pr.gh) && (pr.gh.approvalsShort > 0 || hasMyChangeRequest(pr))
const isApprovedWithoutMe: Holds = (pr, me) => isTheirsToReview(pr, me) && hasReviewedAnOlderHead(pr.gh) && pr.gh.isApproved
const canVolunteer: Holds   = (pr, me) => isTheirsToReview(pr, me) && doesPass([isNotAdr], pr, me) && isCiGreenForReview(pr, me) && wantsReview(pr, me)
const isAnotherAgentsToVolunteerFor: Holds = (pr, me) => canVolunteer(pr, me) && isClaimedByAnother(pr, me)
const isAutomaticReviewDue: Holds = (pr, me) => pr.memory.mode === "on" && canVolunteer(pr, me)

const laneNamed = (name: LaneName | null): Lane | undefined => lanes.find((lane) => lane.name === name)
const waitsOf = (pr: PullRequest, me: string): string[] => {
  const lane = laneNamed(pr.memory.pending)
  return lane === undefined ? [] : waits(lane.rules, pr, me).map((rule) => rule.says(pr))
}
const leaseHolderOf = (holder: Holder): NonNullable<RowLease["holder"]> => (holder.kind === "session" ? { kind: "session", id: holder.id, name: holder.name } : { kind: "station", name: holder.id })
const leaseOfRow = (pr: PullRequest, ticket: TicketKey | null): RowLease | null => {
  if (pr.lease === null) return null
  const asks = pr.lease.asks.map((ask) => ({ id: ask.by.id, name: ask.by.name, why: ask.why }))
  const holder = pr.lease.holder?.kind === "session" ? pr.lease.holder.id : null
  const blockers = blockersOf(pr.gates).map((blocker) => ({ id: blocker.name, words: blockerWords(blocker) }))
  return { holder: pr.lease.holder === null ? null : leaseHolderOf(pr.lease.holder), asks, idleSince: pr.lease.idleSince, targets: leaseTargetsOf(pr.lease.sessions, { number: pr.gh.number, ticket, holder, asks }), blockers }
}
const leaseSessionOf = (pr: PullRequest): LeaseSession | null => (pr.heldElsewhere?.holder.kind === "session" ? { id: pr.heldElsewhere.holder.id, name: pr.heldElsewhere.holder.name } : null)
const pendingHeadline = (pr: PullRequest, me: string) => [`Pending ${pr.memory.pending}`, ...waitsOf(pr, me)].join(" · ")

const VERDICT_HEADLINE: Readonly<Record<Verdict, string>> = { APPROVE: "Approved", REQUEST_CHANGES: "Changes requested" }
const VERDICT_REASON: Readonly<Record<MyReview["state"], string>> = { APPROVED: "approved", CHANGES_REQUESTED: "requested changes", COMMENTED: "commented" }
const isVerdict = (verdict: string | undefined): verdict is Verdict => verdict === "APPROVE" || verdict === "REQUEST_CHANGES"
const verdictHeadlineOf = (verdict: string | undefined): string[] => (isVerdict(verdict) ? [VERDICT_HEADLINE[verdict]] : [])
const draftVerdictOf = (pr: PullRequest): string[] => (pr.memory.draft === null ? [] : verdictHeadlineOf(pr.memory.draft.verdict))

const heldHeadline = (state: string, pr: PullRequest) => heldWordOf(state, wordOf(pr.memory))
const draftMovedOf = (pr: PullRequest): string[] => (pr.memory.draft === null || pr.memory.draft.head === pr.gh.head ? [] : [`draft at ${short(pr.memory.draft.head)} · head moved`])
const draftHeadline = (pr: PullRequest) => heldHeadline(["Review ready", ...draftVerdictOf(pr), ...draftMovedOf(pr)].join(" · "), pr)
const landedHeadline = (state: string, pr: PullRequest) => {
  const landing = wordOf(pr.memory)
  return [state, ...verdictHeadlineOf(landing.verdict), landing.why].join(" · ")
}
const isFixHeld: Holds = (pr, me) => isAuthor(pr, me) && isHeldAt(pr.memory, pr.gh.head, "fix")
const isFixReleased: Holds = (pr, me) => isAuthor(pr, me) && pr.memory.sessions.fix !== undefined && isReleasedAt(pr.memory, pr.gh.head, "fix")
const isReviewRedone: Holds = (pr, me) => isDraftReleased(pr, me) && routeOf(pr, me).isPublic
const hasFixLanded: Holds = (pr, me) => isAuthor(pr, me) && hasLandedAt(pr.memory, pr.gh.head, "fix")
const hasReviewLanded: Holds = (pr, me) => !isAuthor(pr, me) && hasLandedAt(pr.memory, pr.gh.head, "review")
const hasSelfReviewLanded: Holds = (pr, me) => isAuthor(pr, me) && hasLandedAt(pr.memory, pr.gh.head, "self-review")
const reviewedAtHeadReason = (pr: PullRequest) => {
  const review = myLastReviewOf(pr.gh)
  if (review === null || pr.gh.myLastReviewAt !== pr.gh.head) return isNotReviewedAtHead.reason
  const state = review.head === pr.gh.head ? review.state : "COMMENTED"
  return `${VERDICT_REASON[state]} at this head`
}
const reviewSkipReason = (pr: PullRequest, me: string) => {
  const refusal = leadingRefusal(reviewLane.rules, pr, me)
  return refusal.name === isNotReviewedAtHead.name ? reviewedAtHeadReason(pr) : refusal.reason
}
const rereviewHeadline = (pr: PullRequest) => {
  const review = myLastReviewOf(pr.gh)
  if (review === null) return "re-review due · head moved"
  return `re-review due · you ${VERDICT_REASON[review.state]} at ${short(review.head)} · head moved`
}
const claimFacts = (pr: PullRequest, me: string): string[] => (isClaimedByAnother(pr, me) ? [`@${liveClaimerOf(pr)}'s agent is reviewing`] : [])
const claimedHeadline = (pr: PullRequest, me: string) => claimFacts(pr, me).join()
const askedHeadline = (pr: PullRequest, me: string) => ["asked you", ...claimFacts(pr, me)].join(" · ")

type Said = { headline: string; tone: Tone; gate: GateId | null }
type Situation = { plate: Plate; press: Press; state: LifeState; said: Said }
type Says = (pr: PullRequest, me: string) => Said
const says = (headline: (pr: PullRequest, me: string) => string, tone: Tone, gate: GateId | null): Says => (pr, me) => ({ headline: headline(pr, me), tone, gate })
const saysNext: Says = (pr, me) => {
  const [nearest] = nextsOf(pr, me)
  return { headline: nearest.says(pr, me), tone: nearest.tone, gate: nearest.gate }
}

type Facts = { pr: PullRequest; me: string; now: number; progress: Progress | null; fix: ObligationEvaluation; review: ObligationEvaluation; verdict: ObligationEvaluation; followups: ObligationEvaluation }
const prs = engineFor<Facts>()
const on = (name: string, reason: string, holds: Holds): Check<Facts> => prs.check(name, reason, (f) => holds(f.pr, f.me))
const owesFix = prs.check("owesFix", "nothing owed", (f) => f.fix.outstanding.length > 0)
const owesReview = prs.check("owesReview", "nothing owed", (f) => f.review.outstanding.length > 0)
const owesVerdict = prs.check("owesVerdict", "no verdict owed", (f) => f.verdict.outstanding.length > 0)
const owesFollowups = prs.check("owesFollowups", "no approval to read", (f) => f.followups.outstanding.length > 0)
const hasFindingsWithWorkers = prs.check("hasFindingsWithWorkers", "no self-review findings at this head", (f) => isAuthor(f.pr, f.me) && findingsAtHeadOf(f.pr) !== null)
const findingsHeadline = (f: Facts) => `self-review · ${findingsOpenWord(findingsAtHeadOf(f.pr)?.findings.length ?? 0)}`
const ruled = (rule: Rule<PullRequest>): Check<Facts> => on(rule.name, rule.reason, rule.holds)
const notHeld = ruled(isNotWaitingOnSubWorker)
const working = on("isWorking", "no worker running", isWorking)
const readingApprovals = on("isReadingApprovals", "no follow-ups worker running", isReadingApprovals)
const cannotLand = on("cannotLand", "ready to land", (pr, me) => !canLand(pr, me))
const isReviewedHere = (f: Facts) => f.pr.gh.myLastReviewAt === f.pr.gh.head && f.review.outstanding.length === 0
const owesYouAReview = (f: Facts) => f.review.outstanding.length > 0 && (isAskedOfMe(f.pr, f.me) || isRereviewDue(f.pr, f.me))
const isLeftToYouToFix = (f: Facts) => f.fix.outstanding.length > 0 && isLeftToYou(f.pr, f.me)
const waitsOnNothingOfYours = prs.check("waitsOnNothingOfYours", "a decision or a landing waits on you", (f) => !canLand(f.pr, f.me) && !owesYouAReview(f) && !isLeftToYouToFix(f))
const isBroken = (f: Facts) => isAuthor(f.pr, f.me) && gatesOf(f.pr.gh, f.me).some((gate) => gate.tone === "bad")

type LifeFacts = Facts & { state: LifeState }
const life = engineFor<LifeFacts>()
const isRestingAndBroken = life.check("isRestingAndBroken", "not resting with a bad gate", (f) => f.state === "resting" && isBroken(f))
const LIFE = life.table<LifeState>([
  life.branch("Broken", [isRestingAndBroken], () => "broken"),
], life.otherwise("Row state", (f) => f.state))

type HeadlineFacts = Facts & { plate: Plate; said: Said }
const headlines = engineFor<HeadlineFacts>()
const isLaterReviewedHere = headlines.check("isLaterReviewedHere", "not later with a reviewed head and nothing owed", (f) => f.plate === "later" && isReviewedHere(f))
const HEADLINES = headlines.table<Said>([
  headlines.branch("Reviewed here", [isLaterReviewedHere], (f) => ({ ...f.said, headline: reviewedAtHeadReason(f.pr) })),
], headlines.otherwise("Row headline", (f) => f.said))
const shown = (plate: Plate, press: Press, state: LifeState, said: Says) => (f: Facts): Situation =>
  ({ plate, press, state, said: said(f.pr, f.me) })
const saysFrom = (headline: (f: Facts) => string, tone: Tone, gate: GateId | null) => (f: Facts): Said => ({ headline: headline(f), tone, gate })
const rowFrom = (name: string, checks: readonly Check<Facts>[], plate: Plate, press: Press, state: LifeState, said: (f: Facts) => Said): Branch<Facts, Situation> => prs.branch(name, checks, (f) => ({ plate, press, state, said: said(f) }))
const row = (name: string, checks: readonly Check<Facts>[], plate: Plate, press: Press, state: LifeState, said: Says): Branch<Facts, Situation> => prs.branch(name, checks, shown(plate, press, state, said))

export const SITUATIONS = prs.table<Situation>([
  row("Muted", [on("isMuted", "not muted", (pr) => isMuted(pr))], "muted", "unmute", "resting", says(() => "muted", "none", null)),
  row("Pending", [on("isPending", "nothing pending", (pr) => Boolean(pr.memory.pending))], "queued", "stop", "queued", says(pendingHeadline, "warn", null)),
  row("Ticket refused", [on("isTicketRefused", "no refused ticket", isTicketRefused)], "needsYou", "refile", "needs", says(ticketRefusedHeadline, "bad", null)),
  row("Report refused",[on("wasRefused", "no refused report", wasRefused)], "stuck", null, "broken", says(refusedHeadline, "bad", null)),
  row("Asks you", [on("asksYou", "no question open", asksYou)], "needsYou", "answer", "needs", says((pr) => `asks you · ${pr.memory.question?.text}`, "warn", null)),
  row("Station writing", [on("isStationWriting", "no station write retrying", (pr) => stationWriteOf(pr) !== null)], "working", null, "working", says((pr) => stationWriteOf(pr) ?? "", "ok", null)),
  row("Stopping", [on("isStopping", "not stopping", (pr) => isStopping(pr.memory))], "working", null, "working", says(() => "stopping", "none", null)),
  row("Pushing", [on("isFixReleased", "no fix released to push", isFixReleased)], "working", null, "working", says(() => "Pushing · the fixer was told", "ok", null)),
  row("Waiting for memory", [on("isWaitingForMemory", "no worker waiting for memory", waitsForMemory)], "queued", "stop", "queued", says(() => "waiting for memory", "none", null)),
  row("Judging the ejection", [on("isJudgingEjection", "no verdict worker running", isJudgingEjection), notHeld], "working", "stop", "working", says(() => "asking whether the queue's failure is flaky", "ok", null)),
  row("Reading the approvals", [readingApprovals, notHeld, cannotLand], "working", "stop", "working", says(() => "reading the approvals for follow-ups", "ok", null)),
  row("Ready to land while its approvals are read", [readingApprovals, on("canLand", "not ready to land", canLand)], "ready", "autoMerge", "needs", saysNext),
  rowFrom("Self-review", [on("isSelfReviewing", "no self-review running", isSelfReviewing), notHeld], "working", "stop", "working", saysFrom(() => "self-review", "ok", null)),
  row("Gave up on the second pass", [on("gaveUpOnMine", "not given up on yours", gaveUpOnMine), on("isSecondPassOwed", "no second pass on it", isSecondPassOwed)], "needsYou", "fix", "needs", says(stuckHeadline(gaveUpReason, workerTroubleOf(false)), "bad", null)),
  row("Second pass", [on("isSecondPassOwed", "no second pass on it", isSecondPassOwed), on("isSecondPassing", "no second pass running", (pr) => pr.memory.sessions["second-pass"]?.running === true)], "working", "stop", "working", says(() => "second pass", "ok", null)),
  row("Second pass next", [on("isSecondPassOwed", "no second pass on it", isSecondPassOwed)], "queued", "stop", "queued", says(() => "second pass next", "none", null)),
  row("Fixing", [on("isFixing", "no fixer running", isFixing), notHeld], "working", "stop", "working", says(() => "fixing", "ok", null)),
  row("Reviewing", [working, notHeld], "working", "stop", "working", says(() => "reviewing", "ok", null)),
  row("Waiting on its sub-Worker", [working], "working", "stop", "working", says(() => "waiting on its sub-Worker", "ok", null)),
  row("Fix ready", [on("isFixHeld", "no fix held", isFixHeld)], "needsYou", "push", "needs", says((pr) => heldHeadline("Fix ready", pr), "warn", null)),
  row("Reviewing again", [on("isReviewRedone", "no released review to redo", isReviewRedone)], "working", null, "working", says(() => "Reviewing again · the head moved", "ok", null)),
  row("Review to post", [on("hasDraftToPost", "no draft to post", hasDraftToPost)], "needsYou", "post", "needs", says(draftHeadline, "warn", null)),
  row("Review ready", [on("hasDraft", "no draft", hasDraft)], "needsYou", null, "needs", says(draftHeadline, "warn", null)),
  row("Parked", [on("isFixParked", "no fix parked", isFixParked), cannotLand], "yours", "fix", "resting", says(parkedHeadline, "none", null)),
  row("Review failed", [on("isReviewParked", "no review resting on its failure", isReviewParked)], "needsYou", "review", "needs", says(parkedHeadline, "bad", null)),
  row("Fixer paused", [on("isFixerPaused", "the fixer is not paused on bot findings", (pr, me) => botPauseOf(pr, me) !== null)], "needsYou", "fixThese", "needs", says((pr, me) => { const pause = botPauseOf(pr, me); return pause === null ? "" : botPauseWords(pause) }, "warn", null)),
  row("Station trouble", [on("hasStationTrouble", "no station trouble", hasStationTrouble), waitsOnNothingOfYours], "stuck", null, "broken", says(troubleHeadline, "warn", null)),
  rowFrom("Self-review findings with Workers", [hasFindingsWithWorkers], "queued", null, "queued", saysFrom(findingsHeadline, "ok", null)),
  row("Gave up on the verdict", [on("gaveUpOnMine", "not given up on yours", gaveUpOnMine), owesVerdict], "needsYou", "retryVerdict", "needs", says(stuckHeadline(gaveUpReason, workerTroubleOf(false)), "bad", null)),
  row("Gave up on the follow-ups", [on("gaveUpReadingMine", "not given up reading yours", gaveUpReadingMine), owesFollowups], "needsYou", "retryFollowups", "needs", says(stuckHeadline(gaveUpReadingReason, workerTroubleOf(true)), "bad", null)),
  row("Gave up, fix refused",[on("gaveUpOnMineRefused", "a fix press would start", gaveUpOnMineRefused), cannotLand], "later", null, "resting", says(gaveUpHeadline(fixLane), "bad", null)),
  row("Gave up on the fix", [on("gaveUpOnMine", "not given up on yours", gaveUpOnMine), owesFix, cannotLand], "needsYou", "fix", "needs", says(stuckHeadline(gaveUpReason, workerTroubleOf(false)), "bad", null)),
  row("Gave up, review refused", [on("gaveUpOnTheirsRefused", "a review press would start", gaveUpOnTheirsRefused)], "later", null, "resting", says(gaveUpHeadline(reviewLane), "bad", null)),
  row("Gave up on the review", [on("gaveUpOnTheirs", "not given up on theirs", gaveUpOnTheirs), owesReview], "needsYou", "review", "needs", says(stuckHeadline(gaveUpReason, workerTroubleOf(false)), "bad", null)),
  row("Yours, muted", [on("isMutedByMe", "not yours and muted", isMutedByMe)], "yours", "unmute", "resting", says(() => "muted · yours to finish", "none", null)),
  row("Your draft", [on("isMyDraft", "not your draft", isMyDraft)], "yourDrafts", null, "resting", says(() => "draft", "none", null)),
  row("Left to you", [on("isLeftToYou", "not a fix left to you", isLeftToYou), owesFix], "needsYou", "fix", "needs", saysNext),
  row("Held by merge rules", [on("isLandingHeld", "no unmet merge rule on a landable PR", isLandingHeld)], "yours", null, "resting", says(heldWords, "warn", "land")),
  row("Ready to land, the chain arms it", [on("isChainArming", "not a landable PR its chain arms", isChainArming)], "ready", null, "working", says(() => "ready — the chain arms it", "ok", "land")),
  row("Ready to land", [on("canLand", "not ready to land", canLand)], "ready", "autoMerge", "needs", saysNext),
  row("Armed by the chain", [on("isChainArmed", "auto merge not armed by the chain rule", isChainArmed)], "yours", null, "working", says(() => "auto merge on · armed by the chain rule", "ok", "land")),
  row("Pushed", [on("hasFixLanded", "no fix landed at this head", hasFixLanded)], "landed", null, "resting", says((pr) => landedHeadline("Pushed, waiting on review", pr), "ok", null)),
  row("Self-reviewed", [on("hasSelfReviewLanded", "no self-review landed at this head", hasSelfReviewLanded)], "landed", null, "resting", says((pr) => landedHeadline("Self-reviewed, waiting on review", pr), "ok", null)),
  row("Landing", [on("isOnItsWay", "not queued, or auto merge waits on something", (pr) => isOnItsWay(pr.gh)), ruled(isMine)], "yours", null, "working", saysNext),
  row("Yours", [ruled(isMine)], "yours", null, "resting", saysNext),
  row("Reviewed", [on("hasReviewLanded", "no review landed at this head", hasReviewLanded)], "landed", null, "resting", says((pr) => landedHeadline("Reviewed", pr), "ok", null)),
  row("Theirs, muted", [on("isMutedForMe", "not theirs and muted", isMutedForMe)], "later", "unmute", "resting", says(() => "muted", "none", null)),
  row("Asked you", [on("isAskedOfMe", "not asked of you", isAskedOfMe), owesReview], "needsYou", "review", "needs", says(askedHeadline, "warn", "review")),
  row("Re-review due", [on("isRereviewDue", "no re-review due", isRereviewDue), owesReview], "needsYou", "review", "needs", says(rereviewHeadline, "warn", "review")),
  row("Approved without you", [on("isApprovedWithoutMe", "not approved without you", isApprovedWithoutMe)], "later", null, "resting", says(() => "approved without you", "none", null)),
  row("Another agent's", [on("isAnotherAgentsToVolunteerFor", "no other agent on it", isAnotherAgentsToVolunteerFor)], "later", null, "resting", says(claimedHeadline, "none", null)),
  row("Automatic review queued", [on("isAutomaticReviewDue", "not reviewed automatically", isAutomaticReviewDue), owesReview], "later", null, "resting", says(() => "automatic review queued", "none", null)),
  row("Volunteer", [on("canVolunteer", "not open to volunteer", canVolunteer), owesReview], "volunteers", null, "resting", says(() => "", "none", null)),
], prs.otherwise("Later", shown("later", null, "resting", says(reviewSkipReason, "none", null))))

type StallFacts = Facts & { situation: Situation }
const stalls = engineFor<StallFacts>()
const isAskedAboutItsStall = stalls.check("isAskedAboutItsStall", "no stall question open", (f) => f.progress !== null && isStallAskOpen(f.pr))
const isStalledHere = stalls.check("isStalled", "not stalled a whole pass", (f) => f.progress?.kind === "stalled" && f.pr.climb.ladder.head === f.pr.gh.head && f.pr.climb.ladder.stalledSince !== null)
const stallSaid = (headline: string): Said => ({ headline, tone: "bad", gate: null })
const STALLS = stalls.table<Situation>([
  stalls.branch("Asked you about its stall", [isAskedAboutItsStall], (f) => ({ ...f.situation, plate: "needsYou", state: "needs", said: stallSaid(askedStallHeadline(f.pr)) })),
  stalls.branch("Stalled", [isStalledHere], (f) => ({ ...f.situation, plate: "stuck", state: "broken", said: stallSaid(stallHeadline(f.pr, f.me, f.now, f.progress)) })),
], stalls.otherwise("Not stalled", (f) => f.situation))
const askedStallHeadline = (pr: PullRequest): string => [pr.climb.ladder.asked?.why ?? "", "asked you"].filter((part) => part !== "").join(" · ")
const stallHeadline = (pr: PullRequest, me: string, now: number, progress: Progress | null): string =>
  progress === null ? "" : [progress.reason, stepOf(pr, me, now, progress).says, stalledWords(progress, now)].join(" · ")

const presentationOf = (facts: Facts, situation: Situation): Situation => {
  const stalled = stalls.show(STALLS, { ...facts, situation }).value
  return stalled !== situation ? stalled : {
    ...situation,
    state: life.show(LIFE, { ...facts, state: situation.state }).value,
    said: headlines.show(HEADLINES, { ...facts, plate: situation.plate, said: situation.said }).value,
  }
}

const factsOfRow = (bare: PullRequest, me: string, switches: Switches, ledger: Ledger, now: number): Facts => {
  const pr = underMode(bare, isAuthor(bare, me) ? switches.fixing : switches.reviewing)
  const reviewing = underMode(bare, switches.reviewing)
  const route = routeOf(pr, me)
  const reviewLaneFor = laneNamed(route.lane) ?? reviewLane
  const fix = standingOf(pr, "fix", me, ledger, fixLane.rules)
  const review = standingOf(route.isPublic ? reviewing : pr, route.lane, me, ledger, reviewLaneFor.rules)
  const verdict = standingOf(pr, "verdict", me, ledger, verdictLane.rules)
  const followups = standingOf(pr, "followups", me, ledger, followupsLane.rules)
  const progress = isClimbable(pr, me) ? progressOf(pr, me, now) : null
  return { pr, me, now, progress, fix, review, verdict, followups }
}

const evidenceOf = <F extends Facts, R>(table: Table<F, R>, shown: Shown<R>, facts: F) => {
  const matched = table.rows.find(row => row.name === shown.matched) ?? table.otherwise
  const readsOf = (check: Check<F, F, string>, passed: boolean) => ({
    name: check.name, reason: check.reason, doesWait: check.waits, passed,
    reads: trace(check.holds, facts, facts.me).reads,
  })
  return {
    matched: shown.matched,
    checks: matched.checks.map(check => readsOf(check, true)),
    passedOver: shown.passedOver.map(entry => {
      const row = table.rows.find(row => row.name === entry.row)
      const check = row?.checks.find(check => check.name === entry.failed.name)
      if (check === undefined) throw new Error(`Missing row check: ${entry.row}/${entry.failed.name}`)
      return { ...entry, failed: { ...entry.failed, reads: readsOf(check, false).reads } }
    }),
  }
}

export const explainRow = (bare: PullRequest, me: string, switches: Switches, ledger: Ledger, now: number) => {
  const facts = factsOfRow(bare, me, switches, ledger, now)
  const situation = prs.show(SITUATIONS, facts)
  const lifeFacts: LifeFacts = { ...facts, state: situation.value.state }
  const headlineFacts: HeadlineFacts = { ...facts, plate: situation.value.plate, said: situation.value.said }
  return {
    ...evidenceOf(SITUATIONS, situation, facts),
    life: evidenceOf(LIFE, life.show(LIFE, lifeFacts), lifeFacts),
    headline: evidenceOf(HEADLINES, headlines.show(HEADLINES, headlineFacts), headlineFacts),
    progress: facts.progress,
    ladder: facts.progress === null ? null : stepOf(facts.pr, me, now, facts.progress),
  }
}

type Later = { group: LaterGroup; holds: Holds }
const LATER: Later[] = [
  { group: "muted",       holds: (pr) => isMuted(pr) },
  { group: "drafts",      holds: (pr) => pr.gh.isDraft },
  { group: "waiting",     holds: (pr) => pr.gh.requestedReviewers.length > 0 },
  { group: "with-author", holds: () => true },
]

const HOUR_MS = 3_600_000

const conversationOf = (session: Session | undefined): string | null => (session === undefined || session.offBoard === true ? null : session.id)
const heldOf = (pr: PullRequest, me: string, lane: LaneName): Held | null => {
  const { draft, landing, sessions } = pr.memory
  if (draft !== null && hasDraftToPost(pr, me)) return { side: "review", conversation: conversationOf(sessions[lane]), heldFor: draft.heldFor, explains: draft.head }
  if (landing === null || !isFixHeld(pr, me)) return null
  return { side: "fix", conversation: conversationOf(sessions.fix), heldFor: landing.heldFor, explains: landing.stamp }
}

export type Undecided = Omit<Row, "decision">

const heldLines = (who: string, held: Held, why: string): string[] => {
  const reasons = listOf(held.heldFor.map((criterion) => HELD_FOR[criterion]))
  const criteria = reasons === "" ? `${who} held it.` : `${who} held it because ${reasons}.`
  return why === "" ? [criteria] : [criteria, `In its words: ${why}`]
}

const WORKER_OF: Readonly<Record<Held["side"], string>> = { fix: "The fixer", review: "The reviewer" }

const staleOf = (row: Undecided, held: Held): string | null => (held.explains === row.head ? null : `Explains ${short(held.explains)}, head is now ${short(row.head)}`)

const LEAVE_IT: Readonly<Record<Held["side"], Choice>> = {
  review: { id: WAIT_ID, label: "Leave it held", consequence: "Nothing is posted; it stays here until you choose.", act: null },
  fix: { id: WAIT_ID, label: "Leave it held", consequence: "Nothing is pushed; it stays here until you choose.", act: null },
}

const reviewChoices = (row: Undecided, draft: Review, waits: boolean): Choice[] => {
  const now = waits ? " now" : ""
  const send: Choice = { id: "post", label: `Post the review${now}`, consequence: `Posts ${VERDICT_WORD[draft.verdict]} at ${short(draft.head)} on GitHub, as drafted.`, act: { verb: VERB.post(row.number), doing: "Posting the review" } }
  const discard: Choice = { id: "discard", label: "Discard the draft", consequence: "Nothing is posted; the draft is gone.", act: { verb: VERB.discard(row.number), doing: "Discarding the draft" } }
  return [...(waits ? [LEAVE_IT.review] : []), send, discard]
}

const fixChoices = (row: Undecided, waits: boolean): Choice[] => [
  ...(waits ? [LEAVE_IT.fix] : []),
  { id: "push", label: waits ? "Push the fix now" : "Push the fix", consequence: `The fixer pushes its commits to ${row.branch}.`, act: { verb: VERB.push(row.number), doing: "Pushing the fix" } },
]

const QUESTION_OF: Readonly<Record<Held["side"], (waits: boolean) => string>> = {
  review: (waits) => (waits ? "Leave the review held, or post it now?" : "Post this review, or discard it?"),
  fix: (waits) => (waits ? "Leave the fix held, or push it now?" : "Push this fix?"),
}

const WAITING = "Nothing needed · you can step in"

const questionDecision = (row: Undecided, question: Question): Decision => ({
  eyebrow: "Your call · the worker asks",
  question: question.text,
  reasons: [],
  stale: null,
  choices: question.options.map((option, index) => ({ id: `option-${index}`, label: option.label, consequence: option.consequence, act: { verb: VERB.choose(row.number, index), doing: option.press === null ? `Answering “${option.label}”` : `${option.label}` } })),
  conversation: row.session?.id ?? null,
  section: HELD_SECTION.ask,
})

const heldDecision = (row: Undecided, held: Held): Decision => {
  const waits = isOnlyWaiting(held.heldFor)
  const why = held.side === "review" ? row.draft?.why ?? "" : row.landing?.why ?? ""
  return {
    eyebrow: waits ? WAITING : `Your call · ${held.side} held`,
    question: QUESTION_OF[held.side](waits),
    reasons: heldLines(WORKER_OF[held.side], held, why),
    stale: staleOf(row, held),
    choices: held.side === "review" && row.draft !== null ? reviewChoices(row, row.draft, waits) : fixChoices(row, waits),
    conversation: held.conversation,
    section: HELD_SECTION.why,
  }
}

export const decisionOf = (row: Undecided): Decision | null => {
  if (row.question !== null) return questionDecision(row, row.question)
  return row.held === null ? null : heldDecision(row, row.held)
}

export type Checks = { head: string; passed: number; failing: string[]; pending: number; skipped: number; gap: CiGap }
export type ChecksReading =
  | { kind: "live"; checks: Checks; at: number }
  | { kind: "unavailable"; why: string; at: number; lastGoodAt: number | null }
  | { kind: "unread" }
export type PrReading = { checks: ChecksReading; base: string; hasConflicts: boolean; queue: Queue }

export type PrsDraw = {
  rows: Row[]
  projects: Project[]
  readings: Readonly<Record<number, PrReading>>
  switch: { readonly name: SwitchName; readonly mode: Mode }
  lead: { readonly ref: string; readonly name: string }
  repository: string
  readAge: number | null
  restingUntil: number | null
  isSeeded: boolean
  unreadable: string | null
  backlog: string
  reviewerRule: ReviewerRule | null
  offersReviewerRule: boolean
  leaseSessions: OtherSession[]
}

/** What files a PR under a project: Backlog's index, the ticket its builder
 *  opened it for, and the refs its sessions wear. */
export type PrFiling = {
  readonly index: ProjectIndex
  readonly builtTicketOf: (number: number) => TicketKey | null
  readonly filedAsOf: (ticket: TicketKey) => FiledAs | null
  readonly refs: ReadonlyMap<string, readonly SessionPeerRef[]>
}

export const NO_FILING: PrFiling = { index: NO_PROJECTS, builtTicketOf: () => null, filedAsOf: () => null, refs: new Map() }

type Ticketed = Pick<GitHubFacts, "headRef" | "title" | "number">

/** The ticket a PR's sessions wear: its branch, then the builder Backlog says opened it. */
export const prWornTicketOf = (filing: PrFiling, gh: Ticketed): TicketKey | null =>
  filing.index.ticketKeyOf(gh.headRef) ?? filing.builtTicketOf(gh.number)

/** The ticket a PR files under: its branch, then its title, then the builder Backlog says opened it. */
const prTicketOf = (filing: PrFiling, gh: Ticketed): TicketKey | null =>
  filing.index.ticketKeyOf(gh.headRef, gh.title) ?? filing.builtTicketOf(gh.number)

export const rowOf = (bare: PullRequest, me: string, switches: Switches, now: number, ledger: Ledger, filing: PrFiling, departure: Departure | null): Row => {
  const { gh, memory } = bare
  const ticket = prTicketOf(filing, gh)
  const refs = Object.values(memory.sessions).flatMap((session) => (session === undefined ? [] : filing.refs.get(session.id) ?? []))
  const facts = factsOfRow(bare, me, switches, ledger, now)
  const { pr, fix, review } = facts
  const reviewing = underMode(bare, switches.reviewing)
  const route = routeOf(pr, me)
  const reviewLaneFor = laneNamed(route.lane) ?? reviewLane
  const situation = prs.show(SITUATIONS, facts)
  const { plate, press, state, said } = presentationOf(facts, situation.value)
  const laterGroup = plate === "later" ? pick(LATER, pr, me).group : null
  const mine = isAuthor(pr, me)
  const gates = withWorkflowScope(withDroppedAutoMerge(withRulesHold(gatesOf(gh, me), pr, me), pr), pr)
  const [nearest, ...later] = nextsOf(pr, me)
  const row: Undecided = {
    number: gh.number, title: gh.title, url: gh.url, author: gh.author, head: gh.head, branch: gh.headRef, base: gh.baseRef,
    ticket, project: projectFiled(filing.index, { refs, ticket }),
    isMine: mine, isDraft: gh.isDraft, isMuted: isMuted(pr), isStopping: isStopping(memory), isLanding: isLanding(gh), landing: memory.landing,
    pending: memory.pending, waits: waitsOf(pr, me), leaseSession: leaseSessionOf(pr), lease: leaseOfRow(pr, ticket), actionError: memory.actionError ?? cardRefusalOf(memory),
    waitingHours: (now - gh.openedAt) / HOUR_MS,
    parent: pr.parent?.gh.number ?? null,
    stackedOn: pr.parent?.gh.number ?? null,
    alsoAsked: gh.requestedReviewers.filter((login) => login !== me),
    followupsForSpec: bare.filings.filter((each) => isFollowupOfFollowup(each) && each.state !== "refused").map((each) => `“${each.request.title}” waits for Brian's spec: this PR was itself built from a follow-up, so its follow-ups are not built at once`),
    commentsNeedingNoWork: gh.standaloneReviewCommentsAtHead.flatMap((comment) => comment.triage.needsWork ? [] : [`comment from @${comment.by} needs no work: ${comment.triage.why}`]),
    botPause: botPauseOf(pr, me),
    rulings: pr.botRounds.rulings,
    mergeRules: bare.lease?.rules ?? [],
    mergeRulesNotice: bare.lease?.notice ?? null,
    preview: bare.lease?.preview ?? null,
    ...placed(plate, state), laterGroup, press,
    headline: said.headline, headlineTone: said.tone, headlineGate: said.gate,
    next: mine ? gateSentence(nearest, pr, me) : null, then: mine ? later.map((entry) => gateSentence(entry, pr, me)) : [],
    gates,
    question: memory.question, draft: memory.draft, held: heldOf(pr, me, route.lane), reviewOnDesk: isDraftReleased(pr, me) ? null : reviewOnDeskOf(memory), isReviewPublic: route.isPublic, session: currentSession(memory), workers: workersOf(memory), instruction: memory.instruction === null ? null : memory.instruction.text,
    canSendToWorkers: conversationOf(memory.sessions.fix) !== null && departure?.sessionId !== memory.sessions.fix?.id,
    settleLanes: [...new Set(Object.values(memory.uncertainEffects).filter(isUnresolvedEffect).map((claim) => claim.lane))],
    departure: departure === null ? null : { ...departure, left: departure.left === true || memory.sessions.fix?.id !== departure.sessionId },
    whyNot: {
      fix: [...(fix.outstanding.length === 0 ? ["nothing owed"] : []), ...refusalsOf(fixLane, pr, me)],
      review: [...(review.suspended === null ? [] : [review.suspended.reason]), ...refusalsOf(reviewLaneFor, reviewing, me)],
    },
    why: situation.passedOver,
    work: { fix: workOf(fix), review: workOf(review) },
  }
  return { ...row, decision: decisionOf(row) }
}
