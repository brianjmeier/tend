// lanes.ts — a lane is a name, a switch, a list of rules and one way to start a worker. Imports facts, memory, rules.

import { claimMarker, closeMarker, short, threadsAwaitingAuthor } from "./facts"
import type { Head, GitHubFacts } from "./facts"
import type { Mode, Outcome, PullRequest, Report, Review, Session, Verdict } from "./memory"
import { doesOweFix, doesPass, hasHeadSettled, hasNoDraft, hasNoOpenQuestion, hasSession, isAllowed, isCaughtUp, isCiGreenToReview, isClaimedByUs, isMerged, isMine, isNotBusy, isNotClaimedByAnother, isNotFixedAtHead, isNotGivenUp, isNotMine, isNotMuted, isNotNudgedThisHead, isNotReviewedAtHead, isOpen, isOurHead, isParentNotOwingFix, isReviewBotBehind, isReviewWanted, isRunning, type Rule } from "./rules"

export type Settings = { me: string; reviewBot: string; owner: string; repo: string; workspaceRepo: string; capacity: number; statePath: string }

export type Io = {
  settings: Settings
  now: () => number
  file: { read: (path: string) => Promise<string | null>; write: (path: string, text: string) => Promise<void> }
  github: {
    graphql: (query: string, variables: Record<string, unknown>) => Promise<unknown>
    post: (number: number, review: Review, at: Head, verdict: Verdict) => Promise<unknown>
    autoMerge: (number: number, on: boolean) => Promise<void>
    setDraft?: (number: number, draft: boolean) => Promise<void>
    comment: (number: number, body: string) => Promise<void>
  }
  roster: () => Promise<Session[]>
  workers: {
    /** The remembered session when the daemon still has it — on the board, or back from the archive — else a new one started on the goal. */
    findOrCreate: (remembered: Session | null, input: { goal: string; branch: string }) => Promise<{ session: Session; isNew: boolean }>
    send: (session: Session, body: string) => Promise<void>
    /** Off the board, into the archive: what it said is kept, and nothing is sent to it again. */
    stop: (session: Session) => Promise<void>
    retire: (session: Session) => Promise<void>
  }
  reports: { take: (session: Session) => Promise<Report | null> }
}

export type Lane = { name: string; switch: "fixing" | "reviewing" | null; needsWorker: boolean; rules: Rule[]; work: (pr: PullRequest, io: Io) => Promise<Outcome> }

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
  pr.gh.isAdr && `- This is an ADR: never approve — its owners read and sign it off themselves. Request changes or comment; an approving verdict is posted as a comment saying so.`,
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

export const startWorker = async (pr: PullRequest, io: Io, brief: string): Promise<Outcome> => {
  const session = await wakeOrDelegate(pr, io, brief)
  const now = io.now()
  return { kind: "started", session: { ...session, running: true, startedAt: now, lastActiveAt: now }, head: pr.gh.head }
}

// A review of ours is announced before it starts — the claim other agents read — unless our own claim already stands at this head; a start that fails withdraws it. Withdrawing is best-effort: a claim decays in a day by protocol, and a review already posted must never be posted again over a comment that failed.
export const AGENT = "tend"
const claimComment = (pr: PullRequest, me: string) => lines([
  claimMarker(AGENT, pr.gh.head),
  `🤖 Automated review by ${AGENT} (running as @${me}) started at head ${short(pr.gh.head)} — the verdict lands as a review; this claim expires after 24h.`,
])
const closeComment = (head: Head, why: string) => lines([closeMarker(AGENT, head), `🤖 ${AGENT}'s review of head ${short(head)} ${why}.`])
const withdrawClaim = async (pr: PullRequest, io: Io, head: Head, why: string) => {
  try { await io.github.comment(pr.gh.number, closeComment(head, why)) } catch { /* the claim decays */ }
}
export const startReviewer = async (pr: PullRequest, io: Io, brief: string): Promise<Outcome> => {
  const isClaimedNow = !isClaimedByUs(pr, io.settings.me)
  if (isClaimedNow) await io.github.comment(pr.gh.number, claimComment(pr, io.settings.me))
  try { return await startWorker(pr, io, brief) }
  catch (error) {
    if (isClaimedNow) await withdrawClaim(pr, io, pr.gh.head, "did not start")
    throw error
  }
}

// An ADR is signed off by its owners, never by an agent: an approving review lands as a comment that says so, and the page then asks Brian to read it himself.
const ADR_NOTE = "🤖 **This is an ADR-gated PR, so this is not an approval.** The reviewing agent never approves an ADR — its owners read and sign it off themselves. The agent found nothing further to change."
export const verdictFor = (gh: GitHubFacts, review: Review): Verdict => (gh.isAdr && review.verdict === "APPROVE" ? "COMMENT" : review.verdict)
const toPost = (gh: GitHubFacts, review: Review): Review =>
  verdictFor(gh, review) === review.verdict ? review : { ...review, summary: `${ADR_NOTE}\n\n${review.summary}` }
export const postReview = async (pr: PullRequest, review: Review, io: Io): Promise<void> => {
  await io.github.post(pr.gh.number, toPost(pr.gh, review), review.head, verdictFor(pr.gh, review))
  await withdrawClaim(pr, io, review.head, "is posted")
}

const wakeOrDelegate = async (pr: PullRequest, io: Io, brief: string): Promise<Session> => {
  const { session, isNew } = await io.workers.findOrCreate(pr.memory.session, { goal: brief, branch: pr.gh.headRef })
  if (!isNew) await io.workers.send(session, brief)
  return session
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
  work: (pr, io) => startWorker(pr, io, fixBrief(pr, io.settings.me)),
}

export const reviewLane: Lane = {
  name: "review",
  switch: "reviewing",
  needsWorker: true,
  rules: [...theirs, ...unclaimed, isCiGreenToReview, isReviewWanted, isNotClaimedByAnother, isNotReviewedAtHead, isNotGivenUp, isAllowed],
  work: (pr, io) => startReviewer(pr, io, reviewBrief(pr)),
}

export const cleanupLane: Lane = {
  name: "cleanup",
  switch: null,
  needsWorker: false,
  rules: [isMerged, hasSession],
  work: async (pr, io) => {
    await io.workers.retire(pr.memory.session!)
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
    return { kind: "commented", head: pr.gh.head }
  },
}

export const lanes: Lane[] = [fixLane, reviewLane, nudgeLane, cleanupLane]

export const settle = async (pr: PullRequest, report: Report, io: Io): Promise<Outcome> => {
  const session = { ...pr.memory.session!, running: false }
  switch (report.kind) {
    case "pushed":   return { kind: "pushed", session, head: report.head }
    case "question": return { kind: "question", session, question: report.question }
    case "nothing":  return { kind: "nothing", session, head: pr.gh.head }
    case "failed":   return { kind: "failed", session, head: pr.gh.head }
    case "reviewed": {
      if (pr.memory.mode !== "auto") return { kind: "drafted", session, draft: report }
      await postReview(pr, report, io)
      return { kind: "reviewed", session, head: report.head }
    }
  }
}

const depthOf = (pr: PullRequest): number => (pr.parent === null ? 0 : 1 + depthOf(pr.parent))
export const stackOrder = (prs: PullRequest[]) => [...prs].sort((a, b) => depthOf(a) - depthOf(b) || a.gh.number - b.gh.number)

export const candidates = (lane: Lane, prs: PullRequest[], me: string) => stackOrder(prs.filter((pr) => doesPass(lane.rules, pr, me)))
export const activeWorkers = (prs: PullRequest[]) => prs.filter((pr) => isRunning(pr.memory.session)).length
export const withinCapacity = (prs: PullRequest[], capacity: number, active: number) => prs.slice(0, Math.max(0, capacity - active))
