import { readFile } from "node:fs/promises"
import { join } from "node:path"

export const DEFAULT_RELAY_URL = "wss://tend-door.tend-relay.workers.dev"
export const RETIRED_RELAY_ORIGIN = "wss://tend-relay.tend-relay.workers.dev"

const RELAY_ORIGIN_PATHS: readonly string[] = ["/", "/hosts"]
const LOOPBACK_RELAY_HOSTS: readonly string[] = ["localhost", "127.0.0.1", "[::1]"]

export const relayOriginOf = (text: string): string => {
  const refusal = "A relay is a WebSocket origin — wss://host, or ws:// on this computer."
  let url: URL
  try {
    url = new URL(text.trim())
  } catch {
    throw new Error(refusal)
  }
  const isWebSocket = url.protocol === "ws:" || url.protocol === "wss:"
  const carriesCredentials = url.username.length > 0 || url.password.length > 0
  const carriesQueryOrFragment = url.search.length > 0 || url.hash.length > 0
  const isOriginPath = RELAY_ORIGIN_PATHS.includes(url.pathname)
  const isPlainWebSocket = url.protocol === "ws:"
  const isLoopbackHost = LOOPBACK_RELAY_HOSTS.includes(url.hostname)
  if (!isWebSocket || carriesCredentials || carriesQueryOrFragment || !isOriginPath ||
      (isPlainWebSocket && !isLoopbackHost)) {
    throw new Error(refusal)
  }
  return `${url.protocol}//${url.host}`
}

export const configuredRelayOrigin = (text: string): string | undefined => {
  const origin = relayOriginOf(text)
  return origin === RETIRED_RELAY_ORIGIN ? undefined : origin
}

export const usableRelayOrigin = (text: string): string | undefined => {
  try {
    return configuredRelayOrigin(text)
  } catch {
    return undefined
  }
}

export const relayUrlForStateDirectory = async (
  stateDirectory: string,
  environment: Readonly<Record<string, string | undefined>>,
): Promise<string> => {
  const fromEnvironment = environment.TEND_RELAY_URL?.trim()
  if (fromEnvironment !== undefined && fromEnvironment.length > 0) {
    const origin = usableRelayOrigin(fromEnvironment)
    if (origin !== undefined) return origin
  }
  try {
    const fromFile = (
      await readFile(join(stateDirectory, "relay.url"), "utf8")
    ).trim()
    if (fromFile.length > 0) {
      const origin = usableRelayOrigin(fromFile)
      if (origin !== undefined) return origin
    }
  } catch {
  }
  return DEFAULT_RELAY_URL
}
