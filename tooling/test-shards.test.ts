import { expect, test } from "bun:test"
import { mkdir, mkdtemp, readdir, readFile, rm, symlink, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { testClock } from "../packages/protocol/src/test-clock"
import {
  assign,
  bunSpawn,
  bunVersionRefusal,
  discoverTestFiles,
  fileNamedBy,
  formatResults,
  gateFiles,
  isTestFile,
  mergeSummaries,
  MINIMUM_BUN_VERSION,
  parseSummary,
  receiptPath,
  recordReceipt,
  runShards,
  SHARD_TARGETS,
  shards,
  shardsTouchedBy,
  SHARD_SILENCE_MS,
  silenceSentence,
  type ShardProcess,
  type Spawn,
  type TargetName,
} from "./test-shards"

const repository = join(import.meta.dir, "..")

test("every test file in this tree belongs to exactly one shard or to the gate, and every gate entry exists", async () => {
  const files = await discoverTestFiles(repository)
  const assignment = assign(files)
  expect(assignment.unclaimed).toEqual([])
  expect(assignment.missingGate).toEqual([])
  const claimed = Object.values(assignment.targets).flat().sort()
  expect(claimed).toEqual(files)
  expect(assignment.targets.gate).toEqual(expect.arrayContaining([...gateFiles, ...files.filter((file) => file.endsWith(".gate.ts"))]))
})

test("the longest root claims a file, the gate claims its named files and every .gate.ts, and the rest is refused", () => {
  const assignment = assign([
    "apps/daemon/src/state/state-document.test.ts",
    "apps/daemon/src/stations/station-hosting.test.ts",
    "apps/daemon/src/machines/machine-ssh.test.ts",
    "tooling/visual/src/visual-client.test.ts",
    "tooling/check-boundaries.test.ts",
    "poc/dynamic-station/decider.test.ts",
    "examples/stations/command.test.ts",
    "apps/daemon/src/stations/station-view.gate.ts",
    "apps/daemon/src/transport/daemon-server.gate.ts",
    "tooling/verification/packaged-daemon.behavior.test.ts",
    "native/tend-shell/escaped.test.ts",
  ])
  expect(assignment.targets.core).toEqual(["apps/daemon/src/state/state-document.test.ts", "tooling/check-boundaries.test.ts", "poc/dynamic-station/decider.test.ts"])
  expect(assignment.targets.stations).toEqual(["apps/daemon/src/stations/station-hosting.test.ts"])
  expect(assignment.targets.machines).toEqual(["apps/daemon/src/machines/machine-ssh.test.ts"])
  expect(assignment.targets.ui).toEqual(["tooling/visual/src/visual-client.test.ts"])
  expect(assignment.targets.examples).toEqual(["examples/stations/command.test.ts"])
  expect(assignment.targets.gate).toEqual(["apps/daemon/src/stations/station-view.gate.ts", "apps/daemon/src/transport/daemon-server.gate.ts", "tooling/verification/packaged-daemon.behavior.test.ts"])
  expect(assignment.unclaimed).toEqual(["native/tend-shell/escaped.test.ts"])
  expect(assignment.missingGate).toEqual(gateFiles.filter((file) => file !== "tooling/verification/packaged-daemon.behavior.test.ts"))
})

test("the default run covers all five shards, and the typed shard map carries the two new roots", () => {
  expect(SHARD_TARGETS).toEqual(["core", "stations", "machines", "ui", "examples"])
  expect(Object.keys(shards)).toEqual([...SHARD_TARGETS])
  expect(shards.stations.roots).toEqual(["apps/daemon/src/stations/"])
  expect(shards.machines.roots).toEqual(["apps/daemon/src/machines/"])
  expect(shards.core.roots).toEqual([
    "apps/daemon/", "apps/cli/", "apps/relay/", "apps/site/",
    "packages/protocol/", "packages/boards/", "packages/tend/",
    "tests/", "tooling/", "docs/", "poc/",
  ])
})

test("discovery matches Bun's test-file names plus .gate.ts, and neither follows a symlinked directory nor enters node_modules", async () => {
  const root = await mkdtemp(join(tmpdir(), "tend-shards-"))
  const outside = await mkdtemp(join(tmpdir(), "tend-shards-outside-"))
  try {
    await mkdir(join(root, "apps/x"), { recursive: true })
    await mkdir(join(root, "node_modules/dep"), { recursive: true })
    await writeFile(join(root, "apps/x/a.test.ts"), "")
    await writeFile(join(root, "apps/x/b_test.ts"), "")
    await writeFile(join(root, "apps/x/c.spec.tsx"), "")
    await writeFile(join(root, "apps/x/d.gate.ts"), "")
    await writeFile(join(root, "apps/x/e.ts"), "")
    await writeFile(join(root, "apps/x/test-support.ts"), "")
    await writeFile(join(root, "node_modules/dep/dep.test.ts"), "")
    await writeFile(join(outside, "linked.test.ts"), "")
    await symlink(outside, join(root, "linked"))
    expect(await discoverTestFiles(root)).toEqual(["apps/x/a.test.ts", "apps/x/b_test.ts", "apps/x/c.spec.tsx", "apps/x/d.gate.ts"])
  } finally {
    await rm(root, { recursive: true, force: true })
    await rm(outside, { recursive: true, force: true })
  }
  expect(isTestFile("clock.test.tsx")).toBe(true)
  expect(isTestFile("test-clock.ts")).toBe(false)
  expect(isTestFile("latest.ts")).toBe(false)
})

test("discovery does not enter the ignored agent worktrees, and an ordinary unclaimed source test is still refused", async () => {
  const root = await mkdtemp(join(tmpdir(), "tend-shards-worktrees-"))
  try {
    await mkdir(join(root, ".claude/worktrees/worker/packages/kit"), { recursive: true })
    await mkdir(join(root, ".codex/worktrees/worker/apps/daemon"), { recursive: true })
    await mkdir(join(root, "packages/protocol"), { recursive: true })
    await mkdir(join(root, "native"), { recursive: true })
    await writeFile(join(root, ".claude/worktrees/worker/packages/kit/a.test.ts"), "")
    await writeFile(join(root, ".codex/worktrees/worker/apps/daemon/b.test.ts"), "")
    await writeFile(join(root, "packages/protocol/kept.test.ts"), "")
    await writeFile(join(root, "native/escaped.test.ts"), "")
    const files = await discoverTestFiles(root)
    expect(files).toEqual(["native/escaped.test.ts", "packages/protocol/kept.test.ts"])
    const assignment = assign(files)
    expect(assignment.targets.core).toEqual(["packages/protocol/kept.test.ts"])
    expect(assignment.unclaimed).toEqual(["native/escaped.test.ts"])
    expect(assignment.missingGate).toEqual([...gateFiles])
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test("discovery omits only packaged station-source copies while retaining nearby and original tests", async () => {
  const root = await mkdtemp(join(tmpdir(), "tend-shards-packaged-sources-"))
  try {
    await mkdir(join(root, "native/tend-shell/binaries/tend-station-sources"), { recursive: true })
    await mkdir(join(root, "apps/daemon/src/stations"), { recursive: true })
    await mkdir(join(root, "tooling/build"), { recursive: true })
    await writeFile(join(root, "native/tend-shell/binaries/tend-station-sources/copied.test.ts"), "")
    await writeFile(join(root, "native/tend-shell/binaries/tend-station-sources/copied.gate.ts"), "")
    await writeFile(join(root, "native/tend-shell/binaries/neighbor.test.ts"), "")
    await writeFile(join(root, "apps/daemon/src/stations/original.test.ts"), "")
    await writeFile(join(root, "tooling/build/station-source-bundle.test.ts"), "")
    const files = await discoverTestFiles(root)
    expect(files).toEqual([
      "apps/daemon/src/stations/original.test.ts",
      "native/tend-shell/binaries/neighbor.test.ts",
      "tooling/build/station-source-bundle.test.ts",
    ])
    const assignment = assign(files)
    expect(assignment.targets.stations).toEqual(["apps/daemon/src/stations/original.test.ts"])
    expect(assignment.targets.core).toEqual(["tooling/build/station-source-bundle.test.ts"])
    expect(assignment.unclaimed).toEqual(["native/tend-shell/binaries/neighbor.test.ts"])
  } finally { await rm(root, { recursive: true, force: true }) }
})

const bunOutput = `
b.test.ts:
(fail) bad [0.17ms]

a.test.ts:
(pass) ok [0.03ms]
(skip) sk
(todo) td

 1 pass
 1 skip
 1 todo
 1 fail
 2 expect() calls
Ran 4 tests across 2 files. [32.00ms]
`

test("a shard's summary is read from Bun's closing lines, and a shard that never reached them reads as zeros", () => {
  expect(parseSummary(bunOutput)).toEqual({ pass: 1, fail: 1, skip: 1, todo: 1, error: 0, tests: 4, files: 2 })
  expect(parseSummary("Ran 1 test across 1 file. [3.00ms]\n 1 pass\n")).toEqual({ pass: 1, fail: 0, skip: 0, todo: 0, error: 0, tests: 1, files: 1 })
  expect(parseSummary("error: Cannot find module\n")).toEqual({ pass: 0, fail: 0, skip: 0, todo: 0, error: 0, tests: 0, files: 0 })
  expect(mergeSummaries([parseSummary(bunOutput), parseSummary(bunOutput)])).toEqual({ pass: 2, fail: 2, skip: 2, todo: 2, error: 0, tests: 8, files: 4 })
})

const scripted = (script: { stdout?: string[]; stderr?: string[]; exitCode: number; ticks: number[] }, clock: { at: number }): ShardProcess => {
  const stream = (lines: string[]) => new ReadableStream<Uint8Array>({
    start(controller) {
      for (const line of lines) controller.enqueue(new TextEncoder().encode(line))
      controller.close()
    },
  })
  return {
    stdout: stream(script.stdout ?? []),
    stderr: stream(script.stderr ?? []),
    exited: Promise.resolve().then(() => { clock.at += script.ticks.shift() ?? 0; return script.exitCode }),
    kill: () => { throw new Error("a scripted shard that finishes is never killed") },
  }
}

test("every target is spawned at once with its own files as ./paths from its own directory, lines stream under the shard's name, and one failing shard fails the run", async () => {
  const clock = { at: 1_000 }
  const spawned: { command: readonly string[]; cwd: string }[] = []
  const scripts: Record<Exclude<TargetName, "gate">, { stdout?: string[]; stderr?: string[]; exitCode: number; ticks: number[] }> = {
    core: { stdout: ["bun test v1\n"], stderr: [" 3 pass\n", "Ran 3 tests across 2 files. [1.00s]\n"], exitCode: 0, ticks: [1_500] },
    stations: { stderr: [" 2 pass\nRan 2 tests across 1 file. [1.50s]\n"], exitCode: 0, ticks: [1_200] },
    machines: { stderr: [" 1 pass\n 1 skip\nRan 2 tests across 1 file. [0.25s]\n"], exitCode: 0, ticks: [250] },
    ui: { stderr: ["(fail) broke\n", " 1 fail\n 1 pass\nRan 2 tests across 1 file. [2.00s]\n"], exitCode: 1, ticks: [2_000] },
    examples: { stderr: [" 2 pass\nRan 2 tests acr", "oss 1 file. [0.50s]\n"], exitCode: 0, ticks: [500] },
  }
  const nameOf = (options: { command: readonly string[]; cwd: string }): Exclude<TargetName, "gate"> => {
    if (options.cwd.endsWith("/examples")) return "examples"
    if (options.command.includes("./packages/kit/k.test.ts")) return "ui"
    if (options.command.includes("./apps/daemon/src/stations/station-hosting.test.ts")) return "stations"
    if (options.command.includes("./apps/daemon/src/machines/machine-ssh.test.ts")) return "machines"
    return "core"
  }
  const spawn: Spawn = (options) => {
    spawned.push(options)
    return scripted(scripts[nameOf(options)], clock)
  }
  const out: string[] = []
  const err: string[] = []
  const { results, exitCode } = await runShards({
    root: "/repo",
    targets: ["core", "stations", "machines", "ui", "examples"],
    files: {
      core: ["apps/daemon/a.test.ts", "tooling/t.test.ts"],
      stations: ["apps/daemon/src/stations/station-hosting.test.ts"],
      machines: ["apps/daemon/src/machines/machine-ssh.test.ts"],
      ui: ["packages/kit/k.test.ts"],
      examples: ["examples/stations/c.test.ts"],
      gate: ["tooling/verification/packaged-daemon.behavior.test.ts"],
    },
    spawn,
    now: () => clock.at,
    timers: testClock({ startsAt: 0 }).timers,
    stdout: (line) => out.push(line),
    stderr: (line) => err.push(line),
  })
  expect(spawned.length).toBe(5)
  expect(spawned.map((call) => [call.cwd, ...call.command.slice(2)])).toEqual([
    ["/repo", "--timeout=30000", "./apps/daemon/a.test.ts", "./tooling/t.test.ts"],
    ["/repo", "--timeout=30000", "./apps/daemon/src/stations/station-hosting.test.ts"],
    ["/repo", "--timeout=30000", "./apps/daemon/src/machines/machine-ssh.test.ts"],
    ["/repo", "--timeout=30000", "./packages/kit/k.test.ts"],
    ["/repo/examples", "--timeout=30000", "./stations/c.test.ts"],
  ])
  expect(spawned.every((call) => call.command[0] === process.execPath && call.command[1] === "test")).toBe(true)
  expect(out).toEqual(["[core] bun test v1"])
  expect(err).toContain("[ui] (fail) broke")
  expect(err).toContain("[stations] Ran 2 tests across 1 file. [1.50s]")
  expect(err).toContain("[examples] Ran 2 tests across 1 file. [0.50s]")
  expect(exitCode).toBe(1)
  expect(results.map((result) => [result.name, result.exitCode, result.summary.pass, result.summary.fail, result.summary.files])).toEqual([
    ["core", 0, 3, 0, 2],
    ["stations", 0, 2, 0, 1],
    ["machines", 0, 1, 0, 1],
    ["ui", 1, 1, 1, 1],
    ["examples", 0, 2, 0, 1],
  ])
  const table = formatResults(results)
  expect(table).toContain("all")
  expect(table.split("\n").at(-1)).toMatch(/^all\s+9\s+1\s+1\s+0\s+0\s+11\s+6\s+\d+\.\ds\s+failed$/)
})

test("a requested target with no files refuses the run before anything is spawned: a bare bun test would run the whole tree, and no tests must not pass", async () => {
  const spawned: unknown[] = []
  const { results, exitCode, empty } = await runShards({
    root: "/repo",
    targets: ["core", "gate"],
    files: { core: ["apps/daemon/a.test.ts"], gate: [] },
    spawn: (options) => { spawned.push(options); return scripted({ exitCode: 0, ticks: [] }, { at: 0 }) },
    now: () => 0,
    timers: testClock({ startsAt: 0 }).timers,
    stdout: () => {},
    stderr: () => {},
  })
  expect(spawned).toEqual([])
  expect(results).toEqual([])
  expect(empty).toEqual(["gate"])
  expect(exitCode).toBe(2)
})

test("a requested new shard with no files refuses the run before anything is spawned", async () => {
  const spawned: unknown[] = []
  const { results, exitCode, empty } = await runShards({
    root: "/repo",
    targets: ["core", "machines"],
    files: { core: ["apps/daemon/a.test.ts"], machines: [] },
    spawn: (options) => { spawned.push(options); return scripted({ exitCode: 0, ticks: [] }, { at: 0 }) },
    now: () => 0,
    timers: testClock({ startsAt: 0 }).timers,
    stdout: () => {},
    stderr: () => {},
  })
  expect(spawned).toEqual([])
  expect(results).toEqual([])
  expect(empty).toEqual(["machines"])
  expect(exitCode).toBe(2)
})

test("ordinary shards receive a 30-second default test stall cap and gate keeps its own default", async () => {
  const spawned: { command: readonly string[]; cwd: string }[] = []
  const { exitCode } = await runShards({
    root: "/repo",
    targets: ["core", "gate"],
    files: { core: ["apps/daemon/a.test.ts"], gate: ["tooling/verification/example.gate.ts"] },
    spawn: (options) => {
      spawned.push(options)
      return scripted({ exitCode: 0, ticks: [] }, { at: 0 })
    },
    now: () => 0,
    timers: testClock({ startsAt: 0 }).timers,
    stdout: () => {},
    stderr: () => {},
  })
  expect(exitCode).toBe(0)
  expect(spawned.map(({ command }) => command.slice(1))).toEqual([
    ["test", "--timeout=30000", "./apps/daemon/a.test.ts"],
    ["test", "./tooling/verification/example.gate.ts"],
  ])
})

test("a real bun test collects every file it is handed, a .gate.ts included, from the root and from the examples directory, and names each file even when started by an agent", async () => {
  const root = await mkdtemp(join(tmpdir(), "tend-shards-run-"))
  try {
    await mkdir(join(root, "apps/x"), { recursive: true })
    await mkdir(join(root, "examples/stations"), { recursive: true })
    const suite = (name: string) => `import { test } from "bun:test"\ntest(${JSON.stringify(name)}, () => {})\n`
    await writeFile(join(root, "apps/x/d.gate.ts"), suite("gate"))
    await writeFile(join(root, "apps/x/a.test.ts"), suite("core"))
    await writeFile(join(root, "examples/stations/c.test.ts"), suite("example"))
    const lines: string[] = []
    const { results, exitCode } = await runShards({
      root,
      targets: ["gate", "examples"],
      files: { gate: ["apps/x/d.gate.ts", "apps/x/a.test.ts"], examples: ["examples/stations/c.test.ts"] },
      spawn: bunSpawn({ ...process.env, CLAUDECODE: "1", AGENT: "1" }),
      now: () => 0,
      timers: testClock({ startsAt: 0 }).timers,
      stdout: (line) => lines.push(line),
      stderr: (line) => lines.push(line),
    })
    expect(exitCode).toBe(0)
    expect(lines).toEqual(expect.arrayContaining(["[gate] apps/x/d.gate.ts:", "[gate] apps/x/a.test.ts:", "[examples] stations/c.test.ts:"]))
    expect(lines.filter((line) => line.includes("(pass)"))).toEqual([])
    expect(results.map((result) => [result.name, result.exitCode, result.summary.tests, result.summary.files])).toEqual([
      ["gate", 0, 2, 2],
      ["examples", 0, 1, 1],
    ])
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

const silentShard = () => {
  const writers: ReadableStreamDefaultController<Uint8Array>[] = []
  const exit = Promise.withResolvers<number>()
  const kills: string[] = []
  const stream = () => new ReadableStream<Uint8Array>({ start(controller) { writers.push(controller) } })
  const process: ShardProcess = { stdout: stream(), stderr: stream(), exited: exit.promise, kill: () => { kills.push("SIGKILL"); exit.resolve(137) } }
  return { process, kills, say: (text: string) => writers[1]!.enqueue(new TextEncoder().encode(text)) }
}

test("a shard that prints nothing for ten minutes is stopped and fails, naming the file Bun named last", async () => {
  const clock = testClock({ startsAt: 0 })
  const shard = silentShard()
  const err: string[] = []
  const named = Promise.withResolvers<void>()
  const running = runShards({
    root: "/repo",
    targets: ["core"],
    files: { core: ["apps/daemon/a.test.ts", "apps/daemon/b.pty.test.ts"] },
    spawn: () => shard.process,
    now: () => 0,
    timers: clock.timers,
    stdout: () => {},
    stderr: (line) => { err.push(line); if (line.endsWith("b.pty.test.ts:")) named.resolve() },
  })
  shard.say("apps/daemon/a.test.ts:\n(pass) one\n\napps/daemon/b.pty.test.ts:\n")
  await named.promise
  await clock.advance(SHARD_SILENCE_MS - 1)
  expect(shard.kills).toEqual([])
  await clock.advance(1)
  const { results, exitCode } = await running
  expect(shard.kills).toEqual(["SIGKILL"])
  expect(err.at(-1)).toBe(`[core] ${silenceSentence("apps/daemon/b.pty.test.ts")}`)
  expect(exitCode).toBe(1)
  expect(results.map((result) => [result.name, result.silent, result.exitCode])).toEqual([["core", true, 137]])
  expect(formatResults(results).split("\n")[1]).toMatch(/^core\s.*\shung$/)
  expect(clock.armed()).toBe(0)
})

test("every printed line restarts a shard's ten quiet minutes, and a shard Bun has not yet named says so", async () => {
  const clock = testClock({ startsAt: 0 })
  const shard = silentShard()
  const err: string[] = []
  const running = runShards({
    root: "/repo",
    targets: ["core"],
    files: { core: ["apps/daemon/a.test.ts"] },
    spawn: () => shard.process,
    now: () => 0,
    timers: clock.timers,
    stdout: () => {},
    stderr: (line) => err.push(line),
  })
  await clock.whenPending((pending) => pending.length === 1)
  await clock.advance(SHARD_SILENCE_MS - 1)
  shard.say("bun test v1.4.2\n")
  await clock.whenPending((pending) => pending[0] === SHARD_SILENCE_MS)
  await clock.advance(SHARD_SILENCE_MS - 1)
  expect(shard.kills).toEqual([])
  await clock.advance(1)
  await running
  expect(shard.kills).toEqual(["SIGKILL"])
  expect(err.at(-1)).toBe(`[core] ${silenceSentence(undefined)}`)
})

test("a file is named only by a bare test path closing in a colon", () => {
  expect(fileNamedBy("apps/daemon/src/sessions/terminal-attachments.pty.test.ts:")).toBe("apps/daemon/src/sessions/terminal-attachments.pty.test.ts")
  expect(fileNamedBy("stations/c.test.ts:")).toBe("stations/c.test.ts")
  expect(fileNamedBy("tooling/visual/mermaid-types.gate.ts:")).toBe("tooling/visual/mermaid-types.gate.ts")
  expect(fileNamedBy("apps/daemon/src/sessions/terminal-attachments.ts:")).toBeUndefined()
  expect(fileNamedBy("error at apps/a.test.ts:")).toBeUndefined()
  expect(fileNamedBy("apps/a.test.ts")).toBeUndefined()
})

test("the wall clock a shard reports comes from the injected clock", async () => {
  const clock = { at: 10_000 }
  const { results } = await runShards({
    root: "/repo",
    targets: ["core"],
    files: { core: ["apps/daemon/a.test.ts"] },
    spawn: () => scripted({ stderr: [" 1 pass\nRan 1 test across 1 file. [1.00ms]\n"], exitCode: 0, ticks: [42_500] }, clock),
    now: () => clock.at,
    timers: testClock({ startsAt: 0 }).timers,
    stdout: () => {},
    stderr: () => {},
  })
  expect(results[0]?.seconds).toBe(42.5)
})

test("a Bun older than the minimum refuses the run with both versions named, and the minimum or newer runs", () => {
  expect(bunVersionRefusal("1.3.2")).toContain("1.3.2")
  expect(bunVersionRefusal("1.3.2")).toContain(MINIMUM_BUN_VERSION)
  expect(bunVersionRefusal(MINIMUM_BUN_VERSION)).toBeUndefined()
  expect(bunVersionRefusal("9.0.0")).toBeUndefined()
  expect(bunVersionRefusal(`${MINIMUM_BUN_VERSION}-canary.5`)).toBeUndefined()
  expect(bunVersionRefusal("1.3.9-canary.1")).toContain("1.3.9-canary.1")
})

test("the minimum Bun is the version every workflow pins", async () => {
  const workflows = join(repository, ".github/workflows")
  const pins: string[] = []
  for (const name of await readdir(workflows)) {
    const text = await readFile(join(workflows, name), "utf8")
    for (const [, version] of text.matchAll(/bun-version:\s*([\w.]+)/g)) pins.push(version!)
  }
  expect(pins.length).toBeGreaterThan(0)
  expect(new Set(pins)).toEqual(new Set([MINIMUM_BUN_VERSION]))
})

test("changed paths select the shards whose roots claim them, a root-level file selects every shard, and paths under no root select none", () => {
  expect(shardsTouchedBy([])).toEqual([])
  expect(shardsTouchedBy(["packages/kit/src/primitives.tsx", "apps/daemon/src/stations/station-hosting.ts"])).toEqual(["stations", "ui"])
  expect(shardsTouchedBy(["packages/renderer/src/stations/RegionView.tsx"])).toEqual(["ui"])
  expect(shardsTouchedBy(["apps/daemon/src/machines/remote-stations.ts", "tooling/release/release.ts"])).toEqual(["core", "machines"])
  expect(shardsTouchedBy(["examples/stations/brian/prs/station.ts"])).toEqual(["examples"])
  expect(shardsTouchedBy(["native/tend-shell/src/desktop/updates.rs", "backlog/install-handover/spec.md"])).toEqual([])
  expect(shardsTouchedBy(["bun.lock"])).toEqual([...SHARD_TARGETS])
})

const receiptRun = (exitCodes: Partial<Record<TargetName, number>>) => {
  const spawned: string[][] = []
  const written: { path: string; text: string }[] = []
  const spawn: Spawn = (options) => {
    const files = options.command.slice(2).filter((argument) => argument.startsWith("./"))
    spawned.push(files)
    const name = files.some((file) => file.includes("gate")) ? "gate" : files.some((file) => file.includes("packages/")) ? "ui" : "core"
    return scripted({ stderr: [" 1 pass\nRan 1 test across 1 file. [1.00ms]\n"], exitCode: exitCodes[name] ?? 0, ticks: [] }, { at: 0 })
  }
  return {
    spawned,
    written,
    options: {
      root: "/repo",
      digest: "0123456789ab",
      files: { core: ["tooling/t.test.ts"], ui: ["packages/kit/k.test.ts"], gate: ["tooling/verification/x.gate.ts"] },
      spawn,
      now: () => 0,
      timers: testClock({ startsAt: 0 }).timers,
      clock: () => new Date("2026-10-09T12:00:00.000Z"),
      write: async (path: string, text: string) => { written.push({ path, text }) },
      stdout: () => {},
      stderr: () => {},
    },
  }
}

test("a receipt is written only after its shards and then the gate pass, and records what ran", async () => {
  const run = receiptRun({})
  const outcome = await recordReceipt({ ...run.options, plan: { kind: "tested", shards: ["core", "ui"], gate: true, selectedBy: "changes" } })
  expect(outcome.exitCode).toBe(0)
  expect(run.spawned).toEqual([["./tooling/t.test.ts"], ["./packages/kit/k.test.ts"], ["./tooling/verification/x.gate.ts"]])
  expect(run.written.map(({ path }) => path)).toEqual([receiptPath("/repo", "0123456789ab")])
  expect(receiptPath("/repo", "0123456789ab")).toBe("/repo/.cache/gate-receipts/0123456789ab.json")
  expect(JSON.parse(run.written[0]!.text)).toEqual({ digest: "0123456789ab", shards: ["core", "ui"], gate: true, untested: false, selectedBy: "changes", at: "2026-10-09T12:00:00.000Z" })
  const byHand = receiptRun({})
  await recordReceipt({ ...byHand.options, plan: { kind: "tested", shards: ["core"], gate: false, selectedBy: "hand" } })
  expect(JSON.parse(byHand.written[0]!.text).selectedBy).toBe("hand")
})

test("a receipt is stamped with the time its run started, so a HEAD move during the run is diffed next time", async () => {
  const run = receiptRun({})
  const clock = () => new Date(run.spawned.length === 0 ? "2026-10-09T12:00:00.000Z" : "2026-10-09T12:30:00.000Z")
  const outcome = await recordReceipt({ ...run.options, clock, plan: { kind: "tested", shards: ["core"], gate: true, selectedBy: "changes" } })
  expect(outcome.exitCode).toBe(0)
  expect(JSON.parse(run.written[0]!.text).at).toBe("2026-10-09T12:00:00.000Z")
})

test("a failing shard writes no receipt and never starts the gate", async () => {
  const run = receiptRun({ ui: 1 })
  const outcome = await recordReceipt({ ...run.options, plan: { kind: "tested", shards: ["core", "ui"], gate: true, selectedBy: "changes" } })
  expect(outcome.exitCode).toBe(1)
  expect(run.spawned).toEqual([["./tooling/t.test.ts"], ["./packages/kit/k.test.ts"]])
  expect(run.written).toEqual([])
  const gateFails = receiptRun({ gate: 1 })
  expect((await recordReceipt({ ...gateFails.options, plan: { kind: "tested", shards: [], gate: true, selectedBy: "changes" } })).exitCode).toBe(1)
  expect(gateFails.written).toEqual([])
})

test("an untested receipt runs nothing and says so", async () => {
  const run = receiptRun({})
  const outcome = await recordReceipt({ ...run.options, plan: { kind: "untested" } })
  expect(outcome.exitCode).toBe(0)
  expect(run.spawned).toEqual([])
  expect(JSON.parse(run.written[0]!.text)).toEqual({ digest: "0123456789ab", shards: [], gate: false, untested: true, at: "2026-10-09T12:00:00.000Z" })
  await expect(recordReceipt({ ...run.options, digest: "../escape", plan: { kind: "untested" } })).rejects.toThrow("not a source digest")
  await expect(recordReceipt({ ...run.options, plan: { kind: "tested", shards: [], gate: false, selectedBy: "hand" } })).rejects.toThrow("a receipt for nothing is --untested")
})
