/**
 * A home for the shell's interop test: the daemon's real sealed door
 * (tend/src/sealed-door.ts) on a WebSocket at /pipe, answering a few routes
 * the way the arm would. Prints one line — `<port> <fingerprint>` — and
 * stays up until stdin closes.
 */
import { mintSealKey, sealFingerprint } from "../../../src/seal"
import { openSealedDoor } from "../../../src/sealed-door"

const key = await mintSealKey(crypto.subtle)
const fingerprint = await sealFingerprint(crypto.subtle, key.publicJwk)
const encoder = new TextEncoder()
let aborted = 0

const answer = async (request: Request): Promise<Response> => {
  const url = new URL(request.url)
  if (url.pathname === "/v1/health") {
    return Response.json({ ok: true, seen: Object.fromEntries(request.headers) })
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
  if (url.pathname === "/v1/aborted") return Response.json({ aborted })
  if (url.pathname === "/v1/nothing") return new Response(null, { status: 204 })
  if (url.pathname === "/") return new Response("<html><body>Tend on a phone</body></html>", { headers: { "content-type": "text/html" } })
  return new Response("not here", { status: 404 })
}

type Data = { door?: ReturnType<typeof openSealedDoor> }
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
    open(ws) {
      ws.data.door = openSealedDoor({
        key,
        answer,
        send: (bytes) => {
          if (ws.readyState !== 1) return false
          ws.send(bytes)
          return true
        },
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
for await (const _line of console) {
  /* stdin stays open while the test runs */
}
server.stop(true)
