/** The explicitly gated Cloudflare Worker, isolated from the default A suite. */
import { afterAll, beforeAll, describe, test } from "bun:test"

import { runRelaySuite } from "./relay-suite"
import { LocalWorkerRuntime } from "./worker-test-runtime"

const WORKER_HOMES = ["abcdefghijklmnopqrstuvwxyz", "zyxwvutsrqponmlkjihgfedcba"] as const
const runtime = new LocalWorkerRuntime({
  port: 18788,
  persistenceLabel: "tend-worker-fenced",
  publicUrl: "https://relay.test",
  homes: WORKER_HOMES,
  variables: { TEND_RELAY_HOME_FENCES: "durable-object-v1" },
  externalUrl: process.env.TEND_RELAY_FENCED_TEST_URL,
})

beforeAll(async () => {
  await runtime.start()
}, 120_000)

afterAll(async () => {
  await runtime.stop()
})

describe("fenced worker availability", () => {
  test("the isolated gated worker answers, or the suite says why it is skipped", () => {
    if (!runtime.isAvailable()) {
      console.warn(`[worker-fenced.test] skipped: ${runtime.unavailableReason()}`)
    }
  })
})

runRelaySuite("cloudflare worker, durable fences", runtime.relay, {
  hangUpObservable: false,
  departedHomeFence: true,
})
