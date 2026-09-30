import { beforeEach as beforeRuntime, afterEach as afterRuntime } from "bun:test"
import { createDaemonRuntime, type DaemonRuntime } from "../runtime/daemon-runtime"
let runtime: DaemonRuntime
beforeRuntime(() => { runtime = createDaemonRuntime() })
afterRuntime(() => runtime.dispose())
import { expect, test, setDefaultTimeout } from "bun:test"

/* Worker-per-call tests spawn real processes; under a loaded machine the
   default 5s per-test bound flakes. The bound is about hangs, not speed. */
setDefaultTimeout(30_000)
import { access, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"

import { fingerprintStationDirectories } from "./station-discovery"
import { invokeStationDiscoveryWorker } from "./station-discovery-worker-client"
import type { StationDiscoveryWorker } from "./station-discovery-worker-protocol"

const createContext = async (root: string, name: string, label: string) => {
  const directory = join(root, name)
  await mkdir(directory)
  await writeFile(
    join(directory, "tend.station.ts"),
    `import { defineStation, local } from "tend"
export default defineStation({ id: ${JSON.stringify(name)}, title: ${JSON.stringify(label)}, machine: local({ terminal: "zellij" }) })`,
  )
  await writeFile(
    join(directory, "tend.view.tsx"),
    `export default function View() { return ${JSON.stringify(label)} }`,
  )
  return directory
}

test("one worker preserves stable input order across a discovery pass", async () => {
  const root = await mkdtemp(join(tmpdir(), "tend-discovery-worker-order-"))
  try {
    const alpha = await createContext(root, "alpha", "Alpha")
    const beta = await createContext(root, "beta", "Beta")

    const [alphaFirst, betaSecond] = await fingerprintStationDirectories([
      alpha,
      beta,
    ], { runtime })
    const [betaFirst, alphaSecond] = await fingerprintStationDirectories([
      beta,
      alpha,
    ], { runtime })

    expect(alphaFirst).toEqual(alphaSecond)
    expect(betaFirst).toEqual(betaSecond)
    expect(alphaFirst).not.toEqual(betaFirst)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test("repeated fingerprints keep the caller's resident memory bounded", async () => {
  const root = await mkdtemp(join(tmpdir(), "tend-discovery-worker-memory-"))
  try {
    const directory = await createContext(root, "bounded", "Bounded")
    const harness = join(import.meta.dir, "../test-support/station-discovery-memory-harness.ts")
    const child = Bun.spawn({
      cmd: [process.execPath, harness, directory, "15"],
      stdin: "ignore",
      stdout: "pipe",
      stderr: "pipe",
    })
    const [exitCode, stdout, stderr] = await Promise.all([
      child.exited,
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
    ])
    expect(exitCode, stderr).toBe(0)
    const report = JSON.parse(stdout.trim()) as { growth: number }
    expect(report.growth).toBeLessThan(96 * 1024 * 1024)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
}, 90_000)

test("a worker says its refusal on stderr as well as in the response", async () => {
  const root = await mkdtemp(join(tmpdir(), "tend-discovery-worker-stderr-"))
  try {
    const directory = join(root, "broken")
    await mkdir(directory)
    await writeFile(join(directory, "tend.station.ts"), "export default defineStation({ this is not a module")
    const requestPath = join(root, "request.json")
    const responsePath = join(root, "response.json")
    await writeFile(requestPath, JSON.stringify({ kind: "build", entryPath: join(directory, "tend.station.ts") }))
    const child = Bun.spawn({
      cmd: [
        process.execPath,
        join(import.meta.dir, "../bootstrap/sidecar-entry.ts"),
        "--tend-station-discovery-worker",
        requestPath,
        responsePath,
      ],
      stdin: "ignore",
      stdout: "ignore",
      stderr: "pipe",
    })
    const [exitCode, stderr] = await Promise.all([child.exited, new Response(child.stderr).text()])
    expect(exitCode).toBe(0)
    const response = JSON.parse(await Bun.file(responsePath).text()) as { ok: boolean; message?: string }
    expect(response.ok).toBe(false)
    expect(stderr).toContain(`[tend] station discovery worker: ${response.message}`)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test("a worker over its time budget is killed and speaks, not parked on", async () => {
  const root = await mkdtemp(join(tmpdir(), "tend-discovery-worker-budget-"))
  try {
    await createContext(root, "slow", "Slow")
    /* A real worker needs far more than one millisecond to boot; the
       deadline fires first, the bracket kills the child, and the caller
       hears the budget named. */
    const error = await fingerprintStationDirectories([root], { runtime,
      timeoutMs: 1,
    }).then(
      () => undefined,
      (failure: unknown) => failure,
    )
    expect(error).toBeInstanceOf(Error)
    expect((error as Error).message).toContain("budget")
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})


test("runtime disposal kills the actual discovery child and removes its scratch directory", async () => {
  const root = await mkdtemp(join(tmpdir(), "tend-discovery-runtime-"))
  let spawned!: () => void
  const started = new Promise<void>((resolve) => { spawned = resolve })
  let child!: Bun.Subprocess
  let scratch!: string
  /* The daemon's own worker, with its spawn wrapped to hold the very child
     (and scratch directory) the job's bracket owns. */
  const worker: StationDiscoveryWorker = (request, options) => invokeStationDiscoveryWorker(request, { ...options,
    spawn: (spawnOptions) => {
      child = Bun.spawn(spawnOptions)
      scratch = dirname(spawnOptions.cmd.at(-2)!)
      spawned()
      return child
    } })
  try {
    const directory = await createContext(root, "owned", "Owned")
    const work = fingerprintStationDirectories([directory], { runtime, worker })
    void work.catch(() => undefined)
    await started
    expect(child.exitCode).toBeNull()
    await runtime.dispose()
    await expect(work).rejects.toThrow()
    expect(child.exitCode !== null || child.signalCode !== null).toBe(true)
    expect(await child.exited).toBeNumber()
    await expect(access(scratch)).rejects.toThrow()
    expect(() => process.kill(child.pid, 0)).toThrow()
  } finally {
    await runtime.dispose()
    await rm(root, { recursive: true, force: true })
  }
})
