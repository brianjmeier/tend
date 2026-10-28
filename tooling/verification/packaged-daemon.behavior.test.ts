import { afterEach, expect, test } from "bun:test"
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { probeDaemon, type DaemonProbeReport } from "./packaged-daemon"

const directories: string[] = []
afterEach(async () => { for (const directory of directories.splice(0)) await rm(directory, { recursive: true }) })

const fixture = async (mode: string) => {
  const root = await mkdtemp("/private/tmp/tend-probe-fixture-"); directories.push(root)
  const path = join(root, "daemon.ts")
  await writeFile(path, `
import { writeFileSync, unlinkSync } from 'node:fs'
const mode = ${JSON.stringify(mode)}
const socket = process.argv[process.argv.indexOf('--socket-path') + 1]
console.log('fixture started')
console.error('fixture diagnostic')
if (mode === 'early-kill') process.kill(process.pid, 'SIGKILL')
if (mode.startsWith('startup-timeout')) { process.on('SIGTERM', () => { if (mode !== 'startup-timeout-ignore-term') process.exit(0) }); setInterval(() => {}, 1000) }
else {
  writeFileSync(socket + '.lock', String(process.pid))
  const server = Bun.serve({ unix: socket, fetch: () => mode === 'oversized-health' ? new Response('x'.repeat(17 * 1024)) : Response.json({ status: 'ready', protocolVersion: 1, daemonInstanceId: 'fixture', buildId: 'fixture' }) })
  process.on('SIGTERM', () => {
    if (mode === 'ignore-term') return
    console.log('fixture drained')
    server.stop(true)
    try { unlinkSync(socket) } catch {}
    if (mode !== 'left-lock') unlinkSync(socket + '.lock')
    process.exit(mode === 'nonzero' ? 7 : 0)
  })
}
`)
  return [process.execPath, path]
}

const STARTUP_TIMEOUT_UNDER_TEST_MS = 700
const SHUTDOWN_TIMEOUT_UNDER_TEST_MS = 300
const PROCESS_START_UNDER_LOAD_MS = 30_000

const run = async (mode: string, options: Partial<Parameters<typeof probeDaemon>[0]> = {}) => {
  let report: DaemonProbeReport
  const startupTimeoutMs = mode.startsWith("startup-timeout") ? STARTUP_TIMEOUT_UNDER_TEST_MS : undefined
  const shutdownTimeoutMs = mode.endsWith("ignore-term") ? SHUTDOWN_TIMEOUT_UNDER_TEST_MS : undefined
  try {
    report = await probeDaemon({ command: await fixture(mode), linuxArtifacts: { runtime: "/unused/runtime", daemon: "/unused/daemon", descriptor: "/unused/descriptor" }, startupTimeoutMs, shutdownTimeoutMs, ...options })
  } catch (error) {
    const root = (error as { evidenceDirectory: string }).evidenceDirectory
    expect(root).toStartWith("/private/tmp/tend-packaged-daemon-")
    report = JSON.parse(await readFile(join(root, "result.json"), "utf8"))
  }
  directories.push(report.evidenceDirectory)
  return report
}

test("a ready child is terminated, joined, and its output and endpoint cleanup are recorded", async () => {
  const report = await run("ready")
  expect(report.status).toBe("passed")
  expect(report.exitCode).toBe(0)
  expect(report.forcedKill).toBe(false)
  expect(report.leftEndpoints).toEqual([])
  expect(await readFile(join(report.evidenceDirectory, "stdout.log"), "utf8")).toContain("fixture drained")
  expect(await readFile(join(report.evidenceDirectory, "stderr.log"), "utf8")).toContain("fixture diagnostic")
  expect(() => process.kill(report.pid!, 0)).toThrow()
}, PROCESS_START_UNDER_LOAD_MS)

test("an early SIGKILL remains the primary startup failure after joined cleanup", async () => {
  const report = await run("early-kill")
  expect(report.status).toBe("failed")
  expect(report.primaryError).toContain("before readiness")
  expect(report.signalCode).toBe("SIGKILL")
  expect(report.forcedKill).toBe(false)
  expect(() => process.kill(report.pid!, 0)).toThrow()
}, PROCESS_START_UNDER_LOAD_MS)

test("startup timeout stays a failure even when termination is clean", async () => {
  const report = await run("startup-timeout")
  expect(report.status).toBe("failed")
  expect(report.primaryError).toContain("readiness timed out")
  expect(report.exitCode).toBe(0)
  expect(report.forcedKill).toBe(false)
}, PROCESS_START_UNDER_LOAD_MS)

test("a startup failure stays primary when cleanup also requires SIGKILL", async () => {
  const report = await run("startup-timeout-ignore-term")
  expect(report.primaryError).toContain("readiness timed out")
  expect(report.forcedKill).toBe(true)
  expect(report.cleanupErrors.length).toBeGreaterThan(0)
  expect(() => process.kill(report.pid!, 0)).toThrow()
}, PROCESS_START_UNDER_LOAD_MS)

test("HTTP 200 with an oversized body cannot pass readiness", async () => {
  const report = await run("oversized-health")
  expect(report.status).toBe("failed")
  expect(report.primaryError).toBe("The health response exceeds 16 KiB.")
  expect(report.exitCode).toBe(0)
  expect(report.forcedKill).toBe(false)
}, PROCESS_START_UNDER_LOAD_MS)

test.each(["ignore-term", "nonzero", "left-lock"])("a ready child cannot pass with %s shutdown", async mode => {
  const report = await run(mode)
  expect(report.status).toBe("failed")
  expect(report.cleanupErrors.length).toBeGreaterThan(0)
  expect(() => process.kill(report.pid!, 0)).toThrow()
  if (mode === "ignore-term") expect(report.forcedKill).toBe(true)
  if (mode === "nonzero") expect(report.exitCode).toBe(7)
  if (mode === "left-lock") expect(report.leftEndpoints).toEqual([report.socketPath + ".lock"])
}, PROCESS_START_UNDER_LOAD_MS)


test("exercise sees a live private daemon and loopback gateway seed, then its failure still joins cleanup", async () => {
  let exercised = false
  const report = await run("ready", {
    relayUrl: "ws://127.0.0.1:49152/hosts",
    exercise: { run: async ({ socketPath, evidenceDirectory }) => {
      const response = await fetch("http://tend.local/v1/health", { unix: socketPath } as RequestInit & { unix: string })
      expect(response.status).toBe(200)
      expect(JSON.parse(await readFile(join(evidenceDirectory, "state/gateway.json"), "utf8"))).toEqual({ enabled: false, port: 0 })
      exercised = true
      throw new Error("paired assertion failed")
    } },
  })
  expect(exercised).toBe(true)
  expect(report.primaryError).toBe("paired assertion failed")
  expect(report.exitCode).toBe(0)
  expect(report.leftEndpoints).toEqual([])
  expect(() => process.kill(report.pid!, 0)).toThrow()
}, PROCESS_START_UNDER_LOAD_MS)

test("exercise deadline aborts and awaits its teardown before daemon cleanup", async () => {
  let tornDown = false
  const report = await run("ready", { exercise: { timeoutMs: 25, run: async ({ signal, socketPath }) => {
    await new Promise<void>(resolve => signal.addEventListener("abort", () => resolve(), { once: true }))
    const response = await fetch("http://tend.local/v1/health", { unix: socketPath } as RequestInit & { unix: string })
    expect(response.status).toBe(200)
    tornDown = true
  } } })
  expect(tornDown).toBe(true)
  expect(report.primaryError).toContain("exercise timed out")
  expect(report.status).toBe("failed")
  expect(report.exitCode).toBe(0)
}, PROCESS_START_UNDER_LOAD_MS)

test.each(["wss://example.com/hosts", "ws://localhost:49152/hosts", "ws://127.0.0.1:49152/other", "ws://user@127.0.0.1:49152/hosts"])("non-owned relay override %s refuses before spawning", async relayUrl => {
  await expect(probeDaemon({ command: ["/must-not-run"], linuxArtifacts: { runtime: "", daemon: "", descriptor: "" }, relayUrl })).rejects.toThrow("loopback")
})


const pairingScenario = async (failure?: "native" | "enrollment" | "relay-cleanup") => {
  const { runPairedFixture } = await import("./native-ui/paired-fixture")
  const parent = await mkdtemp("/private/tmp/tend-paired-behavior-"); directories.push(parent)
  const command = await fixture("ready")
  const calls: string[] = []
  let paired = 0
  let relayStopped = false
  const inputs = { run: join(parent, "run"), source: "/reviewed/source", bundle: "/reviewed/app", runtime: "runtime", phone: "phone", tablet: "tablet" }
  const signal = new AbortController().signal
  const report = await runPairedFixture(inputs, signal, {
    startRelay: () => ({ url: "http://127.0.0.1:49152", port: 49152, liveRoutes: () => ["fixture"], stop: async () => {
      relayStopped = true
      if (failure === "relay-cleanup") throw new Error("relay cleanup failed")
    } }),
    verifyDaemon: async (_bundle, options) => {
      const report = await probeDaemon({ command, linuxArtifacts: { runtime: "unused", daemon: "unused", descriptor: "unused" }, ...options })
      directories.push(report.evidenceDirectory)
      return report
    },
    runStage: async (run, stage, options) => {
      calls.push(stage)
      if (stage === "prepare") {
        await mkdir(run)
        await writeFile(join(run, "provenance.json"), JSON.stringify({ mode: "paired", bootstrapFlavor: { origin: "http://127.0.0.1:49152" } }))
      }
      if (stage === "test") {
        expect(options.env?.TEND_QA_PAIR_CODE).toBe("ABCD-EFGH")
        expect(options.args).toEqual(["--device-type", paired === 0 ? "phone" : "tablet", "--form-factor", paired === 0 ? "phone" : "tablet"])
        if (failure === "native") throw new Error("native empty Home assertion failed")
        if (failure !== "enrollment") paired += 1
      }
    },
    rpc: async (_socket, name) => {
      calls.push(name)
      if (name === "devices.pair") return { code: { code: "ABCD-EFGH" } }
      return { devices: Array.from({ length: paired }, (_, i) => ({ id: `device-${i}` })) }
    },
  }).catch(error => error.report)
  if (report.daemon?.evidenceDirectory && !directories.includes(report.daemon.evidenceDirectory)) directories.push(report.daemon.evidenceDirectory)
  expect(relayStopped).toBe(true)
  expect(await readFile(join(inputs.run, "fixture.json"), "utf8")).not.toContain("ABCD-EFGH")
  expect(() => process.kill(report.daemon.pid, 0)).toThrow()
  return { report, calls }
}

test("paired orchestration builds before minting and accepts one new enrollment for each native device", async () => {
  const { report, calls } = await pairingScenario()
  expect(calls).toEqual(["prepare", "runner", "app", "gateway.configure", "gateway.status", "devices.pair", "test", "gateway.status", "devices.pair", "test", "gateway.status"])
  expect(report.status).toBe("passed")
  expect(report.devices).toEqual([{ formFactor: "phone", ids: ["device-0"] }, { formFactor: "tablet", ids: ["device-0", "device-1"] }])
}, PROCESS_START_UNDER_LOAD_MS)

test.each(["native", "enrollment", "relay-cleanup"] as const)("paired %s failure stays failed after owned daemon and relay teardown", async failure => {
  const { report } = await pairingScenario(failure)
  expect(report.status).toBe("failed")
  if (failure === "native") expect(report.primaryError).toContain("native empty Home assertion failed")
  if (failure === "enrollment") expect(report.primaryError).toContain("exactly one device")
  if (failure === "relay-cleanup") expect(report.cleanupErrors).toEqual(["Relay shutdown: relay cleanup failed"])
}, PROCESS_START_UNDER_LOAD_MS)

type NativeFixtureState = { parent: number; cleanup: number | null }
const waitForNativeFixtureState = async (path: string, outcome: Promise<{ report: DaemonProbeReport } | undefined>): Promise<NativeFixtureState> => {
  while (true) {
    try { return JSON.parse(await readFile(path, "utf8")) as NativeFixtureState }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error }
    const next = await Promise.race([
      outcome.then(result => ({ kind: "finished" as const, result })),
      Bun.sleep(10).then(() => ({ kind: "pending" as const })),
    ])
    if (next.kind === "finished") throw new Error(`Daemon probe ended before native fixture started: ${next.result?.report.primaryError ?? "probe completed without starting the exercise."}`)
  }
}

test("native fixture state wait reports an early daemon probe failure", async () => {
  const root = await mkdtemp("/private/tmp/tend-native-early-exit-"); directories.push(root)
  const outcome = Promise.resolve({ report: { primaryError: "Daemon exited before readiness." } as DaemonProbeReport })
  await expect(waitForNativeFixtureState(join(root, "missing-state.json"), outcome)).rejects.toThrow(
    "Daemon probe ended before native fixture started: Daemon exited before readiness.",
  )
})


const CLEANUP_OUTLASTING_DAEMON_SHUTDOWN_MS = 8_000

test("native cancellation joins owned cleanup before the enclosing daemon shuts down", async () => {
  const { runNativeStage } = await import("./native-ui/paired-fixture")
  const root = await mkdtemp("/private/tmp/tend-native-cancel-"); directories.push(root)
  const parentPath = join(root, "owner.ts"), statePath = join(root, "state.json"), completePath = join(root, "cleanup-complete")
  await writeFile(parentPath, `
import { writeFileSync } from "node:fs"
const state = { parent: process.pid, cleanup: null as number | null }
process.once("SIGTERM", async () => {
  const child = Bun.spawn([process.execPath, "-e", "await Bun.sleep(${CLEANUP_OUTLASTING_DAEMON_SHUTDOWN_MS})"], { stdin: "ignore", stdout: "ignore", stderr: "ignore" })
  state.cleanup = child.pid
  writeFileSync(${JSON.stringify(statePath)}, JSON.stringify(state))
  await child.exited
  const response = await fetch("http://tend.local/v1/health", { unix: process.env.FIXTURE_SOCKET, signal: AbortSignal.timeout(2000) })
  if (response.status !== 200) process.exit(2)
  writeFileSync(${JSON.stringify(completePath)}, "joined owned cleanup while daemon remained live")
  process.exit(0)
})
writeFileSync(${JSON.stringify(statePath)}, JSON.stringify(state))
setInterval(() => {}, 1000)
`)
  const abort = new AbortController()
  let nativeFailure: AggregateError | undefined
  const exercise = probeDaemon({ command: await fixture("ready"), linuxArtifacts: { runtime: "unused", daemon: "unused", descriptor: "unused" },
    exercise: { signal: abort.signal, run: async ({ socketPath, signal }) => {
      try { await runNativeStage(root, "test", { signal, log: join(root, "native.log"), env: { FIXTURE_SOCKET: socketPath } }, [process.execPath, parentPath]) }
      catch (error) { nativeFailure = error as AggregateError; throw error }
    } },
  })
  const outcome = exercise.then(() => undefined, error => error as { report: DaemonProbeReport })
  let state: NativeFixtureState | undefined
  try {
    state = await waitForNativeFixtureState(statePath, outcome)
    abort.abort()
    const error = await outcome
    state = JSON.parse(await readFile(statePath, "utf8"))
    expect(await Bun.file(completePath).exists()).toBe(true)
    expect(error?.report.primaryError).toContain("cancelled")
    expect(error?.report.exitCode).toBe(0)
    expect(error?.report.cleanupErrors.some(error => error.includes("teardown exceeded"))).toBe(false)
    expect(() => process.kill(error!.report.pid!, 0)).toThrow()
    expect(nativeFailure?.message).toContain("cancelled")
    expect(nativeFailure?.errors).toHaveLength(1)
    expect(() => process.kill(state!.parent, 0)).toThrow()
    expect(state!.cleanup).not.toBeNull()
    expect(() => process.kill(state!.cleanup!, 0)).toThrow()
  } finally {
    abort.abort()
    try { state = JSON.parse(await readFile(statePath, "utf8")) } catch {}
    for (const pid of [state?.cleanup, state?.parent]) {
      if (pid) { try { process.kill(pid, "SIGKILL") } catch {} }
    }
    const error = await outcome
    if (error?.report.evidenceDirectory) directories.push(error.report.evidenceDirectory)
  }
}, 60_000)
