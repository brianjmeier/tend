// view.ts — a PR's situation, and the one record the page draws from it. Imports facts, memory, rules, lanes.

import { short, threadsAwaitingAuthor, type GitHubFacts, type Head } from "./facts"
import { fixLane, reviewLane } from "./lanes"
import type { Mode, PullRequest, Review, Session, Switches } from "./memory"
import { doesOweFix, hasGivenUp, isAsked, isCiGreenToReview, isMine, isMuted, isNotReviewedAtHead, isOpen, isReviewWanted, isRunning, leadingRefusal, refusals, type Holds } from "./rules"

export type Plate = "needsYou" | "working" | "yours" | "volunteers" | "later" | "yourDrafts" | "muted"
export type LaterGroup = "waiting" | "with-author" | "drafts" | "muted"
export type Tone = "bad" | "warn" | "ok" | "none"
export type Press = "fix" | "review" | "answer" | "post" | "autoMerge" | "stop" | "unmute" | null
export type GateId = "ci" | "review" | "rebase" | "land"
export type Gate = { id: GateId; tone: Tone; facts: string[] }

export type Row = {
  number: number; title: string; url: string; author: string; head: Head; branch: string; base: string
  isMine: boolean; isDraft: boolean; isMuted: boolean
  pending?: "fix" | "review" | null
  actionError?: string | null
  waitingHours: number
  parent: number | null
  alsoAsked: string[]
  plate: Plate; laterGroup: LaterGroup | null
  headline: string
  /** The headline's first fact wears its source's tone (R15): a gate's Next in the gate's tone, an obligation warn, a failure bad, a live lane ok, the rest none. */
  headlineTone: Tone
  press: Press
  next: string | null; then: string[]
  gates: Gate[]
  question: string | null; draft: Review | null; session: Session | null; instruction: string | null
  /** What would still refuse the lane after a press: empty where Fix or Review starts something. */
  whyNot: { fix: string[]; review: string[] }
}

const wasDequeued = (gh: GitHubFacts) => gh.dequeuedReason !== null
const isReadyToLand = (gh: GitHubFacts) => gh.isApproved && gh.isCiGreen && !gh.hasConflicts && !wasDequeued(gh)
const isLanding = (gh: GitHubFacts) => gh.isQueued || gh.isAutoMergeOn
const hasReviewedAnOlderHead = (gh: GitHubFacts) => gh.myLastReviewAt !== null && gh.myLastReviewAt !== gh.head

type OnFacts = (gh: GitHubFacts, me: string) => boolean
const always: OnFacts = () => true

// Every table below ends with an `always` entry, so picking from it is total.
const pick = <T extends { holds: OnFacts }>(table: T[], gh: GitHubFacts, me: string): T => table.find((entry) => entry.holds(gh, me)) ?? table[table.length - 1]!
const pickAll = <T extends { holds: OnFacts }>(table: T[], gh: GitHubFacts, me: string): T[] => table.filter((entry) => entry.holds(gh, me))

type GateRule = { tone: Tone; holds: OnFacts; says: (gh: GitHubFacts, me: string) => string }
const gate = (tone: Tone, holds: OnFacts, says: GateRule["says"]): GateRule => ({ tone, holds, says })
const threadsWord = (gh: GitHubFacts, me: string) => `${threadsAwaitingAuthor(gh, me).length} threads await you`
const asksWord = (gh: GitHubFacts) => `asked ${gh.requestedReviewers.map((login) => `@${login}`).join(", ")}`
const CI: GateRule[] = [
  gate("bad", (gh) => gh.isCiFailing, () => "✕ failing"),
  gate("ok", (gh) => gh.isCiGreen, () => "✓ green"),
  gate("warn", always, () => "running"),
]
const REVIEW: GateRule[] = [
  gate("bad", (gh) => gh.hasChangesRequested, () => "changes requested"),
  gate("bad", (gh, me) => threadsAwaitingAuthor(gh, me).length > 0, threadsWord),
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

// Each Next wears the tone of the gate it comes from (R15); a landing sentence is ok — the PR is going.
// A Next holds on GitHub's facts alone but says itself over the PR: a rebase names the parent PR the page knows, not its branch (R16).
type Next = { tone: Tone; holds: OnFacts; says: (pr: PullRequest, me: string) => string }
const ontoWord = (pr: PullRequest) => (pr.parent === null ? pr.gh.baseRef : `#${pr.parent.gh.number}`)
const NEXT: Next[] = [
  { tone: "bad",  holds: wasDequeued,                                  says: (pr) => `dropped from the merge queue — ${pr.gh.dequeuedReason}` },
  { tone: "bad",  holds: (gh) => gh.hasConflicts,                      says: (pr) => `rebase onto ${ontoWord(pr)} — conflict` },
  { tone: "bad",  holds: (gh) => gh.isCiFailing,                       says: () => "make CI green" },
  { tone: "bad",  holds: (gh) => gh.hasChangesRequested,               says: () => "address the change request" },
  { tone: "bad",  holds: (gh, me) => threadsAwaitingAuthor(gh, me).length > 0, says: (pr, me) => `answer ${threadsAwaitingAuthor(pr.gh, me).length} review threads` },
  { tone: "warn", holds: (gh) => !gh.isApproved,                       says: () => "waiting for approval" },
]
const LANDING: Next[] = [
  { tone: "ok",   holds: (gh) => gh.isQueued,                          says: () => "in the merge queue" },
  { tone: "ok",   holds: (gh) => gh.isAutoMergeOn,                     says: () => "auto merge on — lands when the gates pass" },
  { tone: "ok",   holds: always,                                       says: () => "ready — turn auto merge on" },
]
// Every failing gate in order; the first is the Next, the rest the desk's "then" clause — never empty, the landing sentence stands last.
const nextsOf = (pr: PullRequest, me: string): [Next, ...Next[]] => {
  const [first, ...rest] = pickAll(NEXT, pr.gh, me)
  return first === undefined ? [pick(LANDING, pr.gh, me)] : [first, ...rest]
}

const asksYou: Holds        = (pr) => pr.memory.question !== null
const hasDraft: Holds       = (pr) => pr.memory.draft !== null
const isWorking: Holds      = (pr) => isRunning(pr.memory.session)
const isMutedByMe: Holds    = (pr, me) => isMine.holds(pr, me) && isMuted(pr)
const isMutedForMe: Holds   = (pr, me) => !isMine.holds(pr, me) && isMuted(pr)
const isMyDraft: Holds      = (pr, me) => isMine.holds(pr, me) && pr.gh.isDraft
const gaveUpOnMine: Holds   = (pr, me) => isMine.holds(pr, me) && hasGivenUp(pr)
const gaveUpOnTheirs: Holds = (pr, me) => !isMine.holds(pr, me) && hasGivenUp(pr)
const isLeftToYou: Holds    = (pr, me) => isMine.holds(pr, me) && doesOweFix.holds(pr, me) && !pr.memory.pressed && pr.memory.mode === "off"
const canLand: Holds        = (pr, me) => isMine.holds(pr, me) && isReadyToLand(pr.gh) && !isLanding(pr.gh)
const isTheirsToReview: Holds = (pr, me) => !isMine.holds(pr, me) && isOpen.holds(pr, me) && isNotReviewedAtHead.holds(pr, me)
const isAskedOfMe: Holds    = (pr, me) => isTheirsToReview(pr, me) && isAsked(pr, me)
const isRereviewDue: Holds  = (pr, me) => isTheirsToReview(pr, me) && hasReviewedAnOlderHead(pr.gh) && pr.gh.approvalsShort > 0
const isApprovedWithoutMe: Holds = (pr, me) => isTheirsToReview(pr, me) && hasReviewedAnOlderHead(pr.gh) && pr.gh.isApproved
const canVolunteer: Holds   = (pr, me) => isTheirsToReview(pr, me) && isCiGreenToReview.holds(pr, me) && isReviewWanted.holds(pr, me)

const draftHeadline = (draft: Review | null) => draft === null ? "" : `draft · ${draft.verdict.toLowerCase().replace("_", " ")} · ${draft.findings.length} findings`
const reviewSkipReason = (pr: PullRequest, me: string) => leadingRefusal(reviewLane.rules, pr, me).reason
const rereviewHeadline = (gh: GitHubFacts) => `re-review due · you reviewed ${short(gh.myLastReviewAt!)} · head moved`

// A situation on Brian's own PR reads its Next — headline and tone alike — off the row's one `nextsOf` (simplify, 2026-09-13): `next` stands for both.
type Situation = { holds: Holds; plate: Plate; press: Press; headline: ((pr: PullRequest, me: string) => string) | "next"; tone: Tone | "next" }
const pickBy = <T extends { holds: Holds }>(table: T[], pr: PullRequest, me: string): T => table.find((entry) => entry.holds(pr, me)) ?? table[table.length - 1]!

// Read top-down; the first situation that holds is the row. Order is the priority.
// The tone is the headline's source's (R15): an obligation on Brian warns, a failure is bad, a live lane ok, a Next its gate's.
export const SITUATIONS: Situation[] = [
  { holds: (pr) => isMuted(pr), plate: "muted", press: "unmute", headline: () => "muted", tone: "none" },
  { holds: (pr) => Boolean(pr.memory.pending), plate: "working", press: "stop", headline: () => "Pending", tone: "warn" },
  { holds: asksYou,      plate: "needsYou",   press: "answer",    headline: (pr) => `asks you · ${pr.memory.question}`,                    tone: "warn" },
  { holds: isWorking,    plate: "working",    press: "stop",      headline: (pr, me) => (isMine.holds(pr, me) ? "fixing" : "reviewing"), tone: "ok" },
  { holds: hasDraft,     plate: "needsYou",   press: "post",      headline: (pr) => draftHeadline(pr.memory.draft),                     tone: "warn" },
  { holds: gaveUpOnMine, plate: "needsYou",   press: "fix",       headline: () => "failed twice at this head",                           tone: "bad" },
  { holds: gaveUpOnTheirs, plate: "needsYou", press: "review",    headline: () => "failed twice at this head",                           tone: "bad" },
  { holds: isMutedByMe,  plate: "yours",      press: "unmute",    headline: () => "muted · yours to finish",                             tone: "none" },
  { holds: isMyDraft,    plate: "yourDrafts",      press: null,        headline: () => "draft",                                               tone: "none" },
  { holds: isLeftToYou,  plate: "needsYou",   press: "fix",       headline: "next",                                                     tone: "next" },
  { holds: canLand,      plate: "yours",      press: "autoMerge", headline: "next",                                                     tone: "next" },
  { holds: isMine.holds, plate: "yours",      press: null,        headline: "next",                                                     tone: "next" },
  { holds: isMutedForMe, plate: "later",      press: "unmute",    headline: () => "muted",                                               tone: "none" },
  { holds: isAskedOfMe,  plate: "needsYou",   press: "review",    headline: () => "asked you",                                           tone: "warn" },
  { holds: isRereviewDue, plate: "needsYou",  press: "review",    headline: (pr) => rereviewHeadline(pr.gh),                            tone: "warn" },
  { holds: isApprovedWithoutMe, plate: "later", press: null,      headline: () => "approved without you",                                tone: "none" },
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

const underMode = (pr: PullRequest, mode: Mode): PullRequest => ({ ...pr, memory: { ...pr.memory, mode } })

const HOUR_MS = 3_600_000

export const rowOf = (bare: PullRequest, me: string, switches: Switches, now: number): Row => {
  const { gh, memory } = bare
  const pr = underMode(bare, switches.fixing)
  const situation = pickBy(SITUATIONS, pr, me)
  const laterGroup = situation.plate === "later" ? pickBy(LATER, pr, me).group : null
  const mine = isMine.holds(pr, me)
  const [nearest, ...later] = nextsOf(pr, me)
  return {
    number: gh.number, title: gh.title, url: gh.url, author: gh.author, head: gh.head, branch: gh.headRef, base: gh.baseRef,
    isMine: mine, isDraft: gh.isDraft, isMuted: isMuted(pr),
    pending: memory.pending, actionError: memory.actionError,
    waitingHours: (now - gh.openedAt) / HOUR_MS,
    parent: pr.parent?.gh.number ?? null,
    alsoAsked: gh.requestedReviewers.filter((login) => login !== me),
    plate: situation.plate, laterGroup, press: situation.press,
    headline: situation.headline === "next" ? nearest.says(pr, me) : situation.headline(pr, me),
    headlineTone: situation.tone === "next" ? nearest.tone : situation.tone,
    next: mine ? nearest.says(pr, me) : null, then: mine ? later.map((entry) => entry.says(pr, me)) : [],
    gates: gatesOf(gh, me),
    question: memory.question, draft: memory.draft, session: memory.session, instruction: memory.instruction,
    whyNot: {
      fix: refusals(fixLane.rules, pressed(pr), me).map((rule) => rule.reason),
      review: refusals(reviewLane.rules, pressed(underMode(bare, switches.reviewing)), me).map((rule) => rule.reason),
    },
  }
}

// The refusals that stand once Brian has pressed — GitHub's, never the switch's or a head stamp's — so a verb is offered only where a press starts something (ui-smells, found in the code).
const pressed = (pr: PullRequest): PullRequest => ({ ...pr, memory: { ...pr.memory, pressed: true } })
