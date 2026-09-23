import { expect, test } from "bun:test"
import { inProcessDiscoveryWorker } from "../../../../apps/daemon/src/test-support/in-process-discovery-worker"
import { cp, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { createDaemonRuntime } from "../../../../apps/daemon/src/runtime/daemon-runtime"
import { openStateWriter } from "../../../../apps/daemon/src/state/state-writer"
import { createSessionHost } from "../../../../apps/daemon/src/sessions/session-host"
import { createMachineFileStore } from "../../../../apps/daemon/src/machines/machine-files"
import { createConversationHost } from "../../../../apps/daemon/src/conversations/conversation-host"
import { startContextHosting } from "../../../../apps/daemon/src/contexts/context-hosting"
import { startDaemonServer } from "../../../../apps/daemon/src/transport/daemon-server"
import { buildProcedures, makeActionProcedureResolver } from "../../../../apps/daemon/src/transport/procedures"
import { lifecycleStore } from "./store"

const until = async <T>(read: () => Promise<T | undefined>): Promise<T> => {
  const deadline = Date.now() + 20_000
  for (;;) {
    const value = await read()
    if (value !== undefined) return value
    if (Date.now() > deadline) throw new Error("Lifecycle fixture observation timed out.")
    await Bun.sleep(25)
  }
}

const runnerPath = Bun.fileURLToPath(new URL("./scenario-runner.ts", import.meta.url))

/** What scenario-runner.ts appends to events.log, read whole. */
type ScenarioEvent = { at: number } & ({ kind: "spawn"; pid: number } | { kind: "agent"; tag: string; step: string })
const events = async (root: string): Promise<ScenarioEvent[]> =>
  (await readFile(join(root, "events.log"), "utf8")).split("\n").filter(Boolean).map((line) => JSON.parse(line) as ScenarioEvent)

/** Install owned sibling files beside a generated context file; nothing else enters the directory. */
const installContext = async (contextsRoot: string, id: string, files: string[], source: string) => {
  const directory = join(contextsRoot, id)
  await mkdir(directory, { recursive: true })
  for (const file of files) await cp(Bun.fileURLToPath(new URL(file, import.meta.url)), join(directory, file))
  await writeFile(join(directory, "tend.context.ts"), source)
  return directory
}

const openFixture = async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), "tend-lifecycle-daemon-")))
  const runtime = createDaemonRuntime()
  try {
    const contextsRoot = join(root, "contexts")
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
    const directory = await installContext(contextsRoot, "workers", ["context.ts", "store.ts", "workspaces.ts", "scenario-program.ts", "terminal.ts"], `
import { lifecycleContext } from "./context"
import { lifecycleStore } from "./store"
import { lifecycleWorkspaces } from "./workspaces"
import { scenarioEnvironment, scenarioProgram } from "./scenario-program"
import { processTerminal } from "./terminal"
import { createCommandRunner } from "./command"
export default lifecycleContext({
  store: lifecycleStore(${JSON.stringify(rosterPath)}), terminal: processTerminal(),
  program: scenarioProgram(${JSON.stringify(process.execPath)}, ${JSON.stringify(runnerPath)}),
  scenarioEnvironment: scenarioEnvironment(${JSON.stringify(root)}),
  workspaces: tend => lifecycleWorkspaces({ stateHome: ${JSON.stringify(root)}, repository: ${JSON.stringify(repository)}, gitExecutable: ${JSON.stringify(git)}, commands: createCommandRunner(tend) }),
})
`)
    await cp(Bun.fileURLToPath(new URL("../../../../examples/contexts/pr-reviewers/command.ts", import.meta.url)), join(directory, "command.ts"))
    const writer = await openStateWriter({ scope: runtime.scope("writer"), stateDirectory })
    const sessions = createSessionHost({ scope: runtime.scope("services"), writer, socketPath })
    const files = createMachineFileStore({ scope: runtime.scope("services"), machineId: "local", directory: join(stateDirectory, "files") })
    const conversations = createConversationHost({ scope: runtime.scope("services"), writer, socketPath, conversationsDirectory: join(stateDirectory, "conversations"), files })
    await conversations.bootReconcile(); sessions.wireConversations(conversations)
    const host = startContextHosting({ discoveryWorker: inProcessDiscoveryWorker, runtime, contextsRoot, stateDirectory, writer, pollIntervalMs: 0, sessions }); runtime.own(() => host.stop()); sessions.wireHosting(host)
    const server = await startDaemonServer({ scope: runtime.scope("services"), socketPath, writer, views: host.views, conversations,
      procedures: buildProcedures({ sessions, machineFiles: files, drawContext: host.drawContext, actionTools: host.actionTools, releaseMachinePin: async () => {}, reloadContext: host.reload }),
      resolveAgent: sessions.resolveAgent, resolveStartingAgent: sessions.resolveStartingAgent,
      resolveProcedure: makeActionProcedureResolver(host.invokeAction),
    }); runtime.own(() => server.stop())
    const rpc = async (name: string, input: Record<string, unknown> = {}) => {
      const response = await fetch(`http://tend.local/v1/rpc/${name}`, { method: "POST", unix: socketPath,
        headers: { "content-type": "application/json" }, body: JSON.stringify(input), signal: AbortSignal.timeout(20_000) })
      const body = await response.json()
      if (response.status !== 200) throw new Error(JSON.stringify(body))
      return body
    }
    await host.tick()
    return { root, contextsRoot, sessions, host, rpc, store: lifecycleStore(rosterPath),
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
  const { rpc, store, contextsRoot, host } = fixture
  try {
    await installContext(contextsRoot, "shells", ["terminal.ts", "scenario-program.ts"], `import { defineContext, local } from "tend"
import { processTerminal } from "./terminal"
import { scenarioProgram } from "./scenario-program"
export default defineContext({ id: "shells", title: "Shells", machine: local({ terminal: processTerminal(),
  agent: scenarioProgram(${JSON.stringify(process.execPath)}, ${JSON.stringify(runnerPath)}) }) })`)
    await host.tick()
    const admitted = await rpc("actions.workers.delegate", { role: "frontline", goal: "Root", scenario: JSON.stringify({
      kind: "coordinator", tag: "root", lanes: [{ goal: "Middle", scenario: {
        kind: "coordinator", tag: "middle", lanes: [{ goal: "Deep", scenario: { kind: "idle", tag: "deep" } }],
      } }],
    }) })
    const entries = await until(async () => { const { entries } = await store.read(); return entries.length === 3 && entries.every((entry) => entry.sessionId) ? entries : undefined })
    const top = entries.find((entry) => entry.slot === admitted.slot)!, middle = entries.find((entry) => entry.goal === "Middle")!, deep = entries.find((entry) => entry.goal === "Deep")!
    await rpc("sessions.move", { id: top.sessionId, contextId: "shells" })
    const inspected = await rpc("actions.workers.inspect", { root: middle.slot })
    expect(inspected.workers.map((worker: { slot: string; depth: number; root: string; supervisor: string | null }) =>
      ({ slot: worker.slot, depth: worker.depth, root: worker.root, supervisor: worker.supervisor }))).toEqual([
        { slot: middle.slot, depth: 0, root: middle.slot, supervisor: null },
        { slot: deep.slot, depth: 1, root: middle.slot, supervisor: middle.sessionId },
      ])
    expect((await store.read()).entries.find((entry) => entry.slot === deep.slot)?.root).toBe(middle.slot)
  } finally { await fixture.close() }
}, 30_000)
