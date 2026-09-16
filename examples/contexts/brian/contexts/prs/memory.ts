// memory.ts — what only Tend knows about a PR: the shared memory over a drafted review, stamped by the head. Imports facts, lib/lanes.

import type { GitHubFacts, Head } from "./facts"
import { emptyMemory, type Memory as LaneMemory, type Outcome as LaneOutcome, type Switches as LaneSwitches } from "./lib/lanes/memory"

export type { Landed, Landing, Mode, Session, Stamp } from "./lib/lanes/memory"
export { currentSession, hasLandedAt, isHeldAt, presses, refused, remember } from "./lib/lanes/memory"
export { underMode } from "./lib/lanes/lane"

export type Verdict = "APPROVE" | "REQUEST_CHANGES" | "COMMENT"
/** The reviewer's verdict with its word on landing: `land` posts it as filed, else it waits as a draft and `why` says what held it. */
export type Review = { kind: "reviewed"; head: Head; summary: string; verdict: Verdict; findings: string[]; land: boolean; why: string }
/** A fix committed and not pushed: the fixer held it, and `why` says what for. Push tells it to push. */
export type Ready = { kind: "ready"; summary: string; why: string }

export type Report =
  | { kind: "pushed"; head: Head; summary: string; why: string }
  | Ready
  | Review
  | { kind: "question"; question: string }
  | { kind: "nothing"; reason: string }
  | { kind: "failed"; reason: string }

export type LaneName = "fix" | "review" | "nudge" | "cleanup"
export type Memory = LaneMemory<Review, LaneName>
export type Outcome = LaneOutcome<Review, LaneName>
export const EMPTY_MEMORY: Memory = emptyMemory()

export type PullRequest = { gh: GitHubFacts; memory: Memory; parent: PullRequest | null }

export type SwitchName = "fixing" | "reviewing"
export const SWITCHES: readonly SwitchName[] = ["fixing", "reviewing"]
export type Switches = LaneSwitches<SwitchName>

export const LANES: readonly LaneName[] = ["fix", "review", "nudge", "cleanup"]
/** Version 4 is the two-stop rail: a version 3 file's `ask` and `auto` read as `on`, and its `watch` and `wants` are dropped with the features. Version 3 keeps a session and a stamp per lane; a version 2 file's one session is filed under the lane that handled or was pressed for it (else `fix`), a stamp no lane claims under every lane, and its `nudgedAt` under the nudge lane. */
export const STATE = { name: "prs.json", version: 4, keyOf: Number, legacyLanes: LANES, legacyStamps: { nudgedAt: "nudge" } as const }
