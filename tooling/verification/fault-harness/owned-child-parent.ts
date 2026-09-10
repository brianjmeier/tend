/**
 * A daemon-shaped parent for the unit-restart case: it owns one child the
 * way the daemon owns pi (`startOwnedSubprocess` on the one runtime) and
 * drains on SIGTERM the way the daemon does. systemd's `KillMode=process`
 * signals only this process; whether the child outlives it is what the
 * harness observes. Prints `child <pid>` once the child is up.
 */
import { createDaemonRuntime } from "../../../apps/daemon/src/runtime/daemon-runtime"
import { startOwnedSubprocess } from "../../../apps/daemon/src/runtime/disposable-subprocess"

const runtime = createDaemonRuntime()
await runtime.boot(async () => {})
const child = startOwnedSubprocess(runtime, () =>
  Bun.spawn([process.execPath, "-e", "setInterval(() => {}, 1000)"], { stdin: "ignore", stdout: "ignore", stderr: "ignore" }),
)
console.log(`child ${child.pid}`)
process.on("SIGTERM", () => {
  void runtime.dispose().then(() => process.exit(0), () => process.exit(1))
})
setInterval(() => {}, 60_000)
