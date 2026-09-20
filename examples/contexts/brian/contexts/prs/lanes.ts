// lanes.ts — a lane is a name, a switch, a list of rules and one way to start a worker; a worker's report settles as its own word on landing. Imports facts, memory, rules, lib/lanes, lib/landing-judgment.

import { claimMarker, closeMarker, short, threadsAwaitingAuthor } from "./facts"
import type { Settings } from "./lib/prs-settings"
import type { Head } from "./facts"
import { quietly } from "./lib/errors"
import { LANDING_JUDGMENT } from "./lib/landing-judgment"
import { fresh, startWorker as startLaneWorker, type Handoff, type Lane as LaneOf, type LaneIo } from "./lib/lanes/lane"
import type { Filed } from "./lib/lanes/store"
import type { LaneName, Outcome, PullRequest, Report, Review, SwitchName, Verdict } from "./memory"
import { doesOweFix, hasHeadSettled, hasNoDraft, hasNoDraftAtHead, hasNoOpenQuestion, hasSession, isAllowed, isCaughtUp, isCiGreenToReview, isClaimedByUs, isDraft, isMerged, isMine, isNotAdr, isNotBusy, isNotClaimedByAnother, isNotFixedAtHead, isNotGivenUp, isNotMine, isNotMuted, isNotNudgedThisHead, isNotReviewedAtHead, isNotSelfReviewedAtHead, isOpen, isOurHead, isParentNotOwingFix, isProviderUp, isReviewBotBehind, isReviewWanted } from "./rules"

export type { Settings }

export type Io = LaneIo<Report> & {
  settings: Settings
  github: {
    graphql: (query: string, variables: Record<string, unknown>) => Promise<unknown>
    post: (number: number, review: Review, at: Head, verdict: Verdict) => Promise<unknown>
    autoMerge: (number: number, on: boolean) => Promise<void>
    setDraft?: (number: number, draft: boolean) => Promise<void>
    comment: (number: number, body: string) => Promise<void>
  }
}

export type Lane = LaneOf<PullRequest, Review, Io, SwitchName, LaneName>
export { activeWorkers, candidates, withinCapacity } from "./lib/lanes/lane"

const lines = (parts: Array<string | false | null>) => parts.filter((part): part is string => typeof part === "string").join("\n")

// What landing and holding is for each lane, said right after the judgment. A fix lands by pushing and holds as a commit that is not pushed; a review lands by being posted and holds as a draft. The person is `settings.me` wherever a sentence needs one; no brief carries a name.
const FIX_LANDING = "Landing here is pushing: push the branch and file `pushed`. Holding is committing without pushing: leave the commits on the branch, do not push, and file `ready` — a person reads the branch and tells you `Push it.`, and you then push and file `pushed`."
const REVIEW_LANDING = "Landing here is the review being posted on GitHub as you filed it: file `reviewed` with `land: true`. Holding is filing `reviewed` with `land: false`: the review waits as a draft for a person to read and post."
const SELF_REVIEW_LANDING = "Landing here is the review being posted on GitHub as you filed it and the pull request marked ready for review: file `reviewed` with `land: true`. Holding is filing `reviewed` with `land: false`: your findings go back to the author, the pull request stays a draft, and the review waits as a draft for a person to read."

const saidBy = (me: string, instruction: string | null) => instruction !== null && `\n@${me} says: ${instruction}`

const FILE_THE_REPORT = "Finish by filing `actions.prs.report` — the report is the completion boundary, never prose alone. Its fields are exactly these, whatever an older skill example shows: a report missing one is refused, the row tells the person so, and your word stays unread until you file it again in this shape:"

const FIX_REPORT = [
  FILE_THE_REPORT,
  "- kind `pushed` with `head` (the full 40-hex SHA you pushed), `summary` and `why`;",
  "- kind `ready` with `summary` and `why` when you held the fix — committed, not pushed;",
  "- kind `question` with `question` when only a person can decide — one concrete question;",
  "- kind `nothing` with `reason` when there was nothing to do at this head;",
  "- kind `failed` with `reason` when you could not finish.",
]

const REVIEW_REPORT = [
  FILE_THE_REPORT,
  "- kind `reviewed` with `head` (the full 40-hex SHA you reviewed), `verdict` (APPROVE | REQUEST_CHANGES), `summary` (the review body), `findings` (one line each), `land` and `why`;",
  "- kind `question` with `question` when a material clarification prevents a verdict;",
  "- kind `failed` with `reason` when you could not finish.",
]

// The managed clone is `--single-branch`: `origin/<base>` is no ref there, and a hand-made one goes stale. The rebase is told the base's real tip and the one fetch that reaches it.
const rebaseOnto = (pr: PullRequest) => `\`git fetch origin ${pr.gh.baseRef}\` and rebase onto FETCH_HEAD — this clone is --single-branch, so \`origin/${pr.gh.baseRef}\` is not a real ref here`

export const fixBrief = (pr: PullRequest, me: string) => lines([
  `Fix PR #${pr.gh.number} (${pr.gh.headRef} → ${pr.gh.baseRef}) at head ${short(pr.gh.head)}.`,
  "Use the `pr-fix-agent` skill. Start with `git status`; treat every finding as a hypothesis; test and typecheck the touched scope; commit only this PR's branch.",
  pr.gh.hasConflicts && `- GitHub reports CONFLICTING against ${pr.gh.baseRef} @ ${short(pr.gh.baseHead)}: ${rebaseOnto(pr)}; resolve conflicts.`,
  pr.gh.dequeuedReason !== null && `- The merge queue dropped this PR (${pr.gh.dequeuedReason}): ${rebaseOnto(pr)}, make the queue's CI pass, then re-enable auto merge.`,
  pr.gh.isCiFailing && `- CI is failing; make it green.`,
  pr.gh.hasChangesRequested && `- A reviewer requested changes; address them.`,
  threadsAwaitingAuthor(pr.gh, me).length > 0 && `- ${threadsAwaitingAuthor(pr.gh, me).length} review threads await your reply.`,
  `- Reply in every review thread you address; do not resolve human threads (resolve bot threads you fully addressed).`,
  LANDING_JUDGMENT,
  FIX_LANDING,
  ...FIX_REPORT,
  saidBy(me, pr.memory.instruction),
])

export const reviewBrief = (pr: PullRequest, me: string) => lines([
  `Review PR #${pr.gh.number} (${pr.gh.headRef} → ${pr.gh.baseRef}) at head ${short(pr.gh.head)}.`,
  "Use the `review-pr` skill in Tend PR-context mode. Do not post to GitHub yourself; the PRs context posts.",
  pr.gh.myLastReviewAt !== null && `You reviewed ${short(pr.gh.myLastReviewAt)} before; review the diff since then.`,
  LANDING_JUDGMENT,
  REVIEW_LANDING,
  ...REVIEW_REPORT,
  saidBy(me, pr.memory.instruction),
])

export const rereviewBrief = (pr: PullRequest, draft: Review, landing: string = REVIEW_LANDING) => lines([
  `Your draft review of PR #${pr.gh.number} covers head ${short(draft.head)}. The head moved from ${short(draft.head)} to ${short(pr.gh.head)}.`,
  `Refetch, review the diff since ${short(draft.head)}, and file \`reviewed\` again at ${short(pr.gh.head)} with the findings that still hold, deciding afresh whether it lands or holds. Do not post to GitHub yourself.`,
  LANDING_JUDGMENT,
  landing,
])

/** The self-review of a draft handed over for babysitting: a reviewer that never saw the author's reasoning reads the PR before the world does; the PR is marked ready only when the review lands, and a held review's findings go back to the author. */
export const selfReviewBrief = (pr: PullRequest, me: string) => lines([
  `Review PR #${pr.gh.number} (${pr.gh.headRef} → ${pr.gh.baseRef}) at head ${short(pr.gh.head)} — a draft of @${me}'s, shown to the world only when your review lands it.`,
  "Use the `review-pr` skill in Tend PR-context mode. Do not post to GitHub yourself; the PRs context posts.",
  LANDING_JUDGMENT,
  SELF_REVIEW_LANDING,
  ...REVIEW_REPORT,
  saidBy(me, pr.memory.instruction),
])

/** The findings a held self-review sends back to the authoring worker: the PR and the head reviewed, what the review said, and that a pushed head is reviewed again. */
const findingsForAuthor = (pr: PullRequest, report: Review): string => lines([
  `Self-review of PR #${pr.gh.number} at head ${short(report.head)} held the draft back:`,
  report.summary === "" ? false : report.summary,
  ...report.findings.map((finding) => `- ${finding}`),
  "Fix what holds and push a new head; the self-review runs again at it. The review stands on the PR's desk for a person meanwhile.",
])

/** The ref a worker wears from spawn: the PR it is on, so its report can find the PR even when no memory holds the session. */
export const refOf = (pr: PullRequest) => ({ kind: "pr", id: `#${pr.gh.number}`, url: pr.gh.url })

export const startWorker = (pr: PullRequest, lane: LaneName, io: Io, brief: string, handoff: Handoff<PullRequest, LaneName> = fresh(), launch: { model?: string; thinkingLevel?: string } = {}): Promise<Outcome> => startLaneWorker(pr, lane, io, brief, pr.gh.head, pr.gh.headRef, handoff, [refOf(pr)], launch)

// A review of ours is announced before it starts — the claim other agents read — unless our own claim already stands at this head. The posted review closes it with the marker in its own body, never a second comment; a start that fails withdraws it by comment, best-effort, since a claim decays in a day by protocol.
export const AGENT = "tend"
const claimComment = (pr: PullRequest, me: string) => lines([
  claimMarker(AGENT, pr.gh.head),
  `🤖 Automated review by ${AGENT} (running as @${me}) started at head ${short(pr.gh.head)} — the verdict lands as a review; this claim expires after 24h.`,
])
const closeComment = (head: Head, why: string) => lines([closeMarker(AGENT, head), `🤖 ${AGENT}'s review of head ${short(head)} ${why}.`])
const withdrawClaim = async (pr: PullRequest, io: Io, head: Head, why: string) => {
  try { await io.github.comment(pr.gh.number, closeComment(head, why)) } catch { /* the claim decays */ }
}
export const startReviewer = async (pr: PullRequest, io: Io, brief: string, handoff: Handoff<PullRequest, LaneName> = fresh()): Promise<Outcome> => {
  const isClaimedNow = !isClaimedByUs(pr, io.settings.me)
  if (isClaimedNow) await io.github.comment(pr.gh.number, claimComment(pr, io.settings.me))
  try { return await startWorker(pr, "review", io, brief, handoff) }
  catch (error) {
    if (isClaimedNow) await withdrawClaim(pr, io, pr.gh.head, "did not start")
    throw error
  }
}

// A self-reviewer's session is always its own — never the author's handed over (`fresh`, so no lane hands its session in) — and its route is the selfReview setting's; the claim is the same one every review of ours announces.
export const startSelfReviewer = async (pr: PullRequest, io: Io, brief: string): Promise<Outcome> => {
  const isClaimedNow = !isClaimedByUs(pr, io.settings.me)
  if (isClaimedNow) await io.github.comment(pr.gh.number, claimComment(pr, io.settings.me))
  try {
    return await startWorker(pr, "self-review", io, brief, fresh(), { model: io.settings.selfReview?.model, thinkingLevel: io.settings.selfReview?.thinkingLevel })
  } catch (error) {
    if (isClaimedNow) await withdrawClaim(pr, io, pr.gh.head, "did not start")
    throw error
  }
}

const closing = (review: Review): Review => ({ ...review, summary: lines([closeMarker(AGENT, review.head), review.summary]) })
export const postReview = async (pr: PullRequest, review: Review, io: Io): Promise<void> => {
  await io.github.post(pr.gh.number, closing(review), review.head, review.verdict)
}

/** The close a review that gives up leaves on the PR: the claim is withdrawn with the count and the last reason — the lock a bricked review would otherwise hold for a day. An error retrying cannot fix says so instead of a count. */
export const giveUpComment = (pr: PullRequest, outcome: Outcome): string => {
  const why = pr.memory.failedWhy ?? "quit without reporting"
  const said = outcome.kind === "failed" && outcome.error?.retryable === false
    ? `failed: ${why} — retrying cannot fix that, so the claim is withdrawn`
    : `failed ${pr.memory.failedCount} times at this head — last: ${why}; the claim is withdrawn`
  return closeComment(pr.gh.head, said)
}

// GitHub's reasons come first in every lane, the switch last: the row's headline is the leading refusal. A snapshot older than Tend's last act on the PR answers nothing yet.
const mine = [isCaughtUp, isMine, isOpen]
const theirs = [isCaughtUp, isNotMine, isOpen]
const unclaimed = [isNotMuted, isNotBusy, hasNoOpenQuestion, hasNoDraft]

export const fixLane: Lane = {
  name: "fix",
  switch: "fixing",
  needsWorker: true,
  rules: [...mine, ...unclaimed, doesOweFix, isNotFixedAtHead, isParentNotOwingFix, isNotGivenUp, isAllowed],
  work: (pr, io, handoff) => startWorker(pr, "fix", io, fixBrief(pr, io.settings.me), handoff),
}

export const reviewLane: Lane = {
  name: "review",
  switch: "reviewing",
  needsWorker: true,
  rules: [...theirs, isProviderUp, ...unclaimed, isNotAdr, isCiGreenToReview, isReviewWanted, isNotClaimedByAnother, isNotReviewedAtHead, isNotGivenUp, isAllowed],
  work: (pr, io, handoff) => startReviewer(pr, io, reviewBrief(pr, io.settings.me), handoff),
}

// Armed by the handoff alone (hasSession): a draft Brian writes by hand has no worker and stands on Your drafts for his press.
export const selfReviewLane: Lane = {
  name: "self-review",
  switch: null,
  needsWorker: true,
  rules: [isCaughtUp, isProviderUp, isMine, isDraft, hasSession, isNotMuted, isNotBusy, hasNoOpenQuestion, hasNoDraftAtHead, isNotSelfReviewedAtHead, isNotGivenUp],
  work: (pr, io) => startSelfReviewer(pr, io, pr.memory.draft !== null && pr.memory.draft.head !== pr.gh.head ? rereviewBrief(pr, pr.memory.draft, SELF_REVIEW_LANDING) : selfReviewBrief(pr, io.settings.me)),
}

export const cleanupLane: Lane = {
  name: "cleanup",
  switch: null,
  needsWorker: false,
  rules: [isMerged, hasSession],
  work: async (pr, io) => {
    for (const session of Object.values(pr.memory.sessions)) await io.workers.retire(session)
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

export const lanes: Lane[] = [fixLane, reviewLane, selfReviewLane, nudgeLane, cleanupLane]

// The worker's report is its word on landing. A push is its act on GitHub, told to us by the report, and landed; a fix it held is committed and not pushed — handled at this head, so nothing restarts, until Push. A review it lands is posted as filed; one it holds waits as a draft for Post. No switch is read: the rail says whether a lane starts, never what its worker may finish.
export const settle = async (pr: PullRequest, report: Report, filed: Filed<LaneName>, io: Io): Promise<Outcome> => {
  const session = { ...filed.session, running: false }
  switch (report.kind) {
    case "pushed":   return { kind: "handled", session, stamp: report.head, by: "fix", acted: true, landing: { land: true, why: report.why }, keepDraft: pr.memory.draft !== null }
    case "ready":    return { kind: "handled", session, stamp: pr.gh.head, by: "fix", landing: { land: false, why: report.why }, keepDraft: pr.memory.draft !== null }
    case "question": return { kind: "question", session, question: report.question }
    case "nothing":  return { kind: "handled", session, stamp: pr.gh.head, by: filed.lane, keepDraft: filed.lane === "fix" && pr.memory.draft !== null }
    case "failed":   return { kind: "failed", session, stamp: pr.gh.head, why: report.reason }
    case "reviewed": {
      const landing = { land: report.land, why: report.why, verdict: report.verdict }
      // A draft under self-review: the review's own landing judgment is the undraft gate, never the author's word. Land posts the review and — at the current head — marks the PR ready; hold sends the findings back to the author and keeps the review on the desk as a draft.
      if (filed.lane === "self-review") {
        if (!report.land) {
          const author = pr.memory.sessions.fix
          // The author is gone: the draft on the desk carries the findings to a person instead.
          if (author !== undefined) await quietly(io.workers.send(author, findingsForAuthor(pr, report)))
          return { kind: "drafted", session, stamp: report.head, draft: report, landing }
        }
        await postReview(pr, report, io)
        if (pr.gh.isDraft && report.head === pr.gh.head && io.github.setDraft !== undefined) await io.github.setDraft(pr.gh.number, false)
        return { kind: "handled", session, stamp: report.head, by: "self-review", landing }
      }
      if (!report.land) return { kind: "drafted", session, stamp: report.head, draft: report, landing }
      await postReview(pr, report, io)
      return { kind: "handled", session, stamp: report.head, by: "review", landing }
    }
  }
}

const depthOf = (pr: PullRequest): number => (pr.parent === null ? 0 : 1 + depthOf(pr.parent))
export const stackOrder = (prs: PullRequest[]) => [...prs].sort((a, b) => depthOf(a) - depthOf(b) || a.gh.number - b.gh.number)
