/** The explicitly gated Cloudflare Worker, isolated from the default A suite. */
import { runRelaySuite } from "./relay-suite"
import { LocalWorkerRuntime, withLocalWorker } from "./worker-test-runtime"

const WORKER_HOMES = ["abcdefghijklmnopqrstuvwxyz", "zyxwvutsrqponmlkjihgfedcba"] as const
const runtime = new LocalWorkerRuntime({
  port: 18788,
  persistenceLabel: "tend-worker-fenced",
  publicUrl: "https://relay.test",
  homes: WORKER_HOMES,
  variables: { TEND_RELAY_HOME_FENCES: "durable-object-v1" },
  externalUrl: process.env.TEND_RELAY_FENCED_TEST_URL,
})

await withLocalWorker("cloudflare worker, durable fences", runtime, () => {
  runRelaySuite("cloudflare worker, durable fences", runtime.relay, {
    hangUpObservable: false,
    departedHomeFence: true,
  })
})
