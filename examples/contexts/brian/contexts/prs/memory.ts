// memory.ts — what only Tend knows about a PR: the shared memory over a drafted review, stamped by the head. Imports facts, lib/lanes.

import type { GitHubFacts, Head } from "./facts"
import { emptyMemory, type Memory as LaneMemory, type Outcome as LaneOutcome, type Switches as LaneSwitches } from "./lib/lanes/memory"

export type { Mode, Session, Stamp } from "./lib/lanes/memory"
export { presses, refused, remember } from "./lib/lanes/memory"

export type Verdict = "APPROVE" | "REQUEST_CHANGES" | "COMMENT"
/** `needsBrian`: the reviewer thinks Brian should look before it is posted. */
export type Review = { kind: "reviewed"; head: Head; summary: string; verdict: Verdict; findings: string[]; needsBrian: boolean }

export type Report =
  | { kind: "pushed"; head: Head; summary: string }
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

export const STATE = { name: "prs.json", version: 2, keyOf: Number }
