import {
  createZapierSdk,
  disposeSdk,
  isZapierAuthenticationError,
  isZapierTimeoutError,
} from "./vendor-zapier-sdk.js"

import type { StationIo } from "../lib/station-io"

import type { ZapierCalendarClient } from "./zapier-station"

export const DAY_ZAPIER_CLIENT_ID = "DAY_ZAPIER_CLIENT_ID"
export const DAY_ZAPIER_CLIENT_SECRET = "DAY_ZAPIER_CLIENT_SECRET"

/** A bounded fetch that composes SDK cancellation with activation teardown. */
export const createZapierBoundedFetch = (
  signal: AbortSignal,
  io: Pick<StationIo, "fetch" | "clock">,
  timeoutMs = 15_000,
): typeof fetch => Object.assign(async (input: RequestInfo | URL, init?: RequestInit) => {
    const controller = new AbortController()
    const abortManaged = () => controller.abort(signal.reason)
    const abortSdk = () => controller.abort(init?.signal?.reason)
    let abortBody = () => {}
    if (signal.aborted) abortManaged()
    else signal.addEventListener("abort", abortManaged, { once: true })
    if (init?.signal?.aborted) abortSdk()
    else init?.signal?.addEventListener("abort", abortSdk, { once: true })
    const cleanup = () => {
      io.clock.clearTimeout(timer)
      controller.signal.removeEventListener("abort", abortBody)
      signal.removeEventListener("abort", abortManaged)
      init?.signal?.removeEventListener("abort", abortSdk)
    }
    const timer = io.clock.setTimeout(() => controller.abort(new Error("Zapier request deadline exceeded.")), timeoutMs)
    let response: Response
    try { response = await io.fetch(input, { ...init, signal: controller.signal }) }
    catch (error) { cleanup(); throw error }
    if (response.body === null) { cleanup(); return response }
    const reader = response.body.getReader()
    const body = new ReadableStream<Uint8Array>({
      start(target) {
        abortBody = () => {
          const reason = controller.signal.reason ?? new Error("Zapier request was cancelled.")
          void reader.cancel(reason).catch(() => undefined)
          try { target.error(reason) } catch { /* the consumer may already have cancelled */ }
          controller.signal.removeEventListener("abort", abortBody)
          cleanup()
        }
        if (controller.signal.aborted) abortBody()
        else controller.signal.addEventListener("abort", abortBody, { once: true })
      },
      async pull(target) {
        try {
          const chunk = await reader.read()
          if (chunk.done) { target.close(); cleanup() }
          else target.enqueue(chunk.value)
        } catch (error) { target.error(error); cleanup() }
      },
      async cancel(reason) { try { await reader.cancel(reason) } finally { controller.signal.removeEventListener("abort", abortBody); cleanup() } },
    })
    return new Response(body, { status: response.status, statusText: response.statusText, headers: response.headers })
  }, { preconnect: io.fetch.preconnect })

export type ZapierClientCredentials = { clientId: string; clientSecret: string }

/** Create one bounded client-credentials SDK client for a managed Day request. */
export const createZapierCalendarClient = (signal: AbortSignal, credentials: ZapierClientCredentials, io: Pick<StationIo, "fetch" | "clock">): ZapierCalendarClient => {
  const requestFetch = createZapierBoundedFetch(signal, io)
  const sdk = createZapierSdk({
    credentials: { type: "client_credentials", ...credentials },
    fetch: requestFetch,
    maxNetworkRetries: 0,
    approvalMode: "throw",
  })
  const authenticationFailure = (error: unknown): Error => isZapierAuthenticationError(error)
    ? new Error("Day's Zapier credentials were refused. Update them in Day's Credentials settings.")
    : new Error("Could not reach Zapier. Check the connection before reopening consent.")
  return {
    getConnectionStartUrl: async (input) => {
      try { return await sdk.getConnectionStartUrl(input) }
      catch (error) { throw authenticationFailure(error) }
    },
    waitForNewConnection: async (input) => {
      try { return await sdk.waitForNewConnection(input) }
      catch (error) {
        if (isZapierTimeoutError(error)) return { data: null }
        if (isZapierAuthenticationError(error)) throw new Error("Day's Zapier credentials were refused. Update them in Day's Credentials settings.")
        throw new Error("Could not check the Zapier connection. Check the connection before reopening consent.")
      }
    },
    listConnections: async (input) => {
      try { return await sdk.listConnections(input) }
      catch (error) { throw authenticationFailure(error) }
    },
    fetch: async (url, init) => {
      try { return await sdk.fetch(url, init) }
      catch (error) { throw authenticationFailure(error) }
    },
    close: async () => { await disposeSdk(sdk, { exitCode: 0 }) },
  }
}
