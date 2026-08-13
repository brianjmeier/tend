/**
 * Tend's Pi program adapter. This file is deliberately self-contained and
 * imports no private Tend module paths.
 *
 * TEND_PI_PROGRAM_ADAPTER_V1 is a source-identity sentinel used only by the
 * internal embedding assertion. It is not a wire or product vocabulary.
 */

import { createHash } from "node:crypto"
import { request as httpRequest } from "node:http"
import { isAbsolute } from "node:path"

const MAX_RESPONSE_BYTES = 512 * 1024
const MAX_STREAM_LINE_BYTES = 1024 * 1024
const RECONNECT_DELAY_MS = 250
const MAX_RECONNECT_DELAY_MS = 5_000
const REFRESH_RETRY_DELAY_MS = 250
const MAX_REFRESH_RETRY_DELAY_MS = 5_000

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
    readonly content: readonly [{ readonly type: "text"; readonly text: string }]
    readonly details: unknown
  }>
}

type PiEventName = "session_start" | "session_shutdown"
type PiEventHandler = () => void | Promise<void>

export interface PiExtensionApi {
  registerTool(tool: PiToolDefinition): void
  getAllTools(): readonly { readonly name: string }[]
  getActiveTools(): string[]
  setActiveTools(names: string[]): void
  on(event: PiEventName, handler: PiEventHandler): void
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
  /** Calls `changed` for every snapshot revision; answers a disposer. */
  watch(changed: () => void): () => void
}

export interface CreateTendPiExtensionOptions {
  readonly environment?: Readonly<Record<string, string | undefined>>
  readonly connect?: (credential: TendCredential) => TendPiWire
  readonly timers?: {
    setTimeout(run: () => void, delayMs: number): unknown
    clearTimeout(handle: unknown): void
  }
}

class TendPiAdapterError extends Error {
  constructor() {
    super("Tend's agent tools are unavailable.")
    this.name = "TendPiAdapterError"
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

/** Pi tool names cannot contain the dots carried by procedure names. */
export const piToolNameFor = (procedureName: string): string => {
  const readable = `tend_${procedureName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")}`
  const suffix = createHash("sha256")
    .update(procedureName)
    .digest("hex")
    .slice(0, 32)
  const stem = readable.slice(0, 64 - suffix.length - 1).replace(/_+$/g, "")
  return `${stem}_${suffix}`
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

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

const requestJson = async (
  credential: TendCredential,
  path: string,
  body: Record<string, unknown>,
  signal?: AbortSignal,
): Promise<unknown> => {
  const source = JSON.stringify(body)
  try {
    const response = await new Promise<{ status: number; body: string }>(
      (resolve, reject) => {
        let settled = false
        let incomingResponse: import("node:http").IncomingMessage | undefined
        const finish = (
          settle: () => void,
        ) => {
          if (settled) return
          settled = true
          signal?.removeEventListener("abort", abort)
          settle()
        }
        const request = httpRequest(
          {
            socketPath: credential.socketPath,
            method: "POST",
            path,
            headers: {
              accept: "application/json",
              authorization: `Bearer ${credential.token}`,
              "content-length": Buffer.byteLength(source),
              "content-type": "application/json",
            },
          },
          (incoming) => {
            incomingResponse = incoming
            incoming.setEncoding("utf8")
            let received = ""
            incoming.on("error", (error) => finish(() => reject(error)))
            incoming.on("data", (chunk: string) => {
              received += chunk
              if (Buffer.byteLength(received) > MAX_RESPONSE_BYTES) {
                incoming.destroy(unavailable())
              }
            })
            incoming.on("end", () =>
              finish(() =>
                resolve({ status: incoming.statusCode ?? 0, body: received }),
              ),
            )
          },
        )
        const abort = () => {
          incomingResponse?.removeAllListeners()
          incomingResponse?.destroy()
          request.removeAllListeners()
          request.destroy()
          finish(() => reject(unavailable()))
        }
        signal?.addEventListener("abort", abort, { once: true })
        if (signal?.aborted === true) {
          abort()
          return
        }
        request.on("error", (error) => finish(() => reject(error)))
        request.end(source)
      },
    )
    if (response.status < 200 || response.status >= 300) throw unavailable()
    return JSON.parse(response.body)
  } catch {
    throw unavailable()
  }
}

const createDefaultWire = (credential: TendCredential): TendPiWire => ({
  listTools: (signal) => requestJson(credential, "/v1/rpc/tools", {}, signal),
  invoke: (name, input, invocationId, signal) =>
    requestJson(
      credential,
      `/v1/rpc/${name}`,
      { ...input, invocationId },
      signal,
    ),
  watch: (changed) => {
    let stopped = false
    let retry: ReturnType<typeof setTimeout> | undefined
    let request: ReturnType<typeof httpRequest> | undefined
    let reconnectDelay = RECONNECT_DELAY_MS

    const reconnect = () => {
      if (stopped || retry !== undefined) return
      const delay = reconnectDelay
      reconnectDelay = Math.min(reconnectDelay * 2, MAX_RECONNECT_DELAY_MS)
      retry = setTimeout(() => {
        retry = undefined
        open()
      }, delay)
    }

    const open = () => {
      if (stopped) return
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
          path: "/v1/canvas/stream",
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
                if (event.type === "snapshot") {
                  reconnectDelay = RECONNECT_DELAY_MS
                  changed()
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
      if (retry !== undefined) clearTimeout(retry)
      request?.destroy()
    }
  },
})

export const createTendPiExtension = (
  options: CreateTendPiExtensionOptions = {},
) => {
  const environment = options.environment ?? process.env
  const connect = options.connect ?? createDefaultWire
  const timers = options.timers ?? {
    setTimeout: (run: () => void, delayMs: number) =>
      setTimeout(run, delayMs),
    clearTimeout: (handle: unknown) =>
      clearTimeout(handle as ReturnType<typeof setTimeout>),
  }

  return (pi: PiExtensionApi): void => {
    type Connection = {
      readonly wire: TendPiWire
      readonly controller: AbortController
      stopWatch: () => void
      descriptorFingerprint?: string
      surfaceActive: boolean
      refreshAgain: boolean
      refreshing?: Promise<void>
      retryDelayMs: number
      retryTimer?: unknown
    }
    let connection: Connection | undefined
    const ownedToolNames = new Set<string>()
    const procedureByToolName = new Map<string, string>()
    const registeredDescriptorFingerprints = new Map<string, string>()

    const deactivateTools = (current: Connection) => {
      const activeWithoutTend = pi
        .getActiveTools()
        .filter((name) => !ownedToolNames.has(name))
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
      if (
        fingerprint === current.descriptorFingerprint &&
        current.surfaceActive
      ) {
        return
      }

      const activeWithoutTend = pi
        .getActiveTools()
        .filter((name) => !ownedToolNames.has(name))
      const nextNames: string[] = []
      for (const descriptor of descriptors) {
        const name = piToolNameFor(descriptor.name)
        const ownedProcedure = procedureByToolName.get(name)
        if (
          (ownedProcedure !== undefined && ownedProcedure !== descriptor.name) ||
          (ownedProcedure === undefined &&
            pi.getAllTools().some((tool) => tool.name === name))
        ) {
          throw unavailable()
        }
        const descriptorFingerprint = JSON.stringify(descriptor)
        if (
          registeredDescriptorFingerprints.get(name) !== descriptorFingerprint
        ) {
          pi.registerTool({
            name,
            label: descriptor.name,
            description: descriptor.description,
            parameters: descriptor.input,
            execute: async (toolCallId, parameters, signal) => {
              try {
                const active = connection
                if (active === undefined) throw unavailable()
                const result = await active.wire.invoke(
                  descriptor.name,
                  parameters,
                  toolCallId,
                  signal,
                )
                if (descriptor.name.startsWith("actions.")) {
                  await refresh(active, true)
                }
                return {
                  content: [{ type: "text", text: JSON.stringify(result) }],
                  details: result,
                }
              } catch {
                throw unavailable()
              }
            },
          })
          procedureByToolName.set(name, descriptor.name)
          registeredDescriptorFingerprints.set(name, descriptorFingerprint)
          ownedToolNames.add(name)
        }
        nextNames.push(name)
      }
      pi.setActiveTools([...new Set([...activeWithoutTend, ...nextNames])])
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
              deactivateTools(current)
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

    const disconnect = () => {
      const current = connection
      if (current !== undefined) deactivateTools(current)
      connection = undefined
      current?.controller.abort()
      if (current?.retryTimer !== undefined) {
        timers.clearTimeout(current.retryTimer)
        current.retryTimer = undefined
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
          surfaceActive: false,
          refreshAgain: false,
          retryDelayMs: REFRESH_RETRY_DELAY_MS,
        }
        current = started
        connection = started
        started.stopWatch = started.wire.watch(() => {
          if (connection !== started) return
          deactivateTools(started)
          if (started.retryTimer !== undefined) {
            started.refreshAgain = true
            return
          }
          void refresh(started, false)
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

export default createTendPiExtension()
