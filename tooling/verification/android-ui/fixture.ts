/** Isolated Android native launcher proof. The emulator never receives a production credential. */
import { createHash, randomUUID } from "node:crypto"
import { homedir } from "node:os"
import { brotliDecompressSync } from "node:zlib"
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
export const boundLaunchActivity = (badging: string, packageName: string) => {
  const activity = `${packageName}.MainActivity`
  if (!badging.startsWith(`package: name='${packageName}' `) || !badging.includes(`launchable-activity: name='${activity}' `)) {
    throw new Error("Built APK does not carry the unique QA package and launch activity")
  }
  return activity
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
/** UIAutomator gives each WebView descendant its own package, so scope at the node. */
const qaNodes = (xml: string, packageName: string): Record<string, string>[] => {
  const nodes: Record<string, string>[] = []
  for (const match of xml.matchAll(/<node(?=\s|>)(?:"[^"]*"|'[^']*'|[^'">])*>/g)) {
    const attributes: Record<string, string> = {}
    for (const attribute of match[0].matchAll(/([A-Za-z_:][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
      attributes[attribute[1]!] = attribute[2] ?? attribute[3] ?? ""
    }
    if (attributes.package === packageName) nodes.push(attributes)
  }
  return nodes
}
export const launcherVisible = (xml: string, packageName: string) => {
  const nodes = qaNodes(xml, packageName)
  return nodes.some(node => node.class === "android.widget.TextView" && node.text === "Enter the code or scan the QR code.") &&
    nodes.filter(node => node.class === "android.widget.EditText").length === 1 &&
    nodes.some(node => node.class === "android.widget.Button" && node.text === "Scan")
}
export const launcherCodeCenter = (xml: string, packageName: string) => {
  if (!launcherVisible(xml, packageName)) throw new Error("Expected the owned QA launcher before entering a code")
  const field = qaNodes(xml, packageName).find(node => node.class === "android.widget.EditText")!
  const bounds = /^\[(\d+),(\d+)\]\[(\d+),(\d+)\]$/.exec(field.bounds ?? "")
  if (!bounds) throw new Error("Owned QA launcher code field has no Android bounds")
  const [x1, y1, x2, y2] = bounds.slice(1).map(Number)
  return [Math.floor((x1! + x2!) / 2), Math.floor((y1! + y2!) / 2)] as const
}
export const lookupRefused = (xml: string, packageName: string) => qaNodes(xml, packageName)
  .some(node => node.text === "That code was not found.")
export const completedUiDump = (returncode: number, output: string) =>
  (returncode === 0 || returncode === 137) && output.includes("UI hierchary dumped to: /sdcard/tend-qa-window.xml")
export const invalidCodeFor = (minted: string) => {
  if (!/^[A-HJKMNP-Z2-9]{4}-[A-HJKMNP-Z2-9]{4}$/.test(minted)) throw new Error("Private gateway returned an invalid pairing code")
  return minted === "AAAA-AAAA" ? "ZZZZZZZZ" : "AAAAAAAA"
}
export type LookupReceipt = { sequence: number; status: number }
export const checkedLookupReceipts = (receipts: readonly LookupReceipt[], before: number) => {
  const received = receipts.filter(receipt => receipt.sequence > before)
  if (received.length !== 1 || received[0]?.status !== 404) throw new Error(`Expected one private relay lookup refusal, got ${JSON.stringify(received)}`)
  return received
}
/** A narrow loopback door makes the launcher's exact private lookup observable. */
export const createLookupHandler = (relayOrigin: string, upstream: (request: Request) => Promise<Response> = fetch) => {
  emulatorRelayOrigin(relayOrigin)
  const receipts: LookupReceipt[] = []
  const handle = async (request: Request) => {
    const url = new URL(request.url)
    if (url.pathname !== "/pair-lookup" || !["OPTIONS", "POST"].includes(request.method)) return new Response(null, { status: 404 })
    let response: Response
    try { response = await upstream(new Request(`${relayOrigin}/pair-lookup`, request)) }
    catch { response = new Response(null, { status: 502, headers: { "access-control-allow-origin": "*" } }) }
    if (request.method === "POST") receipts.push({ sequence: receipts.length + 1, status: response.status })
    return response
  }
  return { fetch: handle, receipts: () => [...receipts] }
}
export const startLookupDoor = (relayOrigin: string) => {
  const handler = createLookupHandler(relayOrigin)
  const server = Bun.serve({ hostname: "127.0.0.1", port: 0, development: false, fetch: handler.fetch })
  return { url: `http://127.0.0.1:${server.port}`, receipts: handler.receipts, stop: () => Promise.race([server.stop(true), Bun.sleep(1_000)]) }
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
  packageName: string; relay: { host: string; lookupDoor: string; emulator: string; lookupReceipts?: LookupReceipt[] }; apk?: { path: string; sha256: string; activity: string; launcherSha256: string; embeddedAssetSha256: string }
  devices: DeviceEvidence[]
  daemon?: unknown; primaryError?: string; cleanupErrors: string[]
}
export type DeviceEvidence = { formFactor: string; serial: string; status: "running" | "passed" | "failed"; launcher: boolean; rejectedCode: boolean;
  lookupReceipts: LookupReceipt[]; screenshots: string[]; uiDumps: { phase: string; returncode: number; validated: boolean }[];
  shutdown: boolean; skippedCleanup: string[]; cleanupErrors: string[]; primaryError?: string }
export const failedDeviceEvidence = (device: Device, error: unknown): DeviceEvidence => {
  if (error && typeof error === "object" && "evidence" in error) {
    const evidence = error.evidence as DeviceEvidence
    if (evidence.formFactor === device.formFactor && evidence.serial === device.serial && evidence.status === "failed") return evidence
  }
  return { formFactor: device.formFactor, serial: device.serial, status: "failed", launcher: false, rejectedCode: false,
    lookupReceipts: [], screenshots: [], uiDumps: [], shutdown: false, skippedCleanup: [], cleanupErrors: [], primaryError: message(error) }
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

/** Verify the actual APK contains the exact prepared launcher and its private origin. */
export async function verifyEmbeddedLauncher(run: string, apk: string, bootstrap: string, packageName: string, env: NodeJS.ProcessEnv, command: Command = execute, signal?: AbortSignal) {
  const config = JSON.parse((await call(command, run, env, "embedded-config", ["unzip", "-p", apk, "assets/tauri.conf.json"], 30, signal)).stdout)
  if (config.identifier !== packageName || config.build?.frontendDist !== bootstrap) throw new Error("APK embedded Tauri config does not bind the QA package and bootstrap")
  const source = readFileSync(join(bootstrap, "launcher.js"))
  const buildRoot = join(env.CARGO_TARGET_DIR!, "aarch64-linux-android/debug/build")
  const assetDirs = readdirSync(buildRoot).filter(name => name.startsWith("tend-native-")).map(name => join(buildRoot, name, "out/tauri-codegen-assets")).filter(existsSync)
  const matches: Buffer[] = []
  for (const directory of assetDirs) for (const name of readdirSync(directory).filter(name => name.endsWith(".js"))) {
    const compressed = readFileSync(join(directory, name))
    let plain: Buffer
    try { plain = brotliDecompressSync(compressed) } catch { continue }
    if (plain.equals(source)) matches.push(compressed)
  }
  if (matches.length !== 1) throw new Error(`Expected one codegen copy of the exact QA launcher, found ${matches.length}`)
  const native = join(run, "apk-native-library.so")
  try {
    await command(["unzip", "-p", apk, "lib/arm64-v8a/libtend_native.so"], { cwd: run, env, log: native, timeout: 60, signal })
    const library = readFileSync(native)
    if (!library.subarray(0, 4).equals(Buffer.from([0x7f, 0x45, 0x4c, 0x46])) || library.indexOf(matches[0]!) < 0) {
      throw new Error("APK native library does not embed the exact QA launcher asset")
    }
  } finally { rmSync(native, { force: true }) }
  return { launcherSha256: createHash("sha256").update(source).digest("hex"), embeddedAssetSha256: createHash("sha256").update(matches[0]!).digest("hex") }
}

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
  const activity = boundLaunchActivity(badging, packageName)
  await call(command, run, env, "apk-signature", [join(buildTools, "apksigner"), "verify", apks[0]!], 30, signal)
  if (!same(sourceHashes(prepared.candidate), prepared.sourceHashes) || !same(sourceHashes(prepared.bootstrap), prepared.bootstrapHashes) || digest(prepared.config) !== prepared.configSha256) throw new Error("Source or QA flavor drifted during build")
  const apk = join(run, "tend-qa.apk")
  copyFileSync(apks[0]!, apk)
  const embedded = await verifyEmbeddedLauncher(run, apk, prepared.bootstrap, packageName, env, command, signal)
  return { path: apk, sha256: digest(apk), activity, ...embedded }
}

const adbArgs = (adb: string, device: Device, ...args: string[]) => [adb, "-s", device.serial, ...args]
type EmulatorChild = { pid: number; exitCode: number | null }
/** Every destructive or exception-path ADB operation gets a fresh child PID, console-port and AVD check. */
export async function checkOwnedAdb(run: string, env: NodeJS.ProcessEnv, adb: string, device: Device, child: EmulatorChild,
  name: string, command: Command = execute): Promise<"owned" | "child-exited" | "ownership-lost"> {
  if (child.exitCode !== null) return "child-exited"
  const port = await call(command, run, env, `${device.formFactor}-${name}-owner-port`, ["lsof", "-nP", "-a", "-p", String(child.pid), `-iTCP:${device.port}`, "-sTCP:LISTEN"], 10, undefined)
    .catch(() => null)
  if (child.exitCode !== null) return "child-exited"
  if (!port || !port.stdout.includes(`:${device.port} (LISTEN)`)) return "ownership-lost"
  const inventory = await call(command, run, env, `${device.formFactor}-${name}-owner-devices`, [adb, "devices"], 10)
  if (child.exitCode !== null) return "child-exited"
  if (!serials(inventory.stdout).has(device.serial)) return "ownership-lost"
  const avd = await call(command, run, env, `${device.formFactor}-${name}-owner-avd`, adbArgs(adb, device, "emu", "avd", "name"), 10)
  if (child.exitCode !== null) return "child-exited"
  if (!avd.stdout.split(/\r?\n/).includes(device.avd)) return "ownership-lost"
  return "owned"
}
export async function ownedAdbOperation(run: string, env: NodeJS.ProcessEnv, adb: string, device: Device, child: EmulatorChild,
  name: string, args: string[], timeout: number, command: Command = execute): Promise<"ran" | "child-exited" | "ownership-lost"> {
  const owner = await checkOwnedAdb(run, env, adb, device, child, name, command)
  if (owner !== "owned") return owner
  await call(command, run, env, `${device.formFactor}-${name}`, adbArgs(adb, device, ...args), timeout)
  return "ran"
}
/** Gate a target mutation immediately before issuing it; never target a reused serial. */
export async function ownedAdbCommand(run: string, env: NodeJS.ProcessEnv, adb: string, device: Device, child: EmulatorChild,
  name: string, args: string[], timeout: number, signal?: AbortSignal, command: Command = execute) {
  const owner = await checkOwnedAdb(run, env, adb, device, child, name, command)
  if (owner !== "owned") throw new Error(`Owned emulator changed before ${name}: ${owner}`)
  return call(command, run, env, `${device.formFactor}-${name}`, adbArgs(adb, device, ...args), timeout, signal)
}
const uiXml = async (run: string, env: NodeJS.ProcessEnv, adb: string, device: Device, child: EmulatorChild, packageName: string,
  label: string, evidence: DeviceEvidence, signal?: AbortSignal, command: Command = execute) => {
  const before = await checkOwnedAdb(run, env, adb, device, child, `${label}-dump`, command)
  if (before !== "owned") throw new Error(`Owned emulator changed before UI dump: ${before}`)
  const dumped = await command(adbArgs(adb, device, "shell", "uiautomator", "dump", "/sdcard/tend-qa-window.xml"),
    { cwd: run, env, log: join(run, `${device.formFactor}-${label}-dump.log`), timeout: 30, capture: true, check: false, signal })
  const dumpRecord = { phase: label, returncode: dumped.returncode, validated: false }
  evidence.uiDumps.push(dumpRecord)
  if (!completedUiDump(dumped.returncode, dumped.stdout)) throw new Error(`Android UI dump did not complete on ${device.serial} (exit ${dumped.returncode})`)
  const owner = await checkOwnedAdb(run, env, adb, device, child, `${label}-read`, command)
  if (owner !== "owned") throw new Error(`Owned emulator changed before UI dump read: ${owner}`)
  const result = await call(command, run, env, `${device.formFactor}-${label}-xml`, adbArgs(adb, device, "exec-out", "cat", "/sdcard/tend-qa-window.xml"), 15, signal)
  const xml = join(run, `${device.formFactor}-${label}.xml`)
  writeFileSync(xml, result.stdout, { mode: 0o600 })
  await call(command, run, env, `${device.formFactor}-${label}-validate-xml`, ["xmllint", "--noout", xml], 15, signal)
  if (qaNodes(result.stdout, packageName).length === 0) throw new Error(`UI dump has no owned QA nodes on ${device.serial}`)
  dumpRecord.validated = true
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

export async function runDevice(run: string, device: Device, packageName: string, activity: string, apk: string, invalidCode: string, env: NodeJS.ProcessEnv,
  receipts: () => LookupReceipt[], signal?: AbortSignal, command: Command = execute) {
  if (!["AAAAAAAA", "ZZZZZZZZ"].includes(invalidCode)) throw new Error("Only a fixture-selected invalid code may be entered")
  const sdk = env.ANDROID_HOME!
  const adb = join(sdk, "platform-tools/adb"), emulator = join(sdk, "emulator/emulator")
  const outcome: DeviceEvidence = { formFactor: device.formFactor, serial: device.serial, status: "running", launcher: false, rejectedCode: false,
    lookupReceipts: [], screenshots: [], uiDumps: [], shutdown: false, skippedCleanup: [], cleanupErrors: [] }
  const active = listedSerials((await call(command, run, env, `${device.formFactor}-devices-before`, [adb, "devices"], 15, signal)).stdout)
  if (active.has(device.serial)) throw new Error(`${device.serial} already exists; refusing to claim it`)
  const data = join(run, `${device.formFactor}-data`)
  mkdirSync(data, { mode: 0o700 })
  const log = openSync(join(run, `${device.formFactor}-emulator.log`), "wx", 0o600)
  let child: ReturnType<typeof Bun.spawn>
  try { child = Bun.spawn([emulator, "-avd", device.avd, "-port", String(device.port), "-datadir", data, "-read-only", "-no-snapstorage", "-no-window", "-no-audio", "-no-boot-anim"],
    { cwd: run, env, stdin: "ignore", stdout: log, stderr: log, detached: true }) }
  catch (error) { rmSync(data, { recursive: true, force: true }); throw error }
  finally { closeSync(log) }
  let primary: unknown, ownedConnected = false
  try {
    await waitFor(async () => {
      const seen = serials((await call(command, run, env, `${device.formFactor}-devices`, [adb, "devices"], 15, signal)).stdout)
      if (await Promise.race([child.exited.then(() => true), pause(1).then(() => false)])) throw new Error(`Owned emulator ${device.serial} exited before boot`)
      if (seen.has(device.serial)) { ownedConnected = true; return true }
      return false
    }, 180_000, signal)
    const admitted = await checkOwnedAdb(run, env, adb, device, child, "boot-admission", command)
    if (admitted !== "owned") throw new Error(`Owned emulator changed after serial appeared: ${admitted}`)
    await waitFor(async () => (await call(command, run, env, `${device.formFactor}-boot`, adbArgs(adb, device, "shell", "getprop", "sys.boot_completed"), 15, signal)).stdout.trim() === "1", 180_000, signal)
    await ownedAdbCommand(run, env, adb, device, child, "install", ["install", "--no-streaming", apk], 120, signal, command)
    const launched = (await ownedAdbCommand(run, env, adb, device, child, "launch", ["shell", "am", "start", "-W", "-n", `${packageName}/${activity}`], 30, signal, command)).stdout
    if (!/Status:\s+ok/.test(launched)) throw new Error(`QA activity did not report a successful launch on ${device.serial}`)
    const focus = (await call(command, run, env, `${device.formFactor}-focus`, adbArgs(adb, device, "shell", "dumpsys", "window"), 30, signal)).stdout
    if (!focus.includes(packageName)) throw new Error(`QA package is not the focused window on ${device.serial}`)
    await waitFor(async () => launcherVisible(await uiXml(run, env, adb, device, child, packageName, "launcher", outcome, signal, command), packageName), 30_000, signal)
    outcome.launcher = true
    outcome.screenshots.push(await screenshot(run, env, adb, device, "launcher", signal, command))
    // Deliberately invalid: exercises the deployment lookup through 10.0.2.2 without issuing a device credential.
    const xml = await uiXml(run, env, adb, device, child, packageName, "before-code", outcome, signal, command)
    const [x, y] = launcherCodeCenter(xml, packageName)
    const lookupBefore = receipts().length
    await ownedAdbCommand(run, env, adb, device, child, "tap-code", ["shell", "input", "tap", String(x), String(y)], 15, signal, command)
    await ownedAdbCommand(run, env, adb, device, child, "type-code", ["shell", "input", "text", invalidCode], 15, signal, command)
    await waitFor(async () => lookupRefused(await uiXml(run, env, adb, device, child, packageName, "lookup", outcome, signal, command), packageName), 30_000, signal)
    outcome.lookupReceipts = checkedLookupReceipts(receipts(), lookupBefore)
    outcome.rejectedCode = true
    outcome.screenshots.push(await screenshot(run, env, adb, device, "lookup", signal, command))
  } catch (error) { primary = error }
  const safely = async (label: string, args: string[], timeout: number) => {
    try {
      const result = await ownedAdbOperation(run, env, adb, device, child, label, args, timeout, command)
      if (result !== "ran") outcome.skippedCleanup.push(`${label}: ${result}`)
    } catch (error) { outcome.cleanupErrors.push(`${label}: ${message(error)}`) }
  }
  if (ownedConnected) {
    await safely("remove-xml", ["shell", "rm", "-f", "/sdcard/tend-qa-window.xml"], 15)
    await safely("uninstall", ["uninstall", packageName], 30)
    await safely("kill", ["emu", "kill"], 30)
  } else outcome.skippedCleanup.push("ADB cleanup: owned serial never connected")
  const joinChild = (ms: number) => Promise.race([child.exited.then(() => true), pause(ms).then(() => false)])
  let joined = await joinChild(30_000)
  for (const signal of ["SIGTERM", "SIGKILL"] as const) {
    if (joined || child.exitCode !== null) break
    outcome.cleanupErrors.push(`emulator required ${signal} after ADB shutdown did not join`)
    try { process.kill(-child.pid, signal) } catch (error) { outcome.cleanupErrors.push(`emulator ${signal}: ${message(error)}`) }
    joined = await joinChild(5_000)
  }
  outcome.shutdown = joined
  if (joined) { try { rmSync(data, { recursive: true, force: true }) } catch (error) { outcome.cleanupErrors.push(`private data removal: ${message(error)}`) } }
  outcome.status = primary || outcome.cleanupErrors.length || outcome.skippedCleanup.length || !joined ? "failed" : "passed"
  if (primary) outcome.primaryError = message(primary)
  if (outcome.status === "failed") throw Object.assign(new Error(`${outcome.primaryError ?? outcome.cleanupErrors[0] ?? outcome.skippedCleanup[0] ?? "Owned emulator did not join"}; ${device.serial}`), { evidence: outcome })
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
  let lookupDoor: ReturnType<typeof startLookupDoor>
  try { lookupDoor = startLookupDoor(relay.url) }
  catch (error) { await relay.stop(); throw error }
  const report: Report = { status: "running", scope: "Android launcher and rejected-code lookup; no enrollment or Home/Settings", source, bundle,
    packageName, relay: { host: relay.url, lookupDoor: lookupDoor.url, emulator: emulatorRelayOrigin(lookupDoor.url) }, devices: [], cleanupErrors: [] }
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
          try { report.devices.push(await runDevice(run, device, packageName, report.apk!.activity, report.apk!.path, invalidCode, env, lookupDoor.receipts, signal)) }
          catch (error) {
            report.devices.push(failedDeviceEvidence(device, error))
            record(join(run, "fixture.json"), report)
            throw error
          }
          record(join(run, "fixture.json"), report)
        }
      } },
    })
  } catch (error) { primary = error; report.primaryError = message(error); if (error && typeof error === "object" && "report" in error) report.daemon = error.report }
  finally {
    report.relay.lookupReceipts = lookupDoor.receipts()
    try { await lookupDoor.stop() } catch (error) { report.cleanupErrors.push(`lookup door: ${message(error)}`) }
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
