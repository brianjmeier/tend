// memory.ts — what only Tend knows about a ticket: the shared memory over a drafted brief, stamped by the ticket's last edit. Imports sources/contract, lib/lanes.

import { emptyMemory, type Memory as LaneMemory, type Outcome as LaneOutcome, type Stamp, type Switches as LaneSwitches } from "./lib/lanes/memory"
import type { Ticket } from "./sources/contract"

export type { Mode, Session, Stamp } from "./lib/lanes/memory"
export { currentSession, presses, remember } from "./lib/lanes/memory"

/** What a groom worker files: the brief that goes onto the ticket, and the findings only Brian should weigh. */
export type Brief = { kind: "brief"; stamp: Stamp; body: string; findings: string[] }

export type Report =
  | Brief
  | { kind: "done"; summary: string }
  | { kind: "question"; question: string }
  | { kind: "nothing"; reason: string }
  | { kind: "failed"; reason: string }

export type LaneName = "groom" | "start" | "cleanup"
export type Memory = LaneMemory<Brief, LaneName>
export type Outcome = LaneOutcome<Brief, LaneName>
export const EMPTY_MEMORY: Memory = emptyMemory()

export type Subject = { ticket: Ticket; memory: Memory }

export type SwitchName = "grooming" | "starting"
export const SWITCHES: readonly SwitchName[] = ["grooming", "starting"]
export type Switches = LaneSwitches<SwitchName>

export const STATE = { name: "backlog.json", version: 1, keyOf: String }
