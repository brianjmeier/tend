import { sha256Hex } from "../../packages/protocol/src/frames"
import { TEND_BUILD_ID } from "../../packages/protocol/src/wire-vocabulary"
import { runRelaySuite, WALL_CLOCK_SUITE_AUTH_GRACE_MS } from "./relay-suite"
import { LocalWorkerRuntime, withLocalWorker } from "./worker-test-runtime"

const WORKER_HOMES = ["abcdefghijklmnopqrstuvwxyz", "zyxwvutsrqponmlkjihgfedcba"] as const
const BUILD_STAMP = "worker-fenced-suite"
const AUTH_GRACE_MS = WALL_CLOCK_SUITE_AUTH_GRACE_MS
const runtime = new LocalWorkerRuntime({
  port: 18788,
  persistenceLabel: "tend-worker-fenced",
  publicUrl: "https://relay.test",
  homes: WORKER_HOMES,
  variables: {
    TEND_RELAY_HOME_FENCES: "durable-object-v1",
    TEND_RELAY_HOME_FENCE_MIGRATION: JSON.stringify({ version: 2, batchId: "known-legacy-suite", owners: [{ homeId: WORKER_HOMES[0], generation: 0, secretDigest: await sha256Hex("a-secret-long-enough") }] }),
    TEND_RELAY_BUILD: BUILD_STAMP,
    TEND_RELAY_AUTH_GRACE_MS: String(AUTH_GRACE_MS),
  },
  externalUrl: process.env.TEND_RELAY_FENCED_TEST_URL,
})

await withLocalWorker("cloudflare worker, durable fences", runtime, () => {
  runRelaySuite("cloudflare worker, durable fences", runtime.relay, {
    departedHomeFence: true,
    build: `${TEND_BUILD_ID}+${BUILD_STAMP}`,
    doors: ["hosts", "pipe", "machine"],
    authGraceMs: AUTH_GRACE_MS,
  })
})
