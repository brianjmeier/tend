import { TEST_LAUNCH_ENVIRONMENT } from "../test-support/launch-environment"
import { testIds } from "../test-support/ids"
const TEST_IDS = testIds(0)
import { afterEach as afterRuntime, beforeEach as beforeRuntime, describe, expect, test } from "bun:test"
import { mkdir, writeFile } from "node:fs/promises"
import { join } from "node:path"

import { createDaemonRuntime, type DaemonRuntime } from "../runtime/daemon-runtime"
import { createSessionHost } from "../sessions/session-host"
import { openStateWriter } from "../state/state-writer"
import { startTestHosting } from "../test-support/test-daemon"
import { testClock } from "../../../../packages/protocol/src/test-clock"
import { temporaryDirectories } from "../test-support/temporary-directories"

const temporary = temporaryDirectories()

let runtime: DaemonRuntime
beforeRuntime(() => { runtime = createDaemonRuntime() })
afterRuntime(() => runtime.dispose())


const COURIER = `
import { defineStation, local, type Terminal } from "tend"
const terminal: Terminal = {
  id: "fake",
  spawn: () => ({ result: Promise.resolve("t-1"), retire: async () => {} }),
  alive: async () => true,
  kill: async () => {},
  attach: () => ({ argv: ["fake"] }),
}
export default defineStation({ starterBoard: "blank", childRoles: [],
  id: "courier",
  title: "Courier",
  machine: local({ terminal }),
  mail: {
    relations: (sender, recipient, ctx) =>
      ctx.sessions.find((session) => session.id === sender)?.parentId === recipient ? ["report"] : [],
  },
  actions: {
    answer: {
      description: "Pass the person's words on to a session.",
      input: { id: "string", words: "string" },
      mail: { tags: ["answer"] },
      async run(tend, input: { id: string; words: string }) {
        return tend.sessions.relay({ id: input.id, body: input.words, delivery: "queue", when: "now", requestId: "answer-" + input.id, said: { kind: "user" } })
      },
    },
    brief: {
      description: "Brief a session in the station's own words.",
      input: { id: "string" },
      async run(tend, input: { id: string }) {
        return tend.sessions.send({ id: input.id, body: "Rebase onto main.", delivery: "queue", when: "now", requestId: "brief-" + input.id })
      },
    },
  },
})
`

const bootDaemon = async () => {
  const root = await temporary.create("tend-station-mail-")
  await mkdir(join(root, "stations", "courier"), { recursive: true })
  await writeFile(join(root, "stations", "courier", "tend.station.ts"), COURIER)
  const writer = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory: join(root, "state") })
  const sessions = createSessionHost({ launchEnvironment: TEST_LAUNCH_ENVIRONMENT, randomId: TEST_IDS,  clock: testClock({ startsAt: 0 }), scope: runtime.scope("services"), writer, socketPath: join(root, "tend.sock") })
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
  test("the person's words an action relays are the person's, with the action's tags and the press as via", async () => {
    const daemon = await bootDaemon()
    const recipient = await daemon.seat("Recipient")

    expect(await daemon.host.invokeAction("courier", "answer", { id: recipient, words: "Yes, ship it" })).toEqual({ delivery: "queue" })

    expect(daemon.mailOf(recipient)).toMatchObject([{
      from: { kind: "user" },
      body: "Yes, ship it",
      when: "now", meta: { delivery: "queue", via: { stationId: "courier", action: "answer", pressedBy: { kind: "user" } }, tags: ["answer"] },
    }])
  })

  test("what the station composes during the person's press is signed by the station, stamped with the press", async () => {
    const daemon = await bootDaemon()
    const recipient = await daemon.seat("Recipient")

    await daemon.host.invokeAction("courier", "brief", { id: recipient })

    expect(daemon.mailOf(recipient)).toMatchObject([{
      from: { kind: "station", stationId: "courier" },
      body: "Rebase onto main.",
      meta: { delivery: "queue", via: { stationId: "courier", action: "brief", pressedBy: { kind: "user" } } },
    }])
  })

  test("an agent's direct send carries its station's relation tags, and only toward the relation", async () => {
    const daemon = await bootDaemon()
    const supervisor = await daemon.seat("Supervisor")
    const worker = await daemon.seat("Worker", supervisor)
    const stranger = await daemon.seat("Stranger")

    await daemon.sessions.mail.send({ requestId: "done-1", id: supervisor, body: "Done.", delivery: "queue", when: "now" }, { kind: "agent", sessionId: worker })
    await daemon.sessions.mail.send({ requestId: "hello-1", id: stranger, body: "Hello.", delivery: "queue", when: "now" }, { kind: "agent", sessionId: worker })

    expect(daemon.mailOf(supervisor)[0]!.meta).toEqual({ delivery: "queue", via: { stationId: "courier" }, tags: ["report"] })
    expect(daemon.mailOf(stranger)[0]!.meta).toEqual({ delivery: "queue" })
  })
})
