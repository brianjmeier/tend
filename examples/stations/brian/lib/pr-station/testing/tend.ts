import type { PrSide } from "../side"
import { UNSPLIT } from "./side"

import { REQUEST_ID_PATTERN } from "tend"
import { agentCaller } from "tend/testing"
import { leaseIoOf, type WorkerLife } from "../lease-io"
import { decodePushLog, withPush, type Actor, type LeaseVerb, type Told } from "../../pr-leases"
const BRIAN: Actor = { kind: "brian" }
import { feedPath, pushLogPath } from "../../lease-paths"
import { keeperOf, type Decision } from "../../pr-keeper"
import { stateRoot } from "../../private-state"
import type { BlockInput, Blocking, GateInput } from "../leases"
import type { RosterEntry } from "../../roster-entry"
import { pullAlias, type HistoryReview, type PullNode } from "../facts"
import type { Io } from "../lanes"
import type { PushedChanges } from "../push-notice"
import { PushFailed, PushRefused, type Onto } from "../push"
import { currentSession, EMPTY_MEMORY, HELD_SECTION, PR_BOARD, type Memory as StoredMemory, type Report, type Session, type Followup } from "../memory"
import { reportInput, type OptionInput } from "../report"
import { reportAction, type ReportCalled, type ReportTend } from "../report-action"
import { begin, complete, emptyLedger } from "../../rules-engine"
import { GitHubRateLimited, makeStore, type Handback, type Sender, type Store } from "../store"
import type { ProgressInput } from "../run-comment"
import { BASE_HEAD, cellsOfPage, seenRows } from "./board"
import { NO_ITEMS } from "../../item-shapes"
import type { CheapModel } from "../../cheap-model"
import { pageOf } from "../page"
import { SELF_REVIEW_APPROVED } from "../policy"
import type { LedgerRecord } from "../../ledger"
import { findOrCreateSession, isNotArchived, SessionGone } from "../../find-or-create-session"
import { CHECKER_UNAVAILABLE, hasMetCheckerOutage } from "../../worker-diagnostics"
import { BY_TICKET_REF, stampTickets } from "../../projects/stamp"
import { renameSession, type Renaming } from "../../session-identity"
import { COMMITS_ONLY_REF, isCommitsOnly } from "../../commits-only"
import { memoryBoard } from "./memory-board"
import { botRoundsPath, botRoundsText, type KeptBotRounds } from "../bot-rounds"
import type { TicketRequestOutcome } from "../filings"
import type { RevisionRequest } from "../../revise-requests"
import { prMonitor, tickStation } from "../checks"
import { NOT_ASKED } from "../head-checks"
import type { PrsDraw } from "../view"
import { sessionOfProvided } from "../../lane-session"
import type { Ref } from "../../lanes/memory"
import type { Speaker } from "../../lanes/lane"
import type { InferActionInput, SessionAwaitAnswer, SessionAwaitInput, SessionRef } from "tend"
import { ALWAYS_WORKING } from "./hours"
import { Refused } from "../github-calls"
import type { Finish, PreviewAsker, PreviewCaller } from "../preview-rounds"
import { DEV, headOf, loginOf, myVerdictStateOf, NOW, type Happened, type HeldFor, type Memory, type Mode, type Pull, type Seen, type WorkerState, type World, type WorldPull } from "./world"

const OLDER_HEAD = "f".repeat(40)
const TURN_ENDS: Record<Exclude<WorkerState, "archived">, Pick<Session, "turnEnd">> = {
  running: {},
  resting: { turnEnd: { kind: "ended" } },
  failed: { turnEnd: { kind: "exited", code: 1 } },
  stopped: { turnEnd: { kind: "interrupted", by: "person" } },
}
const atWork = ({ turnEnd: _turnEnd, ...session }: Session): Session => ({ ...session, running: true })
const MINUTE_MS = 60_000
export const FLAKY_TICKETS = { team: "THE", project: "Flaky tests" }
export const AN_AGENT = "amber-otter"
export const THE_LEAD = "steady-lead"
export const AGENT_SESSION = "sess-amber-otter"
export const LEAD_SESSION = "sess-steady-lead"
/** Who presses: the person, another agent, or the Fixers or Reviewers lead with Brian's hand
 *  speaking in its own voice. */
type Presser = "user" | "agent" | "lead"
const SPEAKERS: Readonly<Record<Presser, Speaker>> = { user: { by: "user" }, agent: { by: "agent", callsign: AN_AGENT, sessionId: AGENT_SESSION, brian: null }, lead: { by: "agent", callsign: THE_LEAD, sessionId: LEAD_SESSION, brian: null } }
const AUTHORITY: Readonly<Record<Presser, "user" | "agent">> = { user: "user", agent: "agent", lead: "user" }
const speakerOf = (caller: Presser): Speaker => SPEAKERS[caller]
const HOUR_MS = 60 * MINUTE_MS

const iso = (ms: number) => new Date(ms).toISOString()

const ROLLUP = { green: "SUCCESS", failing: "FAILURE", running: "PENDING" } as const
const REVIEW_BOT_CHECK_STATE = { pending: "PENDING", failed: "FAILURE", passed: "SUCCESS" } as const
type RollupCheck = NonNullable<PullNode["commits"]["nodes"][number]["commit"]["statusCheckRollup"]>["checks"]["nodes"][number]
const rollupOf = (pull: WorldPull): PullNode["commits"]["nodes"][number]["commit"]["statusCheckRollup"] => {
  const ci = pull.ci ?? "green"
  if (ci === "unknown" && pull.reviewBotCheck === undefined) return null
  const run = (name: string, status: string, conclusion: string | null): RollupCheck => ({ __typename: "CheckRun", name, status, conclusion, startedAt: null })
  const checks: RollupCheck[] = {
    green: [run("build", "COMPLETED", "SUCCESS"), run("test", "COMPLETED", "SUCCESS")],
    failing: [run("build", "COMPLETED", "SUCCESS"), ...(pull.failingChecks ?? ["test"]).map((name) => run(name, "COMPLETED", "FAILURE"))],
    running: [run("build", "COMPLETED", "SUCCESS"), run("test", "IN_PROGRESS", null)],
    unknown: [],
  }[ci]
  const bot: RollupCheck[] = pull.reviewBotCheck === undefined ? [] : [{ __typename: "StatusContext", context: "CodeRabbit", state: REVIEW_BOT_CHECK_STATE[pull.reviewBotCheck] }]
  const states = [...(ci === "unknown" ? [] : [ROLLUP[ci]]), ...bot.map((check) => check.__typename === "StatusContext" ? check.state : "SUCCESS")]
  const state = states.find((each) => each === "FAILURE") ?? states.find((each) => each === "PENDING") ?? "SUCCESS"
  return { state, checks: { pageInfo: { hasNextPage: false }, nodes: [...checks, ...bot] } }
}

export type ReviewConnectionFixture = {
  readonly latestReviews: PullNode["latestReviews"]["nodes"]
  readonly reviews: PullNode["latestReviews"]["nodes"]
}

export type TendFixtureOptions = {
  readonly side?: PrSide
  readonly filesFrom?: Map<string, string>
  readonly reviewConnections?: ReadonlyMap<number, ReviewConnectionFixture>
  readonly cheap?: CheapModel
  readonly workers?: readonly { readonly sessionId: string; readonly slot: string; readonly branch: string; readonly ahead: number }[]
}

const NO_CHEAP_MODEL: CheapModel = { ask: async () => ({ trouble: "no cheap model in this test" }) }

export const batchedPullsOf = (query: string): number[] => [...query.matchAll(/\bpr\d+: pullRequest\(number: (\d+)\)/g)].map((match) => Number(match[1]))

export const graphqlStdoutOf = (argv: readonly string[], nodes: readonly PullNode[]): string => {
  const asked = argv.find((each) => each.startsWith("number="))
  if (asked !== undefined) return JSON.stringify({ data: { repository: { pullRequest: nodes.find((node) => node.number === Number(asked.slice("number=".length))) ?? null } } })
  const batched = batchedPullsOf(argv.find((each) => each.startsWith("query=")) ?? "")
  if (batched.length > 0) return JSON.stringify({ data: { repository: Object.fromEntries(batched.map((number) => [pullAlias(number), nodes.find((node) => node.number === number) ?? null])) } })
  return JSON.stringify({ data: { repository: { pullRequests: { nodes: nodes.map((node) => ({ ...node, updatedAt: JSON.stringify(node) })), pageInfo: { hasNextPage: false, endCursor: null } } } } })
}

export const nodeOf = (pull: WorldPull, world: World, now: number, committedAt: number): PullNode => {
  const dev = world.me ?? DEV
  const bot = world.reviewBot ?? "coderabbitai"
  const author = loginOf(pull.author ?? "reviewer-alpha", dev)
  const head = pull.head ?? headOf(pull.number)
  const fixtureNow = Date.parse(world.now ?? NOW)
  const myReviewedAt = pull.myReviewSubmittedAt ?? committedAt + (pull.myReviewAt === head ? MINUTE_MS : -MINUTE_MS)
  const ci = pull.ci ?? "green"
  const botReviewedAt = pull.reviewBot === "reviewedHead" ? head : pull.reviewBot === "reviewedOlderHead" ? OLDER_HEAD : null
  const headChanges: LatestReview[] = [
    ...changeRequestsOf(pull.changesRequestedBy, head, dev, pull.number),
    ...(pull.changeRequestsAtHead ?? []).map((review) => ({ id: review.id, author: { login: loginOf(review.by, dev) }, state: "CHANGES_REQUESTED" as const, commit: { oid: head }, submittedAt: iso(committedAt + 2 * MINUTE_MS) })),
  ]
  const olderChanges = changeRequestsOf(pull.changesRequestedAtOlderHeadBy, OLDER_HEAD, dev, pull.number)
  const laterReviews: LatestReview[] = [
    ...(pull.reviewBot === "changesRequested" ? [{ id: `${pull.number}-bot-change-${head}`, author: { login: bot }, state: "CHANGES_REQUESTED" as const, commit: { oid: head }, submittedAt: null }] : []),
    ...(pull.myReviewAt === undefined ? [] : [{ id: `${pull.number}-my-review-${pull.myReviewAt}`, author: { login: dev }, state: "COMMENTED" as const, commit: { oid: pull.myReviewAt }, submittedAt: iso(myReviewedAt) }]),
    ...(pull.recordedReviews ?? []).map((review) => ({ id: review.id, author: { login: loginOf(review.by, dev) }, state: review.state, body: review.body, commit: { oid: review.head }, submittedAt: iso(now) })),
    ...claimReviewsOf(pull, head, dev, fixtureNow),
  ]
  const bots = new Set([bot, ...(pull.recordedReviews ?? []).filter((review) => review.isBot === true).map((review) => review.by)])
  const outsiders = new Set((pull.recordedReviews ?? []).filter((review) => review.isOutsider === true).map((review) => loginOf(review.by, dev)))
  return {
    number: pull.number,
    title: pull.title ?? `PR ${pull.number}`,
    url: `https://github.com/${world.repository ?? "acme/repo"}/pull/${pull.number}`,
    createdAt: iso(now - (pull.waitingHours ?? 1) * HOUR_MS),
    author: { login: author },
    headRefOid: head,
    headRefName: pull.branch ?? `${author}/the-${pull.number}`,
    baseRefName: pull.base ?? "main",
    baseRefOid: BASE_HEAD,
    baseRef: { target: { oid: pull.baseHead ?? BASE_HEAD } },
    isDraft: pull.isDraft ?? false,
    isCrossRepository: pull.isCrossRepository ?? false,
    mergeable: pull.hasConflicts ? "CONFLICTING" : "MERGEABLE",
    reviewDecision: (pull.changesRequestedBy ?? []).length > 0 || (pull.changeRequestsAtHead ?? []).length > 0 || (pull.changesRequestedAtOlderHeadBy ?? []).length > 0 || pull.reviewBot === "changesRequested" ? "CHANGES_REQUESTED" : pull.isApproved ? "APPROVED" : pull.isApprovalShort ? "REVIEW_REQUIRED" : null,
    autoMergeRequest: pull.isAutoMergeOn ? { enabledAt: iso(now), mergeMethod: (pull.autoMergeMethod ?? "squash").toUpperCase() } : null,
    mergeQueueEntry: pull.isQueued ? { position: pull.queuePosition ?? 1 } : null,
    queueEvents: { nodes: pull.dequeuedReason === undefined ? [] : [{ __typename: "RemovedFromMergeQueueEvent", id: pull.dequeuedEventId ?? `${pull.number}-removed-${head}-${pull.dequeuedReason}`, createdAt: iso(committedAt + MINUTE_MS), reason: pull.dequeuedReason }] },
    reviewRequestEvents: { pageInfo: { hasPreviousPage: false }, nodes: (pull.reviewRequestEvents ?? []).map((event) => ({ id: event.id, createdAt: iso(event.at), actor: { login: loginOf(event.by ?? pull.author ?? "reviewer-alpha", dev) }, requestedReviewer: { login: loginOf(event.reviewer ?? "me", dev) } })) },
    labels: { pageInfo: { hasNextPage: false }, nodes: (pull.labels ?? (pull.isAdr ? ["adr"] : [])).map((name) => ({ name })) },
    reviewRequests: { pageInfo: { hasNextPage: false }, nodes: (pull.requestedReviewers ?? []).map((login) => ({ requestedReviewer: { login: loginOf(login, dev) } })) },
    commits: { nodes: [{ commit: { committedDate: iso(committedAt), statusCheckRollup: rollupOf(pull), author: { user: { login: loginOf(pull.lastCommitBy ?? pull.author ?? "reviewer-alpha", dev) } } } }] },
    myReviews: { nodes: pull.myReviewAt === undefined ? [] : [{ commit: { oid: pull.myReviewAt }, submittedAt: iso(myReviewedAt) }] },
    myVerdicts: { nodes: pull.myVerdictAt === undefined ? [] : [{ commit: { oid: pull.myVerdictAt }, state: myVerdictStateOf(pull) }] },
    botReviews: { nodes: botReviewedAt === null ? [] : [{ commit: { oid: botReviewedAt } }] },
    latestReviews: { pageInfo: { hasNextPage: false }, nodes: [...headChanges, ...olderChanges, ...laterReviews] },
    reviewHistory: { pageInfo: { hasPreviousPage: false }, nodes: [...olderChanges, ...headChanges, ...laterReviews].map(historyOf(bots, outsiders)) },
    comments: { pageInfo: { hasPreviousPage: false }, nodes: [
      ...(pull.hasNudgedThisHead ? [{ id: `${pull.number}-nudge-${head}`, author: { __typename: "User", login: dev }, body: `@${bot} I pushed, please rereview`, createdAt: iso(committedAt + MINUTE_MS) }] : []),
      ...claimCommentsOf(pull, head, dev, fixtureNow),
      ...rereviewAsksOf(pull, dev, fixtureNow, myReviewedAt),
      ...(pull.comments ?? []).map((comment) => ({ id: comment.id, author: { __typename: comment.isBot === true ? "Bot" : "User", login: loginOf(comment.by ?? "reviewer-alpha", dev) }, body: comment.words ?? "Please check this before merging.", createdAt: iso(comment.at) })),
      ...(pull.heldNoticeAt === undefined ? [] : [{ id: `${pull.number}-held-${pull.heldNoticeAt}`, author: { __typename: "User", login: dev }, body: `<!-- tend:held head=${head} -->`, createdAt: iso(pull.heldNoticeAt) }]),
    ] },
    reviewThreads: {
      pageInfo: { hasNextPage: false },
      nodes: (pull.threads ?? []).map((thread, index) => ({
        id: thread.id ?? `${pull.number}-thread-${index}`,
        isResolved: thread.isResolved ?? false,
        opening: { nodes: [{ author: { __typename: thread.isBot ? "Bot" : "User", login: loginOf(thread.by, dev) }, path: thread.path ?? "src/a.ts", line: thread.line ?? 1, body: thread.severity === undefined ? thread.words ?? "a finding" : `${thread.severity} Badge ${thread.words ?? "a finding"}`, pullRequestReview: { state: thread.in ?? "COMMENTED" } }] },
        latest: { nodes: [{ id: thread.lastId ?? `${pull.number}-thread-${index}-comment`, author: { __typename: (thread.lastByBot ?? (thread.isBot === true && (thread.lastBy === undefined || thread.lastBy === thread.by))) ? "Bot" : "User", login: loginOf(thread.lastBy ?? thread.by, dev) } }] },
      })),
    },
  }
}

type LatestReview = PullNode["latestReviews"]["nodes"][number]
const historyOf = (bots: ReadonlySet<string>, outsiders: ReadonlySet<string>) => (review: LatestReview): HistoryReview => ({
  id: review.id,
  author: review.author === null ? null : { __typename: bots.has(review.author.login) ? "Bot" : "User", login: review.author.login },
  authorAssociation: review.author !== null && outsiders.has(review.author.login) ? "CONTRIBUTOR" : "MEMBER",
  state: review.state,
  body: review.body ?? "",
  submittedAt: review.submittedAt,
  commit: review.commit,
})

const cursorOf = (value: unknown, total: number): number => {
  if (value === null) return 0
  if (typeof value !== "string" || !/^(0|[1-9]\d*)$/.test(value)) throw new Error("Invalid GitHub cursor")
  const cursor = Number(value)
  if (!Number.isSafeInteger(cursor) || cursor > total) throw new Error("GitHub cursor is outside its connection")
  return cursor
}
const firstPage = <T>(nodes: T[], after: unknown, size: number) => {
  const start = cursorOf(after, nodes.length)
  const end = Math.min(nodes.length, start + size)
  return { pageInfo: { hasNextPage: end < nodes.length, endCursor: String(end) }, nodes: nodes.slice(start, end) }
}
const lastPage = <T>(nodes: T[], before: unknown, size: number) => {
  const end = before === null ? nodes.length : cursorOf(before, nodes.length)
  const start = Math.max(0, end - size)
  return { pageInfo: { hasPreviousPage: start > 0, startCursor: String(start) }, nodes: nodes.slice(start, end) }
}
const pageNode = (node: PullNode): PullNode => ({
  ...node,
  comments: lastPage(node.comments.nodes, null, 100),
  reviewRequestEvents: lastPage(node.reviewRequestEvents.nodes, null, 100),
  reviewRequests: firstPage(node.reviewRequests.nodes, null, 20),
  latestReviews: firstPage(node.latestReviews.nodes, null, 100),
  reviewHistory: lastPage(node.reviewHistory.nodes, null, 100),
  reviewThreads: firstPage(node.reviewThreads.nodes, null, 100),
  labels: firstPage(node.labels.nodes, null, 20),
})
const nestedPageOf = (node: PullNode, variables: Record<string, unknown>) => ({
  number: node.number,
  headRefOid: node.headRefOid,
  ...(variables.withComments === true ? { comments: lastPage(node.comments.nodes, variables.commentsBefore, 100) } : {}),
  ...(variables.withEvents === true ? { reviewRequestEvents: lastPage(node.reviewRequestEvents.nodes, variables.eventsBefore, 100) } : {}),
  ...(variables.withRequests === true ? { reviewRequests: firstPage(node.reviewRequests.nodes, variables.requestsAfter, 20) } : {}),
  ...(variables.withReviews === true ? { latestReviews: firstPage(node.latestReviews.nodes, variables.reviewsAfter, 100) } : {}),
  ...(variables.withHistory === true ? { reviewHistory: lastPage(node.reviewHistory.nodes, variables.historyBefore, 100) } : {}),
  ...(variables.withThreads === true ? { reviewThreads: firstPage(node.reviewThreads.nodes, variables.threadsAfter, 100) } : {}),
  ...(variables.withLabels === true ? { labels: firstPage(node.labels.nodes, variables.labelsAfter, 20) } : {}),
})

const changeRequestsOf = (logins: string[] | undefined, at: string, dev: string, pr: number): PullNode["latestReviews"]["nodes"] =>
  (logins ?? []).map((login, index) => ({ id: `${pr}-change-${at}-${index}`, author: { login: loginOf(login, dev) }, state: "CHANGES_REQUESTED", commit: { oid: at }, submittedAt: null }))

const claimCommentsOf = (pull: WorldPull, head: string, dev: string, now: number): PullNode["comments"]["nodes"] => {
  const claim = pull.reviewClaim
  if (claim === undefined) return []
  const agent = claim.agent ?? "prra"
  const at = claim.atOlderHead ? OLDER_HEAD : head
  const by = loginOf(claim.by, dev)
  const claimedAt = now - (claim.hoursAgo ?? 1) * HOUR_MS
  return [
    { id: `${pull.number}-claim-${claimedAt}`, author: { __typename: "User", login: by }, body: `<!-- ${agent}:claim head=${at} -->\n🤖 Automated review by ${agent} started at head ${at.slice(0, 7)}.`, createdAt: iso(claimedAt) },
    ...(claim.isClosed ? [{ id: `${pull.number}-claim-close-${claimedAt}`, author: { __typename: "User", login: by }, body: `<!-- ${agent}:close head=${at} -->\n🤖 ${agent}'s review is posted.`, createdAt: iso(claimedAt + MINUTE_MS) }] : []),
    ...(claim.closedBy === undefined ? [] : [{ id: `${pull.number}-claim-close-other-${claimedAt}`, author: { __typename: "User", login: claim.closedBy }, body: `<!-- ${claim.closedBy}:close head=${at} -->`, createdAt: iso(claimedAt + MINUTE_MS) }]),
  ]
}

const claimReviewsOf = (pull: WorldPull, head: string, dev: string, now: number): PullNode["latestReviews"]["nodes"] => {
  const claim = pull.reviewClaim
  if (claim === undefined || (!claim.isReviewed && !claim.wasReviewedBeforeClaim)) return []
  const claimedAt = now - (claim.hoursAgo ?? 1) * HOUR_MS
  const reviewedAt = claim.wasReviewedBeforeClaim ? claimedAt - MINUTE_MS : claimedAt + MINUTE_MS
  return [{ id: `${pull.number}-claim-review-${reviewedAt}`, author: { login: loginOf(claim.by, dev) }, state: "COMMENTED", commit: { oid: claim.atOlderHead ? OLDER_HEAD : head }, submittedAt: iso(reviewedAt) }]
}

const rereviewAsksOf = (pull: WorldPull, dev: string, now: number, myReviewedAt: number): PullNode["comments"]["nodes"] => {
  const ask = pull.rereviewAsk
  const original = ask === undefined ? [] : [{
    id: `${pull.number}-ask-${ask.at ?? (ask.beforeMyReview ? myReviewedAt - MINUTE_MS : now - 5 * MINUTE_MS)}`,
    author: { __typename: "User", login: loginOf(ask.by ?? pull.author ?? "reviewer-alpha", dev) },
    body: ask.words ?? `@${dev} re-review`,
    createdAt: iso(ask.beforeMyReview ? myReviewedAt - MINUTE_MS : ask.at ?? now - 5 * MINUTE_MS),
  }]
  return [...original, ...(pull.rereviewAsks ?? []).map((additional) => ({ id: additional.id, author: { __typename: "User", login: loginOf(additional.by ?? pull.author ?? "reviewer-alpha", dev) }, body: additional.words ?? `@${dev} re-review`, createdAt: iso(additional.at) }))]
}

const checksAnswerOf = (pull: WorldPull): string => {
  const ci = pull.ci ?? "green"
  const run = (name: string, status: string, conclusion: string) => ({ __typename: "CheckRun", workflowName: "CI", name, status, conclusion, startedAt: "2026-09-11T11:00:00Z" })
  const failing = (pull.failingChecks ?? ["test"]).map((name) => run(name, "COMPLETED", "FAILURE"))
  const rollup = {
    green: [run("build", "COMPLETED", "SUCCESS"), run("test", "COMPLETED", "SUCCESS")],
    failing: [run("build", "COMPLETED", "SUCCESS"), ...failing],
    running: [run("build", "COMPLETED", "SUCCESS"), run("test", "IN_PROGRESS", "")],
    unknown: [],
  }[ci]
  return JSON.stringify({ headRefOid: pull.head ?? headOf(pull.number), statusCheckRollup: rollup })
}

export type ReviewReport = { pr: number; event?: "APPROVE" | "REQUEST_CHANGES"; head?: string; hold?: boolean; findings?: string[]; why?: string; heldFor?: HeldFor[]; simplification?: string }
export type FixReportInput = { pr: number; verdict?: "fixed" | "ready" | "already-fixed" | "needs-brian" | "blocked" | "stopped"; summary?: string; questions?: string[]; head?: string; pushed?: string; prepared?: string; why?: string; heldFor?: HeldFor[] }

export const PREPARED_HEAD = "d".repeat(40)
export const REBASED_HEAD = "e".repeat(40)
export const SQUASHED_HEAD = "f".repeat(40)

const NAMESPACE_OF_ROLE = { fix: "prs-fixing", review: "prs-review" } as const
const checkoutOf = (pr: number, session: NonNullable<WorldPull["remembered"]>["session"] & object): string => {
  if (session.checkout !== undefined) return session.checkout
  if (session.role === undefined || session.role === "hand") return `/clones/hand-${pr}`
  return `/state/${NAMESPACE_OF_ROLE[session.role]}/workspaces/slot-${session.id}/checkout`
}

export const tendOf = async (world: World, options: TendFixtureOptions = {}) => {
  const side = options.side ?? UNSPLIT
  const dev = world.me ?? DEV
  let nowMs = Date.parse(world.now ?? NOW)
  const ejectedCommits = new Map<number, { head: string; at: number }>()
  const committedAtOf = (pull: WorldPull): number => {
    const at = Date.parse(world.now ?? NOW) - (pull.headAgeMinutes ?? 60) * MINUTE_MS
    if (pull.dequeuedReason === undefined) return at
    const head = pull.head ?? headOf(pull.number)
    const pinned = ejectedCommits.get(pull.number)
    if (pinned?.head === head) return pinned.at
    ejectedCommits.set(pull.number, { head, at })
    return at
  }
  const pulls = new Map(world.prs.map((pull) => [pull.number, { ...pull }]))
  const pull = (number: number): WorldPull => {
    const found = pulls.get(number)
    if (found === undefined) throw new Error(`Pull request #${number} is not on GitHub.`)
    return found
  }
  const roster = new Map<string, Session>()
  const happened: Happened[] = []
  const leadMails: { body: string; requestId: string }[] = []
  const callerMails: { sessionId: string; body: string; requestId: string }[] = []
  const goneCallers = new Set<string>()
  const checkerOutages = new Map<string, string>()
  let isCheckerAnswering = true
  const decisionsSaved = new Map<string, number[]>()
  const mailbox = new Map<string, { id: string; report: Report }[]>()
  let reportSequence = 0
  const files = options.filesFrom ?? new Map<string, string>()
  let spawns = 0
  const clonesOnBranch = new Map<string, number>()
  const freshClone = (branch: string): string => {
    const count = (clonesOnBranch.get(branch) ?? 0) + 1
    clonesOnBranch.set(branch, count)
    return count === 1 ? `/clones/${branch}` : `/clones/${branch}-${count}`
  }
  let whileAnswering: (() => Promise<void>) | null = null
  let whileStarting: (() => Promise<void>) | null = null
  let abortHeld: Promise<void> | null = null
  let archiveMs = 0
  const archiveRefusals = new Map<string, string>()
  let refusingUntil = 0
  const outerFailures: string[] = []
  const batchFailures: string[] = []
  let daemonRefusal: string | null = null
  const startRefusals = new Map<number, string>()
  let commentRefusal: string | null = null
  let commentDeleteRefusal: string | null = null
  const commentRefusals = new Map<number, string>()
  let compareRefusal: string | null = null
  const pushedChanges = new Map<string, PushedChanges | null>()
  let bodyRefusal: string | null = null
  const bodies = new Map<number, string>()
  let headRefusal: string | null = null
  const postRefusalsAfterEffect: string[] = []
  const postCancels: string[] = []
  let reviewRefusal: string | null = null
  let reviewAttempts = 0
  let postHold: Promise<string | null> | null = null
  let nestedCursorFault: "missing" | "stalled" | "cyclic" | null = null
  let cyclicFirstCursor: string | null = null
  let duringNestedRead: (() => void) | null = null
  let duringEveryNestedRead: (() => void) | null = null
  let restoreRefusal: string | null = null
  let archiveRefusal: string | null = null
  let moveRefusal: string | null = null
  let autoMergeRefusal: string | null = null
  let draftRefusal: string | null = null
  let autoMergeOffRefusal: string | null = null
  let rebaseRefusal: string | null = null
  let closeRefusal: string | null = null
  let undraftRefusalAfterEffect: string | null = null
  let undraftRefusal: string | null = null
  let duringUndraft: (() => void) | null = null
  let ledgerRefusal: string | null = null
  const readyLeases = new Set<string>()
  let gitPushRefusal: string | null = null
  let gitPushFailure: string | null = null
  let gitPushOnto: Onto = "head"
  let fileReportRefusal: string | null = null
  let acknowledgeRefusal: string | null = null
  const acknowledgedReports: string[] = []
  let fileRefusal: { writesBefore: number; reason: string } | null = null
  let fileRefusalAt: { suffix: string; reason: string } | null = null
  const lost = new Set<string>()
  const shelved = new Set<string>()
  const arrived = new Set<string>()
  const unlisted = new Set<string>()
  const ledger: LedgerRecord[] = []
  const warnings: string[] = []
  const logged: string[] = []
  const reviewerRefusal: { restart: string | null; reset: string | null } = { restart: null, reset: null }
  const timers: { at: number; fire: () => void }[] = []
  const fireDue = () => {
    for (const timer of timers.filter((each) => each.at <= nowMs)) {
      timers.splice(timers.indexOf(timer), 1)
      timer.fire()
    }
  }
  const pause = (ms: number, signal: AbortSignal) => new Promise<void>((resolve, reject) => {
    const timer = { at: nowMs + ms, fire: resolve }
    timers.push(timer)
    signal.addEventListener("abort", () => {
      if (timers.includes(timer)) timers.splice(timers.indexOf(timer), 1)
      reject(signal.reason)
    }, { once: true })
  })
  const stalledPrs = new Set<number>()
  const said = new Map<number, { id: string; body: string; at: string }[]>()
  let commentSequence = 0
  const commentOn = async (number: number, body: string): Promise<number> => {
    if (commentRefusal !== null) throw new Error(commentRefusal)
    if (commentRefusals.has(number)) throw new Error(commentRefusals.get(number))
    if (/\p{Cs}/u.test(body)) throw new Error("gh exited with status 1. invalid UTF-8 string")
    const id = ++commentSequence
    happened.push({ kind: "commented", pr: number, body, id })
    if (/^<!--\s*[a-z0-9_-]+:(claim|close|held|progress|findings-left|to-workers|revision|handback|merge-rules)\s/m.test(body)) said.set(number, [...(said.get(number) ?? []), { id: `said-${id}`, body, at: iso(nowMs) }])
    return id
  }
  const githubQueries: { query: string; variables: Record<string, unknown> }[] = []

  let engine = emptyLedger()
  const assigned = (route: string, scope: string, id: string): string => {
    const begun = begin(engine, { route, scope, ids: [id] })
    engine = begun.state
    return begun.assignment.id
  }
  const credited = (route: string, scope: string, id: string): string => {
    const assignmentId = assigned(route, scope, id)
    engine = complete(engine, { route, assignmentId, scope })
    return assignmentId
  }
  const approved = (route: string, scope: string, id: string) => {
    const assignmentId = assigned(route, scope, id)
    engine = complete(engine, { route, assignmentId, scope: SELF_REVIEW_APPROVED })
  }
  const memoriesText = JSON.stringify({
    version: 5,
    switches: { fixing: world.switches?.fixing ?? "off", reviewing: world.switches?.reviewing ?? "off" },
    memories: Object.fromEntries(world.prs.map((candidate): [string, object] => {
      const remembered = candidate.remembered ?? {}
      const session = remembered.session
      const head = candidate.head ?? headOf(candidate.number)
      const lane = remembered.landing?.by ?? (session?.role === "review" ? "review" : "fix")
      if (session !== undefined) {
        const live: Session = { id: session.id, running: session.state === "running", heldBy: null, checkout: checkoutOf(candidate.number, session), startedAt: nowMs, lastActiveAt: nowMs, ...(session.role === "hand" ? { adopted: true } : {}) }
        if (session.state === "archived") shelved.add(session.id)
        else roster.set(session.id, live)
      }
      if (remembered.selfReviewedAtHead) approved(`pr:${candidate.number}:self-review`, head, `self-review:${head}`)
      if (remembered.selfReviewedByOlderBuild) credited(`pr:${candidate.number}:self-review`, head, `self-review:${head}`)
      if (remembered.landing?.by === "fix" && remembered.landing.land) credited(`pr:${candidate.number}:fix`, head, `pushed:${head}`)
      const drafted = remembered.draft === undefined || session === undefined || lane !== "review" ? null : { sessionId: session.id, assignmentId: assigned(`pr:${candidate.number}:review`, head, `review-head:${head}`), phase: "drafted" }
      const heldFix = remembered.landing?.by !== "fix" || remembered.landing.land || session === undefined || lane !== "fix" ? null : { sessionId: session.id, assignmentId: credited(`pr:${candidate.number}:fix`, head, `held:${head}`), phase: "ready" }
      const bindings = { ...(drafted === null ? {} : { review: drafted }), ...(heldFix === null ? {} : { fix: heldFix }) }
      return [String(candidate.number), {
        ...EMPTY_MEMORY,
        bindings,
        heldBindings: bindings,
        sessions: session === undefined ? {} : { [lane]: { id: session.id, running: session.state === "running", heldBy: null, checkout: checkoutOf(candidate.number, session), startedAt: nowMs, lastActiveAt: nowMs, ...(session.role === "hand" ? { adopted: true } : {}) } },
        draft: remembered.draft === undefined ? null : { kind: "reviewed", head: remembered.draft.head ?? head, summary: "one finding", verdict: remembered.draft.event, findings: Array.from({ length: remembered.draft.findings ?? 0 }, (_, index) => `finding ${index + 1}`), land: false, why: remembered.draft.why ?? "held for your eyes", heldFor: remembered.draft.heldFor ?? [] },
        landing: remembered.landing === undefined ? null : { heldFor: [], ...remembered.landing, stamp: head },
        handled: { ...(remembered.landing === undefined ? {} : { [remembered.landing.by]: head }), ...(remembered.selfReviewedAtHead ? { "self-review": head } : {}) },
        instruction: remembered.instruction === undefined ? null : { text: remembered.instruction, by: "user" },
        ...(remembered.kept === undefined ? {} : { kept: { kind: "reviewed", head, summary: remembered.kept.summary, verdict: remembered.kept.event, findings: Array.from({ length: remembered.kept.findings ?? 0 }, (_, index) => `finding ${index + 1}`), land: true, why: remembered.kept.why } }),
        ...(remembered.actionError === undefined ? {} : { actionError: remembered.actionError }),
        mutedAt: remembered.muted === undefined ? null : "*",
      }]
    })),
    engine,
  })
  const statePath = side === UNSPLIT ? "/state/prs.json" : `/state/${side.name}/prs.json`
  if (!files.has(statePath)) files.set(statePath, memoriesText)

  const isOnBoard = (id: string) => roster.has(id) && !lost.has(id) && !shelved.has(id)
  const restoreFromArchive = async (session: Session) => {
    if (isOnBoard(session.id)) throw new Error(`The session "${session.id}" is already on the board.`)
    if (!shelved.has(session.id)) throw new Error(`The session "${session.id}" is not in the archive.`)
    if (archiveRefusal !== null) {
      const reason = archiveRefusal
      archiveRefusal = null
      throw new Error(reason)
    }
    const { offBoard: _, ...onBoard } = session
    shelved.delete(session.id)
    roster.set(session.id, { ...onBoard, running: false })
    happened.push({ kind: "restored", session: session.id })
  }
  const restoreOrGone = async (session: Session) => {
    try { await restoreFromArchive(session) }
    catch (error) { throw isNotArchived(error) ? new SessionGone(session.id) : error }
  }

  const spawnedRefs = new Map<string, readonly Ref[]>()
  const worn = new Map<string, readonly SessionRef[]>(Object.entries(world.refs ?? {}))
  const renamed: string[] = []
  const sourceNode = (candidate: WorldPull): PullNode => {
    const node = nodeOf(candidate, world, nowMs, committedAtOf(candidate))
    const own = said.get(candidate.number) ?? []
    if (own.length === 0) return node
    return { ...node, comments: { ...node.comments, nodes: [...node.comments.nodes, ...own.map((comment) => ({ id: comment.id, author: { __typename: "User", login: dev }, body: comment.body, createdAt: comment.at }))] } }
  }
  const reviewNodeForQuery = (node: PullNode, query: string): PullNode => {
    const fixture = options.reviewConnections?.get(node.number)
    if (fixture === undefined) return node
    const selectsFullHistory = /latestReviews\s*:\s*reviews\s*\(/.test(query)
    return {
      ...node,
      latestReviews: {
        ...node.latestReviews,
        nodes: selectsFullHistory ? fixture.reviews : fixture.latestReviews,
      },
      reviewHistory: { ...node.reviewHistory, nodes: fixture.reviews.map(historyOf(new Set(), new Set())) },
    }
  }
  const ticketRequests = new Map<string, TicketRequestOutcome>()
  const revisionRequests = new Map<string, RevisionRequest>()
  const renaming: Renaming = {
    identity: async (id) => ({ identityRevision: 0, displayName: id, subtitle: null, refs: [...(worn.get(id) ?? [])] }),
    rename: async (id, identity) => {
      renamed.push(id)
      worn.set(id, identity.refs ?? [])
    },
  }
  const leaseEnvironment = { HOME: "/home/dev" }
  const workerEntries = new Map<string, RosterEntry>()
  const workerLives = new Map<string, WorkerLife>()
  const onBranch = (sessionId: string, slot: string, branch: string) => { workerEntries.set(sessionId, { slot, role: "frontline", origin: { kind: "user" }, supervisor: null, root: slot, goal: `work on ${branch}`, sessionId, named: { revision: 1, items: 1, at: "2026-10-30T12:00:00.000Z", title: slot }, workspace: { mode: "isolated", cwd: `/clones/${slot}`, repository: "monorepo", branch } }) }
  const told: Told[] = []
  let tellRefusal: string | null = null
  const keeperWakes: { project: string; body: string }[] = []
  const answeredAsks = new Set<string>()
  const unpushedIn = new Map<string, number>()
  const gitCalls: { argv: readonly string[]; cwd: string }[] = []
  for (const worker of options.workers ?? []) {
    onBranch(worker.sessionId, worker.slot, worker.branch)
    unpushedIn.set(`/clones/${worker.slot}\0${worker.branch}`, worker.ahead)
  }
  const leases = leaseIoOf({
    station: "fixers",
    environment: leaseEnvironment,
    files: {
      read: async (path) => files.get(path) ?? null,
      write: async (path, text) => { files.set(path, text) },
      append: async (path, text) => { files.set(path, `${files.get(path) ?? ""}${text}`) },
      list: async (directory) => [...files.keys()].filter((path) => path.startsWith(`${directory}/`) && !path.slice(directory.length + 1).includes("/")).map((path) => path.slice(directory.length + 1)),
    },
    workers: async () => [...workerEntries.values()],
    life: async (sessionId) => (workerLives.has(sessionId) ? workerLives.get(sessionId)! : { alive: true, conversation: { status: "running" } }),
    now: () => nowMs,
    own: () => [...roster.values()].map((session) => ({ id: session.id, callsign: session.id })),
    send: async (to, body, requestId) => {
      if (!REQUEST_ID_PATTERN.test(requestId)) throw new Error("sessions.send.requestId: Letters, digits, dot, dash and underscore, at most 128 characters.")
      if (tellRefusal !== null) throw new Error(tellRefusal)
      if (!told.some((each) => each.requestId === requestId)) told.push({ to, body, requestId })
    },
    wakeKeeper: async (project, body, requestId, standing) => {
      if (!REQUEST_ID_PATTERN.test(requestId)) throw new Error("sessions.send.requestId: Letters, digits, dot, dash and underscore, at most 128 characters.")
      keeperWakes.push({ project, body })
      return standing ?? `sess-keeper-${project}`
    },
    git: async (argv, cwd) => {
      gitCalls.push({ argv, cwd })
      if (argv[0] !== "rev-list") return { exitCode: 0, stdout: "" }
      const branch = argv[2]?.startsWith("refs/heads/") === true ? argv[2].slice("refs/heads/".length) : null
      return { exitCode: 0, stdout: `${branch === null ? 0 : (unpushedIn.get(`${cwd}\0${branch}`) ?? 0)}\n` }
    },
    warn: (line) => { warnings.push(line) },
    answered: (waitsOn) => answeredAsks.has(waitsOn.id),
  })
  const io: Io = {
    pause,
    githubLine: () => null,
    leases,
    settings: { me: dev, reviewBot: world.reviewBot ?? "coderabbitai", workingHours: world.workingHours ?? ALWAYS_WORKING, reviewWindowHours: world.reviewWindowHours ?? 24, botRoundLimit: 3, owner: "acme", repo: "repo", workspaceRepo: "monorepo", capacity: world.capacity ?? 30, statePath, flakyTickets: FLAKY_TICKETS, guided: world.guided ?? null, firstLine: world.firstLine ?? null, ...(world.selfReview === undefined ? {} : { selfReview: world.selfReview }), ...(world.holdApprovalsFrom === undefined ? {} : { holdApprovalsFrom: world.holdApprovalsFrom }) },
    now: () => nowMs,
    cheap: options.cheap ?? NO_CHEAP_MODEL,
    backlog: async () => world.backlog ?? NO_ITEMS,
    tickets: {
      fileAndSpec: async (id, input) => {
        if (ticketRequests.has(id)) return
        ticketRequests.set(id, { state: "pending" })
        happened.push({ kind: "ticketFiled", id, input })
      },
      standing: async () => [...ticketRequests].map(([id, outcome]) => ({ id, outcome })),
      forget: async (id) => { ticketRequests.delete(id) },
    },
    revisions: {
      open: async (id, revision) => { revisionRequests.set(id, { id, revision, state: "pending" }); happened.push({ kind: "revisionHanded", id, ...revision }) },
      unmoved: async (id) => { happened.push({ kind: "revisionUnmoved", id }) },
      standing: async () => [...revisionRequests.values()],
      forget: async (id) => { revisionRequests.delete(id) },
    },
    backlogStation: "backlog",
    station: side.name,
    fileStamp: async (path) => files.get(path) ?? null,
    isLeaseReady: async (requestId) => readyLeases.has(requestId),
    isCheckerAnswering: async () => isCheckerAnswering,
    hasSavedDecisionSince: async (sessionId, since) => (decisionsSaved.get(sessionId) ?? []).some((at) => at >= since),
    lead: { mail: async (body, requestId) => { if (!leadMails.some((mail) => mail.requestId === requestId)) leadMails.push({ body, requestId }) } },
    callers: { mail: async (sessionId, body, requestId) => { if (!goneCallers.has(sessionId) && !callerMails.some((mail) => mail.requestId === requestId)) callerMails.push({ sessionId, body, requestId }) } },
    sessions: {
      list: async () => [...worn].map(([id, refs]) => ({ id, displayName: id, refs })),
      stamp: async (onBoard, index, ticketOf) => { await stampTickets(renaming, onBoard, index, "backlog", { ticketOf, parentOf: BY_TICKET_REF.parentOf }) },
      rename: (sessionId, change) => renameSession(renaming, sessionId, change),
    },
    file: {
      read: async (path) => files.get(path) ?? null,
      exists: async () => true,
      write: async (path, text) => {
        if (fileRefusalAt !== null && path.endsWith(fileRefusalAt.suffix)) {
          const reason = fileRefusalAt.reason
          fileRefusalAt = null
          throw new Error(reason)
        }
        if (path === statePath && fileRefusal !== null) {
          if (fileRefusal.writesBefore === 0) {
            const reason = fileRefusal.reason
            fileRefusal = null
            throw new Error(reason)
          }
          fileRefusal.writesBefore -= 1
        }
        files.set(path, text)
      },
    },
    github: {
      graphql: async (query, variables) => {
        githubQueries.push({ query, variables })
        if (refusingUntil > nowMs) throw new GitHubRateLimited(refusingUntil)
        const batched = batchedPullsOf(query)
        if (batched.length > 0) {
          if (batched.some((number) => stalledPrs.has(number))) return new Promise(() => {})
          const failure = batchFailures.shift()
          if (failure !== undefined) throw new Error(failure)
          return { repository: Object.fromEntries(batched.map((number) => {
            const candidate = pulls.get(number)
            const listed = candidate === undefined || candidate.isMerged || candidate.isClosed ? null : pageNode(reviewNodeForQuery(sourceNode(candidate), query))
            if (listed === null || nestedCursorFault !== "missing" || !listed.comments.pageInfo.hasPreviousPage) return [pullAlias(number), listed]
            nestedCursorFault = null
            return [pullAlias(number), { ...listed, comments: { ...listed.comments, pageInfo: { hasPreviousPage: true } } }]
          })) }
        }
        if (typeof variables.number === "number") {
          const candidate = pulls.get(variables.number)
          if (typeof variables.withComments === "boolean") {
            const change = duringNestedRead
            duringNestedRead = null
            change?.()
            duringEveryNestedRead?.()
            const current = pulls.get(variables.number)
            const page = current === undefined ? null : nestedPageOf(reviewNodeForQuery(sourceNode(current), query), variables)
            if (page !== null && nestedCursorFault === "stalled" && "comments" in page && page.comments !== undefined) {
              nestedCursorFault = null
              return { repository: { pullRequest: { ...page, comments: { ...page.comments, pageInfo: { hasPreviousPage: true, startCursor: variables.commentsBefore } } } } }
            }
            if (page !== null && nestedCursorFault === "cyclic" && "comments" in page && page.comments !== undefined) {
              const cursor = cyclicFirstCursor === null ? "20" : cyclicFirstCursor
              if (cyclicFirstCursor === null) cyclicFirstCursor = String(variables.commentsBefore)
              else { cyclicFirstCursor = null; nestedCursorFault = null }
              return { repository: { pullRequest: { ...page, comments: { ...page.comments, pageInfo: { hasPreviousPage: true, startCursor: cursor } } } } }
            }
            return { repository: { pullRequest: page } }
          }
          return { repository: { pullRequest: candidate === undefined ? null : { merged: candidate.isMerged ?? false, baseRefName: candidate.base ?? "main", headRefName: candidate.branch ?? `${loginOf(candidate.author ?? "reviewer-alpha", dev)}/the-${candidate.number}`, isCrossRepository: candidate.isCrossRepository ?? false, headRefOid: candidate.head ?? headOf(candidate.number) } } }
        }
        const failure = outerFailures.shift()
        if (failure !== undefined) throw new Error(failure)
        const meanwhile = whileAnswering
        whileAnswering = null
        if (meanwhile !== null) await meanwhile()
        const open = firstPage([...pulls.values()].filter((candidate) => !candidate.isMerged && !candidate.isClosed), variables.after, Number(variables.first))
        return { repository: { pullRequests: { pageInfo: open.pageInfo, nodes: open.nodes.map((candidate) => {
          const node = sourceNode(candidate)
          return { ...node, updatedAt: JSON.stringify([candidate, said.get(candidate.number) ?? []]) }
        }) } } }
      },
      post: async (number, review, at, verdict) => {
        reviewAttempts += 1
        if (reviewRefusal !== null) throw new Refused(reviewRefusal)
        const cancelled = postCancels.shift()
        if (cancelled !== undefined) throw new Error(cancelled)
        happened.push({ kind: "posted", pr: number, head: at, event: verdict, body: review.summary })
        if (postHold !== null) {
          const held = postHold
          postHold = null
          const lost = await held
          if (lost !== null) throw new Error(lost)
        }
        const reason = postRefusalsAfterEffect.shift()
        if (reason !== undefined) {
          throw new Error(reason)
        }
      },
      headChecks: async (head) => world.prs.find((candidate) => (candidate.head ?? headOf(candidate.number)) === head)?.dispatched ?? NOT_ASKED,
      compare: async (_base, head) => {
        if (compareRefusal !== null) throw new Error(compareRefusal)
        return head === REBASED_HEAD ? "diverged" : "ahead"
      },
      pushed: async (_base, head) => {
        const changes = pushedChanges.get(head) ?? null
        if (changes === null) throw new Error(`no commits listed for ${head} in this test`)
        return changes
      },
      head: async (number) => {
        if (headRefusal !== null) {
          const reason = headRefusal
          headRefusal = null
          throw new Error(reason)
        }
        return { head: pull(number).head ?? headOf(number), isDraft: pull(number).isDraft ?? false, baseRef: pull(number).base ?? "main" }
      },
      autoMerge: async (number, on, method) => {
        if (autoMergeRefusal !== null) {
          const reason = autoMergeRefusal
          autoMergeRefusal = null
          throw new Error(reason)
        }
        if (!on && autoMergeOffRefusal !== null) {
          const reason = autoMergeOffRefusal
          autoMergeOffRefusal = null
          throw new Error(reason)
        }
        happened.push({ kind: "autoMerge", pr: number, on, method })
        pulls.set(number, { ...pull(number), isAutoMergeOn: on, ...(method === null ? {} : { autoMergeMethod: method }) })
      },
      updateBranch: async (number) => {
        if (rebaseRefusal !== null) {
          const reason = rebaseRefusal
          rebaseRefusal = null
          throw new Error(reason)
        }
        if (pull(number).hasConflicts === true || pull(number).conflictsOnRebase === true) return { kind: "conflict" as const }
        happened.push({ kind: "rebased", pr: number })
        pulls.set(number, { ...pull(number), head: REBASED_HEAD, dequeuedReason: undefined })
        return { kind: "rebased" as const }
      },
      close: async (number) => {
        if (closeRefusal !== null) {
          const reason = closeRefusal
          closeRefusal = null
          throw new Error(reason)
        }
        happened.push({ kind: "closed", pr: number })
        pulls.set(number, { ...pull(number), isClosed: true })
      },
      label: async (number, name, on) => {
        happened.push({ kind: "label", pr: number, name, on })
        const labels = (pull(number).labels ?? []).filter((each) => each !== name)
        pulls.set(number, { ...pull(number), labels: on ? [...labels, name] : labels })
      },
      setDraft: async (number, draft) => {
        if (draftRefusal !== null) {
          const reason = draftRefusal
          draftRefusal = null
          throw new Error(reason)
        }
        if (draft && restoreRefusal !== null) {
          const reason = restoreRefusal
          restoreRefusal = null
          throw new Error(reason)
        }
        if (!draft && undraftRefusal !== null) throw new Error(undraftRefusal)
        happened.push({ kind: "setDraft", pr: number, draft })
        pulls.set(number, { ...pull(number), isDraft: draft, ...(draft ? { isAutoMergeOn: false } : {}) })
        if (!draft && duringUndraft !== null) {
          const change = duringUndraft
          duringUndraft = null
          change()
        }
        if (!draft && undraftRefusalAfterEffect !== null) {
          const reason = undraftRefusalAfterEffect
          undraftRefusalAfterEffect = null
          throw new Error(reason)
        }
      },
      dismissReview: async (number, reviewId, message) => {
        happened.push({ kind: "reviewDismissed", pr: number, review: reviewId, message })
        pulls.set(number, { ...pull(number), recordedReviews: (pull(number).recordedReviews ?? []).filter((review) => review.id !== reviewId) })
      },
      requestReview: async (number, reviewers) => {
        happened.push({ kind: "reviewRequested", pr: number, reviewers: [...reviewers] })
        pulls.set(number, { ...pull(number), requestedReviewers: [...(pull(number).requestedReviewers ?? []), ...reviewers] })
      },
      body: {
        read: async (number) => bodies.get(number) ?? "",
        set: async (number, body) => {
          if (bodyRefusal !== null) throw new Error(bodyRefusal)
          happened.push({ kind: "bodySet", pr: number, body })
          bodies.set(number, body)
        },
      },
      hasComment: async (number, marker) => (said.get(number) ?? []).some((comment) => comment.body.includes(marker)),
      comment: async (number, body) => { await commentOn(number, body) },
      reply: async (number, replies) => { happened.push({ kind: "replied", pr: number, replies: [...replies] }) },
      postComment: (number, body) => commentOn(number, body),
      editComment: async (id, body) => {
        const pr = [...said].find(([, comments]) => comments.some((comment) => comment.id === `said-${id}`))?.[0]
        if (pr === undefined) return "gone"
        happened.push({ kind: "commentEdited", pr, id, body })
        said.set(pr, said.get(pr)!.map((comment) => (comment.id === `said-${id}` ? { ...comment, body } : comment)))
        return "edited"
      },
      deleteComment: async (id) => {
        if (commentDeleteRefusal !== null) throw new Error(commentDeleteRefusal)
        const pr = [...said].find(([, comments]) => comments.some((comment) => comment.id === `said-${id}`))?.[0]
        if (pr === undefined) return "gone"
        happened.push({ kind: "commentDeleted", pr, id })
        said.set(pr, said.get(pr)!.filter((comment) => comment.id !== `said-${id}`))
        return "deleted"
      },
    },
    roster: async () => [
      ...[...roster.values()].filter((session) => !shelved.has(session.id) && !lost.has(session.id) && !unlisted.has(session.id)),
      ...[...shelved].map((id): Session => ({ id, running: false, alive: false, offBoard: true, heldBy: null, checkout: "", startedAt: nowMs, lastActiveAt: nowMs })),
    ],
    workers: {
      findOrCreate: async (remembered, { goal, branch, refs = [], model, thinkingLevel, checkout }) => {
        const create = async () => {
          if (daemonRefusal !== null) throw new Error(daemonRefusal)
          const refusedHere = startRefusals.get(Number(/#(\d+)/.exec(goal)?.[1] ?? 0))
          if (refusedHere !== undefined) throw new Error(refusedHere)
          const meanwhile = whileStarting
          whileStarting = null
          if (meanwhile !== null) await meanwhile()
          spawns += 1
          while (roster.has(`sess-${spawns}`) || shelved.has(`sess-${spawns}`)) spawns += 1
          const session: Session = { id: `sess-${spawns}`, running: true, heldBy: null, checkout: checkout === undefined || checkout === "" ? freshClone(branch) : checkout, startedAt: nowMs, lastActiveAt: nowMs }
          roster.set(session.id, session)
          spawnedRefs.set(session.id, refs)
          worn.set(session.id, refs)
          happened.push({ kind: "started", pr: Number(/#(\d+)/.exec(goal)?.[1] ?? 0), session: session.id, checkout: session.checkout, goal, ...(model === undefined ? {} : { model }), ...(thinkingLevel === undefined ? {} : { thinkingLevel }) })
          return { id: session.id }
        }
        const sessions = {
          await: async ({ session }: SessionAwaitInput): Promise<SessionAwaitAnswer> => (isOnBoard(session!.id) ? { kind: "timeout" } : { kind: "session", state: "gone" }),
          restore: (id: string) => restoreOrGone({ ...remembered!, id }),
        }
        const provided = await findOrCreateSession(sessions, remembered?.id ?? null, create, { isKept: true })
        if (provided.how === "created") return { session: roster.get(provided.id)!, isNew: true }
        return sessionOfProvided(provided, remembered, nowMs)
      },
      send: async (session, body) => {
        if (session.offBoard === true) await restoreOrGone(session)
        if (lost.has(session.id)) throw new Error(`The session "${session.id}" does not exist.`)
        if (shelved.has(session.id)) throw new Error(`The session "${session.id}" is archived; mail is only delivered to a session on the board.`)
        happened.push({ kind: "spoken", session: session.id, words: body, from: "station" })
        const live = roster.get(session.id)
        if (live !== undefined) roster.set(session.id, { ...atWork(live), lastActiveAt: nowMs })
      },
      relay: async (session, said) => {
        if (session.offBoard === true) await restoreOrGone(session)
        if (lost.has(session.id)) throw new Error(`The session "${session.id}" does not exist.`)
        if (shelved.has(session.id)) throw new Error(`The session "${session.id}" is archived; words reach only a session on the board.`)
        happened.push({ kind: "spoken", session: session.id, words: said.text, from: said.by })
        const live = roster.get(session.id)
        if (live !== undefined) roster.set(session.id, { ...atWork(live), lastActiveAt: nowMs })
      },
      stop: async (session) => {
        happened.push({ kind: "stopped", session: session.id })
        roster.delete(session.id)
        shelved.add(session.id)
      },
      abort: async (session) => {
        happened.push({ kind: "aborted", session: session.id })
        if (abortHeld !== null) await abortHeld
        const live = roster.get(session.id)
        if (live !== undefined) roster.set(session.id, { ...atWork(live), running: false, turnEnd: { kind: "interrupted", by: "tend" } })
      },
      compact: async (session) => {
        happened.push({ kind: "compacted", session: session.id })
      },
      retire: async (session) => {
        const refusal = archiveRefusals.get(session.id)
        if (refusal !== undefined) throw new Error(refusal)
        if (archiveMs > 0) await pause(archiveMs, new AbortController().signal)
        if (!isOnBoard(session.id)) throw new Error(`The session "${session.id}" does not exist.`)
        happened.push({ kind: "retired", session: session.id })
        const entry = workerEntries.get(session.id)
        if (entry !== undefined) workerEntries.set(session.id, { ...entry, archived: true })
        unlisted.delete(session.id)
        roster.delete(session.id)
        shelved.add(session.id)
      },
    },
    reviewer: {
      restart: async (session) => {
        if (!isOnBoard(session.id)) throw new Error(`The session "${session.id}" does not exist.`)
        if (reviewerRefusal.restart !== null) throw new Error(reviewerRefusal.restart)
        happened.push({ kind: "restarted", session: session.id })
      },
      resetTo: async (checkout, branch, head) => {
        if (reviewerRefusal.reset !== null) throw new Error(reviewerRefusal.reset)
        happened.push({ kind: "folderReset", checkout, branch, head })
      },
    },
    reports: {
      take: async (session) => mailbox.get(session.id)?.shift()?.report ?? null,
      peek: async (session) => mailbox.get(session.id)?.[0] ?? null,
      ack: async (id) => {
        if (acknowledgeRefusal !== null) {
          const reason = acknowledgeRefusal
          acknowledgeRefusal = null
          throw new Error(reason)
        }
        let removed = false
        for (const [session, reports] of mailbox) {
          const next = reports.filter((item) => item.id !== id)
          if (next.length !== reports.length) {
            mailbox.set(session, next)
            removed = true
          }
        }
        if (!removed) throw new Error(`Report ${id} is not pending.`)
        acknowledgedReports.push(id)
      },
    },
    git: {
      pushPrepared: async (prepared) => {
        if (gitPushRefusal !== null) {
          const reason = gitPushRefusal
          gitPushRefusal = null
          throw new PushRefused(reason)
        }
        if (gitPushFailure !== null) {
          const reason = gitPushFailure
          gitPushFailure = null
          throw new PushFailed(reason)
        }
        happened.push({ kind: "gitPushed", ...prepared })
        for (const number of pulls.keys()) if ((pull(number).branch ?? `${loginOf(pull(number).author ?? "reviewer-alpha", dev)}/the-${number}`) === prepared.branch) pulls.set(number, { ...pull(number), head: prepared.local })
        return gitPushOnto
      },
      squash: async (number, target) => {
        if (pull(number).hasConflicts === true || pull(number).conflictsOnRebase === true) return { kind: "conflict" as const }
        happened.push({ kind: "squashed", pr: number, ...target })
        pulls.set(number, { ...pull(number), head: SQUASHED_HEAD })
        return { kind: "squashed" as const, head: SQUASHED_HEAD }
      },
    },
    fileReport: async (session, report) => {
      if (fileReportRefusal !== null) {
        const reason = fileReportRefusal
        fileReportRefusal = null
        throw new Error(reason)
      }
      hold(session.id, report)
    },
    toWorkers: async (session) => {
      const send = async () => {
        if (moveRefusal !== null) {
          const reason = moveRefusal
          moveRefusal = null
          throw new Error(reason)
        }
        if (arrived.has(session.id)) return "sent" as const
        if (lost.has(session.id) || shelved.has(session.id) || !roster.has(session.id)) throw new Error(`The session "${session.id}" does not exist.`)
        arrived.add(session.id)
        roster.delete(session.id)
        happened.push({ kind: "movedToWorkers", session: session.id })
        return "sent" as const
      }
      try { return await send() }
      catch (refusal) {
        if (isOnBoard(session.id)) throw refusal
        try { await restoreFromArchive(session) }
        catch { return "gone" as const }
        return send();
      }
    },
    transcriptOf: async (session) => `assistant: transcript of ${session.id}`,
    metCheckerOutage: async (session) => {
      const output = checkerOutages.get(session.id)
      return output !== undefined && hasMetCheckerOutage({ items: [{ role: "user", parts: [{ kind: "text", text: "brief" }] }, { role: "tool", parts: [{ kind: "tool", state: "failed", output }] }] })
    },
    configuration: () => null, ledger: { append: async (record) => {
      if (ledgerRefusal !== null) throw new Error(ledgerRefusal)
      ledger.push(record)
    } },
    warn: (line) => { warnings.push(line) },
    log: (line) => { logged.push(line) },
  }

  const github = io.github as unknown as Record<string, unknown>
  for (const [name, call] of Object.entries(github)) {
    if (typeof call !== "function") continue
    github[name] = (...args: unknown[]) => {
      const number = typeof args[0] === "number" ? args[0] : (args[1] as { number?: unknown } | undefined)?.number
      return typeof number === "number" && stalledPrs.has(number) ? new Promise(() => {}) : (call as (...args: unknown[]) => unknown)(...args)
    }
  }

  let store = makeStore(io, side)
  await store.load()
  await store.refresh()

  const boards = memoryBoard()
  let checksReads = 0
  const monitorFailures: { session: string; why: string }[] = []
  const monitor = prMonitor(boards.board, async (number) => {
    checksReads += 1
    return checksAnswerOf(pull(number))
  }, async (head) => world.prs.find((candidate) => (candidate.head ?? headOf(candidate.number)) === head)?.dispatched ?? NOT_ASKED)
  const stationTick = async () => {
    const reading = await tickStation(store, monitor, nowMs)
    monitorFailures.push(...await reading.monitor)
  }

  type ReportInput = InferActionInput<typeof reportInput>

  const hold = (session: string, report: Report) => {
    mailbox.set(session, [...(mailbox.get(session) ?? []), { id: String(++reportSequence), report }])
  }

  const drawOf = (standing: Store): PrsDraw => ({ rows: standing.rows(), projects: standing.projectsOf(standing.rows()), readings: monitor.readingsOf(standing.listed()), switch: { name: side.switchName, mode: standing.read().switches[side.switchName] }, lead: { ref: side.lead.ref, name: side.lead.name }, repository: world.repository ?? "acme/repo", readAge: nowMs - standing.read().refreshedAt, restingUntil: standing.restingUntil(), isSeeded: standing.isSeeded(), unreadable: null, backlog: "backlog", reviewerRule: standing.reviewers.read(), offersReviewerRule: side.actions.includes("setReviewerRule"), leaseSessions: standing.leases.candidates().map((session) => ({ id: session.id, name: session.name, title: session.title })) })
  const painted: PrsDraw[] = []
  const stationTend: ReportTend = { board: boards.board, draw: async (draw) => { painted.push(draw) } }
  const reportsAction = reportAction<ReportTend, ReportCalled>({ storeOf: async () => store, drawOf, file: async (session, settled) => { hold(session, settled) } })

  const file = (session: string, report: ReportInput) => reportsAction.run(stationTend, report, { caller: agentCaller(session), sessions: [...worn].map(([id, refs]) => ({ id, refs })) })
  const currentHead = (number: number) => pull(number).head ?? headOf(number)
  const secondPassed = async (session: string, pr: number, head: string, summary: string, landing: { land: boolean; why: string; heldFor: HeldFor[] }) => {
    await file(session, { kind: "committed", head, summary })
    const fixer = roster.get(session)
    if (fixer !== undefined) roster.set(session, { ...atWork(fixer), running: false, ...TURN_ENDS.resting })
    await stationTick()
    const pass = [...happened].reverse().find((event) => event.kind === "started" && event.pr === pr && event.goal.startsWith("Second pass on PR"))
    if (pass === undefined || pass.kind !== "started") throw new Error(`#${pr} started no second pass.`)
    if (!landing.land) boards.draw(pass.session, PR_BOARD, [{ id: "ask", kind: "text", x: 0, y: 0, text: "What I am asking", group: HELD_SECTION.ask }])
    await file(pass.session, { kind: "second-pass", head, summary, ...landing, replies: [] })
    const live = roster.get(pass.session)
    if (live !== undefined) roster.set(pass.session, { ...atWork(live), running: false, ...TURN_ENDS.resting })
    await stationTick()
  }
  const subjectOf = (session: string): number => {
    const subject = store.subjectOfSession(session)
    if (subject === null) throw new Error(`No pull request remembers ${session}.`)
    return subject.pr
  }

  return {
    happened,
    files,
    githubQueryCount: () => githubQueries.length,
    readAt: () => store.readAt(),
    restingUntil: () => store.restingUntil(),
    leases: {
      book: () => leases.book(),
      feed: (project = "unfiled") => leases.feedOf(project),
      damageFeed: (text: string, project = "unfiled") => { const path = feedPath(leaseEnvironment, project); files.set(path, `${files.get(path) ?? ""}${text}`) },
      told: () => [...told],
      refuseTells: (reason: string) => { tellRefusal = reason },
      keeperWakes: () => [...keeperWakes],
      keeperOf: async (project: string) => keeperOf(await leases.keepers(), project),
      asks: async () => (await leases.keepers()).asks,
      worker: onBranch,
      exits: (sessionId: string) => { workerLives.set(sessionId, { alive: false, conversation: { status: "exited", turnEnd: { kind: "exited", code: 0 } } }) },
      parks: (sessionId: string) => { workerLives.set(sessionId, { alive: false, conversation: { status: "exited", turnEnd: { kind: "ended" } } }) },
      idles: (sessionId: string) => { workerLives.set(sessionId, { alive: true, conversation: { status: "idle" } }) },
      leaves: (sessionId: string) => { workerLives.set(sessionId, null) },
      archivedAway: (sessionId: string) => { workerEntries.delete(sessionId); workerLives.set(sessionId, null) },
      archive: (sessionId: string) => { const entry = workerEntries.get(sessionId); if (entry !== undefined) workerEntries.set(sessionId, { ...entry, archived: true }) },
      rests: (sessionId: string, said: string | null = null) => {
        workerLives.set(sessionId, { alive: true, conversation: { status: "idle" } })
        const entry = workerEntries.get(sessionId)
        if (entry !== undefined) workerEntries.set(sessionId, { ...entry, rested: { at: iso(nowMs), said } })
      },
      works: (sessionId: string) => {
        workerLives.delete(sessionId)
        const entry = workerEntries.get(sessionId)
        if (entry !== undefined) { const { rested: _, ...working } = entry; workerEntries.set(sessionId, working) }
      },
      supervisedBy: (sessionId: string, supervisor: string, role: "frontline" | "background" = "background") => {
        const entry = workerEntries.get(sessionId)
        if (entry !== undefined) workerEntries.set(sessionId, { ...entry, role, supervisor })
      },
      pushed: (sessionId: string, branches: string[]) => {
        const path = pushLogPath(leaseEnvironment)
        files.set(path, JSON.stringify(withPush(decodePushLog(files.get(path) ?? null), { at: iso(nowMs), sessionId, branches })))
      },
      file: (path: string) => { files.set(`${stateRoot(leaseEnvironment, "workers")}/${path}`, "filed") },
      answer: (askId: string) => { answeredAsks.add(askId) },
      unpushed: (sessionId: string, branch: string, ahead: number) => {
        const workspace = workerEntries.get(sessionId)?.workspace
        if (workspace !== undefined && "cwd" in workspace) unpushedIn.set(`${workspace.cwd}\0${branch}`, ahead)
      },
      gitCalls: () => [...gitCalls],
    },
    backlogAnswers: (id: string, outcome: TicketRequestOutcome) => { ticketRequests.set(id, outcome) },
    ticketRequests: () => [...ticketRequests.keys()],
    spawnedRefs: (session: string) => spawnedRefs.get(session),
    wornRefs: (session: string) => worn.get(session),
    renamed: () => [...renamed],
    githubQueries,
    ledger,
    now: () => nowMs,
    stateFile: () => files.get(statePath)!,
    keptRunComments: () => (JSON.parse(files.get(`${statePath}.run-comments.json`) ?? "[]") as { pr: number; id: number | null; run: { lane: string } }[]).map(({ pr, id, run }) => ({ pr, lane: run.lane, id })),
    writeState: (text: string) => { files.set(statePath, text) },
    stacksFile: () => files.get(`${statePath}.stacks.json`),
    setStacksFile: (text: string) => { files.set(`${statePath}.stacks.json`, text) },
    writeLadder: (ladders: Record<number, unknown>) => { files.set(`${statePath}.ladder.json`, JSON.stringify({ version: 1, ladders })) },
    writeBotRounds: (prs: Record<number, KeptBotRounds>) => { files.set(botRoundsPath(statePath), botRoundsText(new Map(Object.entries(prs).map(([pr, kept]) => [Number(pr), kept])))) },
    writeHandbacks: (text: string) => { files.set(`${statePath}.handbacks.json`, text) },
    handbacksFile: () => files.get(`${statePath}.handbacks.json`) ?? null,
    lastReadFile: () => files.get(`${statePath}.last-read.json`) ?? null,
    writeLastRead: (text: string) => { files.set(`${statePath}.last-read.json`, text) },
    tick: async () => {
      nowMs += 4 * MINUTE_MS
      await stationTick()
    },
    tickSoon: async () => {
      nowMs += MINUTE_MS / 2
      await stationTick()
    },
    prBoardOf: (session: string) => boards.shapesOn(session, PR_BOARD),
    drawOnPrBoard: (session: string, shapes: Parameters<typeof boards.draw>[2]) => boards.draw(session, PR_BOARD, shapes),
    drawAsk: (session: string, text = "What I am asking") => boards.draw(session, PR_BOARD, [{ id: "ask", kind: "text", x: 0, y: 0, text, group: HELD_SECTION.ask }]),
    boardPatches: () => boards.patches,
    monitorFailures: () => monitorFailures,
    readings: () => monitor.readingsOf(store.listed()),
    draw: (): PrsDraw => drawOf(store),
    painted: (): Seen[] => seenRows(painted.at(-1)?.rows ?? []),
    checksReads: () => checksReads,
    wait: (minutes: number) => { nowMs += minutes * MINUTE_MS; fireDue() },
    githubStallsOn: (pr: number) => { stalledPrs.add(pr) },
    githubAnswers: (pr: number) => { stalledPrs.delete(pr) },
    where: () => store.where(),
    whileGitHubAnswers: (meanwhile: () => Promise<void>) => { whileAnswering = meanwhile },
    whileDaemonStarts: (meanwhile: () => Promise<void>) => { whileStarting = meanwhile },
    refresh: async () => { store.quicken(); await store.tick() },
    reviewers: {
      set: (logins: string[], project: string | null = null) => store.reviewers.set({ logins, project }, "brian"),
      clear: () => store.reviewers.clear(),
      sourcesOf: (pr: number) => store.reviewers.sourcesOf(pr),
    },
    climb: (asker: Parameters<typeof store.climb>[0] = { ask: async () => null, answerOf: () => null, isOpen: () => false, withdraw: null, raised: () => [] }) => store.climb(asker),
    reboot: async () => { store = makeStore(io, side); await store.load(); await store.refresh() },
    rebootRemembering: async (pr: number, change: (memory: StoredMemory) => StoredMemory) => {
      const saved = JSON.parse(files.get(statePath)!) as { memories: Record<string, StoredMemory> }
      files.set(statePath, JSON.stringify({ ...saved, memories: { ...saved.memories, [pr]: change(saved.memories[String(pr)]!) } }))
      store = makeStore(io, side)
      await store.load()
      await store.refresh()
    },
    githubFailsOuterReads: (...messages: string[]) => { outerFailures.push(...messages) },
    githubFailsBatchedReads: (...messages: string[]) => { batchFailures.push(...messages) },
    githubRefusesFor: (minutes: number) => { refusingUntil = nowMs + minutes * MINUTE_MS },
    daemonHoldsAborts: () => {
      const held = Promise.withResolvers<void>()
      abortHeld = held.promise
      return () => { abortHeld = null; held.resolve() }
    },
    daemonArchivesTaking: (ms: number) => { archiveMs = ms },
    daemonRefusesArchiveOf: (session: string, reason: string | null) => { if (reason === null) archiveRefusals.delete(session); else archiveRefusals.set(session, reason) },
    daemonRefusesStarts: (reason: string | null) => { daemonRefusal = reason },
    daemonRefusesStartsOn: (pr: number, reason: string | null) => { if (reason === null) startRefusals.delete(pr); else startRefusals.set(pr, reason) },
    githubRefusesComments: (reason: string | null) => { commentRefusal = reason },
    githubRefusesCommentsOn: (pr: number, reason: string | null) => { if (reason === null) commentRefusals.delete(pr); else commentRefusals.set(pr, reason) },
    githubRefusesCompare: (reason: string | null) => { compareRefusal = reason },
    pushesBring: (head: string, changes: PushedChanges | null) => { pushedChanges.set(head, changes) },
    githubRefusesCommentDeletes: (reason: string | null) => { commentDeleteRefusal = reason },
    githubRefusesBody: (reason: string | null) => { bodyRefusal = reason },
    body: (pr: number) => bodies.get(pr) ?? "",
    writeBody: (pr: number, body: string) => { bodies.set(pr, body) },
    githubForgetsNotices: (number: number) => { said.delete(number) },
    githubDeletesComment: (id: number) => { for (const [pr, comments] of said) said.set(pr, comments.filter((comment) => comment.id !== `said-${id}`)) },
    githubRefusesHeadOnce: (reason: string) => { headRefusal = reason },
    githubHoldsNextPost: () => {
      let release!: (lost: string | null) => void
      postHold = new Promise<string | null>((resolve) => { release = resolve })
      return release
    },
    githubCancelsPostOnce: (reason: string) => { postCancels.push(reason) },
    githubRefusesPostAfterEffectOnce: (reason: string) => { postRefusalsAfterEffect.push(reason) },
    githubRefusesReviews: (reason: string | null) => { reviewRefusal = reason },
    reviewAttempts: () => reviewAttempts,
    githubRefusesAckOnce: (reason: string) => { acknowledgeRefusal = reason },
    acknowledgedReports: () => [...acknowledgedReports],
    githubBreaksNestedCursorOnce: (how: "missing" | "stalled" | "cyclic") => { nestedCursorFault = how },
    whileNestedGitHubAnswers: (change: () => void) => { duringNestedRead = change },
    whileEveryNestedGitHubAnswers: (change: (() => void) | null) => { duringEveryNestedRead = change },
    githubRefusesRestoreOnce: (reason: string) => { restoreRefusal = reason },
    githubRefusesAutoMergeOnce: (reason: string) => { autoMergeRefusal = reason },
    githubRefusesDraftOnce: (reason: string) => { draftRefusal = reason },
    githubRefusesAutoMergeOffOnce: (reason: string) => { autoMergeOffRefusal = reason },
    githubRefusesRebaseOnce: (reason: string) => { rebaseRefusal = reason },
    githubRefusesCloseOnce: (reason: string) => { closeRefusal = reason },
    githubRefusesUndraftAfterEffectOnce: (reason: string) => { undraftRefusalAfterEffect = reason },
    githubRefusesUndraft: (reason: string | null) => { undraftRefusal = reason },
    duringUndraft: (change: () => void) => { duringUndraft = change },
    ledgerRefuses: (reason: string | null) => { ledgerRefusal = reason },
    leaseReady: (requestId: string) => { readyLeases.add(requestId) },
    checkerUnavailableFor: (session: string, output = `${CHECKER_UNAVAILABLE}\nCall: bash git status`) => { checkerOutages.set(session, output); isCheckerAnswering = false },
    checkerBack: () => { checkerOutages.clear(); isCheckerAnswering = true },
    decisionSavedFor: (session: string) => { decisionsSaved.set(session, [...(decisionsSaved.get(session) ?? []), nowMs]) },
    gitRefusesPushOnce: (reason: string) => { gitPushRefusal = reason },
    gitPushFailsOnce: (reason: string) => { gitPushFailure = reason },
    gitPushesAsRebase: () => { gitPushOnto = "base" },
    fileReportFailsOnce: (reason: string) => { fileReportRefusal = reason },
    fileRefusesIn: (writesBefore: number, reason: string) => { fileRefusal = { writesBefore, reason } },
    fileRefusesOnceAt: (suffix: string, reason: string) => { fileRefusalAt = { suffix, reason } },
    daemonLoses: (session: string) => { lost.add(session) },
    daemonArchives: (session: string) => { shelved.add(session) },
    rosterDrops: (session: string) => { unlisted.add(session) },
    daemonRefusesCardOf: (session: string, words: string) => { const live = roster.get(session); if (live !== undefined) roster.set(session, { ...live, cardRefused: words }) },
    daemonDrawsCardOf: (session: string) => { const live = roster.get(session); if (live !== undefined) { const { cardRefused: _, ...drawn } = live; roster.set(session, drawn) } },
    isArchived: (session: string) => shelved.has(session),
    daemonRefusesRestoreOnce: (reason: string) => { archiveRefusal = reason },
    daemonRefusesMoveOnce: (reason: string) => { moveRefusal = reason },
    github: (number: number, over: Partial<Pull>) => { pulls.set(number, { ...pull(number), ...over }) },
    workersAnswer: (reply: string) => {
      for (const [id, request] of revisionRequests) if (request.state === "pending") revisionRequests.set(id, { id, revision: request.revision, state: "answered", answer: { sessionId: "workers-session", reply } })
    },
    workersRefuse: (refusal: string) => {
      for (const [id, request] of revisionRequests) if (request.state === "pending") revisionRequests.set(id, { id, revision: request.revision, state: "refused", refusal })
    },
    adopt: (number: number, session = `author-${number}`, handback: Handback | null = null) => {
      const handed: Session = { id: session, running: true, heldBy: null, checkout: `/clones/hand-${number}`, startedAt: nowMs, lastActiveAt: nowMs }
      if (arrived.delete(session)) roster.set(session, handed)
      return store.actions.adopt(number, handed, handback)
    },
    worker: (session: string, state: WorkerState, error?: Session["error"]) => {
      const live = roster.get(session)
      if (live === undefined) throw new Error(`No worker ${session} on the roster.`)
      if (state === "archived") {
        roster.delete(session)
        shelved.add(session)
        return
      }
      roster.set(session, { ...atWork(live), running: state === "running", lastActiveAt: state === "running" ? nowMs : live.lastActiveAt, ...TURN_ENDS[state], ...(error === undefined ? {} : { error }) })
    },
    steer: (session: string) => {
      const live = roster.get(session)
      if (live === undefined || !live.running) throw new Error(`No running worker ${session} to steer.`)
      roster.set(session, { ...live, inputRevision: (live.inputRevision ?? 0) + 1, lastPromptAt: nowMs, lastActiveAt: nowMs })
    },
    mailed: (session: string) => {
      const live = roster.get(session)
      if (live === undefined || !live.running) throw new Error(`No running worker ${session} to mail.`)
      roster.set(session, { ...live, inputRevision: (live.inputRevision ?? 0) + 1, lastActiveAt: nowMs })
    },
    waitsForMemory: (session: string, waiting: boolean) => {
      const live = roster.get(session)
      if (live === undefined) throw new Error(`No worker ${session} on the roster.`)
      const { waitingForMemory: _waiting, ...rest } = live
      roster.set(session, waiting ? { ...rest, running: false, waitingForMemory: true } : { ...rest, running: true, lastActiveAt: nowMs })
    },
    waitsForAgent: (session: string, untilMinutes: number, alive: boolean) => {
      const live = roster.get(session)
      if (live === undefined) throw new Error(`No worker ${session} on the roster.`)
      roster.set(session, { ...live, running: false, waitingForAgent: true, waitingUntil: nowMs + untilMinutes * 60_000, alive })
    },
    heldBy: (session: string, child: string | null) => {
      const live = roster.get(session)
      if (live === undefined) throw new Error(`No worker ${session} on the roster.`)
      roster.set(session, child === null ? { ...live, heldBy: null } : { ...live, running: true, heldBy: child })
    },
    press: {
      review: (pr: number, words?: string, caller: Presser = "user", writes = true) => store.actions.review(pr, words ?? null, speakerOf(caller), writes),
      fix: (pr: number, words?: string, caller: Presser = "user", checked: string | null = null) => store.actions.fix(pr, words ?? null, speakerOf(caller), AUTHORITY[caller], checked),
      verdict: (pr: number) => store.actions.verdict(pr),
      followups: (pr: number) => store.actions.followups(pr),
      refile: (pr: number) => store.actions.refile(pr),
      stop: (pr: number) => store.actions.stop(pr),
      toWorkers: (pr: number, sender: Sender = { kind: "person", reason: null }) => store.actions.toWorkers(pr, sender),
      post: (pr: number) => store.actions.post(pr),
      discard: (pr: number) => store.actions.discard(pr),
      talk: (pr: number, words: string, caller: Presser = "user") => store.actions.send(pr, words, speakerOf(caller)),
      answer: (pr: number, words: string, caller: Presser = "user") => store.actions.answer(pr, words, speakerOf(caller)),
      choose: (pr: number, option: number, caller: Presser = "user") => store.actions.choose(pr, option, speakerOf(caller), AUTHORITY[caller], (label) => label),
      mute: (pr: number) => store.actions.mute(pr),
      unmute: (pr: number) => store.actions.unmute(pr),
      push: (pr: number, caller: "user" | "agent" = "user") => store.actions.push(pr, caller),
      autoMerge: (pr: number, on: boolean, by: Actor = BRIAN) => store.leases.acting(by, () => store.actions.autoMerge(pr, on)),
      setDraft: (pr: number, draft: boolean, by: Actor = BRIAN) => store.leases.acting(by, () => store.actions.setDraft(pr, draft)),
      close: (pr: number) => store.actions.close(pr),
      rebase: (pr: number, caller: "user" | "agent" = "user", by: Actor = BRIAN) => store.leases.acting(by, () => store.actions.rebase(pr, caller)),
      squash: (pr: number, caller: "user" | "agent" = "user", by: Actor = BRIAN) => store.leases.acting(by, () => store.actions.squash(pr, caller)),
      switch: (name: "fixing" | "reviewing", mode: Mode) => store.actions.setSwitch(name, mode),
      delegateLease: (pr: number, session: string, verbs: readonly LeaseVerb[], asLead = false) => store.leases.delegate(pr, session, verbs, asLead),
      releaseLease: (pr: number, session: string, asLead = false) => store.leases.release(pr, session, asLead),
      declineLease: (pr: number, session: string, verb: LeaseVerb, why: string) => store.leases.decline(pr, session, verb, why),
      setGate: (pr: number, by: Actor, gate: GateInput) => store.leases.setGate(pr, by, gate),
      liftGate: (pr: number, name: string) => store.leases.liftGate(pr, name),
      block: (pr: number, by: Blocking, input: BlockInput) => store.leases.block(pr, by, input),
      unblock: (pr: number, by: Blocking, id: string) => store.leases.unblock(pr, by, id),
      mergeRules: (pr: number, rules: string[], by: Actor = BRIAN, forWorkers: (setBy: string) => boolean = () => false) => store.mergeRules.set(pr, by, rules, forWorkers),
      ruleMet: (pr: number, rule: "preview" | "testRecord", link: string, by: Actor = BRIAN) => store.mergeRules.met(pr, by, rule, link),
      startPreview: (pr: number, by: PreviewCaller) => store.previews.start(pr, by),
      previewAsk: (pr: number, by: PreviewCaller, question: string, asker: PreviewAsker) => store.previews.ask(pr, by, question, asker),
      finishPreview: (pr: number, by: PreviewCaller, finish: Finish) => store.previews.finish(pr, by, finish),
      askLease: (pr: number, session: string, why: string) => store.leases.ask(pr, { kind: "session", id: session, name: workerEntries.get(session)?.slot ?? session }, why),
      decideLease: (pr: number, by: Actor, decision: Decision) => store.leases.decide(pr, by, decision),
      leases: (pr: number | null = null) => store.leases.read(pr),
      reassignLease: (pr: number, to: string, by: Actor = BRIAN) => store.leases.reassign(pr, by, to),
    },
    reports: {
      question: async (session: string, report: { pr: number; question: string; head?: string; options?: readonly OptionInput[]; summary?: string; verdict?: "APPROVE" | "REQUEST_CHANGES"; findings?: string[] }) => { await file(session, { kind: "question", question: report.question, head: report.head ?? currentHead(report.pr), options: report.options === undefined ? [] : [...report.options], ...(report.summary === undefined ? {} : { summary: report.summary }), ...(report.verdict === undefined ? {} : { verdict: report.verdict }), ...(report.findings === undefined ? {} : { findings: report.findings }) }) },
      review: async (session: string, report: ReviewReport) => {
        const simplification = report.simplification ?? (store.subjectOfSession(session)?.lane === "self-review" ? "No simplification changes retained." : undefined)
        return await file(session, { kind: "reviewed", head: report.head ?? currentHead(report.pr), summary: "APPROVE at the real head.", verdict: report.event ?? "APPROVE", findings: report.findings ?? [], land: report.hold !== true, heldFor: report.hold === true ? report.heldFor ?? ["first-time"] : [], why: report.why ?? (report.hold === true ? "held for your eyes" : "one finding, already addressed"), ...(simplification === undefined ? {} : { simplification }) })
      },
      fix: async (session: string, report: FixReportInput) => {
        const verdict = report.verdict ?? "already-fixed"
        const filed = async (body: ReportInput) => { await file(session, body) }
        const committing = isCommitsOnly(worn.get(session))
        if (verdict === "fixed" && !committing) return await filed({ kind: "pushed", head: report.pushed ?? report.head ?? currentHead(report.pr), summary: report.summary ?? "done", why: report.why ?? "one-line fix, tests green" })
        if (verdict === "ready" && !committing) return await filed({ kind: "ready", head: report.prepared ?? PREPARED_HEAD, summary: report.summary ?? "done", heldFor: report.heldFor ?? ["bigger-than-ask"], why: report.why ?? "touches ground the ask did not name" })
        if (verdict === "fixed") return await secondPassed(session, report.pr, report.pushed ?? report.head ?? currentHead(report.pr), report.summary ?? "done", { land: true, why: report.why ?? "one-line fix, tests green", heldFor: [] })
        if (verdict === "ready") return await secondPassed(session, report.pr, report.prepared ?? PREPARED_HEAD, report.summary ?? "done", { land: false, why: report.why ?? "touches ground the ask did not name", heldFor: report.heldFor ?? ["bigger-than-ask"] })
        if (verdict === "needs-brian") return await filed({ kind: "question", question: report.questions?.[0] ?? report.summary ?? "?", options: [] })
        if (verdict === "already-fixed") return await filed({ kind: "nothing", reason: report.summary ?? "nothing to do" })
        return await filed({ kind: "failed", reason: report.summary ?? verdict })
      },
      filed: async (session: string, report: ReportInput) => { await file(session, report) },
      beforeTheSplit: async (session: string, report: ReportInput) => {
        worn.set(session, (worn.get(session) ?? []).filter((ref) => ref.kind !== COMMITS_ONLY_REF))
        await file(session, report)
      },
      committed: async (session: string, report: { pr: number; head?: string; summary?: string }) => { await file(session, { kind: "committed", head: report.head ?? PREPARED_HEAD, summary: report.summary ?? "fixed the failing check, tests green" }) },
      escalate: async (session: string, report: { pr: number; tried: string; why: string }) => { await file(session, { kind: "escalate", tried: report.tried, why: report.why }) },
      secondPass: async (session: string, report: { pr: number; head: string; land: boolean; why?: string; summary?: string; heldFor?: HeldFor[]; replies?: { threadId: string; outcome: "fixed" | "no-change" | "asked"; body: string; resolve: boolean }[] }) => { await file(session, { kind: "second-pass", head: report.head, summary: report.summary ?? "read the first line's commit, tests green", land: report.land, why: report.why ?? "one-line fix, tests green", heldFor: report.land ? [] : report.heldFor ?? ["evidence-thin"], replies: report.replies ?? [] }) },
      blocked: async (session: string, report: { pr: number; reason: string; waitsOn: { kind: "pr-merged"; pr: number } | { kind: "lease-ready"; requestId: string } }) => { await file(session, { kind: "blocked", reason: report.reason, waitsOn: report.waitsOn }) },
      ejection: async (session: string, report: { pr: number; isFlaky: boolean; check: string; why: string }) => { await file(session, { kind: "ejection", isFlaky: report.isFlaky, check: report.check, why: report.why }) },
      followups: async (session: string, report: { pr: number; followups: Followup[] }) => { await file(session, { kind: "followups", followups: report.followups }) },
      progress: (session: string, input: ProgressInput) => store.progress(session, input),
      refused: async (session: string, why: string) => { await store.actions.refuse(subjectOf(session), why) },
      unadmitted: (session: string, report: Report) => { hold(session, report) },
    },
    seen: (): Seen[] => seenRows(store.rows()),
    rows: () => store.rows(),
    cells: () => {
      const rows = store.rows()
      return cellsOfPage(pageOf(rows, store.projectsOf(rows)))
    },
    corruptHandoffClaim: (pr: number, payload: string) => {
      const state = JSON.parse(files.get(statePath) ?? "{}") as { memories?: Record<string, { uncertainEffects?: Record<string, unknown> }>; engine?: { assignments?: { id: string }[] } };
      const memory = state.memories?.[String(pr)];
      const assignment = state.engine?.assignments?.[0];
      if (memory === undefined || assignment === undefined) throw new Error(`#${pr} has no memory and assignment to plant a corrupt handoff claim on.`);
      memory.uncertainEffects = { ...memory.uncertainEffects, [`manual:${pr}:fix:1:9`]: { kind: "manual", lane: "fix", assignmentId: assignment.id, created: false, status: "uncertain", intent: { kind: "prs.to-workers", payload } } };
      files.set(statePath, JSON.stringify(state));
    },
    store: () => store,
    wear: (session: string, refs: readonly SessionRef[]) => { worn.set(session, refs) },
    leadMails: (): readonly { body: string; requestId: string }[] => [...leadMails],
    callerMails: (): readonly { sessionId: string; body: string; requestId: string }[] => [...callerMails],
    callerGone: (sessionId: string) => { goneCallers.add(sessionId) },
    troubles: (): string => [...store.read().memories].flatMap(([pr, memory]) => memory.troubles.map((trouble) => `#${pr} ${trouble.kind}: ${trouble.why}`)).join("\n"),
    warnings: () => warnings,
    logged: () => logged,
    reviewerCannotRestart: (why: string) => { reviewerRefusal.restart = why },
    reviewerFolderCannotReset: (why: string) => { reviewerRefusal.reset = why },
    explain: (pr: number) => store.explain(pr),
    remembered: async (pr: number): Promise<Memory> => {
      const memory = store.read().memories.get(pr)
      const session = memory === undefined ? null : currentSession(memory)
      return {
        session: session?.id ?? null,
        checkout: session?.checkout ?? null,
        draft: memory?.draft == null ? null : { head: memory.draft.head, event: memory.draft.verdict },
        kept: memory?.kept == null ? null : { head: memory.kept.head, event: memory.kept.verdict },
        instructions: memory?.instruction == null ? [] : [memory.instruction.text],
        isMuted: memory?.mutedAt != null,
        landing: memory?.landing == null ? null : { land: memory.landing.land, why: memory.landing.why, verdict: memory.landing.verdict ?? null },
        failedAt: Object.values(memory?.failures ?? {})[0]?.at ?? null,
      }
    },
    dispose: () => {},
  }
}

export type Tend = Awaited<ReturnType<typeof tendOf>>

export const firstBriefing = (tend: Tend): { started: Extract<Happened, { kind: "started" }>; next: Happened | undefined } => {
  const at = tend.happened.findIndex((event) => event.kind === "started")
  if (at < 0) throw new Error("No worker started.")
  return { started: tend.happened[at] as Extract<Happened, { kind: "started" }>, next: tend.happened[at + 1] }
}
