// view.ts — a PR's situation, and the one record the page draws from it: the verbs it offers and the call it puts to Brian. Imports facts, memory, rules, lanes, lib/landing-judgment.

import type { IconName } from "tend/kit"

import { myLastReviewOf, short, threadsAwaitingAuthor, type GitHubFacts, type Head, type MyReview, type Queue } from "./facts"
import { fixLane, lanes, reviewLane, routeOf, type Lane } from "./lanes"
import { currentSession, hasLandedAt, HELD_SECTION, type HeldSection, reviewOnDeskOf, heldWordOf, isHeldAt, isReleasedAt, refusalOf, underMode, wordOf, type HeldFor, type Landed, type LaneName, type PullRequest, type Question, type Review, type Session, type Switches, type Verdict } from "./memory"
import { HELD_FOR } from "./lib/landing-judgment"
import { pick, pickAll } from "./lib/lanes/rules"
import { doesOweFix, hasGivenUp, hasMyChangeRequest, isAsked, isBusy, isCiGreenToReview, isClaimedByAnother, isMine, isMuted, isNotAdr, isNotReviewedAtHead, isOpen, isReviewWanted, isRunning, isStopping, leadingRefusal, liveClaimerOf, stops, waits, type Holds } from "./rules"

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

/** Work a worker held for Brian, as the desk lays it out: the side that held it, the conversation whose board explains it, the criteria it named and the head the explanation is stamped with. */
export type Held = { side: "review" | "fix"; conversation: string | null; heldFor: readonly HeldFor[]; explains: Head }

/** A hold that only waits: CI has not finished, and nothing else held it. */
export const isOnlyWaiting = (heldFor: readonly HeldFor[]): boolean => heldFor.length > 0 && heldFor.every((criterion) => criterion === "ci-pending")

export type Verb = { readonly id: string; readonly label: string; readonly icon: IconName; readonly action: string; readonly input: object; readonly danger?: true; readonly title?: string }

/* Every verb the page and the desk offer, spelled once: the lead reads ⌘K's (`leadOf`), the rest are made here. */
const MUTE_TITLE = { mine: "Hide this PR and pause automatic work until you unmute it. Pending reviews and questions still need your attention.", theirs: "Hide this PR and pause automatic work until its head changes or you unmute it. Pending reviews still need your attention." }
export const VERB = {
  fix: (pr: number): Verb => ({ id: "fix", label: "Fix", icon: "bolt", action: "fix", input: { pr } }),
  review: (pr: number): Verb => ({ id: "review", label: "Review", icon: "eye", action: "review", input: { pr } }),
  setDraft: (row: Pick<Row, "number" | "isDraft">): Verb => ({ id: "set-draft", label: row.isDraft ? "Mark ready for review" : "Convert to draft", icon: "git", action: "set-draft", input: { pr: row.number, draft: !row.isDraft } }),
  mute: (row: Pick<Row, "number" | "isMine">): Verb => ({ id: "mute", label: "Mute", title: row.isMine ? MUTE_TITLE.mine : MUTE_TITLE.theirs, icon: "bell_off", action: "mute", input: { pr: row.number } }),
  unmute: (pr: number): Verb => ({ id: "unmute", label: "Unmute", icon: "bell_off", action: "unmute", input: { pr } }),
  stop: (pr: number): Verb => ({ id: "stop", label: "Stop", icon: "square", action: "stop", input: { pr }, danger: true }),
  post: (pr: number): Verb => ({ id: "post", label: "Post", icon: "send", action: "post", input: { pr } }),
  sendReview: (pr: number): Verb => ({ id: "send-review", label: "Send to worker", icon: "send", action: "send-review", input: { pr } }),
  discard: (pr: number): Verb => ({ id: "discard", label: "Discard", icon: "x", action: "discard", input: { pr }, danger: true }),
  push: (pr: number): Verb => ({ id: "push", label: "Push", icon: "send", action: "push", input: { pr } }),
  answer: (pr: number, text: string): Verb => ({ id: "answer", label: "Answer", icon: "send", action: "answer", input: { pr, text } }),
  cancelLand: (pr: number): Verb => ({ id: "cancel-land", label: "Cancel land", title: "Withdraw the land: auto merge goes off on every PR of it not yet merged.", icon: "square", action: "cancel-land", input: { pr }, danger: true }),
  close: (pr: number): Verb => ({ id: "close", label: "Close pull request", title: "Close it on GitHub without merging.", icon: "x", action: "close", input: { pr }, danger: true }),
  clearLand: (pr: number): Verb => ({ id: "clear-land", label: "Clear", title: "The land ended: its merged PRs and its end leave the page.", icon: "x", action: "clear-land", input: { pr } }),
}

/** One of the call's choices: its label, what picking it does, and the verb it dispatches once its countdown ends with what the countdown says meanwhile — none for the choice that leaves things as they are. */
export type Choice = { id: string; label: string; consequence: string; act: { verb: Verb; doing: string } | null }
/** The call on the desk: the eyebrow, the question, why the work was held, the head the explanation is behind where it moved, the choices, the conversation whose board explains it, and the section of that board the call is about. */
export type Decision = { eyebrow: string; question: string; reasons: string[]; stale: string | null; choices: Choice[]; conversation: string | null; section: HeldSection }

export type Row = {
  number: number; title: string; url: string; author: string; head: Head; branch: string; base: string
  isMine: boolean; isDraft: boolean; isMuted: boolean
  /** A turn told to end — Stop, or a report's last words — has not ended yet. */
  isStopping: boolean
  /** The worker's last word on landing its work — landed or held, by which lane at which head, and why — as the headline says it; null before any. */
  landing: Landed<LaneName> | null
  pending: LaneName | null
  /** What the pending press stands behind, in the rules' words; empty where the worker is about to start. */
  waits: string[]
  actionError: string | null
  waitingHours: number
  parent: number | null
  /** The GitHub base PR, even when the page separates rows on different plates. */
  stackedOn: number | null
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
  question: Question | null
  draft: Review | null
  /** The review or fix held for Brian; null where nothing is held. */
  held: Held | null
  /** The call the desk puts to Brian — the worker's question, else the work it held; null where nothing waits on him. */
  decision: Decision | null
  /** The review on the desk — a held draft, else a self-review that landed — and whether it is heard on GitHub (Post) or stays inside Tend (Send to worker). */
  reviewOnDesk: Review | null
  isReviewPublic: boolean; session: Session | null; instruction: string | null
  /** What would still refuse the lane after a press — a wait is not counted, a press stands pending behind it: empty where Fix or Review starts or queues something. */
  whyNot: { fix: string[]; review: string[] }
  /** A land Brian asked for holds this PR: the stack's bottom PR it was asked from, and its words here — `Landing · #12 next` on the lowest open PR, `Waiting · after #11` above it, `Merged` on one it merged, `Landed` on a landed stack's root; whether this PR merged, and whether the land has ended and waits for Brian to clear it. */
  land: { root: number; reason: string; isMerged: boolean; hasEnded: boolean } | null
}

/** A PR a land merged is gone from GitHub's open list: nothing but the land's own verbs reaches it. */
export const isMergedRow = (row: Row): boolean => row.land !== null && row.land.isMerged

const wasDequeued = (gh: GitHubFacts) => gh.dequeuedReason !== null
const isReadyToLand = (gh: GitHubFacts) => gh.isApproved && gh.isCiGreen && !gh.hasConflicts && !wasDequeued(gh)
const isLanding = (gh: GitHubFacts) => gh.isQueued || gh.isAutoMergeOn
const hasReviewedAnOlderHead = (gh: GitHubFacts) => gh.myLastReviewAt !== null && gh.myLastReviewAt !== gh.head

type OnFacts = (gh: GitHubFacts, me: string) => boolean
const always: OnFacts = () => true

type GateRule = { tone: Tone; holds: OnFacts; says: (gh: GitHubFacts, me: string) => string }
const gate = (tone: Tone, holds: OnFacts, says: GateRule["says"]): GateRule => ({ tone, holds, says })
const mentions = (logins: string[]) => logins.map((login) => `@${login}`).join(", ")
const threadsReason = (gh: GitHubFacts, me: string) => `${threadsAwaitingAuthor(gh, me).length} threads await you`
const asksReason = (gh: GitHubFacts) => `asked ${mentions(gh.requestedReviewers)}`
// A change request at an older head is the reviewer's to lift: the row waits for them, or says the re-request already went out.
const hasStaleChangeRequest: OnFacts = (gh) => gh.changesRequestedAtOlderHeadBy.length > 0
const rereviewWaitReason = (gh: GitHubFacts) => {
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
  gate("bad", (gh, me) => threadsAwaitingAuthor(gh, me).length > 0, threadsReason),
  gate("warn", hasStaleChangeRequest, rereviewWaitReason),
  gate("ok", (gh) => gh.isApproved, () => "approved"),
  gate("warn", (gh) => gh.requestedReviewers.length > 0, asksReason),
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
const rebaseTarget = (pr: PullRequest) => (pr.parent === null ? pr.gh.baseRef : `#${pr.parent.gh.number}`)
const byClause = (logins: string[]) => (logins.length === 0 ? "" : ` by ${mentions(logins)}`)
const NEXT: Next[] = [
  { tone: "bad",  gate: "land",   holds: wasDequeued,                                  says: (pr) => `dropped from the merge queue — ${pr.gh.dequeuedReason}` },
  { tone: "bad",  gate: "rebase", holds: (gh) => gh.hasConflicts,                      says: (pr) => `conflict with ${rebaseTarget(pr)}` },
  { tone: "bad",  gate: "ci",     holds: (gh) => gh.isCiFailing,                       says: () => "failing" },
  { tone: "bad",  gate: "review", holds: (gh) => gh.hasChangesRequested,               says: (pr) => `changes requested${byClause(pr.gh.changesRequestedAtHeadBy)}` },
  { tone: "bad",  gate: "review", holds: (gh, me) => threadsAwaitingAuthor(gh, me).length > 0, says: (pr, me) => `answer ${threadsAwaitingAuthor(pr.gh, me).length} threads` },
  { tone: "warn", gate: "review", holds: hasStaleChangeRequest,                        says: (pr) => rereviewWaitReason(pr.gh) },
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

/** Why auto merge would not land this PR now, in the words its row gives the gate; null where it would — an approval or CI still to come is auto merge's own to wait out. */
export const landRefusalOf = (pr: PullRequest, me: string): string | null => {
  if (!isMine.holds(pr, me)) return "not yours"
  if (pr.gh.isDraft) return "draft"
  const [nearest] = nextsOf(pr, me)
  return nearest.tone === "bad" ? gateSentence(nearest, pr, me) : null
}

const asksYou: Holds        = (pr) => pr.memory.question !== null
const wasRefused: Holds     = (pr) => pr.memory.refusal !== null
const refusedHeadline = (pr: PullRequest) => `report refused · ${refusalOf(pr.memory).why}`
/** The draft Brian let go — sent to the worker, or posted at a moved head and being reviewed again — waits on him no more. */
const isDraftReleased: Holds = (pr, me) => pr.memory.draft !== null && isReleasedAt(pr.memory, pr.memory.draft.head, routeOf(pr, me).lane)
const hasDraft: Holds       = (pr, me) => pr.memory.draft !== null && !isDraftReleased(pr, me)
/** A held review only GitHub could take — someone else's PR; a self-review's draft is read on the desk, never posted. */
const hasDraftToPost: Holds = (pr, me) => hasDraft(pr, me) && routeOf(pr, me).isPublic
const isWorking: Holds      = (pr) => isBusy(pr.memory)
const isMutedByMe: Holds    = (pr, me) => isMine.holds(pr, me) && isMuted(pr)
const isMutedForMe: Holds   = (pr, me) => !isMine.holds(pr, me) && isMuted(pr)
const isMyDraft: Holds      = (pr, me) => isMine.holds(pr, me) && pr.gh.isDraft
const gaveUpOnMine: Holds   = (pr, me) => isMine.holds(pr, me) && hasGivenUp(pr)
const gaveUpOnTheirs: Holds = (pr, me) => !isMine.holds(pr, me) && hasGivenUp(pr)
// The refusals that stand once Brian has pressed — GitHub's, never the switch's or a head stamp's — so a verb is offered only where a press starts something (ui-smells, found in the code).
const pressed = (pr: PullRequest): PullRequest => ({ ...pr, memory: { ...pr.memory, pressed: true } })
const refusalsOf = (lane: Lane, pr: PullRequest, me: string): string[] => stops(lane.rules, pressed(pr), me).map((rule) => rule.reason)
const gaveUpReason = (pr: PullRequest): string => {
  const { failedCount, failedWhy, failedRetryable } = pr.memory
  const times = failedCount === 1 ? "once" : `${failedCount} times`
  return [`failed ${times} at this head`, failedRetryable === false ? "retrying cannot fix it" : null, failedWhy].filter((part) => part !== null && part !== "").join(" · ")
}
const gaveUpHeadline = (lane: Lane) => (pr: PullRequest, me: string) => [gaveUpReason(pr), ...refusalsOf(lane, pr, me)].join(" · ")
const gaveUpOnMineRefused: Holds   = (pr, me) => gaveUpOnMine(pr, me) && refusalsOf(fixLane, pr, me).length > 0
const gaveUpOnTheirsRefused: Holds = (pr, me) => gaveUpOnTheirs(pr, me) && refusalsOf(reviewLane, pr, me).length > 0
const isLeftToYou: Holds    = (pr, me) => isMine.holds(pr, me) && doesOweFix.holds(pr, me) && !pr.memory.pressed && pr.memory.mode === "off"
/** The worker on it says what it is: a self-reviewer reading a draft, else a fixer of ours or a reviewer of theirs. */
const isSelfReviewing: Holds = (pr) => isRunning(pr.memory.sessions["self-review"])
const isFixing: Holds       = (pr, me) => isWorking(pr, me) && isMine.holds(pr, me)
const canLand: Holds        = (pr, me) => isMine.holds(pr, me) && isReadyToLand(pr.gh) && !isLanding(pr.gh)
const isTheirsToReview: Holds = (pr, me) => !isMine.holds(pr, me) && isOpen.holds(pr, me) && isNotReviewedAtHead.holds(pr, me)
const isAskedOfMe: Holds    = (pr, me) => isTheirsToReview(pr, me) && isAsked(pr, me)
const isRereviewDue: Holds  = (pr, me) => isTheirsToReview(pr, me) && hasReviewedAnOlderHead(pr.gh) && (pr.gh.approvalsShort > 0 || hasMyChangeRequest(pr))
const isApprovedWithoutMe: Holds = (pr, me) => isTheirsToReview(pr, me) && hasReviewedAnOlderHead(pr.gh) && pr.gh.isApproved
const canVolunteer: Holds   = (pr, me) => isTheirsToReview(pr, me) && isNotAdr.holds(pr, me) && isCiGreenToReview.holds(pr, me) && isReviewWanted.holds(pr, me)
const isAnotherAgentsToVolunteerFor: Holds = (pr, me) => canVolunteer(pr, me) && isClaimedByAnother(pr, me)

const laneNamed = (name: LaneName | null): Lane | undefined => lanes.find((lane) => lane.name === name)
const pendingLaneOf = (pr: PullRequest): Lane | undefined => laneNamed(pr.memory.pending)
const waitsOf = (pr: PullRequest, me: string): string[] => {
  const lane = pendingLaneOf(pr)
  return lane === undefined ? [] : waits(lane.rules, pr, me).map((rule) => rule.reason)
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
const heldHeadline = (state: string, pr: PullRequest) => heldWordOf(state, wordOf(pr.memory))
const draftHeadline = (pr: PullRequest) => heldHeadline(["Review ready", ...draftVerdictOf(pr)].join(" · "), pr)
const landedHeadline = (state: string, pr: PullRequest) => {
  const landing = wordOf(pr.memory)
  return [state, ...verdictHeadlineOf(landing.verdict), landing.why].join(" · ")
}
const isFixHeld: Holds = (pr, me) => isMine.holds(pr, me) && isHeldAt(pr.memory, pr.gh.head, "fix")
/** Brian pressed Push on the fix held at this head and the fixer was told; it has not reported since. */
const isFixReleased: Holds = (pr, me) => isMine.holds(pr, me) && isReleasedAt(pr.memory, pr.gh.head, "fix")
const isReviewRedone: Holds = (pr, me) => isDraftReleased(pr, me) && routeOf(pr, me).isPublic
const isReviewSent: Holds = (pr, me) => isDraftReleased(pr, me) && !routeOf(pr, me).isPublic && pr.memory.draft?.head === pr.gh.head
const hasFixLanded: Holds = (pr, me) => isMine.holds(pr, me) && hasLandedAt(pr.memory, pr.gh.head, "fix")
const hasReviewLanded: Holds = (pr, me) => !isMine.holds(pr, me) && hasLandedAt(pr.memory, pr.gh.head, "review")
/** The self-review landed at this head and marked the PR ready: the row says so until the head moves or the PR can be armed. */
const hasSelfReviewLanded: Holds = (pr, me) => isMine.holds(pr, me) && hasLandedAt(pr.memory, pr.gh.head, "self-review")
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
const claimFacts = (pr: PullRequest, me: string): string[] => (isClaimedByAnother(pr, me) ? [`@${liveClaimerOf(pr)}'s agent is reviewing`] : [])
const claimedHeadline = (pr: PullRequest, me: string) => claimFacts(pr, me).join()
const askedHeadline = (pr: PullRequest, me: string) => ["asked you", ...claimFacts(pr, me)].join(" · ")

/** What a situation says on the row: the headline, the tone its first fact wears (R15), and the gate it speaks for. */
type Said = { headline: string; tone: Tone; gate: GateId | null }
type Situation = { holds: Holds; plate: Plate; press: Press; says: (pr: PullRequest, me: string) => Said }
const says = (headline: (pr: PullRequest, me: string) => string, tone: Tone, gate: GateId | null = null) => (pr: PullRequest, me: string): Said => ({ headline: headline(pr, me), tone, gate })
// A situation on Brian's own PR reads its Next — headline, tone and gate alike — off the row's one `nextsOf` (simplify, 2026-09-13).
const saysNext = (pr: PullRequest, me: string): Said => {
  const [nearest] = nextsOf(pr, me)
  return { headline: nearest.says(pr, me), tone: nearest.tone, gate: nearest.gate }
}

// Read top-down; the first situation that holds is the row. Order is the priority.
// The tone is the headline's source's (R15): an obligation on Brian warns, a failure is bad, a live lane ok, a Next its gate's.
export const SITUATIONS: Situation[] = [
  { holds: (pr) => isMuted(pr), plate: "muted", press: "unmute", says: says(() => "muted", "none") },
  { holds: (pr) => Boolean(pr.memory.pending), plate: "working", press: "stop", says: says(pendingHeadline, "warn") },
  // A worker's report the station could not read outranks what the worker does next — the quit, the wakes, the give-up — so the cause stays on the row until a report reads or Brian presses.
  { holds: wasRefused,   plate: "needsYou",   press: null,        says: says(refusedHeadline, "bad") },
  { holds: asksYou,      plate: "needsYou",   press: "answer",    says: says((pr) => `asks you · ${pr.memory.question?.text}`, "warn") },
  // A turn told to end — Stop, or a report's last words — says so from the press until the roster shows it ended, never the work it is ending.
  { holds: (pr) => isStopping(pr.memory), plate: "working", press: null, says: says(() => "stopping", "none") },
  { holds: isFixReleased, plate: "working",  press: null,        says: says(() => "Pushing · the fixer was told", "ok") },
  { holds: isSelfReviewing, plate: "working", press: "stop",      says: says(() => "self-review", "ok") },
  { holds: isFixing,     plate: "working",    press: "stop",      says: says(() => "fixing", "ok") },
  { holds: isWorking,    plate: "working",    press: "stop",      says: says(() => "reviewing", "ok") },
  { holds: isFixHeld,    plate: "needsYou",   press: "push",      says: says((pr) => heldHeadline("Fix ready", pr), "warn") },
  { holds: isReviewRedone, plate: "working", press: null,        says: says(() => "Reviewing again · the head moved", "ok") },
  { holds: isReviewSent, plate: "yours",      press: null,        says: says(() => "Review sent to the worker", "none") },
  { holds: hasDraftToPost, plate: "needsYou", press: "post",      says: says(draftHeadline, "warn") },
  { holds: hasDraft,     plate: "needsYou",   press: null,        says: says(draftHeadline, "warn") },
  { holds: gaveUpOnMineRefused, plate: "later",    press: null,   says: says(gaveUpHeadline(fixLane), "bad") },
  { holds: gaveUpOnMine, plate: "needsYou",   press: "fix",       says: says(gaveUpReason, "bad") },
  { holds: gaveUpOnTheirsRefused, plate: "later",  press: null, says: says(gaveUpHeadline(reviewLane), "bad") },
  { holds: gaveUpOnTheirs, plate: "needsYou", press: "review",    says: says(gaveUpReason, "bad") },
  { holds: isMutedByMe,  plate: "yours",      press: "unmute",    says: says(() => "muted · yours to finish", "none") },
  { holds: isMyDraft,    plate: "yourDrafts", press: null,        says: says(() => "draft", "none") },
  { holds: isLeftToYou,  plate: "needsYou",   press: "fix",       says: saysNext },
  { holds: hasFixLanded, plate: "landed",     press: null,        says: says((pr) => landedHeadline("Pushed", pr), "ok") },
  { holds: canLand,      plate: "yours",      press: "autoMerge", says: saysNext },
  { holds: hasSelfReviewLanded, plate: "landed", press: null,     says: says((pr) => landedHeadline("Ready", pr), "ok") },
  { holds: isMine.holds, plate: "yours",      press: null,        says: saysNext },
  { holds: hasReviewLanded, plate: "landed",  press: null,        says: says((pr) => landedHeadline("Reviewed", pr), "ok") },
  { holds: isMutedForMe, plate: "later",      press: "unmute",    says: says(() => "muted", "none") },
  { holds: isAskedOfMe,  plate: "needsYou",   press: "review",    says: says(askedHeadline, "warn", "review") },
  { holds: isRereviewDue, plate: "needsYou",  press: "review",    says: says(rereviewHeadline, "warn", "review") },
  { holds: isApprovedWithoutMe, plate: "later", press: null,      says: says(() => "approved without you", "none") },
  { holds: isAnotherAgentsToVolunteerFor, plate: "later", press: null, says: says(claimedHeadline, "none") },
  { holds: canVolunteer, plate: "volunteers", press: null,        says: says(() => "", "none") },
  { holds: () => true,   plate: "later",      press: null,        says: says(reviewSkipReason, "none") },
]

type Later = { group: LaterGroup; holds: Holds }
const LATER: Later[] = [
  { group: "muted",       holds: (pr) => isMuted(pr) },
  { group: "drafts",      holds: (pr) => pr.gh.isDraft },
  { group: "waiting",     holds: (pr) => pr.gh.requestedReviewers.length > 0 },
  { group: "with-author", holds: () => true },
]

const HOUR_MS = 3_600_000

const conversationOf = (session: Session | undefined): string | null => (session === undefined || session.offBoard === true ? null : session.id)
const heldOf = (pr: PullRequest, me: string, lane: LaneName): Held | null => {
  const { draft, landing, sessions } = pr.memory
  if (draft !== null && hasDraft(pr, me)) return { side: "review", conversation: conversationOf(sessions[lane]), heldFor: draft.heldFor, explains: draft.head }
  if (landing === null || !isFixHeld(pr, me)) return null
  return { side: "fix", conversation: conversationOf(sessions.fix), heldFor: landing.heldFor, explains: landing.stamp }
}

export const VERDICT_WORD: Readonly<Record<Verdict, string>> = { APPROVE: "approve", REQUEST_CHANGES: "request changes" }

export type Undecided = Omit<Row, "decision">

const listed = (words: readonly string[]): string => (words.length <= 1 ? words.join("") : `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`)

/** `The reviewer held it because CI has not finished at this head.` then `In its words: 19 checks still running at filing` — the criteria said once, the worker's own fact on its own line. */
const heldLines = (who: string, held: Held, why: string): string[] => {
  const reasons = listed(held.heldFor.map((criterion) => HELD_FOR[criterion]))
  const criteria = reasons === "" ? `${who} held it.` : `${who} held it because ${reasons}.`
  return why === "" ? [criteria] : [criteria, `In its words: ${why}`]
}

const workerOf = (row: Undecided, held: Held): string => {
  if (held.side === "fix") return "The fixer"
  return row.isReviewPublic ? "The reviewer" : "The self-reviewer"
}

const staleOf = (row: Undecided, held: Held): string | null => (held.explains === row.head ? null : `Explains ${short(held.explains)}, head is now ${short(row.head)}`)

/** The choice that leaves held work as it is: chosen until Brian picks another. */
export const WAIT_ID = "wait"
const LEAVE_IT: Readonly<Record<Held["side"], Choice>> = {
  review: { id: WAIT_ID, label: "Leave it held", consequence: "Nothing is posted; it stays here until you choose.", act: null },
  fix: { id: WAIT_ID, label: "Leave it held", consequence: "Nothing is pushed; it stays here until you choose.", act: null },
}

const reviewChoices = (row: Undecided, draft: Review, waits: boolean): Choice[] => {
  const now = waits ? " now" : ""
  const send: Choice = row.isReviewPublic
    ? { id: "post", label: `Post the review${now}`, consequence: `Posts ${VERDICT_WORD[draft.verdict]} at ${short(draft.head)} on GitHub, as drafted.`, act: { verb: VERB.post(row.number), doing: "Posting the review" } }
    : { id: "send-review", label: `Send to the worker${now}`, consequence: "The findings go to the author's worker; nothing reaches GitHub.", act: { verb: VERB.sendReview(row.number), doing: "Sending to the worker" } }
  const discard: Choice = { id: "discard", label: "Discard the draft", consequence: "Nothing is posted; the draft is gone.", act: { verb: VERB.discard(row.number), doing: "Discarding the draft" } }
  return [...(waits ? [LEAVE_IT.review] : []), send, discard]
}

const fixChoices = (row: Undecided, waits: boolean): Choice[] => [
  ...(waits ? [LEAVE_IT.fix] : []),
  { id: "push", label: waits ? "Push the fix now" : "Push the fix", consequence: `The fixer pushes its commits to ${row.branch}.`, act: { verb: VERB.push(row.number), doing: "Pushing the fix" } },
]

const QUESTION_OF: Readonly<Record<Held["side"], (row: Undecided, waits: boolean) => string>> = {
  review: (row, waits) => {
    if (waits) return "Leave the review held, or post it now?"
    return row.isReviewPublic ? "Post this review, or discard it?" : "Send this review to the worker, or discard it?"
  },
  fix: (_row, waits) => (waits ? "Leave the fix held, or push it now?" : "Push this fix?"),
}

const WAITING = "Nothing needed · you can step in"

const questionDecision = (row: Undecided, question: Question): Decision => ({
  eyebrow: "Your call · the worker asks",
  question: question.text,
  reasons: [],
  stale: null,
  choices: question.options.map((option, index) => ({ id: `option-${index}`, label: option.label, consequence: option.consequence, act: { verb: VERB.answer(row.number, option.label), doing: `Answering “${option.label}”` } })),
  conversation: row.session?.id ?? null,
  section: HELD_SECTION.ask,
})

const heldDecision = (row: Undecided, held: Held): Decision => {
  const waits = isOnlyWaiting(held.heldFor)
  const why = held.side === "review" ? row.draft?.why ?? "" : row.landing?.why ?? ""
  return {
    eyebrow: waits ? WAITING : `Your call · ${held.side} held`,
    question: QUESTION_OF[held.side](row, waits),
    reasons: heldLines(workerOf(row, held), held, why),
    stale: staleOf(row, held),
    choices: held.side === "review" && row.draft !== null ? reviewChoices(row, row.draft, waits) : fixChoices(row, waits),
    conversation: held.conversation,
    section: HELD_SECTION.why,
  }
}

/** The call a row puts on the desk: the worker's question, else the work it held; none where nothing waits on Brian. */
export const decisionOf = (row: Undecided): Decision | null => {
  if (row.question !== null) return questionDecision(row, row.question)
  return row.held === null ? null : heldDecision(row, row.held)
}

/** The checks at one head: how many passed, which failed, how many are still running or were skipped. */
export type Checks = { head: string; passed: number; failing: string[]; pending: number; skipped: number }
/** The monitor's last word on a PR's checks: read live at `at`, a read that failed at `at` with the last good moment, or none yet — a PR that keeps no conversation is not read, and its CI is the store's. */
export type ChecksReading =
  | { kind: "live"; checks: Checks; at: number }
  | { kind: "unavailable"; why: string; at: number; lastGoodAt: number | null }
  | { kind: "unread" }
/** What the desk's strip says of a PR beside its gates: the monitor's checks, and the merge and the queue off the store's own read. */
export type PrReading = { checks: ChecksReading; base: string; hasConflicts: boolean; queue: Queue }

/** What the page is drawn from. */
export type PrsDraw = {
  rows: Row[]
  /** Each open PR's reading, by its number. */
  readings: Readonly<Record<number, PrReading>>
  switches: Switches
  repository: string
  /** How old the GitHub read is, in ms; null before the first. */
  readAge: number | null
  /** GitHub asked us to rest until then. */
  restingUntil: number | null
}

export const rowOf = (bare: PullRequest, me: string, switches: Switches, now: number): Row => {
  const { gh, memory } = bare
  const pr = underMode(bare, switches.fixing)
  const situation = pick(SITUATIONS, pr, me)
  const said = situation.says(pr, me)
  const laterGroup = situation.plate === "later" ? pick(LATER, pr, me).group : null
  const mine = isMine.holds(pr, me)
  const route = routeOf(pr, me)
  const [nearest, ...later] = nextsOf(pr, me)
  const row: Undecided = {
    number: gh.number, title: gh.title, url: gh.url, author: gh.author, head: gh.head, branch: gh.headRef, base: gh.baseRef,
    isMine: mine, isDraft: gh.isDraft, isMuted: isMuted(pr), isStopping: isStopping(memory), landing: memory.landing,
    pending: memory.pending, waits: waitsOf(pr, me), actionError: memory.actionError,
    waitingHours: (now - gh.openedAt) / HOUR_MS,
    parent: pr.parent?.gh.number ?? null,
    stackedOn: pr.parent?.gh.number ?? null,
    alsoAsked: gh.requestedReviewers.filter((login) => login !== me),
    plate: situation.plate, laterGroup, press: situation.press,
    headline: said.headline, headlineTone: said.tone, headlineGate: said.gate,
    next: mine ? gateSentence(nearest, pr, me) : null, then: mine ? later.map((entry) => gateSentence(entry, pr, me)) : [],
    gates: gatesOf(gh, me),
    question: memory.question, draft: memory.draft, held: heldOf(pr, me, route.lane), reviewOnDesk: isDraftReleased(pr, me) ? null : reviewOnDeskOf(memory), isReviewPublic: route.isPublic, session: currentSession(memory), instruction: memory.instruction,
    whyNot: { fix: refusalsOf(fixLane, pr, me), review: refusalsOf(laneNamed(route.lane) ?? reviewLane, underMode(bare, switches.reviewing), me) },
    land: null,
  }
  return { ...row, decision: decisionOf(row) }
}
