import { describe, expect, test } from "bun:test"
import { mkdtemp } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { buildProcedures } from "./procedures"
import { createSessionHost } from "./session-host"
import type { ContextRecord } from "./state-document"
import { openStateWriter } from "./state-writer"
import { fakeTerminalSpawn } from "./test-terminal"
import type { Terminal } from "./tend/index"

const bareContext = (id: string): ContextRecord => ({
  id,
  title: id,
  draw: null,
  view: null,
  pendingVersion: null,
  conditions: [],
  sessions: [],
})

const quietTerminal: Terminal = {
  id: "fake",
  spawn: () => fakeTerminalSpawn("t-1"),
  alive: async () => true,
  kill: async () => {},
  attach: () => ({ argv: ["fake"] }),
}

const openWorld = async () => {
  const directory = await mkdtemp(join(tmpdir(), "tend-procedures-"))
  const writer = await openStateWriter({ stateDirectory: directory })
  await writer.write((document) => ({
    ...document,
    contexts: [bareContext("workers")],
  }))
  const sessions = createSessionHost({ writer, socketPath: "/tmp/x.sock" })
  sessions.registerAdapter("workers", quietTerminal)
  const reloads: Array<{
    contextId: string
    expectedFingerprint: string
    retainedInvocationId?: string
  }> = []
  return {
    writer,
    reloads,
    procedures: buildProcedures({
      sessions,
      reloadContext: async (
        contextId: string,
        expectedFingerprint: string,
        retainedInvocationId?: string,
      ) => {
        reloads.push({ contextId, expectedFingerprint, retainedInvocationId })
        return { fingerprint: "ready-workers", revision: 7 }
      },
    }),
  }
}

describe("the user's session procedures", () => {
  test("spawn, kill, revive round-trip through the table", async () => {
    const { writer, procedures } = await openWorld()
    const spawned = (await procedures["sessions.spawn"]({
      contextId: "workers",
      displayName: "From the app",
      launch: { executable: "sh" },
    })) as { id: string }
    expect(writer.current().contexts[0].sessions[0].id).toBe(spawned.id)
    await procedures["sessions.kill"]({ id: spawned.id })
    expect(writer.current().contexts[0].sessions).toEqual([])
    await writer.close()
  })

  test("unknown keys and missing targets are refused speakably", async () => {
    const { writer, procedures } = await openWorld()
    await expect(
      procedures["sessions.spawn"]({
        contextId: "workers",
        displayName: "X",
        launch: { executable: "sh" },
        surprise: 1,
      }),
    ).rejects.toThrow(/surprise/)
    await expect(procedures["sessions.kill"]({})).rejects.toThrow(/id/)
    await expect(
      procedures["sessions.revive"]({ id: "sess-nope" }),
    ).rejects.toThrow(/sess-nope/)
    await writer.close()
  })

  test("card is an explicit draw choice: omission refuses and null clears", async () => {
    const { writer, procedures } = await openWorld()
    const spawned = (await procedures["sessions.spawn"]({
      contextId: "workers",
      displayName: "Card",
      launch: { executable: "sh" },
    })) as { id: string }

    await expect(
      procedures["sessions.draw"]({ id: spawned.id }),
    ).rejects.toThrow(/card/)
    await expect(
      procedures["sessions.draw"]({ id: spawned.id, card: null }),
    ).resolves.toBeUndefined()
    expect(writer.current().contexts[0].sessions[0].card.context).toBeNull()
    await writer.close()
  })
})

describe("the hosting procedures", () => {
  test("host.reload carries one strict contextId and expected fingerprint to the host", async () => {
    const { writer, procedures, reloads } = await openWorld()
    expect(
      await procedures["host.reload"]({
        contextId: "workers",
        expectedFingerprint: "ready-workers",
      }),
    ).toEqual({ fingerprint: "ready-workers", revision: 7 })
    expect(reloads).toEqual([
      {
        contextId: "workers",
        expectedFingerprint: "ready-workers",
        retainedInvocationId: undefined,
      },
    ])
    expect(
      await procedures["host.reload"](
        {
          contextId: "workers",
          expectedFingerprint: "ready-workers",
        },
        { retainedInvocationId: "retained-reload" },
      ),
    ).toEqual({ fingerprint: "ready-workers", revision: 7 })
    expect(reloads[1]).toEqual({
      contextId: "workers",
      expectedFingerprint: "ready-workers",
      retainedInvocationId: "retained-reload",
    })
    await expect(
      procedures["host.reload"]({
        contextId: "workers",
        expectedFingerprint: "ready-workers",
        all: true,
      }),
    ).rejects.toThrow(/all/)
    await expect(
      procedures["host.reload"]({ contextId: "workers" }),
    ).rejects.toThrow(/expectedFingerprint/)
    await writer.close()
  })
})
