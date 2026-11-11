import { expect, test } from "bun:test"
import { writeFile } from "node:fs/promises"
import { join } from "node:path"

import { testClock } from "../../../../packages/protocol/src/test-clock"
import { PID_FILE_PROBE_MS, pidFileArrives } from "./pid-file"
import { temporaryDirectories } from "./temporary-directories"

const directories = temporaryDirectories()

test("a pid file written after the first probe arrives at the next probe", async () => {
  const clock = testClock({ startsAt: 0 })
  const file = join(await directories.create("tend-pid-file-"), "zellij.pid")
  const arrived = pidFileArrives(file, clock.timers)
  await clock.whenPending(pending => pending.includes(PID_FILE_PROBE_MS))
  await writeFile(file, "4242\n")
  await clock.advance(PID_FILE_PROBE_MS)
  expect(await arrived).toBe(4242)
})

test("a pid file that never arrives is refused at the bound, not before", async () => {
  const clock = testClock({ startsAt: 0 })
  const file = join(await directories.create("tend-pid-file-"), "zellij.pid")
  const bound = 3 * PID_FILE_PROBE_MS
  let outcome: string | undefined
  const arrived = pidFileArrives(file, clock.timers, bound).catch((error: Error) => { outcome = error.message })
  for (let elapsed = 0; elapsed < bound; elapsed += PID_FILE_PROBE_MS) {
    await clock.whenPending(pending => pending.length > 0)
    expect(outcome).toBeUndefined()
    await clock.advance(PID_FILE_PROBE_MS)
  }
  await arrived
  expect(clock.now()).toBe(bound)
  expect(outcome).toBe(`No pid arrived in zellij.pid within ${bound}ms.`)
})
