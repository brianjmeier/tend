import { describe, expect, test } from "bun:test"

import type { Timers } from "../runtime/timers"
import {
  VERSION_PROBE_CANCEL_BOUND_MS,
  VERSION_PROBE_OUTPUT_LIMIT,
  createVersionProbeRunner,
  type VersionProbeProcess,
  type VersionProbeSpawn,
} from "./program-preflight-runner"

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

const manualTimers = () => {
  type Entry = { readonly handle: object; readonly callback: () => void; at: number }
  const entries: Entry[] = []
  let now = 0
  const timers: Timers = {
    setTimeout: (callback, delayMs) => {
      const handle = {}
      entries.push({ handle, callback, at: now + delayMs })
      return handle
    },
    clearTimeout: (handle) => {
      const index = entries.findIndex((entry) => entry.handle === handle)
      if (index >= 0) entries.splice(index, 1)
    },
  }
  const advance = (milliseconds: number): void => {
    now += milliseconds
    for (;;) {
      const due = entries.filter((entry) => entry.at <= now)
      if (due.length === 0) return
      for (const entry of due) {
        const index = entries.indexOf(entry)
        if (index >= 0) entries.splice(index, 1)
        entry.callback()
      }
    }
  }
  return { timers, advance, pending: () => entries.length }
}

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
    const runner = createVersionProbeRunner()
    expect(await runner.run(["/bin/sh", "-c", "printf 'zellij 0.44.1\\n'"])).toEqual({
      exitCode: 0,
      stdout: "zellij 0.44.1\n",
      stderr: "",
    })
  })

  test("the probe runs only the supplied argv on the inherited environment plus PATH", async () => {
    const seen: Array<{ argv: string[]; env: Record<string, string | undefined> }> = []
    process.env.TEND_VERSION_PROBE_PROOF = "inherited"
    try {
      const runner = createVersionProbeRunner({
        path: "/tend/probe/bin",
        spawn: (argv, options) => {
          seen.push({ argv, env: options.env })
          return fakeChild({ stdout: streamThatCloses(chunk("zellij 0.44.1\n")) })
        },
      })
      expect(await runner.run(["zellij", "--version"])).toEqual({
        exitCode: 0,
        stdout: "zellij 0.44.1\n",
        stderr: "",
      })
      expect(seen[0]!.argv).toEqual(["zellij", "--version"])
      expect(seen[0]!.env.PATH).toBe("/tend/probe/bin")
      expect(seen[0]!.env.TEND_VERSION_PROBE_PROOF).toBe("inherited")
    } finally {
      delete process.env.TEND_VERSION_PROBE_PROOF
    }
  })

  test("a captured environment and directory replace the daemon's: nothing inherited rides along", async () => {
    const seen: Array<{ env: Record<string, string | undefined>; cwd?: string }> = []
    process.env.TEND_VERSION_PROBE_PROOF = "inherited"
    try {
      const runner = createVersionProbeRunner({
        path: "/tend/probe/bin",
        environment: { HOME: "/home/person", PATH: "/usr/bin" },
        cwd: "/work/app",
        spawn: (_argv, options) => {
          seen.push({ env: options.env, cwd: options.cwd })
          return fakeChild({ stdout: streamThatCloses(chunk("Logged in\n")) })
        },
      })
      expect((await runner.run(["codex", "login", "status"])).stdout).toBe("Logged in\n")
      expect(seen[0]).toEqual({ env: { HOME: "/home/person", PATH: "/usr/bin" }, cwd: "/work/app" })
    } finally {
      delete process.env.TEND_VERSION_PROBE_PROOF
    }
  })

  test("an already aborted signal starts no process", async () => {
    const controller = new AbortController()
    controller.abort()
    let spawns = 0
    const runner = createVersionProbeRunner({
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
    const runner = createVersionProbeRunner({
      signal: controller.signal,
      spawn: capturingSpawn(children),
    })
    const running = runner.run(["/bin/sh", "-c", "exec sleep 30"])
    while (children.length === 0) await Bun.sleep(5)
    const pid = children[0]!.pid
    controller.abort()
    const outcome = await settled(running)
    expect((outcome as Error).message).toContain("cancelled")
    expect(() => process.kill(pid, 0)).toThrow()
  })

  test("a probe that ignores TERM is killed and reaped", async () => {
    const children: Bun.Subprocess[] = []
    const runner = createVersionProbeRunner({
      timeoutMs: 25,
      spawn: capturingSpawn(children),
    })
    const outcome = await settled(runner.run(["/bin/sh", "-c", "trap '' TERM; exec sleep 30"]))
    expect((outcome as Error).message).toContain("budget")
    const pid = children[0]!.pid
    expect(() => process.kill(pid, 0)).toThrow()
  })

  test("the ladder stops at TERM when the probe leaves inside the grace", async () => {
    const manual = manualTimers()
    const exit = Promise.withResolvers<number>()
    const child = fakeChild({
      exitPromise: exit.promise,
      onKill: (signal) => {
        if (signal === "SIGTERM") exit.resolve(0)
      },
    })
    const runner = createVersionProbeRunner({
      timers: manual.timers,
      sleep: async () => {},
      spawn: () => child,
    })
    const running = runner.run(["zellij", "--version"])
    manual.advance(2_000)
    const outcome = await settled(running)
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
    const runner = createVersionProbeRunner({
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
    const runner = createVersionProbeRunner({
      sleep: async () => {},
      spawn: () => child,
    })
    const outcome = await settled(runner.run(["zellij", "--version"]))
    expect((outcome as Error).message).toContain("more than")
    expect(child.signals).toEqual(["SIGTERM"])
  })

  test("a pipe held open after exit cannot hang cleanup", async () => {
    const manual = manualTimers()
    const exit = Promise.withResolvers<number>()
    const child = fakeChild({
      exitPromise: exit.promise,
      stdout: streamThatStaysOpen(chunk("partial")),
    })
    const runner = createVersionProbeRunner({
      timers: manual.timers,
      sleep: async () => {},
      spawn: () => child,
    })
    const running = runner.run(["zellij", "--version"])
    await Bun.sleep(0)
    exit.resolve(0)
    manual.advance(2_000)
    const outcome = await settled(running)
    expect((outcome as Error).message).toContain("budget")
    expect(child.signals).toEqual([])
  })

  test("a probe that cannot be reaped reports its cleanup failure beside the primary", async () => {
    const manual = manualTimers()
    const exit = Promise.withResolvers<number>()
    const reaping = new Error("the probe could not be observed")
    const child = fakeChild({
      exitPromise: exit.promise,
      onKill: (signal) => {
        if (signal === "SIGTERM") exit.reject(reaping)
      },
    })
    const runner = createVersionProbeRunner({
      timers: manual.timers,
      sleep: async () => {},
      spawn: () => child,
    })
    const running = runner.run(["zellij", "--version"])
    manual.advance(2_000)
    const outcome = await settled(running)
    expect(outcome).toBeInstanceOf(AggregateError)
    expect((outcome as AggregateError).errors).toContain(reaping)
    expect((outcome as AggregateError).errors.some((error) => error instanceof Error && error.message.includes("budget"))).toBe(true)
    expect(child.signals).toEqual(["SIGTERM", "SIGKILL"])
  })

  test("a clean probe leaves no deadline timer pending", async () => {
    const manual = manualTimers()
    const runner = createVersionProbeRunner({
      timers: manual.timers,
      spawn: () => fakeChild({ stdout: streamThatCloses(chunk("zellij 0.44.1\n")) }),
    })
    expect(await runner.run(["zellij", "--version"])).toEqual({
      exitCode: 0,
      stdout: "zellij 0.44.1\n",
      stderr: "",
    })
    expect(manual.pending()).toBe(0)
  })

  test("an exit that never settles is still bounded, climbs both rungs, and says it could not reap", async () => {
    const manual = manualTimers()
    const child = fakeChild({
      exitPromise: new Promise<number>(() => {}),
      stdout: streamThatCloses(),
      stderr: streamThatCloses(),
    })
    const runner = createVersionProbeRunner({
      timers: manual.timers,
      timeoutMs: 25,
      sleep: async () => {},
      spawn: () => child,
    })
    const running = runner.run(["zellij", "--version"])
    manual.advance(25)
    const outcome = await settled(running)
    expect(outcome).toBeInstanceOf(AggregateError)
    const errors = (outcome as AggregateError).errors
    expect(errors.some((error) => error instanceof Error && error.message.includes("budget"))).toBe(true)
    expect(errors.some((error) => error instanceof Error && error.message.includes("reaped"))).toBe(true)
    expect(child.signals).toEqual(["SIGTERM", "SIGKILL"])
    expect(manual.pending()).toBe(0)
  })

  test("a stream whose cancellation never settles is bounded and named", async () => {
    const manual = manualTimers()
    const exit = Promise.withResolvers<number>()
    const child = fakeChild({
      exitPromise: exit.promise,
      stdout: streamWhoseCancelNeverSettles(chunk("partial")),
      stderr: streamThatCloses(),
      onKill: (signal) => {
        if (signal === "SIGTERM") exit.resolve(0)
      },
    })
    const runner = createVersionProbeRunner({
      timers: manual.timers,
      timeoutMs: 25,
      sleep: async () => {},
      spawn: () => child,
    })
    const running = runner.run(["zellij", "--version"])
    manual.advance(25)
    await Bun.sleep(0)
    manual.advance(VERSION_PROBE_CANCEL_BOUND_MS)
    const outcome = await settled(running)
    expect(outcome).toBeInstanceOf(AggregateError)
    const errors = (outcome as AggregateError).errors
    expect(errors.some((error) => error instanceof Error && error.message.includes("budget"))).toBe(true)
    expect(
      errors.some(
        (error) =>
          error instanceof Error && error.message.includes("stdout") && error.message.includes("did not cancel"),
      ),
    ).toBe(true)
    expect(manual.pending()).toBe(0)
  })

  test("a kill that throws still cancels both pipes and keeps the kill and reap evidence", async () => {
    const manual = manualTimers()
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
    const runner = createVersionProbeRunner({
      timers: manual.timers,
      timeoutMs: 25,
      sleep: async () => {},
      spawn: () => child,
    })
    const running = runner.run(["zellij", "--version"])
    manual.advance(25)
    const outcome = await settled(running)
    expect(outcome).toBeInstanceOf(AggregateError)
    const errors = (outcome as AggregateError).errors
    expect(errors).toContain(killFailure)
    expect(errors.some((error) => error instanceof Error && error.message.includes("budget"))).toBe(true)
    expect(errors.some((error) => error instanceof Error && error.message.includes("reaped"))).toBe(true)
    expect(child.signals).toEqual(["SIGTERM", "SIGKILL"])
    expect(cancelled).toEqual(["stdout", "stderr"])
    expect(manual.pending()).toBe(0)
  })

  test("an abort raised inside the spawn stops the probe though its listener was installed after", async () => {
    const manual = manualTimers()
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
    const runner = createVersionProbeRunner({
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
    expect(manual.pending()).toBe(0)
  })

  test("a rejected exit observation never escapes as an unhandled rejection and leaves no timer", async () => {
    const observed: unknown[] = []
    const listener = (reason: unknown): void => {
      observed.push(reason)
    }
    process.on("unhandledRejection", listener)
    try {
      const manual = manualTimers()
      const exit = Promise.withResolvers<number>()
      const reaping = new Error("the probe could not be observed")
      const child = fakeChild({
        exitPromise: exit.promise,
        onKill: (signal) => {
          if (signal === "SIGTERM") exit.reject(reaping)
        },
      })
      const runner = createVersionProbeRunner({
        timers: manual.timers,
        timeoutMs: 25,
        sleep: async () => {},
        spawn: () => child,
      })
      const running = runner.run(["zellij", "--version"])
      manual.advance(25)
      const outcome = await settled(running)
      expect(outcome).toBeInstanceOf(AggregateError)
      expect((outcome as AggregateError).errors).toContain(reaping)
      expect(manual.pending()).toBe(0)
      await Bun.sleep(0)
    } finally {
      process.off("unhandledRejection", listener)
    }
    expect(observed).toEqual([])
  })
})
