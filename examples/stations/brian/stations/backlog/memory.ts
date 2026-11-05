
import { emptyMemory, type Memory as LaneMemory, type Outcome as LaneOutcome, type Switches as LaneSwitches } from "./lib/lanes/memory"
import type { FiledAs } from "./lib/item-shapes"
import type { Draft, Patch, Ticket } from "./sources/contract"
import type { Stacked } from "./stacks"
import type { WaitsOn } from "./lib/lanes/parking"

export type { Landed, Mode, Session, Stamp, Ref as WornRef } from "./lib/lanes/memory"
export { currentSession, hasLandedAt, heldWordOf, isHeldAt, NO_URL, presses, remember, wordOf } from "./lib/lanes/memory"

export type Spec = { kind: "spec"; body: string; land: boolean; why: string }

export type Verdict = "pending" | "changes" | "approved" | "out-of-rounds"
export type SpecReview = { kind: "spec-review"; spec: Spec; round: number; verdict: Verdict; findings: readonly string[] }

type Held = { why: string }

export type Write =
  | { kind: "comment"; id: string; text: string }
  | { kind: "create"; tickets: Draft[] }
  | { kind: "update"; id: string; patch: Patch }

export type Proposal = (Spec | (Write & Held)) & { by?: LaneName }

export type Kept = Proposal | SpecReview
export const proposalOf = (held: Kept | null): Proposal | null => (held === null || held.kind === "spec-review" ? null : held)

export type Report = (
  | Spec
  | { kind: "done"; summary: string; pr?: string; why: string }
  | { kind: "ready"; summary: string; branch: string; why: string }
  | { kind: "nothing"; reason: string }
  | { kind: "failed"; reason: string }
  | { kind: "blocked"; reason: string; waitsOn: WaitsOn }
  | { kind: "unclear"; questions: string[] }
  | { kind: "reviewed"; verdict: "approved" | "changes"; findings: string[]; why: string }
) & { assignmentId?: string }

export type LaneName = "spec" | "spec-review" | "start" | "cleanup"
export type Memory = LaneMemory<Kept, LaneName>
export type Outcome = LaneOutcome<Kept, LaneName>
export const EMPTY_MEMORY: Memory = emptyMemory()

export type AskedQuestion = { readonly text: string; readonly options: readonly { readonly label: string; readonly consequence: string }[] }
export type Asked = { readonly session: string; readonly questions: readonly AskedQuestion[] }

export type Subject = { ticket: Ticket; memory: Memory; conversation?: string; asked?: Asked; stacked?: readonly Stacked[]; unarchived?: string; buildsOnceSpecced?: true; specStalled?: string; filedAs?: FiledAs; queued?: true }
export type Facts = Subject & { isSpecced: boolean }

export type SwitchName = "speccing" | "starting"
export const SWITCHES: readonly SwitchName[] = ["speccing", "starting"]
export type Switches = LaneSwitches<SwitchName>

export type Ref = { kind: "ticket"; id: string; url?: string }

export const STATE = { name: "backlog.json", version: 5, keyOf: String }
