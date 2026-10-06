import { describe, expect, test } from "bun:test"

import { stationIoFixture } from "../../../testing/station-io"

import { createZapierBoundedFetch } from "./zapier-sdk"

const hangingResponse = (): Response => new Response(new ReadableStream<Uint8Array>({ pull() {} }), { status: 200 })
type TestFetch = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>
const fetchOf = (run: TestFetch): typeof fetch => Object.assign(run, { preconnect: globalThis.fetch.preconnect })

describe("Zapier SDK request lifetime", () => {
  test("keeps its deadline through body consumption and observes the SDK's abort signal", async () => {
    const { io, clock } = stationIoFixture()
    const activation = new AbortController()
    const sdk = new AbortController()
    const bounded = createZapierBoundedFetch(activation.signal, { ...io, fetch: fetchOf(async () => hangingResponse()) }, 10)
    const response = await bounded("https://zapier.com/api", { signal: sdk.signal })
    const reading = response.text()
    void reading.catch(() => undefined)
    await clock.advance(10)
    await expect(reading).rejects.toThrow("deadline exceeded")

    const second = new AbortController()
    const next = createZapierBoundedFetch(activation.signal, { ...io, fetch: fetchOf(async () => hangingResponse()) }, 10_000)
    const pendingResponse = await next("https://zapier.com/api", { signal: second.signal })
    const body = pendingResponse.text()
    second.abort(new Error("SDK cancelled the request"))
    await expect(body).rejects.toThrow("SDK cancelled the request")
  })

  test("activation teardown aborts a hanging response body", async () => {
    const { io, clock } = stationIoFixture()
    const activation = new AbortController()
    const bounded = createZapierBoundedFetch(activation.signal, { ...io, fetch: fetchOf(async () => hangingResponse()) }, 10_000)
    const response = await bounded("https://zapier.com/api")
    const body = response.text()
    activation.abort(new Error("activation retired"))
    await expect(body).rejects.toThrow("activation retired")
  })

  test("an already-aborted activation cannot leave a returned body unread", async () => {
    const { io, clock } = stationIoFixture()
    const activation = new AbortController()
    activation.abort(new Error("activation already retired"))
    const bounded = createZapierBoundedFetch(activation.signal, { ...io, fetch: fetchOf(async () => hangingResponse()) }, 10_000)
    const response = await bounded("https://zapier.com/api")
    await expect(response.text()).rejects.toThrow("activation already retired")
  })
})
