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

/** Invocation metadata validated and removed from procedure input by the
 * generic RPC envelope. It is daemon-internal, never SDK input. */
export type ProcedureExecutionContext = {
  readonly retainedInvocationId?: string
}

export type Procedure = (
  input: unknown,
  execution?: ProcedureExecutionContext,
) => Promise<unknown>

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

const infrastructureResponse = (): Response => new Response(null, { status: 500 })

const answerResponse = (answer: StoredInvocationAnswer): Response =>
  answer.outcome === "result"
    ? Response.json(answer.result)
    : errorResponse(answer.message)

const invocationRecord = (
  entries: ReadonlyArray<readonly [string, StoredInvocationAnswer]>,
): Record<string, StoredInvocationAnswer> => {
  const record = Object.create(null) as Record<string, StoredInvocationAnswer>
  for (const [id, answer] of entries) record[id] = answer
  return record
}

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
  /* A completed procedure owns its answer even when persistence fails. */
  const completedInvocations = new Map<string, StoredInvocationAnswer>()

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
    retainAnswer: boolean,
  ) => {
    const current = writer.current()
    if (
      Object.hasOwn(current.invocations, invocationId) &&
      current.invocations[invocationId] === answer &&
      (!retainAnswer || current.retainedInvocations.includes(invocationId))
    ) {
      return
    }
    await writer.writeIfChanged((document) => {
      const retained = new Set(document.retainedInvocations)
      if (
        Object.hasOwn(document.invocations, invocationId) &&
        document.invocations[invocationId] === answer &&
        (!retainAnswer || retained.has(invocationId))
      ) {
        return undefined
      }
      if (retainAnswer) retained.add(invocationId)
      const entries = Object.entries(document.invocations).filter(
        ([id]) => id !== invocationId,
      )
      const retainedEntries = entries.filter(([id]) => retained.has(id))
      const ordinaryEntries = entries.filter(([id]) => !retained.has(id))
      const ordinaryLimit = retained.has(invocationId)
        ? MAX_STORED_INVOCATIONS
        : MAX_STORED_INVOCATIONS - 1
      return {
        ...document,
        invocations: invocationRecord([
          ...retainedEntries,
          ...ordinaryEntries.slice(-ordinaryLimit),
          [invocationId, answer],
        ]),
        retainedInvocations: [...retained],
      }
    })
  }

  const acknowledgeStoredAnswer = async (
    invocationId: string,
  ): Promise<StoredInvocationAnswer | undefined> => {
    let answer: StoredInvocationAnswer | undefined
    await writer.writeIfChanged((document) => {
      answer = Object.hasOwn(document.invocations, invocationId)
        ? document.invocations[invocationId]
        : undefined
      if (answer === undefined) return undefined
      if (!document.retainedInvocations.includes(invocationId)) return undefined
      const retainedInvocations = document.retainedInvocations.filter(
        (id) => id !== invocationId,
      )
      const retained = new Set(retainedInvocations)
      const entries = Object.entries(document.invocations)
      const retainedEntries = entries.filter(([id]) => retained.has(id))
      const ordinaryEntries = entries.filter(
        ([id]) => !retained.has(id),
      )
      return {
        ...document,
        invocations: invocationRecord([
          ...retainedEntries,
          ...ordinaryEntries.slice(-MAX_STORED_INVOCATIONS),
        ]),
        retainedInvocations,
      }
    })
    return answer
  }

  const runProcedure = async (
    procedure: Procedure,
    input: unknown,
    execution?: ProcedureExecutionContext,
  ): Promise<StoredInvocationAnswer> => {
    try {
      const result = await procedure(input, execution)
      return { outcome: "result", result: result === undefined ? {} : result }
    } catch (error) {
      return { outcome: "error", message: speakable(error) }
    }
  }

  const callProcedure = async (
    name: string,
    body: Record<string, unknown>,
  ): Promise<Response> => {
    const { invocationId, retainAnswer, acknowledgeAnswer, ...input } = body
    const hasRetainAnswer = Object.hasOwn(body, "retainAnswer")
    const hasAcknowledgeAnswer = Object.hasOwn(body, "acknowledgeAnswer")
    if (
      (hasRetainAnswer && retainAnswer !== true) ||
      (hasAcknowledgeAnswer && acknowledgeAnswer !== true) ||
      (hasRetainAnswer && hasAcknowledgeAnswer)
    ) {
      return errorResponse("The invocationId must be a non-empty string.")
    }
    if (invocationId === undefined) {
      if (hasRetainAnswer || hasAcknowledgeAnswer) {
        return errorResponse("The invocationId must be a non-empty string.")
      }
      const procedure = Object.hasOwn(procedures, name)
        ? procedures[name]
        : options.resolveProcedure?.(name)
      if (procedure === undefined) {
        return errorResponse(`The procedure "${name}" does not exist.`)
      }
      return answerResponse(await runProcedure(procedure, input))
    }
    if (typeof invocationId !== "string" || invocationId.length === 0) {
      return errorResponse("The invocationId must be a non-empty string.")
    }
    if (hasAcknowledgeAnswer) {
      const acknowledged = await acknowledgeStoredAnswer(invocationId)
      return acknowledged === undefined
        ? Response.json({})
        : answerResponse(acknowledged)
    }
    const document = writer.current()
    const stored = Object.hasOwn(document.invocations, invocationId)
      ? document.invocations[invocationId]
      : undefined
    if (stored !== undefined) {
      if (hasRetainAnswer) await storeAnswer(invocationId, stored, true)
      return answerResponse(stored)
    }
    const inFlight = inFlightInvocations.get(invocationId)
    if (inFlight !== undefined) {
      const answer = await inFlight
      if (hasRetainAnswer) await storeAnswer(invocationId, answer, true)
      return answerResponse(answer)
    }
    const procedure = Object.hasOwn(procedures, name)
      ? procedures[name]
      : options.resolveProcedure?.(name)
    if (procedure === undefined) {
      return errorResponse(`The procedure "${name}" does not exist.`)
    }
    const running = (async () => {
      let answer = completedInvocations.get(invocationId)
      if (answer === undefined) {
        answer = await runProcedure(
          procedure,
          input,
          hasRetainAnswer ? { retainedInvocationId: invocationId } : undefined,
        )
        if (hasRetainAnswer) {
          const current = writer.current()
          if (
            current.retainedInvocations.includes(invocationId) &&
            Object.hasOwn(current.invocations, invocationId)
          ) {
            /* A retained answer that appeared while this invocation was the
               sole in-flight owner is the procedure's atomic commit. Make
               that persisted answer authoritative; no second writer call or
               payload-identity convention is needed. */
            answer = current.invocations[invocationId]!
          }
        }
        completedInvocations.set(invocationId, answer)
      }
      await storeAnswer(invocationId, answer, hasRetainAnswer)
      completedInvocations.delete(invocationId)
      return answer
    })()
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
        /* Procedure refusals are exact stored answers. Infrastructure that
           prevents storing one stays transport-ambiguous. */
        return callProcedure(name, body).catch(infrastructureResponse)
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
