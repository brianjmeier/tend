import { TEND_BUILD_ID } from "../../packages/protocol/src/wire-vocabulary"
import { runRelaySuite, WALL_CLOCK_SUITE_AUTH_GRACE_MS } from "./relay-suite"
import { LocalWorkerRuntime, withLocalWorker } from "./worker-test-runtime"

const PORT = 18787
const PUBLIC_URL = "https://relay.test"
const BUILD_STAMP = "worker-suite"
const AUTH_GRACE_MS = WALL_CLOCK_SUITE_AUTH_GRACE_MS
const WORKER_HOMES = ["abcdefghijklmnopqrstuvwxyz", "zyxwvutsrqponmlkjihgfedcba"] as const

const runtime = new LocalWorkerRuntime({
  port: PORT,
  persistenceLabel: "tend-worker-default",
  publicUrl: PUBLIC_URL,
  homes: WORKER_HOMES,
  variables: { TEND_RELAY_BUILD: BUILD_STAMP, TEND_RELAY_AUTH_GRACE_MS: String(AUTH_GRACE_MS) },
  externalUrl: process.env.TEND_RELAY_TEST_URL,
})

await withLocalWorker("cloudflare worker", runtime, () => {
  runRelaySuite("cloudflare worker", runtime.relay, {
    departedHomeCanBeReclaimed: true,
    build: `${TEND_BUILD_ID}+${BUILD_STAMP}`,
    /* The Worker carries a machine registry, but the default unfenced home
       mode cannot authorize machine enrollment or serve its door. */
    doors: ["hosts", "pipe"],
    authGraceMs: AUTH_GRACE_MS,
  })
})
