
import type { Prepared } from "./push"
import { lines, fixBrief, REVIEW_LANDING, rereviewBrief, reviewBrief, SELF_REVIEW_LANDING, SELF_REVIEW_PREPARATION, selfReviewBrief } from "./briefs"
import { claimMarker, closeMarker, heldMarker, isStacked, reviewBotLoginOf, short } from "./facts"
import type { Head } from "./facts"
import type { Items } from "./lib/published-items"
import type { Settings } from "./lib/prs-settings"
import { fresh, startWorker as startLaneWorker, type Handoff, type Lane as LaneOf, type LaneIo } from "./lib/lanes/lane"
import { failedWhyOf } from "./lib/lanes/memory"
import type { Filed } from "./lib/lanes/store"
import type { Armed, HeldFor, LaneName, Outcome, PullRequest, Report, Review, Session, SwitchName, Verdict } from "./memory"
import { hasNoHeldFix, fixSourceOf, doesOweFix, hasDraftAtHead, hasHeadSettled, hasNoDraft, hasNoDraftAtHead, hasNoOpenQuestion, hasSession, isAllowed, isCaughtUp, isCiGreenToReview, isClaimedByUs, isNotMerged, isFixable, isHandedOverOrPressed, isMerged, isMine, isNotAdr, isNotBusy, isNotClaimedByAnother, isNotStopping, isNotFixedAtHead, isNotGivenUp, isNotMine, isNotMuted, isNotNudgedThisHead, isFixedAtHead, isRereviewOwed, isNotRerequestedThisHead, isNotPromoting, isNotReviewedAtHead, isNotSelfReviewed, hasNoFixPending, isOpen, isOurHead, isParentNotOwingFix, isProviderUp, isReviewBotBehind, isRereviewAskedSinceHeld, isReviewWanted } from "./rules"

export type { Settings }

export type Io = LaneIo<Report> & {
  settings: Settings
  /** What Backlog last published: its ticket → project index and its builders' PRs. */
  backlog: () => Promise<Items>
  github: {
    graphql: (query: string, variables: Record<string, unknown>) => Promise<unknown>
    head: (number: number) => Promise<{ head: Head; isDraft: boolean; baseRef: string }>
    post: (number: number, review: Review, at: Head, verdict: Verdict) => Promise<unknown>
    autoMerge: (number: number, on: boolean) => Promise<void>
    setDraft?: (number: number, draft: boolean) => Promise<void>
    close?: (number: number) => Promise<void>
    comment: (number: number, body: string) => Promise<void>
    requestReview: (number: number, reviewers: readonly string[]) => Promise<void>
  }
  /** Pushes the commit a held fix prepared, from the fixer's own clone. */
  git: { pushPrepared: (prepared: Prepared) => Promise<void> }
  /** Files a report as the session it names would. */
  fileReport: (session: Session, report: Report) => Promise<void>
  /** The words of a session's recent turns, oldest first. */
  transcriptOf: (session: Session) => Promise<string>
  /** Moves a session of this station's into Workers, restoring it first when it is in the archive. */
  toWorkers?: (session: Session) => Promise<void>
}

export type Lane = LaneOf<PullRequest, Review, Io, SwitchName, LaneName, HeldFor>

const refOf = (pr: PullRequest) => ({ kind: "pr", id: `#${pr.gh.number}`, url: pr.gh.url })

export const PROMPT_CACHE_LIFE_MS = 5 * 60_000

export const startWorker = (pr: PullRequest, lane: LaneName, io: Io, brief: string, handoff: Handoff<PullRequest, LaneName> = fresh(), launch: { model?: string; thinkingLevel?: string; checkout?: string } = {}): Promise<Outcome> => startLaneWorker(pr, lane, io, { brief, stamp: pr.gh.head, branch: pr.gh.headRef, handoff, refs: [refOf(pr)], launch, compactAfterIdleMs: PROMPT_CACHE_LIFE_MS })

export const AGENT = "tend"
const NAME = "Tend"
const claimComment = (pr: PullRequest, me: string) => lines([
  claimMarker(AGENT, pr.gh.head),
  `🤖 Automated review by ${NAME} (running as @${me}) started at head ${short(pr.gh.head)} — the verdict lands as a review; this claim expires after 24h.`,
])
const closeComment = (head: Head, why: string) => lines([closeMarker(AGENT, head), `🤖 ${NAME}'s review of head ${short(head)} ${why}.`])
const commentBestEffort = async (pr: PullRequest, io: Io, body: string) => {
  try { await io.github.comment(pr.gh.number, body) } catch {  }
}
const withdrawClaim = (pr: PullRequest, io: Io, head: Head, why: string) => commentBestEffort(pr, io, closeComment(head, why))
const underClaim = async (pr: PullRequest, io: Io, start: () => Promise<Outcome>): Promise<Outcome> => {
  const isClaimedNow = !isClaimedByUs(pr, io.settings.me)
  if (isClaimedNow) await io.github.comment(pr.gh.number, claimComment(pr, io.settings.me))
  try { return await start() }
  catch (error) {
    if (isClaimedNow) await withdrawClaim(pr, io, pr.gh.head, "did not start")
    throw error
  }
}
const closing = (review: Review): Review => ({ ...review, summary: lines([closeMarker(AGENT, review.head), review.summary]) })
export const postReview = async (pr: PullRequest, review: Review, io: Io): Promise<void> => {
  await io.github.post(pr.gh.number, closing(review), review.head, review.verdict)
}
const heldComment = (review: Review, me: string, since: Head | null) => lines([
  heldMarker(AGENT, review.head),
  since === null
    ? `🤖 ${NAME} (running as @${me}) has reviewed head ${short(review.head)}, but the review is not posted automatically — @${me} reads it first: ${review.why}`
    : `🤖 ${NAME} (running as @${me}) has reviewed the new commits since ${short(since)} up to head ${short(review.head)}, and the review is still held for @${me} to read first: ${review.why}`,
  `Nothing is needed from you yet. If it is blocking you, ping @${me}.`,
])
const tellHeld = (pr: PullRequest, review: Review, io: Io) => {
  const earlier = pr.memory.draft
  const since = earlier === null || earlier.head === review.head ? null : earlier.head
  return commentBestEffort(pr, io, heldComment(review, io.settings.me, since))
}

export type ReviewLanding = { kind: "landed"; kept: Review | null } | { kind: "moved" }
export type ReviewRoute = {
  lane: "review" | "self-review"
  isPublic: boolean
  returnsToAuthor: boolean
  launch: (settings: Settings) => { model?: string; thinkingLevel?: string }
  brief: (pr: PullRequest, me: string, closer: boolean) => string
  landing: string
  preparation: string
  land: (pr: PullRequest, review: Review, io: Io) => Promise<ReviewLanding>
  hold: (pr: PullRequest, review: Review, io: Io) => Promise<void>
}
const onGitHub: ReviewRoute = {
  lane: "review",
  isPublic: true,
  returnsToAuthor: false,
  launch: () => ({}),
  brief: reviewBrief,
  landing: REVIEW_LANDING,
  preparation: "",
  land: async (pr, review, io) => { await postReview(pr, review, io); return { kind: "landed", kept: null } },
  hold: tellHeld,
}
const inTend: ReviewRoute = {
  lane: "self-review",
  isPublic: false,
  returnsToAuthor: true,
  launch: (settings) => ({ model: settings.selfReview?.model, thinkingLevel: settings.selfReview?.thinkingLevel }),
  brief: selfReviewBrief,
  landing: SELF_REVIEW_LANDING,
  preparation: SELF_REVIEW_PREPARATION,
  land: async (pr, review, io) => {
    const current = await io.github.head(pr.gh.number)
    if (isStacked(pr.gh) || current.baseRef !== "main" || (!pr.gh.isDraft && !current.isDraft)) return { kind: "landed", kept: review }
    if (io.github.setDraft === undefined) throw new Error("Changing draft status is unavailable. Refresh and try again.")
    if (current.head !== review.head) {
      if (!current.isDraft) await io.github.setDraft(pr.gh.number, true)
      return { kind: "moved" }
    }
    if (!current.isDraft) return { kind: "landed", kept: review }
    await io.github.setDraft(pr.gh.number, false)
    let after: { head: Head; isDraft: boolean; baseRef: string }
    try { after = await io.github.head(pr.gh.number) }
    catch (error) {
      try { await io.github.setDraft(pr.gh.number, true) }
      catch (restore) { throw new AggregateError([error, restore], "Could not verify or restore the draft after marking it ready.") }
      throw error
    }
    if (after.head !== review.head) {
      if (!after.isDraft) await io.github.setDraft(pr.gh.number, true)
      return { kind: "moved" }
    }
    if (after.isDraft) throw new Error("GitHub has not confirmed the pull request is ready. Retry this self-review settlement.")
    return { kind: "landed", kept: review }
  },
  hold: async () => {},
}
export const routeOfLane = (lane: LaneName): ReviewRoute => (lane === inTend.lane ? inTend : onGitHub)
export const routeOf = (pr: PullRequest, me: string): ReviewRoute => (isMine.holds(pr, me) ? inTend : onGitHub)

const isHeldAuthor = (pr: PullRequest, settings: Settings) => (settings.holdApprovalsFrom ?? []).includes(pr.gh.author)

export const briefOf = (route: ReviewRoute, pr: PullRequest, settings: Settings) => {
  const earlier = pr.memory.draft ?? (route.returnsToAuthor ? pr.memory.kept : null)
  const closer = isHeldAuthor(pr, settings)
  return earlier === null || (pr.memory.draft === null && earlier.head === pr.gh.head) ? route.brief(pr, settings.me, closer) : rereviewBrief(pr, earlier, route.landing, route.preparation, closer, route.isPublic)
}

export const startReviewer = (route: ReviewRoute, pr: PullRequest, io: Io, brief: string, handoff: Handoff<PullRequest, LaneName> = fresh()): Promise<Outcome> => {
  const start = () => startWorker(pr, route.lane, io, brief, handoff, route.launch(io.settings))
  return route.isPublic ? underClaim(pr, io, start) : start()
}

export const giveUpComment = (pr: PullRequest, outcome: Outcome): string => {
  const why = failedWhyOf(pr.memory)
  const said = outcome.kind === "failed" && outcome.error?.retryable === false
    ? `failed: ${why} — retrying cannot fix that, so the claim is withdrawn`
    : `failed ${pr.memory.failedCount} times at this head — last: ${why}; the claim is withdrawn`
  return closeComment(pr.gh.head, said)
}

const mine = [isCaughtUp, isMine, isOpen]
const theirs = [isCaughtUp, isNotMine, isOpen]
const idle = [isNotMuted, isNotStopping, isNotBusy, hasNoOpenQuestion]
const unclaimed = [...idle, hasNoDraft]

export const fixLane: Lane = {
  name: "fix",
  switch: "fixing",
  needsWorker: true,
  rules: [isCaughtUp, isMine, isFixable, ...unclaimed, doesOweFix, isNotFixedAtHead, isParentNotOwingFix, isNotGivenUp, isAllowed],
  work: (pr, io, handoff) => startWorker(pr, "fix", io, fixBrief(pr, io.settings.me, io.settings.flakyTickets), handoff),
}

export const reviewLane: Lane = {
  name: "review",
  switch: "reviewing",
  needsWorker: true,
  rules: [...theirs, isProviderUp, ...idle, hasNoDraftAtHead, isNotAdr, isCiGreenToReview, isReviewWanted, isNotClaimedByAnother, isNotReviewedAtHead, isNotGivenUp, isAllowed],
  work: (pr, io, handoff) => startReviewer(onGitHub, pr, io, briefOf(onGitHub, pr, io.settings), handoff),
}

export const selfReviewLane: Lane = {
  name: "self-review",
  switch: null,
  needsWorker: true,
  rules: [isCaughtUp, isProviderUp, isMine, isNotMerged, hasNoFixPending, hasNoHeldFix, isNotPromoting, isHandedOverOrPressed, ...idle, hasNoDraftAtHead, isNotSelfReviewed, isNotGivenUp],
  work: (pr, io) => startReviewer(inTend, pr, io, briefOf(inTend, pr, io.settings), fresh()),
}

export const cleanupLane: Lane = {
  name: "cleanup",
  switch: null,
  needsWorker: false,
  rules: [isMerged, hasSession],
  work: async (pr, io) => {
    for (const session of Object.values(pr.memory.sessions).filter((session) => session.offBoard !== true)) await io.workers.retire(session)
    return { kind: "retired", session: null }
  },
}

export const nudgeLane: Lane = {
  name: "nudge",
  switch: null,
  needsWorker: false,
  rules: [...mine, isNotMuted, isOurHead, isReviewBotBehind, hasHeadSettled, isNotNudgedThisHead],
  work: async (pr, io) => {
    const ask = pr.gh.reviewBotReviewedAt === null ? "please review" : "I pushed, please rereview"
    await io.github.comment(pr.gh.number, `@${reviewBotLoginOf(io.settings.reviewBot)} ${ask}`)
    return { kind: "acted", stamp: pr.gh.head }
  },
}

const heldReplyComment = (head: Head, me: string) => lines([
  heldMarker(AGENT, head),
  `🤖 ${NAME} (running as @${me}) won't re-review yet: its review of head ${short(head)} is still waiting for @${me} to read it, and nothing more is posted until then.`,
])

export const heldReplyLane: Lane = {
  name: "held-reply",
  switch: null,
  needsWorker: false,
  rules: [...theirs, hasDraftAtHead, isRereviewAskedSinceHeld],
  work: async (pr, io) => {
    await io.github.comment(pr.gh.number, heldReplyComment(pr.gh.head, io.settings.me))
    return { kind: "acted" }
  },
}

export const rerequestLane: Lane = {
  name: "rerequest",
  switch: null,
  needsWorker: false,
  rules: [...mine, isNotMuted, isFixedAtHead, isRereviewOwed, isNotRerequestedThisHead],
  work: async (pr, io) => {
    await io.github.requestReview(pr.gh.number, pr.gh.rereviewOwedBy)
    return { kind: "acted", stamp: pr.gh.head }
  },
}

export const lanes: Lane[] = [fixLane, reviewLane, selfReviewLane, nudgeLane, rerequestLane, heldReplyLane, cleanupLane]

const NOT_REVIEWED_HEAD = ""
const landingOf = (report: Review) => ({ land: report.land, why: report.why, verdict: report.verdict, heldFor: report.heldFor })

const heldForAuthor = (pr: PullRequest, report: Review, io: Io): Review => {
  if (!report.land || report.verdict !== "APPROVE" || !isHeldAuthor(pr, io.settings)) return report
  return { ...report, land: false, heldFor: report.heldFor.includes("reaches-someone") ? report.heldFor : [...report.heldFor, "reaches-someone"] }
}

const settleReview = async (route: ReviewRoute, pr: PullRequest, judged: Review, session: Session, io: Io): Promise<Outcome> => {
  const report = heldForAuthor(pr, judged, io)
  if (!report.land && !route.isPublic) return { kind: "handled", session, stamp: report.head, by: route.lane, kept: report }
  if (!report.land) {
    await route.hold(pr, report, io)
    return { kind: "drafted", session, stamp: report.head, draft: report, landing: landingOf(report) }
  }
  const landed = await route.land(pr, report, io)
  if (landed.kind === "moved") return { kind: "handled", session, stamp: NOT_REVIEWED_HEAD, by: route.lane, acted: true, keepDraft: true }
  return { kind: "handled", session, stamp: report.head, by: route.lane, landing: landingOf(report), kept: landed.kept }
}

const preparedReviewOf = (prepared: Armed, question: string): Review | null =>
  prepared.kind === "review" ? { kind: "reviewed", head: prepared.head, summary: prepared.summary, verdict: prepared.verdict, findings: prepared.findings, land: false, heldFor: ["question-open"], why: question } : null

export const settle = async (pr: PullRequest, report: Report, filed: Filed<LaneName>, io: Io): Promise<Outcome> => {
  const session = { ...filed.session, running: false }
  const keepDraft = pr.memory.draft !== null
  switch (report.kind) {
    case "pushed":   return { kind: "handled", session, stamp: report.head, by: "fix", sourceVersion: fixSourceOf(pr.gh), acted: true, landing: { land: true, why: report.why, heldFor: [] }, keepDraft }
    case "ready":    return { kind: "handled", session, stamp: pr.gh.head, by: "fix", sourceVersion: fixSourceOf(pr.gh), landing: { land: false, why: report.why, heldFor: report.heldFor }, keepDraft }
    case "question": return { kind: "question", session, question: { text: report.question, options: report.options }, draft: preparedReviewOf(report.prepared, report.question) }
    case "nothing":  return { kind: "handled", session, stamp: pr.gh.head, by: filed.lane, ...(filed.lane === "fix" ? { sourceVersion: fixSourceOf(pr.gh) } : {}), keepDraft: filed.lane === "fix" && keepDraft }
    case "failed":   return { kind: "failed", session, stamp: pr.gh.head, why: report.reason }
    case "reviewed": return settleReview(routeOfLane(filed.lane), pr, report, session, io)
  }
}

const depthOf = (pr: PullRequest): number => (pr.parent === null ? 0 : 1 + depthOf(pr.parent))
export const stackOrder = (prs: PullRequest[]) => [...prs].sort((a, b) => depthOf(a) - depthOf(b) || a.gh.number - b.gh.number)
