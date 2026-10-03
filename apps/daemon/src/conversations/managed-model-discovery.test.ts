import { hostProcessGroupSignals } from "./process-groups"
import { expect, test } from "bun:test"
import { mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { pi, opencode } from "../../../../packages/tend/src/agents"
import type { AgentProgram } from "../../../../packages/tend/src/index"
import { claudeModelRows } from "../../../../packages/tend/src/claude-code-transport"
import { createDaemonRuntime } from "../runtime/daemon-runtime"
import { publicModelCatalog } from "./resting-model-catalog"
import { ForeignWorkUnjoinedError } from "../runtime/foreign-work"
import { codexModelInventory, codexModelRows } from "../../../../packages/tend/src/codex-transport"
import { piModelInventory } from "../../../../packages/tend/src/pi-transport"
import { createModelCatalogShelf, discoverModelInventory, opencodeModelRows, prepareManagedModelCatalogs } from "./managed-model-discovery"
import { testClock } from "../../../../packages/protocol/src/test-clock"

const program = (protocol: "pi-rpc" | "claude-initialize" | "codex-app-server" | "opencode-models"): AgentProgram => ({
  id: protocol, transport: {} as AgentProgram["transport"], command: () => ({ executable: "unused", args: [] }),
  modelDiscovery: { protocol, command: () => ({ executable: "unused", args: protocol === "opencode-models" ? ["models"] : [] }) },
})

const claudeResponse = (models: unknown, id = "tend-model-catalog") => JSON.stringify({
  type: "control_response", response: { subtype: "success", request_id: id, response: { models } },
}) + "\n"

test("Claude inventory keeps exact selectable values and display names, names Claude Code's own pick by its model, and invents no entitlement or price facts", () => {
  expect(claudeModelRows([
    { value: "default", displayName: "Default (recommended)", resolvedModel: "claude-opus-5-5", description: "$4/$20 per Mtok" },
    { value: "sonnet[1m]", displayName: "Sonnet · 1M", resolvedModel: "claude-sonnet-5" },
    { value: "provider/model:latest", displayName: "Custom route" },
    { value: "provider alias", displayName: "Spaced alias" },
  ])).toEqual([
    { value: "default", name: "Opus 5.5 (Claude Code's default)" },
    { value: "sonnet[1m]", name: "Sonnet · 1M" },
    { value: "provider/model:latest", name: "Custom route" },
    { value: "provider alias", name: "Spaced alias" },
  ])
  for (const bad of [[], [{ value: "bad\nsecret", displayName: "Bad" }],
    [{ value: "ok", displayName: "Good" }, { value: "ok", displayName: "Duplicate" }],
    [{ value: "ok", displayName: "bad\u0000name" }], Array.from({ length: 513 }, (_, i) => ({ value: `m${i}`, displayName: `M${i}` }))]) {
    expect(() => claudeModelRows(bad)).toThrow(/unavailable/)
  }
})

test("Claude discovery sends one initialize control frame, closes stdin and reaps before publishing", async () => {
  const directory = mkdtempSync(join(tmpdir(), "tend-claude-fake-"))
  const captured = join(directory, "stdin.json")
  const script = `import { writeFileSync } from "node:fs";
    let text = ""; process.stdin.setEncoding("utf8");
    process.stdin.on("data", chunk => {
      text += chunk;
      if (text.includes("\\n")) process.stdout.write(${JSON.stringify(claudeResponse([{ value: "sonnet[1m]", displayName: "Sonnet · 1M" }]))});
    });
    process.stdin.on("end", () => { writeFileSync(${JSON.stringify(captured)}, JSON.stringify(text.trim().split("\\n").map(JSON.parse))); process.exit(0) });`
  let argv: string[] = []
  try {
    const rows = await discoverModelInventory(program("claude-initialize"), directory, new AbortController().signal,
      { spawn: (command, options) => { argv = command; expect(options.cwd).toBe(directory); return Bun.spawn([process.execPath, "-e", script], options) }, timers: testClock().timers, environment: {}, groupSignals: hostProcessGroupSignals })
    expect(argv).toEqual(["unused"])
    expect(rows).toEqual({ rows: [{ value: "sonnet[1m]", name: "Sonnet · 1M" }] })
    expect(JSON.parse(readFileSync(captured, "utf8"))).toEqual([{ type: "control_request", request_id: "tend-model-catalog", request: { subtype: "initialize" } }])
  } finally { rmSync(directory, { recursive: true, force: true }) }
})

test("Claude discovery refuses mismatched, extra, malformed and oversized frames without leaking their text", async () => {
  const badOutputs = [
    claudeResponse([{ value: "ok", displayName: "OK" }], "stranger"),
    JSON.stringify({ type: "control_response", response: { subtype: "error", request_id: "tend-model-catalog", error: "secret-token" } }) + "\n",
    JSON.stringify({ type: "control_request", request_id: "secret", request: { subtype: "can_use_tool" } }) + "\n",
    claudeResponse([{ value: "ok", displayName: "OK" }]) + JSON.stringify({ type: "user", message: "secret" }) + "\n",
    "secret-not-json\n",
  ]
  const scripts = badOutputs.map(output => `process.stdout.write(${JSON.stringify(output)}); process.stdin.resume();`)
  scripts.push(`process.stdout.write(JSON.stringify({ type: "control_response", response: { subtype: "success", request_id: "tend-model-catalog", response: { models: [{ value: "x".repeat(1024 * 1024), displayName: "secret" }] } } }) + "\\n"); process.stdin.resume();`)
  for (const script of scripts) {
    let failure: unknown
    try {
      await discoverModelInventory(program("claude-initialize"), process.cwd(), new AbortController().signal,
        { spawn: (_command, options) => Bun.spawn([process.execPath, "-e", script], options), timers: testClock().timers, environment: {}, groupSignals: hostProcessGroupSignals })
    } catch (error) { failure = error }
    expect(String(failure)).toContain("unavailable")
    expect(String(failure)).not.toContain("secret")
  }
})

test("Claude discovery keeps the Worker's provider auth, removes Tend credentials, and rejects nonzero exit", async () => {
  const script = `process.stdin.once("data", () => process.stdout.write(${JSON.stringify(claudeResponse([{ value: "exact", displayName: "Exact" }]))})); process.stdin.on("end", () => process.exit(7));`
  const providerAuth = {
    ANTHROPIC_API_KEY: "provider-key",
    ANTHROPIC_AUTH_TOKEN: "provider-auth-token",
    CLAUDE_CODE_OAUTH_TOKEN: "provider-oauth-token",
    CLAUDE_CODE_OAUTH_REFRESH_TOKEN: "provider-refresh-token",
  }
  const candidate: AgentProgram = { ...program("claude-initialize"),
    command: () => ({ executable: "unused", args: [], env: providerAuth }),
    modelDiscovery: {
      protocol: "claude-initialize", command: () => ({ executable: "unused", args: [], env: {
        TEND_SOCKET: "/secret.sock", TEND_SESSION_TOKEN: "secret-token", ...providerAuth, CUSTOM_SAFE: "kept",
      } }),
  } }
  const workerEnv = candidate.command({ stateDir: "unused", environment: {} }).env!
  let failure: unknown
  try { await discoverModelInventory(candidate, process.cwd(), new AbortController().signal,
    { spawn: (_command, options) => {
      expect(options.env.TEND_SOCKET).toBeUndefined()
      expect(options.env.TEND_SESSION_TOKEN).toBeUndefined()
      for (const key of Object.keys(providerAuth)) expect(options.env[key]).toBe(workerEnv[key])
      expect(options.env.CUSTOM_SAFE).toBe("kept")
      return Bun.spawn([process.execPath, "-e", script], options)
    }, timers: testClock().timers, environment: {}, groupSignals: hostProcessGroupSignals }) } catch (error) { failure = error }
  expect(String(failure)).toContain("unavailable")
  for (const secret of Object.values(providerAuth)) expect(String(failure)).not.toContain(secret)
})

test("Claude discovery does not publish the catalog before its child exits", async () => {
  const clock = testClock()
  const exited = Promise.withResolvers<number>()
  const closed = Promise.withResolvers<void>()
  let exitCode: number | null = null
  let returned = false
  const waiting = discoverModelInventory(program("claude-initialize"), process.cwd(), new AbortController().signal,
    { spawn: () => ({
      pid: 0,
      get exitCode() { return exitCode },
      stdout: new ReadableStream<Uint8Array>({ start(controller) {
        controller.enqueue(new TextEncoder().encode(claudeResponse([{ value: "ready", displayName: "Ready" }])))
        controller.close()
      } }),
      stdin: { write() {}, flush: async () => {}, end() { closed.resolve() } },
      exited: exited.promise,
      kill() {},
    }) as never, timers: clock.timers, environment: {}, groupSignals: hostProcessGroupSignals }).finally(() => { returned = true })
  await closed.promise
  await clock.advance(10)
  expect(returned).toBe(false)
  exitCode = 0
  exited.resolve(0)
  expect(await waiting).toEqual({ rows: [{ value: "ready", name: "Ready" }] })
})

test("Claude discovery aborts and reaps a silent no-prompt child", async () => {
  const controller = new AbortController()
  let child: Bun.Subprocess | undefined
  const waiting = discoverModelInventory(program("claude-initialize"), process.cwd(), controller.signal,
    { spawn: (_command, options) => {
      child = Bun.spawn([process.execPath, "-e", "process.stdin.resume()"], options)
      return child as never
    }, timers: testClock().timers, environment: {}, groupSignals: hostProcessGroupSignals })
  controller.abort()
  await expect(waiting).rejects.toThrow(/unavailable/)
  expect(child).toBeDefined()
  expect(await child!.exited).toBeNumber()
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

test("the resting catalog carries effective configuration and opaque alias names separately into Settings", () => {
  const answer = publicModelCatalog({
    rows: [{ value: "gpt-configured", name: "Configured" }],
    nativeDefault: { scope: "workspace", model: { value: "gpt-configured", name: "Configured" }, effort: "high" },
    aliases: { scope: "workspace", rows: [{ value: "default", name: "Opus 5.5" }] },
    observationCwd: "/private/secret/project",
    updatedAt: "2026-10-02T00:00:00.000Z", stale: false, selectable: true,
  }, true)
  expect(answer.models).toMatchObject({ catalog: { nativeDefault: { scope: "workspace", model: { value: "gpt-configured", name: "Configured" }, effort: "high" }, aliases: { scope: "workspace", rows: [{ value: "default", name: "Opus 5.5" }] } } })
  expect(JSON.stringify(answer)).not.toContain("observationCwd")
  expect(() => publicModelCatalog({ rows: [{ value: "opus", name: "Opus" }], nativeDefault: { scope: "workspace", model: { value: "secret\nmodel" } },
    updatedAt: "2026-10-02T00:00:00.000Z", stale: false, selectable: true }, true)).toThrow(/unavailable/)
  expect(() => publicModelCatalog({ rows: [{ value: "opus", name: "Opus" }], aliases: { scope: "workspace", rows: [{ value: "default", name: "secret\nlabel" }] },
    updatedAt: "2026-10-02T00:00:00.000Z", stale: false, selectable: true }, true)).toThrow(/unavailable/)
})

test("Codex's recommended model is not its effective configured model or effort", () => {
  const pages = [{ data: [
    { id: "gpt-recommended", model: "gpt-recommended", displayName: "Recommended", isDefault: true, defaultReasoningEffort: "medium" },
    { id: "gpt-configured", model: "gpt-configured", displayName: "Configured", isDefault: false, defaultReasoningEffort: "low" },
  ] }]
  expect(codexModelInventory(pages, { config: { model: "gpt-configured", model_reasoning_effort: "high" } }).nativeDefault).toEqual({ scope: "workspace", model: { value: "gpt-configured", name: "Configured" }, effort: "high" })
  expect(codexModelInventory(pages, { config: { model: null, model_reasoning_effort: null } }).nativeDefault).toBeUndefined()
})

test("Pi's state names the configured launch model and thinking level, not the first available model", () => {
  expect(piModelInventory(
    { model: { provider: "litellm", id: "opus", name: "Opus" }, thinkingLevel: "medium" },
    { models: [{ provider: "litellm", id: "sonnet", name: "Sonnet" }, { provider: "litellm", id: "opus", name: "Opus" }] },
  )).toEqual({
    rows: [{ value: "litellm/sonnet", provider: "litellm", id: "sonnet", name: "Sonnet" }, { value: "litellm/opus", provider: "litellm", id: "opus", name: "Opus" }],
    nativeDefault: { scope: "workspace", model: { value: "litellm/opus", name: "Opus" }, effort: "medium" },
  })
})

test("Pi no-session RPC probes the configured launch flags without a prompt or saved session", async () => {
  const directory = mkdtempSync(join(tmpdir(), "tend-pi-inventory-"))
  const captured = join(directory, "commands.json")
  const script = `import { createInterface } from "node:readline"; import { writeFileSync } from "node:fs";
    const commands = []; for await (const line of createInterface({ input: process.stdin })) {
      const frame = JSON.parse(line); commands.push(frame.type);
      if (frame.type === "get_state") console.log(JSON.stringify({ type: "response", id: frame.id, command: frame.type, success: true, data: { model: { provider: "litellm", id: "opus", name: "Opus" }, thinkingLevel: "high" } }));
      if (frame.type === "get_available_models") console.log(JSON.stringify({ type: "response", id: frame.id, command: frame.type, success: true, data: { models: [{ provider: "litellm", id: "opus", name: "Opus" }] } }));
    } writeFileSync(${JSON.stringify(captured)}, JSON.stringify(commands));`
  const configured = pi({ executable: "pi", args: ["--model-profile", "sub"] })
  let args: string[] = []
  try {
    const inventory = await discoverModelInventory(configured, directory, new AbortController().signal,
      { spawn: (command, options) => { args = command; return Bun.spawn([process.execPath, "-e", script], options) }, timers: testClock().timers,
        environment: { HOME: directory, XDG_CONFIG_HOME: join(directory, "config"), XDG_STATE_HOME: join(directory, "state") }, groupSignals: hostProcessGroupSignals })
    expect(inventory.nativeDefault).toEqual({ scope: "workspace", model: { value: "litellm/opus", name: "Opus" }, effort: "high" })
    expect(args).toContain("--model-profile")
    expect(args).toContain("sub")
    expect(args).toContain("--no-session")
    expect(args).not.toContain("--session")
    expect(JSON.parse(readFileSync(captured, "utf8"))).toEqual(["get_state", "get_available_models"])
  } finally { rmSync(directory, { recursive: true, force: true }) }
})

test("OpenCode's captured config supplies its model without leaking the config into its inventory", async () => {
  const configured = opencode({ executable: "opencode" })
  const inventory = await discoverModelInventory(configured, process.cwd(), new AbortController().signal,
    { spawn: (_command, options) => Bun.spawn([process.execPath, "-e", "console.log('provider/selected')"], options),
      timers: testClock().timers, environment: { OPENCODE_CONFIG_CONTENT: JSON.stringify({ model: "provider/selected", permission: { edit: "ask" } }) }, groupSignals: hostProcessGroupSignals })
  expect(inventory.nativeDefault).toEqual({ scope: "environment", model: { value: "provider/selected", name: "selected" } })
  expect(JSON.stringify(inventory)).not.toContain("permission")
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

test("Codex discovery reads effective config and selectable models, with no thread or prompt", async () => {
  const seen: string[] = []
  const script = `import { createInterface } from "node:readline";
    for await (const line of createInterface({ input: process.stdin })) {
      const f = JSON.parse(line); if (!f.method) continue;
      if (f.method === "initialize") console.log(JSON.stringify({ id: f.id, result: { userAgent: "fake" } }));
      else if (f.method === "config/read") console.log(JSON.stringify({ id: f.id, result: { config: { model: "exact", model_reasoning_effort: "high" }, origins: {} } }));
      else if (f.method === "model/list") console.log(JSON.stringify({ id: f.id, result: { data: [{ id: "exact", model: "underlying", displayName: "Exact", hidden: false, isDefault: false }], nextCursor: null } }));
      else if (f.method !== "initialized") console.log(JSON.stringify({ id: f.id, error: { message: "unexpected" } }));
    }`
  const rows = await discoverModelInventory(program("codex-app-server"), process.cwd(), new AbortController().signal,
    { spawn: (command, options) => { seen.push(...command); return Bun.spawn([process.execPath, "-e", script], options) }, timers: testClock().timers, environment: {}, groupSignals: hostProcessGroupSignals })
  expect(rows).toEqual({ rows: [{ value: "exact", name: "Exact" }], nativeDefault: { scope: "workspace", model: { value: "exact", name: "Exact" }, effort: "high" } })
  expect(seen).toEqual(["unused"])
})

test("OpenCode discovery runs only models in the project directory, with no prompt/session", async () => {
  const script = `console.log('mine/live');`
  let argv: string[] = []
  const cwd = process.cwd()
  const rows = await discoverModelInventory(program("opencode-models"), cwd, new AbortController().signal,
    { spawn: (command, options) => { argv = command; expect(options.cwd).toBe(cwd); return Bun.spawn([process.execPath, "-e", script], options) }, timers: testClock().timers, environment: {}, groupSignals: hostProcessGroupSignals })
  expect(rows).toEqual({ rows: [{ value: "mine/live", provider: "mine", id: "live", name: "live" }] })
  expect(argv).toEqual(["unused", "models"])
})

test("OpenCode rejects nonzero and oversized fake output and cancels a silent child", async () => {
  const fake = (script: string) => (_command: string[], options: Parameters<typeof Bun.spawn>[1]) =>
    Bun.spawn([process.execPath, "-e", script], options as never)
  await expect(discoverModelInventory(program("opencode-models"), process.cwd(), new AbortController().signal,
    { spawn: fake(`console.log('mine/live'); process.exit(3)`) as never, timers: testClock().timers, environment: {}, groupSignals: hostProcessGroupSignals })).rejects.toThrow(/unavailable/)
  await expect(discoverModelInventory(program("opencode-models"), process.cwd(), new AbortController().signal,
    { spawn: fake(`console.log('mine/' + 'x'.repeat(1024 * 1024))`) as never, timers: testClock().timers, environment: {}, groupSignals: hostProcessGroupSignals })).rejects.toThrow(/unavailable/)
  const controller = new AbortController()
  const waiting = discoverModelInventory(program("opencode-models"), process.cwd(), controller.signal,
    { spawn: fake(`process.stdin.resume()`) as never, timers: testClock().timers, environment: {}, groupSignals: hostProcessGroupSignals })
  controller.abort()
  await expect(waiting).rejects.toThrow(/unavailable/)
})

test("discovery bounds an unresponsive stdout cancel and child exit", async () => {
  const clock = testClock()
  const controller = new AbortController()
  let killed = false
  const waiting = discoverModelInventory(program("opencode-models"), process.cwd(), controller.signal,
    { spawn: () => ({
      pid: 0,
      exitCode: null,
      stdout: new ReadableStream<Uint8Array>({
        pull: () => new Promise<void>(() => {}),
        cancel: () => new Promise<void>(() => {}),
      }),
      stdin: { write() {}, flush: async () => {} },
      exited: new Promise<number>(() => {}),
      kill() { killed = true },
    }) as never, timers: clock.timers, environment: {}, groupSignals: hostProcessGroupSignals })
  const outcome = waiting.catch(error => error)
  controller.abort()
  while (!clock.pending().includes(3_000)) await new Promise<void>(resolve => setImmediate(resolve))
  await clock.advance(3_000)
  const failure = await outcome
  expect(killed).toBe(true)
  expect(failure).toMatchObject({ cause: expect.any(ForeignWorkUnjoinedError) })
})

test("discovery bounds an unresponsive stdin flush after kill", async () => {
  const clock = testClock()
  const controller = new AbortController()
  const waiting = discoverModelInventory(program("codex-app-server"), process.cwd(), controller.signal,
    { spawn: () => ({
      pid: 0,
      exitCode: null,
      stdout: new ReadableStream<Uint8Array>(),
      stdin: { write() {}, flush: () => new Promise<void>(() => {}) },
      exited: Promise.resolve(0),
      kill() {},
    }) as never, timers: clock.timers, environment: {}, groupSignals: hostProcessGroupSignals })
  const outcome = waiting.catch(error => error)
  controller.abort()
  while (!clock.pending().includes(3_000)) await new Promise<void>(resolve => setImmediate(resolve))
  await clock.advance(3_000)
  expect(await outcome).toMatchObject({ cause: expect.any(ForeignWorkUnjoinedError) })
})

test("completed discovery never signals an exited child's reused group number", async () => {
  const groupCalls: number[] = []
  let childKills = 0
  const rows = await discoverModelInventory(program("opencode-models"), process.cwd(), new AbortController().signal,
    { spawn: () => ({
      pid: 12345,
      exitCode: 0,
      stdout: new ReadableStream<Uint8Array>({ start(controller) { controller.enqueue(new TextEncoder().encode("provider/live\n")); controller.close() } }),
      stdin: { write() {}, flush: async () => {} },
      exited: Promise.resolve(0),
      kill() { childKills++ },
    }) as never, timers: testClock().timers, environment: {}, groupSignals: { signal(pgid) { groupCalls.push(pgid); return true } } })
  expect(rows.rows[0]?.value).toBe("provider/live")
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
  const waiting = discoverModelInventory(program("opencode-models"), process.cwd(), controller.signal,
    { spawn: () => ({
      pid: 12345,
      get exitCode() { return exitCode },
      stdout: new ReadableStream<Uint8Array>(),
      stdin: { write() {}, flush: async () => {} },
      exited,
      kill() { childKills++; exitCode = 0; exit(0) },
    }) as never, timers: testClock().timers, environment: {}, groupSignals: { signal(pgid) { groupCalls.push(pgid); return true } } })
  controller.abort()
  await expect(waiting).rejects.toThrow(/unavailable/)
  expect(groupCalls).toEqual([12345])
  expect(childKills).toBe(1)
})

const STAMP = Date.parse("2026-10-02T12:00:00.000Z")
const HOUR = 60 * 60 * 1_000
const MINUTE = 60 * 1_000
const turns = async () => { for (let turn = 0; turn < 5; turn++) await new Promise(resolve => setImmediate(resolve)) }
const signal = () => new AbortController().signal

test("one program is asked once for every activation that offers it, hourly, until the last one retires", async () => {
  const runtime = createDaemonRuntime()
  const hosting = runtime.scope("hosting")
  const clock = testClock({ now: STAMP })
  const asked: string[] = []
  const shelf = createModelCatalogShelf({ scope: hosting, onChanged: () => {}, discovery: { clock, timers: clock.timers, discover: async (_program, cwd) => {
    asked.push(cwd)
    return { rows: [{ value: "exact", name: "Exact" }] }
  } } })
  const offered = program("claude-initialize")
  const first = prepareManagedModelCatalogs([offered], "/first", shelf)
  const second = prepareManagedModelCatalogs([offered], "/second", shelf)
  const readFirst = first.programs[0]!.modelCatalog!
  const readSecond = second.programs[0]!.modelCatalog!
  await expect(readFirst({ signal: signal() })).rejects.toThrow(/unavailable/)
  expect(asked).toEqual([])
  const firstScope = hosting.child()
  const secondScope = hosting.child()
  first.start(firstScope)
  first.start(firstScope)
  second.start(secondScope)
  await turns()
  expect(asked).toEqual(["/first"])
  const learned = { rows: [{ value: "exact", name: "Exact" }], observationCwd: "/first", updatedAt: "2026-10-02T12:00:00.000Z", stale: false, selectable: true }
  expect(await readFirst({ signal: signal() })).toEqual(learned)
  expect(await readSecond({ signal: signal() })).toEqual(learned)
  await clock.advance(HOUR)
  expect(asked).toEqual(["/first", "/first"])
  expect((await readSecond({ signal: signal() })).updatedAt).toBe("2026-10-02T13:00:00.000Z")
  await firstScope.close()
  await expect(readFirst({ signal: signal() })).rejects.toThrow(/unavailable/)
  expect((await readSecond({ signal: signal() })).rows).toEqual(learned.rows)
  await secondScope.close()
  await expect(readSecond({ signal: signal() })).rejects.toThrow(/unavailable/)
  await clock.advance(HOUR)
  expect(asked).toHaveLength(2)
  await runtime.dispose()
})

test("configured program variants do not share one observed native choice across directories", async () => {
  const runtime = createDaemonRuntime()
  const scope = runtime.scope("hosting")
  const clock = testClock({ now: STAMP })
  const shelf = createModelCatalogShelf({ scope, onChanged: () => {}, discovery: { clock, timers: clock.timers, discover: async (_program, cwd) => ({
    rows: [{ value: cwd === "/one" ? "a" : "b", name: cwd === "/one" ? "A" : "B" }],
    nativeDefault: { scope: "workspace" as const, model: { value: cwd === "/one" ? "a" : "b", name: cwd === "/one" ? "A" : "B" } },
  }) } })
  const first = prepareManagedModelCatalogs([{ ...program("codex-app-server"), launchWear: { effort: "low" } }], "/one", shelf)
  const second = prepareManagedModelCatalogs([{ ...program("codex-app-server"), launchWear: { effort: "high" } }], "/two", shelf)
  first.start(scope.child())
  second.start(scope.child())
  await turns()
  expect(await first.programs[0]!.modelCatalog!({ signal: signal() })).toMatchObject({ observationCwd: "/one", nativeDefault: { model: { name: "A" } } })
  expect(await second.programs[0]!.modelCatalog!({ signal: signal() })).toMatchObject({ observationCwd: "/two", nativeDefault: { model: { name: "B" } } })
  await runtime.dispose()
})

test("a program that cannot answer is asked again within a minute, and a later refusal keeps its rows unselectable", async () => {
  const runtime = createDaemonRuntime()
  const hosting = runtime.scope("hosting")
  const clock = testClock({ now: STAMP })
  const answers = [false, true, false]
  const shelf = createModelCatalogShelf({ scope: hosting, onChanged: () => {}, discovery: { clock, timers: clock.timers, discover: async () => {
    if (answers.shift() !== true) throw new Error("The model catalog is unavailable; retry shortly.")
    return { rows: [{ value: "exact", name: "Exact" }] }
  } } })
  const managed = prepareManagedModelCatalogs([program("claude-initialize")], "/station", shelf)
  const read = managed.programs[0]!.modelCatalog!
  managed.start(hosting.child())
  await turns()
  await expect(read({ signal: signal() })).rejects.toThrow(/unavailable/)
  await clock.advance(MINUTE)
  expect(await read({ signal: signal() })).toMatchObject({ rows: [{ value: "exact", name: "Exact" }], stale: false, selectable: true })
  await clock.advance(HOUR)
  expect(await read({ signal: signal() })).toMatchObject({ rows: [{ value: "exact", name: "Exact" }], stale: true, selectable: false })
  expect(answers).toEqual([])
  await runtime.dispose()
})

test("every offered program that can describe its models is learned, and an authored catalog is kept", () => {
  const runtime = createDaemonRuntime()
  const clock = testClock({ now: STAMP })
  const shelf = createModelCatalogShelf({ scope: runtime.scope("hosting"), onChanged: () => {}, discovery: { clock, timers: clock.timers, discover: async () => ({ rows: [] }) } })
  const declared = program("codex-app-server")
  const shipped = program("claude-initialize")
  const silent: AgentProgram = { ...program("opencode-models"), modelDiscovery: undefined }
  const authored = { ...program("opencode-models"), modelCatalog: async () => ({ rows: [{ value: "own", name: "Own" }], updatedAt: "2026-10-02T12:00:00.000Z", stale: false, selectable: true }) }
  const managed = prepareManagedModelCatalogs([declared, shipped, silent, authored], process.cwd(), shelf)
  expect(managed.programs[0]!.modelCatalog).toBeDefined()
  expect(managed.programs[1]!.modelCatalog).toBeDefined()
  expect(managed.programs[2]).toBe(silent)
  expect(managed.programs[3]).toBe(authored)
  void runtime.dispose()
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
  const clock = testClock({ now: STAMP })
  const shelf = createModelCatalogShelf({ scope, onChanged: () => {}, discovery: { clock, timers: clock.timers, discover: async candidate => {
    expect(candidate).toBe(authored)
    return { rows: [{ value: "provider/model", name: "model" }] }
  } } })
  const managed = prepareManagedModelCatalogs([authored], process.cwd(), shelf)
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
  await turns()
  expect((await offered.modelCatalog!({ signal: new AbortController().signal })).rows).toEqual([{ value: "provider/model", name: "model" }])
  await runtime.dispose()
})
