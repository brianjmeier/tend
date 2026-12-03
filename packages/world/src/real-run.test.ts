import { afterAll, describe, expect, test } from "bun:test"
import { mkdtemp, readFile, realpath, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { realWorld } from "./real"

const world = realWorld()
const ROOT = await realpath(await mkdtemp(join(tmpdir(), "tend-run-")))
let made = 0

afterAll(async () => {
  await rm(ROOT, { recursive: true, force: true })
})

const fifo = async (): Promise<string> => {
  made += 1
  const path = join(ROOT, `told-${made}`)
  const output = await world.processes.run({ program: "mkfifo", args: [path], cwd: ROOT, env: [["PATH", "/usr/bin:/bin"]], stdin: new Uint8Array() }, null)
  if (output.exit.kind !== "code" || output.exit.code !== 0) throw new Error(`mkfifo ${path} failed`)
  return path
}

const shell = (script: string, told: string, signal: AbortSignal): Promise<unknown> =>
  world.processes.run({ program: "/bin/sh", args: ["-c", script, "sh", told], cwd: ROOT, env: [["PATH", "/usr/bin:/bin"]], stdin: new Uint8Array() }, signal).catch((error: unknown) => error)

describe("a process run is stopped by a signal it can clean up after", () => {
  test("an abort sends TERM first, which a program can trap and act on", async () => {
    const told = await fifo()
    const stop = new AbortController()
    const running = shell(`trap 'echo cleaned > "$1"; exit 7' TERM; echo ready > "$1"; while :; do sleep 0.02; done`, told, stop.signal)
    expect(await readFile(told, "utf8")).toBe("ready\n")
    stop.abort(new Error("cut"))
    expect(await readFile(told, "utf8")).toBe("cleaned\n")
    expect(await running).toEqual(new Error("cut"))
  })
})
