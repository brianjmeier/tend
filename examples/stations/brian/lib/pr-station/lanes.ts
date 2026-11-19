import type { Dispatched } from "./head-checks"
import type { CheapModel } from "../cheap-model"
import type { GitHubLine } from "../github-service"
import { LeaseRefusal, type LeaseIo } from "./leases"
import { leaseOf, type Cause } from "../pr-leases"
import { blockersOf, blockerWords, gateWords, isBlocker } from "../pr-gates"

import type { Onto, Prepared } from "./push"
import type { ReplyItem } from "./writes"
import type { Squashed, SquashTarget } from "./squash"
import { lines, fixBrief, followupsBrief, rereviewBrief, reviewBrief, reviseBrief, selfReviewBrief, verdictBrief } from "./briefs"
import { closeMarker, heldMarker, isStacked, reviewBotLoginOf, short } from "./facts"
import type { Approval, Head, MergeMethod } from "./facts"
import type { ScopeVerb } from "./workflow-scope"
import type { Items } from "../published-items"
import type { IdentityChange, SessionRef } from "tend"
import type { Revision, RevisionRequest } from "../revise-requests"
import type { Settings } from "../prs-settings"
import type { PassWatch } from "../tick-watch"
import { fresh, othersWords, sessionToWake, startWorker as startLaneWorker, type Handoff, type Lane as LaneOf, type LaneIo, type Said } from "../lanes/lane"
import type { Assignment } from "../rules-engine"
import type { Failure, Ref } from "../lanes/memory"
import { messageOf, quietly } from "../errors"
import { Refused } from "./github-calls"
import { stationFailed } from "../lanes/station-trouble"
import type { ProjectIndex, TicketKey } from "../projects"
import { withProjectPeers } from "../projects/peer-guidance"
import { reviewLaunchOf } from "./review-model"
import { commitsOnlyRefOf } from "../commits-only"
import { noWritesRefOf, shedNoWrites, wearingNoWrites } from "../no-writes"
import { APPROVAL, approvalIdOf, approverOf, EJECTION, MANUAL_FOLLOWUPS, ejectionEventOf as eventOfEjection, FLAKY, findingsAtHeadOf, openSelfReviewOf, REAL, refusedRebaseAt, roundAtOf } from "./obligations"
import type { Execution } from "../lanes/bridge"
import { SettlementNotApplied, type Filed } from "../lanes/store"
import type { Armed, Ejection, Followups, HeldFor, LaneName, Outcome, PullRequest, Report, Review, Session, SwitchName, Verdict } from "./memory"
import { followupTitleOf, type FileAndSpec, type FiledAs } from "../item-shapes"
import type { TicketRequest } from "./filings"
import { closingOf, LEAVES, stepLinesOf, type Opening, type RunComments } from "./run-comment"
import type { PushedChanges } from "./push-notice"
import { isNotHeldByRules, isApprovedByOthers, isNothingGivenUp, hasNoFixInFlight, isCiGreenToQueue, isOnMain, isNotScopeBlocked, isEjected, isNotDraft, isNotOnItsWay, hasNoHeldFix, doesOweFix, doesOweRevision, hasDraftAtHead, hasHeadSettled, hasNoDraft, hasNoDraftAtHead, hasNoOpenQuestion, hasSession, isAllowed, isCaughtUp, isNotParked, isCiGreenToReview, isClaimedByUs, isNotMerged, isFixable, isFixAllowed, isMerged, isMine, isNotAdr, isNotBusy, isNotClaimedByAnother, isNotStopping, isNotGivenUp, isNotMine, isNotMuted, isNotNudgedThisHead, isCiDoneForReviewBot, hasNoConflictsForReviewBot, isReviewBotIdle, isResolveDue, reviewBotAskStampOf, isNotPromoting, isNotReviewedAtHead, isOpen, isOurHead, isParentNotOwingFix, isLeasedHere, isUngated, isProviderUp, isReviewBotBehind, isRereviewAskedSinceHeld, isRereviewOwed, isReviewWanted, isAuthor, isBelowBotRoundLimit } from "./rules"

export type { Settings }

export type Io = Omit<LaneIo<Report>, "roster"> & {
  /** The station's workers as the lanes see them, each slow read inside it named as a step of the pass. */
  roster: (step: PassWatch["step"]) => Promise<Session[]>
  settings: Settings
  /** Resolves after `ms` unless `signal` aborts first: the timer a pass bounds its waits with. */
  pause: (ms: number, signal: AbortSignal) => Promise<void>
  /** How long GitHub calls queued since a moment have waited in the station's line, and how long GitHub has taken on them. */
  githubLine: (since: number) => GitHubLine | null
  /** Asks the cheap model whether a standalone comment needs work before a fixer starts for it. */
  cheap: CheapModel
  /** What Backlog last published: its ticket → project index and its builders' PRs. */
  backlog: () => Promise<Items>
  /** Hands a PR and what its self-review found to Workers, which resolves who works it. */
  revisions: { open: (id: string, revision: Revision) => Promise<void>; unmoved: (requestId: string) => Promise<void>; standing: () => Promise<readonly RevisionRequest[]>; forget: (id: string) => Promise<void> }
  /** Asks Backlog to file a ticket and spec it, under the caller's own request id. */
  tickets: { fileAndSpec: (id: string, request: FileAndSpec) => Promise<void>; standing: () => Promise<readonly TicketRequest[]>; forget: (id: string) => Promise<void> }
  /** Backlog's station id: the desk a PR's project ref opens. */
  backlogStation: string
  station: string
  fileStamp: (path: string) => Promise<string | null>
  /** Whether the database request Workers holds under this id is answered. */
  isLeaseReady: (requestId: string) => Promise<boolean>
  /** Whether the Safety checker's newest own answer judged a call, rather than saying it could not. */
  isCheckerAnswering: () => Promise<boolean>
  /** Whether Safety saved a decision in force for this session at or after `since`. */
  hasSavedDecisionSince: (sessionId: string, since: number) => Promise<boolean>
  lead: { mail: (body: string, requestId: string) => Promise<void> }
  /** Mails, queued, the agent session that pressed a PR; sends nothing once that session is gone. */
  callers: { mail: (sessionId: string, body: string, requestId: string) => Promise<void> }
  /** This station's sessions as the daemon has them, and their stamping
   *  with the refs of the ticket each is on (`lib/projects/stamp`). */
  sessions: {
    list: () => Promise<readonly BoardSession[]>
    stamp: (onBoard: readonly BoardSession[], index: ProjectIndex, ticketOf: (session: BoardSession) => TicketKey | null) => Promise<void>
    rename: (sessionId: string, change: IdentityChange) => Promise<void>
  }
  github: {
    graphql: (query: string, variables: Record<string, unknown>) => Promise<unknown>
    headChecks: (head: string, base: string) => Promise<Dispatched>
    head: (number: number) => Promise<{ head: Head; isDraft: boolean; baseRef: string }>
    /** How `head` relates to `base` in history, as GitHub's compare of `base...head` says. */
    compare: (base: Head, head: Head) => Promise<"ahead" | "behind" | "diverged" | "identical">
    /** The commits a push brought, `base..head`, and their diffstat, as GitHub's compare lists them. */
    pushed: (base: Head, head: Head) => Promise<PushedChanges>
    post: (number: number, review: Review, at: Head, verdict: Verdict) => Promise<unknown>
    /** Turns auto merge on or off; a method arms it with that merge method, null with GitHub's default. */
    autoMerge: (number: number, on: boolean, method: MergeMethod | null) => Promise<void>
    /** Has GitHub rebase the PR's branch onto its base. */
    updateBranch: (number: number) => Promise<Rebased>
    setDraft?: (number: number, draft: boolean) => Promise<void>
    /** Adds a label to the PR, or removes it. */
    label: (number: number, name: string, on: boolean) => Promise<void>
    /** The PR's description, read and replaced. */
    body?: { read: (number: number) => Promise<string>; set: (number: number, body: string) => Promise<void> }
    close?: (number: number) => Promise<void>
    comment: (number: number, body: string) => Promise<void>
    /** Posts replies on review threads, resolving those marked to resolve. */
    reply: (number: number, replies: readonly ReplyItem[]) => Promise<void>
    /** Posts an issue comment and answers its id. */
    postComment: (number: number, body: string) => Promise<number>
    /** Replaces an issue comment's body; `gone` when GitHub no longer has it. */
    editComment: (id: number, body: string) => Promise<"edited" | "gone">
    /** Deletes an issue comment; `gone` when GitHub no longer has it. */
    deleteComment: (id: number) => Promise<"deleted" | "gone">
    /** Whether a comment of the PR's carries `marker`, read from GitHub now. */
    hasComment: (number: number, marker: string) => Promise<boolean>
    requestReview: (number: number, reviewers: readonly string[]) => Promise<void>
    /** Dismisses a review, by its GraphQL id, with the message GitHub shows on the PR. */
    dismissReview: (number: number, reviewId: string, message: string) => Promise<void>
  }
  /** Pushes the commit a held fix prepared, from the fixer's own clone. */
  git: {
    pushPrepared: (prepared: Omit<Prepared, "remote">) => Promise<Onto>
    /** Squashes the PR's own commits to one carrying its title and body, rebases that onto its base in the station's own clone and force-pushes it. */
    squash: (number: number, target: Omit<SquashTarget, "body">) => Promise<Squashed>
  }
  /** A PR's one reviewer between rounds: its conversation starts over, and its own clone is put at the round's head. */
  reviewer: {
    restart: (session: Session) => Promise<void>
    resetTo: (checkout: string, branch: string, head: Head) => Promise<void>
  }
  /** A line for the station log that is no warning: counts and measures nobody has to act on. */
  log: (line: string) => void
  /** Files a report as the session it names would. */
  fileReport: (session: Session, report: Report) => Promise<void>
  /** The words of a session's recent turns, oldest first. */
  transcriptOf: (session: Session) => Promise<string>
  /** Whether the session's latest turn met the Safety checker's own answer that it could not judge a call. */
  metCheckerOutage: (session: Session) => Promise<boolean>
  /** Who holds each PR's lease, the feed of writes to it, and word to its holder (`./leases`). */
  leases: LeaseIo
  /** Sends a session of this station's to Workers and answers whether it went: one already there goes as it is, one in the archive is restored first, and one the daemon no longer has anywhere answers `gone`, so the PR lets it go rather than holding it. */
  toWorkers: (session: Session) => Promise<HandoffSent>
}

export type BoardSession = { readonly id: string; readonly displayName: string; readonly refs?: readonly SessionRef[] }

export type Rebased = { kind: "rebased" } | { kind: "conflict" }

/** What the store hands its lanes: the station's Io, and the refs a PR's
 *  lane sessions wear — the PR's, and its ticket's and the ticket's project
 *  from Backlog's index as the store last read it. */
export type HandedFindings = { brief: string; findings: readonly string[] }
export type LaneWorld = Omit<Io, "roster"> & Pick<LaneIo<Report>, "roster"> & {
  refsOf: (pr: PullRequest) => Ref[]
  handBack: (pr: PullRequest, handed: HandedFindings, requestId: string) => Promise<void>
  droppedAutoMerge: { restored: (number: number) => Promise<void>; refused: (number: number, refusal: string) => Promise<void> }
  workflowScope: { refused: (number: number, verb: ScopeVerb, error: unknown) => Promise<boolean> }
  /** The one progress comment each review or fix run keeps on its PR (`./run-comment`). */
  progress: RunComments
  /** Logs a Worker a lane started anew, with how many the PR has started that day. */
  workerStarted: (pr: PullRequest, lane: LaneName, session: Session) => void
}

export type Lane = LaneOf<PullRequest, Review, LaneWorld, SwitchName, LaneName, HeldFor>

/** Whether a fixer reached Workers: `gone` is a session the daemon no longer has anywhere. */
export type HandoffSent = "sent" | "gone"


export const PROMPT_CACHE_LIFE_MS = 5 * 60_000

const reportCallOf = (pr: PullRequest, station: string): string => `actions.${station}.report({ pr: ${pr.gh.number}, kind, ...fields })`
export const reminderOf = (pr: PullRequest, station: string): string => lines([
  `Your turn on #${pr.gh.number} ended without a report, and nothing changed. File your report now, as your brief names it:`,
  reportCallOf(pr, station),
  "When nothing is owed here after all, file kind `nothing` with a one-line `reason`: the station closes the assignment at this head. Another turn without a report counts as giving up.",
])
const assignmentBrief = (pr: PullRequest, station: string, brief: string): string => lines([
  brief,
  reportCallOf(pr, station),
])

const rebriefOf = (pr: PullRequest, said: Said | null, _assignment: unknown, io: Io): string => lines([
  othersWords(said),
  `This is new work on #${pr.gh.number} at the same head ${short(pr.gh.head)}; the brief you have stands.`,
  reportCallOf(pr, io.station),
])

const COMMITS_ONLY_LANES: readonly LaneName[] = ["fix", "second-pass"]
const refsFor = (pr: PullRequest, lane: LaneName, io: LaneWorld): Ref[] => {
  if (COMMITS_ONLY_LANES.includes(lane)) return [...io.refsOf(pr), commitsOnlyRefOf(pr.gh.number)]
  return lane === "self-review" && !pr.memory.writes ? [...io.refsOf(pr), noWritesRefOf(pr.gh.number)] : io.refsOf(pr)
}
const wakesForRound = async (pr: PullRequest, lane: LaneName, io: LaneWorld, handoff: Handoff<PullRequest, LaneName>) => {
  const woken = lane === "self-review" ? sessionToWake<PullRequest, Review, LaneName>(pr, lane, handoff).session : null
  if (woken === null) return
  if (pr.memory.writes) await quietly(io.sessions.rename(woken.id, shedNoWrites))
  else await io.sessions.rename(woken.id, wearingNoWrites(pr.gh.number))
}
const firstLineLaunchOf = (firstLine: Settings["firstLine"]): { model?: string; thinkingLevel?: string } => (firstLine === null ? {} : { model: firstLine.model, thinkingLevel: firstLine.thinkingLevel })
const isKnownTo = (pr: PullRequest, session: Session) => Object.values(pr.memory.sessions).some((known) => known?.id === session.id)
export const startWorker = async (pr: PullRequest, lane: LaneName, io: LaneWorld, brief: string, instruction: Said | null, handoff: Handoff<PullRequest, LaneName>, execution: Execution, launch: { model?: string; thinkingLevel?: string; checkout?: string } = {}): Promise<Outcome> => {
  await wakesForRound(pr, lane, io, handoff)
  const outcome = await startLaneWorker(pr, lane, io, { brief: assignmentBrief(pr, io.station, brief), instruction, stamp: pr.gh.head, branch: pr.gh.headRef, handoff, refs: refsFor(pr, lane, io), launch, compactAfterIdleMs: PROMPT_CACHE_LIFE_MS })
  if (outcome.kind === "started" && !isKnownTo(pr, outcome.session)) io.workerStarted(pr, lane, outcome.session)
  return outcome
}

export const AGENT = "tend"
export type NoteKind = "to-workers" | "revision" | "handback" | "merge-rules"
export const noteMarker = (kind: NoteKind, id: string) => `<!-- ${AGENT}:${kind} id=${id} -->`
export const postOnce = async (github: Pick<Io["github"], "hasComment" | "comment">, n: number, marker: string, body: string) => {
  if (!(await github.hasComment(n, marker))) await github.comment(n, body)
}
const NAME = "Tend"
export const closeComment = (head: Head, why: string) => lines([closeMarker(AGENT, head), `${LEAVES.stopped} ${NAME}'s review of head ${short(head)} ${why}.`])
const commentBestEffort = async (pr: PullRequest, io: Io, body: string) => {
  try { await io.github.comment(pr.gh.number, body) } catch {  }
}
const withdrawClaim = (pr: PullRequest, io: Io, head: Head, why: string) => commentBestEffort(pr, io, closeComment(head, why))
/** A claim is posted afresh whenever ours does not stand at this head; a standing one is edited when its comment is kept, and left alone when it predates kept comments. */
const claimOpeningOf = (pr: PullRequest, io: LaneWorld): Opening => {
  if (!isClaimedByUs(pr, io.settings.me)) return "post"
  const kept = io.progress.standing(pr.gh.number, "review")
  return kept !== null && kept.id !== null && kept.head === pr.gh.head ? "reuse" : "quiet"
}
const underClaim = async (pr: PullRequest, io: LaneWorld, start: () => Promise<Outcome>): Promise<Outcome> => {
  const opening = claimOpeningOf(pr, io)
  await io.progress.begin(pr.gh, "review", opening)
  try { return await start() }
  catch (error) {
    if (opening === "post") await withdrawClaim(pr, io, pr.gh.head, "did not start")
    await quietly(io.progress.finish(pr.gh.number, "review", { kind: "stopped", why: "the review did not start" }))
    throw error
  }
}
export const reviewEffectOf = (report: Report & { kind: "reviewed" }): string => `assignment:${report.assignmentId}`
const FINDINGS_BELOW: Readonly<Record<number, string>> = { 0: ".", 1: ": 1 finding below." }
const findingsBelow = (count: number) => FINDINGS_BELOW[count] ?? `: ${count} findings below.`
const REVIEW_HEADERS: Readonly<Record<Verdict, (review: Review) => string>> = {
  APPROVE: (review) => `${LEAVES.done} ${NAME} approves head ${short(review.head)}.`,
  REQUEST_CHANGES: (review) => `${LEAVES.done} ${NAME} asks for changes at head ${short(review.head)}${findingsBelow(review.findings.length)}`,
}
const checkedOf = (review: Review): string[] => {
  const worked = stepLinesOf(review.checked ?? [])
  return worked.length === 0 ? [] : [lines(["What we checked:", ...worked])]
}
export const reviewBodyOf = (review: Review, effectId: string): string => [
  lines([closeMarker(AGENT, review.head), REVIEW_HEADERS[review.verdict](review)]),
  ...checkedOf(review),
  review.summary,
  ...review.findings.map((finding) => `- ${finding}`),
  lines([closingOf(`${closeMarker(AGENT, review.head)}${effectId}`), `<!-- ${AGENT}:review-effect id=${encodeURIComponent(effectId)} -->`]),
].join("\n\n")
const closing = (review: Review, effectId: string): Review => ({ ...review, summary: reviewBodyOf(review, effectId), findings: [] })
export const postReview = async (pr: PullRequest, review: Review, io: Io, effectId: string): Promise<void> => {
  await io.github.post(pr.gh.number, closing(review, effectId), review.head, review.verdict)
}
export const heldComment = (review: Review, me: string, since: Head | null) => lines([
  heldMarker(AGENT, review.head),
  since === null
    ? `${LEAVES.informing} ${NAME} has reviewed head ${short(review.head)}, but the review is not posted automatically — @${me} reads it first: ${review.why}`
    : `${LEAVES.informing} ${NAME} has reviewed the new commits since ${short(since)} up to head ${short(review.head)}, and the review is still held for @${me} to read first: ${review.why}`,
  `Nothing is needed from you yet. If it is blocking you, ping @${me}.`,
])
const tellHeld = (pr: PullRequest, review: Review, io: Io) => {
  const earlier = pr.memory.draft
  const since = earlier === null || earlier.head === review.head ? null : earlier.head
  return commentBestEffort(pr, io, heldComment(review, io.settings.me, since))
}

export type ReviewRoute = {
  readonly lane: "review" | "self-review"
  readonly isPublic: boolean
  readonly launch: (pr: PullRequest, settings: Settings) => { model?: string; thinkingLevel?: string }
  readonly brief: (pr: PullRequest, settings: Settings) => string
}

const isHeldAuthor = (pr: PullRequest, settings: Settings) => (settings.holdApprovalsFrom ?? []).includes(pr.gh.author)

export const REVIEW_POSTING = "A request-changes review posts to GitHub directly; the reviewer holds only what it judges you should read first."
export const postingOf = (pr: PullRequest | undefined, settings: Settings) =>
  pr !== undefined && isHeldAuthor(pr, settings) ? `An approval on #${pr.gh.number} waits for your Post; a request-changes review posts to GitHub directly.` : REVIEW_POSTING

const publicBriefOf = (pr: PullRequest, settings: Settings) => {
  const earlier = pr.memory.draft
  const closer = isHeldAuthor(pr, settings)
  return earlier === null ? reviewBrief(pr, settings.me, closer) : rereviewBrief(pr, earlier, closer)
}

const onGitHub: ReviewRoute = {
  lane: "review",
  isPublic: true,
  launch: (pr) => reviewLaunchOf(pr),
  brief: publicBriefOf,
}

type Current = Awaited<ReturnType<Io["github"]["head"]>>
const notApplied = (error: unknown) => new SettlementNotApplied(error instanceof Error ? error.message : String(error))
const currentOf = async (pr: PullRequest, io: Io): Promise<Current> => {
  try { return await io.github.head(pr.gh.number) }
  catch (error) { throw notApplied(error) }
}
const draftSwitchOf = (io: Io) => {
  const setDraft = io.github.setDraft
  if (setDraft === undefined) throw new Error("Changing draft status is unavailable. Refresh and try again.")
  return setDraft
}
const markedReady = async (pr: PullRequest, head: Head, io: Io): Promise<void> => {
  const setDraft = draftSwitchOf(io)
  await setDraft(pr.gh.number, false)
  let after: Current
  try { after = await io.github.head(pr.gh.number) }
  catch (error) {
    try { await setDraft(pr.gh.number, true) }
    catch (restore) { throw new AggregateError([error, restore], "Could not verify or restore the draft after marking it ready.") }
    throw notApplied(error)
  }
  if (after.head !== head) {
    if (!after.isDraft) await setDraft(pr.gh.number, true)
    throw new SettlementNotApplied("The head moved while the pull request was marked ready, so it went back to draft. Retry this self-review settlement.")
  }
  if (after.isDraft) throw new SettlementNotApplied("GitHub has not confirmed the pull request is ready. Retry this self-review settlement.")
}
const HELD = "held: "
export class ReadyHeld extends LeaseRefusal {
  constructor(readonly why: string) { super(`${HELD}${why}`) }
}
export const isHeldReady = (actionError: string | null | undefined): boolean => actionError?.startsWith(HELD) === true
/** What lets a draft go ready: a self-review approval of one head, or the author's answer to its findings, which stands for the head GitHub shows. */
export type ReadyBy = { kind: "approval"; head: Head } | { kind: "answer" }
const heldWhyOf = async (pr: PullRequest, io: Io, current: Current, by: ReadyBy): Promise<string | null> => {
  const blocker = blockersOf(leaseOf(await io.leases.book(), pr.gh.number)?.gates ?? [])[0]
  if (blocker !== undefined) return blockerWords(blocker)
  const gate = pr.gates.find((each) => !isBlocker(each))
  if (gate !== undefined) return `gate ${gateWords(gate)}`
  if (by.kind === "approval" && by.head !== current.head) return `the self-review approved ${short(by.head)}, not the head ${short(current.head)}`
  if (pr.gh.head !== current.head || !pr.gh.isCiGreen) return `required CI is not green at ${short(current.head)}`
  return null
}
/** Takes a draft on main out of draft once it is approved at the current head, its CI is green there, and no blocker or gate is open; otherwise answers which of them held it. */
export const readied = async (pr: PullRequest, io: Io, by: ReadyBy, cause: Cause): Promise<LeaseRefusal | null> => {
  const current = await currentOf(pr, io)
  if (isStacked(pr.gh) || current.baseRef !== "main" || !current.isDraft) return null
  const held = await heldWhyOf(pr, io, current, by)
  if (held !== null) return new ReadyHeld(held)
  try { await io.leases.causedBy(cause, () => markedReady(pr, current.head, io)) }
  catch (error) {
    if (error instanceof LeaseRefusal) return error
    throw error
  }
  return null
}

const inTend: ReviewRoute = {
  lane: "self-review",
  isPublic: false,
  launch: (_pr, settings) => ({ model: settings.selfReview?.model, thinkingLevel: settings.selfReview?.thinkingLevel }),
  brief: (pr, settings) => selfReviewBrief(pr, settings.me, openSelfReviewOf(pr)),
}
export const routeOfLane = (lane: LaneName): ReviewRoute => (lane === inTend.lane ? inTend : onGitHub)
export const routeOf = (pr: PullRequest, me: string): ReviewRoute => (isAuthor(pr, me) ? inTend : onGitHub)

/** A lane's brief, with its project's other sessions shown when the PR's lane wears a project. */
const onProject = (brief: string, pr: PullRequest, io: LaneWorld): string => withProjectPeers(brief, io.refsOf(pr), io.backlogStation)

export const startReviewer = (route: ReviewRoute, pr: PullRequest, io: LaneWorld, brief: string, handoff: Handoff<PullRequest, LaneName>, execution: Execution): Promise<Outcome> => {
  const start = () => startWorker(pr, route.lane, io, onProject(lines([brief, othersWords(pr.memory.instruction)]), pr, io), pr.memory.instruction, handoff, execution, route.launch(pr, io.settings))
  return route.isPublic ? underClaim(pr, io, start) : start()
}

const isSameRound = (pr: PullRequest, execution: Execution) => execution.kind === "assignment" && pr.memory.bindings["self-review"]?.assignmentId === execution.assignment.id
const withFreshReviewer = async (pr: PullRequest, io: Io, execution: Execution): Promise<PullRequest> => {
  const { "self-review": previous, ...others } = pr.memory.sessions
  if (previous === undefined || isSameRound(pr, execution)) return pr
  try {
    if (previous.checkout === "") throw new Error("its clone is not known yet")
    await io.reviewer.restart(previous)
    await io.reviewer.resetTo(previous.checkout, pr.gh.headRef, pr.gh.head)
    return pr
  } catch (error) {
    io.warn(`#${pr.gh.number}'s reviewer ${previous.id} could not start over in its clone, so a new reviewer starts: ${messageOf(error)}`)
    await quietly(io.workers.retire(previous))
    return { ...pr, memory: { ...pr.memory, sessions: others } }
  }
}
const selfReview = async (pr: PullRequest, io: LaneWorld, execution: Execution): Promise<Outcome> =>
  startReviewer(inTend, await withFreshReviewer(pr, io, execution), io, inTend.brief(pr, io.settings), fresh(), execution)

export const giveUpComment = (pr: PullRequest, failure: Failure): string => {
  const said = failure.retryable
    ? `failed ${failure.count} times at this head — last: ${failure.why}; the claim is withdrawn`
    : `failed: ${failure.why} — retrying cannot fix that, so the claim is withdrawn`
  return closeComment(pr.gh.head, said)
}

const mine = [isCaughtUp, isMine, isOpen] as const
const theirs = [isCaughtUp, isNotMine, isOpen] as const
const idle = [isNotMuted, isNotStopping, isNotBusy, hasNoOpenQuestion] as const
const unclaimed = [...idle, hasNoDraft] as const

export const fixLane: Lane = {
  name: "fix",
  switch: "fixing",
  needsWorker: true,
  rebrief: rebriefOf,
  hears: [isNotMuted, isBelowBotRoundLimit],
  rules: [isCaughtUp, isMine, isFixable, isLeasedHere, ...unclaimed, doesOweFix, isParentNotOwingFix, isNotParked("fix"), isNotGivenUp, isFixAllowed, isBelowBotRoundLimit],
  work: async (pr, io, handoff, execution) => {
    await quietly(io.progress.begin(pr.gh, "fix", io.progress.standing(pr.gh.number, "fix") === null ? "post" : "reuse"))
    return startWorker(pr, "fix", io, onProject(fixBrief(pr, io.settings.me), pr, io), pr.memory.instruction, handoff, execution, firstLineLaunchOf(io.settings.firstLine))
  },
}

export const handFindingsBack = async (pr: PullRequest, handBack: LaneWorld["handBack"], requestId: string): Promise<void> => {
  const findings = findingsAtHeadOf(pr)
  if (findings === null) throw new Error(`PR #${pr.gh.number} has no self-review findings at its head`)
  await handBack(pr, { brief: reviseBrief(pr, findings), findings: findings.findings }, requestId)
}

export const reviseLane: Lane = {
  name: "revise",
  switch: null,
  needsWorker: false,
  rebrief: null,
  hears: [isNotMuted],
  rules: [isCaughtUp, isMine, isNotMerged, hasNoHeldFix, ...idle, doesOweRevision, isNotGivenUp],
  work: async (pr, io, _handoff, execution) => {
    await handFindingsBack(pr, io.handBack, execution.kind === "assignment" ? `revise-${execution.assignment.id}` : `revise-${pr.gh.head}`)
    return { kind: "acted", stamp: pr.gh.head }
  },
}

const ejectedOf = (pr: PullRequest) => {
  if (pr.gh.dequeued === null) throw new Error(`PR #${pr.gh.number} is not ejected from the merge queue`)
  return pr.gh.dequeued
}

export const verdictLane: Lane = {
  name: "verdict",
  switch: "fixing",
  needsWorker: true,
  rebrief: null,
  hears: [isNotMuted],
  rules: [isCaughtUp, isMine, isNotMerged, ...unclaimed, isEjected, isNotGivenUp],
  work: (pr, io, handoff, execution) => startWorker(pr, "verdict", io, onProject(verdictBrief(pr, ejectedOf(pr)), pr, io), null, handoff, execution),
}

const assignmentOf = (execution: Execution): Assignment => {
  if (execution.kind !== "assignment") throw new Error("Follow-ups are read for the assignment that asked for them")
  return execution.assignment
}
const isPressedAgain = (ids: readonly string[]) => ids.some((id) => id.startsWith(MANUAL_FOLLOWUPS))
/** The approvals an assignment asked about: every standing one when the person asked again. */
const approvalsOf = (pr: PullRequest, execution: Execution): Approval[] => {
  const { ids } = assignmentOf(execution)
  return isPressedAgain(ids) ? pr.gh.approvals : pr.gh.approvals.filter((approval) => ids.includes(approvalIdOf(approval)))
}
/** Who asked, as the assignment named them when it was made. */
const approversOf = (pr: PullRequest, execution: Execution): string[] => {
  const { ids } = assignmentOf(execution)
  return isPressedAgain(ids) ? pr.gh.approvals.map((approval) => approval.by) : ids.filter((id) => id.startsWith(APPROVAL)).map(approverOf)
}

export const followupsLane: Lane = {
  name: "followups",
  switch: "fixing",
  needsWorker: true,
  rebrief: null,
  hears: [isNotMuted],
  rules: [isCaughtUp, isMine, isNotMerged, ...unclaimed, isApprovedByOthers, isNothingGivenUp],
  work: (pr, io, handoff, execution) => startWorker(pr, "followups", io, onProject(followupsBrief(pr, approvalsOf(pr, execution)), pr, io), null, handoff, execution),
}

const STAMP_OF_REBASE: Readonly<Record<Rebased["kind"], (head: Head) => string>> = { rebased: (head) => head, conflict: refusedRebaseAt }

export const rebaseLane: Lane = {
  name: "rebase",
  switch: null,
  needsWorker: false,
  rebrief: null,
  hears: [isNotMuted],
  rules: [isCaughtUp, isMine, isNotMerged, isNotScopeBlocked, ...idle],
  work: async (pr, io) => {
    try {
      const rebased = await io.github.updateBranch(pr.gh.number)
      return { kind: "acted", stamp: STAMP_OF_REBASE[rebased.kind](pr.gh.head) }
    } catch (error) {
      if (error instanceof LeaseRefusal || await io.workflowScope.refused(pr.gh.number, "rebase", error)) return { kind: "acted", stamp: pr.gh.head }
      throw error
    }
  },
}

export const requeueLane: Lane = {
  name: "requeue",
  switch: null,
  needsWorker: false,
  rebrief: null,
  hears: [isNotMuted],
  rules: [isCaughtUp, isMine, isNotMerged, isNotDraft, isUngated, isNotOnItsWay, isOnMain, isCiGreenToQueue, isNotScopeBlocked],
  work: async (pr, io) => {
    const dropped = pr.droppedAutoMerge
    try { await io.github.autoMerge(pr.gh.number, true, dropped?.method ?? null) }
    catch (error) {
      if (error instanceof LeaseRefusal || await io.workflowScope.refused(pr.gh.number, "auto-merge", error)) return { kind: "acted", stamp: pr.gh.head }
      if (dropped === null) throw error
      await io.droppedAutoMerge.refused(pr.gh.number, messageOf(error))
      return { kind: "acted", stamp: pr.gh.head }
    }
    await io.droppedAutoMerge.restored(pr.gh.number)
    return { kind: "acted", stamp: pr.gh.head }
  },
}

export const reviewLane: Lane = {
  name: "review",
  switch: "reviewing",
  needsWorker: true,
  rebrief: null,
  hears: [isNotMuted],
  rules: [...theirs, isProviderUp, ...idle, hasNoDraftAtHead, isNotAdr, isCiGreenToReview, isReviewWanted, isNotClaimedByAnother, isNotReviewedAtHead, isNotParked("review"), isNotGivenUp, isAllowed],
  work: (pr, io, handoff, execution) => startReviewer(onGitHub, pr, io, onGitHub.brief(pr, io.settings), handoff, execution),
}

export const selfReviewLane: Lane = {
  name: "self-review",
  switch: "fixing",
  needsWorker: true,
  rebrief: null,
  hears: [isNotMuted],
  startsPerTick: { count: 1, startOrder: (a, b) => b.gh.headAgeMs - a.gh.headAgeMs || a.gh.number - b.gh.number },
  rules: [isCaughtUp, isProviderUp, isMine, isNotMerged, hasNoHeldFix, hasNoFixInFlight, isNotPromoting, ...idle, hasNoDraftAtHead, isNotParked("self-review"), isNotGivenUp, isNotHeldByRules],
  work: (pr, io, _handoff, execution) => selfReview(pr, io, execution),
}

export const cleanupLane: Lane = {
  name: "cleanup",
  switch: null,
  needsWorker: false,
  rebrief: null,
  hears: [isNotMuted],
  rules: [isMerged, hasSession],
  work: async (pr, io) => {
    for (const session of Object.values(pr.memory.sessions)) await retireUnlessGone(io, session)
    return { kind: "retired", session: null }
  },
}

const isGoneOrElsewhere = (error: unknown) => error instanceof Error && /does not exist|belongs to "/.test(error.message)
export const retireUnlessGone = async (io: Io, session: Session) => {
  try { await io.workers.retire(session) }
  catch (error) { if (!isGoneOrElsewhere(error)) throw error }
}

export const nudgeLane: Lane = {
  name: "nudge",
  switch: null,
  needsWorker: false,
  rebrief: null,
  hears: [isNotMuted],
  rules: [...mine, isNotMuted, isOurHead, isReviewBotBehind, hasHeadSettled, isCiDoneForReviewBot, hasNoConflictsForReviewBot, isReviewBotIdle, isNotNudgedThisHead],
  work: async (pr, io) => {
    if (isResolveDue(pr)) {
      await io.github.comment(pr.gh.number, `@${reviewBotLoginOf(io.settings.reviewBot)} resolve`)
      return { kind: "acted", stamp: reviewBotAskStampOf(pr) }
    }
    const ask = pr.gh.reviewBotReviewedAt === null ? "please review" : "I pushed, please rereview"
    await io.github.comment(pr.gh.number, `@${reviewBotLoginOf(io.settings.reviewBot)} ${ask}`)
    return { kind: "acted", stamp: reviewBotAskStampOf(pr) }
  },
}

export const heldReplyComment = (head: Head, me: string) => lines([
  heldMarker(AGENT, head),
  `${LEAVES.informing} ${NAME} won't re-review yet: its review of head ${short(head)} is still waiting for @${me} to read it, and nothing more is posted until then.`,
])

export const heldReplyLane: Lane = {
  name: "held-reply",
  switch: null,
  needsWorker: false,
  rebrief: null,
  hears: [isNotMuted],
  rules: [...theirs, hasDraftAtHead, isRereviewAskedSinceHeld],
  work: async (pr, io) => {
    await io.github.comment(pr.gh.number, heldReplyComment(pr.gh.head, io.settings.me))
    return { kind: "acted" }
  },
}

export const OFF_HOURS_DISMISSAL = (head: string) => `${LEAVES.stopped} Fixed in ${head}. Outside working hours only the allowed review bots review here, so this review is dismissed; ask again in working hours if it still stands.`

export const rerequestLane: Lane = {
  name: "rerequest",
  switch: null,
  needsWorker: false,
  rebrief: null,
  hears: [isNotMuted],
  rules: [...mine, isNotMuted, isRereviewOwed],
  work: async (pr, io) => {
    if (pr.gh.rereviewOwedBy.length > 0) await io.github.requestReview(pr.gh.number, pr.gh.rereviewOwedBy)
    for (const review of pr.gh.offHoursDismissals) await io.github.dismissReview(pr.gh.number, review.id, OFF_HOURS_DISMISSAL(short(pr.gh.head)))
    return { kind: "acted", stamp: pr.gh.head }
  },
}

export const lanes: Lane[] = [fixLane, reviseLane, reviewLane, selfReviewLane, verdictLane, followupsLane, rebaseLane, requeueLane, nudgeLane, rerequestLane, heldReplyLane, cleanupLane]

const landingOf = (report: Review) => ({ land: report.land, why: report.why, verdict: report.verdict, heldFor: report.heldFor })
export const postedReviewOutcomeOf = (report: Review, session: Session): Outcome => ({ kind: "handled", session: { ...session, running: false }, stamp: report.head, by: "review", landing: landingOf(report), kept: null })
export const draftedReviewOutcomeOf = (report: Review, session: Session): Outcome => ({ kind: "drafted", session: { ...session, running: false }, stamp: report.head, draft: report, kept: null, landing: landingOf(report) })

const heldForAuthor = (pr: PullRequest, report: Review, io: Io): Review => {
  if (!report.land || report.verdict !== "APPROVE" || !isHeldAuthor(pr, io.settings)) return report
  return { ...report, land: false, heldFor: report.heldFor.includes("reaches-someone") ? report.heldFor : [...report.heldFor, "reaches-someone"] }
}

const isApproved = (report: Review) => report.land || report.verdict === "APPROVE"

const feedHeld = async (pr: PullRequest, io: Io, session: Session, held: ReadyHeld): Promise<void> => {
  const lease = leaseOf(await io.leases.book(), pr.gh.number)
  if (lease === null) return
  await quietly(io.leases.feed(lease.project, [{ pr: pr.gh.number, at: new Date(io.now()).toISOString(), by: io.leases.station, what: `kept a draft after its self-review approved: ${held.message}`, fromHead: lease.head, toHead: lease.head, newWork: false, cause: { session: session.id, reason: held.why } }]))
}

const settleSelfReview = async (pr: PullRequest, report: Review, session: Session, io: Io, round: number): Promise<Outcome> => {
  if (!isApproved(report)) return { kind: "handled", session, stamp: report.head, by: inTend.lane, kept: { ...report, round } }
  const landing = { ...report, land: true, round }
  if (!pr.memory.writes) return { kind: "handled", session, stamp: report.head, by: inTend.lane, landing: landingOf(landing), kept: landing }
  const refused = await readied(pr, io, { kind: "approval", head: report.head }, { session: session.id, reason: `self-review approved head ${short(report.head)}` })
  if (refused instanceof ReadyHeld) await feedHeld(pr, io, session, refused)
  return { kind: "handled", session, stamp: report.head, by: inTend.lane, landing: landingOf(landing), kept: landing, ...(refused === null ? {} : { flag: refused.message }) }
}

const settleReview = async (route: ReviewRoute, pr: PullRequest, judged: Review, session: Session, io: Io, effectId: string, round: number): Promise<Outcome> => {
  if (!route.isPublic) return settleSelfReview(pr, judged, session, io, round)
  const report = heldForAuthor(pr, judged, io)
  if (report.head !== pr.gh.head) return draftedReviewOutcomeOf({ ...report, land: false }, session)
  if (!report.land) {
    await tellHeld(pr, report, io)
    return draftedReviewOutcomeOf(report, session)
  }
  try { await postReview(pr, report, io, effectId) }
  catch (error) {
    if (!(error instanceof Refused)) throw error
    return stationFailed(session, report.head, `GitHub refused #${pr.gh.number}'s review at head ${short(report.head)}: ${error.message}`)
  }
  return postedReviewOutcomeOf(report, session)
}

const preparedReviewOf = (prepared: Armed, question: string): Review | null =>
  prepared.kind === "review" ? { kind: "reviewed", head: prepared.head, summary: prepared.summary, verdict: prepared.verdict, findings: prepared.findings, land: false, heldFor: ["question-open"], why: question } : null

export type FiledRun = Filed<LaneName> & { execution: Execution }

export type LaneReport = Exclude<Report, { kind: "committed" | "escalate" | "second-pass" }>
export const settle = async (pr: PullRequest, report: LaneReport, filed: FiledRun, io: Io): Promise<Outcome> => {
  const session = { ...filed.session, running: false }
  const keepDraft = pr.memory.draft !== null
  switch (report.kind) {
    case "pushed":   return { kind: "handled", session, stamp: report.head, by: "fix", sourceVersion: pr.gh.baseHead, acted: true, landing: { land: true, why: report.why, heldFor: [] }, keepDraft }
    case "ready":    return { kind: "handled", session, stamp: pr.gh.head, by: "fix", sourceVersion: pr.gh.baseHead, landing: { land: false, why: report.why, heldFor: report.heldFor }, keepDraft }
    case "question": return { kind: "question", session, question: { text: report.question, options: report.options }, draft: preparedReviewOf(report.prepared, report.question) }
    case "nothing":  return { kind: "handled", session, stamp: pr.gh.head, by: filed.lane, ...(filed.lane === "fix" ? { sourceVersion: pr.gh.baseHead } : {}), keepDraft: filed.lane === "fix" && keepDraft }
    case "failed":   return { kind: "noted", session: filed.session, why: report.reason }
    case "blocked":  return { kind: "parked", session, stamp: pr.gh.head, assignmentId: assignmentOf(filed.execution).id, waitsOn: report.waitsOn, reason: report.reason }
    case "reviewed": return settleReview(routeOfLane(filed.lane), pr, report, session, io, reviewEffectOf(report), filed.execution.kind === "assignment" ? roundAtOf(filed.execution.assignment.ids) : 1)
    case "ejection": return settleEjection(report, session)
    case "followups": return { kind: "handled", session, stamp: pr.gh.head, by: "followups" }
  }
}

export const ejectionEventOfRun = (filed: FiledRun): string => {
  const ejection = filed.execution.kind === "assignment" ? filed.execution.assignment.ids.find((id) => id.startsWith(EJECTION)) : undefined
  if (ejection === undefined) throw new Error("An ejection verdict needs the ejection it was asked about")
  return eventOfEjection(ejection)
}

export const flakeTicketOf = (pr: PullRequest, report: Ejection, settings: Settings): FileAndSpec => ({
  title: `Flaky: ${report.check}`,
  notes: lines([
    `The merge queue ejected ${pr.gh.url} at head ${short(pr.gh.head)} on \`${report.check}\`, and Fixers' verdict is that it is flaky: ${report.why}`,
    "Make the test, or the infrastructure under it, reliable. The PR goes back in the merge queue once this ticket is filed, without waiting for its fix.",
  ]),
  repository: settings.workspaceRepo,
  placement: { kind: "project", team: settings.flakyTickets.team, project: settings.flakyTickets.project },
  flow: { kind: "build" },
})


/** What Backlog is asked to file for each follow-up: a quick win is specced
 *  and built at once; anything else, and every follow-up of a PR itself built
 *  from one, opens Brian's spec conversation. */
export const followupTicketsOf = (pr: PullRequest, report: Followups, filed: FiledRun, settings: Settings, ticket: TicketKey | null, behind: FiledAs | null): { event: string; request: FileAndSpec }[] => {
  const approvers = approversOf(pr, filed.execution).map((login) => `@${login}`).join(", ")
  const filedAs: FiledAs = { kind: "followup", fromPr: pr.gh.number, generation: (behind?.generation ?? 0) + 1 }
  const isOfFollowup = filedAs.generation >= 2
  return report.followups.map((followup, index) => ({
    event: `a${assignmentOf(filed.execution).id}-${index + 1}`,
    request: {
      title: followupTitleOf(followup.title, ticket),
      ...(ticket === null ? {} : { relatedTo: ticket }),
      notes: lines([
        `${approvers} approved ${pr.gh.url} at head ${short(pr.gh.head)}, and asked for this beyond the PR:`,
        followup.notes,
        ...(isOfFollowup ? [`A follow-up of a follow-up (from #${pr.gh.number}): waits for Brian's spec, not auto-built.`] : []),
      ]),
      repository: settings.workspaceRepo,
      placement: { kind: "backlog-default" },
      flow: { kind: followup.isQuickWin && !isOfFollowup ? "build" : "file" },
      filedAs,
    },
  }))
}

const settleEjection = (report: Ejection, session: Session): Outcome => ({ kind: "handled", session, stamp: report.isFlaky ? FLAKY : REAL, by: "verdict" })

const depthOf = (pr: PullRequest): number => (pr.parent === null ? 0 : 1 + depthOf(pr.parent))
export const stackOrder = (prs: PullRequest[]) => [...prs].sort((a, b) => depthOf(a) - depthOf(b) || a.gh.number - b.gh.number)
