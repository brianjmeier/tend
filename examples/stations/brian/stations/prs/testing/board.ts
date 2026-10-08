
import { rereviewOwedByOf, reviewFeedbackOf, type GitHubFacts, type Queue, type Thread as Fact } from "../facts"
import { MAX_ATTEMPTS } from "../lib/lanes/memory"
import { EMPTY_MEMORY, type Memory, type PullRequest, type Session } from "../memory"
import { ATTENTION_ORDER, builtTicketsOf, projectIndexOf, type Attention } from "../lib/inbox"
import { NO_ITEMS } from "../lib/item-shapes"
import { flatten, nodesOf, pageOf, projectsOf, rowsOfPage, type Page } from "../page"
import { withParents } from "../store"
import { prReadingOf } from "../checks"
import { isOnlyWaiting, rowOf, type ChecksReading, type Press, type Row } from "../view"
import { DEV, headOf, loginOf, ME, myVerdictStateOf, NOW, type HeldFor, type Remembered, type Seen, type Thread, type World, type WorldPull } from "./world"

const OLDER_HEAD = "f".repeat(40)
const HOUR_MS = 3_600_000
export const BASE_HEAD = "c".repeat(40)

const threadOf = (thread: Thread, dev: string, number: number, index: number): Fact => ({
  id: thread.id ?? `thread-${number}-${index}`,
  lastComment: { id: `comment-${thread.id ?? index}`, updatedAt: thread.updatedAt ?? NOW },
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
    isDraft: pull.isDraft ?? false,
    isMerged: pull.isMerged ?? false,
    isAdr: pull.isAdr ?? false,
    isCrossRepository: pull.isCrossRepository ?? false,
    promoteFrom: null,
    hasConflicts: pull.hasConflicts ?? false,
    isCiFailing: ci === "failing",
    isCiGreen: ci === "green",
    threads,
    reviewFeedback: reviewFeedbackOf(threads, changesRequestedAtHeadBy.map((by) => ({ by, at: pull.reviewBot === "changesRequested" && by === (world.reviewBot ?? "coderabbitai") ? null : pull.changesRequestedAt ?? NOW })), dev),
    hasChangesRequested: (pull.changesRequestedBy ?? []).length > 0 || pull.reviewBot === "changesRequested",
    changesRequestedAtHeadBy,
    changesRequestedAtOlderHeadBy,
    requestedReviewers,
    rereviewOwedBy: rereviewOwedByOf(changesRequestedAtOlderHeadBy, requestedReviewers, { me: dev, reviewBot: world.reviewBot ?? "coderabbitai" }),
    approvalsShort: pull.isApprovalShort ? 1 : 0,
    lastCommitBy: loginOf(pull.lastCommitBy ?? pull.author ?? "reviewer-alpha", dev),
    myLastReviewAt: pull.myReviewAt ?? null,
    myLastVerdict: pull.myVerdictAt === undefined ? null : { head: pull.myVerdictAt, state: myVerdictStateOf(pull) },
    isApproved: pull.isApproved ?? false,
    isAutoMergeOn: pull.isAutoMergeOn ?? false,
    isQueued: pull.isQueued ?? false,
    dequeued: pull.dequeuedReason === undefined ? null : { reason: pull.dequeuedReason, at: DEQUEUED_AT },
    queue: queueOf(pull),
    headAgeMs: (pull.headAgeMinutes ?? 60) * 60_000,
    reviewBotReviewedAt: pull.reviewBot === "reviewedHead" ? head : pull.reviewBot === "reviewedOlderHead" ? OLDER_HEAD : null,
    hasNudgedThisHead: pull.hasNudgedThisHead ?? false,
    reviewClaim: claimOf(pull, dev, now),
    isRereviewAsked: pull.rereviewAsk !== undefined && !pull.rereviewAsk.beforeMyReview,
    isRereviewAskedSinceHeld: false,
  }
}

const DEQUEUED_AT = "2026-10-08T21:30:30Z"
const queueOf = (pull: WorldPull): Queue => {
  if (pull.isQueued === true) return { kind: "queued", position: pull.queuePosition ?? 1 }
  if (pull.dequeuedReason !== undefined) return { kind: "removed", reason: pull.dequeuedReason, at: DEQUEUED_AT }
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
  return { id: id ?? `sess-${pull.number}`, running, checkout: `/clones/${pull.number}`, startedAt: now, lastActiveAt: now }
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
    instruction: remembered.instruction ?? null,
    draft: draft === undefined ? null : { kind: "reviewed", head: draft.head ?? head, summary: "", verdict: draft.event, findings: Array.from({ length: draft.findings ?? 0 }, (_, index) => `finding ${index + 1}`), land: false, why: draft.why ?? HELD_FOR_YOUR_EYES, heldFor: draft.heldFor ?? FIRST_TIME },
    kept: remembered.kept === undefined ? null : { kind: "reviewed", head, summary: remembered.kept.summary, verdict: remembered.kept.event, findings: Array.from({ length: remembered.kept.findings ?? 0 }, (_, index) => `finding ${index + 1}`), land: true, why: remembered.kept.why, heldFor: [] },
    handled: { ...(remembered.isHandledAtHead ? { review: head } : {}), ...(remembered.selfReviewedAtHead ? { "self-review": head } : {}), ...(remembered.landing === undefined ? {} : { [remembered.landing.by]: head }) },
    landing: landingOf(remembered, head),
    refusal: remembered.refusal === undefined ? null : { why: remembered.refusal },
    ...(remembered.hasGivenUpAtHead ? { failedAt: head, failedCount: MAX_ATTEMPTS, failedWhy: null } : {}),
    mutedAt,
  }
}

export const pullsOf = (world: World): PullRequest[] => {
  const memories = new Map(world.prs.map((pull) => [pull.number, memoryOf(pull, world)]))
  return withParents(world.prs.map((pull) => factsOf(pull, world)), memories)
}

export const indexOfWorld = (world: World) => projectIndexOf(world.backlog ?? NO_ITEMS)

export const rowsOf = (world: World): Row[] =>
  pullsOf(world).filter((pr) => !pr.gh.isMerged).map((pr) => rowOf(pr, world.me ?? DEV, { fixing: world.switches?.fixing ?? "off", reviewing: world.switches?.reviewing ?? "off" }, Date.parse(world.now ?? NOW), indexOfWorld(world), builtTicketsOf(world.backlog ?? NO_ITEMS, "monorepo")))

const PRESS_LABEL: Record<NonNullable<Press>, string> = { fix: "Fix", review: "Review", answer: "Answer", post: "Post", push: "Push", autoMerge: "Auto merge", stop: "Stop", unmute: "Unmute" }

const seenOf = (row: Row): Seen => ({
  number: row.number,
  plate: row.plate,
  later: row.laterGroup,
  headline: row.headline,
  tone: row.headlineTone,
  headlineGate: row.headlineGate,
  press: row.press === null ? null : PRESS_LABEL[row.press],
  presses: row.press === null ? [] : [PRESS_LABEL[row.press]],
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
  if (ci === "failing") return { kind: "live", at, checks: { head, passed: 1, failing: pull.failingChecks ?? ["test"], pending: 0, skipped: 0 } }
  if (ci === "running") return { kind: "live", at, checks: { head, passed: 1, failing: [], pending: 1, skipped: 0 } }
  return { kind: "live", at, checks: { head, passed: 2, failing: [], pending: 0, skipped: 0 } }
}

export const drawOf = (world: World) => ({
  rows: rowsOf(world),
  projects: projectsOf(rowsOf(world), indexOfWorld(world)),
  readings: Object.fromEntries(world.prs.filter((pull) => pull.isMerged !== true).map((pull) => [pull.number, prReadingOf(factsOf(pull, world), checksReadingOf(pull, Date.parse(world.now ?? NOW) - 60_000))])),
  switches: { fixing: world.switches?.fixing ?? "off", reviewing: world.switches?.reviewing ?? "off" },
  repository: world.repository ?? "acme/repo",
  readAge: 60_000,
  restingUntil: null,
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
  return cellsOfPage(pageOf(rows, projectsOf(rows, indexOfWorld(world))))
}

export { ME }
