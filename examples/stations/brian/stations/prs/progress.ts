import { isReadyToLand, isStacked, threadsAwaitingAuthor } from "./facts"
import { engineFor, type Check } from "./lib/rules-engine"
import { pick } from "./lib/rules-engine/rules"
import { retryingWriteOf, stationTroubleOf } from "./lib/lanes/station-trouble"
import { isWaitingForMemory } from "./lib/lanes/memory"
import { isHeldAt, isReleasedAt, type HolderAsk, type LaneName, type PullRequest } from "./memory"
import { givenUpReadingOf, givenUpWorkOf, isBusy, isMuted, REVIEW_BOT_RETRY_MS, REVIEW_BOT_TRIES } from "./rules"
import { holderName } from "./lib/pr-leases"
import { findingsAtHeadOf, isFixerPaused, owesFix, STUCK_CI_BRIEF } from "./obligations"
import type { WorkingHours } from "./lib/working-hours"

export type ProgressKind = "moving" | "waiting" | "asking" | "landing" | "parked" | "stalled"
/** Where a PR stands, since when it stalled, whether what holds it may be put to Brian, and the instruction a fixer starts with when no fix is owed. */
export type Progress = { kind: ProgressKind; reason: string; since: number | null; asks: boolean; fixer: string | null }
const UNASKED = { asks: false, fixer: null } as const

const MINUTE_MS = 60_000
export const CI_BUDGET_MS = 120 * MINUTE_MS
const BOT_SETTLE_MS = 30 * MINUTE_MS
export const REVIEW_BOT_BUDGET_MS = BOT_SETTLE_MS + REVIEW_BOT_TRIES * REVIEW_BOT_RETRY_MS
export const QUEUED_BUDGET_MS = 30 * MINUTE_MS
export const WITH_WORKERS_BUDGET_MS = 240 * MINUTE_MS

type Facts = { pr: PullRequest; me: string; now: number; owesFix: boolean; stationWrite: string }
const progress = engineFor<Facts>()
const owesNoFix = progress.check("owesNoFix", "a fix is owed", (f) => !f.owesFix)
const on = (name: string, reason: string, holds: (pr: PullRequest, now: number) => boolean): Check<Facts> => progress.check(name, reason, (f) => holds(f.pr, f.now))

/** Working hours since the head was pushed, on Brian's clock: the fact a requested review's deadline reads. */
export const reviewWaitedHoursOf = (headAgeMs: number, hours: WorkingHours, now: number): number => hours.workingHoursBetween(now - Math.max(0, headAgeMs), now)

export const headAtOf = (pr: PullRequest, now: number) => (pr.readAt ?? now) - pr.gh.headAgeMs
const quietFor = (pr: PullRequest, now: number) => (pr.climb.ladder.head === pr.gh.head && pr.climb.ladder.quietSince !== null ? now - pr.climb.ladder.quietSince : 0)
/** Brian has the ladder's question about this PR at its head, unanswered. */
export const isStallAskOpen = (pr: PullRequest) => pr.climb.ladder.asked !== null && pr.climb.ladder.asked.head === pr.gh.head && pr.climb.ladder.asked.answer === null

const isParkedByYou = (pr: PullRequest, now: number) => pr.climb.ladder.parkedUntil !== null && pr.climb.ladder.parkedUntil > now
const parentWords = (pr: PullRequest) => `lands after #${String(pr.parent?.gh.number ?? 0)}`
const isCiRunning = (pr: PullRequest) => !pr.gh.isCiGreen && !pr.gh.isCiFailing && pr.gh.ciGap !== "unknown"
const isBotBehind = (pr: PullRequest) => pr.gh.reviewBotReviewedAt !== pr.gh.head && !pr.gh.reviewBotNudge.isResolved
/** The ladder asked reviewers by Brian's rule at this head: GitHub may not show the request until its next read. */
export const hasRequestedByRule = (pr: PullRequest) => pr.climb.ladder.head === pr.gh.head && pr.climb.ladder.tried.some((entry) => entry.rung === "request-review-by-rule")
const isReviewAsked = (pr: PullRequest) => pr.gh.requestedReviewers.length > 0 || pr.gh.changesRequestedAtOlderHeadBy.length > 0 || hasRequestedByRule(pr)
const isQueuedHere = (pr: PullRequest) => pr.memory.pending !== null || isWaitingForMemory(pr.memory)
const isWithWorkers = (pr: PullRequest) => findingsAtHeadOf(pr) !== null
const retryingTrouble = (pr: PullRequest) => {
  const trouble = stationTroubleOf(pr.memory)
  return trouble !== undefined && trouble.retryable
}

const POSTING_LANES: readonly (LaneName | null)[] = ["review", "self-review"]
const writeWordsOf = (lane: LaneName | null): string => (POSTING_LANES.includes(lane) ? "posting the review" : `settling the ${lane ?? "station"} report`)

/** The station's own write this PR waits on, retried on the station's next passes with no agent, in words. */
export const stationWriteOf = (pr: PullRequest): string | null => {
  const write = retryingWriteOf(pr.memory)
  return write === undefined ? null : `${writeWordsOf(write.lane)} · retrying: ${write.why}`
}

export const isBotPastBudget = (pr: PullRequest, now: number) => isBotBehind(pr) && now - headAtOf(pr, now) >= REVIEW_BOT_BUDGET_MS
export const isCiPastBudget = (pr: PullRequest, now: number) => isCiRunning(pr) && now - headAtOf(pr, now) >= CI_BUDGET_MS
export const isReviewPastWindow = (pr: PullRequest, now: number) => isReviewAsked(pr) && pr.climb.reviewWaitedHours >= pr.climb.reviewWindowHours

const PROGRESS = progress.table<Omit<Progress, "since">>([
  progress.branch("Muted", [on("isMuted", "not muted", isMuted)], () => ({ ...UNASKED, kind: "parked", reason: "muted" })),
  progress.branch("Parked by you", [on("isParkedByYou", "not parked by you", isParkedByYou)], () => ({ ...UNASKED, kind: "parked", reason: "parked by you" })),
  progress.branch("Worker asks you", [on("hasQuestion", "no worker question open", (pr) => pr.memory.question !== null)], () => ({ ...UNASKED, kind: "asking", reason: "its worker asks you" })),
  progress.branch("Fix waits for your Push", [on("isFixHeld", "no fix held", (pr) => isHeldAt(pr.memory, pr.gh.head, "fix"))], () => ({ ...UNASKED, kind: "asking", reason: "a fix waits for your Push" })),
  progress.branch("Asked you why it stalled", [on("isLadderAskOpen", "no stall question open", isStallAskOpen)], () => ({ ...UNASKED, kind: "asking", reason: "asked you" })),
  progress.branch("Fixer paused", [progress.check("isFixerPaused", "the fixer is not paused", (f) => isFixerPaused(f.pr, f.me))], () => ({ ...UNASKED, kind: "asking", reason: "the fixer paused on bot findings" })),
  progress.branch("Station writing", [progress.check("isStationWriting", "no station write retrying", (f) => f.stationWrite !== "")], (f) => ({ ...UNASKED, kind: "moving", reason: f.stationWrite })),
  progress.branch("A worker is on it", [on("isBusy", "no worker running", (pr) => isBusy(pr.memory))], () => ({ ...UNASKED, kind: "moving", reason: "a worker is on it" })),
  progress.branch("Pushing", [on("isPushing", "no fix released to push", (pr) => pr.memory.sessions.fix !== undefined && isReleasedAt(pr.memory, pr.gh.head, "fix"))], () => ({ ...UNASKED, kind: "moving", reason: "pushing" })),
  progress.branch("Landing", [on("isLanding", "not queued, set to merge or ready", (pr) => pr.gh.isQueued || (!pr.gh.isDraft && (pr.gh.isAutoMergeOn || isReadyToLand(pr.gh))))], () => ({ ...UNASKED, kind: "landing", reason: "landing" })),
  progress.branch("Station retrying", [on("isRetryingTrouble", "no trouble the station retries", retryingTrouble)], () => ({ ...UNASKED, kind: "waiting", reason: "the station retries" })),
  progress.branch("Queued here", [on("isQueuedHere", "nothing queued", isQueuedHere), on("isWithinQueuedBudget", "queued too long", (pr, now) => quietFor(pr, now) < QUEUED_BUDGET_MS)], () => ({ ...UNASKED, kind: "waiting", reason: "queued" })),
  progress.branch("Findings with Workers", [on("isWithWorkers", "no findings with Workers", isWithWorkers), on("isWithinWorkersBudget", "with Workers too long", (pr, now) => quietFor(pr, now) < WITH_WORKERS_BUDGET_MS)], () => ({ ...UNASKED, kind: "waiting", reason: "findings with Workers" })),
  progress.branch("CI running", [owesNoFix, on("isCiRunning", "CI not running", isCiRunning), on("isCiWithinBudget", "CI past its budget", (pr, now) => !isCiPastBudget(pr, now))], () => ({ ...UNASKED, kind: "waiting", reason: "CI running" })),
  progress.branch("Review bot running", [owesNoFix, on("isBotBehind", "review bot current", isBotBehind), on("isBotWithinBudget", "review bot past its budget", (pr, now) => !isBotPastBudget(pr, now)), on("isNotDraft", "a draft", (pr) => !pr.gh.isDraft)], () => ({ ...UNASKED, kind: "waiting", reason: "review bot running" })),
  progress.branch("Review asked", [owesNoFix, on("isReviewAsked", "no review asked", isReviewAsked), on("isWithinReviewWindow", "review window passed", (pr, now) => !isReviewPastWindow(pr, now))], () => ({ ...UNASKED, kind: "waiting", reason: "review asked" })),
  progress.branch("Lands after its parent", [progress.check("isDraftOrOwesNoFix", "a fix is owed on a PR that is not a draft", (f) => f.pr.gh.isDraft || !f.owesFix), on("hasOpenParent", "no open parent", (pr) => pr.parent !== null && !pr.parent.gh.isMerged)], (f) => ({ ...UNASKED, kind: "waiting", reason: parentWords(f.pr) })),
], progress.otherwise("Stalled", (f) => heldBy(stallOf(f.pr, f.now), f.pr, f.now)))

export const WAITING_FOR_REVIEW = "waiting for review"

/** The session holding this PR's lease when the ladder asks it to let go: who and since when, the one ask per holder and lease. */
export const holderAskOf = (pr: PullRequest): HolderAsk | null =>
  pr.heldElsewhere?.holder.kind === "session" ? { holder: pr.heldElsewhere.holder.id, since: pr.heldElsewhere.since } : null
/** The ladder asked the session holding this PR's lease, for this lease, when it lets go. */
export const hasAskedHolder = (pr: PullRequest) => {
  const ask = holderAskOf(pr)
  return ask !== null && pr.climb.ladder.holderAsked?.holder === ask.holder && pr.climb.ladder.holderAsked.since === ask.since
}
const holderWordsOf = (pr: PullRequest) => holderName(pr.heldElsewhere!.holder)

/** What holds a PR when nothing else explains it: stalled or only waiting, whether it is a question for Brian, and the words a fixer starts with when no fix is owed. */
type Shape = { readonly kind: "stalled" | "waiting"; readonly asks: boolean; readonly fixer: string | null }
type StallReason = Shape & { readonly holds: (pr: PullRequest, now: number) => boolean; readonly says: (pr: PullRequest, now: number) => string }
const ASKS: Shape = { kind: "stalled", asks: true, fixer: null }
const SHOWS: Shape = { kind: "stalled", asks: false, fixer: null }
const WAITS: Shape = { kind: "waiting", asks: false, fixer: null }
const STUCK_CI: Shape = { ...SHOWS, fixer: STUCK_CI_BRIEF }
const heldBy = (stall: StallReason, pr: PullRequest, now: number): Omit<Progress, "since"> => ({ kind: stall.kind, reason: stall.says(pr, now), asks: stall.asks, fixer: stall.fixer })
const reason = (holds: StallReason["holds"], says: StallReason["says"], shape: Shape): StallReason => ({ holds, says, ...shape })
const STALL_REASONS: readonly StallReason[] = [
  reason((pr) => givenUpWorkOf(pr) !== null, (pr) => `gave up · ${givenUpWorkOf(pr)?.why ?? ""}`, ASKS),
  reason((pr) => givenUpReadingOf(pr) !== null, (pr) => `gave up reading · ${givenUpReadingOf(pr)?.why ?? ""}`, ASKS),
  reason((pr) => stationTroubleOf(pr.memory) !== undefined, (pr) => `station trouble · ${stationTroubleOf(pr.memory)?.why ?? ""}`, ASKS),
  reason((pr) => pr.memory.refusal !== null, () => "report refused", ASKS),
  reason(hasAskedHolder, (pr) => `asked ${holderWordsOf(pr)} for its lease`, WAITS),
  reason((pr) => pr.heldElsewhere !== null, (pr) => `its lease is with ${holderWordsOf(pr)}`, SHOWS),
  reason((pr) => pr.memory.pending !== null, (pr) => `pending ${pr.memory.pending ?? ""} never started`, ASKS),
  reason((pr) => pr.gh.hasConflicts, () => "conflicts", SHOWS),
  reason((pr) => pr.gh.isCiFailing, () => "CI failing", SHOWS),
  reason((pr) => pr.gh.hasChangesRequested, () => "changes requested", SHOWS),
  reason((pr) => pr.gh.threads.length > 0 && threadsAwaitingAuthor(pr.gh, pr.gh.author).length > 0, () => "review threads unanswered", SHOWS),
  reason(isCiPastBudget, () => "CI running past its budget", STUCK_CI),
  reason(isBotPastBudget, () => "review bot down or rate-limited", ASKS),
  reason(isReviewPastWindow, (pr) => `review asked ${Math.floor(pr.climb.reviewWaitedHours)} working hours ago`, ASKS),
  reason((pr) => pr.gh.isDraft && !isStacked(pr.gh), () => "draft on main", SHOWS),
  reason((pr) => pr.gh.isDraft, () => "draft", SHOWS),
  reason((pr) => !pr.gh.isApproved, () => WAITING_FOR_REVIEW, WAITS),
  reason(() => true, () => "nothing moving it", ASKS),
]
const stallOf = (pr: PullRequest, now: number): StallReason => pick(STALL_REASONS, pr, now)

const sinceOf = (pr: PullRequest, now: number): number => (pr.climb.ladder.head === pr.gh.head ? pr.climb.ladder.stalledSince ?? now : now)

/** Where an open PR of Brian's stands: moving, waiting, asking him, landing, parked by him, or stalled. */
export const progressOf = (pr: PullRequest, me: string, now: number): Progress => {
  const shown = progress.show(PROGRESS, { pr, me, now, owesFix: owesFix(pr, me), stationWrite: stationWriteOf(pr) ?? "" }).value
  return { ...shown, since: shown.kind === "stalled" ? sinceOf(pr, now) : null }
}

/** The ladder covers only Brian's own open PRs. */
export const isClimbable = (pr: PullRequest, me: string) => pr.gh.author === me && !pr.gh.isMerged
