import { beforeEach as beforeRuntime, afterEach as afterRuntime } from "bun:test"
import { ALL_ACCOUNTS_HERE } from "../test-support/accounts"
import { createDaemonRuntime, type DaemonRuntime } from "../runtime/daemon-runtime"
let runtime: DaemonRuntime
beforeRuntime(() => { runtime = createDaemonRuntime() })
afterRuntime(() => runtime.dispose())
import { expect, test, setDefaultTimeout } from "bun:test"

setDefaultTimeout(30_000)
import { access, mkdir, rm, writeFile } from "node:fs/promises"
import { dirname, join } from "node:path"

import { fingerprintStationDirectories } from "./station-discovery"
import { invokeStationDiscoveryWorker, StationDiscoveryWorkerCancelled } from "./station-discovery-worker-client"
import type { StationDiscoveryWorker } from "./station-discovery-worker-protocol"
import { startStationHosting } from "./station-hosting"
import { openStateWriter } from "../state/state-writer"
import { NO_MODEL_DISCOVERY } from "../test-support/test-daemon"
import { testIds } from "../test-support/ids"
import { testClock } from "../../../../packages/protocol/src/test-clock"
import { temporaryDirectories } from "../test-support/temporary-directories"

const temporary = temporaryDirectories()

const createContext = async (root: string, name: string, label: string) => {
  const directory = join(root, name)
  await mkdir(directory)
  await writeFile(
    join(directory, "tend.station.ts"),
    `import { defineStation, local } from "tend"
export default defineStation({ starterBoard: "blank", childRoles: [], id: ${JSON.stringify(name)}, title: ${JSON.stringify(label)}, machine: local({ terminal: "zellij" }) })`,
  )
  await writeFile(
    join(directory, "tend.view.tsx"),
    `export default function View() { return ${JSON.stringify(label)} }`,
  )
  return directory
}

test("one worker preserves stable input order across a discovery pass", async () => {
  const root = await temporary.create("tend-discovery-worker-order-")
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
  const root = await temporary.create("tend-discovery-worker-memory-")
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
  const root = await temporary.create("tend-discovery-worker-stderr-")
  try {
    const directory = join(root, "broken")
    await mkdir(directory)
    await writeFile(join(directory, "tend.station.ts"), "export default defineStation({ starterBoard: \"blank\", childRoles: [], this is not a module")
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
  const root = await temporary.create("tend-discovery-worker-budget-")
  try {
    await createContext(root, "slow", "Slow")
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
  const root = await temporary.create("tend-discovery-runtime-")
  let spawned!: () => void
  const started = new Promise<void>((resolve) => { spawned = resolve })
  let child!: Bun.Subprocess
  let scratch!: string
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
    await expect(work).rejects.toBeInstanceOf(StationDiscoveryWorkerCancelled)
    expect(child.exitCode !== null || child.signalCode !== null).toBe(true)
    expect(await child.exited).toBeNumber()
    await expect(access(scratch)).rejects.toThrow()
    expect(() => process.kill(child.pid, 0)).toThrow()
  } finally {
    await runtime.dispose()
    await rm(root, { recursive: true, force: true })
  }
})

test("stopping hosting while discovery runs joins its child without a reconciliation or cleanup failure", async () => {
  const root = await temporary.create("tend-discovery-host-stop-")
  const stationsRoot = join(root, "stations")
  const stateDirectory = join(root, "state")
  const spawned = Promise.withResolvers<void>()
  const reported: unknown[] = []
  const clock = testClock({ startsAt: 0 })
  let child!: Bun.Subprocess
  let scratch!: string
  const worker: StationDiscoveryWorker = (request, options) => invokeStationDiscoveryWorker(request, {
    ...options,
    spawn: (spawnOptions) => {
      scratch = dirname(spawnOptions.cmd.at(-2)!)
      child = Bun.spawn({ ...spawnOptions, cmd: [process.execPath, "-e", "require('node:net').createServer(() => {}).listen(0)"] })
      spawned.resolve()
      return child
    },
  })
  try {
    await mkdir(stationsRoot)
    await createContext(stationsRoot, "owned", "Owned")
    const writer = await openStateWriter({ scope: runtime.scope("writer"), stateDirectory, now: clock.now })
    const host = startStationHosting({
      runtime, stationsRoot, stateDirectory, writer, carryRoots: [], recentViews: 1, leaseOpen: () => false, accounts: ALL_ACCOUNTS_HERE,
      discoveryWorker: worker, modelDiscovery: NO_MODEL_DISCOVERY,
      pollIntervalMs: 500, timers: clock.timers, randomId: testIds(0),
      reportReconciliationFailure: (error) => { reported.push(error) },
    })
    runtime.own(() => host.stop())
    const pending = host.tick()
    host.startPolling()
    void pending.catch(() => undefined)
    await spawned.promise
    expect(child.exitCode).toBeNull()
    await runtime.dispose()
    await expect(pending).rejects.toBeInstanceOf(StationDiscoveryWorkerCancelled)
    expect(reported).toEqual([])
    expect(clock.armed()).toBe(0)
    expect(writer.current().stations).toEqual([])
    expect(await child.exited).toBeNumber()
    expect(() => process.kill(child.pid, 0)).toThrow()
    await expect(access(scratch)).rejects.toThrow()
  } finally {
    await runtime.dispose()
    await rm(root, { recursive: true, force: true })
  }
})

test("an unexpected worker interruption during stop remains a shutdown failure", async () => {
  const root = await temporary.create("tend-discovery-unknown-stop-")
  const stationsRoot = join(root, "stations")
  const stateDirectory = join(root, "state")
  const clock = testClock({ startsAt: 0 })
  const entered = Promise.withResolvers<void>()
  const work = Promise.withResolvers<unknown>()
  const failure = new Error("InterruptedException: worker failed independently")
  let host: ReturnType<typeof startStationHosting> | undefined
  let writer: Awaited<ReturnType<typeof openStateWriter>> | undefined
  try {
    await mkdir(stationsRoot)
    await createContext(stationsRoot, "owned", "Owned")
    writer = await openStateWriter({ scope: runtime.scope("writer"), stateDirectory, now: clock.now })
    host = startStationHosting({
      runtime, stationsRoot, stateDirectory, writer, carryRoots: [], recentViews: 1, leaseOpen: () => false, accounts: ALL_ACCOUNTS_HERE,
      discoveryWorker: () => { entered.resolve(); return work.promise },
      modelDiscovery: NO_MODEL_DISCOVERY, pollIntervalMs: 0, timers: clock.timers, randomId: testIds(0),
    })
    const pending = host.tick()
    void pending.catch(() => undefined)
    await entered.promise
    const stopping = host.stop()
    void stopping.catch(() => undefined)
    work.reject(failure)
    await expect(pending).rejects.toBe(failure)
    await expect(stopping).rejects.toBe(failure)
    expect(writer.current().stations).toEqual([])
  } finally {
    work.reject(failure)
    await host?.stop().catch(() => undefined)
    await writer?.close()
    await rm(root, { recursive: true, force: true })
  }
})
