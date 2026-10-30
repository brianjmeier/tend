import { mkdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { realTimers } from "../../packages/protocol/src/timers"
import { createPrivateGuardian, type GuardianCommand } from "./private-process-guardian-control"

const group = Bun.spawnSync(["/bin/ps", "-o", "pgid=", "-p", String(process.pid)], { stdout: "pipe", stderr: "pipe" })
if (group.exitCode !== 0 || Number(group.stdout.toString().trim()) !== process.pid) throw new Error("Private guardian does not lead its process group.")
const graceMs = Number(process.env.TEND_PRIVATE_TERMINAL_GRACE_MS)
if (!Number.isSafeInteger(graceMs) || graceMs <= 0) throw new Error("Private guardian has no release grace.")
const guardian = createPrivateGuardian({
  groupId: process.pid,
  cooperative: process.env.TEND_PRIVATE_TERMINAL_COOPERATIVE === "1",
  graceMs,
  finish: () => process.exit(0),
  signals: { send: (pgid, signal) => { process.kill(-pgid, signal) } },
  timers: realTimers,
  spawn: (launch) => Bun.spawn([launch.executable, ...launch.args], { cwd: launch.cwd, env: launch.env, detached: false, stdin: "ignore", stdout: "ignore", stderr: "ignore" }),
  send: (value) => { process.stdout.write(`${JSON.stringify(value)}\n`) },
  recordExit: (targetPid, code) => {
    const directory = join(process.env.HOME!, "guardian-exits")
    mkdirSync(directory, { recursive: true, mode: 0o700 })
    writeFileSync(join(directory, `${process.pid}.json`), JSON.stringify({ targetPid, code }), { mode: 0o600 })
  },
})
process.on("SIGTERM", () => {})
process.stdin.on("end", guardian.closed)
let buffered = ""
process.stdin.on("data", (chunk: Buffer) => {
  buffered += chunk.toString("utf8")
  let newline = buffered.indexOf("\n")
  while (newline !== -1) {
    const line = buffered.slice(0, newline)
    buffered = buffered.slice(newline + 1)
    try { guardian.handle(JSON.parse(line) as GuardianCommand) }
    catch (error) { guardian.failed(error) }
    newline = buffered.indexOf("\n")
  }
})
process.on("uncaughtException", guardian.failed)
