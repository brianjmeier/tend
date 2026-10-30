import { minted, obligations, type Obligation, type ObligationRow } from "./lib/rules-engine"
import { isReadyToLand, threadsAwaitingAuthor, type Approval, type GitHubFacts } from "./facts"
import type { LaneName, PullRequest, Review } from "./memory"

type Facts = { pr: PullRequest; me: string }
type ReviewFacts = Facts & { cutoff: number | null }

export const manualReview = <F extends Facts>(lane: LaneName): Readonly<ObligationRow<F>> => ({
  name: "pressed", when: (f) => f.pr.memory.pressed && f.pr.memory.pressedFor === lane, owed: () => [{ id: minted("manual-review:"), reason: "you asked for another review" }],
})

export const isAskedToFix = (pr: PullRequest) => pr.memory.pressed && pr.memory.pressedFor === "fix" && pr.memory.asked
/** A standing approval from an insider other than the author: comments and threads go to follow-ups, never to a fixer. */
export const hasOutsideApproval = (pr: PullRequest) => pr.gh.approvals.length > 0
/** A draft the station fixes only to rebase it: neither promoted nor asked to fix. */
export const isRebaseOnlyDraft = (pr: PullRequest) => pr.gh.isDraft && pr.gh.promoteFrom === null && !isAskedToFix(pr)
export const isDraftConflicting = (pr: PullRequest) => !pr.gh.isMerged && isRebaseOnlyDraft(pr) && pr.gh.hasConflicts

export const SELF_REVIEW_FIX = "self-review:"
export const SELF_REVIEW_ROUND_AT = "self-review-round:"
export const roundAtOf = (ids: readonly string[]): number => {
  const marker = ids.find((id) => id.startsWith(SELF_REVIEW_ROUND_AT))
  return marker === undefined ? 1 : Number(marker.slice(SELF_REVIEW_ROUND_AT.length))
}
export const openSelfReviewOf = (pr: PullRequest): Review | null => (pr.memory.kept !== null && !pr.memory.kept.land ? pr.memory.kept : null)
export const findingsAtHeadOf = (pr: PullRequest): Review | null => {
  const open = openSelfReviewOf(pr)
  return open !== null && open.head === pr.gh.head ? open : null
}

export const EJECTION = "drop:"
export const ejectionIdOf = (event: string) => `${EJECTION}${event}`
export const ejectionEventOf = (id: string) => id.slice(EJECTION.length)
export const APPROVAL = "approval:"
/** An approval to read, named with its reviewer so a ticket still names who asked once the approval is gone. */
export const approvalIdOf = (approval: Pick<Approval, "id" | "by">) => `${APPROVAL}${approval.id}:${approval.by}`
export const approverOf = (id: string): string => id.slice(id.lastIndexOf(":") + 1)
export const MANUAL_FOLLOWUPS = "manual-followups:"
export const FLAKY = "flaky"
export const REAL = "real"
export const refusedRebaseAt = (head: string) => `refused:${head}`
export const isRebaseRefused = (pr: PullRequest) => pr.memory.acted.rebase === refusedRebaseAt(pr.gh.head)

const promotionOf = (gh: GitHubFacts) => {
  if (!gh.promoteOccurrence) throw new Error(`PR #${gh.number} has no promotion occurrence`)
  return gh.promoteOccurrence
}

const fixRow = <E>(name: string, events: (f: Facts) => readonly E[], obligation: (event: E) => Obligation): Readonly<ObligationRow<Facts>> & { readonly events: (f: Facts) => readonly E[] } => ({
  name, events, when: () => true, owed: (f) => events(f).map(obligation),
})

const feedbackRow = <E>(name: string, events: (f: Facts) => readonly E[], obligation: (event: E) => Obligation) =>
  fixRow(name, (f) => (hasOutsideApproval(f.pr) || isReadyToLand(f.pr.gh) ? [] : events(f)), obligation)

const FIX_ROWS = [
  fixRow("promotion", (f) => f.pr.gh.promoteFrom === null ? [] : [f.pr.gh], (gh) => ({ id: `promotion:${promotionOf(gh)}`, reason: "stack rebase" })),
  fixRow("conflict", (f) => f.pr.gh.hasConflicts ? [f.pr.gh] : [], (gh) => ({ id: `conflict:${gh.baseHead}`, reason: "conflict with base" })),
  fixRow("ci", (f) => f.pr.gh.isCiFailing ? [f.pr.gh] : [], (gh) => ({ id: `ci:${gh.head}`, reason: "failing CI" })),
  fixRow("changes", (f) => f.pr.gh.changeRequestsAtHead, (review) => ({ id: `change:${review.id}`, reason: "changes requested" })),
  feedbackRow("commented-reviews", (f) => f.pr.gh.commentedReviewsAtHead, (review) => ({ id: `comment-review:${review.id}`, reason: "review comments to address" })),
  feedbackRow("standalone-comments", (f) => f.pr.gh.standaloneReviewCommentsAtHead.filter((comment) => comment.triage.needsWork), (comment) => ({ id: `comment:${comment.id}`, reason: comment.triage.why === null ? "standalone PR comment may be a review" : `comment from @${comment.by} needs work: ${comment.triage.why}` })),
  feedbackRow("threads", (f) => threadsAwaitingAuthor(f.pr.gh, f.me), (thread) => ({ id: `thread:${thread.id}:${thread.lastId}`, reason: "thread awaits author" })),
  fixRow("rebase-refused", (f) => isRebaseRefused(f.pr) ? [f.pr.gh] : [], (gh) => ({ id: `rebase-refused:${gh.head}`, reason: "GitHub could not rebase it" })),
  fixRow("asked", (f) => isAskedToFix(f.pr) ? [f.pr.memory] : [], () => ({ id: minted("manual-fix:"), reason: "you asked for a fix" })),
] as const satisfies readonly ObligationRow<Facts>[]

const REVISE_ROWS = [
  fixRow("self-review", (f) => [findingsAtHeadOf(f.pr)].filter((review) => review !== null), (review) => ({ id: `${SELF_REVIEW_FIX}${review.head}:${review.round ?? 1}`, reason: "self-review findings" })),
] as const satisfies readonly ObligationRow<Facts>[]

const reviewWanted = (f: Facts) => f.pr.gh.requestedReviewers.includes(f.me) || f.pr.gh.approvalsShort > 0 || f.pr.gh.myLastVerdict?.state === "CHANGES_REQUESTED"
const asksOwed = (f: ReviewFacts) => f.pr.gh.reviewAsks.filter(ask => f.cutoff === null || ask.createdAt > f.cutoff)
const REVIEW_ROWS = [
  { name: "wanted", when: (f) => reviewWanted(f) && f.pr.gh.myLastReviewAt !== f.pr.gh.head, owed: (f) => [{ id: `review-head:${f.pr.gh.head}`, reason: "review wanted" }] },
  { name: "asks", when: () => true, owed: (f) => asksOwed(f).map((ask) => ({ id: `ask:${ask.id}`, reason: "review asked again" })) },
  manualReview<ReviewFacts>("review"),
] as const satisfies readonly ObligationRow<ReviewFacts>[]

/** The fixer's instruction for CI that ran past its budget: fixer work no obligation row owes, so the ladder starts the fixer with these words. */
export const STUCK_CI_BRIEF = "CI has run past its budget at this head without finishing. Find what holds it (a hung, queued or missing check) and get it green."
export const owesFix = (pr: PullRequest, me: string) => FIX_ROWS.some(row => row.events({ pr, me }).length > 0)
export const owesRevision = (pr: PullRequest, me: string) => REVISE_ROWS.some(row => row.events({ pr, me }).length > 0)
export const reviseObligations = obligations(REVISE_ROWS, [], () => [])
const REBASE_ONLY_ROWS = FIX_ROWS.filter((row) => row.name === "conflict")
const allFixObligations = obligations(FIX_ROWS, [], () => [])
const rebaseObligations = obligations(REBASE_ONLY_ROWS, [], () => [])
export const fixObligations = (f: Facts) => (isDraftConflicting(f.pr) ? rebaseObligations(f) : allFixObligations(f))
export const reviewObligations = obligations(REVIEW_ROWS, [], () => [])
