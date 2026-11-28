import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { mkdtemp, readFile, rm } from "node:fs/promises"
import { tmpdir } from "node:os"

import { storedContract } from "../../apps/app/src/stored/contract"
import { storedOver } from "../../apps/app/src/stored/stored"
import { realClient } from "../../packages/client/src/real"
import { lines } from "../../packages/programs/src/lines"
import { installUnder } from "../../packages/world/src/install"
import { CODE, DAEMON_ENV, MAIN, ORIGIN } from "./daemon"

type Running = { readonly origin: string; stop(): Promise<void> }

let root = ""
let running: Running | null = null

const started = async (under: string): Promise<Running> => {
  const socket = installUnder(under).socket
  const daemon = Bun.spawn([process.execPath, MAIN, "--under", under, "--code", CODE, "--build", "tracer"], { env: DAEMON_ENV, stdin: "ignore", stdout: "pipe", stderr: "inherit" })
  const first = await lines(daemon.stdout).next()
  if (first.done || !first.value.includes(socket)) throw new Error(`the daemon did not say it listens on ${socket}: ${first.value ?? "it ended"}`)
  const credential = await readFile(`${under}/credentials/app`, "utf8")
  const proxy = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    idleTimeout: 0,
    fetch: async (request) => {
      const path = new URL(request.url).pathname
      const body = request.method === "POST" ? await request.text() : null
      return fetch(`${ORIGIN}${path}`, { unix: socket, method: request.method, headers: { authorization: `Bearer ${credential}`, "content-type": "application/json" }, body, signal: request.signal })
    },
  })
  return {
    origin: `http://127.0.0.1:${proxy.port}`,
    stop: async () => {
      await proxy.stop(true)
      daemon.kill("SIGTERM")
      await daemon.exited
    },
  }
}

const opened = () => storedOver(realClient(running!.origin).call)

beforeAll(async () => {
  root = await mkdtemp(`${tmpdir()}/tend-stored-`)
  running = await started(`${root}/u`)
}, 60_000)

afterAll(async () => {
  await running?.stop()
  await rm(root, { recursive: true, force: true })
})

describe("the person's stored facts, from two windows on one daemon", () => {
  storedContract("two windows on a real daemon", async () => ({ one: opened(), other: opened() }))

  test("a fact over the bound is refused in words the window can show, and nothing is stored", async () => {
    const one = opened()
    const refusal = await one.write("large", "x".repeat(16 * 1024))
    expect([refusal, await one.read("large")]).toEqual(["A stored fact holds at most 16384 bytes, and this one is 16386 bytes: store less under one name.", { kind: "read", value: null }])
  })
})
