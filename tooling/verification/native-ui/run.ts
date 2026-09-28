/** Build and exercise a separate QA iOS app using Bun and installed Xcode tooling. */
import { closeSync, copyFileSync, cpSync, existsSync, lstatSync, mkdirSync, openSync, readFileSync, readdirSync, readlinkSync, readSync,
  realpathSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs"
import { createHash, randomUUID } from "node:crypto"
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path"
import { isDeepStrictEqual, parseArgs } from "node:util"
import { execute, HarnessFailure, type CleanupError, type Command, type CommandOptions } from "./command"
import { readOwnedProbe, withStageLock } from "./native-files"
import { decodePlist, encodePlist, type Plist } from "./plist"

type Hashes = Record<string, string>
type Signing = { identifier: string; signature: "adhoc"; entitlements: { "application-identifier": string; "keychain-access-groups": string[] } }
type AppInputs = { source: Hashes; qaConfig: string; qaSigning: Hashes; qaBootstrap?: Hashes; qaProbe?: Hashes }
type BuildRecord = { inputs: AppInputs | Hashes; artifactRoot: string; artifacts: Hashes; signing?: Signing }
type Probe = { path: string; sha256: string; rows: number; bytes: number; simulator: string; bundleIdentifier: string }
type Evidence = {
  status: "running" | "passed" | "failed"
  testStatus: "not-run" | "passed" | "failed"
  xcode: string
  simulatorName: string
  simulator?: string
  xcresult: string
  builds: Manifest["builds"]
  deviceType: string
  formFactor: string | null
  primaryError?: string
  cleanupErrors?: string[]
  appearanceStimulus?: { applied: string[]; original: string | null; restored?: string }
  appearanceProbe?: Probe
  shutdownExitCode?: number
  shutdownState?: string
}
export type Manifest = {
  source?: string
  bundleIdentifier: string
  app?: string
  runtime: string
  deviceType: string
  mode?: "launcher" | "paired"
  scope?: string
  sourceSha256?: Hashes
  qaConfigSha256?: string
  qaSigningSha256?: Hashes
  qaProbeSha256?: Hashes
  bootstrapFlavor?: { origin: string; original: Hashes; prepared: Hashes }
  builds?: Partial<Record<"app" | "runner", BuildRecord>>
  attempts?: Evidence[]
  appSha256?: Hashes
  executableSha256?: string
}
type Call = (args: string[], name: string, options?: Pick<CommandOptions, "timeout" | "capture" | "check" | "observe">) => ReturnType<Command>
type TestOptions = { command?: Command; persist?: typeof persistJson; pairCode?: string; deviceType?: string; formFactor?: string; signal?: AbortSignal }
const uuid = () => randomUUID().replaceAll("-", "")
const message = (error: unknown) => error instanceof Error ? error.message : String(error)
const same = isDeepStrictEqual
const json = <T>(path: string): T => JSON.parse(readFileSync(path, "utf8")) as T
const object = (value: Plist): Record<string, Plist> => {
  if (!value || typeof value !== "object" || Array.isArray(value) || Buffer.isBuffer(value) || value instanceof Date) throw new Error("Expected a property-list dictionary")
  return value
}
const plist = (path: string) => object(decodePlist(readFileSync(path)))
const array = (value: Plist | undefined): Plist[] => { if (!Array.isArray(value)) throw new Error("Expected a property-list array"); return value }
const appPath = (manifest: Manifest) => { if (!manifest.app) throw new Error("Missing app build path"); return manifest.app }
const deviceId = (value: string) => {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)) throw new Error("Invalid simulator UUID")
  return value.toUpperCase()
}

export class AppearanceStimulus {
  static readonly phases = ["light", "dark", "light", "dark"]
  offset = 0
  pending: Buffer = Buffer.alloc(0)
  original: string | null = null
  applied: string[] = []
  error?: unknown
  constructor(readonly log: string, readonly nonce: string, readonly device: string, readonly call: Call) {}
  observe = async () => {
    if (this.error !== undefined) throw this.error
    let chunk: Buffer
    try {
      const fd = openSync(this.log, "r")
      try {
        const data = Buffer.alloc(1024 * 1024 + 1)
        const length = readSync(fd, data, 0, data.length, this.offset)
        if (length > 1024 * 1024) throw new Error("appearance log backlog exceeds bound")
        this.offset += length
        chunk = data.subarray(0, length)
      } finally { closeSync(fd) }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT" && this.offset === 0) return
      this.error = error
      throw error
    }
    try {
      this.pending = Buffer.concat([this.pending, chunk])
      let end: number
      while ((end = this.pending.indexOf(10)) >= 0) {
        const line = this.pending.subarray(0, end)
        this.pending = this.pending.subarray(end + 1)
        if (!line.includes("TEND_QA_APPEARANCE:")) continue
        const index = this.applied.length, phase = AppearanceStimulus.phases[index]
        if (!phase || new TextDecoder("utf-8", { fatal: true }).decode(line).trim() !== `TEND_QA_APPEARANCE:${this.nonce}:${index}:${phase}`) {
          throw new Error("appearance marker duplicate, malformed, or out of order")
        }
        if (this.original === null) this.original = await this.read("original")
        await this.call(["xcrun", "simctl", "ui", this.device, "appearance", phase], `appearance-${index}-set`, { timeout: 2 })
        if (await this.read(String(index)) !== phase) throw new Error("appearance host readback mismatch")
        this.applied.push(phase)
      }
      if (this.pending.length > 65536) throw new Error("appearance log line exceeds bound")
    } catch (error) { this.error = error; throw error }
  }
  async read(label: string) {
    const value = (await this.call(["xcrun", "simctl", "ui", this.device, "appearance"], `appearance-${label}-readback`, { timeout: 2, capture: true })).stdout.trim()
    if (value !== "light" && value !== "dark") throw new Error("appearance host readback invalid")
    return value
  }
  finish() {
    if (this.error !== undefined) throw this.error
    if (!same(this.applied, AppearanceStimulus.phases) || this.pending.includes("TEND_QA_APPEARANCE:")) throw new Error("appearance markers missing or incomplete")
  }
}

type Device = { udid: string; name: string; state: string }
const devices = (output: string) => Object.values((JSON.parse(output) as { devices: Record<string, Device[]> }).devices).flat()
async function ensureOwnedBooted(device: string, call: Call) {
  const listing = await call(["xcrun", "simctl", "list", "devices", device, "-j"], "appearance-device-state", { timeout: 5, capture: true })
  const states = devices(listing.stdout).filter(entry => entry.udid.toUpperCase() === device.toUpperCase()).map(entry => entry.state)
  if (states.length !== 1 || !["Shutdown", "Booted"].includes(states[0]!)) throw new Error("Owned simulator state unavailable for collection")
  await call(["xcrun", "simctl", "bootstatus", device, "-b"], "appearance-device-boot", { timeout: 10 })
}

export function persistJson(path: string, value: unknown) {
  const temporary = path + ".next"
  writeFileSync(temporary, JSON.stringify(value, null, 2) + "\n", { mode: 0o600 })
  renameSync(temporary, path)
}
export const digest = (path: string) => createHash("sha256").update(readFileSync(path)).digest("hex")
const recordHash = (hashes: Hashes, name: string, hash: string) => {
  Object.defineProperty(hashes, name, { value: hash, enumerable: true, configurable: true, writable: true })
}
export function treeHashes(root: string, excluded: readonly string[] = []): Hashes {
  if (!statSync(root).isDirectory()) throw new Error(`Missing artifact directory: ${root}`)
  const result: Hashes = {}
  const walk = (directory: string) => {
    for (const entry of readdirSync(directory, { withFileTypes: true }).sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0)) {
      const path = join(directory, entry.name), name = relative(root, path)
      const directoryEntry = entry.isDirectory() || (entry.isSymbolicLink() && statSync(path).isDirectory())
      if (directoryEntry) {
        if (excluded.includes(name)) continue
        if (entry.isSymbolicLink()) throw new Error(`Unbound directory symlink: ${path}`)
        walk(path)
      } else recordHash(result, name, digest(path))
    }
  }
  walk(root)
  return result
}
const sourceExclusions = [".git", "node_modules", ".cache", "native/tend-shell/gen", "native/tend-shell/binaries",
  "apps/desktop/dist", "apps/mobile/dist", "apps/mobile/web/dist"] as const

export function sourceHashes(candidate: string): Hashes {
  const root = realpathSync(candidate)
  if (!statSync(root).isDirectory()) throw new Error(`Missing source directory: ${candidate}`)
  const result: Hashes = {}, directories = new Set<string>([""]), files = new Set<string>()
  const links: { name: string; path: string; target: string }[] = []
  const edges = new Map<string, string[]>()
  const excluded = (name: string) => name.split(sep).some(part => part === ".git" || part === "node_modules" || part === ".cache") ||
    sourceExclusions.some(prefix => name === prefix || name.startsWith(prefix + sep))
  const inside = (path: string) => {
    const name = relative(root, path)
    return name !== ".." && !name.startsWith(`..${sep}`) && !isAbsolute(name) ? name : null
  }
  const addEdge = (from: string, target: string) => {
    const children = edges.get(from) ?? []
    children.push(target)
    edges.set(from, children)
  }
  const walk = (directory: string) => {
    const parent = relative(root, directory)
    for (const entry of readdirSync(directory, { withFileTypes: true }).sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0)) {
      const path = join(directory, entry.name), name = relative(root, path)
      if (excluded(name)) continue
      if (entry.isSymbolicLink()) links.push({ name, path, target: readlinkSync(path) })
      else if (entry.isDirectory()) { directories.add(name); addEdge(parent, name); walk(path) }
      else { files.add(name); recordHash(result, name, digest(path)) }
    }
  }
  walk(root)
  for (const link of links) {
    const lexical = inside(resolve(dirname(link.path), link.target))
    let canonical: string
    try { canonical = realpathSync(link.path) } catch { throw new Error(`Unbound source symlink: ${link.path}`) }
    const target = inside(canonical)
    if (lexical === null || excluded(lexical) || target === null || excluded(target) ||
      (!directories.has(target) && !files.has(target))) throw new Error(`Unbound source symlink: ${link.path}`)
    const kind = directories.has(target) ? "directory" : "file"
    recordHash(result, link.name, createHash("sha256").update("source-symlink\0").update(link.target).update("\0")
      .update(target).update("\0").update(kind).digest("hex"))
    if (kind === "directory") addEdge(relative(root, dirname(link.path)), target)
  }
  const visited = new Set<string>(), active = new Set<string>()
  const checkCycles = (directory: string) => {
    if (active.has(directory)) throw new Error(`Directory symlink cycle in source: ${directory || "."}`)
    if (visited.has(directory)) return
    active.add(directory)
    for (const target of edges.get(directory) ?? []) checkCycles(target)
    active.delete(directory)
    visited.add(directory)
  }
  checkCycles("")
  return result
}

export function prepareBootstrap(run: string, origin: string) {
  if (!/^http:\/\/127\.0\.0\.1:[0-9]+$/.test(origin)) throw new Error("QA relay origin must be an explicit http://127.0.0.1:<port> loopback origin")
  const port = Number(origin.slice(origin.lastIndexOf(":") + 1))
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("QA relay origin must be an explicit loopback port")
  const source = join(run, "candidate/apps/mobile/bootstrap"), entry = join(source, "launcher.js")
  const literal = 'const RELAY_ORIGIN = "https://tend-relay.tend-relay.workers.dev";'
  const text = readFileSync(entry, "utf8")
  if (text.split(literal).length !== 2) throw new Error("Expected exactly one deployment relay-origin literal")
  const target = join(run, "qa-bootstrap")
  if (existsSync(target)) throw new Error("QA bootstrap already exists; prepare a fresh run")
  cpSync(source, target, { recursive: true, errorOnExist: true, force: false })
  writeFileSync(join(target, "launcher.js"), text.replace(literal, () => `const RELAY_ORIGIN = ${JSON.stringify(origin)};`))
  return { origin, original: treeHashes(source), prepared: treeHashes(target) }
}
const signingHashes = (run: string): Hashes => Object.fromEntries(["qa.entitlements", "qa-project.json"].map(name => [name, digest(join(run, name))]))
export function appInputs(run: string): AppInputs {
  return { source: sourceHashes(join(run, "candidate")), qaConfig: digest(join(run, "qa.tauri.json")), qaSigning: signingHashes(run),
    ...(existsSync(join(run, "qa-bootstrap")) ? { qaBootstrap: treeHashes(join(run, "qa-bootstrap")) } : {}),
    ...(existsSync(join(run, "qa-probe")) ? { qaProbe: treeHashes(join(run, "qa-probe")) } : {}) }
}
const qaEntitlements = (bundle: string) => {
  if (!/^dev\.tend\.qa\.[A-Za-z0-9-]+$/.test(bundle)) throw new Error("Expected a unique QA bundle identifier")
  return { "application-identifier": bundle, "keychain-access-groups": [bundle] }
}
export const qaSigning = (bundle: string): Signing => ({ identifier: bundle, signature: "adhoc", entitlements: qaEntitlements(bundle) })
export function prepareSigning(run: string, bundle: string, appearanceProbe?: string) {
  writeFileSync(join(run, "qa.entitlements"), encodePlist(qaEntitlements(bundle)))
  const settings = { CODE_SIGN_IDENTITY: "-", CODE_SIGN_STYLE: "Manual", CODE_SIGNING_ALLOWED: "YES", CODE_SIGNING_REQUIRED: "YES",
    DEVELOPMENT_TEAM: "", PROVISIONING_PROFILE: "", PROVISIONING_PROFILE_SPECIFIER: "", CODE_SIGN_ENTITLEMENTS: join(run, "qa.entitlements") }
  const target: { settings: { base: Record<string, string> }; sources?: { path: string; compilerFlags: string }[] } = {
    settings: { base: Object.fromEntries(Object.entries(settings).map(([key, value]) => [`${key}[sdk=iphonesimulator*]`, value])) },
  }
  if (appearanceProbe) {
    const probe = join(run, "qa-probe"); mkdirSync(probe)
    copyFileSync(appearanceProbe, join(probe, "AppearanceProbe.mm"))
    target.sources = [{ path: join(probe, "AppearanceProbe.mm"), compilerFlags: "-fobjc-arc" }]
  }
  persistJson(join(run, "qa-project.json"), { include: ["project.yml"], targets: { "tend-native_iOS": target } })
  return signingHashes(run)
}

async function collectAppearanceProbe(attempt: string, device: string, bundle: string, call: Call): Promise<Probe> {
  qaEntitlements(bundle); device = deviceId(device)
  const container = (await call(["xcrun", "simctl", "get_app_container", device, bundle, "data"], "appearance-container", { timeout: 10, capture: true })).stdout.trim()
  if (!isAbsolute(container) || !statSync(container).isDirectory()) throw new Error("Missing owned QA app data container")
  const data = readOwnedProbe(container)
  const rows = new TextDecoder("utf-8", { fatal: true }).decode(data).split(/\r\n|\n|\r/)
  if (rows.at(-1) === "") rows.pop()
  if (rows.length > 120) throw new Error("Too many appearance probe records")
  const native = ["screenStyle", "windowStyle", "windowOverride", "webViewStyle", "webViewOverride"]
  const keysAre = (value: unknown, keys: string[]): value is Record<string, unknown> =>
    value !== null && typeof value === "object" && !Array.isArray(value) && same(Object.keys(value).sort(), [...keys].sort())
  for (const line of rows) {
    if (Buffer.byteLength(line) > 4096) throw new Error("Oversized appearance probe row")
    const row: unknown = JSON.parse(line)
    if (!keysAre(row, [...native, "timestampMs", "status"]) && !keysAre(row, [...native, "timestampMs", "status", "page"])) throw new Error("Unexpected appearance probe fields")
    if (typeof row.timestampMs !== "number" || !Number.isSafeInteger(row.timestampMs) || row.timestampMs < 0 ||
      native.some(key => typeof row[key] !== "number" || ![0, 1, 2].includes(row[key] as number)) ||
      !["ok", "no-webview", "javascript-error"].includes(row.status as string)) throw new Error("Invalid appearance probe values")
    const page = row.page
    if (row.status === "ok") {
      if (!keysAre(page, ["matchesDark", "eventCount", "appearance", "surface"]) || typeof page.matchesDark !== "boolean" ||
        typeof page.eventCount !== "number" || !Number.isInteger(page.eventCount) || page.eventCount < 0 || page.eventCount > 1000000 ||
        ![null, "light", "dark", "system"].includes(page.appearance as string | null) ||
        (page.surface !== null && (typeof page.surface !== "string" || !/^(?:#[0-9a-fA-F]{3,8}|rgba?\([0-9.,% ]{1,64}\))$/.test(page.surface)))) {
        throw new Error("Invalid appearance probe page values")
      }
    } else if (Object.hasOwn(row, "page")) throw new Error("Unexpected appearance probe page")
  }
  const path = join(attempt, "appearance-probe.jsonl")
  writeFileSync(path, data, { flag: "wx", mode: 0o600 })
  return { path, sha256: digest(path), rows: rows.length, bytes: data.length, simulator: device, bundleIdentifier: bundle }
}

export function appBuildEnv(source: NodeJS.ProcessEnv) {
  const env = { ...source }
  for (const key of ["XCODE_XCCONFIG_FILE", "APPLE_DEVELOPMENT_TEAM", "IOS_CERTIFICATE", "IOS_CERTIFICATE_PASSWORD", "IOS_MOBILE_PROVISION",
    "APPLE_API_KEY", "APPLE_API_ISSUER", "APPLE_API_KEY_PATH"]) delete env[key]
  return env
}
async function appSigning(run: string, manifest: Manifest, env: NodeJS.ProcessEnv, logs: string, command: Command, signal?: AbortSignal): Promise<Signing> {
  const app = appPath(manifest)
  const options = { cwd: run, env, timeout: 30, signal }
  await command(["codesign", "--verify", "--strict", app], { ...options, log: join(logs, "signature-verify.log") })
  const displayed = await command(["codesign", "--display", "--verbose=2", "--entitlements", "-", "--xml", app],
    { ...options, log: join(logs, "signature-identity.log"), capture: true })
  const xml = /(<\?xml[\s\S]*?<\/plist>)/.exec(displayed.stdout)?.[1]
  if (!xml) throw new Error("QA signing identity is missing entitlements")
  if (!same(decodePlist(xml), {})) throw new Error("Unexpected simulator signature entitlements")
  const lines = displayed.stdout.split(/\r?\n/)
  if (!lines.includes("Identifier=" + manifest.bundleIdentifier) || !lines.includes("Signature=adhoc") ||
    !lines.includes("TeamIdentifier=not set") || lines.includes("Info.plist=not bound")) throw new Error("Expected ad-hoc QA signing identity without a development team")
  const info = plist(join(app, "Info.plist"))
  if (typeof info.CFBundleExecutable !== "string") throw new Error("Missing QA executable")
  const output = await command(["xcrun", "otool", "-arch", "arm64", "-X", "-s", "__TEXT", "__entitlements", join(app, info.CFBundleExecutable)],
    { ...options, log: join(logs, "simulator-entitlements.log"), capture: true })
  const words: Buffer[] = []
  for (const line of output.stdout.trimEnd().split(/\r?\n/)) {
    if (!output.stdout) break
    const [address, ...fields] = line.trim().split(/\s+/)
    if (!/^[0-9a-fA-F]{16}$/.test(address!)) throw new Error("Malformed simulator signing entitlements")
    for (const word of fields) {
      if (!/^(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{2})$/.test(word)) throw new Error("Malformed simulator signing entitlements")
      words.push(Buffer.from(word, "hex").reverse())
    }
  }
  if (!words.length) throw new Error("Missing simulator signing entitlements")
  let bytes = Buffer.concat(words)
  while (bytes.at(-1) === 0) bytes = bytes.subarray(0, -1)
  const signing = qaSigning(manifest.bundleIdentifier)
  if (!same(decodePlist(bytes), signing.entitlements)) throw new Error("QA signing identity or keychain group mismatch")
  return signing
}

export function runnerInputs(run: string): Hashes {
  const runner = join(run, "runner")
  return Object.fromEntries([...readdirSync(runner).filter(name => name.endsWith(".swift")).sort(), "project.json"].map(name => [name, digest(join(runner, name))]))
}
function inside(run: string, path: string) {
  const name = relative(realpathSync(run), realpathSync(path))
  if (name === ".." || name.startsWith(".." + sep) || isAbsolute(name)) throw new Error("Artifact path leaves this QA run")
  return name
}
export function recordBuild(run: string, manifest: Manifest, name: "app" | "runner", inputs: AppInputs | Hashes, artifacts: string, binding: { signing?: Signing } = {}) {
  if (!same(name === "app" ? appInputs(run) : runnerInputs(run), inputs)) throw new Error(`${name} input drift during build`)
  const artifactRoot = inside(run, artifacts)
  ;(manifest.builds ??= {})[name] = { inputs, artifactRoot, artifacts: treeHashes(artifacts), ...binding }
}
export function verifyTestInputs(run: string, manifest: Manifest) {
  for (const [name, current] of [["app", appInputs(run)], ["runner", runnerInputs(run)]] as const) {
    const record = manifest.builds?.[name]
    if (!record) throw new Error(`Missing ${name} build binding; rerun its build stage`)
    if (!same(current, record.inputs)) throw new Error(`${name} input drift since build`)
    const artifacts = join(run, record.artifactRoot); inside(run, artifacts)
    if (!same(treeHashes(artifacts), record.artifacts)) throw new Error(`${name} artifact drift since build`)
  }
  const app = realpathSync(appPath(manifest))
  if (app !== realpathSync(join(run, manifest.builds!.app!.artifactRoot))) throw new Error("app path drift since build")
  const info = plist(join(app, "Info.plist"))
  if (!manifest.bundleIdentifier.startsWith("dev.tend.qa.") || info.CFBundleIdentifier !== manifest.bundleIdentifier) throw new Error("QA app identity drift")
  if (!same(info.CFBundleSupportedPlatforms, ["iPhoneSimulator"])) throw new Error("Expected an iOS simulator app")
  const signing = manifest.builds!.app!.signing
  if (!signing) throw new Error("Missing QA signing binding; rerun the app build stage")
  if (!same(signing, qaSigning(manifest.bundleIdentifier))) throw new Error("QA signing binding drift")
}

export function executionSpec(run: string, manifest: Manifest, attempt: string, options: { pairCode?: string; formFactor?: string; appearanceNonce?: string } = {}) {
  const products = join(run, "derived/Build/Products"), paths = readdirSync(products).filter(name => name.endsWith(".xctestrun"))
  if (paths.length !== 1) throw new Error("Expected exactly one generated xctestrun")
  const source = join(products, paths[0]!), testRun = plist(source)
  const version = object(testRun.__xctestrun_metadata__!).FormatVersion
  const targets = version === 1 ? Object.entries(testRun).filter(([key]) => key !== "__xctestrun_metadata__").map(([, value]) => object(value))
    : version === 2 ? array(testRun.TestConfigurations).flatMap(config => array(object(config).TestTargets).map(object)) : undefined
  if (!targets) throw new Error(`Unsupported xctestrun version: ${version}`)
  for (const target of targets) {
    target.UITargetAppPath = appPath(manifest)
    target.UITargetAppBundleIdentifier = manifest.bundleIdentifier
    target.UseUITargetAppProvidedByTests = false
    const dependencies = array(target.DependentProductPaths ??= [])
    if (!dependencies.includes(appPath(manifest))) dependencies.push(appPath(manifest))
    const environment = object(target.EnvironmentVariables ??= {})
    environment.TEND_QA_BUNDLE_ID = manifest.bundleIdentifier
    if (options.pairCode !== undefined) {
      environment.TEND_QA_PAIR_CODE = options.pairCode
      environment.TEND_QA_FORM_FACTOR = options.formFactor!
      environment.TEND_QA_APPEARANCE_NONCE = options.appearanceNonce!
    }
  }
  const expand = (value: Plist): Plist => {
    if (typeof value === "string") return value.replaceAll("__TESTROOT__", dirname(source))
    if (Array.isArray(value)) return value.map(expand)
    if (value && typeof value === "object" && !Buffer.isBuffer(value) && !(value instanceof Date)) return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, expand(item)]))
    return value
  }
  const path = join(attempt, "launcher.xctestrun")
  writeFileSync(path, encodePlist(expand(testRun)), { flag: "wx", mode: 0o600 })
  return path
}

export async function runNativeTest(run: string, manifest: Manifest, env: NodeJS.ProcessEnv, options: TestOptions = {}): Promise<Evidence> {
  const { command = execute, persist = persistJson, pairCode, formFactor, signal } = options
  if ((manifest.mode ?? "launcher") === "paired") {
    if (!pairCode || !/^[A-Z0-9 -]{6,32}$/.test(pairCode) || !["phone", "tablet"].includes(formFactor ?? "")) throw new Error("Paired test requires a fresh pairing code and phone/tablet form factor")
  } else if (pairCode !== undefined) throw new Error("Pairing needs a prepared paired runner")
  signal?.throwIfAborted()
  verifyTestInputs(run, manifest)
  const attempt = join(run, "attempt-" + uuid().slice(0, 8)); mkdirSync(attempt)
  await appSigning(run, manifest, env, attempt, command, signal)
  let cleaning = false
  const call: Call = (args, name, settings = {}) => command(args, { cwd: run, env, log: join(attempt, name + ".log"), signal: cleaning ? undefined : signal, ...settings })
  const version = (await call(["xcodebuild", "-version"], "xcode-version", { timeout: 30, capture: true })).stdout.trim()
  const evidence: Evidence = { status: "running", testStatus: "not-run", xcode: version,
    simulatorName: manifest.bundleIdentifier + "." + basename(attempt), xcresult: join(attempt, "launcher.xcresult"),
    builds: manifest.builds, deviceType: options.deviceType ?? manifest.deviceType, formFactor: formFactor ?? null }
  ;(manifest.attempts ??= []).push(evidence)
  let device: string | undefined, spec: string | undefined, stimulus: AppearanceStimulus | undefined, primary: unknown
  const cleanupErrors: CleanupError[] = []
  const cleanup = async (label: string, work: () => void | Promise<void>) => { try { await work() } catch (error) { cleanupErrors.push([label, error]) } }
  try {
    const created = await call(["xcrun", "simctl", "create", evidence.simulatorName, evidence.deviceType, manifest.runtime], "create", { timeout: 30, capture: true })
    device = deviceId(created.stdout.trim())
    evidence.simulator = device
    persist(join(run, "provenance.json"), manifest)
    verifyTestInputs(run, manifest)
    await appSigning(run, manifest, env, attempt, command, signal)
    spec = join(attempt, "launcher.xctestrun")
    const nonce = uuid()
    executionSpec(run, manifest, attempt, { pairCode, formFactor, appearanceNonce: nonce })
    if (manifest.mode === "paired") stimulus = new AppearanceStimulus(join(attempt, "test.log"), nonce, device, call)
    await call(["xcodebuild", "test-without-building", "-xctestrun", spec, "-destination", "platform=iOS Simulator,id=" + device,
      "-parallel-testing-enabled", "NO", "-resultBundlePath", join(attempt, "launcher.xcresult"), "-test-timeouts-enabled", "YES",
      "-default-test-execution-time-allowance", "90", "-maximum-test-execution-time-allowance", "90"], "test", { timeout: 300, observe: stimulus?.observe })
    evidence.testStatus = "passed"
  } catch (error) { primary = error; evidence.testStatus = "failed"; evidence.primaryError = message(error) }
  finally {
    // Cancellation closes work admission, while these bounded owners still finish cleanup.
    cleaning = true
    if (stimulus) {
      await cleanup("appearance stimulus", () => stimulus!.finish())
      evidence.appearanceStimulus = { applied: stimulus.applied, original: stimulus.original }
    }
    if (spec && pairCode !== undefined) await cleanup("pairing specification removal", () => rmSync(spec!, { force: true }))
    if (!device) await cleanup("creation reconciliation", async () => {
      const listing = await call(["xcrun", "simctl", "list", "devices", evidence.simulatorName, "-j"], "creation-reconcile", { timeout: 30, capture: true })
      const matches = devices(listing.stdout).filter(entry => entry.name === evidence.simulatorName)
      if (matches.length === 1) { device = deviceId(matches[0]!.udid); evidence.simulator = device }
      else if (matches.length) throw new Error("Ambiguous simulator creation; retained exact name for inspection")
    })
    if (device) {
      const owned = device, probe = manifest.builds!.app!.inputs.qaProbe
      if (probe || stimulus?.original !== null && stimulus?.original !== undefined) await cleanup("appearance device readiness", () => ensureOwnedBooted(owned, call))
      if (stimulus?.original !== null && stimulus?.original !== undefined) await cleanup("appearance restoration", async () => {
        await call(["xcrun", "simctl", "ui", owned, "appearance", stimulus!.original!], "appearance-restore", { timeout: 2 })
        if (await stimulus!.read("restored") !== stimulus!.original) throw new Error("appearance restoration readback mismatch")
        evidence.appearanceStimulus!.restored = stimulus!.original!
      })
      if (probe) await cleanup("appearance probe collection", async () => { evidence.appearanceProbe = await collectAppearanceProbe(attempt, owned, manifest.bundleIdentifier, call) })
      await cleanup("shutdown", async () => { evidence.shutdownExitCode = (await call(["xcrun", "simctl", "shutdown", owned], "shutdown", { timeout: 30, check: false })).returncode })
      await cleanup("list", async () => {
        const listing = await call(["xcrun", "simctl", "list", "devices", owned, "-j"], "shutdown-state", { timeout: 30, capture: true })
        const states = devices(listing.stdout).filter(entry => entry.udid.toUpperCase() === owned.toUpperCase()).map(entry => entry.state)
        evidence.shutdownState = states.length === 1 ? states[0] : "unknown"
        if (evidence.shutdownState !== "Shutdown") throw new Error("Owned simulator did not shut down")
      })
    }
    evidence.status = primary !== undefined || cleanupErrors.length ? "failed" : "passed"
    evidence.cleanupErrors = cleanupErrors.map(([label, error]) => `${label}: ${error}`)
    try { persist(join(run, "provenance.json"), manifest) }
    catch (error) {
      cleanupErrors.push(["manifest", error]); evidence.status = "failed"
      evidence.cleanupErrors = cleanupErrors.map(([label, error]) => `${label}: ${error}`)
      await cleanup("outcome", () => persist(join(attempt, "outcome.json"), evidence))
    }
  }
  if (primary !== undefined || cleanupErrors.length) throw new HarnessFailure(primary, cleanupErrors)
  return evidence
}

export async function runStage(stage: "app" | "runner" | "test", run: string, options: Pick<TestOptions, "command" | "deviceType" | "formFactor" | "signal"> = {}) {
  const manifestPath = join(run, "provenance.json"), manifest = json<Manifest>(manifestPath)
  const candidate = join(run, "candidate"), native = join(candidate, "native/tend-shell")
  let env: NodeJS.ProcessEnv = { ...process.env, DEVELOPER_DIR: "/Applications/Xcode.app/Contents/Developer", CARGO_TARGET_DIR: join(run, "cargo"), CARGO_NET_OFFLINE: "true" }
  delete env.APPLE_DEVELOPMENT_TEAM
  const command: Command = (args, settings) => (options.command ?? execute)(args, { ...settings, signal: options.signal })
  if (stage === "app") {
    env = appBuildEnv(env)
    const inputs = appInputs(run)
    if (!same(inputs.source, manifest.sourceSha256)) throw new Error("Prepared source drift before app build")
    if (inputs.qaConfig !== manifest.qaConfigSha256) throw new Error("Prepared QA config drift before app build; prepare a fresh run")
    if (!same(inputs.qaSigning, manifest.qaSigningSha256)) throw new Error("Prepared QA signing input drift before app build; prepare a fresh run")
    if (manifest.bootstrapFlavor && !same(inputs.qaBootstrap, manifest.bootstrapFlavor.prepared)) throw new Error("Prepared QA bootstrap drift before app build; prepare a fresh run")
    if (!same(inputs.qaProbe, manifest.qaProbeSha256)) throw new Error("Prepared QA probe input drift before app build; prepare a fresh run")
    const tauri = join(candidate, "node_modules/.bin/tauri")
    delete (manifest.builds ??= {}).app
    persistJson(manifestPath, manifest)
    const mobileDist = join(candidate, "apps/mobile/web/dist")
    rmSync(mobileDist, { recursive: true, force: true })
    await command(["bun", "run", "build:mobile"], { cwd: candidate, env, log: join(run, "app-mobile-build.log") })
    const builtDist = existsSync(mobileDist) ? lstatSync(mobileDist) : undefined
    const mobileIndex = join(mobileDist, "index.html")
    const builtIndex = builtDist?.isDirectory() && existsSync(mobileIndex) ? lstatSync(mobileIndex) : undefined
    if (!builtDist?.isDirectory() || builtDist.isSymbolicLink() || !builtIndex?.isFile() || builtIndex.size === 0) {
      throw new Error("build:mobile must produce a real nonempty mobile dist before native packaging")
    }
    if (!same(appInputs(run), inputs)) throw new Error("Prepared input drift during mobile web build")
    await command([tauri, "ios", "init", "--ci", "--skip-targets-install", "--config", join(run, "qa.tauri.json")], { cwd: native, env, log: join(run, "app-init.log") })
    await command(["bash", "-c", 'source "$1"; gen_patch_apple "$2" "$3"', "native-ui", join(candidate, "apps/mobile/gen-patch.sh"), join(native, "gen/apple"), native],
      { cwd: native, env, log: join(run, "app-patch.log") })
    const apple = join(native, "gen/apple")
    copyFileSync(join(run, "qa-project.json"), join(apple, "qa-project.json"))
    await command(["xcodegen", "generate", "--spec", "qa-project.json"], { cwd: apple, env, log: join(run, "app-signing-project.log") })
    await command([tauri, "ios", "build", "--debug", "--target", "aarch64-sim", "--ci", "--config", join(run, "qa.tauri.json")], { cwd: native, env, log: join(run, "app-build.log") })
    const products = join(native, "gen/apple/build/arm64-sim"), apps = readdirSync(products).filter(name => name.endsWith(".app"))
    if (apps.length !== 1) throw new Error(`Expected one fresh app, found ${apps.join(", ")}`)
    const app = join(products, apps[0]!), info = plist(join(app, "Info.plist"))
    if (info.CFBundleIdentifier !== manifest.bundleIdentifier) throw new Error("Built app identity does not match this QA run")
    if (!same(info.CFBundleSupportedPlatforms, ["iPhoneSimulator"])) throw new Error("Expected a simulator application")
    manifest.app = app
    const signing = await appSigning(run, manifest, env, run, command)
    recordBuild(run, manifest, "app", inputs, app, { signing })
    manifest.appSha256 = manifest.builds!.app!.artifacts
    manifest.executableSha256 = manifest.appSha256[String(info.CFBundleExecutable)]
    persistJson(manifestPath, manifest)
  } else if (stage === "runner") {
    const inputs = runnerInputs(run)
    delete (manifest.builds ??= {}).runner
    persistJson(manifestPath, manifest)
    await command(["xcodegen", "generate", "--spec", "project.json"], { cwd: join(run, "runner"), env, log: join(run, "runner-generate.log") })
    await command(["xcodebuild", "build-for-testing", "-project", "TendNativeSmoke.xcodeproj", "-scheme", "LauncherSmoke", "-destination", "generic/platform=iOS Simulator",
      "-derivedDataPath", join(run, "derived"), "-disableAutomaticPackageResolution"], { cwd: join(run, "runner"), env, log: join(run, "runner-build.log") })
    recordBuild(run, manifest, "runner", inputs, join(run, "derived/Build/Products"))
    persistJson(manifestPath, manifest)
  } else await runNativeTest(run, manifest, env, { ...options, pairCode: process.env.TEND_QA_PAIR_CODE })
}

async function main(signal: AbortSignal) {
  const { values, positionals } = parseArgs({ args: Bun.argv.slice(2), allowPositionals: true, options: {
    run: { type: "string" }, source: { type: "string" }, "appearance-probe": { type: "boolean" }, "relay-origin": { type: "string" },
    "form-factor": { type: "string" }, runtime: { type: "string", default: "com.apple.CoreSimulator.SimRuntime.iOS-26-5" },
    "device-type": { type: "string", default: "com.apple.CoreSimulator.SimDeviceType.iPad-Pro-11-inch-M5-16GB" }, help: { type: "boolean" },
  } })
  if (values.help) { console.log("Usage: bun run tooling/verification/native-ui/run.ts prepare|app|runner|test --run /private/tmp/<fresh-run> [--source <checkout>] [--appearance-probe] [--relay-origin <loopback-origin>] [--form-factor phone|tablet] [--runtime <id>] [--device-type <id>]"); return }
  const stage = positionals[0]
  if (positionals.length !== 1 || !["prepare", "app", "runner", "test"].includes(stage ?? "")) throw new Error("Expected prepare, app, runner or test stage")
  if (!values.run || !isAbsolute(values.run)) throw new Error("Use a fresh run directory below /private/tmp")
  const canonical = (path: string): string => existsSync(path) ? realpathSync(path) : join(canonical(dirname(path)), basename(path))
  const run = canonical(resolve(values.run))
  if (!run.startsWith("/private/tmp/") && !run.startsWith("/tmp/")) throw new Error("Use a fresh run directory below /private/tmp")
  if (values["form-factor"] && !["phone", "tablet"].includes(values["form-factor"])) throw new Error("Expected phone or tablet form factor")
  if (stage !== "prepare") {
    await withStageLock(run, () => runStage(stage as "app" | "runner" | "test", run, { signal,
      deviceType: values["form-factor"] ? values["device-type"] : undefined, formFactor: values["form-factor"] }))
    return
  }
  if (!values.source || existsSync(run)) throw new Error("prepare requires --source and a nonexistent --run directory")
  const source = realpathSync(values.source)
  if (!existsSync(join(source, "docs/rebuild-plan.md"))) throw new Error("source must be a Tend checkout")
  signal.throwIfAborted()
  mkdirSync(run, { recursive: true, mode: 0o700 })
  const candidate = join(run, "candidate")
  await execute(["rsync", "-a", "--exclude=.git", "--exclude=node_modules", "--exclude=.cache", "--exclude=gen", "--exclude=dist", "--exclude=binaries", source + "/", candidate],
    { cwd: source, env: process.env, log: join(run, "snapshot.log"), signal })
  symlinkSync(realpathSync(join(source, "node_modules")), join(candidate, "node_modules"))
  const bundle = "dev.tend.qa.r" + uuid().slice(0, 16)
  const signingInputs = prepareSigning(run, bundle, values["appearance-probe"] ? join(import.meta.dir, "AppearanceProbe.mm") : undefined)
  const manifest: Manifest = { source, bundleIdentifier: bundle, sourceSha256: sourceHashes(candidate), qaSigningSha256: signingInputs,
    runtime: values.runtime!, deviceType: values["device-type"]!, mode: values["relay-origin"] ? "paired" : "launcher",
    scope: values["relay-origin"] ? "native paired empty Home" : "native launcher smoke" }
  if (values["appearance-probe"]) manifest.qaProbeSha256 = treeHashes(join(run, "qa-probe"))
  const config: { identifier: string; productName: string; build?: { frontendDist: string } } = { identifier: bundle, productName: "Tend QA" }
  if (values["relay-origin"]) { manifest.bootstrapFlavor = prepareBootstrap(run, values["relay-origin"]); config.build = { frontendDist: join(run, "qa-bootstrap") } }
  persistJson(join(run, "qa.tauri.json"), config)
  manifest.qaConfigSha256 = digest(join(run, "qa.tauri.json"))
  persistJson(join(run, "provenance.json"), manifest)
  const runner = join(run, "runner"); mkdirSync(runner)
  const testSource = values["relay-origin"] ? "PairingSmoke.swift" : "LauncherSmoke.swift"
  copyFileSync(join(import.meta.dir, testSource), join(runner, testSource))
  persistJson(join(runner, "project.json"), { name: "TendNativeSmoke", options: { deploymentTarget: { iOS: "16.0" } },
    settings: { base: { CODE_SIGNING_ALLOWED: "NO", GENERATE_INFOPLIST_FILE: "YES", SWIFT_VERSION: "5.0" } },
    targets: { LauncherSmoke: { type: "bundle.ui-testing", platform: "iOS", sources: [testSource], settings: { base: { PRODUCT_BUNDLE_IDENTIFIER: bundle + ".tests" } } } },
    schemes: { LauncherSmoke: { build: { targets: { LauncherSmoke: "all" } }, test: { targets: ["LauncherSmoke"] } } } })
  console.log(join(run, "provenance.json"))
}

if (import.meta.main) {
  const abort = new AbortController()
  const cancelled = () => abort.abort(new Error("Native harness cancelled"))
  process.on("SIGTERM", cancelled); process.on("SIGINT", cancelled)
  try { await main(abort.signal) }
  catch (error) { console.error(message(error)); process.exitCode = 1 }
  finally { process.off("SIGTERM", cancelled); process.off("SIGINT", cancelled) }
}
