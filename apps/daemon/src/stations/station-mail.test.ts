import { testIds } from "../test-support/ids"
const TEST_IDS = testIds(0)
import { afterEach as afterRuntime, beforeEach as beforeRuntime, describe, expect, test } from "bun:test"
import { mkdir, mkdtemp, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { createDaemonRuntime, type DaemonRuntime } from "../runtime/daemon-runtime"
import { createSessionHost } from "../sessions/session-host"
import { openStateWriter } from "../state/state-writer"
import { startTestHosting } from "../test-support/test-daemon"
import { testClock } from "../../../../packages/protocol/src/test-clock"

let runtime: DaemonRuntime
beforeRuntime(() => { runtime = createDaemonRuntime() })
afterRuntime(() => runtime.dispose())

/**
 * Mail metadata through a hosted station (docs/adr/2026-10-01-mail-metadata.md):
 * an action's declared `mail.tags`, the station's `mail.relations`, and the
 * author a send is signed with all come from what ran, never from input.
 */

const COURIER = `
import { defineStation, local, type Terminal } from "tend"
const terminal: Terminal = {
  id: "fake",
  spawn: () => ({ result: Promise.resolve("t-1"), retire: async () => {} }),
  alive: async () => true,
  kill: async () => {},
  attach: () => ({ argv: ["fake"] }),
}
export default defineStation({
  id: "courier",
  title: "Courier",
  machine: local({ terminal }),
  mail: {
    relations: (sender, recipient, ctx) =>
      ctx.sessions.find((session) => session.id === sender)?.parentId === recipient ? ["report"] : [],
  },
  actions: {
    answer: {
      description: "Answer a session as the person who pressed it.",
      input: { id: "string", words: "string" },
      mail: { tags: ["answer"] },
      async run(tend, input: { id: string; words: string }) {
        return tend.sessions.send({ id: input.id, body: input.words, delivery: "queue" })
      },
    },
  },
})
`

const bootDaemon = async () => {
  const root = await mkdtemp(join(tmpdir(), "tend-station-mail-"))
  await mkdir(join(root, "stations", "courier"), { recursive: true })
  await writeFile(join(root, "stations", "courier", "tend.station.ts"), COURIER)
  const writer = await openStateWriter({ scope: runtime.scope("writer"), stateDirectory: join(root, "state") })
  const sessions = createSessionHost({randomId: TEST_IDS,  clock: testClock(), scope: runtime.scope("services"), writer, socketPath: join(root, "tend.sock") })
  const host = startTestHosting({
    runtime,
    stationsRoot: join(root, "stations"),
    stateDirectory: join(root, "state"),
    writer,
    pollIntervalMs: 0,
    sessions,
    rehomeSessions: (from, to) => sessions.moveAll(from, to),
  })
  sessions.wireHosting(host)
  await host.tick()
  const seat = async (displayName: string, parentId?: string) => {
    const { id } = await sessions.verbsFor("courier").spawn({ displayName, launch: { executable: "pi" } })
    if (parentId !== undefined) {
      await writer.write((document) => ({
        ...document,
        stations: document.stations.map((station) => ({
          ...station,
          sessions: station.sessions.map((session) => (session.id === id ? { ...session, parentId } : session)),
        })),
      }))
    }
    return id
  }
  const mailOf = (id: string) =>
    writer.current().stations.flatMap((station) => station.sessions).find((session) => session.id === id)!.mail!.messages
  return { sessions, host, seat, mailOf }
}

describe("a hosted station stamps the mail it carries", () => {
  test("an action the person pressed signs as the person, with the action's tags and the station as via", async () => {
    const daemon = await bootDaemon()
    const recipient = await daemon.seat("Recipient")

    expect(await daemon.host.invokeAction("courier", "answer", { id: recipient, words: "Yes, ship it" })).toEqual({ delivery: "queue" })

    expect(daemon.mailOf(recipient)).toMatchObject([{
      from: { kind: "user" },
      body: "Yes, ship it",
      meta: { delivery: "queue", via: { stationId: "courier", action: "answer" }, tags: ["answer"] },
    }])
  })

  test("an agent's direct send carries its station's relation tags, and only toward the relation", async () => {
    const daemon = await bootDaemon()
    const supervisor = await daemon.seat("Supervisor")
    const worker = await daemon.seat("Worker", supervisor)
    const stranger = await daemon.seat("Stranger")

    await daemon.sessions.mail.send({ id: supervisor, body: "Done.", delivery: "queue" }, { kind: "agent", sessionId: worker })
    await daemon.sessions.mail.send({ id: stranger, body: "Hello.", delivery: "queue" }, { kind: "agent", sessionId: worker })

    expect(daemon.mailOf(supervisor)[0]!.meta).toEqual({ delivery: "queue", via: { stationId: "courier" }, tags: ["report"] })
    expect(daemon.mailOf(stranger)[0]!.meta).toEqual({ delivery: "queue" })
  })
})
