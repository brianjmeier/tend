import { isAbsolute } from "node:path"

import { SIDECAR_EXTERNAL_BUNDLE_SYMBOL_KEY } from "../../apps/daemon/src/stations/station-discovery-worker-protocol"
import { runManagedPhoneMaintenance } from "../../apps/daemon/src/machines/managed-phone-maintenance"

const bundlePath = Bun.argv[2]
if (bundlePath === "--managed-phone-maintenance-v1") {
  await runManagedPhoneMaintenance(Bun.argv[3], Bun.argv.slice(4), { subtle: crypto.subtle })
} else {
  if (bundlePath === undefined || !isAbsolute(bundlePath)) {
    throw new Error("The Tend Linux runtime needs an absolute daemon bundle path.")
  }

  Reflect.set(
    globalThis,
    Symbol.for(SIDECAR_EXTERNAL_BUNDLE_SYMBOL_KEY),
    bundlePath,
  )
  await import(bundlePath)
}
