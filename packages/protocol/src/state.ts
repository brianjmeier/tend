import { at, text, union, whole, type At } from "./decode"
import { AskId } from "./ids"
import { until, type Until } from "./landing"

export const COMPACTING = "compacting"

export type WorkState =
  | { readonly kind: "working"; readonly verb: string }
  | { readonly kind: "stalled"; readonly silentFor: number }
  | { readonly kind: "waitingOnYou"; readonly ask: AskId; readonly since: At }
  | { readonly kind: "waits"; readonly forStep: string }
  | { readonly kind: "idle" }
  | { readonly kind: "held"; readonly until: Until }
  | { readonly kind: "stoppedByDaemon" }
  | { readonly kind: "moving"; readonly to: string }
  | { readonly kind: "chooses"; readonly to: string }

export const workState = union<WorkState>({
  working: { verb: text },
  stalled: { silentFor: whole },
  waitingOnYou: { ask: AskId, since: at },
  waits: { forStep: text },
  idle: {},
  held: { until },
  stoppedByDaemon: {},
  moving: { to: text },
  chooses: { to: text },
})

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
