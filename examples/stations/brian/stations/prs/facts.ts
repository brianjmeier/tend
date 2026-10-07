
export type Head = string

export type Severity = "P1" | "P2" | "P3" | null
export type ReviewState = "APPROVED" | "CHANGES_REQUESTED" | "COMMENTED" | "DISMISSED" | "PENDING"
export type Thread = { id: string; lastComment: { id: string; updatedAt: string } | null; isResolved: boolean; openedBy: string; openedByBot: boolean; openedIn: ReviewState; severity: Severity; lastBy: string }
export type Claim = { agent: string; by: string; createdAt: number; ageMs: number }

export type GitHubFacts = {
  number: number; title: string; url: string; author: string; head: Head; headRef: string; baseRef: string
  baseHead: Head
  openedAt: number
  isDraft: boolean; isMerged: boolean; isAdr: boolean; isCrossRepository: boolean
  promoteFrom: number | null
  hasConflicts: boolean; isCiFailing: boolean; isCiGreen: boolean
  threads: Thread[]
  reviewFeedback: string[]
  hasChangesRequested: boolean
  changesRequestedAtHeadBy: string[]; changesRequestedAtOlderHeadBy: string[]
  requestedReviewers: string[]
  rereviewOwedBy: string[]
  approvalsShort: number
  lastCommitBy: string
  myLastReviewAt: Head | null
  myLastVerdict: MyVerdict | null
  isApproved: boolean
  isAutoMergeOn: boolean
  isQueued: boolean
  dequeuedReason: string | null
  queue: Queue
  headAgeMs: number
  reviewBotReviewedAt: Head | null
  hasNudgedThisHead: boolean
  reviewClaim: Claim | null
  isRereviewAsked: boolean
  isRereviewAskedSinceHeld: boolean
}

export type Queue = { kind: "none" } | { kind: "queued"; position: number } | { kind: "removed"; reason: string }

export type Who = { me: string; reviewBot: string; now: number }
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

export const PULLS_QUERY = `
  query($owner: String!, $name: String!, $me: String!, $bot: String!, $after: String, $withClosed: Boolean!) {
    rateLimit { cost remaining limit resetAt }
    repository(owner: $owner, name: $name) {
      closed: pullRequests(states: CLOSED, first: 25, orderBy: { field: UPDATED_AT, direction: DESC }) @include(if: $withClosed) {
        nodes { number title url isDraft closedAt author { login } }
      }
      pullRequests(states: OPEN, first: 25, after: $after, orderBy: { field: UPDATED_AT, direction: DESC }) {
        pageInfo { hasNextPage endCursor }
        nodes {
          number title url createdAt author { login } headRefOid headRefName baseRefName baseRefOid baseRef { target { oid } } isDraft isCrossRepository mergeable reviewDecision
          autoMergeRequest { enabledAt }
          mergeQueueEntry { position }
          queueEvents: timelineItems(last: 1, itemTypes: [ADDED_TO_MERGE_QUEUE_EVENT, REMOVED_FROM_MERGE_QUEUE_EVENT]) {
            nodes { __typename ... on RemovedFromMergeQueueEvent { createdAt reason } }
          }
          labels(first: 20) { pageInfo { hasNextPage } nodes { name } }
          reviewRequests(first: 20) { nodes { requestedReviewer { ... on User { login } } } }
          commits(last: 1) { nodes { commit { committedDate statusCheckRollup { state } author { user { login } } } } }
          myReviews: reviews(author: $me, last: 1) { nodes { commit { oid } submittedAt } }
          myVerdicts: reviews(author: $me, states: [APPROVED, CHANGES_REQUESTED], last: 1) { nodes { commit { oid } state } }
          botReviews: reviews(author: $bot, last: 1) { nodes { commit { oid } } }
          latestReviews(first: 20) { nodes { author { login } state commit { oid } submittedAt } }
          comments(last: 10) { nodes { author { login } body createdAt } }
          reviewThreads(last: 100) { nodes {
            id isResolved
            opening: comments(first: 1) { nodes { author { __typename login } body pullRequestReview { state } } }
            latest:  comments(last: 1)  { nodes { id updatedAt author { login } } }
          } }
        }
      }
    }
  }`

export type ClosedNode = { number: number; title: string; url: string; isDraft: boolean; closedAt: string | null; author: { login: string } | null }
export type ClosedFacts = { number: number; title: string; url: string; isDraft: boolean; author: string; closedAt: number }
export const closedFactsOf = (node: ClosedNode): ClosedFacts =>
  ({ number: node.number, title: node.title, url: node.url, isDraft: node.isDraft, author: node.author?.login ?? "", closedAt: node.closedAt === null ? 0 : Date.parse(node.closedAt) })

export type PullNode = {
  number: number; title: string; url: string; createdAt: string; author: { login: string }; headRefOid: string; headRefName: string; baseRefName: string; baseRefOid: string
  baseRef: { target: { oid: string } } | null
  isDraft: boolean; isCrossRepository: boolean; mergeable: "MERGEABLE" | "CONFLICTING" | "UNKNOWN"
  reviewDecision: "APPROVED" | "CHANGES_REQUESTED" | "REVIEW_REQUIRED" | null
  autoMergeRequest: { enabledAt: string } | null
  mergeQueueEntry: { position: number } | null
  queueEvents: { nodes: QueueEvent[] }
  labels: { pageInfo: { hasNextPage: boolean }; nodes: { name: string }[] }
  reviewRequests: { nodes: { requestedReviewer: { login?: string } | null }[] }
  commits: { nodes: { commit: { committedDate: string; statusCheckRollup: { state: RollupState } | null; author: { user: { login: string } | null } } }[] }
  myReviews: { nodes: { commit: { oid: string } | null; submittedAt: string | null }[] }
  myVerdicts: { nodes: { commit: { oid: string } | null; state: VerdictState }[] }
  botReviews: { nodes: { commit: { oid: string } | null }[] }
  latestReviews: { nodes: { author: { login: string } | null; state: ReviewState; commit: { oid: string } | null; submittedAt: string | null }[] }
  comments: { nodes: { author: { login: string }; body: string; createdAt: string }[] }
  reviewThreads: { nodes: ThreadNode[] }
}
type ThreadNode = {
  id: string
  isResolved: boolean
  opening: { nodes: { author: { __typename: string; login: string }; body: string; pullRequestReview: { state: ReviewState } | null }[] }
  latest: { nodes: { id: string; updatedAt: string; author: { login: string } }[] }
}
type RollupState = "SUCCESS" | "FAILURE" | "ERROR" | "PENDING" | "EXPECTED"
type QueueEvent = { __typename: "AddedToMergeQueueEvent" } | { __typename: "RemovedFromMergeQueueEvent"; createdAt: string; reason: string | null }

export const factsOf = (node: PullNode, who: Who): GitHubFacts => {
  const commit = node.commits.nodes[0]?.commit
  const committedAt = commit === undefined ? who.now : Date.parse(commit.committedDate)
  const isMyNudge = (comment: { author: { login: string }; body: string }) => comment.author.login === who.me && comment.body.includes(`@${reviewBotLoginOf(who.reviewBot)}`)
  const myLastNudge = node.comments.nodes.filter(isMyNudge).at(-1)
  const rollup = commit?.statusCheckRollup?.state
  const changeRequests = node.latestReviews.nodes.filter((review) => review.state === "CHANGES_REQUESTED")
  const isAtHead = (review: LatestReview) => review.commit?.oid === node.headRefOid
  const changeRequestsAtHead = changeRequests.filter(isAtHead)
  const threads = node.reviewThreads.nodes.map(threadOf)
  const queue = queueOf(node, commit?.committedDate)
  const changesRequestedAtOlderHeadBy = changeRequests.filter((review) => !isAtHead(review)).flatMap((review) => loginOf(review.author))
  const requestedReviewers = node.reviewRequests.nodes.flatMap((request) => loginOf(request.requestedReviewer))
  return {
    number: node.number, title: node.title, url: node.url, author: node.author.login, head: node.headRefOid,
    headRef: node.headRefName, baseRef: node.baseRefName, baseHead: node.baseRef?.target.oid ?? node.baseRefOid,
    openedAt: Date.parse(node.createdAt),
    isDraft: node.isDraft, isMerged: false, isCrossRepository: node.isCrossRepository,
    isAdr: node.labels.pageInfo.hasNextPage || node.labels.nodes.some((label) => label.name === "adr"),
    promoteFrom: null,
    hasConflicts: node.mergeable === "CONFLICTING",
    isCiFailing: rollup === "FAILURE" || rollup === "ERROR",
    isCiGreen: rollup === "SUCCESS",
    hasChangesRequested: changeRequestsAtHead.length > 0,
    changesRequestedAtHeadBy: changeRequestsAtHead.flatMap((review) => loginOf(review.author)),
    changesRequestedAtOlderHeadBy,
    approvalsShort: node.reviewDecision === "REVIEW_REQUIRED" ? 1 : 0,
    requestedReviewers,
    rereviewOwedBy: rereviewOwedByOf(changesRequestedAtOlderHeadBy, requestedReviewers, who),
    lastCommitBy: commit?.author.user?.login ?? "",
    myLastReviewAt: node.myReviews.nodes[0]?.commit?.oid ?? null,
    myLastVerdict: myVerdictOf(node.myVerdicts.nodes[0]),
    isApproved: node.reviewDecision === "APPROVED",
    isAutoMergeOn: node.autoMergeRequest !== null,
    isQueued: queue.kind === "queued",
    dequeuedReason: queue.kind === "removed" ? queue.reason : null,
    queue,
    headAgeMs: who.now - committedAt,
    reviewBotReviewedAt: node.botReviews.nodes[0]?.commit?.oid ?? null,
    hasNudgedThisHead: myLastNudge !== undefined && Date.parse(myLastNudge.createdAt) > committedAt,
    reviewClaim: claimOf(node.comments.nodes, node.headRefOid, who.now, node.latestReviews.nodes),
    isRereviewAsked: node.comments.nodes.some(isRereviewAskOf(node.author.login, who.me, node.myReviews.nodes[0]?.submittedAt ?? EPOCH)),
    isRereviewAskedSinceHeld: isRereviewAskedSinceHeld(node.comments.nodes, node.author.login, who.me),
    threads,
    reviewFeedback: reviewFeedbackOf(threads, changeRequestsAtHead.map((review) => ({ by: review.author?.login ?? "", at: review.submittedAt })), who.me),
  }
}

export const CLAIM_TTL_MS = 24 * 3_600_000
const MARKER = /<!--\s*([a-z0-9_-]+):(claim|close|held)\s+head=([0-9a-f]{40})\s*-->/i
export const claimMarker = (agent: string, head: Head) => `<!-- ${agent}:claim head=${head} -->`
export const closeMarker = (agent: string, head: Head) => `<!-- ${agent}:close head=${head} -->`
export const heldMarker = (agent: string, head: Head) => `<!-- ${agent}:held head=${head} -->`
const isHeldNotice = (body: string) => MARKER.exec(body)?.[2] === "held"

type Comment = { author: { login: string }; body: string; createdAt: string }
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
const isRereviewAskOf = (author: string, me: string, myLastReviewedAt: string) => {
  const mentionsMe = new RegExp(`@${me}\\b`, "i")
  const reviewedAt = Date.parse(myLastReviewedAt)
  return (comment: Comment) => comment.author.login === author && Date.parse(comment.createdAt) > reviewedAt && mentionsMe.test(comment.body) && REREVIEW.test(comment.body)
}

const isRereviewAskedSinceHeld = (comments: Comment[], author: string, me: string) => {
  const lastHeld = comments.filter((comment) => comment.author.login === me && isHeldNotice(comment.body)).at(-1)
  return lastHeld !== undefined && comments.some(isRereviewAskOf(author, me, lastHeld.createdAt))
}

const threadOf = (node: ThreadNode): Thread => {
  const opening = node.opening.nodes[0]
  return {
    id: node.id,
    lastComment: node.latest.nodes[0] === undefined ? null : { id: node.latest.nodes[0].id, updatedAt: node.latest.nodes[0].updatedAt },
    isResolved: node.isResolved,
    openedBy: opening?.author.login ?? "",
    openedByBot: opening?.author.__typename === "Bot",
    openedIn: opening?.pullRequestReview?.state ?? "COMMENTED",
    severity: severityOf(opening?.body ?? ""),
    lastBy: node.latest.nodes[0]?.author.login ?? "",
  }
}

const severityOf = (body: string): Severity => {
  const badge = /\bP([123])(?: Badge|-)/.exec(body)
  return badge === null ? null : (`P${badge[1]}` as Severity)
}

const loginOf = (reviewer: { login?: string } | null): string[] => (reviewer?.login ? [reviewer.login] : [])
type VerdictNode = PullNode["myVerdicts"]["nodes"][number]
const myVerdictOf = (node: VerdictNode | undefined): MyVerdict | null => (node === undefined || node.commit === null ? null : { head: node.commit.oid, state: node.state })

const dequeuedReasonOf = (node: Pick<PullNode, "queueEvents" | "mergeQueueEntry">, committedAt: string | undefined): string | null => {
  const event = node.queueEvents.nodes[0]
  if (event?.__typename !== "RemovedFromMergeQueueEvent" || node.mergeQueueEntry !== null || committedAt === undefined) return null
  const droppedAfterThisHead = event.createdAt > committedAt
  return droppedAfterThisHead ? event.reason ?? "merge queue dropped it" : null
}

const NOT_QUEUED: Queue = { kind: "none" }
const queueOf = (node: Pick<PullNode, "queueEvents" | "mergeQueueEntry">, committedAt: string | undefined): Queue => {
  if (node.mergeQueueEntry !== null) return { kind: "queued", position: node.mergeQueueEntry.position }
  const reason = dequeuedReasonOf(node, committedAt)
  return reason === null ? NOT_QUEUED : { kind: "removed", reason }
}

export const mergedFactsOf = (previous: GitHubFacts | undefined, number: number): GitHubFacts => ({
  ...(previous ?? NO_FACTS), number, isMerged: true,
})
const NO_FACTS: GitHubFacts = { number: 0, title: "", url: "", author: "", head: "", headRef: "", baseRef: "", baseHead: "", openedAt: 0, isDraft: false, isMerged: false, isAdr: false, isCrossRepository: false, promoteFrom: null, hasConflicts: false, isCiFailing: false, isCiGreen: false, hasChangesRequested: false, changesRequestedAtHeadBy: [], changesRequestedAtOlderHeadBy: [], approvalsShort: 0, requestedReviewers: [], rereviewOwedBy: [], threads: [], reviewFeedback: [], lastCommitBy: "", myLastReviewAt: null, myLastVerdict: null, isApproved: false, isAutoMergeOn: false, isQueued: false, dequeuedReason: null, queue: NOT_QUEUED, headAgeMs: 0, reviewBotReviewedAt: null, hasNudgedThisHead: false, reviewClaim: null, isRereviewAsked: false, isRereviewAskedSinceHeld: false }

export const isAwaitingAuthor = (thread: Thread, me: string) =>
  !thread.isResolved && thread.lastBy !== me && !isSideNote(thread) && (!thread.openedByBot || isBlockingBotThread(thread))

const isSideNote = (thread: Thread) => thread.openedIn === "APPROVED"
const isBlockingBotThread = (thread: Thread) => thread.openedIn === "CHANGES_REQUESTED" || thread.severity === "P1" || thread.severity === "P2"

export const threadsAwaitingAuthor = (gh: GitHubFacts, me: string) => gh.threads.filter((thread) => isAwaitingAuthor(thread, me))

export const reviewFeedbackOf = (threads: Thread[], requests: { by: string; at: string | null }[], me: string): string[] => [
  ...requests.map((review) => JSON.stringify(["review", review.by, review.at])),
  ...threads.filter((thread) => isAwaitingAuthor(thread, me)).map((thread) => JSON.stringify(["thread", thread.id, thread.lastComment?.id, thread.lastComment?.updatedAt])),
].sort()

export const short = (head: Head) => head.slice(0, 7)
