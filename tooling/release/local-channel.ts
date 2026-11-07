import { spawn } from "node:child_process"
import { closeSync, openSync } from "node:fs"
import { access, copyFile, lstat, mkdir, readdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises"
import { homedir } from "node:os"
import { dirname, join, resolve } from "node:path"
import { buildIdOf } from "../../packages/protocol/src/wire-vocabulary"
import { cargoProfileDirectory, reportedBuildDigest, type Command, type Environment } from "../build/build-id"
import { cutoverFloorRefusalAt } from "./cutover-floor"
import { bunVersionRefusal, MINIMUM_BUN_VERSION } from "../bun-version"
import { GATE_PASSES, GATE_RECEIPTS, receiptPath, SHARD_TARGETS, shardsTouchedBy, type Receipt, type ShardName, type ShardPasses } from "../test-shards"
import { compareToChannel, LOCAL_UPDATES_HOSTNAME, LOCAL_UPDATES_ORIGIN, LOCAL_UPDATES_PORT, MANIFEST_NAME, type Manifest, minisignPublicKey, UPDATE_CHANNELS, updaterAsset, verifyMinisign } from "./updater"

export type LocalChannelHost = Readonly<{
  root: string
  home: string
  uid: number
  platform: string
  environment: Environment
  which: (name: string, path: string) => string | undefined
  capture: (command: Command, environment: Environment) => Promise<string>
  probe: (command: Command, environment: Environment) => Promise<number>
  run: (command: Command, environment: Environment) => Promise<{ exitCode: number; output: string }>
  readText: (path: string) => Promise<string | undefined>
  readBytes: (path: string) => Promise<Buffer>
  isSymbolicLink: (path: string) => Promise<boolean>
  exists: (path: string) => Promise<boolean>
  list: (directory: string) => Promise<readonly string[]>
  writeAtomically: (path: string, text: string) => Promise<void>
  makeDirectory: (path: string) => Promise<void>
  copy: (from: string, to: string) => Promise<void>
  remove: (path: string) => Promise<void>
  now: () => Date
  sleep: (milliseconds: number) => Promise<void>
  log: (line: string) => void
  poke: (socket: string) => Promise<number | undefined>
  startDetached: (command: Command, environment: Environment, log: string) => Promise<void>
}>

export type UpdateCheck = "checking" | "already-checking" | "not-running" | "not-asked"

export type TestMode = "changed" | "full" | "untested"

export type LocalManifest = Omit<Manifest, "platforms"> & { commit: string; platforms: Pick<Manifest["platforms"], "darwin-aarch64"> }

export const LOCAL_UPDATES_LABEL = "dev.michiadas.tend.local-updates"
const SIGNING_VARIABLES = ["TAURI_SIGNING_PRIVATE_KEY", "TAURI_SIGNING_PRIVATE_KEY_PASSWORD"] as const
const LOOPBACK = new Set(["127.0.0.1", "::1"])
const LAUNCHCTL = "/bin/launchctl"
const UPDATE_CHECK_SOCKET = "update-check.sock"
const UPDATE_CHECK_PATH = "/native/update-check"

const updateCheckOf = (status: number | undefined): UpdateCheck =>
  status === undefined ? "not-running" : status === 202 ? "checking" : status === 503 ? "already-checking" : "not-asked"

export const devBuildConfig = () => ({
  bundle: { createUpdaterArtifacts: true },
  plugins: { updater: UPDATE_CHANNELS.dev },
})

export const testMode = (args: readonly string[]): TestMode => {
  const unknown = args.filter(argument => argument !== "--full" && argument !== "--untested")
  if (unknown.length > 0 || (args.includes("--full") && args.includes("--untested"))) {
    throw new Error("usage: bun run install:local [--full | --untested]")
  }
  if (args.includes("--full")) return "full"
  if (args.includes("--untested")) return "untested"
  return "changed"
}

const requireVariables = (host: LocalChannelHost, names: readonly string[]): void => {
  const missing = names.filter(name => !host.environment[name])
  if (missing.length > 0) throw new Error(`The release step needs ${missing.join(", ")} in the environment; run it through bun run install:local`)
}

export const resolveBun = async (host: LocalChannelHost): Promise<string> => {
  const path = host.environment.PATH
  if (!path) throw new Error("PATH is not set, so no bun can be resolved")
  const bun = host.which("bun", path)
  if (bun === undefined) throw new Error(`No bun on PATH; install bun ${MINIMUM_BUN_VERSION} or newer`)
  const version = (await host.capture([bun, "--version"], host.environment)).trim()
  if (bunVersionRefusal(version) !== undefined) {
    throw new Error(`${bun} is bun ${version}, older than ${MINIMUM_BUN_VERSION}; put a newer bun first on PATH, e.g. PATH="/opt/homebrew/bin:$PATH"`)
  }
  return bun
}

const childEnvironment = (host: LocalChannelHost, bun: string): Environment => ({
  ...Object.fromEntries(Object.entries(host.environment).filter(([name]) => name !== "CLAUDECODE")),
  PATH: `${dirname(bun)}:${host.environment.PATH}`,
})

export const mainCheckout = async (host: LocalChannelHost): Promise<string> =>
  dirname((await host.capture(["git", "rev-parse", "--path-format=absolute", "--git-common-dir"], host.environment)).trim())

export const updatesDirectory = async (host: LocalChannelHost): Promise<string> => join(await mainCheckout(host), ".cache/updates")

const readJson = async <T>(host: LocalChannelHost, path: string): Promise<T | undefined> => {
  const text = await host.readText(path)
  return text === undefined ? undefined : JSON.parse(text) as T
}

const isBaseline = (receipt: Receipt | undefined): receipt is Receipt =>
  receipt !== undefined && !receipt.untested &&
  (receipt.selectedBy === "changes" || SHARD_TARGETS.every(shard => receipt.shards.includes(shard)))

const lastBaseline = async (host: LocalChannelHost): Promise<Receipt | undefined> => {
  const directory = join(host.root, GATE_RECEIPTS)
  const receipts = await Promise.all((await host.list(directory))
    .filter(name => name.endsWith(".json"))
    .map(name => readJson<Receipt>(host, join(directory, name))))
  return receipts
    .filter(isBaseline)
    .sort((left, right) => left.at.localeCompare(right.at))
    .at(-1)
}

const lines = (text: string): string[] => text.split("\n").map(line => line.trim()).filter(line => line.length > 0)

const REFLOG_ENTRY = /^([0-9a-f]+) HEAD@\{(\d+)\}$/

const commitHeadHeldAt = async (host: LocalChannelHost, at: string): Promise<string | undefined> => {
  const cutoff = Math.floor(Date.parse(at) / 1000)
  const entries = lines(await host.capture(["git", "reflog", "show", "--date=unix", "--format=%H %gd", "HEAD"], host.environment))
    .map(line => REFLOG_ENTRY.exec(line))
    .filter((entry): entry is RegExpExecArray => entry !== null)
  return entries.find(entry => Number(entry[2]) < cutoff)?.[1]
}

const shardsChangedSince = async (host: LocalChannelHost, at: string): Promise<readonly ShardName[] | undefined> => {
  const commit = await commitHeadHeldAt(host, at)
  if (commit === undefined) return undefined
  const changed = [
    ...lines(await host.capture(["git", "diff", "--name-only", "--no-renames", commit], host.environment)),
    ...lines(await host.capture(["git", "ls-files", "--others", "--exclude-standard"], host.environment)),
  ]
  return shardsTouchedBy(changed)
}

const passesSince = async (host: LocalChannelHost, after: string | undefined): Promise<ShardPasses[]> => {
  const directory = join(host.root, GATE_PASSES)
  const passes = await Promise.all((await host.list(directory))
    .filter(name => name.endsWith(".json"))
    .map(name => readJson<ShardPasses>(host, join(directory, name))))
  return passes.filter((record): record is ShardPasses => record !== undefined && (after === undefined || record.at > after))
}

const reusablePasses = async (host: LocalChannelHost, after: string | undefined): Promise<ReadonlySet<ShardName>> => {
  const reusable = new Set<ShardName>()
  for (const record of await passesSince(host, after)) {
    const touched = await shardsChangedSince(host, record.at)
    if (touched === undefined) continue
    for (const shard of record.shards) if (!touched.includes(shard)) reusable.add(shard)
  }
  return reusable
}

const changedShards = async (host: LocalChannelHost): Promise<readonly ShardName[]> => {
  const receipt = await lastBaseline(host)
  const selected = (receipt === undefined ? undefined : await shardsChangedSince(host, receipt.at)) ?? SHARD_TARGETS
  const reusable = await reusablePasses(host, receipt?.at)
  const reused = selected.filter(shard => reusable.has(shard))
  if (reused.length > 0) {
    const [subject, owner] = reused.length === 1 ? ["it", "its"] : ["they", "their"]
    host.log(`Reusing ${reused.join(", ")}: ${subject} passed in a failed run since the last receipt, and no commit since then touches ${owner} roots`)
  }
  return selected.filter(shard => !reusable.has(shard))
}

export const receiptArguments = async (host: LocalChannelHost, mode: TestMode): Promise<readonly string[]> => {
  if (mode === "untested") return ["--untested"]
  return ["--selected-by-changes", ...(mode === "full" ? SHARD_TARGETS : await changedShards(host)), "gate"]
}

const runStep = async (host: LocalChannelHost, command: Command, environment: Environment): Promise<string> => {
  const { exitCode, output } = await host.run(command, environment)
  if (exitCode !== 0) throw new Error(`${command.slice(0, 4).join(" ")} exited with ${exitCode}; nothing was published`)
  return output
}

export const releaseLocal = async (host: LocalChannelHost, mode: TestMode): Promise<{ buildId: string; directory: string; check: UpdateCheck }> => {
  if (host.platform !== "darwin-arm64") throw new Error(`install:local publishes darwin-aarch64 only, and this is ${host.platform}`)
  requireVariables(host, mode === "untested" ? SIGNING_VARIABLES : ["TEND_CHROMIUM", ...SIGNING_VARIABLES])
  const bun = await resolveBun(host)
  const environment = childEnvironment(host, bun)
  const desktop = await readJson<{ version: string; identifier: string; plugins: { updater: { pubkey: string } } }>(host, join(host.root, "native/tend-shell/tauri.conf.json"))
  if (desktop === undefined) throw new Error(`${host.root} has no native/tend-shell/tauri.conf.json`)
  const version = desktop.version
  const directory = await updatesDirectory(host)
  const published = await readJson<LocalManifest>(host, join(directory, MANIFEST_NAME))
  if (published !== undefined && compareToChannel(published.version, version) >= 0) {
    throw new Error(`${published.version} is already published in ${join(directory, MANIFEST_NAME)} and this worktree is ${version}; bun run install:local bumps past it`)
  }
  const modules = join(host.root, "node_modules")
  if (await host.isSymbolicLink(modules)) {
    throw new Error(`${modules} is a link into another checkout, and bun install would change that checkout's dependencies; run bun install in ${host.root} first`)
  }
  await runStep(host, [bun, "install", "--frozen-lockfile"], environment)
  const commit = (await host.capture(["git", "rev-parse", "HEAD"], host.environment)).trim()
  const digest = (await host.capture([bun, "run", "tooling/build/build-id.ts", "digest"], environment)).trim()
  await runStep(host, [bun, "run", "tooling/test-shards.ts", "receipt", digest, ...await receiptArguments(host, mode)], environment)
  const buildArguments = ["--bundles", "app", "--config", JSON.stringify(devBuildConfig())]
  const output = await runStep(host, [bun, "run", "tooling/build/build-id.ts", "build", ...buildArguments], environment)
  const built = reportedBuildDigest(output)
  if (built === undefined) throw new Error("The build did not report its source digest; nothing was published")
  if (built !== digest) throw new Error(`The build carries ${built} but the tests ran on ${digest}; the tree changed while install:local ran, so nothing was published`)
  const receipt = await readJson<Receipt>(host, receiptPath(host.root, built))
  if (receipt === undefined || receipt.digest !== built || receipt.untested !== (mode === "untested")) {
    throw new Error(`${receiptPath(host.root, built)} is not the receipt this run wrote for ${built}; nothing was published`)
  }
  const bundle = join(cargoProfileDirectory(host.root, environment, buildArguments), "bundle/macos")
  const tarballs = (await host.list(bundle)).filter(name => name.endsWith(".app.tar.gz"))
  if (tarballs.length !== 1) throw new Error(`Expected one .app.tar.gz in ${bundle}; found ${tarballs.length}`)
  const tarball = join(bundle, tarballs[0]!)
  const signature = (await host.readText(`${tarball}.sig`))?.trim()
  if (signature === undefined) throw new Error(`${tarball}.sig is missing; the build signed no update artifact`)
  if (!verifyMinisign(await host.readBytes(tarball), signature, minisignPublicKey(desktop.plugins.updater.pubkey))) {
    throw new Error(`${tarball} does not verify against the updater key committed in tauri.conf.json; TAURI_SIGNING_PRIVATE_KEY is another key`)
  }
  const asset = updaterAsset("darwin-aarch64", version)
  await host.copy(tarball, join(directory, asset))
  await host.writeAtomically(join(directory, `${asset}.sig`), `${signature}\n`)
  const buildId = buildIdOf(version, built)
  const manifest: LocalManifest = {
    version,
    notes: mode === "untested" ? `${buildId} untested` : buildId,
    pub_date: host.now().toISOString(),
    commit,
    platforms: { "darwin-aarch64": { url: `${LOCAL_UPDATES_ORIGIN}/${asset}`, signature } },
  }
  await host.writeAtomically(join(directory, MANIFEST_NAME), JSON.stringify(manifest, null, 2) + "\n")
  const socket = join(host.home, "Library/Application Support", desktop.identifier, UPDATE_CHECK_SOCKET)
  return { buildId, directory, check: updateCheckOf(await host.poke(socket)) }
}

const CHECK_SENTENCES: Record<UpdateCheck, string> = {
  "checking": "Tend is checking for it now.",
  "already-checking": "Tend was already checking; it sees this build on its next check, within ten minutes.",
  "not-running": "Tend is not running; it checks when it starts and every ten minutes after.",
  "not-asked": "Tend did not take the request to check; it sees this build on its next check, within ten minutes.",
}

const SERVED_NAME = /^[A-Za-z0-9][A-Za-z0-9._+-]*$/
const PARTIAL = ".partial"

const servedName = (url: string): string | undefined => {
  try {
    const name = decodeURIComponent(new URL(url).pathname.slice(1))
    return SERVED_NAME.test(name) && !name.endsWith(PARTIAL) ? name : undefined
  } catch {
    return undefined
  }
}

export const serveUpdates = (directory: string, hostname: string, port: number) => {
  if (!LOOPBACK.has(hostname)) throw new Error(`The local update channel serves loopback only, not ${hostname}`)
  return Bun.serve({
    hostname,
    port,
    fetch: async (request) => {
      const name = servedName(request.url)
      if (name === undefined || (request.method !== "GET" && request.method !== "HEAD")) return new Response("Not found", { status: 404 })
      const path = join(directory, name)
      const info = await stat(path).catch(() => undefined)
      return info?.isFile() ? new Response(Bun.file(path)) : new Response("Not found", { status: 404 })
    },
  })
}

const xml = (text: string): string => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")

export const launchAgentDocument = (program: readonly string[], log: string): string => `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>${LOCAL_UPDATES_LABEL}</string>
  <key>ProgramArguments</key>
  <array>
${program.map(value => `    <string>${xml(value)}</string>`).join("\n")}
  </array>
  <key>RunAtLoad</key>
  <true/>
  <key>KeepAlive</key>
  <true/>
  <key>StandardOutPath</key>
  <string>${xml(log)}</string>
  <key>StandardErrorPath</key>
  <string>${xml(log)}</string>
</dict>
</plist>
`

const launchAgentPath = (host: LocalChannelHost): string => join(host.home, "Library/LaunchAgents", `${LOCAL_UPDATES_LABEL}.plist`)
const service = (host: LocalChannelHost): string => `gui/${host.uid}/${LOCAL_UPDATES_LABEL}`
const loaded = async (host: LocalChannelHost): Promise<boolean> => await host.probe([LAUNCHCTL, "print", service(host)], host.environment) === 0

const bootout = async (host: LocalChannelHost): Promise<void> => {
  await host.probe([LAUNCHCTL, "bootout", service(host)], host.environment)
  for (let attempt = 0; attempt < 50; attempt++) {
    if (!await loaded(host)) return
    await host.sleep(100)
  }
  throw new Error(`launchd still holds ${service(host)} five seconds after bootout`)
}

export const installLocalUpdates = async (host: LocalChannelHost): Promise<string> => {
  const bun = await resolveBun(host)
  const main = await mainCheckout(host)
  const script = join(main, "tooling/release/local-channel.ts")
  if (await host.readText(script) === undefined) throw new Error(`${script} does not exist; land this change on main and pull it in ${main} first`)
  const directory = join(main, ".cache/updates")
  const document = launchAgentDocument([bun, script, "serve", "--directory", directory], join(main, ".cache/local-updates.log"))
  const path = launchAgentPath(host)
  const url = `${LOCAL_UPDATES_ORIGIN}/${MANIFEST_NAME}`
  if (await host.readText(path) === document && await loaded(host)) return `Already serving ${directory} at ${url}`
  if (await loaded(host)) await bootout(host)
  await host.makeDirectory(directory)
  await host.writeAtomically(path, document)
  await host.capture([LAUNCHCTL, "bootstrap", `gui/${host.uid}`, path], host.environment)
  return `Serving ${directory} at ${url}`
}

export const uninstallLocalUpdates = async (host: LocalChannelHost): Promise<string> => {
  if (await loaded(host)) await bootout(host)
  await host.remove(launchAgentPath(host))
  return `Stopped serving local updates; removed ${launchAgentPath(host)}`
}

const ALPHA = /^0\.0\.1-alpha\.(\d+)$/
const DESKTOP_CONFIG = "native/tend-shell/tauri.conf.json"
const VERSION_PINS = [
  { path: DESKTOP_CONFIG, pattern: /^( {2}"version": ")[^"]+(")/m },
  { path: "native/tend-shell/Cargo.toml", pattern: /^(\[package\]\nname = "tend-native"\nversion = ")[^"]+(")/m },
  { path: "native/tend-shell/Cargo.lock", pattern: /^(name = "tend-native"\nversion = ")[^"]+(")/m },
  { path: "packages/protocol/src/wire-vocabulary.ts", pattern: /^(export const TEND_BUILD_VERSION = ")[^"]+(")/m },
] as const
const PLAYWRIGHT_CHROMIUMS = [
  "chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing",
  "chrome-mac/Chromium.app/Contents/MacOS/Chromium",
] as const

const alphaOf = (version: string, source: string): number => {
  const match = ALPHA.exec(version)
  if (match === null) throw new Error(`${source} holds version ${version}, not 0.0.1-alpha.N`)
  return Number(match[1])
}

export type ReleaseVersion = Readonly<{ version: string; bump: boolean }>

export const releaseVersion = (current: string, published: string | null, headSubject: string): ReleaseVersion => {
  const currentAlpha = alphaOf(current, DESKTOP_CONFIG)
  const publishedAlpha = published === null ? 0 : alphaOf(published, `.cache/updates/${MANIFEST_NAME}`)
  if (headSubject === `chore(release): ${current}` && currentAlpha > publishedAlpha) return { version: current, bump: false }
  return { version: `0.0.1-alpha.${Math.max(currentAlpha, publishedAlpha) + 1}`, bump: true }
}

export const bumpVersion = async (host: LocalChannelHost, version: string): Promise<void> => {
  const floorRefusal = await cutoverFloorRefusalAt(path => host.readText(join(host.root, path)), version)
  if (floorRefusal !== undefined) throw new Error(`${floorRefusal}; nothing was changed`)
  const bumped = await Promise.all(VERSION_PINS.map(async ({ path, pattern }) => {
    const text = await host.readText(join(host.root, path))
    if (text === undefined || !pattern.test(text)) throw new Error(`${path} has no version pin to bump; nothing was changed`)
    return { path, text: text.replace(pattern, `$1${version}$2`) }
  }))
  for (const { path, text } of bumped) await host.writeAtomically(join(host.root, path), text)
  await host.capture(["git", "commit", "--quiet", "-m", `chore(release): ${version}`, "--", ...VERSION_PINS.map(pin => pin.path)], host.environment)
}

export const signingEnvironment = async (host: LocalChannelHost): Promise<Environment> => {
  const key = host.environment.TAURI_SIGNING_PRIVATE_KEY
  const password = host.environment.TAURI_SIGNING_PRIVATE_KEY_PASSWORD
  if (key && password) return { TAURI_SIGNING_PRIVATE_KEY: key, TAURI_SIGNING_PRIVATE_KEY_PASSWORD: password }
  const read = async (path: string): Promise<string> => {
    const text = await host.readText(path)
    if (text === undefined) throw new Error(`${path} is missing; install:local signs the update with it`)
    return text
  }
  return {
    TAURI_SIGNING_PRIVATE_KEY: await read(join(host.home, ".tauri/tend.key")),
    TAURI_SIGNING_PRIVATE_KEY_PASSWORD: (await read(join(host.home, ".tauri/tend.key.password"))).replace(/\r?\n$/, ""),
  }
}

export const playwrightChromium = async (host: LocalChannelHost): Promise<string | undefined> => {
  const root = join(host.home, "Library/Caches/ms-playwright")
  const candidates = (await host.list(root))
    .map(name => /^chromium-(\d+)$/.exec(name))
    .filter((match): match is RegExpExecArray => match !== null)
    .sort((left, right) => Number(right[1]) - Number(left[1]))
    .flatMap(match => PLAYWRIGHT_CHROMIUMS.map(executable => join(root, match[0], executable)))
  for (const candidate of candidates) {
    if (await host.exists(candidate)) return candidate
  }
  return undefined
}

const modeArguments: Record<TestMode, readonly string[]> = { changed: [], full: ["--full"], untested: ["--untested"] }

export const installLocal = async (host: LocalChannelHost, mode: TestMode): Promise<{ version: string; log: string }> => {
  if (host.platform !== "darwin-arm64") throw new Error(`install:local publishes darwin-aarch64 only, and this is ${host.platform}`)
  const bun = await resolveBun(host)
  const git = async (args: readonly string[]): Promise<string> => (await host.capture(["git", ...args], host.environment)).trim()
  const main = await mainCheckout(host)
  if (main !== host.root) throw new Error(`install:local runs from the main checkout ${main}, not ${host.root}`)
  const branch = await git(["rev-parse", "--abbrev-ref", "HEAD"])
  if (branch !== "main") throw new Error(`install:local installs main, and ${host.root} is on ${branch}`)
  if (await git(["status", "--porcelain", "--untracked-files=no"]) !== "") throw new Error(`${host.root} has uncommitted changes to tracked files; commit or stash them first`)
  await git(["fetch", "--quiet", "origin"])
  const behind = Number(await git(["rev-list", "--count", "HEAD..origin/main"]))
  if (behind > 0) throw new Error(`main is ${behind} commits behind origin/main; pull first`)
  const signing = await signingEnvironment(host)
  const chromium = host.environment.TEND_CHROMIUM || await playwrightChromium(host)
  if (chromium === undefined && mode !== "untested") {
    throw new Error(`No Chromium for the tests: set TEND_CHROMIUM or install one under ${join(host.home, "Library/Caches/ms-playwright")} with bunx playwright install chromium`)
  }
  const desktop = await readJson<{ version: string }>(host, join(host.root, DESKTOP_CONFIG))
  if (desktop === undefined) throw new Error(`${host.root} has no ${DESKTOP_CONFIG}`)
  const published = await readJson<LocalManifest>(host, join(host.root, ".cache/updates", MANIFEST_NAME))
  const { version, bump } = releaseVersion(desktop.version, published?.version ?? null, await git(["log", "-1", "--format=%s"]))
  const floorRefusal = await cutoverFloorRefusalAt(path => host.readText(join(host.root, path)), version)
  if (floorRefusal !== undefined) throw new Error(`${floorRefusal}; nothing was changed`)
  if (bump) await bumpVersion(host, version)
  const log = join(host.root, ".cache/install", `${version}.log`)
  const environment: Environment = { ...host.environment, ...signing, ...(chromium === undefined ? {} : { TEND_CHROMIUM: chromium }) }
  await host.startDetached([bun, join(host.root, "tooling/release/local-channel.ts"), "publish", version, ...modeArguments[mode]], environment, log)
  return { version, log }
}

const messageOf = (error: unknown): string => error instanceof Error ? error.message : String(error)

const PUSH_ATTEMPTS = 5
const REFUSED_AS_BEHIND = /\[rejected\][^\n]*\((non-fast-forward|fetch first)\)/

export const pushMain = async (host: Pick<LocalChannelHost, "capture" | "environment">): Promise<{ pushed: true; built: string; missed: readonly string[] } | { conflicts: readonly string[] }> => {
  const git = (args: readonly string[]): Promise<string> => host.capture(["git", ...args], host.environment)
  const built = (await git(["rev-parse", "HEAD"])).trim()
  let rebased = false
  for (let attempt = 1; ; attempt += 1) {
    try {
      await git(["push", "--quiet", "origin", "main"])
      const missed = rebased ? lines(await git(["log", "--format=%s", `${built}..HEAD~1`])) : []
      return { pushed: true, built, missed }
    } catch (error) {
      if (attempt === PUSH_ATTEMPTS || !REFUSED_AS_BEHIND.test(messageOf(error))) throw error
    }
    await git(["fetch", "--quiet", "origin"])
    try {
      await git(["rebase", "--quiet", "origin/main"])
    } catch (error) {
      const conflicts = lines(await git(["diff", "--name-only", "--diff-filter=U"]))
      if (conflicts.length === 0) throw error
      await git(["rebase", "--abort"])
      return { conflicts }
    }
    await git(["-c", "trailer.ifExists=replace", "commit", "--amend", "--quiet", "--no-edit", "--trailer", `Built-From: ${built}`])
    rebased = true
  }
}

const missedSentence = (built: string, missed: readonly string[]): string => {
  if (missed.length === 0) return ""
  const landed = missed.length === 1 ? "1 commit that landed meanwhile is" : `${missed.length} commits that landed meanwhile are`
  return ` Built from ${built.slice(0, 12)}; ${landed} not in this build: ${missed.join("; ")}.`
}

const finishInstall = async (host: LocalChannelHost, version: string, mode: TestMode): Promise<{ installed: boolean; line: string }> => {
  try {
    host.log(await installLocalUpdates(host))
    const { buildId, directory, check } = await releaseLocal(host, mode)
    host.log(`Published ${buildId} to ${directory}`)
    const tag = `v${version}`
    await host.capture(["git", "tag", tag], host.environment)
    await host.capture(["git", "push", "--quiet", "origin", `refs/tags/${tag}`], host.environment)
    const pushed = await pushMain(host).catch((error: unknown) => messageOf(error))
    if (typeof pushed === "string") {
      return { installed: true, line: `Published ${buildId}. ${CHECK_SENTENCES[check]} Pushing chore(release): ${version} to origin/main failed, so push it by hand; the build is tag ${tag}: ${pushed}` }
    }
    if ("conflicts" in pushed) {
      return { installed: true, line: `Published ${buildId}. ${CHECK_SENTENCES[check]} chore(release): ${version} conflicts with origin/main in ${pushed.conflicts.join(", ")}, so it stays local, as it was; the build is tag ${tag}.` }
    }
    return { installed: true, line: `Published ${buildId} and pushed chore(release): ${version} to origin/main. ${CHECK_SENTENCES[check]}${missedSentence(pushed.built, pushed.missed)}` }
  } catch (error) {
    return { installed: false, line: `${version} was not published: ${messageOf(error)}. The commit chore(release): ${version} stays local; bun run install:local tries it again.` }
  }
}

export const publishInstall = async (host: LocalChannelHost, version: string, mode: TestMode): Promise<boolean> => {
  const { installed, line } = await finishInstall(host, version, mode)
  host.log(line)
  await host.probe(["/usr/bin/osascript", "-e", `display notification "${line.replaceAll("\\", "/").replaceAll("\"", "'")}" with title "Tend install"`], host.environment)
  return installed
}

const capture = (root: string) => async (command: Command, environment: Environment): Promise<string> => {
  const child = Bun.spawn([...command], { cwd: root, env: environment, stdin: "ignore", stdout: "pipe", stderr: "pipe" })
  const [exitCode, stdout, stderr] = await Promise.all([child.exited, new Response(child.stdout).text(), new Response(child.stderr).text()])
  if (exitCode !== 0) throw new Error(`${command.join(" ")} exited with ${exitCode}: ${stderr.trim()}`)
  return stdout
}

export const processLocalChannelHost = (root: string): LocalChannelHost => ({
  root,
  home: homedir(),
  uid: process.getuid!(),
  platform: `${process.platform}-${process.arch}`,
  environment: Object.fromEntries(Object.entries(process.env).filter((entry): entry is [string, string] => entry[1] !== undefined)),
  which: (name, path) => Bun.which(name, { PATH: path }) ?? undefined,
  capture: capture(root),
  probe: (command, environment) =>
    Bun.spawn([...command], { cwd: root, env: environment, stdin: "ignore", stdout: "ignore", stderr: "ignore" }).exited,
  run: async (command, environment) => {
    const child = Bun.spawn([...command], { cwd: root, env: environment, stdin: "inherit", stdout: "pipe", stderr: "inherit" })
    const decoder = new TextDecoder()
    let output = ""
    for await (const chunk of child.stdout) {
      process.stdout.write(chunk)
      output += decoder.decode(chunk, { stream: true })
    }
    return { exitCode: await child.exited, output: output + decoder.decode() }
  },
  readText: async (path) => readFile(path, "utf8").catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return undefined
    throw error
  }),
  readBytes: (path) => readFile(path),
  isSymbolicLink: async (path) => (await lstat(path).catch(() => undefined))?.isSymbolicLink() ?? false,
  exists: async (path) => access(path).then(() => true, () => false),
  list: async (directory) => readdir(directory).catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return []
    throw error
  }),
  writeAtomically: async (path, text) => {
    await mkdir(dirname(path), { recursive: true })
    const partial = `${path}.${process.pid}${PARTIAL}`
    await writeFile(partial, text)
    await rename(partial, path)
  },
  makeDirectory: async (path) => { await mkdir(path, { recursive: true }) },
  copy: async (from, to) => {
    await mkdir(dirname(to), { recursive: true })
    const partial = `${to}.${process.pid}${PARTIAL}`
    await copyFile(from, partial)
    await rename(partial, to)
  },
  remove: (path) => rm(path, { force: true }),
  now: () => new Date(),
  sleep: (milliseconds) => Bun.sleep(milliseconds),
  log: (line) => console.log(line),
  poke: async (socket) => {
    try {
      return (await fetch(`http://localhost${UPDATE_CHECK_PATH}`, { method: "POST", unix: socket })).status
    } catch {
      return undefined
    }
  },
  startDetached: async (command, environment, log) => {
    await mkdir(dirname(log), { recursive: true })
    const output = openSync(log, "a")
    try {
      const child = spawn(command[0]!, command.slice(1), { cwd: root, env: environment, detached: true, stdio: ["ignore", output, output] })
      await new Promise<void>((started, failed) => {
        child.once("spawn", started)
        child.once("error", failed)
      })
      child.unref()
    } finally {
      closeSync(output)
    }
  },
})

if (import.meta.main) {
  const [verb, ...args] = process.argv.slice(2)
  const host = processLocalChannelHost(resolve(import.meta.dir, "../.."))
  if (verb === "install") {
    const { version, log } = await installLocal(host, testMode(args))
    host.log(`Installing ${version} in the background; follow ${log}`)
  } else if (verb === "publish" && args[0] !== undefined) {
    process.exitCode = await publishInstall(host, args[0], testMode(args.slice(1))) ? 0 : 1
  } else if (verb === "serve" && args.length === 1 && args[0] === "--uninstall") {
    host.log(await uninstallLocalUpdates(host))
  } else if (verb === "serve" && args.length === 2 && args[0] === "--directory") {
    const server = serveUpdates(args[1]!, LOCAL_UPDATES_HOSTNAME, LOCAL_UPDATES_PORT)
    host.log(`Serving ${args[1]} at ${server.url}`)
  } else {
    throw new Error("usage: bun run install:local [--full | --untested], or bun run tooling/release/local-channel.ts serve --uninstall")
  }
}
