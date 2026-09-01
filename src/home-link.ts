/**
 * The legacy home authority adapter over the shared outbound relay carrier.
 * Its `auth` and `code` frames remain byte-compatible with existing Tend
 * Mobile installations.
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

export { DEFAULT_RELAY_URL, type LinkSocket }
export const HOME_LINK_LADDER_MS = RELAY_LINK_LADDER_MS
export const HOME_LINK_SEND_CEILING_BYTES = RELAY_LINK_SEND_CEILING_BYTES
export const HOME_LINK_SEND_STALL_MS = RELAY_LINK_SEND_STALL_MS
export type HomeLinkTimers = RelayLinkTimers

/** Who this Mac is to the relay (phone-gateway.ts mints and keeps it). */
export type HomeIdentity = LegacyHomeLinkIdentity

export type HomeLink = LegacyHomeRelayLink

export const createHomeLink = (options: {
  relayUrl?: string
  identity: HomeIdentity
  answer: (request: Request) => Promise<Response>
  dial?: (url: string) => LinkSocket
  timers?: HomeLinkTimers
  now?: () => number
  report?: (message: string) => void
}): HomeLink => createLegacyHomeRelayLink(options)
