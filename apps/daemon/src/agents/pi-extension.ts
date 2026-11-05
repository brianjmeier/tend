import { readFile } from "node:fs/promises"
import { request as httpRequest } from "node:http"
import { isAbsolute, join } from "node:path"
import { fileURLToPath } from "node:url"

/** A stdio entry of pi's MCP server configuration. */
export interface PiMcpServerConfig {
  readonly command: string
  readonly args: readonly string[]
  readonly exposure: "codemode"
  readonly description: string
  /** Seconds Pi waits on one request before it gives up; Pi's own default is 60. */
  readonly timeout: number
}

/** A server the machine's agent policy declares for every program: a
 *  remote `url` (pi runs its own OAuth sign-in) or a stdio `command`. */
export type PiDeclaredMcpServer = { readonly url: string } | { readonly command: string; readonly args?: readonly string[] }

export interface PiExtensionApi {
  /** Pi 1.0+ provides MCP; Tend requires it for all session operations. */
  registerMcpServer?: (name: string, config: PiMcpServerConfig | PiDeclaredMcpServer) => void
  registerCommand(name: string, command: {
    readonly description?: string
    readonly handler: (args: string, context: { reload(): Promise<void> }) => void | Promise<void>
  }): void
  on(event: "session_start", handler: (event?: unknown, context?: PiStartContext) => void | Promise<void>): void
  on(event: "session_shutdown", handler: () => void | Promise<void>): void
  on(event: "message_start" | "message_end", handler: (event: { readonly message: unknown }, context: {
    readonly ui: { setStatus(key: string, text: string | undefined): void }
  }) => void): void
  on(event: "tool_call", handler: (event: { readonly toolName: string; readonly toolCallId: string; readonly input: unknown }, context: { readonly cwd: string }) => Promise<{ block: true; reason: string } | undefined>): void
}

/** What Pi hands a `session_start` handler that Tend reads; older Pis lack the registry. */
export interface PiStartContext {
  readonly modelRegistry?: { refresh(options: { force: boolean; signal: AbortSignal }): Promise<{ readonly aborted: boolean; readonly errors: ReadonlyMap<string, unknown> }> }
  readonly ui: { setStatus(key: string, text: string | undefined): void }
}

export type PiCallBody = { readonly door: "pi"; readonly tool: string; readonly input: unknown; readonly cwd: string }

export const PI_GATE_PATIENCE_MS = 140_000
const PI_GATE_DOOR = "pi"
export const PI_GATE_MARK = Symbol.for("tend.permission-gate")

interface TendCredential {
  readonly socketPath: string
  readonly token: string
}

export interface CreateTendPiExtensionOptions {
  readonly environment: Readonly<Record<string, string | undefined>>
  readonly tendExecutable?: string
  readonly now: () => number
  /** Asks the daemon's permission gate about one call, as this session. */
  readonly judge: (body: PiCallBody) => Promise<unknown>
  readonly marks: Record<symbol, unknown>
  readonly startTimer: (ms: number, onDue: () => void) => () => void
  readonly readFile: (path: string) => Promise<string>
}

const blocked = (words: string) => ({ block: true as const, reason: `PERMISSION_CHECKER_UNAVAILABLE\nTend could not judge this call, so it was blocked: ${words}` })

const verdictOf = (answer: unknown): { verdict: string; text: string } => {
  const value = answer as { verdict?: unknown; text?: unknown } | null
  if (typeof value !== "object" || value === null || typeof value.verdict !== "string" || typeof value.text !== "string") throw new Error("the gate's answer was unreadable.")
  return { verdict: value.verdict, text: value.text }
}

const askGate = async (options: CreateTendPiExtensionOptions, body: PiCallBody) => {
  let stop = (): void => {}
  const late = new Promise<never>((_, reject) => {
    stop = options.startTimer(PI_GATE_PATIENCE_MS, () => reject(new Error(`the gate did not answer within ${String(PI_GATE_PATIENCE_MS / 1000)} seconds.`)))
  })
  try {
    const answer = verdictOf(await Promise.race([options.judge(body), late]))
    return answer.verdict === "allowed" ? undefined : { block: true as const, reason: answer.text }
  } catch (error) {
    return blocked(error instanceof Error ? error.message : String(error))
  } finally {
    stop()
  }
}

const judgeOverSocket = (environment: Readonly<Record<string, string | undefined>>) => (body: PiCallBody): Promise<unknown> => {
  const credential = credentialOf(environment)
  return new Promise((resolve, reject) => {
    const sent = JSON.stringify(body)
    const call = httpRequest({ socketPath: credential.socketPath, path: "/v1/rpc/permissions.judge", method: "POST", headers: { "content-type": "application/json", "content-length": Buffer.byteLength(sent), authorization: `Bearer ${credential.token}` } }, (response) => {
      const chunks: Buffer[] = []
      response.on("data", (chunk: Buffer) => { chunks.push(chunk) })
      response.on("end", () => {
        try {
          const parsed = JSON.parse(Buffer.concat(chunks).toString("utf8")) as { error?: { message?: unknown } }
          if (response.statusCode !== 200) reject(new Error(typeof parsed.error?.message === "string" ? parsed.error.message : `the daemon answered ${String(response.statusCode)}.`))
          else resolve(parsed)
        } catch (error) {
          reject(error instanceof Error ? error : new Error(String(error)))
        }
      })
    })
    call.on("error", reject)
    call.end(sent)
  })
}

const credentialOf = (environment: Readonly<Record<string, string | undefined>>): TendCredential => {
  const socketPath = environment.TEND_SOCKET
  const token = environment.TEND_SESSION_TOKEN
  if (typeof socketPath !== "string" || !isAbsolute(socketPath) || typeof token !== "string" || !/^[0-9a-f]{32}$/.test(token)) {
    throw new Error("Tend's MCP connection is unavailable. Start this session from Tend so it receives its session credential.")
  }
  return { socketPath, token }
}

export const MODEL_LISTING_STATUS_KEY = "tend:model-listing"
export const PI_MODEL_REFRESH_MS = 10_000

const cachedListingsOf = async (options: CreateTendPiExtensionOptions): Promise<Record<string, unknown>> => {
  const agentDir = options.environment.PI_CODING_AGENT_DIR ?? join(options.environment.HOME ?? "", ".pi", "agent")
  try {
    const parsed: unknown = JSON.parse(await options.readFile(join(agentDir, "models-store.json")))
    return typeof parsed === "object" && parsed !== null ? parsed as Record<string, unknown> : {}
  } catch {
    return {}
  }
}

const checkedAtOf = (entry: unknown): number | null => {
  const checkedAt = typeof entry === "object" && entry !== null ? (entry as { checkedAt?: unknown }).checkedAt : undefined
  return typeof checkedAt === "number" && Number.isSafeInteger(checkedAt) && checkedAt > 0 ? checkedAt : null
}

const refreshModelListings = async (options: CreateTendPiExtensionOptions, context: PiStartContext | undefined): Promise<void> => {
  const registry = context?.modelRegistry
  if (context === undefined || registry === undefined || typeof registry.refresh !== "function") return
  const deadline = new AbortController()
  const stop = options.startTimer(PI_MODEL_REFRESH_MS, () => deadline.abort())
  let failures: [string, string][]
  let timedOut = false
  try {
    const result = await registry.refresh({ force: true, signal: deadline.signal })
    timedOut = result.aborted
    failures = [...result.errors].map(([provider, error]) => [provider, error instanceof Error ? error.message : String(error)])
  } catch (error) {
    timedOut = deadline.signal.aborted
    failures = timedOut ? [] : [["pi", error instanceof Error ? error.message : String(error)]]
  } finally {
    stop()
  }
  const cached = await cachedListingsOf(options)
  if (timedOut) failures = Object.keys(cached).map((provider) => [provider, `Pi's model refresh did not finish within ${String(PI_MODEL_REFRESH_MS / 1000)} seconds.`])
  if (failures.length === 0) return
  const failed = failures.map(([provider, error]) => ({ provider, error, checkedAt: checkedAtOf(cached[provider]) }))
  context.ui.setStatus(MODEL_LISTING_STATUS_KEY, JSON.stringify({ failed }))
}

export const TEND_TOOL_NAME = "tend"
const TEND_REQUEST_TIMEOUT_S = 120
export const LAST_REPLY_STATUS_KEY = "tend:last-reply"

/** The session-scoped catalogue, exposed through Pi's native MCP client. */
export const tendMcpServerFor = (tendExecutable: string): PiMcpServerConfig => ({
  command: tendExecutable,
  args: ["mcp"],
  exposure: "codemode",
  timeout: TEND_REQUEST_TIMEOUT_S,
  description: 'Use codemode to gather, transform, and publish through Tend\'s session-scoped MCP tools. Start with text(await describeNamespace("tend")); find operations with searchTools(query, { namespace: "tend" }), inspect describeTool(name), and call tools[name](args), not tools.tend. Combine independent reads; sequence dependent writes and check every result.',
})

/** The servers the launch handed over in `TEND_MCP_SERVERS`, already
 *  checked by the daemon when the policy was written. */
export const declaredMcpServersOf = (environment: Readonly<Record<string, string | undefined>>): Readonly<Record<string, PiDeclaredMcpServer>> => {
  const raw = environment.TEND_MCP_SERVERS
  if (raw === undefined || raw === "") return {}
  const parsed: unknown = JSON.parse(raw)
  if (!isPlainObject(parsed)) throw new Error("TEND_MCP_SERVERS must be a JSON object of MCP servers by name.")
  return Object.fromEntries(Object.entries(parsed).map(([name, server]) => [name, declaredServerOf(name, server)]))
}

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

/** This file ships alone into pi, so it reads the shape here instead of
 *  importing the daemon's decoder. */
const declaredServerOf = (name: string, server: unknown): PiDeclaredMcpServer => {
  if (isPlainObject(server) && typeof server.url === "string" && Object.keys(server).length === 1) return { url: server.url }
  if (isPlainObject(server) && typeof server.command === "string" && Object.keys(server).every(key => key === "command" || key === "args")) {
    if (server.args === undefined) return { command: server.command }
    if (Array.isArray(server.args) && server.args.every(arg => typeof arg === "string")) return { command: server.command, args: server.args }
  }
  throw new Error(`TEND_MCP_SERVERS names "${name}" with neither a { url } nor a { command, args? } server.`)
}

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
  pi.on("session_start", async (_event, context) => {
    await refreshModelListings(options, context)
    if (pi.registerMcpServer === undefined) {
      throw new Error("Tend requires Pi 1.0 or newer with MCP support. Upgrade Pi, then restart this session.")
    }
    credentialOf(options.environment)
    for (const [name, server] of Object.entries(declaredMcpServersOf(options.environment))) pi.registerMcpServer(name, server)
    pi.registerMcpServer(TEND_TOOL_NAME, tendMcpServerFor(options.tendExecutable ?? defaultTendExecutable()))
  })
  pi.on("session_shutdown", () => {})
  if (options.environment.TEND_PERMISSION_GATE === PI_GATE_DOOR) {
    options.marks[PI_GATE_MARK] = true
    pi.on("tool_call", (event, context) => askGate(options, { door: PI_GATE_DOOR, tool: event.toolName, input: event.input, cwd: context.cwd }))
  }
}

export default createTendPiExtension({
  environment: process.env,
  now: () => Date.now(),
  judge: judgeOverSocket(process.env),
  marks: globalThis as unknown as Record<symbol, unknown>,
  startTimer: (ms, onDue) => {
    const timer = setTimeout(onDue, ms)
    return () => clearTimeout(timer)
  },
  readFile: (path) => readFile(path, "utf8"),
})
