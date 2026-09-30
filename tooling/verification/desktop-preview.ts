import { createHash, randomBytes } from "node:crypto"
import { cp, lstat, mkdir, mkdtemp, open, readFile, realpath, rm, writeFile } from "node:fs/promises"
import { homedir } from "node:os"
import { dirname, isAbsolute, join, resolve } from "node:path"
import { verifyPackagedDaemon } from "./packaged-daemon"

const repository = resolve(import.meta.dir, "../..")
const previewBunVersion = "1.4.2"
const manifestName = "preview.json"
const ownerName = ".preview-owner.json"
export const artifactPaths = [
  "Contents/Info.plist", "Contents/MacOS/tend-native", "Contents/MacOS/tend-daemon", "Contents/MacOS/tend",
  "Contents/Resources/tend-bun-linux-x64.gz", "Contents/Resources/tend-daemon-linux-x64.mjs",
  "Contents/Resources/tend-linux-x64.artifact.json",
] as const

export const createPlan = (root: string, home: string, nonce: string) => {
  if (!isAbsolute(root) || resolve(root) !== root || !isAbsolute(home) || resolve(home) !== home || !/^[a-f0-9]{8}$/.test(nonce)) {
    throw new Error("Preview paths or identifier are invalid.")
  }
  const identifier = `dev.tend.qa.${nonce}`
  return {
    version: 2, profile: "debug", root, nonce, identifier,
    // Tauri app_config_dir/app_local_data_dir both use this macOS dirs location.
    appData: join(home, "Library/Application Support", identifier),
    stations: join(root, "stations"), stateHome: join(root, "state"), bundle: join(root, "Tend Preview.app"),
  } as const
}
type Plan = ReturnType<typeof createPlan>
type Manifest = Plan & { hashes?: Record<string, string>; legacyStateHome?: boolean }
type IdentifierReader = (plan: Plan) => string
const json = async (path: string): Promise<Record<string, unknown>> => {
  const value: unknown = JSON.parse(await readFile(path, "utf8"))
  if (value === null || typeof value !== "object" || Array.isArray(value)) throw new Error("Preview document is not an object.")
  return value as Record<string, unknown>
}
const writeJson = (path: string, value: unknown) => writeFile(path, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 })
const regular = async (path: string, directory = false) => {
  const info = await lstat(path)
  if (info.isSymbolicLink() || (directory ? !info.isDirectory() : !info.isFile()) || await realpath(path) !== path) {
    throw new Error(`Preview path is not an owned regular ${directory ? "directory" : "file"}: ${path}`)
  }
}
const privateDirectory = async (path: string) => {
  await regular(path, true)
  const info = await lstat(path)
  const uid = process.getuid?.()
  if (uid === undefined || info.uid !== uid || (info.mode & 0o777) !== 0o700) {
    throw new Error(`Preview path is not an owned private directory: ${path}`)
  }
}
const digest = async (path: string) => {
  await regular(path)
  return createHash("sha256").update(await readFile(path)).digest("hex")
}
const readPlan = async (root: string, home: string, allowLegacyStateHome = false): Promise<Manifest> => {
  await regular(root, true)
  await regular(join(root, manifestName))
  const value = await json(join(root, manifestName))
  if (typeof value.nonce !== "string") throw new Error("Preview nonce is missing.")
  const expected = createPlan(root, home, value.nonce)
  const legacyStateHome = value.version === 1 && value.stateHome === undefined
  if (legacyStateHome && !allowLegacyStateHome) {
    throw new Error("Preview manifest predates private XDG_STATE_HOME; it can only be cleaned up.")
  }
  for (const [key, answer] of Object.entries(expected)) {
    if (legacyStateHome && (key === "version" || key === "stateHome")) continue
    if (value[key] !== answer) throw new Error(`Preview manifest ${key} does not match its isolated debug build.`)
  }
  if (value.hashes === undefined) return { ...expected, legacyStateHome }
  if (value.hashes === null || typeof value.hashes !== "object" || Array.isArray(value.hashes)) throw new Error("Preview artifact hashes are invalid.")
  const hashes: Record<string, string> = {}
  for (const path of artifactPaths) {
    const hash = (value.hashes as Record<string, unknown>)[path]
    if (typeof hash !== "string" || !/^[a-f0-9]{64}$/.test(hash)) throw new Error("Preview artifact hash is missing.")
    hashes[path] = hash
  }
  return { ...expected, hashes, legacyStateHome }
}
const checkStateHome = async (plan: Plan) => {
  await privateDirectory(plan.root)
  await privateDirectory(plan.stateHome)
}
const checkOwner = async (plan: Plan) => {
  await regular(plan.appData, true)
  const path = join(plan.appData, ownerName)
  await regular(path)
  const owner = await json(path)
  if (owner.root !== plan.root || owner.identifier !== plan.identifier) throw new Error("Preview ownership does not match.")
}
const checkSettings = async (plan: Plan) => {
  await checkOwner(plan)
  await regular(plan.stations, true)
  const path = join(plan.appData, "settings.json")
  await regular(path)
  const settings = await json(path)
  if (settings.stationsDirectory !== plan.stations || (typeof settings.appearance !== "string" || !["light", "dark", "system"].includes(settings.appearance)) || Object.keys(settings).sort().join() !== "appearance,stationsDirectory") {
    throw new Error("Preview settings must name only the disposable stations and a valid appearance.")
  }
}

const refuseSymlinkAncestors = async (path: string) => {
  for (let current = path; ; current = dirname(current)) {
    try {
      if ((await lstat(current)).isSymbolicLink()) throw new Error("Preview app-data ancestors must not be symlinks.")
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error
    }
    if (dirname(current) === current) return
  }
}

export const seedPreview = async (plan: Plan) => {
  await privateDirectory(plan.root)
  await mkdir(plan.stateHome, { mode: 0o700 })
  await refuseSymlinkAncestors(dirname(plan.appData))
  await mkdir(dirname(plan.appData), { recursive: true })
  await regular(dirname(plan.appData), true)
  // Non-recursive creation refuses a pre-existing directory, including a symlink.
  await mkdir(plan.appData, { mode: 0o700 })
  await mkdir(plan.stations, { mode: 0o700 })
  await writeJson(join(plan.root, manifestName), plan)
  await writeJson(join(plan.appData, ownerName), { root: plan.root, identifier: plan.identifier })
  await writeJson(join(plan.appData, "settings.json"), { appearance: "system", stationsDirectory: plan.stations })
  await checkSettings(plan)
  await checkStateHome(plan)
}

export const buildCommands = (plan: Plan, repo: string, bun: string) => [
  { argv: [bun, "run", "build:mobile"], cwd: repo },
  { argv: [bun, "run", "build:sidecar"], cwd: repo },
  { argv: [bun, "run", "tauri", "build", "--debug", "--bundles", "app", "--config", join(plan.root, "tauri.preview.json"), "--", "--locked", "--offline"], cwd: repo },
]
export const buildEnvironment = (repo: string, bun: string, source: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv => {
  const environment: NodeJS.ProcessEnv = { ...source, PATH: `${dirname(bun)}:${source.PATH ?? ""}`, CARGO_TARGET_DIR: join(repo, ".cache/cargo"), CARGO_NET_OFFLINE: "true", CARGO_PROFILE_DEV_DEBUG_ASSERTIONS: "true" }
  delete environment.RUSTFLAGS
  delete environment.CARGO_ENCODED_RUSTFLAGS
  return environment
}

const bundleIdentifier = (plan: Plan): string => {
  const answer = Bun.spawnSync(["/usr/bin/plutil", "-extract", "CFBundleIdentifier", "raw", "-o", "-", join(plan.bundle, "Contents/Info.plist")])
  if (answer.exitCode !== 0) throw new Error("Preview bundle identifier could not be read.")
  return answer.stdout.toString().trim()
}
export const finishBuild = async (plan: Plan, readIdentifier: IdentifierReader = bundleIdentifier) => {
  await regular(join(plan.bundle, "Contents/Info.plist"))
  if (readIdentifier(plan) !== plan.identifier) throw new Error("The built bundle identifier is not the preview identifier.")
  const hashes: Record<string, string> = {}
  for (const path of artifactPaths) hashes[path] = await digest(join(plan.bundle, path))
  await writeJson(join(plan.root, manifestName), { ...plan, hashes })
}
const alive = (pid: unknown): boolean => {
  if (typeof pid !== "number" || !Number.isSafeInteger(pid) || pid <= 0) throw new Error("Preview process ownership is invalid.")
  try { process.kill(pid, 0); return true } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ESRCH") return false
    return true
  }
}
const checkStopped = async (plan: Plan) => {
  for (const path of [join(plan.root, "process.json"), join(plan.root, "build-process.json"), join(plan.appData, "tend.sock.lock")]) {
    try { await lstat(path) } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") continue
      throw error
    }
    await regular(path)
    const owner = await json(path)
    if (alive(owner.pid)) throw new Error("A preview process is still running; quit it before starting or cleaning up.")
  }
}
export const prepareStart = async (root: string, home = homedir(), readIdentifier: IdentifierReader = bundleIdentifier, source: NodeJS.ProcessEnv = process.env) => {
  const plan = await readPlan(root, home)
  await checkSettings(plan)
  await checkStateHome(plan)
  await checkStopped(plan)
  if (Buffer.byteLength(join(plan.appData, "tend.sock")) >= 104) throw new Error("Preview socket path is too long for macOS.")
  await regular(join(plan.bundle, "Contents/Info.plist"))
  if (readIdentifier(plan) !== plan.identifier) throw new Error("Preview bundle identifier changed.")
  for (const path of artifactPaths) {
    if (plan.hashes?.[path] !== await digest(join(plan.bundle, path))) throw new Error("Preview artifacts no longer match the captured debug build.")
  }
  const environment: NodeJS.ProcessEnv = { ...source, XDG_STATE_HOME: plan.stateHome, TEND_ALLOW_SECOND_INSTANCE: "1", TEND_GATEWAY_BIND: "127.0.0.1", TEND_RELAY_URL: "ws://127.0.0.1:1" }
  return { argv: [join(plan.bundle, "Contents/MacOS/tend-native")], environment }
}
const withPreviewAdmission = async <T>(root: string, home: string, operation: (plan: Manifest) => Promise<T>, allowLegacyStateHome = false): Promise<T> => {
  const plan = await readPlan(root, home, allowLegacyStateHome)
  const path = join(root, "start.lock")
  const lock = await open(path, "wx", 0o600).catch(error => {
    if ((error as NodeJS.ErrnoException).code === "EEXIST") throw new Error("Preview start or cleanup is already in progress.")
    throw error
  })
  try {
    await lock.writeFile(JSON.stringify({ pid: process.pid }))
    return await operation(plan)
  } finally {
    await lock.close()
    await rm(path)
  }
}

export const cleanupPreview = async (root: string, home = homedir()) => withPreviewAdmission(root, home, async plan => {
  await checkOwner(plan)
  await checkStopped(plan)
  if (!plan.legacyStateHome) await checkStateHome(plan)
  if (!plan.legacyStateHome) await rm(plan.stateHome, { recursive: true })
  await rm(plan.appData, { recursive: true })
  await writeJson(join(root, "cleanup.json"), { appDataRemoved: plan.appData, stateHomeRemoved: plan.legacyStateHome ? null : plan.stateHome, at: new Date().toISOString() })
  // Preserve the staged app, fixture and build/run evidence. Never kill a PID.
}, true)

export const verifyPreviewRuntime = async (runtime: {
  platform: NodeJS.Platform
  version: string
  hasTerminal: boolean
  cache: string
}) => {
  if (runtime.platform !== "darwin" || runtime.version !== previewBunVersion || !runtime.hasTerminal) {
    throw new Error(`Use the reviewed macOS Bun ${previewBunVersion} executable with PTY support.`)
  }
  await regular(join(runtime.cache, `bun-linux-x64-baseline-v${previewBunVersion}`))
}

const build = async () => {
  const cache = process.env.BUN_INSTALL_CACHE_DIR ?? join(homedir(), ".bun/install/cache")
  await verifyPreviewRuntime({ platform: process.platform, version: Bun.version, hasTerminal: typeof Bun.Terminal === "function", cache })
  const root = await mkdtemp("/private/tmp/tend-preview-")
  const plan = createPlan(root, homedir(), randomBytes(4).toString("hex"))
  console.log(`Preview root: ${root}`)
  await seedPreview(plan)
  await writeJson(join(root, "build-process.json"), { pid: process.pid })
  await writeJson(join(root, "tauri.preview.json"), { identifier: plan.identifier, productName: "Tend Preview" })
  const environment = buildEnvironment(repository, process.execPath)
  const commands = buildCommands(plan, repository, process.execPath)
  await writeJson(join(root, "build.json"), { commands, debugAssertions: true, bun: Bun.version, started: new Date().toISOString() })
  for (const [index, command] of commands.entries()) {
    console.log(`Building preview: ${command.argv.slice(2).join(" ")}`)
    const child = Bun.spawn(command.argv, { cwd: command.cwd, env: environment, stdout: "pipe", stderr: "pipe" })
    const [code, output, errors] = await Promise.all([child.exited, new Response(child.stdout).text(), new Response(child.stderr).text()])
    await writeFile(join(root, `build-${index + 1}.log`), output + errors)
    if (code !== 0) throw new Error(`Preview build step ${index + 1} failed (${code}); see ${root}.`)
  }
  await cp(join(repository, ".cache/cargo/debug/bundle/macos/Tend Preview.app"), plan.bundle, { recursive: true, errorOnExist: true, force: false })
  await writeJson(join(root, "packaged-daemon.json"), await verifyPackagedDaemon(plan.bundle))
  await finishBuild(plan)
  console.log(`Build complete. Start only through: ${process.execPath} run tooling/verification/desktop-preview.ts start ${root}`)
}

type PreviewChild = {
  readonly pid: number
  readonly exited: Promise<number>
  readonly stdout: ReadableStream<Uint8Array>
  readonly stderr: ReadableStream<Uint8Array>
  kill(): void
}

export const startPreview = async (root: string, home = homedir(), ports: {
  readonly spawn?: (argv: string[], environment: NodeJS.ProcessEnv) => PreviewChild
  readonly record?: (path: string, value: unknown) => Promise<void>
  readonly readIdentifier?: IdentifierReader
} = {}): Promise<number> => withPreviewAdmission(root, home, async () => {
  const launch = await prepareStart(root, home, ports.readIdentifier)
  const child = ports.spawn?.(launch.argv, launch.environment) ?? Bun.spawn(launch.argv, { env: launch.environment, stdout: "pipe", stderr: "pipe" })
  // Begin draining both pipes immediately, even if recording ownership fails.
  const drain = Promise.allSettled([child.exited, new Response(child.stdout).text(), new Response(child.stderr).text()] as const)
  const record = { pid: child.pid, started: new Date().toISOString() }
  const runName = `launch-${Date.now()}-${child.pid}`
  const recordOwnership = ports.record ?? writeJson
  try {
    await recordOwnership(join(root, "process.json"), record)
    await recordOwnership(join(root, `${runName}.json`), record)
  } catch (failure) {
    const cleanupFailures: unknown[] = []
    try { child.kill() } catch (error) { cleanupFailures.push(error) }
    for (const outcome of await drain) {
      if (outcome.status === "rejected") cleanupFailures.push(outcome.reason)
    }
    if (cleanupFailures.length > 0) throw new AggregateError([failure, ...cleanupFailures], "Preview ownership recording and child cleanup failed.")
    throw failure
  }
  const [exit, output, errors] = await drain
  if (exit.status === "rejected") throw exit.reason
  if (output.status === "rejected") throw output.reason
  if (errors.status === "rejected") throw errors.reason
  await writeFile(join(root, `${runName}.log`), output.value + errors.value)
  return exit.value
})

if (import.meta.main) {
  const [command, root] = Bun.argv.slice(2)
  if (command === "build" && root === undefined) await build()
  else if (command === "start" && root !== undefined) {
    process.exitCode = await startPreview(root)
  } else if (command === "cleanup" && root !== undefined) await cleanupPreview(root)
  else throw new Error("Usage: desktop-preview.ts build | start <preview-root> | cleanup <preview-root>")
}
