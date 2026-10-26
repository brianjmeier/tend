import { readFile, realpath, rm } from "node:fs/promises"
import { join } from "node:path"
import { testClock } from "../../../../packages/protocol/src/test-clock"
import { beforeEach } from "bun:test"
let clock: ReturnType<typeof testClock>
beforeEach(() => { clock = testClock({ startsAt: 0 }) })
import { describe, expect, test } from "bun:test"

import {
  VERSION_PROBE_CANCEL_BOUND_MS,
  VERSION_PROBE_OUTPUT_LIMIT,
  createVersionProbeRunner,
  type VersionProbeProcess,
  type VersionProbeSpawn,
} from "./program-preflight-runner"
import { temporaryDirectories } from "../test-support/temporary-directories"

const temporary = temporaryDirectories()

const encoder = new TextEncoder()

const chunk = (value: string): Uint8Array => encoder.encode(value)

const streamThatCloses = (...chunks: readonly Uint8Array[]): ReadableStream<Uint8Array> =>
  new ReadableStream<Uint8Array>({
    start(controller) {
      for (const part of chunks) controller.enqueue(part)
      controller.close()
    },
  })

const streamThatStaysOpen = (...chunks: readonly Uint8Array[]): ReadableStream<Uint8Array> =>
  new ReadableStream<Uint8Array>({
    start(controller) {
      for (const part of chunks) controller.enqueue(part)
    },
  })

const streamThatRecordsCancel = (record: string[], name: string): ReadableStream<Uint8Array> =>
  new ReadableStream<Uint8Array>({
    start() {},
    cancel() {
      record.push(name)
    },
  })

const streamWhoseCancelNeverSettles = (...chunks: readonly Uint8Array[]): ReadableStream<Uint8Array> =>
  new ReadableStream<Uint8Array>({
    start(controller) {
      for (const part of chunks) controller.enqueue(part)
    },
    cancel() {
      return new Promise<void>(() => {})
    },
  })

type FakeChild = VersionProbeProcess & { readonly signals: Array<"SIGTERM" | "SIGKILL"> }

const fakeChild = (options: {
  readonly exitPromise?: Promise<number>
  readonly stdout?: ReadableStream<Uint8Array>
  readonly stderr?: ReadableStream<Uint8Array>
  readonly onKill?: (signal: "SIGTERM" | "SIGKILL") => void
}): FakeChild => {
  const signals: Array<"SIGTERM" | "SIGKILL"> = []
  return {
    signals,
    exited: options.exitPromise ?? Promise.resolve(0),
    stdout: options.stdout ?? streamThatCloses(),
    stderr: options.stderr ?? streamThatCloses(),
    kill: (signal) => {
      signals.push(signal)
      if (options.onKill !== undefined) options.onKill(signal)
    },
  }
}

const manualTimers = testClock

const settled = async (work: Promise<unknown>): Promise<unknown> =>
  work.then(
    () => undefined,
    (error: unknown) => error,
  )

const capturingSpawn = (children: Bun.Subprocess[]): VersionProbeSpawn =>
  (argv, options) => {
    const child = Bun.spawn(argv, options)
    children.push(child)
    return child
  }

describe("the daemon's cancellable version-probe runner", () => {
  test("a real probe returns the program's stdout and exit code", async () => {
    const runner = createVersionProbeRunner({ environment: {}, timers: clock.timers })
    expect(await runner.run(["/bin/sh", "-c", "printf 'zellij 0.44.1\\n'"])).toEqual({
      exitCode: 0,
      stdout: "zellij 0.44.1\n",
      stderr: "",
    })
  })

  test("the program reads only the environment the caller supplied", async () => {
    const runner = createVersionProbeRunner({ timers: clock,
      environment: { PATH: "/tend/probe/bin", ROOT_PROOF: "captured" },
    })
    const result = await runner.run(["/bin/sh", "-c", "printf '%s|%s' \"$PATH\" \"$ROOT_PROOF\""])
    expect(result.stdout).toBe("/tend/probe/bin|captured")
  })

  test("the program keeps its captured environment and working directory", async () => {
    const directory = await realpath(await temporary.create("tend-probe-cwd-"))
    try {
      const runner = createVersionProbeRunner({ timers: clock,
        environment: { HOME: "/home/person", PATH: "/usr/bin" }, cwd: directory,
      })
      const result = await runner.run([process.execPath, "-e", "console.log(JSON.stringify({ env: process.env, cwd: process.cwd() }))"])
      expect(JSON.parse(result.stdout)).toEqual({ env: { HOME: "/home/person", PATH: "/usr/bin" }, cwd: directory })
    } finally { await rm(directory, { recursive: true }) }
  })

  test("an already aborted signal starts no process", async () => {
    const controller = new AbortController()
    controller.abort()
    let spawns = 0
    const runner = createVersionProbeRunner({ environment: {}, timers: clock.timers,
      signal: controller.signal,
      spawn: () => {
        spawns += 1
        return fakeChild({})
      },
    })
    const outcome = await settled(runner.run(["zellij", "--version"]))
    expect(outcome).toBeInstanceOf(Error)
    expect((outcome as Error).message).toContain("cancelled")
    expect(spawns).toBe(0)
  })

  test("aborting a running probe stops and reaps a real child", async () => {
    const children: Bun.Subprocess[] = []
    const controller = new AbortController()
    const runner = createVersionProbeRunner({ environment: {}, timers: clock.timers,
      signal: controller.signal,
      spawn: capturingSpawn(children),
    })
    const running = settled(runner.run(["/bin/sh", "-c", "exec sleep 30"]))
    expect(children).toHaveLength(1)
    const pid = children[0]!.pid
    controller.abort()
    const outcome = await running
    expect((outcome as Error).message).toContain("cancelled")
    expect(() => process.kill(pid, 0)).toThrow()
  })

  test("a probe that ignores TERM is killed and reaped", async () => {
    const directory = await temporary.create("tend-probe-term-")
    const ready = join(directory, "ready")
    const children: Bun.Subprocess[] = []
    const acknowledged = Promise.withResolvers<void>()
    const spawn = capturingSpawn(children)
    try {
      const runner = createVersionProbeRunner({ environment: {}, timers: clock,
        timeoutMs: 25,
        spawn: (argv, options) => {
          const child = spawn(argv, options)
          return {
            exited: child.exited, stderr: child.stderr, kill: child.kill.bind(child),
            stdout: child.stdout.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
              transform(bytes, controller) { acknowledged.resolve(); controller.enqueue(bytes) },
            })),
          }
        },
      })
      const outcome = settled(runner.run(["/bin/sh", "-c", `trap '' TERM; printf ready > ${JSON.stringify(ready)}; printf ready; exec /bin/sleep 30`]))
      await acknowledged.promise
      expect(await readFile(ready, "utf8")).toBe("ready")
      await clock.advance(25)
      await clock.whenPending(pending => pending.includes(1_500))
      await clock.advance(1_500)
      await children[0]!.exited
      expect(await outcome).toMatchObject({ message: expect.stringContaining("budget") })
      expect(() => process.kill(children[0]!.pid, 0)).toThrow()
    } finally { await rm(directory, { recursive: true }) }
  })

  test("the ladder stops at TERM when the probe leaves inside the grace", async () => {
    const manual = manualTimers({ startsAt: 0 })
    const exit = Promise.withResolvers<number>()
    const child = fakeChild({
      exitPromise: exit.promise,
      onKill: (signal) => {
        if (signal === "SIGTERM") exit.resolve(0)
      },
    })
    const runner = createVersionProbeRunner({ environment: {},
      timers: manual.timers,
      sleep: async () => {},
      spawn: () => child,
    })
    const running = settled(runner.run(["zellij", "--version"]))
    await manual.advance(2_000)
    const outcome = await running
    expect((outcome as Error).message).toContain("budget")
    expect(child.signals).toEqual(["SIGTERM"])
  })

  test("stdout beyond the bound fails the probe and stops it", async () => {
    const exit = Promise.withResolvers<number>()
    const child = fakeChild({
      exitPromise: exit.promise,
      stdout: streamThatCloses(chunk("x".repeat(VERSION_PROBE_OUTPUT_LIMIT + 1))),
      onKill: (signal) => {
        if (signal === "SIGTERM") exit.resolve(0)
      },
    })
    const runner = createVersionProbeRunner({ environment: {}, timers: clock.timers,
      sleep: async () => {},
      spawn: () => child,
    })
    const outcome = await settled(runner.run(["zellij", "--version"]))
    expect((outcome as Error).message).toContain("more than")
    expect(child.signals).toEqual(["SIGTERM"])
  })

  test("stderr beyond the bound stops the probe too", async () => {
    const exit = Promise.withResolvers<number>()
    const child = fakeChild({
      exitPromise: exit.promise,
      stderr: streamThatCloses(chunk("y".repeat(VERSION_PROBE_OUTPUT_LIMIT + 1))),
      onKill: (signal) => {
        if (signal === "SIGTERM") exit.resolve(0)
      },
    })
    const runner = createVersionProbeRunner({ environment: {}, timers: clock.timers,
      sleep: async () => {},
      spawn: () => child,
    })
    const outcome = await settled(runner.run(["zellij", "--version"]))
    expect((outcome as Error).message).toContain("more than")
    expect(child.signals).toEqual(["SIGTERM"])
  })

  test("a pipe held open after exit cannot hang cleanup", async () => {
    const manual = manualTimers({ startsAt: 0 })
    const exit = Promise.withResolvers<number>()
    const child = fakeChild({
      exitPromise: exit.promise,
      stdout: streamThatStaysOpen(chunk("partial")),
    })
    const runner = createVersionProbeRunner({ environment: {},
      timers: manual.timers,
      sleep: async () => {},
      spawn: () => child,
    })
    const running = settled(runner.run(["zellij", "--version"]))
    await manual.advance(0)
    exit.resolve(0)
    await manual.advance(2_000)
    const outcome = await running
    expect((outcome as Error).message).toContain("budget")
    expect(child.signals).toEqual([])
  })

  test("a probe that cannot be reaped reports its cleanup failure beside the primary", async () => {
    const manual = manualTimers({ startsAt: 0 })
    const exit = Promise.withResolvers<number>()
    const reaping = new Error("the probe could not be observed")
    const child = fakeChild({
      exitPromise: exit.promise,
      onKill: (signal) => {
        if (signal === "SIGTERM") exit.reject(reaping)
      },
    })
    const runner = createVersionProbeRunner({ environment: {},
      timers: manual.timers,
      sleep: async () => {},
      spawn: () => child,
    })
    const running = settled(runner.run(["zellij", "--version"]))
    await manual.advance(2_000)
    const outcome = await running
    expect(outcome).toBeInstanceOf(AggregateError)
    expect((outcome as AggregateError).errors).toContain(reaping)
    expect((outcome as AggregateError).errors.some((error) => error instanceof Error && error.message.includes("budget"))).toBe(true)
    expect(child.signals).toEqual(["SIGTERM", "SIGKILL"])
  })

  test("a clean probe leaves no deadline timer pending", async () => {
    const manual = manualTimers({ startsAt: 0 })
    const runner = createVersionProbeRunner({ environment: {},
      timers: manual.timers,
      spawn: () => fakeChild({ stdout: streamThatCloses(chunk("zellij 0.44.1\n")) }),
    })
    expect(await runner.run(["zellij", "--version"])).toEqual({
      exitCode: 0,
      stdout: "zellij 0.44.1\n",
      stderr: "",
    })
    expect(manual.armed()).toBe(0)
  })

  test("an exit that never settles is still bounded, climbs both rungs, and says it could not reap", async () => {
    const manual = manualTimers({ startsAt: 0 })
    const child = fakeChild({
      exitPromise: new Promise<number>(() => {}),
      stdout: streamThatCloses(),
      stderr: streamThatCloses(),
    })
    const runner = createVersionProbeRunner({ environment: {},
      timers: manual.timers,
      timeoutMs: 25,
      sleep: async () => {},
      spawn: () => child,
    })
    const running = settled(runner.run(["zellij", "--version"]))
    await manual.advance(25)
    const outcome = await running
    expect(outcome).toBeInstanceOf(AggregateError)
    const errors = (outcome as AggregateError).errors
    expect(errors.some((error) => error instanceof Error && error.message.includes("budget"))).toBe(true)
    expect(errors.some((error) => error instanceof Error && error.message.includes("reaped"))).toBe(true)
    expect(child.signals).toEqual(["SIGTERM", "SIGKILL"])
    expect(manual.armed()).toBe(0)
  })

  test("a stream whose cancellation never settles is bounded and named", async () => {
    const manual = manualTimers({ startsAt: 0 })
    const exit = Promise.withResolvers<number>()
    const child = fakeChild({
      exitPromise: exit.promise,
      stdout: streamWhoseCancelNeverSettles(chunk("partial")),
      stderr: streamThatCloses(),
      onKill: (signal) => {
        if (signal === "SIGTERM") exit.resolve(0)
      },
    })
    const runner = createVersionProbeRunner({ environment: {},
      timers: manual.timers,
      timeoutMs: 25,
      sleep: async () => {},
      spawn: () => child,
    })
    const running = settled(runner.run(["zellij", "--version"]))
    await manual.advance(25)
    await manual.advance(0)
    await manual.advance(VERSION_PROBE_CANCEL_BOUND_MS)
    const outcome = await running
    expect(outcome).toBeInstanceOf(AggregateError)
    const errors = (outcome as AggregateError).errors
    expect(errors.some((error) => error instanceof Error && error.message.includes("budget"))).toBe(true)
    expect(
      errors.some(
        (error) =>
          error instanceof Error && error.message.includes("stdout") && error.message.includes("did not cancel"),
      ),
    ).toBe(true)
    expect(manual.armed()).toBe(0)
  })

  test("a kill that throws still cancels both pipes and keeps the kill and reap evidence", async () => {
    const manual = manualTimers({ startsAt: 0 })
    const cancelled: string[] = []
    const killFailure = new Error("the signal could not be delivered")
    const child = fakeChild({
      exitPromise: new Promise<number>(() => {}),
      stdout: streamThatRecordsCancel(cancelled, "stdout"),
      stderr: streamThatRecordsCancel(cancelled, "stderr"),
      onKill: () => {
        throw killFailure
      },
    })
    const runner = createVersionProbeRunner({ environment: {},
      timers: manual.timers,
      timeoutMs: 25,
      sleep: async () => {},
      spawn: () => child,
    })
    const running = settled(runner.run(["zellij", "--version"]))
    await manual.advance(25)
    const outcome = await running
    expect(outcome).toBeInstanceOf(AggregateError)
    const errors = (outcome as AggregateError).errors
    expect(errors).toContain(killFailure)
    expect(errors.some((error) => error instanceof Error && error.message.includes("budget"))).toBe(true)
    expect(errors.some((error) => error instanceof Error && error.message.includes("reaped"))).toBe(true)
    expect(child.signals).toEqual(["SIGTERM", "SIGKILL"])
    expect(cancelled).toEqual(["stdout", "stderr"])
    expect(manual.armed()).toBe(0)
  })

  test("an abort raised inside the spawn stops the probe though its listener was installed after", async () => {
    const manual = manualTimers({ startsAt: 0 })
    const controller = new AbortController()
    const exit = Promise.withResolvers<number>()
    const child = fakeChild({
      exitPromise: exit.promise,
      stdout: streamThatCloses(),
      stderr: streamThatCloses(),
      onKill: (signal) => {
        if (signal === "SIGTERM") exit.resolve(0)
      },
    })
    const runner = createVersionProbeRunner({ environment: {},
      signal: controller.signal,
      timers: manual.timers,
      timeoutMs: 25,
      sleep: async () => {},
      spawn: () => {
        controller.abort()
        return child
      },
    })
    const outcome = await settled(runner.run(["zellij", "--version"]))
    expect(outcome).toBeInstanceOf(Error)
    expect((outcome as Error).message).toContain("cancelled")
    expect(child.signals[0]).toBe("SIGTERM")
    expect(manual.armed()).toBe(0)
  })

  test("a rejected exit observation never escapes as an unhandled rejection and leaves no timer", async () => {
    const observed: unknown[] = []
    const listener = (reason: unknown): void => {
      observed.push(reason)
    }
    process.on("unhandledRejection", listener)
    try {
      const manual = manualTimers({ startsAt: 0 })
      const exit = Promise.withResolvers<number>()
      const reaping = new Error("the probe could not be observed")
      const child = fakeChild({
        exitPromise: exit.promise,
        onKill: (signal) => {
          if (signal === "SIGTERM") exit.reject(reaping)
        },
      })
      const runner = createVersionProbeRunner({ environment: {},
        timers: manual.timers,
        timeoutMs: 25,
        sleep: async () => {},
        spawn: () => child,
      })
      const running = settled(runner.run(["zellij", "--version"]))
      await manual.advance(25)
      const outcome = await running
      expect(outcome).toBeInstanceOf(AggregateError)
      expect((outcome as AggregateError).errors).toContain(reaping)
      expect(manual.armed()).toBe(0)
      await manual.advance(0)
    } finally {
      process.off("unhandledRejection", listener)
    }
    expect(observed).toEqual([])
  })
})
