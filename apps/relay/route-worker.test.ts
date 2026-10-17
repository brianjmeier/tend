import { expect, test } from "bun:test"

import { decodeChunk, encodeChunk } from "../../packages/protocol/src/frames"
import {
  encodeRouteControl,
  mintRelayKey,
  routeIdOf,
  signClaim,
} from "../../packages/protocol/src/route-relay-wire"
import { LocalWorkerRuntime, withLocalWorker } from "./worker-test-runtime"

const subtle = crypto.subtle
const PORT = 18790
const PUBLIC_URL = "https://relay.test"

const runtime = new LocalWorkerRuntime({
  port: PORT,
  persistenceLabel: "tend-route-worker",
  publicUrl: PUBLIC_URL,
  config: "wrangler.toml",
  externalUrl: process.env.TEND_ROUTE_WORKER_TEST_URL,
})

const opened = (socket: WebSocket): Promise<void> =>
  new Promise((resolve, reject) => {
    socket.addEventListener("open", () => resolve())
    socket.addEventListener("error", () => reject(new Error("the socket failed to open")))
  })

const nextControl = (socket: WebSocket, types: readonly string[], timeoutMs = 3_000): Promise<Record<string, unknown>> =>
  new Promise((resolve, reject) => {
    const onMessage = (event: MessageEvent) => {
      if (typeof event.data !== "string") return
      const control = JSON.parse(event.data) as Record<string, unknown>
      if (typeof control.t !== "string" || !types.includes(control.t)) return
      cleanup()
      resolve(control)
    }
    const onClose = (event: CloseEvent) => {
      cleanup()
      reject(new Error(`closed ${event.code}`))
    }
    const cleanup = () => {
      clearTimeout(timer)
      socket.removeEventListener("message", onMessage)
      socket.removeEventListener("close", onClose)
    }
    const timer = setTimeout(() => {
      cleanup()
      reject(new Error(`no ${types.join("/")} frame arrived`))
    }, timeoutMs)
    socket.addEventListener("message", onMessage)
    socket.addEventListener("close", onClose)
  })

const bytesOf = (data: unknown): Uint8Array => {
  if (data instanceof Uint8Array) return new Uint8Array(data)
  if (data instanceof ArrayBuffer) return new Uint8Array(data)
  if (ArrayBuffer.isView(data)) return new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
  throw new Error("the frame was not binary")
}

const nextBinary = (socket: WebSocket, timeoutMs = 3_000): Promise<Uint8Array> =>
  new Promise((resolve, reject) => {
    const onMessage = (event: MessageEvent) => {
      if (typeof event.data === "string") return
      cleanup()
      resolve(bytesOf(event.data))
    }
    const onClose = (event: CloseEvent) => {
      cleanup()
      reject(new Error(`closed ${event.code}`))
    }
    const cleanup = () => {
      clearTimeout(timer)
      socket.removeEventListener("message", onMessage)
      socket.removeEventListener("close", onClose)
    }
    const timer = setTimeout(() => {
      cleanup()
      reject(new Error("no binary frame arrived"))
    }, timeoutMs)
    socket.addEventListener("message", onMessage)
    socket.addEventListener("close", onClose)
  })

const closedWith = (socket: WebSocket, timeoutMs = 3_000): Promise<{ code: number; reason: string }> =>
  new Promise((resolve, reject) => {
    const onClose = (event: CloseEvent) => {
      cleanup()
      resolve({ code: event.code, reason: event.reason })
    }
    const cleanup = () => {
      clearTimeout(timer)
      socket.removeEventListener("close", onClose)
    }
    const timer = setTimeout(() => {
      cleanup()
      reject(new Error("the socket did not close"))
    }, timeoutMs)
    socket.addEventListener("close", onClose)
  })

test("the deployed Worker names the public origin Tend and the phone dial, so its routes answer without a dashboard variable", async () => {
  const deployed = Bun.TOML.parse(await Bun.file(new URL("./wrangler.toml", import.meta.url)).text()) as { vars?: Record<string, unknown> }
  expect(deployed.vars?.TEND_RELAY_PUBLIC_URL).toBe("https://tend-door.tend-relay.workers.dev")
})

await withLocalWorker("route worker", runtime, () => {
  test("a minted route's endpoint claims and a phone exchanges a byte frame", async () => {
    const relay = runtime.relay()
    const key = await mintRelayKey(subtle)
    const route = await routeIdOf(subtle, key.publicJwk)

    const endpoint = new WebSocket(`${relay.wsUrl}/r/${route}/endpoint`)
    const challenge = await nextControl(endpoint, ["challenge"])
    endpoint.send(encodeRouteControl(await signClaim(subtle, key, new URL(relay.wsUrl).host, challenge.nonce as string, route)))
    await nextControl(endpoint, ["hello"])

    const pendingPipeOpen = nextControl(endpoint, ["pipe-open"])
    const phone = new WebSocket(`${relay.wsUrl}/r/${route}/pipe`)
    await opened(phone)
    const pipeOpen = await pendingPipeOpen
    const id = pipeOpen.id as number

    const fromPhone = new Uint8Array([11, 22, 33])
    phone.send(fromPhone)
    expect(decodeChunk(await nextBinary(endpoint))).toEqual({ id, data: fromPhone })

    const fromEndpoint = new Uint8Array([44, 55])
    endpoint.send(encodeChunk(id, fromEndpoint))
    expect(await nextBinary(phone)).toEqual(fromEndpoint)

    phone.close()
    endpoint.close()
  })

  test("a pipe on an unclaimed route closes 4502", async () => {
    const relay = runtime.relay()
    const route = await routeIdOf(subtle, (await mintRelayKey(subtle)).publicJwk)
    const phone = new WebSocket(`${relay.wsUrl}/r/${route}/pipe`)
    expect((await closedWith(phone)).code).toBe(4502)
  })

  test("a WebSocket dialled at a route's page gets the page, never a pipe", async () => {
    const relay = runtime.relay()
    const key = await mintRelayKey(subtle)
    const route = await routeIdOf(subtle, key.publicJwk)
    const endpoint = new WebSocket(`${relay.wsUrl}/r/${route}/endpoint`)
    const challenge = await nextControl(endpoint, ["challenge"])
    endpoint.send(encodeRouteControl(await signClaim(subtle, key, new URL(relay.wsUrl).host, challenge.nonce as string, route)))
    await nextControl(endpoint, ["hello"])

    const pipeOpened = nextControl(endpoint, ["pipe-open"], 1_000).then(() => true, () => false)
    const page = new WebSocket(`${relay.wsUrl}/r/${route}`)
    let isOpen = false
    page.addEventListener("open", () => { isOpen = true })
    await closedWith(page)

    expect(isOpen).toBe(false)
    expect(await pipeOpened).toBe(false)
    expect((await fetch(`${relay.url}/r/${route}`)).headers.get("content-type")).toBe("text/html; charset=utf-8")
    endpoint.close()
  })

  test("a claim by a foreign key closes 4403", async () => {
    const relay = runtime.relay()
    const owner = await mintRelayKey(subtle)
    const foreign = await mintRelayKey(subtle)
    const route = await routeIdOf(subtle, owner.publicJwk)
    const endpoint = new WebSocket(`${relay.wsUrl}/r/${route}/endpoint`)
    const challenge = await nextControl(endpoint, ["challenge"])
    endpoint.send(encodeRouteControl(await signClaim(subtle, foreign, new URL(relay.wsUrl).host, challenge.nonce as string, route)))
    expect((await closedWith(endpoint)).code).toBe(4403)
  })
})
