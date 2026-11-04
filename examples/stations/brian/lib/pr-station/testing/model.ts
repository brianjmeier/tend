import { NOT_ASKED } from "../head-checks"
import { NO_CLIMB } from "../memory"
import { NO_BOT_ROUNDS } from "./world"
import type { factsOf as FactsOf, mergedFactsOf as MergedFactsOf, GitHubFacts, PullNode } from "../facts"
import type { asSeenBy as AsSeenBy } from "../../lanes/lane"
import type { emptyMemory as EmptyMemory, Mode, presses as Presses, remember as Remember } from "../../lanes/memory"
import type { Model, Space } from "../../rules-engine/check"
import { begin, complete, emptyLedger, type Ledger, type ObligationEvaluation } from "../../rules-engine"
import { captureAssignment } from "../../lanes/bridge"
import { obligationsOf, routeOf, SELF_REVIEW_APPROVED, standingOf } from "../policy"
import type { Lane, settle as Settle } from "../lanes"
import type { LaneName, Memory, PullRequest, Review, SwitchName } from "../memory"

export type Code = {
  factsOf: typeof FactsOf
  mergedFactsOf: typeof MergedFactsOf
  settle: typeof Settle
  lanes: readonly Lane[]
  remember: typeof Remember
  presses: typeof Presses
  emptyMemory: typeof EmptyMemory
  asSeenBy: typeof AsSeenBy
}

export const ME = "brian"
const THEM = "reviewer-alpha"
const HEAD = "a".repeat(40)
const OLDER_HEAD = "b".repeat(40)
const BASE_THEN = "c".repeat(40)
const BASE_NOW = "d".repeat(40)
const NOW = Date.parse("2026-10-02T12:00:00Z")
const MINUTE_MS = 60_000
const COMMITTED_AT = NOW - 60 * MINUTE_MS
const iso = (ms: number) => new Date(ms).toISOString()

export type FixWordTiming = "none" | "before" | "since"
export type FixWordCi = "green" | "pending" | "red-before" | "red-since"
export type Hold = "none" | "behind-read" | "muted" | "question" | "draft" | "draft-older" | "running" | "stopping" | "given-up"
export type SelfReviewWord = "none" | "held" | "approved"

export type Mine = {
  shape: "open" | "draft" | "promoting" | "merged"
  fixing: Mode
  press: "none" | "fix" | "self-review"
  hold: Hold
  parent: "none" | "clear" | "owes-fix"
  lastFixWord: "never" | "older-head" | "pushed" | "held" | "nothing"
  baseSinceFixWord: "same" | "moved"
  conflictRelativeToFixWord: FixWordTiming
  ciRelativeToFixWord: FixWordCi
  changeRequestRelativeToFixWord: FixWordTiming
  threadsRelativeToFixWord: FixWordTiming
  dequeuedRelativeToFixWord: FixWordTiming
  selfReview: SelfReviewWord
}

export type Theirs = {
  shape: "open" | "draft" | "merged"
  reviewing: Mode
  press: "none" | "review" | "fix"
  hold: Hold
  ci: "green" | "pending" | "red"
  asked: "no" | "requested" | "approvals-short" | "my-change-request" | "rereview-ask"
  lastReviewWord: "never" | "older-head" | "posted" | "nothing"
  claim: "none" | "another" | "ours"
  adr: boolean
}

const TIMINGS: readonly FixWordTiming[] = ["none", "before", "since"]
const MINE_HOLDS: readonly Hold[] = ["none", "behind-read", "muted", "question", "draft", "running", "stopping", "given-up"]
const THEIR_HOLDS: readonly Hold[] = [...MINE_HOLDS, "draft-older"]

export const MINE_SPACE: Space<Mine> = {
  shape: ["open", "draft", "promoting", "merged"],
  fixing: ["off", "on"],
  press: ["none", "fix", "self-review"],
  hold: MINE_HOLDS,
  parent: ["none", "clear", "owes-fix"],
  lastFixWord: ["never", "older-head", "pushed", "held", "nothing"],
  baseSinceFixWord: ["same", "moved"],
  conflictRelativeToFixWord: TIMINGS,
  ciRelativeToFixWord: ["green", "pending", "red-before", "red-since"],
  changeRequestRelativeToFixWord: TIMINGS,
  threadsRelativeToFixWord: TIMINGS,
  dequeuedRelativeToFixWord: TIMINGS,
  selfReview: ["none", "held", "approved"],
}

export const THEIRS_SPACE: Space<Theirs> = {
  shape: ["open", "draft", "merged"],
  reviewing: ["off", "on"],
  press: ["none", "review", "fix"],
  hold: THEIR_HOLDS,
  ci: ["green", "pending", "red"],
  asked: ["no", "requested", "approvals-short", "my-change-request", "rereview-ask"],
  lastReviewWord: ["never", "older-head", "posted", "nothing"],
  claim: ["none", "another", "ours"],
  adr: [false, true],
}

export const hasFixWordAtHead = (state: Mine) => state.lastFixWord === "pushed" || state.lastFixWord === "held" || state.lastFixWord === "nothing"
export const ciTimingRelativeToFixWord = (ci: FixWordCi): FixWordTiming => {
  if (ci === "red-before") return "before"
  if (ci === "red-since") return "since"
  return "none"
}
export const fixWordTimingsOf = (state: Mine): FixWordTiming[] => [state.conflictRelativeToFixWord, ciTimingRelativeToFixWord(state.ciRelativeToFixWord), state.changeRequestRelativeToFixWord, state.threadsRelativeToFixWord]

const isPossibleWithoutFixWordAtHead = (state: Mine) => state.baseSinceFixWord === "same" && !fixWordTimingsOf(state).includes("before")
const hasPrePushCiChangeRequestOrDequeue = (state: Mine) => state.ciRelativeToFixWord === "red-before" || state.changeRequestRelativeToFixWord === "before" || state.dequeuedRelativeToFixWord === "before"
const hasSinceConflictWithoutBaseMove = (state: Mine) => state.conflictRelativeToFixWord === "since" && state.baseSinceFixWord === "same"

export const isPossibleMine = (state: Mine): boolean => {
  if (state.selfReview !== "none" && (state.hold !== "none" || state.press !== "none")) return false
  if (!hasFixWordAtHead(state)) return isPossibleWithoutFixWordAtHead(state)
  if (state.lastFixWord === "pushed" && hasPrePushCiChangeRequestOrDequeue(state)) return false
  return !hasSinceConflictWithoutBaseMove(state)
}
export const isPossibleTheirs = (): boolean => true

type Side = {
  author: string
  isDraft: boolean
  head: string
  baseRefOid: string
  baseTip: string
  hasConflicts: boolean
  rollup: "SUCCESS" | "PENDING" | "FAILURE"
  hasChangeRequestAtHead: boolean
  hasThreadAwaitingAuthor: boolean
  isDequeued: boolean
  isAdr: boolean
  requested: string[]
  isApprovalShort: boolean
  myVerdict: "APPROVED" | "CHANGES_REQUESTED" | null
  myReviewAt: string | null
  claimBy: string | null
  isRereviewAsked: boolean
}

const MY_REVIEWED_AT = COMMITTED_AT + 5 * MINUTE_MS

const nodeOf = (side: Side): PullNode => ({
  number: 1, title: "PR 1", url: "https://github.com/acme/repo/pull/1", createdAt: iso(NOW - 120 * MINUTE_MS),
  author: { login: side.author }, headRefOid: side.head, headRefName: `${side.author}/the-1`, baseRefName: "main",
  baseRefOid: side.baseRefOid, baseRef: { target: { oid: side.baseTip } },
  isDraft: side.isDraft, isCrossRepository: false, mergeable: side.hasConflicts ? "CONFLICTING" : "MERGEABLE",
  reviewDecision: side.hasChangeRequestAtHead ? "CHANGES_REQUESTED" : side.isApprovalShort ? "REVIEW_REQUIRED" : null,
  autoMergeRequest: null, mergeQueueEntry: null,
  queueEvents: { nodes: side.isDequeued ? [{ __typename: "RemovedFromMergeQueueEvent", id: `removed-${side.head}`, createdAt: iso(COMMITTED_AT + MINUTE_MS), reason: "checks failed" }] : [] },
  reviewRequestEvents: { pageInfo: { hasPreviousPage: false }, nodes: [] },
  labels: { pageInfo: { hasNextPage: false }, nodes: side.isAdr ? [{ name: "adr" }] : [] },
  reviewRequests: { pageInfo: { hasNextPage: false }, nodes: side.requested.map((login) => ({ requestedReviewer: { login } })) },
  commits: { nodes: [{ commit: { committedDate: iso(COMMITTED_AT), statusCheckRollup: { state: side.rollup, checks: { pageInfo: { hasNextPage: false }, nodes: [{ __typename: "CheckRun", name: "test", status: side.rollup === "PENDING" ? "IN_PROGRESS" : "COMPLETED", conclusion: side.rollup === "PENDING" ? null : side.rollup, startedAt: null }] } }, author: { user: { login: side.author } } } }] },
  myReviews: { nodes: side.myReviewAt === null ? [] : [{ commit: { oid: side.myReviewAt }, submittedAt: iso(MY_REVIEWED_AT) }] },
  myVerdicts: { nodes: side.myVerdict === null || side.myReviewAt === null ? [] : [{ commit: { oid: side.myReviewAt }, state: side.myVerdict }] },
  botReviews: { nodes: [] },
  latestReviews: { pageInfo: { hasNextPage: false }, nodes: side.hasChangeRequestAtHead ? [{ id: `change-${side.head}`, author: { login: THEM }, state: "CHANGES_REQUESTED", commit: { oid: side.head }, submittedAt: iso(COMMITTED_AT + 2 * MINUTE_MS) }] : [] },
  reviewHistory: { pageInfo: { hasPreviousPage: false }, nodes: side.hasChangeRequestAtHead ? [{ id: `change-${side.head}`, author: { __typename: "User", login: THEM }, authorAssociation: "MEMBER", state: "CHANGES_REQUESTED", body: "", submittedAt: null, commit: { oid: side.head } }] : [] },
  comments: { pageInfo: { hasPreviousPage: false }, nodes: [
    ...(side.claimBy === null ? [] : [{ id: `claim-${side.claimBy}-${side.head}`, author: { __typename: "User", login: side.claimBy }, body: `<!-- ${side.claimBy === ME ? "tend" : "prra"}:claim head=${side.head} -->`, createdAt: iso(NOW - 10 * MINUTE_MS) }]),
    ...(side.isRereviewAsked ? [{ id: `ask-${side.head}`, author: { __typename: "User", login: side.author }, body: `@${ME} re-review please`, createdAt: iso(MY_REVIEWED_AT + MINUTE_MS) }] : []),
  ] },
  reviewThreads: { pageInfo: { hasNextPage: false }, nodes: side.hasThreadAwaitingAuthor ? [{ id: `thread-${side.head}`, isResolved: false, opening: { nodes: [{ author: { __typename: "User", login: THEM }, body: "a finding", path: "src/a.ts", line: 1, pullRequestReview: { state: "COMMENTED" } }] }, latest: { nodes: [{ id: `thread-comment-${side.head}`, author: { __typename: "User", login: THEM } }] } }] : [] },
})

const QUIET: Side = {
  author: ME, isDraft: false, head: HEAD, baseRefOid: BASE_THEN, baseTip: BASE_THEN, hasConflicts: false, rollup: "SUCCESS",
  hasChangeRequestAtHead: false, hasThreadAwaitingAuthor: false, isDequeued: false, isAdr: false, requested: [], isApprovalShort: false,
  myVerdict: null, myReviewAt: null, claimBy: null, isRereviewAsked: false,
}

const ROLLUP_OF_CI: Readonly<Record<FixWordCi, Side["rollup"]>> = { "green": "SUCCESS", "pending": "PENDING", "red-before": "FAILURE", "red-since": "FAILURE" }

const sideOfMine = (state: Mine): Side => ({
  ...QUIET,
  isDraft: state.shape === "draft" || state.shape === "promoting",
  baseTip: state.baseSinceFixWord === "moved" ? BASE_NOW : BASE_THEN,
  hasConflicts: state.conflictRelativeToFixWord !== "none",
  rollup: ROLLUP_OF_CI[state.ciRelativeToFixWord],
  hasChangeRequestAtHead: state.changeRequestRelativeToFixWord !== "none",
  hasThreadAwaitingAuthor: state.threadsRelativeToFixWord !== "none",
  isDequeued: state.dequeuedRelativeToFixWord !== "none",
})

const sideOfTheirs = (state: Theirs): Side => ({
  ...QUIET,
  author: THEM,
  isDraft: state.shape === "draft",
  rollup: ({ green: "SUCCESS", pending: "PENDING", red: "FAILURE" } as const)[state.ci],
  isAdr: state.adr,
  requested: state.asked === "requested" ? [ME] : [],
  isApprovalShort: state.asked === "approvals-short",
  myVerdict: state.asked === "my-change-request" ? "CHANGES_REQUESTED" : state.lastReviewWord === "posted" || state.lastReviewWord === "older-head" ? "APPROVED" : null,
  myReviewAt: myReviewAtOf(state),
  claimBy: ({ none: null, another: THEM, ours: ME } as const)[state.claim],
  isRereviewAsked: state.asked === "rereview-ask",
})

const myReviewAtOf = (state: Theirs): string | null => {
  if (state.lastReviewWord === "posted") return HEAD
  if (state.lastReviewWord === "older-head" || state.asked === "my-change-request") return OLDER_HEAD
  return null
}

const SESSION = { id: "worker-1", running: false, heldBy: null, checkout: "/clones/1", startedAt: NOW - 30 * MINUTE_MS, lastActiveAt: NOW - 20 * MINUTE_MS }
const REVIEW_SESSION = { ...SESSION, id: "reviewer-1" }
const RUNNING = { ...SESSION, running: true }
const REVIEW: Review = { kind: "reviewed", head: HEAD, summary: "looks fine", verdict: "APPROVE", findings: [], land: false, heldFor: [], why: "first time" }
const SELF_REVIEWS: Readonly<Record<SelfReviewWord, Review | null>> = {
  none: null,
  held: { ...REVIEW, verdict: "REQUEST_CHANGES", findings: ["the parser needs its guard"], why: "one finding" },
  approved: { ...REVIEW, land: true, why: "clean" },
}
const SELF_REVIEW_SCOPES: Readonly<Record<Exclude<SelfReviewWord, "none">, string>> = { held: HEAD, approved: SELF_REVIEW_APPROVED }
const withSelfReview = (ledger: Ledger, word: SelfReviewWord): Ledger => {
  if (word === "none") return ledger
  const route = routeOf(1, "self-review")
  const started = begin(ledger, { route, scope: HEAD, ids: [`self-review:${HEAD}`] })
  return complete(started.state, { route, assignmentId: started.assignment.id, scope: SELF_REVIEW_SCOPES[word] })
}
const emptyOf = (code: Code): Memory => code.emptyMemory()
const IO_UNUSED = {} as Parameters<typeof Settle>[3]

const wordOf = async (code: Code, lane: LaneName, at: { head: string; base: string }, report: Parameters<typeof Settle>[1]): Promise<Memory> => {
  const started = code.remember(emptyOf(code), { kind: "started", session: RUNNING, stamp: at.head, relayed: null }, lane)
  const gh = code.factsOf(nodeOf({ ...QUIET, head: at.head, baseRefOid: at.base, baseTip: at.base }), { me: ME, reviewBot: "coderabbitai", now: NOW, reviewHours: { working: true } as const }, NOT_ASKED)
  const outcome = await code.settle({ gh, memory: started, secondPass: null, parent: null, providerWallUntil: 0, filings: [], droppedAutoMerge: null, workflowScope: null, heldElsewhere: null, lease: null, gates: [], climb: NO_CLIMB, botRounds: NO_BOT_ROUNDS }, report, { lane, session: RUNNING, execution: { kind: "identity" } }, IO_UNUSED)
  return code.remember(started, outcome, lane)
}

const holdOn = (code: Code, memory: Memory, hold: Hold, lane: LaneName): Memory => {
  switch (hold) {
    case "none":
    case "behind-read": return memory
    case "muted":       return code.presses.mute(memory, HEAD)
    case "question":    return code.remember(memory, { kind: "question", session: SESSION, question: { text: "which way?", options: [] }, draft: null }, lane)
    case "draft":       return code.remember(memory, { kind: "drafted", session: REVIEW_SESSION, stamp: HEAD, draft: REVIEW, kept: null }, lane === "fix" ? "self-review" : lane)
    case "draft-older": return code.remember(memory, { kind: "drafted", session: SESSION, stamp: OLDER_HEAD, draft: { ...REVIEW, head: OLDER_HEAD }, kept: null }, lane)
    case "running":     return code.remember(memory, { kind: "started", session: RUNNING, stamp: HEAD, relayed: null }, lane)
    case "stopping":    return code.presses.stopped(code.remember(memory, { kind: "started", session: RUNNING, stamp: HEAD, relayed: null }, lane), [lane], true)
    case "given-up":    return [1, 2, 3, 4].reduce((failing) => code.remember(failing, { kind: "failed", session: SESSION, stamp: HEAD, why: "tests hang" }, lane), memory)
  }
}

const READ_AT = 3
const actedAtOf = (hold: Hold) => (hold === "behind-read" ? READ_AT + 1 : READ_AT - 1)

const interned = <T>() => {
  const byText = new Map<string, { id: number; value: T }>()
  return (value: T) => {
    const text = JSON.stringify(value)
    const standing = byText.get(text)
    if (standing !== undefined) return standing
    const entry = { id: byText.size, value }
    byText.set(text, entry)
    return entry
  }
}

const memo = <K, V>(make: (key: K) => V, keyOf: (key: K) => string) => {
  const made = new Map<string, V>()
  return (key: K) => {
    const at = keyOf(key)
    const standing = made.get(at)
    if (standing !== undefined) return standing
    const value = make(key)
    made.set(at, value)
    return value
  }
}

export type Seen = { pr: PullRequest; ledger: Ledger; forLane: (lane: Lane) => PullRequest; policyFor: (lane: Lane) => ObligationEvaluation; fingerprint: string }

type Concrete = { pr: PullRequest; gh: number; memory: number; parent: string }
type SubjectOf = (concrete: Concrete, lane: Lane, mode: Mode) => PullRequest

const subjectsOf = (code: Code): SubjectOf => {
  const memories = interned<Memory>()
  const memoryFor = memo(({ concrete, lane, mode }: { concrete: Concrete; lane: Lane; mode: Mode }) => memories(code.asSeenBy(concrete.pr, lane.name, mode).memory), ({ concrete, lane, mode }) => `${concrete.memory}|${lane.name}|${mode}`)
  const subjectFor = memo(({ concrete, memory }: { concrete: Concrete; memory: { id: number; value: Memory } }): PullRequest => ({ ...concrete.pr, memory: memory.value }), ({ concrete, memory }) => `${concrete.gh}|${memory.id}|${concrete.parent}`)
  return (concrete, lane, mode) => subjectFor({ concrete, memory: memoryFor({ concrete, lane, mode }) })
}

const seenOf = (subjectOf: SubjectOf, switches: Record<SwitchName, Mode>, concrete: Concrete, ledger: Ledger, fingerprint: string): Seen => {
  const forLane = (lane: Lane) => subjectOf(concrete, lane, lane.switch === null ? "off" : switches[lane.switch])
  const assessments = new Map<LaneName, ObligationEvaluation>()
  const policyFor = (lane: Lane) => {
    const found = assessments.get(lane.name)
    if (found !== undefined) return found
    const evaluated = standingOf(forLane(lane), lane.name, ME, ledger, lane.rules)
    assessments.set(lane.name, evaluated)
    return evaluated
  }
  return { pr: concrete.pr, ledger, forLane, policyFor, fingerprint }
}

const ledgerOfMine = (code: Code, state: Mine): Ledger => withSelfReview(fixLedgerOfMine(code, state), state.selfReview)

const fixLedgerOfMine = (code: Code, state: Mine): Ledger => {
  if (!hasFixWordAtHead(state)) return emptyLedger()
  const before = sideOfMine(state)
  const previous = {
    ...before,
    baseTip: BASE_THEN,
    hasConflicts: state.conflictRelativeToFixWord === "before",
    rollup: state.ciRelativeToFixWord === "red-before" ? "FAILURE" as const : "SUCCESS" as const,
    hasChangeRequestAtHead: state.changeRequestRelativeToFixWord === "before",
    hasThreadAwaitingAuthor: state.threadsRelativeToFixWord === "before",
    isDequeued: state.dequeuedRelativeToFixWord === "before",
  }
  const gh = code.factsOf(nodeOf(previous), { me: ME, reviewBot: "coderabbitai", now: NOW, reviewHours: { working: true } as const }, NOT_ASKED)
  if (state.shape === "promoting") { gh.promoteFrom = 2; gh.promoteOccurrence = `2@${HEAD}` }
  const ids = obligationsOf({ gh, memory: emptyOf(code), secondPass: null, parent: null, providerWallUntil: 0, filings: [], droppedAutoMerge: null, workflowScope: null, heldElsewhere: null, lease: null, gates: [], climb: NO_CLIMB, botRounds: NO_BOT_ROUNDS }, "fix", ME, emptyLedger()).owed.map((obligation) => obligation.id)
  if (ids.length === 0) return emptyLedger()
  const started = captureAssignment(emptyLedger(), { route: routeOf(gh.number, "fix"), scope: HEAD, ids })
  return state.lastFixWord === "held" ? started.engine : complete(started.engine, { route: started.assignment.route, assignmentId: started.assignment.id, scope: HEAD })
}

export const mineModel = async (code: Code): Promise<Model<Mine, Seen>> => {
  const who = { me: ME, reviewBot: "coderabbitai", now: NOW, reviewHours: { working: true } as const }
  const words = {
    "never": emptyOf(code),
    "older-head": await wordOf(code, "fix", { head: OLDER_HEAD, base: BASE_THEN }, { kind: "nothing", reason: "nothing to do" }),
    "pushed": await wordOf(code, "fix", { head: OLDER_HEAD, base: BASE_THEN }, { kind: "pushed", head: HEAD, summary: "fixed", why: "small" }),
    "held": await wordOf(code, "fix", { head: HEAD, base: BASE_THEN }, { kind: "ready", head: HEAD, summary: "fixed", heldFor: [], why: "touches a migration" }),
    "nothing": await wordOf(code, "fix", { head: HEAD, base: BASE_THEN }, { kind: "nothing", reason: "nothing to do" }),
  }
  const facts = interned<GitHubFacts>()
  const memories = interned<Memory>()
  const ledgers = interned<Ledger>()
  const subjectOf = subjectsOf(code)
  const ledgerOf = memo((state: Mine) => ledgers(ledgerOfMine(code, state)), (state) => [state.selfReview, state.lastFixWord, state.shape === "promoting", state.conflictRelativeToFixWord === "before", state.ciRelativeToFixWord === "red-before", state.changeRequestRelativeToFixWord === "before", state.threadsRelativeToFixWord === "before", state.dequeuedRelativeToFixWord === "before"].join())
  const ghOf = memo((state: Mine) => {
    const read = code.factsOf(nodeOf(sideOfMine(state)), who, NOT_ASKED)
    if (state.shape === "merged") return facts(code.mergedFactsOf(read, read.number))
    return facts(state.shape === "promoting" ? { ...read, promoteFrom: 2, promoteOccurrence: `2@${HEAD}` } : read)
  }, (state) => [state.shape, state.baseSinceFixWord, state.conflictRelativeToFixWord !== "none", state.ciRelativeToFixWord, state.changeRequestRelativeToFixWord !== "none", state.threadsRelativeToFixWord !== "none", state.dequeuedRelativeToFixWord !== "none"].join())
  const memoryOf = memo((state: Mine) => {
    const held = holdOn(code, words[state.lastFixWord], state.hold, "fix")
    const pressed = state.press === "none" ? held : { ...code.presses.press(held, state.press, null), pending: state.press }
    return memories({ ...pressed, kept: SELF_REVIEWS[state.selfReview] ?? pressed.kept, actedAt: actedAtOf(state.hold) })
  }, (state) => [state.selfReview, state.lastFixWord, state.hold, state.press].join())
  const parentOf = memo((state: Mine): PullRequest | null => {
    if (state.parent === "none") return null
    return { gh: code.factsOf(nodeOf({ ...QUIET, hasConflicts: state.parent === "owes-fix" }), who, NOT_ASKED), memory: emptyOf(code), parent: null, providerWallUntil: 0, secondPass: null, filings: [], droppedAutoMerge: null, workflowScope: null, heldElsewhere: null, lease: null, gates: [], climb: NO_CLIMB, botRounds: NO_BOT_ROUNDS, readAt: READ_AT }
  }, (state) => state.parent)
  return {
    space: MINE_SPACE,
    isPossible: isPossibleMine,
    concrete: (state) => {
      const gh = ghOf(state)
      const memory = memoryOf(state)
      const ledger = ledgerOf(state)
      const pr: PullRequest = { gh: gh.value, memory: memory.value, secondPass: null, parent: parentOf(state), providerWallUntil: 0, filings: [], droppedAutoMerge: null, workflowScope: null, heldElsewhere: null, lease: null, gates: [], climb: NO_CLIMB, botRounds: NO_BOT_ROUNDS, readAt: READ_AT }
      return seenOf(subjectOf, { fixing: state.fixing, reviewing: "off" }, { pr, gh: gh.id, memory: memory.id, parent: state.parent }, ledger.value, `${gh.id}|${memory.id}|${ledger.id}|${state.parent}|${state.fixing}`)
    },
  }
}

const ledgerOfTheirs = (state: Theirs): Ledger => {
  if (state.lastReviewWord === "never") return emptyLedger()
  const scope = state.lastReviewWord === "older-head" ? OLDER_HEAD : HEAD
  const started = begin(emptyLedger(), { route: routeOf(1, "review"), scope, ids: [`review-head:${scope}`] })
  return complete(started.state, { route: started.assignment.route, assignmentId: started.assignment.id, scope })
}

export const theirsModel = async (code: Code): Promise<Model<Theirs, Seen>> => {
  const who = { me: ME, reviewBot: "coderabbitai", now: NOW, reviewHours: { working: true } as const }
  const words = {
    "never": emptyOf(code),
    "older-head": await wordOf(code, "review", { head: OLDER_HEAD, base: BASE_THEN }, { kind: "nothing", reason: "nothing to say" }),
    "posted": code.presses.postDone(emptyOf(code), HEAD, "review"),
    "nothing": await wordOf(code, "review", { head: HEAD, base: BASE_THEN }, { kind: "nothing", reason: "nothing to say" }),
  }
  const facts = interned<GitHubFacts>()
  const memories = interned<Memory>()
  const ledgers = interned<Ledger>()
  const subjectOf = subjectsOf(code)
  const ledgerOf = memo((state: Theirs) => ledgers(ledgerOfTheirs(state)), (state) => state.lastReviewWord)
  const ghOf = memo((state: Theirs) => {
    const read = code.factsOf(nodeOf(sideOfTheirs(state)), who, NOT_ASKED)
    return facts(state.shape === "merged" ? code.mergedFactsOf(read, read.number) : read)
  }, (state) => [state.shape, state.ci, state.asked, state.lastReviewWord, state.claim, state.adr].join())
  const memoryOf = memo((state: Theirs) => {
    const held = holdOn(code, words[state.lastReviewWord], state.hold, "review")
    const pressed = state.press === "none" ? held : code.presses.press(held, state.press, null)
    return memories({ ...pressed, actedAt: actedAtOf(state.hold) })
  }, (state) => [state.lastReviewWord, state.hold, state.press].join())
  return {
    space: THEIRS_SPACE,
    isPossible: isPossibleTheirs,
    concrete: (state) => {
      const gh = ghOf(state)
      const memory = memoryOf(state)
      const ledger = ledgerOf(state)
      const pr: PullRequest = { gh: gh.value, memory: memory.value, secondPass: null, parent: null, providerWallUntil: 0, filings: [], droppedAutoMerge: null, workflowScope: null, heldElsewhere: null, lease: null, gates: [], climb: NO_CLIMB, botRounds: NO_BOT_ROUNDS, readAt: READ_AT }
      return seenOf(subjectOf, { fixing: "off", reviewing: state.reviewing }, { pr, gh: gh.id, memory: memory.id, parent: "none" }, ledger.value, `${gh.id}|${memory.id}|${ledger.id}|${state.reviewing}`)
    },
  }
}
