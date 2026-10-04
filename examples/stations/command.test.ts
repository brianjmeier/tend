import { testClock } from "../../packages/protocol/src/test-clock"
import { createDaemonRuntime, type DaemonRuntime } from "../../apps/daemon/src/runtime/daemon-runtime"
import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { mkdtemp, readFile, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { startLoopHost } from "../../apps/daemon/src/stations/loop-host"
import type { StationRecord } from "../../apps/daemon/src/state/state-document"
import { openStateWriter } from "../../apps/daemon/src/state/state-writer"
import { makeTendHandle } from "../../apps/daemon/src/sessions/tend-handle"
import { STATION_CLOSURE } from "../../apps/daemon/src/sessions/session-mail"
import { createManagedWorkScope } from "../../apps/daemon/src/stations/managed-work"
import { createCommandRunner as workersRunner } from "./workers/command"
import { createCommandRunner as plannerRunner } from "./planner/command"
import { createCommandRunner as babysittersRunner } from "./pr-babysitters/command"
import { createCommandRunner as reviewersRunner } from "./pr-reviewers/command"

let runtime: DaemonRuntime
beforeEach(() => { runtime = createDaemonRuntime() })

const temporary: string[] = []

afterEach(async () => {
  await runtime.dispose()
  await Promise.all(temporary.splice(0).map((path) => rm(path, { recursive: true, force: true })))
})

const stationRecord = (): StationRecord => ({
  id: "bounded",
  title: "Bounded",
  updatedRevision: 0,
  draw: null,
  view: null,
  pendingVersion: null,
  conditions: [],
  sessions: [],
})

const loopWorld = async () => {
  const directory = await mkdtemp(join(tmpdir(), "tend-command-loop-"))
  temporary.push(directory)
  const writer = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory: directory })
  await writer.write((document) => ({
    ...document,
    stations: [stationRecord()],
  }))
  const managedWork = createManagedWorkScope({ scope: runtime.scope("hosting") })
  const clock = testClock({ startsAt: 0 })
  let spawnEvent = Promise.withResolvers<void>()
  const io = {
    timers: clock.timers,
    spawn: ((argv: string[], options: { detached: true; stdin: "ignore"; stdout: "pipe"; stderr: "pipe"; cwd?: string }) => {
      const child = Bun.spawn(argv, options)
      spawnEvent.resolve()
      return child
    }) as typeof Bun.spawn,
    signal: process.kill,
  }
  return {
    directory, clock, io, nextSpawn: () => { spawnEvent = Promise.withResolvers<void>(); return spawnEvent.promise },
    writer,
    managedWork,
    handle: makeTendHandle({ stationId: "bounded", writer, managedWork, running: STATION_CLOSURE }),
    stationProps: () => ({ machine: "local", id: "bounded", title: "Bounded", sessions: [], requests: [], asked: [], fallback: null }),
  }
}

describe("the independently copied command runners", () => {
  test("all four copies bound and reap a non-settling child", async () => {
    const world = await loopWorld()
    for (const createRunner of [
      workersRunner,
      plannerRunner,
      babysittersRunner,
      reviewersRunner,
    ]) {
      const runner = createRunner(world.handle, world.io, {
        timeoutMs: 20,
        termGraceMs: 20,
      })
      const started = world.nextSpawn()
      const refused = runner.run([process.execPath, "-e", "setTimeout(() => {}, 250)"]).then(() => null, error => error as Error)
      await started
      await world.clock.advance(40)
      expect((await refused)?.message).toContain("timed out")
    }
  })

  test("the full-source copies stay identical", async () => {
    const sources = await Promise.all(
      ["workers", "planner", "pr-babysitters", "pr-reviewers"].map((name) =>
        readFile(join(import.meta.dir, name, "command.ts"), "utf8"),
      ),
    )
    expect(new Set(sources).size).toBe(1)
  })

  test("bounded loop work lets replacement and shutdown drain", async () => {
    const world = await loopWorld()
    const runner = workersRunner(world.handle, world.io, {
      timeoutMs: 30,
      termGraceMs: 20,
    })
    const childStarted = world.nextSpawn()
    const old = startLoopHost({ timers: testClock({ startsAt: 0 }).timers, scope: runtime.scope("hosting"),
      stationId: "bounded",
      everyMs: 30_000,
      run: async () => {
        await runner.run([process.execPath, "-e", "setTimeout(() => {}, 250)"])
      },
      handle: world.handle,
      writer: world.writer,
      stationProps: world.stationProps,
    })
    await childStarted
    let replacementRuns = 0
    const replacement = startLoopHost({ timers: testClock({ startsAt: 0 }).timers, scope: runtime.scope("hosting"),
      stationId: "bounded",
      everyMs: 30_000,
      run: async () => {
        replacementRuns += 1
      },
      handle: world.handle,
      writer: world.writer,
      stationProps: world.stationProps,
    })

    const oldRetired = old.stop()
    await world.clock.advance(50)
    await replacement.settled()
    expect(replacementRuns).toBe(1)
    await Promise.all([oldRetired, replacement.stop()])
  })

  test("managed retirement kills and reaps work without a public signal", async () => {
    const world = await loopWorld()
    const runner = workersRunner(world.handle, world.io, {
      timeoutMs: 10_000,
      termGraceMs: 20,
    })
    const childStarted = world.nextSpawn()
    const running = runner.run([
      process.execPath,
      "-e",
      "setTimeout(() => {}, 10_000)",
    ])
    await childStarted
    const retired = new Error("retired activation")

    const draining = world.managedWork.retire(retired)
    const refused = running.then(() => null, error => error)
    await world.clock.advance(20)
    expect(await refused).toBe(retired)
    await draining
  })

  test("teardown escalates past ignored TERM and drains inherited-pipe descendants", async () => {
    const world = await loopWorld()
    const marked = (name: string) => {
      const ready = Promise.withResolvers<void>()
      const io = { ...world.io, spawn: ((argv: string[], options: { detached: true; stdin: "ignore"; stdout: "pipe"; stderr: "pipe"; cwd?: string }) => {
        const child = world.io.spawn(argv, options)
        const stdout = child.stdout.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
          transform(bytes, controller) { ready.resolve(); controller.enqueue(bytes) },
        }))
        return new Proxy(child, { get(target, key) {
          if (key === "stdout") return stdout
          const value = Reflect.get(target, key, target)
          return typeof value === "function" ? value.bind(target) : value
        } })
      }) as typeof Bun.spawn }
      return { ready: ready.promise, path: join(world.directory, name), runner: workersRunner(world.handle, io, { timeoutMs: 20, termGraceMs: 20 }) }
    }
    const ignoring = marked("ignoring-term")
    const ignoringPeer = `process.on("SIGTERM", () => {}); require("node:fs").writeFileSync(${JSON.stringify(ignoring.path)}, "ready"); process.stdout.write("ready"); setInterval(() => {}, 1000)`
    const ignored = ignoring.runner.run([process.execPath, "-e", ignoringPeer]).then(() => null, error => error as Error)
    await ignoring.ready
    expect(await readFile(ignoring.path, "utf8")).toBe("ready")
    await world.clock.advance(40)
    expect((await ignored)?.message).toContain("timed out")

    const descendant = marked("inherited-pipes")
    const descendantPeer = `require("node:fs").writeFileSync(${JSON.stringify(descendant.path)}, "ready"); process.stdout.write("ready"); setInterval(() => {}, 1000)`
    const parent = `const { spawn } = require("node:child_process"); const child = spawn(process.execPath, ["-e", ${JSON.stringify(descendantPeer)}], { stdio: ["ignore", "inherit", "inherit"] }); child.unref()`
    const inherited = descendant.runner.run([process.execPath, "-e", parent]).then(() => null, error => error as Error)
    await descendant.ready
    expect(await readFile(descendant.path, "utf8")).toBe("ready")
    await world.clock.advance(40)
    expect((await inherited)?.message).toContain("timed out")
  })

  test("normal completion drains large stdout and stderr before resolving", async () => {
    const world = await loopWorld()
    const runner = workersRunner(world.handle, world.io)
    const bytes = 512 * 1_024
    const result = await runner.run([
      process.execPath,
      "-e",
      `process.stdout.write("o".repeat(${bytes})); process.stderr.write("e".repeat(${bytes}))`,
    ])

    expect(result.stdout).toHaveLength(bytes)
    expect(result.stderr).toHaveLength(bytes)
  })
})
