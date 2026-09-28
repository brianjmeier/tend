import { expect, test } from "bun:test"
import type { AgentProgram } from "../../../../packages/tend/src/index"
import { createDaemonRuntime } from "../runtime/daemon-runtime"
import { ForeignWorkUnjoinedError } from "../runtime/foreign-work"
import { codexModelRows, discoverModelRows, opencodeModelRows, prepareManagedModelCatalogs } from "./managed-model-discovery"

const program = (protocol: "codex-app-server" | "opencode-models"): AgentProgram => ({
  id: protocol, transport: {} as AgentProgram["transport"], command: () => ({ executable: "unused", args: [] }),
  modelDiscovery: { protocol, command: () => ({ executable: "unused", args: protocol === "opencode-models" ? ["models"] : [] }) },
})

test("Codex inventory takes exact selectable values and explicit upgrade metadata", () => {
  expect(codexModelRows([{ data: [
    { id: "preset-id", model: "underlying-slug", displayName: "Real", hidden: false, inputModalities: ["text", "image"] },
    { id: "gpt-old", model: "gpt-old", displayName: "Old", upgrade: "preset-id", hidden: false },
    { id: "gpt-hidden", model: "gpt-hidden", displayName: "Hidden", hidden: true },
  ] }])).toEqual([
    { value: "preset-id", name: "Real", input: ["text", "image"] },
    { value: "gpt-old", name: "Old", legacy: true },
  ])
})

test("OpenCode inventory retains exact CLI routes without invented prices", () => {
  expect(opencodeModelRows("a/one\nb/two-with/slash\n")).toEqual([
    { value: "a/one", provider: "a", id: "one", name: "one" },
    { value: "b/two-with/slash", provider: "b", id: "two-with/slash", name: "two-with/slash" },
  ])
  expect(() => opencodeModelRows("secret token\n")).toThrow(/unavailable/)
  expect(() => opencodeModelRows("a/one\na/one\n")).toThrow(/unavailable/)
  expect(() => opencodeModelRows("a/one\n".repeat(513))).toThrow(/unavailable/)
})

test("Codex discovery sends initialize and model/list only, with no thread or prompt", async () => {
  const seen: string[] = []
  const script = `import { createInterface } from "node:readline";
    for await (const line of createInterface({ input: process.stdin })) {
      const f = JSON.parse(line); if (!f.method) continue;
      if (f.method === "initialize") console.log(JSON.stringify({ id: f.id, result: { userAgent: "fake" } }));
      else if (f.method === "model/list") console.log(JSON.stringify({ id: f.id, result: { data: [{ id: "exact", model: "underlying", displayName: "Exact", hidden: false }], nextCursor: null } }));
      else if (f.method !== "initialized") console.log(JSON.stringify({ id: f.id, error: { message: "unexpected" } }));
    }`
  const rows = await discoverModelRows(program("codex-app-server"), process.cwd(), new AbortController().signal,
    (command, options) => { seen.push(...command); return Bun.spawn([process.execPath, "-e", script], options) })
  expect(rows).toEqual([{ value: "exact", name: "Exact" }])
  expect(seen).toEqual(["unused"])
})

test("OpenCode discovery runs only models in the project directory, with no prompt/session", async () => {
  const script = `console.log('mine/live');`
  let argv: string[] = []
  const cwd = process.cwd()
  const rows = await discoverModelRows(program("opencode-models"), cwd, new AbortController().signal,
    (command, options) => { argv = command; expect(options.cwd).toBe(cwd); return Bun.spawn([process.execPath, "-e", script], options) })
  expect(rows).toEqual([{ value: "mine/live", provider: "mine", id: "live", name: "live" }])
  expect(argv).toEqual(["unused", "models"])
})

test("OpenCode rejects nonzero and oversized fake output and cancels a silent child", async () => {
  const fake = (script: string) => (_command: string[], options: Parameters<typeof Bun.spawn>[1]) =>
    Bun.spawn([process.execPath, "-e", script], options as never)
  await expect(discoverModelRows(program("opencode-models"), process.cwd(), new AbortController().signal,
    fake(`console.log('mine/live'); process.exit(3)`) as never)).rejects.toThrow(/unavailable/)
  await expect(discoverModelRows(program("opencode-models"), process.cwd(), new AbortController().signal,
    fake(`console.log('mine/' + 'x'.repeat(1024 * 1024))`) as never)).rejects.toThrow(/unavailable/)
  const controller = new AbortController()
  const waiting = discoverModelRows(program("opencode-models"), process.cwd(), controller.signal,
    fake(`process.stdin.resume()`) as never)
  controller.abort()
  await expect(waiting).rejects.toThrow(/unavailable/)
})

test("discovery bounds an unresponsive stdout cancel and child exit", async () => {
  const controller = new AbortController()
  let killed = false
  const waiting = discoverModelRows(program("opencode-models"), process.cwd(), controller.signal,
    () => ({
      pid: 0,
      exitCode: null,
      stdout: new ReadableStream<Uint8Array>({
        pull: () => new Promise<void>(() => {}),
        cancel: () => new Promise<void>(() => {}),
      }),
      stdin: { write() {}, flush: async () => {} },
      exited: new Promise<number>(() => {}),
      kill() { killed = true },
    }) as never)
  controller.abort()
  const started = Date.now()
  let failure: unknown
  try { await waiting } catch (error) { failure = error }
  expect(killed).toBe(true)
  expect(Date.now() - started).toBeLessThan(5_000)
  expect(failure).toMatchObject({ cause: expect.any(ForeignWorkUnjoinedError) })
})

test("discovery bounds an unresponsive stdin flush after kill", async () => {
  const controller = new AbortController()
  const waiting = discoverModelRows(program("codex-app-server"), process.cwd(), controller.signal,
    () => ({
      pid: 0,
      exitCode: null,
      stdout: new ReadableStream<Uint8Array>(),
      stdin: { write() {}, flush: () => new Promise<void>(() => {}) },
      exited: Promise.resolve(0),
      kill() {},
    }) as never)
  controller.abort()
  await expect(waiting).rejects.toMatchObject({ cause: expect.any(ForeignWorkUnjoinedError) })
})

test("completed discovery never signals an exited child's reused group number", async () => {
  const groupCalls: number[] = []
  let childKills = 0
  const rows = await discoverModelRows(program("opencode-models"), process.cwd(), new AbortController().signal,
    () => ({
      pid: 12345,
      exitCode: 0,
      stdout: new ReadableStream<Uint8Array>({ start(controller) { controller.enqueue(new TextEncoder().encode("provider/live\n")); controller.close() } }),
      stdin: { write() {}, flush: async () => {} },
      exited: Promise.resolve(0),
      kill() { childKills++ },
    }) as never,
    { signal(pgid) { groupCalls.push(pgid); return true } })
  expect(rows[0]?.value).toBe("provider/live")
  expect(groupCalls).toEqual([])
  expect(childKills).toBe(0)
})

test("a live child is signalled and its exit joined on abort", async () => {
  const groupCalls: number[] = []
  let childKills = 0
  let exitCode: number | null = null
  let exit!: (value: number) => void
  const exited = new Promise<number>(resolve => { exit = resolve })
  const controller = new AbortController()
  const waiting = discoverModelRows(program("opencode-models"), process.cwd(), controller.signal,
    () => ({
      pid: 12345,
      get exitCode() { return exitCode },
      stdout: new ReadableStream<Uint8Array>(),
      stdin: { write() {}, flush: async () => {} },
      exited,
      kill() { childKills++; exitCode = 0; exit(0) },
    }) as never,
    { signal(pgid) { groupCalls.push(pgid); return true } })
  controller.abort()
  await expect(waiting).rejects.toThrow(/unavailable/)
  expect(groupCalls).toEqual([12345])
  expect(childKills).toBe(1)
})

test("activation cache reads never start discovery and retirement cancels its refresh owner", async () => {
  const runtime = createDaemonRuntime()
  const scope = runtime.scope("hosting")
  const selected = program("codex-app-server")
  let calls = 0
  const managed = prepareManagedModelCatalogs([selected], [selected], process.cwd(), async () => {
    calls++
    return [{ value: "exact", name: "Exact" }]
  })
  const read = managed.programs[0]!.modelCatalog!
  await expect(read({ signal: new AbortController().signal })).rejects.toThrow(/unavailable/)
  expect(calls).toBe(0)
  managed.start(scope)
  managed.start(scope)
  for (let i = 0; i < 100; i++) {
    try { await read({ signal: new AbortController().signal }); break }
    catch { await Bun.sleep(5) }
  }
  expect(calls).toBe(1)
  expect((await read({ signal: new AbortController().signal })).rows).toEqual([{ value: "exact", name: "Exact" }])
  await read({ signal: new AbortController().signal })
  expect(calls).toBe(1)
  await scope.close()
  await expect(read({ signal: new AbortController().signal })).rejects.toThrow(/unavailable/)
  await runtime.dispose()
  expect(calls).toBe(1)
})

test("activation skips undeclared shipped peers and preserves an authored cache", () => {
  const selected = program("codex-app-server")
  const undeclared = program("opencode-models")
  const authored = { ...program("opencode-models"), modelCatalog: async () => ({ rows: [{ value: "own", name: "Own" }], updatedAt: new Date().toISOString(), stale: false, selectable: true }) }
  const managed = prepareManagedModelCatalogs([selected, undeclared, authored], [selected, authored], process.cwd())
  expect(managed.programs[0]!.modelCatalog).toBeDefined()
  expect(managed.programs[1]!.modelCatalog).toBeUndefined()
  expect(managed.programs[2]).toBe(authored)
})

test("class-backed programs keep prototype, nonenumerable state and private launch methods", async () => {
  class AuthoredProgram implements AgentProgram {
    #executable = process.execPath
    readonly transport = {} as AgentProgram["transport"]
    get id() { return "class-backed" }
    get modelDiscovery() {
      return { protocol: "opencode-models" as const, command: () => ({ executable: this.#executable, args: ["--pure", "models"] }) }
    }
    command() { return { executable: this.#executable, args: ["-e", "process.stdout.write('launched')"] } }
  }
  const authored = new AuthoredProgram()
  Object.defineProperty(authored, "install", { value: "install class-backed agent", enumerable: false })
  const runtime = createDaemonRuntime()
  const scope = runtime.scope("hosting")
  const managed = prepareManagedModelCatalogs([authored], [authored], process.cwd(), async candidate => {
    expect(candidate).toBe(authored)
    return [{ value: "provider/model", name: "model" }]
  })
  const offered = managed.programs[0]!
  expect(offered).toBeInstanceOf(AuthoredProgram)
  expect(offered.id).toBe("class-backed")
  expect(offered.install).toBe("install class-backed agent")
  expect(Object.keys(offered)).not.toContain("install")
  const launch = offered.command({ stateDir: "", environment: {} } as never)
  expect(launch).toEqual({ executable: process.execPath, args: ["-e", "process.stdout.write('launched')"] })
  const child = Bun.spawn([launch.executable, ...launch.args], { stdout: "pipe" })
  expect(await new Response(child.stdout).text()).toBe("launched")
  expect(await child.exited).toBe(0)
  expect(offered.modelDiscovery?.command({ environment: {} })).toEqual({ executable: process.execPath, args: ["--pure", "models"] })
  managed.start(scope)
  for (let i = 0; i < 100; i++) {
    try { await offered.modelCatalog!({ signal: new AbortController().signal }); break }
    catch { await Bun.sleep(5) }
  }
  expect((await offered.modelCatalog!({ signal: new AbortController().signal })).rows).toEqual([{ value: "provider/model", name: "model" }])
  await runtime.dispose()
})
