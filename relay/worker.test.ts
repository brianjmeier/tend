/**
 * The Cloudflare Worker, under `wrangler dev` (workerd, local, no account),
 * through the shared suite. Set TEND_RELAY_TEST_URL to point at a running
 * worker instead of starting one; the suite skips when wrangler cannot
 * come up within a minute (offline, or the CLI missing).
 */
import { afterAll, beforeAll, describe, test } from "bun:test"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { runRelaySuite, type RelayUnderTest } from "./relay-suite"

const PORT = 18787
const PUBLIC_URL = "https://relay.test"

let child: ReturnType<typeof Bun.spawn> | undefined
let url = process.env.TEND_RELAY_TEST_URL
let reason: string | undefined
let persistencePath: string | undefined

const health = async (at: string): Promise<boolean> => {
  try {
    const response = await fetch(`${at}/health`, { signal: AbortSignal.timeout(1_000) })
    return response.ok
  } catch {
    return false
  }
}

beforeAll(async () => {
  if (url !== undefined) return
  const candidate = `http://127.0.0.1:${PORT}`
  try {
    persistencePath = await mkdtemp(join(tmpdir(), "tend-worker-default-"))
    child = Bun.spawn(
      [
        "bunx",
        "wrangler",
        "dev",
        "--port",
        String(PORT),
        "--ip",
        "127.0.0.1",
        "--var",
        `TEND_RELAY_PUBLIC_URL:${PUBLIC_URL}`,
        "--var",
        `ALLOWED_HOMES:${WORKER_HOMES.join(",")}`,
        "--persist-to",
        persistencePath,
        "--log-level",
        "error",
      ],
      { cwd: import.meta.dir, stdout: "ignore", stderr: "inherit", stdin: "ignore", env: { ...process.env, CI: "1" } },
    )
  } catch (error) {
    reason = `wrangler could not start: ${error instanceof Error ? error.message : String(error)}`
    return
  }
  const deadline = Date.now() + 110_000
  while (Date.now() < deadline) {
    if (await health(candidate)) {
      url = candidate
      return
    }
    if (child.exitCode !== null) break
    await Bun.sleep(500)
  }
  reason = "wrangler dev did not answer /health within a minute"
}, 120_000)

afterAll(async () => {
  child?.kill()
  if (child !== undefined) await child.exited
  if (persistencePath !== undefined) {
    await rm(persistencePath, { recursive: true, force: true })
  }
})

const relayOn = (): RelayUnderTest => {
  if (url === undefined) throw new Error(reason ?? "no worker")
  return {
    url,
    wsUrl: url.replace(/^http/, "ws"),
    publicUrl: PUBLIC_URL,
    homes: async () => {
      const body = (await (await fetch(`${url}/health`)).json()) as { homes: number }
      /* The worker counts; the suite compares ids only through the doors it
         opened, so a count is turned into that many opaque ids where the
         suite needs a list. */
      return WORKER_HOMES.slice(0, body.homes)
    },
  }
}
/* The suite opens homes A then B in that order; a count maps back to them. */
const WORKER_HOMES = ["abcdefghijklmnopqrstuvwxyz", "zyxwvutsrqponmlkjihgfedcba"] as const

describe("worker availability", () => {
  test("wrangler dev answers, or the suite says why it is skipped", () => {
    if (url === undefined) console.warn(`[worker.test] skipped: ${reason}`)
  })
})

/* wrangler dev's local proxy never tells workerd that a phone hung up, so
   that one expectation cannot be observed here; production hears it through
   `enable_request_signal` + `request_signal_passthrough` (wrangler.toml). */
runRelaySuite("cloudflare worker", relayOn, {
  hangUpObservable: false,
  departedHomeCanBeReclaimed: true,
})
