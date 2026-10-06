
import { execFile } from "node:child_process"
import { request as httpRequest } from "node:http"
import { isAbsolute } from "node:path"
import { fileURLToPath } from "node:url"

const MAX_RESPONSE_BYTES = 512 * 1024
const MAX_STREAM_LINE_BYTES = 32 * 1024 * 1024
const RECONNECT_DELAY_MS = 250
const MAX_RECONNECT_DELAY_MS = 5_000
const REFRESH_RETRY_DELAY_MS = 250
const MAX_REFRESH_RETRY_DELAY_MS = 5_000
const REFRESH_PACE_MS = 30_000
const ACTION_REPLAY_DELAY_MS = 250
const MAX_ACTION_REPLAY_DELAY_MS = 5_000

type JsonSchema = Readonly<Record<string, unknown>>

export interface PiToolDefinition {
  readonly name: string
  readonly label: string
  readonly description: string
  readonly parameters: JsonSchema
  readonly execute: (
    toolCallId: string,
    parameters: Record<string, unknown>,
    signal: AbortSignal | undefined,
  ) => Promise<{
    readonly content: readonly (
      | { readonly type: "text"; readonly text: string }
      | { readonly type: "image"; readonly mimeType: "image/png"; readonly data: string }
    )[]
    readonly details: unknown
  }>
}

export interface PiEventContext {
  readonly ui: {
    setStatus(key: string, text: string | undefined): void
  }
}

export type PiMessageEventHandler = (
  event: { readonly message: unknown },
  context: PiEventContext,
) => void

export interface PiCommandContext {
  reload(): Promise<void>
}

export interface PiCommandDefinition {
  readonly description?: string
  readonly handler: (
    args: string,
    context: PiCommandContext,
  ) => void | Promise<void>
}

/** A stdio entry of pi's `mcpServers` (pi 1.0, `docs/mcp.md`). */
export interface PiMcpServerConfig {
  readonly command: string
  readonly args: readonly string[]
  readonly exposure: "codemode"
  readonly description: string
}

export interface PiExtensionApi {
  registerTool(tool: PiToolDefinition): void
  /** Pi 1.0 and later; an older pi has no MCP client. */
  registerMcpServer?(name: string, config: PiMcpServerConfig): void
  registerCommand(name: string, command: PiCommandDefinition): void
  getAllTools(): readonly { readonly name: string }[]
  getActiveTools(): string[]
  setActiveTools(names: string[]): void
  on(event: "session_start" | "session_shutdown", handler: () => void | Promise<void>): void
  on(event: "message_start" | "message_end", handler: PiMessageEventHandler): void
}

interface TendCredential {
  readonly socketPath: string
  readonly token: string
}

interface ToolDescriptor {
  readonly name: string
  readonly description: string
  readonly input: JsonSchema
}

export interface TendPiWire {
  listTools(signal?: AbortSignal): Promise<unknown>
  invoke(
    name: string,
    input: Record<string, unknown>,
    invocationId: string,
    signal: AbortSignal | undefined,
  ): Promise<unknown>
  watch(changed: () => void): () => void
}

export type PiExtensionTimers = {
  setTimeout(run: () => void, delayMs: number): unknown
  clearTimeout(handle: unknown): void
}

export interface CreateTendPiExtensionOptions {
  readonly environment: Readonly<Record<string, string | undefined>>
  readonly connect?: (credential: TendCredential) => TendPiWire
  readonly tendExecutable?: string
  readonly timers: PiExtensionTimers
  readonly now: () => number
}

class TendPiAdapterError extends Error {
  constructor() {
    super("Tend's agent tools are unavailable.")
    this.name = "TendPiAdapterError"
  }
}

class TendPiRefusal extends Error {
  constructor(message: string) {
    super(message)
    this.name = "TendPiRefusal"
  }
}

class TendPiReplayableUnavailable extends Error {}

class TendPiStillRunning extends TendPiReplayableUnavailable {
  constructor(sentence: string) {
    super(sentence)
    this.name = "TendPiStillRunning"
  }
}

const unavailable = (): TendPiAdapterError => new TendPiAdapterError()

const readCredential = (
  environment: Readonly<Record<string, string | undefined>>,
): TendCredential => {
  const socketPath = environment.TEND_SOCKET
  const token = environment.TEND_SESSION_TOKEN
  if (
    typeof socketPath !== "string" ||
    !isAbsolute(socketPath) ||
    typeof token !== "string" ||
    !/^[0-9a-f]{32}$/.test(token)
  ) {
    throw unavailable()
  }
  return { socketPath, token }
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

const readRefusalMessage = (value: unknown): string | undefined => {
  if (
    !isRecord(value) ||
    Object.keys(value).join(",") !== "error" ||
    !isRecord(value.error) ||
    Object.keys(value.error).join(",") !== "message" ||
    typeof value.error.message !== "string" ||
    value.error.message.length === 0 ||
    value.error.message.length > REFUSAL_SENTENCE_MAX_CHARS ||
    /[\u0000-\u001f\u007f-\u009f]/.test(value.error.message)
  ) {
    return undefined
  }
  return value.error.message
}

const readToolDescriptors = (value: unknown): readonly ToolDescriptor[] => {
  if (
    !isRecord(value) ||
    Object.keys(value).join(",") !== "tools" ||
    !Array.isArray(value.tools)
  ) {
    throw unavailable()
  }
  const seen = new Set<string>()
  return value.tools.map((candidate) => {
    if (
      !isRecord(candidate) ||
      Object.keys(candidate).sort().join(",") !== "description,input,name" ||
      typeof candidate.name !== "string" ||
      !candidate.name.split(".").every(
        (segment) =>
          segment.length > 0 && /^[A-Za-z0-9_-]+$/.test(segment),
      ) ||
      seen.has(candidate.name) ||
      typeof candidate.description !== "string" ||
      !isRecord(candidate.input)
    ) {
      throw unavailable()
    }
    seen.add(candidate.name)
    return {
      name: candidate.name,
      description: candidate.description,
      input: candidate.input,
    }
  })
}

export const TEND_TOOL_NAME = "tend"

/** The same catalogue as Tend's MCP server (`tend mcp`), one tool per
 *  procedure, for codemode scripts: pi lists it to the model, connects it
 *  in the background, and follows its list changes when the session moves. */
export const tendMcpServerFor = (tendExecutable: string): PiMcpServerConfig => ({
  command: tendExecutable,
  args: ["mcp"],
  exposure: "codemode",
  description: "Tend: this session's catalogue, one tool per procedure — the calls the tend tool makes, for scripts that batch or filter them.",
})


export const LAST_REPLY_STATUS_KEY = "tend:last-reply"
export const REFUSAL_SENTENCE_MAX_CHARS = 512
export const STILL_RUNNING_OPENING = "still running — the daemon is working on "

const finishedReplyOf = (
  message: unknown,
  responseStartedAt: number,
  endedAt: number,
): { readonly outputTokens: number; readonly responseStartedAt: number; readonly endedAt: number } | undefined => {
  if (!isRecord(message) || message.stopReason === "aborted" || message.stopReason === "error") return undefined
  const usage = message.usage
  if (!isRecord(usage) || typeof usage.output !== "number" || !Number.isSafeInteger(usage.output)) return undefined
  return { outputTokens: usage.output, responseStartedAt, endedAt }
}

const isAssistantMessage = (message: unknown): boolean =>
  isRecord(message) && message.role === "assistant"

const singleToolFor = (
  descriptors: readonly ToolDescriptor[],
): { readonly description: string; readonly parameters: JsonSchema } => ({
  description: [
    "Tend — this session's hands. One call: {command, input}. There is no command that lists or describes commands: this is the whole catalogue, each with the schema its input must satisfy:",
    ...descriptors.map(
      ({ name, description, input }) =>
        `- ${name}: ${description} Input schema: ${JSON.stringify(input)}`,
    ),
  ].join("\n"),
  parameters: {
    type: "object",
    additionalProperties: false,
    required: ["command"],
    properties: {
      command: {
        type: "string",
        description: `Which Tend procedure to call — exactly one of: ${descriptors.map(({ name }) => name).join(", ")}.`,
      },
      input: {
        type: "object",
        description: "The command's input, per the schema listed for it.",
      },
    },
  },
})

const unlistedCommand = (
  command: string,
  commands: readonly string[],
): TendPiRefusal =>
  new TendPiRefusal(
    command === "sessions.kill" && commands.includes("sessions.archive")
      ? 'No command "sessions.kill" in this session\'s catalogue. To finish without discarding its record, call sessions.archive with {}. To wake another resting session, send it mail with sessions.send { id, body, delivery: "queue" }.'
      : `No command "${command}" in this session's catalogue. The commands are: ${commands.join(", ")}.`,
  )

const readCall = (
  parameters: Record<string, unknown>,
): { readonly command: string; readonly input: Record<string, unknown> } => {
  const { command, input } = parameters
  if (typeof command !== "string" || command.length === 0) {
    throw new TendPiRefusal("The tend tool needs a command.")
  }
  if (input !== undefined && !isRecord(input)) {
    throw new TendPiRefusal("The tend tool's input must be an object.")
  }
  return { command, input: input ?? {} }
}

const defaultTendExecutable = (): string =>
  fileURLToPath(new URL("./bin/tend", import.meta.url))

const MAX_CLI_OUTPUT_BYTES = MAX_RESPONSE_BYTES

const oversizedAnswer = (subject: string): TendPiRefusal =>
  new TendPiRefusal(
    `Tend ran ${subject}, but its answer was over ${MAX_CLI_OUTPUT_BYTES / 1024} KiB and was not delivered. Do not run it again; read what you need with a narrower call.`,
  )

const isStdoutOverflow = (error: Error): boolean =>
  (error as { code?: unknown }).code === "ERR_CHILD_PROCESS_STDIO_MAXBUFFER" &&
  error.message.startsWith("stdout")

const runTend = (
  tendExecutable: string,
  credential: TendCredential,
  subject: string,
  args: readonly string[],
  signal: AbortSignal | undefined,
  environment: Readonly<Record<string, string | undefined>>,
): Promise<unknown> =>
  new Promise((resolve, reject) => {
    execFile(
      tendExecutable,
      [...args],
      {
        env: {
          ...environment,
          TEND_SOCKET: credential.socketPath,
          TEND_SESSION_TOKEN: credential.token,
        },
        maxBuffer: MAX_CLI_OUTPUT_BYTES,
        ...(signal === undefined ? {} : { signal }),
      },
      (error, stdout, stderr) => {
        if (error === null) {
          try {
            resolve(JSON.parse(String(stdout)))
          } catch {
            reject(unavailable())
          }
          return
        }
        if (isStdoutOverflow(error)) {
          reject(oversizedAnswer(subject))
          return
        }
        const code = (error as { code?: unknown }).code
        const sentence = String(stderr).replace(/^tend: /, "").replace(/\n$/, "")
        const message = readRefusalMessage({ error: { message: sentence } })
        if (code === 1) {
          reject(message === undefined ? unavailable() : new TendPiRefusal(message))
          return
        }
        if (code === 3 && message !== undefined && message.startsWith(STILL_RUNNING_OPENING)) {
          reject(new TendPiStillRunning(message))
          return
        }
        if (code === 2 && /^no daemon at .+ — is Tend running\?$/.test(sentence)) {
          reject(new TendPiReplayableUnavailable())
          return
        }
        reject(unavailable())
      },
    )
  })

const waitForReplayOn = (timers: PiExtensionTimers) => (
  delayMs: number,
  signal: AbortSignal | undefined,
): Promise<void> =>
  new Promise((resolve, reject) => {
    if (signal?.aborted === true) {
      reject(unavailable())
      return
    }
    const timer = timers.setTimeout(done, delayMs)
    function done(): void {
      signal?.removeEventListener("abort", aborted)
      resolve()
    }
    function aborted(): void {
      timers.clearTimeout(timer)
      reject(unavailable())
    }
    signal?.addEventListener("abort", aborted, { once: true })
  })

export const replayActionInvocation = async <T>(
  name: string,
  signal: AbortSignal | undefined,
  attempt: () => Promise<T>,
  options: {
    retryable?(error: unknown): boolean
    wait(delayMs: number, signal: AbortSignal | undefined): Promise<void>
  },
): Promise<T> => {
  const retryable =
    options.retryable ?? ((error: unknown) => error instanceof TendPiReplayableUnavailable)
  const wait = options.wait
  let delayMs = ACTION_REPLAY_DELAY_MS
  for (;;) {
    try {
      return await attempt()
    } catch (error) {
      if (!retryable(error) || !name.startsWith("actions.")) throw error
      await wait(delayMs, signal)
      delayMs = Math.min(delayMs * 2, MAX_ACTION_REPLAY_DELAY_MS)
    }
  }
}

const createDefaultWire = (
  credential: TendCredential,
  timers: PiExtensionTimers,
  environment: Readonly<Record<string, string | undefined>>,
  tendExecutable: string = defaultTendExecutable(),
): TendPiWire => ({
  listTools: async (signal) => ({
    tools: await runTend(tendExecutable, credential, "tools", ["tools"], signal, environment),
  }),
  invoke: async (name, input, invocationId, signal) => {
    const args = [
      "call",
      name,
      "--input",
      JSON.stringify(input),
      "--invocation-id",
      invocationId,
    ] as const
    return replayActionInvocation(name, signal, () =>
      runTend(tendExecutable, credential, name, args, signal, environment),
      { wait: waitForReplayOn(timers) },
    )
  },
  watch: (changed) => {
    let stopped = false
    let retry: unknown
    let request: ReturnType<typeof httpRequest> | undefined
    let reconnectDelay = RECONNECT_DELAY_MS

    const reconnect = () => {
      if (stopped || retry !== undefined) return
      const delay = reconnectDelay
      reconnectDelay = Math.min(reconnectDelay * 2, MAX_RECONNECT_DELAY_MS)
      retry = timers.setTimeout(() => {
        retry = undefined
        open()
      }, delay)
    }

    let firstOpen = true
    const open = () => {
      if (stopped) return
      let current = firstOpen
      firstOpen = false
      let finished = false
      const finish = () => {
        if (finished) return
        finished = true
        reconnect()
      }
      request = httpRequest(
        {
          socketPath: credential.socketPath,
          method: "GET",
          path: "/v1/board/changes",
          headers: { accept: "application/x-ndjson" },
        },
        (incoming) => {
          if ((incoming.statusCode ?? 0) !== 200) {
            incoming.resume()
            finish()
            return
          }
          incoming.setEncoding("utf8")
          let buffered = ""
          incoming.on("data", (chunk: string) => {
            buffered += chunk
            if (Buffer.byteLength(buffered) > MAX_STREAM_LINE_BYTES) {
              incoming.destroy()
              return
            }
            let newline = buffered.indexOf("\n")
            while (newline !== -1) {
              const line = buffered.slice(0, newline)
              buffered = buffered.slice(newline + 1)
              try {
                const event = JSON.parse(line) as { readonly type?: unknown }
                if (event.type === "changed") {
                  reconnectDelay = RECONNECT_DELAY_MS
                  if (current) current = false
                  else changed()
                }
              } catch {
                incoming.destroy()
                return
              }
              newline = buffered.indexOf("\n")
            }
          })
          incoming.on("error", finish)
          incoming.on("end", finish)
          incoming.on("close", finish)
        },
      )
      request.on("error", finish)
      request.end()
    }

    open()
    return () => {
      stopped = true
      if (retry !== undefined) timers.clearTimeout(retry)
      request?.destroy()
    }
  },
})

export const createTendPiExtension = (
  options: CreateTendPiExtensionOptions,
) => {
  const { environment, timers, now } = options
  const connect =
    options.connect ??
    ((credential: TendCredential) =>
      createDefaultWire(credential, timers, environment, options.tendExecutable))

  return (pi: PiExtensionApi): void => {
    let responseStartedAt: number | null = null
    pi.on("message_start", (event) => {
      if (isAssistantMessage(event.message)) responseStartedAt = now()
    })
    pi.on("message_end", (event, context) => {
      if (!isAssistantMessage(event.message)) return
      const endedAt = now()
      const startedAt = responseStartedAt
      responseStartedAt = null
      if (startedAt === null) return
      const reply = finishedReplyOf(event.message, startedAt, endedAt)
      if (reply !== undefined) context.ui.setStatus(LAST_REPLY_STATUS_KEY, JSON.stringify(reply))
    })

    pi.registerCommand("reload", {
      description: "Reload Pi extensions, skills, prompts, themes, and context files",
      handler: async (_args, context) => {
        await context.reload()
      },
    })

    type Connection = {
      readonly wire: TendPiWire
      readonly controller: AbortController
      stopWatch: () => void
      descriptorFingerprint?: string
      commands: readonly string[]
      surfaceActive: boolean
      refreshAgain: boolean
      refreshing?: Promise<void>
      retryDelayMs: number
      retryTimer?: unknown
      paceTimer?: unknown
    }
    let connection: Connection | undefined
    let ownsTool = false
    let registeredFingerprint: string | undefined

    const deactivateTools = (current: Connection) => {
      const activeWithoutTend = pi
        .getActiveTools()
        .filter((name) => name !== TEND_TOOL_NAME)
      pi.setActiveTools(activeWithoutTend)
      current.surfaceActive = false
    }

    const applyTools = async (current: Connection) => {
      if (connection !== current) return
      const descriptors = readToolDescriptors(
        await current.wire.listTools(current.controller.signal),
      )
      if (connection !== current) return
      const fingerprint = JSON.stringify(descriptors)
      current.commands = descriptors.map(({ name }) => name)
      current.retryDelayMs = REFRESH_RETRY_DELAY_MS
      if (
        fingerprint === current.descriptorFingerprint &&
        current.surfaceActive
      ) {
        return
      }

      const activeWithoutTend = pi
        .getActiveTools()
        .filter((name) => name !== TEND_TOOL_NAME)
      if (
        !ownsTool &&
        pi.getAllTools().some((tool) => tool.name === TEND_TOOL_NAME)
      ) {
        throw unavailable()
      }
      if (registeredFingerprint !== fingerprint) {
        const surface = singleToolFor(descriptors)
        pi.registerTool({
          name: TEND_TOOL_NAME,
          label: TEND_TOOL_NAME,
          description: surface.description,
          parameters: surface.parameters,
          execute: async (toolCallId, parameters, signal) => {
            const call = readCall(parameters)
            try {
              const active = connection
              if (active === undefined) throw unavailable()
              const result = await active.wire.invoke(
                call.command,
                call.input,
                toolCallId,
                signal ?? active.controller.signal,
              )
              if (call.command.startsWith("actions.")) {
                await refresh(active, false)
              }
              if (call.command === "board.read" && call.input.as === "image") {
                if (!isRecord(result) || result.mimeType !== "image/png" || typeof result.data !== "string") {
                  throw new TendPiRefusal("Tend did not return a PNG board image. Update the daemon and retry.")
                }
                const { data, ...metadata } = result
                return {
                  content: [
                    { type: "text", text: JSON.stringify(metadata) },
                    { type: "image", mimeType: "image/png", data },
                  ],
                  details: metadata,
                }
              }
              return {
                content: [{ type: "text", text: JSON.stringify(result) }],
                details: result,
              }
            } catch (error) {
              const commands = connection?.commands ?? []
              if (commands.length > 0 && !commands.includes(call.command)) {
                throw unlistedCommand(call.command, commands)
              }
              if (error instanceof TendPiRefusal || error instanceof TendPiStillRunning) throw error
              throw unavailable()
            }
          },
        })
        registeredFingerprint = fingerprint
        ownsTool = true
      }
      pi.setActiveTools([...new Set([...activeWithoutTend, TEND_TOOL_NAME])])
      current.descriptorFingerprint = fingerprint
      current.surfaceActive = true
      current.retryDelayMs = REFRESH_RETRY_DELAY_MS
    }

    const scheduleRetry = (current: Connection) => {
      if (
        connection !== current ||
        current.controller.signal.aborted ||
        current.retryTimer !== undefined
      ) {
        return
      }
      const delay = current.retryDelayMs
      current.retryDelayMs = Math.min(
        current.retryDelayMs * 2,
        MAX_REFRESH_RETRY_DELAY_MS,
      )
      current.retryTimer = timers.setTimeout(() => {
        current.retryTimer = undefined
        if (connection !== current || current.controller.signal.aborted) return
        void refresh(current, false)
      }, delay)
    }

    const pace = (current: Connection) => {
      current.paceTimer = timers.setTimeout(() => {
        current.paceTimer = undefined
        if (
          connection !== current ||
          current.controller.signal.aborted ||
          !current.refreshAgain ||
          current.refreshing !== undefined
        ) {
          return
        }
        readOnRevision(current)
      }, REFRESH_PACE_MS)
    }

    const refresh = (
      current: Connection,
      reportFailure: boolean,
    ): Promise<void> => {
      if (current.refreshing !== undefined) {
        current.refreshAgain = true
        return reportFailure
          ? current.refreshing
          : current.refreshing.catch(() => {})
      }
      const running = (async () => {
        do {
          current.refreshAgain = false
          try {
            await applyTools(current)
          } catch (error) {
            if (connection === current && !current.controller.signal.aborted) {
              if (!reportFailure) scheduleRetry(current)
            }
            throw error
          }
        } while (connection === current && current.refreshAgain)
      })()
      current.refreshing = running
      void running.then(
        () => {
          if (current.refreshing === running) current.refreshing = undefined
        },
        () => {
          if (current.refreshing === running) current.refreshing = undefined
        },
      )
      return reportFailure ? running : running.catch(() => {})
    }

    const readOnRevision = (current: Connection) => {
      void refresh(current, false)
      pace(current)
    }

    const disconnect = () => {
      const current = connection
      if (current !== undefined) deactivateTools(current)
      connection = undefined
      current?.controller.abort()
      if (current?.retryTimer !== undefined) {
        timers.clearTimeout(current.retryTimer)
        current.retryTimer = undefined
      }
      if (current?.paceTimer !== undefined) {
        timers.clearTimeout(current.paceTimer)
        current.paceTimer = undefined
      }
      current?.stopWatch()
    }

    pi.on("session_start", async () => {
      disconnect()
      let current: Connection | undefined
      try {
        const credential = readCredential(environment)
        pi.registerMcpServer?.(TEND_TOOL_NAME, tendMcpServerFor(options.tendExecutable ?? defaultTendExecutable()))
        const started: Connection = {
          wire: connect(credential),
          controller: new AbortController(),
          stopWatch: () => {},
          commands: [],
          surfaceActive: false,
          refreshAgain: false,
          retryDelayMs: REFRESH_RETRY_DELAY_MS,
        }
        current = started
        connection = started
        started.stopWatch = started.wire.watch(() => {
          if (connection !== started) return
          if (started.retryTimer !== undefined || started.paceTimer !== undefined || started.refreshing !== undefined) {
            started.refreshAgain = true
            return
          }
          readOnRevision(started)
        })
        await refresh(started, true)
      } catch {
        if (
          current?.controller.signal.aborted === true ||
          connection !== current
        ) {
          return
        }
        if (current !== undefined) scheduleRetry(current)
        else disconnect()
        throw unavailable()
      }
    })
    pi.on("session_shutdown", () => {
      disconnect()
    })
  }
}

export default createTendPiExtension({
  environment: process.env,
  timers: {
    setTimeout: (run, delayMs) => setTimeout(run, delayMs),
    clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
  },
  now: () => Date.now(),
})
