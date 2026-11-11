import { testIds } from "../test-support/ids"
import { plentyOfMemory } from "../test-support/memory"
const TEST_IDS = testIds(0)
import { afterAll as removeTemporaryDirectoriesAfterAll } from "bun:test"
import { rmSync as removeTemporaryDirectory } from "node:fs"

const createdTemporaryDirectories: string[] = []
const mkdtempSync = (prefix: string): string => {
  const directory = createTemporaryDirectory(prefix)
  createdTemporaryDirectories.push(directory)
  return directory
}


import { afterEach, describe, expect, test } from "bun:test"
import { mkdtempSync as createTemporaryDirectory } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { createDaemonRuntime } from "../runtime/daemon-runtime"
import { realClock, realTimers } from "../runtime/timers"
import { createDaemonChannelClient } from "../transport/daemon-channel-client"
import { startDaemonServer, type DaemonServer } from "../transport/daemon-server"
import { openStateWriter, type StateWriter } from "../state/state-writer"
import type { StateDocument } from "../state/state-document"
import { createMachineFileStore } from "../machines/machine-files"
import {
  PERSON,
  createConversationHost,
  type ConversationHost,
} from "./conversation-host"
import { piSessionFileOf, piTransport } from "../../../../packages/tend/src/agents"
import type { AgentProgram } from "../../../../packages/tend/src/index"
import { testClock } from "../../../../packages/protocol/src/test-clock"
import { NO_ATTACHMENTS, TEST_LAUNCH_ENVIRONMENT } from "../test-support/launch-environment"

const FAKE_PI = new URL("../../../../tests/acceptance/agents/fake-pi.ts", import.meta.url)
  .pathname

const cleanups: { label: string; run: () => Promise<void> }[] = []
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) {
    const timer = setTimeout(
      () => console.error(`[proxy-test] slow teardown: ${cleanup.label}`),
      2_000,
    )
    await cleanup.run()
    clearTimeout(timer)
  }
}, 30_000)

const hostingWorld = async (): Promise<{
  socketPath: string
  host: ConversationHost
  writer: StateWriter
  sessionId: string
  program: AgentProgram
}> => {
  const directory = mkdtempSync(join(tmpdir(), "tend-proxy-hosting-"))
  const runtime = createDaemonRuntime()
  const writer = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory: directory })
  cleanups.push({ label: "hosting writer", run: () => writer.close() })
  await writer.write((document: StateDocument) => ({
    ...document,
    stations: [
      {
        id: "workers",
        title: "Workers",
        updatedRevision: 0,
        draw: null,
        view: null,
        conditions: [],
        sessions: [],
      },
    ],
  }))
  const socketPath = join(directory, "hosting.sock")
  cleanups.push({ label: "hosting runtime", run: () => runtime.dispose() })
  const host = createConversationHost({ gardenRoleOf: () => ({ starterBoard: "blank", childRoles: [] }), memory: plentyOfMemory, turnBegan: () => {}, personPrompted: () => {}, toolsListed: async () => {}, reprovisionLaunch: async () => {}, startFailed: async () => {}, gated: () => false, judgeCall: async () => ({ verdict: "allowed", reason: "ungated", text: "", stopsTurn: false }), randomId: TEST_IDS, launchEnvironment: TEST_LAUNCH_ENVIRONMENT,
    scope: runtime.scope("services"),
    writer,
    timers: realTimers,
    clock: realClock,
    boot: 1_000_000,
    socketPath,
    conversationsDirectory: join(directory, "conversations"),
    files: createMachineFileStore({ timers: testClock({ startsAt: 0 }).timers, now: testClock({ startsAt: 0 }).now, randomId: testIds(0), availableBytes: async () => 1024 ** 4,
      scope: runtime.scope("services"),
      machineId: "local",
      directory: join(directory, "files"),
    }),
  })
  cleanups.push({ label: "hosting host", run: () => host.stop() })
  const server: DaemonServer = await startDaemonServer({ attachmentBackend: NO_ATTACHMENTS,
    randomId: TEST_IDS,
    clock: testClock({ startsAt: 0 }),
    scope: runtime.scope("services"),
    socketPath,
    writer,
    procedures: {},
    conversations: host,
  })
  cleanups.push({ label: "hosting server", run: () => server.stop() })
  const program: AgentProgram = {
    id: "fake-pi",
    effort: { kind: "none" },
    transport: piTransport(),
    command: ({ stateDir, resume }) => ({
      executable: "bun",
      args: [FAKE_PI, "--mode", "rpc", "--session", piSessionFileOf(stateDir, resume)],
    }),
  }
  const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person",
    displayName: "Hosted far away",
    program,
    prompt: { message: "hello from the other machine", voice: PERSON },
  })
  return { socketPath, host, writer, sessionId: id, program }
}

describe("the conversation stream relay (S10)", () => {
  test("a remote session's stream pipes whole through the reading daemon", async () => {
    const hosting = await hostingWorld()

    const readingDirectory = mkdtempSync(join(tmpdir(), "tend-proxy-reading-"))
    const readingRuntime = createDaemonRuntime()
    const readingWriter = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: readingRuntime.scope("writer"),
      stateDirectory: readingDirectory,
    })
    cleanups.push({ label: "reading writer", run: () => readingWriter.close() })
    const readingSocket = join(readingDirectory, "reading.sock")
    const channel = createDaemonChannelClient({ now: testClock({ startsAt: 0 }).now, timers: testClock({ startsAt: 0 }).timers,
      socketPath: hosting.socketPath,
      machineId: "brian@dev.internal",
    })
    cleanups.push({ label: "reading runtime", run: () => readingRuntime.dispose() })
    const readingServer = await startDaemonServer({ attachmentBackend: NO_ATTACHMENTS,
      randomId: TEST_IDS,
      clock: testClock({ startsAt: 0 }),
      scope: readingRuntime.scope("services"),
      socketPath: readingSocket,
      writer: readingWriter,
      procedures: {},
      conversationStreamProxy: (sessionId, scope) =>
        channel.openConversationStream(sessionId, scope),
    })
    cleanups.push({ label: "reading server", run: () => readingServer.stop() })

    const missing = await fetch(
      "http://tend.local/v1/sessions/sess-nobody/conversation/stream",
      { unix: readingSocket },
    )
    expect(missing.status).toBe(404)
    await missing.arrayBuffer()

    const response = await fetch(
      `http://tend.local/v1/sessions/${hosting.sessionId}/conversation/stream`,
      { unix: readingSocket },
    )
    expect(response.status).toBe(200)
    const reader = response.body!.getReader()
    const decoder = new TextDecoder()
    let received = ""
    while (!received.includes("You said: hello from the other machine")) {
      const next = await reader.read()
      if (next.done) break
      received += decoder.decode(next.value, { stream: true })
    }
    await reader.cancel()

    expect(received).toContain('"type":"hello"')
    expect(received).toContain('"epoch":1')
    expect(received).toContain("You said: hello from the other machine")

    const reconnected = await fetch(
      `http://tend.local/v1/sessions/${hosting.sessionId}/conversation/stream`,
      { unix: readingSocket },
    )
    const nextReader = reconnected.body!.getReader()
    const nextDecoder = new TextDecoder()
    let nextBytes = ""
    const readUntil = async (accepted: () => boolean) => {
      while (!accepted()) {
        const next = await nextReader.read()
        if (next.done) throw new Error("Relay ended before its final event")
        nextBytes += nextDecoder.decode(next.value, { stream: true })
      }
    }
    try {
      await readUntil(() => nextBytes.includes('"type":"snapshot"'))
      await hosting.host.rest(hosting.sessionId, "person")
      await hosting.host.revive(hosting.sessionId, { by: "person", then: "continue", program: hosting.program })
      await readUntil(() => nextBytes.includes('"type":"hello","epoch":2'))
      const run = hosting.writer.current().stations.flatMap(station => station.sessions).find(session => session.id === hosting.sessionId)?.run
      if (run?.kind !== "conversation") throw new Error("unreachable")
      await hosting.host.rest(hosting.sessionId, "person")
      await hosting.host.deleteArchived(hosting.sessionId, run)
      await readUntil(() => nextBytes.includes('"type":"end"'))
      expect((await nextReader.read()).done).toBe(true)
      const lines = nextBytes.trim().split("\n").map(line => JSON.parse(line))
      const epochs = lines.filter(line => line.type === "hello").map(line => line.epoch)
      expect(epochs[0]).toBe(1)
      expect(epochs.slice(1).every(epoch => epoch === 2)).toBe(true)
      expect(lines.at(-1)).toMatchObject({ type: "end" })
    } finally { await nextReader.cancel() }
  }, 30_000)
})

removeTemporaryDirectoriesAfterAll(() => {
  for (const directory of createdTemporaryDirectories.splice(0)) removeTemporaryDirectory(directory, { recursive: true, force: true })
})
