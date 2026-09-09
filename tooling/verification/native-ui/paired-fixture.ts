/** Native pairing orchestration. All state, relay traffic and simulator ownership are private to this run. */
import { openSync, closeSync } from "node:fs"
import { mkdir, readFile, writeFile } from "node:fs/promises"
import { isAbsolute, join, resolve } from "node:path"
import { startRelay } from "../../../apps/relay/relay"
import { verifyPackagedDaemon, type DaemonProbeReport } from "../packaged-daemon"

type Stage = "prepare" | "app" | "runner" | "test"
type StageOptions = { args?: string[]; env?: Record<string, string>; signal: AbortSignal; log: string }
type Inputs = { run: string; source: string; bundle: string; runtime: string; phone: string; tablet: string; appearanceProbe?: boolean }
type Rpc = (socket: string, procedure: string, input: object, signal: AbortSignal) => Promise<any>
const record = (path: string, value: unknown) => writeFile(path, JSON.stringify(value, null, 2) + "\n", { mode: 0o600 })
const message = (error: unknown) => error instanceof Error ? error.message : String(error)
const delay = (ms: number, signal: AbortSignal) => new Promise<void>((resolve, reject) => {
  signal.throwIfAborted()
  const done = () => { clearTimeout(timer); signal.removeEventListener("abort", cancelled) }
  const cancelled = () => { done(); reject(signal.reason) }
  const timer = setTimeout(() => { done(); resolve() }, ms)
  signal.addEventListener("abort", cancelled, { once: true })
})

/** The Bun harness owns Xcode and simulator teardown. SIGTERM aborts work while its bounded cleanup drains. */
export const runNativeStage = async (run: string, stage: Stage, options: StageOptions,
  command: readonly string[] = [process.execPath, join(import.meta.dir, "run.ts"), stage, "--run", run, ...options.args ?? []],
): Promise<void> => {
  options.signal.throwIfAborted()
  const output = openSync(options.log, "wx", 0o600)
  let child: ReturnType<typeof Bun.spawn>
  try { child = Bun.spawn([...command], { stdin: "ignore", stdout: output, stderr: output,
    env: { ...process.env, ...options.env } }) }
  finally { closeSync(output) }
  let timer: ReturnType<typeof setTimeout> | undefined
  let cancel: (() => void) | undefined
  const timeoutMs = stage === "test" ? 400_000 : 2_400_000
  try {
    const result = await Promise.race([
      child.exited.then(code => ({ code })),
      new Promise<{ error: Error }>(resolve => {
        timer = setTimeout(() => resolve({ error: new Error(`Native ${stage} stage timed out.`) }), timeoutMs)
        cancel = () => resolve({ error: new Error(`Native ${stage} stage cancelled.`) })
        options.signal.addEventListener("abort", cancel, { once: true })
        if (options.signal.aborted) cancel()
      }),
    ])
    if ("error" in result) throw result.error
    if (result.code !== 0) throw new Error(`Native ${stage} stage exited ${result.code}; see ${options.log}`)
  } catch (primary) {
    const errors: unknown[] = [primary]
    // Worst paired/probe unwind: nested command joins 40s + readiness 55s +
    // appearance restore 44s + probe 30s + shutdown/state 100s = 269s.
    // This cleanup allowance leaves 31s margin; the rendered predicate stays 10s.
    for (const [signal, milliseconds] of [["SIGTERM", 300_000], ["SIGKILL", 5_000]] as const) {
      try { child.kill(signal) } catch (error) { errors.push(error) }
      let deadline: ReturnType<typeof setTimeout> | undefined
      const joined = await Promise.race([child.exited.then(() => true), new Promise<false>(resolve => {
        deadline = setTimeout(() => resolve(false), milliseconds)
      })])
      clearTimeout(deadline)
      if (joined) break
      errors.push(new Error(`Native stage did not join after ${signal}.`))
    }
    throw new AggregateError(errors, errors.map(message).join("; "))
  } finally {
    clearTimeout(timer)
    if (cancel) options.signal.removeEventListener("abort", cancel)
  }
}

const socketRpc: Rpc = async (socket, procedure, input, signal) => {
  const response = await fetch(`http://tend.local/v1/rpc/${procedure}`, {
    unix: socket, method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(input),
    signal: AbortSignal.any([signal, AbortSignal.timeout(5_000)]),
  } as RequestInit & { unix: string })
  if (!response.ok) { await response.body?.cancel(); throw new Error(`${procedure} returned HTTP ${response.status}.`) }
  return response.json()
}

const enrolledIds = (status: any): string[] => {
  if (!Array.isArray(status?.devices) || status.devices.some((device: any) => typeof device.id !== "string")) {
    throw new Error("Gateway did not return its enrolled device inventory.")
  }
  return status.devices.map((device: { id: string }) => device.id).sort()
}

/** Inject only external boundaries for behavior tests; production always uses the real relay and signed artifact gate. */
export const runPairedFixture = async (inputs: Inputs, signal: AbortSignal, dependencies = {
  startRelay, verifyDaemon: verifyPackagedDaemon, runStage: runNativeStage, rpc: socketRpc,
}) => {
  const root = resolve(inputs.run)
  if (!isAbsolute(inputs.run) || !root.startsWith("/private/tmp/")) throw new Error("Use a fresh /private/tmp run directory.")
  if (![inputs.source, inputs.bundle].every(isAbsolute)) throw new Error("Source and signed app bundle must be absolute paths.")
  if (!inputs.phone || !inputs.tablet || inputs.phone === inputs.tablet) throw new Error("Choose distinct phone and tablet simulator types.")
  signal.throwIfAborted()
  await mkdir(root, { mode: 0o700 })
  const native = join(root, "native")
  const report: { status: string; inputs: Inputs; relayOrigin?: string; daemon?: DaemonProbeReport;
    devices: { formFactor: string; ids: string[] }[]; primaryError?: string; cleanupErrors: string[] } = {
    status: "running", inputs, devices: [], cleanupErrors: [],
  }
  let relay: ReturnType<typeof startRelay> | undefined
  let primary: unknown
  try {
    relay = dependencies.startRelay({ hostname: "127.0.0.1", port: 0 })
    report.relayOrigin = relay.url
    await record(join(root, "fixture.json"), report)
    await dependencies.runStage(native, "prepare", { signal, log: join(root, "prepare.log"), args: [
      "--source", inputs.source, "--runtime", inputs.runtime, "--device-type", inputs.phone, "--relay-origin", relay.url,
      ...inputs.appearanceProbe ? ["--appearance-probe"] : [],
    ] })
    for (const stage of ["runner", "app"] as const) {
      await dependencies.runStage(native, stage, { signal, log: join(root, stage + ".log") })
    }
    const prepared = JSON.parse(await readFile(join(native, "provenance.json"), "utf8"))
    if (prepared.bootstrapFlavor?.origin !== relay.url || prepared.mode !== "paired") throw new Error("QA bootstrap origin does not match the live fixture.")
    const ownedRelay = relay
    report.daemon = await dependencies.verifyDaemon(inputs.bundle, {
      relayUrl: relay.url.replace(/^http:/, "ws:") + "/hosts",
      exercise: { signal, run: async ({ socketPath, signal: exerciseSignal }) => {
        await dependencies.rpc(socketPath, "gateway.configure", { enabled: true }, exerciseSignal)
        const deadline = performance.now() + 15_000
        while (ownedRelay.connectedHomes().length !== 1) {
          if (performance.now() >= deadline) throw new Error("Private daemon did not connect to its owned relay.")
          await delay(50, exerciseSignal)
        }
        let prior = enrolledIds(await dependencies.rpc(socketPath, "gateway.status", {}, exerciseSignal))
        if (prior.length !== 0) throw new Error("Paired fixture requires a fresh device inventory.")
        for (const [formFactor, deviceType] of [["phone", inputs.phone], ["tablet", inputs.tablet]]) {
          // Mint after compilation, immediately before each native test; code TTL is ten minutes.
          const minted = await dependencies.rpc(socketPath, "devices.pair", {}, exerciseSignal)
          const code = minted?.code?.code
          if (typeof code !== "string" || !/^[A-Z0-9 -]{6,32}$/.test(code)) throw new Error("Gateway did not mint a pairing code.")
          await dependencies.runStage(native, "test", { signal: exerciseSignal, log: join(root, formFactor + ".log"),
            args: ["--device-type", deviceType!, "--form-factor", formFactor!], env: { TEND_QA_PAIR_CODE: code } })
          const ids = enrolledIds(await dependencies.rpc(socketPath, "gateway.status", {}, exerciseSignal))
          if (ids.length !== prior.length + 1 || prior.some(id => !ids.includes(id))) throw new Error("Native pairing did not add exactly one device.")
          report.devices.push({ formFactor: formFactor!, ids })
          prior = ids
          await record(join(root, "fixture.json"), report)
        }
      } },
    })
  } catch (error) {
    primary = error
    report.primaryError = message(error)
    if (error && typeof error === "object" && "report" in error) report.daemon = error.report as DaemonProbeReport
  } finally {
    if (relay) {
      try { await relay.stop() } catch (error) { report.cleanupErrors.push(`Relay shutdown: ${message(error)}`) }
    }
    report.status = primary !== undefined || report.cleanupErrors.length ? "failed" : "passed"
    try { await record(join(root, "fixture.json"), report) }
    catch (error) { report.status = "failed"; report.cleanupErrors.push(`Fixture evidence: ${message(error)}`) }
  }
  if (report.status !== "passed") throw Object.assign(new AggregateError([primary, ...report.cleanupErrors].filter(Boolean),
    `${report.primaryError ?? report.cleanupErrors[0]} Evidence: ${root}`), { report })
  return report
}

if (import.meta.main) {
  const [run, source, bundle, runtime, phone, tablet, probe, extra] = Bun.argv.slice(2)
  if (!run || !source || !bundle || !runtime || !phone || !tablet || extra || (probe !== undefined && probe !== "--appearance-probe")) {
    throw new Error("Usage: paired-fixture.ts <new-/private/tmp/run> <reviewed-source> <signed-app-bundle> <runtime-id> <phone-type> <tablet-type> [--appearance-probe]")
  }
  const abort = new AbortController()
  const cancel = () => abort.abort(new Error("Paired fixture interrupted."))
  process.on("SIGTERM", cancel)
  process.on("SIGINT", cancel)
  try { await runPairedFixture({ run, source, bundle, runtime, phone, tablet, appearanceProbe: probe === "--appearance-probe" }, abort.signal) }
  finally { process.off("SIGTERM", cancel); process.off("SIGINT", cancel) }
}
