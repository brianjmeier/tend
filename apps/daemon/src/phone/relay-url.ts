import { readFile } from "node:fs/promises"
import { join } from "node:path"

import { DEFAULT_RELAY_URL } from "./home-link"
import { isRetiredRelayOrigin, relayOriginOf } from "./relay-link"

export { isRetiredRelayOrigin, relayOriginOf }

export const relayUrlForStateDirectory = async (
  stateDirectory: string,
  environment: Readonly<Record<string, string | undefined>>,
): Promise<string> => {
  const fromEnvironment = environment.TEND_RELAY_URL?.trim()
  if (fromEnvironment !== undefined && fromEnvironment.length > 0) {
    const origin = relayOriginOf(fromEnvironment)
    if (!isRetiredRelayOrigin(origin)) return origin
  }
  try {
    const fromFile = (
      await readFile(join(stateDirectory, "relay.url"), "utf8")
    ).trim()
    if (fromFile.length > 0) {
      const origin = relayOriginOf(fromFile)
      if (!isRetiredRelayOrigin(origin)) return origin
    }
  } catch {
  }
  return DEFAULT_RELAY_URL
}
