import { mkdir, mkdtemp, readdir, readFile, realpath, rename, rm, writeFile } from "node:fs/promises"
import { availableParallelism, loadavg } from "node:os"
import { dirname, join, relative, sep } from "node:path"
import { realTimers, type Timers } from "../packages/protocol/src/timers"
import { isSourceDigest } from "../packages/protocol/src/wire-vocabulary"
import { bunVersionRefusal } from "./bun-version"
import { fileSlotBook, machineSlots, processAlive, testSlotsDirectory, type SlotPriority, type TestSlots } from "./test-slots"

export { bunVersionRefusal, MINIMUM_BUN_VERSION } from "./bun-version"

export type TargetName = "core" | "stations" | "machines" | "ui" | "examples" | "gate"
export type ShardName = Exclude<TargetName, "gate">

const SHARD_DEFAULT_TEST_TIMEOUT_MS = 30_000
export const SHARD_SILENCE_MS = 10 * 60_000

export const shards: Record<ShardName, { roots: readonly string[]; cwd?: string }> = {
  core: {
    roots: [
      "apps/daemon/", "apps/cli/", "apps/relay/", "apps/site/",
      "packages/protocol/", "packages/boards/", "packages/tend/",
      "tests/", "tooling/", "docs/", "poc/", "next/",
    ],
  },
  stations: { roots: ["apps/daemon/src/stations/"] },
  machines: { roots: ["apps/daemon/src/machines/"] },
  ui: {
    roots: ["packages/renderer/", "packages/kit/", "packages/gardens/", "apps/desktop/", "apps/mobile/", "tooling/visual/"],
  },
  examples: { roots: ["examples/"], cwd: "examples" },
}

export type Isolation = { mode: "isolate" | "shared"; why: string }

export const isolation: Record<TargetName, Isolation> = {
  core: { mode: "isolate", why: "sharing a worker's globals, the Pi lease tests in core time out at 15s; isolated, core passes in 132s against 116s shared" },
  stations: { mode: "isolate", why: "station hosts load daemon code the way core does, and core does not survive sharing" },
  machines: { mode: "shared", why: "pure machine logic; 14s shared against 52s isolated at 4 workers" },
  ui: { mode: "shared", why: "reloading React and the renderer for every file costs 1.7x the CPU; 17s shared against 27s isolated at 4 workers" },
  examples: { mode: "isolate", why: "isolated is faster here: 72s against 85s shared at 4 workers" },
  gate: { mode: "isolate", why: "real sockets, browsers and packaged daemons; nothing may carry between them" },
}

const isolationFlag = (name: TargetName): string => isolation[name].mode === "shared" ? "--no-isolate" : "--isolate"

export const gateFiles: readonly string[] = [
  "tooling/verification/packaged-daemon.behavior.test.ts",
  "tooling/verification/runtime-resources.behavior.test.ts",
  "tooling/verification/fault-harness/real-socket.test.ts",
  "tooling/benchmarks/mobile-streaming-performance.test.ts",
  "apps/daemon/src/phone/phone-home-sidecar.test.ts",
  "examples/stations/brian/source-collection.test.ts",
]

export const SHARD_TARGETS: readonly ShardName[] = ["core", "stations", "machines", "ui", "examples"]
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

const claimingShard = (path: string): ShardName | undefined => {
  let claimed: { name: ShardName; root: string } | undefined
  for (const name of SHARD_TARGETS) {
    for (const root of shards[name].roots) {
      if (path.startsWith(root) && (claimed === undefined || root.length > claimed.root.length)) claimed = { name, root }
    }
  }
  return claimed?.name
}

export const shardsTouchedBy = (paths: readonly string[]): ShardName[] => {
  if (paths.some((path) => !path.includes("/"))) return [...SHARD_TARGETS]
  const touched = new Set(paths.map(claimingShard))
  return SHARD_TARGETS.filter((name) => touched.has(name))
}

export type Assignment = { targets: Record<TargetName, string[]>; unclaimed: string[]; missingGate: string[] }

export const assign = (files: readonly string[]): Assignment => {
  const targets: Record<TargetName, string[]> = { core: [], stations: [], machines: [], ui: [], examples: [], gate: [] }
  const unclaimed: string[] = []
  const gate = new Set(gateFiles)
  for (const file of files) {
    if (gate.has(file) || file.endsWith(".gate.ts")) { targets.gate.push(file); continue }
    const claimed = claimingShard(file)
    if (claimed === undefined) unclaimed.push(file)
    else targets[claimed].push(file)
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
  kill(): void
}
export type Spawn = (options: { command: readonly string[]; cwd: string; temporary: string }) => ShardProcess

export type ScratchDirectories = {
  create(name: TargetName): Promise<string>
  remove(path: string): Promise<void>
}

export type Failure = { file: string; test: string }

export type ShardResult = {
  name: TargetName
  exitCode: number
  seconds: number
  summary: Summary
  silent: boolean
  failures: Failure[]
  flaky: Failure[]
}

export type Durations = Readonly<Record<string, number>>

export type TimingsStore = {
  directory: string
  read(path: string): Promise<Durations>
  promote(from: string, to: string): Promise<void>
  discard(path: string): Promise<void>
}

export const TEST_TIMINGS = ".cache/test-timings"
export const timingsPaths = (directory: string, name: TargetName): { run: string; kept: string } =>
  ({ run: join(directory, `${name}.run.json`), kept: join(directory, `${name}.json`) })

export type RunOptions = {
  root: string
  targets: readonly TargetName[]
  files: Partial<Record<TargetName, readonly string[]>>
  spawn: Spawn
  now: () => number
  timers: Timers
  slots: TestSlots
  timings: TimingsStore
  scratch: ScratchDirectories
  stdout: (line: string) => void
  stderr: (line: string) => void
}

export type ShardRuntime = Omit<RunOptions, "targets" | "files">

export const MINIMUM_WORKERS = 2
export const UNMEASURED_FILE_MS = 1_000

export const expectedMs = (files: readonly string[], durations: Durations): number =>
  files.reduce((sum, file) => sum + (durations[file.replace(/^\.\//, "")] ?? UNMEASURED_FILE_MS), 0)

export const idleCores = (cores: number, load: number): number =>
  Math.max(MINIMUM_WORKERS, Math.ceil(cores / 2), cores - Math.round(load))

export const workersFor = (expected: readonly number[], cores: number): number[] => {
  const total = expected.reduce((sum, ms) => sum + ms, 0)
  const minimum = cores >= MINIMUM_WORKERS * expected.length ? MINIMUM_WORKERS : 1
  return expected.map((ms) => Math.max(minimum, Math.round(cores * ms / Math.max(total, 1))))
}

const forward = async (stream: ReadableStream<Uint8Array>, line: (text: string) => void): Promise<void> => {
  const decoder = new TextDecoder()
  let pending = ""
  for await (const chunk of stream) {
    pending += decoder.decode(chunk, { stream: true })
    const lines = pending.split("\n")
    pending = lines.pop() ?? ""
    for (const text of lines) line(text)
  }
  pending += decoder.decode()
  if (pending.length > 0) line(pending)
}

export const fileNamedBy = (line: string): string | undefined => {
  const named = line.endsWith(":") ? line.slice(0, -1) : ""
  return !/\s/.test(named) && isTestFile(named) ? named : undefined
}

const FAILED_TEST = /^\(fail\) (.*?)(?: \[[\d.]+m?s\])?$/
const CRASHED_WORKER = /^✗ (\S+) \((worker crashed: .*)\)$/
const UNHANDLED_ERROR = "# Unhandled error between tests"
const FAILURE_RECAP = /^\d+ tests? failed:$/

export const failuresIn = (lines: readonly string[]): Failure[] => {
  const failures: Failure[] = []
  let file: string | undefined
  for (const line of lines) {
    if (FAILURE_RECAP.test(line)) break
    file = fileNamedBy(line) ?? file
    const crashed = CRASHED_WORKER.exec(line)
    if (crashed !== null) { failures.push({ file: crashed[1]!, test: crashed[2]! }); continue }
    if (file === undefined) continue
    const failed = FAILED_TEST.exec(line)
    if (failed !== null) failures.push({ file, test: failed[1]! })
    else if (line === UNHANDLED_ERROR) failures.push({ file, test: "unhandled error between tests" })
  }
  return failures
}

const everyFailureNamed = (summary: Summary, failures: readonly Failure[], lines: readonly string[]): boolean =>
  failures.length > 0 && failures.length >= summary.fail && lines.some((line) => /^Ran \d+ tests? across \d+ files?\./.test(line))

export const silenceSentence = (lastFile: string | undefined): string =>
  `nothing printed for ${SHARD_SILENCE_MS / 60_000} minutes, longer than any test's own timeout; ` +
  (lastFile === undefined ? "Bun had not named a file yet" : `the file Bun named last, ${lastFile}, is hung outside its tests`) +
  ", so this shard is stopped and fails"

type Attempt = { exitCode: number; silent: boolean; output: string[]; seconds: number }

const attempt = async (options: RunOptions, name: TargetName, command: readonly string[], cwd: string): Promise<Attempt> => {
  const started = options.now()
  const temporary = await options.scratch.create(name)
  try {
    const ended = await attemptIn(options, name, command, cwd, temporary)
    return { ...ended, seconds: (options.now() - started) / 1000 }
  } finally {
    await options.scratch.remove(temporary)
  }
}

const attemptIn = async (options: RunOptions, name: TargetName, command: readonly string[], cwd: string, temporary: string): Promise<Omit<Attempt, "seconds">> => {
  const child = options.spawn({ command, cwd, temporary })
  const output: string[] = []
  const silence = Promise.withResolvers<void>()
  let lastFile: string | undefined
  let silent = false
  let quiet: unknown
  const listen = () => {
    options.timers.clearTimeout(quiet)
    quiet = options.timers.setTimeout(() => {
      silent = true
      options.stderr(`[${name}] ${silenceSentence(lastFile)}`)
      child.kill()
      silence.resolve()
    }, SHARD_SILENCE_MS)
  }
  const line = (write: (text: string) => void) => (text: string) => {
    output.push(text)
    lastFile = fileNamedBy(text) ?? lastFile
    listen()
    if (!text.startsWith("(pass) ")) write(`[${name}] ${text}`)
  }
  listen()
  const finished = Promise.all([child.exited, forward(child.stdout, line(options.stdout)), forward(child.stderr, line(options.stderr))])
  const exitCode = await Promise.race([finished.then(([code]) => code), silence.promise.then(() => child.exited)])
  options.timers.clearTimeout(quiet)
  return { exitCode: silent && exitCode === 0 ? 1 : exitCode, silent, output }
}

type FirstRun = { result: ShardResult; rerun: (() => Promise<ShardResult>) | undefined }

const runShard = async (options: RunOptions, name: TargetName, files: readonly string[], cwd: string, workers: number): Promise<FirstRun> => {
  const timings = timingsPaths(options.timings.directory, name)
  const base = [process.execPath, "test", ...(name === "gate" ? [] : [`--timeout=${SHARD_DEFAULT_TEST_TIMEOUT_MS}`]), `--parallel=${workers}`, isolationFlag(name)]
  const first = await attempt(options, name, [...base, `--timings=${timings.run}`, `--timings=${timings.kept}`, "--update-timings", ...files], cwd)
  const settleTimings = (passed: boolean): Promise<void> =>
    passed ? options.timings.promote(timings.run, timings.kept) : options.timings.discard(timings.run)
  const summary = parseSummary(first.output.join("\n"))
  const failures = failuresIn(first.output)
  const finish = (exitCode: number, seconds: number, remaining: Failure[], flaky: Failure[]): ShardResult =>
    ({ name, exitCode, seconds, summary, silent: first.silent, failures: remaining, flaky })
  const result = finish(first.exitCode, first.seconds, failures, [])
  if (first.exitCode === 0 || first.silent || !everyFailureNamed(summary, failures, first.output)) {
    await settleTimings(first.exitCode === 0)
    return { result, rerun: undefined }
  }
  const rerun = async (): Promise<ShardResult> => {
    const failed = [...new Set(failures.map((failure) => failure.file))].map((file) => `./${file}`)
    options.stderr(`[${name}] rerunning ${failed.length} failed ${failed.length === 1 ? "file" : "files"} once: ${failed.join(" ")}`)
    const second = await attempt(options, name, [...base, `--timings=${timings.kept}`, ...failed], cwd)
    await settleTimings(second.exitCode === 0)
    const seconds = first.seconds + second.seconds
    if (second.exitCode === 0) return finish(0, seconds, [], failures)
    return finish(second.exitCode, seconds, second.silent ? failures : failuresIn(second.output), [])
  }
  return { result, rerun }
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
  const expected = await Promise.all(planned.map(async ({ name, files }) =>
    expectedMs(files, await options.timings.read(timingsPaths(options.timings.directory, name).kept))))
  const grant = await options.slots.take()
  try {
    const workers = workersFor(expected, grant.cores)
    const firsts = await Promise.all(planned.map(({ name, files, cwd }, index) => runShard(options, name, files, cwd, workers[index]!)))
    const results = await Promise.all(firsts.map(({ result, rerun }) => rerun === undefined ? result : rerun()))
    return { results, exitCode: results.some((result) => result.exitCode !== 0) ? 1 : 0, empty: [] }
  } finally {
    await grant.release()
  }
}

export type ShardSelection = "changes" | "hand"
export type Receipt = { digest: string; at: string } & (
  | { untested: true; shards: readonly []; gate: false }
  | { untested: false; shards: readonly ShardName[]; gate: boolean; selectedBy: ShardSelection }
)
export type ReceiptPlan = { kind: "untested" } | { kind: "tested"; shards: readonly ShardName[]; gate: boolean; selectedBy: ShardSelection }
export type ReceiptOptions = Omit<RunOptions, "targets"> & {
  digest: string
  plan: ReceiptPlan
  clock: () => Date
  write: (path: string, text: string) => Promise<void>
}

export const GATE_RECEIPTS = ".cache/gate-receipts"
export const receiptPath = (root: string, digest: string): string => join(root, GATE_RECEIPTS, `${digest}.json`)

export type ShardPasses = { digest: string; at: string; shards: readonly ShardName[] }
export const GATE_PASSES = ".cache/gate-passes"
export const passesPath = (root: string, digest: string, at: Date): string => join(root, GATE_PASSES, `${digest}-${at.getTime()}.json`)

const isShard = (name: TargetName): name is ShardName => name !== "gate"

export const recordReceipt = async (options: ReceiptOptions): Promise<{ exitCode: number; results: ShardResult[] }> => {
  if (!isSourceDigest(options.digest)) throw new Error(`${JSON.stringify(options.digest)} is not a source digest; take it from tooling/build/build-id.ts digest`)
  if (options.plan.kind === "tested" && options.plan.shards.length === 0 && !options.plan.gate) {
    throw new Error("A tested receipt needs at least one shard or the gate; a receipt for nothing is --untested")
  }
  const started = options.clock()
  const startedAt = started.toISOString()
  const results: ShardResult[] = []
  const stages: readonly (readonly TargetName[])[] = options.plan.kind === "untested"
    ? []
    : [options.plan.shards, options.plan.gate ? ["gate" as const] : []].filter((stage) => stage.length > 0)
  for (const targets of stages) {
    const outcome = await runShards({ ...options, targets })
    results.push(...outcome.results)
    if (outcome.exitCode !== 0) {
      for (const name of outcome.empty) options.stderr(`${name}: no test files; a target with nothing to run is refused, not passed`)
      const passed = results.filter((result) => result.exitCode === 0).map((result) => result.name).filter(isShard)
      if (passed.length > 0) {
        const passes: ShardPasses = { digest: options.digest, at: startedAt, shards: passed }
        await options.write(passesPath(options.root, options.digest, started), JSON.stringify(passes, null, 2) + "\n")
      }
      return { exitCode: outcome.exitCode, results }
    }
  }
  const receipt: Receipt = options.plan.kind === "untested"
    ? { digest: options.digest, shards: [], gate: false, untested: true, at: startedAt }
    : { digest: options.digest, shards: options.plan.shards, gate: options.plan.gate, untested: false, selectedBy: options.plan.selectedBy, at: startedAt }
  await options.write(receiptPath(options.root, options.digest), JSON.stringify(receipt, null, 2) + "\n")
  return { exitCode: 0, results }
}

const writeAtomically = async (path: string, text: string): Promise<void> => {
  await mkdir(dirname(path), { recursive: true })
  const partial = `${path}.${process.pid}.partial`
  await writeFile(partial, text)
  await rename(partial, path)
}

const exitCell = (result: ShardResult): string => {
  if (result.silent) return "hung"
  if (result.exitCode !== 0) return `exit ${result.exitCode}`
  return result.flaky.length > 0 ? "ok, flaky" : "ok"
}

export const formatResults = (results: readonly ShardResult[]): string => {
  const rows = results.map((result) => [result.name, ...cells(result.summary), `${result.seconds.toFixed(1)}s`, exitCell(result)])
  const total = mergeSummaries(results.map((result) => result.summary))
  const wall = Math.max(0, ...results.map((result) => result.seconds))
  rows.push(["all", ...cells(total), `${wall.toFixed(1)}s`, results.every((result) => result.exitCode === 0) ? "ok" : "failed"])
  const header = ["shard", "pass", "fail", "skip", "todo", "error", "tests", "files", "wall", "exit"]
  const widths = header.map((_, column) => Math.max(header[column]!.length, ...rows.map((row) => row[column]!.length)))
  const line = (row: string[]) => row.map((cell, column) => column === 0 ? cell.padEnd(widths[column]!) : cell.padStart(widths[column]!)).join("  ")
  const named = (verdict: string, pick: (result: ShardResult) => readonly Failure[]) =>
    results.flatMap((result) => pick(result).map((failure) => `[${result.name}] ${verdict}: ${failure.file} > ${failure.test}`))
  const flaky = named("flaky, failed and then passed on its one rerun", (result) => result.flaky)
  const failed = named("failed", (result) => result.exitCode === 0 ? [] : result.failures)
  return [line(header), ...rows.map(line), ...(flaky.length + failed.length > 0 ? ["", ...flaky, ...failed] : [])].join("\n")
}

const cells = (summary: Summary): string[] =>
  [summary.pass, summary.fail, summary.skip, summary.todo, summary.error, summary.tests, summary.files].map(String)

const QUIET_REPORTER_SWITCHES = new Set(["CLAUDECODE", "AGENT", "REPL_ID"])

const signalUnlessGone = (target: number): void => {
  try {
    process.kill(target, "SIGKILL")
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ESRCH") throw error
  }
}

const descendantsOf = (pid: number): number[] => {
  const children = Bun.spawnSync(["pgrep", "-P", String(pid)]).stdout.toString().split("\n").filter(Boolean).map(Number)
  return children.flatMap((child) => [child, ...descendantsOf(child)])
}

const killTree = (pid: number): void => {
  const tree = [pid, ...descendantsOf(pid)]
  for (const member of tree) signalUnlessGone(-member)
  for (const member of tree) signalUnlessGone(member)
}

export const bunSpawn = (environment: Readonly<Record<string, string | undefined>>): Spawn => {
  const env = Object.fromEntries(Object.entries(environment).filter(([key]) => !QUIET_REPORTER_SWITCHES.has(key)))
  const live = new Set<number>()
  const stopAll = (signal: NodeJS.Signals) => () => {
    for (const pid of live) killTree(pid)
    process.exit(signal === "SIGINT" ? 130 : 143)
  }
  process.once("SIGINT", stopAll("SIGINT"))
  process.once("SIGTERM", stopAll("SIGTERM"))
  return ({ command, cwd, temporary }) => {
    const child = Bun.spawn([...command], { cwd, env: { ...env, TMPDIR: temporary }, detached: true, stdin: "ignore", stdout: "pipe", stderr: "pipe" })
    live.add(child.pid)
    void child.exited.then(() => live.delete(child.pid))
    return { stdout: child.stdout, stderr: child.stderr, exited: child.exited, kill: () => killTree(child.pid) }
  }
}

const missingIsFine = (error: NodeJS.ErrnoException): void => {
  if (error.code !== "ENOENT") throw error
}

const readDurations = async (path: string): Promise<Durations> => {
  const text = await readFile(path, "utf8").catch((error: NodeJS.ErrnoException) => {
    missingIsFine(error)
    return undefined
  })
  return text === undefined ? {} : (JSON.parse(text) as { files: Durations }).files
}

const fileTimings = (root: string): TimingsStore => ({
  directory: join(root, TEST_TIMINGS),
  read: readDurations,
  promote: (from, to) => rename(from, to).catch(missingIsFine),
  discard: (path) => rm(path, { force: true }),
})

const SCRATCH_ROOT = "/tmp"

const scratchDirectories: ScratchDirectories = {
  create: async (name) => realpath(await mkdtemp(join(SCRATCH_ROOT, `tend-tests-${name}-`))),
  remove: (path) => rm(path, { recursive: true, force: true }),
}

const loadAwareSlots = (slots: TestSlots, cores: number): TestSlots => ({
  take: async () => {
    const grant = await slots.take()
    return { cores: Math.min(grant.cores, idleCores(cores, loadavg()[0]!)), release: grant.release }
  },
})

export const machineRuntime = (root: string, priority: SlotPriority): ShardRuntime => ({
  root,
  spawn: bunSpawn(process.env),
  now: () => performance.now(),
  timers: realTimers,
  slots: loadAwareSlots(machineSlots({
    book: fileSlotBook({ directory: testSlotsDirectory(), pid: process.pid, alive: processAlive, timers: realTimers }),
    timers: realTimers,
    budget: availableParallelism(),
    priority,
    pid: process.pid,
    log: (line) => console.error(line),
  }), availableParallelism()),
  timings: fileTimings(root),
  scratch: scratchDirectories,
  stdout: (line) => console.log(line),
  stderr: (line) => console.error(line),
})

const receiptCommand = async (root: string, args: readonly string[]): Promise<number> => {
  const [digest, ...rest] = args
  const untested = rest.includes("--untested")
  const selectedByChanges = rest.includes("--selected-by-changes")
  const named = rest.filter((argument) => argument !== "--untested" && argument !== "--selected-by-changes")
  const unknown = named.filter((argument) => !(TARGETS as readonly string[]).includes(argument))
  if (digest === undefined || unknown.length > 0 || (untested && (named.length > 0 || selectedByChanges))) {
    console.error(`usage: bun run tooling/test-shards.ts receipt <digest> (--untested | [--selected-by-changes] [${TARGETS.join(" | ")}]…)`)
    return 2
  }
  const refusal = bunVersionRefusal(Bun.version)
  if (refusal !== undefined) {
    console.error(refusal)
    return 2
  }
  const assignment = assign(await discoverTestFiles(root))
  const plan: ReceiptPlan = untested
    ? { kind: "untested" }
    : { kind: "tested", shards: SHARD_TARGETS.filter((name) => named.includes(name)), gate: named.includes("gate"), selectedBy: selectedByChanges ? "changes" : "hand" }
  const { exitCode, results } = await recordReceipt({
    ...machineRuntime(root, "gate"),
    digest,
    plan,
    files: assignment.targets,
    clock: () => new Date(),
    write: writeAtomically,
  })
  if (results.length > 0) console.log(`\n${formatResults(results)}`)
  console.log(exitCode === 0 ? `Gate receipt ${receiptPath(root, digest)}` : "No gate receipt: the run failed")
  return exitCode
}

if (import.meta.main) {
  const root = join(import.meta.dir, "..")
  const args = process.argv.slice(2)
  if (args[0] === "receipt") process.exit(await receiptCommand(root, args.slice(1)))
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
  const { results, exitCode, empty } = await runShards({ ...machineRuntime(root, "builder"), targets, files: assignment.targets })
  if (empty.length > 0) {
    for (const name of empty) console.error(`${name}: no test files; a target with nothing to run is refused, not passed`)
    process.exit(exitCode)
  }
  console.log("")
  console.log(formatResults(results))
  process.exit(exitCode)
}
