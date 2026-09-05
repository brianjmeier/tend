import { expect, test } from "bun:test"
import { mkdtemp } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { prepareContextActivation } from "./context-activation"
import { openStateWriter } from "../state/state-writer"

test("one retirement closes admission and joins managed work and the loop exactly once", async () => {
  const writer = await openStateWriter({
    stateDirectory: await mkdtemp(join(tmpdir(), "tend-activation-")),
  })
  let releaseManaged!: () => void
  const managedDrain = new Promise<void>((resolve) => { releaseManaged = resolve })
  let releaseLoop!: () => void
  const loopDrain = new Promise<void>((resolve) => { releaseLoop = resolve })
  let starts = 0
  let stops = 0
  let teardowns = 0
  const tracked: Promise<void>[] = []
  const activation = prepareContextActivation({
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
    teardown: () => { teardowns += 1; return managedDrain },
  })).catch(() => {})
  const retirement = activation.retire()
  expect(activation.retire()).toBe(retirement)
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
  await writer.close()
})
