/**
 * A home for the shell's interop test: the daemon's real sealed door
 * (tend/src/sealed-door.ts) on a WebSocket at /pipe, answering a few routes
 * the way the arm would. Prints one line — `<port> <fingerprint>` — and
 * stays up until stdin closes.
 */
import { REQUEST_FRAME_BOUND } from "../../../packages/protocol/src/request-limits"
import { mintSealKey, sealFingerprint } from "../../../apps/daemon/src/phone/seal"
import { openSealedDoor } from "../../../apps/daemon/src/phone/sealed-door"
import { createDaemonRuntime } from "../../../apps/daemon/src/runtime/daemon-runtime"

const key = await mintSealKey(crypto.subtle)
const fingerprint = await sealFingerprint(crypto.subtle, key.publicJwk)
const encoder = new TextEncoder()
let aborted = 0

const answer = async (request: Request): Promise<Response> => {
  const url = new URL(request.url)
  if (url.pathname === "/v1/health") {
    return Response.json({ ok: true, seen: Object.fromEntries(request.headers) })
  }
  if (url.pathname === "/v1/rpc/machines.upload") {
    return Response.json({ bytes: (await request.arrayBuffer()).byteLength })
  }
  if (url.pathname === "/v1/echo") {
    return new Response(await request.text(), { headers: { "content-type": "text/plain" } })
  }
  if (url.pathname === "/v1/stream") {
    let n = 0
    return new Response(
      new ReadableStream<Uint8Array>({
        pull(controller) {
          n += 1
          controller.enqueue(encoder.encode(`{"n":${n}}\n`))
          if (n === 3) controller.close()
        },
      }),
      { headers: { "content-type": "application/x-ndjson" } },
    )
  }
  if (url.pathname === "/v1/forever") {
    return new Response(
      new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(encoder.encode("first\n"))
        },
        cancel() {
          aborted += 1
        },
      }),
      { headers: { "content-type": "application/x-ndjson" } },
    )
  }
  if (url.pathname === "/v1/flood") {
    /* More chunks than the door will hold, then a wait: the buffer overfills
       and the answer stays open, so a cancel still counts. Small chunks and a
       fixed count on purpose — the door's buffer is a chunk count, so a few
       megabytes fill it, and a real flood would only measure the socket. */
    let sent = 0
    return new Response(
      new ReadableStream<Uint8Array>({
        async pull(controller) {
          if (sent >= 1024) return await new Promise<void>(() => {})
          sent += 1
          controller.enqueue(new Uint8Array(4 * 1024))
          if (sent % 32 === 0) await Bun.sleep(0)
        },
        cancel() {
          aborted += 1
        },
      }),
      { headers: { "content-type": "application/octet-stream" } },
    )
  }
  if (url.pathname === "/v1/bulk") {
    /* An exact volume, read in full by the client: what survives the line. */
    const total = Number(url.searchParams.get("mb") ?? 64)
    let sent = 0
    return new Response(
      new ReadableStream<Uint8Array>({
        async pull(controller) {
          if (sent >= total * 16) return controller.close()
          sent += 1
          controller.enqueue(new Uint8Array(64 * 1024).fill(sent % 251))
          if (sent % 16 === 0) await Bun.sleep(0)
        },
      }),
      { headers: { "content-type": "application/octet-stream" } },
    )
  }
  if (url.pathname === "/v1/never") {
    /* A head that never comes: the shell's deadline has to answer for it. */
    request.signal.addEventListener("abort", () => { aborted += 1 })
    return await new Promise<Response>(() => {})
  }
  if (url.pathname === "/v1/aborted") return Response.json({ aborted })
  if (url.pathname === "/v1/nothing") return new Response(null, { status: 204 })
  if (url.pathname === "/") return new Response("<html><body>Tend on a phone</body></html>", { headers: { "content-type": "text/html" } })
  return new Response("not here", { status: 404 })
}

type Data = { door?: ReturnType<typeof openSealedDoor> }
const runtime = createDaemonRuntime()
const scope = runtime.scope("services")
const server = Bun.serve<Data>({
  hostname: "127.0.0.1",
  port: 0,
  idleTimeout: 0,
  fetch: (request, bunServer) => {
    if (new URL(request.url).pathname === "/pipe") {
      return bunServer.upgrade(request, { data: {} }) ? undefined : new Response("upgrade", { status: 426 })
    }
    return new Response("the pipe is at /pipe", { status: 404 })
  },
  websocket: {
    maxPayloadLength: REQUEST_FRAME_BOUND + 16 + 4,
    open(ws) {
      if (!scope.accepting) return ws.close(1001, "the home is stopping")
      ws.data.door = openSealedDoor({
        scope,
        key,
        answer,
        send: (bytes) => {
          if (ws.readyState !== 1) return false
          ws.send(bytes)
          return true
        },
        /* What the socket still holds, so the door paces itself the way the
           arm's does rather than piling an answer into a slow line. */
        buffered: () => ws.getBufferedAmount(),
        close: (code, reason) => ws.close(code, reason),
      })
    },
    message(ws, message) {
      if (typeof message === "string") ws.close(4400, "a pipe carries bytes")
      else ws.data.door?.receive(new Uint8Array(message))
    },
    close(ws) {
      ws.data.door?.close()
    },
  },
})

console.log(`${server.port} ${fingerprint}`)
try {
  for await (const _line of console) {
    /* stdin stays open while the test runs */
  }
} finally {
  try { await runtime.dispose() }
  finally { await server.stop(true) }
}
