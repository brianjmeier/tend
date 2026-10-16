import { expect, test } from "bun:test"
import { constants as bufferConstants } from "node:buffer"
import { existsSync, readFileSync, readdirSync, watch } from "node:fs"
import { mkdir, mkdtemp, readFile, rename, rm, rmdir, stat, symlink, unlink, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { realTimers } from "../../packages/protocol/src/timers"
import { testClock } from "../../packages/protocol/src/test-clock"
import { registerProcess, registeredProcess } from "./fixtures/events"
import { startPrivateProcessOwner, stopPrivateProcessOwner, privateProcesses, hostProcessTimers, waitForPrivateSocket, type PrivateProcessOwner } from "./private-process"
import { acceptanceTerminal } from "./terminal"
import { labBunRuntime } from "../../tooling/verification/rules-engine-lab/runtime"

const runtime = labBunRuntime()

const alive = (pid: number): boolean => { try { process.kill(pid, 0); return true } catch { return false } }

test("the private terminal identity is stable within one root and distinct across roots", () => {
  expect(acceptanceTerminal({ home: "/private/owned-a" }).id).toBe(acceptanceTerminal({ home: "/private/owned-a" }).id)
  expect(acceptanceTerminal({ home: "/private/owned-a" }).id).not.toBe(acceptanceTerminal({ home: "/private/owned-b" }).id)
})

test("private socket readiness survives a missed filesystem event without widening its deadline", async () => {
  const clock = testClock({ startsAt: 0 })
  const exited = Promise.withResolvers<number>()
  let exists = false, closed = false, ready = false
  const starting = waitForPrivateSocket({ ready: () => exists, observe: () => ({ close: () => { closed = true } }), exited: exited.promise,
    timers: clock.timers, failure: (reason) => new Error(reason) }).then(() => { ready = true })
  expect(ready).toBe(false)
  exists = true
  await clock.advance(100)
  await starting
  expect(ready).toBe(true)
  expect(closed).toBe(true)
  exited.resolve(0)
  await clock.advance(15_000)
  expect(clock.armed()).toBe(0)
})

test("private socket readiness refuses a child exit and the exact 15000ms deadline", async () => {
  const clock = testClock({ startsAt: 0 })
  const exited = Promise.withResolvers<number>()
  const starting = waitForPrivateSocket({ ready: () => false, observe: () => ({ close: () => {} }), exited: exited.promise,
    timers: clock.timers, failure: (reason) => new Error(reason) })
  exited.resolve(2)
  await expect(starting).rejects.toThrow("supervisor exited before ready (2)")
  const waiting = waitForPrivateSocket({ ready: () => false, observe: () => ({ close: () => {} }), exited: new Promise<number>(() => {}),
    timers: clock.timers, failure: (reason) => new Error(reason) })
  void waiting.catch(() => undefined)
  await clock.advance(14_999)
  expect(clock.armed()).toBeGreaterThan(0)
  await clock.advance(1)
  await expect(waiting).rejects.toThrow("supervisor did not publish its socket")
  expect(clock.armed()).toBe(0)
})

test("failed supervisor startup joins its real child and reads only a bounded private log tail", async () => {
  const cache = join(import.meta.dir, "../../.cache/rules-engine-lab")
  await mkdir(cache, { recursive: true })
  const root = await mkdtemp(join(cache, "test-terminal-startup-failure-"))
  const home = join(root, "children"), executable = join(root, "failed-runtime")
  await mkdir(home, { mode: 0o700 })
  await writeFile(executable, '#!/bin/sh\nprintf "early startup marker\\n" >&2\n/usr/bin/yes x | /usr/bin/head -c 1048576 >&2\nprintf "\\nfixture startup refused\\n" >&2\nexit 17\n', { mode: 0o700 })
  let proven = false
  try {
    let failure: unknown
    try { await startPrivateProcessOwner(home, executable, hostProcessTimers, { kind: "ordinary" }) }
    catch (error) { failure = error }
    expect(failure).toBeInstanceOf(Error)
    expect(String(failure)).toContain("fixture startup refused")
    expect(String(failure)).not.toContain("early startup marker")
    expect(String(failure).length).toBeLessThan(4500)
    const log = join(home, "supervisor-startup.log")
    expect((await stat(log)).size).toBeGreaterThan(1_000_000)
    expect((await stat(log)).mode & 0o777).toBe(0o600)
    expect(existsSync(join(home, "process-owner.json"))).toBe(false)
    proven = true
  } finally {
    if (proven) await rm(root, { recursive: true, force: true })
    else console.error(`Retained supervisor startup evidence ${root}.`)
  }
})

test("sparse startup output larger than a whole-file buffer still yields its bounded tail", async () => {
  const cache = join(import.meta.dir, "../../.cache/rules-engine-lab")
  await mkdir(cache, { recursive: true })
  const root = await mkdtemp(join(cache, "test-terminal-sparse-startup-"))
  const home = join(root, "children"), executable = join(root, "sparse-runtime")
  await mkdir(home, { mode: 0o700 })
  const sparseSize = bufferConstants.MAX_LENGTH + 8192
  const quotedRuntime = `'${runtime.executable.replaceAll("'", "'\\''")}'`
  await writeFile(executable, `#!/bin/sh\nexec ${quotedRuntime} "$TEND_PRIVATE_TERMINAL_HOME/sparse-startup.ts"\n`, { mode: 0o700 })
  await writeFile(join(home, "sparse-startup.ts"), `import { ftruncateSync, writeSync } from "node:fs"\nconst marker = "sparse startup refused\\n"\nconst size = ${sparseSize}\nftruncateSync(2, size)\nwriteSync(2, marker, size - Buffer.byteLength(marker), "utf8")\nprocess.exit(17)\n`, { mode: 0o600 })
  let proven = false
  try {
    let failure: unknown
    try { await startPrivateProcessOwner(home, executable, hostProcessTimers, { kind: "ordinary" }) }
    catch (error) { failure = error }
    expect(failure).toBeInstanceOf(Error)
    expect(String(failure)).toContain("sparse startup refused")
    expect(String(failure)).not.toContain("startup log unreadable")
    expect(String(failure).length).toBeLessThan(4500)
    const log = await stat(join(home, "supervisor-startup.log"))
    expect(log.size).toBe(sparseSize)
    expect(log.blocks * 512).toBeLessThan(1_000_000)
    expect(log.mode & 0o777).toBe(0o600)
    expect(existsSync(join(home, "process-owner.json"))).toBe(false)
    proven = true
  } finally {
    if (proven) await rm(root, { recursive: true, force: true })
    else console.error(`Retained sparse startup evidence ${root}.`)
  }
})

test("a separate authenticated caller observes completed supervisor shutdown without depending on watcher delivery", async () => {
  const cache = join(import.meta.dir, "../../.cache/rules-engine-lab")
  await mkdir(cache, { recursive: true })
  for (let index = 0; index < 3; index++) {
    const root = await mkdtemp(join(cache, "test-terminal-external-stop-"))
    const home = join(root, "children")
    await mkdir(home, { mode: 0o700 })
    const owner = await startPrivateProcessOwner(home, runtime.executable, hostProcessTimers, { kind: "ordinary" })
    let stopped = false
    try {
      await stopPrivateProcessOwner(home, hostProcessTimers)
      expect(await owner.exited).toBe(0)
      expect(existsSync(join(home, "process-owner.json"))).toBe(false)
      stopped = true
    } finally {
      if (stopped) await rm(root, { recursive: true, force: true })
      else {
        try { await owner.stop() } catch (error) { console.error(`Retained external-stop fixture ${root}:`, error) }
      }
    }
  }
})

test("a daemon restart reconnects to the exact private child receipt", async () => {
  const cache = join(import.meta.dir, "../../.cache/rules-engine-lab")
  await mkdir(cache, { recursive: true })
  const root = await mkdtemp(join(cache, "test-terminal-owner-"))
  const home = join(root, "children")
  await mkdir(home, { mode: 0o700 })
  let owner: PrivateProcessOwner | null = null
  try {
    owner = await startPrivateProcessOwner(home, runtime.executable, hostProcessTimers, { kind: "ordinary" })
    const first = acceptanceTerminal({ home })
    const session = await first.spawn({ executable: "/bin/sleep", args: ["60"], cwd: root, env: { PATH: "/usr/bin:/bin", HOME: root } }, {}).result
    const registration = registeredProcess(home, "terminals", session)
    expect(registration?.receipt).toMatch(/^[0-9a-f-]{36}$/)
    const restarted = acceptanceTerminal({ home })
    expect(await restarted.alive(session, {})).toBe(true)
    await expect(privateProcesses(home, hostProcessTimers).kill(session, "00000000-0000-0000-0000-000000000000")).rejects.toThrow("receipt")
    expect(await restarted.alive(session, {})).toBe(true)
    await restarted.kill(session, {})
    expect(await restarted.alive(session, {})).toBe(false)
  } finally {
    if (owner !== null) await owner.stop()
    await rm(root, { recursive: true, force: true })
  }
})

test("a reused registration PID never becomes signalling authority", async () => {
  const cache = join(import.meta.dir, "../../.cache/rules-engine-lab")
  await mkdir(cache, { recursive: true })
  const root = await mkdtemp(join(cache, "test-terminal-stale-"))
  const home = join(root, "children")
  await mkdir(home, { mode: 0o700 })
  const owner = await startPrivateProcessOwner(home, runtime.executable, hostProcessTimers, { kind: "ordinary" })
  const sentinel = Bun.spawn(["/bin/sleep", "60"], { cwd: root, env: { HOME: root, PATH: "/usr/bin:/bin" }, detached: true, stdin: "ignore", stdout: "ignore", stderr: "ignore" })
  try {
    const terminal = acceptanceTerminal({ home })
    const session = await terminal.spawn({ executable: "/bin/sleep", args: ["60"], cwd: root, env: { PATH: "/usr/bin:/bin", HOME: root } }, {}).result
    const receipt = registeredProcess(home, "terminals", session)?.receipt
    expect(typeof receipt).toBe("string")
    registerProcess(home, "terminals", session, { pid: sentinel.pid, receipt })
    await terminal.kill(session, {})
    expect(await terminal.alive(session, {})).toBe(false)
    expect(alive(sentinel.pid)).toBe(true)
  } finally {
    await owner.stop()
    sentinel.kill("SIGKILL")
    await sentinel.exited
    await rm(root, { recursive: true, force: true })
  }
})

test("missing or substituted control socket refuses cleanup until the owned socket returns", async () => {
  const cache = join(import.meta.dir, "../../.cache/rules-engine-lab")
  await mkdir(cache, { recursive: true })
  const root = await mkdtemp(join(cache, "test-terminal-socket-"))
  const home = join(root, "children")
  await mkdir(home, { mode: 0o700 })
  const owner = await startPrivateProcessOwner(home, runtime.executable, hostProcessTimers, { kind: "ordinary" })
  const socket = (JSON.parse(await readFile(join(home, "process-owner.json"), "utf8")) as { socket: string }).socket
  const held = `${socket}.held`
  try {
    const terminal = acceptanceTerminal({ home })
    const session = await terminal.spawn({ executable: "/bin/sleep", args: ["60"], cwd: root, env: { PATH: "/usr/bin:/bin", HOME: root } }, {}).result
    await rename(socket, held)
    try {
      await expect(terminal.kill(session, {})).rejects.toThrow("ownership cannot be proven")
      await symlink(held, socket)
      await expect(terminal.kill(session, {})).rejects.toThrow("socket")
    } finally {
      await unlink(socket).catch((error) => { if (error.code !== "ENOENT") throw error })
      await rename(held, socket)
    }
    expect(await terminal.alive(session, {})).toBe(true)
    await terminal.kill(session, {})
    expect(await terminal.alive(session, {})).toBe(false)
  } finally {
    await owner.stop()
    await rm(root, { recursive: true, force: true })
  }
})

test("the private owner joins a descendant that ignores termination", async () => {
  const cache = join(import.meta.dir, "../../.cache/rules-engine-lab")
  await mkdir(cache, { recursive: true })
  const root = await mkdtemp(join(cache, "test-terminal-descendant-"))
  const home = join(root, "children")
  await mkdir(home, { mode: 0o700 })
  const owner = await startPrivateProcessOwner(home, runtime.executable, hostProcessTimers, { kind: "ordinary" })
  const ready = join(root, "descendant-ready")
  let complete = false
  try {
    const shell = `trap '' TERM; echo $$ > ${JSON.stringify(ready)}; exec /bin/sleep 60`
    const program = `const child=Bun.spawn(["/bin/sh","-c",${JSON.stringify(shell)}],{stdin:"ignore",stdout:"ignore",stderr:"ignore"});await child.exited`
    const terminal = acceptanceTerminal({ home })
    const session = await terminal.spawn({ executable: runtime.executable, args: ["-e", program], cwd: root, env: { PATH: runtime.path, HOME: root } }, {}).result
    if (!existsSync(ready)) await new Promise<void>((resolve, reject) => {
      let settled = false, next: unknown
      const deadline = realTimers.setTimeout(() => finish(new Error("The guarded descendant did not publish its PID.")), 3000)
      const observer = watch(root, probe)
      function finish(error?: Error) {
        if (settled) return
        settled = true
        realTimers.clearTimeout(deadline)
        if (next !== undefined) realTimers.clearTimeout(next)
        observer.close()
        if (error) reject(error); else resolve()
      }
      function probe() {
        if (settled) return
        if (next !== undefined) realTimers.clearTimeout(next)
        if (existsSync(ready)) { finish(); return }
        next = realTimers.setTimeout(probe, 50)
      }
      probe()
    })
    const nested = Number((await readFile(ready, "utf8")).trim())
    expect(alive(nested)).toBe(true)
    await terminal.kill(session, {})
    expect(alive(nested)).toBe(false)
    expect(await terminal.alive(session, {})).toBe(false)
    complete = true
  } finally {
    let stopped = false
    try { await owner.stop(); stopped = true }
    finally {
      if (complete && stopped) await rm(root, { recursive: true, force: true })
      else console.error(`Retained failed descendant fixture ${root}.`)
    }
  }
})

test("supervisor crash closes the guardian's control pipe and refuses later PID cleanup", async () => {
  const cache = join(import.meta.dir, "../../.cache/rules-engine-lab")
  await mkdir(cache, { recursive: true })
  const root = await mkdtemp(join(cache, "test-terminal-crash-"))
  const home = join(root, "children")
  await mkdir(home, { mode: 0o700 })
  const owner = await startPrivateProcessOwner(home, runtime.executable, hostProcessTimers, { kind: "ordinary" })
  const authority = JSON.parse(await readFile(join(home, "process-owner.json"), "utf8")) as { directory: string; socket: string }
  let joined = false
  try {
    const terminal = acceptanceTerminal({ home })
    const session = await terminal.spawn({ executable: "/bin/sleep", args: ["60"], cwd: root, env: { HOME: root, PATH: "/usr/bin:/bin" } }, {}).result
    const pid = registeredProcess(home, "terminals", session)!.pid
    expect(alive(pid)).toBe(true)
    const exits = join(home, "guardian-exits")
    const observed = new Promise<void>((resolve, reject) => {
      let settled = false, next: unknown
      const deadline = realTimers.setTimeout(() => finish(new Error(`Supervisor crash left an unconfirmed child in ${root}.`)), 3000)
      const observer = watch(exits, probe)
      function finish(error?: Error) {
        if (settled) return
        settled = true
        realTimers.clearTimeout(deadline)
        if (next !== undefined) realTimers.clearTimeout(next)
        observer.close()
        if (error) reject(error); else resolve()
      }
      function probe() {
        if (settled) return
        if (next !== undefined) realTimers.clearTimeout(next)
        try {
          for (const file of readdirSync(exits)) {
            try {
              const event = JSON.parse(readFileSync(join(exits, file), "utf8")) as { targetPid: number }
              if (event.targetPid === pid) { finish(); return }
            } catch (error) { if (!(error instanceof SyntaxError)) throw error }
          }
          next = realTimers.setTimeout(probe, 50)
        } catch (error) { finish(error as Error) }
      }
      probe()
    })
    await owner.abort()
    await observed
    expect(alive(pid)).toBe(false)
    await expect(terminal.kill(session, {})).rejects.toThrow()
    joined = true
  } finally {
    if (joined) {
      await unlink(authority.socket).catch((error) => { if (error.code !== "ENOENT") throw error })
      await unlink(join(home, "process-owner.json"))
      await rmdir(authority.directory)
      await rm(root, { recursive: true, force: true })
    }
  }
})

test("a stale registration cannot claim a live unrelated process", async () => {
  const cache = join(import.meta.dir, "../../.cache/rules-engine-lab")
  await mkdir(cache, { recursive: true })
  const root = await mkdtemp(join(cache, "test-terminal-"))
  const home = join(root, "children")
  await mkdir(home, { mode: 0o700 })
  const sentinel = Bun.spawn(["/bin/sleep", "60"], { cwd: root, env: { HOME: root, PATH: "/usr/bin:/bin" }, detached: true, stdin: "ignore", stdout: "ignore", stderr: "ignore" })
  try {
    registerProcess(home, "terminals", "foreign", { pid: sentinel.pid, receipt: "not-owned" })
    await expect(acceptanceTerminal({ home }).alive("foreign", {})).rejects.toThrow("receipt")
    expect(alive(sentinel.pid)).toBe(true)
  } finally {
    sentinel.kill("SIGKILL")
    await sentinel.exited
    await rm(root, { recursive: true, force: true })
  }
})
