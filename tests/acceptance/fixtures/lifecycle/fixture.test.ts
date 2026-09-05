import { expect, test } from "bun:test"
import { chmod, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { lifecycleStore } from "./store"
import { lifecycleWorkspaces } from "./workspaces"
import { scenarioEnvironment, scenarioProgram } from "./scenario-program"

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
  const sessionFile = join(root, "session.jsonl")
  const program = scenarioProgram(process.execPath, Bun.fileURLToPath(new URL("./scenario-runner.ts", import.meta.url)))
  const launch = program.command({ sessionFile })
  const child = Bun.spawn([launch.executable, ...launch.args], {
    env: { ...process.env, ...scenarioEnvironment(root)({ kind: "refuse", tag: "refused" }, "An ordinary goal with no markers", null) },
    stdin: "pipe", stdout: "pipe", stderr: "pipe",
  })
  try {
    child.stdin.write(`${JSON.stringify({ id: "prompt-1", type: "prompt", message: "ordinary prompt" })}\n`)
    const reader = child.stdout.getReader()
    const { value } = await reader.read(); reader.releaseLock()
    expect(JSON.parse(new TextDecoder().decode(value))).toMatchObject({ id: "prompt-1", success: false, error: "The acceptance agent refused this prompt." })
    expect(JSON.parse(await readFile(join(root, "conversations", "session.jsonl.json"), "utf8")).pid).toBe(child.pid)
  } finally { child.kill(); await child.exited; await rm(root, { recursive: true, force: true }) }
})
