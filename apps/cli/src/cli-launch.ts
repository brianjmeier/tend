
import { SIDECAR_EXTERNAL_BUNDLE_SYMBOL_KEY } from "../../daemon/src/stations/station-discovery-worker-protocol"

export const CLI_MODE_FLAG = "--cli"

export const cliLaunchForThisProcess = (): readonly string[] => {
  const bundle = Reflect.get(
    globalThis,
    Symbol.for(SIDECAR_EXTERNAL_BUNDLE_SYMBOL_KEY),
  )
  return typeof bundle === "string" && bundle.length > 0
    ? [process.execPath, bundle]
    : [process.execPath]
}

const shellQuote = (word: string): string => `'${word.replace(/'/g, "'\\''")}'`

export const cliLauncherScript = (launch: readonly string[]): string =>
  `#!/bin/sh\nexec ${launch.map(shellQuote).join(" ")} ${CLI_MODE_FLAG} "$@"\n`
