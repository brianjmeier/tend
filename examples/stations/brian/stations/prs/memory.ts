// memory.ts — what only Tend knows about a PR: the shared memory over a drafted review, stamped by the head. Imports facts, lib/lanes.

import type { GitHubFacts, Head } from "./facts"
import type { HeldFor } from "./lib/landing-judgment"
import { emptyMemory, NO_WORD, type Memory as LaneMemory, type Outcome as LaneOutcome, type QuestionOption, type Switches as LaneSwitches } from "./lib/lanes/memory"

export type { Landed, Mode, Question, QuestionOption, Session } from "./lib/lanes/memory"
export type { HeldFor } from "./lib/landing-judgment"
export { currentSession, hasLandedAt, heldWordOf, isHeldAt, isReleasedAt, presses, refusalOf, remember, sessionsOf, wordOf } from "./lib/lanes/memory"
export { underMode } from "./lib/lanes/lane"

export type Verdict = "APPROVE" | "REQUEST_CHANGES"
/** The reviewer's verdict with its word on landing: `land` posts it as filed, else it waits as a draft, `heldFor` names the landing criteria that held it (empty when it landed) and `why` says the fact. */
export type Review = { kind: "reviewed"; head: Head; summary: string; verdict: Verdict; findings: string[]; land: boolean; heldFor: HeldFor[]; why: string; simplification?: string }
/** A fix committed and not pushed: the fixer held it for `heldFor`, and `why` says the fact. Push tells it to push. */
export type Ready = { kind: "ready"; summary: string; heldFor: HeldFor[]; why: string }

export type Report =
  | { kind: "pushed"; head: Head; summary: string; why: string }
  | Ready
  | Review
  | { kind: "question"; question: string; options: QuestionOption[] }
  | { kind: "nothing"; reason: string }
  | { kind: "failed"; reason: string }

export type LaneName = "fix" | "review" | "self-review" | "nudge" | "held-reply" | "cleanup"
export type Memory = LaneMemory<Review, LaneName, HeldFor>
export type Outcome = LaneOutcome<Review, LaneName, HeldFor>
export const EMPTY_MEMORY: Memory = emptyMemory()
/** The review a person reads on the PR's desk: a held draft, else a self-review that landed. */
export const reviewOnDeskOf = (memory: Memory): Review | null => memory.draft ?? memory.kept

export type PullRequest = { gh: GitHubFacts; memory: Memory; parent: PullRequest | null; readAt?: number }

/** The board every PR conversation holds its drawing and widgets on, and the checks widget's shape on it. */
export const PR_BOARD = "pr"
export const CHECKS_SHAPE = "pr-checks"
/** The checks widget at its largest: the card a held PR's conversations carry, as wide as a board section. */
export const HELD_SIZE = { w: 720, h: 228 }
/** The ids of a hold's four sections on that board — each section's group and its caption's shape; on a question, `ask` stands where `why` does. */
export const HELD_SECTION = { where: "held-where", changed: "held-changed", comparison: "held-comparison", why: "held-why", ask: "held-ask" } as const
export type HeldSection = (typeof HELD_SECTION)[keyof typeof HELD_SECTION]

export type SwitchName = "fixing" | "reviewing"
export const SWITCHES: readonly SwitchName[] = ["fixing", "reviewing"]
export type Switches = LaneSwitches<SwitchName>

const LANES: readonly LaneName[] = ["fix", "review", "self-review", "nudge", "held-reply", "cleanup"]
/** A drafted review as an older file spelled it, before the reviewer said whether it lands and why, or named what held it: held, with no reason or criterion kept. */
const reviewOf = (draft: unknown): Review => ({ ...NO_WORD, heldFor: [], ...(draft as Omit<Review, "heldFor">) })

/** Version 4 is the two-stop rail: a version 3 file's `ask` and `auto` read as `on`, its `watch` and `wants` are dropped with the features, and a drafted review of its reads as held with no reason. Version 3 keeps a session and a stamp per lane; a version 2 file's one session is filed under the lane that handled or was pressed for it (else `fix`), a stamp no lane claims under every lane, and its `nudgedAt` under the nudge lane. */
export const STATE = { name: "prs.json", version: 4, keyOf: Number, legacyLanes: LANES, legacyStamps: { nudgedAt: "nudge" } as const, draftOf: reviewOf }
