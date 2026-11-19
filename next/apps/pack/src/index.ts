import { BuildId, BUILD_GRAMMAR } from "../../../packages/protocol/src/index"
import { succeeded, type Command, type Env, type Files, type Output, type Processes } from "../../../packages/world/src/index"

export type PackWorld = { readonly files: Files; readonly processes: Processes; readonly env: Env }

export type Asked = { readonly repo: string; readonly out: string; readonly bun: string; readonly dirty: boolean }

export type Compile = { readonly folder: string; readonly command: Command }

export type Copy = { readonly from: string; readonly to: string }

export type Plan = { readonly build: BuildId; readonly at: string; readonly compiles: readonly Compile[]; readonly copies: readonly Copy[] }

export type Planned = { readonly kind: "planned"; readonly plan: Plan } | { readonly kind: "refused"; readonly why: string }

export type Shipped = { readonly path: string; readonly bytes: number; readonly sha256: string }

export type Archive = Shipped & { readonly system: string }

export type Manifest = { readonly build: BuildId; readonly files: readonly Shipped[]; readonly archives: readonly Archive[] }

export type Failed = { readonly folder: string; readonly why: string }

export type Packed = { readonly kind: "packed"; readonly at: string; readonly manifest: Manifest; readonly failed: readonly Failed[] } | { readonly kind: "refused"; readonly why: string }

export const PROGRAM = "tend-daemon"

export const MANIFEST = "manifest.json"

const ENTRY = "next/apps/daemon/src/tend-daemon.ts"

export const ARCHIVE = ".tar.gz"

export const archiveName = (system: string): string => `${system}${ARCHIVE}`

const TARGETS = [
  { folder: "macos-arm64", target: "bun-darwin-arm64" },
  { folder: "linux-x64", target: "bun-linux-x64" },
] as const

const CODE_FOLDERS = ["roles", "tools"] as const

const HANDED_ON = ["PATH", "HOME", "TMPDIR"] as const

const TEST = /\.test\.ts$/

const DIRTY = "-dirty"

const textOf = (bytes: Uint8Array): string => new TextDecoder().decode(bytes).trim()

const wordsOf = (output: Output): string => {
  if (output.exit.kind === "not-started") return output.exit.why
  return textOf(output.stderr) || textOf(output.stdout) || `it ended with ${output.exit.kind === "code" ? `code ${output.exit.code}` : `signal ${output.exit.signal}`}`
}

const envOf = (env: Env): readonly (readonly [string, string])[] =>
  HANDED_ON.flatMap((name) => {
    const value = env.var(name)
    return value === null ? [] : [[name, value] as const]
  })

const filesUnder = async (files: Files, folder: string): Promise<readonly string[]> => {
  const found: string[] = []
  for (const path of await files.list(folder)) {
    const kind = (await files.kind(path)).kind
    if (kind === "folder") found.push(...(await filesUnder(files, path)))
    if (kind === "file" && !TEST.test(path)) found.push(path)
  }
  return found
}

export const SYSTEMS: readonly string[] = TARGETS.map(({ folder }) => folder)

const FIXED = "uid=0 gid=0 uname=root gname=root time=0.0"

const PLAIN = /^[A-Za-z0-9._/+-]$/

const mtreeName = (path: string): string =>
  [...new TextEncoder().encode(path)].map((byte) => {
    const char = String.fromCharCode(byte)
    return byte < 128 && PLAIN.test(char) ? char : `\\${byte.toString(8).padStart(3, "0")}`
  }).join("")

const foldersOf = (paths: readonly string[]): readonly string[] => {
  const folders = new Set<string>()
  for (const path of paths) {
    const parts = path.split("/")
    for (let at = 1; at < parts.length; at += 1) folders.add(parts.slice(0, at).join("/"))
  }
  return [...folders]
}

export const mtreeOf = (system: string, code: readonly string[]): Uint8Array => {
  const entries = [...foldersOf(code).map((path) => ({ path, folder: true })), ...code.map((path) => ({ path, folder: false }))].sort((one, other) => (one.path < other.path ? -1 : 1))
  const lines = [
    "#mtree",
    `./${PROGRAM} type=file mode=0755 ${FIXED} contents=${mtreeName(`${system}/${PROGRAM}`)}`,
    ...entries.map(({ path, folder }) => (folder ? `./${mtreeName(path)} type=dir mode=0755 ${FIXED}` : `./${mtreeName(path)} type=file mode=0644 ${FIXED} contents=${mtreeName(path)}`)),
  ]
  return new TextEncoder().encode(`${lines.join("\n")}\n`)
}

export const archiveCommand = (at: string, system: string, code: readonly string[]): Command => ({
  program: "tar",
  args: ["--format", "ustar", "--options", "gzip:!timestamp", "-czf", `${at}/${archiveName(system)}`, "@-"],
  cwd: at,
  env: [],
  stdin: mtreeOf(system, code),
})

const sha256Of = (bytes: Uint8Array): string => new Bun.CryptoHasher("sha256").update(bytes).digest("hex")

type Read<T> = { readonly kind: "read"; readonly value: T } | { readonly kind: "refused"; readonly why: string }

const gitIn = (processes: Processes, env: readonly (readonly [string, string])[], repo: string) => (args: readonly string[]): Promise<Output> =>
  processes.run({ program: "git", args, cwd: repo, env, stdin: new Uint8Array() }, null)

export const changedOf = async (processes: Processes, env: readonly (readonly [string, string])[], repo: string): Promise<Read<readonly string[]>> => {
  const status = await gitIn(processes, env, repo)(["status", "--porcelain", "--untracked-files=all", "--", "next"])
  if (!succeeded(status)) return { kind: "refused", why: `git status failed in ${repo}: ${wordsOf(status)}` }
  const changed = new TextDecoder()
    .decode(status.stdout)
    .split("\n")
    .filter((line) => line.trim() !== "")
    .map((line) => line.slice(3))
  return { kind: "read", value: changed }
}

export const headOf = async (processes: Processes, env: readonly (readonly [string, string])[], repo: string): Promise<Read<string>> => {
  const head = await gitIn(processes, env, repo)(["rev-parse", "--short", "HEAD"])
  if (!succeeded(head)) return { kind: "refused", why: `git rev-parse --short HEAD failed in ${repo}: ${wordsOf(head)}` }
  return { kind: "read", value: textOf(head.stdout) }
}

export const buildNamed = (head: string, dirty: boolean): { readonly kind: "named"; readonly build: BuildId } | { readonly kind: "refused"; readonly why: string } => {
  const named = BuildId.parse(`${head}${dirty ? DIRTY : ""}`)
  if (named.kind === "refused") return { kind: "refused", why: `${named.refusal.text} is not a build's name: ${BUILD_GRAMMAR}` }
  return { kind: "named", build: named.id }
}

export const planOf = async (world: PackWorld, asked: Asked): Promise<Planned> => {
  const env = envOf(world.env)
  const changed = await changedOf(world.processes, env, asked.repo)
  if (changed.kind === "refused") return changed
  if (changed.value.length > 0 && !asked.dirty) return { kind: "refused", why: `next/ has changes not committed (${changed.value.join(", ")}): commit them, or build with --dirty` }
  const head = await headOf(world.processes, env, asked.repo)
  if (head.kind === "refused") return head
  const named = buildNamed(head.value, asked.dirty)
  if (named.kind === "refused") return named
  const build = named.build
  const at = `${asked.out}/${build}`
  const compiles = TARGETS.map(({ folder, target }) => ({
    folder,
    command: {
      program: asked.bun,
      args: ["build", "--compile", `--target=${target}`, "--define", `TEND_BUILT_AS=${JSON.stringify(build)}`, "--outfile", `${at}/${folder}/${PROGRAM}`, `${asked.repo}/${ENTRY}`],
      cwd: asked.repo,
      env,
      stdin: new Uint8Array(),
    },
  }))
  const copies: Copy[] = []
  for (const folder of CODE_FOLDERS) {
    const from = `${asked.repo}/next/${folder}`
    for (const path of await filesUnder(world.files, from)) copies.push({ from: path, to: `${at}/code/${folder}${path.slice(from.length)}` })
  }
  return { kind: "planned", plan: { build, at, compiles, copies } }
}

const shippedOf = async (files: Files, at: string, path: string): Promise<Shipped> => {
  const bytes = await files.read(path)
  return { path: path.slice(at.length + 1), bytes: bytes.length, sha256: sha256Of(bytes) }
}

export const built = async (world: PackWorld, plan: Plan): Promise<Packed> => {
  const { build, at, compiles, copies } = plan
  await world.files.remove(at)
  await world.files.createDirAll(at)
  const written: string[] = []
  const compiled: string[] = []
  const failed: Failed[] = []
  for (const { folder, command } of compiles) {
    const output = await world.processes.run(command, null)
    if (succeeded(output)) {
      written.push(`${at}/${folder}/${PROGRAM}`)
      compiled.push(folder)
    } else failed.push({ folder, why: wordsOf(output) })
  }
  for (const copy of copies) {
    await world.files.writeAtomic(copy.to, await world.files.read(copy.from))
    written.push(copy.to)
  }
  const code = copies.map((copy) => copy.to.slice(at.length + 1))
  const archives: Archive[] = []
  for (const system of compiled) {
    const output = await world.processes.run({ ...archiveCommand(at, system, code), env: envOf(world.env) }, null)
    if (succeeded(output)) archives.push({ system, ...(await shippedOf(world.files, at, `${at}/${archiveName(system)}`)) })
    else failed.push({ folder: system, why: `its archive was not made: ${wordsOf(output)}` })
  }
  const shipped = await Promise.all(written.map((path) => shippedOf(world.files, at, path)))
  const manifest: Manifest = { build, files: shipped.sort((a, b) => a.path.localeCompare(b.path)), archives: archives.sort((a, b) => a.system.localeCompare(b.system)) }
  await world.files.writeAtomic(`${at}/${MANIFEST}`, new TextEncoder().encode(`${JSON.stringify(manifest, null, 2)}\n`))
  return { kind: "packed", at, manifest, failed }
}

export const pack = async (world: PackWorld, asked: Asked): Promise<Packed> => {
  const planned = await planOf(world, asked)
  return planned.kind === "refused" ? planned : built(world, planned.plan)
}
