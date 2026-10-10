import { copyFile, lstat, mkdir, readdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises"
import { homedir } from "node:os"
import { dirname, join, resolve } from "node:path"
import { buildIdOf } from "../../packages/protocol/src/wire-vocabulary"
import { cargoProfileDirectory, reportedBuildDigest } from "../build/build-id"
import { bunVersionRefusal, MINIMUM_BUN_VERSION } from "../bun-version"
import { receiptPath, SHARD_TARGETS, shardsTouchedBy, GATE_RECEIPTS, type Receipt, type TargetName } from "../test-shards"
import { compareToChannel, LOCAL_UPDATES_ORIGIN, MANIFEST_NAME, minisignPublicKey, UPDATE_CHANNELS, updaterAsset, verifyMinisign } from "./updater"

export type Command = readonly string[]
export type Environment = Readonly<Record<string, string>>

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
  list: (directory: string) => Promise<readonly string[]>
  writeAtomically: (path: string, text: string) => Promise<void>
  makeDirectory: (path: string) => Promise<void>
  copy: (from: string, to: string) => Promise<void>
  remove: (path: string) => Promise<void>
  now: () => Date
  sleep: (milliseconds: number) => Promise<void>
  log: (line: string) => void
  poke: (socket: string) => Promise<number | undefined>
}>

export type UpdateCheck = "checking" | "already-checking" | "not-running" | "not-asked"

export type TestMode = "changed" | "full" | "untested"

export type LocalManifest = {
  version: string
  notes: string
  pub_date: string
  platforms: { "darwin-aarch64": { url: string; signature: string } }
}

export const LOCAL_UPDATES_HOSTNAME = "127.0.0.1"
export const LOCAL_UPDATES_PORT = 5198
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
    throw new Error("usage: bun run release:local [--full | --untested]")
  }
  if (args.includes("--full")) return "full"
  if (args.includes("--untested")) return "untested"
  return "changed"
}

const requireVariables = (host: LocalChannelHost, names: readonly string[]): void => {
  const missing = names.filter(name => !host.environment[name])
  if (missing.length > 0) throw new Error(`release:local needs ${missing.join(", ")} in the environment; see docs/releases.md "Local channel"`)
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

const changedShards = async (host: LocalChannelHost): Promise<readonly TargetName[]> => {
  const receipt = await lastBaseline(host)
  if (receipt === undefined) return SHARD_TARGETS
  const commit = await commitHeadHeldAt(host, receipt.at)
  if (commit === undefined) return SHARD_TARGETS
  const changed = [
    ...lines(await host.capture(["git", "diff", "--name-only", "--no-renames", commit], host.environment)),
    ...lines(await host.capture(["git", "ls-files", "--others", "--exclude-standard"], host.environment)),
  ]
  return shardsTouchedBy(changed)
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
  if (host.platform !== "darwin-arm64") throw new Error(`release:local publishes darwin-aarch64 only, and this is ${host.platform}`)
  requireVariables(host, mode === "untested" ? SIGNING_VARIABLES : ["TEND_CHROMIUM", ...SIGNING_VARIABLES])
  const bun = await resolveBun(host)
  const environment = childEnvironment(host, bun)
  const desktop = await readJson<{ version: string; identifier: string; plugins: { updater: { pubkey: string } } }>(host, join(host.root, "native/tend-shell/tauri.conf.json"))
  if (desktop === undefined) throw new Error(`${host.root} has no native/tend-shell/tauri.conf.json`)
  const version = desktop.version
  const directory = await updatesDirectory(host)
  const published = await readJson<LocalManifest>(host, join(directory, MANIFEST_NAME))
  if (published !== undefined && compareToChannel(published.version, version) >= 0) {
    throw new Error(`${published.version} is already published in ${join(directory, MANIFEST_NAME)} and this worktree is ${version}; bump the version in Cargo.toml, tauri.conf.json and wire-vocabulary.ts past ${published.version}`)
  }
  const modules = join(host.root, "node_modules")
  if (await host.isSymbolicLink(modules)) {
    throw new Error(`${modules} is a link into another checkout, and bun install would change that checkout's dependencies; run bun install in ${host.root} first`)
  }
  await runStep(host, [bun, "install", "--frozen-lockfile"], environment)
  const digest = (await host.capture([bun, "run", "tooling/build/build-id.ts", "digest"], environment)).trim()
  await runStep(host, [bun, "run", "tooling/test-shards.ts", "receipt", digest, ...await receiptArguments(host, mode)], environment)
  const buildArguments = ["--bundles", "app", "--config", JSON.stringify(devBuildConfig())]
  const output = await runStep(host, [bun, "run", "tooling/build/build-id.ts", "build", ...buildArguments], environment)
  const built = reportedBuildDigest(output)
  if (built === undefined) throw new Error("The build did not report its source digest; nothing was published")
  if (built !== digest) throw new Error(`The build carries ${built} but the tests ran on ${digest}; the tree changed while release:local ran, so nothing was published`)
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
    notes: buildId,
    pub_date: host.now().toISOString(),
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
})

if (import.meta.main) {
  const [verb, ...args] = process.argv.slice(2)
  const host = processLocalChannelHost(resolve(import.meta.dir, "../.."))
  if (verb === "release") {
    const { buildId, directory, check } = await releaseLocal(host, testMode(args))
    host.log(`Published ${buildId} to ${directory}`)
    host.log(CHECK_SENTENCES[check])
  } else if (verb === "serve" && args.length === 1 && args[0] === "--install") {
    host.log(await installLocalUpdates(host))
  } else if (verb === "serve" && args.length === 1 && args[0] === "--uninstall") {
    host.log(await uninstallLocalUpdates(host))
  } else if (verb === "serve" && (args.length === 0 || (args.length === 2 && args[0] === "--directory"))) {
    const directory = args[1] ?? await updatesDirectory(host)
    const server = serveUpdates(directory, LOCAL_UPDATES_HOSTNAME, LOCAL_UPDATES_PORT)
    host.log(`Serving ${directory} at ${server.url}`)
  } else {
    throw new Error("usage: bun run tooling/release/local-channel.ts release [--full | --untested] | serve [--install | --uninstall | --directory <path>]")
  }
}
