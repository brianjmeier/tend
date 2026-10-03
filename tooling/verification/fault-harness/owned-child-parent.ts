import { createDaemonRuntime } from "../../../apps/daemon/src/runtime/daemon-runtime"
import { startOwnedSubprocess } from "../../../apps/daemon/src/runtime/disposable-subprocess"

const run = process.ppid
const runtime = createDaemonRuntime()
await runtime.boot(async () => {})
process.on("SIGTERM", () => {
  void runtime.dispose().then(() => process.exit(0), () => process.exit(1))
})
const child = startOwnedSubprocess(runtime, () =>
  Bun.spawn([process.execPath, "-e", `setInterval(() => { try { process.kill(${run}, 0) } catch { process.exit(0) } }, 100)`], { stdin: "ignore", stdout: "ignore", stderr: "ignore" }),
)
console.log(`child ${child.pid}`)
setInterval(() => { if (process.ppid !== run) process.exit(0) }, 100)
