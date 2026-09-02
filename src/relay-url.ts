import { readFile } from "node:fs/promises"
import { join } from "node:path"

import { DEFAULT_RELAY_URL } from "./home-link"

/** One relay choice for every local and remote process. */
export const relayUrlForStateDirectory = async (
  stateDirectory: string,
  environment: Readonly<Record<string, string | undefined>> = process.env,
): Promise<string> => {
  const fromEnvironment = environment.TEND_RELAY_URL?.trim()
  if (fromEnvironment !== undefined && fromEnvironment.length > 0) {
    return fromEnvironment
  }
  try {
    const fromFile = (
      await readFile(join(stateDirectory, "relay.url"), "utf8")
    ).trim()
    if (fromFile.length > 0) return fromFile
  } catch {
    /* No file: use Tend's relay. */
  }
  return DEFAULT_RELAY_URL
}
