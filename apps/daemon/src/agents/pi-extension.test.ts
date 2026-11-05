import { describe, expect, test } from "bun:test"
import { join } from "node:path"
import {
  createTendPiExtension,
  LAST_REPLY_STATUS_KEY,
  MODEL_LISTING_STATUS_KEY,
  tendMcpServerFor,
  type PiExtensionApi,
} from "./pi-extension"
import { MODEL_LISTING_STATUS_KEY as PROTOCOL_MODEL_LISTING_STATUS_KEY } from "../../../../packages/protocol/src/model-listing"
import { LAST_REPLY_STATUS_KEY as PROTOCOL_LAST_REPLY_STATUS_KEY } from "../../../../packages/protocol/src/provider-output-rate"
import { CHECK_DEADLINE_MS } from "../permissions/call-gate"

type MessageHandler = (event: { message: unknown }, context: { ui: { setStatus(key: string, text: string | undefined): void } }) => void
type Refreshed = { aborted: boolean; errors: Map<string, Error> }
type StartContext = { modelRegistry?: { refresh(options: { force: boolean; signal: AbortSignal }): Promise<Refreshed> }; ui: { setStatus(key: string, text: string | undefined): void } }
type Handlers = {
  session_start?: (event?: unknown, context?: StartContext) => void | Promise<void>
  session_shutdown?: () => void | Promise<void>
  message_start?: MessageHandler
  message_end?: MessageHandler
  tool_call?: (event: { toolName: string; toolCallId: string; input: unknown }, context: { cwd: string }) => Promise<{ block: true; reason: string } | undefined>
}

const setup = (options: { mcp?: boolean; declared?: string; executable?: string; gated?: boolean; judge?: (body: unknown) => Promise<unknown>; files?: Record<string, string>; agentDir?: string } = {}) => {
  const handlers: Handlers = {}
  const servers: unknown[] = []
  const commands: { name: string; handler: (args: string, context: { reload(): Promise<void> }) => void | Promise<void> }[] = []
  const api: PiExtensionApi = {
    ...(options.mcp === false ? {} : { registerMcpServer: (name, config) => servers.push({ name, config }) }),
    registerCommand: (name, command) => commands.push({ name, handler: command.handler }),
    on: ((event: keyof Handlers, handler: never) => { handlers[event] = handler }) as PiExtensionApi["on"],
  }
  let now = 10
  const marks: Record<symbol, unknown> = {}
  const asked: unknown[] = []
  const timers: (() => void)[] = []
  createTendPiExtension({
    environment: { HOME: "/home/fixture", TEND_SOCKET: "/tmp/tend.sock", TEND_SESSION_TOKEN: "a".repeat(32), ...(options.gated === true ? { TEND_PERMISSION_GATE: "pi" } : {}), ...(options.declared === undefined ? {} : { TEND_MCP_SERVERS: options.declared }), ...(options.agentDir === undefined ? {} : { PI_CODING_AGENT_DIR: options.agentDir }) },
    readFile: async (path) => {
      const text = options.files?.[path]
      if (text === undefined) throw new Error(`ENOENT ${path}`)
      return text
    },
    ...(options.executable === undefined ? {} : { tendExecutable: options.executable }),
    now: () => now,
    marks,
    judge: async (body) => { asked.push(body); return options.judge === undefined ? { verdict: "allowed", reason: "ok", text: "" } : options.judge(body) },
    startTimer: (_ms, onDue) => { timers.push(onDue); return () => {} },
  })(api)
  return { handlers, servers, commands, asked, timers, marks, setNow: (value: number) => { now = value } }
}

describe("the permission gate in Pi", () => {
  const call = { toolName: "bash", toolCallId: "t1", input: { command: "git push origin main" } }

  test("a gated Pi asks Tend's gate before every tool call and runs an allowed one", async () => {
    const state = setup({ gated: true })
    expect(await state.handlers.tool_call?.(call, { cwd: "/work/tend" })).toBeUndefined()
    expect(state.asked).toEqual([{ door: "pi", tool: "bash", input: { command: "git push origin main" }, cwd: "/work/tend" }])
  })

  test("a Pi that loaded the gate says so for the other extensions, and an ungated Pi does not", () => {
    expect(setup({ gated: true }).marks[Symbol.for("tend.permission-gate")]).toBe(true)
    expect(setup({ gated: false }).marks[Symbol.for("tend.permission-gate")]).toBeUndefined()
  })

  test("a refused call is blocked with the gate's words", async () => {
    const state = setup({ gated: true, judge: async () => ({ verdict: "refused", reason: "no", text: "PERMISSION_DENIED\nCall: bash git push origin main" }) })
    expect(await state.handlers.tool_call?.(call, { cwd: "/w" })).toEqual({ block: true, reason: "PERMISSION_DENIED\nCall: bash git push origin main" })
  })

  test("anything that keeps the gate from answering blocks the call, a late answer included", async () => {
    const failing = setup({ gated: true, judge: async () => { throw new Error("connect ENOENT /tmp/tend.sock") } })
    expect(await failing.handlers.tool_call?.(call, { cwd: "/w" })).toEqual({ block: true, reason: "PERMISSION_CHECKER_UNAVAILABLE\nTend could not judge this call, so it was blocked: connect ENOENT /tmp/tend.sock" })
    const silent = setup({ gated: true, judge: () => new Promise(() => {}) })
    const pending = silent.handlers.tool_call?.(call, { cwd: "/w" })
    while (silent.timers.length === 0) await new Promise((resolve) => setImmediate(resolve))
    silent.timers[0]!()
    expect(await pending).toEqual({ block: true, reason: "PERMISSION_CHECKER_UNAVAILABLE\nTend could not judge this call, so it was blocked: the gate did not answer within 140 seconds." })
  })

  test("an ungated Pi never asks", () => {
    expect(setup().handlers.tool_call).toBeUndefined()
  })
})

describe("Pi Tend adapter", () => {
  test("registers the session's Tend MCP server and no local fallback tool", async () => {
    const state = setup({ executable: "/fixture/tend" })
    await state.handlers.session_start?.()
    expect(state.servers).toEqual([{ name: "tend", config: tendMcpServerFor("/fixture/tend") }])
    expect(tendMcpServerFor("/x/tend")).toMatchObject({ command: "/x/tend", args: ["mcp"], exposure: "codemode" })
  })

  test("Pi waits on a Tend call past the gate's check and a 45-second wait together, so the agent hears Tend's own answer", () => {
    const longestWaitMs = 45_000
    expect(tendMcpServerFor("/x/tend").timeout * 1000).toBeGreaterThan(CHECK_DEADLINE_MS + longestWaitMs)
  })

  test("the server summary teaches discovery before the deferred tools or skill are read", async () => {
    const state = setup()
    await state.handlers.session_start?.()
    const [{ config }] = state.servers as { config: { description: string } }[]
    expect(config.description).toContain("codemode")
    expect(config.description).toContain("gather, transform, and publish")
    expect(config.description).toContain('text(await describeNamespace("tend"))')
    expect(config.description).toContain('searchTools(query, { namespace: "tend" })')
    expect(config.description).toContain("describeTool(name)")
    expect(config.description).toContain("tools[name](args)")
    expect(config.description).toContain("not tools.tend")
  })

  test("fails with an upgrade instruction when Pi lacks MCP support", async () => {
    const state = setup({ mcp: false })
    await expect(Promise.resolve().then(() => state.handlers.session_start?.())).rejects.toThrow("Pi 1.0 or newer with MCP support")
    expect(state.servers).toEqual([])
  })

  test("defaults to the private Tend launcher beside the packaged extension", async () => {
    const state = setup()
    await state.handlers.session_start?.()
    expect(state.servers).toEqual([{ name: "tend", config: tendMcpServerFor(join(import.meta.dir, "bin", "tend")) }])
  })

  test("registers the servers the machine declares beside Tend's own, and Pi signs in to a remote one itself", async () => {
    const state = setup({ executable: "/bin/tend", declared: JSON.stringify({ caras: { url: "https://mcp.caras.app/mcp" }, local: { command: "x-mcp", args: ["--stdio"] } }) })
    await state.handlers.session_start?.()
    expect(state.servers).toEqual([
      { name: "caras", config: { url: "https://mcp.caras.app/mcp" } },
      { name: "local", config: { command: "x-mcp", args: ["--stdio"] } },
      { name: "tend", config: tendMcpServerFor("/bin/tend") },
    ])
  })

  test("refuses a declared server it cannot register instead of handing pi a bad shape", async () => {
    for (const declared of [{ caras: { url: 1 } }, { caras: {} }, { local: { command: "x", args: "--stdio" } }, { caras: { url: "https://x.example", token: "t" } }]) {
      const state = setup({ executable: "/bin/tend", declared: JSON.stringify(declared) })
      await expect(Promise.resolve().then(() => state.handlers.session_start?.())).rejects.toThrow(/neither a \{ url \} nor a \{ command, args\? \} server/)
    }
  })

  test("requires Tend's injected session credential", async () => {
    const state = setup()
    const badApi: PiExtensionApi = {
      registerMcpServer: (name, config) => state.servers.push({ name, config }),
      registerCommand: () => {},
      on: ((event: keyof Handlers, handler: never) => { state.handlers[event] = handler }) as PiExtensionApi["on"],
    }
    createTendPiExtension({ environment: {}, now: () => 0, marks: {}, judge: async () => ({}), startTimer: () => () => {}, readFile: async () => "{}" })(badApi)
    await expect(Promise.resolve().then(() => state.handlers.session_start?.())).rejects.toThrow("Start this session from Tend")
  })

  test("keeps Pi reload and completed-reply status behavior", async () => {
    const state = setup()
    let reloads = 0
    await state.commands.find((entry) => entry.name === "reload")!.handler("", { reload: async () => { reloads += 1 } })
    const statuses: unknown[] = []
    const context = { ui: { setStatus: (key: string, text: string | undefined) => statuses.push({ key, text }) } }
    state.handlers.message_start?.({ message: { role: "assistant" } }, context)
    state.setNow(25)
    state.handlers.message_end?.({ message: { role: "assistant", stopReason: "stop", usage: { output: 7 } } }, context)
    expect(reloads).toBe(1)
    expect(statuses).toEqual([{ key: LAST_REPLY_STATUS_KEY, text: JSON.stringify({ outputTokens: 7, responseStartedAt: 10, endedAt: 25 }) }])
    expect(LAST_REPLY_STATUS_KEY).toBe(PROTOCOL_LAST_REPLY_STATUS_KEY)
  })

  test("counts a tool-calling assistant reply from response start through reply end", () => {
    const state = setup()
    const statuses: { key: string; text?: string }[] = []
    const context = { ui: { setStatus: (key: string, text: string | undefined) => statuses.push({ key, text }) } }
    state.handlers.message_start?.({ message: { role: "assistant" } }, context)
    state.setNow(25)
    state.handlers.message_end?.({ message: { role: "assistant", stopReason: "toolUse", usage: { output: 9 } } }, context)
    expect(statuses.map(({ text }) => JSON.parse(text!))).toEqual([{ outputTokens: 9, responseStartedAt: 10, endedAt: 25 }])
  })

  test("user and tool-result messages do not open or close the assistant response window", () => {
    const state = setup()
    const statuses: { key: string; text?: string }[] = []
    const context = { ui: { setStatus: (key: string, text: string | undefined) => statuses.push({ key, text }) } }
    state.handlers.message_start?.({ message: { role: "assistant" } }, context)
    state.setNow(15)
    state.handlers.message_start?.({ message: { role: "toolResult" } }, context)
    state.handlers.message_end?.({ message: { role: "toolResult" } }, context)
    state.handlers.message_end?.({ message: { role: "user" } }, context)
    state.setNow(25)
    state.handlers.message_end?.({ message: { role: "assistant", stopReason: "stop", usage: { output: 3 } } }, context)
    expect(statuses.map(({ text }) => JSON.parse(text!))).toEqual([{ outputTokens: 3, responseStartedAt: 10, endedAt: 25 }])
  })

  test("ignores aborted, failed, missing-usage, and unmatched assistant replies", () => {
    const state = setup()
    const statuses: unknown[] = []
    const context = { ui: { setStatus: (key: string, text: string | undefined) => statuses.push({ key, text }) } }
    const assistant = (stopReason: string, usage = { output: 3 }) => ({ role: "assistant", stopReason, usage })
    state.handlers.message_start?.({ message: assistant("stop") }, context)
    state.setNow(15)
    state.handlers.message_end?.({ message: assistant("aborted") }, context)
    state.handlers.message_start?.({ message: assistant("stop") }, context)
    state.setNow(20)
    state.handlers.message_end?.({ message: assistant("error") }, context)
    state.handlers.message_end?.({ message: assistant("stop") }, context)
    state.handlers.message_start?.({ message: assistant("stop") }, context)
    state.setNow(30)
    state.handlers.message_end?.({ message: { role: "assistant", stopReason: "stop" } }, context)
    expect(statuses).toEqual([])
  })
})

describe("Pi's model listing at startup", () => {
  const started = (refresh: (options: { force: boolean; signal: AbortSignal }) => Promise<Refreshed>) => {
    const statuses: { key: string; text?: string }[] = []
    const asked: { force: boolean; signal: AbortSignal }[] = []
    const context: StartContext = {
      modelRegistry: { refresh: (options) => { asked.push(options); return refresh(options) } },
      ui: { setStatus: (key, text) => statuses.push({ key, text }) },
    }
    return { context, statuses, asked }
  }

  test("Tend's commands wait until every provider's listing is fetched again, so a launch sees what the picker showed", async () => {
    const state = setup()
    const fetched = Promise.withResolvers<Refreshed>()
    const start = started(() => fetched.promise)
    let done = false
    const starting = Promise.resolve(state.handlers.session_start?.({ type: "session_start" }, start.context)).then(() => { done = true })
    await new Promise((resolve) => setImmediate(resolve))
    expect(start.asked.map(({ force }) => force)).toEqual([true])
    expect(done).toBe(false)
    expect(state.servers).toEqual([])
    fetched.resolve({ aborted: false, errors: new Map() })
    await starting
    expect(state.servers).toHaveLength(1)
    expect(start.statuses).toEqual([])
  })

  test("a listing that could not be fetched is reported with the age of the cache Pi used instead", async () => {
    const state = setup({ agentDir: "/agents/pi", files: { "/agents/pi/models-store.json": JSON.stringify({ litellm: { models: [], checkedAt: 1_700_000_000_000 } }) } })
    const start = started(async () => ({ aborted: false, errors: new Map([["litellm", new Error("litellm answered 503")], ["other", new Error("offline")]]) }))
    await state.handlers.session_start?.({ type: "session_start" }, start.context)
    expect(start.statuses).toEqual([{ key: MODEL_LISTING_STATUS_KEY, text: JSON.stringify({ failed: [
      { provider: "litellm", error: "litellm answered 503", checkedAt: 1_700_000_000_000 },
      { provider: "other", error: "offline", checkedAt: null },
    ] }) }])
    expect(MODEL_LISTING_STATUS_KEY).toBe(PROTOCOL_MODEL_LISTING_STATUS_KEY)
  })

  test("a refresh that outlives its deadline is cut off and reported against every cached listing", async () => {
    const state = setup({ files: { "/home/fixture/.pi/agent/models-store.json": JSON.stringify({ litellm: { checkedAt: 5 } }) } })
    const start = started((options) => new Promise((resolve) => options.signal.addEventListener("abort", () => resolve({ aborted: true, errors: new Map() }))))
    const starting = state.handlers.session_start?.({ type: "session_start" }, start.context)
    while (state.timers.length === 0) await new Promise((resolve) => setImmediate(resolve))
    state.timers[0]!()
    await starting
    expect(start.statuses.map(({ text }) => JSON.parse(text!))).toEqual([{ failed: [{ provider: "litellm", error: "Pi's model refresh did not finish within 10 seconds.", checkedAt: 5 }] }])
  })

  test("a Pi without a model registry starts as it did before", async () => {
    const state = setup()
    await state.handlers.session_start?.({ type: "session_start" }, { ui: { setStatus: () => {} } })
    expect(state.servers).toHaveLength(1)
  })
})
