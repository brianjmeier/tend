import { isAbsolute, join } from "node:path"

import { SIDECAR_ENTRY_SYMBOL_KEY, SIDECAR_EXTERNAL_BUNDLE_SYMBOL_KEY } from "../stations/station-discovery-worker-protocol"

/** The command that starts this daemon's own executable in one of its child modes. */
export const sidecarCommand = (arguments_: readonly string[]): string[] => {
  const enteredThroughSidecar =
    Reflect.get(globalThis, Symbol.for(SIDECAR_ENTRY_SYMBOL_KEY)) === true
  if (!enteredThroughSidecar) {
    return [process.execPath, join(import.meta.dir, "sidecar-entry.ts"), ...arguments_]
  }
  const externalBundle = Reflect.get(
    globalThis,
    Symbol.for(SIDECAR_EXTERNAL_BUNDLE_SYMBOL_KEY),
  )
  if (externalBundle !== undefined) {
    if (
      typeof externalBundle !== "string" ||
      !isAbsolute(externalBundle) ||
      externalBundle.includes("\0")
    ) {
      throw new Error("The sidecar bundle path is invalid.")
    }
    return [process.execPath, externalBundle, ...arguments_]
  }
  return Bun.main.startsWith("/$bunfs/")
    ? [process.execPath, ...arguments_]
    : [process.execPath, Bun.main, ...arguments_]
}
