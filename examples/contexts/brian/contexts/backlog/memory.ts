// memory.ts — what only Tend knows about a ticket: a session per lane, whether it is specced, a waiting proposal, a mute, a press. Imports sources/contract, lib/lanes.

import { emptyMemory, type Memory as LaneMemory, type Outcome as LaneOutcome, type Switches as LaneSwitches } from "./lib/lanes/memory"
import type { Draft, Patch, Ticket } from "./sources/contract"

export type { Mode, Session, Stamp, Ref as WornRef } from "./lib/lanes/memory"
export { currentSession, presses, remember } from "./lib/lanes/memory"

/** What a spec worker files: the spec that goes onto the ticket as a comment. The posted Spec card reads that comment. */
export type Spec = { kind: "spec"; body: string }

/** A write to the source that waits for Brian on the desk: a session under a lane in ask proposes, Post applies, Discard drops. One per ticket; `by` is the lane whose session proposed, told what became of it when the lane owns the session. */
export type Proposal = (
  | Spec
  | { kind: "comment"; id: string; text: string }
  | { kind: "create"; tickets: Draft[] }
  | { kind: "update"; id: string; patch: Patch }
) & { by?: LaneName }

/** A worker's last word. A question for Brian goes through `lib/asks`, never a report; `unclear` sends the ticket back to Spec with the builder's questions. */
export type Report =
  | Spec
  | { kind: "done"; summary: string; pr?: string }
  | { kind: "nothing"; reason: string }
  | { kind: "failed"; reason: string }
  | { kind: "unclear"; questions: string[] }

export type LaneName = "spec" | "start" | "cleanup"
export type Memory = LaneMemory<Proposal, LaneName>
export type Outcome = LaneOutcome<Proposal, LaneName>
export const EMPTY_MEMORY: Memory = emptyMemory()

export type Subject = { ticket: Ticket; memory: Memory }

export type SwitchName = "speccing" | "starting"
export const SWITCHES: readonly SwitchName[] = ["speccing", "starting"]
export type Switches = LaneSwitches<SwitchName>

/** A session's ref: what it is on. The ticket's, with its url; the owning context fills `target` when it opens the request. */
export type Ref = { kind: "ticket"; id: string; url?: string }

/** Version 2 remembers the refs a builder left on a ticket (its pull request); a version 1 file's tickets read back with none. */
export const STATE = { name: "backlog.json", version: 2, keyOf: String }
