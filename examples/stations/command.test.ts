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
  const writer = await openStateWriter({ scope: runtime.scope("writer"), stateDirectory: directory })
  await writer.write((document) => ({
    ...document,
    stations: [stationRecord()],
  }))
  const managedWork = createManagedWorkScope({ scope: runtime.scope("hosting") })
  return {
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
      const runner = createRunner(world.handle, {
        timeoutMs: 20,
        termGraceMs: 20,
      })
      await expect(
        runner.run([process.execPath, "-e", "setTimeout(() => {}, 250)"]),
      ).rejects.toThrow("timed out")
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
    const runner = workersRunner(world.handle, {
      timeoutMs: 30,
      termGraceMs: 20,
    })
    const old = startLoopHost({ scope: runtime.scope("hosting"),
      stationId: "bounded",
      everyMs: 30_000,
      run: async () => {
        await runner.run([process.execPath, "-e", "setTimeout(() => {}, 250)"])
      },
      handle: world.handle,
      writer: world.writer,
      stationProps: world.stationProps,
    })
    let replacementRuns = 0
    const replacement = startLoopHost({ scope: runtime.scope("hosting"),
      stationId: "bounded",
      everyMs: 30_000,
      run: async () => {
        replacementRuns += 1
      },
      handle: world.handle,
      writer: world.writer,
      stationProps: world.stationProps,
    })

    const started = performance.now()
    const oldRetired = old.stop()
    await replacement.settled()
    expect(replacementRuns).toBe(1)
    await Promise.all([oldRetired, replacement.stop()])
    expect(performance.now() - started).toBeLessThan(200)
  })

  test("managed retirement kills and reaps work without a public signal", async () => {
    const world = await loopWorld()
    const runner = workersRunner(world.handle, {
      timeoutMs: 10_000,
      termGraceMs: 20,
    })
    const running = runner.run([
      process.execPath,
      "-e",
      "setTimeout(() => {}, 10_000)",
    ])
    const retired = new Error("retired activation")

    const draining = world.managedWork.retire(retired)
    await expect(running).rejects.toBe(retired)
    await draining
  })

  test("teardown escalates past ignored TERM and drains inherited-pipe descendants", async () => {
    const world = await loopWorld()
    const runner = workersRunner(world.handle, {
      timeoutMs: 20,
      termGraceMs: 20,
    })
    await expect(
      runner.run([
        process.execPath,
        "-e",
        'process.on("SIGTERM", () => {}); setTimeout(() => {}, 500)',
      ]),
    ).rejects.toThrow("timed out")

    const parent = [
      'const { spawn } = require("node:child_process")',
      'const child = spawn(process.execPath, ["-e", "setTimeout(() => {}, 500)"], {',
      '  stdio: ["ignore", "inherit", "inherit"],',
      "})",
      "child.unref()",
    ].join("\n")
    await expect(
      runner.run([process.execPath, "-e", parent]),
    ).rejects.toThrow("timed out")
  })

  test("normal completion drains large stdout and stderr before resolving", async () => {
    const world = await loopWorld()
    const runner = workersRunner(world.handle)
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
