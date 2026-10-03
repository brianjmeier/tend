import { readdir } from "node:fs/promises"
import { join, relative, sep } from "node:path"
import { bunVersionRefusal } from "./bun-version"

export { bunVersionRefusal, MINIMUM_BUN_VERSION } from "./bun-version"

export type TargetName = "core" | "stations" | "machines" | "ui" | "examples" | "gate"

const SHARD_DEFAULT_TEST_TIMEOUT_MS = 30_000

export const shards: Record<Exclude<TargetName, "gate">, { roots: readonly string[]; cwd?: string }> = {
  core: {
    roots: [
      "apps/daemon/", "apps/cli/", "apps/relay/", "apps/site/",
      "packages/protocol/", "packages/boards/", "packages/tend/",
      "tests/", "tooling/", "docs/", "poc/",
    ],
  },
  stations: { roots: ["apps/daemon/src/stations/"] },
  machines: { roots: ["apps/daemon/src/machines/"] },
  ui: {
    roots: ["packages/renderer/", "packages/kit/", "apps/desktop/", "apps/mobile/", "tooling/visual/"],
  },
  examples: { roots: ["examples/"], cwd: "examples" },
}

export const gateFiles: readonly string[] = [
  "tooling/verification/packaged-daemon.behavior.test.ts",
  "tooling/verification/runtime-resources.behavior.test.ts",
  "tooling/verification/fault-harness/real-socket.test.ts",
  "tooling/benchmarks/mobile-streaming-performance.test.ts",
  "apps/daemon/src/phone/phone-home-sidecar.test.ts",
]

export const SHARD_TARGETS: readonly Exclude<TargetName, "gate">[] = ["core", "stations", "machines", "ui", "examples"]
const TARGETS: readonly TargetName[] = [...SHARD_TARGETS, "gate"]
const SKIPPED_DIRECTORIES = new Set(["node_modules", ".git", ".cache", "dist", "target"])
const IGNORED_WORKTREES = new Set([".claude/worktrees", ".codex/worktrees"])
const GENERATED_STATION_SOURCES = "native/tend-shell/binaries/tend-station-sources"

export const isTestFile = (path: string): boolean =>
  /(?:[._](?:test|spec))\.[cm]?[jt]sx?$/.test(path) || /\.gate\.ts$/.test(path)

export const discoverTestFiles = async (root: string): Promise<string[]> => {
  const found: string[] = []
  const walk = async (directory: string): Promise<void> => {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const path = join(directory, entry.name)
      const relativePath = relative(root, path).split(sep).join("/")
      if (entry.isDirectory()) {
        if (!SKIPPED_DIRECTORIES.has(entry.name) && !IGNORED_WORKTREES.has(relativePath) &&
            relativePath !== GENERATED_STATION_SOURCES) await walk(path)
      } else if (entry.isFile() && isTestFile(entry.name)) {
        found.push(relativePath)
      }
    }
  }
  await walk(root)
  return found.sort()
}

export type Assignment = { targets: Record<TargetName, string[]>; unclaimed: string[]; missingGate: string[] }

export const assign = (files: readonly string[]): Assignment => {
  const targets: Record<TargetName, string[]> = { core: [], stations: [], machines: [], ui: [], examples: [], gate: [] }
  const unclaimed: string[] = []
  const gate = new Set(gateFiles)
  for (const file of files) {
    if (gate.has(file) || file.endsWith(".gate.ts")) { targets.gate.push(file); continue }
    let claimed: { name: TargetName; root: string } | undefined
    for (const name of SHARD_TARGETS) {
      for (const root of shards[name].roots) {
        if (file.startsWith(root) && (claimed === undefined || root.length > claimed.root.length)) claimed = { name, root }
      }
    }
    if (claimed === undefined) unclaimed.push(file)
    else targets[claimed.name].push(file)
  }
  const present = new Set(files)
  return { targets, unclaimed, missingGate: gateFiles.filter((file) => !present.has(file)) }
}

export type Summary = { pass: number; fail: number; skip: number; todo: number; error: number; tests: number; files: number }

const emptySummary = (): Summary => ({ pass: 0, fail: 0, skip: 0, todo: 0, error: 0, tests: 0, files: 0 })

export const parseSummary = (output: string): Summary => {
  const summary = emptySummary()
  for (const [, count, kind] of output.matchAll(/^ (\d+) (pass|fail|skip|todo|error)s?$/gm)) {
    summary[kind as "pass" | "fail" | "skip" | "todo" | "error"] = Number(count)
  }
  const ran = /^Ran (\d+) tests? across (\d+) files?\./m.exec(output)
  if (ran !== null) { summary.tests = Number(ran[1]); summary.files = Number(ran[2]) }
  return summary
}

export const mergeSummaries = (summaries: readonly Summary[]): Summary =>
  summaries.reduce((total, summary) => {
    for (const key of Object.keys(total) as (keyof Summary)[]) total[key] += summary[key]
    return total
  }, emptySummary())

export type ShardProcess = {
  stdout: ReadableStream<Uint8Array>
  stderr: ReadableStream<Uint8Array>
  exited: Promise<number>
}
export type Spawn = (options: { command: readonly string[]; cwd: string }) => ShardProcess

export type ShardResult = { name: TargetName; exitCode: number; seconds: number; summary: Summary }

export type RunOptions = {
  root: string
  targets: readonly TargetName[]
  files: Partial<Record<TargetName, readonly string[]>>
  spawn: Spawn
  now: () => number
  stdout: (line: string) => void
  stderr: (line: string) => void
}

const forward = async (stream: ReadableStream<Uint8Array>, write: (line: string) => void, collect: string[]): Promise<void> => {
  const decoder = new TextDecoder()
  let pending = ""
  for await (const chunk of stream) {
    pending += decoder.decode(chunk, { stream: true })
    const lines = pending.split("\n")
    pending = lines.pop() ?? ""
    for (const line of lines) { collect.push(line); write(line) }
  }
  pending += decoder.decode()
  if (pending.length > 0) { collect.push(pending); write(pending) }
}

export type RunOutcome = {
  results: ShardResult[]
  exitCode: number
  empty: TargetName[]
}

export const runShards = async (options: RunOptions): Promise<RunOutcome> => {
  const planned = options.targets.map((name) => {
    const cwd = name === "gate" ? undefined : shards[name].cwd
    const files = (options.files[name] ?? [])
      .filter((file) => cwd === undefined || file.startsWith(`${cwd}/`))
      .map((file) => `./${cwd === undefined ? file : file.slice(cwd.length + 1)}`)
    return { name, files, cwd: cwd === undefined ? options.root : join(options.root, cwd) }
  })
  const empty = planned.filter((target) => target.files.length === 0).map((target) => target.name)
  if (empty.length > 0) return { results: [], exitCode: 2, empty }
  const results = await Promise.all(planned.map(async ({ name, files, cwd }): Promise<ShardResult> => {
    const started = options.now()
    const timeout = name === "gate" ? [] : [`--timeout=${SHARD_DEFAULT_TEST_TIMEOUT_MS}`]
    const child = options.spawn({ command: [process.execPath, "test", ...timeout, ...files], cwd })
    const output: string[] = []
    const [exitCode] = await Promise.all([
      child.exited,
      forward(child.stdout, (line) => options.stdout(`[${name}] ${line}`), output),
      forward(child.stderr, (line) => options.stderr(`[${name}] ${line}`), output),
    ])
    return { name, exitCode, seconds: (options.now() - started) / 1000, summary: parseSummary(output.join("\n")) }
  }))
  return { results, exitCode: results.some((result) => result.exitCode !== 0) ? 1 : 0, empty: [] }
}

export const formatResults = (results: readonly ShardResult[]): string => {
  const rows = results.map((result) => [result.name, ...cells(result.summary), `${result.seconds.toFixed(1)}s`, result.exitCode === 0 ? "ok" : `exit ${result.exitCode}`])
  const total = mergeSummaries(results.map((result) => result.summary))
  const wall = Math.max(0, ...results.map((result) => result.seconds))
  rows.push(["all", ...cells(total), `${wall.toFixed(1)}s`, results.every((result) => result.exitCode === 0) ? "ok" : "failed"])
  const header = ["shard", "pass", "fail", "skip", "todo", "error", "tests", "files", "wall", "exit"]
  const widths = header.map((_, column) => Math.max(header[column]!.length, ...rows.map((row) => row[column]!.length)))
  const line = (row: string[]) => row.map((cell, column) => column === 0 ? cell.padEnd(widths[column]!) : cell.padStart(widths[column]!)).join("  ")
  return [line(header), ...rows.map(line)].join("\n")
}

const cells = (summary: Summary): string[] =>
  [summary.pass, summary.fail, summary.skip, summary.todo, summary.error, summary.tests, summary.files].map(String)

export const bunSpawn: Spawn = ({ command, cwd }) => {
  const child = Bun.spawn([...command], { cwd, stdin: "ignore", stdout: "pipe", stderr: "pipe" })
  return { stdout: child.stdout, stderr: child.stderr, exited: child.exited }
}

if (import.meta.main) {
  const root = join(import.meta.dir, "..")
  const args = process.argv.slice(2)
  const list = args.includes("--list")
  const named = args.filter((argument): argument is TargetName => (TARGETS as readonly string[]).includes(argument))
  const unknown = args.filter((argument) => !argument.startsWith("--") && !named.includes(argument as TargetName))
  if (unknown.length > 0) {
    console.error(`unknown target ${unknown.join(", ")}; targets are ${TARGETS.join(", ")}`)
    process.exit(2)
  }
  const targets: readonly TargetName[] = named.length > 0 ? named : SHARD_TARGETS
  const files = await discoverTestFiles(root)
  const assignment = assign(files)
  if (assignment.unclaimed.length > 0 || assignment.missingGate.length > 0) {
    for (const file of assignment.unclaimed) console.error(`${file}: belongs to no shard and is not in the gate; add its root to a shard in tooling/test-shards.ts or name it in gateFiles`)
    for (const file of assignment.missingGate) console.error(`${file}: named in gateFiles but not in the tree; remove it from tooling/test-shards.ts`)
    process.exit(2)
  }
  if (list) {
    for (const name of TARGETS) {
      console.log(`${name} (${assignment.targets[name].length})`)
      for (const file of assignment.targets[name]) console.log(`  ${file}`)
    }
    process.exit(0)
  }
  const refusal = bunVersionRefusal(Bun.version)
  if (refusal !== undefined) {
    console.error(refusal)
    process.exit(2)
  }
  const { results, exitCode, empty } = await runShards({
    root,
    targets,
    files: assignment.targets,
    spawn: bunSpawn,
    now: () => performance.now(),
    stdout: (line) => console.log(line),
    stderr: (line) => console.error(line),
  })
  if (empty.length > 0) {
    for (const name of empty) console.error(`${name}: no test files; a target with nothing to run is refused, not passed`)
    process.exit(exitCode)
  }
  console.log("")
  console.log(formatResults(results))
  process.exit(exitCode)
}
