import { createHash } from "node:crypto"
import { mkdtemp, readFile, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"

export type Command = readonly string[]
export type Environment = Readonly<Record<string, string>>

export type BuildIdHost = Readonly<{
  root: string
  bunVersion: string
  environment: Environment
  capture: (command: Command, environment: Environment) => Promise<string>
  readFile: (path: string) => Promise<Uint8Array>
  scratch: <T>(use: (directory: string) => Promise<T>) => Promise<T>
  spawn: (command: Command, environment: Environment) => Promise<number>
}>

const BUILD_OUTPUTS = [".cache", "dist", "binaries", ".scratch"] as const
const DIGEST_LENGTH = 12

export const buildMetadataDefine = (metadata: string | undefined): Record<string, string> => {
  if (metadata === undefined) return {}
  if (!new RegExp(`^[0-9a-f]{${DIGEST_LENGTH}}$`).test(metadata)) {
    throw new Error(`TEND_BUILD_METADATA must be the source digest tooling/build/build-id.ts writes, not ${JSON.stringify(metadata)}.`)
  }
  return { TEND_BUILD_METADATA: JSON.stringify(metadata) }
}

const sourceTree = (host: BuildIdHost): Promise<string> =>
  host.scratch(async (directory) => {
    const environment = { ...host.environment, GIT_INDEX_FILE: join(directory, "index") }
    await host.capture(
      ["git", "add", "--all", "--", ".", ...BUILD_OUTPUTS.map((output) => `:(exclude,glob)**/${output}/**`)],
      environment,
    )
    return (await host.capture(["git", "write-tree"], environment)).trim()
  })

export const sourceDigest = async (host: BuildIdHost): Promise<string> => {
  const tree = await sourceTree(host)
  const lockfile = await host.readFile(join(host.root, "bun.lock"))
  const rustc = (await host.capture(["rustc", "--version"], host.environment)).trim()
  return createHash("sha256")
    .update(`tree ${tree}\n`)
    .update(lockfile)
    .update(`\nbun ${host.bunVersion}\n${rustc}\n`)
    .digest("hex")
    .slice(0, DIGEST_LENGTH)
}

export const buildWithSourceDigest = async (host: BuildIdHost, tauriArguments: readonly string[]): Promise<string> => {
  const digest = await sourceDigest(host)
  const environment = { ...host.environment, TEND_BUILD_METADATA: digest }
  for (const command of [
    ["bun", "run", "build:mobile"],
    ["bun", "run", "build:sidecar"],
    ["bun", "run", "tauri", "build", ...tauriArguments],
  ]) {
    const exitCode = await host.spawn(command, environment)
    if (exitCode !== 0) throw new Error(`${command.join(" ")} exited with ${exitCode}`)
  }
  return digest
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
    console.log(`Tend build metadata ${await buildWithSourceDigest(host, rest)}`)
  } else if (verb === "digest") {
    console.log(await sourceDigest(host))
  } else {
    throw new Error("usage: bun run tooling/build/build-id.ts build [tauri build arguments…] | digest")
  }
}
