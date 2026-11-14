import { at, nullable, text, union, whole, type At } from "./decode"
import { AskId, RoleName } from "./ids"

export type WorkState =
  | { readonly kind: "working"; readonly verb: string }
  | { readonly kind: "stalled"; readonly silentFor: number }
  | { readonly kind: "waitingOnYou"; readonly ask: AskId; readonly since: At }
  | { readonly kind: "done"; readonly handedTo: RoleName | null }
  | { readonly kind: "waits"; readonly forStep: string }
  | { readonly kind: "idle" }
  | { readonly kind: "stoppedByDaemon" }

export const workState = union<WorkState>({
  working: { verb: text },
  stalled: { silentFor: whole },
  waitingOnYou: { ask: AskId, since: at },
  done: { handedTo: nullable(RoleName) },
  waits: { forStep: text },
  idle: {},
  stoppedByDaemon: {},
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
