import { isAbsolute } from "node:path"

import { SIDECAR_EXTERNAL_BUNDLE_SYMBOL_KEY } from "../../apps/daemon/src/stations/station-discovery-worker-protocol"

const bundlePath = Bun.argv[2]
if (bundlePath === undefined || !isAbsolute(bundlePath)) {
  throw new Error("The Tend Linux runtime needs an absolute daemon bundle path.")
}

Reflect.set(
  globalThis,
  Symbol.for(SIDECAR_EXTERNAL_BUNDLE_SYMBOL_KEY),
  bundlePath,
)
await import(bundlePath)
