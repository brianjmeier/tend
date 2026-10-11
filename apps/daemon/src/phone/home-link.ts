
import {
  createRouteLink,
  DEFAULT_RELAY_URL,
  RELAY_LINK_LADDER_MS,
  RELAY_LINK_SEND_CEILING_BYTES,
  RELAY_LINK_SEND_STALL_MS,
  type LinkSocket,
  type LegacyHomeLinkIdentity,
  type RelayLink,
  type RouteLinkOptions,
} from "./relay-link"

export { DEFAULT_RELAY_URL, type LinkSocket }
export { createLegacyHomeRelayLink, type LegacyHomeRelayLink } from "./relay-link"
export const HOME_LINK_LADDER_MS = RELAY_LINK_LADDER_MS
export const HOME_LINK_SEND_CEILING_BYTES = RELAY_LINK_SEND_CEILING_BYTES
export const HOME_LINK_SEND_STALL_MS = RELAY_LINK_SEND_STALL_MS

export type HomeIdentity = LegacyHomeLinkIdentity

export type HomeLink = RelayLink

export const createHomeLink = (options: Omit<RouteLinkOptions, "endpointKind">): HomeLink =>
  createRouteLink({ ...options, endpointKind: "home" })
