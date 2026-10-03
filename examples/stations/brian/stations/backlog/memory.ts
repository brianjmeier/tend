
import { emptyMemory, NO_WORD, type Landing, type Memory as LaneMemory, type Outcome as LaneOutcome, type Switches as LaneSwitches } from "./lib/lanes/memory"
import type { Draft, Patch, Ticket } from "./sources/contract"
import type { Stacked } from "./stacks"

export type { Landed, Mode, Session, Stamp, Ref as WornRef } from "./lib/lanes/memory"
export { currentSession, hasLandedAt, heldWordOf, isHeldAt, NO_URL, presses, remember, wordOf } from "./lib/lanes/memory"

export type Spec = { kind: "spec"; body: string; land: boolean; why: string }

type Held = { why: string }

export type Write =
  | { kind: "comment"; id: string; text: string }
  | { kind: "create"; tickets: Draft[] }
  | { kind: "update"; id: string; patch: Patch }

export type Proposal = (Spec | (Write & Held)) & { by?: LaneName }

export type Report =
  | Spec
  | { kind: "done"; summary: string; pr?: string; why: string }
  | { kind: "ready"; summary: string; branch: string; why: string }
  | { kind: "nothing"; reason: string }
  | { kind: "failed"; reason: string }
  | { kind: "unclear"; questions: string[] }

export type LaneName = "spec" | "start" | "cleanup"
export type Memory = LaneMemory<Proposal, LaneName>
export type Outcome = LaneOutcome<Proposal, LaneName>
export const EMPTY_MEMORY: Memory = emptyMemory()

export type Subject = { ticket: Ticket; memory: Memory; conversation?: string; stacked?: readonly Stacked[] }

export type SwitchName = "speccing" | "starting"
export const SWITCHES: readonly SwitchName[] = ["speccing", "starting"]
export type Switches = LaneSwitches<SwitchName>

export type Ref = { kind: "ticket"; id: string; url?: string }

const UNSAID: Pick<Landing, "land" | "why"> = { land: NO_WORD.land, why: NO_WORD.why }
const proposalOf = (draft: unknown): Proposal => ({ ...UNSAID, ...(draft as Proposal) })

export const STATE = { name: "backlog.json", version: 3, keyOf: String, draftOf: proposalOf }
