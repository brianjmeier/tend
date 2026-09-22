/**
 * The legacy home authority adapter over the shared outbound relay carrier
 * (relay-link.ts). Its `auth` and `code` frames remain byte-compatible with
 * existing Tend Mobile installations. A PIPE (`pipe-open`) carries a phone's
 * sealed bytes under its own id. The sealed door opens them with this home's
 * key and answers through the arm door; the relay sees ciphertext only.
 * Plaintext request controls are not an application transport.
 */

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

/** Who this Mac is to the relay (phone-gateway.ts mints and keeps it). */
export type HomeIdentity = LegacyHomeLinkIdentity

export type HomeLink = LegacyHomeRelayLink

export const createHomeLink = (options: {
  scope: DaemonScope
  relayUrl?: string
  identity: HomeIdentity
  answer: (request: Request) => Promise<Response>
  /** This home's seal key; without one, a phone's pipe is closed unopened. */
  sealKey?: SealKey
  subtle?: SubtleCrypto
  dial?: (url: string) => LinkSocket
  timers?: Timers
  now?: () => number
  report?: (message: string) => void
  log?: RelayLinkLog
}): HomeLink => createLegacyHomeRelayLink(options)
