import { at, empty, external, fields, nullable, struct, tagged, text, unit, whole, type At } from "./decode"
import { AskId, RoleName } from "./ids"

export type WorkState =
  | { readonly kind: "working"; readonly verb: string }
  | { readonly kind: "stalled"; readonly silentFor: number }
  | { readonly kind: "waitingOnYou"; readonly ask: AskId; readonly since: At }
  | { readonly kind: "done"; readonly handedTo: RoleName | null }
  | { readonly kind: "waits"; readonly forStep: string }
  | { readonly kind: "idle" }
  | { readonly kind: "stoppedByDaemon" }

export const workState = tagged<WorkState>("state", {
  working: struct({ verb: text }),
  stalled: struct({ silentFor: whole }),
  waitingOnYou: struct({ ask: AskId, since: at }),
  done: struct({ handedTo: nullable(RoleName) }),
  waits: struct({ forStep: text }),
  idle: empty,
  stoppedByDaemon: empty,
})

export type LinkState =
  | { readonly kind: "connected" }
  | { readonly kind: "slow" }
  | { readonly kind: "devboxBusy" }
  | { readonly kind: "signedOut" }
  | { readonly kind: "updating" }
  | { readonly kind: "down"; readonly since: At }

export const linkState = tagged<LinkState>("link", {
  connected: empty,
  slow: empty,
  devboxBusy: empty,
  signedOut: empty,
  updating: empty,
  down: struct({ since: at }),
})

export const linkRuns = (link: LinkState): boolean => link.kind === "connected" || link.kind === "slow" || link.kind === "devboxBusy"

export type HoldLine = { readonly kind: "waiting"; readonly working: number } | { readonly kind: "held" }

export const holdLine = external<HoldLine>({ waiting: fields({ working: whole }), held: unit })
