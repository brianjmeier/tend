import { describe, expect, test } from "bun:test"
import { mkdtemp } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { buildProcedures } from "./procedures"
import { createSessionHost } from "./session-host"
import type { ContextRecord } from "./state-document"
import { openStateWriter } from "./state-writer"
import type { Terminal } from "./tend/index"

const bareContext = (id: string): ContextRecord => ({
  id,
  title: id,
  draw: null,
  view: null,
  conditions: [],
  sessions: [],
})

const quietTerminal: Terminal = {
  id: "fake",
  spawn: async () => "t-1",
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
  return { writer, procedures: buildProcedures({ sessions }) }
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
