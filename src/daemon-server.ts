/**
 * The daemon's wire: RPC semantics, HTTP framing — not REST (§7).
 *
 * Three routes exist. `GET /v1/health` answers the shell's probe.
 * `GET /v1/canvas/stream` is NDJSON — hello, status, then every committed
 * snapshot, coalesced to the latest when the consumer lags, because a
 * snapshot is complete state and an old one has nothing the new one lacks.
 * `POST /v1/rpc/<name>` calls a procedure: JSON message in, JSON answer
 * out, and an error is status 400 carrying the speakable message, nothing
 * more.
 *
 * The procedure table is handed in, not owned: verbs, commands, and reads
 * join it as they are built, and this module stays what it is — framing.
 * What it does own is the invocation store (§6): a call carrying an
 * `invocationId` has its answer written into the state document before the
 * caller hears it, a repeated id answers the stored result without
 * re-running anything, errors replay like results, and a duplicate arriving
 * mid-run waits for the first answer. Retries are safe everywhere because
 * this middleware wraps every procedure alike.
 */

import { unlink } from "node:fs/promises"

import {
  projectSnapshot,
  type StateDocument,
  type StoredInvocationAnswer,
} from "./state-document"
import type { StateWriter } from "./state-writer"
import { CONTEXT_VIEW_ROUTE_PATTERN } from "./context-view-surface"
import { isRecord, TEND_BUILD_ID } from "./wire-vocabulary"

const WIRE_PROTOCOL_VERSION = 1

/**
 * The replay window (§6's stored answers). The plan sets no bound, but an
 * adapter stamping an id on every tool call would otherwise grow the
 * document without end — so the store keeps the newest answers and lets
 * the oldest go. A retry older than the window re-runs its procedure;
 * within it, retries are safe everywhere.
 */
const MAX_STORED_INVOCATIONS = 512
const contextViewRoutePattern = new RegExp(CONTEXT_VIEW_ROUTE_PATTERN)

export type Procedure = (input: unknown) => Promise<unknown>

/** Built view bundles, served per fingerprint (§8). Hosting fills it. */
export type ViewStore = {
  get(contextId: string, fingerprint: string): string | undefined
}

export type DaemonServer = {
  stop(): Promise<void>
}

const speakable = (error: unknown): string =>
  error instanceof Error ? error.message : String(error)

const errorResponse = (message: string): Response =>
  Response.json({ error: { message } }, { status: 400 })

const answerResponse = (answer: StoredInvocationAnswer): Response =>
  answer.outcome === "result"
    ? Response.json(answer.result)
    : errorResponse(answer.message)

export const startDaemonServer = async (options: {
  socketPath: string
  writer: StateWriter
  procedures: Record<string, Procedure>
  views?: ViewStore
  /** Consulted when the static table misses — commands live and die with
   *  their contexts, so their arms resolve at call time. */
  resolveProcedure?: (name: string) => Procedure | undefined
}): Promise<DaemonServer> => {
  const { socketPath, writer, procedures } = options
  const daemonInstanceId = crypto.randomUUID()
  const inFlightInvocations = new Map<string, Promise<StoredInvocationAnswer>>()

  /* A dead socket file from a daemon that never got to clean up would make
     this one fail to bind. Only "already gone" is the outcome asked for —
     anything else (a permission problem, a directory in the way) must speak
     now, where the message is clear, not at the bind. */
  await unlink(socketPath).catch((error: NodeJS.ErrnoException) => {
    if (error?.code !== "ENOENT") throw error
  })

  const canvasStream = () => {
    const streamId = crypto.randomUUID()
    const encoder = new TextEncoder()
    let sequence = 0
    let pending: StateDocument | null = null
    let unsubscribe = () => {}
    /* Set by cancel() before unsubscribing, so a write landing in the same
       tick cannot enqueue into a controller the consumer already left. The
       flag makes the race unrepresentable; there is nothing to catch. */
    let cancelled = false
    const line = (event: Record<string, unknown>) =>
      encoder.encode(
        `${JSON.stringify({
          protocolVersion: WIRE_PROTOCOL_VERSION,
          daemonInstanceId,
          streamId,
          sequence: sequence++,
          ...event,
        })}\n`,
      )
    const enqueueSnapshot = (
      controller: ReadableStreamDefaultController<Uint8Array>,
      document: StateDocument,
    ) => {
      controller.enqueue(
        line({ type: "snapshot", snapshot: projectSnapshot(document) }),
      )
    }
    return new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(line({ type: "hello", buildId: TEND_BUILD_ID }))
        controller.enqueue(line({ type: "status", status: "ready" }))
        enqueueSnapshot(controller, writer.current())
        unsubscribe = writer.subscribe((document) => {
          if (cancelled) return
          if ((controller.desiredSize ?? 0) > 0) {
            enqueueSnapshot(controller, document)
          } else {
            pending = document
          }
        })
      },
      pull(controller) {
        if (pending !== null && !cancelled) {
          const document = pending
          pending = null
          enqueueSnapshot(controller, document)
        }
      },
      cancel() {
        cancelled = true
        unsubscribe()
      },
    })
  }

  const storeAnswer = async (
    invocationId: string,
    answer: StoredInvocationAnswer,
  ) => {
    await writer.write((document) => {
      const entries = Object.entries(document.invocations).filter(
        ([id]) => id !== invocationId,
      )
      const kept =
        entries.length >= MAX_STORED_INVOCATIONS
          ? entries.slice(entries.length - (MAX_STORED_INVOCATIONS - 1))
          : entries
      return {
        ...document,
        invocations: { ...Object.fromEntries(kept), [invocationId]: answer },
      }
    })
  }

  const runProcedure = async (
    procedure: Procedure,
    input: unknown,
  ): Promise<StoredInvocationAnswer> => {
    try {
      const result = await procedure(input)
      return { outcome: "result", result: result === undefined ? {} : result }
    } catch (error) {
      return { outcome: "error", message: speakable(error) }
    }
  }

  const callProcedure = async (
    name: string,
    body: Record<string, unknown>,
  ): Promise<Response> => {
    const procedure = procedures[name] ?? options.resolveProcedure?.(name)
    if (procedure === undefined) {
      return errorResponse(`The procedure "${name}" does not exist.`)
    }
    const { invocationId, ...input } = body
    if (invocationId === undefined) {
      return answerResponse(await runProcedure(procedure, input))
    }
    if (typeof invocationId !== "string" || invocationId.length === 0) {
      return errorResponse("The invocationId must be a non-empty string.")
    }
    const stored = writer.current().invocations[invocationId]
    if (stored !== undefined) return answerResponse(stored)
    const inFlight = inFlightInvocations.get(invocationId)
    if (inFlight !== undefined) return answerResponse(await inFlight)
    const running = runProcedure(procedure, input)
      .then(async (answer) => {
        await storeAnswer(invocationId, answer)
        return answer
      })
      .finally(() => {
        inFlightInvocations.delete(invocationId)
      })
    inFlightInvocations.set(invocationId, running)
    return answerResponse(await running)
  }

  const server = Bun.serve({
    unix: socketPath,
    development: false,
    async fetch(request, bunServer) {
      const { pathname } = new URL(request.url)
      if (request.method === "GET") {
        if (pathname === "/v1/health") {
          return Response.json({
            protocolVersion: WIRE_PROTOCOL_VERSION,
            daemonInstanceId,
            buildId: TEND_BUILD_ID,
            status: "ready",
          })
        }
        /* GET /v1/views/<contextId>/<fingerprint> — the context's own React,
           browser-built, immutable per fingerprint (§8). */
        const viewMatch = pathname.match(contextViewRoutePattern)
        if (viewMatch !== null) {
          const source = options.views?.get(viewMatch[1]!, viewMatch[2]!)
          if (source === undefined) return new Response(null, { status: 404 })
          return new Response(source, {
            headers: {
              "cache-control": "public, max-age=31536000, immutable",
              "content-type": "text/javascript; charset=utf-8",
            },
          })
        }
        if (pathname === "/v1/canvas/stream") {
          bunServer.timeout(request, 0)
          return new Response(canvasStream(), {
            headers: {
              "cache-control": "no-store",
              "content-type": "application/x-ndjson",
            },
          })
        }
        return new Response(null, { status: 404 })
      }
      if (request.method === "POST" && pathname.startsWith("/v1/rpc/")) {
        const name = pathname.slice("/v1/rpc/".length)
        let body: unknown
        try {
          body = await request.json()
        } catch {
          return errorResponse("The request body is not valid JSON.")
        }
        if (!isRecord(body)) {
          return errorResponse("The request body must be a JSON object.")
        }
        /* Whatever goes wrong past this point — a failed answer store
           included — the caller hears the speakable 400, never a bare 500
           that reads as a dead daemon. */
        return callProcedure(name, body).catch((error) =>
          errorResponse(speakable(error)),
        )
      }
      return new Response(null, { status: 404 })
    },
  })

  return {
    stop: async () => {
      await server.stop(true)
    },
  }
}
