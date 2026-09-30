/** Post-sign product startup gate. Lifecycle fixtures are not signing evidence. */
import { createHash } from "node:crypto"
import { createReadStream } from "node:fs"
import { lstat, mkdir, mkdtemp, open, realpath, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { clearTimeout, setTimeout } from "node:timers"

type LinuxArtifacts = { runtime: string; daemon: string; descriptor: string }
export type DaemonProbeReport = {
  status: "passed" | "failed"
  evidenceDirectory: string
  socketPath: string
  command: readonly string[]
  started: string
  finished?: string
  pid?: number
  exitCode?: number
  signalCode?: string | number | null
  health?: unknown
  primaryError?: string
  cleanupErrors: string[]
  forcedKill: boolean
  leftEndpoints: string[]
  artifact?: unknown
}
export type DaemonExerciseOptions = {
  /** Only an explicitly owned loopback relay is accepted. */
  relayUrl?: string
  exercise?: {
    timeoutMs?: number
    cleanupTimeoutMs?: number
    signal?: AbortSignal
    run: (ready: { socketPath: string; evidenceDirectory: string; health: unknown; signal: AbortSignal }) => Promise<void>
  }
}
const message = (error: unknown): string => error instanceof Error ? error.message : String(error)
const record = (path: string, value: unknown) => writeFile(path, JSON.stringify(value, null, 2) + "\n", { mode: 0o600 })
const pause = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms))
const settlesWithin = async (promise: Promise<unknown>, ms: number): Promise<boolean> => {
  let timer: ReturnType<typeof setTimeout> | undefined
  try { return await Promise.race([promise.then(() => true), new Promise<false>(resolve => { timer = setTimeout(() => resolve(false), ms) })]) }
  finally { clearTimeout(timer) }
}
const outputLimitBytes = 1024 * 1024
const bound = (value: number | undefined, maximum: number) => {
  const selected = value ?? maximum
  if (!Number.isSafeInteger(selected) || selected < 1 || selected > maximum) throw new Error("Probe deadlines may only reduce the production bounds.")
  return selected
}

const drain = async (reader: ReadableStreamDefaultReader<Uint8Array>, file: Awaited<ReturnType<typeof open>>): Promise<string[]> => {
  const errors: string[] = []
  let bytes = 0
  try {
    while (true) {
      const next = await reader.read()
      if (next.done) break
      // Retain bounded evidence while continuing to drain an excessively noisy child.
      if (errors.length === 0) {
        const retained = next.value.subarray(0, Math.max(0, outputLimitBytes - bytes))
        try { await file.writeFile(retained) } catch (error) { errors.push(message(error)) }
        if (bytes + next.value.byteLength > outputLimitBytes) errors.push("Child output exceeded the 1 MiB evidence limit.")
      }
      bytes += next.value.byteLength
    }
  } catch (error) { errors.push(message(error)) }
  finally {
    reader.releaseLock()
    try { await file.close() } catch (error) { errors.push(message(error)) }
  }
  return errors
}

const healthBody = async (response: Response) => {
  const reader = response.body?.getReader()
  if (!reader) throw new Error("The health response has no body.")
  const chunks: Uint8Array[] = []; let bytes = 0
  try {
    while (true) {
      const next = await reader.read()
      if (next.done) break
      bytes += next.value.byteLength
      if (bytes > 16 * 1024) throw new Error("The health response exceeds 16 KiB.")
      chunks.push(next.value)
    }
    const value: unknown = JSON.parse(Buffer.concat(chunks).toString("utf8"))
    if (value === null || typeof value !== "object" || !("status" in value) || value.status !== "ready" ||
        !("protocolVersion" in value) || value.protocolVersion !== 1 ||
        !("daemonInstanceId" in value) || typeof value.daemonInstanceId !== "string" || !value.daemonInstanceId ||
        !("buildId" in value) || typeof value.buildId !== "string" || !value.buildId) throw new Error("The health response is not a ready daemon identity.")
    return value
  } finally { await reader.cancel().catch(() => {}); reader.releaseLock() }
}

const loopbackRelay = (value: string | undefined): string => {
  if (value === undefined) return "ws://127.0.0.1:1"
  const url = new URL(value)
  if (url.protocol !== "ws:" || url.hostname !== "127.0.0.1" || !url.port ||
      url.pathname !== "/hosts" || url.username || url.password || url.search || url.hash) {
    throw new Error("Probe relay must be an explicit ws://127.0.0.1:<port>/hosts loopback endpoint.")
  }
  return url.href
}

const exerciseDaemon = async (exercise: NonNullable<DaemonExerciseOptions["exercise"]>, report: DaemonProbeReport,
                              exited: Promise<number>) => {
  exercise.signal?.throwIfAborted()
  const abort = new AbortController()
  const timeoutMs = bound(exercise.timeoutMs, 900_000)
  // Covers the native owner's 300s cooperative unwind + 5s forced join + 35s margin.
  const cleanupMs = bound(exercise.cleanupTimeoutMs, 340_000)
  let timer: ReturnType<typeof setTimeout> | undefined
  let cancel: (() => void) | undefined
  let primary: unknown
  const outcome = Promise.resolve().then(() => exercise.run({ socketPath: report.socketPath,
    evidenceDirectory: report.evidenceDirectory, health: report.health, signal: abort.signal }))
    .then(() => ({ ok: true as const }), error => ({ ok: false as const, error }))
  try {
    const result = await Promise.race([
      outcome,
      exited.then(code => ({ ok: false as const, error: new Error(`Daemon exited during exercise (${code}).`) })),
      new Promise<{ ok: false; error: Error }>(resolve => {
        timer = setTimeout(() => resolve({ ok: false, error: new Error(`Daemon exercise timed out after ${timeoutMs} ms.`) }), timeoutMs)
        cancel = () => resolve({ ok: false, error: new Error("Daemon exercise cancelled.") })
        exercise.signal?.addEventListener("abort", cancel, { once: true })
        if (exercise.signal?.aborted) cancel()
      }),
    ])
    if (!result.ok) throw result.error
  } catch (error) { primary = error; throw error }
  finally {
    clearTimeout(timer)
    if (cancel) exercise.signal?.removeEventListener("abort", cancel)
    // Keep the daemon alive while its exercise unwinds owned native commands/devices.
    abort.abort()
    if (!(await settlesWithin(outcome, cleanupMs))) {
      report.cleanupErrors.push(`Exercise teardown exceeded ${cleanupMs} ms.`)
    } else {
      const result = await outcome
      if (!result.ok && result.error !== primary) report.cleanupErrors.push(`Exercise outcome: ${message(result.error)}`)
    }
  }
}

/** Real-process lifecycle seam. Only verifyPackagedDaemon supplies product evidence. */
export const probeDaemon = async (options: {
  command: readonly string[]
  linuxArtifacts: LinuxArtifacts
  artifact?: unknown
  startupTimeoutMs?: number
  shutdownTimeoutMs?: number
} & DaemonExerciseOptions): Promise<DaemonProbeReport> => {
  const relayUrl = loopbackRelay(options.relayUrl)
  const startupMs = bound(options.startupTimeoutMs, 10_000), shutdownMs = bound(options.shutdownTimeoutMs, 6_000)
  const evidenceDirectory = await realpath(await mkdtemp("/private/tmp/tend-packaged-daemon-"))
  const state = join(evidenceDirectory, "state"), stations = join(evidenceDirectory, "stations"), temporary = join(evidenceDirectory, "tmp")
  for (const path of [state, stations, temporary]) await mkdir(path, { mode: 0o700 })
  if (options.relayUrl !== undefined) await record(join(state, "gateway.json"), { enabled: false, port: 0 })
  const socketPath = join(state, "tend.sock")
  const command = [...options.command, "--supervising-pid", String(process.pid), "--socket-path", socketPath, "--stations-directory", stations,
    "--linux-runtime-path", options.linuxArtifacts.runtime, "--linux-daemon-bundle-path", options.linuxArtifacts.daemon,
    "--linux-artifact-descriptor-path", options.linuxArtifacts.descriptor]
  // Do not inherit credentials, user configuration, runtime preload hooks, or relay overrides.
  const environment = { PATH: "/usr/bin:/bin:/usr/sbin:/sbin", TMPDIR: temporary, TEND_GATEWAY_BIND: "127.0.0.1", TEND_RELAY_URL: relayUrl }
  const report: DaemonProbeReport = { status: "failed", evidenceDirectory, socketPath, command, started: new Date().toISOString(), cleanupErrors: [], forcedKill: false, leftEndpoints: [], artifact: options.artifact }
  console.log(`Packaged daemon evidence: ${evidenceDirectory}`)
  await record(join(evidenceDirectory, "launch.json"), { ...report, environment, startupMs, shutdownMs })
  let child: Bun.Subprocess<"ignore", "pipe", "pipe"> | undefined
  let readers: ReadableStreamDefaultReader<Uint8Array>[] = []
  let drains: Promise<string[][]> | undefined
  let stdout: Awaited<ReturnType<typeof open>> | undefined, stderr: Awaited<ReturnType<typeof open>> | undefined
  try {
    stdout = await open(join(evidenceDirectory, "stdout.log"), "wx", 0o600)
    stderr = await open(join(evidenceDirectory, "stderr.log"), "wx", 0o600)
    child = Bun.spawn(command, { cwd: evidenceDirectory, env: environment, stdin: "ignore", stdout: "pipe", stderr: "pipe" })
    report.pid = child.pid
    // Bun's exitCode property can stay null after a signal; exited is authoritative.
    void child.exited.then(code => { report.exitCode = code })
    readers = [child.stdout.getReader(), child.stderr.getReader()]
    drains = Promise.all([drain(readers[0]!, stdout), drain(readers[1]!, stderr)])
    await record(join(evidenceDirectory, "process.json"), { pid: child.pid, command })
    const deadline = performance.now() + startupMs
    let lastFailure = "No health response."
    while (report.health === undefined) {
      if (report.exitCode !== undefined) throw new Error(`Daemon exited before readiness (exit ${report.exitCode}, signal ${child.signalCode ?? "none"}).`)
      const remaining = deadline - performance.now()
      if (remaining <= 0) throw new Error(`Daemon readiness timed out after ${startupMs} ms: ${lastFailure}`)
      const abort = new AbortController(), timer = setTimeout(() => abort.abort(), Math.min(500, remaining))
      try {
        const response = await fetch("http://tend.local/v1/health", { unix: socketPath, signal: abort.signal } as RequestInit & { unix: string })
        if (response.status === 200) report.health = await healthBody(response)
        else { lastFailure = `Health returned ${response.status}.`; await response.body?.cancel() }
      } catch (error) { lastFailure = message(error) }
      finally { clearTimeout(timer) }
      if (report.health === undefined) await Promise.race([child.exited, pause(Math.min(50, Math.max(0, deadline - performance.now())))])
    }
    if (report.exitCode !== undefined) throw new Error(`Daemon exited before readiness was accepted (exit ${report.exitCode}).`)
    if (options.exercise) await exerciseDaemon(options.exercise, report, child.exited)
  } catch (error) { report.primaryError = message(error) }
  finally {
    if (child) {
      if (report.exitCode === undefined) {
        try { child.kill("SIGTERM") } catch (error) { report.cleanupErrors.push(message(error)) }
      }
      const joined = Promise.all([child.exited, drains])
      if (!(await settlesWithin(joined, shutdownMs))) {
        report.forcedKill = true
        report.cleanupErrors.push(`Daemon shutdown or pipe drain exceeded ${shutdownMs} ms; forced cleanup required.`)
        if (report.exitCode === undefined) {
          try { child.kill("SIGKILL") } catch (error) { report.cleanupErrors.push(message(error)) }
        }
        await child.exited
        if (drains && !(await settlesWithin(drains, 1_000))) {
          report.cleanupErrors.push("Child output pipes did not close after exit; cancelled remaining reads.")
          await Promise.allSettled(readers.map(reader => reader.cancel()))
        }
      }
      report.exitCode = await child.exited
      report.signalCode = child.signalCode
      if (report.exitCode !== 0) report.cleanupErrors.push(`Daemon exit was ${report.exitCode} (${report.signalCode ?? "no signal"}).`)
      if (drains) report.cleanupErrors.push(...(await drains).flat())
    } else {
      for (const file of [stdout, stderr]) if (file) await file.close().catch(error => report.cleanupErrors.push(message(error)))
    }
    for (const path of [socketPath, socketPath + ".lock"]) {
      try { await lstat(path); report.leftEndpoints.push(path) }
      catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") report.cleanupErrors.push(message(error)) }
    }
    if (report.leftEndpoints.length) report.cleanupErrors.push("Daemon left its socket or lock behind.")
    report.status = report.primaryError === undefined && report.cleanupErrors.length === 0 ? "passed" : "failed"
    report.finished = new Date().toISOString()
    try { await record(join(evidenceDirectory, "result.json"), report) }
    catch (error) { report.status = "failed"; report.cleanupErrors.push(`Could not write result: ${message(error)}`) }
  }
  if (report.status === "failed") throw Object.assign(new Error(`${report.primaryError ?? report.cleanupErrors[0]} Evidence: ${evidenceDirectory}`), { evidenceDirectory, report })
  return report
}

export const verifyPackagedDaemon = async (bundlePath: string, options: DaemonExerciseOptions = {}): Promise<DaemonProbeReport> => {
  if (process.platform !== "darwin") throw new Error("The packaged-daemon gate requires macOS.")
  const bundle = await realpath(bundlePath)
  const executable = join(bundle, "Contents/MacOS/tend-daemon")
  const linuxArtifacts = { runtime: join(bundle, "Contents/Resources/tend-bun-linux-x64.gz"), daemon: join(bundle, "Contents/Resources/tend-daemon-linux-x64.mjs"), descriptor: join(bundle, "Contents/Resources/tend-linux-x64.artifact.json") }
  for (const path of [executable, ...Object.values(linuxArtifacts)]) {
    if (!(await lstat(path)).isFile() || await realpath(path) !== path) throw new Error(`The packaged artifact is not a canonical regular file: ${path}`)
  }
  const hash = createHash("sha256")
  for await (const chunk of createReadStream(executable)) hash.update(chunk)
  const codesign = (...flags: string[]) => Bun.spawnSync(["/usr/bin/codesign", ...flags, executable], { stdout: "pipe", stderr: "pipe", timeout: 3_000, killSignal: "SIGKILL", maxBuffer: 64 * 1024 })
  const signature = codesign("-d", "--verbose=4", "--entitlements", ":-")
  const verification = codesign("--verify", "--strict")
  if (signature.exitCode !== 0 || verification.exitCode !== 0) throw new Error(`The packaged daemon signature could not be verified: ${signature.stderr.toString()}${verification.stderr.toString()}`)
  return probeDaemon({ ...options, command: [executable], linuxArtifacts, artifact: { executable, sha256: hash.digest("hex"), signature: signature.stdout.toString() + signature.stderr.toString(), signatureVerified: true } })
}

if (import.meta.main) {
  const [bundle, extra] = Bun.argv.slice(2)
  if (!bundle || extra) throw new Error("Usage: packaged-daemon.ts <signed-app-bundle>")
  const report = await verifyPackagedDaemon(bundle)
  console.log(`Packaged daemon passed; evidence: ${report.evidenceDirectory}`)
}
