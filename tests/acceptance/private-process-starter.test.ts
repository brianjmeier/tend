import { expect, test } from "bun:test"
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { hostProcessTimers, processAlive } from "./private-process"

const gone = (pid: number, boundMs: number): Promise<boolean> => new Promise((resolve) => {
  const deadline = hostProcessTimers.setTimeout(() => resolve(false), boundMs)
  const probe = () => {
    if (!processAlive(pid)) { hostProcessTimers.clearTimeout(deadline); resolve(true); return }
    hostProcessTimers.setTimeout(probe, 100)
  }
  probe()
})

test("a private process supervisor whose starter exits without stopping it, and that no process adopts, shuts itself down and releases its authority", async () => {
  const root = realpathSync(mkdtempSync(join(realpathSync(tmpdir()), "tend-private-starter-")))
  try {
    const home = join(root, "home")
    mkdirSync(home, { mode: 0o700 })
    const starter = join(root, "starter.ts")
    writeFileSync(starter, [
      `import { hostProcessTimers, startPrivateProcessOwner } from ${JSON.stringify(join(import.meta.dir, "private-process.ts"))}`,
      `const owner = await startPrivateProcessOwner(${JSON.stringify(home)}, process.execPath, hostProcessTimers, { kind: "ordinary" })`,
      `process.stdout.write(String(owner.pid))`,
      `process.exit(0)`,
    ].join("\n"))
    const run = Bun.spawn([process.execPath, starter], { stdout: "pipe", stderr: "pipe" })
    const [code, out] = await Promise.all([run.exited, new Response(run.stdout).text()])
    expect(code).toBe(0)
    const supervisor = Number(out)
    expect(Number.isSafeInteger(supervisor) && supervisor > 1).toBe(true)
    const left = await gone(supervisor, 45_000)
    if (!left) process.kill(supervisor, "SIGKILL")
    expect(left).toBe(true)
    expect(existsSync(join(home, "process-owner.json"))).toBe(false)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
}, 70_000)
