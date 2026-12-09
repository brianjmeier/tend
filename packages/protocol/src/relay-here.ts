import { text, union } from "./decode"

export const PHONE_RELAY_HERE_SETTING = "phone.relay-here"

export type RelayHere =
  | { readonly kind: "off" }
  | { readonly kind: "starting" }
  | { readonly kind: "listening"; readonly url: string }
  | { readonly kind: "stopped"; readonly why: string }

export const relayHere = union<RelayHere>({
  off: {},
  starting: {},
  listening: { url: text },
  stopped: { why: text },
})
