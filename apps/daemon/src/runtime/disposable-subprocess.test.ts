import { describe, expect, test } from "bun:test"
import { createDaemonRuntime } from "./daemon-runtime"
import { startOwnedSubprocess, stopByLadder } from "./disposable-subprocess"

test("the post-boot child cannot outlive the daemon drain", async () => {
  const runtime = createDaemonRuntime()
  const child = startOwnedSubprocess(runtime, () => Bun.spawn({
    cmd: [process.execPath, "-e", "setInterval(() => {}, 1000)"],
    stdin: "ignore", stdout: "ignore", stderr: "ignore",
  }))
  await runtime.dispose()
  expect(child.exitCode !== null || child.signalCode !== null).toBe(true)
  expect(await child.exited).toBeNumber()
  expect(() => process.kill(child.pid, 0)).toThrow()
  let admitted = false
  expect(() => startOwnedSubprocess(runtime, () => { admitted = true; return child })).toThrow()
  expect(admitted).toBe(false)
})

test("the post-boot child is signalled as shutdown begins, before services owners registered ahead of it stop", async () => {
  const runtime = createDaemonRuntime()
  let signalled = false
  let signalledBeforeEarlierOwner: boolean | undefined
  runtime.own(() => { signalledBeforeEarlierOwner = signalled })
  const child = startOwnedSubprocess(runtime, () => {
    const spawned = Bun.spawn({
      cmd: [process.execPath, "-e", "setInterval(() => {}, 1000)"],
      stdin: "ignore", stdout: "ignore", stderr: "ignore",
    })
    const kill = spawned.kill.bind(spawned)
    spawned.kill = (signal) => { signalled = true; kill(signal) }
    return spawned
  })
  await runtime.dispose()
  expect(signalledBeforeEarlierOwner).toBe(true)
  expect(() => process.kill(child.pid, 0)).toThrow()
})

test("a post-boot child that already exited is not signalled when shutdown begins", async () => {
  const runtime = createDaemonRuntime()
  const child = startOwnedSubprocess(runtime, () => Bun.spawn({
    cmd: [process.execPath, "-e", "0"],
    stdin: "ignore", stdout: "ignore", stderr: "ignore",
  }))
  expect(await child.exited).toBe(0)
  await runtime.dispose()
  expect(child.signalCode).toBeNull()
})

describe("stopByLadder", () => {
  test("a process already gone needs no signal", async () => {
    const signals: string[] = []
    expect(await stopByLadder((signal) => signals.push(signal), Promise.resolve(0), { sleep: async () => {} })).toBe(true)
    expect(signals).toEqual([])
  })

  test("TERM is enough when the process leaves inside the grace", async () => {
    const signals: string[] = []
    const exit = Promise.withResolvers<number>()
    const slept: number[] = []
    const stopped = stopByLadder((signal) => { signals.push(signal); exit.resolve(0) }, exit.promise, {
      sleep: async (ms) => { slept.push(ms); await new Promise(() => {}) },
    })
    expect(await stopped).toBe(true)
    expect(signals).toEqual(["SIGTERM"])
  })

  test("the ladder climbs to KILL and answers false when even that is ignored", async () => {
    const signals: string[] = []
    const slept: number[] = []
    const never = new Promise<number>(() => {})
    expect(await stopByLadder((signal) => signals.push(signal), never, { sleep: async (ms) => { slept.push(ms) } })).toBe(false)
    expect(signals).toEqual(["SIGTERM", "SIGKILL"])
    expect(slept).toEqual([1_500, 500])
  })

  test("a rejected exit observation is not an exit: the ladder climbs and answers false", async () => {
    const signals: string[] = []
    expect(await stopByLadder((signal) => signals.push(signal), Promise.reject(new Error("lost")), { sleep: async () => {} })).toBe(false)
    expect(signals).toEqual(["SIGTERM", "SIGKILL"])
  })

  test("an unbounded last rung waits for the exit itself", async () => {
    const exit = Promise.withResolvers<number>()
    const signals: string[] = []
    const stopped = stopByLadder((signal) => { signals.push(signal); if (signal === "SIGKILL") setTimeout(() => exit.resolve(9), 5) }, exit.promise, {
      ladder: [{ signal: "SIGTERM", graceMs: 1 }, { signal: "SIGKILL", graceMs: Infinity }],
      sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    })
    expect(await stopped).toBe(true)
    expect(signals).toEqual(["SIGTERM", "SIGKILL"])
  })
})
