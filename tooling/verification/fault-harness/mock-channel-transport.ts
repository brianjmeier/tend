/**
 * An in-process daemon behind the channel client's one seam — the `fetch`
 * it speaks to a Unix socket with — that can be told to fail the way a
 * forwarded socket fails in the field (Zed's `transport/mock.rs` pattern):
 *
 * - `simulateDisconnect()`: every open stream errors as a reset socket and
 *   every later connect is refused until `restore()`.
 * - `stallHeaders()`: a connect is accepted and its response head never
 *   comes — the tunnel that took the connect and wedged.
 * - `stallBody()`: the head comes, the body says hello, then nothing —
 *   the half-dead tunnel that is silent forever.
 * - `dropHello()`: the body opens with the status line and no hello — a
 *   peer speaking, and speaking wrong.
 * - `changeAddress(next)`: the daemon now listens elsewhere; a client that
 *   still holds the old path finds nothing there (the forward that moved).
 *
 * Nothing here re-implements the client: the real `createDaemonChannelClient`
 * reads these bytes through its real decoder and deadlines, the real
 * supervisor drives the redial, and the real merger narrates the frame.
 * The snapshots, RPC answers and build id are the test's to set.
 */

import { createStreamEnvelopeWriter } from "../../../packages/protocol/src/stream-envelope"
import { TEND_BUILD_ID, WIRE_PROTOCOL_VERSION } from "../../../packages/protocol/src/wire-vocabulary"
import type { WireSnapshot } from "../../../apps/daemon/src/state/state-document"

export type MockUnixFetch = (
  input: string | URL | Request,
  init: RequestInit & { readonly unix: string },
) => Promise<Response>

type OpenStream = {
  readonly controller: ReadableStreamDefaultController<Uint8Array>
  readonly writer: ReturnType<typeof createStreamEnvelopeWriter>
  ready: boolean
  ended: boolean
}

export type MockChannelTransport = {
  /** The seam: hand this to `createDaemonChannelClient({ fetch })`. */
  readonly fetch: MockUnixFetch
  /** Where the daemon listens right now. */
  readonly address: string
  readonly daemonInstanceId: string
  /** Streams accepted so far, and how many are open. */
  readonly opens: number
  readonly openStreams: number
  /** Connects refused since the last restore (a down daemon). */
  readonly refusedConnects: number
  /** RPCs the daemon answered, by name. */
  readonly answered: readonly string[]
  simulateDisconnect(): void
  restore(): void
  stallHeaders(on?: boolean): void
  stallBody(on?: boolean): void
  dropHello(on?: boolean): void
  changeAddress(next: string): void
  /** What the next hello names; another build is skew. */
  setBuildId(buildId: string): void
  /** Push a snapshot to every open, ready stream, and remember it for the next one. */
  publish(snapshot: WireSnapshot): void
}

const encoder = new TextEncoder()
const line = (record: Record<string, unknown>): Uint8Array => encoder.encode(`${JSON.stringify(record)}\n`)

const pathOf = (input: string | URL | Request): string =>
  new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url).pathname

/** Rejects the way Bun's fetch does when a socket path answers nobody. */
const connectionRefused = (path: string): Error =>
  Object.assign(new Error(`connect ECONNREFUSED ${path}`), { code: "ECONNREFUSED" })
const noSuchSocket = (path: string): Error =>
  Object.assign(new Error(`connect ENOENT ${path}`), { code: "ENOENT" })
const reset = (): Error => Object.assign(new Error("read ECONNRESET"), { code: "ECONNRESET" })

/** Park until the caller's signal aborts, then reject as fetch would. */
const parkUntilAborted = (signal: AbortSignal | null | undefined): Promise<never> =>
  new Promise<never>((_, reject) => {
    const abort = () => reject(signal?.reason instanceof Error ? signal.reason : new DOMException("The operation was aborted.", "AbortError"))
    if (signal?.aborted) { abort(); return }
    signal?.addEventListener("abort", abort, { once: true })
  })

export const createMockChannelTransport = (options: {
  readonly address?: string
  readonly daemonInstanceId?: string
  readonly buildId?: string
  /** Answers `/v1/rpc/<name>`; absent, every RPC answers `{}`. */
  readonly rpc?: (name: string, input: unknown) => unknown | Promise<unknown>
} = {}): MockChannelTransport => {
  let address = options.address ?? "/tmp/tend-fault-harness/daemon.sock"
  const daemonInstanceId = options.daemonInstanceId ?? "daemon-mock"
  let buildId = options.buildId ?? TEND_BUILD_ID
  let down = false
  let stalledHeaders = false
  let stalledBody = false
  let droppedHello = false
  let opens = 0
  let refusedConnects = 0
  let latest: WireSnapshot | undefined
  const open = new Set<OpenStream>()
  const answered: string[] = []

  const end = (stream: OpenStream, error?: Error): void => {
    if (stream.ended) return
    stream.ended = true
    open.delete(stream)
    try {
      if (error === undefined) stream.controller.close()
      else stream.controller.error(error)
    } catch {
      /* already closed by the reader */
    }
  }

  const boardStream = (init: RequestInit & { readonly unix: string }): Promise<Response> => {
    if (stalledHeaders) return parkUntilAborted(init.signal)
    opens += 1
    const writer = createStreamEnvelopeWriter({ daemonInstanceId, streamId: `stream-${opens}`, buildId })
    let stream: OpenStream | undefined
    const body = new ReadableStream<Uint8Array>({
      start: (controller) => {
        stream = { controller, writer, ready: false, ended: false }
        open.add(stream)
        if (!droppedHello) controller.enqueue(line(writer.hello()))
        if (stalledBody) return
        if (droppedHello) {
          /* The status line where the hello was due: sequence 0, no identity. */
          controller.enqueue(line({ protocolVersion: WIRE_PROTOCOL_VERSION, daemonInstanceId, streamId: `stream-${opens}`, sequence: 0, type: "status", status: "ready" }))
          return
        }
        controller.enqueue(line(writer.status("ready")))
        stream.ready = true
        if (latest !== undefined) controller.enqueue(line(writer.wrap({ type: "snapshot", snapshot: latest })))
      },
      cancel: () => { if (stream !== undefined) { stream.ended = true; open.delete(stream) } },
    })
    return Promise.resolve(new Response(body, { status: 200, headers: { "content-type": "application/x-ndjson" } }))
  }

  const fetch: MockUnixFetch = async (input, init) => {
    const path = pathOf(input)
    if (init.unix !== address) { refusedConnects += 1; throw noSuchSocket(init.unix) }
    if (down) { refusedConnects += 1; throw connectionRefused(init.unix) }
    if (path === "/v1/health") {
      return Response.json({ protocolVersion: WIRE_PROTOCOL_VERSION, daemonInstanceId, buildId, status: "ready" })
    }
    if (path === "/v1/board/stream") return boardStream(init)
    if (path.startsWith("/v1/rpc/")) {
      const name = path.slice("/v1/rpc/".length)
      const body = typeof init.body === "string" ? JSON.parse(init.body) as unknown : undefined
      if (stalledHeaders) return parkUntilAborted(init.signal)
      const result = options.rpc === undefined ? {} : await options.rpc(name, body)
      answered.push(name)
      return Response.json(result ?? {})
    }
    return new Response("not here", { status: 404 })
  }

  return {
    fetch,
    get address() { return address },
    daemonInstanceId,
    get opens() { return opens },
    get openStreams() { return open.size },
    get refusedConnects() { return refusedConnects },
    get answered() { return answered },
    simulateDisconnect: () => {
      down = true
      for (const stream of [...open]) end(stream, reset())
    },
    restore: () => { down = false; refusedConnects = 0 },
    stallHeaders: (on = true) => { stalledHeaders = on },
    stallBody: (on = true) => { stalledBody = on },
    dropHello: (on = true) => { droppedHello = on },
    changeAddress: (next) => {
      address = next
      for (const stream of [...open]) end(stream, reset())
    },
    setBuildId: (next) => { buildId = next },
    publish: (snapshot) => {
      latest = snapshot
      for (const stream of open) {
        if (stream.ready) stream.controller.enqueue(line(stream.writer.wrap({ type: "snapshot", snapshot })))
      }
    },
  }
}
