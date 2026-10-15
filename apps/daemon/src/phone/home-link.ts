
import {
  createRouteLink,
  DEFAULT_RELAY_URL,
  RELAY_LINK_LADDER_MS,
  type LinkSocket,
  type RelayLink,
  type RouteLinkOptions,
} from "./relay-link"

export { DEFAULT_RELAY_URL, type LinkSocket }
export const HOME_LINK_LADDER_MS = RELAY_LINK_LADDER_MS

export type HomeLink = RelayLink

export const createHomeLink = (options: Omit<RouteLinkOptions, "endpointKind">): HomeLink =>
  createRouteLink({ ...options, endpointKind: "home" })
