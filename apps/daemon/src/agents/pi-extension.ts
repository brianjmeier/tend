import { isAbsolute } from "node:path"
import { fileURLToPath } from "node:url"

/** A stdio entry of pi's MCP server configuration. */
export interface PiMcpServerConfig {
  readonly command: string
  readonly args: readonly string[]
  readonly exposure: "codemode"
  readonly description: string
}

export interface PiExtensionApi {
  /** Pi 1.0+ provides MCP; Tend requires it for all session operations. */
  registerMcpServer?: (name: string, config: PiMcpServerConfig) => void
  registerCommand(name: string, command: {
    readonly description?: string
    readonly handler: (args: string, context: { reload(): Promise<void> }) => void | Promise<void>
  }): void
  on(event: "session_start" | "session_shutdown", handler: () => void | Promise<void>): void
  on(event: "message_start" | "message_end", handler: (event: { readonly message: unknown }, context: {
    readonly ui: { setStatus(key: string, text: string | undefined): void }
  }) => void): void
}

interface TendCredential {
  readonly socketPath: string
  readonly token: string
}

export interface CreateTendPiExtensionOptions {
  readonly environment: Readonly<Record<string, string | undefined>>
  readonly tendExecutable?: string
  readonly now: () => number
}

const credentialOf = (environment: Readonly<Record<string, string | undefined>>): TendCredential => {
  const socketPath = environment.TEND_SOCKET
  const token = environment.TEND_SESSION_TOKEN
  if (typeof socketPath !== "string" || !isAbsolute(socketPath) || typeof token !== "string" || !/^[0-9a-f]{32}$/.test(token)) {
    throw new Error("Tend's MCP connection is unavailable. Start this session from Tend so it receives its session credential.")
  }
  return { socketPath, token }
}

export const TEND_TOOL_NAME = "tend"
export const LAST_REPLY_STATUS_KEY = "tend:last-reply"

/** The session-scoped catalogue, exposed through Pi's native MCP client. */
export const tendMcpServerFor = (tendExecutable: string): PiMcpServerConfig => ({
  command: tendExecutable,
  args: ["mcp"],
  exposure: "codemode",
  description: 'Use codemode to gather, transform, and publish through Tend\'s session-scoped MCP tools. Start with text(await describeNamespace("tend")); find operations with searchTools(query, { namespace: "tend" }), inspect describeTool(name), and call tools[name](args), not tools.tend. Combine independent reads; sequence dependent writes and check every result.',
})

const defaultTendExecutable = (): string => fileURLToPath(new URL("./bin/tend", import.meta.url))

const finishedReplyOf = (message: unknown, responseStartedAt: number, endedAt: number) => {
  if (typeof message !== "object" || message === null) return undefined
  const value = message as { role?: unknown; stopReason?: unknown; usage?: { output?: unknown } }
  if (value.role !== "assistant" || value.stopReason === "aborted" || value.stopReason === "error") return undefined
  if (typeof value.usage?.output !== "number" || !Number.isSafeInteger(value.usage.output)) return undefined
  return { outputTokens: value.usage.output, responseStartedAt, endedAt }
}

export const createTendPiExtension = (options: CreateTendPiExtensionOptions) => (pi: PiExtensionApi): void => {
  let responseStartedAt: number | undefined
  pi.on("message_start", (event) => {
    if (typeof event.message === "object" && event.message !== null && (event.message as { role?: unknown }).role === "assistant") {
      responseStartedAt = options.now()
    }
  })
  pi.on("message_end", (event, context) => {
    if (typeof event.message !== "object" || event.message === null || (event.message as { role?: unknown }).role !== "assistant") return
    if (responseStartedAt === undefined) return
    const reply = finishedReplyOf(event.message, responseStartedAt, options.now())
    responseStartedAt = undefined
    if (reply !== undefined) context.ui.setStatus(LAST_REPLY_STATUS_KEY, JSON.stringify(reply))
  })
  pi.registerCommand("reload", {
    description: "Reload Pi extensions, skills, prompts, themes, and context files",
    handler: async (_args, context) => { await context.reload() },
  })
  pi.on("session_start", () => {
    if (pi.registerMcpServer === undefined) {
      throw new Error("Tend requires Pi 1.0 or newer with MCP support. Upgrade Pi, then restart this session.")
    }
    credentialOf(options.environment)
    pi.registerMcpServer(TEND_TOOL_NAME, tendMcpServerFor(options.tendExecutable ?? defaultTendExecutable()))
  })
  pi.on("session_shutdown", () => {})
}

export default createTendPiExtension({ environment: process.env, now: () => Date.now() })
