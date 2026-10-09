import { afterEach, expect, test } from "bun:test"
import { mkdir, mkdtemp, rm } from "node:fs/promises"
import { join } from "node:path"
import { testClock, type TestClock } from "../../packages/protocol/src/test-clock"
import { hostGroupSignals, startReadyProcess } from "../../tooling/verification/rules-engine-lab/owned-process"
import { repo } from "../../tooling/verification/rules-engine-lab/materialize"
import { labBunRuntime } from "../../tooling/verification/rules-engine-lab/runtime"

const runtime = labBunRuntime()

type VerifiedStop = { status: "fulfilled" } | { status: "rejected"; message: string }
type Attempt = {
  root: string
  controller: AbortController
  clock: TestClock
  started: Promise<Awaited<ReturnType<typeof startReadyProcess>>>
  verified: VerifiedStop | null
}
const attempts: Attempt[] = []
const startTracked = (
  root: string,
  controller: AbortController,
  clock: TestClock,
  options: Omit<Parameters<typeof startReadyProcess>[0], "signal">,
): Attempt => {
  const attempt: Attempt = {
    root, controller, clock, started: startReadyProcess({ ...options, signal: controller.signal }), verified: null,
  }
  attempts.push(attempt)
  return attempt
}
afterEach(async () => {
  const errors: Error[] = []
  for (const attempt of attempts.splice(0)) {
    attempt.controller.abort()
    const cleanup = (async () => {
      try {
        const owned = await attempt.started
        await owned.stop()
        return { completed: true, failed: undefined }
      } catch (error) { return { completed: false, failed: error } }
    })()
    if (attempt.verified === null) {
      await attempt.clock.advance(5000)
      await attempt.clock.advance(5000)
    }
    const { completed, failed } = await cleanup
    const verified = attempt.verified
    const matched = verified?.status === "fulfilled"
      ? completed
      : verified?.status === "rejected" && failed instanceof Error && failed.message === verified.message
    if (!matched) {
      errors.push(new Error(`Owned process teardown was not verified; retained ${attempt.root}.`, { cause: failed }))
      continue
    }
    await rm(attempt.root, { recursive: true, force: true })
  }
  if (errors.length > 0) throw new AggregateError(errors, "Owned process teardown failed; unverified roots were retained.")
})
const alive = (pid: number): boolean => { try { process.kill(pid, 0); return true } catch { return false } }
const rootOf = async (): Promise<string> => {
  const cache = join(repo, ".cache/rules-engine-lab")
  await mkdir(cache, { recursive: true })
  return mkdtemp(join(cache, "test-process-"))
}

test("readiness timeout kills and joins a real process and its child", async () => {
  const root = await rootOf(), clock = testClock({ startsAt: 0 }), controller = new AbortController()
  let parent = 0, nested = 0, joined = false
  const seen = Promise.withResolvers<void>()
  const program = `const child=Bun.spawn(["/bin/sleep","60"],{stdout:"inherit",stderr:"inherit"});process.on("SIGTERM",()=>{});console.log("nested:"+child.pid);await child.exited;console.error("nested joined")`
  const signals = { send: (pid: number, signal: NodeJS.Signals) => {
    if (signal === "SIGKILL") throw Object.assign(new Error("Group is no longer signalable."), { code: "EPERM" })
    hostGroupSignals.send(pid, signal)
  } }
  const attempt = startTracked(root, controller, clock, { command: [runtime.executable, "-e", program], cwd: root,
    environment: { PATH: runtime.path, HOME: root }, timers: clock.timers, signals, timeoutMs: 250,
    readiness: /Local: http:\/\/127\.0\.0\.1:/,
    recordPid: async (pid) => { parent = pid },
    output: async (text) => {
      const match = /nested:(\d+)/.exec(text)
      if (match) { nested = Number(match[1]); seen.resolve() }
      if (text.includes("nested joined")) joined = true
    },
  })
  await seen.promise
  expect(alive(parent)).toBe(true)
  expect(alive(nested)).toBe(true)
  await clock.advance(250)
  await expect(attempt.started).rejects.toThrow("did not become ready")
  expect(joined).toBe(true)
  expect(alive(parent)).toBe(false)
  attempt.verified = { status: "rejected", message: "The child did not become ready within 250ms." }
})

test("a ready process stops its real child process group", async () => {
  const root = await rootOf(), clock = testClock({ startsAt: 0 }), controller = new AbortController()
  let nested = 0, joined = false
  const program = `const child=Bun.spawn(["/bin/sleep","60"],{stdout:"inherit",stderr:"inherit"});process.on("SIGTERM",()=>{});console.log("Local: http://127.0.0.1:52879/ nested:"+child.pid);await child.exited;console.error("nested joined")`
  const attempt = startTracked(root, controller, clock, { command: [runtime.executable, "-e", program], cwd: root,
    environment: { PATH: runtime.path, HOME: root }, timers: clock.timers, signals: hostGroupSignals, timeoutMs: 250,
    readiness: /Local: http:\/\/127\.0\.0\.1:/,
    recordPid: async () => undefined,
    output: async (text) => {
      const match = /nested:(\d+)/.exec(text)
      if (match) nested = Number(match[1])
      if (text.includes("nested joined")) joined = true
    },
  })
  const owned = await attempt.started
  expect(nested).toBeGreaterThan(0)
  expect(alive(nested)).toBe(true)
  await owned.stop()
  expect(joined).toBe(true)
  expect(alive(owned.pid)).toBe(false)
  attempt.verified = { status: "fulfilled" }
})

test("a log drain failure after readiness is returned after its real child joins", async () => {
  const root = await rootOf(), clock = testClock({ startsAt: 0 }), controller = new AbortController()
  let nested = 0, joined = false
  const failed = Promise.withResolvers<void>()
  const program = `const child=Bun.spawn(["/bin/sleep","60"],{stdout:"inherit",stderr:"inherit"});process.on("SIGTERM",()=>{});process.on("SIGUSR1",()=>console.log("late-error"));console.log("Local: http://127.0.0.1:52879/ nested:"+child.pid);await child.exited;console.error("nested joined")`
  const attempt = startTracked(root, controller, clock, { command: [runtime.executable, "-e", program], cwd: root,
    environment: { PATH: runtime.path, HOME: root }, timers: clock.timers, signals: hostGroupSignals, timeoutMs: 250,
    readiness: /Local: http:\/\/127\.0\.0\.1:/,
    recordPid: async () => undefined,
    output: async (text) => {
      const match = /nested:(\d+)/.exec(text)
      if (match) nested = Number(match[1])
      if (text.includes("nested joined")) joined = true
      if (text.includes("late-error")) { failed.resolve(); throw new Error("lab log write failed") }
    },
  })
  const owned = await attempt.started
  expect(nested).toBeGreaterThan(0)
  process.kill(owned.pid, "SIGUSR1")
  await failed.promise
  await expect(owned.exited).rejects.toThrow("lab log write failed")
  await expect(owned.stop()).rejects.toThrow("lab log write failed")
  expect(alive(owned.pid)).toBe(false)
  expect(joined).toBe(true)
  attempt.verified = { status: "rejected", message: "lab log write failed" }
})

test("a descendant that ignores termination is killed at the controlled deadline", async () => {
  const root = await rootOf(), clock = testClock({ startsAt: 0 }), controller = new AbortController()
  let nested = 0
  const guarded = Promise.withResolvers<void>()
  const program = `const child=Bun.spawn(["/bin/sh","-c","trap '' TERM; echo guarded >&2; exec /bin/sleep 60"],{stdout:"inherit",stderr:"inherit"});console.log("Local: http://127.0.0.1:52879/ nested:"+child.pid);await child.exited`
  const attempt = startTracked(root, controller, clock, { command: [runtime.executable, "-e", program], cwd: root,
    environment: { PATH: runtime.path, HOME: root }, timers: clock.timers, signals: hostGroupSignals, timeoutMs: 250,
    readiness: /Local: http:\/\/127\.0\.0\.1:/,
    recordPid: async () => undefined,
    output: async (text) => { const match = /nested:(\d+)/.exec(text); if (match) nested = Number(match[1]); if (text.includes("guarded")) guarded.resolve() },
  })
  const owned = await attempt.started
  await guarded.promise
  expect(nested).toBeGreaterThan(0)
  let stopped = false
  const stopping = owned.stop().finally(() => { stopped = true })
  void stopping.catch(() => undefined)
  await clock.advance(4999)
  expect(stopped).toBe(false)
  expect(alive(nested)).toBe(true)
  await clock.advance(1)
  await stopping
  expect(alive(owned.pid)).toBe(false)
  attempt.verified = { status: "fulfilled" }
})

test("cancelling startup retires a real nested process before it becomes ready", async () => {
  const root = await rootOf(), clock = testClock({ startsAt: 0 }), controller = new AbortController()
  let parent = 0, nested = 0, joined = false
  const seen = Promise.withResolvers<void>()
  const program = `const child=Bun.spawn(["/bin/sleep","60"],{stdout:"inherit",stderr:"inherit"});process.on("SIGTERM",()=>{});console.log("nested:"+child.pid);await child.exited;console.error("nested joined")`
  const attempt = startTracked(root, controller, clock, { command: [runtime.executable, "-e", program], cwd: root,
    environment: { PATH: runtime.path, HOME: root }, timers: clock.timers, signals: hostGroupSignals, timeoutMs: 1000,
    readiness: /Local: http:\/\/127\.0\.0\.1:/,
    recordPid: async (pid) => { parent = pid },
    output: async (text) => {
      const match = /nested:(\d+)/.exec(text)
      if (match) { nested = Number(match[1]); seen.resolve() }
      if (text.includes("nested joined")) joined = true
    },
  })
  await seen.promise
  expect(nested).toBeGreaterThan(0)
  controller.abort()
  await clock.advance(1000)
  await expect(attempt.started).rejects.toThrow("startup was cancelled")
  expect(joined).toBe(true)
  expect(alive(parent)).toBe(false)
  attempt.verified = { status: "rejected", message: "The owned process startup was cancelled." }
})
