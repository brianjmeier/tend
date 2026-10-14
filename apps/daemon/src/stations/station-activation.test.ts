import { testClock } from "../../../../packages/protocol/src/test-clock"
import { afterAll as removeTemporaryDirectoriesAfterAll } from "bun:test"
import { rm as removeTemporaryDirectory } from "node:fs/promises"

const createdTemporaryDirectories: string[] = []
const mkdtemp = async (prefix: string): Promise<string> => {
  const directory = await createTemporaryDirectory(prefix)
  createdTemporaryDirectories.push(directory)
  return directory
}

import { expect, test } from "bun:test"
import { mkdtemp as createTemporaryDirectory } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { prepareStationActivation } from "./station-activation"
import { openStateWriter } from "../state/state-writer"
import { createDaemonRuntime } from "../runtime/daemon-runtime"

test("one retirement closes admission and joins managed work and the loop exactly once", async () => {
  const runtime = createDaemonRuntime()
  const writer = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"),
    stateDirectory: await mkdtemp(join(tmpdir(), "tend-activation-")),
  })
  let releaseManaged!: () => void
  const managedDrain = new Promise<void>((resolve) => { releaseManaged = resolve })
  let releaseLoop!: () => void
  const loopDrain = new Promise<void>((resolve) => { releaseLoop = resolve })
  let starts = 0
  let stops = 0
  let teardowns = 0
  let reentered: Promise<void> | undefined
  const parent = runtime.scope("hosting")
  const activation = prepareStationActivation({
    scope: parent,
    stationId: "work",
    writer,
    prepareLoop: () => ({
      host: {
        start: () => {},
        settled: () => loopDrain,
        stop: () => { stops += 1; return loopDrain },
      },
      prepareStart: () => () => { starts += 1 },
    }),
  })
  await expect(activation.handle.draw(null)).rejects.toThrow("retired")
  activation.install()
  activation.start()
  const managed = activation.handle.manage(() => ({
    result: new Promise<void>(() => {}),
    teardown: () => { teardowns += 1; reentered = activation.retire(); return managedDrain },
  })).catch(() => {})
  const retirement = activation.retire()
  expect(activation.retire()).toBe(retirement)
  expect(reentered).toBe(retirement)
  expect(starts).toBe(1)
  expect(stops).toBe(1)
  expect(teardowns).toBe(1)
  expect(parent.activeChildren).toBe(1)
  let retired = false
  void retirement.then(() => { retired = true })
  releaseManaged()
  await managed
  await Promise.resolve()
  expect(retired).toBe(false)
  releaseLoop()
  await retirement
  activation.start()
  expect(starts).toBe(1)
  expect(parent.activeChildren).toBe(0)
  await runtime.dispose()
  await writer.close()
})

test("failed start preparation disposes its candidate without running authored code", async () => {
  const runtime = createDaemonRuntime()
  const parent = runtime.scope("hosting")
  const writer = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory: await mkdtemp(join(tmpdir(), "tend-activation-failed-")) })
  let starts = 0
  let stops = 0
  expect(() => prepareStationActivation({
    scope: parent, stationId: "work", writer,
    prepareLoop: () => ({
      host: { start: () => { starts++ }, stop: async () => { stops++ }, settled: async () => {} },
      prepareStart: () => { throw new Error("preparation refused") },
    }),
  })).toThrow("preparation refused")
  expect(parent.activeChildren).toBe(1)
  for (let attempt = 0; attempt < 50 && parent.activeChildren > 0; attempt++) {
    await new Promise(resolve => setTimeout(resolve, 0))
  }
  expect(starts).toBe(0)
  expect(stops).toBe(1)
  expect(parent.activeChildren).toBe(0)
  await runtime.dispose()
  await writer.close()
})

test("repeated completed activations detach from their hosting parent", async () => {
  const runtime = createDaemonRuntime()
  const parent = runtime.scope("hosting")
  const writer = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory: await mkdtemp(join(tmpdir(), "tend-activation-cycles-")) })
  for (let index = 0; index < 50; index++) {
    const activation = prepareStationActivation({ scope: parent, stationId: "work", writer })
    activation.install()
    await activation.retire()
  }
  expect(parent.activeChildren).toBe(0)
  await runtime.dispose()
  await writer.close()
})

test("the activation's signal aborts the moment it begins to retire, before its owners drain", async () => {
  const runtime = createDaemonRuntime()
  const writer = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"),
    stateDirectory: await mkdtemp(join(tmpdir(), "tend-activation-signal-")),
  })
  const loopDrain = Promise.withResolvers<void>()
  const activation = prepareStationActivation({
    scope: runtime.scope("hosting"),
    stationId: "work",
    writer,
    prepareLoop: () => ({
      host: { start: () => {}, settled: () => loopDrain.promise, stop: () => loopDrain.promise },
      prepareStart: () => () => {},
    }),
  })
  activation.install()
  activation.start()
  expect(activation.signal.aborted).toBe(false)

  const retirement = activation.retire()

  expect(activation.signal.aborted).toBe(true)
  expect(String(activation.signal.reason)).toContain("retired")
  loopDrain.resolve()
  await retirement
  await runtime.dispose()
  await writer.close()
})

removeTemporaryDirectoriesAfterAll(async () => {
  await Promise.all(createdTemporaryDirectories.splice(0).map((directory) => removeTemporaryDirectory(directory, { recursive: true, force: true })))
})
