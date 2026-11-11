import { afterEach, beforeEach, expect, test } from "bun:test"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { PALETTE_HISTORY_BOUNDS } from "../../../../packages/protocol/src/palette-history"
import { MINUTE, testClock } from "../../../../packages/protocol/src/test-clock"
import { createDaemonRuntime, type DaemonRuntime } from "../runtime/daemon-runtime"
import { nodePaletteHistoryFiles, openPaletteHistory } from "./palette-history"

let runtime: DaemonRuntime
const directories: string[] = []
beforeEach(() => { runtime = createDaemonRuntime() })
afterEach(async () => {
  await runtime.dispose()
  await Promise.all(directories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })))
})

const open = async (limit: number = PALETTE_HISTORY_BOUNDS.runs) => {
  const directory = await mkdtemp(join(tmpdir(), "tend-palette-history-"))
  directories.push(directory)
  const clock = testClock({ startsAt: Date.parse("2026-11-11T12:00:00Z") })
  const path = join(directory, "palette-history.json")
  const openAt = () => openPaletteHistory({ path, files: nodePaletteHistoryFiles, scope: runtime.scope("services"), clock, limit })
  return { clock, path, openAt, history: await openAt() }
}

test("runs read back as newest-first distinct rows with each row's uses, and the last row each query picked", async () => {
  const { clock, history, openAt } = await open()
  await history.record("session-a", "ass")
  await clock.advance(MINUTE)
  await history.record("session-b", "")
  await clock.advance(MINUTE)
  await history.record("session-a", "ASS ")
  await clock.advance(MINUTE)
  await history.record("session-c", "ass")
  const expected = {
    rows: [
      { row: "session-c", uses: [clock.at(3 * MINUTE)] },
      { row: "session-a", uses: [clock.at(2 * MINUTE), clock.at(0)] },
      { row: "session-b", uses: [clock.at(MINUTE)] },
    ],
    picks: [{ query: "ass", row: "session-c", at: clock.at(3 * MINUTE) }],
  }
  expect(history.read()).toEqual(expected)
  await history.close()
  const reopened = await openAt()
  expect(reopened.read()).toEqual(expected)
})

test("history beyond the bound is dropped, oldest first", async () => {
  const { clock, history } = await open(3)
  for (const row of ["one", "two", "three", "four"]) {
    await history.record(row, "")
    await clock.advance(MINUTE)
  }
  expect(history.read().rows.map((use) => use.row)).toEqual(["four", "three", "two"])
})

test("an unreadable file is left as it is and reading says why", async () => {
  const { path, openAt } = await open()
  await Bun.write(path, "{ not json")
  const history = await openAt()
  expect(() => history.read()).toThrow(/does not read: it is not JSON.*Move it aside/)
  expect(await Bun.file(path).text()).toBe("{ not json")
})
