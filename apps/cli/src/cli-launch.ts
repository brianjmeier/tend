/**
 * How THIS daemon process can be re-entered as the CLI: the compiled
 * executable alone on macOS, or the shipped Linux runtime plus the daemon
 * bundle it was handed (the launcher records that path on a global). The
 * daemon writes this as the `tend` launcher beside its pi shim, so a `tend`
 * exists wherever a daemon does — no checkout, no second artifact.
 */

import { SIDECAR_EXTERNAL_BUNDLE_SYMBOL_KEY } from "../../daemon/src/contexts/context-discovery-worker-protocol"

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

/** The launcher's text: exec the daemon's own executable in CLI mode. */
export const cliLauncherScript = (launch: readonly string[]): string =>
  `#!/bin/sh\nexec ${launch.map(shellQuote).join(" ")} ${CLI_MODE_FLAG} "$@"\n`
