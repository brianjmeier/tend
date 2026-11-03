import { afterEach, expect, test } from "bun:test"
import { lstat, mkdir, mkdtemp, readFile, rename, rm, stat, symlink, writeFile, chmod } from "node:fs/promises"
import { join } from "node:path"
import { materializeStations, repo, stations, verifyStationFactories } from "../../tooling/verification/rules-engine-lab/materialize"
import { labBunRuntime } from "../../tooling/verification/rules-engine-lab/runtime"
import { prepareFixture } from "../../tooling/verification/rules-engine-lab/fixture"
import { runOwnedGit } from "../../tooling/verification/rules-engine-lab/owned-git"
import { factsOf, type PullNode } from "../../examples/stations/brian/lib/pr-station/facts"
import { collectStationTransferSnapshotInProcess } from "../../apps/daemon/src/stations/station-discovery"
import { buildStationSourceInProcess, loadStationBundle } from "../../apps/daemon/src/stations/station-build"
import { realTimers } from "../../packages/protocol/src/timers"
import { acceptanceTerminal } from "./terminal"

const runtime = labBunRuntime()
const cache = join(repo, ".cache/rules-engine-lab")
const roots: string[] = []
let running: Promise<void> | null = null
const ownedTest = (name: string, run: () => Promise<void>): void => {
  test(name, () => {
    running = run()
    return running
  })
}
afterEach(async () => {
  if (running !== null) await running.catch(() => undefined)
  running = null
  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true })
})
const factoryEnvironment = (root: string): Record<string, string> => ({
  PATH: runtime.path, HOME: join(root, "home"), TMPDIR: join(root, "tmp"),
  XDG_CONFIG_HOME: join(root, "config"), XDG_STATE_HOME: join(root, "state-home"), XDG_DATA_HOME: join(root, "data"), XDG_CACHE_HOME: join(root, "cache"),
  TEND_RULES_LAB_ROOT: root, TEND_RULES_LAB_PORT: "52873", TEND_FAKE_PI_RUNTIME: runtime.executable, TEND_LIVE_SOCKET: join(root, "daemon/tend.sock"),
  PRS_REPOSITORY: "fixture-org/fixture-repo", PRS_WORKSPACE_REPO: "fixture-repo", PRS_DEV_LOGIN: "fixture-dev", PRS_REVIEW_BOT: "fixture-bot",
  BACKLOG_WORKSPACE_REPO: "fixture-repo", RETROSPECTIVE_WORKSPACE_REPO: "fixture-repo", RETROSPECTIVE_REPO: "fixture-org/fixture-repo",
})
const readyFactories = async (root: string): Promise<void> => {
  await Promise.all(["home", "tmp", "config", "state-home", "data", "cache", "daemon", "children", "evidence"].map((name) => mkdir(join(root, name), { mode: 0o700 })))
  await materializeStations(root)
  await prepareFixture(root)
}

ownedTest("lab copies the actual Brian station factories and view bytes without live symlinks", async () => {
  await mkdir(cache, { recursive: true })
  const root = await mkdtemp(join(cache, "test-materialize-"))
  roots.push(root)
  await materializeStations(root)
  for (const station of stations) {
    const source = join(repo, "examples/stations/brian/stations", station)
    const copied = join(root, "stations", station)
    const stationFile = station === "fixers" ? "lib/pr-station/station.ts" : "station.ts"
    expect(await readFile(join(copied, stationFile), "utf8")).toBe(await readFile(station === "fixers" ? join(repo, "examples/stations/brian", stationFile) : join(source, stationFile), "utf8"))
    expect(await readFile(join(copied, "tend.view.tsx"), "utf8")).toBe(await readFile(join(source, "tend.view.tsx"), "utf8"))
    expect((await stat(join(copied, "lib", "workflow-profile.ts"))).isFile()).toBe(true)
    expect((await lstat(join(copied, "lib"))).isSymbolicLink()).toBe(false)
    expect(await readFile(join(copied, "lib", "workflow-profile.ts"), "utf8")).toBe(await readFile(join(repo, "examples/stations/brian/lib/workflow-profile.ts"), "utf8"))
    expect(await readFile(join(copied, "tend.station.ts"), "utf8")).toContain(`create${station === "fixers" ? "Prs" : station[0]!.toUpperCase() + station.slice(1)}Station`)
  }
  expect(await readFile(join(root, "program/fake-pi"), "utf8")).toBe(await readFile(join(repo, "tests/acceptance/agents/fake-pi"), "utf8"))
  expect(await readFile(join(root, "program/fake-pi.ts"), "utf8")).toBe(await readFile(join(repo, "tests/acceptance/agents/fake-pi.ts"), "utf8"))
  for (const [source, target] of [["private-fixture-preload.ts", "lease.ts"], ["private-fixture-lease.ts", "private-fixture-lease.ts"], ["private-fixture-lease-owner.ts", "private-fixture-lease-owner.ts"]]) {
    expect(await readFile(join(root, "program", target))).toEqual(await readFile(join(repo, "tests/acceptance", source)))
  }
  for (const file of ["lease-heartbeat.ts", "lease-grandchild.ts"]) expect(await readFile(join(root, "program", file))).toEqual(await readFile(join(repo, "tooling/verification/rules-engine-lab", file)))
  const transferred = await collectStationTransferSnapshotInProcess(join(root, "stations/fixers"))
  expect(transferred.files.some((file) => file.path === "lib/rules-engine/index.ts")).toBe(true)
  expect(transferred.files.some((file) => file.path === "tend.view.tsx")).toBe(true)
  for (const station of ["pantry", "retrospective"] as const) {
    const transferredStation = await collectStationTransferSnapshotInProcess(join(root, "stations", station))
    expect(transferredStation.files.some((file) => file.path === "station.ts")).toBe(true)
    expect(transferredStation.files.some((file) => file.path === "station-ports.ts")).toBe(true)
  }
})

ownedTest("all five real station declarations and generated node bind the same private machine before launch", async () => {
  await mkdir(cache, { recursive: true })
  const root = await mkdtemp(join(cache, "test-factory-preflight-"))
  roots.push(root)
  await readyFactories(root)
  const checked = await verifyStationFactories(root, factoryEnvironment(root), runtime.executable)
  expect(checked.stations.map((entry) => entry.station)).toEqual([...stations])
  expect(checked.stations.every((entry) => entry.terminal === checked.expectedTerminal)).toBe(true)
  expect(checked.node).toMatchObject({ station: "wf-private-preflight", terminal: checked.expectedTerminal, files: ["fixtures/events.ts", "private-fixture-admission.ts", "private-fixture-lease-owner.ts", "private-fixture-lease.ts", "private-fixture-preload.ts", "private-process.ts", "tend.station.ts", "terminal.ts"] })
  expect(checked.expectedTerminal).toBe(acceptanceTerminal({ home: join(root, "children") }).id)
})

ownedTest("scripted external Pi still passes the private five-factory preflight", async () => {
  await mkdir(cache, { recursive: true })
  const root = await mkdtemp(join(cache, "test-scripted-preflight-"))
  roots.push(root)
  await mkdir(join(root, "program"), { mode: 0o700 })
  await writeFile(join(root, "program/scripted-pi-response.json"), '{"recap":"Fictional report.","changes":[]}', { mode: 0o600 })
  await readyFactories(root)
  const checked = await verifyStationFactories(root, factoryEnvironment(root), runtime.executable)
  expect(checked.stations.filter((entry) => entry.agent === "pi")).toHaveLength(4)
  expect(checked.node.terminal).toBe(checked.expectedTerminal)
})

ownedTest("preflight refuses a Workers machine using another private namespace before daemon start", async () => {
  await mkdir(cache, { recursive: true })
  const root = await mkdtemp(join(cache, "test-factory-wrong-home-"))
  roots.push(root)
  await readyFactories(root)
  const path = join(root, "stations/workers/station-ports.ts")
  const original = await readFile(path, "utf8")
  const altered = original.replace('const privateHome = `${root}/children`;', 'const privateHome = `${root}/different-children`;')
  if (altered === original) throw new Error("Private fixture lacked its authoring root.")
  await writeFile(path, altered)
  await expect(verifyStationFactories(root, factoryEnvironment(root), runtime.executable)).rejects.toThrow("workers would use a machine outside this lab's exact private terminal namespace")
})

ownedTest("an explicit fictional response travels through a real scripted Pi child", async () => {
  await mkdir(cache, { recursive: true })
  const root = await mkdtemp(join(cache, "test-scripted-pi-"))
  roots.push(root)
  await mkdir(join(root, "program"), { mode: 0o700 })
  const answer = JSON.stringify({ recap: "Fictional Day recap.", changes: [] })
  await writeFile(join(root, "program/scripted-pi-response.json"), answer, { mode: 0o600 })
  await materializeStations(root)
  expect(await readFile(join(root, "program/fake-pi.ts"), "utf8")).toBe(await readFile(join(repo, "tests/acceptance/agents/fake-pi.ts"), "utf8"))
  const session = join(root, "session.jsonl")
  const child = Bun.spawn([join(root, "program/scripted-pi"), "--mode", "rpc", "--session", session], { cwd: root,
    env: { PATH: runtime.path, HOME: root, TEND_FAKE_PI_RUNTIME: runtime.executable }, stdin: "pipe", stdout: "pipe", stderr: "pipe" })
  let joined = false
  try {
    child.stdin.write(`${JSON.stringify({ id: "prompt-1", type: "prompt", message: "sleep edit die ask me choose write" })}\n`)
    child.stdin.end()
    const [exit, output, error] = await Promise.all([child.exited, new Response(child.stdout).text(), new Response(child.stderr).text()])
    joined = true
    if (exit !== 0) throw new Error(error)
    const frames = output.trim().split("\n").map((line) => JSON.parse(line))
    expect(frames.some((frame) => frame.type === "agent_settled")).toBe(true)
    const entries = (await readFile(session, "utf8")).trim().split("\n").map((line) => JSON.parse(line))
    expect(entries.filter((entry) => entry.type === "message" && entry.message.role === "assistant").at(-1)?.message.content.at(-1)?.text).toBe(answer)
  } finally {
    if (!joined && child.exitCode === null) child.kill("SIGTERM")
    await child.exited.catch(() => undefined)
  }
})

ownedTest("the same private machine authoring transfers a hosted node with its owner", async () => {
  await mkdir(cache, { recursive: true })
  const root = await mkdtemp(join(cache, "test-private-node-"))
  roots.push(root)
  await mkdir(join(root, "children"), { mode: 0o700 })
  await materializeStations(root)
  const node = join(root, "state-home/tend/workflows/fixture/nodes/build")
  const program = `import { labProfile } from ${JSON.stringify(join(root, "stations/workers/station-ports.ts"))};
import { writeNodeTree } from ${JSON.stringify(join(root, "stations/workers/workflows/workflow-node-tree.ts"))};
const authoring = labProfile().execution.authoring;
writeNodeTree(${JSON.stringify(node)}, { stationId: "wf-private-build", title: "Private build", home: "workers" }, authoring);
console.log(JSON.stringify({ terminal: authoring.machine(true).terminal.id }));`
  const child = Bun.spawn([runtime.executable, "-e", program], { cwd: repo,
    env: { PATH: runtime.path, HOME: root, XDG_STATE_HOME: join(root, "state-home"), TEND_RULES_LAB_ROOT: root, TEND_RULES_LAB_PORT: "52873", TEND_FAKE_PI_RUNTIME: runtime.executable, PRS_REPOSITORY: "fixture-org/fixture-repo", PRS_WORKSPACE_REPO: "fixture-repo", RETROSPECTIVE_WORKSPACE_REPO: "fixture-repo", RETROSPECTIVE_REPO: "fixture-org/fixture-repo" },
    stdin: "ignore", stdout: "pipe", stderr: "pipe" })
  let joined = false
  try {
    const [code, output, error] = await Promise.all([child.exited, new Response(child.stdout).text(), new Response(child.stderr).text()])
    joined = true
    if (code !== 0) throw new Error(error)
    const runtime = JSON.parse(output.trim()) as { terminal: string }
    const copied = await collectStationTransferSnapshotInProcess(node)
    expect(copied.files.map((file) => file.path)).toEqual(["fixtures/events.ts", "private-fixture-admission.ts", "private-fixture-lease-owner.ts", "private-fixture-lease.ts", "private-fixture-preload.ts", "private-process.ts", "tend.station.ts", "terminal.ts"])
    const bundle = join(root, "node.mjs")
    await writeFile(bundle, await buildStationSourceInProcess(join(node, "tend.station.ts")))
    const hosted = await loadStationBundle({ bundlePath: bundle, timers: realTimers })
    expect(hosted.machine.terminal.id).toBe(runtime.terminal)
    expect(hosted.machine.agent).toBeUndefined()
    expect(runtime.terminal).toBe(acceptanceTerminal({ home: join(root, "children") }).id)
  } finally {
    if (!joined && child.exitCode === null) child.kill("SIGTERM")
    await child.exited.catch(() => undefined)
  }
})

ownedTest("Pantry and Retrospective load real factories on the private terminal", async () => {
  await mkdir(cache, { recursive: true })
  const root = await mkdtemp(join(cache, "test-hosting-"))
  roots.push(root)
  await materializeStations(root)
  const stationBuild = join(repo, "apps/daemon/src/stations/station-build.ts")
  const timersModule = join(repo, "packages/protocol/src/timers.ts")
  const program = `import { buildStationSourceInProcess, loadStationBundle } from ${JSON.stringify(stationBuild)};
import { realTimers } from ${JSON.stringify(timersModule)};
import { writeFile } from "node:fs/promises";
for (const name of ["pantry", "retrospective"]) {
  const path = ${JSON.stringify(root)} + "/" + name + ".mjs";
  await writeFile(path, await buildStationSourceInProcess(${JSON.stringify(root)} + "/stations/" + name + "/tend.station.ts"));
  const config = await loadStationBundle({ bundlePath: path, timers: realTimers });
  console.log(JSON.stringify({ id: config.id, terminal: config.machine.terminal.id, agent: config.machine.agent?.id ?? null, actions: Object.keys(config.actions ?? {}) }));
}`
  const child = Bun.spawn([runtime.executable, "-e", program], { cwd: repo,
    env: { PATH: runtime.path, HOME: root, XDG_STATE_HOME: join(root, "state-home"), TEND_RULES_LAB_ROOT: root, TEND_RULES_LAB_PORT: "52873", TEND_FAKE_PI_RUNTIME: runtime.executable, PRS_WORKSPACE_REPO: "fixture-repo", RETROSPECTIVE_WORKSPACE_REPO: "fixture-repo", RETROSPECTIVE_REPO: "fixture-org/fixture-repo" },
    stdin: "ignore", stdout: "pipe", stderr: "pipe" })
  let joined = false
  try {
    const [code, output, error] = await Promise.all([child.exited, new Response(child.stdout).text(), new Response(child.stderr).text()])
    joined = true
    if (code !== 0) throw new Error(error)
    expect(code).toBe(0)
    const declarations = output.trim().split("\n").map((line) => JSON.parse(line))
    const terminalId = acceptanceTerminal({ home: join(root, "children") }).id
    expect(declarations.map((declaration) => ({ id: declaration.id, terminal: declaration.terminal, agent: declaration.agent }))).toEqual([
      { id: "pantry", terminal: terminalId, agent: null },
      { id: "retrospective", terminal: terminalId, agent: "pi" },
    ])
    expect(declarations[0].actions).toContain("explainLease")
    expect(declarations[0].actions).toContain("releaseLease")
    expect(declarations[1].actions).toContain("run")
  } finally {
    if (!joined && child.exitCode === null) child.kill("SIGTERM")
    await child.exited.catch(() => undefined)
  }
})

ownedTest("fixture GitHub head and base name real refs from its private bare repository", async () => {
  await mkdir(cache, { recursive: true })
  const root = await mkdtemp(join(cache, "test-git-"))
  roots.push(root)
  await prepareFixture(root)
  const pull = JSON.parse(await readFile(join(root, "external/github.json"), "utf8")).pulls["101"]
  const git = (ref: string): string => {
    const result = Bun.spawnSync(["/usr/bin/git", "-C", join(root, "origins/fixture-repo.git"), "rev-parse", ref], { cwd: root, env: { HOME: root, PATH: "/usr/bin:/bin", GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1", GIT_TERMINAL_PROMPT: "0" } })
    expect(result.exitCode).toBe(0)
    return result.stdout.toString().trim()
  }
  expect(pull.baseRef.target.oid).toBe(git("refs/heads/main"))
  expect(pull.headRefOid).toBe(git("refs/heads/feature/pr-101"))
  expect(pull.headRefOid).not.toBe(pull.baseRef.target.oid)
  const facts = factsOf(pull as PullNode, { me: "fixture-dev", reviewBot: "fixture-bot", now: 1_700_000_000_000, reviewHours: { working: true } as const }, { kind: "not-asked" })
  expect({ head: facts.head, base: facts.baseHead, green: facts.isCiGreen, conflicts: facts.hasConflicts, asks: facts.reviewAsks }).toEqual({ head: pull.headRefOid, base: pull.baseRef.target.oid, green: true, conflicts: false, asks: [] })
})

ownedTest("real managed Git stays on the owned origin and never runs option-selected helpers", async () => {
  await mkdir(cache, { recursive: true })
  const root = await mkdtemp(join(cache, "test-git-admission-"))
  roots.push(root)
  await prepareFixture(root)
  await mkdir(join(root, "home"), { mode: 0o700 })
  const workspace = join(root, "workspaces")
  await mkdir(workspace, { mode: 0o700 })
  const origin = `file://${join(root, "origins/fixture-repo.git")}`
  const cloned = await runOwnedGit(root, ["clone", "--depth", "1", "--single-branch", "--no-tags", "--filter=blob:none", "--branch", "main", origin, "checkout"], { cwd: workspace })
  expect(cloned.exitCode).toBe(0)
  const checkout = join(workspace, "checkout")
  expect((await runOwnedGit(root, ["status", "--porcelain=v1", "--untracked-files=all"], { cwd: checkout })).exitCode).toBe(0)
  const prsWorkspace = join(root, "prs-workspace")
  await mkdir(prsWorkspace, { mode: 0o700 })
  expect((await runOwnedGit(root, ["clone", "--depth", "1", "--single-branch", "--no-tags", "--filter=blob:none", "--branch", "feature/pr-101", origin, "checkout"], { cwd: prsWorkspace })).exitCode).toBe(0)
  const prCheckout = join(prsWorkspace, "checkout")
  expect((await runOwnedGit(root, ["fetch", "--depth", "1", "origin", "+refs/heads/feature/pr-101:refs/remotes/origin/feature/pr-101"], { cwd: prCheckout })).exitCode).toBe(0)
  expect((await runOwnedGit(root, ["rev-parse", "refs/remotes/origin/feature/pr-101"], { cwd: prCheckout })).exitCode).toBe(0)
  const marker = join(root, "hook-fired")
  const hook = join(checkout, ".git/hooks/post-checkout")
  await writeFile(hook, `#!/bin/sh\nprintf hook > ${JSON.stringify(marker)}\n`)
  await chmod(hook, 0o700)
  expect((await runOwnedGit(root, ["checkout", "-B", "feature/pr-101"], { cwd: checkout })).exitCode).toBe(0)
  expect(await Bun.file(marker).exists()).toBe(false)
  for (const args of [
    ["-c", `core.hooksPath=${root}`, "checkout", "-B", "main"],
    ["config", "--local", "alias.fetch", "!touch marker"],
    ["clone", "--upload-pack=/bin/sh", origin, "another"],
    ["diff", "--ext-diff", "HEAD", "--", ".env"],
    ["grep", "--textconv", "-e", "x", "--"],
    ["show", "HEAD"],
    ["-C", "/private/tmp", "status", "--porcelain=v1", "--untracked-files=all"],
  ]) expect((await runOwnedGit(root, args, { cwd: checkout })).exitCode).not.toBe(0)
  expect(await Bun.file(marker).exists()).toBe(false)
  const outside = await mkdtemp(join(cache, "test-git-outside-"))
  roots.push(outside)
  const escaped = join(root, "escaped-checkout")
  await symlink(outside, escaped)
  expect((await runOwnedGit(root, ["clone", "--single-branch", "--no-tags", "--filter=blob:none", "--branch", "main", origin, escaped], { cwd: workspace })).exitCode).not.toBe(0)
  expect(await Bun.file(join(outside, ".git/HEAD")).exists()).toBe(false)
  const changed = Bun.spawnSync(["/usr/bin/git", "-C", checkout, "remote", "set-url", "origin", "file:///private/tmp/unowned.git"], { env: { HOME: root, PATH: "/usr/bin:/bin", GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" } })
  expect(changed.exitCode).toBe(0)
  expect((await runOwnedGit(root, ["fetch", "--no-tags", "origin", "main"], { cwd: checkout })).exitCode).not.toBe(0)
  await rename(join(checkout, ".git"), join(root, "moved-git-metadata"))
  await symlink("/private/tmp", join(checkout, ".git"))
  expect((await runOwnedGit(root, ["status", "--porcelain=v1", "--untracked-files=all"], { cwd: checkout })).exitCode).not.toBe(0)
  await rename(join(root, "origins/fixture-repo.git"), join(outside, "escaped-origin.git"))
  await symlink(join(outside, "escaped-origin.git"), join(root, "origins/fixture-repo.git"))
  const originWorkspace = join(root, "origin-workspace")
  await mkdir(originWorkspace)
  expect((await runOwnedGit(root, ["clone", "--depth", "1", "--single-branch", "--no-tags", "--filter=blob:none", "--branch", "main", origin, "checkout"], { cwd: originWorkspace })).exitCode).not.toBe(0)
  expect(await Bun.file(join(originWorkspace, "checkout/.git/HEAD")).exists()).toBe(false)
})
