import { afterEach, expect, test } from "bun:test"
import { mkdtempSync, readFileSync, rmSync } from "node:fs"
import { join } from "node:path"
import { tmpdir } from "node:os"
import { execute, HarnessFailure } from "./command"

const roots: string[] = []
const temporary = () => { const root = mkdtempSync(join(tmpdir(), "tend-native-command-")); roots.push(root); return root }
afterEach(() => { for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }) })
const absent = (pid: number) => { expect(() => process.kill(pid, 0)).toThrow() }

test("observes actual child output, captures exit status, and joins on observer failure", async () => {
  const cwd = temporary(), log = join(cwd, "command.log")
  let observed = ""
  const result = await execute([process.execPath, "-e", 'console.log("ready")'], { cwd, env: process.env, log,
    capture: true, observe: async () => { observed = readFileSync(log, "utf8") } })
  expect(result.stdout).toBe("ready\n")
  expect(observed).toBe("ready\n")
  const primary = new Error("observer refused")
  const failure = await execute([process.execPath, "-e", 'console.log(process.pid); await Bun.sleep(30000)'], {
    cwd, env: process.env, log, timeout: 2, observe: async () => {
      if (readFileSync(log, "utf8").trim()) throw primary
    },
  }).then((): never => { throw new Error("Expected command failure") }, error => error as HarnessFailure)
  expect(failure.primary).toBe(primary)
  absent(Number(readFileSync(log, "utf8").trim()))
})

test("observer work consumes the command's deadline", async () => {
  const cwd = temporary(), log = join(cwd, "deadline.log")
  let pid = 0
  const failure = await execute([process.execPath, "-e", 'console.log(process.pid); await Bun.sleep(30000)'], {
    cwd, env: process.env, log, timeout: 0.1, observe: async () => { await Bun.sleep(200) },
    spawn: (args, options) => {
      const child = Bun.spawn(args, { cwd: options.cwd, env: options.env, stdout: options.output, stderr: options.output, detached: true })
      pid = child.pid
      return child
    },
  }).then((): never => { throw new Error("Expected command failure") }, error => error as HarnessFailure)
  expect(failure.primary).toBeInstanceOf(Error)
  expect(String(failure.primary)).toContain("timed out")
  expect(pid).toBeGreaterThan(1)
  absent(pid)
})

test("cancellation joins the child and retains its original reason", async () => {
  const cwd = temporary(), log = join(cwd, "cancel.log"), abort = new AbortController()
  const primary = new Error("cancel this stage")
  const running = execute([process.execPath, "-e", 'console.log(process.pid); await Bun.sleep(30000)'], {
    cwd, env: process.env, log, signal: abort.signal,
    observe: async () => { if (readFileSync(log, "utf8").trim()) abort.abort(primary) },
  })
  const failure = await running.then((): never => { throw new Error("Expected command failure") }, error => error as HarnessFailure)
  expect(failure.primary).toBe(primary)
  absent(Number(readFileSync(log, "utf8").trim()))
})

test("timeout retains both failed signals and both failed joins", async () => {
  const cwd = temporary()
  const signals: string[] = []
  const failure = await execute(["fixture"], { cwd, env: {}, log: join(cwd, "fixture.log"), timeout: 0,
    spawn: () => ({ pid: 123, exited: new Promise<number>(() => {}) }),
    signalGroup: (_pid, signal) => { signals.push(signal); throw new Error("signal refused") },
    joinTimeoutMs: 1,
  }).then((): never => { throw new Error("Expected command failure") }, error => error as HarnessFailure)
  expect(String(failure.primary)).toContain("timed out")
  expect(failure.cleanupErrors).toHaveLength(4)
  expect(signals).toEqual(["SIGTERM", "SIGKILL"])
})
