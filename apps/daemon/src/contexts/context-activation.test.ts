import { expect, test } from "bun:test"
import { mkdtemp } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { prepareContextActivation } from "./context-activation"
import { openStateWriter } from "../state/state-writer"
import { createDaemonRuntime } from "../runtime/daemon-runtime"

test("one retirement closes admission and joins managed work and the loop exactly once", async () => {
  const runtime = createDaemonRuntime()
  const writer = await openStateWriter({ scope: runtime.scope("writer"),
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
  const tracked: Promise<void>[] = []
  const activation = prepareContextActivation({
    scope: runtime.scope("hosting"),
    contextId: "work",
    writer,
    trackRetirement: (drain) => { tracked.push(drain) },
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
  expect(tracked).toEqual([retirement])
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
  await runtime.dispose()
  await writer.close()
})

test("failed start preparation disposes its candidate without running authored code", async () => {
  const runtime = createDaemonRuntime()
  const parent = runtime.scope("hosting")
  const writer = await openStateWriter({ scope: runtime.scope("writer"), stateDirectory: await mkdtemp(join(tmpdir(), "tend-activation-failed-")) })
  const drains: Promise<void>[] = []
  let starts = 0
  let stops = 0
  expect(() => prepareContextActivation({
    scope: parent, contextId: "work", writer,
    trackRetirement: drain => { drains.push(drain) },
    prepareLoop: () => ({
      host: { start: () => { starts++ }, stop: async () => { stops++ }, settled: async () => {} },
      prepareStart: () => { throw new Error("preparation refused") },
    }),
  })).toThrow("preparation refused")
  await Promise.all(drains)
  expect(starts).toBe(0)
  expect(stops).toBe(1)
  expect(parent.activeChildren).toBe(0)
  await runtime.dispose()
  await writer.close()
})

test("repeated completed activations detach from their hosting parent", async () => {
  const runtime = createDaemonRuntime()
  const parent = runtime.scope("hosting")
  const writer = await openStateWriter({ scope: runtime.scope("writer"), stateDirectory: await mkdtemp(join(tmpdir(), "tend-activation-cycles-")) })
  for (let index = 0; index < 50; index++) {
    const activation = prepareContextActivation({
      scope: parent, contextId: "work", writer, trackRetirement: () => {},
    })
    activation.install()
    await activation.retire()
  }
  expect(parent.activeChildren).toBe(0)
  await runtime.dispose()
  await writer.close()
})
