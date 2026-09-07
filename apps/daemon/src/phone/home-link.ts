/**
 * The legacy home authority adapter over the shared outbound relay carrier
 * (relay-link.ts). Its `auth` and `code` frames remain byte-compatible with
 * existing Tend Mobile installations. Two things come down the carrier:
 *
 * - a REQUEST (`req`): a phone's page spoke plain HTTPS to the relay, which
 *   read it and framed it. The relay saw that request, and sees the answer.
 * - a PIPE (`pipe-open`): a phone opened a sealed line. Every chunk frame
 *   under the pipe's id is the phone's sealed bytes; the sealed door
 *   (sealed-door.ts) opens them with this home's key and answers through
 *   the same arm door — and the relay carries ciphertext it cannot read.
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
  type RelayLinkTimers,
} from "./relay-link"
import type { DaemonScope } from "../runtime/daemon-runtime"
import type { SealKey } from "./seal"

export { DEFAULT_RELAY_URL, type LinkSocket }
export const HOME_LINK_LADDER_MS = RELAY_LINK_LADDER_MS
export const HOME_LINK_SEND_CEILING_BYTES = RELAY_LINK_SEND_CEILING_BYTES
export const HOME_LINK_SEND_STALL_MS = RELAY_LINK_SEND_STALL_MS
export type HomeLinkTimers = RelayLinkTimers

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
  timers?: HomeLinkTimers
  now?: () => number
  report?: (message: string) => void
}): HomeLink => createLegacyHomeRelayLink(options)
