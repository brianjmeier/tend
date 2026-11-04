import type { ReplyOutcome } from "./reply-outcome"

import type { GitHubFacts, Head } from "./facts"
import type { Step } from "./run-comment"
import type { DroppedAutoMerge } from "./auto-merge-drops"
import type { ScopeBlock } from "./workflow-scope"
import type { Filing } from "./filings"
import type { HeldFor } from "../landing-judgment"
import type { WaitsOn } from "../lanes/parking"
import { emptyMemory, type Memory as LaneMemory, type Outcome as LaneOutcome, type QuestionOption, type Switches as LaneSwitches } from "../lanes/memory"

export type { Landed, Mode, Question, QuestionOption, Session } from "../lanes/memory"
export type { HeldFor } from "../landing-judgment"
export { cardRefusalOf, currentSession, hasLandedAt, heldWordOf, isHeldAt, isReleasedAt, presses, refusalOf, remember, sessionsOf, wordOf } from "../lanes/memory"
export { underMode } from "../lanes/lane"

export type Verdict = "APPROVE" | "REQUEST_CHANGES"
export type Review = { kind: "reviewed"; head: Head; summary: string; verdict: Verdict; findings: string[]; land: boolean; heldFor: HeldFor[]; why: string; simplification?: string; round?: number; workerReply?: { id: string; text: string }; checked?: Step[] }
export type Committed = { kind: "committed"; head: Head; summary: string }
export type Escalated = { kind: "escalate"; tried: string; why: string }
/** A thread the second pass answers; the station posts it, opened with its outcome, after it pushes. */
export type HeldReply = { threadId: string; outcome: ReplyOutcome; body: string; resolve: boolean }
export type SecondPassFiled = { kind: "second-pass"; head: Head; summary: string; land: boolean; why: string; heldFor: HeldFor[]; replies: HeldReply[] }
export type Ready = { kind: "ready"; head: string; summary: string; heldFor: HeldFor[]; why: string }

export const OPTION_PRESSES = ["push", "approve", "request-changes", "mark-ready", "convert-to-draft", "guided"] as const
export type OptionPress = (typeof OPTION_PRESSES)[number]
export const FRESH_FIXER = "fresh-fixer"
export type Side = "author" | "reviewer"
export const SIDE_OF_LANE: Record<LaneName, Side | null> = { fix: "author", "second-pass": null, review: "reviewer", "self-review": "reviewer", revise: "author", verdict: "author", followups: "author", rebase: "author", requeue: null, nudge: null, rerequest: null, "held-reply": null, cleanup: null }
const newestOn = (memory: Memory, side: Side): string | null =>
  Object.entries(memory.sessions).flatMap(([lane, session]) => SIDE_OF_LANE[lane as LaneName] === side && session !== undefined ? [session] : []).sort((a, b) => b.lastActiveAt - a.lastActiveAt)[0]?.id ?? null
export const workersOf = (memory: Memory): { author: string | null; reviewer: string | null } => ({ author: newestOn(memory, "author"), reviewer: newestOn(memory, "reviewer") })
export const isOptionPress = (press: string): press is OptionPress => (OPTION_PRESSES as readonly string[]).includes(press)
export type Armed =
  | { kind: "nothing" }
  | { kind: "commit"; head: Head }
  | { kind: "review"; head: Head; summary: string; verdict: Verdict; findings: string[] }

export type Report = (
  | { kind: "pushed"; head: Head; summary: string; why: string }
  | Committed
  | Escalated
  | SecondPassFiled
  | Ready
  | Review
  | { kind: "question"; question: string; options: QuestionOption[]; prepared: Armed }
  | { kind: "nothing"; reason: string }
  | { kind: "failed"; reason: string }
  | { kind: "blocked"; reason: string; waitsOn: WaitsOn }
  | Ejection
  | Followups
) & { assignmentId?: string; phase?: "initial" | "continuation" }
export type Ejection = { kind: "ejection"; isFlaky: boolean; check: string; why: string }
/** One piece of work an approval asks for beyond its PR: a quick win is
 *  built now, anything else waits for Brian's spec conversation. */
export type Followup = { title: string; notes: string; isQuickWin: boolean }
export type Followups = { kind: "followups"; followups: Followup[] }

export type LaneName = "fix" | "second-pass" | "revise" | "review" | "self-review" | "verdict" | "followups" | "rebase" | "requeue" | "nudge" | "rerequest" | "held-reply" | "cleanup"
export type Memory = LaneMemory<Review, LaneName, HeldFor>
export type Outcome = LaneOutcome<Review, LaneName, HeldFor>
export const EMPTY_MEMORY: Memory = emptyMemory()
export const reviewOnDeskOf = (memory: Memory): Review | null => memory.draft ?? memory.kept

/** A fixer sent to Workers: it leaves once it rests, and the PR keeps who sent it and why. `left` marks the move that landed, so the PR says where its Worker is. */
export type SecondPassHandoff = { kind: "committed"; head: Head; summary: string } | { kind: "escalate"; tried: string; why: string }
export type SecondPass = { assignmentId: string; head: Head; handoff: SecondPassHandoff; at: number }

export type Departure = { sessionId: string; by: "person" | "fixer" | "station"; reason: string | null; left?: boolean }

export type Rung = "retry" | "self-review" | "mark-ready" | "skip-bot" | "start-fixer" | "ask-holder" | "fresh-checkout" | "clear-promotion" | "request-review-by-rule" | "ask"
/** The question the PR is on: one per stall reason, shared by every PR stalled for it, and the earlier questions it replaced, whose answers still count. */
export type LadderAsk = { id: string; head: Head; at: number; why: string; answer: string | null; replaces: readonly string[] }
/** The session holding the PR's lease that the ladder asked when it lets go, and since when it held the lease: one ask per holder and lease, whatever the head. */
export type HolderAsk = { holder: string; since: string }
/** What the unblock ladder remembers of a PR of Brian's: when it went quiet and stalled at this head, the rungs tried, the question it is on, the lease holder it asked, and Brian's park. */
export type Ladder = { head: Head; quietSince: number | null; stalledSince: number | null; tried: readonly { rung: Rung; at: number }[]; asked: LadderAsk | null; holderAsked: HolderAsk | null; parkedUntil: number | null }
export const NO_LADDER: Ladder = { head: "", quietSince: null, stalledSince: null, tried: [], asked: null, holderAsked: null, parkedUntil: null }
/** The ladder's memory, the working hours since the head its deadlines are measured on, and who Brian's reviewer rule asks to review this PR. */
export type Climb = { ladder: Ladder; reviewWaitedHours: number; reviewWindowHours: number; reviewersByRule: readonly string[] }
export const REVIEW_WINDOW_HOURS = 24
export const NO_CLIMB: Climb = { ladder: NO_LADDER, reviewWaitedHours: 0, reviewWindowHours: REVIEW_WINDOW_HOURS, reviewersByRule: [] }

/** A PR's run of bot-only fix rounds, read from its ledger: how many, the limit, whether the fixer is paused on bot findings until Brian chooses, the findings credited at this head or dismissed, and its standing rulings. */
export type BotRounds = { count: number; limit: number; isPaused: boolean; credited: readonly string[]; dismissed: readonly string[]; rulings: readonly string[] }
export const NO_BOT_ROUNDS: BotRounds = { count: 0, limit: 3, isPaused: false, credited: [], dismissed: [], rulings: [] }

export type PullRequest = { gh: GitHubFacts; memory: Memory; secondPass: SecondPass | null; parent: PullRequest | null; providerWallUntil: number; filings: readonly Filing[]; droppedAutoMerge: DroppedAutoMerge | null; workflowScope: ScopeBlock | null; heldElsewhere: HeldElsewhere | null; lease: PrLease | null; gates: readonly Gate[]; climb: Climb; botRounds: BotRounds; readAt?: number }

import type { Gate, HeldElsewhere, Holder } from "../pr-leases"
import type { LeaseAsk } from "../pr-keeper"
import type { ChainMark, RuleLine } from "../merge-rules"
import type { LeaseCandidate } from "./lease-targets"
export type PrLease = { rules: readonly RuleLine[]; notice: string | null; holder: Holder | null; asks: readonly LeaseAsk[]; idleSince: string | null; chain: ChainMark | "none"; sessions: readonly LeaseCandidate[] }

export { PR_BOARD } from "./view-presentation"
export const CHECKS_SHAPE = "pr-checks"
export const HELD_SECTION = { where: "held-where", changed: "held-changed", comparison: "held-comparison", why: "held-why", ask: "held-ask" } as const
export type HeldSection = (typeof HELD_SECTION)[keyof typeof HELD_SECTION]

export type SwitchName = "fixing" | "reviewing"
export const SWITCHES: readonly SwitchName[] = ["fixing", "reviewing"]
export type Switches = LaneSwitches<SwitchName>

export const STATE = { name: "prs.json", version: 5, keyOf: Number }
