// lanes.ts — a lane is a name, a switch, a list of rules and one way to start a worker. Imports facts, memory, rules, lib/lanes.

import { short, threadsAwaitingAuthor } from "./facts"
import type { Head, GitHubFacts } from "./facts"
import { fresh, startWorker as startLaneWorker, type Handoff, type Lane as LaneOf, type LaneIo } from "./lib/lanes/lane"
import type { Filed } from "./lib/lanes/store"
import type { LaneName, Mode, Outcome, PullRequest, Report, Review, Switches, SwitchName, Verdict } from "./memory"
import { doesOweFix, hasHeadSettled, hasNoDraft, hasNoOpenQuestion, hasSession, isAllowed, isCiGreenToReview, isMerged, isMine, isNotBusy, isNotFixedAtHead, isNotGivenUp, isNotMine, isNotMuted, isNotNudgedThisHead, isNotReviewedAtHead, isOpen, isOurHead, isParentNotOwingFix, isReviewBotBehind, isReviewWanted } from "./rules"

export type Settings = { me: string; reviewBot: string; owner: string; repo: string; workspaceRepo: string; capacity: number; statePath: string }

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

const REPORT_CONTRACT = [
  "Finish by filing `actions.prs.report` — the report is the completion boundary, never prose alone:",
  "- kind `pushed` with `head` (the full 40-hex SHA you pushed) and `summary`;",
  "- kind `question` with `question` when only Brian can decide — one concrete question;",
  "- kind `nothing` with `reason` when there was nothing to do at this head;",
  "- kind `failed` with `reason` when you could not finish.",
]

const FIX_LEASH: Record<Mode, string> = {
  auto: "Push when done.",
  ask: "Commit without pushing and file `question` saying what you changed and asking whether to push; push after Brian says go.",
  off: "Commit without pushing and file `question` saying what you changed and asking whether to push; push after Brian says go.",
}
const REVIEW_LEASH: Record<Mode, string> = {
  auto: "Your review is posted as filed.",
  ask: "Every review waits for Brian as a draft. Set `needsBrian: true` when it especially needs his attention; never post it yourself.",
  off: "Every review waits for Brian as a draft. Set `needsBrian: true` when it especially needs his attention; never post it yourself.",
}

export const fixBrief = (pr: PullRequest, me: string) => lines([
  `Fix PR #${pr.gh.number} (${pr.gh.headRef} → ${pr.gh.baseRef}) at head ${short(pr.gh.head)}.`,
  "Use the `pr-fix-agent` skill. Start with `git status`; treat every finding as a hypothesis; test and typecheck the touched scope; commit only this PR's branch.",
  FIX_LEASH[pr.memory.mode],
  pr.gh.hasConflicts && `- Rebase onto ${pr.gh.baseRef}; resolve conflicts.`,
  pr.gh.dequeuedReason !== null && `- The merge queue dropped this PR (${pr.gh.dequeuedReason}): rebase onto ${pr.gh.baseRef}, make the queue's CI pass, then re-enable auto merge.`,
  pr.gh.isCiFailing && `- CI is failing; make it green.`,
  pr.gh.hasChangesRequested && `- A reviewer requested changes; address them.`,
  threadsAwaitingAuthor(pr.gh, me).length > 0 && `- ${threadsAwaitingAuthor(pr.gh, me).length} review threads await your reply.`,
  `- Reply in every review thread you address; do not resolve human threads (resolve bot threads you fully addressed).`,
  ...REPORT_CONTRACT,
  pr.memory.instruction !== null && `\nBrian says: ${pr.memory.instruction}`,
])

export const reviewBrief = (pr: PullRequest) => lines([
  `Review PR #${pr.gh.number} (${pr.gh.headRef} → ${pr.gh.baseRef}) at head ${short(pr.gh.head)}.`,
  "Use the `review-pr` skill in Tend PR-context mode. Do not post to GitHub yourself; the PRs context posts.",
  pr.gh.myLastReviewAt !== null && `You reviewed ${short(pr.gh.myLastReviewAt)} before; review the diff since then.`,
  pr.gh.isAdr && `- This is an ADR: comment only, never approve — its owners sign it off.`,
  "Finish by filing `actions.prs.report` — the report is the completion boundary, never prose alone:",
  "- kind `reviewed` with `head` (the full 40-hex SHA you reviewed), `verdict` (APPROVE | REQUEST_CHANGES | COMMENT), `summary` (the review body), `findings` (one line each) and `needsBrian`;",
  "- kind `question` with `question` when a material clarification prevents a verdict;",
  "- kind `failed` with `reason` when you could not finish.",
  REVIEW_LEASH[pr.memory.mode],
  pr.memory.instruction !== null && `\nBrian says: ${pr.memory.instruction}`,
])

export const rereviewBrief = (pr: PullRequest, draft: Review) => lines([
  `Your draft review of PR #${pr.gh.number} covers head ${short(draft.head)}. The head moved from ${short(draft.head)} to ${short(pr.gh.head)}.`,
  `Refetch, review the diff since ${short(draft.head)}, and file \`reviewed\` again at ${short(pr.gh.head)} with the findings that still hold. Do not post to GitHub yourself.`,
  REVIEW_LEASH[pr.memory.mode],
])

export const startWorker = (pr: PullRequest, lane: LaneName, io: Io, brief: string, handoff: Handoff<PullRequest, LaneName> = fresh()): Promise<Outcome> => startLaneWorker(pr, lane, io, brief, pr.gh.head, pr.gh.headRef, handoff)

// GitHub's reasons come first in every lane, the switch last: the row's headline is the leading refusal.
const mine = [isMine, isOpen]
const theirs = [isNotMine, isOpen]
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
  rules: [...theirs, ...unclaimed, isCiGreenToReview, isReviewWanted, isNotReviewedAtHead, isNotGivenUp, isAllowed],
  work: (pr, io, handoff) => startWorker(pr, "review", io, reviewBrief(pr), handoff),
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
    return { kind: "acted" }
  },
}

export const lanes: Lane[] = [fixLane, reviewLane, nudgeLane, cleanupLane]

export const verdictFor = (gh: GitHubFacts, review: Review): Verdict => (gh.isAdr ? "COMMENT" : review.verdict)

export const settle = async (pr: PullRequest, report: Report, filed: Filed<LaneName>, switches: Switches, io: Io): Promise<Outcome> => {
  const session = { ...filed.session, running: false }
  switch (report.kind) {
    case "pushed":   return { kind: "handled", session, stamp: report.head, by: "fix" }
    case "question": return { kind: "question", session, question: report.question }
    case "nothing":  return { kind: "handled", session, stamp: pr.gh.head, by: filed.lane }
    case "failed":   return { kind: "failed", session, stamp: pr.gh.head }
    case "reviewed": {
      if (switches.reviewing !== "auto") return { kind: "drafted", session, draft: report }
      await io.github.post(pr.gh.number, report, report.head, verdictFor(pr.gh, report))
      return { kind: "handled", session, stamp: report.head, by: "review" }
    }
  }
}

const depthOf = (pr: PullRequest): number => (pr.parent === null ? 0 : 1 + depthOf(pr.parent))
export const stackOrder = (prs: PullRequest[]) => [...prs].sort((a, b) => depthOf(a) - depthOf(b) || a.gh.number - b.gh.number)
