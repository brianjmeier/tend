/**
 * A daemon-shaped parent for the unit-restart case: it owns one child the
 * way the daemon owns pi (`startOwnedSubprocess` on the one runtime) and
 * drains on SIGTERM the way the daemon does. systemd's `KillMode=process`
 * signals only this process; whether the child outlives it is what the
 * harness observes. Prints `child <pid>` once the child is up. Both
 * end with the test run, so a killed run leaves nothing behind.
 */
import { createDaemonRuntime } from "../../../apps/daemon/src/runtime/daemon-runtime"
import { startOwnedSubprocess } from "../../../apps/daemon/src/runtime/disposable-subprocess"

const run = process.ppid
const runtime = createDaemonRuntime()
await runtime.boot(async () => {})
/* The handler stands before the pid is announced: the harness signals as
   soon as it reads the line, and a TERM that lands before the handler is
   installed would end this process at the default disposition, proving
   nothing about the drain. */
process.on("SIGTERM", () => {
  void runtime.dispose().then(() => process.exit(0), () => process.exit(1))
})
const child = startOwnedSubprocess(runtime, () =>
  Bun.spawn([process.execPath, "-e", `setInterval(() => { try { process.kill(${run}, 0) } catch { process.exit(0) } }, 100)`], { stdin: "ignore", stdout: "ignore", stderr: "ignore" }),
)
console.log(`child ${child.pid}`)
setInterval(() => { if (process.ppid !== run) process.exit(0) }, 100)
