import { expect, test } from "bun:test"
import { existsSync, watch } from "node:fs"
import { mkdir, mkdtemp, readFile, readdir, rename, rm, rmdir, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { repo } from "../../tooling/verification/rules-engine-lab/materialize"
import { labBunRuntime } from "../../tooling/verification/rules-engine-lab/runtime"
import { requestLabControl } from "../../tooling/verification/rules-engine-lab/lifecycle-control"
import { credentialForSession } from "../../tooling/verification/rules-engine-lab/agent"
import { rpc, snapshot, waitForSnapshot } from "../../tooling/verification/rules-engine-lab/wire"
import { realTimers } from "../../packages/protocol/src/timers"
import { waitForOwnedReadiness } from "../../tooling/verification/rules-engine-lab/readiness"

const runtime = labBunRuntime()
const bun = runtime.executable
const cli = join(repo, "tooling/verification/rules-engine-lab.ts")
const alive = (pid: number): boolean => { try { process.kill(pid, 0); return true } catch { return false } }
const groupMembers = (pgid: number): number[] => {
  const result = Bun.spawnSync(["/bin/ps", "-axo", "pid=,pgid="], { stdout: "pipe", stderr: "pipe" })
  if (result.exitCode !== 0) throw new Error(result.stderr.toString())
  return result.stdout.toString().split("\n").flatMap((line) => {
    const [pid, group] = line.trim().split(/\s+/).map(Number)
    return group === pgid && pid !== undefined ? [pid] : []
  })
}
const cache = join(repo, ".cache/rules-engine-lab")
const testEnvironment = async () => {
  const directory = await mkdtemp(join(cache, "test-environment-"))
  await Promise.all(["cache", "tmp"].map((name) => mkdir(join(directory, name), { mode: 0o700 })))
  return { directory, variables: {
    PATH: runtime.path, HOME: directory,
    XDG_CACHE_HOME: join(directory, "cache"), TMPDIR: join(directory, "tmp"),
    BUN_INSTALL_CACHE_DIR: join(directory, "cache/bun-install"),
  } }
}

if (process.env.TEND_ACCEPTANCE !== "1") {
  test.skip("rules-engine lab lifecycle: set TEND_ACCEPTANCE=1", () => {})
} else {
  test("real daemon replacement stopped mid-spawn leaves no replacement, Vite or socket", async () => {
    await mkdir(cache, { recursive: true })
    const root = await mkdtemp(join(cache, "test-replacement-"))
    await rmdir(root)
    const environment = await testEnvironment()
    const listener = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => new Response("reserved") })
    const port = listener.port
    listener.stop(true)
    let supervisor = 0, complete = false
    try {
      const started = Bun.spawn([bun, "run", cli, "start", "--root", root, "--port", String(port)], { cwd: repo,
        env: environment.variables, stdin: "ignore", stdout: "pipe", stderr: "pipe" })
      const [startCode, startOutput, startError] = await Promise.all([started.exited, new Response(started.stdout).text(), new Response(started.stderr).text()])
      if (startCode !== 0) throw new Error(`${startOutput}\n${startError}`)
      const socket = join(root, "daemon/tend.sock")
      const board = await snapshot(socket)
      for (const session of board.stations.flatMap((station: { sessions: { id: string }[] }) => station.sessions)) {
        await rpc(socket, "sessions.archive", { id: session.id })
        await rpc(socket, "sessions.delete", { id: session.id })
      }
      supervisor = (JSON.parse(await readFile(join(root, "supervisor.pid.json"), "utf8")) as { pid: number }).pid
      const vitePid = (JSON.parse(await readFile(join(root, "vite.pid.json"), "utf8")) as { pid: number }).pid
      const viteChildren = groupMembers(vitePid).filter((pid) => pid !== vitePid)
      expect(viteChildren.length).toBeGreaterThan(0)
      const replacement = join(root, "daemon-restart-1.pid.json"), stopped = join(root, "stopped.json")
      let sent = false
      const observation = new AbortController()
      const completion = waitForOwnedReadiness({
        timers: realTimers, signal: observation.signal, timeoutMs: 90_000,
        watch: (notify) => watch(root, notify),
        check: async () => {
          if (!sent && existsSync(replacement)) {
            sent = true
            await requestLabControl(root, "stop")
          }
          return existsSync(stopped)
        },
        timeout: () => new Error("Replacement and exact shutdown did not settle."),
        cancelled: () => new Error("Replacement observation was cancelled."),
      })
      try {
        await requestLabControl(root, "restart")
        await completion
        expect(sent).toBe(true)
      } finally {
        observation.abort()
        await completion.catch(() => undefined)
      }
      const receipt = JSON.parse(await readFile(stopped, "utf8")) as { socketGone: boolean; lockGone: boolean; proxyGone: boolean }
      expect(receipt).toMatchObject({ socketGone: true, lockGone: true, proxyGone: true })
      const replacementPid = (JSON.parse(await readFile(replacement, "utf8")) as { pid: number }).pid
      expect(alive(supervisor)).toBe(false)
      expect(alive(replacementPid)).toBe(false)
      expect(alive(vitePid)).toBe(false)
      expect(groupMembers(vitePid)).toEqual([])
      for (const pid of viteChildren) expect(alive(pid)).toBe(false)
      complete = true
    } finally {
      if (supervisor !== 0 && alive(supervisor)) throw new Error(`The owned supervisor is still running; retained ${root}.`)
      if (complete) {
        await rm(root, { recursive: true, force: true })
        await rm(environment.directory, { recursive: true, force: true })
      }
    }
  }, 180_000)

  test("normal supervisor stop lets the ready daemon remove its own endpoint", async () => {
    await mkdir(cache, { recursive: true })
    const root = await mkdtemp(join(cache, "test-normal-stop-"))
    await rmdir(root)
    const environment = await testEnvironment()
    const listener = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => new Response("reserved") })
    const port = listener.port
    listener.stop(true)
    let supervisor = 0, clean = false
    try {
      const started = Bun.spawn([bun, "run", cli, "start", "--root", root, "--port", String(port)], { cwd: repo,
        env: environment.variables, stdin: "ignore", stdout: "pipe", stderr: "pipe" })
      const [code, output, error] = await Promise.all([started.exited, new Response(started.stdout).text(), new Response(started.stderr).text()])
      if (code !== 0) throw new Error(`${output}\n${error}`)
      const preflight = JSON.parse(await readFile(join(root, "factory-preflight.json"), "utf8")) as { expectedTerminal: string; stations: { station: string; terminal: string }[]; node: { terminal: string } }
      expect(preflight.stations.map((entry) => entry.station)).toEqual(["fixers", "backlog", "workers", "pantry", "retrospective"])
      expect(preflight.stations.every((entry) => entry.terminal === preflight.expectedTerminal) && preflight.node.terminal === preflight.expectedTerminal).toBe(true)
      supervisor = (JSON.parse(await readFile(join(root, "supervisor.pid.json"), "utf8")) as { pid: number }).pid
      const restarted = Bun.spawn([bun, "run", cli, "restart", "--root", root], { cwd: repo,
        env: environment.variables, stdin: "ignore", stdout: "pipe", stderr: "pipe" })
      const [restartCode, restartOutput, restartError] = await Promise.all([restarted.exited, new Response(restarted.stdout).text(), new Response(restarted.stderr).text()])
      if (restartCode !== 0) throw new Error(`${restartOutput}\n${restartError}`)
      const stopped = join(root, "stopped.json")
      const observation = new AbortController()
      const completed = waitForOwnedReadiness({
        timers: realTimers, signal: observation.signal, timeoutMs: 90_000,
        watch: (notify) => watch(root, notify),
        check: async () => existsSync(stopped),
        timeout: () => new Error(`Normal stop did not settle; retained ${root}`),
        cancelled: () => new Error("Normal stop observation was cancelled."),
      })
      try {
        await requestLabControl(root, "stop")
        await completed
      } finally {
        observation.abort()
        await completed.catch(() => undefined)
      }
      const receipt = JSON.parse(await readFile(stopped, "utf8")) as { daemonExited: number; socketGone: boolean; lockGone: boolean; proxyGone: boolean }
      expect(receipt).toMatchObject({ daemonExited: 0, socketGone: true, lockGone: true, proxyGone: true })
      expect(alive(supervisor)).toBe(false)
      clean = true
    } finally {
      if (supervisor !== 0 && alive(supervisor)) throw new Error(`The owned supervisor is still running; retained ${root}.`)
      if (clean) {
        await rm(root, { recursive: true, force: true })
        await rm(environment.directory, { recursive: true, force: true })
      }
    }
  }, 180_000)

  test("post-readiness renderer log failure stops owned children and is reported", async () => {
    await mkdir(cache, { recursive: true })
    const root = await mkdtemp(join(cache, "test-vite-log-failure-"))
    await rmdir(root)
    const environment = await testEnvironment()
    const listener = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => new Response("reserved") })
    const port = listener.port
    listener.stop(true)
    let supervisor = 0, vitePid = 0, complete = false
    try {
      const started = Bun.spawn([bun, "run", cli, "start", "--root", root, "--port", String(port)], { cwd: repo,
        env: environment.variables, stdin: "ignore", stdout: "pipe", stderr: "pipe" })
      const [startCode, startOutput, startError] = await Promise.all([started.exited, new Response(started.stdout).text(), new Response(started.stderr).text()])
      if (startCode !== 0) throw new Error(`${startOutput}\n${startError}`)
      supervisor = (JSON.parse(await readFile(join(root, "supervisor.pid.json"), "utf8")) as { pid: number }).pid
      vitePid = (JSON.parse(await readFile(join(root, "vite.pid.json"), "utf8")) as { pid: number }).pid
      await rename(join(root, "vite.log"), join(root, "vite-before-failure.log"))
      await mkdir(join(root, "vite.log"), { mode: 0o700 })
      const invalidModule = join(root, "tmp", "renderer-log-failure.ts")
      await writeFile(invalidModule, "export const broken = ;\n", { mode: 0o600 })
      const stopped = join(root, "stopped.json")
      const observation = new AbortController()
      const completed = waitForOwnedReadiness({
        timers: realTimers, signal: observation.signal, timeoutMs: 90_000,
        watch: (notify) => watch(root, notify),
        check: async () => existsSync(stopped),
        timeout: () => new Error(`Owned failure did not finish stopping; retained ${root}`),
        cancelled: () => new Error("Renderer failure observation was cancelled."),
      })
      const triggered = Promise.allSettled([
        fetch(`http://127.0.0.1:${port}/@fs${invalidModule}`, { signal: observation.signal }).then((response) => response.body?.cancel()),
      ])
      try { await completed }
      finally {
        observation.abort()
        await triggered
        await completed.catch(() => undefined)
      }
      const failure = JSON.parse(await readFile(join(root, "failure.json"), "utf8")) as { message: string }
      expect(failure.message).toContain("EISDIR")
      const receipt = JSON.parse(await readFile(stopped, "utf8")) as { daemonExited: number; viteDrainFailure: string | null; socketGone: boolean; lockGone: boolean; proxyGone: boolean }
      expect(receipt).toMatchObject({ daemonExited: 0, socketGone: true, lockGone: true, proxyGone: true })
      expect(receipt.viteDrainFailure).toContain("EISDIR")
      expect(alive(vitePid)).toBe(false)
      expect(groupMembers(vitePid)).toEqual([])
      complete = true
    } finally {
      if (vitePid !== 0 && alive(vitePid)) throw new Error(`The owned Vite child is still running; retained ${root}.`)
      if (supervisor !== 0 && alive(supervisor)) throw new Error(`The owned supervisor is still running; retained ${root}.`)
      if (complete) {
        await rm(root, { recursive: true, force: true })
        await rm(environment.directory, { recursive: true, force: true })
      }
    }
  }, 180_000)

  test("parent cleanup may remove its child before the owned stop reaches that session", async () => {
    await mkdir(cache, { recursive: true })
    const root = await mkdtemp(join(cache, "test-worker-cascade-"))
    await rmdir(root)
    const environment = await testEnvironment()
    const listener = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => new Response("reserved") })
    const port = listener.port
    listener.stop(true)
    let complete = false
    try {
      const started = Bun.spawn([bun, "run", cli, "start", "--root", root, "--port", String(port)], { cwd: repo,
        env: environment.variables, stdin: "ignore", stdout: "pipe", stderr: "pipe" })
      const [startCode, startOutput, startError] = await Promise.all([started.exited, new Response(started.stdout).text(), new Response(started.stderr).text()])
      if (startCode !== 0) throw new Error(`${startOutput}\n${startError}`)
      const socket = join(root, "daemon/tend.sock")
      await rpc(socket, "actions.workers.delegate", { role: "frontline", goal: "Cascade parent", workspace: { mode: "conversation" } })
      const parentBoard = await waitForSnapshot(socket, (board) => board.stations.some((station: { id: string; sessions: { displayName: string }[] }) => station.id === "workers" && station.sessions.some((session) => session.displayName.includes("Cascade parent"))), 90_000)
      const parent = parentBoard.stations.find((station: { id: string }) => station.id === "workers")!.sessions.find((session: { displayName: string }) => session.displayName.includes("Cascade parent"))!.id as string
      await rpc(socket, "actions.workers.delegate", { role: "background", goal: "Cascade child", workspace: { mode: "conversation" } }, await credentialForSession(root, parent))
      await waitForSnapshot(socket, (board) => board.stations.some((station: { id: string; sessions: { displayName: string }[] }) => station.id === "workers" && station.sessions.some((session) => session.displayName.includes("Cascade child"))), 90_000)
      const stopping = Bun.spawn([bun, "run", cli, "stop", "--root", root], { cwd: repo,
        env: environment.variables, stdin: "ignore", stdout: "pipe", stderr: "pipe" })
      const [code, output, error] = await Promise.all([stopping.exited, new Response(stopping.stdout).text(), new Response(stopping.stderr).text()])
      if (code !== 0) throw new Error(`${output}\n${error}\nRetained ${root}`)
      const receipt = JSON.parse(await readFile(join(root, "stopped.json"), "utf8")) as { daemonExited: number; processOwnerFailure: string | null; socketGone: boolean; lockGone: boolean; proxyGone: boolean }
      expect(receipt).toMatchObject({ daemonExited: 0, processOwnerFailure: null, socketGone: true, lockGone: true, proxyGone: true })
      complete = true
    } finally {
      if (complete) {
        await rm(root, { recursive: true, force: true })
        await rm(environment.directory, { recursive: true, force: true })
      }
    }
  }, 180_000)

  test("existing lab root is refused without writing into it", async () => {
    await mkdir(cache, { recursive: true })
    const root = await mkdtemp(join(cache, "test-existing-root-"))
    const environment = await testEnvironment()
    try {
      const started = Bun.spawn([bun, "run", cli, "start", "--root", root, "--port", "52887"], { cwd: repo,
        env: environment.variables, stdin: "ignore", stdout: "pipe", stderr: "pipe" })
      const [code, output, error] = await Promise.all([started.exited, new Response(started.stdout).text(), new Response(started.stderr).text()])
      expect(code).not.toBe(0)
      expect(`${output}\n${error}`).toContain("Lab root already exists")
      expect(await readdir(root)).toEqual([])
    } finally {
      await rm(root, { recursive: true, force: true })
      await rm(environment.directory, { recursive: true, force: true })
    }
  }, 30_000)
}
