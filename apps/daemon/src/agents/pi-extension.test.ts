import { describe, expect, test } from "bun:test"
import { join } from "node:path"
import {
  createTendPiExtension,
  LAST_REPLY_STATUS_KEY,
  tendMcpServerFor,
  type PiExtensionApi,
} from "./pi-extension"
import { LAST_REPLY_STATUS_KEY as PROTOCOL_LAST_REPLY_STATUS_KEY } from "../../../../packages/protocol/src/provider-output-rate"
import { CHECK_DEADLINE_MS } from "../permissions/call-gate"

type MessageHandler = (event: { message: unknown }, context: { ui: { setStatus(key: string, text: string | undefined): void } }) => void
type Handlers = {
  session_start?: () => void | Promise<void>
  session_shutdown?: () => void | Promise<void>
  message_start?: MessageHandler
  message_end?: MessageHandler
  tool_call?: (event: { toolName: string; toolCallId: string; input: unknown }, context: { cwd: string }) => Promise<{ block: true; reason: string } | undefined>
}

const setup = (options: { mcp?: boolean; executable?: string; gated?: boolean; judge?: (body: unknown) => Promise<unknown> } = {}) => {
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
    environment: { TEND_SOCKET: "/tmp/tend.sock", TEND_SESSION_TOKEN: "a".repeat(32), ...(options.gated === true ? { TEND_PERMISSION_GATE: "pi" } : {}) },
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

  test("requires Tend's injected session credential", async () => {
    const state = setup()
    const badApi: PiExtensionApi = {
      registerMcpServer: (name, config) => state.servers.push({ name, config }),
      registerCommand: () => {},
      on: ((event: keyof Handlers, handler: never) => { state.handlers[event] = handler }) as PiExtensionApi["on"],
    }
    createTendPiExtension({ environment: {}, now: () => 0, marks: {}, judge: async () => ({}), startTimer: () => () => {} })(badApi)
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
