import { atMostAtOnce, NOT_ASKED } from "./head-checks"

import { messageOf, quietly } from "../errors"
import { repliesAs } from "./reply-outcome"
import type { ReplyItem } from "./writes"
import { isCommitsOnly, shedCommitsOnly, wearingCommitsOnly } from "../commits-only"
import { isRecord } from "../decode"
import { builtTicketsOf, filedAsOfTickets, PR_REF_KIND, projectIn, projectIndexOf, projectsNamed, wornOnTicket, type Project, type TicketKey } from "../projects"
import { EMPTY_BOOK, heldElsewhereOf, leaseOf, leaseStatesOf, type Actor, type Gate, type HeldElsewhere, type Holder, type LeaseBook, type SessionHolder } from "../pr-leases"
import { asksOn, EMPTY_KEEPERS, type KeeperBook } from "../pr-keeper"
import type { LeaseCandidate } from "./lease-targets"
import { leaseActions, leaseGuarded, reconcileOn, type LeaseSessions } from "./leases"
import { previewRounds } from "./preview-rounds"
import { armChains, keepRules, markChain, mergeRuleActions, sessionNameOf, setterOf, withWrote } from "./merge-rules"
import { chainOf, ruleLinesOf, type Predecessor } from "../merge-rules"
import { COMMIT_SHA, factsOf, IN_HOURS, LIST_QUERY, mergedFactsOf, NESTED_QUERY, NO_REVIEW_BOT_NUDGE, pullAlias, pullsQueryOf, reviewBotLoginOf, short, standaloneCommentsOf, type Who, type BackwardPage, type ForwardPage, type GitHubFacts, type Head, type ListedPull, type MergeMethod, type PullNode, type ReviewHours } from "./facts"
import { createWorkingHours, type WorkingHours } from "../working-hours"
import { guidedBrief, reviewForAuthor } from "./briefs"
import { ALL_LANES, isRebaseRound, readSecondPasses, SECOND_PASS_WHY, secondPassPath, secondPassText } from "./second-pass"
import { AGENT, noteMarker, postOnce as postNoteOnce, retireUnlessGone, draftedReviewOutcomeOf, isHeldReady, postReview, ReadyHeld, ejectionEventOfRun, fixLane, readied, reminderOf, flakeTicketOf, followupTicketsOf, heldComment, giveUpComment, postedReviewOutcomeOf, postingOf, reviewBodyOf, reviewEffectOf, routeOf, settle, stackOrder, type LaneReport, startReviewer, startWorker, type HandedFindings, type HandoffSent, type Io, type LaneWorld } from "./lanes"
import type { PrSide, SideName } from "./side"
import { siblingStatePath } from "../prs-state-path"
import { droppedPath, droppedText, readDropped, type DroppedAutoMerge, type DroppedBy } from "./auto-merge-drops"
import { dayOf, isMissingWorkflowScope, NO_SCOPE_BLOCKS, readScope, scopeNotice, scopePath, scopeText, todaysBlocks, type ScopeBlock, type ScopeVerb, type WorkflowScope } from "./workflow-scope"
import { STATION_TROUBLE_TAG } from "../lead-ref"
import { tickWatch } from "../tick-watch"
import { answeredFiling, filingRequestIdOf, filingsPath, filingsText, isFilingRequest, isStanding, readFilings, refiled, refusedFilingsOf, withFlakeFiled, withFollowupsFiled, type Filing } from "./filings"
import type { FileAndSpec } from "../item-shapes"
import type { RevisionRequest } from "../revise-requests"
import { fresh, saidOf, type CallerKind, type Handoff, type Said, type Speaker } from "../lanes/lane"
import { CannotRetry, makeLaneStore, settleWordsOf, type SettleTarget, NotOwed, Resting, seededRefusal, type Acting, type Settling, type Effect, type Filed, type Pace, type Pressed, type Source, type StoreState as LaneStoreState, type Uncertain, type Verified } from "../lanes/store"
import { mergeWatch, waitingWordOf, type WaitsOn } from "../lanes/parking"
import { isRunning, isUnresolvedEffect, without, manualEffectId, manualEffectKey, NO_URL, troubleOf, type EffectIntent, type Ref } from "../lanes/memory"
import { stationFailed, stuckToLead, wallToLead, type StuckSubject } from "../lanes/station-trouble"
import { currentSession, EMPTY_MEMORY, FRESH_FIXER, hasLandedAt, SIDE_OF_LANE, isOptionPress, isReleasedAt, presses, remember, STATE, SWITCHES, type HeldFor, type LaneName, type Memory, type Outcome, type PullRequest, type PrLease, type Report, type Review, type Session, type Departure, type SecondPass, type SecondPassFiled, type Committed, type Escalated, type BotRounds, type Ladder, type HolderAsk, type SwitchName, NO_LADDER, type Climb, underMode, type OptionPress, type QuestionOption, type Verdict } from "./memory"
import { assignmentOf, explainPr, routeOf as policyRouteOf, SELF_REVIEW_APPROVED, standingOf, wasDraftWhenAssigned } from "./policy"
import { repeatsHeld, reportIdentityOf, reportRefusalOf } from "./report"
import { admitReport, bindExecution, type Execution } from "../lanes/bridge"
import { generationOf } from "../rules-engine"
import { isAuthor, isBusy, isClaimedByUs, isLeasedHere, isSecondPassOwed } from "./rules"
import { PushFailed } from "./push"
import { fixRoundAt, fixRoundMail, type FixRound } from "./fix-talk-back"
import { botFindingsOf, isFixerPaused, isRebaseOnlyDraft, openSelfReviewOf } from "./obligations"
import { botRoundsFrom, botRoundsPath, botRoundsText, fixRoundsOn, isSameBotRounds, NO_KEPT_BOT_ROUNDS, readBotRounds, type KeptBotRounds } from "./bot-rounds"
import { triageComment, UNTRIAGED, type CommentTriage } from "./comment-triage"
import { climb, readAnswer, type LadderIo } from "./ladder"
import { sourceWords, wordsSourceOf, type ReviewerSource } from "../reviewer-requests"
import { readReviewerRule, reviewerRulePath, reviewerRuleText, reviewersByRuleOf, ruleOf, type ReviewerRule } from "./reviewer-rule"
import { reviewWaitedHoursOf } from "./progress"
import { callOf, isFixProgress, ProgressRefused, runCommentsOf, type Ending, type ProgressInput, type RunLane } from "./run-comment"
import { botPauseWords, explainRow, NO_FILING, prWornTicketOf, rowOf, type PrFiling, type Row } from "./view"

const PROVIDER_WALL_MS = 60 * 60_000
const DAY_MS = 24 * 60 * 60_000

/** Who the ladder asks: the board's Fixers lead, the answers on its board, and the open questions this station raised there. */
export type Asker = { ask: LadderIo["ask"]; answerOf: LadderIo["answerOf"]; isOpen: LadderIo["isOpen"]; withdraw: LadderIo["withdraw"]; raised: () => readonly string[] }
const CHECKER_WALL_MS = 60 * 60_000

const PUSH_DID_NOT_FINISH = "the push did not finish"
const pushWordOf = (outcome: Outcome): string | null => {
  if (outcome.kind === "noted") return outcome.why || PUSH_DID_NOT_FINISH
  if (outcome.kind === "failed") return outcome.why || outcome.error?.message || PUSH_DID_NOT_FINISH
  return null
}

const isApproval = (lane: LaneName, outcome: Outcome): boolean => lane === "self-review" && outcome.kind === "handled" && outcome.kept?.land === true

export const BUDGET_SHARE = 0.5
export type Budget = { cost: number; remaining: number; limit: number; resetAt: number }

const PULLS_PAGE_SIZE = 25
const DETAIL_MAX_AGE_MS = 10 * 60_000
const DETAIL_CHUNK = 10
const RETIRES_PER_PASS = 8
type ListPage = { rateLimit?: Page["rateLimit"]; repository: { pullRequests: { pageInfo: ForwardPage & { endCursor: string | null }; nodes: ListedPull[] } } }
type PullsPage = { rateLimit?: Page["rateLimit"]; repository: Record<string, PullNode | null | undefined> }
type ChunkRead = { kind: "pages"; nodes: ReadonlyMap<number, PullNode | null> } | { kind: "timeout"; error: unknown }
type Detail = { key: string; at: number; node: PullNode }
type DetailRead = { kind: "read"; node: PullNode } | { kind: "closed" } | { kind: "unread" }
const CLOSED: DetailRead = { kind: "closed" }
const UNREAD: DetailRead = { kind: "unread" }
const HEAD_CHECKS_AT_ONCE = 4
const changeKeyOf = (pull: ListedPull): string => JSON.stringify([pull.updatedAt, pull.headRefOid, pull.baseRefOid, pull.mergeable, pull.mergeQueueEntry?.position ?? null, pull.autoMergeRequest?.enabledAt ?? null, pull.commits.nodes[0]?.commit.statusCheckRollup?.state ?? null])
const GITHUB_TIMEOUT = /\b(502|504)\b|bad gateway|gateway time-?out|unexpected end of json input|unexpected eof|invalid character .* (looking for|after|in string)|something went wrong while executing your query|timed out after \d+ms|timed out \d+ times/i
const GITHUB_SILENT = /\btimed out \d+ times\b/
export const isGitHubTimeout = (error: unknown): boolean => error instanceof SyntaxError || (error instanceof Error && !(error instanceof Resting) && GITHUB_TIMEOUT.test(error.message))
export class GitHubRateLimited extends Resting { constructor(readonly resetAt: number) { super(resetAt) } }

class SourceMovedOn extends Error {}

const READ_ATTEMPTS = 2

export type StoreState = LaneStoreState<PullRequest, Review, LaneName, SwitchName, number, HeldFor> & { prs: PullRequest[]; budget: Budget | null }

export const budgetFloorMs = (budget: Budget | null, now: number): number => {
  if (budget === null || budget.cost <= 0 || now >= budget.resetAt) return 0
  const affordable = budget.remaining - budget.limit * (1 - BUDGET_SHARE)
  if (affordable < budget.cost) return Infinity
  return (budget.resetAt - now) / Math.floor(affordable / budget.cost)
}

const owedKey = (gh: GitHubFacts) => JSON.stringify([
  gh.hasConflicts, gh.baseHead, gh.isCiFailing, gh.isCiGreen,
  gh.changeRequestsAtHead.map((review) => review.id),
  gh.standaloneReviewCommentsAtHead.map((comment) => [comment.id, comment.triage.needsWork]),
  gh.commentedReviewsAtHead.map((review) => review.id),
  gh.approvals.map((approval) => approval.id),
  gh.threads.map((thread) => [thread.id, thread.lastId, thread.isResolved, thread.lastBy]),
  gh.reviewAsks.map((ask) => ask.id), gh.heldReplyAsks.map((ask) => ask.id),
  gh.dequeued?.id ?? null, gh.isDraft, gh.baseRef, gh.promoteFrom, gh.promoteOccurrence,
])
const progressOf = ({ gh }: PullRequest) => JSON.stringify([
  gh.head, owedKey(gh),
  gh.authoredComments.filter((comment) => !isFixProgress(comment.body)).map((comment) => comment.id),
  gh.authoredReviews.map((review) => [review.id, review.head, review.state]),
  gh.isQueued, gh.isAutoMergeOn,
])
export const fingerprintOf = (prs: PullRequest[]) => prs.map((pr) => `${pr.gh.number}@${pr.gh.head}:${owedKey(pr.gh)}`).join(" ")

const isRunLane = (lane: LaneName): lane is RunLane => lane === "review" || lane === "fix"
/** How a review or fix run's report ends its progress comment; a failed or question report leaves the run going, since its worker is woken again. */
const endingOf = (lane: RunLane, report: Report, settled: Outcome): Ending | null => {
  if (lane === "review") {
    if (report.kind !== "reviewed") return null
    if (settled.kind === "drafted") return { kind: "held" }
    return settled.kind === "handled" ? { kind: "posted", verdict: report.verdict } : null
  }
  switch (report.kind) {
    case "pushed": return { kind: "pushed", commit: report.head, line: report.summary }
    case "ready": return { kind: "prepared", line: report.summary }
    case "nothing": return { kind: "stopped", why: report.reason }
    case "blocked": return { kind: "stopped", why: report.reason }
    default: return null
  }
}
const reviewOnGitHub = (facts: GitHubFacts, review: Review, effectId: string, me: string): boolean => facts.authoredReviews.some((posted) =>
  posted.id !== "" && posted.head === review.head && posted.state === (review.verdict === "APPROVE" ? "APPROVED" : "CHANGES_REQUESTED") && posted.body === reviewBodyOf(review, effectId))
const postedReview = (pr: PullRequest, draft: Review, me: string, posted: () => Promise<void>): Effect<Io, Memory, void> => ({
  intent: (effectId) => ({ kind: "prs.post", payload: JSON.stringify({ pr: pr.gh.number, head: draft.head, verdict: draft.verdict, body: reviewBodyOf(draft, effectId) }) }),
  scope: draft.head,
  reopenRoute: null,
  run: async (io, effectId) => {
    await postReview(pr, draft, io, effectId)
    await posted()
  },
  then: (memory) => presses.postDone(memory, draft.head, "review"),
  credit: "complete",
})


const parentOf = (gh: GitHubFacts, all: GitHubFacts[]) => {
  if (gh.baseRef === "main") return undefined
  const matches = all.filter((candidate) => candidate.headRef === gh.baseRef && !candidate.isCrossRepository && candidate.number !== gh.number)
  return matches.length === 1 ? matches[0] : undefined
}

const elsewhereOf = (held: HeldElsewhere | undefined, memory: Memory): HeldElsewhere | null => {
  if (held === undefined) return null
  const isOwnLane = held.holder.kind === "session" && Object.values(memory.sessions).some((session) => session?.id === held.holder.id)
  return isOwnLane ? null : held
}

export type Leased = { gates: readonly Gate[]; lease: PrLease | null }
const leasedIn = (book: LeaseBook, keepers: KeeperBook, lives: LeaseSessions, previewOf: (pr: number, head: string) => string | null) => {
  const states = leaseStatesOf(book, lives)
  const chain = chainOf(book.leases)
  const nameOf = sessionNameOf(lives)
  return (pr: number): Leased => {
    const lease = leaseOf(book, pr)
    if (lease === null) return { gates: [], lease: null }
    const rules = ruleLinesOf(lease.rules, lease.head, (by) => setterOf(by, nameOf))
    const held: Gate[] = rules.some((rule) => !rule.met) ? [{ name: "merge rules", until: { kind: "check", name: "every merge rule" }, setBy: "fixers", at: lease.headAt }] : []
    return { gates: [...lease.gates, ...held], lease: { rules, notice: lease.rules.notice, holder: lease.holder, asks: asksOn(keepers, pr), idleSince: states.get(pr)?.idleSince ?? null, chain: chain.has(pr) ? lease.rules.chain : "none", sessions: lives.candidates, preview: previewOf(pr, lease.head) } }
  }
}

export const withParents = (facts: GitHubFacts[], memories: Map<number, Memory>, providerWallUntil: number, filings: ReadonlyMap<number, readonly Filing[]>, dropped: ReadonlyMap<number, DroppedAutoMerge>, scope: ReadonlyMap<number, ScopeBlock>, elsewhere: ReadonlyMap<number, HeldElsewhere>, leasedOf: (pr: number) => Leased, climbOf: (gh: GitHubFacts) => Climb, botRoundsOf: (gh: GitHubFacts) => BotRounds, secondPassOf: (pr: number) => SecondPass | null, owns: (gh: GitHubFacts) => boolean): PullRequest[] => {
  const kept = new Set<number>()
  for (const owned of facts.filter(owns)) {
    let cursor: GitHubFacts | undefined = owned
    while (cursor !== undefined && !kept.has(cursor.number)) {
      kept.add(cursor.number)
      cursor = parentOf(cursor, facts)
    }
  }
  const prs: PullRequest[] = facts.filter((gh) => kept.has(gh.number)).map((gh) => {
    const memory = memories.get(gh.number) ?? EMPTY_MEMORY
    return { gh, memory, secondPass: secondPassOf(gh.number), parent: null, providerWallUntil, filings: filings.get(gh.number) ?? [], droppedAutoMerge: dropped.get(gh.number) ?? null, workflowScope: scope.get(gh.number) ?? null, heldElsewhere: elsewhereOf(elsewhere.get(gh.number), memory), ...leasedOf(gh.number), climb: climbOf(gh), botRounds: botRoundsOf(gh) }
  })
  const byNumber = new Map(prs.map((pr) => [pr.gh.number, pr]))
  for (const pr of prs) pr.parent = byNumber.get(parentOf(pr.gh, facts)?.number ?? -1) ?? null
  const settled = new Set<number>()
  for (const pr of prs) {
    const trail: PullRequest[] = []
    const at = new Map<number, number>()
    let cursor: PullRequest | null = pr
    while (cursor !== null && !settled.has(cursor.gh.number)) {
      const first = at.get(cursor.gh.number)
      if (first !== undefined) {
        const cycle = trail.slice(first)
        const cut = cycle.reduce((highest, node) => node.gh.number > highest.gh.number ? node : highest)
        cut.parent = null
        break
      }
      at.set(cursor.gh.number, trail.length)
      trail.push(cursor)
      cursor = cursor.parent
    }
    for (const node of trail) settled.add(node.gh.number)
  }
  return prs
}

type Page = { rateLimit?: { cost: number; remaining: number; limit: number; resetAt: string }; repository: { pullRequests: { pageInfo: { hasNextPage: boolean; endCursor: string }; nodes: PullNode[] } } }
type NestedNode = Pick<PullNode, "number" | "headRefOid"> & Partial<Pick<PullNode, "comments" | "reviewRequestEvents" | "reviewRequests" | "latestReviews" | "reviewHistory" | "reviewThreads" | "labels">>
type NestedPage = { rateLimit?: Page["rateLimit"]; repository: { pullRequest: NestedNode | null } }
const pageCursor = (hasMore: boolean, cursor: string | null | undefined, number: number, name: string): string | null => {
  if (!hasMore) return null
  if (cursor === undefined || cursor === null || cursor === "") throw new Error(`PR #${number} has an incomplete ${name} cursor`)
  return cursor
}
const olderPage = <T,>(current: { pageInfo: BackwardPage; nodes: T[] }, page: { pageInfo: BackwardPage; nodes: T[] } | undefined, cursor: string, number: number, name: string) => {
  if (page === undefined || page.nodes.length === 0 || (page.pageInfo.hasPreviousPage && page.pageInfo.startCursor === cursor)) throw new Error(`PR #${number} has a stalled ${name} cursor`)
  return { pageInfo: page.pageInfo, nodes: [...page.nodes, ...current.nodes] }
}
const newerPage = <T,>(current: { pageInfo: ForwardPage; nodes: T[] }, page: { pageInfo: ForwardPage; nodes: T[] } | undefined, cursor: string, number: number, name: string) => {
  if (page === undefined || page.nodes.length === 0 || (page.pageInfo.hasNextPage && page.pageInfo.endCursor === cursor)) throw new Error(`PR #${number} has a stalled ${name} cursor`)
  return { pageInfo: page.pageInfo, nodes: [...current.nodes, ...page.nodes] }
}
type ParentPage = { rateLimit?: Page["rateLimit"]; repository: { pullRequest: { merged: boolean; baseRefName: string; headRefName: string; isCrossRepository: boolean; headRefOid: string } | null } }
const PARENT_QUERY = `query($owner: String!, $name: String!, $number: Int!) {
  rateLimit { cost remaining limit resetAt }
  repository(owner: $owner, name: $name) {
    pullRequest(number: $number) { merged baseRefName headRefName isCrossRepository headRefOid }
  }
}`
type StackWatch = { parent: number; branch: string; merged: boolean; head?: string; parentHead?: string; containsAt?: string }
const stackWatchPath = (statePath: string) => `${statePath}.stacks.json`
const lastReadPath = (statePath: string) => `${statePath}.last-read.json`
const isStrings = (value: unknown): boolean => Array.isArray(value) && value.every((each) => typeof each === "string")
const FACT_STRINGS = ["title", "url", "author", "head", "headRef", "baseRef", "baseHead", "lastCommitBy"] as const
const FACT_NUMBERS = ["number", "openedAt", "openedAgeMs", "approvalsShort", "headAgeMs"] as const
const FACT_FLAGS = ["isDraft", "isMerged", "isAdr", "isCrossRepository", "hasConflicts", "isCiFailing", "isCiGreen", "hasChangesRequested", "isApproved", "isAutoMergeOn", "isQueued", "hasNudgedThisHead", "isRereviewAsked", "isRereviewAskedSinceHeld"] as const
const FACT_LISTS = ["threads", "changeRequestsAtHead", "standaloneReviewCommentsAtHead", "commentedReviewsAtHead", "approvals", "reviewAsks", "heldReplyAsks", "authoredReviews", "authoredComments"] as const
const FACT_NAMES = ["changesRequestedAtHeadBy", "changesRequestedAtOlderHeadBy", "requestedReviewers", "rereviewOwedBy"] as const
const isFact = (value: unknown): value is GitHubFacts => {
  if (typeof value !== "object" || value === null) return false
  const fact = value as Record<string, unknown>
  const queue = fact.queue as { kind?: unknown } | null | undefined
  return FACT_STRINGS.every((key) => typeof fact[key] === "string")
    && FACT_NUMBERS.every((key) => typeof fact[key] === "number")
    && FACT_FLAGS.every((key) => typeof fact[key] === "boolean")
    && FACT_LISTS.every((key) => Array.isArray(fact[key]))
    && FACT_NAMES.every((key) => isStrings(fact[key]))
    && typeof queue === "object" && queue !== null && typeof queue.kind === "string"
}
const reviewHoursOf = (hours: WorkingHours, now: number): ReviewHours => {
  if (hours.isWorking(now)) return IN_HOURS
  return { working: false, dismisses: (review) => !hours.allowedOffHours(review) && review.submittedAt !== null && !hours.isWorking(review.submittedAt) }
}
const PUBLISHER: SideName = "fixers"
type PrReader = { read: () => Promise<GitHubFacts[]>; source: Pick<Source<GitHubFacts, PullRequest, Review, LaneName, number, HeldFor>, "readAt">; pace: Partial<Pace>; quicken: () => void; onTick: () => Promise<void>; seed: () => Promise<GitHubFacts[]>; readAt: () => number }
type PublishedRead = { readonly readAt: number; readonly budget: Budget | null; readonly restingUntil: number | null; readonly facts: GitHubFacts[] }
const NOTHING_READ: PublishedRead = { readAt: 0, budget: null, restingUntil: null, facts: [] }
const readWantedPath = (statePath: string) => `${statePath}.read-wanted`
const STALE_READ_MS = 10 * 60_000
const readLastRead = (text: string | null, warn: (line: string) => void): PublishedRead => {
  if (text === null) return NOTHING_READ
  try {
    const value = JSON.parse(text) as { version?: unknown; facts?: unknown; readAt?: unknown; budget?: unknown; restingUntil?: unknown }
    if ((value.version !== 1 && value.version !== 2) || !Array.isArray(value.facts)) throw new Error("it is not the current shape")
    const kept = value.facts.filter(isFact)
    if (kept.length !== value.facts.length) warn(`dropped ${value.facts.length - kept.length} unreadable PRs from the last-read file.`)
    const facts = kept.map((fact) => withTriage({ ...fact, autoMergeMethod: fact.autoMergeMethod ?? null, reviewBotNudge: fact.reviewBotNudge ?? NO_REVIEW_BOT_NUDGE, isReviewBotRunning: fact.isReviewBotRunning ?? false, isCiDoneAndGreen: fact.isCiDoneAndGreen ?? false, ciGap: fact.ciGap ?? "none", offHoursDismissals: fact.offHoursDismissals ?? [] }, (comment) => comment.triage))
    return value.version === 1
      ? { ...NOTHING_READ, facts }
      : { readAt: value.readAt as number, budget: value.budget as Budget | null, restingUntil: value.restingUntil as number | null, facts }
  } catch (error) {
    warn(`ignored the last-read file: ${messageOf(error)}`)
    return NOTHING_READ
  }
}
const triagePath = (statePath: string) => `${statePath}.comment-triage.json`
const triageText = (verdicts: ReadonlyMap<string, CommentTriage>) => JSON.stringify({ version: 1, verdicts: Object.fromEntries(verdicts) })
const isTriage = (value: unknown): value is CommentTriage => isRecord(value) && (value.needsWork === true ? typeof value.why === "string" || value.why === null : value.needsWork === false && typeof value.why === "string")
const readTriage = (text: string | null): Map<string, CommentTriage> => {
  if (text === null) return new Map()
  const value = JSON.parse(text) as { version?: unknown; verdicts?: unknown }
  if (value.version !== 1 || !isRecord(value.verdicts)) throw new Error("Invalid PR comment triage file.")
  return new Map(Object.entries(value.verdicts).filter((entry): entry is [string, CommentTriage] => isTriage(entry[1])))
}
const withTriage = (fact: GitHubFacts, triageOf: (comment: GitHubFacts["standaloneReviewCommentsAtHead"][number]) => unknown): GitHubFacts => ({ ...fact, standaloneReviewCommentsAtHead: fact.standaloneReviewCommentsAtHead.map((comment) => {
  const triage = triageOf(comment)
  return { ...comment, triage: isTriage(triage) ? triage : UNTRIAGED }
}) })
const givenUpAt = (memory: Memory, head: Head): Memory => ({
  ...memory,
  failures: without(memory.failures, "fix"),
  troubles: memory.troubles.filter((trouble) => trouble.lane !== "fix" || trouble.at !== head || (trouble.kind !== "worker" && trouble.kind !== "report")),
})
const stackWatchText = (watches: Map<number, StackWatch>) => JSON.stringify({ version: 1, watches: Object.fromEntries(watches) })
const NO_REPLIES: readonly ReplyItem[] = []
type PushApproval = { via: "held-fix" | "answer"; heldHead: string; baseRef: string; sessionId: string; assignmentId: string | null }
/** What the station files once it pushes a commit whose `git push` failed, and the lane that carries the trouble meanwhile. */
type OwedPush = { lane: "second-pass" | "fix"; why: string; summary: string; assignmentId: string | null }
/** `replies` wait for the push and go out after it, rendered with the commit it pushes; `owed` is set while the station retries a failed `git push` itself. */
type PreparedPush = { held: string; local: string; sessionId: string; replies: readonly ReplyItem[]; owed: OwedPush | null }
const preparedPushPath = (statePath: string) => `${statePath}.prepared-pushes.json`
const runCommentsPath = (statePath: string) => `${statePath}.run-comments.json`
const preparedPushText = (prepared: Map<number, PreparedPush>) => JSON.stringify({ version: 1, prepared: Object.fromEntries(prepared) })
const isOwedPush = (owed: OwedPush): boolean => (owed.lane === "second-pass" || owed.lane === "fix") && typeof owed.why === "string" && typeof owed.summary === "string" && (owed.assignmentId === null || typeof owed.assignmentId === "string")
const readPreparedPushes = (text: string | null): Map<number, PreparedPush> => {
  if (text === null) return new Map()
  const value = JSON.parse(text) as { version?: number; prepared?: Record<string, Omit<PreparedPush, "replies" | "owed"> & { replies?: readonly ReplyItem[]; owed?: OwedPush | null }> }
  if (value.version !== 1 || value.prepared === undefined || typeof value.prepared !== "object" || Array.isArray(value.prepared)) throw new Error("Invalid PR prepared push file.")
  const prepared = new Map<number, PreparedPush>()
  for (const [key, push] of Object.entries(value.prepared)) {
    const pr = Number(key)
    if (!Number.isSafeInteger(pr) || pr <= 0 || !COMMIT_SHA.test(push?.held) || !COMMIT_SHA.test(push?.local) || typeof push.sessionId !== "string" || push.sessionId === "" || !(push.replies === undefined || Array.isArray(push.replies)) || !(push.owed === undefined || push.owed === null || isOwedPush(push.owed))) throw new Error("Invalid PR prepared push file.")
    prepared.set(pr, { held: push.held, local: push.local, sessionId: push.sessionId, replies: push.replies ?? NO_REPLIES, owed: push.owed ?? null })
  }
  return prepared
}
const preparedCommitOf = (report: Report): string | null => {
  if (report.kind === "ready" || report.kind === "committed") return report.head
  return report.kind === "question" && report.prepared.kind === "commit" ? report.prepared.head : null
}
type GuidedRun = { fixer: Session; cheapId: string; label: string }
const guidedPath = (statePath: string) => `${statePath}.guided.json`
const guidedText = (runs: Map<number, GuidedRun>) => JSON.stringify({ version: 1, runs: Object.fromEntries(runs) })
const readGuided = (text: string | null): Map<number, GuidedRun> => {
  if (text === null) return new Map()
  const value = JSON.parse(text) as { version?: number; runs?: Record<string, GuidedRun> }
  if (value.version !== 1 || value.runs === undefined || typeof value.runs !== "object" || Array.isArray(value.runs)) throw new Error("Invalid PR guided runs file.")
  const runs = new Map<number, GuidedRun>()
  for (const [key, run] of Object.entries(value.runs)) {
    const pr = Number(key)
    if (!Number.isSafeInteger(pr) || pr <= 0 || typeof run?.cheapId !== "string" || typeof run.label !== "string" || typeof run.fixer?.id !== "string") throw new Error("Invalid PR guided runs file.")
    runs.set(pr, run)
  }
  return runs
}
export type Sender = { kind: "person"; reason: string | null } | { kind: "fixer"; sessionId: string; reason: string }
/** What a Worker handing its PR back said: posted and set on the PR when Fixers adopts it. */
export type Handback = { id: string; summary: string | null; body: string | null }
type Owing = { text: string; failures: number }
type OwedBody = Owing & { base: string | null }
type OwedHandback = { pr: number; sessionId: string; summary: Owing | null; body: OwedBody | null }
type HandbackWrite = "summary" | "body"
const HANDBACK_WRITES: readonly HandbackWrite[] = ["summary", "body"]
const WRITE_TRIES = 2
const handbackPath = (statePath: string) => `${statePath}.handbacks.json`
const SPENT_KEPT = 500
type HandbackBook = { owed: Map<string, OwedHandback>; spent: Set<string> }
const handbackText = (book: HandbackBook) => JSON.stringify({ version: 1, handbacks: Object.fromEntries(book.owed), spent: [...book.spent].slice(-SPENT_KEPT) })
const isSpentList = (value: unknown): value is string[] => Array.isArray(value) && value.every((id) => typeof id === "string")
const isOwing = (value: unknown): boolean => value === null || (isRecord(value) && typeof value.text === "string" && typeof value.failures === "number")
const isBase = (value: unknown): boolean => value === undefined || value === null || typeof value === "string"
const keptBody = (body: (Owing & { base?: string | null }) | null): OwedBody | null => (body === null ? null : { text: body.text, failures: body.failures, base: body.base ?? null })
const readHandbacks = (text: string | null): HandbackBook => {
  if (text === null) return { owed: new Map(), spent: new Set() }
  const value = JSON.parse(text) as { version?: number; handbacks?: Record<string, OwedHandback>; spent?: unknown }
  if (value.version !== 1 || !isRecord(value.handbacks)) throw new Error("Invalid PR handbacks file.")
  const spent = value.spent === undefined ? [] : value.spent
  if (!isSpentList(spent)) throw new Error("Invalid PR handbacks file.")
  const handbacks = new Map<string, OwedHandback>()
  for (const [id, owed] of Object.entries(value.handbacks)) {
    if (!isRecord(owed) || !Number.isSafeInteger(owed.pr) || typeof owed.sessionId !== "string" || !isOwing(owed.summary) || !isOwing(owed.body) || !isBase(owed.body?.base)) throw new Error("Invalid PR handbacks file.")
    handbacks.set(id, { ...owed, body: keptBody(owed.body) })
  }
  return { owed: handbacks, spent: new Set(spent) }
}

const MOVED = "Moved to draft for further work"
const FINDINGS_SHOWN = 8
const FINDING_CHARS = 300
const movedComment = (id: string, reason: string | null) => [noteMarker("to-workers", id), reason === null ? `${MOVED}.` : `${MOVED}: ${reason}`].join("\n")
const clipped = (finding: string) => {
  const chars = [...finding]
  return chars.length > FINDING_CHARS ? `${chars.slice(0, FINDING_CHARS - 1).join("")}…` : finding
}
const findingsComment = (id: string, findings: readonly string[]) => {
  if (findings.length === 0) return [noteMarker("revision", id), `${MOVED}: the self-review asked for changes.`].join("\n")
  const shown = findings.slice(0, FINDINGS_SHOWN).map((finding) => `- ${clipped(finding)}`)
  const left = findings.length - shown.length
  return [noteMarker("revision", id), `${MOVED}: the self-review found:`, ...shown, ...(left > 0 ? [`…and ${left} more in the self-review.`] : [])].join("\n")
}
const backComment = (id: string, summary: string) => [noteMarker("handback", id), `Back for review: ${summary}`].join("\n")
const STALE_BODY = "it changed since you handed back, so your queued description would overwrite newer text"
export const HANDBACK_WORDS: Readonly<Record<HandbackWrite, { what: string; next: (n: number) => string }>> = {
  summary: { what: "post your summary", next: (n) => `Post it yourself with \`actions.fixers.comment({ pr: ${n}, body })\`, the body starting "Back for review: ".` },
  body: { what: "set the PR description", next: (n) => `Set it yourself: \`actions.fixers.openBody({ pr: ${n} })\` writes the description to a file in your checkout; edit it, then \`actions.fixers.saveBody({ pr: ${n} })\`.` },
}
const departurePath = (statePath: string) => `${statePath}.to-workers.json`
const departureText = (departures: Map<number, Departure>) => JSON.stringify({ version: 1, departures: Object.fromEntries(departures) })
const readDepartures = (text: string | null): Map<number, Departure> => {
  if (text === null) return new Map()
  const value = JSON.parse(text) as { version?: number; departures?: Record<string, Departure> }
  if (value.version !== 1 || value.departures === undefined || typeof value.departures !== "object" || Array.isArray(value.departures)) throw new Error("Invalid PR departures file.")
  const departures = new Map<number, Departure>()
  for (const [key, departure] of Object.entries(value.departures)) {
    const pr = Number(key)
    if (!Number.isSafeInteger(pr) || pr <= 0 || typeof departure?.sessionId !== "string" || !["person", "fixer", "station"].includes(departure.by) || !(departure.reason === null || typeof departure.reason === "string") || !(departure.left === undefined || typeof departure.left === "boolean")) throw new Error("Invalid PR departures file.")
    departures.set(pr, departure)
  }
  return departures
}
const handoffPath = (statePath: string) => `${statePath}.handoffs.json`
const handoffText = (handoffs: Map<number, string>) => JSON.stringify({ version: 1, handoffs: Object.fromEntries(handoffs) })
const readHandoffs = (text: string | null): Map<number, string> => {
  if (text === null) return new Map()
  const value = JSON.parse(text) as { version?: number; handoffs?: Record<string, unknown> }
  if (value.version !== 1 || !isRecord(value.handoffs)) throw new Error("Invalid PR handoffs file.")
  const handoffs = new Map<number, string>()
  for (const [key, sessionId] of Object.entries(value.handoffs)) {
    const pr = Number(key)
    if (!Number.isSafeInteger(pr) || pr <= 0 || typeof sessionId !== "string" || sessionId === "") throw new Error("Invalid PR handoffs file.")
    handoffs.set(pr, sessionId)
  }
  return handoffs
}
const pushRefusalOf = (pr: PullRequest): string | null => {
  const { landing } = pr.memory
  const n = pr.gh.number
  const head = pr.gh.head
  if (isSecondPassOwed(pr)) return `PR #${n}'s second pass is still reading the fix; the station pushes what it files.`
  if (landing?.by === "fix" && landing.land) return `PR #${n}'s fixer already pushed its fix at ${short(landing.stamp)}.`
  if (landing?.by === "fix" && landing.stamp !== head && isReleasedAt(pr.memory, landing.stamp, "fix")) return `PR #${n}'s fixer already pushed its fix: the head moved from ${short(landing.stamp)} to ${short(head)}.`
  if (landing?.by !== "fix" || landing.stamp !== head) return `PR #${n} has no fix landing at head ${short(head)}.`
  if (isReleasedAt(pr.memory, head, "fix") && pr.memory.sessions.fix?.running === true) return `PR #${n}'s fixer is still working on the push it was told to make.`
  return null
}
const leaving = (memory: Memory): Memory => {
  const fixer = memory.sessions.fix
  const asked = memory.question !== null && fixer !== undefined && currentSession(memory)?.id === fixer.id
  const released = memory.landing?.by === "fix" ? { by: "fix" as const, stamp: memory.landing.stamp } : memory.released
  return { ...presses.stopped(memory, ["fix"], true), question: asked ? null : memory.question, pressedFor: null, released }
}
const moved = (memory: Memory): Memory => {
  const { sessions: { fix: _, ...others }, ...rest } = leaving(memory)
  return { ...rest, sessions: others, released: rest.released?.by === "fix" ? null : rest.released }
}
const TO_WORKERS = "prs.to-workers"
const ladderPath = (statePath: string) => `${statePath}.ladder.json`
const ladderText = (ladders: ReadonlyMap<number, Ladder>) => JSON.stringify({ version: 1, ladders: Object.fromEntries(ladders) })
const isLadder = (value: unknown): value is Ladder =>
  isRecord(value) && typeof value.head === "string" && Array.isArray(value.tried) && (value.quietSince === null || typeof value.quietSince === "number") && (value.stalledSince === null || typeof value.stalledSince === "number") && (value.parkedUntil === null || typeof value.parkedUntil === "number") && (value.asked === null || (isRecord(value.asked) && typeof value.asked.id === "string" && typeof value.asked.head === "string"))
const isHolderAsk = (value: unknown): value is HolderAsk => isRecord(value) && typeof value.holder === "string" && typeof value.since === "string"
const readLadders = (text: string | null): Map<number, Ladder> => {
  if (text === null) return new Map()
  const value: unknown = JSON.parse(text)
  if (!isRecord(value) || value.version !== 1 || !isRecord(value.ladders)) throw new Error("Invalid PR ladder file.")
  const ladders = new Map<number, Ladder>()
  for (const [key, ladder] of Object.entries(value.ladders)) {
    const pr = Number(key)
    if (!Number.isSafeInteger(pr) || pr <= 0 || !isLadder(ladder)) throw new Error("Invalid PR ladder file.")
    const holderAsked = isHolderAsk(ladder.holderAsked) ? ladder.holderAsked : null
    ladders.set(pr, ladder.asked === null ? { ...ladder, holderAsked } : { ...ladder, holderAsked, asked: { ...ladder.asked, replaces: Array.isArray(ladder.asked.replaces) ? ladder.asked.replaces : [] } })
  }
  return ladders
}
type HandoffPayload = { pr: number; session: string; head: string }
const isHandoff = (value: unknown): value is HandoffPayload =>
  isRecord(value) && typeof value.pr === "number" && Number.isSafeInteger(value.pr) && value.pr >= 1 && typeof value.session === "string" && value.session !== "" && typeof value.head === "string" && value.head !== ""
const decodeHandoff = (payload: string): HandoffPayload | null => {
  try {
    const value: unknown = JSON.parse(payload)
    return isHandoff(value) ? { pr: value.pr, session: value.session, head: value.head } : null
  } catch { return null }
}
const handoffEffect = (intent: EffectIntent, scope: string, session: string, run: () => Promise<HandoffSent>): Effect<Io, Memory, HandoffSent> => ({
  intent: () => intent,
  scope,
  reopenRoute: null,
  run,
  then: (memory) => memory.sessions.fix?.id === session ? moved(memory) : memory,
  credit: "complete",
})
const handoffIntent = (pr: number, fixer: Session, head: string): EffectIntent => ({ kind: TO_WORKERS, payload: JSON.stringify({ pr, session: fixer.id, head }) })
const pushApprovalPath = (statePath: string) => `${statePath}.push-approvals.json`
const pushApprovalText = (approvals: Map<number, PushApproval>) => JSON.stringify({ version: 2, approvals: Object.fromEntries(approvals) })
const readPushApprovals = (text: string | null): Map<number, PushApproval> => {
  if (text === null) return new Map()
  const value = JSON.parse(text) as { version?: number; approvals?: Record<string, PushApproval> }
  if (value.version !== 2 || value.approvals === undefined || typeof value.approvals !== "object" || Array.isArray(value.approvals)) throw new Error("Invalid PR push approval file.")
  const approvals = new Map<number, PushApproval>()
  for (const [key, approval] of Object.entries(value.approvals)) {
    const pr = Number(key)
    if (!Number.isSafeInteger(pr) || pr <= 0 || !COMMIT_SHA.test(approval?.heldHead) || typeof approval.baseRef !== "string" || approval.baseRef === "" || typeof approval.sessionId !== "string" || approval.sessionId === "") throw new Error("Invalid PR push approval file.")
    if (approval.via !== "held-fix" && approval.via !== "answer") throw new Error("Invalid PR push approval file.")
    if (approval.assignmentId !== null && (typeof approval.assignmentId !== "string" || !/^[1-9]\d*$/.test(approval.assignmentId))) throw new Error("Invalid PR push approval file.")
    approvals.set(pr, { via: approval.via, heldHead: approval.heldHead, baseRef: approval.baseRef, sessionId: approval.sessionId, assignmentId: approval.assignmentId })
  }
  return approvals
}
const readStackWatches = (text: string | null): Map<number, StackWatch> => {
  if (text === null) return new Map()
  const value = JSON.parse(text) as { version?: number; watches?: Record<string, StackWatch> }
  if (value.version !== 1 || value.watches === undefined || typeof value.watches !== "object" || Array.isArray(value.watches)) throw new Error("Invalid PR stack watch file.")
  const watches = new Map<number, StackWatch>()
  for (const [key, watch] of Object.entries(value.watches)) {
    const child = Number(key)
    if (!Number.isSafeInteger(child) || child <= 0 || !Number.isSafeInteger(watch?.parent) || watch.parent <= 0 || typeof watch.branch !== "string" || watch.branch === "" || typeof watch.merged !== "boolean" || [watch.head, watch.parentHead, watch.containsAt].some((head) => head !== undefined && typeof head !== "string")) throw new Error("Invalid PR stack watch file.")
    watches.set(child, watch)
  }
  return watches
}

const wokenOnItsSide: Handoff<PullRequest, LaneName> = (from, to, pr) => {
  const side = SIDE_OF_LANE[from]
  if (side === null || side !== SIDE_OF_LANE[to]) return null
  return pr.memory.sessions[from] ?? null
}

export type Store = ReturnType<typeof makeStore>

export const QUIET_FIXER_MS = 10 * 60_000
const QUIET_PUSH_WHY = "the worker didn't report; Tend saw the push"
const quietQuestionOf = (worker: string, n: number, head: Head): string =>
  `${worker} went quiet without reporting on #${n} at ${short(head)}: start a fresh fixer (press Fix), mark nothing owed (answer here), or park it.`
const FRESH_FIXER_OPTION: QuestionOption = { label: "Start a fresh fixer", consequence: "This fixer is archived and a new one starts on this head.", press: FRESH_FIXER, guidance: null }
const isAskingForFreshFixer = (pr: PullRequest | undefined): pr is PullRequest => pr?.memory.question?.options.some((option) => option.press === FRESH_FIXER) === true
/** An agent's words count as Brian's ask only when Safety found his own words for them: its allow reason names them. */
const brianVoiced = (speaker: Speaker, authority: CallerKind, words: string | null, checked: string | null): Speaker => {
  const found = speaker.by === "agent" && authority === "agent" && words !== null ? wordsSourceOf(checked) : null
  return found === null || speaker.by !== "agent" ? speaker : { ...speaker, brian: { quote: found.quote, to: found.callsign } }
}
const rebaseOnlyWords = (n: number): string =>
  `Only a rebase runs on #${n}: it is a draft, and Safety found no words of Brian's asking for this fix, so your words ride along but the fixer is told to leave review threads and CI alone. To have them done, ask Brian for them with mcp__tend__sessions_ask, then call fix again.`

const asksBrian = (session: Session, text: string): Outcome => ({ kind: "question", session: { ...session, running: false }, question: { text, options: [] }, draft: null })
export const settleTargetOf = (station: string): SettleTarget => ({ station, keyField: "pr" })

const stuckPr = (pr: PullRequest): StuckSubject => ({
  key: String(pr.gh.number), whole: "pr", label: `#${pr.gh.number} at ${pr.gh.head.slice(0, 8)}`, title: pr.gh.title,
  inspect: { verb: "inspectPr", input: `pr: ${pr.gh.number}` }, stopped: `at head ${pr.gh.head.slice(0, 8)}`,
  extra: pr.memory.refusal === null ? [] : [`Its last report was refused: it ${pr.memory.refusal.why}.`],
})

export const makeStore = (unguarded: Io, side: PrSide, initial: Partial<StoreState> = {}) => {
  const given = leaseGuarded(unguarded)
  let leaseBook: LeaseBook = EMPTY_BOOK
  let leaseKeepers: KeeperBook = EMPTY_KEEPERS
  let leaseLives: LeaseSessions = { alive: [], exited: [], idle: [], archived: [], onBranches: [], checkouts: [], candidates: [], workers: [] }
  const setDraftOf = (setDraft: NonNullable<Io["github"]["setDraft"]>) => async (n: number, draft: boolean) => {
    if (draft) await droppingWith(n, "draft")
    await setDraft(n, draft)
  }
  const outer: Io = { ...given, github: { ...given.github, setDraft: given.github.setDraft && setDraftOf(given.github.setDraft) } }
  const runComments = runCommentsOf({
    agent: AGENT,
    me: given.settings.me,
    now: () => given.now(),
    read: () => given.file.read(runCommentsPath(given.settings.statePath)),
    write: (text) => given.file.write(runCommentsPath(given.settings.statePath), text),
    github: { post: (n, body) => outer.github.postComment(n, body), edit: (id, body) => outer.github.editComment(id, body), remove: (id) => outer.github.deleteComment(id) },
    warn: (line) => given.warn(line),
  })
  const withChecked = (n: number, review: Review): Review => (review.checked === undefined ? { ...review, checked: runComments.checkedOf(n, review.head) } : review)
  const postedReviewOf = (pr: PullRequest, draft: Review) => postedReview(pr, draft, given.settings.me, () => runComments.finish(pr.gh.number, "review", { kind: "posted", verdict: draft.verdict }))
  const workingHours = createWorkingHours(given.settings.workingHours)
  let wallUntil = 0
  let budget: Budget | null = initial.budget ?? null
  let filing: PrFiling = NO_FILING
  let stackWatches = new Map<number, StackWatch>()
  const rebasedOff = new Map<number, Head>()
  const heldReady = new Map<number, Head>()
  const fixRounds = new Map<number, FixRound>()
  const tellFixCaller = async (n: number, outcome: Outcome): Promise<void> => {
    const round = fixRounds.get(n)
    const mail = round === undefined ? null : fixRoundMail(round, outcome, side.name)
    if (round === undefined || mail === null) return
    fixRounds.delete(n)
    try { await outer.callers.mail(round.sessionId, mail.body, mail.requestId) }
    catch (error) { outer.warn(`could not tell ${round.sessionId} how #${n}'s fix round ended: ${messageOf(error)}`) }
  }
  const details = new Map<number, Detail>()
  let verdicts = new Map<string, CommentTriage>()
  const triaged = async (nodes: readonly PullNode[], who: Who): Promise<(id: string) => CommentTriage> => {
    const comments = nodes.filter((node) => node.author.login === who.me).flatMap((node) => standaloneCommentsOf(node, who).map((comment) => ({ ...comment, title: node.title, head: node.headRefOid })))
    const answered = await Promise.all(comments.map(async (comment) => [comment.id, verdicts.get(comment.id) ?? await triageComment(io.cheap, comment, (line) => console.warn(`[prs] #${comment.id}: ${line}`))] as const))
    const next = new Map(answered)
    if (triageText(next) !== triageText(verdicts)) await io.file.write(triagePath(io.settings.statePath), triageText(next))
    verdicts = next
    return (id) => verdicts.get(id) ?? UNTRIAGED
  }
  let pushApprovals = new Map<number, PushApproval>()
  let preparedPushes = new Map<number, PreparedPush>()
  let guidedRuns = new Map<number, GuidedRun>()
  let departures = new Map<number, Departure>()
  let handoffs = new Map<number, string>()
  const finishedFixers = new Map<string, { n: number; session: Session }>()
  const quietFiled = new Set<string>()
  let sessionNames = new Map<string, string>()
  let ladders = new Map<number, Ladder>()
  const requested = new Map<number, readonly ReviewerSource[]>()
  let reviewerRule: ReviewerRule | null = null
  const climbOf = (gh: GitHubFacts): Climb => ({ ladder: ladders.get(gh.number) ?? NO_LADDER, reviewWaitedHours: reviewWaitedHoursOf(gh.headAgeMs, workingHours, outer.now()), reviewWindowHours: given.settings.reviewWindowHours, reviewersByRule: reviewersByRuleOf(reviewerRule, gh.author, projectOfPr(gh)) })
  const botRoundsOf = (gh: GitHubFacts): BotRounds => botRoundsFrom(core.read().engine, policyRouteOf(gh.number, "fix"), gh.head, keptBotRounds.get(gh.number) ?? NO_KEPT_BOT_ROUNDS, given.settings.botRoundLimit)
  let filings = new Map<number, readonly Filing[]>()
  let dropped = new Map<number, DroppedAutoMerge>()
  let scope: WorkflowScope = NO_SCOPE_BLOCKS
  let handbacks = new Map<string, OwedHandback>()
  let spentHandbacks = new Set<string>()
  let approvalTail: Promise<unknown> = Promise.resolve()
  const serially = (work: () => Promise<void>): Promise<void> => {
    const task = approvalTail.then(work)
    approvalTail = task.catch(() => {})
    return task
  }
  const keptMapFile = <V>(pathOf: (statePath: string) => string, read: (text: string | null) => Map<number, V>, text: (kept: ReadonlyMap<number, V>) => string, keeps: (n: number) => boolean, changed: (n: number) => void) => {
    let kept: ReadonlyMap<number, V> = new Map()
    return {
      get: (n: number): V | undefined => kept.get(n),
      load: async (): Promise<void> => { kept = read(await io.file.read(pathOf(io.settings.statePath))) },
      change: (n: number, edit: (standing: V | undefined) => V | null): Promise<void> => serially(async () => {
        const next = new Map(kept)
        const edited = edit(next.get(n))
        if (edited === null) next.delete(n)
        else next.set(n, edited)
        for (const key of [...next.keys()]) if (!keeps(key)) next.delete(key)
        await io.file.write(pathOf(io.settings.statePath), text(next))
        kept = next
        changed(n)
      }),
    }
  }
  const keptBotRounds = keptMapFile(botRoundsPath, readBotRounds, botRoundsText, (key) => core.subjectOf(key) !== undefined, (n) => core.amend(n, (pr) => ({ ...pr, botRounds: botRoundsOf(pr.gh) })))
  const { prs, budget: _, ...laneInitial } = initial

  const changePrepared = (edit: (prepared: Map<number, PreparedPush>) => void): Promise<void> => serially(async () => {
    const next = new Map(preparedPushes)
    edit(next)
    await io.file.write(preparedPushPath(io.settings.statePath), preparedPushText(next))
    preparedPushes = next
  })

  const changeGuided = (edit: (runs: Map<number, GuidedRun>) => void): Promise<void> => serially(async () => {
    const next = new Map(guidedRuns)
    edit(next)
    await io.file.write(guidedPath(io.settings.statePath), guidedText(next))
    guidedRuns = next
  })
  const secondPasses = keptMapFile(secondPassPath, readSecondPasses, secondPassText, () => true, (n) => core.amend(n, (pr) => ({ ...pr, secondPass: secondPasses.get(n) ?? null })))
  const changeSecondPasses = (n: number, pass: SecondPass | null): Promise<void> => secondPasses.change(n, () => pass)
  const changeDepartures = (edit: (next: Map<number, Departure>) => void): Promise<void> => serially(async () => {
    const next = new Map(departures)
    edit(next)
    await io.file.write(departurePath(io.settings.statePath), departureText(next))
    departures = next
  })
  const changeHandoffs = (edit: (next: Map<number, string>) => void): Promise<void> => serially(async () => {
    const next = new Map(handoffs)
    edit(next)
    await io.file.write(handoffPath(io.settings.statePath), handoffText(next))
    handoffs = next
  })
  const changeFilings = (edit: (next: Map<number, readonly Filing[]>) => void): Promise<void> => serially(async () => {
    const next = new Map(filings)
    edit(next)
    await io.file.write(filingsPath(io.settings.statePath), filingsText(next))
    filings = next
    for (const subject of core.read().subjects) core.amend(subject.gh.number, (pr) => ({ ...pr, filings: filings.get(pr.gh.number) ?? [] }))
  })
  const changeBotRounds = (n: number, edit: (kept: KeptBotRounds) => KeptBotRounds): Promise<void> => keptBotRounds.change(n, (standing) => edit(standing ?? NO_KEPT_BOT_ROUNDS))
  const startBotRoundsOver = (n: number): Promise<void> => {
    const pr = core.subjectOf(n)
    if (pr === undefined || (pr.botRounds.count === 0 && !pr.botRounds.isPaused)) return Promise.resolve()
    return changeBotRounds(n, (kept) => ({ ...kept, resetFrom: fixRoundsOn(core.read().engine, policyRouteOf(n, "fix")), paused: false, told: false }))
  }
  const hasFixLane = side.lanes.some((lane) => lane.name === "fix")
  const refreshBotRounds = () => {
    if (!hasFixLane) return
    core.amendAll((pr) => {
      const botRounds = botRoundsOf(pr.gh)
      return isSameBotRounds(botRounds, pr.botRounds) ? pr : { ...pr, botRounds }
    })
  }
  const latchBotRounds = async (): Promise<void> => {
    for (const pr of openPrs()) if (pr.botRounds.isPaused && keptBotRounds.get(pr.gh.number)?.paused !== true) await changeBotRounds(pr.gh.number, (kept) => ({ ...kept, paused: true }))
  }
  const tellLeadOfPausedFixers = async (): Promise<void> => {
    const paused = openPrs().filter((pr) => isFixerPaused(pr, io.settings.me) && !isBusy(pr.memory) && !(keptBotRounds.get(pr.gh.number) ?? NO_KEPT_BOT_ROUNDS).told)
    for (const pr of paused) {
      const kept = keptBotRounds.get(pr.gh.number) ?? NO_KEPT_BOT_ROUNDS
      const n = pr.gh.number
      const words = botPauseWords({ rounds: pr.botRounds.limit, findings: botFindingsOf(pr, io.settings.me) })
      try {
        await io.lead.mail(`#${n}: ${words}. Its row lists them; Brian chooses Fix these or Dismiss.`, `${STATION_TROUBLE_TAG}-fixer-paused-${n}-${kept.resetFrom}`)
        await changeBotRounds(n, (standing) => ({ ...standing, told: true }))
      } catch (error) { io.warn(`could not tell the lead that #${n}'s fixer paused: ${messageOf(error)}`) }
    }
  }
  const changeDropped = (edit: (next: Map<number, DroppedAutoMerge>) => void): Promise<void> => serially(async () => {
    const next = new Map(dropped)
    edit(next)
    await io.file.write(droppedPath(io.settings.statePath), droppedText(next))
    dropped = next
    for (const subject of core.read().subjects) core.amend(subject.gh.number, (pr) => ({ ...pr, droppedAutoMerge: dropped.get(pr.gh.number) ?? null }))
  })
  const droppingAutoMerge = async (n: number, by: DroppedBy, method: MergeMethod) => {
    if (!dropped.has(n)) await changeDropped((next) => { next.set(n, { method, by, at: io.now(), refusal: null }) })
    core.amend(n, (pr) => ({ ...pr, gh: { ...pr.gh, isAutoMergeOn: false, autoMergeMethod: null } }))
  }
  const droppingWith = async (n: number, by: DroppedBy) => {
    const gh = core.subjectOf(n)?.gh
    if (gh?.isAutoMergeOn === true && gh.autoMergeMethod !== null) await droppingAutoMerge(n, by, gh.autoMergeMethod)
  }
  const changeScope = (edit: (standing: WorkflowScope) => WorkflowScope): Promise<void> => serially(async () => {
    const next = edit(scope)
    await io.file.write(scopePath(io.settings.statePath), scopeText(next))
    scope = next
    const today = todaysBlocks(scope, io.now())
    for (const subject of core.read().subjects) core.amend(subject.gh.number, (pr) => ({ ...pr, workflowScope: today.get(pr.gh.number) ?? null }))
  })
  const scopeRefused = async (n: number, verb: ScopeVerb, error: unknown): Promise<boolean> => {
    const refusal = messageOf(error)
    if (!isMissingWorkflowScope(refusal)) return false
    io.warn(`#${n} ${verb} is blocked until the devbox gh login has the workflow scope: ${refusal}`)
    const at = io.now()
    await changeScope((standing) => ({ ...standing, blocks: new Map([...standing.blocks, [n, { verb, at }]]) }))
    const today = dayOf(at)
    if (scope.noticedOn === today) return true
    try { await io.lead.mail(scopeNotice(n, todaysBlocks(scope, at)), `${STATION_TROUBLE_TAG}-workflow-scope-${today}`) }
    catch (mailError) {
      io.warn(`could not tell the lead that #${n} needs the workflow scope: ${messageOf(mailError)}`)
      return true
    }
    await changeScope((standing) => ({ ...standing, noticedOn: today }))
    return true
  }
  const silentToLead = async (n: number, verb: string, error: unknown): Promise<void> => {
    const head = core.subjectOf(n)?.gh.head ?? "unread"
    const body = [`Station trouble on #${n}: GitHub never answered the station's ${verb}, so it did not land.`, `What failed: ${messageOf(error)}`, "The PR's row shows it; the station asks again when the work is owed again, and a press asks now."].join("\n")
    try { await io.lead.mail(body, `${STATION_TROUBLE_TAG}-github-silent-${n}-${verb}-${head}`) }
    catch (mailError) { io.warn(`could not tell the lead GitHub never answered #${n}'s ${verb}: ${messageOf(mailError)}`) }
  }
  const toldWhenSilent = <A extends unknown[], R>(verb: string, write: (n: number, ...rest: A) => Promise<R>) => async (n: number, ...rest: A): Promise<R> => {
    try { return await write(n, ...rest) }
    catch (error) {
      if (GITHUB_SILENT.test(messageOf(error))) await silentToLead(n, verb, error)
      throw error
    }
  }
  const scopeCleared = (n: number) => scope.blocks.has(n) ? changeScope((standing) => ({ ...standing, blocks: new Map([...standing.blocks].filter(([pr]) => pr !== n)) })) : Promise.resolve()
  const autoMergeRestored = (n: number) => dropped.has(n) ? changeDropped((next) => { next.delete(n) }) : Promise.resolve()
  const autoMergeRefused = (n: number, refusal: string) => changeDropped((next) => {
    const standing = next.get(n)
    if (standing !== undefined) next.set(n, { ...standing, refusal })
  })
  const letGoRestored = async () => {
    const armed = openPrs().filter((pr) => pr.droppedAutoMerge !== null && pr.gh.isAutoMergeOn).map((pr) => pr.gh.number)
    if (armed.length > 0) await changeDropped((next) => { for (const n of armed) next.delete(n) })
  }
  const openFiling = (n: number, filing: Filing) => quietly(io.tickets.fileAndSpec(filingRequestIdOf(n, filing), filing.request))
  /** Changes one PR's filings in the write queue, then asks Backlog for every filing the change made pending. */
  const pend = async (n: number, change: (standing: readonly Filing[]) => readonly Filing[] | null) => {
    let opened: Filing[] = []
    await changeFilings((all) => {
      const standing = all.get(n) ?? []
      const next = change(standing)
      if (next === null) return
      all.set(n, next)
      opened = next.filter((filing) => filing.state === "pending" && !standing.includes(filing))
    })
    await Promise.all(opened.map((filing) => openFiling(n, filing)))
  }
  const fileFlake = (n: number, event: string, request: FileAndSpec) => pend(n, (standing) => withFlakeFiled(standing, event, request))
  const fileFollowups = (n: number, asked: readonly { event: string; request: FileAndSpec }[]) => pend(n, (standing) => withFollowupsFiled(standing, asked))
  const refile = async (n: number) => {
    const dequeued = core.subjectOf(n)?.gh.dequeued ?? null
    if (refusedFilingsOf(filings.get(n) ?? [], dequeued).length === 0) throw new Error(`#${n} has no refused ticket to file again.`)
    await pend(n, (standing) => {
      const again = new Set<Filing>(refusedFilingsOf(standing, dequeued))
      return standing.map((filing) => (again.has(filing) ? refiled(filing) : filing))
    })
    quickened()
  }
  const isSame = (left: readonly Filing[], right: readonly Filing[]) => left.length === right.length && left.every((filing, index) => filing === right[index])
  const syncFilings = async () => {
    const standing = await io.tickets.standing()
    const answerOf = new Map(standing.map((request) => [request.id, request.outcome]))
    const answered = [...filings].map(([n, each]) => [n, each.map((filing) => answeredFiling(filing, answerOf.get(filingRequestIdOf(n, filing)))).filter(isStanding)] as const)
    if (answered.some(([n, each]) => !isSame(each, filings.get(n) ?? []))) await changeFilings((next) => { for (const [n, each] of answered) next.set(n, each) })
    await Promise.all([...filings].flatMap(([n, each]) => each.filter((filing) => filing.state === "pending" && !answerOf.has(filingRequestIdOf(n, filing))).map((filing) => openFiling(n, filing))))
    await Promise.all(standing.filter((each) => isFilingRequest(each.id) && each.outcome.state !== "pending").map((request) => quietly(io.tickets.forget(request.id))))
  }
  const changeHandbacks = (edit: (handbacks: Map<string, OwedHandback>, spent: Set<string>) => void): Promise<void> => serially(async () => {
    const next = new Map(handbacks)
    const spent = new Set(spentHandbacks)
    edit(next, spent)
    await io.file.write(handbackPath(io.settings.statePath), handbackText({ owed: next, spent }))
    handbacks = next
    spentHandbacks = spent
  })
  const owe = (id: string, write: HandbackWrite, owing: Owing | OwedBody | null) => changeHandbacks((next, spent) => {
    const owed = next.get(id)
    if (owed === undefined) return
    const after = { ...owed, [write]: owing }
    if (after.summary === null && after.body === null) {
      next.delete(id)
      spent.add(id)
    }
    else next.set(id, after)
  })
  const postOnce = (n: number, marker: string, body: string) => postNoteOnce(io.github, n, marker, body)
  const setBody = async (n: number, owing: OwedBody): Promise<"set" | "stale"> => {
    const edit = io.github.body
    if (edit === undefined) throw new Error("Setting a PR's description is unavailable in this station's GitHub connection.")
    const current = await edit.read(n)
    if (current === owing.text) return "set"
    if (owing.base === null || current !== owing.base) return "stale"
    await edit.set(n, owing.text)
    return "set"
  }
  const writeHandback = async (write: HandbackWrite, owed: OwedHandback, id: string): Promise<"set" | "stale"> => {
    if (write === "body") return owed.body === null ? "set" : setBody(owed.pr, owed.body)
    if (owed.summary !== null) await postOnce(owed.pr, noteMarker("handback", id), backComment(id, owed.summary.text))
    return "set"
  }
  const refuseHandback = async (owed: OwedHandback, id: string, write: HandbackWrite, reason: string) => {
    const { what, next } = HANDBACK_WORDS[write]
    const words = `${side.title} could not ${what} on #${owed.pr}: ${reason}.`
    await core.write(owed.pr, { ...core.memoryOf(owed.pr), actionError: words })
    const fixer = core.memoryOf(owed.pr).sessions.fix
    if (fixer?.id === owed.sessionId) await quietly(io.workers.send(fixer, `${words} ${next(owed.pr)}`, ["brief"], `handback-${id}-${write}`))
  }
  const settleHandbacks = async () => {
    for (const id of [...handbacks.keys()]) for (const write of HANDBACK_WRITES) {
      const owed = handbacks.get(id)
      const owing = owed?.[write] ?? null
      if (owed === undefined || owing === null) continue
      try {
        if ((await writeHandback(write, owed, id)) === "stale") await refuseHandback(owed, id, write, STALE_BODY)
      }
      catch (error) {
        const failures = owing.failures + 1
        if (failures < WRITE_TRIES) { await owe(id, write, { ...owing, failures }); continue }
        await refuseHandback(owed, id, write, messageOf(error))
      }
      await owe(id, write, null)
    }
  }

  const changeApproval = (edit: (approvals: Map<number, PushApproval>) => void): Promise<void> => serially(async () => {
    const next = new Map(pushApprovals)
    edit(next)
    await io.file.write(pushApprovalPath(io.settings.statePath), pushApprovalText(next))
    pushApprovals = next
  })

  const filedAsBehind = (pr: PullRequest) => {
    const ticket = prWornTicketOf(filing, pr.gh)
    return ticket === null ? null : filing.filedAsOf(ticket)
  }
  const refsOf = (pr: PullRequest): Ref[] => {
    const ticket = prWornTicketOf(filing, pr.gh)
    const own = [{ kind: PR_REF_KIND, id: `#${pr.gh.number}`, url: pr.gh.url }]
    return ticket === null ? own : wornOnTicket(own, ticket, filing.index, outer.backlogStation)
  }
  const handToWorkers = async (pr: PullRequest, { brief, findings }: HandedFindings, requestId: string): Promise<void> => {
    const { fix: author } = pr.memory.sessions
    const moving = author?.adopted === true ? author : null
    await postOnce(pr.gh.number, noteMarker("revision", requestId), findingsComment(requestId, findings))
    await outer.revisions.open(requestId, { pr: pr.gh.number, head: pr.gh.head, branch: pr.gh.headRef, brief, movingSession: moving?.id ?? null })
    if (moving !== null) await changeDepartures((next) => { next.set(pr.gh.number, { sessionId: moving.id, by: "station", reason: null }) })
    await changeHandoffs((next) => { next.delete(pr.gh.number) })
  }
  let startsOn = { day: "", counts: new Map<number, number>() }
  const workerStarted = (pr: PullRequest, lane: LaneName, session: Session) => {
    const day = new Date(io.now()).toISOString().slice(0, 10)
    if (startsOn.day !== day) startsOn = { day, counts: new Map() }
    const count = (startsOn.counts.get(pr.gh.number) ?? 0) + 1
    startsOn.counts.set(pr.gh.number, count)
    io.log(`started Worker ${session.id} for #${pr.gh.number}'s ${lane}: ${count} started for #${pr.gh.number} on ${day}`)
  }
  const stamped = (acting: Acting<number>): LaneWorld => ({ ...outer, roster: () => outer.roster(watch.step), refsOf, workerStarted, progress: runComments, handBack: handToWorkers, droppedAutoMerge: { restored: autoMergeRestored, refused: autoMergeRefused }, workflowScope: { refused: scopeRefused }, github: { ...outer.github, comment: acting(toldWhenSilent("comment", outer.github.comment)), post: acting(toldWhenSilent("review", outer.github.post)), autoMerge: acting(toldWhenSilent("auto-merge", outer.github.autoMerge)), updateBranch: acting(toldWhenSilent("rebase", outer.github.updateBranch)), setDraft: outer.github.setDraft && acting(toldWhenSilent("draft change", outer.github.setDraft)), body: outer.github.body && { ...outer.github.body, set: acting(toldWhenSilent("description edit", outer.github.body.set)) }, close: outer.github.close && acting(toldWhenSilent("close", outer.github.close)) }, git: { ...outer.git, squash: acting(outer.git.squash) } })

  let spent: Budget | null = null
  const account = (page: { rateLimit?: Page["rateLimit"] }) => {
    if (page.rateLimit !== undefined) spent = { ...page.rateLimit, cost: (spent?.cost ?? 0) + page.rateLimit.cost, resetAt: Date.parse(page.rateLimit.resetAt) }
  }
  const readOnce = async (): Promise<GitHubFacts[]> => {
    spent = null
    const now = io.now()
    const who = { me: io.settings.me, reviewBot: io.settings.reviewBot, now, reviewHours: reviewHoursOf(workingHours, now) }
    const variables = { owner: io.settings.owner, name: io.settings.repo, me: io.settings.me, bot: `${reviewBotLoginOf(io.settings.reviewBot)}[bot]` }
    let after: string | null = null
    const completeNested = async (node: PullNode): Promise<PullNode> => {
      let current = node
      const seenCursors = new Set<string>()
      for (;;) {
        const commentsBefore = pageCursor(current.comments.pageInfo.hasPreviousPage, current.comments.pageInfo.startCursor, node.number, "comments")
        const eventsBefore = pageCursor(current.reviewRequestEvents.pageInfo.hasPreviousPage, current.reviewRequestEvents.pageInfo.startCursor, node.number, "review requests")
        const requestsAfter = pageCursor(current.reviewRequests.pageInfo.hasNextPage, current.reviewRequests.pageInfo.endCursor, node.number, "requested reviewers")
        const reviewsAfter = pageCursor(current.latestReviews.pageInfo.hasNextPage, current.latestReviews.pageInfo.endCursor, node.number, "reviews")
        const historyBefore = pageCursor(current.reviewHistory.pageInfo.hasPreviousPage, current.reviewHistory.pageInfo.startCursor, node.number, "review history")
        const threadsAfter = pageCursor(current.reviewThreads.pageInfo.hasNextPage, current.reviewThreads.pageInfo.endCursor, node.number, "threads")
        const labelsAfter = pageCursor(current.labels.pageInfo.hasNextPage, current.labels.pageInfo.endCursor, node.number, "labels")
        if ([commentsBefore, eventsBefore, requestsAfter, reviewsAfter, historyBefore, threadsAfter, labelsAfter].every((cursor) => cursor === null)) return current
        const cursorKey = JSON.stringify([commentsBefore, eventsBefore, requestsAfter, reviewsAfter, historyBefore, threadsAfter, labelsAfter])
        if (seenCursors.has(cursorKey)) throw new Error(`PR #${node.number} has a cyclic nested cursor`)
        seenCursors.add(cursorKey)
        const page = (await io.github.graphql(NESTED_QUERY, {
          owner: io.settings.owner, name: io.settings.repo, number: node.number,
          commentsBefore, eventsBefore, requestsAfter, reviewsAfter, historyBefore, threadsAfter, labelsAfter,
          withComments: commentsBefore !== null, withEvents: eventsBefore !== null, withRequests: requestsAfter !== null,
          withReviews: reviewsAfter !== null, withHistory: historyBefore !== null, withThreads: threadsAfter !== null, withLabels: labelsAfter !== null,
        })) as NestedPage
        account(page)
        const continued = page.repository.pullRequest
        if (continued === null || continued.number !== node.number || continued.headRefOid !== node.headRefOid) throw new SourceMovedOn(`PR #${node.number} changed during nested source reading`)
        current = {
          ...current,
          comments: commentsBefore === null ? current.comments : olderPage(current.comments, continued.comments, commentsBefore, node.number, "comments"),
          reviewRequestEvents: eventsBefore === null ? current.reviewRequestEvents : olderPage(current.reviewRequestEvents, continued.reviewRequestEvents, eventsBefore, node.number, "review requests"),
          reviewRequests: requestsAfter === null ? current.reviewRequests : newerPage(current.reviewRequests, continued.reviewRequests, requestsAfter, node.number, "requested reviewers"),
          latestReviews: reviewsAfter === null ? current.latestReviews : newerPage(current.latestReviews, continued.latestReviews, reviewsAfter, node.number, "reviews"),
          reviewHistory: historyBefore === null ? current.reviewHistory : olderPage(current.reviewHistory, continued.reviewHistory, historyBefore, node.number, "review history"),
          reviewThreads: threadsAfter === null ? current.reviewThreads : newerPage(current.reviewThreads, continued.reviewThreads, threadsAfter, node.number, "threads"),
          labels: labelsAfter === null ? current.labels : newerPage(current.labels, continued.labels, labelsAfter, node.number, "labels"),
        }
      }
    }
    let first = PULLS_PAGE_SIZE
    const readPage = async (cursor: string | null): Promise<ListPage> => {
      for (;;) {
        try { return (await io.github.graphql(LIST_QUERY, { owner: io.settings.owner, name: io.settings.repo, first, after: cursor })) as ListPage }
        catch (error) {
          if (first === 1 || !isGitHubTimeout(error)) throw error
          first = Math.floor(first / 2)
        }
      }
    }
    const listed: ListedPull[] = []
    do {
      const cursor: string | null = after
      const page: ListPage = await watch.step("the GitHub list read (graphql pullRequests)", () => readPage(cursor))
      listed.push(...page.repository.pullRequests.nodes)
      account(page)
      after = page.repository.pullRequests.pageInfo.hasNextPage ? page.repository.pullRequests.pageInfo.endCursor : null
    } while (after !== null)
    const pagesOf = async (chunk: readonly ListedPull[]): Promise<ChunkRead> => {
      try {
        const page = (await io.github.graphql(pullsQueryOf(chunk.map((pull) => pull.number)), variables)) as PullsPage
        account(page)
        return { kind: "pages", nodes: new Map(chunk.map((pull) => [pull.number, page.repository[pullAlias(pull.number)] ?? null])) }
      }
      catch (error) {
        if (!isGitHubTimeout(error)) throw error
        return { kind: "timeout", error }
      }
    }
    const skipped = (label: string, error: unknown) => io.warn(`reading the source: ${label} failed, so it was skipped this pass; the next pass tries it again: ${messageOf(error)}`)
    const completed = async (number: number, node: PullNode | null): Promise<DetailRead> => {
      if (node === null) return CLOSED
      const label = `the GitHub read of #${number} (graphql pullRequest)`
      const attempted = await watch.attempt(label, async (): Promise<DetailRead> => {
        try { return { kind: "read", node: await completeNested(node) } }
        catch (error) {
          if (!isGitHubTimeout(error)) throw error
          skipped(label, error)
          return UNREAD
        }
      })
      return attempted.kind === "done" ? attempted.value : UNREAD
    }
    const read = new Map<number, PullNode>()
    const kept = new Map<number, GitHubFacts>()
    const isFresh = (pull: ListedPull, cached: Detail | undefined): cached is Detail => cached !== undefined && cached.key === changeKeyOf(pull) && now - cached.at < DETAIL_MAX_AGE_MS
    const stale: ListedPull[] = []
    for (const pull of listed) {
      const cached = details.get(pull.number)
      if (isFresh(pull, cached)) read.set(pull.number, cached.node)
      else stale.push(pull)
    }
    const settle = (pull: ListedPull, detail: DetailRead): void => {
      if (detail.kind === "closed") return
      if (detail.kind === "read") {
        read.set(pull.number, detail.node)
        details.set(pull.number, { key: changeKeyOf(pull), at: now, node: detail.node })
        return
      }
      const cached = details.get(pull.number)
      const before = core.subjectOf(pull.number)?.gh
      if (cached !== undefined) read.set(pull.number, cached.node)
      else if (before !== undefined) kept.set(pull.number, { ...before })
    }
    const readChunk = async (chunk: readonly ListedPull[]): Promise<void> => {
      const label = chunk.length === 1 ? `the GitHub read of #${chunk[0]!.number} (graphql pullRequest)` : `the GitHub read of ${chunk.map((pull) => `#${pull.number}`).join(", ")} (graphql pullRequests)`
      const attempted = await watch.attempt(label, () => pagesOf(chunk))
      if (attempted.kind === "done" && attempted.value.kind === "pages") {
        for (const pull of chunk) settle(pull, await completed(pull.number, attempted.value.nodes.get(pull.number) ?? null))
        return
      }
      if (chunk.length > 1) {
        const half = Math.ceil(chunk.length / 2)
        await readChunk(chunk.slice(0, half))
        await readChunk(chunk.slice(half))
        return
      }
      if (attempted.kind === "done" && attempted.value.kind === "timeout") skipped(label, attempted.value.error)
      settle(chunk[0]!, UNREAD)
    }
    for (let at = 0; at < stale.length; at += DETAIL_CHUNK) await readChunk(stale.slice(at, at + DETAIL_CHUNK))
    const open = new Set(listed.map((pull) => pull.number))
    for (const number of details.keys()) if (!open.has(number)) details.delete(number)
    const complete = [...read.values()]
    const triageOf = await watch.step("the comment triage", () => triaged(complete, who))
    const dispatchedOf = new Map(await watch.step("the GitHub check runs of stacked heads (rest check-runs)", () => atMostAtOnce(complete, HEAD_CHECKS_AT_ONCE, async (node) => [node.number, await io.github.headChecks(node.headRefOid, node.baseRefName)] as const)))
    const facts = listed.flatMap((pull) => {
      const node = read.get(pull.number)
      if (node !== undefined) return [withTriage(factsOf(node, who, dispatchedOf.get(node.number) ?? NOT_ASKED), (comment) => triageOf(comment.id))]
      const before = kept.get(pull.number)
      return before === undefined ? [] : [before]
    })
    const mergedParentHead = async (stack: StackWatch): Promise<Head | null> => {
      const page = (await io.github.graphql(PARENT_QUERY, { owner: io.settings.owner, name: io.settings.repo, number: stack.parent })) as ParentPage
      account(page)
      const parent = page.repository.pullRequest
      return parent?.merged === true && parent.baseRefName === "main" && parent.headRefName === stack.branch && !parent.isCrossRepository ? parent.headRefOid : null
    }
    const comparedOf = async (childNumber: number, parentHead: Head, childHead: Head): Promise<string | null> => {
      try { return await watch.step(`the GitHub compare of #${childNumber} with its merged parent (rest compare)`, () => io.github.compare(parentHead, childHead)) }
      catch (error) {
        io.warn(`#${childNumber}: could not compare its head with its merged parent's, so its stack rebase stays owed: ${messageOf(error)}`)
        return null
      }
    }
    const byNumber = new Map(facts.map((gh) => [gh.number, gh]))
    const nextWatches = new Map(stackWatches)
    for (const [childNumber, stack] of nextWatches) {
      const child = byNumber.get(childNumber)
      if (child === undefined) { nextWatches.delete(childNumber); continue }
      const parent = byNumber.get(stack.parent)
      if (parent !== undefined) {
        if (parent.headRef !== stack.branch || parent.baseRef !== "main" || child.baseRef !== stack.branch) nextWatches.delete(childNumber)
      } else if (child.baseRef === "main") {
        const parentHead = stack.parentHead ?? await watch.step(`the GitHub read of #${stack.parent}, merged parent of #${childNumber} (graphql pullRequest)`, () => mergedParentHead(stack))
        if (parentHead === null) { nextWatches.delete(childNumber); continue }
        const compared = stack.containsAt === child.head ? "ahead" : await comparedOf(childNumber, parentHead, child.head)
        if (compared === "behind" || compared === "diverged") {
          nextWatches.delete(childNumber)
          rebasedOff.set(childNumber, child.head)
          continue
        }
        child.promoteFrom = stack.parent
        child.promoteOccurrence = `${stack.parent}@${stack.head ?? child.head}`
        nextWatches.set(childNumber, { ...stack, merged: true, head: stack.head ?? child.head, parentHead, ...(compared === null ? {} : { containsAt: child.head }) })
      } else if (child.baseRef !== stack.branch) nextWatches.delete(childNumber)
    }
    for (const gh of facts) {
      const parent = parentOf(gh, facts)
      if (parent?.baseRef === "main") nextWatches.set(gh.number, { parent: parent.number, branch: parent.headRef, merged: false })
    }
    if (stackWatchText(nextWatches) !== stackWatchText(stackWatches)) await watch.step("the stack file write", () => io.file.write(stackWatchPath(io.settings.statePath), stackWatchText(nextWatches)))
    stackWatches = nextWatches
    return facts
  }
  let freshRead: Promise<GitHubFacts[]> | null = null
  let lastPublished: PublishedRead = NOTHING_READ
  let written: PublishedRead | null = null
  const isSameRead = (a: PublishedRead, b: PublishedRead | null): boolean => b !== null && a.readAt === b.readAt && a.restingUntil === b.restingUntil && a.budget === b.budget && a.facts === b.facts
  const publishRead = async (read: PublishedRead): Promise<void> => {
    lastPublished = read
    if (isSameRead(read, written)) return
    await watch.step("the last-read file write", () => io.file.write(lastReadPath(io.settings.statePath), JSON.stringify({ version: 2, ...read })))
    written = read
  }
  const readAllPages = async (): Promise<GitHubFacts[]> => {
    for (let attempt = 1; ; attempt += 1) {
      const readAt = io.now()
      try {
        const facts = await readOnce()
        budget = spent
        await publishRead({ readAt, budget, restingUntil: budgetFloorMs(budget, readAt) === Infinity ? budget!.resetAt : null, facts })
        return facts
      }
      catch (error) {
        if (error instanceof Resting) await quietly(publishRead({ ...lastPublished, restingUntil: error.until }))
        if (!(error instanceof SourceMovedOn)) throw error
        if (attempt >= READ_ATTEMPTS) { budget = spent; throw error }
      }
    }
  }

  const projectOfPr = (gh: GitHubFacts): string => {
    const ticket = prWornTicketOf(filing, gh)
    return (ticket === null ? null : projectIn(filing.index, ticket))?.id ?? "unfiled"
  }
  const handedTo = (n: number): string | null => {
    const fixer = core.memoryOf(n).sessions.fix
    return handoffs.get(n) ?? (fixer?.adopted === true && !departures.has(n) ? fixer.id : null)
  }
  const settledOf = (n: number): string[] => {
    const memory = core.memoryOf(n)
    return (Object.entries(memory.sessions) as [LaneName, Session][]).flatMap(([lane, session]) => {
      const binding = memory.bindings[lane]
      return binding?.phase === "completed" && binding.sessionId === session.id ? [session.id] : []
    })
  }
  const handBackSettled = async () => {
    for (const pr of openPrs()) await leases.handBack(pr.gh.number, settledOf(pr.gh.number))
  }
  const handOffHanded = async () => {
    const open = new Set(openPrs().map((pr) => pr.gh.number))
    const gone = [...handoffs.keys()].filter((n) => !open.has(n))
    if (core.read().subjects.length > 0 && gone.length > 0) await changeHandoffs((next) => { for (const n of gone) next.delete(n) })
    for (const [n, sessionId] of handoffs) if (open.has(n)) await leases.handOff(n, sessionId)
  }
  const mergedPrs = new Map<number, Predecessor>()
  const predecessorOf = async (pr: number): Promise<Predecessor> => {
    const known = mergedPrs.get(pr)
    if (known !== undefined) return known
    const page = (await io.github.graphql(PARENT_QUERY, { owner: io.settings.owner, name: io.settings.repo, number: pr })) as ParentPage
    account(page)
    const read = page.repository.pullRequest
    const found: Predecessor = read === null ? { state: "unknown" } : read.merged ? { state: "merged", head: read.headRefOid } : { state: "closed" }
    if (found.state === "merged") mergedPrs.set(pr, found)
    return found
  }
  const readLeased = async (): Promise<GitHubFacts[]> => {
    const facts = await readAllPages()
    await watch.step("the preview rounds", () => passPreviews(facts))
    const mine = facts.filter((gh) => !gh.isMerged && gh.author === io.settings.me)
    const reconciled = await watch.step("the lease reconcile", () => reconcileOn(io, unguarded.github, mine.map((gh) => ({ number: gh.number, branch: gh.headRef, base: gh.baseRef, head: gh.head, isDraft: gh.isDraft, isAutoMergeOn: gh.isAutoMergeOn, passedChecks: gh.passedChecks, isBlockedLabel: gh.isBlockedLabel, project: projectOfPr(gh), handedTo: handedTo(gh.number), settled: settledOf(gh.number) })), (sessionId) => subjectOfSession(sessionId)?.lane ?? null))
    const ruled = await watch.step("the merge rules", () => keepRules(io, unguarded.github, facts.filter((gh) => !gh.isMerged), predecessorOf, null, sessionNameOf(reconciled.lives)))
    const wrote = facts.map((gh) => withWrote(gh, ruled.wrote))
    const chained = await watch.step("the merge-rule chains", () => armChains(io, wrote, isLandedAtHead, (n) => autoMergeWrite(n, true)))
    leaseBook = chained.book
    leaseLives = reconciled.lives
    leaseKeepers = await watch.step("the lease keepers read", () => io.leases.keepers())
    return wrote.map((gh) => (chained.armed.has(gh.number) ? { ...gh, isAutoMergeOn: true } : gh))
  }
  const ownsTheRead = (): PrReader => ({
    read: readLeased,
    source: {},
    pace: {
      floorMs: (now) => budgetFloorMs(budget, now),
      restingUntil: (now) => (budgetFloorMs(budget, now) === Infinity ? budget!.resetAt : null),
      restAfter: (resting) => Math.max(resting.until, budget?.resetAt ?? 0),
    },
    quicken: () => core.quicken(),
    onTick: async () => {
      const wanted = Number(await io.file.read(readWantedPath(io.settings.statePath)))
      if (wanted > core.read().factsReadAt) core.quicken()
    },
    seed: async () => {
      lastPublished = readLastRead(await io.file.read(lastReadPath(io.settings.statePath)), (line) => io.warn(line))
      written = lastPublished
      return lastPublished.facts
    },
    readAt: () => core.read().refreshedAt,
  })
  const readsPublished = (): PrReader => {
    const fixersPath = siblingStatePath(given.settings.statePath, PUBLISHER)
    let published: PublishedRead = NOTHING_READ
    let stamp: string | null = null
    let wantedAt: number | null = null
    const take = async (): Promise<void> => {
      const next = await io.fileStamp(lastReadPath(fixersPath))
      if (next === stamp) return
      published = readLastRead(await io.file.read(lastReadPath(fixersPath)), (line) => io.warn(line))
      stamp = next
    }
    const isReadStale = (now: number): boolean => now - published.readAt > Math.max(STALE_READ_MS, 2 * budgetFloorMs(published.budget, now))
    return {
      read: async () => {
        if (wantedAt !== null) {
          const wanted = wantedAt
          await quietly(io.file.write(readWantedPath(fixersPath), String(wanted)))
          if (wantedAt === wanted) wantedAt = null
        }
        await take()
        return published.facts
      },
      source: { readAt: () => (isReadStale(given.now()) ? 0 : published.readAt) },
      pace: { floorMs: () => 0, restingUntil: (now) => (published.restingUntil !== null && published.restingUntil > now ? published.restingUntil : null) },
      quicken: () => {
        core.quicken()
        wantedAt = io.now()
      },
      onTick: async () => {},
      seed: async () => {
        await take()
        return published.facts
      },
      readAt: () => published.readAt,
    }
  }
  const reader = side.read === "reads-published" ? readsPublished() : ownsTheRead()
  const source: Source<GitHubFacts, PullRequest, Review, LaneName, number, HeldFor> = {
    read: reader.read,
    ...reader.source,
    build: (facts, memories) => withParents(facts, memories, wallUntil, filings, dropped, todaysBlocks(scope, io.now()), heldElsewhereOf(leaseBook, io.leases.station), leasedIn(leaseBook, leaseKeepers, leaseLives, (n, head) => previews.lineOf(n, head)), climbOf, botRoundsOf, (n) => secondPasses.get(n) ?? null, (gh) => side.owns(gh, io.settings.me)).filter((pr) => side.owns(pr.gh, io.settings.me)),
    keyOf: (pr) => pr.gh.number,
    stampOf: (pr) => pr.gh.head,
    ghost: (number, before, memory) => ({ gh: mergedFactsOf(before?.gh, number), memory, secondPass: null, parent: null, providerWallUntil: wallUntil, filings: filings.get(number) ?? [], droppedAutoMerge: dropped.get(number) ?? null, workflowScope: todaysBlocks(scope, io.now()).get(number) ?? null, heldElsewhere: null, lease: null, gates: [], climb: climbOf(mergedFactsOf(before?.gh, number)), botRounds: botRoundsOf(mergedFactsOf(before?.gh, number)) }),
    fingerprint: fingerprintOf,
    progressOf,
    label: (number) => `#${number}`,
    order: stackOrder,
  }

  const endRun = async (n: number, lane: LaneName, report: Report, settled: Outcome) => {
    const ending = isRunLane(lane) ? endingOf(lane, report, settled) : null
    if (isRunLane(lane) && ending !== null) await runComments.finish(n, lane, ending)
  }
  const settleFiled = async (pr: PullRequest, report: Report, filed: Filed<LaneName> & { execution: Execution }, io: Io): Promise<Outcome> => {
    const refusal = reportRefusalOf(pr, filed.lane, report)
    if (refusal !== null) {
      const session = { ...filed.session, running: false }
      const draft = pr.memory.draft
      if (draft !== null) {
        if (filed.lane === "review") return { kind: "drafted", session, stamp: draft.head, draft, kept: null, landing: { land: false, why: draft.why, verdict: draft.verdict, heldFor: draft.heldFor } }
        return { kind: "failed", session, stamp: pr.gh.head, why: `The worker's report ${refusal}.` }
      }
      return stationFailed(session, pr.gh.head, `The worker's report ${refusal}. Ask for a report matching this assignment.`)
    }
    const approval = pushApprovals.get(pr.gh.number)
    const approvalMatches = approval !== undefined && approval.sessionId === filed.session.id && filed.execution.kind === "assignment" && filed.execution.assignment.id === approval.assignmentId
    if (pr.gh.isAdr && report.kind === "pushed") {
      const held = pr.memory.landing
      const isHeldFixApproved = approval?.via === "held-fix" && approval.heldHead === held?.stamp && held.by === "fix" && held.land === false
      if (filed.lane !== "fix" || !approvalMatches || approval.baseRef !== pr.gh.baseRef || (approval.via === "held-fix" && !isHeldFixApproved))
        return asksBrian(filed.session, "Worker reported a push without your Push approval. Inspect the branch and GitHub diff manually before continuing.")
      let current: Awaited<ReturnType<typeof io.github.head>>
      try { current = await io.github.head(pr.gh.number) }
      catch {
        return asksBrian(filed.session, "Tend could not verify the ADR push against GitHub. Inspect the branch and GitHub diff manually before continuing.")
      }
      if (current.head !== report.head || current.baseRef !== approval.baseRef) {
        await changeApproval((approvals) => { approvals.delete(pr.gh.number) })
        return asksBrian(filed.session, "The ADR push does not match GitHub's current head and base. Inspect the branch and GitHub diff manually before continuing.")
      }
      await changeApproval((approvals) => { approvals.delete(pr.gh.number) })
    } else if (pr.gh.isAdr && filed.lane === "fix" && approvalMatches) {
      await changeApproval((approvals) => { approvals.delete(pr.gh.number) })
    }
    if (report.kind === "committed" || report.kind === "escalate") return handToSecondPass(pr, report, filed)
    if (filed.lane === "second-pass") return settleSecondPass(pr, report, filed, io)
    if (report.kind === "second-pass") return stationFailed({ ...filed.session, running: false }, pr.gh.head, "A second-pass report came from outside the second pass.")
    if (filed.lane === "fix" && report.kind === "pushed") await changeSecondPasses(pr.gh.number, null)
    const local = preparedCommitOf(report)
    if (filed.lane === "fix" && local !== null) await changePrepared((prepared) => { prepared.set(pr.gh.number, { held: pr.gh.head, local, sessionId: filed.session.id, replies: prepared.get(pr.gh.number)?.local === local ? prepared.get(pr.gh.number)!.replies : NO_REPLIES, owed: null }) })
    else if (filed.lane === "fix" && preparedPushes.has(pr.gh.number)) await changePrepared((prepared) => { prepared.delete(pr.gh.number) })
    const checked = filed.lane === "review" && report.kind === "reviewed" ? withChecked(pr.gh.number, report) : report
    const settled = await flaggedIfMoved(pr, checked, filed, await settle(pr, checked, filed, io), io)
    await endRun(pr.gh.number, filed.lane, checked, settled)
    if (report.kind === "ejection" && report.isFlaky) await fileFlake(pr.gh.number, ejectionEventOfRun(filed), flakeTicketOf(pr, report, io.settings))
    if (report.kind === "followups") await fileFollowups(pr.gh.number, followupTicketsOf(pr, report, filed, io.settings, prWornTicketOf(filing, pr.gh), filedAsBehind(pr)))
    return settled
  }

  const handToSecondPass = async (pr: PullRequest, report: Committed | Escalated, filed: Filed<LaneName> & { execution: Execution }): Promise<Outcome> => {
    const session = { ...filed.session, running: false }
    if (filed.execution.kind !== "assignment") return stationFailed(session, pr.gh.head, `A ${report.kind} report needs the fix assignment it closes.`)
    const n = pr.gh.number
    if (report.kind === "committed") await changePrepared((prepared) => { prepared.set(n, { held: pr.gh.head, local: report.head, sessionId: filed.session.id, replies: NO_REPLIES, owed: null }) })
    else if (preparedPushes.has(n)) await changePrepared((prepared) => { prepared.delete(n) })
    await changeSecondPasses(n, { assignmentId: filed.execution.assignment.id, head: pr.gh.head, handoff: report, at: io.now(), said: pr.memory.instruction })
    return { kind: "handled", session, stamp: pr.gh.head, by: "fix", sourceVersion: pr.gh.baseHead, landing: { land: false, why: SECOND_PASS_WHY, heldFor: [] }, keepDraft: pr.memory.draft !== null }
  }

  const hasHeadMoved = (n: number, from: Head): Promise<boolean> => io.github.head(n).then((current) => current.head !== from, () => false)
  const staleWords = (pr: PullRequest, why: string) => `The station could not push what you filed: ${why}. Put your work on the current head ${short(pr.gh.head)}, commit, keep the checkout clean, and file \`second-pass\` again.`
  const refusedWords = (pr: PullRequest, why: string) => `The station could not push what you filed: ${why}. Put your work on the head ${short(pr.gh.head)}, or on ${pr.gh.baseRef} @ ${short(pr.gh.baseHead)} when it needs a rebase, commit, keep the checkout clean, and file \`second-pass\` again.`
  const closedRoundPass = async (pr: PullRequest, report: Report, filed: Filed<LaneName>, session: Session): Promise<Outcome> => {
    const n = pr.gh.number
    const pass = secondPasses.get(n)
    if (pass !== undefined && !isSecondPassOwed(pr)) await changeSecondPasses(n, null)
    if (report.kind === "second-pass" && report.head !== pr.gh.head) await quietly(io.workers.send(filed.session, `The fix round you read closed before you filed, so the station pushed nothing: ${pr.gh.headRef} is at ${short(pr.gh.head)}, and your ${short(report.head)} stays in this checkout only.`, ["brief"], `second-pass-closed-${filed.session.id}-${report.head}`))
    return { kind: "handled", session, stamp: pr.gh.head, by: "second-pass" }
  }
  const settleSecondPass = async (pr: PullRequest, report: Report, filed: Filed<LaneName> & { execution: Execution }, io: Io): Promise<Outcome> => {
    const n = pr.gh.number
    const session = { ...filed.session, running: false }
    const pass = secondPasses.get(n)
    const fixer = pr.memory.sessions.fix
    const held = pr.memory.heldBindings.fix
    if (report.kind !== "second-pass" && report.kind !== "nothing") return settle(pr, report as LaneReport, filed, io)
    if (pass === undefined || fixer === undefined || held === undefined || held.assignmentId !== pass.assignmentId) return closedRoundPass(pr, report, filed, session)
    if (report.kind === "nothing") {
      try { await io.reviewer.resetTo(fixer.checkout, pr.gh.headRef, pr.gh.head) }
      catch (error) { return { kind: "failed", session, stamp: pr.gh.head, why: `The station could not put the clone back at ${short(pr.gh.head)} after the second pass filed nothing: ${messageOf(error)}` } }
      if (preparedPushes.has(n)) await changePrepared((prepared) => { prepared.delete(n) })
      await changeSecondPasses(n, null)
      await io.fileReport(fixer, { kind: "nothing", reason: report.reason, assignmentId: held.assignmentId, phase: "continuation" })
      return { kind: "handled", session, stamp: pr.gh.head, by: "second-pass" }
    }
    const replies = repliesAs(report.replies.map((reply) => ({ ...reply, commit: report.head })), { isFixer: true, isCommitsOnly: false, me: io.settings.me })
    await changePrepared((prepared) => { prepared.set(n, { held: pass.head, local: report.head, sessionId: fixer.id, replies, owed: null }) })
    const leaseHold = pr.heldElsewhere === null ? null : `the station did not push it: ${isLeasedHere.says!(pr)}`
    if (!report.land || pr.gh.isAdr || leaseHold !== null) {
      await io.fileReport(fixer, { kind: "ready", head: report.head, summary: report.summary, why: leaseHold ?? report.why, heldFor: report.heldFor, assignmentId: held.assignmentId, phase: "continuation" })
      await changeSecondPasses(n, null)
      return { kind: "handled", session, stamp: pr.gh.head, by: "second-pass" }
    }
    const owed: OwedPush = { lane: "second-pass", why: report.why, summary: report.summary, assignmentId: held.assignmentId }
    const pushing = await pushedFromClone(pr, owed)
    if (pushing.kind === "pushed") return { kind: "handled", session, stamp: pr.gh.head, by: "second-pass" }
    const isStale = pushing.kind === "unprepared" || await hasHeadMoved(n, pr.gh.head)
    if (pushing.kind === "failed" && !isStale) {
      await owePush(n, owed, pushing.why)
      await quietly(io.workers.send(filed.session, `Your second pass is accepted: ${short(report.head)} is the commit, and the station will push it itself once git lets it (${pushing.why}). Nothing more is owed from you.`, ["brief"], `second-pass-accepted-${filed.session.id}-${report.head}`))
      return { kind: "handled", session, stamp: pr.gh.head, by: "second-pass" }
    }
    await changeSecondPasses(n, { ...pass, head: pr.gh.head })
    if (isStale) await quietly(io.workers.send(filed.session, staleWords(pr, pushing.why), ["brief"], `second-pass-stale-${filed.session.id}-${pr.gh.head}`))
    else await quietly(io.workers.send(filed.session, refusedWords(pr, pushing.why), ["brief"], `second-pass-refused-${filed.session.id}-${report.head}`))
    const now = io.now()
    return { kind: "started", session: { ...filed.session, running: true, reported: false, startedAt: now, lastActiveAt: now }, stamp: pr.gh.head, relayed: null }
  }

  const flaggedIfMoved = async (pr: PullRequest, report: Report, filed: Filed<LaneName>, settled: Outcome, io: Io): Promise<Outcome> => {
    const briefedAt = pr.memory.lastAssignments[filed.session.id]?.head
    if (report.kind !== "nothing" || filed.lane !== "fix" || settled.kind !== "handled" || briefedAt === undefined || briefedAt === pr.gh.head) return settled
    const flag = `The fix round reported nothing but moved the head from ${short(briefedAt)} to ${short(pr.gh.head)}.`
    await quietly(io.workers.send(filed.session, `${flag} A round with nothing to fix must leave the head alone: no rebase, squash, amend or push, even when the branch is behind ${pr.gh.baseRef}. Say what moved it and whether it should stand.`, ["brief"], `moved-${filed.session.id}-${pr.gh.head}`))
    return { ...settled, flag }
  }

  const identityOf = (report: Report) => ({ ...(report.assignmentId === undefined ? {} : { assignmentId: report.assignmentId }), ...(report.phase === undefined ? {} : { phase: report.phase }) })
  const guidedHandoff = (report: Report, label: string): Report => {
    const tried = `the person's pick “${label}”, carried out on a cheaper model`
    if (report.kind === "question") return { kind: "escalate", tried, why: `it asked: ${report.question}`, ...identityOf(report) }
    if (report.kind === "failed") return { kind: "escalate", tried, why: `it failed: ${report.reason}`, ...identityOf(report) }
    return report
  }
  const settleGuided = async (pr: PullRequest, report: Report, filed: Filed<LaneName> & { execution: Execution }, io: Io): Promise<Outcome> => {
    const guiding = guidedRuns.get(pr.gh.number)
    if (guiding === undefined || filed.lane !== "fix" || guiding.cheapId !== filed.session.id) return settleFiled(pr, report, filed, io)
    await changeGuided((runs) => { runs.delete(pr.gh.number) })
    return settleFiled(pr, guidedHandoff(report, guiding.label), { ...filed, session: { ...guiding.fixer, running: false } }, io)
  }

  const settleFailedReview = async (pr: PullRequest, report: Report, filed: Filed<LaneName> & { execution: Execution }, io: Io): Promise<Outcome> => {
    if (report.kind !== "failed" || filed.lane !== "review" || filed.execution.kind !== "assignment") return settleGuided(pr, report, filed, io)
    const waitsOn: WaitsOn = { kind: "decision-saved", sessionId: filed.session.id, since: io.now(), failed: `review failed: ${report.reason}` }
    await quietly(wallToLead(stuckPr(pr), filed.lane, waitingWordOf(waitsOn), report.reason, filed.execution.assignment.id, io))
    return { kind: "parked", session: { ...filed.session, running: false }, stamp: pr.gh.head, assignmentId: filed.execution.assignment.id, waitsOn, reason: report.reason }
  }

  const settleChecked = async (pr: PullRequest, report: Report, filed: Filed<LaneName> & { execution: Execution }, io: Io): Promise<Outcome> => {
    if (report.kind !== "failed" || filed.execution.kind !== "assignment" || !(await io.metCheckerOutage(filed.session).catch(() => false))) return settleFailedReview(pr, report, filed, io)
    if (guidedRuns.get(pr.gh.number)?.cheapId === filed.session.id) await changeGuided((runs) => { runs.delete(pr.gh.number) })
    const at = io.now() + CHECKER_WALL_MS
    const waitsOn: WaitsOn = { kind: "checker-back", at }
    await quietly(wallToLead(stuckPr(pr), filed.lane, waitingWordOf(waitsOn), report.reason, filed.execution.assignment.id, io))
    return { kind: "parked", session: { ...filed.session, running: false }, stamp: pr.gh.head, assignmentId: filed.execution.assignment.id, waitsOn, reason: report.reason }
  }

  const merges = mergeWatch()
  const watch = tickWatch("the pull requests tick", { now: () => outer.now(), pause: (ms, signal) => outer.pause(ms, signal), warn: (line) => outer.warn(line), githubLine: (since) => outer.githubLine(since) })
  const openNumbers = (): number[] => core.read().subjects.filter((pr) => !pr.gh.isMerged).map((pr) => pr.gh.number)
  const core = makeLaneStore<GitHubFacts, PullRequest, Review, LaneName, SwitchName, number, Report, LaneWorld, HeldFor>({
    io: stamped,
    source,
    lanes: [...side.lanes],
    switches: SWITCHES,
    state: STATE,
    ledger: { station: side.name, subjectOf: (pr) => ({ id: `#${pr.gh.number}`, url: pr.gh.url, title: pr.gh.title }), records: (landing) => landing.land || landing.why !== SECOND_PASS_WHY },
    accounting: {
      kind: "obligations",
      assignment: (pr, laneName, ledger) => {
        const lane = side.lanes.find((entry) => entry.name === laneName)
        if (lane === undefined) throw new Error(`Unknown PR lane: ${laneName}`)
        return assignmentOf(pr, laneName, outer.settings.me, ledger, lane.rules)
      },
      reportIdentity: reportIdentityOf,
      outcome: (pr, outcome, assignment) => {
        if (outcome.kind === "question") {
          const binding = Object.values(pr.memory.bindings).find((entry) => entry?.assignmentId === assignment.id)
          if (binding !== undefined && (binding.phase === "ready" || binding.phase === "drafted")) return { kind: "retain", phase: binding.phase }
        }
        if (outcome.kind === "handled") {
          if (outcome.stamp === "") return { kind: "none" }
          if (isApproval(outcome.by, outcome)) return { kind: "complete", scope: SELF_REVIEW_APPROVED }
          if (outcome.by === "fix" && outcome.landing?.land === false) return { kind: "retain", phase: "ready" }
          return { kind: "complete", scope: outcome.stamp }
        }
        if (outcome.kind === "drafted") return { kind: "retain", phase: "drafted" }
        if (outcome.kind === "acted" || outcome.kind === "retired") return { kind: "complete", scope: assignment.scope }
        return { kind: "retain", phase: "running" }
      },
    },
    reminder: (pr) => reminderOf(pr, outer.station),
    settle: async (pr, report, filed, io) => {
      const round = fixRoundAt(fixRounds.get(pr.gh.number), pr, report, filed.lane, filed.execution.kind === "assignment" ? filed.execution.assignment.id : `${filed.session.id}-${filed.session.startedAt}`)
      const settled = await settleChecked(pr, report, filed, io)
      if (round === null) fixRounds.delete(pr.gh.number)
      else fixRounds.set(pr.gh.number, round)
      return settled
    },
    verify: (pr, uncertain, _io, neverRan) => verifyUncertain(pr, uncertain, neverRan),
    settleCall: settleTargetOf(side.name),
    onStuck: stuckToLead({ name: side.title, verb: "posted", place: "GitHub" }, stuckPr),
    onGiveUp: async (pr, lane, outcome, io) => {
      const category = outcome.kind === "failed" ? outcome.error?.category : undefined
      if (category === "budget" || category === "authentication") {
        wallUntil = io.now() + PROVIDER_WALL_MS
        for (const subject of core.read().subjects) core.amend(subject.gh.number, (current) => ({ ...current, providerWallUntil: wallUntil }))
      }
      const failure = pr.memory.failures[lane]
      if (lane === "review" && category !== "station" && failure !== undefined && !pr.gh.isMerged && isClaimedByUs(pr, io.settings.me)) await quietly(io.github.comment(pr.gh.number, giveUpComment(pr, failure)))
      if (isRunLane(lane) && failure !== undefined) await quietly(runComments.finish(pr.gh.number, lane, { kind: "stopped", why: `it failed ${failure.count} ${failure.count === 1 ? "time" : "times"} at this head, last: ${failure.why}` }))
    },
    conditions: {
      isMet: async (waitsOn) => {
        if (waitsOn.kind === "pr-merged") return merges.hasLeft(openNumbers(), waitsOn.pr)
        if (waitsOn.kind === "checker-back") return outer.now() >= waitsOn.at || (await outer.isCheckerAnswering().catch(() => false))
        if (waitsOn.kind === "decision-saved") return outer.hasSavedDecisionSince(waitsOn.sessionId, waitsOn.since).catch(() => false)
        return outer.isLeaseReady(waitsOn.requestId)
      },
    },
    handoff: wokenOnItsSide,
    keepsConversations: true,
    watch,
    afterSettle: async (n, lane, outcome) => {
      if (lane === "self-review" && outcome.kind === "handled" && isHeldReady(outcome.flag)) heldReady.set(n, outcome.stamp)
      if (lane === "fix" || lane === "second-pass") await tellFixCaller(n, outcome)
      if (lane === "fix" && outcome.kind === "handled" && outcome.acted === true && outcome.session !== null) await finishedFixer(n, outcome.session)
      const pushWord = pushWordOf(outcome)
      if (lane === "fix" && pushWord !== null) {
        const current = core.memoryOf(n)
        const heldBinding = current.heldBindings.fix
        const binding = current.bindings.fix
        const activeHold = heldBinding !== undefined && core.read().engine.assignments.some((entry) => entry.id === heldBinding.assignmentId && entry.status !== "abandoned")
        await core.update(n, (memory) => {
          const held = memory.landing
          if (held?.by !== "fix" || held.land) return memory
          if (!activeHold) return { ...memory, landing: null }
          if (binding !== undefined && heldBinding.assignmentId !== binding.assignmentId) return memory
          return { ...memory, landing: { ...held, why: pushWord } }
        })
      }
      if (lane === "fix" && outcome.kind === "handled" && outcome.acted === true && (core.subjectOf(n)?.gh.promoteFrom != null || rebasedOff.get(n) === outcome.stamp)) {
        rebasedOff.delete(n)
        await undraftRebased(n, outcome.stamp)
      }
      if (isApproval(lane, outcome)) await tellAuthorOfApproval(n)
    },
    pace: reader.pace,
  }, { ...laneInitial, ...(prs === undefined ? {} : { subjects: prs }) })
  const io = core.io
  const quickened = (): void => reader.quicken()
  const undraftRebased = async (n: number, head: Head): Promise<void> => {
    try {
      const before = await io.github.head(n)
      if (before.head !== head || before.baseRef !== "main") throw new Error("GitHub no longer shows the pushed head on main")
      let undraftError: unknown = null
      if (before.isDraft) {
        if (io.github.setDraft === undefined) throw new Error("Changing draft status is unavailable")
        try { await io.github.setDraft(n, false) }
        catch (error) { undraftError = error }
      }
      let after: Awaited<ReturnType<typeof io.github.head>>
      try { after = await io.github.head(n) }
      catch (error) {
        if (before.isDraft) {
          try { await io.github.setDraft!(n, true) }
          catch (restore) { throw new AggregateError([error, restore], "Could not verify or restore the draft after marking it ready.") }
        }
        throw error
      }
      if (after.head !== head || after.baseRef !== "main" || after.isDraft) {
        if (before.isDraft && !after.isDraft) await io.github.setDraft!(n, true)
        if (undraftError !== null && after.head === head && after.baseRef === "main" && after.isDraft) throw undraftError
        throw new Error("GitHub changed the head, base or draft status while marking it ready")
      }
      core.amend(n, (item) => ({ ...item, gh: { ...item.gh, isDraft: false, promoteFrom: null, promoteOccurrence: null } }))
      quickened()
    } catch (error) {
      await core.write(n, { ...core.memoryOf(n), actionError: `The rebase was pushed, but #${n} was not marked ready: ${error instanceof Error ? error.message : String(error)}. Check the branch before marking it ready.` })
      quickened()
    }
  }

  const openPrs = () => core.read().subjects.filter((pr) => !pr.gh.isMerged)

  const read = (): StoreState => {
    const state = core.read()
    return { ...state, prs: state.subjects, budget }
  }
  const rows = (): Row[] => {
    const { switches } = core.read()
    const now = io.now()
    const seen = openPrs().map((pr) => rowOf(pr, io.settings.me, switches, now, core.read().engine, filing, departures.get(pr.gh.number) ?? null))
    return core.isSeeded() ? seen.map((row) => ({ ...row, press: null, canSendToWorkers: false })) : seen
  }
  const projectsOf = (rows: readonly Row[]): Project[] => projectsNamed(filing.index.projects, rows)
  const replyTextOf = (request: Extract<RevisionRequest, { state: "answered" }>): string => request.answer.reply === "" ? "It finished its turn without a word." : request.answer.reply
  const isOpenAt = (memory: Memory, head: Head) => memory.kept !== null && !memory.kept.land && memory.kept.head === head && memory.kept.workerReply === undefined
  const settleRevisions = async (): Promise<void> => {
    const standing = await outer.revisions.standing()
    const stranded = standing.filter((request) => request.state === "pending" && request.revision.movingSession !== null && departures.get(request.revision.pr)?.sessionId !== request.revision.movingSession)
    for (const request of stranded) await outer.revisions.unmoved(request.id)
    const finished = standing.filter((request) => request.state !== "pending")
    for (const request of finished) {
      const { revision } = request
      try {
        const isOpen = isOpenAt(core.memoryOf(revision.pr), revision.head)
        if (isOpen && request.state === "refused") await core.fail(revision.pr, "revise", `Workers could not take the self-review's findings: ${request.refusal} Work #${revision.pr} yourself or start a Worker on it; a new head gets a fresh self-review.`)
        if (isOpen && request.state === "answered") {
          await core.update(revision.pr, (memory) => ({ ...memory, kept: { ...memory.kept!, workerReply: { id: request.id, text: replyTextOf(request) } } }))
          await core.clear(revision.pr, "revise")
        }
        await outer.revisions.forget(request.id)
      }
      catch (error) { await core.fail(revision.pr, "revise", `Could not settle the Workers' answer on #${revision.pr}'s findings: ${messageOf(error)}`) }
    }
    const withReviseTrouble = openPrs().filter((pr) => troubleOf(pr.memory, "station", "revise") !== undefined)
    for (const pr of withReviseTrouble.filter((each) => !isOpenAt(each.memory, each.gh.head))) await core.clear(pr.gh.number, "revise")
  }
  const readyAnswered = async (): Promise<void> => {
    for (const pr of openPrs().filter((each) => openSelfReviewOf(each)?.workerReply !== undefined)) {
      await core.step(pr.gh.number, "self-review", async () => {
        const answered = openSelfReviewOf(pr)!
        const refused = await readied(pr, io, { kind: "answer" }, { session: null, reason: `the Worker answered the self-review's findings at ${answered.head.slice(0, 7)}` })
        await core.update(pr.gh.number, (memory) => ({ ...memory, kept: refused instanceof ReadyHeld ? memory.kept : null, actionError: refused?.message ?? memory.actionError }))
        quickened()
      }, "clears")
    }
  }
  const readyHeld = async (): Promise<void> => {
    for (const [n, head] of [...heldReady]) {
      const pr = core.subjectOf(n)
      if (pr === undefined || !pr.gh.isDraft || !hasLandedAt(pr.memory, head, "self-review")) { heldReady.delete(n); continue }
      if (pr.gh.head !== head) continue
      const refused = await readied(pr, io, { kind: "approval", head }, { session: null, reason: `its self-review approved ${head.slice(0, 7)} and what held it cleared` })
      await core.update(n, (memory) => ({ ...memory, actionError: refused?.message ?? null }))
      if (refused instanceof ReadyHeld) continue
      heldReady.delete(n)
      quickened()
    }
  }
  const readyRebasedOff = async (): Promise<void> => {
    for (const [n, head] of [...rebasedOff]) {
      const pr = core.subjectOf(n)
      if (pr === undefined || pr.gh.head !== head || pr.gh.promoteFrom !== null) { rebasedOff.delete(n); continue }
      if (core.memoryOf(n).failures.fix?.at === head) await core.update(n, (memory) => givenUpAt(memory, head))
      if (pr.gates.length > 0) continue
      rebasedOff.delete(n)
      if (pr.gh.isDraft && !pr.gh.isAdr) await undraftRebased(n, head)
    }
  }
  const finishedFixer = async (n: number, session: Session) => {
    finishedFixers.set(session.id, { n, session })
    const lease = leaseOf(await io.leases.book(), n)
    if (lease?.holder?.kind === "session" && lease.holder.id === session.id) {
      try { await leases.release(n, session.id, false) }
      catch (error) { await core.write(n, { ...core.memoryOf(n), actionError: `Could not hand #${n}'s lease back from its finished fixer: ${messageOf(error)}.` }) }
    }
  }
  const listedOf = (roster: readonly Session[]): Session[] => roster.filter((session) => session.offBoard !== true)
  const retireFinishedFixers = async () => {
    if (finishedFixers.size === 0) return
    const live = listedOf(await io.roster())
    let attempts = 0
    let isDaemonSlow = false
    for (const [id, { n, session }] of finishedFixers) {
      const memory = core.memoryOf(n)
      if (memory.sessions.fix?.id !== id || memory.question !== null || memory.bindings.fix?.phase === "running") { finishedFixers.delete(id); continue }
      const standing = live.find((entry) => entry.id === id)
      if (standing === undefined) { finishedFixers.delete(id); continue }
      if (standing.running || isDaemonSlow || attempts === RETIRES_PER_PASS) continue
      attempts += 1
      try {
        const archived = await watch.attempt(`archiving #${n}'s finished fixer ${id}`, () => io.workers.retire(session))
        if (archived.kind === "done") finishedFixers.delete(id)
        else isDaemonSlow = true
      }
      catch (error) { io.warn(`could not archive #${n}'s finished fixer ${id}; the next pass tries again: ${messageOf(error)}`) }
    }
  }
  const settleQuietFixers = async () => {
    const now = io.now()
    for (const pr of openPrs()) {
      const memory = core.memoryOf(pr.gh.number)
      const binding = memory.bindings.fix
      const session = memory.sessions.fix
      if (binding?.phase !== "running" || session === undefined || session.id !== binding.sessionId) continue
      if (session.running || session.reported === true || memory.question !== null || memory.parked?.lane === "fix" || now - session.lastActiveAt < QUIET_FIXER_MS) continue
      const briefed = memory.lastAssignments[session.id]?.head ?? session.briefedAt ?? pr.gh.head
      const headAt = (pr.readAt ?? now) - pr.gh.headAgeMs
      const hasPushed = pr.gh.head !== briefed && headAt >= session.startedAt
      const key = `${session.id}:${binding.assignmentId}:${hasPushed ? pr.gh.head : "quiet"}`
      if (quietFiled.has(key)) continue
      quietFiled.add(key)
      const worker = sessionNames.get(session.id) ?? session.id
      const report: Report = hasPushed
        ? { kind: "pushed", head: pr.gh.head, summary: QUIET_PUSH_WHY, why: QUIET_PUSH_WHY, assignmentId: binding.assignmentId }
        : { kind: "question", question: quietQuestionOf(worker, pr.gh.number, pr.gh.head), options: [FRESH_FIXER_OPTION], prepared: { kind: "nothing" }, assignmentId: binding.assignmentId }
      await io.fileReport(session, report)
    }
  }
  const tick = () => watch.watched(async () => {
    const { phase } = watch
    await phase("hearing a wanted read", reader.onTick)
    await phase("flushing run comments", () => runComments.flush())
    await phase("reconciling self-reviews", reconcileSelfReviews)
    await phase("crediting pushes the station made", creditStationPushes)
    await phase("pushing what the station owes", pushOwed)
    const [published, sessions] = await phase("reading Backlog and sessions", () => Promise.all([io.backlog(), io.sessions.list()]))
    sessionNames = new Map(sessions.map((session) => [session.id, session.displayName]))
    filing = { index: projectIndexOf(published), builtTicketOf: builtTicketsOf(published, io.settings.workspaceRepo), filedAsOf: filedAsOfTickets(published), refs: new Map(sessions.map((session) => [session.id, session.refs ?? []])) }
    await phase("stamping sessions", () => io.sessions.stamp(sessions, filing.index, (session) => laneTicketOf(session.id)))
    await phase("settling departures", settleDepartures)
    await phase("settling handbacks", settleHandbacks)
    await phase("settling revisions", settleRevisions)
    await phase("readying answered PRs", readyAnswered)
    await phase("readying held PRs", readyHeld)
    await phase("syncing filings", syncFilings)
    refreshBotRounds()
    await phase("latching paused fixers", latchBotRounds)
    await phase("telling the lead of paused fixers", tellLeadOfPausedFixers)
    await phase("letting go of restored workers", letGoRestored)
    await phase("handing back settled work", handBackSettled)
    await phase("handing off handed work", handOffHanded)
    freshRead = null
    try { await core.tick() }
    catch (error) { if (!(error instanceof SourceMovedOn)) throw error }
    await phase("readying rebased PRs", readyRebasedOff)
    await phase("retiring finished fixers", retireFinishedFixers)
    await phase("settling quiet fixers", settleQuietFixers)
  })
  const explain = (n: number) => {
    const pr = core.subjectOf(n)
    if (pr === undefined) throw new Error(core.read().factsReadAt === 0 ? `#${n} has not been read from GitHub since the station started.` : `#${n} is no longer on the board.`)
    const state = core.read()
    return { ...explainPr(pr, io.settings.me, state.engine, ALL_LANES, state.switches), row: explainRow(pr, io.settings.me, state.switches, state.engine, io.now()) }
  }
  const subjectOfSession = (sessionId: string): { pr: number; lane: LaneName } | null => {
    const owner = core.sessionOwnerOf(sessionId)
    return owner === null ? null : { pr: owner.key, lane: owner.lane }
  }
  /** A review or fix worker's word on where its run stands, kept in the PR's progress comment. */
  const progress = async (sessionId: string, input: ProgressInput): Promise<{ accepted: true; pr: number } | { accepted: false; why: string }> => {
    const subject = subjectOfSession(sessionId)
    if (subject === null) throw new ProgressRefused(`Session ${sessionId} holds no review or fix on a pull request, so it has no progress to report.`)
    if (subject.pr !== input.pr) throw new ProgressRefused(`This session works on #${subject.pr}, not #${input.pr}.`)
    if (subject.lane === "self-review") return { accepted: false, why: "a self-review keeps no comment" }
    const pr = core.subjectOf(subject.pr)
    if (!isRunLane(subject.lane) || pr === undefined) throw new ProgressRefused(`Only a review or fix reports progress; this session's ${subject.lane} work on #${subject.pr} keeps no progress comment.`)
    await runComments.report(pr.gh, subject.lane, callOf(input))
    return { accepted: true, pr: subject.pr }
  }
  const laneTicketOf = (sessionId: string): TicketKey | null => {
    const owner = core.sessionOwnerOf(sessionId)
    const pr = owner === null ? undefined : core.subjectOf(owner.key)
    return pr === undefined ? null : prWornTicketOf(filing, pr.gh)
  }
  const reportAdmission = (sessionId: string, report: Report) => {
    const owner = core.reportOfSession(sessionId, report)
    if (owner.kind === "unknown") return { kind: "unknown" as const }
    if (owner.kind === "held") return { kind: "held" as const }
    const pr = core.subjectOf(owner.key)
    if (pr === undefined) return { kind: "held" as const }
    const refusal = reportRefusalOf(pr, owner.lane, report)
    if (refusal !== null) return { kind: "refused" as const, why: refusal }
    if (owner.admission.kind === "accepted" && report.phase === "continuation" && repeatsHeld(pr, owner.lane, report)) return { kind: "duplicate" as const }
    return owner.admission
  }

  const lastAssignmentOf = (sessionId: string): { pr: number; lane: LaneName; assignmentId: string; head: Head } | null => {
    const last = core.lastAssignmentOf(sessionId)
    return last === null ? null : { pr: last.key, lane: last.lane, assignmentId: last.assignmentId, head: last.head }
  }
  const currentRoundFor = (sessionId: string, report: Report): { pr: number; session: Session; assignmentId: string; head: Head } | null => {
    const last = lastAssignmentOf(sessionId)
    if (last === null || last.lane !== "self-review" || report.kind !== "reviewed") return null
    const pr = core.subjectOf(last.pr)
    const binding = core.memoryOf(last.pr).bindings["self-review"]
    const session = core.memoryOf(last.pr).sessions["self-review"]
    if (pr === undefined || pr.gh.isMerged || pr.gh.head !== report.head || binding === undefined || session?.id !== binding.sessionId || binding.sessionId === sessionId || binding.assignmentId === last.assignmentId) return null
    if (reportAdmission(binding.sessionId, { ...report, assignmentId: binding.assignmentId }).kind !== "accepted") return null
    return { pr: last.pr, session, assignmentId: binding.assignmentId, head: pr.gh.head }
  }
  const retireRound = (session: Session): Promise<void> => io.workers.retire(session)
  const lateWhyOf = (report: Report): string => {
    if (report.kind === "reviewed") return report.why
    if (report.kind === "nothing" || report.kind === "failed") return report.reason
    return ""
  }
  const recordLate = async (sessionId: string, report: Report): Promise<{ pr: number; isMerged: boolean } | null> => {
    const last = lastAssignmentOf(sessionId)
    if (last === null || (report.kind !== "reviewed" && report.kind !== "nothing" && report.kind !== "failed")) return null
    const pr = core.subjectOf(last.pr)
    const subject = pr === undefined ? { id: `#${last.pr}`, url: NO_URL, title: "" } : { id: `#${last.pr}`, url: pr.gh.url, title: pr.gh.title }
    await io.ledger.append({ at: io.now(), station: side.name, lane: last.lane, subject, stamp: report.kind === "reviewed" ? report.head : last.head, land: false, why: lateWhyOf(report), session: sessionId })
    return { pr: last.pr, isMerged: pr === undefined || pr.gh.isMerged }
  }

  const sendsTo = async (session: Session | undefined, words: string): Promise<boolean> => {
    if (session === undefined) return false
    try {
      await io.workers.send(session, words, ["review"], `review-${session.id}-${session.startedAt}`)
      return true
    } catch {
      return false
    }
  }

  const tellAuthorOfApproval = async (n: number): Promise<void> => {
    const pr = core.subjectOf(n)
    const memory = core.memoryOf(n)
    if (pr === undefined || memory.kept === null || isSecondPassOwed(pr)) return
    await sendsTo(memory.sessions.fix, reviewForAuthor(pr, memory.kept))
  }

  const approveAdrPush = async (pr: PullRequest, via: PushApproval["via"], heldHead: string, sessionId: string, assignmentId: string | null): Promise<void> => {
    const n = pr.gh.number
    const current = await io.github.head(n)
    if (current.head !== heldHead || current.baseRef !== pr.gh.baseRef)
      throw new Error(`PR #${n} moved since the ADR fix was held. Refresh and inspect it before approving Push.`)
    await changeApproval((approvals) => { approvals.set(n, { via, heldHead, baseRef: pr.gh.baseRef, sessionId, assignmentId }) })
  }

  type Pushing = { kind: "pushed" } | { kind: "unprepared" | "refused" | "failed"; why: string }
  const pushedFromClone = async (pr: PullRequest, owed: OwedPush): Promise<Pushing> => {
    const n = pr.gh.number
    const prepared = preparedPushes.get(n)
    const session = pr.memory.sessions.fix
    if (prepared === undefined || session === undefined || prepared.sessionId !== session.id || prepared.held !== pr.gh.head) return { kind: "unprepared", why: "no commit is prepared at this head" }
    const onto = await io.git.pushPrepared({ checkout: session.checkout, local: prepared.local, branch: pr.gh.headRef, remoteHead: pr.gh.head, rebases: isRebaseRound(pr), baseHead: pr.gh.baseHead }).then(
      (onto) => onto,
      (error: unknown) => ({ kind: error instanceof PushFailed ? "failed" as const : "refused" as const, why: messageOf(error) }),
    )
    if (typeof onto !== "string") return onto
    const said = (words: string) => onto === "base" ? [words, `pushed as a rebase onto ${pr.gh.baseRef} @ ${short(pr.gh.baseHead)}`].filter((part) => part !== "").join("; ") : words
    await io.fileReport(session, { kind: "pushed", head: prepared.local, summary: said(owed.summary), why: said(owed.why), ...(owed.assignmentId === null ? {} : { assignmentId: owed.assignmentId }) })
    await changePrepared((next) => { next.delete(n) })
    if (prepared.replies.length > 0) {
      try { await io.github.reply(n, prepared.replies) }
      catch (error) { await core.write(n, { ...core.memoryOf(n), actionError: `Pushed, but the thread replies could not be posted: ${messageOf(error)}.` }) }
    }
    return { kind: "pushed" }
  }
  const owePush = async (n: number, owed: OwedPush, why: string): Promise<void> => {
    await changePrepared((next) => {
      const prepared = next.get(n)
      if (prepared !== undefined) next.set(n, { ...prepared, owed })
    })
    await core.strain(n, owed.lane, `The station's own push failed, so it retries it: ${why}`)
  }
  const pushedByStation = async (pr: PullRequest, instead: string, assignmentId: string | null): Promise<boolean> => {
    const owed: OwedPush = { lane: "fix", why: "pushed on Brian's Push", summary: "", assignmentId }
    const pushing = await pushedFromClone(pr, owed)
    if (pushing.kind === "pushed") return true
    if (pushing.kind === "failed") {
      await owePush(pr.gh.number, owed, pushing.why)
      return true
    }
    if (pushing.kind === "refused") await core.write(pr.gh.number, { ...core.memoryOf(pr.gh.number), actionError: `Tend could not push the prepared commit itself (${pushing.why}), so ${instead}.` })
    return false
  }
  const owedPushOf = (pr: PullRequest): OwedPush | null => {
    const prepared = preparedPushes.get(pr.gh.number)
    return prepared === undefined || prepared.held !== pr.gh.head ? null : prepared.owed
  }
  const retryOwedPush = (pr: PullRequest, owed: OwedPush): Promise<void> => core.step(pr.gh.number, owed.lane, async () => {
    const n = pr.gh.number
    const pushing = await pushedFromClone(pr, owed)
    if (pushing.kind === "pushed") return
    if (pushing.kind === "failed") throw new Error(`The station's own push failed, so it retries it: ${pushing.why}`)
    await changePrepared((next) => {
      const prepared = next.get(n)
      if (prepared !== undefined) next.set(n, { ...prepared, owed: null })
    })
    const pass = secondPasses.get(n)
    if (owed.lane === "second-pass" && pass !== undefined) {
      await changeSecondPasses(n, { ...pass, head: pr.gh.head, at: io.now() })
      await core.actions.press(n, "second-pass", { by: "station", text: staleWords(pr, pushing.why) })
      return
    }
    await core.write(n, { ...core.memoryOf(n), actionError: `Tend could not push the held fix: ${pushing.why}. Press Fix to work it again.` })
  }, "clears")
  const pushOwed = async (): Promise<void> => {
    for (const [n, prepared] of [...preparedPushes]) {
      const pr = core.subjectOf(n)
      if (prepared.owed !== null && pr !== undefined) await retryOwedPush(pr, prepared.owed)
    }
  }

  const post = async (n: number) => {
    const pr = core.subjectOf(n)
    const draft = core.memoryOf(n).draft
    if (pr === undefined || draft === null) throw new Error(`#${n} has no draft to post`)
    const route = routeOf(pr, io.settings.me)
    if (!route.isPublic) throw new Error(`#${n}'s review is a self-review; it stays inside Tend and is never posted`)
    if (draft.head !== pr.gh.head) {
      const atNewHead = standingOf(pr, route.lane, io.settings.me, core.read().engine, [])
      if (atNewHead.outstanding.length === 0 && atNewHead.assigned.length > 0 && core.memoryOf(n).reserved[route.lane] === undefined) throw new Error(`#${n} moved to ${short(pr.gh.head)} and its reviewer is already reviewing it there; the draft at ${short(draft.head)} is not posted.`)
      try { await core.perform(n, route.lane, (subject, io, handoff, execution) => startReviewer(route, subject, io, route.brief(subject, io.settings), handoff, execution)) }
      catch (error) {
        if (!(error instanceof NotOwed)) throw error
        const reason = [atNewHead.suspended?.reason ?? null, atNewHead.assigned.length > 0 ? "its reviewer already holds that work" : null, atNewHead.satisfied.length > 0 ? "it was already reviewed at that head" : null].find((word) => word !== null) ?? "nothing asks for a review at that head"
        throw new Error(`#${n} moved to ${short(pr.gh.head)}; the draft at ${short(draft.head)} is out of date, and no review runs now: ${reason}.`)
      }
      await core.update(n, (memory) => presses.release(memory, route.lane, draft.head))
      return
    }
    const drafted = core.draftedOf(n, route.lane, policyRouteOf(n, route.lane))
    if (drafted.kind === "missing") throw new Error(`#${n}'s draft has no matching review assignment to post`)
    if (drafted.kind === "stale") throw new Error(`#${n}'s draft assignment is stale`)
    await core.effect(n, route.lane, postedReviewOf(pr, draft))
    quickened()
  }

  const postPrepared = async (pr: PullRequest, verdict: Verdict) => {
    const draft = core.memoryOf(pr.gh.number).draft
    const route = routeOf(pr, io.settings.me)
    if (draft === null || !route.isPublic || draft.head !== pr.gh.head) throw new Error(`#${pr.gh.number} has no prepared review at its head to post.`)
    await core.effect(pr.gh.number, route.lane, postedReviewOf(pr, { ...draft, verdict }))
    quickened()
  }

  const uncertainReview = (n: number) => {
    const claims = Object.entries(core.memoryOf(n).uncertainEffects).filter(([, effect]) => isUnresolvedEffect(effect))
    const only = claims.length === 1 ? claims[0]! : null
    return only !== null && only[1].lane === "review" && only[1].status === "uncertain" ? { key: only[0], claim: only[1] } : null
  }
  const verifiable = (n: number) => (core.isOccupied(n) ? null : uncertainReview(n))

  const verify = async (n: number, source: GitHubFacts): Promise<void> => {
    const pr = core.subjectOf(n)
    const found = verifiable(n)
    if (pr === undefined || found === null) return
    const { key, claim } = found
    const memory = core.memoryOf(n)
    if (claim.kind === "manual") {
      const draft = memory.draft
      const drafted = core.draftedOf(n, "review", policyRouteOf(n, "review"))
      if (draft === null || drafted.kind !== "drafted") throw new Error("the Post no longer matches its drafted execution.")
      if (drafted.assignment.id !== claim.assignmentId) throw new Error("the Post no longer matches its drafted assignment.")
      const effectId = manualEffectId(key)
      if (reviewOnGitHub(source, draft, effectId, io.settings.me)) await core.settle(n, "review", effectId, postedReviewOf(pr, draft), { kind: "verified", result: undefined })
      else await core.retract(n, "review", effectId)
      quickened()
      return
    }
    const session = memory.sessions.review
    const pending = session === undefined ? null : await io.reports.peek?.(session)
    if (session === undefined || pending?.id !== key || claim.sessionId !== session.id || claim.assignmentId === null || pending.report.kind !== "reviewed" || pending.report.assignmentId !== claim.assignmentId || reportRefusalOf(pr, "review", pending.report) !== null)
      throw new Error("the report does not match a public review assignment.")
    const assignment = core.read().engine.assignments.find((entry) => entry.id === claim.assignmentId)
    const admission = admitReport(memory, core.read().engine, "review", session, reportIdentityOf(pending.report), pr.gh.head)
    if (assignment?.route !== policyRouteOf(n, "review") || assignment.generation !== generationOf(core.read().engine, assignment.route) || (admission.kind !== "accepted" && admission.kind !== "duplicate"))
      throw new Error("the report no longer has a current review assignment.")
    if (pending.report.land) {
      const landed = reviewOnGitHub(source, withChecked(n, pending.report), reviewEffectOf(pending.report), io.settings.me)
      await core.reconcileReport(n, "review", key, landed ? { kind: "settled", outcome: postedReviewOutcomeOf(pending.report, session) } : { kind: "retry-if-uncertain" })
    } else {
      const earlier = memory.draft
      const since = earlier === null || earlier.head === pending.report.head ? null : earlier.head
      const body = heldComment(pending.report, io.settings.me, since)
      const noticed = source.authoredComments.some((comment) => comment.id !== "" && comment.body === body)
      await core.reconcileReport(n, "review", key, noticed ? { kind: "settled", outcome: draftedReviewOutcomeOf(pending.report, session) } : { kind: "retry-if-uncertain" })
    }
    quickened()
  }

  const verifyManual = async (n: number, id: string, lane: LaneName, neverRan: () => Promise<boolean>): Promise<Verified> => {
    if (handoffClaimsOf(core.memoryOf(n)).some((claim) => manualEffectKey(claim.effectId) === id)) return "unknown"
    if (await neverRan()) return "absent"
    throw new CannotRetry(`#${n}'s interrupted ${lane} write is not one Tend can check against GitHub. ${settleWordsOf(settleTargetOf(side.name), n, lane)}`)
  }
  const verifyReport = async (n: number, id: string, claim: Uncertain<LaneName>["effect"], neverRan: () => Promise<boolean>): Promise<Verified> => {
    const session = core.memoryOf(n).sessions[claim.lane]
    const pending = session === undefined || claim.kind !== "report" || session.id !== claim.sessionId ? null : await io.reports.peek?.(session)
    if (pending?.id === id || await neverRan()) return "absent"
    throw new CannotRetry(`#${n}'s interrupted ${claim.lane} report is no longer in its worker's mailbox, so Tend cannot tell whether it was settled. ${settleWordsOf(settleTargetOf(side.name), n, claim.lane)}`)
  }
  const verifyUncertain = async (pr: PullRequest, uncertain: Uncertain<LaneName>, neverRan: () => Promise<boolean>): Promise<Verified> => {
    const n = pr.gh.number
    if (uncertain.effect.lane !== "review") return uncertain.effect.kind === "manual" ? verifyManual(n, uncertain.id, uncertain.effect.lane, neverRan) : verifyReport(n, uncertain.id, uncertain.effect, neverRan)
    if (uncertainReview(n)?.key !== uncertain.id || core.restingUntil() !== null) return "unknown"
    freshRead ??= readAllPages()
    const facts = await freshRead.catch((error: unknown) => { if (error instanceof Resting) return null; throw new Error(`Tend could not read GitHub to check the interrupted post: ${messageOf(error)}`) })
    if (facts === null) return "unknown"
    const source = facts.find((entry) => entry.number === n)
    if (source === undefined) throw new Error(`#${n} is missing from the GitHub read, so its interrupted post waits.`)
    try { await verify(n, source) }
    catch (error) { throw new Error(`Tend could not check whether this post reached GitHub: ${messageOf(error)}`) }
    return "unknown"
  }

  const pressSecondPass = async (pr: PullRequest, said: ReturnType<typeof saidOf>) => {
    const pass = pr.secondPass
    if (pass !== null) await changeSecondPasses(pr.gh.number, { ...pass, at: io.now(), said: said ?? pass.said })
    return pressAnswer(pr.gh.number, core.actions.press(pr.gh.number, "second-pass", said))
  }
  const answered = (n: number) => core.write(n, { ...core.memoryOf(n), question: null })

  const OPTION_RUNS: Readonly<Record<OptionPress, (pr: PullRequest, option: QuestionOption, speaker: Speaker, authority: CallerKind, spoken: (label: string) => string) => Promise<void>>> = {
    push: async (pr, option, speaker, authority, spoken) => {
      if (authority !== "user") throw new Error("Only a person can approve pushing a held fix.")
      if (pr.gh.isAdr) {
        const session = pr.memory.sessions.fix
        if (session === undefined) throw new Error(`PR #${pr.gh.number} has no fixer to carry out your Push.`)
        await approveAdrPush(pr, "answer", pr.gh.head, session.id, pr.memory.bindings.fix?.assignmentId ?? null)
        return core.actions.answer(pr.gh.number, { ...speaker, text: spoken(option.label) })
      }
      if (await pushedByStation(pr, `your answer “${option.label}” went to the fixer`, pr.memory.bindings.fix?.assignmentId ?? null)) return answered(pr.gh.number)
      return core.actions.answer(pr.gh.number, { ...speaker, text: spoken(option.label) })
    },
    approve: async (pr) => { await postPrepared(pr, "APPROVE"); await answered(pr.gh.number) },
    "request-changes": async (pr) => { await postPrepared(pr, "REQUEST_CHANGES"); await answered(pr.gh.number) },
    "mark-ready": async (pr) => { await actions.setDraft(pr.gh.number, false); await answered(pr.gh.number) },
    "convert-to-draft": async (pr) => { await actions.setDraft(pr.gh.number, true); await answered(pr.gh.number) },
    guided: async (pr, option, _speaker, authority) => {
      if (authority !== "user") throw new Error("Only a person sends a pick to a cheaper model.")
      if (pr.gh.isAdr) throw new Error(`#${pr.gh.number} is an ADR: its fixer carries out your pick itself.`)
      const guided = io.settings.guided
      const fixer = pr.memory.sessions.fix
      const question = pr.memory.question
      if (guided === null) throw new Error("No guided model is set (`guidedModel` in the workflow settings), so a guided pick cannot run.")
      if (fixer === undefined || question === null || option.guidance === null) throw new Error(`#${pr.gh.number} has no fixer question with that guided pick.`)
      const launch = { model: guided.model, checkout: fixer.checkout, ...(guided.thinkingLevel === null ? {} : { thinkingLevel: guided.thinkingLevel }) }
      const { fix: _, ...others } = pr.memory.sessions
      const withoutFixer = { ...pr, memory: { ...pr.memory, sessions: others } }
      const binding = pr.memory.bindings.fix
      const assignment = binding === undefined ? undefined : core.read().engine.assignments.find((entry) => entry.id === binding.assignmentId && entry.status === "assigned")
      if (binding === undefined || assignment === undefined) throw new Error(`#${pr.gh.number}'s fixer has no current assignment to carry the guided pick.`)
      const outcome = await startWorker(withoutFixer, "fix", io, guidedBrief(pr, question.text, option, option.guidance), null, fresh(), { kind: "assignment", assignment }, launch)
      if (outcome.kind !== "started") throw new Error(`The cheaper session for #${pr.gh.number} did not start.`)
      await changeGuided((runs) => { runs.set(pr.gh.number, { fixer, cheapId: outcome.session.id, label: option.label }) })
      await core.update(pr.gh.number, (memory) => bindExecution({ ...remember(memory, outcome, "fix"), question: null }, "fix", assignment, outcome.session, binding.phase))
    },
  }

  /** A pick of one option. `speaker` is whose voice the label reaches the
   *  worker in, `authority` whose hand runs a press, and `spoken` refuses words
   *  the picker may not speak on this PR. */
  const choose = async (n: number, option: number, speaker: Speaker, authority: CallerKind, spoken: (label: string) => string) => {
    const pr = core.subjectOf(n)
    const picked = pr?.memory.question?.options[option]
    if (pr === undefined || picked === undefined) throw new Error(`#${n} has no open question with that choice: it was answered already.`)
    if (picked.press === FRESH_FIXER) {
      if (authority !== "user") throw new Error("Only a person starts a fresh fixer.")
      await freshFixer(pr)
      return
    }
    if (picked.press === null || !isOptionPress(picked.press)) return core.actions.answer(n, { ...speaker, text: spoken(picked.label) })
    return OPTION_RUNS[picked.press](pr, picked, speaker, authority, spoken)
  }

  type HandoffClaim = { effectId: string; intent: EffectIntent; handoff: HandoffPayload | null }
  const handoffClaimsOf = (memory: Memory): HandoffClaim[] =>
    Object.entries(memory.uncertainEffects).flatMap(([key, claim]) => {
      if (claim.kind !== "manual" || claim.lane !== "fix" || !isUnresolvedEffect(claim) || claim.intent === null || claim.intent.kind !== TO_WORKERS) return []
      return [{ effectId: manualEffectId(key), intent: claim.intent, handoff: decodeHandoff(claim.intent.payload) }]
    })

  const depart = async (n: number, fixer: Session): Promise<HandoffSent> => {
    await quietly(io.sessions.rename(fixer.id, shedCommitsOnly))
    const pr = core.subjectOf(n)
    if (pr === undefined) return io.toWorkers(fixer)
    const memory = core.memoryOf(n)
    if (memory.heldBindings.fix === undefined && memory.bindings.fix === undefined && memory.reserved.fix === undefined) {
      let sent: HandoffSent = "sent"
      try { sent = await io.toWorkers(fixer) }
      catch (error) { core.holdLanes(n); throw error }
      await core.write(n, moved(core.memoryOf(n)))
      return sent
    }
    let isSent = false
    const send = async (): Promise<HandoffSent> => { const verdict = await io.toWorkers(fixer); isSent = true; return verdict }
    try { return await core.effect(n, "fix", handoffEffect(handoffIntent(n, fixer, pr.gh.head), pr.gh.head, fixer.id, send)) }
    catch (error) {
      if (!isSent) {
        const claims = handoffClaimsOf(core.memoryOf(n))
        for (const claim of claims) await core.retract(n, "fix", claim.effectId)
        if (handoffClaimsOf(core.memoryOf(n)).length === 0) core.holdLanes(n)
      }
      throw error
    }
  }

  const closeHandoffs = async (live: readonly { id: string; running: boolean }[]) => {
    for (const [n, memory] of [...core.read().memories]) for (const claim of handoffClaimsOf(memory)) {
      if (claim.handoff === null) {
        await core.retract(n, "fix", claim.effectId)
        await core.write(n, { ...core.memoryOf(n), actionError: "A handoff to Workers could not be read, so it was dropped and the PR is free again." })
        continue
      }
      const fixer = memory.sessions.fix
      const here = fixer === undefined || fixer.id !== claim.handoff.session ? undefined : live.find((session) => session.id === fixer.id)
      if (here !== undefined) { await core.retract(n, "fix", claim.effectId); continue }
      try { await core.settle(n, "fix", claim.effectId, handoffEffect(claim.intent, claim.handoff.head, claim.handoff.session, async () => "sent" as const), { kind: "verified", result: "sent" as const }) }
      catch (error) {
        await core.retract(n, "fix", claim.effectId)
        await core.write(n, { ...core.memoryOf(n), actionError: `The handoff to Workers could not be settled: ${messageOf(error)}.` })
      }
    }
  }

  const markDeparted = (n: number) => changeDepartures((next) => {
    const record = next.get(n)
    if (record !== undefined && record.left !== true) next.set(n, { ...record, left: true })
  })

  const settleDepartures = async () => {
    try {
      const hasRead = core.read().subjects.length > 0
      const spent: number[] = []
      const waiting: { n: number; fixer: Session }[] = []
      for (const [n, departure] of departures) {
        const subject = core.subjectOf(n)
        const fixer = subject?.memory.sessions.fix
        if ((hasRead && subject === undefined) || subject?.gh.isMerged === true) spent.push(n)
        else if (fixer === undefined) { if (hasRead && departure.left !== true) spent.push(n) }
        else if (fixer.id !== departure.sessionId || departure.left === true) spent.push(n)
        else waiting.push({ n, fixer })
      }
      const claims = [...core.read().memories].flatMap(([n, memory]) => handoffClaimsOf(memory).map((claim) => ({ n, claim })))
      if (spent.length > 0) await changeDepartures((next) => { for (const n of spent) next.delete(n) })
      if (waiting.length === 0 && claims.length === 0) return
      const live = listedOf(await io.roster())
      await closeHandoffs(live)
      for (const { n, fixer } of waiting) {
        const standing = core.memoryOf(n).sessions.fix
        if (standing === undefined || standing.id !== fixer.id) { await markDeparted(n); continue }
        if (live.find((session) => session.id === fixer.id)?.running === true) continue
        try {
          const sent = await depart(n, fixer)
          if (sent === "gone") await changeDepartures((next) => next.delete(n))
          else await markDeparted(n)
        }
        catch (error) { await core.write(n, { ...core.memoryOf(n), actionError: `Could not send the fixer to Workers: ${messageOf(error)}.` }) }
      }
    }
    catch (error) { console.warn(`[prs] the handoff recovery did not run: ${messageOf(error)}`) }
  }

  const toWorkers = async (n: number, sender: Sender): Promise<{ pr: number; sessionId: string; status: "moved" | "after-its-turn" }> => {
    const pr = core.subjectOf(n)
    const fixer = pr?.memory.sessions.fix
    if (pr === undefined || fixer === undefined) throw new Error(`#${n} has no fixer to send to Workers.`)
    if (sender.kind === "fixer") {
      if (sender.sessionId !== fixer.id) throw new Error(`Only #${n}'s own fixer sends itself to Workers; a person sends it from the PR's desk.`)
      if (sender.reason.trim() === "") throw new Error("Say why you are going to Workers: `reason` is required.")
      if (pr.gh.isAdr) throw new Error(`#${n} is an ADR: its fix waits on a person's Push, so only a person sends its fixer to Workers.`)
    }
    if (!pr.gh.isDraft) {
      try { await actions.setDraft(n, true) }
      catch (error) { await core.write(n, { ...core.memoryOf(n), actionError: `Could not convert #${n} to draft: ${messageOf(error)}.` }) }
    }
    const reason = sender.reason === null || sender.reason.trim() === "" ? null : sender.reason.trim()
    try { await postOnce(n, noteMarker("to-workers", `${fixer.id}@${pr.gh.head}`), movedComment(`${fixer.id}@${pr.gh.head}`, reason)) }
    catch (error) { await core.write(n, { ...core.memoryOf(n), actionError: `Could not say on #${n} why it went to Workers: ${messageOf(error)}.` }) }
    const departure: Departure = { sessionId: fixer.id, by: sender.kind, reason }
    await changeDepartures((next) => { next.set(n, departure) })
    await changeSecondPasses(n, null)
    await changeHandoffs((next) => { next.delete(n) })
    if (!fixer.running) {
      try {
        const sent = await depart(n, fixer)
        if (sent === "gone") await changeDepartures((next) => next.delete(n))
        else await markDeparted(n)
      }
      catch (error) {
        await core.write(n, { ...core.memoryOf(n), actionError: `Could not send the fixer to Workers: ${messageOf(error)}.` })
        throw error
      }
      return { pr: n, sessionId: fixer.id, status: "moved" }
    }
    if (sender.kind === "person") await core.actions.stop(n)
    await core.write(n, leaving(core.memoryOf(n)))
    return { pr: n, sessionId: fixer.id, status: "after-its-turn" }
  }

  const ownOpen = (n: number, verb: string, notMine: string): PullRequest => {
    const pr = core.subjectOf(n)
    if (pr === undefined) throw new Error(`#${n} isn't an open PR this station tracks; it may be merged or closed.`)
    if (pr.gh.isMerged) throw new Error(`#${n} is already merged; there's nothing to ${verb}.`)
    if (!isAuthor(pr, io.settings.me)) throw new Error(notMine)
    return pr
  }

  const autoMergeWrite = async (n: number, on: boolean) => {
    await io.github.autoMerge(n, on, on ? dropped.get(n)?.method ?? null : null).catch(async (error: unknown) => {
      if (on) await scopeRefused(n, "auto-merge", error)
      throw error
    })
    if (on) await autoMergeRestored(n)
    if (on) await scopeCleared(n)
    core.amend(n, (item) => ({ ...item, gh: { ...item.gh, isAutoMergeOn: on } }))
    quickened()
  }
  const isLandedAtHead = (gh: GitHubFacts) => {
    const landing = core.memoryOf(gh.number).landing
    return landing !== null && landing.land && landing.heldFor.length === 0 && landing.stamp === gh.head
  }
  const setDraft = async (n: number, draft: boolean) => {
    ownOpen(n, "change between draft and ready", "Only your pull requests can be changed between draft and ready here.")
    if (!io.github.setDraft) throw new Error("Changing draft status is unavailable in this station's GitHub connection.")
    await io.github.setDraft(n, draft)
    if (draft && io.leases.actor()?.kind === "brian") await markChain(io, n, "held")
    core.amend(n, (item) => ({ ...item, gh: { ...item.gh, isDraft: draft } }))
    quickened()
  }

  const adopt = async (n: number, session: Session, handback: Handback | null) => {
    if (handback !== null && (handback.summary !== null || handback.body !== null) && !handbacks.has(handback.id) && !spentHandbacks.has(handback.id)) {
      const base = handback.body === null || io.github.body === undefined ? null : await io.github.body.read(n).catch(() => null)
      const body = handback.body === null ? null : { text: handback.body, failures: 0, base }
      const summary = handback.summary === null ? null : { text: handback.summary, failures: 0 }
      await changeHandbacks((next) => { next.set(handback.id, { pr: n, sessionId: session.id, summary, body }) })
    }
    const departure = departures.get(n)
    if (departure?.left === true && departure.by !== "station") await core.actions.reopen(n, policyRouteOf(n, "self-review"))
    await io.sessions.rename(session.id, wearingCommitsOnly(n))
    await core.actions.adopt(n, "fix", { ...session, adopted: true })
    await changeHandoffs((next) => { next.set(n, session.id) })
    await leases.handOff(n, session.id)
  }

  const owesFixOnPress = (pr: PullRequest, pressed: PullRequest["memory"]) => {
    const evaluated = standingOf({ ...pr, memory: pressed }, "fix", io.settings.me, core.read().engine, fixLane.rules)
    return evaluated.outstanding.length > 0 || evaluated.assigned.length > 0
  }

  const rewritable = (n: number, verb: string, done: string): PullRequest => ownOpen(n, verb, `Only your pull requests are ${done} here.`)

  const tellFixer = async (n: number, head: string, words: string): Promise<void> => {
    const fixer = core.memoryOf(n).sessions.fix
    if (fixer === undefined || !fixer.running) return
    try { await io.workers.send(fixer, words, ["brief"], `rewritten-${fixer.id}-${head}`) }
    catch (error) { await core.write(n, { ...core.memoryOf(n), actionError: `The branch was rewritten, but its fixer could not be told: ${messageOf(error)}.` }) }
  }

  const moveOnto = (pr: PullRequest) => `Fetch and move any work of yours onto origin/${pr.gh.headRef} before you push again: its old commits are gone.`

  const fixConflict = (pr: PullRequest, words: string, caller: CallerKind) => {
    if (caller === "agent" && pr.gh.isAdr) throw new Error(`#${pr.gh.number} conflicts on rebase; only a person may start a fixer on an ADR, so none started.`)
    return core.actions.press(pr.gh.number, "fix", { text: words, by: "station" }, { asks: true })
  }

  const movedTo = (n: number, head: Head) => core.amend(n, (item) => ({ ...item, gh: { ...item.gh, head } }))

  const rebase = async (n: number, caller: CallerKind) => {
    const pr = rewritable(n, "rebase", "rebased")
    const rebased = await io.github.updateBranch(n).catch(async (error: unknown) => {
      await scopeRefused(n, "rebase", error)
      throw error
    })
    await scopeCleared(n)
    if (rebased.kind === "conflict") {
      quickened()
      return fixConflict(pr, `Rebase #${n} onto origin/${pr.gh.baseRef}: GitHub could not, because it conflicts. Resolve the conflicts, then push it with --force-with-lease.`, caller)
    }
    const { head } = await io.github.head(n)
    movedTo(n, head)
    quickened()
    await tellFixer(n, head, `@${io.settings.me} rebased #${n} onto ${pr.gh.baseRef} on GitHub. ${moveOnto(pr)}`)
  }

  const squash = async (n: number, caller: CallerKind) => {
    const pr = rewritable(n, "squash", "squashed")
    const squashed = await io.git.squash(n, { branch: pr.gh.headRef, base: pr.gh.baseRef, title: pr.gh.title })
    if (squashed.kind === "conflict") {
      quickened()
      return fixConflict(pr, `Squash #${n}: soft-reset the branch to its merge base with origin/${pr.gh.baseRef} (never to origin/${pr.gh.baseRef} itself) and commit it once with the PR's title (#${n}), body and co-authors, then rebase that one commit onto origin/${pr.gh.baseRef}, resolving the conflicts, and push it with --force-with-lease.`, caller)
    }
    movedTo(n, squashed.head)
    quickened()
    await tellFixer(n, squashed.head, `@${io.settings.me} squashed #${n} to one commit on ${pr.gh.baseRef}, now head ${short(squashed.head)}. ${moveOnto(pr)}`)
  }

  const pressAnswer = async (n: number, pressed: Promise<Pressed>) => ({ pr: n, ...(await pressed) })
  const freshFixer = async (pr: PullRequest) => {
    const n = pr.gh.number
    const fixer = pr.memory.sessions.fix
    if (fixer !== undefined) {
      await retireUnlessGone(io, fixer)
      await core.actions.forget(n, fixer.id, "Brian asked for a fresh fixer")
    }
    await core.update(n, (memory) => ({ ...memory, question: null }))
    return pressAnswer(n, core.actions.press(n, "fix"))
  }

  const actions = {
    choose,
    fix:       (n: number, words: string | null, speaker: Speaker, authority: CallerKind, checked: string | null) => {
      const pr = core.subjectOf(n)
      if (authority === "agent" && pr?.gh.isAdr) {
        if (pr.memory.landing?.by === "fix" && pr.memory.landing.land === false)
          throw new Error("The ADR fix is held for a person; only the person's Push can release it.")
        if (words !== null) throw new Error("Only a person may instruct an ADR fixer; an agent may request a proposal without words.")
      }
      const owed = pr === undefined ? null : owedPushOf(pr)
      if (pr !== undefined && owed !== null) return core.clear(n, owed.lane).then(() => retryOwedPush(pr, owed)).then(() => ({ pr: n, status: "pending" as const, says: "Tend retries its own push of the prepared commit; no worker is briefed." }))
      if (pr !== undefined && isSecondPassOwed(pr)) return pressSecondPass(pr, saidOf(words, brianVoiced(speaker, authority, words, checked)))
      const overIfBrian = authority === "user" ? startBotRoundsOver(n) : Promise.resolve()
      if (authority === "user" && words === null && isAskingForFreshFixer(pr)) return overIfBrian.then(() => freshFixer(pr))
      const voiced = brianVoiced(speaker, authority, words, checked)
      const asks = words !== null && (authority === "user" || voiced !== speaker)
      const said = saidOf(words, voiced)
      const pressedOn = (standing: PullRequest) => ({ ...standing, memory: asks && said !== null ? presses.ask(standing.memory, "fix", said, null) : presses.press(standing.memory, "fix", said) })
      const isOwed = (standing: PullRequest | undefined) => standing === undefined || owesFixOnPress(standing, pressedOn(standing).memory)
      if (!isOwed(pr === undefined || authority !== "user" ? pr : { ...pr, botRounds: { ...pr.botRounds, isPaused: false } })) throw new Error(`Cannot fix #${n}: nothing owed.`)
      const rebaseOnly = speaker.by === "agent" && said !== null && pr !== undefined && isRebaseOnlyDraft(pressedOn(pr)) ? { rebaseOnly: rebaseOnlyWords(n) } : {}
      return overIfBrian.then(async () => ({ ...(await pressAnswer(n, core.actions.press(n, "fix", said, { asks }))), ...rebaseOnly }))
    },
    verdict:   (n: number) => core.actions.press(n, "verdict"),
    followups: (n: number) => core.actions.press(n, "followups"),
    refile,
    review:    async (n: number, words: string | null, speaker: Speaker, writes = true) => {
      const pr = core.subjectOf(n)
      const lane = pr === undefined ? "review" : routeOf(pr, io.settings.me).lane
      if (!writes && lane !== "self-review") throw new Error(`writes: false is for a self-review of your own PR; #${n}'s review posts on GitHub.`)
      if (!writes && isRunning(pr?.memory.sessions["self-review"])) throw new Error(`#${n}'s self-review is already running and was briefed to write; stop it first, then press a round with writes: false.`)
      const answer = await pressAnswer(n, core.actions.press(n, lane, saidOf(words, speaker), { writes }))
      return { ...answer, posting: postingOf(pr, io.settings) }
    },
    send:      async (n: number, words: string, speaker: Speaker) => {
      const pr = core.subjectOf(n)
      const said: Said = { ...speaker, text: words }
      try {
        if (speaker.by === "user") await startBotRoundsOver(n)
        return await (pr !== undefined && owesFixOnPress(pr, presses.press(pr.memory, "fix", null)) ? core.actions.press(n, "fix", said) : core.actions.say(n, "fix", said))
      } catch (error) { throw new Error(`Words for #${n} did not reach its worker: ${messageOf(error)}`) }
    },
    answer:    (n: number, text: string, speaker: Speaker) => core.actions.answer(n, { ...speaker, text }),
    mute:      async (n: number) => {
      await core.actions.mute(n, "*")
      if (isBusy(core.memoryOf(n))) await core.actions.stop(n)
    },
    unmute:    core.actions.unmute,
    dismissFindings: async (n: number) => {
      const pr = ownOpen(n, "dismiss", "Only your pull requests' bot findings are dismissed here.")
      const findings = botFindingsOf(pr, io.settings.me)
      if (findings.length === 0) throw new Error(`No bot findings wait on #${n}.`)
      await changeBotRounds(n, (kept) => ({ ...kept, dismissed: [...kept.dismissed, ...findings.map((finding) => finding.id)] }))
      quickened()
      return { pr: n, dismissed: findings.length }
    },
    setRulings: async (n: number, rulings: readonly string[]) => {
      ownOpen(n, "rule on", "Only your pull requests take standing rulings here.")
      const kept = rulings.map((ruling) => ruling.trim()).filter((ruling) => ruling !== "")
      await changeBotRounds(n, (standing) => ({ ...standing, rulings: kept }))
      return { pr: n, rulings: kept }
    },
    discard:   core.actions.discard,
    stop:      core.actions.stop,
    push:      async (n: number, caller: "user" | "agent") => {
      if (caller !== "user") throw new Error("Only a person can approve pushing a held fix.")
      const pr = core.subjectOf(n)
      if (pr === undefined) throw new Error(`Fixers does not read PR #${n}, so it has no fix to push.`)
      const refusal = pushRefusalOf(pr)
      if (refusal !== null) throw new Error(refusal)
      await leases.handBack(n, settledOf(n))
      const memory = core.memoryOf(n)
      const held = memory.heldBindings.fix
      const session = memory.sessions.fix
      if (session === undefined || held === undefined) throw new Error(`PR #${n} has no current fix assignment awaiting Push.`)
      if (pr.gh.isAdr) {
        const heldWord = pr.memory.landing
        if (heldWord?.by !== "fix" || heldWord.land !== false || heldWord.stamp !== pr.gh.head || pr.memory.question !== null)
          throw new Error(`PR #${n} has no current ADR fix awaiting your Push approval.`)
        await approveAdrPush(pr, "held-fix", heldWord.stamp, session.id, held.assignmentId)
      }
      const fixerPushes = !isCommitsOnly(filing.refs.get(session.id))
      const pushedHere = await pushedByStation(pr, fixerPushes ? "the fixer was told to push" : "the fix stays held", held.assignmentId)
      if (pushedHere) {
        await core.update(n, (standing) => presses.release(standing, "fix", pr.gh.head))
        return
      }
      if (!fixerPushes) throw new Error(`Tend could not push #${n}'s held fix, and its fixer commits only: the fix stays held.`)
      await core.actions.tellContinuation(n, "fix", held.assignmentId, "Push it.", (standing) => presses.release(standing, "fix", pr.gh.head), async (fixer, words, assignment, io) => {
        const current = core.memoryOf(n).bindings.fix
        const body = current?.assignmentId === assignment.id
          ? words
          : `${words}\nFile pushed with assignmentId: "${assignment.id}" and phase: continuation.`
        await io.workers.send(fixer, body, ["brief"], `push-${assignment.id}-${io.now()}`)
      })
    },
    post,
    setDraft,
    autoMerge: async (n: number, on: boolean) => {
      await autoMergeWrite(n, on)
      if (io.leases.actor()?.kind === "brian") await markChain(io, n, on ? "runs" : "held")
    },
    close: async (n: number) => {
      ownOpen(n, "close", "Only your pull requests are closed here.")
      if (io.github.close === undefined) throw new Error("Closing a pull request is unavailable: this station's GitHub connection offers no close.")
      await io.github.close(n)
      quickened()
    },
    rebase,
    squash,
    adopt,
    toWorkers,
    settleEffect: (n: number, lane: string, settling: Settling) => core.settleEffect(n, lane, settling),
    refuse:    core.actions.refuse,
    setSwitch: core.actions.setSwitch,
  }

  const { setSwitch: _setSwitch, refuse: _refuse, ...gatedActions } = actions

  const saveLadder = async (n: number, ladder: Ladder): Promise<void> => {
    const next = new Map(ladders)
    next.set(n, ladder)
    for (const key of next.keys()) if (core.subjectOf(key) === undefined) next.delete(key)
    await io.file.write(ladderPath(io.settings.statePath), ladderText(next))
    ladders = next
    core.amend(n, (item) => ({ ...item, climb: climbOf(item.gh) }))
  }
  const BRIAN: Speaker = { by: "user" }
  const climbing = (asker: Asker): LadderIo => ({
    now: io.now,
    hoursAfter: (at) => workingHours.nextWorkingStart(at + DAY_MS),
    describe: workingHours.describe,
    retry: async (n, lane) => {
      if (troubleOf(core.memoryOf(n), "station", lane) !== undefined) await core.clear(n, lane)
      await core.actions.press(n, lane)
    },
    selfReview: (n) => core.actions.press(n, "self-review"),
    markReady: async (pr) => {
      await readied(pr, outer, { kind: "approval", head: pr.gh.head }, { session: null, reason: "the unblock ladder: its self-review landed at this head" })
      quickened()
    },
    skipBot: (n) => io.github.comment(n, `@${reviewBotLoginOf(io.settings.reviewBot)} resolve`),
    startFixer: (n, words) => (words === null ? core.actions.press(n, "fix") : core.actions.press(n, "fix", { by: "station", text: words }, { asks: true })),
    askHolder: (n) => leaseActed.want(n),
    ask: asker.ask,
    answerOf: asker.answerOf,
    isOpen: asker.isOpen,
    withdraw: asker.withdraw,
    openAsks: () => asker.raised(),
    answered: {
      fixer: (n, words) => actions.fix(n, words, BRIAN, "user", null),
      ready: (n) => setDraft(n, false),
      close: actions.close,
      mute: actions.mute,
      requestReview: async (n, reviewers, source) => {
        await io.github.requestReview(n, reviewers)
        requested.set(n, [...(requested.get(n) ?? []), source])
        console.info(`[prs] #${n}: asked ${reviewers.join(", ")} to review, by ${sourceWords(source)}.`)
        quickened()
      },
    },
    save: saveLadder,
    warn: (line) => console.warn(line),
  })
  const ruled = async (rule: ReviewerRule | null): Promise<ReviewerRule | null> => {
    await io.file.write(reviewerRulePath(io.settings.statePath), reviewerRuleText(rule))
    reviewerRule = rule
    for (const subject of core.read().subjects) core.amend(subject.gh.number, (item) => ({ ...item, climb: climbOf(item.gh) }))
    return rule
  }
  const answeredSource = (n: number): readonly ReviewerSource[] => {
    const answer = ladders.get(n)?.asked?.answer ?? null
    const reading = answer === null ? null : readAnswer(answer)
    return reading === null || reading.act !== "reviewers" || (reading.names.length > 0 && !reading.names.includes(n)) ? [] : [{ kind: "answer", answer: reading.words, logins: reading.reviewers }]
  }
  const reviewers = {
    read: (): ReviewerRule | null => reviewerRule,
    sourcesOf: (n: number): readonly ReviewerSource[] => {
      const gh = core.subjectOf(n)?.gh
      const byRule = gh === undefined ? [] : reviewersByRuleOf(reviewerRule, gh.author, projectOfPr(gh))
      return [...(requested.get(n) ?? []), ...answeredSource(n), ...(byRule.length === 0 ? [] : [{ kind: "rule" as const, logins: byRule }])]
    },
    set: async (input: { logins: readonly string[]; project: string | null }, by: string) => ruled(ruleOf(input, filing.index.projects, io.now(), by)),
    clear: () => ruled(null),
  }
  const climbAll = async (asker: Asker): Promise<void> => {
    await previews.deliver(asker)
    if (core.isSeeded()) return
    const fixing = core.read().switches.fixing
    await climb(openPrs().map((pr) => underMode(pr, fixing)), io.settings.me, climbing(asker))
  }
  const afterRead = <A extends { [name: string]: (...args: never[]) => unknown }>(each: A): A =>
    Object.fromEntries(Object.entries(each).map(([name, act]) => [name, (...args: never[]) => (core.isSeeded() ? Promise.reject(new Error(seededRefusal(core.nextReadAt(), io.now()))) : act(...args))])) as A

  const creditStationPushes = async () => {
    const pushedUncredited = [...preparedPushes].flatMap(([n, prepared]) => {
      const pr = core.subjectOf(n)
      const fixer = pr?.memory.sessions.fix
      const held = pr?.memory.heldBindings.fix
      if (pr === undefined || fixer === undefined || held === undefined || secondPasses.get(n) === undefined || prepared.sessionId !== fixer.id || prepared.local !== pr.gh.head) return []
      return [{ n, fixer, local: prepared.local, assignmentId: held.assignmentId }]
    })
    for (const pushed of pushedUncredited) {
      await io.fileReport(pushed.fixer, { kind: "pushed", head: pushed.local, summary: "", why: "pushed after its second pass", assignmentId: pushed.assignmentId })
      await changePrepared((next) => { next.delete(pushed.n) })
    }
  }
  const reconcileSelfReviews = async () => {
    const peek = io.reports.peek
    if (peek === undefined) return
    for (const [n, memory] of core.read().memories) {
      const session = memory.sessions["self-review"]
      if (session !== undefined) for (const [id, effect] of Object.entries(memory.uncertainEffects)) {
        if (effect.kind === "report" && effect.lane === "self-review" && effect.sessionId === session.id) await core.step(n, "self-review", async () => {
          const pending = await peek(session)
          if (pending?.id === id && pending.report.kind === "reviewed" && pending.report.land) {
            const current = await io.github.head(n)
            if (current.head !== pending.report.head && !current.isDraft && wasDraftWhenAssigned(core.read().engine, effect.assignmentId)) {
              if (io.github.setDraft === undefined) throw new Error("Changing draft status is unavailable in this station's GitHub connection.")
              await io.github.setDraft(n, true)
            }
            await core.reconcileReport(n, "self-review", id, { kind: "retry" })
          }
        }, "keeps")
      }
    }
  }
  const load = async () => {
    await runComments.load()
    stackWatches = readStackWatches(await io.file.read(stackWatchPath(io.settings.statePath)))
    pushApprovals = readPushApprovals(await io.file.read(pushApprovalPath(io.settings.statePath)))
    preparedPushes = readPreparedPushes(await io.file.read(preparedPushPath(io.settings.statePath)))
    guidedRuns = readGuided(await io.file.read(guidedPath(io.settings.statePath)))
    await secondPasses.load()
    departures = readDepartures(await io.file.read(departurePath(io.settings.statePath)))
    handoffs = readHandoffs(await io.file.read(handoffPath(io.settings.statePath)))
    ladders = readLadders(await io.file.read(ladderPath(io.settings.statePath)))
    await keptBotRounds.load()
    reviewerRule = readReviewerRule(await io.file.read(reviewerRulePath(io.settings.statePath)))
    const book = readHandbacks(await io.file.read(handbackPath(io.settings.statePath)))
    handbacks = book.owed
    spentHandbacks = book.spent
    filings = readFilings(await io.file.read(filingsPath(io.settings.statePath)), (line) => console.warn(line))
    dropped = readDropped(await io.file.read(droppedPath(io.settings.statePath)))
    scope = readScope(await io.file.read(scopePath(io.settings.statePath)))
    verdicts = readTriage(await io.file.read(triagePath(io.settings.statePath)))
    leaseBook = await io.leases.book()
    leaseKeepers = await io.leases.keepers()
    await previews.load()
    await core.load()
    await core.seed(await reader.seed())
  }
  const mergeRules = mergeRuleActions(io, `${io.settings.owner}/${io.settings.repo}`, side.name, async (pr) => {
    const ruled = await keepRules(io, unguarded.github, openPrs().map((each) => each.gh), predecessorOf, pr, sessionNameOf(leaseLives))
    leaseBook = ruled.book
    for (const n of ruled.wrote.keys()) core.amend(n, (item) => ({ ...item, gh: withWrote(item.gh, ruled.wrote) }))
    quickened()
  }, (sessionId) => sessionNameOf(leaseLives)(sessionId))
  const previews = previewRounds({
    io,
    repository: `${io.settings.owner}/${io.settings.repo}`,
    leaseOf: async (n) => leaseOf(await io.leases.book(), n),
    selfReviewerOf: (n) => core.memoryOf(n).sessions["self-review"]?.id ?? null,
    requirePreview: (n, actor) => mergeRules.require(n, actor, "preview"),
    met: async (n, actor, link) => { await mergeRules.met(n, actor, "preview", link) },
    changed: () => quickened(),
  })
  const passPreviews = async (facts: readonly GitHubFacts[]): Promise<void> => {
    try { await previews.pass((n) => {
      const gh = facts.find((each) => each.number === n && !each.isMerged)
      return gh === undefined ? null : { head: gh.head, isCiGreen: gh.isCiDoneAndGreen, comments: gh.previewComments }
    }) }
    catch (error) { console.warn(`[prs] could not read the preview rounds: ${messageOf(error)}`) }
  }
  const leaseActed = leaseActions(io, (n) => core.subjectOf(n)?.gh.isDraft ?? true)
  const decline = async (...args: Parameters<typeof leaseActed.decline>) => {
    const declined = await leaseActed.decline(...args)
    if (core.subjectOf(declined.pr) !== undefined) await core.write(declined.pr, { ...core.memoryOf(declined.pr), actionError: declined.words })
    quickened()
    return { pr: declined.pr, declined: declined.declined }
  }
  const leases = { ...leaseActed, decline, decide: async (...args: Parameters<typeof leaseActed.decide>) => {
    const decided = await leaseActed.decide(...args)
    quickened()
    return decided
  }, alive: (): readonly SessionHolder[] => leaseLives.alive, candidates: (): readonly LeaseCandidate[] => leaseLives.candidates, acting: <T,>(actor: Actor, run: () => Promise<T>) => io.leases.actingAs(actor, run) }
  return { climb: climbAll, reviewers, read, rows, explain, leases, mergeRules, previews, droppingAutoMerge, projectsOf, canGuide: io.settings.guided !== null, listed: openPrs, load, refresh: core.refresh, quicken: quickened, readAt: reader.readAt, tick, where: watch.where, restingUntil: core.restingUntil, isSeeded: core.isSeeded, subjectOfSession, progress, assignmentOfSession: core.assignmentOfSession, reportAdmission, lastAssignmentOf, currentRoundFor, retireRound, recordLate, actions: { ...afterRead(gatedActions), setSwitch: actions.setSwitch, refuse: actions.refuse } }
}

export type PrExplanation = ReturnType<ReturnType<typeof makeStore>["explain"]>
