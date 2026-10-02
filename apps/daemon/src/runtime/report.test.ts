import { afterEach, describe, expect, test } from "bun:test"
import { mkdtemp, readFile, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { createDaemonLog, daemonLog } from "./daemon-log"
import { report, reportFailure, reporterOf } from "./report"

/* The process-wide log is bound to a private file for one test and handed
   back to its stderr default afterwards, with the file removed. */
const roots: string[] = []
afterEach(async () => {
  daemonLog.bind(createDaemonLog({ now: () => new Date(0) }))
  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true })
})
const logToFile = async () => {
  const root = await mkdtemp(join(tmpdir(), "tend-report-")); roots.push(root)
  const path = join(root, "daemon.log")
  daemonLog.bind(createDaemonLog({ path, stderrFd: null, now: () => new Date("2026-09-23T00:00:00.000Z") }))
  return () => readFile(path, "utf8")
}

describe("report", () => {
  test("the default reporter writes an error line through the daemon log", async () => {
    const read = await logToFile()
    report("[tend] a stop failed:", new Error("boom"))
    const written = await read()
    expect(written.startsWith("2026-09-23T00:00:00.000Z error [tend] a stop failed:\n    Error: boom")).toBe(true)
  })

  test("reporterOf keeps an owner's own reporter and falls back to the daemon's", () => {
    const own = () => {}
    expect(reporterOf(own)).toBe(own)
    expect(reporterOf(undefined)).toBe(report)
  })

  test("reportFailure delivers a rejection under its sentence, to the owner's reporter or the daemon log", async () => {
    const seen: unknown[][] = []
    const failure = new Error("late")
    await Promise.reject(failure).catch(reportFailure("[tend] it did not close cleanly:", (message, detail) => { seen.push([message, detail]) }))
    expect(seen).toEqual([["[tend] it did not close cleanly:", failure]])

    const read = await logToFile()
    await Promise.reject(failure).catch(reportFailure("[tend] it did not close cleanly:"))
    expect((await read()).startsWith("2026-09-23T00:00:00.000Z error [tend] it did not close cleanly:\n    Error: late")).toBe(true)
  })
})
