import { testIds } from "../test-support/ids"
const TEST_IDS = testIds(0)
/**
 * The daemon server's gate suite: what only real seconds can show. Bun
 * runs a `*.gate.ts` file only when `test:gate` names it, never on a plain
 * `bun test`; the suite beside it (`daemon-server.test.ts`) proves the same
 * behaviour on the shared test clock in milliseconds. This file keeps the
 * one witness a fake clock cannot give — that Bun honours the listener's
 * `idleTimeout: 0` past its own 10 s default — and is run before a bump.
 */

import { afterEach, describe, expect, test } from "bun:test"
import { mkdtemp } from "node:fs/promises"
import { createConnection } from "node:net"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { createDaemonRuntime, type DaemonRuntime } from "../runtime/daemon-runtime"
import { startDaemonServer, type DaemonServer } from "./daemon-server"
import { openStateWriter, type StateWriter } from "../state/state-writer"
import type { SnapshotSource } from "../state/snapshot-merge"
import { testClock } from "../../../../packages/protocol/src/test-clock"

const running: Array<{ runtime: DaemonRuntime; server: DaemonServer; writer: StateWriter }> = []

afterEach(async () => {
  for (const { runtime, server, writer } of running.splice(0)) {
    await server.stop()
    await writer.close()
    await runtime.dispose()
  }
})

const startTestDaemon = async (snapshots: SnapshotSource) => {
  const runtime = createDaemonRuntime()
  const directory = await mkdtemp(join(tmpdir(), "tend-daemon-gate-"))
  const socketPath = join(directory, "tend.sock")
  const writer = await openStateWriter({ scope: runtime.scope("writer"), stateDirectory: directory })
  const server = await startDaemonServer({ randomId: TEST_IDS,  clock: testClock(), scope: runtime.scope("services"), socketPath, writer, procedures: {}, snapshots })
  running.push({ runtime, server, writer })
  return socketPath
}

describe("/v1/board/stream", () => {
  /* Bun closes a quiet connection after 10 s unless the listener asks for
     no idle timeout; the daemon asks (`idleTimeout: 0`), and only a real
     wait past that default shows Bun keeping its word. Twenty-two seconds
     of silence, then the next snapshot still lands on the same line. */
  test("an idle board stream outlives Bun's default idle timeout", async () => {
    let current = { revision: 1, stations: [] }
    const subscribers = new Set<(snapshot: typeof current) => void>()
    const socketPath = await startTestDaemon({
      current: () => current,
      subscribe: (subscriber) => {
        subscribers.add(subscriber)
        return () => subscribers.delete(subscriber)
      },
    })
    const connection = createConnection(socketPath)
    connection.setEncoding("utf8")
    let received = ""
    let failure: Error | undefined
    connection.on("data", (chunk) => { received += chunk })
    connection.on("error", (error) => { failure = error })
    const waitFor = async (needle: string, maximumTurns = 200) => {
      for (let turn = 0; turn < maximumTurns; turn += 1) {
        if (received.includes(needle)) return
        if (failure !== undefined) throw failure
        if (connection.destroyed) throw new Error("The board stream closed.")
        await Bun.sleep(10)
      }
      throw new Error(`The board stream did not carry ${needle}.`)
    }
    try {
      await new Promise<void>((resolve) => connection.once("connect", resolve))
      connection.write(
        "GET /v1/board/stream HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\nContent-Length: 0\r\n\r\n",
      )
      await waitFor('"revision":1')

      await Bun.sleep(22_000)
      expect(connection.destroyed).toBe(false)
      current = { revision: 2, stations: [] }
      for (const subscriber of subscribers) subscriber(current)
      await waitFor('"revision":2')
    } finally {
      connection.destroy()
    }
  }, 30_000)
})
