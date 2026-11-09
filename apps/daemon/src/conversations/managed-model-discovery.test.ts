import { testIds } from "../test-support/ids"
import { hostProcessGroupSignals } from "./process-groups"
import { expect, test } from "bun:test"
import { readFileSync, rmSync } from "node:fs"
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
import { discoveryFileLeases, type ProgramFileLeases } from "./launch-files"
import { testClock } from "../../../../packages/protocol/src/test-clock"
import { launchEnvironmentOf } from "../runtime/launch-environment"
import { temporaryDirectories } from "../test-support/temporary-directories"
import { directoryExists } from "../runtime/spawn-folder"

const temporary = temporaryDirectories()

const unusedFiles: ProgramFileLeases = { lease: async () => { throw new Error("This program declared no source files.") } }
const piPresenceFiles: ProgramFileLeases = { lease: async () => ({ files: { "tend-pi.md": "/private/presence.md" }, close: async () => {} }) }

const program = (protocol: "pi-rpc" | "claude-initialize" | "codex-app-server" | "opencode-models"): AgentProgram => ({
  id: protocol, effort: { kind: "none" }, transport: {} as AgentProgram["transport"], command: () => ({ executable: "unused", args: [] }),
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
    { value: "default", name: "Opus 5.5 (Claude Code's default)", resolves: "claude-opus-5-5" },
    { value: "sonnet[1m]", name: "Sonnet · 1M", resolves: "claude-sonnet-5" },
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
  const directory = temporary.createSync("tend-claude-fake-")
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
      { files: unusedFiles, spawn: (command, options) => { argv = command; expect(options.cwd).toBe(directory); return Bun.spawn([process.execPath, "-e", script], options) }, timers: testClock({ startsAt: 0 }).timers, launchEnvironment: launchEnvironmentOf({}), folderExists: directoryExists, groupSignals: hostProcessGroupSignals })
    expect(argv).toEqual(["unused"])
    expect(rows).toEqual({ rows: [{ value: "sonnet[1m]", name: "Sonnet · 1M" }] })
    expect(JSON.parse(readFileSync(captured, "utf8"))).toEqual([{ type: "control_request", request_id: "tend-model-catalog", request: { subtype: "initialize" } }])
  } finally { rmSync(directory, { recursive: true, force: true }) }
})

test("Claude discovery reads past the status lines Claude Code prints around its model answer", async () => {
  const status = JSON.stringify({ type: "system", subtype: "ui_invalidate", event: "ui.render" }) + "\n"
  const script = `process.stdin.once("data", () => process.stdout.write(${JSON.stringify(status + claudeResponse([{ value: "exact", displayName: "Exact" }]) + status)})); process.stdin.on("end", () => process.exit(0));`
  const rows = await discoverModelInventory(program("claude-initialize"), process.cwd(), new AbortController().signal,
    { files: unusedFiles, spawn: (_command, options) => Bun.spawn([process.execPath, "-e", script], options), timers: testClock({ startsAt: 0 }).timers, launchEnvironment: launchEnvironmentOf({}), folderExists: directoryExists, groupSignals: hostProcessGroupSignals })
  expect(rows).toEqual({ rows: [{ value: "exact", name: "Exact" }] })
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
        { files: unusedFiles, spawn: (_command, options) => Bun.spawn([process.execPath, "-e", script], options), timers: testClock({ startsAt: 0 }).timers, launchEnvironment: launchEnvironmentOf({}), folderExists: directoryExists, groupSignals: hostProcessGroupSignals })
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
  const workerEnv = candidate.command({ newId: testIds(0), stateDir: "unused", environment: {} }).env!
  let failure: unknown
  try { await discoverModelInventory(candidate, process.cwd(), new AbortController().signal,
    { files: unusedFiles, spawn: (_command, options) => {
      expect(options.env.TEND_SOCKET).toBeUndefined()
      expect(options.env.TEND_SESSION_TOKEN).toBeUndefined()
      for (const key of Object.keys(providerAuth)) expect(options.env[key]).toBe(workerEnv[key])
      expect(options.env.CUSTOM_SAFE).toBe("kept")
      return Bun.spawn([process.execPath, "-e", script], options)
    }, timers: testClock({ startsAt: 0 }).timers, launchEnvironment: launchEnvironmentOf({}), folderExists: directoryExists, groupSignals: hostProcessGroupSignals }) } catch (error) { failure = error }
  expect(String(failure)).toContain("unavailable")
  for (const secret of Object.values(providerAuth)) expect(String(failure)).not.toContain(secret)
})

test("Claude discovery does not publish the catalog before its child exits", async () => {
  const clock = testClock({ startsAt: 0 })
  const exited = Promise.withResolvers<number>()
  const closed = Promise.withResolvers<void>()
  let exitCode: number | null = null
  let returned = false
  const waiting = discoverModelInventory(program("claude-initialize"), process.cwd(), new AbortController().signal,
    { files: unusedFiles, spawn: () => ({
      pid: 0,
      get exitCode() { return exitCode },
      stdout: new ReadableStream<Uint8Array>({ start(controller) {
        controller.enqueue(new TextEncoder().encode(claudeResponse([{ value: "ready", displayName: "Ready" }])))
        controller.close()
      } }),
      stdin: { write() {}, flush: async () => {}, end() { closed.resolve() } },
      exited: exited.promise,
      kill() {},
    }) as never, timers: clock.timers, launchEnvironment: launchEnvironmentOf({}), folderExists: directoryExists, groupSignals: hostProcessGroupSignals }).finally(() => { returned = true })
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
    { files: unusedFiles, spawn: (_command, options) => {
      child = Bun.spawn([process.execPath, "-e", "process.stdin.resume()"], options)
      return child as never
    }, timers: testClock({ startsAt: 0 }).timers, launchEnvironment: launchEnvironmentOf({}), folderExists: directoryExists, groupSignals: hostProcessGroupSignals })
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
    updatedAt: "2026-10-02T00:00:00.000Z", stale: false,
  }, true)
  expect(answer.models).toMatchObject({ catalog: { nativeDefault: { scope: "workspace", model: { value: "gpt-configured", name: "Configured" }, effort: "high" }, aliases: { scope: "workspace", rows: [{ value: "default", name: "Opus 5.5" }] } } })
  expect(JSON.stringify(answer)).not.toContain("observationCwd")
  expect(publicModelCatalog({ rows: [{ value: "opus", name: "Opus 5.5", resolves: "claude-opus-5-5" }], updatedAt: "2026-10-02T00:00:00.000Z", stale: false }).models)
    .toMatchObject({ models: [{ value: "opus", name: "Opus 5.5", resolves: "claude-opus-5-5" }] })
  expect(() => publicModelCatalog({ rows: [{ value: "opus", name: "Opus", resolves: "secret\nmodel" }], updatedAt: "2026-10-02T00:00:00.000Z", stale: false })).toThrow(/unavailable/)
  expect(() => publicModelCatalog({ rows: [{ value: "opus", name: "Opus" }], nativeDefault: { scope: "workspace", model: { value: "secret\nmodel" } },
    updatedAt: "2026-10-02T00:00:00.000Z", stale: false }, true)).toThrow(/unavailable/)
  expect(() => publicModelCatalog({ rows: [{ value: "opus", name: "Opus" }], aliases: { scope: "workspace", rows: [{ value: "default", name: "secret\nlabel" }] },
    updatedAt: "2026-10-02T00:00:00.000Z", stale: false }, true)).toThrow(/unavailable/)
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

test("Pi's listed prices reach the catalog, so a station's price cap can admit a priced model", () => {
  expect(piModelInventory(
    {},
    { models: [
      { provider: "litellm", id: "fireworks/global/deepseek-v4-1-flash", name: "DeepSeek", cost: { input: 0.22, output: 0.66, cacheRead: 0.007, cacheWrite: 0 } },
      { provider: "litellm", id: "unpriced", name: "Unpriced" },
      { provider: "litellm", id: "garbled", name: "Garbled", cost: { input: "free", output: -1 } },
    ] },
  ).rows).toEqual([
    { value: "litellm/fireworks/global/deepseek-v4-1-flash", provider: "litellm", id: "fireworks/global/deepseek-v4-1-flash", name: "DeepSeek", cost: { input: 0.22, output: 0.66 } },
    { value: "litellm/unpriced", provider: "litellm", id: "unpriced", name: "Unpriced" },
    { value: "litellm/garbled", provider: "litellm", id: "garbled", name: "Garbled" },
  ])
})

test("Pi listing one model twice still has a catalog: the row Pi itself runs for that value stands once", () => {
  expect(piModelInventory(
    {},
    { models: [
      { provider: "openai-codex", id: "gpt-6-astra", name: "GPT-6 Astra" },
      { provider: "openai-codex", id: "gpt-6-luna", name: "GPT-6 Luna" },
      { provider: "openai-codex", id: "gpt-6-astra", name: "GPT-6 Astra (extension)" },
    ] },
  ).rows).toEqual([
    { value: "openai-codex/gpt-6-astra", provider: "openai-codex", id: "gpt-6-astra", name: "GPT-6 Astra" },
    { value: "openai-codex/gpt-6-luna", provider: "openai-codex", id: "gpt-6-luna", name: "GPT-6 Luna" },
  ])
})

test("Pi no-session RPC probes the configured launch flags without a prompt or saved session", async () => {
  const directory = temporary.createSync("tend-pi-inventory-")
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
      { files: piPresenceFiles, spawn: (command, options) => { args = command; return Bun.spawn([process.execPath, "-e", script], options) }, timers: testClock({ startsAt: 0 }).timers,
        launchEnvironment: launchEnvironmentOf({ HOME: directory, XDG_CONFIG_HOME: join(directory, "config"), XDG_STATE_HOME: join(directory, "state") }), folderExists: directoryExists, groupSignals: hostProcessGroupSignals })
    expect(inventory.nativeDefault).toEqual({ scope: "workspace", model: { value: "litellm/opus", name: "Opus" }, effort: "high" })
    expect(args).toContain("--model-profile")
    expect(args).toContain("sub")
    expect(args).toContain("--no-session")
    expect(args).not.toContain("--session")
    expect(JSON.parse(readFileSync(captured, "utf8"))).toEqual(["get_state", "get_available_models"])
  } finally { rmSync(directory, { recursive: true, force: true }) }
})

test("Pi discovery carries a provider listing that could not be fetched, with the age of the cache Pi offered instead", async () => {
  const report = JSON.stringify({ failed: [{ provider: "litellm", error: "litellm answered 503", checkedAt: Date.UTC(2026, 9, 23, 12, 25) }, { provider: "other", error: "offline", checkedAt: null }] })
  const script = `import { createInterface } from "node:readline";
    console.log(JSON.stringify({ type: "extension_ui_request", id: "u1", method: "setStatus", statusKey: "tend:model-listing", statusText: ${JSON.stringify(report)} }));
    for await (const line of createInterface({ input: process.stdin })) {
      const f = JSON.parse(line); const model = { provider: "litellm", id: "cached" };
      if (f.type === "get_state") console.log(JSON.stringify({ type: "response", id: f.id, command: f.type, success: true, data: {} }));
      if (f.type === "get_available_models") console.log(JSON.stringify({ type: "response", id: f.id, command: f.type, success: true, data: { models: [model] } }));
    }`
  const inventory = await discoverModelInventory(pi(), process.cwd(), signal(), {
    files: piPresenceFiles, spawn: (_command, options) => Bun.spawn([process.execPath, "-e", script], options),
    timers: testClock({ startsAt: 0 }).timers, launchEnvironment: launchEnvironmentOf({}), folderExists: directoryExists, groupSignals: hostProcessGroupSignals,
  })
  expect(inventory).toEqual({ rows: [{ value: "litellm/cached", provider: "litellm", id: "cached", name: "cached" }], listingFailure: { cachedAt: "2026-10-23T12:25:00.000Z", reasons: ["litellm: litellm answered 503", "other: offline"] } })
})

test("Pi discovery reads its private authored extension files and retires them after reaping", async () => {
  const directory = temporary.createSync("tend-pi-extension-inventory-")
  const source = "export default () => {}"
  const configured = pi({ extensions: { "tools.ts": source } })
  let extensionPath = ""
  let child: Bun.Subprocess | undefined
  const leases = discoveryFileLeases(join(directory, "sources"), () => "extension-inventory")
  let retired = false
  try {
    const inventory = await discoverModelInventory(configured, directory, new AbortController().signal, {
      files: { lease: async sources => {
        const lease = await leases.lease(sources)
        return { files: lease.files, close: async () => {
          expect(child!.exitCode).toBe(0)
          await lease.close()
          retired = true
        } }
      } },
      spawn: (command, options) => {
        extensionPath = command[command.indexOf("--extension") + 1]!
        expect(command).toContain("--no-session")
        expect(command).not.toContain("--session")
        const script = `import { createInterface } from "node:readline"; import { readFileSync } from "node:fs";
          if (readFileSync(${JSON.stringify(extensionPath)}, "utf8") !== ${JSON.stringify(source)}) process.exit(8);
          for await (const line of createInterface({ input: process.stdin })) {
            const f = JSON.parse(line);
            const model = { provider: "fixture", id: "extension-model", name: "Extension model" };
            if (f.type === "get_state") console.log(JSON.stringify({ type: "response", id: f.id, command: f.type, success: true, data: { model, thinkingLevel: "high" } }));
            if (f.type === "get_available_models") console.log(JSON.stringify({ type: "response", id: f.id, command: f.type, success: true, data: { models: [model] } }));
          }`
        child = Bun.spawn([process.execPath, "-e", script], options)
        return child as never
      },
      timers: testClock({ startsAt: 0 }).timers, launchEnvironment: launchEnvironmentOf({}), folderExists: directoryExists, groupSignals: hostProcessGroupSignals,
    })
    expect(inventory.nativeDefault).toMatchObject({ model: { value: "fixture/extension-model" }, effort: "high" })
    expect(retired).toBe(true)
    expect(await Bun.file(extensionPath).exists()).toBe(false)
  } finally { rmSync(directory, { recursive: true, force: true }) }
})

test("discovery retains source files until the child exits and reports file retirement failure", async () => {
  const clock = testClock({ startsAt: 0 })
  const exited = Promise.withResolvers<number>()
  const closed = Promise.withResolvers<void>()
  const retirementFailure = new Error("source retirement failed")
  let exitCode: number | null = null
  let retirements = 0
  const candidate = { ...program("claude-initialize"), files: { "tools.ts": "source" } }
  const waiting = discoverModelInventory(candidate, process.cwd(), new AbortController().signal, {
    files: { lease: async () => ({ files: { "tools.ts": "/private/prepared-tools.ts" }, close: async () => {
      retirements++
      throw retirementFailure
    } }) },
    spawn: () => ({
      pid: 0, get exitCode() { return exitCode },
      stdout: new ReadableStream<Uint8Array>({ start(controller) {
        controller.enqueue(new TextEncoder().encode(claudeResponse([{ value: "ready", displayName: "Ready" }])))
        controller.close()
      } }),
      stdin: { write() {}, flush: async () => {}, end() { closed.resolve() } },
      exited: exited.promise, kill() {},
    }) as never,
    timers: clock.timers, launchEnvironment: launchEnvironmentOf({}), folderExists: directoryExists, groupSignals: hostProcessGroupSignals,
  })
  const outcome = waiting.catch(error => error)
  await closed.promise
  expect(retirements).toBe(0)
  exitCode = 0
  exited.resolve(0)
  expect(await outcome).toMatchObject({ cause: retirementFailure })
  expect(retirements).toBe(1)
})

test("a discovery command refusal retires its prepared files without spawning", async () => {
  const failure = new Error("command refused")
  let spawned = false
  let retired = false
  const candidate = { ...program("pi-rpc"), files: { "tools.ts": "source" },
    modelDiscovery: { protocol: "pi-rpc" as const, command: () => { throw failure } },
  }
  await expect(discoverModelInventory(candidate, process.cwd(), new AbortController().signal, {
    files: { lease: async () => ({ files: { "tools.ts": "/private/prepared-tools.ts" }, close: async () => { retired = true } }) },
    spawn: () => { spawned = true; throw new Error("must not spawn") },
    timers: testClock({ startsAt: 0 }).timers, launchEnvironment: launchEnvironmentOf({}), folderExists: directoryExists, groupSignals: hostProcessGroupSignals,
  })).rejects.toBe(failure)
  expect(retired).toBe(true)
  expect(spawned).toBe(false)
})

test("discovery preserves a command refusal when file retirement also fails", async () => {
  const refusal = new Error("command refused")
  const retirement = new Error("source retirement failed")
  const candidate = { ...program("pi-rpc"), files: { "tools.ts": "source" },
    modelDiscovery: { protocol: "pi-rpc" as const, command: () => { throw refusal } },
  }
  const failure = await discoverModelInventory(candidate, process.cwd(), new AbortController().signal, {
    files: { lease: async () => ({ files: { "tools.ts": "/private/prepared-tools.ts" }, close: async () => { throw retirement } }) },
    spawn: () => { throw new Error("must not spawn") },
    timers: testClock({ startsAt: 0 }).timers, launchEnvironment: launchEnvironmentOf({}), folderExists: directoryExists, groupSignals: hostProcessGroupSignals,
  }).catch(error => error)
  expect(failure.cause).toBeInstanceOf(AggregateError)
  expect(failure.cause.errors).toEqual([refusal, retirement])
})

test("cancellation during file preparation retires the returned lease without spawning", async () => {
  const prepared = Promise.withResolvers<{ files: Readonly<Record<string, string>>; close(): Promise<void> }>()
  const preparing = Promise.withResolvers<void>()
  const controller = new AbortController()
  let spawned = false
  let retired = false
  const candidate = { ...program("pi-rpc"), files: { "tools.ts": "source" } }
  const waiting = discoverModelInventory(candidate, process.cwd(), controller.signal, {
    files: { lease: () => { preparing.resolve(); return prepared.promise } },
    spawn: () => { spawned = true; throw new Error("must not spawn") },
    timers: testClock({ startsAt: 0 }).timers, launchEnvironment: launchEnvironmentOf({}), folderExists: directoryExists, groupSignals: hostProcessGroupSignals,
  })
  const outcome = waiting.catch(error => error)
  await preparing.promise
  controller.abort()
  prepared.resolve({ files: { "tools.ts": "/private/prepared-tools.ts" }, close: async () => { retired = true } })
  expect(String(await outcome)).toContain("unavailable")
  expect(spawned).toBe(false)
  expect(retired).toBe(true)
})

test("discovery bounds a file owner that cannot finish retirement", async () => {
  const clock = testClock({ startsAt: 0 })
  const retiring = Promise.withResolvers<void>()
  const candidate = { ...program("opencode-models"), files: { "tools.ts": "source" } }
  const waiting = discoverModelInventory(candidate, process.cwd(), new AbortController().signal, {
    files: { lease: async () => ({ files: { "tools.ts": "/private/prepared-tools.ts" }, close: () => {
      retiring.resolve()
      return new Promise<void>(() => {})
    } }) },
    spawn: () => ({
      pid: 0, exitCode: 0,
      stdout: new ReadableStream<Uint8Array>({ start(controller) {
        controller.enqueue(new TextEncoder().encode("provider/model\n"))
        controller.close()
      } }),
      stdin: { write() {}, flush: async () => {} }, exited: Promise.resolve(0), kill() {},
    }) as never,
    timers: clock.timers, launchEnvironment: launchEnvironmentOf({}), folderExists: directoryExists, groupSignals: hostProcessGroupSignals,
  })
  const outcome = waiting.catch(error => error)
  await retiring.promise
  await clock.advance(3_000)
  expect(await outcome).toMatchObject({ cause: expect.any(ForeignWorkUnjoinedError) })
})

test("OpenCode's captured config supplies its model without leaking the config into its inventory", async () => {
  const configured = opencode({ executable: "opencode" })
  const inventory = await discoverModelInventory(configured, process.cwd(), new AbortController().signal,
    { files: { lease: async sources => {
      expect(Object.keys(sources)).toEqual(["tend-opencode.md"])
      return { files: { "tend-opencode.md": "/private/prepared-presence.md" }, close: async () => {} }
    } }, spawn: (_command, options) => Bun.spawn([process.execPath, "-e", "console.log('provider/selected')"], options),
      timers: testClock({ startsAt: 0 }).timers, launchEnvironment: launchEnvironmentOf({ OPENCODE_CONFIG_CONTENT: JSON.stringify({ model: "provider/selected", permission: { edit: "ask" } }) }), folderExists: directoryExists, groupSignals: hostProcessGroupSignals })
  expect(inventory.nativeDefault).toEqual({ scope: "environment", model: { value: "provider/selected", name: "selected" } })
  expect(JSON.stringify(inventory)).not.toContain("permission")
})

test("discovery freezes its launch environment before file preparation", async () => {
  const preparing = Promise.withResolvers<void>()
  const prepared = Promise.withResolvers<void>()
  const accepted = JSON.stringify({ model: "provider/accepted" })
  const environment = { OPENCODE_CONFIG_CONTENT: accepted }
  let launchedConfiguration: string | undefined
  const waiting = discoverModelInventory(opencode(), process.cwd(), new AbortController().signal, {
    files: { lease: async () => {
      preparing.resolve()
      await prepared.promise
      return { files: { "tend-opencode.md": "/private/prepared-presence.md" }, close: async () => {} }
    } },
    spawn: (_command, options) => {
      launchedConfiguration = options.env.OPENCODE_CONFIG_CONTENT
      return {
        pid: 0, exitCode: 0,
        stdout: new ReadableStream<Uint8Array>({ start(controller) {
          controller.enqueue(new TextEncoder().encode("provider/accepted\nprovider/changed\n"))
          controller.close()
        } }),
        stdin: { write() {}, flush: async () => {} }, exited: Promise.resolve(0), kill() {},
      } as never
    },
    timers: testClock({ startsAt: 0 }).timers, launchEnvironment: launchEnvironmentOf(environment), folderExists: directoryExists, groupSignals: hostProcessGroupSignals,
  })
  await preparing.promise
  environment.OPENCODE_CONFIG_CONTENT = JSON.stringify({ model: "provider/changed" })
  prepared.resolve()
  const inventory = await waiting
  expect(launchedConfiguration).toBe(accepted)
  expect(inventory.nativeDefault?.model?.value).toBe("provider/accepted")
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
    { files: unusedFiles, spawn: (command, options) => { seen.push(...command); return Bun.spawn([process.execPath, "-e", script], options) }, timers: testClock({ startsAt: 0 }).timers, launchEnvironment: launchEnvironmentOf({}), folderExists: directoryExists, groupSignals: hostProcessGroupSignals })
  expect(rows).toEqual({ rows: [{ value: "exact", name: "Exact" }], nativeDefault: { scope: "workspace", model: { value: "exact", name: "Exact" }, effort: "high" } })
  expect(seen).toEqual(["unused"])
})

test("OpenCode discovery runs only models in the project directory, with no prompt/session", async () => {
  const script = `console.log('mine/live');`
  let argv: string[] = []
  const cwd = process.cwd()
  const rows = await discoverModelInventory(program("opencode-models"), cwd, new AbortController().signal,
    { files: unusedFiles, spawn: (command, options) => { argv = command; expect(options.cwd).toBe(cwd); return Bun.spawn([process.execPath, "-e", script], options) }, timers: testClock({ startsAt: 0 }).timers, launchEnvironment: launchEnvironmentOf({}), folderExists: directoryExists, groupSignals: hostProcessGroupSignals })
  expect(rows).toEqual({ rows: [{ value: "mine/live", provider: "mine", id: "live", name: "live" }] })
  expect(argv).toEqual(["unused", "models"])
})

test("OpenCode rejects nonzero and oversized fake output and cancels a silent child", async () => {
  const fake = (script: string) => (_command: string[], options: Parameters<typeof Bun.spawn>[1]) =>
    Bun.spawn([process.execPath, "-e", script], options as never)
  await expect(discoverModelInventory(program("opencode-models"), process.cwd(), new AbortController().signal,
    { files: unusedFiles, spawn: fake(`console.log('mine/live'); process.exit(3)`) as never, timers: testClock({ startsAt: 0 }).timers, launchEnvironment: launchEnvironmentOf({}), folderExists: directoryExists, groupSignals: hostProcessGroupSignals })).rejects.toThrow(/unavailable/)
  await expect(discoverModelInventory(program("opencode-models"), process.cwd(), new AbortController().signal,
    { files: unusedFiles, spawn: fake(`console.log('mine/' + 'x'.repeat(1024 * 1024))`) as never, timers: testClock({ startsAt: 0 }).timers, launchEnvironment: launchEnvironmentOf({}), folderExists: directoryExists, groupSignals: hostProcessGroupSignals })).rejects.toThrow(/unavailable/)
  const controller = new AbortController()
  const waiting = discoverModelInventory(program("opencode-models"), process.cwd(), controller.signal,
    { files: unusedFiles, spawn: fake(`process.stdin.resume()`) as never, timers: testClock({ startsAt: 0 }).timers, launchEnvironment: launchEnvironmentOf({}), folderExists: directoryExists, groupSignals: hostProcessGroupSignals })
  controller.abort()
  await expect(waiting).rejects.toThrow(/unavailable/)
})

test("discovery bounds an unresponsive stdout cancel and child exit without releasing its files", async () => {
  const clock = testClock({ startsAt: 0 })
  const controller = new AbortController()
  const started = Promise.withResolvers<void>()
  let killed = false
  let released = false
  const candidate = { ...program("opencode-models"), files: { "tools.ts": "source" } }
  const waiting = discoverModelInventory(candidate, process.cwd(), controller.signal,
    { files: { lease: async () => ({ files: { "tools.ts": "/private/prepared-tools.ts" }, close: async () => { released = true } }) }, spawn: () => {
      started.resolve()
      return {
      pid: 0,
      exitCode: null,
      stdout: new ReadableStream<Uint8Array>({
        pull: () => new Promise<void>(() => {}),
        cancel: () => new Promise<void>(() => {}),
      }),
      stdin: { write() {}, flush: async () => {} },
      exited: new Promise<number>(() => {}),
      kill() { killed = true },
    } as never }, timers: clock.timers, launchEnvironment: launchEnvironmentOf({}), folderExists: directoryExists, groupSignals: hostProcessGroupSignals })
  const outcome = waiting.catch(error => error)
  await started.promise
  controller.abort()
  while (!clock.pending().includes(3_000)) await new Promise<void>(resolve => setImmediate(resolve))
  await clock.advance(3_000)
  const failure = await outcome
  expect(killed).toBe(true)
  expect(released).toBe(false)
  expect(failure).toMatchObject({ cause: expect.any(ForeignWorkUnjoinedError) })
})

test("discovery bounds an unresponsive stdin flush after kill", async () => {
  const clock = testClock({ startsAt: 0 })
  const controller = new AbortController()
  const waiting = discoverModelInventory(program("codex-app-server"), process.cwd(), controller.signal,
    { files: unusedFiles, spawn: () => ({
      pid: 0,
      exitCode: null,
      stdout: new ReadableStream<Uint8Array>(),
      stdin: { write() {}, flush: () => new Promise<void>(() => {}) },
      exited: Promise.resolve(0),
      kill() {},
    }) as never, timers: clock.timers, launchEnvironment: launchEnvironmentOf({}), folderExists: directoryExists, groupSignals: hostProcessGroupSignals })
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
    { files: unusedFiles, spawn: () => ({
      pid: 12345,
      exitCode: 0,
      stdout: new ReadableStream<Uint8Array>({ start(controller) { controller.enqueue(new TextEncoder().encode("provider/live\n")); controller.close() } }),
      stdin: { write() {}, flush: async () => {} },
      exited: Promise.resolve(0),
      kill() { childKills++ },
    }) as never, timers: testClock({ startsAt: 0 }).timers, launchEnvironment: launchEnvironmentOf({}), folderExists: directoryExists, groupSignals: { signal(pgid) { groupCalls.push(pgid); return true } } })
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
    { files: unusedFiles, spawn: () => ({
      pid: 12345,
      get exitCode() { return exitCode },
      stdout: new ReadableStream<Uint8Array>(),
      stdin: { write() {}, flush: async () => {} },
      exited,
      kill() { childKills++; exitCode = 0; exit(0) },
    }) as never, timers: testClock({ startsAt: 0 }).timers, launchEnvironment: launchEnvironmentOf({}), folderExists: directoryExists, groupSignals: { signal(pgid) { groupCalls.push(pgid); return true } } })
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
  const clock = testClock({ startsAt: STAMP })
  const asked: string[] = []
  const shelf = createModelCatalogShelf({ scope: hosting, onChanged: () => {}, report: () => {}, discovery: { clock, timers: clock.timers, discover: async (_program, cwd) => {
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
  const learned = { rows: [{ value: "exact", name: "Exact" }], observationCwd: "/first", updatedAt: "2026-10-02T12:00:00.000Z", stale: false }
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
  const clock = testClock({ startsAt: STAMP })
  const shelf = createModelCatalogShelf({ scope, onChanged: () => {}, report: () => {}, discovery: { clock, timers: clock.timers, discover: async (_program, cwd) => ({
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

test("a program that cannot answer is asked again within a minute, and a later refusal keeps its rows, marked stale", async () => {
  const runtime = createDaemonRuntime()
  const hosting = runtime.scope("hosting")
  const clock = testClock({ startsAt: STAMP })
  const answers = [false, true, false]
  const shelf = createModelCatalogShelf({ scope: hosting, onChanged: () => {}, report: () => {}, discovery: { clock, timers: clock.timers, discover: async () => {
    if (answers.shift() !== true) throw new Error("The model catalog is unavailable; retry shortly.")
    return { rows: [{ value: "exact", name: "Exact" }] }
  } } })
  const managed = prepareManagedModelCatalogs([program("claude-initialize")], "/station", shelf)
  const read = managed.programs[0]!.modelCatalog!
  managed.start(hosting.child())
  await turns()
  await expect(read({ signal: signal() })).rejects.toThrow(/unavailable/)
  await clock.advance(MINUTE)
  expect(await read({ signal: signal() })).toMatchObject({ rows: [{ value: "exact", name: "Exact" }], stale: false })
  await clock.advance(HOUR)
  expect(await read({ signal: signal() })).toMatchObject({ rows: [{ value: "exact", name: "Exact" }], stale: true })
  expect(answers).toEqual([])
  await runtime.dispose()
})

test("a listing served from cache is shown at the cache's age, marked stale, and its fetch failure is logged", async () => {
  const runtime = createDaemonRuntime()
  const hosting = runtime.scope("hosting")
  const clock = testClock({ startsAt: STAMP })
  const reported: unknown[][] = []
  const shelf = createModelCatalogShelf({ scope: hosting, onChanged: () => {}, report: (...line) => { reported.push(line) }, discovery: { clock, timers: clock.timers, discover: async () => ({
    rows: [{ value: "litellm/cached", name: "Cached" }],
    listingFailure: { cachedAt: "2026-10-02T11:25:00.000Z", reasons: ["litellm: litellm answered 503"] },
  }) } })
  const managed = prepareManagedModelCatalogs([{ ...program("pi-rpc"), label: "Pi" }], "/station", shelf)
  managed.start(hosting.child())
  await turns()
  expect(await managed.programs[0]!.modelCatalog!({ signal: signal() })).toEqual({ rows: [{ value: "litellm/cached", name: "Cached" }], observationCwd: "/station", updatedAt: "2026-10-02T11:25:00.000Z", stale: true })
  expect(reported).toEqual([["[tend] Pi could not fetch every model listing in /station, so its picker shows cached models:", "litellm: litellm answered 503"]])
  await runtime.dispose()
})

test("a program the machine cannot find says so, and the shelf logs it once and hands the reason to the picker", async () => {
  const notFound = await discoverModelInventory({ ...program("pi-rpc"), label: "Pi" }, process.cwd(), signal(), {
    files: unusedFiles, spawn: (_command, options) => Bun.spawn(["/bin/sh", "-c", "exit 127"], options),
    timers: testClock({ startsAt: 0 }).timers, launchEnvironment: launchEnvironmentOf({}), folderExists: directoryExists, groupSignals: hostProcessGroupSignals,
  }).then(() => undefined, (error: unknown) => error)
  expect(String(notFound)).toBe("ModelCatalogUnavailable: The model catalog is unavailable: Pi was not found on the machine's PATH (exit status 127).")
  const runtime = createDaemonRuntime()
  const hosting = runtime.scope("hosting")
  const clock = testClock({ startsAt: STAMP })
  const reported: unknown[][] = []
  const shelf = createModelCatalogShelf({ scope: hosting, onChanged: () => {}, report: (...line) => { reported.push(line) },
    discovery: { clock, timers: clock.timers, discover: async () => { throw notFound } } })
  const managed = prepareManagedModelCatalogs([{ ...program("pi-rpc"), label: "Pi" }], "/station", shelf)
  const read = managed.programs[0]!.modelCatalog!
  managed.start(hosting.child())
  await turns()
  await clock.advance(MINUTE)
  await clock.advance(MINUTE)
  await expect(read({ signal: signal() })).rejects.toThrow("The model catalog is unavailable: Pi was not found on the machine's PATH (exit status 127).")
  expect(reported).toEqual([["[tend] Pi's model discovery in /station failed; retrying every minute:", "Pi was not found on the machine's PATH (exit status 127)"]])
  await runtime.dispose()
})

test("every offered program that can describe its models is learned, and an authored catalog is kept", () => {
  const runtime = createDaemonRuntime()
  const clock = testClock({ startsAt: STAMP })
  const shelf = createModelCatalogShelf({ scope: runtime.scope("hosting"), onChanged: () => {}, report: () => {}, discovery: { clock, timers: clock.timers, discover: async () => ({ rows: [] }) } })
  const declared = program("codex-app-server")
  const shipped = program("claude-initialize")
  const silent: AgentProgram = { ...program("opencode-models"), modelDiscovery: undefined }
  const authored = { ...program("opencode-models"), modelCatalog: async () => ({ rows: [{ value: "own", name: "Own" }], updatedAt: "2026-10-02T12:00:00.000Z", stale: false }) }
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
    readonly effort = { kind: "none" } as const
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
  const clock = testClock({ startsAt: STAMP })
  const shelf = createModelCatalogShelf({ scope, onChanged: () => {}, report: () => {}, discovery: { clock, timers: clock.timers, discover: async candidate => {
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
  expect(offered.modelDiscovery?.command({ environment: {}, files: {} })).toEqual({ executable: process.execPath, args: ["--pure", "models"] })
  managed.start(scope)
  await turns()
  expect((await offered.modelCatalog!({ signal: new AbortController().signal })).rows).toEqual([{ value: "provider/model", name: "model" }])
  await runtime.dispose()
})

const answeringClaude = () => ({
  pid: 0,
  exitCode: 0,
  stdout: new ReadableStream<Uint8Array>({ start(controller) {
    controller.enqueue(new TextEncoder().encode(claudeResponse([{ value: "ready", displayName: "Ready" }])))
    controller.close()
  } }),
  stdin: { write() {}, flush: async () => {}, end() {} },
  exited: Promise.resolve(0),
  kill() {},
}) as never

test("discovery in a station folder whose publication has not landed waits for it, then answers", async () => {
  const clock = testClock({ startsAt: 0 })
  let landed = false
  const spawnedWhileMissing: boolean[] = []
  let settled = false
  const waiting = discoverModelInventory(program("claude-initialize"), "/state/hosted-stations/safety", new AbortController().signal, {
    files: unusedFiles, folderExists: () => landed,
    spawn: () => { spawnedWhileMissing.push(!landed); return answeringClaude() },
    timers: clock.timers, launchEnvironment: launchEnvironmentOf({}), groupSignals: hostProcessGroupSignals,
  }).finally(() => { settled = true })
  await clock.advance(5_000)
  expect(settled).toBe(false)
  expect(spawnedWhileMissing).toEqual([])
  landed = true
  await clock.advance(1_000)
  expect(await waiting).toEqual({ rows: [{ value: "ready", name: "Ready" }] })
  expect(spawnedWhileMissing).toEqual([false])
})

test("discovery whose station folder never lands names the folder, not the program", async () => {
  const clock = testClock({ startsAt: 0 })
  let spawned = false
  const waiting = discoverModelInventory(program("claude-initialize"), "/state/hosted-stations/safety", new AbortController().signal, {
    files: unusedFiles, folderExists: () => false,
    spawn: () => { spawned = true; return answeringClaude() },
    timers: clock.timers, launchEnvironment: launchEnvironmentOf({}), groupSignals: hostProcessGroupSignals,
  }).catch((error: unknown) => error)
  await clock.advance(10 * 60_000)
  expect(String(await waiting)).toContain("the station folder /state/hosted-stations/safety does not exist")
  expect(spawned).toBe(false)
})

test("discovery whose station folder disappears as it spawns names the folder", async () => {
  const failure = await discoverModelInventory(program("claude-initialize"), "/state/hosted-stations/safety", new AbortController().signal, {
    files: unusedFiles, folderExists: (() => { let looks = 0; return () => looks++ === 0 })(),
    spawn: () => { throw Object.assign(new Error("ENOENT: no such file or directory, posix_spawn '/bin/sh'"), { code: "ENOENT" }) },
    timers: testClock({ startsAt: 0 }).timers, launchEnvironment: launchEnvironmentOf({}), groupSignals: hostProcessGroupSignals,
  }).catch((error: unknown) => error)
  expect(String(failure)).toContain("the station folder /state/hosted-stations/safety does not exist")
})

test("discovery waiting for its station folder stops when cancelled", async () => {
  const clock = testClock({ startsAt: 0 })
  const controller = new AbortController()
  const waiting = discoverModelInventory(program("claude-initialize"), "/state/hosted-stations/safety", controller.signal, {
    files: unusedFiles, folderExists: () => false, spawn: () => answeringClaude(),
    timers: clock.timers, launchEnvironment: launchEnvironmentOf({}), groupSignals: hostProcessGroupSignals,
  }).catch((error: unknown) => error)
  await clock.advance(1_000)
  controller.abort()
  expect(String(await waiting)).toContain("cancelled")
  expect(clock.armed()).toBe(0)
})
