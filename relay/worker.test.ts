/**
 * The Cloudflare Worker, under `wrangler dev` (workerd, local, no account),
 * through the shared suite. Set TEND_RELAY_TEST_URL to point at a running
 * worker instead of starting one; the suite skips when wrangler cannot
 * come up within a minute (offline, or the CLI missing).
 */
import { afterAll, beforeAll, describe, test } from "bun:test"

import { runRelaySuite } from "./relay-suite"
import { LocalWorkerRuntime } from "./worker-test-runtime"

const PORT = 18787
const PUBLIC_URL = "https://relay.test"
/* The suite opens homes A then B in that order; a count maps back to them. */
const WORKER_HOMES = ["abcdefghijklmnopqrstuvwxyz", "zyxwvutsrqponmlkjihgfedcba"] as const

const runtime = new LocalWorkerRuntime({
  port: PORT,
  persistenceLabel: "tend-worker-default",
  publicUrl: PUBLIC_URL,
  homes: WORKER_HOMES,
  externalUrl: process.env.TEND_RELAY_TEST_URL,
})

beforeAll(async () => {
  await runtime.start()
}, 120_000)

afterAll(async () => {
  await runtime.stop()
})

describe("worker availability", () => {
  test("wrangler dev answers, or the suite says why it is skipped", () => {
    if (!runtime.isAvailable()) console.warn(`[worker.test] skipped: ${runtime.unavailableReason()}`)
  })
})

/* wrangler dev's local proxy never tells workerd that a phone hung up, so
   that one expectation cannot be observed here; production hears it through
   `enable_request_signal` + `request_signal_passthrough` (wrangler.toml). */
runRelaySuite("cloudflare worker", runtime.relay, {
  hangUpObservable: false,
  departedHomeCanBeReclaimed: true,
})
