import { createHash } from "node:crypto"
import { rmSync } from "node:fs"
import { lstat, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { isSourceDigest, SOURCE_DIGEST_LENGTH } from "../../packages/protocol/src/wire-vocabulary"

export type Command = readonly string[]
export type Environment = Readonly<Record<string, string>>

export type BuildIdHost = Readonly<{
  root: string
  bunVersion: string
  environment: Environment
  capture: (command: Command, environment: Environment) => Promise<string>
  readFile: (path: string) => Promise<Uint8Array>
  exists: (path: string) => Promise<boolean>
  withTemporaryFile: <T>(path: string, text: string, use: () => Promise<T>) => Promise<T>
  filesUnder: (directory: string) => Promise<readonly string[]>
  scratch: <T>(use: (directory: string) => Promise<T>) => Promise<T>
  spawn: (command: Command, environment: Environment) => Promise<number>
}>

const BUILD_OUTPUTS = [".cache", "dist", "binaries", ".scratch"] as const
const SMOKE_MARKER = ".build-id-smoke"
const CONFIGURED_CARGO_TARGET = ".cache/cargo"

const argumentValue = (tauriArguments: readonly string[], flags: readonly string[]): string | undefined => {
  for (const [index, argument] of tauriArguments.entries()) {
    if (flags.includes(argument)) return tauriArguments[index + 1]
    const inline = flags.find((flag) => argument.startsWith(`${flag}=`))
    if (inline !== undefined) return argument.slice(inline.length + 1)
  }
  return undefined
}

export const cargoProfileDirectory = (root: string, environment: Environment, tauriArguments: readonly string[]): string => {
  const target = resolve(root, environment.CARGO_TARGET_DIR ?? environment.CARGO_BUILD_TARGET_DIR ?? CONFIGURED_CARGO_TARGET)
  const triple = argumentValue(tauriArguments, ["--target", "-t"])
  const profile = tauriArguments.includes("--debug") || tauriArguments.includes("-d") ? "debug" : "release"
  return join(target, ...(triple === undefined ? [] : [triple]), profile)
}

export const buildMetadataDefine = (metadata: string | undefined): Record<string, string> => {
  if (metadata === undefined) return {}
  if (!isSourceDigest(metadata)) {
    throw new Error(`TEND_BUILD_METADATA must be the source digest tooling/build/build-id.ts writes, not ${JSON.stringify(metadata)}.`)
  }
  return { TEND_BUILD_METADATA: JSON.stringify(metadata) }
}

export const SHELLS = ["stations", "gardens"] as const

export const shellDefine = (shell: string | undefined): Record<string, string> => {
  if (shell === undefined || shell === "stations") return {}
  if (shell !== "gardens") throw new Error(`TEND_SHELL is one of ${SHELLS.join(", ")}, not ${JSON.stringify(shell)}.`)
  return { TEND_SHELL: JSON.stringify(shell) }
}

const sourceTree = (host: BuildIdHost): Promise<string> =>
  host.scratch(async (directory) => {
    const environment = {
      ...Object.fromEntries(Object.entries(host.environment).filter(([name]) => !name.startsWith("GIT_"))),
      GIT_INDEX_FILE: join(directory, "index"),
    }
    await host.capture(
      ["git", "add", "--all", "--", ".", ...BUILD_OUTPUTS.map((output) => `:(exclude,glob)**/${output}/**`)],
      environment,
    )
    return (await host.capture(["git", "write-tree"], environment)).trim()
  })

const treeDigest = async (host: BuildIdHost): Promise<string> => {
  const tree = await sourceTree(host)
  const lockfile = await host.readFile(join(host.root, "bun.lock"))
  const rustc = (await host.capture(["rustc", "--version"], host.environment)).trim()
  return createHash("sha256")
    .update(`tree ${tree}\n`)
    .update(lockfile)
    .update(`\nbun ${host.bunVersion}\n${rustc}\n`)
    .digest("hex")
    .slice(0, SOURCE_DIGEST_LENGTH)
}

const BUILD_REPORT = "Tend build metadata "

export const reportedBuildDigest = (output: string): string | undefined =>
  output.split("\n").filter((line) => line.startsWith(BUILD_REPORT)).map((line) => line.slice(BUILD_REPORT.length)).filter(isSourceDigest).at(-1)

export const sourceDigest = async (host: BuildIdHost): Promise<string> => {
  const marker = join(host.root, SMOKE_MARKER)
  if (await host.exists(marker)) throw new Error(`${marker} is left from a smoke build that was killed; delete it, then build again`)
  return treeDigest(host)
}

const buildWith = async (host: BuildIdHost, tauriArguments: readonly string[], digest: string): Promise<void> => {
  const environment = { ...host.environment, TEND_BUILD_METADATA: digest }
  for (const command of [
    ["bun", "run", "build:mobile"],
    ["bun", "run", "build:sidecar"],
    ["bun", "run", "tauri", "build", ...tauriArguments],
  ]) {
    const exitCode = await host.spawn(command, environment)
    if (exitCode !== 0) throw new Error(`${command.join(" ")} exited with ${exitCode}`)
  }
}

export const buildWithSourceDigest = async (host: BuildIdHost, tauriArguments: readonly string[]): Promise<string> => {
  const digest = await sourceDigest(host)
  await buildWith(host, tauriArguments, digest)
  return digest
}

type Artifact = Readonly<{ name: string; paths: () => Promise<readonly string[]> }>

const builtArtifacts = async (host: BuildIdHost, tauriArguments: readonly string[]): Promise<readonly Artifact[]> => {
  const triple = (await host.capture(["rustc", "--print", "host-tuple"], host.environment)).trim()
  const binaries = join(host.root, "native/tend-shell/binaries")
  const file = (name: string, path: string): Artifact => ({ name, paths: async () => [path] })
  const bundle = (name: string): Artifact => ({
    name,
    paths: async () => (await host.filesUnder(join(host.root, name))).filter((path) => path.endsWith(".js")),
  })
  return [
    file("tend-daemon", join(binaries, `tend-daemon-${triple}`)),
    file("tend", join(binaries, `tend-${triple}`)),
    file("tend-daemon-linux-x64.mjs", join(binaries, "tend-daemon-linux-x64.mjs")),
    file("tend-native", join(cargoProfileDirectory(host.root, host.environment, tauriArguments), "tend-native")),
    bundle("apps/desktop/dist"),
    bundle("apps/mobile/web/dist"),
  ]
}

const digestsCarried = async (host: BuildIdHost, artifact: Artifact, digests: readonly string[]): Promise<readonly string[]> => {
  const contents = await Promise.all((await artifact.paths()).map((path) => host.readFile(path)))
  return digests.filter((digest) => contents.some((bytes) => Buffer.from(bytes).includes(digest)))
}

const carriedWords = (carried: readonly string[]): string =>
  carried.length === 0 ? "carries no build digest" : `carries ${carried.join(" and ")}`

export const smokeBuildIds = async (
  host: BuildIdHost,
  tauriArguments: readonly string[],
): Promise<{ first: string; second: string; artifacts: readonly string[] }> => {
  const artifacts = await builtArtifacts(host, tauriArguments)
  const read = (digests: readonly string[]) => Promise.all(artifacts.map((artifact) => digestsCarried(host, artifact, digests)))
  const first = await buildWithSourceDigest(host, tauriArguments)
  const firstCarried = await read([first])
  const second = await host.withTemporaryFile(join(host.root, SMOKE_MARKER), "1", async () => {
    const digest = await treeDigest(host)
    await buildWith(host, tauriArguments, digest)
    return digest
  })
  if (first === second) throw new Error(`A one-byte source change left the source digest at ${first}.`)
  const secondCarried = await read([first, second])
  const skewed = artifacts
    .map((artifact, index) => ({ name: artifact.name, before: firstCarried[index]!, after: secondCarried[index]! }))
    .filter(({ before, after }) => before.length !== 1 || after.length !== 1 || after[0] !== second)
    .map(({ name, before, after }) => `${name}: first build ${carriedWords(before)}, second build ${carriedWords(after)}`)
  if (skewed.length > 0) {
    throw new Error(`Builds ${first} and ${second} do not carry one id per build:\n${skewed.join("\n")}`)
  }
  return { first, second, artifacts: artifacts.map((artifact) => artifact.name) }
}

export const processBuildIdHost = (root: string): BuildIdHost => ({
  root,
  bunVersion: Bun.version,
  environment: Object.fromEntries(
    Object.entries(process.env).filter((entry): entry is [string, string] => entry[1] !== undefined),
  ),
  capture: async (command, environment) => {
    const child = Bun.spawn([...command], { cwd: root, env: environment, stdout: "pipe", stderr: "pipe" })
    const [exitCode, stdout, stderr] = await Promise.all([
      child.exited,
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
    ])
    if (exitCode !== 0) throw new Error(`${command.join(" ")} exited with ${exitCode}: ${stderr.trim()}`)
    return stdout
  },
  readFile: async (path) => new Uint8Array(await readFile(path)),
  exists: async (path) => (await lstat(path).catch(() => undefined)) !== undefined,
  withTemporaryFile: async (path, text, use) => {
    await writeFile(path, text)
    const interrupted = (signal: NodeJS.Signals) => {
      rmSync(path, { force: true })
      process.exit(signal === "SIGINT" ? 130 : 143)
    }
    process.once("SIGINT", interrupted)
    process.once("SIGTERM", interrupted)
    try {
      return await use()
    } finally {
      process.off("SIGINT", interrupted)
      process.off("SIGTERM", interrupted)
      await rm(path, { force: true })
    }
  },
  filesUnder: async (directory) =>
    (await readdir(directory, { recursive: true, withFileTypes: true }))
      .filter((entry) => entry.isFile())
      .map((entry) => join(entry.parentPath, entry.name)),
  scratch: async (use) => {
    const directory = await mkdtemp(join(tmpdir(), "tend-build-id-"))
    try {
      return await use(directory)
    } finally {
      await rm(directory, { recursive: true, force: true })
    }
  },
  spawn: async (command, environment) =>
    Bun.spawn([...command], { cwd: root, env: environment, stdin: "inherit", stdout: "inherit", stderr: "inherit" }).exited,
})

if (import.meta.main) {
  const [verb, ...rest] = process.argv.slice(2)
  const host = processBuildIdHost(resolve(import.meta.dir, "../.."))
  if (verb === "build") {
    console.log(`${BUILD_REPORT}${await buildWithSourceDigest(host, rest)}`)
  } else if (verb === "smoke") {
    const report = await smokeBuildIds(host, rest)
    console.log(`Builds ${report.first} and ${report.second}: each of ${report.artifacts.join(", ")} carries its own build's digest. They carry the digest of a tree with ${SMOKE_MARKER} in it, so run build again before installing them.`)
  } else if (verb === "digest") {
    console.log(await sourceDigest(host))
  } else {
    throw new Error("usage: bun run tooling/build/build-id.ts build [tauri build arguments…] | smoke [tauri build arguments…] | digest")
  }
}
