/** Dedicated, bounded phone-only entry. Never load daemon-sidecar: that owns
 * station hosting, boot revival, sessions and the persistent unit's socket. */
import { runPhoneOnlyProbeEntry } from "../machines/phone-only-probe"
import { createDaemonRuntime } from "../runtime/daemon-runtime"

const runtime = createDaemonRuntime()
try { await runPhoneOnlyProbeEntry(Bun.argv.slice(2), process.env, runtime) }
finally { await runtime.dispose() }
