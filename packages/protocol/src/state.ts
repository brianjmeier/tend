import { at, isRecord, nullable, text, union, whole, type At } from "./decode"
import { AskId } from "./ids"
import { until, type Until } from "./landing"

export const COMPACTING = "compacting"

export type Revival = { readonly kind: "untried" } | { readonly kind: "refused"; readonly why: string }

export const revival = union<Revival>({ untried: {}, refused: { why: text } })

export type WorkState =
  | { readonly kind: "working"; readonly verb: string }
  | { readonly kind: "stalled"; readonly silentFor: number }
  | { readonly kind: "missed"; readonly owes: string; readonly owedTo: string | null; readonly failure: string; readonly at: At }
  | { readonly kind: "waitingOnYou"; readonly ask: AskId; readonly since: At }
  | { readonly kind: "waits"; readonly forStep: string }
  | { readonly kind: "idle" }
  | { readonly kind: "held"; readonly until: Until }
  | { readonly kind: "stoppedByDaemon"; readonly revival: Revival }
  | { readonly kind: "moving"; readonly to: string }
  | { readonly kind: "chooses"; readonly to: string }

export const workState = union<WorkState>({
  working: { verb: text },
  stalled: { silentFor: whole },
  missed: { owes: text, owedTo: nullable(text), failure: text, at },
  waitingOnYou: { ask: AskId, since: at },
  waits: { forStep: text },
  idle: {},
  held: { until },
  stoppedByDaemon: { revival },
  moving: { to: text },
  chooses: { to: text },
})

export const atRest = (state: WorkState): boolean => state.kind === "idle" || state.kind === "missed"

// Code that reads states from before stalls had a word, an older phone or a listener kept then, read a Tendy stalled owing its result as idle.
export const beforeStalls = (state: unknown): unknown => (isRecord(state) && state.kind === "missed" ? { kind: "idle" } : state)

export type LinkState =
  | { readonly kind: "connected" }
  | { readonly kind: "slow" }
  | { readonly kind: "devboxBusy" }
  | { readonly kind: "signedOut" }
  | { readonly kind: "updating" }
  | { readonly kind: "down"; readonly since: At }

export const linkState = union<LinkState>({
  connected: {},
  slow: {},
  devboxBusy: {},
  signedOut: {},
  updating: {},
  down: { since: at },
})

export const linkRuns = (link: LinkState): boolean => link.kind === "connected" || link.kind === "slow" || link.kind === "devboxBusy"

export type HoldLine = { readonly kind: "waiting"; readonly working: number } | { readonly kind: "held" }

export const holdLine = union<HoldLine>({ waiting: { working: whole }, held: {} })
