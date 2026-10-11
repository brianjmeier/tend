import { readFile } from "node:fs/promises"
import { join } from "node:path"

import { DEFAULT_RELAY_URL } from "./home-link"
import { relayOriginOf } from "./relay-link"

export { relayOriginOf }

export const relayUrlForStateDirectory = async (
  stateDirectory: string,
  environment: Readonly<Record<string, string | undefined>>,
): Promise<string> => {
  const fromEnvironment = environment.TEND_RELAY_URL?.trim()
  if (fromEnvironment !== undefined && fromEnvironment.length > 0) {
    return relayOriginOf(fromEnvironment)
  }
  try {
    const fromFile = (
      await readFile(join(stateDirectory, "relay.url"), "utf8")
    ).trim()
    if (fromFile.length > 0) return relayOriginOf(fromFile)
  } catch {
  }
  return DEFAULT_RELAY_URL
}
