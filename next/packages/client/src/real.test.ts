import { describe, expect, test } from "bun:test"

import { fixture } from "../../view/src/fake"
import { clientContract } from "./contract"
import type { Frame, Scene } from "./fake"
import { WAITS_STATUS } from "./index"
import { realClient } from "./real"

const encoder = new TextEncoder()

const halves = (line: string): readonly Uint8Array[] => {
  const middle = Math.floor(line.length / 2)
  return [encoder.encode(line.slice(0, middle)), encoder.encode(line.slice(middle))]
}

const streamOf = (lines: readonly string[], signal: AbortSignal): Response =>
  new Response(
    new ReadableStream<Uint8Array>({
      start: (controller) => {
        lines.flatMap(halves).forEach((chunk) => controller.enqueue(chunk))
        signal.addEventListener("abort", () => controller.close())
      },
    }),
    { headers: { "content-type": "application/x-ndjson" } },
  )

const reply = (frame: Frame): Response => {
  if (frame.kind === "error") return Response.json({ error: frame.error }, { status: frame.status })
  if (frame.kind === "waits") return Response.json({ waits: { id: frame.id, machine: frame.machine } }, { status: WAITS_STATUS })
  return Response.json(frame.body)
}

type Daemon = { readonly origin: string; readonly stop: () => Promise<void> }

const daemonOf = (scene: Scene, lines: readonly string[]): Daemon => {
  const server = Bun.serve({
    port: 0,
    fetch: async (request) => {
      const path = new URL(request.url).pathname
      if (request.method === "GET" && path === "/v1/data/stream") return streamOf(lines, request.signal)
      const name = path.startsWith("/v1/rpc/") ? path.slice("/v1/rpc/".length) : ""
      const scripted = (scene.script as Record<string, ((input: unknown) => Frame) | undefined>)[name]
      if (request.method !== "POST" || scripted === undefined) return reply({ kind: "error", status: 404, error: { kind: "unknown", why: `no procedure ${name}` } })
      return reply(scripted(await request.json()))
    },
  })
  return { origin: `http://127.0.0.1:${server.port}`, stop: () => server.stop(true) }
}

const lined = (scene: Scene): readonly string[] => scene.stream.map((data, sequence) => `${JSON.stringify({ sequence, data })}\n`)

clientContract("the real client over HTTP", async (scene) => {
  const daemon = daemonOf(scene, lined(scene))
  if (!scene.reachable) await daemon.stop()
  return { client: realClient(daemon.origin), close: daemon.stop }
})

describe("the real client's data stream", () => {
  const scene: Scene = { reachable: true, script: {}, stream: [] }

  test("a line that does not decode ends the stream with why, and nothing of it is handed on", async () => {
    const good = `${JSON.stringify({ sequence: 0, data: fixture() })}\n`
    const daemon = daemonOf(scene, [good, `${JSON.stringify({ sequence: 1, data: { roles: "none" } })}\n`])
    const seen: unknown[] = []
    try {
      await expect(realClient(daemon.origin).data(new AbortController().signal, (data) => seen.push(data))).rejects.toThrow("does not decode")
      expect(seen).toHaveLength(1)
    } finally {
      await daemon.stop()
    }
  })

  test("a stream the daemon ends unasked fails, so the page can say the daemon went away", async () => {
    const daemon = daemonOf(scene, [])
    const client = realClient(daemon.origin)
    const followed = client.data(new AbortController().signal, () => {})
    await daemon.stop()
    await expect(followed).rejects.toBeInstanceOf(Error)
  })
})
