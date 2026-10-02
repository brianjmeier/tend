// lanes.ts — a lane is a name, a switch, a list of rules and one way to start a worker; a worker's report settles as its own word on landing. Imports facts, memory, rules, briefs, lib/lanes.

import { lines, fixBrief, REVIEW_LANDING, rereviewBrief, reviewBrief, SELF_REVIEW_LANDING, SELF_REVIEW_PREPARATION, selfReviewBrief } from "./briefs"
import { claimMarker, closeMarker, heldMarker, short } from "./facts"
import type { Head } from "./facts"
import type { Settings } from "./lib/prs-settings"
import { fresh, startWorker as startLaneWorker, type Handoff, type Lane as LaneOf, type LaneIo } from "./lib/lanes/lane"
import { failedWhyOf } from "./lib/lanes/memory"
import type { Filed } from "./lib/lanes/store"
import type { HeldFor, LaneName, Outcome, PullRequest, Report, Review, Session, SwitchName, Verdict } from "./memory"
import { doesOweFix, hasDraftAtHead, hasHeadSettled, hasNoDraft, hasNoDraftAtHead, hasNoOpenQuestion, hasSession, isAllowed, isCaughtUp, isCiGreenToReview, isClaimedByUs, isDraft, isFixable, isHandedOverOrPressed, isMerged, isMine, isNotAdr, isNotBusy, isNotClaimedByAnother, isNotStopping, isNotFixedAtHead, isNotGivenUp, isNotMine, isNotMuted, isNotNudgedThisHead, isNotPromoting, isNotReviewedAtHead, isNotSelfReviewedAtHead, isOpen, isOurHead, isParentNotOwingFix, isProviderUp, isReviewBotBehind, isRereviewAskedSinceHeld, isReviewWanted } from "./rules"

export type { Settings }

export type Io = LaneIo<Report> & {
  settings: Settings
  github: {
    graphql: (query: string, variables: Record<string, unknown>) => Promise<unknown>
    head: (number: number) => Promise<{ head: Head; isDraft: boolean; baseRef: string }>
    post: (number: number, review: Review, at: Head, verdict: Verdict) => Promise<unknown>
    autoMerge: (number: number, on: boolean) => Promise<void>
    setDraft?: (number: number, draft: boolean) => Promise<void>
    /** Closes the pull request without merging it. */
    close?: (number: number) => Promise<void>
    comment: (number: number, body: string) => Promise<void>
  }
}

export type Lane = LaneOf<PullRequest, Review, Io, SwitchName, LaneName, HeldFor>

/** The ref a worker wears from spawn: the PR it is on, so its report can find the PR even when no memory holds the session. */
const refOf = (pr: PullRequest) => ({ kind: "pr", id: `#${pr.gh.number}`, url: pr.gh.url })

/** How long a model provider keeps a conversation's prompt cache: Anthropic's is five minutes. A PR's conversation woken later than this — no one is at the keyboard — is compacted first, when it is big enough to (`lib/cold-compaction.ts`, by tend's `isWorthCompacting`). */
export const PROMPT_CACHE_LIFE_MS = 5 * 60_000

export const startWorker = (pr: PullRequest, lane: LaneName, io: Io, brief: string, handoff: Handoff<PullRequest, LaneName> = fresh(), launch: { model?: string; thinkingLevel?: string } = {}): Promise<Outcome> => startLaneWorker(pr, lane, io, { brief, stamp: pr.gh.head, branch: pr.gh.headRef, handoff, refs: [refOf(pr)], launch, compactAfterIdleMs: PROMPT_CACHE_LIFE_MS })

// A review of someone else's PR is announced before it starts — the claim other agents read — unless our own claim already stands at this head. The posted review closes it with the marker in its own body, never a second comment; a start that fails withdraws it by comment, best-effort, since a claim decays in a day by protocol.
export const AGENT = "tend"
const NAME = "Tend"
const claimComment = (pr: PullRequest, me: string) => lines([
  claimMarker(AGENT, pr.gh.head),
  `🤖 Automated review by ${NAME} (running as @${me}) started at head ${short(pr.gh.head)} — the verdict lands as a review; this claim expires after 24h.`,
])
const closeComment = (head: Head, why: string) => lines([closeMarker(AGENT, head), `🤖 ${NAME}'s review of head ${short(head)} ${why}.`])
/** A comment whose loss costs nothing lasting: a claim decays, a held draft stands on the desk either way. */
const commentBestEffort = async (pr: PullRequest, io: Io, body: string) => {
  try { await io.github.comment(pr.gh.number, body) } catch { /* nothing waits on it */ }
}
const withdrawClaim = (pr: PullRequest, io: Io, head: Head, why: string) => commentBestEffort(pr, io, closeComment(head, why))
/** A review of ours under its claim: announced before the start unless our claim already stands, withdrawn if the start fails. */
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
// A held review tells the author by a plain comment, never a review: the ball stays with us, the claim stands, the verdict stays unsaid. A hold again after new commits says so, so we never repeat ourselves verbatim.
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

/** Where a review of ours is heard. Someone else's PR hears it on GitHub: a claim announces it, a land posts it, a hold tells the author by plain comment and waits for Post, a give-up closes the claim. A draft of mine hears the review inside Tend alone: a land marks the draft ready and stays on the desk, and every word — held or landed — goes back to its author on its own (`returnsToAuthor`, the store's afterSettle). The reviewer may push its simplifications, but no review or claim is posted. */
export type ReviewLanding = { kind: "landed"; kept: Review | null } | { kind: "moved" }
export type ReviewRoute = {
  lane: "review" | "self-review"
  isPublic: boolean
  returnsToAuthor: boolean
  launch: (settings: Settings) => { model?: string; thinkingLevel?: string }
  /** The brief of a fresh review; a draft of an older head rides back in as `rereviewBrief` with `landing`. */
  brief: (pr: PullRequest, me: string) => string
  landing: string
  preparation: string
  /** Lands the review and answers what the desk keeps of it. */
  land: (pr: PullRequest, review: Review, io: Io) => Promise<ReviewLanding>
  /** Tells whoever hears this route that the review is held for a person. */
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
// Only a land at the current head undrafts: a moved head is reviewed again there.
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
    if (current.head !== review.head) {
      if (!current.isDraft) {
        if (io.github.setDraft === undefined) throw new Error("Changing draft status is unavailable. Refresh and try again.")
        await io.github.setDraft(pr.gh.number, true)
      }
      return { kind: "moved" }
    }
    if (current.isDraft) {
      if (io.github.setDraft === undefined) throw new Error("Changing draft status is unavailable. Refresh and try again.")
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
    }
    return { kind: "landed", kept: review }
  },
  hold: async () => {},
}
export const routeOfLane = (lane: LaneName): ReviewRoute => (lane === inTend.lane ? inTend : onGitHub)
export const routeOf = (pr: PullRequest, me: string): ReviewRoute => (isMine.holds(pr, me) ? inTend : onGitHub)

/** One review brief for both routes and the Post press: a draft of an older head is re-reviewed on the diff since, else the review starts afresh. */
export const briefOf = (route: ReviewRoute, pr: PullRequest, me: string) => (pr.memory.draft === null ? route.brief(pr, me) : rereviewBrief(pr, pr.memory.draft, route.landing, route.preparation))

export const startReviewer = (route: ReviewRoute, pr: PullRequest, io: Io, brief: string, handoff: Handoff<PullRequest, LaneName> = fresh()): Promise<Outcome> => {
  const start = () => startWorker(pr, route.lane, io, brief, handoff, route.launch(io.settings))
  return route.isPublic ? underClaim(pr, io, start) : start()
}

/** The close a review that gives up leaves on the PR: the claim is withdrawn with the count and the last reason — the lock a bricked review would otherwise hold for a day. An error retrying cannot fix says so instead of a count. */
export const giveUpComment = (pr: PullRequest, outcome: Outcome): string => {
  const why = failedWhyOf(pr.memory)
  const said = outcome.kind === "failed" && outcome.error?.retryable === false
    ? `failed: ${why} — retrying cannot fix that, so the claim is withdrawn`
    : `failed ${pr.memory.failedCount} times at this head — last: ${why}; the claim is withdrawn`
  return closeComment(pr.gh.head, said)
}

// GitHub's reasons come first in every lane, the switch last: the row's headline is the leading refusal. A snapshot older than Tend's last act on the PR answers nothing yet.
const mine = [isCaughtUp, isMine, isOpen]
const theirs = [isCaughtUp, isNotMine, isOpen]
const idle = [isNotMuted, isNotStopping, isNotBusy, hasNoOpenQuestion]
const unclaimed = [...idle, hasNoDraft]

export const fixLane: Lane = {
  name: "fix",
  switch: "fixing",
  needsWorker: true,
  rules: [isCaughtUp, isMine, isFixable, ...unclaimed, doesOweFix, isNotFixedAtHead, isParentNotOwingFix, isNotGivenUp, isAllowed],
  work: (pr, io, handoff) => startWorker(pr, "fix", io, fixBrief(pr, io.settings.me), handoff),
}

export const reviewLane: Lane = {
  name: "review",
  switch: "reviewing",
  needsWorker: true,
  rules: [...theirs, isProviderUp, ...idle, hasNoDraftAtHead, isNotAdr, isCiGreenToReview, isReviewWanted, isNotClaimedByAnother, isNotReviewedAtHead, isNotGivenUp, isAllowed],
  work: (pr, io, handoff) => startReviewer(onGitHub, pr, io, briefOf(onGitHub, pr, io.settings.me), handoff),
}

// Armed by the handoff (a session stands on it) or his Review press: a draft Brian writes by hand has no worker and stands on Your drafts for that press. The self-reviewer's session is always its own — never the author's handed over (`fresh`).
export const selfReviewLane: Lane = {
  name: "self-review",
  switch: null,
  needsWorker: true,
  rules: [isCaughtUp, isProviderUp, isMine, isDraft, isNotPromoting, isHandedOverOrPressed, ...idle, hasNoDraftAtHead, isNotSelfReviewedAtHead, isNotGivenUp],
  work: (pr, io) => startReviewer(inTend, pr, io, briefOf(inTend, pr, io.settings.me), fresh()),
}

// A conversation already in the archive stays there, where a finished session lives: only the memory lets it go.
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
    await io.github.comment(pr.gh.number, `@${io.settings.reviewBot} ${ask}`)
    return { kind: "acted", stamp: pr.gh.head }
  },
}

const heldReplyComment = (head: Head, me: string) => lines([
  heldMarker(AGENT, head),
  `🤖 ${NAME} (running as @${me}) won't re-review yet: its review of head ${short(head)} is still waiting for @${me} to read it, and nothing more is posted until then.`,
])

// An ask to look again while a held review waits at this head is answered at once and starts no worker: the review already written is the one Brian reads. New commits start the review lane's re-review instead.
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

export const lanes: Lane[] = [fixLane, reviewLane, selfReviewLane, nudgeLane, heldReplyLane, cleanupLane]

const NOT_REVIEWED_HEAD = ""
const landingOf = (report: Review) => ({ land: report.land, why: report.why, verdict: report.verdict, heldFor: report.heldFor })

// The review's own landing judgment decides, on either route: a hold stands as a draft, a land goes where its route hears it.
const settleReview = async (route: ReviewRoute, pr: PullRequest, report: Review, session: Session, io: Io): Promise<Outcome> => {
  if (!report.land) {
    await route.hold(pr, report, io)
    return { kind: "drafted", session, stamp: report.head, draft: report, landing: landingOf(report) }
  }
  const landed = await route.land(pr, report, io)
  if (landed.kind === "moved") return { kind: "handled", session, stamp: NOT_REVIEWED_HEAD, by: route.lane, acted: true, keepDraft: true }
  return { kind: "handled", session, stamp: report.head, by: route.lane, landing: landingOf(report), kept: landed.kept }
}

// The worker's report is its word on landing. A push is its act on GitHub, told to us by the report, and landed; a fix it held is committed and not pushed — handled at this head, so nothing restarts, until Push. No switch is read: the rail says whether a lane starts, never what its worker may finish.
export const settle = async (pr: PullRequest, report: Report, filed: Filed<LaneName>, io: Io): Promise<Outcome> => {
  const session = { ...filed.session, running: false }
  const keepDraft = pr.memory.draft !== null
  switch (report.kind) {
    case "pushed":   return { kind: "handled", session, stamp: report.head, by: "fix", sourceVersion: pr.gh.baseHead, acted: true, landing: { land: true, why: report.why, heldFor: [] }, keepDraft }
    case "ready":    return { kind: "handled", session, stamp: pr.gh.head, by: "fix", sourceVersion: pr.gh.baseHead, landing: { land: false, why: report.why, heldFor: report.heldFor }, keepDraft }
    case "question": return { kind: "question", session, question: { text: report.question, options: report.options } }
    case "nothing":  return { kind: "handled", session, stamp: pr.gh.head, by: filed.lane, ...(filed.lane === "fix" ? { sourceVersion: pr.gh.baseHead } : {}), keepDraft: filed.lane === "fix" && keepDraft }
    case "failed":   return { kind: "failed", session, stamp: pr.gh.head, why: report.reason }
    case "reviewed": return settleReview(routeOfLane(filed.lane), pr, report, session, io)
  }
}

const depthOf = (pr: PullRequest): number => (pr.parent === null ? 0 : 1 + depthOf(pr.parent))
export const stackOrder = (prs: PullRequest[]) => [...prs].sort((a, b) => depthOf(a) - depthOf(b) || a.gh.number - b.gh.number)
