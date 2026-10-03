import { testIds } from "../test-support/ids"
const TEST_IDS = testIds(0)
import { afterAll as removeTemporaryDirectoriesAfterAll } from "bun:test"
import { rm as removeTemporaryDirectory } from "node:fs/promises"

const createdTemporaryDirectories: string[] = []
const mkdtemp = async (prefix: string): Promise<string> => {
  const directory = await createTemporaryDirectory(prefix)
  createdTemporaryDirectories.push(directory)
  return directory
}

import { createDaemonRuntime } from "../runtime/daemon-runtime"
import { expect, test } from "bun:test"
import { mkdtemp as createTemporaryDirectory } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { openStateWriter } from "../state/state-writer"
import { startDaemonServer } from "./daemon-server"
import { testClock } from "../../../../packages/protocol/src/test-clock"

test("terminal HTTP routes require a user or paired device and isolate lease control", async () => {
  const directory = await mkdtemp(join(tmpdir(), "tend-terminal-http-"))
  const runtime = createDaemonRuntime()
  const writer = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory: directory })
  let resolved = ""
  let spawned = 0
  let stopped = 0
  const writes: number[][] = []
  const server = await startDaemonServer({
    randomId: TEST_IDS,
    clock: testClock({ startsAt: 0 }),
    scope: runtime.scope("services"),
    socketPath: join(directory, "daemon.sock"), writer,
    procedures: { "sessions.attach": async ({ id }: any) => { resolved = id; return { argv: ["ssh", "recorded-devbox", "attach"] } } },
    attachmentBackend: ({ command }) => {
      expect(command.argv).toEqual(["ssh", "recorded-devbox", "attach"])
      spawned++
      return { write: bytes => { writes.push([...bytes]) }, resize() {}, stop: async () => { stopped++ } }
    },
  })
  const request = (operation: string, body: object, authorization?: string) => new Request(`http://tend/v1/attachments/${operation}`, {
    method: "POST", headers: { "content-type": "application/json", ...(authorization === undefined ? {} : { authorization }) }, body: JSON.stringify(body),
  })
  const open = { id: "private-lease", sessionId: "recorded-session", rows: 24, cols: 80 }
  const deviceA = { deviceId: "device-A", name: "iPad" }
  const deviceB = { deviceId: "device-B", name: "Android" }
  try {
    for (const authorization of ["Bearer " + "a".repeat(32), "Tend-Forwarded invalid"]) {
      const response = await fetch(request("open", open, authorization), { unix: join(directory, "daemon.sock") })
      expect(response.status).toBe(403)
    }
    expect(spawned).toBe(0)
    const opened = await server.arm.wire(request("open", open), "/v1/attachments/open", deviceA)
    expect(opened.status).toBe(200)
    expect(resolved).toBe("recorded-session")
    const foreign = await server.arm.wire(request("write", { id: open.id, bytes: [3] }), "/v1/attachments/write", deviceB)
    expect(foreign.status).toBe(400)
    await server.arm.wire(request("close", { id: open.id }), "/v1/attachments/close", deviceB)
    expect(stopped).toBe(0)
    const own = await server.arm.wire(request("write", { id: open.id, bytes: [65] }), "/v1/attachments/write", deviceA)
    expect(own.status).toBe(204)
    expect(writes).toEqual([[65]])
    const injection = await server.arm.wire(request("open", { ...open, id: "other", argv: ["bad"] }), "/v1/attachments/open", deviceA)
    expect(injection.status).toBe(400)
    expect(spawned).toBe(1)
    const oversized = await server.arm.wire(request("write", { id: open.id, bytes: new Array(70_000).fill(1) }), "/v1/attachments/write", deviceA)
    expect(oversized.status).toBe(413)
    await opened.body!.cancel()
  } finally { await server.stop(); await runtime.dispose(); await writer.close() }
  expect(stopped).toBe(1)
})

removeTemporaryDirectoriesAfterAll(async () => {
  await Promise.all(createdTemporaryDirectories.splice(0).map((directory) => removeTemporaryDirectory(directory, { recursive: true, force: true })))
})
