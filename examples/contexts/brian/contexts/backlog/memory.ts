// memory.ts — what only Tend knows about a ticket: a session per lane, whether it is specced, a drafted spec, a mute, a press. Imports sources/contract, lib/lanes.

import { emptyMemory, type Memory as LaneMemory, type Outcome as LaneOutcome, type Switches as LaneSwitches } from "./lib/lanes/memory"
import type { Ticket } from "./sources/contract"

export type { Mode, Session, Stamp } from "./lib/lanes/memory"
export { currentSession, presses, remember } from "./lib/lanes/memory"

/** What a spec worker files: the spec that goes onto the ticket as a comment, and the findings only Brian should weigh. */
export type Spec = { kind: "spec"; body: string; findings: string[] }

/** A worker's last word. A question for Brian goes through `lib/asks`, never a report; `unclear` sends the ticket back to Spec with the builder's questions. */
export type Report =
  | Spec
  | { kind: "done"; summary: string; pr?: string }
  | { kind: "nothing"; reason: string }
  | { kind: "failed"; reason: string }
  | { kind: "unclear"; questions: string[] }

export type LaneName = "spec" | "start" | "cleanup"
export type Memory = LaneMemory<Spec, LaneName>
export type Outcome = LaneOutcome<Spec, LaneName>
export const EMPTY_MEMORY: Memory = emptyMemory()

export type Subject = { ticket: Ticket; memory: Memory }

export type SwitchName = "speccing" | "starting"
export const SWITCHES: readonly SwitchName[] = ["speccing", "starting"]
export type Switches = LaneSwitches<SwitchName>

/** A session's ref: what it is on. The ticket's, with its url; the owning context fills `target` when it opens the request. */
export type Ref = { kind: "ticket"; id: string; url?: string }

export const STATE = { name: "backlog.json", version: 1, keyOf: String }
