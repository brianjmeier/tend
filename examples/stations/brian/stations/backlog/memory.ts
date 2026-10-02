// memory.ts — what only Tend knows about a ticket: a session per lane, whether it is specced, a proposal waiting for Post, the worker's word on landing, a mute, a press. Imports sources/contract, lib/lanes.

import { emptyMemory, NO_WORD, type Landing, type Memory as LaneMemory, type Outcome as LaneOutcome, type Switches as LaneSwitches } from "./lib/lanes/memory"
import type { Draft, Patch, Ticket } from "./sources/contract"
import type { Stacked } from "./stacks"

export type { Landed, Mode, Session, Stamp, Ref as WornRef } from "./lib/lanes/memory"
export { currentSession, hasLandedAt, heldWordOf, isHeldAt, NO_URL, presses, remember, wordOf } from "./lib/lanes/memory"

/** What a spec worker files: the spec that goes onto the ticket as a comment, and its word on landing — `land` comments it, else it waits as a draft and `why` says what held it. The posted Spec card reads that comment. */
export type Spec = { kind: "spec"; body: string; land: boolean; why: string }

/** A write a worker held for Brian's eyes: `why` is its reason. */
type Held = { why: string }

/** A write to the source through the verbs: a comment, a ticket or several, an update. */
export type Write =
  | { kind: "comment"; id: string; text: string }
  | { kind: "create"; tickets: Draft[] }
  | { kind: "update"; id: string; patch: Patch }

/** A write that waits for Brian on the desk: a spec the worker held, or a write a session held (`hold` on the verb, with its why) — Post applies, Discard drops. One per ticket; `by` is the lane whose session proposed, told what became of it when the lane owns the session. */
export type Proposal = (Spec | (Write & Held)) & { by?: LaneName }

/** A worker's last word. A question for Brian goes through `lib/asks`, never a report; `unclear` sends the ticket back to Spec with the builder's questions. `done` is a build landed (the pull request is open); `ready` a build held (the branch pushed, the PR not opened) until Open. */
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

/** `conversation` is the spec conversation standing on the ticket, by its session id, when there is one; `stacked` the held writes waiting on it (stacks.ts), none where absent. */
export type Subject = { ticket: Ticket; memory: Memory; conversation?: string; stacked?: readonly Stacked[] }

export type SwitchName = "speccing" | "starting"
export const SWITCHES: readonly SwitchName[] = ["speccing", "starting"]
export type Switches = LaneSwitches<SwitchName>

/** A session's ref: what it is on. The ticket's, with its url; the owning station fills `target` when it opens the request. */
export type Ref = { kind: "ticket"; id: string; url?: string }

/** A proposal as an older file spelled it, before the worker said why it held: held, with no reason kept. */
const UNSAID: Pick<Landing, "land" | "why"> = { land: NO_WORD.land, why: NO_WORD.why }
const proposalOf = (draft: unknown): Proposal => ({ ...UNSAID, ...(draft as Proposal) })

/** Version 3 is the two-stop rail: a version 2 file's `ask` and `auto` switches read as `on`, its `wants` is dropped with Go, and a proposal of its reads as held with no reason. Version 2 remembers the refs a builder left on a ticket (its pull request); a version 1 file's tickets read back with none. */
export const STATE = { name: "backlog.json", version: 3, keyOf: String, draftOf: proposalOf }
