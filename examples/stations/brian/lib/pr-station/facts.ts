
import { UNTRIAGED, type CommentTriage } from "./comment-triage"
import { checkStateOf, latestByName, type CheckRead } from "../github"
import { ciGapOf, type CiGap, type Dispatched } from "./head-checks"
import { eventOf, type PreviewComment } from "./preview-events"
import { BLOCKED_LABEL } from "../pr-gates"

export type Head = string
export const COMMIT_SHA = /^[a-f0-9]{40}$/

export const MERGE_METHODS = ["squash", "merge", "rebase"] as const
export type MergeMethod = (typeof MERGE_METHODS)[number]
const mergeMethodOf = (method: string): MergeMethod | null => MERGE_METHODS.find((each) => each === method.toLowerCase()) ?? null

export type Severity = "P1" | "P2" | "P3" | null
export type ReviewState = "APPROVED" | "CHANGES_REQUESTED" | "COMMENTED" | "DISMISSED" | "PENDING"
export type Thread = { id: string; lastId: string; isResolved: boolean; openedBy: string; openedByBot: boolean; openedIn: ReviewState; severity: Severity; lastBy: string; lastByBot: boolean; where: string; firstLine: string }
export type ReviewAsk = { id: string; createdAt: number; kind: "comment" | "requested" }
export type ChangeRequest = { id: string; by: string }
export type ReviewAtHead = { id: string; by: string; byBot: boolean; firstLine: string }
export type StandaloneReviewComment = { id: string; by: string; byBot: boolean; firstLine: string; triage: CommentTriage }
export type CommentedReview = ReviewAtHead
/** An outside reviewer's standing approval, with what it said. */
export type Approval = { id: string; by: string; body: string; head: Head | null }
export type SeenReview = { state: ReviewState; head: Head | null; by: string; byBot: boolean; body: string }
export type PostedReview = { id: string; head: Head | null; state: ReviewState; body: string | null }
export type ForwardPage = { hasNextPage: boolean; endCursor?: string | null }
export type BackwardPage = { hasPreviousPage: boolean; startCursor?: string | null }
export type Claim = { agent: string; by: string; createdAt: number; ageMs: number }

export type GitHubFacts = {
  number: number; title: string; url: string; author: string; head: Head; headRef: string; baseRef: string
  baseHead: Head
  openedAt: number
  openedAgeMs: number
  isDraft: boolean; isMerged: boolean; isAdr: boolean; isBlockedLabel: boolean; isCrossRepository: boolean
  promoteFrom: number | null
  promoteOccurrence: string | null
  hasConflicts: boolean; isCiFailing: boolean; isCiGreen: boolean
  threads: Thread[]
  hasChangesRequested: boolean
  changesRequestedAtHeadBy: string[]; changesRequestedAtOlderHeadBy: string[]
  changeRequestsAtHead: ReviewAtHead[]
  standaloneReviewCommentsAtHead: StandaloneReviewComment[]
  commentedReviewsAtHead: CommentedReview[]
  approvals: Approval[]
  reviewAsks: ReviewAsk[]; heldReplyAsks: ReviewAsk[]
  requestedReviewers: string[]
  rereviewOwedBy: string[]
  offHoursDismissals: ChangeRequest[]
  approvalsShort: number
  lastCommitBy: string
  myLastReviewAt: Head | null
  myLastReviewSubmittedAt: number | null
  authoredReviews: PostedReview[]
  authoredComments: { id: string; body: string }[]
  previewComments: PreviewComment[]
  myLastVerdict: MyVerdict | null
  isApproved: boolean
  isAutoMergeOn: boolean
  autoMergeMethod: MergeMethod | null
  isQueued: boolean
  dequeued: Dequeued | null
  queue: Queue
  headAgeMs: number
  reviewBotReviewedAt: Head | null
  reviewBotVerdictAtHead: ReviewState | null
  hasNudgedThisHead: boolean
  reviewBotNudge: ReviewBotNudge
  isReviewBotRunning: boolean
  isCiDoneAndGreen: boolean
  ciGap: CiGap
  passedChecks: string[]
  reviewClaim: Claim | null
  isRereviewAsked: boolean
  isRereviewAskedSinceHeld: boolean
}

export type Dequeued = { id: string; reason: string; at: string }
export type Queue = { kind: "none" } | { kind: "queued"; position: number } | ({ kind: "removed" } & Dequeued)

/** What the review bot answered at this head: its failed answers, the age of the last one, a rate limit, and whether it was told to resolve. */
export type ReviewBotNudge = { failures: number; sinceLastFailureMs: number | null; isRateLimited: boolean; isResolved: boolean }
export type ReviewBotReply = "answered" | "failed" | "rateLimited"
const REVIEW_BOT_FAILED = [
  /couldn.t produce a complete response/i,
  /please try again/i,
] as const
const REVIEW_BOT_RATE_LIMITED = [/review rate limited/i, /rate limit/i] as const
const REVIEW_BOT_RESOLVE = /@coderabbit(?:ai)?\s+resolve\b/i
const REVIEW_BOT_MENTION = /@coderabbit(?:ai)?\b/i
export const REVIEW_BOT_CHECK = "CodeRabbit"
export const replyOf = (body: string): ReviewBotReply => {
  if (REVIEW_BOT_RATE_LIMITED.some((phrase) => phrase.test(body))) return "rateLimited"
  if (REVIEW_BOT_FAILED.some((phrase) => phrase.test(body))) return "failed"
  return "answered"
}
export const isResolveAsk = (body: string) => REVIEW_BOT_RESOLVE.test(body)

/** The pass's working-hours rule for reviews: in hours nothing changes; off hours no person is asked to review, and a fixed change request the rule dismisses is dismissed. */
export type ReviewHours = { working: true } | { working: false; dismisses: (review: { login: string; body: string; submittedAt: number | null }) => boolean }
export const IN_HOURS: ReviewHours = { working: true }
export type Who = { me: string; reviewBot: string; now: number; reviewHours: ReviewHours }
export const reviewBotLoginOf = (bot: string): string => bot.replace(/\[bot\]$/, "")
export const rereviewOwedByOf = (changesRequestedAtOlderHeadBy: readonly string[], requestedReviewers: readonly string[], who: Pick<Who, "me" | "reviewBot">): string[] =>
  changesRequestedAtOlderHeadBy.filter((login) => !requestedReviewers.includes(login) && login !== reviewBotLoginOf(who.reviewBot) && login !== who.me)

export type VerdictState = "APPROVED" | "CHANGES_REQUESTED"
export type MyVerdict = { head: Head; state: VerdictState }
export type MyReview = { head: Head; state: VerdictState | "COMMENTED" }
export const myLastReviewOf = (gh: GitHubFacts): MyReview | null => {
  if (gh.myLastReviewAt === null) return null
  if (gh.myLastVerdict === null) return { head: gh.myLastReviewAt, state: "COMMENTED" }
  return gh.myLastVerdict
}

const PULL_FIELDS = `
  id number title url createdAt author { login } headRefOid headRefName baseRefName baseRefOid baseRef { target { oid } } isDraft isCrossRepository mergeable reviewDecision
  autoMergeRequest { enabledAt mergeMethod }
  mergeQueueEntry { position }
  queueEvents: timelineItems(last: 1, itemTypes: [ADDED_TO_MERGE_QUEUE_EVENT, REMOVED_FROM_MERGE_QUEUE_EVENT]) {
    nodes { __typename ... on RemovedFromMergeQueueEvent { id createdAt reason } }
  }
  reviewRequestEvents: timelineItems(last: 100, itemTypes: [REVIEW_REQUESTED_EVENT]) {
    pageInfo { hasPreviousPage startCursor }
    nodes { ... on ReviewRequestedEvent { id createdAt actor { login } requestedReviewer { ... on User { login } } } }
  }
  labels(first: 20) { pageInfo { hasNextPage endCursor } nodes { name } }
  reviewRequests(first: 20) { pageInfo { hasNextPage endCursor } nodes { requestedReviewer { ... on User { login } } } }
  commits(last: 1) { nodes { commit { committedDate statusCheckRollup { state checks: contexts(first: 100) { pageInfo { hasNextPage } nodes { __typename ... on CheckRun { name status conclusion startedAt } ... on StatusContext { context state } } } } author { user { login } } } } }
  myReviews: reviews(author: $me, last: 1) { nodes { commit { oid } submittedAt } }
  myVerdicts: reviews(author: $me, states: [APPROVED, CHANGES_REQUESTED], last: 1) { nodes { commit { oid } state } }
  botReviews: reviews(author: $bot, last: 1) { nodes { commit { oid } } }
  latestReviews(first: 100) { pageInfo { hasNextPage endCursor } nodes { id author { login } state body commit { oid } submittedAt } }
  reviewHistory: reviews(last: 100) { pageInfo { hasPreviousPage startCursor } nodes { id author { __typename login } authorAssociation state body submittedAt commit { oid } } }
  comments(last: 100) { pageInfo { hasPreviousPage startCursor } nodes { id author { __typename login } body createdAt } }
  reviewThreads(first: 100) { pageInfo { hasNextPage endCursor } nodes {
    id isResolved
    opening: comments(first: 1) { nodes { author { __typename login } body path line pullRequestReview { state } } }
    latest:  comments(last: 1)  { nodes { id author { __typename login } } }
  } }`

export const pullAlias = (number: number): string => `pr${number}`
export const pullsQueryOf = (numbers: readonly number[]): string => `
  query($owner: String!, $name: String!, $me: String!, $bot: String!) {
    rateLimit { cost remaining limit resetAt }
    repository(owner: $owner, name: $name) {
      ${numbers.map((number) => `${pullAlias(number)}: pullRequest(number: ${number}) { ${PULL_FIELDS} }`).join("\n      ")}
    }
  }`

export const LIST_QUERY = `
  query($owner: String!, $name: String!, $first: Int!, $after: String) {
    rateLimit { cost remaining limit resetAt }
    repository(owner: $owner, name: $name) {
      pullRequests(states: OPEN, first: $first, after: $after, orderBy: { field: UPDATED_AT, direction: DESC }) {
        pageInfo { hasNextPage endCursor }
        nodes { id number updatedAt headRefOid baseRefOid mergeable mergeQueueEntry { position } autoMergeRequest { enabledAt } commits(last: 1) { nodes { commit { statusCheckRollup { state } } } } }
      }
    }
  }`

export type ListedPull = {
  number: number; updatedAt: string; headRefOid: string; baseRefOid: string; mergeable: string
  mergeQueueEntry: { position: number } | null
  autoMergeRequest: { enabledAt: string } | null
  commits: { nodes: { commit: { statusCheckRollup: { state: string } | null } }[] }
}

export const NESTED_QUERY = `
  query($owner: String!, $name: String!, $number: Int!, $commentsBefore: String, $eventsBefore: String,
    $requestsAfter: String, $reviewsAfter: String, $historyBefore: String, $threadsAfter: String, $labelsAfter: String,
    $withComments: Boolean!, $withEvents: Boolean!, $withRequests: Boolean!, $withReviews: Boolean!, $withHistory: Boolean!, $withThreads: Boolean!, $withLabels: Boolean!) {
    rateLimit { cost remaining limit resetAt }
    repository(owner: $owner, name: $name) {
      pullRequest(number: $number) {
        number headRefOid
        comments(last: 100, before: $commentsBefore) @include(if: $withComments) {
          pageInfo { hasPreviousPage startCursor }
          nodes { id author { __typename login } body createdAt }
        }
        reviewRequestEvents: timelineItems(last: 100, before: $eventsBefore, itemTypes: [REVIEW_REQUESTED_EVENT]) @include(if: $withEvents) {
          pageInfo { hasPreviousPage startCursor }
          nodes { ... on ReviewRequestedEvent { id createdAt actor { login } requestedReviewer { ... on User { login } } } }
        }
        reviewRequests(first: 20, after: $requestsAfter) @include(if: $withRequests) {
          pageInfo { hasNextPage endCursor }
          nodes { requestedReviewer { ... on User { login } } }
        }
        latestReviews(first: 100, after: $reviewsAfter) @include(if: $withReviews) {
          pageInfo { hasNextPage endCursor }
          nodes { id author { login } state body commit { oid } submittedAt }
        }
        reviewHistory: reviews(last: 100, before: $historyBefore) @include(if: $withHistory) {
          pageInfo { hasPreviousPage startCursor }
          nodes { id author { __typename login } authorAssociation state body submittedAt commit { oid } }
        }
        reviewThreads(first: 100, after: $threadsAfter) @include(if: $withThreads) {
          pageInfo { hasNextPage endCursor }
          nodes {
            id isResolved
            opening: comments(first: 1) { nodes { author { __typename login } body path line pullRequestReview { state } } }
            latest: comments(last: 1) { nodes { id author { __typename login } } }
          }
        }
        labels(first: 20, after: $labelsAfter) @include(if: $withLabels) {
          pageInfo { hasNextPage endCursor }
          nodes { name }
        }
      }
    }
  }`

export type PullNode = {
  number: number; title: string; url: string; createdAt: string; author: { login: string }; headRefOid: string; headRefName: string; baseRefName: string; baseRefOid: string
  baseRef: { target: { oid: string } } | null
  isDraft: boolean; isCrossRepository: boolean; mergeable: "MERGEABLE" | "CONFLICTING" | "UNKNOWN"
  reviewDecision: "APPROVED" | "CHANGES_REQUESTED" | "REVIEW_REQUIRED" | null
  autoMergeRequest: { enabledAt: string; mergeMethod: string } | null
  mergeQueueEntry: { position: number } | null
  queueEvents: { nodes: QueueEvent[] }
  reviewRequestEvents: { pageInfo: BackwardPage; nodes: ReviewRequestEvent[] }
  labels: { pageInfo: ForwardPage; nodes: { name: string }[] }
  reviewRequests: { pageInfo: ForwardPage; nodes: { requestedReviewer: { login?: string } | null }[] }
  commits: { nodes: { commit: { committedDate: string; statusCheckRollup: Rollup | null; author: { user: { login: string } | null } } }[] }
  myReviews: { nodes: { commit: { oid: string } | null; submittedAt: string | null }[] }
  myVerdicts: { nodes: { commit: { oid: string } | null; state: VerdictState }[] }
  botReviews: { nodes: { commit: { oid: string } | null }[] }
  latestReviews: { pageInfo: ForwardPage; nodes: { id: string; author: { login: string } | null; state: ReviewState; body?: string | null; commit: { oid: string } | null; submittedAt: string | null }[] }
  reviewHistory: { pageInfo: BackwardPage; nodes: HistoryReview[] }
  comments: { pageInfo: BackwardPage; nodes: { id: string; author: { __typename: string; login: string }; body: string; createdAt: string }[] }
  reviewThreads: { pageInfo: ForwardPage; nodes: ThreadNode[] }
}
export type HistoryReview = { id: string; author: { __typename: string; login: string } | null; authorAssociation: string; state: ReviewState; body: string; submittedAt: string | null; commit: { oid: string } | null }
/** Who may ask for work through an approval: someone with a hand in the repository. */
const INSIDERS: ReadonlySet<string> = new Set(["OWNER", "MEMBER", "COLLABORATOR"])
type ThreadNode = {
  id: string
  isResolved: boolean
  opening: { nodes: { author: { __typename: string; login: string }; body: string; path: string; line: number | null; pullRequestReview: { state: ReviewState } | null }[] }
  latest: { nodes: { id: string; author: { __typename: string; login: string } }[] }
}
type ReviewRequestEvent = { id: string; createdAt: string; actor: { login: string } | null; requestedReviewer: { login?: string } | null }
type RollupState = "SUCCESS" | "FAILURE" | "ERROR" | "PENDING" | "EXPECTED"
type RollupCheck = { __typename: "CheckRun"; name: string; status: string; conclusion: string | null; startedAt: string | null } | { __typename: "StatusContext"; context: string; state: RollupState }
type Rollup = { state: RollupState; checks: { pageInfo: { hasNextPage: boolean }; nodes: RollupCheck[] } }
const isRead = (check: CheckRead | undefined): check is CheckRead => check !== undefined
const isGreen = (check: CheckRead) => check.state === "passing" || check.state === "skipped"
const isReviewBotCheck = (check: CheckRead) => check.name === REVIEW_BOT_CHECK
const NO_ROLLUP = { isCiFailing: false, isCiGreen: false, isCiDoneAndGreen: true, isReviewBotRunning: false, passedChecks: [] }
// shortcut: past one page of checks, or on a check this station cannot read, CI falls back to GitHub's rollup, which a superseded failed run still holds at FAILURE; page the checks if a PR outgrows 100.
const ciFactsOf = (rollup: Rollup | null, dispatched: Dispatched) => {
  const read = rollup?.checks.nodes.map(checkStateOf) ?? []
  const runs = dispatched.kind === "read" ? dispatched.nodes.map(checkStateOf).filter(isRead) : []
  const latest = latestByName([...read.filter(isRead), ...runs])
  const ciGap = ciGapOf(dispatched, latest)
  const isKnown = dispatched.kind !== "unknown"
  if (rollup === null && runs.length === 0) return { ...NO_ROLLUP, isCiDoneAndGreen: isKnown, ciGap }
  const isReviewBotRunning = latest.filter(isReviewBotCheck).some((check) => check.state === "pending")
  const passedChecks = latest.filter((check) => check.state === "passing").map((check) => check.name)
  if (rollup !== null && (rollup.checks.pageInfo.hasNextPage || !read.every(isRead))) {
    const latestRuns = latestByName(runs)
    const isGreenSoFar = isKnown && rollup.state === "SUCCESS" && latestRuns.every(isGreen)
    return { isCiFailing: rollup.state === "FAILURE" || rollup.state === "ERROR" || latestRuns.some((check) => check.state === "failing"), isCiGreen: isGreenSoFar, isCiDoneAndGreen: isGreenSoFar, isReviewBotRunning, passedChecks, ciGap }
  }
  return {
    isCiFailing: latest.some((check) => check.state === "failing"),
    isCiGreen: isKnown && latest.every(isGreen),
    isCiDoneAndGreen: isKnown && latest.filter((check) => !isReviewBotCheck(check)).every(isGreen),
    isReviewBotRunning,
    passedChecks,
    ciGap,
  }
}
type QueueEvent = { __typename: "AddedToMergeQueueEvent" } | { __typename: "RemovedFromMergeQueueEvent"; id: string; createdAt: string; reason: string | null }

/** The standalone comments at the PR's head that may ask its author for work, with what they say. */
export const standaloneCommentsOf = (node: PullNode, who: Who) => {
  const commit = node.commits.nodes[0]?.commit
  const committedAt = commit === undefined ? who.now : Date.parse(commit.committedDate)
  return node.comments.nodes.filter(isStandaloneReviewCommentAtHead(node.author.login, who, committedAt)).map((comment) => ({ id: comment.id, by: comment.author.login, byBot: isBot(comment.author), body: comment.body }))
}

export const factsOf = (node: PullNode, who: Who, dispatched: Dispatched): GitHubFacts => {
  if (node.comments.pageInfo.hasPreviousPage) throw new Error(`PR #${node.number} has an incomplete comments identity window`)
  if (node.reviewRequestEvents.pageInfo.hasPreviousPage || node.reviewRequests.pageInfo.hasNextPage) throw new Error(`PR #${node.number} has an incomplete review request identity window`)
  if (node.latestReviews.pageInfo.hasNextPage) throw new Error(`PR #${node.number} has an incomplete review identity window`)
  if (node.reviewHistory.pageInfo.hasPreviousPage) throw new Error(`PR #${node.number} has an incomplete review history window`)
  if (node.labels.pageInfo.hasNextPage) throw new Error(`PR #${node.number} has an incomplete label window`)
  if (node.reviewThreads.pageInfo.hasNextPage) throw new Error(`PR #${node.number} has an incomplete thread identity window`)
  if (node.reviewThreads.nodes.some((thread) => thread.id === "" || (!thread.isResolved && !thread.latest.nodes[0]?.id))) throw new Error(`PR #${node.number} has a missing thread identity`)
  const commit = node.commits.nodes[0]?.commit
  const committedAt = commit === undefined ? who.now : Date.parse(commit.committedDate)
  const isMyNudge = (comment: { author: { login: string }; body: string }) => comment.author.login === who.me && comment.body.includes(`@${reviewBotLoginOf(who.reviewBot)}`) && !isResolveAsk(comment.body)
  const myLastNudge = node.comments.nodes.filter(isMyNudge).at(-1)
  const botCommentsAtHead = node.comments.nodes.filter((comment) => comment.author.login === reviewBotLoginOf(who.reviewBot) && Date.parse(comment.createdAt) > committedAt)
  const botLastComment = botCommentsAtHead.at(-1)
  const isAnsweredAtHead = (nudge: Comment) => botLastComment !== undefined && Date.parse(botLastComment.createdAt) > Date.parse(nudge.createdAt)
  const firstReplyTo = (ask: Comment) => botCommentsAtHead.find((comment) => Date.parse(comment.createdAt) > Date.parse(ask.createdAt))
  const isMyAsk = (comment: Comment) => comment.author.login === who.me && !isResolveAsk(comment.body) && (isMyNudge(comment) || REVIEW_BOT_MENTION.test(comment.body))
  const answers = [...new Map(node.comments.nodes.filter(isMyAsk).flatMap((ask) => firstReplyTo(ask) ?? []).map((reply) => [reply.id, reply])).values()]
  const isAnswerFailed = (nudge: Comment) => replyOf(firstReplyTo(nudge)?.body ?? "") !== "answered"
  const failedAnswers = answers.filter((answer) => replyOf(answer.body) === "failed")
  const lastFailure = failedAnswers.at(-1)
  const opinions = latestOpinionsOf(node.reviewHistory.nodes)
  const changeRequests = opinions.filter((review) => review.state === "CHANGES_REQUESTED")
  const isAtHead = (review: HistoryReview) => review.commit?.oid === node.headRefOid
  const changeRequestsAtHead = changeRequests.filter(isAtHead)
  const commentedReviewsAtHead = node.reviewHistory.nodes.filter((review, index) =>
    owesCommentedReview(seenReviewOf(review), node.headRefOid, node.author.login, who.me) && !hasLaterVerdictAtHead(node.reviewHistory.nodes.slice(index + 1), review))
  const botLatest = node.reviewHistory.nodes.filter((review) => review.author?.login === reviewBotLoginOf(who.reviewBot)).at(-1)
  const approvals = opinions.filter((review) => review.state === "APPROVED" && review.author !== null && review.author.login !== node.author.login && !isBot(review.author) && INSIDERS.has(review.authorAssociation))
  if ([...changeRequestsAtHead, ...commentedReviewsAtHead, ...approvals].some((review) => !review.id)) throw new Error(`PR #${node.number} has a missing review identity`)
  const queue = queueOf(node, commit?.committedDate)
  const changesRequestedAtOlderHeadBy = changeRequests.filter((review) => !isAtHead(review)).flatMap((review) => loginOf(review.author))
  const requestedReviewers = node.reviewRequests.nodes.flatMap((request) => loginOf(request.requestedReviewer))
  const offHoursDismissals = offHoursDismissalsOf(changeRequests.filter((review) => !isAtHead(review)), who)
  if (queue.kind === "removed" && !queue.id) throw new Error(`PR #${node.number} has a missing merge queue event identity`)
  const submittedAt = node.myReviews.nodes[0]?.submittedAt
  const lastHeld = node.comments.nodes.filter((comment) => comment.author.login === who.me && isHeldNotice(comment.body)).at(-1)
  const reviewAsks: ReviewAsk[] = [
    ...node.comments.nodes.filter(isRelevantRereviewComment(node.author.login, who.me)).map((comment) => ({ id: comment.id, createdAt: Date.parse(comment.createdAt), kind: "comment" as const })),
    ...node.reviewRequestEvents.nodes.filter((event) => event.actor?.login === node.author.login && event.requestedReviewer?.login === who.me).map((event) => ({ id: event.id, createdAt: Date.parse(event.createdAt), kind: "requested" as const })),
  ]
  const standaloneReviewCommentsAtHead = standaloneCommentsOf(node, who).map((comment) => ({ id: comment.id, by: comment.by, byBot: comment.byBot, firstLine: firstLineOf(comment.body), triage: UNTRIAGED }))
  if (reviewAsks.some((ask) => !ask.id || !Number.isFinite(ask.createdAt))) throw new Error(`PR #${node.number} has a missing review ask identity`)
  if (standaloneReviewCommentsAtHead.some((comment) => !comment.id || !comment.by)) throw new Error(`PR #${node.number} has a missing standalone comment identity`)
  if (submittedAt != null && !Number.isFinite(Date.parse(submittedAt))) throw new Error(`PR #${node.number} has an invalid review submission time`)
  return {
    number: node.number, title: node.title, url: node.url, author: node.author.login, head: node.headRefOid,
    headRef: node.headRefName, baseRef: node.baseRefName, baseHead: node.baseRef?.target.oid ?? node.baseRefOid,
    openedAt: Date.parse(node.createdAt),
    openedAgeMs: who.now - Date.parse(node.createdAt),
    isDraft: node.isDraft, isMerged: false, isCrossRepository: node.isCrossRepository,
    isAdr: node.labels.nodes.some((label) => label.name === "adr"),
    isBlockedLabel: node.labels.nodes.some((label) => label.name === BLOCKED_LABEL),
    promoteFrom: null, promoteOccurrence: null,
    hasConflicts: node.mergeable === "CONFLICTING",
    ...ciFactsOf(commit?.statusCheckRollup ?? null, dispatched),
    hasChangesRequested: changeRequestsAtHead.length > 0,
    changesRequestedAtHeadBy: changeRequestsAtHead.flatMap((review) => loginOf(review.author)),
    changeRequestsAtHead: changeRequestsAtHead.map(reviewAtHeadOf),
    standaloneReviewCommentsAtHead,
    commentedReviewsAtHead: commentedReviewsAtHead.map(reviewAtHeadOf),
    approvals: approvals.map((review) => ({ id: review.id, by: review.author?.login ?? "", body: review.body, head: review.commit?.oid ?? null })),
    changesRequestedAtOlderHeadBy,
    reviewAsks,
    heldReplyAsks: lastHeld === undefined ? [] : reviewAsks.filter((ask) => ask.createdAt > Date.parse(lastHeld.createdAt)),
    approvalsShort: node.reviewDecision === "REVIEW_REQUIRED" ? 1 : 0,
    requestedReviewers,
    rereviewOwedBy: who.reviewHours.working ? rereviewOwedByOf(changesRequestedAtOlderHeadBy, requestedReviewers, who) : [],
    offHoursDismissals,
    lastCommitBy: commit?.author.user?.login ?? "",
    myLastReviewAt: node.myReviews.nodes[0]?.commit?.oid ?? null,
    myLastReviewSubmittedAt: submittedAt == null ? null : Date.parse(submittedAt),
    authoredReviews: node.latestReviews.nodes.filter((review) => review.author?.login === who.me).map((review) => ({ id: review.id, head: review.commit?.oid ?? null, state: review.state, body: review.body ?? null })),
    authoredComments: node.comments.nodes.filter((comment) => comment.author.login === who.me).map((comment) => ({ id: comment.id, body: comment.body })),
    previewComments: node.comments.nodes.filter((comment) => isBot(comment.author) && eventOf(comment.body) !== null).map((comment) => ({ id: comment.id, body: comment.body, at: Date.parse(comment.createdAt) })),
    myLastVerdict: myVerdictOf(node.myVerdicts.nodes[0]),
    isApproved: node.reviewDecision === "APPROVED",
    isAutoMergeOn: node.autoMergeRequest !== null,
    autoMergeMethod: node.autoMergeRequest === null ? null : mergeMethodOf(node.autoMergeRequest.mergeMethod),
    isQueued: queue.kind === "queued",
    dequeued: queue.kind === "removed" ? { id: queue.id, reason: queue.reason, at: queue.at } : null,
    queue,
    headAgeMs: who.now - committedAt,
    reviewBotReviewedAt: node.botReviews.nodes[0]?.commit?.oid ?? null,
    reviewBotVerdictAtHead: botLatest !== undefined && isAtHead(botLatest) ? botLatest.state : null,
    hasNudgedThisHead: myLastNudge !== undefined && (Date.parse(myLastNudge.createdAt) > committedAt || isAnsweredAtHead(myLastNudge)) && !isAnswerFailed(myLastNudge),
    reviewBotNudge: {
      failures: failedAnswers.length,
      sinceLastFailureMs: lastFailure === undefined ? null : who.now - Date.parse(lastFailure.createdAt),
      isRateLimited: answers.some((answer) => replyOf(answer.body) === "rateLimited"),
      isResolved: node.comments.nodes.some((comment) => comment.author.login === who.me && Date.parse(comment.createdAt) > committedAt && isResolveAsk(comment.body)),
    },
    reviewClaim: claimOf(node.comments.nodes, node.headRefOid, who.now, node.latestReviews.nodes),
    isRereviewAsked: node.comments.nodes.some(isRereviewAskOf(node.author.login, who.me, node.myReviews.nodes[0]?.submittedAt ?? EPOCH)),
    isRereviewAskedSinceHeld: isRereviewAskedSinceHeld(node.comments.nodes, node.author.login, who.me),
    threads: node.reviewThreads.nodes.map(threadOf),
  }
}

export const CLAIM_TTL_MS = 24 * 3_600_000
const MARKER = /<!--\s*([a-z0-9_-]+):(claim|close|held)\s+head=([0-9a-f]{40})\s*-->/i
export const claimMarker = (agent: string, head: Head) => `<!-- ${agent}:claim head=${head} -->`
export const closeMarker = (agent: string, head: Head) => `<!-- ${agent}:close head=${head} -->`
export const heldMarker = (agent: string, head: Head) => `<!-- ${agent}:held head=${head} -->`
const isHeldNotice = (body: string) => MARKER.exec(body)?.[2] === "held"

type Comment = PullNode["comments"]["nodes"][number]
type LatestReview = PullNode["latestReviews"]["nodes"][number]
const claimOf = (comments: Comment[], head: Head, now: number, reviews: LatestReview[]): Claim | null => {
  const claim = comments.reduce<Claim | null>((standing, comment) => {
    const marker = MARKER.exec(comment.body)
    if (marker === null || marker[2] === "held" || marker[3]!.toLowerCase() !== head.toLowerCase()) return standing
    if (marker[2] === "close") return standing !== null && standing.agent === marker[1] ? null : standing
    const createdAt = Date.parse(comment.createdAt)
    return { agent: marker[1]!, by: comment.author.login, createdAt, ageMs: now - createdAt }
  }, null)
  return claim !== null && reviews.some(isReviewAnswering(claim, head)) ? null : claim
}
const isReviewAnswering = (claim: Claim, head: Head) => (review: LatestReview) =>
  review.commit?.oid === head && loginOf(review.author).includes(claim.by) && Date.parse(review.submittedAt ?? EPOCH) > claim.createdAt

const REREVIEW = /\bre-?review\b|\banother round\b|\breview again\b/i
const EPOCH = "1970-01-01T00:00:00Z"
const isRelevantRereviewComment = (author: string, me: string) => {
  const mentionsMe = new RegExp(`@${me}\\b`, "i")
  return (comment: Comment) => comment.author.login === author && mentionsMe.test(comment.body) && REREVIEW.test(comment.body)
}
const HTML_COMMENTS = /<!--[\s\S]*?-->/g
const isAgentNote = (body: string) => MARKER.test(body) || body.replace(HTML_COMMENTS, "").trim() === ""
/** A GitHub bot account: GraphQL names it without the `[bot]` REST adds, so it is known by its type or by that suffix. */
export const isBot = (author: { __typename?: string; login: string } | null) => author !== null && (author.__typename === "Bot" || author.login.endsWith("[bot]"))
export const isReviewFeedbackComment = (reviewBot: string) => (comment: Pick<Comment, "author" | "body">) =>
  (!isBot(comment.author) || comment.author.login === reviewBotLoginOf(reviewBot)) && !isAgentNote(comment.body)
const isStandaloneReviewCommentAtHead = (author: string, who: Pick<Who, "me" | "reviewBot">, committedAt: number) => {
  const isFeedback = isReviewFeedbackComment(who.reviewBot)
  return (comment: Comment) => comment.author.login !== who.me && comment.author.login !== author && Date.parse(comment.createdAt) > committedAt && isFeedback(comment)
}
const isRereviewAskOf = (author: string, me: string, myLastReviewedAt: string) => {
  const relevant = isRelevantRereviewComment(author, me)
  const reviewedAt = Date.parse(myLastReviewedAt)
  return (comment: Comment) => relevant(comment) && Date.parse(comment.createdAt) > reviewedAt
}

const isRereviewAskedSinceHeld = (comments: Comment[], author: string, me: string) => {
  const lastHeld = comments.filter((comment) => comment.author.login === me && isHeldNotice(comment.body)).at(-1)
  return lastHeld !== undefined && comments.some(isRereviewAskOf(author, me, lastHeld.createdAt))
}

const MARKUP = /<!--[\s\S]*?-->|<[^>]+>|\*\*|!?\[|\]\([^)]*\)/g
const FIRST_LINE_LENGTH = 140
/** A body's first line of words, with GitHub's markup taken off. */
const firstLineOf = (body: string): string => (body.replace(MARKUP, "").split("\n").map((line) => line.trim().replace(/\s+/g, " ")).find((line) => line !== "") ?? "").slice(0, FIRST_LINE_LENGTH)
const whereOf = (comment: { path: string; line: number | null }): string => (comment.line === null ? comment.path : `${comment.path}:${comment.line}`)
const reviewAtHeadOf = (review: HistoryReview): ReviewAtHead => ({ id: review.id, by: review.author?.login ?? "", byBot: isBot(review.author), firstLine: firstLineOf(review.body) })

const threadOf = (node: ThreadNode): Thread => {
  const opening = node.opening.nodes[0]
  const latest = node.latest.nodes[0]
  return {
    id: node.id,
    lastId: latest?.id ?? "",
    isResolved: node.isResolved,
    openedBy: opening?.author.login ?? "",
    openedByBot: opening !== undefined && isBot(opening.author),
    openedIn: opening?.pullRequestReview?.state ?? "COMMENTED",
    severity: severityOf(opening?.body ?? ""),
    lastBy: latest?.author.login ?? "",
    lastByBot: latest !== undefined && isBot(latest.author),
    where: opening === undefined ? "" : whereOf(opening),
    firstLine: firstLineOf(opening?.body ?? ""),
  }
}

const OPINIONS: ReadonlySet<ReviewState> = new Set(["APPROVED", "CHANGES_REQUESTED", "DISMISSED"])
const latestOpinionsOf = (reviews: readonly HistoryReview[]): HistoryReview[] =>
  [...new Map(reviews.filter((review) => OPINIONS.has(review.state)).map((review) => [review.author?.login ?? review.id, review])).values()]
const seenReviewOf = (review: HistoryReview): SeenReview => ({ state: review.state, head: review.commit?.oid ?? null, by: review.author?.login ?? "", byBot: isBot(review.author), body: review.body })
const BLOCKING_BADGE = /\bP[12](?: Badge|-)/
export const owesCommentedReview = (review: SeenReview, head: Head, author: string, me: string): boolean =>
  review.state === "COMMENTED" && review.head === head && review.body.trim() !== "" && review.by !== me && review.by !== author && (!review.byBot || BLOCKING_BADGE.test(review.body))
const VERDICTS: ReadonlySet<ReviewState> = new Set(["APPROVED", "CHANGES_REQUESTED"])
const hasLaterVerdictAtHead = (later: readonly HistoryReview[], review: HistoryReview): boolean =>
  later.some((next) => VERDICTS.has(next.state) && next.author?.login === review.author?.login && next.commit?.oid === review.commit?.oid)

const severityOf = (body: string): Severity => {
  const badge = /\bP([123])(?: Badge|-)/.exec(body)
  return badge === null ? null : (`P${badge[1]}` as Severity)
}

const offHoursDismissalsOf = (fixed: readonly HistoryReview[], who: Who): ChangeRequest[] => {
  const hours = who.reviewHours
  if (hours.working) return []
  return fixed.flatMap((review) => {
    const login = review.author?.login ?? ""
    if (login === "" || login === who.me || login === reviewBotLoginOf(who.reviewBot)) return []
    const submittedAt = review.submittedAt === null ? null : Date.parse(review.submittedAt)
    return hours.dismisses({ login, body: review.body, submittedAt }) ? [{ id: review.id, by: login }] : []
  })
}

const loginOf = (reviewer: { login?: string } | null): string[] => (reviewer?.login ? [reviewer.login] : [])
type VerdictNode = PullNode["myVerdicts"]["nodes"][number]
const myVerdictOf = (node: VerdictNode | undefined): MyVerdict | null => (node === undefined || node.commit === null ? null : { head: node.commit.oid, state: node.state })

const BY_A_PERSON = "manual"
const dequeuedOf = (node: Pick<PullNode, "queueEvents" | "mergeQueueEntry">, committedAt: string | undefined): Dequeued | null => {
  const event = node.queueEvents.nodes[0]
  if (event?.__typename !== "RemovedFromMergeQueueEvent" || node.mergeQueueEntry !== null || committedAt === undefined) return null
  if (event.reason?.toLowerCase() === BY_A_PERSON || event.createdAt <= committedAt) return null
  return { id: event.id, reason: event.reason ?? "merge queue dropped it", at: event.createdAt }
}

const NOT_QUEUED: Queue = { kind: "none" }
const queueOf = (node: Pick<PullNode, "queueEvents" | "mergeQueueEntry">, committedAt: string | undefined): Queue => {
  if (node.mergeQueueEntry !== null) return { kind: "queued", position: node.mergeQueueEntry.position }
  const dequeued = dequeuedOf(node, committedAt)
  return dequeued === null ? NOT_QUEUED : { kind: "removed", ...dequeued }
}

export const mergedFactsOf = (previous: GitHubFacts | undefined, number: number): GitHubFacts => ({
  ...(previous ?? NO_FACTS), number, isMerged: true,
})
export const NO_REVIEW_BOT_NUDGE: ReviewBotNudge = { failures: 0, sinceLastFailureMs: null, isRateLimited: false, isResolved: false }
const NO_FACTS: GitHubFacts = { number: 0, title: "", url: "", author: "", head: "", headRef: "", baseRef: "", baseHead: "", openedAt: 0, openedAgeMs: 0, isDraft: false, isMerged: false, isAdr: false, isBlockedLabel: false, isCrossRepository: false, promoteFrom: null, promoteOccurrence: null, hasConflicts: false, isCiFailing: false, isCiGreen: false, hasChangesRequested: false, changesRequestedAtHeadBy: [], changeRequestsAtHead: [], standaloneReviewCommentsAtHead: [], commentedReviewsAtHead: [], approvals: [], changesRequestedAtOlderHeadBy: [], reviewAsks: [], heldReplyAsks: [], approvalsShort: 0, requestedReviewers: [], rereviewOwedBy: [], offHoursDismissals: [], threads: [], lastCommitBy: "", myLastReviewAt: null, myLastReviewSubmittedAt: null, authoredReviews: [], authoredComments: [], previewComments: [], myLastVerdict: null, isApproved: false, isAutoMergeOn: false, autoMergeMethod: null, isQueued: false, dequeued: null, queue: NOT_QUEUED, headAgeMs: 0, reviewBotReviewedAt: null, reviewBotVerdictAtHead: null, hasNudgedThisHead: false, reviewBotNudge: NO_REVIEW_BOT_NUDGE, isReviewBotRunning: false, isCiDoneAndGreen: false, ciGap: "none", passedChecks: [], reviewClaim: null, isRereviewAsked: false, isRereviewAskedSinceHeld: false }

export const isAwaitingAuthor = (thread: Thread, me: string) =>
  !thread.isResolved && thread.lastBy !== me && !isSideNote(thread) && (!thread.openedByBot || isBlockingBotThread(thread))

const isSideNote = (thread: Thread) => thread.openedIn === "APPROVED"
const isBlockingBotThread = (thread: Thread) => thread.openedIn === "CHANGES_REQUESTED" || thread.severity === "P1" || thread.severity === "P2"

export const commentedBy = (gh: Pick<GitHubFacts, "commentedReviewsAtHead">): string[] => [...new Set(gh.commentedReviewsAtHead.map((review) => review.by))]

export const threadsAwaitingAuthor = (gh: GitHubFacts, me: string) => gh.threads.filter((thread) => isAwaitingAuthor(thread, me))

export const short = (head: Head) => head.slice(0, 7)
export const isReadyToLand = (gh: GitHubFacts) => gh.isApproved && gh.isCiGreen && !gh.hasConflicts && gh.dequeued === null && !isStacked(gh)
export const isStacked = (gh: Pick<GitHubFacts, "baseRef" | "promoteFrom">) => gh.baseRef !== "main" || gh.promoteFrom !== null
