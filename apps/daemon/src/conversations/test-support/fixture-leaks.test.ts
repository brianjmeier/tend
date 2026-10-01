import { afterEach, expect, test } from "bun:test"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { alive } from "./detached-group"
import { until } from "./waits"

/* Incident 2026-10-01: a test run that died left its fixtures' busy loops
   spinning under launchd until the machine starved. Each case stands in for
   that run — a process that starts a fixture and is then SIGKILLed — and
   proves nothing it started outlives it. */

const detachedGroup = new URL("./detached-group.ts", import.meta.url).pathname
const ndjsonChild = new URL("./ndjson-lifecycle-child.ts", import.meta.url).pathname
const piChild = new URL("./pi-lifecycle-child.ts", import.meta.url).pathname

const strays: number[] = []
const directories: string[] = []
afterEach(() => {
  for (const pid of strays.splice(0)) { try { process.kill(pid, 9) } catch { /* gone */ } }
  for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true })
})

const standInRun = async (source: string): Promise<number[]> => {
  const run = Bun.spawn([process.execPath, "-e", source], { stdin: "ignore", stdout: "pipe", stderr: "inherit" })
  strays.push(run.pid)
  const reader = run.stdout.getReader()
  const { value } = await reader.read()
  const started = JSON.parse(new TextDecoder().decode(value).trim()) as number[]
  strays.push(...started)
  for (const pid of started) expect(alive(pid)).toBe(true)
  run.kill(9)
  await run.exited
  return started
}

const allGone = (pids: number[]) => pids.some(alive) ? undefined : true

test("a detached group's leader and loop end when the run that spawned them is killed", async () => {
  const started = await standInRun(`
    const { spawnDetachedGroup } = await import(${JSON.stringify(detachedGroup)})
    const group = await spawnDetachedGroup()
    console.log(JSON.stringify([group.leader, group.loop]))
    setInterval(() => {}, 1000)`)
  expect(await until(() => allGone(started), "the detached group to end", 4_000)).toBe(true)
})

test("the ndjson child's background loop ends when the run that spawned the child is killed", async () => {
  const directory = mkdtempSync(join(tmpdir(), "tend-fixture-leaks-"))
  directories.push(directory)
  const started = await standInRun(`
    const child = Bun.spawn([process.execPath, ${JSON.stringify(ndjsonChild)}, "--control-directory", ${JSON.stringify(directory)}, "--background-loop", "--ignore-term"],
      { detached: true, stdin: "pipe", stdout: "ignore", stderr: "ignore" })
    const note = async (name) => { for (;;) { const text = await Bun.file(${JSON.stringify(directory)} + "/" + name).text().catch(() => ""); if (text !== "") return Number(text); await Bun.sleep(5) } }
    console.log(JSON.stringify([await note("pid"), await note("loop-pid")]))
    setInterval(() => {}, 1000)`)
  expect(await until(() => allGone(started), "the ndjson child and its loop to end", 4_000)).toBe(true)
})

test("a pi child that ignores SIGTERM ends when the run that spawned it is killed", async () => {
  const directory = mkdtempSync(join(tmpdir(), "tend-fixture-leaks-"))
  directories.push(directory)
  const started = await standInRun(`
    const child = Bun.spawn([process.execPath, ${JSON.stringify(piChild)}, "--control-directory", ${JSON.stringify(directory)}, "--ignore-term"],
      { detached: true, stdin: "pipe", stdout: "ignore", stderr: "ignore" })
    const note = async (name) => { for (;;) { const text = await Bun.file(${JSON.stringify(directory)} + "/" + name).text().catch(() => ""); if (text !== "") return Number(text); await Bun.sleep(5) } }
    console.log(JSON.stringify([await note("pid")]))
    setInterval(() => {}, 1000)`)
  expect(await until(() => allGone(started), "the pi child to end", 4_000)).toBe(true)
})
