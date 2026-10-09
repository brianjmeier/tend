import { appendFileSync, writeFileSync } from "node:fs"

const ready = process.env.TEND_JOB_READY!
const heartbeat = process.env.TEND_JOB_HEARTBEAT!
if (!ready || !heartbeat || process.env.TEND_FIXTURE_LEASE_PARTICIPANT !== "grandchild") throw new Error("The heartbeat has no declared private lease.")
process.on("SIGTERM", () => {})
writeFileSync(ready, "acknowledged\n", { mode: 0o600 })
let count = 0
const interval = setInterval(() => appendFileSync(heartbeat, `${++count}\n`, { mode: 0o600 }), 100)
const limit = setTimeout(() => { clearInterval(interval); process.exit(78) }, 10_000)
process.on("exit", () => { clearInterval(interval); clearTimeout(limit) })
