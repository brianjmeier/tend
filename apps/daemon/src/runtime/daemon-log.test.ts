import { afterEach, expect, test } from "bun:test"
import { closeSync, openSync, writeSync } from "node:fs"
import { mkdir, mkdtemp, readFile, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { createDaemonLog, daemonLog, daemonLogPathFor, formatDaemonLogLine } from "./daemon-log"
import {
  DAEMON_LOG_FILENAME,
  DAEMON_LOG_GENERATIONS,
  DAEMON_LOG_ROTATE_BYTES,
} from "../../../../packages/protocol/src/daemon-log"

const roots: string[] = []
const fds: number[] = []
afterEach(async () => {
  for (const fd of fds.splice(0)) {
    try {
      closeSync(fd)
    } catch {
      /* closed by the test */
    }
  }
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })))
})

const temporaryRoot = async (): Promise<string> => {
  const root = await mkdtemp(join(tmpdir(), "tend-daemon-log-"))
  roots.push(root)
  return root
}

const captureFd = (path: string): number => {
  const fd = openSync(path, "a")
  fds.push(fd)
  return fd
}

const at = new Date("2026-09-10T08:00:00.000Z")

test("a line carries its time, level, message and an indented stack", () => {
  const error = new Error("boom")
  error.stack = "Error: boom\n    at somewhere (file.ts:1:1)"
  const line = formatDaemonLogLine(at, "error", "the writer failed", error)
  expect(line).toBe(
    "2026-09-10T08:00:00.000Z error the writer failed\n    Error: boom\n        at somewhere (file.ts:1:1)\n",
  )
  expect(formatDaemonLogLine(at, "info", "plain")).toBe("2026-09-10T08:00:00.000Z info  plain\n")
  expect(formatDaemonLogLine(at, "warn", "with data", { code: 7 })).toBe(
    "2026-09-10T08:00:00.000Z warn  with data\n    {\"code\":7}\n",
  )
})

test("an error whose stack omits its message still says the message", () => {
  /* Seen under load: Bun handed the fatal path a stack reading `Error` with
     the frames but no sentence, and the log lost the one line a person
     needed. The message is the point; the frames are the extra. */
  const error = new Error("The state document is not valid JSON.")
  error.stack = "Error\n    at <anonymous> (state-writer.ts:135:19)"
  expect(formatDaemonLogLine(at, "error", "startup", error)).toBe(
    [
      "2026-09-10T08:00:00.000Z error startup",
      "    Error: The state document is not valid JSON.",
      "        at <anonymous> (state-writer.ts:135:19)",
      "",
    ].join("\n"),
  )
  const stackless = new TypeError("no frames at all")
  stackless.stack = ""
  expect(formatDaemonLogLine(at, "error", "x", stackless)).toBe(
    "2026-09-10T08:00:00.000Z error x\n    TypeError: no frames at all\n",
  )
})

test("an aggregate's members and a cause chain are named; oversized detail is cut", () => {
  const inner = new Error("inner")
  inner.stack = "Error: inner"
  const outer = new Error("outer", { cause: inner })
  outer.stack = "Error: outer"
  const aggregate = new AggregateError([outer], "cleanup failed")
  aggregate.stack = "AggregateError: cleanup failed"
  expect(formatDaemonLogLine(at, "error", "shutdown", aggregate)).toBe(
    [
      "2026-09-10T08:00:00.000Z error shutdown",
      "    AggregateError: cleanup failed",
      "      [0] Error: outer",
      "      caused by: Error: inner",
      "",
    ].join("\n"),
  )
  const huge = formatDaemonLogLine(at, "error", "big", "x".repeat(20_000))
  expect(huge.length).toBeLessThan(10_000)
  expect(huge).toContain("more characters cut")
})

test("lines land in the file and are echoed to a stderr that is somewhere else", async () => {
  const root = await temporaryRoot()
  const path = daemonLogPathFor(root)
  expect(path).toBe(join(root, DAEMON_LOG_FILENAME))
  const stderrPath = join(root, "stderr.txt")
  const stderrFd = captureFd(stderrPath)
  const log = createDaemonLog({ path, stderrFd, now: () => at })

  log.error("first", new TypeError("bad"))
  log.info("second")
  log.close()

  const file = await readFile(path, "utf8")
  expect(file).toContain("2026-09-10T08:00:00.000Z error first\n    TypeError: bad")
  expect(file).toContain("info  second\n")
  expect(await readFile(stderrPath, "utf8")).toBe(file)
})

test("when stderr already is the log file, a line is written once", async () => {
  const root = await temporaryRoot()
  const path = daemonLogPathFor(root)
  /* The shell's hand-off: an append descriptor on the same file as stderr. */
  const shellFd = captureFd(path)
  const log = createDaemonLog({ path, stderrFd: shellFd, now: () => at })

  log.warn("once")
  log.close()

  expect(await readFile(path, "utf8")).toBe("2026-09-10T08:00:00.000Z warn  once\n")
})

test("the file rotates in place past the size, keeps its generations, and every inherited descriptor follows", async () => {
  const root = await temporaryRoot()
  const path = daemonLogPathFor(root)
  const shellFd = captureFd(path)
  const log = createDaemonLog({ path, stderrFd: shellFd, rotateBytes: 120, generations: 2, now: () => at })

  log.info("a".repeat(60))
  log.info("b".repeat(60))
  /* The second line pushed the file past 120 bytes: rotation copies and truncates. */
  expect(await readFile(`${path}.1`, "utf8")).toContain("bbbb")
  expect(await readFile(path, "utf8")).toBe("")

  /* A worker that inherited the shell's descriptor writes into the live
     file, not the retired copy — O_APPEND after truncate starts at zero. */
  writeSync(shellFd, "worker line\n")
  log.info("c".repeat(60))
  expect(await readFile(path, "utf8")).toStartWith("worker line\n2026-09-10T08:00:00.000Z info  ccc")

  log.info("d".repeat(60))
  log.info("e".repeat(60))
  const first = await readFile(`${path}.1`, "utf8")
  const second = await readFile(`${path}.2`, "utf8")
  expect(second).toContain("bbbb")
  expect(first).toContain("worker line")
  expect(first).toContain("dddd")
  expect(await readFile(path, "utf8")).toContain("eeee")
  /* Two generations only: nothing is kept as `.3`. */
  await expect(readFile(`${path}.3`, "utf8")).rejects.toThrow()
  log.close()
})

test("a missing state directory is tolerated until it exists; stderr still hears every line", async () => {
  const root = await temporaryRoot()
  const stateDirectory = join(root, "state")
  const path = daemonLogPathFor(stateDirectory)
  const stderrPath = join(root, "stderr.txt")
  const stderrFd = captureFd(stderrPath)
  const log = createDaemonLog({ path, stderrFd, now: () => at })

  expect(() => log.error("before the directory")).not.toThrow()
  await mkdir(stateDirectory, { mode: 0o700 })
  log.error("after the directory")
  log.close()

  expect(await readFile(path, "utf8")).toBe("2026-09-10T08:00:00.000Z error after the directory\n")
  expect(await readFile(stderrPath, "utf8")).toContain("before the directory")
  expect(await readFile(stderrPath, "utf8")).toContain("after the directory")
})

test("the process-wide handle forwards to whatever bootstrap bound, and closes what it replaced", async () => {
  const root = await temporaryRoot()
  const first = daemonLogPathFor(join(root))
  const second = join(root, "second.log")
  const initial = daemonLog.bind(createDaemonLog({ path: first, stderrFd: null, now: () => at }))
  daemonLog.error("to the first")
  expect(daemonLog.path).toBe(first)
  daemonLog.bind(createDaemonLog({ path: second, stderrFd: null, now: () => at }))
  daemonLog.info("to the second")
  /* The first sink was closed by the rebind: a late line through it goes
     nowhere it can throw, and the file keeps only what it heard before. */
  initial.error("late")
  expect(await readFile(first, "utf8")).toBe("2026-09-10T08:00:00.000Z error to the first\n")
  expect(await readFile(second, "utf8")).toBe("2026-09-10T08:00:00.000Z info  to the second\n")
  daemonLog.bind(createDaemonLog({ stderrFd: null, now: () => at }))
})

test("the shared constants are the documented defaults", () => {
  expect(DAEMON_LOG_FILENAME).toBe("daemon.log")
  expect(DAEMON_LOG_ROTATE_BYTES).toBe(4 * 1024 * 1024)
  expect(DAEMON_LOG_GENERATIONS).toBe(3)
})
