/**
 * The Cloudflare Worker, under `wrangler dev` (workerd, local, no account),
 * through the shared suite. Set TEND_RELAY_TEST_URL to point at a running
 * worker instead of starting one. Missing Wrangler is an explicit skip;
 * an installed runtime that fails startup fails the suite.
 */
import { TEND_BUILD_ID } from "../../packages/protocol/src/wire-vocabulary"
import { runRelaySuite, WALL_CLOCK_SUITE_AUTH_GRACE_MS } from "./relay-suite"
import { LocalWorkerRuntime, withLocalWorker } from "./worker-test-runtime"

const PORT = 18787
const PUBLIC_URL = "https://relay.test"
/* The deploy's stamp and a short grace, handed to workerd the way a deploy
   hands them (`--var`): the suite checks the hello against these literals. */
const BUILD_STAMP = "worker-suite"
const AUTH_GRACE_MS = WALL_CLOCK_SUITE_AUTH_GRACE_MS
/* The suite opens homes A then B in that order; a count maps back to them. */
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
    /* The Worker always carries a machine-fence registry that enrolls and
       authenticates, so it serves the machine door though this run
       pre-enrolls no machine. */
    doors: ["hosts", "pipe", "machine"],
    authGraceMs: AUTH_GRACE_MS,
  })
})
