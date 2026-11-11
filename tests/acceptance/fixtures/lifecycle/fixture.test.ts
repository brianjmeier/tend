import { expect, test } from "bun:test"
import { chmod, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { lifecycleStore } from "./store"
import { lifecycleWorkspaces } from "./workspaces"
import { scenarioEnvironment, scenarioProgram } from "./scenario-program"
import { lifecycleStation } from "./station"
import type { StationProps, SessionMessage, SessionSendInput, Tend } from "tend"

test("admitted intents survive reopening and concurrent updates preserve every slot", async () => {
  const root = await mkdtemp(join(tmpdir(), "tend-lifecycle-store-"))
  try {
    const path = join(root, "roster.json")
    const store = lifecycleStore(path)
    await Promise.all(Array.from({ length: 20 }, (_, index) => store.update((state) => {
      state.cleanup.push({ slot: String(index), sessionId: `sess-${index}`, reason: "archive" })
    })))
    expect((await lifecycleStore(path).read()).cleanup.map((intent) => intent.slot)).toEqual(Array.from({ length: 20 }, (_, index) => String(index)))
    await expect(store.update(() => { throw new Error("refused transition") })).rejects.toThrow("refused transition")
    expect((await store.read()).cleanup).toHaveLength(20)
  } finally { await rm(root, { recursive: true, force: true }) }
})

const reconciliationFixture = async (send: () => Promise<void>) => {
  const root = await mkdtemp(join(tmpdir(), "tend-lifecycle-reconcile-"))
  const store = lifecycleStore(join(root, "roster.json"))
  await store.update(state => {
    state.entries.push({ slot: "lane", sessionId: "lane", role: "background", goal: "Quiet lane",
      origin: { kind: "session", sessionId: "supervisor" }, supervisor: "supervisor", root: "supervisor",
      workspace: { mode: "shared", repository: root, branch: "main", cwd: root } })
    state.observedAlive = { lane: true }
  })
  const messages: SessionMessage[] = []
  const tend = { sessions: {
    messages: async () => ({ messages, nextRevision: messages.length }),
    send: async ({ body }: SessionSendInput) => {
      await send()
      messages.push({ id: String(messages.length + 1), revision: messages.length + 1,
        from: { kind: "station", stationId: "workers" }, body, createdAt: new Date().toISOString(), when: "now", meta: { delivery: "queue" } })
      return { delivery: "queue" as const }
    },
  } } as Tend
  const ports = {
    store, workspaces: () => { throw new Error("Reconciliation does not acquire a workspace.") },
    terminal: { id: "unused", spawn: () => { throw new Error("Reconciliation does not spawn a terminal.") },
      alive: async () => true, kill: async () => {}, attach: () => ({ argv: ["unused"] }) },
    program: scenarioProgram(process.execPath, join(root, "unused.ts"), root), scenarioEnvironment: () => ({}),
  }
  const props = (alive: boolean): StationProps => ({ machine: "local", id: "workers", title: "Workers", sessions: [
    { machine: "local", id: "supervisor", callsign: "called-supervisor", identityRevision: 0, displayName: "Supervisor", alive: true, asks: [] },
    { machine: "local", id: "lane", callsign: "called-lane", identityRevision: 0, displayName: "Lane", alive, asks: [] },
  ], requests: [], asked: [], fallback: null, signal: new AbortController().signal })
  return { owner: () => lifecycleStation(ports), tend, props, store, messages,
    close: () => rm(root, { recursive: true, force: true }) }
}

test("inspect joins an entered loop notification before reconciling its own newer snapshot", async () => {
  const entered = Promise.withResolvers<void>(), release = Promise.withResolvers<void>()
  const fixture = await reconciliationFixture(() => { entered.resolve(); return release.promise })
  const owner = fixture.owner()
  const looping = owner.loop!.run(fixture.tend, fixture.props(false))
  await entered.promise
  const inspecting = Promise.resolve(owner.actions!.inspect!.run(fixture.tend, { sessionId: "lane" } as never,
    { ...fixture.props(true), caller: { kind: "user" }, checked: null, agentChoice: { kind: "not-requested" } }))
  try {
    expect(await Promise.race([inspecting.then(() => "returned"), Bun.sleep(50).then(() => "waiting")])).toBe("waiting")
    expect(fixture.messages).toHaveLength(0)
    release.resolve()
    await looping
    expect(await inspecting).toMatchObject({ workers: [{ sessionId: "lane", state: "running" }] })
    expect(fixture.messages).toHaveLength(1)
    expect(fixture.messages[0].body).toContain("came to rest without reporting")
    const state = await fixture.store.read()
    expect(state.observedAlive?.lane).toBe(true)
    expect(state.entries[0].restNotifiedAt).toBeUndefined()
  } finally { release.resolve(); await looping; await inspecting; await fixture.close() }
})

test("a failed reconciliation keeps its caller's failure and does not poison queued work", async () => {
  const entered = Promise.withResolvers<void>(), release = Promise.withResolvers<void>()
  const failure = new Error("notification send failed")
  let sends = 0
  const fixture = await reconciliationFixture(async () => {
    if (++sends === 1) { entered.resolve(); await release.promise; throw failure }
  })
  const owner = fixture.owner()
  const failed = Promise.resolve(owner.loop!.run(fixture.tend, fixture.props(false))).catch(error => error)
  await entered.promise
  const inspecting = Promise.resolve(owner.actions!.inspect!.run(fixture.tend, { sessionId: "lane" } as never,
    { ...fixture.props(true), caller: { kind: "user" }, checked: null, agentChoice: { kind: "not-requested" } }))
  try {
    release.resolve()
    expect(await failed).toBe(failure)
    expect(await inspecting).toMatchObject({ workers: [{ sessionId: "lane", state: "running" }] })
    await owner.loop!.run(fixture.tend, fixture.props(false))
    expect(fixture.messages).toHaveLength(1)
    expect(sends).toBe(2)
  } finally { release.resolve(); await failed; await Promise.resolve(inspecting).catch(() => {}); await fixture.close() }
})

test("a replacement fixture owner does not inherit the previous owner's held reconciliation", async () => {
  const entered = Promise.withResolvers<void>(), release = Promise.withResolvers<void>()
  const fixture = await reconciliationFixture(() => { entered.resolve(); return release.promise })
  const previous = fixture.owner()
  const looping = previous.loop!.run(fixture.tend, fixture.props(false))
  await entered.promise
  const replacement = fixture.owner()
  const inspecting = Promise.resolve(replacement.actions!.inspect!.run(fixture.tend, { sessionId: "lane" } as never,
    { ...fixture.props(true), caller: { kind: "user" }, checked: null, agentChoice: { kind: "not-requested" } }))
  try {
    await inspecting
    expect(fixture.messages).toHaveLength(0)
    expect(await inspecting).toMatchObject({ workers: [{ sessionId: "lane", state: "running" }] })
  } finally { release.resolve(); await looping; await inspecting; await fixture.close() }
})

test("real Git workspaces share by branch, isolate by slot, and retain a refused cleanup for retry", async () => {
  const root = await mkdtemp(join(tmpdir(), "tend-lifecycle-git-"))
  const commands = { async run(argv: readonly string[], options?: { cwd?: string }) {
    const child = Bun.spawn([...argv], { cwd: options?.cwd, stdout: "pipe", stderr: "pipe" })
    const [exitCode, stdout, stderr] = await Promise.all([child.exited, new Response(child.stdout).text(), new Response(child.stderr).text()])
    return { exitCode, stdout, stderr }
  } }
  const gitExecutable = Bun.which("git")!
  const repository = join(root, "repository")
  try {
    expect((await commands.run([gitExecutable, "init", "--initial-branch=main", repository])).exitCode).toBe(0)
    await writeFile(join(repository, "owned.txt"), "fixture-owned\n")
    expect((await commands.run([gitExecutable, "add", "."], { cwd: repository })).exitCode).toBe(0)
    expect((await commands.run([gitExecutable, "-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "commit", "-m", "fixture"], { cwd: repository })).exitCode).toBe(0)
    const workspaces = lifecycleWorkspaces({ stateHome: root, repository, gitExecutable, commands })
    const own = workspaces.describe("one"), peer = workspaces.describe("two")
    const shared = workspaces.describe("three", { mode: "shared" })
    expect(shared).toEqual(workspaces.describe("four", { mode: "shared" }))
    await workspaces.prepare(own); await workspaces.prepare(peer)
    const held = Promise.withResolvers<void>(), cloned = Promise.withResolvers<void>()
    let cloneCalls = 0
    const heldCommands = { async run(argv: readonly string[], options?: { cwd?: string }) {
      cloneCalls++
      const answer = await commands.run(argv, options)
      cloned.resolve()
      await held.promise
      return answer
    } }
    const sharedPorts = { stateHome: root, repository, gitExecutable, commands: heldCommands }
    const first = lifecycleWorkspaces(sharedPorts).prepare(shared)
    await cloned.promise
    let secondReady = false
    const second = lifecycleWorkspaces(sharedPorts).prepare(shared).then(() => { secondReady = true })
    try {
      await Bun.sleep(25)
      expect(secondReady).toBe(false)
      expect(cloneCalls).toBe(1)
    } finally { held.resolve(); await Promise.all([first, second]) }
    expect(await readFile(join(own.cwd, "owned.txt"), "utf8")).toBe("fixture-owned\n")
    const managedRoot = join(root, "workers", "workspaces")
    await chmod(managedRoot, 0o500)
    try { await expect(workspaces.reclaim("one", own)).rejects.toThrow() }
    finally { await chmod(managedRoot, 0o700) }
    expect((await stat(own.cwd)).isDirectory()).toBe(true)
    await workspaces.reclaim("one", own)
    await expect(stat(own.cwd)).rejects.toMatchObject({ code: "ENOENT" })
    await workspaces.reclaim("three", shared)
    expect((await stat(shared.cwd)).isDirectory()).toBe(true)
    expect((await stat(peer.cwd)).isDirectory()).toBe(true)
  } finally { await rm(root, { recursive: true, force: true }) }
})

test("the declared program launches its exact executable and refuses a configured prompt over JSONL", async () => {
  const root = await mkdtemp(join(tmpdir(), "tend-lifecycle-program-"))
  const sessionId = "fixture-session"
  const stateDir = join(root, "state", "conversations", sessionId)
  const program = scenarioProgram(process.execPath, Bun.fileURLToPath(new URL("./scenario-runner.ts", import.meta.url)), root)
  const launch = program.command({ newId: () => "11111111-1111-4111-8111-111111111111", stateDir })
  const child = Bun.spawn([launch.executable, ...launch.args], {
    env: { ...process.env, ...scenarioEnvironment(root)({ kind: "refuse", tag: "refused" }, "An ordinary goal with no markers", null) },
    stdin: "pipe", stdout: "pipe", stderr: "pipe",
  })
  try {
    child.stdin.write(`${JSON.stringify({ id: "prompt-1", type: "prompt", message: "ordinary prompt" })}\n`)
    const reader = child.stdout.getReader()
    const { value } = await reader.read(); reader.releaseLock()
    expect(JSON.parse(new TextDecoder().decode(value))).toMatchObject({ id: "prompt-1", success: false, error: "The acceptance agent refused this prompt." })
    const ledger = JSON.parse(await readFile(join(root, "conversations", `${sessionId}.json`), "utf8"))
    expect(ledger.pid).toBe(child.pid)
    expect(ledger.sessionFile).toBe(join(stateDir, "session.jsonl"))
  } finally { child.kill(); await child.exited; await rm(root, { recursive: true, force: true }) }
})
