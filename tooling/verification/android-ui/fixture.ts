/** Isolated Android native launcher proof. The emulator never receives a production credential. */
import { createHash, randomUUID } from "node:crypto"
import { homedir } from "node:os"
import { closeSync, copyFileSync, cpSync, existsSync, lstatSync, mkdirSync, openSync, readFileSync, readdirSync, readlinkSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { mkdir } from "node:fs/promises"
import { isAbsolute, join, relative, resolve } from "node:path"
import { parseArgs } from "node:util"
import { startRelay } from "../../../apps/relay/relay"
import { verifyPackagedDaemon } from "../packaged-daemon"
import { execute, type Command } from "../native-ui/command"
import { patchAndroid } from "../../build/mobile-project"

export type Device = { formFactor: "phone" | "tablet"; avd: string; serial: string; port: number }
export const devices: readonly Device[] = [
  { formFactor: "phone", avd: "tend-phone", serial: "emulator-5580", port: 5580 },
  { formFactor: "tablet", avd: "tend-tablet", serial: "emulator-5582", port: 5582 },
]
export const qaPackage = (id: string) => {
  if (!/^[a-f0-9]{16}$/.test(id)) throw new Error("QA identifier must contain 16 lowercase hex digits")
  return `dev.tend.qa.r${id}`
}
export const emulatorRelayOrigin = (hostOrigin: string) => {
  const url = new URL(hostOrigin)
  if (url.protocol !== "http:" || url.hostname !== "127.0.0.1" || !url.port || url.pathname !== "/" || url.search || url.hash || url.username || url.password) {
    throw new Error("Relay must be a private explicit 127.0.0.1 HTTP origin")
  }
  return `http://10.0.2.2:${url.port}`
}
export const serials = (output: string) => new Set(output.split(/\r?\n/).slice(1).map(line => /^([^\s]+)\s+device(?:\s|$)/.exec(line)?.[1]).filter((value): value is string => !!value))
export const listedSerials = (output: string) => new Set(output.split(/\r?\n/).slice(1).map(line => /^([^\s]+)\s+(?:device|offline|unauthorized)(?:\s|$)/.exec(line)?.[1]).filter((value): value is string => !!value))
export const launcherVisible = (xml: string) => /(?:text|content-desc)="Pairing code"/.test(xml) && /(?:text|content-desc)="Scan"/.test(xml)
export const lookupRefused = (xml: string) => /That code was not found\./.test(xml)
export const invalidCodeFor = (minted: string) => {
  if (!/^[A-HJKMNP-Z2-9]{4}-[A-HJKMNP-Z2-9]{4}$/.test(minted)) throw new Error("Private gateway returned an invalid pairing code")
  return minted === "AAAA-AAAA" ? "ZZZZZZZZ" : "AAAAAAAA"
}
const digest = (path: string) => createHash("sha256").update(readFileSync(path)).digest("hex")
const sourceHashes = (root: string): Record<string, string> => {
  const hashes: Record<string, string> = {}
  const excluded = new Set([".git", "node_modules", ".cache", "native/tend-shell/gen", "native/tend-shell/binaries", "apps/desktop/dist", "apps/mobile/dist", "apps/mobile/web/dist"])
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const path = join(dir, entry.name), name = relative(root, path)
      if (excluded.has(name)) continue
      const stat = lstatSync(path)
      if (stat.isDirectory()) walk(path)
      else hashes[name] = stat.isSymbolicLink() ? createHash("sha256").update(`link:${readlinkSync(path)}`).digest("hex") : digest(path)
    }
  }
  walk(root)
  return hashes
}
const same = (one: unknown, two: unknown) => JSON.stringify(one) === JSON.stringify(two)
const record = (path: string, value: unknown) => writeFileSync(path, JSON.stringify(value, null, 2) + "\n", { flag: "w", mode: 0o600 })
const message = (error: unknown) => error instanceof Error ? error.message : String(error)
const pause = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms))

type Report = {
  status: "running" | "passed" | "failed"; scope: string; source: string; bundle: string; sourceHashes?: Record<string, string>
  qaBootstrapHashes?: Record<string, string>; qaConfigSha256?: string
  packageName: string; relay: { host: string; emulator: string }; apk?: { path: string; sha256: string }
  devices: { formFactor: string; serial: string; launcher: boolean; rejectedCode: boolean; screenshots: string[]; shutdown: boolean }[]
  daemon?: unknown; primaryError?: string; cleanupErrors: string[]
}
type Inputs = { run: string; source: string; bundle: string; signal?: AbortSignal }
const androidEnv = (run: string): NodeJS.ProcessEnv => {
  const sdk = "/opt/homebrew/share/android-commandlinetools"
  const java = "/opt/homebrew/Cellar/openjdk@17/17.0.18/libexec/openjdk.jdk/Contents/Home"
  for (const path of [sdk, join(sdk, "ndk/27.2.12479018"), java]) if (!existsSync(path)) throw new Error(`Missing installed Android toolchain: ${path}`)
  const gradle = join(run, "gradle")
  const cache = join(homedir(), ".gradle")
  if (!existsSync(join(cache, "caches")) || !existsSync(join(cache, "wrapper"))) throw new Error("Existing Gradle dependency cache is required; no packages will be installed")
  mkdirSync(gradle, { mode: 0o700 })
  for (const part of ["caches", "wrapper"]) {
    const copied = Bun.spawnSync(["cp", "-cR", join(cache, part), gradle], { stdout: "pipe", stderr: "pipe" })
    if (copied.exitCode !== 0) throw new Error(`Could not clone installed Gradle ${part} cache: ${copied.stderr.toString()}`)
  }
  const cargo = join(run, "cargo-home"), cargoRegistry = join(homedir(), ".cargo/registry")
  if (!existsSync(cargoRegistry)) throw new Error("Existing Cargo dependency cache is required; no packages will be installed")
  mkdirSync(cargo, { mode: 0o700 })
  const copied = Bun.spawnSync(["cp", "-cR", cargoRegistry, cargo], { stdout: "pipe", stderr: "pipe" })
  if (copied.exitCode !== 0) throw new Error(`Could not clone installed Cargo registry: ${copied.stderr.toString()}`)
  // This Tauri plugin writes generated Android API files into its crate source.
  // The private copy can discard a stale API from another build without touching ~/.cargo.
  const generated = join(cargo, "registry/src/index.crates.io-1949cf8c6b5b557f/tauri-plugin-barcode-scanner-2.4.5/android/.tauri")
  if (existsSync(generated)) {
    const removed = Bun.spawnSync(["rm", "-rf", generated], { stdout: "pipe", stderr: "pipe" })
    if (removed.exitCode !== 0) throw new Error(`Could not clear private Cargo generated API: ${removed.stderr.toString()}`)
  }
  return { ...process.env, ANDROID_HOME: sdk, ANDROID_SDK_ROOT: sdk, NDK_HOME: join(sdk, "ndk/27.2.12479018"),
    ANDROID_NDK_HOME: join(sdk, "ndk/27.2.12479018"), JAVA_HOME: java,
    CARGO_HOME: cargo, CARGO_TARGET_DIR: join(run, "cargo"), CARGO_NET_OFFLINE: "true", GRADLE_USER_HOME: gradle,
    PATH: `${join(sdk, "platform-tools")}:${join(java, "bin")}:${process.env.PATH ?? ""}` }
}
const call = (command: Command, run: string, env: NodeJS.ProcessEnv, name: string, args: string[], timeout: number, signal?: AbortSignal, cwd = run) =>
  command(args, { cwd, env, log: join(run, name + ".log"), timeout, capture: true, signal })

/** Preparation binds one immutable first-party snapshot and one QA bootstrap flavor. */
export async function prepare(run: string, source: string, relayOrigin: string, packageName: string, env: NodeJS.ProcessEnv, command: Command = execute, signal?: AbortSignal) {
  const relay = new URL(relayOrigin)
  if (relay.protocol !== "http:" || relay.hostname !== "10.0.2.2" || !relay.port || relay.pathname !== "/" || relay.search || relay.hash || relay.username || relay.password) throw new Error("QA bootstrap requires the exact emulator host alias and an explicit port")
  if (packageName !== qaPackage(packageName.slice("dev.tend.qa.r".length))) throw new Error("Expected a unique QA package")
  const candidate = join(run, "candidate")
  await call(command, run, env, "snapshot", ["rsync", "-a", "--exclude=.git", "--exclude=node_modules", "--exclude=.cache", "--exclude=gen", "--exclude=dist", "--exclude=binaries", source + "/", candidate], 180, signal)
  const link = join(candidate, "node_modules")
  const moduleRoot = resolve(source, "node_modules")
  if (!existsSync(moduleRoot)) throw new Error("Reviewed source has no existing node_modules; dependencies must not be installed by this fixture")
  symlinkSync(moduleRoot, link)
  const bootstrap = join(run, "qa-bootstrap")
  cpSync(join(candidate, "apps/mobile/bootstrap"), bootstrap, { recursive: true, errorOnExist: true, force: false })
  const launcher = join(bootstrap, "launcher.js")
  const original = 'const RELAY_ORIGIN = "https://tend-relay.tend-relay.workers.dev";'
  const text = readFileSync(launcher, "utf8")
  if (text.split(original).length !== 2) throw new Error("Deployment relay literal changed")
  writeFileSync(launcher, text.replace(original, `const RELAY_ORIGIN = ${JSON.stringify(relayOrigin)};`))
  const config = join(run, "qa.tauri.json")
  record(config, { identifier: packageName, productName: "Tend QA", build: { frontendDist: bootstrap } })
  return { candidate, bootstrap, config, sourceHashes: sourceHashes(candidate), bootstrapHashes: sourceHashes(bootstrap), configSha256: digest(config) }
}

const patchGenerated = (android: string, packageName: string) => {
  const gradle = join(android, "app/build.gradle.kts")
  const java = join(android, "app/src/main/java", ...packageName.split("."))
  const activity = join(java, "MainActivity.kt")
  if (!existsSync(activity)) throw new Error(`Generated QA activity missing: ${activity}`)
  const patched = patchAndroid(readFileSync(gradle, "utf8"), readFileSync(activity, "utf8"))
  writeFileSync(gradle, patched.gradle)
  writeFileSync(activity, patched.activity)
}
export async function build(run: string, prepared: Awaited<ReturnType<typeof prepare>>, packageName: string, env: NodeJS.ProcessEnv, command: Command = execute, signal?: AbortSignal) {
  const native = join(prepared.candidate, "native/tend-shell")
  const tauri = join(prepared.candidate, "node_modules/.bin/tauri")
  if (!same(sourceHashes(prepared.candidate), prepared.sourceHashes) || !same(sourceHashes(prepared.bootstrap), prepared.bootstrapHashes) || digest(prepared.config) !== prepared.configSha256) throw new Error("Prepared source or QA flavor drifted before build")
  await call(command, run, env, "mobile-web-build", [process.execPath, "run", "build:mobile"], 300, signal, prepared.candidate)
  await call(command, run, env, "android-init", [tauri, "android", "init", "--ci", "--skip-targets-install", "--config", prepared.config], 300, signal, native)
  const android = join(native, "gen/android")
  patchGenerated(android, packageName)
  await call(command, run, env, "android-build", [tauri, "android", "build", "--debug", "--apk", "--target", "aarch64", "--ci", "--config", prepared.config, "--", "--offline"], 2400, signal, native)
  const output = join(android, "app/build/outputs/apk")
  const apks: string[] = []
  const walk = (dir: string) => { for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) walk(path)
    else if (entry.name.endsWith(".apk")) apks.push(path)
  } }
  walk(output)
  if (apks.length !== 1 || !apks[0]!.includes("debug")) throw new Error(`Expected one debug APK, got ${apks.join(", ")}`)
  const buildTools = join(env.ANDROID_HOME!, "build-tools/35.0.0")
  const badging = (await call(command, run, env, "apk-badging", [join(buildTools, "aapt"), "dump", "badging", apks[0]!], 30, signal)).stdout
  if (!badging.startsWith(`package: name='${packageName}' `)) throw new Error("Built APK does not carry the unique QA package")
  await call(command, run, env, "apk-signature", [join(buildTools, "apksigner"), "verify", apks[0]!], 30, signal)
  if (!same(sourceHashes(prepared.candidate), prepared.sourceHashes) || !same(sourceHashes(prepared.bootstrap), prepared.bootstrapHashes) || digest(prepared.config) !== prepared.configSha256) throw new Error("Source or QA flavor drifted during build")
  const apk = join(run, "tend-qa.apk")
  copyFileSync(apks[0]!, apk)
  return { path: apk, sha256: digest(apk) }
}

const adbArgs = (adb: string, device: Device, ...args: string[]) => [adb, "-s", device.serial, ...args]
const uiXml = async (run: string, env: NodeJS.ProcessEnv, adb: string, device: Device, label: string, signal?: AbortSignal, command: Command = execute) => {
  await call(command, run, env, `${device.formFactor}-${label}-dump`, adbArgs(adb, device, "shell", "uiautomator", "dump", "/sdcard/tend-qa-window.xml"), 30, signal)
  const result = await call(command, run, env, `${device.formFactor}-${label}-xml`, adbArgs(adb, device, "exec-out", "cat", "/sdcard/tend-qa-window.xml"), 15, signal)
  writeFileSync(join(run, `${device.formFactor}-${label}.xml`), result.stdout, { mode: 0o600 })
  return result.stdout
}
const screenshot = async (run: string, env: NodeJS.ProcessEnv, adb: string, device: Device, name: string, signal?: AbortSignal, command: Command = execute) => {
  const path = join(run, `${device.formFactor}-${name}.png`)
  await command(adbArgs(adb, device, "exec-out", "screencap", "-p"), { cwd: run, env, log: path, timeout: 20, signal })
  if (!readFileSync(path).subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) throw new Error(`Invalid screenshot from ${device.serial}`)
  return path
}
const waitFor = async (predicate: () => Promise<boolean>, timeoutMs: number, signal?: AbortSignal) => {
  const deadline = performance.now() + timeoutMs
  while (performance.now() < deadline) { signal?.throwIfAborted(); if (await predicate()) return; await pause(700) }
  throw new Error(`UI predicate timed out after ${timeoutMs} ms`)
}

export async function runDevice(run: string, device: Device, packageName: string, apk: string, invalidCode: string, env: NodeJS.ProcessEnv, signal?: AbortSignal, command: Command = execute) {
  if (!["AAAAAAAA", "ZZZZZZZZ"].includes(invalidCode)) throw new Error("Only a fixture-selected invalid code may be entered")
  const sdk = env.ANDROID_HOME!
  const adb = join(sdk, "platform-tools/adb"), emulator = join(sdk, "emulator/emulator")
  const outcome = { formFactor: device.formFactor, serial: device.serial, launcher: false, rejectedCode: false, screenshots: [] as string[], shutdown: false }
  const active = listedSerials((await call(command, run, env, `${device.formFactor}-devices-before`, [adb, "devices"], 15, signal)).stdout)
  if (active.has(device.serial)) throw new Error(`${device.serial} already exists; refusing to claim it`)
  const data = join(run, `${device.formFactor}-data`)
  mkdirSync(data, { mode: 0o700 })
  const log = openSync(join(run, `${device.formFactor}-emulator.log`), "wx", 0o600)
  let child: ReturnType<typeof Bun.spawn>
  try { child = Bun.spawn([emulator, "-avd", device.avd, "-port", String(device.port), "-datadir", data, "-read-only", "-no-snapstorage", "-no-window", "-no-audio", "-no-boot-anim"],
    { cwd: run, env, stdin: "ignore", stdout: log, stderr: log, detached: true }) }
  finally { closeSync(log) }
  let primary: unknown, ownedConnected = false
  try {
    await waitFor(async () => {
      const seen = serials((await call(command, run, env, `${device.formFactor}-devices`, [adb, "devices"], 15, signal)).stdout)
      if (await Promise.race([child.exited.then(() => true), pause(1).then(() => false)])) throw new Error(`Owned emulator ${device.serial} exited before boot`)
      if (seen.has(device.serial)) { ownedConnected = true; return true }
      return false
    }, 180_000, signal)
    await waitFor(async () => (await call(command, run, env, `${device.formFactor}-boot`, adbArgs(adb, device, "shell", "getprop", "sys.boot_completed"), 15, signal)).stdout.trim() === "1", 180_000, signal)
    await call(command, run, env, `${device.formFactor}-install`, adbArgs(adb, device, "install", "--no-streaming", apk), 120, signal)
    await call(command, run, env, `${device.formFactor}-launch`, adbArgs(adb, device, "shell", "monkey", "-p", packageName, "-c", "android.intent.category.LAUNCHER", "1"), 30, signal)
    const focus = (await call(command, run, env, `${device.formFactor}-focus`, adbArgs(adb, device, "shell", "dumpsys", "window"), 30, signal)).stdout
    if (!focus.includes(packageName)) throw new Error(`QA package is not the focused window on ${device.serial}`)
    await waitFor(async () => launcherVisible(await uiXml(run, env, adb, device, "launcher", signal, command)), 30_000, signal)
    outcome.launcher = true
    outcome.screenshots.push(await screenshot(run, env, adb, device, "launcher", signal, command))
    // Deliberately invalid: exercises the deployment lookup through 10.0.2.2 without issuing a device credential.
    const xml = await uiXml(run, env, adb, device, "before-code", signal, command)
    const bounds = /(?:text|content-desc)="Pairing code"[^>]*bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/.exec(xml)
    if (!bounds) throw new Error("Pairing code field has no Android bounds")
    const [x1, y1, x2, y2] = bounds.slice(1).map(Number)
    await call(command, run, env, `${device.formFactor}-tap-code`, adbArgs(adb, device, "shell", "input", "tap", String(Math.floor((x1! + x2!) / 2)), String(Math.floor((y1! + y2!) / 2))), 15, signal)
    await call(command, run, env, `${device.formFactor}-type-code`, adbArgs(adb, device, "shell", "input", "text", invalidCode), 15, signal)
    await waitFor(async () => lookupRefused(await uiXml(run, env, adb, device, "lookup", signal, command)), 30_000, signal)
    outcome.rejectedCode = true
    outcome.screenshots.push(await screenshot(run, env, adb, device, "lookup", signal, command))
  } catch (error) { primary = error }
  const cleanup: string[] = []
  const safely = async (label: string, work: () => Promise<unknown>) => { try { await work() } catch (error) { cleanup.push(`${label}: ${message(error)}`) } }
  if (ownedConnected) {
    await safely("owned temp XML", () => call(command, run, env, `${device.formFactor}-remove-xml`, adbArgs(adb, device, "shell", "rm", "-f", "/sdcard/tend-qa-window.xml"), 15))
    await safely("QA package uninstall", () => call(command, run, env, `${device.formFactor}-uninstall`, adbArgs(adb, device, "uninstall", packageName), 30))
    await safely("owned emulator shutdown", () => call(command, run, env, `${device.formFactor}-kill`, adbArgs(adb, device, "emu", "kill"), 30))
  }
  const joined = await Promise.race([child.exited.then(() => true), pause(30_000).then(() => false)])
  if (!joined) { try { process.kill(-child.pid, "SIGTERM") } catch (error) { cleanup.push(`emulator process signal: ${message(error)}`) } }
  outcome.shutdown = joined
  if (joined) { try { rmSync(data, { recursive: true, force: true }) } catch (error) { cleanup.push(`private data removal: ${message(error)}`) } }
  if (primary || cleanup.length || !joined) throw new AggregateError([primary, ...cleanup, ...joined ? [] : ["Owned emulator did not join"]].filter(Boolean), `${message(primary ?? cleanup[0] ?? "Owned emulator did not join")}; ${device.serial}`)
  return outcome
}

/** Build first, then start only private services and explicitly owned emulator serials. */
export async function runFixture(inputs: Inputs) {
  const run = resolve(inputs.run), source = resolve(inputs.source), bundle = resolve(inputs.bundle)
  if (!isAbsolute(inputs.run) || !run.startsWith("/private/tmp/") || existsSync(run)) throw new Error("Use a new absolute /private/tmp run directory")
  if (!isAbsolute(inputs.source) || !isAbsolute(inputs.bundle) || !existsSync(join(source, "docs/rebuild-plan.md"))) throw new Error("Supply absolute reviewed source and signed Desktop bundle paths")
  inputs.signal?.throwIfAborted()
  await mkdir(run, { mode: 0o700 })
  const env = androidEnv(run), packageName = qaPackage(randomUUID().replaceAll("-", "").slice(0, 16))
  const relay = startRelay({ hostname: "127.0.0.1", port: 0 })
  const report: Report = { status: "running", scope: "Android launcher and rejected-code lookup; no enrollment or Home/Settings", source, bundle,
    packageName, relay: { host: relay.url, emulator: emulatorRelayOrigin(relay.url) }, devices: [], cleanupErrors: [] }
  let primary: unknown
  try {
    record(join(run, "fixture.json"), report)
    const prepared = await prepare(run, source, report.relay.emulator, packageName, env, execute, inputs.signal)
    report.sourceHashes = prepared.sourceHashes
    report.qaBootstrapHashes = prepared.bootstrapHashes
    report.qaConfigSha256 = prepared.configSha256
    report.apk = await build(run, prepared, packageName, env, execute, inputs.signal)
    record(join(run, "fixture.json"), report)
    report.daemon = await verifyPackagedDaemon(bundle, { relayUrl: relay.url.replace(/^http:/, "ws:") + "/hosts",
      exercise: { signal: inputs.signal, run: async ({ socketPath, signal }) => {
        const rpc = async (procedure: string, input: object) => {
          const response = await fetch(`http://tend.local/v1/rpc/${procedure}`, { unix: socketPath, method: "POST",
            headers: { "content-type": "application/json" }, body: JSON.stringify(input), signal } as RequestInit & { unix: string })
          if (!response.ok) throw new Error(`${procedure} returned HTTP ${response.status}`)
          return response.json()
        }
        await rpc("gateway.configure", { enabled: true })
        await waitFor(async () => relay.connectedHomes().length === 1, 15_000, signal)
        const minted = await rpc("devices.pair", {}) as { code?: { code?: unknown } }
        if (typeof minted.code?.code !== "string") throw new Error("Private gateway did not mint a code")
        const invalidCode = invalidCodeFor(minted.code.code)
        for (const device of devices) {
          if (digest(report.apk!.path) !== report.apk!.sha256 || !same(sourceHashes(prepared.candidate), prepared.sourceHashes) || !same(sourceHashes(prepared.bootstrap), prepared.bootstrapHashes)) {
            throw new Error("QA APK or prepared source changed before emulator install")
          }
          report.devices.push(await runDevice(run, device, packageName, report.apk!.path, invalidCode, env, signal))
          record(join(run, "fixture.json"), report)
        }
      } },
    })
  } catch (error) { primary = error; report.primaryError = message(error); if (error && typeof error === "object" && "report" in error) report.daemon = error.report }
  finally {
    try { await relay.stop() } catch (error) { report.cleanupErrors.push(`relay: ${message(error)}`) }
    report.status = primary || report.cleanupErrors.length ? "failed" : "passed"
    try { record(join(run, "fixture.json"), report) } catch (error) { report.cleanupErrors.push(`report: ${message(error)}`); report.status = "failed" }
  }
  if (report.status !== "passed") throw new Error(`${report.primaryError ?? report.cleanupErrors.join("; ")}; evidence ${run}`)
  return report
}

if (import.meta.main) {
  const { values } = parseArgs({ args: Bun.argv.slice(2), options: { run: { type: "string" }, source: { type: "string" }, bundle: { type: "string" } } })
  if (!values.run || !values.source || !values.bundle) throw new Error("Usage: bun tooling/verification/android-ui/fixture.ts --run /private/tmp/<new-run> --source <reviewed-checkout> --bundle <signed/Tend.app>")
  const abort = new AbortController(), cancel = () => abort.abort(new Error("Android fixture interrupted"))
  process.on("SIGTERM", cancel); process.on("SIGINT", cancel)
  try { await runFixture({ run: values.run, source: values.source, bundle: values.bundle, signal: abort.signal }) }
  finally { process.off("SIGTERM", cancel); process.off("SIGINT", cancel) }
}
