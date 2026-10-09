
import type { GitHubFacts, Head } from "./facts"
import type { HeldFor } from "./lib/landing-judgment"
import { emptyMemory, NO_WORD, type Memory as LaneMemory, type Outcome as LaneOutcome, type QuestionOption, type Switches as LaneSwitches } from "./lib/lanes/memory"

export type { Landed, Mode, Question, QuestionOption, Session } from "./lib/lanes/memory"
export type { HeldFor } from "./lib/landing-judgment"
export { currentSession, hasLandedAt, heldWordOf, isHeldAt, isReleasedAt, presses, refusalOf, remember, sessionsOf, wordOf } from "./lib/lanes/memory"
export { underMode } from "./lib/lanes/lane"

export type Verdict = "APPROVE" | "REQUEST_CHANGES"
export type Review = { kind: "reviewed"; head: Head; summary: string; verdict: Verdict; findings: string[]; land: boolean; heldFor: HeldFor[]; why: string; simplification?: string }
export type Ready = { kind: "ready"; head: string; summary: string; heldFor: HeldFor[]; why: string }

export const OPTION_PRESSES = ["push", "approve", "request-changes", "mark-ready", "convert-to-draft", "guided"] as const
export type OptionPress = (typeof OPTION_PRESSES)[number]
export const isOptionPress = (press: string): press is OptionPress => (OPTION_PRESSES as readonly string[]).includes(press)
export type Armed =
  | { kind: "nothing" }
  | { kind: "commit"; head: Head }
  | { kind: "review"; head: Head; summary: string; verdict: Verdict; findings: string[] }

export type Report =
  | { kind: "pushed"; head: Head; summary: string; why: string }
  | Ready
  | Review
  | { kind: "question"; question: string; options: QuestionOption[]; prepared: Armed }
  | { kind: "nothing"; reason: string }
  | { kind: "failed"; reason: string }

export type LaneName = "fix" | "review" | "self-review" | "nudge" | "rerequest" | "held-reply" | "cleanup"
export type Memory = LaneMemory<Review, LaneName, HeldFor>
export type Outcome = LaneOutcome<Review, LaneName, HeldFor>
export const EMPTY_MEMORY: Memory = emptyMemory()
export const reviewOnDeskOf = (memory: Memory): Review | null => memory.draft ?? memory.kept

/** A fixer on its way to Workers: it leaves once it rests, and the PR keeps who sent it and why. */
export type Departure = { sessionId: string; by: "person" | "fixer"; reason: string | null; leftAt: number | null }

export type PullRequest = { gh: GitHubFacts; memory: Memory; parent: PullRequest | null; readAt?: number }

export const PR_BOARD = "pr"
export const CHECKS_SHAPE = "pr-checks"
export const HELD_SECTION = { where: "held-where", changed: "held-changed", comparison: "held-comparison", why: "held-why", ask: "held-ask" } as const
export type HeldSection = (typeof HELD_SECTION)[keyof typeof HELD_SECTION]

export type SwitchName = "fixing" | "reviewing"
export const SWITCHES: readonly SwitchName[] = ["fixing", "reviewing"]
export type Switches = LaneSwitches<SwitchName>

const LANES: readonly LaneName[] = ["fix", "review", "self-review", "nudge", "rerequest", "held-reply", "cleanup"]
const reviewOf = (draft: unknown): Review => ({ ...NO_WORD, heldFor: [], ...(draft as Omit<Review, "heldFor">) })

export const STATE = { name: "prs.json", version: 4, keyOf: Number, legacyLanes: LANES, legacyStamps: { nudgedAt: "nudge" } as const, draftOf: reviewOf }
