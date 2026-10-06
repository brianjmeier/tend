import { describe, expect, test } from "bun:test"
import { join } from "node:path"
import {
  createTendPiExtension,
  LAST_REPLY_STATUS_KEY,
  tendMcpServerFor,
  type PiExtensionApi,
} from "./pi-extension"
import { LAST_REPLY_STATUS_KEY as PROTOCOL_LAST_REPLY_STATUS_KEY } from "../../../../packages/protocol/src/provider-output-rate"

type MessageHandler = (event: { message: unknown }, context: { ui: { setStatus(key: string, text: string | undefined): void } }) => void
type Handlers = {
  session_start?: () => void | Promise<void>
  session_shutdown?: () => void | Promise<void>
  message_start?: MessageHandler
  message_end?: MessageHandler
}

const setup = (options: { mcp?: boolean; executable?: string } = {}) => {
  const handlers: Handlers = {}
  const servers: unknown[] = []
  const commands: { name: string; handler: (args: string, context: { reload(): Promise<void> }) => void | Promise<void> }[] = []
  const api: PiExtensionApi = {
    ...(options.mcp === false ? {} : { registerMcpServer: (name, config) => servers.push({ name, config }) }),
    registerCommand: (name, command) => commands.push({ name, handler: command.handler }),
    on: ((event: keyof Handlers, handler: never) => { handlers[event] = handler }) as PiExtensionApi["on"],
  }
  let now = 10
  createTendPiExtension({ environment: { TEND_SOCKET: "/tmp/tend.sock", TEND_SESSION_TOKEN: "a".repeat(32) }, ...(options.executable === undefined ? {} : { tendExecutable: options.executable }), now: () => now })(api)
  return { handlers, servers, commands, setNow: (value: number) => { now = value } }
}

describe("Pi Tend adapter", () => {
  test("registers the session's Tend MCP server and no local fallback tool", async () => {
    const state = setup({ executable: "/fixture/tend" })
    await state.handlers.session_start?.()
    expect(state.servers).toEqual([{ name: "tend", config: tendMcpServerFor("/fixture/tend") }])
    expect(tendMcpServerFor("/x/tend")).toMatchObject({ command: "/x/tend", args: ["mcp"], exposure: "codemode" })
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
    createTendPiExtension({ environment: {}, now: () => 0 })(badApi)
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
