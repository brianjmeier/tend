import { NO_BOT_ROUNDS, NO_CLIMB } from "../memory"
import { UNTRIAGED } from "../comment-triage"

import { isReviewFeedbackComment, NO_REVIEW_BOT_NUDGE, owesCommentedReview, rereviewOwedByOf, type GitHubFacts, type Queue, type Thread as Fact } from "../facts"
import { MAX_ATTEMPTS } from "../lib/lanes/memory"
import { EMPTY_MEMORY, type Memory, type PullRequest, type Session } from "../memory"
import { ATTENTION_ORDER, type Attention } from "../lib/inbox"
import { builtTicketsOf, filedAsOfTickets, projectIndexOf, projectsNamed } from "../lib/projects"
import { NO_ITEMS } from "../lib/item-shapes"
import { emptyLedger } from "../lib/rules-engine"
import { flatten, nodesOf, pageOf, rowsOfPage, type Page } from "../page"
import { withParents } from "../store"
import { prReadingOf } from "../checks"
import { isOnlyWaiting, PRESS, rowOf, type ChecksReading, type Row } from "../view"
import { DEV, headOf, loginOf, ME, myVerdictStateOf, NOW, type HeldFor, type Remembered, type Seen, type Thread, type World, type WorldPull } from "./world"

const OLDER_HEAD = "f".repeat(40)
const HOUR_MS = 3_600_000
export const BASE_HEAD = "c".repeat(40)

const threadOf = (thread: Thread, dev: string, number: number, index: number): Fact => ({
  id: thread.id ?? `${number}-thread-${index}`,
  lastId: thread.lastId ?? `${number}-thread-${index}-comment`,
  lastByBot: thread.lastByBot ?? (thread.isBot === true && (thread.lastBy === undefined || thread.lastBy === thread.by)),
  where: thread.line === undefined ? thread.path ?? "src/a.ts" : `${thread.path ?? "src/a.ts"}:${thread.line}`,
  firstLine: thread.words ?? "a finding",
  isResolved: thread.isResolved ?? false,
  openedBy: loginOf(thread.by, dev),
  openedByBot: thread.isBot ?? false,
  openedIn: thread.in ?? "COMMENTED",
  severity: thread.severity ?? null,
  lastBy: loginOf(thread.lastBy ?? thread.by, dev),
})

export const factsOf = (pull: WorldPull, world: World): GitHubFacts => {
  const dev = world.me ?? DEV
  const now = Date.parse(world.now ?? NOW)
  const author = loginOf(pull.author ?? "reviewer-alpha", dev)
  const head = pull.head ?? headOf(pull.number)
  const ci = pull.ci ?? "green"
  const threads = (pull.threads ?? []).map((thread, index) => threadOf(thread, dev, pull.number, index))
  const changesRequestedAtOlderHeadBy = (pull.changesRequestedAtOlderHeadBy ?? []).map((login) => loginOf(login, dev))
  const requestedReviewers = (pull.requestedReviewers ?? []).map((login) => loginOf(login, dev))
  const changesRequestedAtHeadBy = [...(pull.changesRequestedBy ?? []).map((login) => loginOf(login, dev)), ...(pull.reviewBot === "changesRequested" ? [world.reviewBot ?? "coderabbitai"] : [])]
  const myReviewedAt = pull.myReviewSubmittedAt ?? now - (pull.myReviewAt === head ? 59 : 61) * 60_000
  const mentionsMe = new RegExp(`@${dev}\\b`, "i")
  const isRelevantAsk = (by: string | undefined, words: string | undefined) => loginOf(by ?? pull.author ?? "reviewer-alpha", dev) === author && mentionsMe.test(words ?? `@${dev} re-review`) && /\bre-?review\b|\banother round\b|\breview again\b/i.test(words ?? `@${dev} re-review`)
  const initialAsk = pull.rereviewAsk
  const initialAskedAt = initialAsk?.beforeMyReview ? myReviewedAt - 60_000 : initialAsk?.at ?? now - 5 * 60_000
  const heldNoticeAt = pull.heldNoticeAt
  const reviewAsks = [
    ...(initialAsk === undefined || !isRelevantAsk(initialAsk.by, initialAsk.words) ? [] : [{ id: `${pull.number}-ask-${initialAskedAt}`, createdAt: initialAskedAt, kind: "comment" as const }]),
    ...(pull.rereviewAsks ?? []).filter((ask) => isRelevantAsk(ask.by, ask.words)).map((ask) => ({ id: ask.id, createdAt: ask.at, kind: "comment" as const })),
    ...(pull.reviewRequestEvents ?? []).filter((ask) => loginOf(ask.by ?? pull.author ?? "reviewer-alpha", dev) === author && loginOf(ask.reviewer ?? "me", dev) === dev).map((ask) => ({ id: ask.id, createdAt: ask.at, kind: "requested" as const })),
  ]
  const committedAt = now - (pull.headAgeMinutes ?? 60) * 60_000
  const standaloneReviewCommentsAtHead = (pull.comments ?? [])
    .filter((comment) => loginOf(comment.by ?? "reviewer-alpha", dev) !== dev && loginOf(comment.by ?? "reviewer-alpha", dev) !== author && comment.at > committedAt)
    .filter((comment) => isReviewFeedbackComment(world.reviewBot ?? "coderabbitai")({ author: { __typename: comment.isBot === true ? "Bot" : "User", login: loginOf(comment.by ?? "reviewer-alpha", dev) }, body: comment.words ?? "Please check this before merging." }))
    .map((comment) => ({ id: comment.id, by: loginOf(comment.by ?? "reviewer-alpha", dev), byBot: comment.isBot === true, firstLine: comment.words ?? "", triage: UNTRIAGED }))
  return {
    number: pull.number,
    title: pull.title ?? `PR ${pull.number}`,
    url: `https://github.com/${world.repository ?? "acme/repo"}/pull/${pull.number}`,
    author,
    head,
    headRef: pull.branch ?? `${author}/the-${pull.number}`,
    baseRef: pull.base ?? "main",
    baseHead: pull.baseHead ?? BASE_HEAD,
    openedAt: now - (pull.waitingHours ?? 1) * HOUR_MS,
    openedAgeMs: (pull.waitingHours ?? 1) * HOUR_MS,
    isDraft: pull.isDraft ?? false,
    isMerged: pull.isMerged ?? false,
    isAdr: pull.isAdr ?? false,
    isCrossRepository: pull.isCrossRepository ?? false,
    promoteFrom: null,
    promoteOccurrence: null,
    hasConflicts: pull.hasConflicts ?? false,
    isCiFailing: ci === "failing",
    isCiGreen: ci === "green",
    threads,
    hasChangesRequested: (pull.changesRequestedBy ?? []).length > 0 || (pull.changeRequestsAtHead ?? []).length > 0 || pull.reviewBot === "changesRequested",
    changesRequestedAtHeadBy: [...changesRequestedAtHeadBy, ...(pull.changeRequestsAtHead ?? []).map((review) => loginOf(review.by, dev))],
    changeRequestsAtHead: [...(pull.changesRequestedBy ?? []).map((login, index) => ({ id: `${pull.number}-change-${head}-${index}`, by: loginOf(login, dev), byBot: false, firstLine: "" })), ...(pull.changeRequestsAtHead ?? []).map((review) => ({ id: review.id, by: loginOf(review.by, dev), byBot: false, firstLine: "" })), ...(pull.reviewBot === "changesRequested" ? [{ id: `${pull.number}-bot-change-${head}`, by: world.reviewBot ?? "coderabbitai", byBot: true, firstLine: "" }] : [])],
    standaloneReviewCommentsAtHead,
    commentedReviewsAtHead: (pull.recordedReviews ?? [])
      .filter((review) => owesCommentedReview({ state: review.state, head: review.head, by: loginOf(review.by, dev), byBot: review.isBot === true, body: review.body }, head, author, dev))
      .map((review) => ({ id: review.id, by: loginOf(review.by, dev), byBot: review.isBot === true, firstLine: review.body })),
    approvals: [...new Map((pull.recordedReviews ?? []).filter((review) => review.state !== "COMMENTED").map((review) => [loginOf(review.by, dev), review])).values()]
      .filter((review) => review.state === "APPROVED" && review.isBot !== true && review.isOutsider !== true && loginOf(review.by, dev) !== author)
      .map((review) => ({ id: review.id, by: loginOf(review.by, dev), body: review.body, head: review.head })),
    changesRequestedAtOlderHeadBy,
    reviewAsks,
    heldReplyAsks: heldNoticeAt === undefined ? [] : reviewAsks.filter((ask) => ask.createdAt > heldNoticeAt),
    requestedReviewers,
    rereviewOwedBy: rereviewOwedByOf(changesRequestedAtOlderHeadBy, requestedReviewers, { me: dev, reviewBot: world.reviewBot ?? "coderabbitai" }),
    offHoursDismissals: [],
    approvalsShort: pull.isApprovalShort ? 1 : 0,
    lastCommitBy: loginOf(pull.lastCommitBy ?? pull.author ?? "reviewer-alpha", dev),
    myLastReviewAt: pull.myReviewAt ?? null,
    myLastReviewSubmittedAt: pull.myReviewAt === undefined ? null : myReviewedAt,
    authoredReviews: (pull.recordedReviews ?? []).filter((review) => loginOf(review.by, dev) === dev).map((review) => ({ id: review.id, head: review.head, state: review.state, body: review.body })),
    authoredComments: [],
    myLastVerdict: pull.myVerdictAt === undefined ? null : { head: pull.myVerdictAt, state: myVerdictStateOf(pull) },
    isApproved: pull.isApproved ?? false,
    isAutoMergeOn: pull.isAutoMergeOn ?? false,
    autoMergeMethod: pull.isAutoMergeOn ? pull.autoMergeMethod ?? "squash" : null,
    isQueued: pull.isQueued ?? false,
    dequeued: pull.dequeuedReason === undefined ? null : { id: pull.dequeuedEventId ?? `${pull.number}-removed-${head}-${pull.dequeuedReason}`, reason: pull.dequeuedReason, at: DEQUEUED_AT },
    queue: queueOf(pull),
    headAgeMs: (pull.headAgeMinutes ?? 60) * 60_000,
    reviewBotReviewedAt: pull.reviewBot === "reviewedHead" ? head : pull.reviewBot === "reviewedOlderHead" ? OLDER_HEAD : null,
    reviewBotVerdictAtHead: null,
    hasNudgedThisHead: pull.hasNudgedThisHead ?? false,
    reviewBotNudge: NO_REVIEW_BOT_NUDGE,
    isReviewBotRunning: pull.reviewBotCheck === "pending",
    ciGap: "none",
    isCiDoneAndGreen: pull.ci === undefined || pull.ci === "green" || pull.ci === "unknown",
    passedChecks: { green: ["build", "test"], failing: ["build"], running: ["build"], unknown: [] }[pull.ci ?? "green"],
    reviewClaim: claimOf(pull, dev, now),
    isRereviewAsked: reviewAsks.some((ask) => ask.kind === "comment" && ask.createdAt > (pull.myReviewAt === undefined ? 0 : myReviewedAt)),
    isRereviewAskedSinceHeld: heldNoticeAt !== undefined && reviewAsks.some((ask) => ask.kind === "comment" && ask.createdAt > heldNoticeAt),
  }
}

const DEQUEUED_AT = "2026-10-08T21:30:30Z"
const queueOf = (pull: WorldPull): Queue => {
  if (pull.isQueued === true) return { kind: "queued", position: pull.queuePosition ?? 1 }
  if (pull.dequeuedReason !== undefined) return { kind: "removed", id: pull.dequeuedEventId ?? `${pull.number}-removed-${pull.head ?? headOf(pull.number)}-${pull.dequeuedReason}`, reason: pull.dequeuedReason, at: DEQUEUED_AT }
  return { kind: "none" }
}

const claimOf = (pull: WorldPull, dev: string, now: number): GitHubFacts["reviewClaim"] => {
  const claim = pull.reviewClaim
  if (claim === undefined || claim.isClosed || claim.atOlderHead || claim.isReviewed) return null
  const ageMs = (claim.hoursAgo ?? 1) * HOUR_MS
  return { agent: claim.agent ?? "prra", by: loginOf(claim.by, dev), createdAt: now - ageMs, ageMs }
}

const sessionOf = (pull: WorldPull, now: number): Session | null => {
  const remembered = pull.remembered ?? {}
  const running = remembered.fix?.state === "running" || remembered.review !== undefined || remembered.session?.state === "running"
  const id = remembered.fix?.sessionId ?? remembered.review?.sessionId ?? remembered.session?.id ?? remembered.hand
  if (id === undefined && !running) return null
  return { id: id ?? `sess-${pull.number}`, running, heldBy: remembered.fix?.heldBy ?? null, checkout: `/clones/${pull.number}`, startedAt: now, lastActiveAt: now, ...(remembered.session?.role === "hand" ? { adopted: true } : {}) }
}

const HELD_FOR_YOUR_EYES = "held for your eyes"
const FIRST_TIME: HeldFor[] = ["first-time"]

const landingOf = (remembered: Remembered, head: string): Memory["landing"] => {
  if (remembered.landing !== undefined) return { ...remembered.landing, heldFor: remembered.landing.heldFor ?? [], stamp: head }
  if (remembered.draft === undefined) return null
  return { by: "review", stamp: remembered.draft.head ?? head, land: false, why: remembered.draft.why ?? HELD_FOR_YOUR_EYES, heldFor: remembered.draft.heldFor ?? FIRST_TIME }
}

export const memoryOf = (pull: WorldPull, world: World): Memory => {
  const remembered = pull.remembered ?? {}
  const draft = remembered.draft
  const head = pull.head ?? headOf(pull.number)
  const isMine = loginOf(pull.author ?? "reviewer-alpha", world.me ?? DEV) === (world.me ?? DEV)
  const mutedAt = remembered.muted === undefined ? null : isMine ? "*" : remembered.muted === "atHead" ? head : OLDER_HEAD
  const now = Date.parse(world.now ?? NOW)
  const session = sessionOf(pull, now)
  return {
    ...EMPTY_MEMORY,
    sessions: session === null ? {} : { [remembered.review === undefined && remembered.session?.role !== "review" ? "fix" : "review"]: session },
    question: remembered.fix?.state === "question" ? { text: remembered.fix.question ?? "", options: remembered.fix.options ?? [] } : null,
    instruction: remembered.instruction === undefined ? null : { text: remembered.instruction, by: "user" },
    draft: draft === undefined ? null : { kind: "reviewed", head: draft.head ?? head, summary: "", verdict: draft.event, findings: Array.from({ length: draft.findings ?? 0 }, (_, index) => `finding ${index + 1}`), land: false, why: draft.why ?? HELD_FOR_YOUR_EYES, heldFor: draft.heldFor ?? FIRST_TIME },
    kept: remembered.kept === undefined ? null : { kind: "reviewed", head, summary: remembered.kept.summary, verdict: remembered.kept.event, findings: Array.from({ length: remembered.kept.findings ?? 0 }, (_, index) => `finding ${index + 1}`), land: true, why: remembered.kept.why, heldFor: [] },
    handled: { ...(remembered.isHandledAtHead ? { review: head } : {}), ...(remembered.selfReviewedAtHead ? { "self-review": head } : {}), ...(remembered.landing === undefined ? {} : { [remembered.landing.by]: head }) },
    landing: landingOf(remembered, head),
    refusal: remembered.refusal === undefined ? null : { why: remembered.refusal },
    ...(remembered.hasGivenUpAtHead ? { failures: { fix: { at: head, count: MAX_ATTEMPTS, why: "", retryable: true, by: "worker" as const, limitsKnown: true } } } : {}),
    mutedAt,
  }
}

export const pullsOf = (world: World): PullRequest[] => {
  const memories = new Map(world.prs.map((pull) => [pull.number, memoryOf(pull, world)]))
  return withParents(world.prs.map((pull) => factsOf(pull, world)), memories, 0, new Map(), new Map(), new Map(), new Map(), () => ({ gates: [], lease: null }), () => NO_CLIMB, () => NO_BOT_ROUNDS)
}

export const indexOfWorld = (world: World) => projectIndexOf(world.backlog ?? NO_ITEMS)

export const rowsOf = (world: World): Row[] =>
  pullsOf(world).filter((pr) => !pr.gh.isMerged).map((pr) => rowOf(pr, world.me ?? DEV, { fixing: world.switches?.fixing ?? "off", reviewing: world.switches?.reviewing ?? "off" }, Date.parse(world.now ?? NOW), emptyLedger(), { index: indexOfWorld(world), builtTicketOf: builtTicketsOf(world.backlog ?? NO_ITEMS, "monorepo"), filedAsOf: filedAsOfTickets(world.backlog ?? NO_ITEMS), refs: new Map(Object.entries(world.refs ?? {})) }, null))

const seenOf = (row: Row): Seen => ({
  number: row.number,
  plate: row.plate,
  later: row.laterGroup,
  headline: row.headline,
  tone: row.headlineTone,
  headlineGate: row.headlineGate,
  press: row.press === null ? null : PRESS[row.press].label,
  presses: row.press === null ? [] : [PRESS[row.press].label],
  next: row.next,
  then: row.then,
  gates: Object.fromEntries(row.gates.map((gate) => [gate.id, gate.tone])) as Seen["gates"],
  landsAfter: row.parent,
  stackedOn: row.stackedOn,
  alsoAsked: row.alsoAsked,
  isMuted: row.isMuted,
  landing: row.landing === null ? null : { land: row.landing.land, why: row.landing.why },
  refusal: row.actionError,
  held: row.held === null ? null : { side: row.held.side, heldFor: [...row.held.heldFor], onlyWaits: isOnlyWaiting(row.held.heldFor), conversation: row.held.conversation },
  options: row.question?.options ?? [],
})

export const seenRows = (rows: Row[]): Seen[] => rowsOfPage(pageOf(rows)).map(seenOf)

export const seen = (world: World): Seen[] => seenRows(rowsOf(world))

const checksReadingOf = (pull: WorldPull, at: number): ChecksReading => {
  const ci = pull.ci ?? "green"
  const head = pull.head ?? headOf(pull.number)
  if (ci === "unknown") return { kind: "unread" }
  if (ci === "failing") return { kind: "live", at, checks: { head, passed: 1, failing: pull.failingChecks ?? ["test"], pending: 0, skipped: 0, gap: "none" } }
  if (ci === "running") return { kind: "live", at, checks: { head, passed: 1, failing: [], pending: 1, skipped: 0, gap: "none" } }
  return { kind: "live", at, checks: { head, passed: 2, failing: [], pending: 0, skipped: 0, gap: "none" } }
}

export const drawOf = (world: World) => ({
  rows: rowsOf(world),
  projects: projectsNamed(indexOfWorld(world).projects, rowsOf(world)),
  readings: Object.fromEntries(world.prs.filter((pull) => pull.isMerged !== true).map((pull) => [pull.number, prReadingOf(factsOf(pull, world), checksReadingOf(pull, Date.parse(world.now ?? NOW) - 60_000))])),
  switches: { fixing: world.switches?.fixing ?? "off", reviewing: world.switches?.reviewing ?? "off" },
  repository: world.repository ?? "acme/repo",
  readAge: 60_000,
  restingUntil: null,
  isSeeded: false,
  unreadable: null,
  backlog: "backlog",
  reviewerRule: null,
  leaseSessions: [],
})

export const seenPr = (world: World, number: number): Seen => {
  const row = seen(world).find((candidate) => candidate.number === number)
  if (row === undefined) throw new Error(`#${number} is not on the page.`)
  return row
}

export const page = (world: World): Record<Attention, number[]> => {
  const drawn = pageOf(rowsOf(world))
  return Object.fromEntries(ATTENTION_ORDER.map((attention) => [attention, flatten(nodesOf(drawn, attention)).map((row) => row.number)])) as Record<Attention, number[]>
}

export const stacks = (world: World): Record<Attention, { root: number; under: number[] }[]> => {
  const drawn = pageOf(rowsOf(world))
  return Object.fromEntries(ATTENTION_ORDER.map((attention) => [attention, nodesOf(drawn, attention).map((node) => ({ root: node.row.number, under: flatten(node.children).map((row) => row.number) }))])) as Record<Attention, { root: number; under: number[] }[]>
}

export type CellSeen = { project: string | null; headed: boolean; prs: number[] }
export const cellsOfPage = (drawn: Page): Partial<Record<Attention, CellSeen[]>> =>
  Object.fromEntries(drawn.tiers.map((tier) => [tier.attention, tier.cells.map((cell) => ({ project: cell.project?.name ?? null, headed: cell.headed, prs: cell.rows.map((filed) => filed.item.row.number) }))]))

export const cells = (world: World): Partial<Record<Attention, CellSeen[]>> => {
  const rows = rowsOf(world)
  return cellsOfPage(pageOf(rows, projectsNamed(indexOfWorld(world).projects, rows)))
}

export { ME }
