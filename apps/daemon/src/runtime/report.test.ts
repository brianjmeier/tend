import { afterEach, describe, expect, spyOn, test } from "bun:test"

import { createDaemonLog, daemonLog } from "./daemon-log"
import { report, reportFailure, reporter, reporterOf } from "./report"

afterEach(() => { daemonLog.bind(createDaemonLog({})) })

describe("report", () => {
  test("the default reporter writes an error line through the daemon log", () => {
    const lines: string[] = []
    const fake = createDaemonLog({ stderrFd: null })
    const spy = spyOn(fake, "error").mockImplementation((message, detail) => { lines.push(`${message}|${(detail as Error).message}`) })
    daemonLog.bind(fake)
    report("[tend] a stop failed:", new Error("boom"))
    expect(lines).toEqual(["[tend] a stop failed:|boom"])
    spy.mockRestore()
  })

  test("reporterOf keeps an owner's own reporter and falls back to the daemon's", () => {
    const own = () => {}
    expect(reporterOf(own)).toBe(own)
    expect(reporterOf(undefined)).toBe(report)
  })

  test("reportFailure delivers a rejection under its sentence, and the seam is spy-able", async () => {
    const seen: unknown[][] = []
    const spy = spyOn(reporter, "report").mockImplementation((message, detail) => { seen.push([message, detail]) })
    const failure = new Error("late")
    await Promise.reject(failure).catch(reportFailure("[tend] it did not close cleanly:"))
    expect(seen).toEqual([["[tend] it did not close cleanly:", failure]])
    spy.mockRestore()
  })
})
