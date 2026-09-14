/**
 * The Cloudflare Worker, under `wrangler dev` (workerd, local, no account),
 * through the shared suite. Set TEND_RELAY_TEST_URL to point at a running
 * worker instead of starting one. Missing Wrangler is an explicit skip;
 * an installed runtime that fails startup fails the suite.
 */
import { runRelaySuite } from "./relay-suite"
import { LocalWorkerRuntime, withLocalWorker } from "./worker-test-runtime"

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

await withLocalWorker("cloudflare worker", runtime, () => {
  runRelaySuite("cloudflare worker", runtime.relay, {
    departedHomeCanBeReclaimed: true,
  })
})
