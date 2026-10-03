
import {
  createLegacyHomeRelayLink,
  DEFAULT_RELAY_URL,
  RELAY_LINK_LADDER_MS,
  RELAY_LINK_SEND_CEILING_BYTES,
  RELAY_LINK_SEND_STALL_MS,
  type LinkSocket,
  type LegacyHomeLinkIdentity,
  type LegacyHomeRelayLink,
  type RelayLinkLog,
} from "./relay-link"
import type { DaemonScope } from "../runtime/daemon-runtime"
import type { Timers } from "../runtime/timers"
import type { SealKey } from "./seal"

export { DEFAULT_RELAY_URL, type LinkSocket }
export const HOME_LINK_LADDER_MS = RELAY_LINK_LADDER_MS
export const HOME_LINK_SEND_CEILING_BYTES = RELAY_LINK_SEND_CEILING_BYTES
export const HOME_LINK_SEND_STALL_MS = RELAY_LINK_SEND_STALL_MS

export type HomeIdentity = LegacyHomeLinkIdentity

export type HomeLink = LegacyHomeRelayLink

export const createHomeLink = (options: {
  scope: DaemonScope
  relayUrl?: string
  identity: HomeIdentity
  answer: (request: Request) => Promise<Response>
  sealKey?: SealKey
  subtle?: SubtleCrypto
  dial?: (url: string) => LinkSocket
  timers?: Timers
  now?: () => number
  report?: (message: string) => void
  log?: RelayLinkLog
}): HomeLink => createLegacyHomeRelayLink(options)
