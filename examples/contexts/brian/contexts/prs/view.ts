// view.ts — a PR's situation, and the one record the page draws from it. Imports facts, memory, rules, lanes.

import { myLastReviewOf, short, threadsAwaitingAuthor, type GitHubFacts, type Head, type MyReview } from "./facts"
import { fixLane, reviewLane, type Lane } from "./lanes"
import { currentSession, hasLandedAt, heldWordOf, isHeldAt, refusalOf, underMode, wordOf, type Landed, type LaneName, type PullRequest, type Review, type Session, type Switches, type Verdict } from "./memory"
import { pick, pickAll } from "./lib/lanes/rules"
import { doesOweFix, hasGivenUp, hasMyChangeRequest, isAsked, isBusy, isCiGreenToReview, isClaimedByAnother, isMine, isMuted, isNotAdr, isNotReviewedAtHead, isOpen, isReviewWanted, isRunning, leadingRefusal, stops, waits, type Holds } from "./rules"

/** `landed`: the worker's work landed at this head — a push, a posted review — and the row says its reason until the head moves. */
export type Plate = "needsYou" | "working" | "landed" | "yours" | "volunteers" | "later" | "yourDrafts" | "muted"
export type LaterGroup = "waiting" | "with-author" | "drafts" | "muted"
export type Tone = "bad" | "warn" | "ok" | "none"
/** `push`: the fixer held a commit for Brian's eyes; Push tells it to push. */
export type Press = "fix" | "review" | "answer" | "post" | "push" | "autoMerge" | "stop" | "unmute" | null
export type GateId = "ci" | "review" | "rebase" | "land"
export type Gate = { id: GateId; tone: Tone; facts: string[] }
/** The gates' names as the row, the desk and ⌘K print them: the fourth is Merge — GitHub's word for the queue and auto merge (PR lane density, 2026-09-14). */
export const GATE_LABEL: Readonly<Record<GateId, string>> = { ci: "CI", review: "Review", rebase: "Rebase", land: "Merge" }

export type Row = {
  number: number; title: string; url: string; author: string; head: Head; branch: string; base: string
  isMine: boolean; isDraft: boolean; isMuted: boolean
  /** The worker's last word on landing its work — landed or held, by which lane at which head, and why — as the headline says it; null before any. */
  landing: Landed<LaneName> | null
  pending: LaneName | null
  /** What the pending press stands behind, in the rules' words; empty where the worker is about to start. */
  waits: string[]
  actionError: string | null
  /** When the row's word was said — the refusal's moment where a report was refused, else the worker's last report's; 0 before any. */
  saidAt: number
  waitingHours: number
  parent: number | null
  alsoAsked: string[]
  plate: Plate; laterGroup: LaterGroup | null
  headline: string
  /** The headline's first fact wears its source's tone (R15): a gate's Next in the gate's tone, an obligation warn, a failure bad, a live lane ok, the rest none. */
  headlineTone: Tone
  /** The gate the headline speaks for — the row prints its name before the words; none where the headline is a lane's or a memory's. */
  headlineGate: GateId | null
  press: Press
  /** The desk's Next and its then-clause, each `Gate · reason`; the row prints `headline` under `headlineGate` instead. */
  next: string | null; then: string[]
  gates: Gate[]
  question: string | null; draft: Review | null; session: Session | null; instruction: string | null
  /** What would still refuse the lane after a press — a wait is not counted, a press stands pending behind it: empty where Fix or Review starts or queues something. */
  whyNot: { fix: string[]; review: string[] }
}

const wasDequeued = (gh: GitHubFacts) => gh.dequeuedReason !== null
const isReadyToLand = (gh: GitHubFacts) => gh.isApproved && gh.isCiGreen && !gh.hasConflicts && !wasDequeued(gh)
const isLanding = (gh: GitHubFacts) => gh.isQueued || gh.isAutoMergeOn
const hasReviewedAnOlderHead = (gh: GitHubFacts) => gh.myLastReviewAt !== null && gh.myLastReviewAt !== gh.head

type OnFacts = (gh: GitHubFacts, me: string) => boolean
const always: OnFacts = () => true

type GateRule = { tone: Tone; holds: OnFacts; says: (gh: GitHubFacts, me: string) => string }
const gate = (tone: Tone, holds: OnFacts, says: GateRule["says"]): GateRule => ({ tone, holds, says })
const mentions = (logins: string[]) => logins.map((login) => `@${login}`).join(", ")
const threadsWord = (gh: GitHubFacts, me: string) => `${threadsAwaitingAuthor(gh, me).length} threads await you`
const asksWord = (gh: GitHubFacts) => `asked ${mentions(gh.requestedReviewers)}`
// A change request at an older head is the reviewer's to lift: the row waits for them, or says the re-request already went out.
const hasStaleChangeRequest: OnFacts = (gh) => gh.changesRequestedAtOlderHeadBy.length > 0
const rereviewWaitWord = (gh: GitHubFacts) => {
  const isReasked = (login: string) => gh.requestedReviewers.includes(login)
  const waitedOn = gh.changesRequestedAtOlderHeadBy.filter((login) => !isReasked(login))
  const reasked = gh.changesRequestedAtOlderHeadBy.filter(isReasked)
  return [
    ...(waitedOn.length > 0 ? [`waiting for ${mentions(waitedOn)} to re-review`] : []),
    ...(reasked.length > 0 ? [`re-review asked of ${mentions(reasked)}`] : []),
  ].join(" · ")
}
const CI: GateRule[] = [
  gate("bad", (gh) => gh.isCiFailing, () => "✕ failing"),
  gate("ok", (gh) => gh.isCiGreen, () => "✓ green"),
  gate("warn", always, () => "running"),
]
const REVIEW: GateRule[] = [
  gate("bad", (gh) => gh.hasChangesRequested, () => "changes requested"),
  gate("bad", (gh, me) => threadsAwaitingAuthor(gh, me).length > 0, threadsWord),
  gate("warn", hasStaleChangeRequest, rereviewWaitWord),
  gate("ok", (gh) => gh.isApproved, () => "approved"),
  gate("warn", (gh) => gh.requestedReviewers.length > 0, asksWord),
  gate("warn", always, () => "waiting for a review"),
]
const REBASE: GateRule[] = [
  gate("bad", (gh) => gh.hasConflicts, (gh) => `${gh.headRef} → ${gh.baseRef} · conflict`),
  gate("ok", always, (gh) => `${gh.headRef} → ${gh.baseRef}`),
]
const LAND: GateRule[] = [
  gate("bad", wasDequeued, (gh) => `dropped from the merge queue · ${gh.dequeuedReason}`),
  gate("ok", (gh) => gh.isQueued, () => "in the merge queue"),
  gate("ok", (gh) => gh.isAutoMergeOn, () => "auto merge on"),
  gate("warn", isReadyToLand, () => "ready"),
  gate("none", always, () => "auto merge off"),
]
const GATES: { id: GateId; table: GateRule[] }[] = [{ id: "ci", table: CI }, { id: "review", table: REVIEW }, { id: "rebase", table: REBASE }, { id: "land", table: LAND }]

export const gatesOf = (gh: GitHubFacts, me: string): Gate[] =>
  GATES.map(({ id, table }) => {
    const picked = pick(table, gh, me)
    return { id, tone: picked.tone, facts: [picked.says(gh, me)] }
  })

// Each Next names the gate it comes from and wears its tone (R15); a landing sentence is ok — the PR is going.
// A Next holds on GitHub's facts alone but says itself over the PR: a rebase names the parent PR the page knows, not its branch (R16).
// The words are the gate's REASON in GitHub's own terms (`conflict with main`, `changes requested by @x`, `failing`) — the row prints the gate's name before them (PR lane density, 2026-09-14).
type Next = { tone: Tone; gate: GateId; holds: OnFacts; says: (pr: PullRequest, me: string) => string }
const ontoWord = (pr: PullRequest) => (pr.parent === null ? pr.gh.baseRef : `#${pr.parent.gh.number}`)
const byWord = (logins: string[]) => (logins.length === 0 ? "" : ` by ${mentions(logins)}`)
const NEXT: Next[] = [
  { tone: "bad",  gate: "land",   holds: wasDequeued,                                  says: (pr) => `dropped from the merge queue — ${pr.gh.dequeuedReason}` },
  { tone: "bad",  gate: "rebase", holds: (gh) => gh.hasConflicts,                      says: (pr) => `conflict with ${ontoWord(pr)}` },
  { tone: "bad",  gate: "ci",     holds: (gh) => gh.isCiFailing,                       says: () => "failing" },
  { tone: "bad",  gate: "review", holds: (gh) => gh.hasChangesRequested,               says: (pr) => `changes requested${byWord(pr.gh.changesRequestedAtHeadBy)}` },
  { tone: "bad",  gate: "review", holds: (gh, me) => threadsAwaitingAuthor(gh, me).length > 0, says: (pr, me) => `answer ${threadsAwaitingAuthor(pr.gh, me).length} threads` },
  { tone: "warn", gate: "review", holds: hasStaleChangeRequest,                        says: (pr) => rereviewWaitWord(pr.gh) },
  { tone: "warn", gate: "review", holds: (gh) => !gh.isApproved,                       says: () => "waiting for approval" },
]
const LANDING: Next[] = [
  { tone: "ok",   gate: "land",   holds: (gh) => gh.isQueued,                          says: () => "in the merge queue" },
  { tone: "ok",   gate: "land",   holds: (gh) => gh.isAutoMergeOn,                     says: () => "auto merge on" },
  { tone: "ok",   gate: "land",   holds: always,                                       says: () => "ready — turn auto merge on" },
]
const gateSentence = (entry: Next, pr: PullRequest, me: string): string => `${GATE_LABEL[entry.gate]} · ${entry.says(pr, me)}`
// Every failing gate in order; the first is the Next, the rest the desk's "then" clause — never empty, the landing sentence stands last.
const nextsOf = (pr: PullRequest, me: string): [Next, ...Next[]] => {
  const [first, ...rest] = pickAll(NEXT, pr.gh, me)
  return first === undefined ? [pick(LANDING, pr.gh, me)] : [first, ...rest]
}

const asksYou: Holds        = (pr) => pr.memory.question !== null
const wasRefused: Holds     = (pr) => pr.memory.refusal !== null
const refusedHeadline = (pr: PullRequest) => `report refused · ${refusalOf(pr.memory).why}`
const hasDraft: Holds       = (pr) => pr.memory.draft !== null
const isWorking: Holds      = (pr) => isBusy(pr.memory)
const isMutedByMe: Holds    = (pr, me) => isMine.holds(pr, me) && isMuted(pr)
const isMutedForMe: Holds   = (pr, me) => !isMine.holds(pr, me) && isMuted(pr)
const isMyDraft: Holds      = (pr, me) => isMine.holds(pr, me) && pr.gh.isDraft
const gaveUpOnMine: Holds   = (pr, me) => isMine.holds(pr, me) && hasGivenUp(pr)
const gaveUpOnTheirs: Holds = (pr, me) => !isMine.holds(pr, me) && hasGivenUp(pr)
// The refusals that stand once Brian has pressed — GitHub's, never the switch's or a head stamp's — so a verb is offered only where a press starts something (ui-smells, found in the code).
const pressed = (pr: PullRequest): PullRequest => ({ ...pr, memory: { ...pr.memory, pressed: true } })
const refusalsOf = (lane: Lane, pr: PullRequest, me: string): string[] => stops(lane.rules, pressed(pr), me).map((rule) => rule.reason)
const GAVE_UP = (pr: PullRequest): string => {
  const { failedCount, failedWhy, failedRetryable } = pr.memory
  const times = failedCount === 1 ? "once" : `${failedCount} times`
  return [`failed ${times} at this head`, failedRetryable === false ? "retrying cannot fix it" : null, failedWhy].filter((part) => part !== null && part !== "").join(" · ")
}
const gaveUpHeadline = (lane: Lane) => (pr: PullRequest, me: string) => [GAVE_UP(pr), ...refusalsOf(lane, pr, me)].join(" · ")
const gaveUpOnMineRefused: Holds   = (pr, me) => gaveUpOnMine(pr, me) && refusalsOf(fixLane, pr, me).length > 0
const gaveUpOnTheirsRefused: Holds = (pr, me) => gaveUpOnTheirs(pr, me) && refusalsOf(reviewLane, pr, me).length > 0
const isLeftToYou: Holds    = (pr, me) => isMine.holds(pr, me) && doesOweFix.holds(pr, me) && !pr.memory.pressed && pr.memory.mode === "off"
/** The worker on it says what it is: a self-reviewer reading a draft, else a fixer of ours or a reviewer of theirs. */
const workingHeadline = (pr: PullRequest, me: string): string => (isRunning(pr.memory.sessions["self-review"]) ? "self-review" : isMine.holds(pr, me) ? "fixing" : "reviewing")
const canLand: Holds        = (pr, me) => isMine.holds(pr, me) && isReadyToLand(pr.gh) && !isLanding(pr.gh)
const isTheirsToReview: Holds = (pr, me) => !isMine.holds(pr, me) && isOpen.holds(pr, me) && isNotReviewedAtHead.holds(pr, me)
const isAskedOfMe: Holds    = (pr, me) => isTheirsToReview(pr, me) && isAsked(pr, me)
const isRereviewDue: Holds  = (pr, me) => isTheirsToReview(pr, me) && hasReviewedAnOlderHead(pr.gh) && (pr.gh.approvalsShort > 0 || hasMyChangeRequest(pr))
const isApprovedWithoutMe: Holds = (pr, me) => isTheirsToReview(pr, me) && hasReviewedAnOlderHead(pr.gh) && pr.gh.isApproved
const canVolunteer: Holds   = (pr, me) => isTheirsToReview(pr, me) && isNotAdr.holds(pr, me) && isCiGreenToReview.holds(pr, me) && isReviewWanted.holds(pr, me)
const isAnotherAgentsToVolunteerFor: Holds = (pr, me) => canVolunteer(pr, me) && isClaimedByAnother(pr, me)

const LANE_OF = { fix: fixLane, review: reviewLane } as const
const waitsOf = (pr: PullRequest, me: string): string[] => {
  if (pr.memory.pending === null || !(pr.memory.pending in LANE_OF)) return []
  return waits(LANE_OF[pr.memory.pending as keyof typeof LANE_OF].rules, pr, me).map((rule) => rule.reason)
}
const pendingHeadline = (pr: PullRequest, me: string) => [`Pending ${pr.memory.pending}`, ...waitsOf(pr, me)].join(" · ")

// A row that says a review happened says its verdict too (Brian, 2026-09-18): a capitalized state word where it stands as a state — `Reviewed · Approved`, `Review ready · Changes requested` — and lowercase inside a sentence — `you approved at abc1234`, `requested changes at this head`.
const VERDICT_HEADLINE: Readonly<Record<Verdict, string>> = { APPROVE: "Approved", REQUEST_CHANGES: "Changes requested" }
const VERDICT_REASON: Readonly<Record<MyReview["state"], string>> = { APPROVED: "approved", CHANGES_REQUESTED: "requested changes", COMMENTED: "commented" }
const isVerdict = (verdict: string | undefined): verdict is Verdict => verdict === "APPROVE" || verdict === "REQUEST_CHANGES"
/** The verdict's state word; none for a landing from before verdicts were kept. */
const verdictHeadlineOf = (verdict: string | undefined): string[] => (isVerdict(verdict) ? [VERDICT_HEADLINE[verdict]] : [])
const draftVerdictOf = (pr: PullRequest): string[] => (pr.memory.draft === null ? [] : verdictHeadlineOf(pr.memory.draft.verdict))

/** The worker's reason after the state word, never a setting: `Fix ready · held: touches the deadline migration`, `Pushed · one-line bump, tests green`. A draft from before reasons were kept is `Review ready · Approved` alone. */
const heldHeadline = (word: string, pr: PullRequest) => heldWordOf(word, wordOf(pr.memory))
const draftHeadline = (pr: PullRequest) => heldHeadline(["Review ready", ...draftVerdictOf(pr)].join(" · "), pr)
const landedHeadline = (word: string, pr: PullRequest) => {
  const landing = wordOf(pr.memory)
  return [word, ...verdictHeadlineOf(landing.verdict), landing.why].join(" · ")
}
const isFixHeld: Holds = (pr, me) => isMine.holds(pr, me) && isHeldAt(pr.memory, pr.gh.head, "fix")
const hasFixLanded: Holds = (pr, me) => isMine.holds(pr, me) && hasLandedAt(pr.memory, pr.gh.head, "fix")
const hasReviewLanded: Holds = (pr, me) => !isMine.holds(pr, me) && hasLandedAt(pr.memory, pr.gh.head, "review")
// A verdict given at an older head does not reach this one: my review here was a comment.
const reviewedAtHeadReason = (pr: PullRequest) => {
  const review = myLastReviewOf(pr.gh)
  if (review === null || pr.gh.myLastReviewAt !== pr.gh.head) return isNotReviewedAtHead.reason
  const state = review.head === pr.gh.head ? review.state : "COMMENTED"
  return `${VERDICT_REASON[state]} at this head`
}
const reviewSkipReason = (pr: PullRequest, me: string) => {
  const refusal = leadingRefusal(reviewLane.rules, pr, me)
  return refusal.name === isNotReviewedAtHead.name ? reviewedAtHeadReason(pr) : refusal.reason
}
const rereviewHeadline = (pr: PullRequest) => {
  const review = myLastReviewOf(pr.gh)
  if (review === null) return "re-review due · head moved"
  return `re-review due · you ${VERDICT_REASON[review.state]} at ${short(review.head)} · head moved`
}
const claimFacts = (pr: PullRequest, me: string): string[] => (isClaimedByAnother(pr, me) ? [`@${pr.gh.reviewClaim!.by}'s agent is reviewing`] : [])
const claimedHeadline = (pr: PullRequest, me: string) => claimFacts(pr, me).join()
const askedHeadline = (pr: PullRequest, me: string) => ["asked you", ...claimFacts(pr, me)].join(" · ")

// A situation on Brian's own PR reads its Next — headline and tone alike — off the row's one `nextsOf` (simplify, 2026-09-13): `next` stands for both.
type Situation = { holds: Holds; plate: Plate; press: Press; headline: ((pr: PullRequest, me: string) => string) | "next"; tone: Tone | "next"; gate?: GateId }

// Read top-down; the first situation that holds is the row. Order is the priority.
// The tone is the headline's source's (R15): an obligation on Brian warns, a failure is bad, a live lane ok, a Next its gate's.
export const SITUATIONS: Situation[] = [
  { holds: (pr) => isMuted(pr), plate: "muted", press: "unmute", headline: () => "muted", tone: "none" },
  { holds: (pr) => Boolean(pr.memory.pending), plate: "working", press: "stop", headline: pendingHeadline, tone: "warn" },
  // A worker's report the context could not read outranks what the worker does next — the quit, the wakes, the give-up — so the cause stays on the row until a report reads or Brian presses.
  { holds: wasRefused,   plate: "needsYou",   press: null,        headline: refusedHeadline,                                            tone: "bad" },
  { holds: asksYou,      plate: "needsYou",   press: "answer",    headline: (pr) => `asks you · ${pr.memory.question}`,                    tone: "warn" },
  { holds: isWorking,    plate: "working",    press: "stop",      headline: workingHeadline,                                                    tone: "ok" },
  { holds: isFixHeld,    plate: "needsYou",   press: "push",      headline: (pr) => heldHeadline("Fix ready", pr),                      tone: "warn" },
  { holds: hasDraft,     plate: "needsYou",   press: "post",      headline: draftHeadline,                                              tone: "warn" },
  { holds: gaveUpOnMineRefused, plate: "later",    press: null,   headline: gaveUpHeadline(fixLane),                                    tone: "bad" },
  { holds: gaveUpOnMine, plate: "needsYou",   press: "fix",       headline: (pr) => GAVE_UP(pr),                                              tone: "bad" },
  { holds: gaveUpOnTheirsRefused, plate: "later",  press: null, headline: gaveUpHeadline(reviewLane),                                 tone: "bad" },
  { holds: gaveUpOnTheirs, plate: "needsYou", press: "review",    headline: (pr) => GAVE_UP(pr),                                              tone: "bad" },
  { holds: isMutedByMe,  plate: "yours",      press: "unmute",    headline: () => "muted · yours to finish",                             tone: "none" },
  { holds: isMyDraft,    plate: "yourDrafts",      press: null,        headline: () => "draft",                                               tone: "none" },
  { holds: isLeftToYou,  plate: "needsYou",   press: "fix",       headline: "next",                                                     tone: "next" },
  { holds: hasFixLanded, plate: "landed",     press: null,        headline: (pr) => landedHeadline("Pushed", pr),                        tone: "ok" },
  { holds: canLand,      plate: "yours",      press: "autoMerge", headline: "next",                                                     tone: "next" },
  { holds: isMine.holds, plate: "yours",      press: null,        headline: "next",                                                     tone: "next" },
  { holds: hasReviewLanded, plate: "landed",  press: null,        headline: (pr) => landedHeadline("Reviewed", pr),                      tone: "ok" },
  { holds: isMutedForMe, plate: "later",      press: "unmute",    headline: () => "muted",                                               tone: "none" },
  { holds: isAskedOfMe,  plate: "needsYou",   press: "review",    headline: askedHeadline,                                               tone: "warn", gate: "review" },
  { holds: isRereviewDue, plate: "needsYou",  press: "review",    headline: rereviewHeadline,                                            tone: "warn", gate: "review" },
  { holds: isApprovedWithoutMe, plate: "later", press: null,      headline: () => "approved without you",                                tone: "none" },
  { holds: isAnotherAgentsToVolunteerFor, plate: "later", press: null, headline: claimedHeadline,                                        tone: "none" },
  { holds: canVolunteer, plate: "volunteers", press: null,        headline: () => "",                                                    tone: "none" },
  { holds: () => true,   plate: "later",      press: null,        headline: (pr, me) => reviewSkipReason(pr, me),                        tone: "none" },
]

type Later = { group: LaterGroup; holds: Holds }
const LATER: Later[] = [
  { group: "muted",       holds: (pr) => isMuted(pr) },
  { group: "drafts",      holds: (pr) => pr.gh.isDraft },
  { group: "waiting",     holds: (pr) => pr.gh.requestedReviewers.length > 0 },
  { group: "with-author", holds: () => true },
]

const HOUR_MS = 3_600_000

// The rows the Inbox carries: the next move is Brian's — an answer, a Post, a Push, or a sign-off only he can give on GitHub.
export const isWaitingOnBrian = (row: Row) => row.press === "answer" || row.press === "post" || row.press === "push" || (row.plate === "needsYou" && row.press === null)

export type InboxRow = { id: string; kind: "pr"; title: string; what: string; at: string; unresolved: true; target: { kind: "desk"; key: string } }
/** The Inbox's rows, each stamped with the moment its word was said — the same across draws while the row stands; a memory from before the moment was kept wears the read's. */
export const inboxOf = (rows: Row[], readAt: number): InboxRow[] =>
  rows
    .filter(isWaitingOnBrian)
    .map((row) => ({ id: `pr:${row.number}`, kind: "pr", title: `#${row.number} ${row.title}`, what: row.headline, at: new Date(row.saidAt === 0 ? readAt : row.saidAt).toISOString(), unresolved: true, target: { kind: "desk", key: String(row.number) } }))

const saidAtOf = (pr: PullRequest): number => (pr.memory.refusal === null ? pr.memory.reportedAt : pr.memory.refusal.at)

export const rowOf = (bare: PullRequest, me: string, switches: Switches, now: number): Row => {
  const { gh, memory } = bare
  const pr = underMode(bare, switches.fixing)
  const situation = pick(SITUATIONS, pr, me)
  const laterGroup = situation.plate === "later" ? pick(LATER, pr, me).group : null
  const mine = isMine.holds(pr, me)
  const [nearest, ...later] = nextsOf(pr, me)
  return {
    number: gh.number, title: gh.title, url: gh.url, author: gh.author, head: gh.head, branch: gh.headRef, base: gh.baseRef,
    isMine: mine, isDraft: gh.isDraft, isMuted: isMuted(pr), landing: memory.landing,
    pending: memory.pending, waits: waitsOf(pr, me), actionError: memory.actionError, saidAt: saidAtOf(pr),
    waitingHours: (now - gh.openedAt) / HOUR_MS,
    parent: pr.parent?.gh.number ?? null,
    alsoAsked: gh.requestedReviewers.filter((login) => login !== me),
    plate: situation.plate, laterGroup, press: situation.press,
    headline: situation.headline === "next" ? nearest.says(pr, me) : situation.headline(pr, me),
    headlineTone: situation.tone === "next" ? nearest.tone : situation.tone,
    headlineGate: situation.headline === "next" ? nearest.gate : situation.gate ?? null,
    next: mine ? gateSentence(nearest, pr, me) : null, then: mine ? later.map((entry) => gateSentence(entry, pr, me)) : [],
    gates: gatesOf(gh, me),
    question: memory.question, draft: memory.draft, session: currentSession(memory), instruction: memory.instruction,
    whyNot: { fix: refusalsOf(fixLane, pr, me), review: refusalsOf(reviewLane, underMode(bare, switches.reviewing), me) },
  }
}
