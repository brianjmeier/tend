

import { McpServer, ProtocolError, ProtocolErrorCode, type Transport } from "@modelcontextprotocol/server"
import { serveStdio } from "@modelcontextprotocol/server/stdio"

import { cappedExponentialDelay } from "../../../packages/protocol/src/backoff"
import { isCredentialRefusal } from "../../../packages/protocol/src/station-refusals"
import { TEND_BUILD_ID } from "../../../packages/protocol/src/wire-vocabulary"
import { TEND_PRESENCE } from "../../../packages/tend/src/agent-guidance"

import { answerText, EXIT_OK, EXIT_REFUSED, EXIT_USAGE, openTendApi, refusalOf, sessionSpeaker, type CatalogueEntry, type Speaker, type TendApi, type UnixFetch } from "./tend-api"

export type McpIo = {
  readonly env: Readonly<Record<string, string | undefined>>
  readonly socketPath: string
  readonly fetch: UnixFetch
  readonly stderr: (text: string) => void
  readonly transport: Transport
  /** Arms `onDue` once after `ms`, unless the returned stop runs first. */
  readonly startTimer: (ms: number, onDue: () => void) => () => void
  readonly invocationId: () => string
  readonly now: () => number
}

export const MCP_SERVER_NAME = "tend"


const CALL_PATIENCE_MS = 2_000_000_000
export const TOOL_LIST_PATIENCE_MS = 20_000

const REFRESH_PACE_MS = 1_000
const RECONNECT_DELAY_MS = 250
const MAX_RECONNECT_DELAY_MS = 5_000

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)


const resultOf = (answer: unknown) => {
  if (isRecord(answer) && answer.mimeType === "image/png" && typeof answer.data === "string") {
    const { data, ...metadata } = answer
    return {
      content: [
        { type: "text" as const, text: answerText(metadata, false) },
        { type: "image" as const, mimeType: "image/png", data },
      ],
    }
  }
  return {
    content: [{ type: "text" as const, text: answerText(answer, false) }],
    ...(isRecord(answer) ? { structuredContent: answer } : {}),
  }
}


/* A list asked while the daemon is not ready waits for it. */
const settledCatalogue = async (api: TendApi, io: McpIo, signal: AbortSignal) => {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await api.catalogue(signal)
    } catch (error) {
      if (isCredentialRefusal(error) || signal.aborted) throw error
    }
    await new Promise<void>((resolve, reject) => {
      const onAbort = () => {
        stop()
        reject(signal.reason)
      }
      const stop = io.startTimer(cappedExponentialDelay(attempt, RECONNECT_DELAY_MS, 2, MAX_RECONNECT_DELAY_MS), () => {
        signal.removeEventListener("abort", onAbort)
        resolve()
      })
      signal.addEventListener("abort", onAbort, { once: true })
    })
  }
}

const scopeText = (entries: readonly CatalogueEntry[]): string => answerText({ tools: entries }, false)

/** The scope as the daemon states it now; undefined while it settles. */
const scopeOf = async (api: TendApi, signal: AbortSignal): Promise<string | undefined> => {
  try {
    return scopeText(await api.peek(signal))
  } catch (error) {
    return isCredentialRefusal(error) ? scopeText([]) : undefined
  }
}

type ListTools = (signal: AbortSignal) => Promise<readonly CatalogueEntry[]>

const serverFor = (api: TendApi, io: McpIo, listTools: ListTools): McpServer => {
  const mcp = new McpServer(
    { name: MCP_SERVER_NAME, version: TEND_BUILD_ID },
    {
      capabilities: { tools: { listChanged: true } },
      instructions: TEND_PRESENCE,
      cacheHints: { "tools/list": { ttlMs: 0, cacheScope: "private" } },
    },
  )
  /* The list and the call are the daemon's, not a registry's: the SDK's
     documented route for custom handlers is its underlying server. */
  mcp.server.setRequestHandler("tools/list", async (_request, served) => {
    try {
      const entries = await listTools(served.mcpReq.signal)
      return { tools: entries.map(({ name, description, input }) => ({ name, description, inputSchema: input })) }
    } catch (error) {
      throw new ProtocolError(ProtocolErrorCode.InternalError, refusalOf(error, api.socketPath).sentence)
    }
  })
  mcp.server.setRequestHandler("tools/call", async (request, served) => {
    const call = api.call(request.params.name, request.params.arguments ?? {}, {
      mint: io.invocationId,
      deadlineMs: CALL_PATIENCE_MS,
      signal: served.mcpReq.signal,
    })
    try {
      return resultOf(await call.answer)
    } catch (error) {
      const refusal = refusalOf(error, api.socketPath)
      return { content: [{ type: "text" as const, text: refusal.sentence }], structuredContent: { refused: refusal.sentence, code: refusal.code }, isError: true }
    }
  })
  return mcp
}

export const runTendMcp = async (io: McpIo): Promise<number> => {
  const token = io.env.TEND_SESSION_TOKEN
  if (token === undefined || token.length === 0) {
    io.stderr("tend mcp: no session credential (TEND_SESSION_TOKEN); the MCP server speaks only for a Tend session.\n")
    return EXIT_USAGE
  }
  let speaker: Speaker
  try {
    speaker = sessionSpeaker(token)
  } catch (error) {
    io.stderr(`tend mcp: ${(error as Error).message}\n`)
    return EXIT_USAGE
  }
  const api = openTendApi({
    socketPath: io.socketPath,
    speaker,
    now: io.now,
    startTimer: io.startTimer,
    fetch: io.fetch,
    report: (message) => io.stderr(`tend mcp: ${message}\n`),
  })

  let known: string | undefined
  try {
    known = scopeText(await api.catalogue())
  } catch (error) {
    if (isCredentialRefusal(error)) {
      io.stderr(`tend mcp: ${refusalOf(error, io.socketPath).sentence}\n`)
      return EXIT_REFUSED
    }
  }

  const servers = new Set<McpServer>()
  let reading = false
  let readAgain = false
  let stopPace: (() => void) | undefined
  let stopped = false
  const refreshStop = new AbortController()
  let refreshing = Promise.resolve()
  let shown: readonly CatalogueEntry[] = []
  let shownScope: string | undefined
  let owed = false
  let isCurrent = false
  let changes = 0
  let chases = 0
  let stopChase: (() => void) | undefined

  const announceIfChanged = async (): Promise<void> => {
    reading = true
    try {
      do {
        readAgain = false
        const scope = await scopeOf(api, refreshStop.signal)
        if (stopped) return
        if (scope === undefined) {
          owed = true
        } else {
          owed = false
          chases = 0
        }
        if (scope !== undefined && (scope !== known || (shownScope !== undefined && scope !== shownScope))) {
          known = scope
          for (const server of servers) server.sendToolListChanged()
        }
      } while (readAgain && !stopped)
    } finally {
      reading = false
    }
    if (owed) chase()
  }

  const chase = (): void => {
    if (stopped || stopChase !== undefined) return
    stopChase = io.startTimer(cappedExponentialDelay(chases, RECONNECT_DELAY_MS, 2, MAX_RECONNECT_DELAY_MS), () => {
      stopChase = undefined
      chases += 1
      onBoardChanged(true)
    })
  }

  const show = (entries: readonly CatalogueEntry[]): readonly CatalogueEntry[] => {
    shown = entries
    known = scopeText(entries)
    shownScope = known
    return entries
  }

  const listTools: ListTools = async (signal) => {
    if (isCurrent) return shown
    const readFrom = changes
    const patience = new AbortController()
    const stopPatience = io.startTimer(TOOL_LIST_PATIENCE_MS, () => patience.abort())
    try {
      const entries = await settledCatalogue(api, io, AbortSignal.any([signal, patience.signal]))
      owed = false
      isCurrent = readFrom === changes
      return show(entries)
    } catch (error) {
      if (signal.aborted) throw error
      if (patience.signal.aborted) {
        owed = true
        chase()
        return show(shown)
      }
      io.stderr(`tend mcp: ${refusalOf(error, api.socketPath).sentence}\n`)
      return show([])
    } finally {
      stopPatience()
    }
  }

  const onBoardChanged = (reconcile: boolean): void => {
    if (stopped) return
    isCurrent = false
    changes += 1
    if (reconcile) {
      stopPace?.()
      stopPace = undefined
      if (reading) { readAgain = true; return }
      refreshing = announceIfChanged()
      return
    }
    if (reading || stopPace !== undefined) {
      readAgain = true
      return
    }
    refreshing = announceIfChanged()
    stopPace = io.startTimer(REFRESH_PACE_MS, () => {
      stopPace = undefined
      if (readAgain && !reading) onBoardChanged(false)
    })
  }

  const stopFeed = watchBoardChanges({ ...io, fetch: api.fetch }, onBoardChanged)

  const closed = Promise.withResolvers<void>()
  const handle = serveStdio(
    ({ era }) => {
      const server = serverFor(api, io, listTools)
      server.server.onclose = () => {
        servers.delete(server)
      }
      servers.add(server)
      io.stderr(`tend mcp: serving the ${era} protocol era\n`)
      return server
    },
    {
      transport: closingWith(io.transport, () => closed.resolve()),
      onerror: (error) => io.stderr(`tend mcp: ${error.message}\n`),
    },
  )
  await closed.promise
  stopped = true
  refreshStop.abort()
  stopPace?.()
  stopChase?.()
  stopFeed()
  await refreshing
  await handle.close()
  return EXIT_OK
}


const closingWith = (inner: Transport, onClosed: () => void): Transport => {
  const outer: Transport = {
    start: () => inner.start(),
    send: (message, options) => inner.send(message, options),
    close: () => inner.close(),
  }
  inner.onclose = () => {
    outer.onclose?.()
    onClosed()
  }
  inner.onerror = (error) => outer.onerror?.(error)
  inner.onmessage = (message, extra) => outer.onmessage?.(message, extra)
  if (inner.setProtocolVersion !== undefined) {
    outer.setProtocolVersion = (version) => inner.setProtocolVersion?.(version)
  }
  return outer
}


const watchBoardChanges = (io: McpIo, changed: (reconcile: boolean) => void): (() => void) => {
  let stopped = false
  let delayMs = RECONNECT_DELAY_MS
  let hangUp: AbortController | undefined
  let stopRetry: (() => void) | undefined

  const reconnect = (): void => {
    if (stopped || stopRetry !== undefined) return
    const delay = delayMs
    delayMs = Math.min(delayMs * 2, MAX_RECONNECT_DELAY_MS)
    stopRetry = io.startTimer(delay, () => {
      stopRetry = undefined
      void open()
    })
  }

  const open = async (): Promise<void> => {
    if (stopped) return
    hangUp = new AbortController()
    try {
      const response = await io.fetch("http://tend.local/v1/board/changes", {
        unix: io.socketPath,
        headers: { accept: "application/x-ndjson" },
        signal: hangUp.signal,
      })
      if (!response.ok || response.body === null) throw new Error(`The board feed answered ${response.status}.`)
      const decoder = new TextDecoder()
      let buffered = ""
      let reconcile = true
      for await (const chunk of response.body) {
        buffered += decoder.decode(chunk, { stream: true })
        let newline = buffered.indexOf("\n")
        while (newline !== -1) {
          const line = buffered.slice(0, newline)
          buffered = buffered.slice(newline + 1)
          if ((JSON.parse(line) as { type?: unknown }).type === "changed") {
            delayMs = RECONNECT_DELAY_MS
            changed(reconcile)
            reconcile = false
          }
          newline = buffered.indexOf("\n")
        }
      }
    } catch {
      /* A dropped feed reopens below; the catalogue read itself reports. */
    }
    reconnect()
  }

  void open()
  return () => {
    stopped = true
    stopRetry?.()
    hangUp?.abort()
  }
}
