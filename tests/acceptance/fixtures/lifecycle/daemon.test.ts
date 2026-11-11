import { launchEnvironmentOf } from "../../../../apps/daemon/src/runtime/launch-environment"
import { testIds } from "../../../../apps/daemon/src/test-support/ids"
import { expect, test } from "bun:test"
import { serveTestDaemon, startTestHosting, testProcedures } from "../../../../apps/daemon/src/test-support/test-daemon"
import { cp, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises"
import { tmpdir, uptime } from "node:os"
import { bootIdentity } from "../../../../apps/daemon/src/conversations/process-groups"
import { join } from "node:path"
import { createDaemonRuntime } from "../../../../apps/daemon/src/runtime/daemon-runtime"
import { realClock, realTimers } from "../../../../apps/daemon/src/runtime/timers"
import { openStateWriter } from "../../../../apps/daemon/src/state/state-writer"
import { createSessionHost } from "../../../../apps/daemon/src/sessions/session-host"
import { openSessionGrantStore } from "../../../../apps/daemon/src/sessions/grant-store"
import { GRANT_JOURNAL_BOUNDS, openGrantJournal } from "../../../../apps/daemon/src/sessions/grant-journal"
import { createMachineFileStore } from "../../../../apps/daemon/src/machines/machine-files"
import { createConversationHost } from "../../../../apps/daemon/src/conversations/conversation-host"
import { plentyOfMemory } from "../../../../apps/daemon/src/test-support/memory"
import { lifecycleStore } from "./store"

const until = async <T>(read: () => Promise<T | undefined>): Promise<T> => {
  for (;;) {
    const value = await read()
    if (value !== undefined) return value
    await Bun.sleep(25)
  }
}

const runnerPath = Bun.fileURLToPath(new URL("./scenario-runner.ts", import.meta.url))

type ScenarioEvent = { at: number } & ({ kind: "spawn"; pid: number } | { kind: "agent"; tag: string; step: string })
const events = async (root: string): Promise<ScenarioEvent[]> =>
  (await readFile(join(root, "events.log"), "utf8")).split("\n").filter(Boolean).map((line) => JSON.parse(line) as ScenarioEvent)

const installStation = async (stationsRoot: string, id: string, files: string[], source: string) => {
  const directory = join(stationsRoot, id)
  await mkdir(directory, { recursive: true })
  for (const file of files) await cp(Bun.fileURLToPath(new URL(file, import.meta.url)), join(directory, file))
  await writeFile(join(directory, "tend.station.ts"), source)
  return directory
}

const openFixture = async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), "tend-lifecycle-daemon-")))
  const runtime = createDaemonRuntime()
  try {
    const stationsRoot = join(root, "stations")
    const stateDirectory = join(root, "state"), socketPath = join(root, "tend.sock"), repository = join(root, "repository")
    const run = async (args: string[], cwd?: string) => {
      const child = Bun.spawn(args, { cwd, stdin: "ignore", stdout: "ignore", stderr: "pipe" })
      const [code, stderr] = await Promise.all([child.exited, new Response(child.stderr).text()])
      if (code !== 0) throw new Error(stderr)
    }
    const git = Bun.which("git")!
    await run([git, "init", "--initial-branch=main", repository])
    await writeFile(join(repository, "owned.txt"), "owned\n")
    await run([git, "add", "."], repository)
    await run([git, "-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "commit", "-m", "fixture"], repository)
    const rosterPath = join(root, "roster.json")
    const directory = await installStation(stationsRoot, "workers", ["station.ts", "store.ts", "workspaces.ts", "scenario-program.ts", "terminal.ts"], `
import { lifecycleStation } from "./station"
import { lifecycleStore } from "./store"
import { lifecycleWorkspaces } from "./workspaces"
import { scenarioEnvironment, scenarioProgram } from "./scenario-program"
import { processTerminal } from "./terminal"
import { createCommandRunner } from "./command"
export default lifecycleStation({
  store: lifecycleStore(${JSON.stringify(rosterPath)}), terminal: processTerminal(),
  program: scenarioProgram(${JSON.stringify(process.execPath)}, ${JSON.stringify(runnerPath)}, ${JSON.stringify(root)}),
  scenarioEnvironment: scenarioEnvironment(${JSON.stringify(root)}),
  workspaces: tend => lifecycleWorkspaces({ stateHome: ${JSON.stringify(root)}, repository: ${JSON.stringify(repository)}, gitExecutable: ${JSON.stringify(git)}, commands: createCommandRunner(tend, { timers: { setTimeout, clearTimeout }, spawn: Bun.spawn, signal: process.kill }) }),
})
`)
    await cp(Bun.fileURLToPath(new URL("../../../../examples/stations/planner/command.ts", import.meta.url)), join(directory, "command.ts"))
    const writer = await openStateWriter({ now: () => Date.now(), scope: runtime.scope("writer"), stateDirectory })
    const grantStore = await openSessionGrantStore({ id: testIds(0), path: join(stateDirectory, "session-grants.json") })
    const grantJournal = await openGrantJournal({ ...GRANT_JOURNAL_BOUNDS, id: testIds(0), path: join(stateDirectory, "grant-calls.json") })
    const sessions = createSessionHost({ launchEnvironment: launchEnvironmentOf(process.env), randomId: () => crypto.randomUUID(),  clock: { now: realClock.now, ...realTimers }, scope: runtime.scope("services"), writer, socketPath, grantStore, grantJournal })
    const files = createMachineFileStore({ timers: realClock, now: realClock.now, randomId: () => crypto.randomUUID(), availableBytes: async () => 1024 ** 4, scope: runtime.scope("services"), machineId: "local", directory: join(stateDirectory, "files") })
    const conversations = createConversationHost({ gardenRoleOf: (stationId) => sessions.gardenRoleOf(stationId), memory: plentyOfMemory, turnBegan: () => {}, personPrompted: () => {}, toolsListed: async () => {}, reprovisionLaunch: (sessionId) => sessions.reprovisionLaunch(sessionId), startFailed: async () => {}, gated: () => false, judgeCall: async () => ({ verdict: "allowed", reason: "ungated", text: "", stopsTurn: false }), randomId: () => crypto.randomUUID(), launchEnvironment: launchEnvironmentOf(process.env), timers: realTimers, clock: realClock, boot: bootIdentity(Date.now(), uptime()), scope: runtime.scope("services"), writer, socketPath, conversationsDirectory: join(stateDirectory, "conversations"), files })
    await conversations.bootReconcile(); sessions.wireConversations(conversations)
    const host = startTestHosting({ runtime, stationsRoot, stateDirectory, writer, sessions }); runtime.own(() => host.stop()); sessions.wireHosting(host)
    const hosting = { writer, sessions, host }
    await serveTestDaemon(runtime, hosting, socketPath, { procedures: testProcedures(hosting, { machineFiles: files }), server: { conversations } })
    const rpc = async (name: string, input: Record<string, unknown> = {}) => {
      const response = await fetch(`http://tend.local/v1/rpc/${name}`, { method: "POST", unix: socketPath,
        headers: { "content-type": "application/json" }, body: JSON.stringify(input), signal: AbortSignal.timeout(20_000) })
      const body = await response.json()
      if (response.status !== 200) throw new Error(JSON.stringify(body))
      return body
    }
    await host.tick()
    return { root, stationsRoot, sessions, host, rpc, store: lifecycleStore(rosterPath),
      close: async () => { await runtime.dispose(); await rm(root, { recursive: true, force: true }) } }
  } catch (error) { await runtime.dispose(); await rm(root, { recursive: true, force: true }); throw error }
}

test("the real daemon admits explicit scenarios, tracks children and mail, then archives and reclaims the tree", async () => {
  const fixture = await openFixture()
  const { root, rpc, sessions, store } = fixture
  try {
    const admitted = await rpc("actions.workers.delegate", { role: "frontline", goal: "Supervise a bounded lane", scenario: JSON.stringify({
      kind: "coordinator", tag: "supervisor", lanes: [{ goal: "Inspect one edge case", scenario: { kind: "reporter", tag: "lane" } }], brief: true, synthesize: true,
    }) })
    expect(admitted).toEqual({ status: "accepted", slot: expect.any(String) })
    const entries = await until(async () => { const { entries } = await store.read(); return entries.length === 2 && entries.every((entry) => entry.sessionId) ? entries : undefined })
    const supervisor = entries.find((entry) => entry.slot === admitted.slot)!, lane = entries.find((entry) => entry.slot !== admitted.slot)!
    expect(lane.supervisor).toBe(supervisor.sessionId!)
    expect(lane.root).toBe(supervisor.slot)
    await until(async () => (await events(root)).some((event) => event.kind === "agent" && event.step === "synthesized") || undefined)
    await sessions.pollOnce()
    const mail = await rpc("sessions.messages", { id: supervisor.sessionId })
    expect(mail.messages).toHaveLength(1)
    expect(mail.messages[0].body).toContain("report(Inspect one edge case)")
    const inspection = await rpc("actions.workers.inspect")
    expect(inspection.workers.map((worker: { depth: number }) => worker.depth)).toEqual([0, 1])
    const pids = (await events(root)).flatMap((event) => event.kind === "spawn" ? [event.pid] : [])
    await rpc("sessions.archive", { id: supervisor.sessionId })
    const settled = await store.read()
    expect(settled.cleanup).toEqual([])
    expect(settled.entries.every((entry) => entry.archived)).toBe(true)
    expect(pids).toHaveLength(2)
    for (const pid of pids) expect(() => process.kill(pid, 0)).toThrow()
    for (const entry of entries) await expect(readFile(join(entry.workspace.cwd, "owned.txt"))).rejects.toMatchObject({ code: "ENOENT" })
  } finally { await fixture.close() }
}, 30_000)

test("moving a supervisor detaches its whole remaining subtree under the new root", async () => {
  const fixture = await openFixture()
  const { rpc, store, stationsRoot, host } = fixture
  try {
    await installStation(stationsRoot, "shells", ["terminal.ts", "scenario-program.ts"], `import { defineStation, local } from "tend"
import { processTerminal } from "./terminal"
import { scenarioProgram } from "./scenario-program"
export default defineStation({ starterBoard: "blank", childRoles: [], id: "shells", title: "Shells", machine: local({ terminal: processTerminal(),
  agent: scenarioProgram(${JSON.stringify(process.execPath)}, ${JSON.stringify(runnerPath)}, ${JSON.stringify(fixture.root)}) }) })`)
    await host.tick()
    const admitted = await rpc("actions.workers.delegate", { role: "frontline", goal: "Root", scenario: JSON.stringify({
      kind: "coordinator", tag: "root", lanes: [{ goal: "Middle", scenario: {
        kind: "coordinator", tag: "middle", lanes: [{ goal: "Deep", scenario: { kind: "idle", tag: "deep" } }],
      } }],
    }) })
    const entries = await until(async () => { const { entries } = await store.read(); return entries.length === 3 && entries.every((entry) => entry.sessionId) ? entries : undefined })
    const top = entries.find((entry) => entry.slot === admitted.slot)!, middle = entries.find((entry) => entry.goal === "Middle")!, deep = entries.find((entry) => entry.goal === "Deep")!
    await rpc("sessions.move", { id: top.sessionId, stationId: "shells" })
    const inspected = await rpc("actions.workers.inspect", { root: middle.slot })
    expect(inspected.workers.map((worker: { slot: string; depth: number; root: string; supervisor: string | null }) =>
      ({ slot: worker.slot, depth: worker.depth, root: worker.root, supervisor: worker.supervisor }))).toEqual([
        { slot: middle.slot, depth: 0, root: middle.slot, supervisor: null },
        { slot: deep.slot, depth: 1, root: middle.slot, supervisor: middle.sessionId },
      ])
    expect((await store.read()).entries.find((entry) => entry.slot === deep.slot)?.root).toBe(middle.slot)
  } finally { await fixture.close() }
}, 30_000)
