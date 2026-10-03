/**
 * Tend's Pi program adapter. This file is deliberately self-contained and
 * imports no private Tend module paths.
 *
 * The agent sees ONE tool, `tend`, whose `command` is any entry of the
 * daemon's catalogue for this session; the tool is a wrapper around the
 * `tend` CLI the daemon leaves beside this file (`./apps/cli/bin/tend`), so every
 * agent call is a shell call anyone could make with the same credential.
 * The daemon scopes each call from that credential (`agentMayCall`) — the
 * command enum is the palette's table of contents, never the permission.
 *
 * TEND_PI_PROGRAM_ADAPTER_V1 is a source-identity sentinel used only by the
 * internal embedding assertion. It is not a wire or product vocabulary.
 */

import { execFile } from "node:child_process"
import { request as httpRequest } from "node:http"
import { isAbsolute } from "node:path"
import { fileURLToPath } from "node:url"

const MAX_RESPONSE_BYTES = 512 * 1024
/* Mirrors pi-rpc-client.ts: one JSON line can carry a whole tool result on
   a resumed session, so the bound is for lost framing, not for size. */
const MAX_STREAM_LINE_BYTES = 32 * 1024 * 1024
const RECONNECT_DELAY_MS = 250
const MAX_RECONNECT_DELAY_MS = 5_000
const REFRESH_RETRY_DELAY_MS = 250
const MAX_REFRESH_RETRY_DELAY_MS = 5_000
/* A palette re-read is a `tend tools` subprocess. A busy board turns over
   many times a minute across every agent on the machine while the palette
   holds for hours, and a stale palette only earns a refusal — so revisions
   inside this window count as one. */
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

export interface PiExtensionApi {
  registerTool(tool: PiToolDefinition): void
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
  /** Calls `changed` for every committed board revision; answers a disposer. */
  watch(changed: () => void): () => void
}

/** The shape of the daemon's `Timers` seam. This file is copied alone into
 *  the Pi host and imports nothing from the repository, so it spells it. */
export type PiExtensionTimers = {
  setTimeout(run: () => void, delayMs: number): unknown
  clearTimeout(handle: unknown): void
}

export interface CreateTendPiExtensionOptions {
  readonly environment: Readonly<Record<string, string | undefined>>
  readonly connect?: (credential: TendCredential) => TendPiWire
  /** The `tend` command to wrap; default: the launcher beside this file. */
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

/** The CLI reached the durable invocation boundary but did not receive its
 * answer. Actions may replay this exact invocation id; malformed output,
 * missing executables, and daemon refusals are deliberately not replayable. */
class TendPiReplayableUnavailable extends Error {}

/** The CLI's patience ran out while the daemon was still working on this
 * invocation (exit 3): the answer is coming under the same id. An action
 * replays into it; a read hears the CLI's sentence. */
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

/** Spelled here, not imported: the protocol's LAST_REPLY_STATUS_KEY and
 *  REFUSAL_SENTENCE_MAX_CHARS and the CLI's STILL_RUNNING_OPENING, held to
 *  their sources by the adapter's contract test. */
export const LAST_REPLY_STATUS_KEY = "tend:last-reply"
export const REFUSAL_SENTENCE_MAX_CHARS = 512
export const STILL_RUNNING_OPENING = "still running — the daemon is working on "

/** The provider's pace is clocked in pi's own process, so nothing after it —
 *  the RPC pipe, the daemons, ssh, the app — sits inside the window. The
 *  window opens at the assistant's `message_start`, which pi's agent loop
 *  emits on pi-ai's `start` (response headers in, retries done), not at the
 *  first visible token: a hidden-reasoning model shows nothing while it
 *  reasons, yet `usage.output` counts those tokens. An aborted or failed
 *  reply is no measure of the provider's pace. */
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

/** The one tool: every catalogue entry is a `command`; each command's own
 *  input schema is spelled beside it so the model can fill `input`. The
 *  daemon validates the input and scopes the command; a wrong `input` or a
 *  command beyond this session's reach comes back as its sentence.
 *
 *  The command list is prose, deliberately not a schema `enum`: Pi's schema
 *  check answers an unlisted command with "must be equal to one of the
 *  allowed values" and names none of them, so a model that guessed
 *  `actions.list` learned nothing. Unlisted commands now reach `execute`,
 *  which answers with the catalogue itself. */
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

/** What an unlisted command hears once the daemon has said no: the catalogue,
 *  so the next call can be right. */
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

/** `tend` from here: the launcher the daemon writes beside this adapter.
 *  Resolved lazily so a test can hand in another. */
const defaultTendExecutable = (): string =>
  fileURLToPath(new URL("./bin/tend", import.meta.url))

const MAX_CLI_OUTPUT_BYTES = MAX_RESPONSE_BYTES

/** The answer was given but cannot be carried here. Never replayed: the same
 *  question earns the same answer, and an action has already happened. */
const oversizedAnswer = (subject: string): TendPiRefusal =>
  new TendPiRefusal(
    `Tend ran ${subject}, but its answer was over ${MAX_CLI_OUTPUT_BYTES / 1024} KiB and was not delivered. Do not run it again; read what you need with a narrower call.`,
  )

const isStdoutOverflow = (error: Error): boolean =>
  (error as { code?: unknown }).code === "ERR_CHILD_PROCESS_STDIO_MAXBUFFER" &&
  error.message.startsWith("stdout")

/** One `tend` call: the CLI's stdout is the daemon's answer, its exit 1 is
 *  the daemon's refusal (`tend: <sentence>` on stderr), its exact exit-2
 *  reachability sentence is replayable by an action, and its exit-3 "still
 *  running" is the same invocation still being worked on. An answer larger
 *  than the bound is a refusal naming the subject. Everything else is opaque
 *  unavailability. */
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

/** @internal Exported for the adapter's contract test. The caller closes over
 * one immutable argv (including the invocation id), so every retry is replay,
 * never a second logical action. */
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
  /* The catalogue and every call go through the CLI — the wrapper is the
     wrapper. The board stream below stays a plain read of the socket. */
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
      /* The feed opens on the current revision, which the session-start read
         already covers; a reopen's first line stands for whatever changed
         while the feed was down. */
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
      /** The catalogue as last read — what an unlisted command is told. */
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
      /* A read that succeeded ends the backoff, changed palette or not. */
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
              /* Passed through as asked: the daemon decides reach and shape.
                 A command outside this session's scope is its refusal. */
              const result = await active.wire.invoke(
                call.command,
                call.input,
                toolCallId,
                signal ?? active.controller.signal,
              )
              /* An action may have moved this session; its result waits
                 for the new palette but does not fail with a palette read —
                 the read retries on its own. */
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
              /* The daemon has said no. When the command was never in the
                 catalogue, the useful sentence is the catalogue — the
                 daemon's own refusal cannot name what this session may say. */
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

    /* The revisions that arrived inside the window are one re-read when it
       ends; a read already under way takes them on its own loop. */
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
            /* The surface already up stays up: a catalogue read that fails
               costs a retry, never the tool. The daemon scopes every call,
               so a stale palette can only earn a refusal, while a missing
               tool earns "Tool tend not found" mid-thought. */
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
        const started: Connection = {
          wire: connect(readCredential(environment)),
          controller: new AbortController(),
          stopWatch: () => {},
          commands: [],
          surfaceActive: false,
          refreshAgain: false,
          retryDelayMs: REFRESH_RETRY_DELAY_MS,
        }
        current = started
        connection = started
        /* A board revision re-reads the catalogue through a `tend tools`
           subprocess, at most once per pace window. The tool stays active
           across that read: taking it away first left a window on every
           redraw in which the agent's next call failed with "Tool tend not
           found". */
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
        disconnect()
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
