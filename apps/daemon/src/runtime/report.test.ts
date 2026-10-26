import { afterEach, describe, expect, test } from "bun:test"
import { readFile, rm } from "node:fs/promises"
import { join } from "node:path"

import { createDaemonLog, daemonLog } from "./daemon-log"
import { report, reportFailure, reporterOf, reportOnChange, reportOnChangeOrEvery } from "./report"
import { temporaryDirectories } from "../test-support/temporary-directories"

const temporary = temporaryDirectories()

const roots: string[] = []
afterEach(async () => {
  daemonLog.bind(createDaemonLog({ now: () => new Date(0) }))
  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true })
})
const logToFile = async () => {
  const root = await temporary.create("tend-report-"); roots.push(root)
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

describe("reportOnChange", () => {
  test("a state is written once, again when it changes, and again after it settles", () => {
    const seen: unknown[][] = []
    const state = reportOnChange((message, detail) => { seen.push([message, detail]) })
    const unreachable = new Error("unreachable")
    state.note("[tend] phone access remains pending:", unreachable)
    state.note("[tend] phone access remains pending:", new Error("unreachable"))
    state.note("[tend] phone access remains pending:", "the relay refused")
    state.note("[tend] phone access remains pending:", "the relay refused")
    state.settled()
    state.note("[tend] phone access remains pending:", "the relay refused")
    expect(seen).toEqual([
      ["[tend] phone access remains pending:", unreachable],
      ["[tend] phone access remains pending:", "the relay refused"],
      ["[tend] phone access remains pending:", "the relay refused"],
    ])
  })
})

describe("reportOnChangeOrEvery", () => {
  test("a standing detail is written again once the interval has passed, whatever its heading says", () => {
    const seen: unknown[][] = []
    let now = 0
    const state = reportOnChangeOrEvery((message, detail) => { seen.push([message, detail]) }, { now: () => now, everyMs: 1_000 })
    state.note("pending:", "the relay refused")
    now = 400
    state.note("pending after 2 attempts:", "the relay refused")
    now = 999
    state.note("pending after 3 attempts:", "the relay refused")
    now = 1_000
    state.note("pending after 4 attempts:", "the relay refused")
    now = 1_200
    state.note("pending after 5 attempts:", "the machine is unreachable")
    state.settled()
    state.note("pending:", "the machine is unreachable")
    expect(seen).toEqual([
      ["pending:", "the relay refused"],
      ["pending after 4 attempts:", "the relay refused"],
      ["pending after 5 attempts:", "the machine is unreachable"],
      ["pending:", "the machine is unreachable"],
    ])
  })

  test("a standing aggregate whose member changes is written at once", () => {
    const seen: unknown[] = []
    const state = reportOnChangeOrEvery((_, detail) => { seen.push(detail) }, { now: () => 0, everyMs: 1_000 })
    const first = new AggregateError([new Error("the probe said: relay.url is missing"), new Error("cleanup failed")], "probe and cleanup both failed")
    const same = new AggregateError([new Error("the probe said: relay.url is missing"), new Error("cleanup failed")], "probe and cleanup both failed")
    const changed = new AggregateError([new Error("the probe said: the marker differs"), new Error("cleanup failed")], "probe and cleanup both failed")
    state.note("pending:", first)
    state.note("pending:", same)
    state.note("pending:", changed)
    expect(seen).toEqual([first, changed])
  })

  test("a standing error whose cause changes is written at once", () => {
    const seen: unknown[] = []
    const state = reportOnChangeOrEvery((_, detail) => { seen.push(detail) }, { now: () => 0, everyMs: 1_000 })
    const first = new Error("the probe exited", { cause: new Error("relay.url is missing") })
    const same = new Error("the probe exited", { cause: new Error("relay.url is missing") })
    const changed = new Error("the probe exited", { cause: new Error("the marker differs") })
    state.note("pending:", first)
    state.note("pending:", same)
    state.note("pending:", changed)
    expect(seen).toEqual([first, changed])
  })
})
