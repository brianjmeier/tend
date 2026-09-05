import { expect, test } from "bun:test"

import { probePhoneEndpoint } from "./remote-maintenance-bootstrap-ssh"
import { TEND_BUILD_ID } from "../../../../packages/protocol/src/wire-vocabulary"

test("a context-heavy restart can keep the relay route offline for fifteen seconds", async () => {
  const baseUrl = "https://relay.test/i/installation/m/machine/"
  const generation = "a".repeat(64)
  let elapsedMilliseconds = 0
  const requests: string[] = []
  const fetch = (async (input: string | URL | Request) => {
    const url = String(input)
    requests.push(url)
    if (elapsedMilliseconds < 15_000) {
      return Response.json({ error: { code: "machine-offline" } }, { status: 503 })
    }
    if (url.endsWith("v1/health")) {
      return Response.json({
        status: "ready",
        gateway: true,
        buildId: TEND_BUILD_ID,
        artifactGeneration: generation,
      })
    }
    if (url.endsWith("v1/session/nonce")) return new Response(null, { status: 200 })
    if (url.endsWith("v1/board/stream")) {
      return Response.json(
        { error: { code: "device-unpaired" } },
        { status: 401 },
      )
    }
    if (url.endsWith("v1/pair")) return new Response(null, { status: 404 })
    if (url === baseUrl) {
      return new Response("<!doctype html><title>Tend</title>", {
        headers: { "content-type": "text/html; charset=utf-8" },
      })
    }
    return new Response(null, { status: 404 })
  }) as typeof globalThis.fetch

  await probePhoneEndpoint({
    baseUrl,
    expectedGeneration: generation,
    fetch,
    sleep: async (milliseconds) => {
      expect(milliseconds).toBe(250)
      elapsedMilliseconds += milliseconds
    },
  })

  expect(elapsedMilliseconds).toBe(15_000)
  expect(requests.slice(-5)).toEqual([
    `${baseUrl}v1/health`,
    `${baseUrl}v1/session/nonce`,
    `${baseUrl}v1/board/stream`,
    `${baseUrl}v1/pair`,
    baseUrl,
  ])
})
