/**
 * // fresh-canvas shim
 *
 * The daemon, reduced to the handshake the shell and the renderer already
 * know how to have. The real one was deleted with the rest of `src/`; this
 * exists so `bun run build` still produces an app that opens, and opens to an
 * empty canvas rather than to a retry loop.
 *
 * It answers exactly two routes, because those are the only two the renderer
 * asks for before anyone touches anything: `/v1/health`, so the shell's probe
 * finds a well-shaped daemon of this build and joins it instead of trying to
 * retire it, and `/v1/canvas/stream`, so the canvas decodes a valid snapshot
 * with no contexts in it. Every other route 404s, and every gesture that would
 * reach one fails in the renderer's ordinary RPC-error path. That is the whole
 * bar: the app opens to an empty canvas.
 *
 * The five-verb rebuild replaces this file wholesale. Nothing here is a
 * decision it inherits — the shapes below are the wire as
 * `ui/src/canvas-stream.ts` decodes it today, copied to stay honest, not to be
 * built on.
 */

import { unlink, writeFile } from "node:fs/promises"

import { TEND_BUILD_ID } from "./wire-vocabulary"

const PROTOCOL_VERSION = 1

const socketPath = (() => {
  const flag = Bun.argv.indexOf("--socket-path")
  const value = flag === -1 ? undefined : Bun.argv[flag + 1]
  if (value === undefined || !value.startsWith("/")) {
    throw new Error("The Tend daemon needs an absolute --socket-path.")
  }
  return value
})()

const lockPath = `${socketPath}.lock`

const remove = async (path: string) => {
  try {
    await unlink(path)
  } catch {
    /* Already gone is the outcome asked for. */
  }
}

const daemonInstanceId = crypto.randomUUID()

/* An empty canvas, in the three events the consumer walks through to reach
   one: identify the daemon, say the canvas is ready, then push a snapshot of
   no contexts. The stream stays open afterwards because closing it is how the
   renderer learns a daemon went away. */
const emptyCanvasStream = () => {
  const streamId = crypto.randomUUID()
  const line = (event: Record<string, unknown>) =>
    `${JSON.stringify({
      protocolVersion: PROTOCOL_VERSION,
      daemonInstanceId,
      streamId,
      ...event,
    })}\n`
  return new ReadableStream<Uint8Array>({
    start(controller) {
      const encoder = new TextEncoder()
      controller.enqueue(
        encoder.encode(
          line({ type: "hello", buildId: TEND_BUILD_ID, sequence: 0 }),
        ),
      )
      controller.enqueue(
        encoder.encode(line({ type: "status", sequence: 1, status: "ready" })),
      )
      controller.enqueue(
        encoder.encode(
          line({
            type: "snapshot",
            sequence: 2,
            snapshot: { revision: 0, contexts: [] },
          }),
        ),
      )
    },
  })
}

await remove(socketPath)

const server = Bun.serve({
  unix: socketPath,
  development: false,
  fetch(request, bunServer) {
    const { pathname } = new URL(request.url)
    if (request.method !== "GET") return new Response(null, { status: 404 })
    if (pathname === "/v1/health") {
      return Response.json({
        protocolVersion: PROTOCOL_VERSION,
        daemonInstanceId,
        buildId: TEND_BUILD_ID,
        status: "ready",
      })
    }
    if (pathname === "/v1/canvas/stream") {
      bunServer.timeout(request, 0)
      return new Response(emptyCanvasStream(), {
        headers: {
          "cache-control": "no-store",
          "content-type": "application/x-ndjson",
        },
      })
    }
    return new Response(null, { status: 404 })
  },
})

/* The pid the shell signals when it finds a daemon of another build holding
   this socket. Written even though this daemon is never the one being
   replaced, because the next one along will be replacing *it*. */
await writeFile(
  lockPath,
  JSON.stringify({ version: 1, pid: process.pid, uid: process.getuid?.() ?? 0 }),
)

const leave = () => {
  void server.stop(true)
  void Promise.all([remove(lockPath), remove(socketPath)]).then(() => {
    process.exit(0)
  })
}
process.once("SIGTERM", leave)
process.once("SIGINT", leave)
