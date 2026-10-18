/** Dedicated, bounded phone-only entry. Never load daemon-sidecar: that owns
 * station hosting, boot revival, sessions and the persistent unit's socket. */
import { probeArgumentsOf, runPhoneOnlyProbeEntry } from "../machines/phone-only-probe"
import { createDaemonRuntime } from "../runtime/daemon-runtime"
import { SIDECAR_EXTERNAL_BUNDLE_SYMBOL_KEY } from "../stations/station-discovery-worker-protocol"

const launchedBundle = Reflect.get(globalThis, Symbol.for(SIDECAR_EXTERNAL_BUNDLE_SYMBOL_KEY))
const probePath = typeof launchedBundle === "string" && launchedBundle.length > 0 ? launchedBundle : import.meta.path

const runtime = createDaemonRuntime()
try { await runPhoneOnlyProbeEntry(probeArgumentsOf(Bun.argv, probePath), process.env, runtime) }
finally { await runtime.dispose() }
