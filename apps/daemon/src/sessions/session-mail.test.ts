import { testIds } from "../test-support/ids"
const TEST_IDS = testIds(0)
import { createHash } from "node:crypto"
import { afterAll as removeTemporaryDirectoriesAfterAll } from "bun:test"
import { rm as removeTemporaryDirectory } from "node:fs/promises"

const createdTemporaryDirectories: string[] = []
const mkdtemp = async (prefix: string): Promise<string> => {
  const directory = await createTemporaryDirectory(prefix)
  createdTemporaryDirectories.push(directory)
  return directory
}

import { beforeEach as beforeRuntime, afterEach as afterRuntime } from "bun:test"
import { createDaemonRuntime, type DaemonRuntime } from "../runtime/daemon-runtime"
let runtime: DaemonRuntime
beforeRuntime(() => { runtime = createDaemonRuntime() })
afterRuntime(() => runtime.dispose())
import { describe, expect, test } from "bun:test"
import { mkdtemp as createTemporaryDirectory } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { createSessionHost, FIRST_TURN_TOOLS_MS, type HostingPort, type SessionHost } from "./session-host"
import { createMailDelivery, MAIL_BUSY_STUCK_MS, MAIL_READY, MAIL_WAKE_SLOW_MS, MailPutToRest, type MailReadiness } from "./mail-delivery"
import {
  createSessionMail,
  MAIL_SHUTDOWN_MESSAGE,
  MAIL_CANCELLED_MESSAGE,
  MAIL_MAX_TIMEOUT_MS,
  MAIL_DEFAULT_TIMEOUT_MS,
  MAIL_MAX_MESSAGES,
  STATION_CLOSURE,
  type StationMailRun,
} from "./session-mail"
import { mapConversationRun, projectSnapshot, withConversationRun, type ConversationRunRecord, type StationRecord } from "../state/state-document"
import { openStateWriter, type StateWriter } from "../state/state-writer"
import { MAIL_TAIL } from "../state/mail-tail"
import { RIDE_OUT_LADDER_MS } from "../../../../packages/protocol/src/ride-out"
import { fakeTerminalSpawn } from "../test-support/test-terminal"
import { ProgramBusy, SessionResting, isRunningNeedsSteer, isTurnNotRunning, TurnNotRunning, type Terminal } from "../../../../packages/tend/src/index"
import type { ConversationStatus } from "../../../../packages/protocol/src/wire-vocabulary"
import { testClock } from "../../../../packages/protocol/src/test-clock"
import { TEST_LAUNCH_ENVIRONMENT } from "../test-support/launch-environment"

let sentKeys = 0
const nextKey = (): string => `send-${++sentKeys}`


type Scheduled = {
  callback: () => void
  delayMs: number
  cleared: boolean
}

const MAIL_CLOCK_AT = 1_000_000_000_000

const FAST_TRIES = RIDE_OUT_LADDER_MS.length + 1

const fakeTimers = () => {
  const scheduled: Scheduled[] = []
  return {
    scheduled,
    timers: {
      setTimeout: (callback: () => void, delayMs: number) => {
        const entry: Scheduled = { callback, delayMs, cleared: false }
        scheduled.push(entry)
        return entry
      },
      clearTimeout: (handle: unknown) => {
        if (handle) (handle as Scheduled).cleared = true
      },
    },
  }
}

const bareStation = (id: string): StationRecord => ({
  id,
  title: id,
  updatedRevision: 0,
  draw: null,
  view: null,
  conditions: [],
  sessions: [],
})

const fakeTerminal = (): { terminal: Terminal; living: Set<string> } => {
  const living = new Set<string>()
  let counter = 0
  return {
    living,
    terminal: {
      id: "fake",
      spawn: () => {
        counter += 1
        const name = `fake-${counter}`
        living.add(name)
        return fakeTerminalSpawn(name, async (terminalSessionId) => {
          living.delete(terminalSessionId)
        })
      },
      alive: async (id) => living.has(id),
      kill: async (id) => {
        living.delete(id)
      },
      attach: (id) => ({ argv: ["fake", id] }),
    },
  }
}

type World = {
  writer: StateWriter
  host: SessionHost
  terminal: Terminal
  living: Set<string>
  scheduled: Scheduled[]
}

const hostingWith = (mailRelations: HostingPort["mailRelations"]): HostingPort => ({
  declaredFacts: () => ({ machine: "local", terminal: "fake" }),
  sessionCapabilityGeneration: () => "fixture-generation",
  runSessionCapabilities: async () => [],
  runSessionMailPolicy: async () => "base",
  agentProgram: () => undefined,
  agentPrograms: () => [{ id: "pi" } as never],
  runArrival: async () => {},
  runPrompted: async () => {},
  declaresSessionLifecycle: () => false,
  runSessionRemoval: async () => {},
  runSessionRestore: async () => {},
  mailRelations,
  gardenSources: () => ({}), gardenRoleOf: () => undefined,
})

const openWorld = async (reported: string[] = []): Promise<World> => {
  const directory = await mkdtemp(join(tmpdir(), "tend-mail-"))
  const writer = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory: directory })

  await writer.write((document) => ({
    ...document,
    stations: [bareStation("workers"), bareStation("planner")],
  }))
  const fake = fakeTerminal()
  const { timers, scheduled } = fakeTimers()
  const host = createSessionHost({ launchEnvironment: TEST_LAUNCH_ENVIRONMENT, randomId: TEST_IDS,  scope: runtime.scope("services"),
    writer,
    socketPath: "/tmp/test-tend-mail.sock",
    clock: { now: () => MAIL_CLOCK_AT, ...timers },
    report: (message) => { reported.push(message) },
  })
  host.registerAdapter("workers", fake.terminal)
  host.registerAdapter("planner", fake.terminal)
  host.wireHosting(hostingWith(() => []))
  return {
    writer,
    host,
    terminal: fake.terminal,
    living: fake.living,
    scheduled,
  }
}

const spawn = async (world: World, displayName = "Worker") => {
  const { id } = await world.host
    .verbsFor("workers")
    .spawn({ displayName, launch: { executable: "pi" } })
  return id
}

const sessionRecord = (world: World, id: string) =>
  world.writer
    .current()
    .stations.flatMap((station) => station.sessions)
    .find((session) => session.id === id)

const wireSession = (world: World, id: string) =>
  projectSnapshot(world.writer.current())
    .stations.flatMap((station) => station.sessions)
    .find((session) => session.id === id)

const asUser = { kind: "user" } as const

const becomeConversation = async (
  world: World,
  id: string,
  summary: { status: ConversationStatus; revision: number },
  alive = true,
) =>
  world.writer.write((document) => ({
    ...document,
    stations: document.stations.map((station) => ({
      ...station,
      sessions: station.sessions.map((session) =>
        session.id === id
          ? withConversationRun(
              {
                ...session,
                alive,
                terminal: "conversation",
                ...(alive ? {} : { terminalSessionId: null }),
              },
              {
                kind: "conversation", keepAlive: false, rest: { kind: "none" as const },
                program: "pi",
                sessionFile: `/state/conversations/${id}.jsonl`,
                summary: { ...summary, epoch: 1, pendingRequests: summary.status === "waiting" ? 1 : 0 },
              },
            )
          : session,
      ),
    })),
  }))

describe("send", () => {
  test("mail reports committed state only after its guarded mailbox write succeeds", async () => {
  const { host } = await openWorld()
  const session = await host.verbsFor("workers").spawn({ displayName: "Mailbox", launch: { executable: "sh" } })
  let committed = 0
  const refusal = new Error("before mutation")
  await expect(host.mail.send({ requestId: nextKey(), id: session.id, body: "Rejected", delivery: "queue", when: "now" }, { kind: "user" },
    { assertLive: () => { throw refusal }, onCommitted: () => { committed++ } })).rejects.toBe(refusal)
  expect(committed).toBe(0)
  expect(await host.mail.messages({ id: session.id }, { kind: "user" })).toMatchObject({ messages: [] })
  await host.mail.send({ requestId: nextKey(), id: session.id, body: "Accepted", delivery: "queue", when: "now" }, { kind: "user" },
    { onCommitted: () => { committed++ } })
  expect(committed).toBe(1)
  expect(await host.mail.messages({ id: session.id }, { kind: "user" })).toMatchObject({ messages: [{ body: "Accepted" }] })
})

test("a message lands in the mailbox and the snapshot carries its summary", async () => {
    const world = await openWorld()
    const id = await spawn(world)

    await world.host.mail.send({ requestId: nextKey(), id, delivery: "queue", when: "now", body: "start the review" }, asUser)

    const mail = sessionRecord(world, id)!.mail!
    expect(mail.revision).toBe(1)
    expect(mail.messages).toHaveLength(1)
    expect(mail.messages[0]!.body).toBe("start the review")
    expect(mail.messages[0]!.from).toEqual({ kind: "user" })
    expect(mail.messages[0]!.revision).toBe(1)
    expect(mail.messages[0]!.createdAt).toBe(new Date(MAIL_CLOCK_AT).toISOString())
    expect(wireSession(world, id)!.mail).toEqual({ revision: 1, count: 1 })
  })

  test("revisions ascend per mailbox, from one", async () => {
    const world = await openWorld()
    const first = await spawn(world, "First")
    const second = await spawn(world, "Second")

    await world.host.mail.send({ requestId: nextKey(), id: first, delivery: "queue", when: "now", body: "one" }, asUser)
    await world.host.mail.send({ requestId: nextKey(), id: first, delivery: "queue", when: "now", body: "two" }, asUser)
    await world.host.mail.send({ requestId: nextKey(), id: second, delivery: "queue", when: "now", body: "only" }, asUser)

    expect(
      sessionRecord(world, first)!.mail!.messages.map(
        (message) => message.revision,
      ),
    ).toEqual([1, 2])
    expect(sessionRecord(world, second)!.mail!.revision).toBe(1)
  })

  test("a stable send request commits one message across retries and rejects changed words", async () => {
    const world = await openWorld()
    const id = await spawn(world)
    const input = { id, delivery: "queue" as const, when: "now" as const, body: "Handle rest signal one", requestId: "double-signal-one" }
    await Promise.all([
      world.host.mail.send(input, { kind: "station", stationId: "day", running: STATION_CLOSURE }),
      world.host.mail.send(input, { kind: "station", stationId: "day", running: STATION_CLOSURE }),
    ])
    expect(sessionRecord(world, id)!.mail).toMatchObject({ revision: 1, messages: [{ body: input.body }] })
    await expect(world.host.mail.send({ ...input, body: "Different claim" }, { kind: "station", stationId: "day", running: STATION_CLOSURE })).rejects.toThrow("changed on retry")
    await world.host.mail.send(input, { kind: "station", stationId: "workers", running: STATION_CLOSURE })
    expect(sessionRecord(world, id)!.mail?.messages).toHaveLength(2)
  })

  test("a station's request is one message whether its code sent it inside an agent's call or from its loop", async () => {
    const world = await openWorld()
    const id = await spawn(world)
    const input = { id, delivery: "steer" as const, when: "now" as const, body: "A note on THE-1", requestId: "note-1" }
    const inCall = { kind: "action", action: "ticketNote", caller: { kind: "agent", sessionId: "s-sender", callsign: "called-s-sender", stationId: "workers", refs: [] }, tags: [] } as const
    await world.host.mail.send(input, { kind: "station", stationId: "backlog", running: inCall })
    await world.host.mail.send(input, { kind: "station", stationId: "backlog", running: STATION_CLOSURE })
    expect(sessionRecord(world, id)!.mail!.messages).toEqual([expect.objectContaining({ body: input.body, from: { kind: "station", stationId: "backlog" }, meta: { delivery: "steer", via: { stationId: "backlog", action: "ticketNote", pressedBy: { kind: "agent", sessionId: "s-sender" } } } })])
    await expect(world.host.mail.send({ ...input, body: "Another note" }, { kind: "station", stationId: "backlog", running: STATION_CLOSURE })).rejects.toThrow("changed on retry")
  })

  test("a send's id is the one a build before the station rename gave it, so a retry across the upgrade is not delivered twice", async () => {
    const world = await openWorld()
    const id = await spawn(world)
    await world.host.mail.send({ id, delivery: "queue", when: "now", body: "Claimed", requestId: "reply-7" }, { kind: "station", stationId: "workers", running: STATION_CLOSURE })
    const preRenameId = `msg-req-${createHash("sha256")
      .update(JSON.stringify([id, { kind: "context", contextId: "workers" }, "reply-7"])).digest("hex")}`
    expect(sessionRecord(world, id)!.mail!.messages.map((message) => message.id)).toEqual([preRenameId])
  })

  test("a conditional send checks input revision in the writer and an exact retry survives an advance", async () => {
    const world = await openWorld()
    const id = await spawn(world)
    const author = { kind: "station", stationId: "workers", running: STATION_CLOSURE } as const
    const input = { id, delivery: "queue" as const, when: "now" as const, body: "Fallback", requestId: "fallback-1", expectedInputRevision: 0 }
    await world.host.mail.send(input, author)
    await world.host.mail.send({ id, delivery: "queue", when: "now", body: "Human answer", requestId: "answer-1", advanceInputRevision: true }, author)
    expect(sessionRecord(world, id)!.inputRevision).toBe(2)
    expect(wireSession(world, id)!.inputRevision).toBe(2)
    await world.host.mail.send(input, author)
    expect(sessionRecord(world, id)!.mail!.messages).toHaveLength(2)
    await expect(world.host.mail.send({ ...input, body: "Changed" }, author)).rejects.toThrow("changed on retry")
    await expect(world.host.mail.send({ id, delivery: "queue", when: "now", body: "Late", requestId: "fallback-2", expectedInputRevision: 0 }, author)).rejects.toThrow("input revision changed")
  })

  test("user mail advances input revision before a fallback can commit, and exact retry advances once", async () => {
    const world = await openWorld()
    const id = await spawn(world)
    const userInput = { id, delivery: "queue" as const, when: "now" as const, body: "Please change course", requestId: "user-input-1" }
    await world.host.mail.send(userInput, asUser)
    expect(sessionRecord(world, id)!.inputRevision).toBe(1)
    await expect(world.host.mail.send({
      id, delivery: "queue", when: "now", body: "Stale fallback", requestId: "fallback-after-user", expectedInputRevision: 0,
    }, { kind: "station", stationId: "workers", running: STATION_CLOSURE })).rejects.toThrow("input revision changed")
    await world.host.mail.send(userInput, asUser)
    expect(sessionRecord(world, id)!.inputRevision).toBe(1)
    expect(sessionRecord(world, id)!.mail!.messages).toHaveLength(1)
  })

  test("another agent's mail invalidates a conditional default; user-addressed mail does not", async () => {
    const world = await openWorld()
    const id = await spawn(world)
    const agent = { kind: "agent", sessionId: "another-session" } as const
    await world.host.mail.send({ requestId: nextKey(), id, delivery: "queue", when: "now", body: "For the person", to: "user" }, agent)
    expect(sessionRecord(world, id)!.inputRevision ?? 0).toBe(0)
    await world.host.mail.send({ id, delivery: "queue", when: "now", body: "A new turn", requestId: "agent-turn" }, agent)
    expect(sessionRecord(world, id)!.inputRevision).toBe(1)
    await world.host.mail.send({ id, delivery: "queue", when: "now", body: "A new turn", requestId: "agent-turn" }, agent)
    expect(sessionRecord(world, id)!.inputRevision).toBe(1)
    await expect(world.host.mail.send({ requestId: nextKey(),
      id, delivery: "queue", when: "now", body: "Old default", expectedInputRevision: 0,
    }, { kind: "station", stationId: "workers", running: STATION_CLOSURE })).rejects.toThrow("input revision changed")
  })

  test("only a trusted station may mark a human answer delivery", async () => {
    const world = await openWorld()
    const id = await spawn(world)
    await expect(world.host.mail.send({ requestId: nextKey(), id, delivery: "queue", when: "now", body: "forged", advanceInputRevision: true },
      { kind: "agent", sessionId: id })).rejects.toThrow("Only trusted station code")
    await expect(world.host.mail.send({ requestId: nextKey(), id, delivery: "queue", when: "now", body: "forged", advanceInputRevision: true },
      asUser)).rejects.toThrow("Only trusted station code")
    expect(sessionRecord(world, id)!.mail).toBeUndefined()
    expect(sessionRecord(world, id)!.inputRevision ?? 0).toBe(0)
  })

  test("the author is stamped at the boundary — a body cannot forge one", async () => {
    const world = await openWorld()
    const id = await spawn(world)

    await expect(
      world.host.mail.send(
        { id, delivery: "queue", body: "as someone else", from: { kind: "user" } } as never,
        { kind: "agent", sessionId: "sess-other" },
      ),
    ).rejects.toThrow('sessions.send does not know the key "from".')

    await world.host.mail.send({ requestId: nextKey(), id, delivery: "queue", when: "now", body: "honest" }, {
      kind: "agent",
      sessionId: "sess-other",
    })
    expect(sessionRecord(world, id)!.mail!.messages[0]!.from).toEqual({
      kind: "agent",
      sessionId: "sess-other",
    })
  })

  test("a station speaks in its own voice through the handle's verb", async () => {
    const world = await openWorld()
    const id = await spawn(world)

    await world.host.verbsFor("planner").send({ requestId: nextKey(), id, delivery: "queue", when: "now", body: "from a station" }, STATION_CLOSURE)

    expect(sessionRecord(world, id)!.mail!.messages[0]!.from).toEqual({
      kind: "station",
      stationId: "planner",
    })
  })

  test("mail to a resting session revives it after the message lands", async () => {
    const world = await openWorld()
    const id = await spawn(world)
    world.living.clear()
    await world.host.pollOnce()
    expect(sessionRecord(world, id)!.alive).toBe(false)
    const terminalSessionId = sessionRecord(world, id)!.terminalSessionId

    await world.host.mail.send({ requestId: nextKey(), id, delivery: "queue", when: "now", body: "wake up and read this" }, asUser)
    await world.host.mailDelivery.settled()

    const session = sessionRecord(world, id)!
    expect(session.alive).toBe(true)
    expect(session.terminalSessionId).not.toBe(terminalSessionId)
    expect(session.mail!.messages).toHaveLength(1)
    expect(world.living).toEqual(new Set([session.terminalSessionId!]))
  })

  test("mail wakes a resting conversation through its custody, to continue any turn the daemon interrupted", async () => {
    const world = await openWorld()
    const id = await spawn(world)
    world.living.clear()
    await world.host.pollOnce()
    await becomeConversation(world, id, { status: "exited", revision: 0 }, false)
    const wakes: Array<{ id: string; then: string; bodies: string[] }> = []
    const spoken: Array<{ id: string; message: string }> = []
    world.host.wireConversations({
      revive: async (recipientId: string, options: { then: string }) => {
        wakes.push({
          id: recipientId,
          then: options.then,
          bodies: sessionRecord(world, recipientId)!.mail!.messages.map(
            ({ body }) => body,
          ),
        })
      },
      deliverMail: async (recipientId: string, message: string) => {
        spoken.push({ id: recipientId, message })
      },
    } as never)

    await world.host.mail.send({ requestId: nextKey(), id, delivery: "queue", when: "now", body: "resume this" }, asUser)
    await world.host.mailDelivery.settled()

    expect(wakes).toEqual([{ id, then: "continue", bodies: ["resume this"] }])
    expect(spoken).toHaveLength(1)
    expect(spoken[0]!.id).toBe(id)
    expect(spoken[0]!.message).toContain("resume this")
    expect(spoken[0]!.message).toContain("from the user")
  })

  test("mail waits for a resting configured conversation's program to be hosted, saying so once, then wakes it, with the daemon's release standing until then", async () => {
    const reported: string[] = []
    const world = await openWorld(reported)
    const id = await spawn(world)
    world.living.clear()
    await world.host.pollOnce()
    await becomeConversation(world, id, { status: "exited", revision: 0 }, false)
    await world.writer.write((document) => ({
      ...document,
      stations: document.stations.map((station) => ({
        ...station,
        sessions: station.sessions.map((session) => {
          if (session.id !== id || session.run?.kind !== "conversation") return session
          const { sessionFile: _file, ...run } = session.run
          return { ...session, launch: { kind: "configured-agent" as const }, run: { ...run, stateDir: `/state/conversations/${id}`, rest: { kind: "released" as const } } }
        }),
      })),
    }))
    let hosted: readonly { id: string }[] = []
    world.host.wireHosting({ ...hostingWith(() => []), agentPrograms: () => hosted as never })
    const wakes: string[] = []
    const spoken: string[] = []
    world.host.wireConversations({
      revive: async (recipientId: string, options: { program?: { id: string } }) => {
        if (options.program?.id !== "pi") throw new Error(`The program "pi" for "${recipientId}": configured program unavailable; restore its station/adapter to resume.`)
        wakes.push(recipientId)
      },
      deliverMail: async (_recipientId: string, message: string) => { spoken.push(message); return { spoken: Promise.resolve() } },
    } as never)

    await world.host.mail.send({ requestId: nextKey(), id, delivery: "queue", when: "now", body: "the brief" }, asUser)
    await world.host.mailDelivery.settled()
    expect(wakes).toEqual([])
    expect(spoken).toEqual([])
    const resting = sessionRecord(world, id)!
    expect(resting.alive).toBe(false)
    expect(resting.run?.kind === "conversation" && resting.run.rest.kind).toBe("released")
    for (const title of ["one", "two"]) {
      await world.writer.write((document) => ({
        ...document,
        stations: document.stations.map((station) => station.id === "workers" ? { ...station, title } : station),
      }))
      await world.host.mailDelivery.settled()
    }
    expect(wakes).toEqual([])
    expect(reported.filter((line) => line.includes(`mail could not be delivered to "${id}"`) && line.includes("configured program unavailable"))).toHaveLength(1)

    hosted = [{ id: "pi" }]
    await world.writer.write((document) => ({
      ...document,
      stations: document.stations.map((station) => station.id === "workers" ? { ...station, title: "Workers, hosted" } : station),
    }))
    await world.host.mailDelivery.settled()

    expect(wakes).toEqual([id])
    expect(spoken).toHaveLength(1)
    expect(spoken[0]).toContain("the brief")
  })

  test("mail wakes a resting raw-launch conversation with no program hosted, as its revive needs none", async () => {
    const world = await openWorld()
    const id = await spawn(world)
    world.living.clear()
    await world.host.pollOnce()
    await becomeConversation(world, id, { status: "exited", revision: 0 }, false)
    world.host.wireHosting({ ...hostingWith(() => []), agentPrograms: () => [] })
    const wakes: string[] = []
    const spoken: string[] = []
    world.host.wireConversations({
      revive: async (recipientId: string) => { wakes.push(recipientId) },
      deliverMail: async (_recipientId: string, message: string) => { spoken.push(message); return { spoken: Promise.resolve() } },
    } as never)

    await world.host.mail.send({ requestId: nextKey(), id, delivery: "queue", when: "now", body: "the brief" }, asUser)
    await world.host.mailDelivery.settled()
    expect(wakes).toEqual([id])
    expect(spoken).toHaveLength(1)
  })

  test("mail to a conversation that never stopped is spoken into it", async () => {
    const world = await openWorld()
    const id = await spawn(world)
    await becomeConversation(world, id, { status: "idle", revision: 4 })
    const revives: string[] = []
    const spoken: string[] = []
    world.host.wireConversations({
      revive: async (recipientId: string) => { revives.push(recipientId) },
      deliverMail: async (_id: string, message: string) => { spoken.push(message); return { spoken: Promise.resolve() } },
    } as never)

    await world.host.mail.send({ requestId: nextKey(), id, delivery: "queue", when: "now", body: "start wave 0" }, {
      kind: "agent",
      sessionId: "sess-supervisor",
    })
    await world.host.mailDelivery.settled()

    expect(revives).toEqual([])
    expect(spoken).toHaveLength(1)
    expect(spoken[0]).toContain("start wave 0")
    expect(spoken[0]).toContain("from session sess-supervisor")
  })

  test("a conversation keeps the newest tail of the mail already spoken into it, and all mail not yet spoken", async () => {
    const world = await openWorld()
    const id = await spawn(world)
    await becomeConversation(world, id, { status: "idle", revision: 4 })
    let speaking = Promise.resolve()
    world.host.wireConversations({
      revive: async () => {},
      deliverMail: async () => ({ spoken: speaking }),
    } as never)

    for (let index = 1; index <= MAIL_TAIL.messages + 4; index += 1) {
      await world.host.mail.send({ requestId: nextKey(), id, delivery: "queue", when: "now", body: `note ${index}` }, asUser)
      await world.host.mailDelivery.settled()
    }
    const held = Promise.withResolvers<void>()
    speaking = held.promise
    await world.host.mail.send({ requestId: nextKey(), id, delivery: "queue", when: "now", body: "not yet spoken" }, asUser)

    const mail = sessionRecord(world, id)!.mail!
    expect(mail.spoken).toBe(MAIL_TAIL.messages + 4)
    expect(mail.revision).toBe(MAIL_TAIL.messages + 5)
    expect(mail.messages.map((message) => message.body)).toEqual([
      ...Array.from({ length: MAIL_TAIL.messages }, (_, index) => `note ${index + 5}`),
      "not yet spoken",
    ])
    held.resolve()
    await world.host.mailDelivery.settled()
  })

  test("a send names its idempotency key: one without a requestId is refused", async () => {
    const world = await openWorld()
    const id = await spawn(world)
    await expect(world.host.mail.send({ id, delivery: "queue", when: "now", body: "no key" } as never, asUser)).rejects.toThrow("requestId must be a non-empty string")
    expect(sessionRecord(world, id)!.mail).toBeUndefined()
  })

  test("a send repeated under its key is a no-op that answers as the first did, even after the tail let the first go", async () => {
    const world = await openWorld()
    const id = await spawn(world)
    await becomeConversation(world, id, { status: "idle", revision: 4 })
    world.host.wireConversations({ revive: async () => {}, deliverMail: async () => ({ spoken: Promise.resolve() }) } as never)
    const station = { kind: "station" as const, stationId: "workers", running: STATION_CLOSURE }
    const first = await world.host.mail.send({ id, delivery: "queue", when: "now", body: "Your watch is met.", requestId: "watch-claim-1" }, station)
    await world.host.mailDelivery.settled()
    for (let index = 1; index <= MAIL_TAIL.messages + 2; index += 1) {
      await world.host.mail.send({ id, delivery: "queue", when: "now", body: `note ${index}`, requestId: `note-${index}` }, asUser)
      await world.host.mailDelivery.settled()
    }
    expect(sessionRecord(world, id)!.mail!.messages.map((message) => message.body)).not.toContain("Your watch is met.")
    const before = sessionRecord(world, id)!.mail!.revision
    expect(await world.host.mail.send({ id, delivery: "queue", when: "now", body: "Your watch is met.", requestId: "watch-claim-1" }, station)).toEqual(first)
    expect(sessionRecord(world, id)!.mail!.revision).toBe(before)
  })

  test("a key reused with other words is refused after the tail let the first go, as it is while the first stands", async () => {
    const world = await openWorld()
    const id = await spawn(world)
    await becomeConversation(world, id, { status: "idle", revision: 4 })
    world.host.wireConversations({ revive: async () => {}, deliverMail: async () => ({ spoken: Promise.resolve() }) } as never)
    const agent = { kind: "agent" as const, sessionId: "session-peer" }
    await world.host.mail.send({ id, delivery: "queue", when: "now", body: "First status.", requestId: "status" }, agent)
    await world.host.mailDelivery.settled()
    await expect(world.host.mail.send({ id, delivery: "queue", when: "now", body: "Second status.", requestId: "status" }, agent)).rejects.toThrow("The sessions.send request changed on retry.")
    for (let index = 1; index <= MAIL_TAIL.messages + 2; index += 1) {
      await world.host.mail.send({ id, delivery: "queue", when: "now", body: `note ${index}`, requestId: `note-${index}` }, asUser)
      await world.host.mailDelivery.settled()
    }
    expect(sessionRecord(world, id)!.mail!.messages.map((message) => message.body)).not.toContain("First status.")
    await expect(world.host.mail.send({ id, delivery: "queue", when: "now", body: "Second status.", requestId: "status" }, agent)).rejects.toThrow("The sessions.send request changed on retry.")
  })

  test("a station's retry from another run is the same mail after the tail let the first go", async () => {
    const world = await openWorld()
    const id = await spawn(world)
    await becomeConversation(world, id, { status: "idle", revision: 4 })
    world.host.wireConversations({ revive: async () => {}, deliverMail: async () => ({ spoken: Promise.resolve() }) } as never)
    const input = { id, delivery: "queue" as const, when: "now" as const, body: "Your Worker failed to launch.", requestId: "launch-failure-1" }
    const pressed = { kind: "action", action: "reply", caller: { kind: "agent", sessionId: "sess-a", callsign: "called-a", stationId: "workers", refs: [] }, tags: ["answer"] } as const
    const first = await world.host.verbsFor("workers").send(input, pressed)
    await world.host.mailDelivery.settled()
    for (let index = 1; index <= MAIL_TAIL.messages + 2; index += 1) {
      await world.host.mail.send({ id, delivery: "queue", when: "now", body: `note ${index}`, requestId: `note-${index}` }, asUser)
      await world.host.mailDelivery.settled()
    }
    expect(sessionRecord(world, id)!.mail!.messages.map((message) => message.body)).not.toContain(input.body)
    const before = sessionRecord(world, id)!.mail!.revision

    expect(await world.host.verbsFor("workers").send(input, STATION_CLOSURE)).toEqual(first)
    expect(sessionRecord(world, id)!.mail!.revision).toBe(before)
    await expect(world.host.verbsFor("workers").send({ ...input, body: "Something else" }, STATION_CLOSURE)).rejects.toThrow("changed on retry")
  })

  test("a session's own note to the person is not spoken back to it", async () => {
    const world = await openWorld()
    const id = await spawn(world)
    await becomeConversation(world, id, { status: "idle", revision: 4 })
    const spoken: string[] = []
    world.host.wireConversations({
      revive: async () => {},
      deliverMail: async (_id: string, message: string) => { spoken.push(message); return { spoken: Promise.resolve() } },
    } as never)

    await world.host.mail.send({ requestId: nextKey(), id, delivery: "queue", when: "now", body: "a note for you", to: "user" }, {
      kind: "agent",
      sessionId: id,
    })
    await world.host.mailDelivery.settled()

    expect(sessionRecord(world, id)!.mail!.messages).toHaveLength(1)
    expect(spoken).toEqual([])

    await world.host.mail.send({ requestId: nextKey(), id, delivery: "queue", when: "now", body: "from outside" }, asUser)
    await world.host.mailDelivery.settled()
    expect(spoken).toHaveLength(1)
    expect(spoken[0]).not.toContain("a note for you")
    expect(spoken[0]).toContain("from outside")
  })

  test("mail a station's action sends to the agent that invoked it is spoken into that agent", async () => {
    const world = await openWorld()
    const id = await spawn(world)
    await becomeConversation(world, id, { status: "idle", revision: 4 })
    const spoken: string[] = []
    world.host.wireConversations({
      revive: async () => {},
      deliverMail: async (_id: string, message: string) => { spoken.push(message); return { spoken: Promise.resolve() } },
    } as never)

    await world.host.verbsFor("workers").send(
      { requestId: nextKey(), id, delivery: "queue", when: "now", body: "Worker delegation failed before it started." },
      { kind: "action", action: "delegate", caller: { kind: "agent", sessionId: id, callsign: `called-${id}`, stationId: "workers", refs: [] }, tags: ["launch-failure"] },
    )
    await world.host.mailDelivery.settled()

    expect(spoken).toHaveLength(1)
    expect(spoken[0]).toContain("Worker delegation failed before it started.")
  })

  test("two arrivals held separately and spoken in one batch persist spoken through the second", async () => {
    const world = await openWorld()
    const id = await spawn(world)
    await becomeConversation(world, id, { status: "idle", revision: 4 })
    const handed: Array<ReturnType<typeof Promise.withResolvers<void>>> = []
    world.host.wireConversations({
      revive: async () => {},
      deliverMail: async () => {
        const held = Promise.withResolvers<void>()
        handed.push(held)
        return { spoken: held.promise }
      },
    } as never)

    await world.host.mail.send({ requestId: nextKey(), id, delivery: "queue", when: "now", body: "first arrival" }, asUser)
    await world.host.mailDelivery.settled()
    await world.host.mail.send({ requestId: nextKey(), id, delivery: "queue", when: "now", body: "second arrival" }, asUser)
    await world.host.mailDelivery.settled()
    expect(handed).toHaveLength(2)
    expect(sessionRecord(world, id)!.mail!.spoken).toBe(0)
    for (const held of handed) held.resolve()
    await Promise.resolve()
    await world.host.mailDelivery.settled()
    expect(sessionRecord(world, id)!.mail!.spoken).toBe(2)
  })

  test("held mail the conversation drops is delivered again, and once spoken is not delivered a third time", async () => {
    const world = await openWorld()
    const id = await spawn(world)
    await becomeConversation(world, id, { status: "idle", revision: 4 })
    const handed: Array<ReturnType<typeof Promise.withResolvers<void>>> = []
    const spoken: string[] = []
    world.host.wireConversations({
      revive: async () => {},
      deliverMail: async (_id: string, message: string) => {
        spoken.push(message)
        const held = Promise.withResolvers<void>()
        handed.push(held)
        return { spoken: held.promise }
      },
    } as never)

    await world.host.mail.send({ requestId: nextKey(), id, delivery: "queue", when: "now", body: "your lane failed" }, asUser)
    await world.host.mailDelivery.settled()
    expect(sessionRecord(world, id)!.mail!.spoken).toBe(0)
    handed[0]!.reject(new MailPutToRest())
    await Promise.resolve()
    await world.host.mailDelivery.settled()
    handed[1]!.resolve()
    await Promise.resolve()
    await world.host.mailDelivery.settled()
    expect(sessionRecord(world, id)!.mail!.spoken).toBe(1)
    await becomeConversation(world, id, { status: "idle", revision: 5 })
    await world.host.mailDelivery.settled()

    expect(spoken).toHaveLength(2)
    expect(spoken.every((message) => message.includes("your lane failed"))).toBe(true)
  })

  test("mail the agent read from its own mailbox counts as heard, so dropping the held copy wakes nothing", async () => {
    const world = await openWorld()
    const id = await spawn(world)
    await becomeConversation(world, id, { status: "idle", revision: 4 })
    const handed: Array<ReturnType<typeof Promise.withResolvers<void>>> = []
    const revives: string[] = []
    world.host.wireConversations({
      revive: async (recipientId: string) => { revives.push(recipientId) },
      deliverMail: async () => {
        const held = Promise.withResolvers<void>()
        handed.push(held)
        return { spoken: held.promise }
      },
    } as never)

    await world.host.mail.send({ requestId: nextKey(), id, delivery: "queue", when: "now", body: "stop" }, asUser)
    await world.host.mailDelivery.settled()
    await world.host.mail.messages({}, { kind: "agent", sessionId: id })
    await becomeConversation(world, id, { status: "exited", revision: 5 }, false)
    handed[0]!.reject(new Error("The mail was not spoken because its agent program exited."))
    await Promise.resolve()
    await world.host.mailDelivery.settled()

    expect(handed).toHaveLength(1)
    expect(revives).toEqual([])
    expect(sessionRecord(world, id)!.mail!.spoken).toBe(1)
  })

  test("a station reading a session's mailbox is not the agent hearing it", async () => {
    const world = await openWorld()
    const id = await spawn(world)
    await becomeConversation(world, id, { status: "idle", revision: 4 })
    const handed: Array<ReturnType<typeof Promise.withResolvers<void>>> = []
    world.host.wireConversations({
      revive: async () => {},
      deliverMail: async () => {
        const held = Promise.withResolvers<void>()
        handed.push(held)
        return { spoken: held.promise }
      },
    } as never)

    await world.host.mail.send({ requestId: nextKey(), id, delivery: "queue", when: "now", body: "your lane failed" }, asUser)
    await world.host.mailDelivery.settled()
    await world.host.verbsFor("workers").messages({ id })
    handed[0]!.reject(new MailPutToRest())
    await Promise.resolve()
    await world.host.mailDelivery.settled()

    expect(handed).toHaveLength(2)
    expect(sessionRecord(world, id)!.mail!.spoken).toBe(0)
  })

  test("mail spoken before a restart is not delivered again by the next daemon", async () => {
    const world = await openWorld()
    const id = await spawn(world)
    await becomeConversation(world, id, { status: "idle", revision: 4 })
    world.host.wireConversations({
      revive: async () => {},
      deliverMail: async () => ({ spoken: Promise.resolve() }),
    } as never)
    await world.host.mail.send({ requestId: nextKey(), id, delivery: "queue", when: "now", body: "already heard" }, asUser)
    await Promise.resolve()
    await world.host.mailDelivery.settled()
    expect(sessionRecord(world, id)!.mail!.spoken).toBe(1)

    const afterRestart: string[] = []
    const next = createMailDelivery({
      scope: runtime.scope("services"),
      writer: world.writer,
      machineId: sessionRecord(world, id)!.machine,
      timers: fakeTimers().timers,
      now: () => MAIL_CLOCK_AT,
      note: () => {},
      warn: () => {},
      port: {
        markBusyStuck: () => {},
        readinessOf: () => MAIL_READY,
        revive: async () => {},
        deliverMail: async (_id, message) => {
          afterRestart.push(message)
          return { spoken: Promise.resolve() }
        },
      },
    })
    next.start()
    await next.settled()

    expect(afterRestart).toEqual([])
  })

  test("mail handed over but never spoken before a restart is delivered by the next daemon", async () => {
    const world = await openWorld()
    const id = await spawn(world)
    await becomeConversation(world, id, { status: "idle", revision: 4 })
    world.host.wireConversations({
      revive: async () => {},
      deliverMail: async () => ({ spoken: new Promise<void>(() => {}) }),
    } as never)
    await world.host.mail.send({ requestId: nextKey(), id, delivery: "queue", when: "now", body: "held when the daemon stopped" }, asUser)
    await world.host.mailDelivery.settled()
    expect(sessionRecord(world, id)!.mail!.spoken).toBe(0)

    const afterRestart: string[] = []
    const next = createMailDelivery({
      scope: runtime.scope("services"),
      writer: world.writer,
      machineId: sessionRecord(world, id)!.machine,
      timers: fakeTimers().timers,
      now: () => MAIL_CLOCK_AT,
      note: () => {},
      warn: () => {},
      port: {
        markBusyStuck: () => {},
        readinessOf: () => MAIL_READY,
        revive: async () => {},
        deliverMail: async (_id, message) => {
          afterRestart.push(message)
          return { spoken: Promise.resolve() }
        },
      },
    })
    next.start()
    await next.settled()

    expect(afterRestart).toHaveLength(1)
    expect(afterRestart[0]).toContain("held when the daemon stopped")
  })

  test("mail owed to a resting conversation at boot waits for conversations to attach, then is delivered without a refusal", async () => {
    const world = await openWorld()
    const id = await spawn(world)
    await becomeConversation(world, id, { status: "exited", revision: 4 }, false)
    await world.host.mail.send({ requestId: nextKey(), id, delivery: "queue", when: "now", body: "owed at boot" }, asUser)
    await world.host.mailDelivery.settled()

    const reports: string[] = []
    const delivered: string[] = []
    const revived: string[] = []
    const booted = createSessionHost({ launchEnvironment: TEST_LAUNCH_ENVIRONMENT,
      randomId: TEST_IDS,
      scope: runtime.scope("services"),
      writer: world.writer,
      socketPath: "/tmp/test-tend-mail-boot.sock",
      clock: { now: () => MAIL_CLOCK_AT, ...fakeTimers().timers },
      report: (message) => { reports.push(message) },
    })
    booted.registerAdapter("workers", world.terminal)
    booted.wireHosting(hostingWith(() => []))
    await booted.mailDelivery.settled()
    expect(reports).toEqual([])
    expect(delivered).toEqual([])

    booted.wireConversations({
      revive: async (revivedId: string) => { revived.push(revivedId) },
      deliverMail: async (_id: string, message: string) => {
        delivered.push(message)
        return { spoken: Promise.resolve() }
      },
    } as never)
    await booted.mailDelivery.settled()

    expect(reports).toEqual([])
    expect(revived).toEqual([id])
    expect(delivered).toHaveLength(1)
    expect(delivered[0]).toContain("owed at boot")
  })

  test("concurrent mail shares one wake of a resting session", async () => {
    const world = await openWorld()
    const id = await spawn(world)
    world.living.clear()
    await world.host.pollOnce()

    await Promise.all([
      world.host.mail.send({ requestId: nextKey(), id, delivery: "queue", when: "now", body: "one" }, asUser),
      world.host.mail.send({ requestId: nextKey(), id, delivery: "queue", when: "now", body: "two" }, asUser),
    ])
    await world.host.mailDelivery.settled()

    const session = sessionRecord(world, id)!
    expect(session.alive).toBe(true)
    expect(session.mail!.messages.map(({ body }) => body)).toEqual([
      "one",
      "two",
    ])
    expect(world.living).toEqual(new Set([session.terminalSessionId!]))
  })

  test("a failed wake keeps the message durable and does not refuse the send", async () => {
    const world = await openWorld()
    const id = await spawn(world)
    world.living.clear()
    await world.host.pollOnce()
    world.terminal.spawn = () =>
      fakeTerminalSpawn(Promise.reject(new Error("wake failed")))

    await world.host.mail.send({ requestId: nextKey(), id, delivery: "queue", when: "now", body: "keep this" }, asUser)
    await world.host.mailDelivery.settled()

    const session = sessionRecord(world, id)!
    expect(session.alive).toBe(false)
    expect(session.mail!.messages.map(({ body }) => body)).toEqual([
      "keep this",
    ])

    world.terminal.spawn = fakeTerminal().terminal.spawn
    await world.host.mail.send({ requestId: nextKey(), id, delivery: "queue", when: "now", body: "and this" }, asUser)
    await world.host.mailDelivery.settled()
    expect(sessionRecord(world, id)!.alive).toBe(true)
  })

  type StartPlan = { readonly stands: (wake: number) => boolean; readonly failsBeforeWriting: boolean; readonly onHearing: "stays" | "exits" | "exits-unspoken" }
  const failingStarts = async (world: World, id: string, plan: StartPlan) => {
    world.living.clear()
    await world.host.pollOnce()
    await becomeConversation(world, id, { status: "exited", revision: 0 }, false)
    const mapRun = (map: (run: ConversationRunRecord) => ConversationRunRecord, alive: boolean) => world.writer.write((document) => ({
      ...document,
      stations: document.stations.map((station) => ({
        ...station,
        sessions: station.sessions.map((session) => session.id === id ? mapConversationRun({ ...session, alive }, map) : session),
      })),
    }))
    const reason = "The conversation's transcript could not be read; the session did not start."
    const wakes: string[] = []
    const spoken: string[] = []
    const stand = () => mapRun((run) => ({ ...run, rest: { kind: "none" }, summary: { ...run.summary, status: "idle", epoch: run.summary.epoch + 1 } }), true)
    world.host.wireConversations({
      revive: async (recipientId: string) => {
        wakes.push(recipientId)
        const stands = plan.stands(wakes.length)
        if (plan.failsBeforeWriting && !stands) throw new Error(reason)
        await mapRun((run) => ({ ...run, rest: { kind: "none" }, summary: { ...run.summary, status: "idle", epoch: run.summary.epoch + 1 } }), true)
        if (stands) return
        await mapRun((run) => ({ ...run, rest: { kind: "failed-start", reason }, summary: { ...run.summary, status: "exited" } }), false)
        throw new Error(reason)
      },
      deliverMail: async (_recipientId: string, message: string) => {
        spoken.push(message)
        if (plan.onHearing === "stays") return { spoken: Promise.resolve() }
        await mapRun((run) => ({ ...run, rest: { kind: "released" }, summary: { ...run.summary, status: "exited" } }), false)
        if (plan.onHearing === "exits") return { spoken: Promise.resolve() }
        return { spoken: Promise.reject(new Error("The program exited before the mail was spoken.")) }
      },
    } as never)
    const fired = new Set<unknown>()
    const wakeTimers = () => world.scheduled.filter((entry) => !entry.cleared && !fired.has(entry) && RIDE_OUT_LADDER_MS.includes(entry.delayMs))
    const slowWakes = () => world.scheduled.filter((entry) => !entry.cleared && !fired.has(entry) && entry.delayMs === MAIL_WAKE_SLOW_MS)
    const fireNextSlow = async (): Promise<boolean> => {
      const [entry] = slowWakes()
      if (entry === undefined) return false
      fired.add(entry)
      entry.callback()
      await world.host.mailDelivery.settled()
      return true
    }
    const fireNextWake = async (): Promise<number> => {
      const [entry] = wakeTimers()
      if (entry === undefined) return 0
      fired.add(entry)
      entry.callback()
      await world.host.mailDelivery.settled()
      return entry.delayMs
    }
    const touch = async () => {
      for (const subtitle of ["one", "two", "three"]) {
        await world.writer.write((document) => ({
          ...document,
          stations: document.stations.map((station) => ({
            ...station,
            sessions: station.sessions.map((session) => session.id === id ? { ...session, subtitle } : session),
          })),
        }))
        await world.host.mailDelivery.settled()
      }
    }
    const failOutside = () => mapRun((run) => ({ ...run, rest: { kind: "failed-start", reason }, summary: { ...run.summary, status: "exited" } }), false)
    const remove = async () => {
      await world.writer.write((document) => ({
        ...document,
        stations: document.stations.map((station) => ({ ...station, sessions: station.sessions.filter((session) => session.id !== id) })),
      }))
      await world.host.mailDelivery.settled()
    }
    return { wakes, spoken, stand, fireNextWake, wakeTimers, slowWakes, fireNextSlow, touch, failOutside, remove, reason }
  }
  const standsAt = (wake: number): StartPlan => ({ stands: (at) => at === wake, failsBeforeWriting: false, onHearing: "stays" })
  const neverStands: StartPlan = { stands: () => false, failsBeforeWriting: false, onHearing: "stays" }

  test("a start that fails once is tried again after a second, and the mail is spoken when it stands; record changes in between wake nothing (fern-lynx, 2026-10-17)", async () => {
    const world = await openWorld()
    const id = await spawn(world)
    const starts = await failingStarts(world, id, standsAt(2))

    await world.host.mail.send({ requestId: nextKey(), id, delivery: "queue", when: "now", body: "read this" }, asUser)
    await world.host.mailDelivery.settled()
    await starts.touch()
    expect(starts.wakes).toEqual([id])
    expect(starts.spoken).toEqual([])

    expect(await starts.fireNextWake()).toBe(1_000)
    expect(starts.wakes).toEqual([id, id])
    expect(starts.spoken).toHaveLength(1)
    expect(starts.spoken[0]).toContain("read this")
  })

  test("a start that keeps failing is tried on the 1·2·4·8·15 s ladder, then every five minutes, and a revive that stands from outside takes the mail", async () => {
    const reported: string[] = []
    const world = await openWorld(reported)
    const id = await spawn(world)
    const starts = await failingStarts(world, id, neverStands)

    await world.host.mail.send({ requestId: nextKey(), id, delivery: "queue", when: "now", body: "read this" }, asUser)
    await world.host.mailDelivery.settled()
    const delays: number[] = []
    for (let delay = await starts.fireNextWake(); delay > 0; delay = await starts.fireNextWake()) delays.push(delay)
    expect(delays).toEqual([...RIDE_OUT_LADDER_MS])
    expect(starts.wakes).toHaveLength(FAST_TRIES)
    await starts.touch()
    expect(starts.wakes).toHaveLength(FAST_TRIES)
    expect(starts.wakeTimers()).toEqual([])
    expect(starts.slowWakes()).toHaveLength(1)
    expect(starts.spoken).toEqual([])
    expect(reported.filter((line) => line.includes(`mail could not wake "${id}"`) && line.includes("every 5 minutes"))).toHaveLength(1)

    await starts.stand()
    await world.host.mailDelivery.settled()
    expect(starts.wakes).toHaveLength(FAST_TRIES)
    expect(starts.spoken).toHaveLength(1)
    expect(starts.slowWakes()).toEqual([])
  })

  test("a failed start owed mail across a restart is tried again by the new daemon and spoken when it stands", async () => {
    const world = await openWorld()
    const id = await spawn(world)
    const starts = await failingStarts(world, id, neverStands)
    await world.host.mail.send({ requestId: nextKey(), id, delivery: "queue", when: "now", body: "owed across the install" }, asUser)
    await world.host.mailDelivery.settled()
    for (let delay = await starts.fireNextWake(); delay > 0; delay = await starts.fireNextWake()) continue
    expect(starts.wakes).toHaveLength(FAST_TRIES)

    const revived: string[] = []
    const delivered: string[] = []
    const { timers, scheduled } = fakeTimers()
    const booted = createSessionHost({ launchEnvironment: TEST_LAUNCH_ENVIRONMENT,
      randomId: TEST_IDS,
      scope: runtime.scope("services"),
      writer: world.writer,
      socketPath: "/tmp/test-tend-mail-restart.sock",
      clock: { now: () => MAIL_CLOCK_AT, ...timers },
      report: () => {},
    })
    booted.registerAdapter("workers", world.terminal)
    booted.wireHosting(hostingWith(() => []))
    booted.wireConversations({
      revive: async (revivedId: string) => {
        revived.push(revivedId)
        if (revived.length === 1) {
          await starts.failOutside()
          throw new Error(starts.reason)
        }
        await starts.stand()
      },
      deliverMail: async (_id: string, message: string) => {
        delivered.push(message)
        return { spoken: Promise.resolve() }
      },
    } as never)
    await booted.mailDelivery.settled()
    expect(revived).toEqual([id])
    expect(delivered).toEqual([])

    const [wake] = scheduled.filter((entry) => !entry.cleared && RIDE_OUT_LADDER_MS.includes(entry.delayMs))
    expect(wake!.delayMs).toBe(RIDE_OUT_LADDER_MS[0]!)
    wake!.callback()
    await booted.mailDelivery.settled()
    expect(revived).toEqual([id, id])
    expect(delivered).toHaveLength(1)
    expect(delivered[0]).toContain("owed across the install")
  })

  test("mail that arrives after somebody else's revive failed tries the start once, then climbs the ladder", async () => {
    const world = await openWorld()
    const id = await spawn(world)
    const starts = await failingStarts(world, id, neverStands)
    await starts.failOutside()
    await world.host.mailDelivery.settled()

    await world.host.mail.send({ requestId: nextKey(), id, delivery: "queue", when: "now", body: "after the failed revive" }, asUser)
    await world.host.mailDelivery.settled()
    await starts.touch()
    expect(starts.wakes).toEqual([id])
    expect(starts.wakeTimers().map((entry) => entry.delayMs)).toEqual([RIDE_OUT_LADDER_MS[0]!])
  })

  test("a revive mail made that stood starts the next failed start's ladder from its first rung", async () => {
    const world = await openWorld()
    const id = await spawn(world)
    const starts = await failingStarts(world, id, { stands: (wake) => wake === 2, failsBeforeWriting: false, onHearing: "exits" })
    await world.host.mail.send({ requestId: nextKey(), id, delivery: "queue", when: "now", body: "first" }, asUser)
    await world.host.mailDelivery.settled()
    expect(await starts.fireNextWake()).toBe(RIDE_OUT_LADDER_MS[0]!)
    expect(starts.spoken).toHaveLength(1)

    await world.host.mail.send({ requestId: nextKey(), id, delivery: "queue", when: "now", body: "second" }, asUser)
    await world.host.mailDelivery.settled()
    expect(starts.wakes).toEqual([id, id, id])
    expect(starts.wakeTimers().map((entry) => entry.delayMs)).toEqual([RIDE_OUT_LADDER_MS[0]!])
  })

  test("a revive that fails before it writes anything climbs the same ladder, and after its fast rungs record changes wake nothing", async () => {
    const world = await openWorld()
    const id = await spawn(world)
    const starts = await failingStarts(world, id, { stands: () => false, failsBeforeWriting: true, onHearing: "stays" })
    await world.host.mail.send({ requestId: nextKey(), id, delivery: "queue", when: "now", body: "read this" }, asUser)
    await world.host.mailDelivery.settled()
    const delays: number[] = []
    for (let delay = await starts.fireNextWake(); delay > 0; delay = await starts.fireNextWake()) delays.push(delay)
    expect(delays).toEqual([...RIDE_OUT_LADDER_MS])
    await starts.touch()
    expect(starts.wakes).toHaveLength(FAST_TRIES)
    expect(starts.wakeTimers()).toEqual([])
    expect(starts.slowWakes()).toHaveLength(1)
  })

  const climbsTheLadderOnly = async (plan: StartPlan) => {
    const world = await openWorld()
    const id = await spawn(world)
    const starts = await failingStarts(world, id, plan)
    await world.host.mail.send({ requestId: nextKey(), id, delivery: "queue", when: "now", body: "read this" }, asUser)
    await world.host.mailDelivery.settled()
    await starts.touch()
    expect(starts.wakes).toEqual([id])
    const delays: number[] = []
    for (let delay = await starts.fireNextWake(); delay > 0; delay = await starts.fireNextWake()) {
      delays.push(delay)
      await starts.touch()
      expect(starts.wakes).toHaveLength(delays.length + 1)
    }
    expect(delays).toEqual([...RIDE_OUT_LADDER_MS])
    expect(starts.wakes).toHaveLength(FAST_TRIES)
    await starts.touch()
    expect(starts.wakes).toHaveLength(FAST_TRIES)
    expect(starts.wakeTimers()).toEqual([])
    expect(starts.slowWakes()).toHaveLength(1)
  }

  test("revives that alternate between failing and standing only to exit before the mail is spoken climb the ladder, then slow down", async () => {
    await climbsTheLadderOnly({ stands: (wake) => wake % 2 === 0, failsBeforeWriting: false, onHearing: "exits-unspoken" })
  })

  test("a revive that always stands but exits on hearing the mail, unspoken, climbs the ladder instead of looping", async () => {
    await climbsTheLadderOnly({ stands: () => true, failsBeforeWriting: false, onHearing: "exits-unspoken" })
  })

  const exitsAfterTheDrop = async (unrelatedWriteInWindow: boolean) => {
    const world = await openWorld()
    const id = await spawn(world)
    const starts = await failingStarts(world, id, { stands: () => true, failsBeforeWriting: false, onHearing: "stays" })
    const mapRun = (map: (run: ConversationRunRecord) => ConversationRunRecord, alive: boolean) => world.writer.write((document) => ({
      ...document,
      stations: document.stations.map((station) => ({
        ...station,
        sessions: station.sessions.map((session) => session.id === id ? mapConversationRun({ ...session, alive }, map) : session),
      })),
    }))
    const wakes: string[] = []
    let programUp = false
    let rejectSpoken: ((error: Error) => void) | undefined
    world.host.wireConversations({
      revive: async (recipientId: string) => {
        wakes.push(recipientId)
        await mapRun((run) => ({ ...run, rest: { kind: "none" }, summary: { ...run.summary, status: "idle", epoch: run.summary.epoch + 1 } }), true)
        programUp = true
      },
      deliverMail: async () => {
        if (!programUp) throw new Error("not running")
        return { spoken: new Promise<void>((_resolve, reject) => { rejectSpoken = reject }) }
      },
    } as never)
    await world.host.mail.send({ requestId: nextKey(), id, delivery: "queue", when: "now", body: "read this" }, asUser)
    await world.host.mailDelivery.settled()
    for (let round = 0; round < 20 && wakes.length < 20; round += 1) {
      const reject = rejectSpoken
      rejectSpoken = undefined
      if (reject !== undefined) {
        programUp = false
        reject(new Error("The mail was not spoken because its agent program exited."))
        await Promise.resolve()
        await Promise.resolve()
        if (unrelatedWriteInWindow) {
          await world.writer.write((document) => ({
            ...document,
            stations: document.stations.map((station) => ({
              ...station,
              sessions: station.sessions.map((session) => session.id === id ? { ...session, subtitle: `round ${String(round)}` } : session),
            })),
          }))
          await world.host.mailDelivery.settled()
        }
        await mapRun((run) => ({ ...run, rest: { kind: "released" }, summary: { ...run.summary, status: "exited" } }), false)
        await world.host.mailDelivery.settled()
      }
      await starts.fireNextWake()
    }
    return wakes.length
  }

  test("a program that exits before its mail is spoken, its exit recorded after the drop, is woken no more than the ladder allows", async () => {
    expect(await exitsAfterTheDrop(false)).toBeLessThanOrEqual(FAST_TRIES)
  })

  test("an unrelated write that lands while a dropped delivery's record still says alive does not reset the ladder", async () => {
    expect(await exitsAfterTheDrop(true)).toBeLessThanOrEqual(FAST_TRIES)
  })

  const aliveConversation = async () => {
    const world = await openWorld()
    const id = await spawn(world)
    await becomeConversation(world, id, { status: "idle", revision: 4 })
    const fired = new Set<unknown>()
    const ladder = () => world.scheduled.filter((entry) => !entry.cleared && !fired.has(entry) && RIDE_OUT_LADDER_MS.includes(entry.delayMs))
    const fire = async (entry: Scheduled) => {
      fired.add(entry)
      entry.callback()
      await world.host.mailDelivery.settled()
    }
    return { world, id, ladder, fire }
  }

  test("a live conversation whose held mail keeps being dropped is handed it again only on the ladder, then slowly", async () => {
    const { world, id, ladder, fire } = await aliveConversation()
    const handed: string[] = []
    world.host.wireConversations({
      revive: async () => { throw new Error("a live conversation is never revived") },
      deliverMail: async (_recipientId: string, message: string) => {
        handed.push(message)
        return { spoken: Promise.reject(new Error("The mail was not spoken because the turn carrying it did not start.")) }
      },
    } as never)
    await world.host.mail.send({ requestId: nextKey(), id, delivery: "queue", when: "now", body: "read this" }, asUser)
    await world.host.mailDelivery.settled()
    const delays: number[] = []
    for (let [wake] = ladder(); wake !== undefined; [wake] = ladder()) {
      expect(handed).toHaveLength(delays.length + 1)
      delays.push(wake.delayMs)
      await fire(wake)
    }
    expect(delays).toEqual([...RIDE_OUT_LADDER_MS])
    expect(handed).toHaveLength(FAST_TRIES)
    expect(world.scheduled.filter((entry) => !entry.cleared && entry.delayMs === MAIL_WAKE_SLOW_MS)).toHaveLength(1)
  })

  test("mail held when its conversation is put to rest is no failed wake: it goes again at once and wakes the conversation", async () => {
    const { world, id, ladder } = await aliveConversation()
    const revives: string[] = []
    const handed: string[] = []
    world.host.wireConversations({
      revive: async (recipientId: string) => {
        revives.push(recipientId)
        await becomeConversation(world, id, { status: "idle", revision: 6 })
      },
      deliverMail: async (_recipientId: string, message: string) => {
        handed.push(message)
        if (handed.length > 1) return { spoken: Promise.resolve() }
        await becomeConversation(world, id, { status: "exited", revision: 5 }, false)
        return { spoken: Promise.reject(new MailPutToRest()) }
      },
    } as never)
    await world.host.mail.send({ requestId: nextKey(), id, delivery: "queue", when: "now", body: "read this" }, asUser)
    await world.host.mailDelivery.settled()
    expect(revives).toEqual([id])
    expect(handed).toHaveLength(2)
    expect(ladder()).toEqual([])
    expect(sessionRecord(world, id)!.mail!.spoken).toBe(1)
  })

  test("after the ladder a failing start is tried every five minutes for as long as mail is owed, and the mail is spoken once it stands", async () => {
    const world = await openWorld()
    const id = await spawn(world)
    const starts = await failingStarts(world, id, { stands: (wake) => wake === FAST_TRIES + 3, failsBeforeWriting: false, onHearing: "stays" })
    await world.host.mail.send({ requestId: nextKey(), id, delivery: "queue", when: "now", body: "read this" }, asUser)
    await world.host.mailDelivery.settled()
    for (let delay = await starts.fireNextWake(); delay > 0; delay = await starts.fireNextWake()) continue
    expect(starts.wakes).toHaveLength(FAST_TRIES)
    for (let slow = 1; slow <= 3; slow += 1) {
      expect(starts.slowWakes()).toHaveLength(1)
      await starts.touch()
      expect(starts.wakes).toHaveLength(FAST_TRIES + slow - 1)
      expect(await starts.fireNextSlow()).toBe(true)
      expect(starts.wakes).toHaveLength(FAST_TRIES + slow)
    }
    expect(starts.spoken).toHaveLength(1)
    expect(starts.slowWakes()).toEqual([])
    expect(starts.wakeTimers()).toEqual([])
  })

  test("mail held when its conversation is put to rest after an earlier failed try goes again and wakes it", async () => {
    const { world, id, ladder, fire } = await aliveConversation()
    const revives: string[] = []
    const handed: string[] = []
    let putToRest: (() => void) | undefined
    world.host.wireConversations({
      revive: async (recipientId: string) => {
        revives.push(recipientId)
        await becomeConversation(world, id, { status: "idle", revision: 9 })
      },
      deliverMail: async (_recipientId: string, message: string) => {
        handed.push(message)
        if (handed.length === 1) return { spoken: Promise.reject(new Error("The mail was not spoken because the turn carrying it did not start.")) }
        if (handed.length === 2) return { spoken: new Promise<void>((_resolve, reject) => { putToRest = () => reject(new MailPutToRest()) }) }
        return { spoken: Promise.resolve() }
      },
    } as never)
    await world.host.mail.send({ requestId: nextKey(), id, delivery: "queue", when: "now", body: "read this" }, asUser)
    await world.host.mailDelivery.settled()
    await fire(ladder()[0]!)
    expect(handed).toHaveLength(2)
    await becomeConversation(world, id, { status: "exited", revision: 5 }, false)
    putToRest!()
    await Promise.resolve()
    await world.host.mailDelivery.settled()
    expect(revives).toEqual([id])
    expect(handed).toHaveLength(3)
    expect(sessionRecord(world, id)!.mail!.spoken).toBe(1)
  })

  test("a live conversation that dropped its mail through the whole ladder takes it, and new mail, on the slow rung once it can speak again", async () => {
    const { world, id, ladder, fire } = await aliveConversation()
    const handed: string[] = []
    let canSpeak = false
    world.host.wireConversations({
      revive: async () => { throw new Error("a live conversation is never revived") },
      deliverMail: async (_recipientId: string, message: string) => {
        handed.push(message)
        if (canSpeak) return { spoken: Promise.resolve() }
        return { spoken: Promise.reject(new Error("The mail was not spoken because the turn carrying it did not start.")) }
      },
    } as never)
    await world.host.mail.send({ requestId: nextKey(), id, delivery: "queue", when: "now", body: "read this" }, asUser)
    await world.host.mailDelivery.settled()
    for (let [wake] = ladder(); wake !== undefined; [wake] = ladder()) await fire(wake)
    expect(handed).toHaveLength(FAST_TRIES)
    canSpeak = true
    await world.host.mail.send({ requestId: nextKey(), id, delivery: "queue", when: "now", body: "and this" }, asUser)
    await world.host.mailDelivery.settled()
    const [slow] = world.scheduled.filter((entry) => !entry.cleared && entry.delayMs === MAIL_WAKE_SLOW_MS)
    await fire(slow!)
    expect(handed).toHaveLength(FAST_TRIES + 1)
    expect(handed[FAST_TRIES]).toContain("read this")
    expect(handed[FAST_TRIES]).toContain("and this")
    expect(sessionRecord(world, id)!.mail!.spoken).toBe(2)
  })

  test("a resting conversation is not woken while the batch its last program held is still being let go, so nothing is spoken twice", async () => {
    const { world, id, ladder, fire } = await aliveConversation()
    const handed: string[] = []
    let letGo: (() => void) | undefined
    world.host.wireConversations({
      revive: async () => { await becomeConversation(world, id, { status: "idle", revision: 9 }) },
      deliverMail: async (_recipientId: string, message: string) => {
        handed.push(message)
        if (handed.length === 1) return { spoken: new Promise<void>((_resolve, reject) => { letGo = () => reject(new Error("The mail was not spoken because its agent program exited.")) }) }
        return { spoken: Promise.resolve() }
      },
    } as never)
    await world.host.mail.send({ requestId: nextKey(), id, delivery: "queue", when: "now", body: "first words" }, asUser)
    await world.host.mailDelivery.settled()
    await becomeConversation(world, id, { status: "exited", revision: 5 }, false)
    await world.host.mail.send({ requestId: nextKey(), id, delivery: "queue", when: "now", body: "second words" }, asUser)
    await world.host.mailDelivery.settled()
    expect(handed).toHaveLength(1)
    letGo!()
    await Promise.resolve()
    await world.host.mailDelivery.settled()
    for (let [wake] = ladder(); wake !== undefined && handed.length < 2; [wake] = ladder()) await fire(wake)
    expect(handed).toHaveLength(2)
    expect(handed[1]).toContain("first words")
    expect(handed[1]).toContain("second words")
    expect(handed.join("\n").split("second words")).toHaveLength(2)
  })

  test("mail that waited on its last program's batch goes once that batch is spoken, with no other write to wake it", async () => {
    const { world, id } = await aliveConversation()
    const revives: string[] = []
    const handed: string[] = []
    let speak: (() => void) | undefined
    world.host.wireConversations({
      revive: async (recipientId: string) => { revives.push(recipientId); await becomeConversation(world, id, { status: "idle", revision: 9 }) },
      deliverMail: async (_recipientId: string, message: string) => {
        handed.push(message)
        if (handed.length === 1) return { spoken: new Promise<void>((resolve) => { speak = resolve }) }
        return { spoken: Promise.resolve() }
      },
    } as never)
    await world.host.mail.send({ requestId: nextKey(), id, delivery: "queue", when: "now", body: "first words" }, asUser)
    await world.host.mailDelivery.settled()
    await world.host.mail.messages({}, { kind: "agent", sessionId: id })
    await world.host.mailDelivery.settled()
    await becomeConversation(world, id, { status: "exited", revision: 5 }, false)
    await world.host.mail.send({ requestId: nextKey(), id, delivery: "queue", when: "now", body: "second words" }, asUser)
    await world.host.mailDelivery.settled()
    speak!()
    await Promise.resolve()
    await world.host.mailDelivery.settled()
    expect(revives).toEqual([id])
    expect(handed).toHaveLength(2)
    expect(handed[1]).toContain("second words")
    expect(handed[1]).not.toContain("first words")
  })

  test("a held batch let go while its session is archived keeps what was already spoken, so unarchiving does not say it again", async () => {
    const { world, id } = await aliveConversation()
    const handed: string[] = []
    let letGo: (() => void) | undefined
    world.host.wireConversations({
      revive: async () => { await becomeConversation(world, id, { status: "idle", revision: 9 }) },
      deliverMail: async (_recipientId: string, message: string) => {
        handed.push(message)
        if (handed.length === 2) return { spoken: new Promise<void>((_resolve, reject) => { letGo = () => reject(new MailPutToRest()) }) }
        return { spoken: Promise.resolve() }
      },
    } as never)
    await world.host.mail.send({ requestId: nextKey(), id, delivery: "queue", when: "now", body: "already heard" }, asUser)
    await world.host.mailDelivery.settled()
    expect(sessionRecord(world, id)!.mail!.spoken).toBe(1)
    await world.host.mail.send({ requestId: nextKey(), id, delivery: "queue", when: "now", body: "not yet heard" }, asUser)
    await world.host.mailDelivery.settled()
    expect(handed).toHaveLength(2)
    const record = sessionRecord(world, id)!
    await world.writer.write((document) => ({
      ...document,
      stations: document.stations.map((station) => ({ ...station, sessions: station.sessions.filter((session) => session.id !== id) })),
      archived: [...document.archived, { stationId: "workers", session: { ...record, alive: false } }],
    }))
    letGo!()
    await Promise.resolve()
    await world.host.mailDelivery.settled()
    await world.writer.write((document) => ({
      ...document,
      stations: document.stations.map((station) => station.id === "workers" ? { ...station, sessions: [...station.sessions, document.archived.find((entry) => entry.session.id === id)!.session] } : station),
      archived: document.archived.filter((entry) => entry.session.id !== id),
    }))
    await world.host.mailDelivery.settled()
    expect(handed).toHaveLength(3)
    expect(handed[2]).toContain("not yet heard")
    expect(handed[2]).not.toContain("already heard")
  })

  test("a session deleted while mail waits to wake it leaves no wake behind", async () => {
    const world = await openWorld()
    const id = await spawn(world)
    const starts = await failingStarts(world, id, neverStands)
    await world.host.mail.send({ requestId: nextKey(), id, delivery: "queue", when: "now", body: "read this" }, asUser)
    await world.host.mailDelivery.settled()
    expect(starts.wakeTimers()).toHaveLength(1)

    await starts.remove()
    expect(starts.wakeTimers()).toEqual([])
  })

  test("a 20 KiB body is taken, not refused, and the receiver reads it whole", async () => {
    const world = await openWorld()
    const id = await spawn(world)
    const body = "é".repeat(10 * 1024)

    await world.host.mail.send({ requestId: nextKey(), id, delivery: "queue", when: "now", body }, asUser)
    expect(sessionRecord(world, id)!.mail!.messages.map((message) => message.body)).toEqual([body])
    expect((await world.host.mail.messages({ id }, { kind: "user" })).messages.map((message) => message.body)).toEqual([body])
  })

  test("a full mailbox refuses further speech rather than dropping it", async () => {
    const world = await openWorld()
    const id = await spawn(world)
    await world.writer.write((document) => ({
      ...document,
      stations: document.stations.map((station) => ({
        ...station,
        sessions: station.sessions.map((session) =>
          session.id === id
            ? {
                ...session,
                mail: {
                  revision: MAIL_MAX_MESSAGES,
                  bytes: MAIL_MAX_MESSAGES,
                  spoken: MAIL_MAX_MESSAGES,
                  messages: Array.from(
                    { length: MAIL_MAX_MESSAGES },
                    (_unused, index) => ({
                      id: `msg-${index}`,
                      revision: index + 1,
                      from: { kind: "user" } as const,
                      body: "x",
                      createdAt: "2026-08-12T00:00:00.000Z",
                      when: "now", meta: { delivery: "queue" as const },
                    }),
                  ),
                },
              }
            : session,
        ),
      })),
    }))

    await expect(
      world.host.mail.send({ requestId: nextKey(), id, delivery: "queue", when: "now", body: "one too many" }, asUser),
    ).rejects.toThrow(
      `The mailbox for "${id}" is full at 1000 messages; mail is bounded conversation, not a log.`,
    )
    expect(sessionRecord(world, id)!.mail!.messages).toHaveLength(
      MAIL_MAX_MESSAGES,
    )
  })

  test("a mailbox at its byte bound refuses too", async () => {
    const world = await openWorld()
    const id = await spawn(world)
    await world.writer.write((document) => ({
      ...document,
      stations: document.stations.map((station) => ({
        ...station,
        sessions: station.sessions.map((session) =>
          session.id === id
            ? {
                ...session,
                mail: { revision: 1, bytes: 1024 * 1024, spoken: 1, messages: [] },
              }
            : session,
        ),
      })),
    }))

    await expect(
      world.host.mail.send({ requestId: nextKey(), id, delivery: "queue", when: "now", body: "x" }, asUser),
    ).rejects.toThrow(
      `The mailbox for "${id}" is full at 1 MiB; mail is bounded conversation, not a log.`,
    )
  })

  test("an unknown session and an archived one refuse with their own sentences", async () => {
    const world = await openWorld()
    const id = await spawn(world)
    await world.host.userVerbs().archive(id)

    await expect(
      world.host.mail.send({ requestId: nextKey(), id: "sess-nowhere", delivery: "queue", when: "now", body: "hello" }, asUser),
    ).rejects.toThrow('The session "sess-nowhere" does not exist.')
    await expect(
      world.host.mail.send({ requestId: nextKey(), id, delivery: "queue", when: "now", body: "hello" }, asUser),
    ).rejects.toThrow(
      `The session "${id}" is archived; mail is only delivered to a session on the board.`,
    )
  })
})

describe("a send that reaches only a running turn", () => {
  type Spoken = { id: string; message: string; delivery: string; when: string }

  const laneAt = async (status: ConversationStatus, alive = true, canSteer = true) => {
    const world = await openWorld()
    const { id } = await world.host
      .verbsFor("planner")
      .spawn({ displayName: "Planner lane", launch: { executable: "pi" } })
    await becomeConversation(world, id, { status, revision: 4 }, alive)
    const spoken: Spoken[] = []
    world.host.wireConversations({
      revive: async () => {},
      deliverMail: async (recipientId: string, message: string, delivery: string, when: string) => {
        spoken.push({ id: recipientId, message, delivery, when })
        return { spoken: Promise.resolve() }
      },
      canSteer: () => canSteer,
    } as never)
    return { world, id, spoken }
  }

  const refusalOf = (promise: Promise<unknown>) => promise.then(() => undefined, (error: unknown) => error)

  for (const [status, alive] of [["idle", true], ["waiting", true], ["compacting", true], ["exited", false]] as const) {
    test(`is refused with the turn-not-running code, and writes nothing, to a lane ${alive ? status : "resting"}`, async () => {
      const { world, id, spoken } = await laneAt(status, alive)
      const before = sessionRecord(world, id)!.inputRevision

      const refused = await refusalOf(world.host.verbsFor("backlog").send({ id, body: "a note", delivery: "steer", when: "running", requestId: "note-1" }, STATION_CLOSURE))
      await world.host.mailDelivery.settled()

      expect(isTurnNotRunning(refused)).toBe(true)
      expect(refused).toMatchObject({ sessionId: id })
      expect(sessionRecord(world, id)!.mail).toBeUndefined()
      expect(sessionRecord(world, id)!.inputRevision).toBe(before)
      expect(spoken).toEqual([])
    })
  }

  test("queued, it is refused with the running-needs-steer code and writes nothing, since it would wait for the turn to end", async () => {
    const { world, id, spoken } = await laneAt("running")
    const before = sessionRecord(world, id)!.inputRevision

    const refused = await refusalOf(world.host.verbsFor("backlog").send({ id, body: "a note", delivery: "queue", when: "running", requestId: "note-1" }, STATION_CLOSURE))
    await world.host.mailDelivery.settled()

    expect(isRunningNeedsSteer(refused)).toBe(true)
    expect(refused).toMatchObject({ code: "running-needs-steer", sessionId: id, why: "queued" })
    expect(sessionRecord(world, id)!.mail).toBeUndefined()
    expect(sessionRecord(world, id)!.inputRevision).toBe(before)
    expect(spoken).toEqual([])
  })

  test("to a program that cannot be steered, it is refused with the running-needs-steer code and writes nothing", async () => {
    const { world, id, spoken } = await laneAt("running", true, false)

    const refused = await refusalOf(world.host.verbsFor("backlog").send({ id, body: "a note", delivery: "steer", when: "running", requestId: "note-1" }, STATION_CLOSURE))
    await world.host.mailDelivery.settled()

    expect(refused).toMatchObject({ code: "running-needs-steer", sessionId: id, why: "unsteerable" })
    expect(sessionRecord(world, id)!.mail).toBeUndefined()
    expect(spoken).toEqual([])
  })

  test("is refused as not running to an archived or a deleted session, and a read of a deleted session's mailbox carries the session-not-found code", async () => {
    const world = await openWorld()
    const archived = await spawn(world)
    const deleted = await spawn(world)
    await world.host.userVerbs().archive(archived)
    await world.host.userVerbs().delete(deleted)

    for (const id of [archived, deleted]) {
      expect(isTurnNotRunning(await refusalOf(world.host.verbsFor("backlog").send({ requestId: nextKey(), id, body: "a note", delivery: "steer", when: "running" }, STATION_CLOSURE)))).toBe(true)
    }
    expect(await refusalOf(world.host.mail.messages({ id: deleted }, asUser))).toMatchObject({ code: "session-not-found", sessionId: deleted })
    expect((await world.host.mail.messages({ id: archived }, asUser)).messages).toEqual([])
  })

  test("is refused to a terminal session, which runs no turn", async () => {
    const world = await openWorld()
    const id = await spawn(world)

    const refused = await refusalOf(world.host.mail.send({ requestId: nextKey(), id, body: "a note", delivery: "steer", when: "running" }, asUser))

    expect(isTurnNotRunning(refused)).toBe(true)
    expect(sessionRecord(world, id)!.mail).toBeUndefined()
  })

  test("reaches a lane whose turn is running, steered into that turn", async () => {
    const { world, id, spoken } = await laneAt("running")

    const answer = await world.host.verbsFor("backlog").send({ id, body: "a note", delivery: "steer", when: "running", requestId: "note-1" }, STATION_CLOSURE)
    await world.host.mailDelivery.settled()

    expect(answer).toEqual({ delivery: "steer" })
    expect(sessionRecord(world, id)!.mail!.messages[0]).toMatchObject({ body: "a note", when: "running" })
    expect(spoken).toEqual([expect.objectContaining({ id, delivery: "steer", when: "running" })])
  })

  test("a send for now still reaches a lane between turns, as its next turn", async () => {
    const { world, id, spoken } = await laneAt("idle")

    await world.host.mail.send({ requestId: nextKey(), id, body: "when you are done", delivery: "queue", when: "now" }, asUser)
    await world.host.mailDelivery.settled()

    expect(sessionRecord(world, id)!.mail!.messages[0]!.when).toBe("now")
    expect(spoken).toEqual([expect.objectContaining({ id, when: "now" })])
  })

  test("committed while the turn ran but not handed over before it ended, it waits for the next turn that runs and is handed then, once, never reviving the lane", async () => {
    const world = await openWorld()
    const { id } = await world.host.verbsFor("planner").spawn({ displayName: "Planner lane", launch: { executable: "pi" } })
    await becomeConversation(world, id, { status: "running", revision: 4 })
    let revived = 0
    world.host.wireConversations({
      revive: async () => { revived += 1 },
      deliverMail: async (recipientId: string) => { throw new TurnNotRunning(recipientId) },
      canSteer: () => true,
    } as never)
    await world.host.verbsFor("backlog").send({ id, body: "a note", delivery: "steer", when: "running", requestId: "note-1" }, STATION_CLOSURE)
    await world.host.mailDelivery.settled()
    await becomeConversation(world, id, { status: "idle", revision: 5 })
    const spoken: Spoken[] = []
    world.host.wireConversations({
      revive: async () => { revived += 1 },
      deliverMail: async (recipientId: string, message: string, delivery: string, when: string) => {
        spoken.push({ id: recipientId, message, delivery, when })
        return { spoken: Promise.resolve() }
      },
      canSteer: () => true,
    } as never)
    await becomeConversation(world, id, { status: "idle", revision: 6 })
    await becomeConversation(world, id, { status: "exited", revision: 7 }, false)
    await world.host.mailDelivery.settled()

    expect(spoken).toEqual([])
    expect(revived).toBe(0)

    await becomeConversation(world, id, { status: "running", revision: 8 })
    await world.host.mailDelivery.settled()
    await becomeConversation(world, id, { status: "running", revision: 9 })
    await world.host.mailDelivery.settled()

    expect(spoken).toEqual([expect.objectContaining({ id, delivery: "steer", when: "running" })])
    expect(revived).toBe(0)
  })

  test("refused at hand-over because the turn ended there, it is recorded as refused, logs no failure, and is handed once a turn runs", async () => {
    const reported: string[] = []
    const world = await openWorld(reported)
    const { id } = await world.host.verbsFor("planner").spawn({ displayName: "Planner lane", launch: { executable: "pi" } })
    await becomeConversation(world, id, { status: "running", revision: 4 })
    const spoken: Spoken[] = []
    let isEnded = true
    world.host.wireConversations({
      revive: async () => { throw new Error("a running-only send never revives") },
      deliverMail: async (recipientId: string, message: string, delivery: string, when: string) => {
        if (isEnded) throw new TurnNotRunning(recipientId)
        spoken.push({ id: recipientId, message, delivery, when })
        return { spoken: Promise.resolve() }
      },
      canSteer: () => true,
    } as never)

    await world.host.verbsFor("backlog").send({ id, body: "a note", delivery: "steer", when: "running", requestId: "note-1" }, STATION_CLOSURE)
    await world.host.mailDelivery.settled()

    expect(reported).toEqual([])
    expect(spoken).toEqual([])

    isEnded = false
    await becomeConversation(world, id, { status: "running", revision: 5 })
    await world.host.mailDelivery.settled()

    expect(spoken).toEqual([expect.objectContaining({ id, when: "running" })])
    expect(reported).toEqual([])
  })

  test("a send that names no when is refused, for every caller — there is no default", async () => {
    const { world, id, spoken } = await laneAt("running")
    const refusal = 'sessions.send needs when: "now" or "running"; there is no default.'

    await expect(world.host.mail.send({ requestId: nextKey(), id, body: "hi", delivery: "queue" } as never, asUser)).rejects.toThrow(refusal)
    await expect(world.host.verbsFor("workers").send({ requestId: nextKey(), id, body: "hi", delivery: "queue" } as never, STATION_CLOSURE)).rejects.toThrow(refusal)
    await world.host.mailDelivery.settled()

    expect(sessionRecord(world, id)!.mail).toBeUndefined()
    expect(spoken).toEqual([])
  })
})

describe("a station withdraws its own unspoken mail from an archived session", () => {
  const archivedWithNote = async () => {
    const world = await openWorld()
    const { id } = await world.host.verbsFor("planner").spawn({ displayName: "Planner lane", launch: { executable: "pi" } })
    await becomeConversation(world, id, { status: "running", revision: 4 })
    world.host.wireConversations({
      revive: async () => {},
      rest: async () => {},
      deliverMail: async (recipientId: string) => { throw new TurnNotRunning(recipientId) },
      canSteer: () => true,
    } as never)
    await world.host.verbsFor("backlog").send({ id, body: "a note", delivery: "steer", when: "running", requestId: "note-1" }, STATION_CLOSURE)
    await world.host.mailDelivery.settled()
    await becomeConversation(world, id, { status: "exited", revision: 5 }, false)
    await world.host.userVerbs().archive(id)
    return { world, id }
  }
  const archivedMail = (world: World, id: string) =>
    world.writer.current().archived.find((entry) => entry.session.id === id)?.session.mail

  test("the message leaves the archived mailbox, so nothing of it is left to hear", async () => {
    const { world, id } = await archivedWithNote()
    expect(archivedMail(world, id)?.messages.map((message) => message.requestId)).toEqual(["note-1"])

    expect(await world.host.verbsFor("backlog").withdrawMail({ id, requestId: "note-1" })).toEqual({ withdrawn: true })

    expect(archivedMail(world, id)?.messages).toEqual([])
    expect(archivedMail(world, id)?.bytes).toBe(0)
    expect(await world.host.verbsFor("backlog").withdrawMail({ id, requestId: "note-1" })).toEqual({ withdrawn: false })
  })

  test("another station's message and a standing session's mailbox are not withdrawn", async () => {
    const { world, id } = await archivedWithNote()
    expect(await world.host.verbsFor("workers").withdrawMail({ id, requestId: "note-1" })).toEqual({ withdrawn: false })
    expect(archivedMail(world, id)?.messages).toHaveLength(1)

    const standing = await spawn(world)
    await expect(world.host.verbsFor("backlog").withdrawMail({ id: standing, requestId: "note-1" })).rejects.toThrow(/archived/)
  })
})

describe("steer as a delivery", () => {
  type Spoken = { id: string; message: string; delivery: string }

  const plannerLane = async (canSteer: boolean) => {
    const world = await openWorld()
    const { id } = await world.host
      .verbsFor("planner")
      .spawn({ displayName: "Planner lane", launch: { executable: "pi" } })
    await becomeConversation(world, id, { status: "idle", revision: 4 })
    const spoken: Spoken[] = []
    world.host.wireConversations({
      revive: async () => {},
      deliverMail: async (recipientId: string, message: string, delivery: string) => {
        spoken.push({ id: recipientId, message, delivery })
        return { spoken: Promise.resolve() }
      },
      canSteer: () => canSteer,
    } as never)
    return { world, id, spoken }
  }

  test("an agent in one station steers a session another station owns", async () => {
    const { world, id, spoken } = await plannerLane(true)
    const worker = await spawn(world, "Worker in workers")

    const answer = await world.host.mail.send(
      { requestId: nextKey(), id, body: "stop and rebase first", delivery: "steer", when: "now" },
      { kind: "agent", sessionId: worker },
    )
    await world.host.mailDelivery.settled()

    expect(answer).toEqual({ delivery: "steer" })
    expect(sessionRecord(world, id)!.mail!.messages[0]).toMatchObject({ meta: { delivery: "steer" }, from: { kind: "agent", sessionId: worker } })
    expect(spoken).toHaveLength(1)
    expect(spoken[0]).toMatchObject({ id, delivery: "steer" })
    expect(spoken[0]!.message).toContain("stop and rebase first")
  })

  test("one station's code steers another station's session through its own handle", async () => {
    const { world, id, spoken } = await plannerLane(true)

    const answer = await world.host.verbsFor("workers").send({ requestId: nextKey(), id, body: "redirect now", delivery: "steer", when: "now" }, STATION_CLOSURE)
    await world.host.mailDelivery.settled()

    expect(answer).toEqual({ delivery: "steer" })
    expect(spoken.map((entry) => entry.delivery)).toEqual(["steer"])
  })

  test("a send that names no delivery is refused, for every caller — there is no default", async () => {
    const { world, id, spoken } = await plannerLane(true)
    const refusal = 'sessions.send needs delivery: "queue" or "steer"; there is no default.'

    await expect(world.host.mail.send({ id, body: "when you are done" } as never, asUser)).rejects.toThrow(refusal)
    await expect(world.host.mail.send({ id, body: "a report" } as never, { kind: "agent", sessionId: "sess-other" })).rejects.toThrow(refusal)
    await expect(world.host.verbsFor("workers").send({ id, body: "a brief" } as never, STATION_CLOSURE)).rejects.toThrow(refusal)
    await world.host.mailDelivery.settled()

    expect(sessionRecord(world, id)!.mail).toBeUndefined()
    expect(spoken).toEqual([])
  })

  test("a queue answers queue and is stamped in the message's meta", async () => {
    const { world, id, spoken } = await plannerLane(true)

    const answer = await world.host.mail.send({ requestId: nextKey(), id, body: "a report", delivery: "queue", when: "now" }, asUser)
    await world.host.mailDelivery.settled()

    expect(answer).toEqual({ delivery: "queue" })
    expect(sessionRecord(world, id)!.mail!.messages[0]!.meta).toEqual({ delivery: "queue" })
    expect(spoken.map((entry) => entry.delivery)).toEqual(["queue"])
  })

  test("a steer asked of a program that cannot be steered is answered as queued", async () => {
    const { world, id } = await plannerLane(false)

    const answer = await world.host.mail.send({ requestId: nextKey(), id, body: "stop", delivery: "steer", when: "now" }, asUser)

    expect(answer).toEqual({ delivery: "queue" })
  })

  test("a terminal session has no program to steer, so a steer is answered as queued", async () => {
    const world = await openWorld()
    const id = await spawn(world)

    const answer = await world.host.mail.send({ requestId: nextKey(), id, body: "stop", delivery: "steer", when: "now" }, asUser)

    expect(answer).toEqual({ delivery: "queue" })
  })

  test("a steer with a queued message in the same batch steers the whole batch", async () => {
    const { world, id, spoken } = await plannerLane(true)

    await Promise.all([
      world.host.mail.send({ requestId: nextKey(), id, delivery: "queue", when: "now", body: "a finding" }, asUser),
      world.host.mail.send({ requestId: nextKey(), id, body: "stop now", delivery: "steer", when: "now" }, asUser),
    ])
    await world.host.mailDelivery.settled()

    expect(spoken.flatMap((entry) => entry.delivery === "steer" ? [entry.message] : []).join("\n")).toContain("stop now")
  })

  test("a session's own steer is not spoken back to it", async () => {
    const { world, id, spoken } = await plannerLane(true)

    await world.host.mail.send({ requestId: nextKey(), id, body: "note to self", to: "user", delivery: "steer", when: "now" }, { kind: "agent", sessionId: id })
    await world.host.mailDelivery.settled()

    expect(spoken).toEqual([])
  })

  test("a retry that changes its delivery is refused, and an unknown delivery is refused", async () => {
    const { world, id } = await plannerLane(true)
    const input = { id, body: "stop", requestId: "steer-1", delivery: "steer" as const, when: "now" as const }

    await world.host.mail.send(input, asUser)
    await expect(world.host.mail.send({ ...input, delivery: "queue", when: "now" }, asUser)).rejects.toThrow("changed on retry")
    await expect(world.host.mail.send({ requestId: nextKey(), id, body: "x", delivery: "sideways" as never, when: "now" }, asUser)).rejects.toThrow(/delivery/)
  })
})

describe("metadata is stamped from the send's path, never its input", () => {
  const userAction = (tags: readonly string[]) =>
    ({ kind: "action", action: "reply", caller: { kind: "user" }, tags }) as const
  const agentAction = (sessionId: string, tags: readonly string[]) =>
    ({ kind: "action", action: "reply", caller: { kind: "agent", sessionId, callsign: `called-${sessionId}`, stationId: "workers", refs: [] }, tags }) as const

  test("the person and an agent over the wire name no tags of their own", async () => {
    const world = await openWorld()
    const id = await spawn(world)
    const refusal = "Message tags come from a station's configuration; a send over the wire names none."

    await expect(world.host.mail.send({ requestId: nextKey(), id, delivery: "queue", when: "now", body: "x", tags: ["report"] }, asUser)).rejects.toThrow(refusal)
    await expect(world.host.mail.send({ requestId: nextKey(), id, delivery: "queue", when: "now", body: "x", tags: ["report"] }, { kind: "agent", sessionId: "sess-other" })).rejects.toThrow(refusal)
    await world.host.mail.send({ requestId: nextKey(), id, delivery: "queue", when: "now", body: "plain" }, { kind: "agent", sessionId: "sess-other" })

    expect(sessionRecord(world, id)!.mail!.messages[0]!.meta).toEqual({ delivery: "queue" })
  })

  test("mail an agent on another machine sent is signed with its callsign and the station it came through", async () => {
    const world = await openWorld()
    const id = await spawn(world)

    await world.host.mail.send({ requestId: nextKey(), id, delivery: "queue", when: "now", body: "correction" }, { kind: "forwarded", sessionId: "sess-on-the-mac", stationId: "upkeep", callsign: "steady-whale" })

    const message = sessionRecord(world, id)!.mail!.messages[0]!
    expect(message.from).toEqual({ kind: "agent", sessionId: "sess-on-the-mac", callsign: "steady-whale" })
    expect(message.meta).toEqual({ delivery: "queue", via: { stationId: "upkeep" } })
  })

  test("a station closure's mail is the station's, with its inline tags and the station as via", async () => {
    const world = await openWorld()
    const id = await spawn(world)

    await world.host.verbsFor("day").send({ requestId: nextKey(), id, delivery: "queue", when: "now", body: "Claimed", tags: ["double-claim", "double-claim"] }, STATION_CLOSURE)

    const message = sessionRecord(world, id)!.mail!.messages[0]!
    expect(message.from).toEqual({ kind: "station", stationId: "day" })
    expect(message.meta).toEqual({ delivery: "queue", via: { stationId: "day" }, tags: ["double-claim"] })
  })

  test("a station's brief during the person's press is the station's, stamped with the press", async () => {
    const world = await openWorld()
    const id = await spawn(world)

    await world.host.verbsFor("workers").send({ requestId: nextKey(), id, delivery: "queue", when: "now", body: "Rebase #3902 onto origin/main" }, userAction(["answer"]))

    const message = sessionRecord(world, id)!.mail!.messages[0]!
    expect(message.from).toEqual({ kind: "station", stationId: "workers" })
    expect(message.meta).toEqual({ delivery: "queue", via: { stationId: "workers", action: "reply", pressedBy: { kind: "user" } }, tags: ["answer"] })
  })

  test("a station's mail during an agent's action is the station's, naming the agent that pressed it and asking no relation", async () => {
    const world = await openWorld()
    const supervisor = await spawn(world, "Supervisor")
    const worker = await spawn(world, "Worker")
    const asked: string[][] = []
    world.host.wireHosting(hostingWith((stationId, sender, recipient) => {
      asked.push([stationId, sender, recipient])
      return ["report"]
    }))

    await world.host.verbsFor("workers").send({ requestId: nextKey(), id: supervisor, delivery: "queue", when: "now", body: "Launch failed" }, agentAction(worker, ["answer"]))

    const message = sessionRecord(world, supervisor)!.mail!.messages[0]!
    expect(message.from).toEqual({ kind: "station", stationId: "workers" })
    expect(message.meta).toEqual({ delivery: "queue", via: { stationId: "workers", action: "reply", pressedBy: { kind: "agent", sessionId: worker } }, tags: ["answer"] })
    expect(asked).toEqual([])
  })

  test("the person's words a station relays stay the person's, with the press beside them", async () => {
    const world = await openWorld()
    const id = await spawn(world)

    await world.host.verbsFor("workers").relay({ requestId: nextKey(), id, delivery: "queue", when: "now", body: "Yes, ship it", said: { kind: "user" } }, userAction(["answer"]))

    const message = sessionRecord(world, id)!.mail!.messages[0]!
    expect(message.from).toEqual({ kind: "user" })
    expect(message.meta).toEqual({ delivery: "queue", via: { stationId: "workers", action: "reply", pressedBy: { kind: "user" } }, tags: ["answer"] })
  })

  test("an agent's words a station relays stay the agent's, with the station's relation tags joined", async () => {
    const world = await openWorld()
    const supervisor = await spawn(world, "Supervisor")
    const worker = await spawn(world, "Worker")
    const asked: string[][] = []
    world.host.wireHosting(hostingWith((stationId, sender, recipient) => {
      asked.push([stationId, sender, recipient])
      return ["report"]
    }))

    await world.host.verbsFor("workers").relay({ requestId: nextKey(), id: supervisor, delivery: "queue", when: "now", body: "Done", said: { kind: "agent", session: worker } }, agentAction(worker, ["answer"]))

    const message = sessionRecord(world, supervisor)!.mail!.messages[0]!
    expect(message.from).toEqual({ kind: "agent", sessionId: worker })
    expect(message.meta).toEqual({ delivery: "queue", via: { stationId: "workers", action: "reply", pressedBy: { kind: "agent", sessionId: worker } }, tags: ["answer", "report"] })
    expect(asked).toEqual([["workers", worker, supervisor]])
  })

  test("a relay may name the agent by its callsign; the message is signed with its id", async () => {
    const world = await openWorld()
    const supervisor = await spawn(world, "Supervisor")
    const worker = await spawn(world, "Worker")

    await world.host.verbsFor("workers").relay({ requestId: nextKey(), id: supervisor, delivery: "queue", when: "now", body: "Look at the flake", said: { kind: "agent", session: sessionRecord(world, worker)!.callsign } }, STATION_CLOSURE)

    expect(sessionRecord(world, supervisor)!.mail!.messages[0]!.from).toEqual({ kind: "agent", sessionId: worker })
  })

  test("a relay names whose words they are, and only a session on this daemon", async () => {
    const world = await openWorld()
    const id = await spawn(world)
    const relay = (said: unknown) =>
      world.host.verbsFor("workers").relay({ requestId: nextKey(), id, delivery: "queue", when: "now", body: "x", said } as never, STATION_CLOSURE)

    await expect(relay(undefined)).rejects.toThrow("A relay names whose words it passes on")
    await expect(relay({ kind: "station", stationId: "workers" })).rejects.toThrow("A relay names whose words it passes on")
    await expect(relay({ kind: "agent", session: "sess-nobody" })).rejects.toThrow('"sess-nobody" is no session on this daemon')

    expect(sessionRecord(world, id)!.mail).toBeUndefined()
  })

  test("a station pass that goes again inside an agent's action is the same message, signed by the station", async () => {
    const world = await openWorld()
    const supervisor = await spawn(world, "Supervisor")
    const worker = await spawn(world, "Worker")
    const input = { id: supervisor, delivery: "queue" as const, when: "now" as const, body: "Your Worker failed to launch.", requestId: "launch-failure-1", tags: ["launch-failure"] }

    await world.host.verbsFor("workers").send(input, STATION_CLOSURE)
    await world.host.verbsFor("workers").send(input, agentAction(worker, []))
    await world.host.verbsFor("workers").send(input, userAction(["answer"]))

    const messages = sessionRecord(world, supervisor)!.mail!.messages
    expect(messages).toHaveLength(1)
    expect(messages[0]!.from).toEqual({ kind: "station", stationId: "workers" })
    expect(messages[0]!.meta).toEqual({ delivery: "queue", via: { stationId: "workers" }, tags: ["launch-failure"] })
    await expect(world.host.verbsFor("workers").send({ ...input, body: "Something else" }, agentAction(worker, []))).rejects.toThrow("changed on retry")
  })

  test("relayed words retried under another press are the same message, standing or let go", async () => {
    const world = await openWorld()
    const id = await spawn(world)
    await becomeConversation(world, id, { status: "idle", revision: 4 })
    world.host.wireConversations({ revive: async () => {}, deliverMail: async () => ({ spoken: Promise.resolve() }) } as never)
    const input = { id, delivery: "queue" as const, when: "now" as const, body: "Keep both.", requestId: "said-1", said: { kind: "user" as const } }
    const first = await world.host.verbsFor("workers").relay(input, userAction([]))
    await world.host.mailDelivery.settled()

    expect(await world.host.verbsFor("workers").relay(input, agentAction("sess-a", []))).toEqual(first)
    for (let index = 1; index <= MAIL_TAIL.messages + 2; index += 1) {
      await world.host.mail.send({ id, delivery: "queue", when: "now", body: `note ${index}`, requestId: `note-${index}` }, asUser)
      await world.host.mailDelivery.settled()
    }
    const before = sessionRecord(world, id)!.mail!.revision
    expect(await world.host.verbsFor("workers").relay(input, agentAction("sess-a", []))).toEqual(first)
    expect(sessionRecord(world, id)!.mail!.revision).toBe(before)
  })

  test("the message id of a pass's mail is the same whoever pressed the action it ran inside", async () => {
    const world = await openWorld()
    const recipients = [await spawn(world, "First"), await spawn(world, "Second"), await spawn(world, "Third")]
    const runs: readonly StationMailRun[] = [STATION_CLOSURE, agentAction("sess-a", []), userAction([])]
    const stationDigest = (recipient: string) => `msg-req-${createHash("sha256")
      .update(JSON.stringify([recipient, { kind: "context", contextId: "workers" }, "rest-1"])).digest("hex")}`

    for (const [index, recipient] of recipients.entries()) {
      await world.host.verbsFor("workers").send({ id: recipient, delivery: "queue", when: "now", body: "Rest notice", requestId: "rest-1" }, runs[index]!)
    }

    expect(recipients.map((recipient) => sessionRecord(world, recipient)!.mail!.messages[0]!.id)).toEqual(recipients.map(stationDigest))
  })

  test("an agent's direct send carries its own station's relation tags, with that station as via", async () => {
    const world = await openWorld()
    const supervisor = await spawn(world, "Supervisor")
    const worker = await spawn(world, "Worker")
    world.host.wireHosting(hostingWith((_stationId, sender, recipient) =>
      sender === worker && recipient === supervisor ? ["report"] : []))

    await world.host.mail.send({ requestId: nextKey(), id: supervisor, delivery: "queue", when: "now", body: "Done" }, { kind: "agent", sessionId: worker })
    await world.host.mail.send({ requestId: nextKey(), id: worker, delivery: "queue", when: "now", body: "Thanks" }, { kind: "agent", sessionId: supervisor })

    expect(sessionRecord(world, supervisor)!.mail!.messages[0]!.meta).toEqual({ delivery: "queue", via: { stationId: "workers" }, tags: ["report"] })
    expect(sessionRecord(world, worker)!.mail!.messages[0]!.meta).toEqual({ delivery: "queue" })
  })

  test("tags are bounded and grammatical, refused whole", async () => {
    const world = await openWorld()
    const id = await spawn(world)
    const nine = ["a", "b", "c", "d", "e", "f", "g", "h", "i"]

    await expect(world.host.verbsFor("day").send({ requestId: nextKey(), id, delivery: "queue", when: "now", body: "x", tags: nine }, STATION_CLOSURE)).rejects.toThrow("at most 8 tags")
    await expect(world.host.verbsFor("day").send({ requestId: nextKey(), id, delivery: "queue", when: "now", body: "x", tags: ["Report"] }, STATION_CLOSURE)).rejects.toThrow("message tag")
    world.host.wireHosting(hostingWith(() => ["not a tag"]))
    const sender = await spawn(world, "Sender")
    await expect(world.host.mail.send({ requestId: nextKey(), id, delivery: "queue", when: "now", body: "x" }, { kind: "agent", sessionId: sender })).rejects.toThrow("message tag")

    expect(sessionRecord(world, id)!.mail).toBeUndefined()
  })

  test("a retry that changes its stamped tags is refused as changed", async () => {
    const world = await openWorld()
    const id = await spawn(world)
    const input = { id, delivery: "queue" as const, when: "now" as const, body: "Claimed", requestId: "claim-1" }

    await world.host.verbsFor("day").send({ ...input, tags: ["double-claim"] }, STATION_CLOSURE)
    await world.host.verbsFor("day").send({ ...input, tags: ["double-claim"] }, STATION_CLOSURE)
    await expect(world.host.verbsFor("day").send({ ...input, tags: ["other"] }, STATION_CLOSURE)).rejects.toThrow("changed on retry")

    expect(sessionRecord(world, id)!.mail!.messages).toHaveLength(1)
  })

  test("a read hands back the meta it was stamped with, and the requestId a sender recovers by", async () => {
    const world = await openWorld()
    const id = await spawn(world)
    await world.host.verbsFor("workers").send({ requestId: "stop-1", id, delivery: "steer", when: "now", body: "Stop" }, userAction(["answer"]))
    await world.host.verbsFor("day").send({ id, delivery: "queue", when: "now", body: "Claim", requestId: "double-claim-1" }, STATION_CLOSURE)

    const page = await world.host.mail.messages({ id }, asUser)

    expect(page.messages[0]!.meta).toEqual({ delivery: "steer", via: { stationId: "workers", action: "reply", pressedBy: { kind: "user" } }, tags: ["answer"] })
    expect(page.messages[0]!.requestId).toBe("stop-1")
    expect(page.messages[1]!.requestId).toBe("double-claim-1")
  })
})

describe("messages", () => {
  const fill = async (world: World, id: string, count: number) => {
    for (let index = 1; index <= count; index += 1) {
      await world.host.mail.send({ requestId: nextKey(), id, delivery: "queue", when: "now", body: `note ${index}` }, asUser)
    }
  }

  test("a page is ascending and answers the cursor to ask next with", async () => {
    const world = await openWorld()
    const id = await spawn(world)
    await fill(world, id, 3)

    const page = await world.host.mail.messages({ id }, asUser)
    expect(page.messages.map((message) => message.body)).toEqual([
      "note 1",
      "note 2",
      "note 3",
    ])
    expect(page.nextRevision).toBe(3)

    const after = await world.host.mail.messages(
      { id, afterRevision: page.nextRevision },
      asUser,
    )
    expect(after.messages).toEqual([])
    expect(after.nextRevision).toBe(3)
  })

  test("a page is at most 32, asked for or not", async () => {
    const world = await openWorld()
    const id = await spawn(world)
    await fill(world, id, 40)

    expect((await world.host.mail.messages({ id }, asUser)).messages).toHaveLength(
      32,
    )
    expect(
      (await world.host.mail.messages({ id, limit: 100 }, asUser)).messages,
    ).toHaveLength(32)
    expect(
      (await world.host.mail.messages({ id, limit: 2 }, asUser)).messages,
    ).toHaveLength(2)
  })

  test("an agent reads its own inbox and is refused another's", async () => {
    const world = await openWorld()
    const mine = await spawn(world, "Mine")
    const yours = await spawn(world, "Yours")
    await world.host.mail.send({ requestId: nextKey(), id: mine, delivery: "queue", when: "now", body: "for me" }, asUser)
    await world.host.mail.send({ requestId: nextKey(), id: yours, delivery: "queue", when: "now", body: "for you" }, asUser)

    const own = await world.host.mail.messages(
      {},
      { kind: "agent", sessionId: mine },
    )
    expect(own.messages.map((message) => message.body)).toEqual(["for me"])
    expect(
      (
        await world.host.mail.messages(
          { id: mine },
          { kind: "agent", sessionId: mine },
        )
      ).messages,
    ).toHaveLength(1)
    await expect(
      world.host.mail.messages({ id: yours }, { kind: "agent", sessionId: mine }),
    ).rejects.toThrow("A session credential reads only its own inbox.")
  })

  test("the user names the mailbox it wants — there is no user inbox", async () => {
    const world = await openWorld()

    await expect(world.host.mail.messages({}, asUser)).rejects.toThrow(
      "sessions.messages needs the id of the session whose mailbox to read.",
    )
  })

  test("an archived session's mailbox is still readable — archive keeps the record", async () => {
    const world = await openWorld()
    const id = await spawn(world)
    await world.host.mail.send({ requestId: nextKey(), id, delivery: "queue", when: "now", body: "said before the shelf" }, asUser)

    await world.host.userVerbs().archive(id)

    const page = await world.host.mail.messages({ id }, asUser)
    expect(page.messages.map((message) => message.body)).toEqual([
      "said before the shelf",
    ])
  })

  test("a page says of each message whether the recipient's program has been handed it", async () => {
    const world = await openWorld()
    const id = await spawn(world)
    await becomeConversation(world, id, { status: "idle", revision: 4 })
    let speaking = Promise.resolve()
    world.host.wireConversations({
      revive: async () => {},
      deliverMail: async () => ({ spoken: speaking }),
    } as never)
    await world.host.mail.send({ requestId: nextKey(), id, delivery: "queue", when: "now", body: "heard" }, asUser)
    await world.host.mailDelivery.settled()
    const held = Promise.withResolvers<void>()
    speaking = held.promise
    await world.host.mail.send({ requestId: nextKey(), id, delivery: "queue", when: "now", body: "not yet" }, asUser)
    const spokenOf = async () => (await world.host.mail.messages({ id }, asUser)).messages.map(({ body, spoken }) => ({ body, spoken }))

    expect(await spokenOf()).toEqual([{ body: "heard", spoken: true }, { body: "not yet", spoken: false }])
    held.resolve()
    await world.host.mailDelivery.settled()
    expect(await spokenOf()).toEqual([{ body: "heard", spoken: true }, { body: "not yet", spoken: true }])
  })

  test("a mailbox nobody has spoken to is an empty page, not a refusal", async () => {
    const world = await openWorld()
    const id = await spawn(world)

    expect(await world.host.mail.messages({ id }, asUser)).toEqual({
      messages: [],
      nextRevision: 0,
    })
  })
})

describe("await", () => {
  test("a condition already true answers without parking", async () => {
    const world = await openWorld()
    const id = await spawn(world)
    await world.host.mail.send({ requestId: nextKey(), id, delivery: "queue", when: "now", body: "already here" }, asUser)

    const scheduledBefore = world.scheduled.length
    const answer = await world.host.mail.await(
      { message: { afterRevision: 0 } },
      { kind: "agent", sessionId: id },
    )

    expect(answer).toEqual({ kind: "message", revision: 1 })
    expect(world.host.mail.parkedWaiters()).toBe(0)
    expect(world.scheduled).toHaveLength(scheduledBefore)
  })

  test("a parked wait wakes on the next message", async () => {
    const world = await openWorld()
    const id = await spawn(world)
    const parked = world.host.mail.await(
      { message: { afterRevision: 0 } },
      { kind: "agent", sessionId: id },
    )
    expect(world.host.mail.parkedWaiters()).toBe(1)

    await world.host.mail.send({ requestId: nextKey(), id, delivery: "queue", when: "now", body: "wake up" }, asUser)

    expect(await parked).toEqual({ kind: "message", revision: 1 })
    expect(world.host.mail.parkedWaiters()).toBe(0)
    expect(world.scheduled.every((entry) => entry.cleared)).toBe(true)
  })

  test("a wait past a cursor ignores the mail it has already read", async () => {
    const world = await openWorld()
    const id = await spawn(world)
    await world.host.mail.send({ requestId: nextKey(), id, delivery: "queue", when: "now", body: "first" }, asUser)

    const parked = world.host.mail.await(
      { message: { afterRevision: 1 } },
      { kind: "agent", sessionId: id },
    )
    expect(world.host.mail.parkedWaiters()).toBe(1)
    await world.host.mail.send({ requestId: nextKey(), id, delivery: "queue", when: "now", body: "second" }, asUser)

    expect(await parked).toEqual({ kind: "message", revision: 2 })
  })

  test("a wait for a running turn parks while the conversation is idle and wakes when its turn starts", async () => {
    const world = await openWorld()
    const id = await spawn(world)
    await becomeConversation(world, id, { status: "idle", revision: 4 })

    const running = world.host.mail.await({ session: { id, until: "running" } }, { kind: "station", stationId: "backlog" } as never)
    await becomeConversation(world, id, { status: "waiting", revision: 5 })
    expect(world.host.mail.parkedWaiters()).toBe(1)
    await becomeConversation(world, id, { status: "running", revision: 6 })

    expect(await running).toEqual({ kind: "session", state: "running" })
    expect(await world.host.mail.await({ session: { id, until: "running" } }, asUser)).toEqual({ kind: "session", state: "running" })
  })

  test("a lifecycle wait wakes on resting, alive, and gone alike", async () => {
    const world = await openWorld()
    const id = await spawn(world)

    const resting = world.host.mail.await(
      { session: { id, until: "resting" } },
      asUser,
    )
    world.living.clear()
    await world.host.pollOnce()
    expect(await resting).toEqual({ kind: "session", state: "resting" })

    const alive = world.host.mail.await(
      { session: { id, until: "alive" } },
      asUser,
    )
    await world.host.userVerbs().revive(id, { then: "continue" })
    expect(await alive).toEqual({ kind: "session", state: "alive" })

    const gone = world.host.mail.await({ session: { id, until: "gone" } }, asUser)
    await world.host.userVerbs().archive(id)
    expect(await gone).toEqual({ kind: "session", state: "gone" })
    expect(world.host.mail.parkedWaiters()).toBe(0)
  })

  test("an archived session is gone — it is off the board either way", async () => {
    const world = await openWorld()
    const id = await spawn(world)
    const gone = world.host.mail.await(
      { session: { id, until: "gone" } },
      asUser,
    )

    await world.host.userVerbs().archive(id)

    expect(await gone).toEqual({ kind: "session", state: "gone" })
  })

  test("the bounded wait times out, defaulting to ten minutes and capped at two hours", async () => {
    const world = await openWorld()
    const id = await spawn(world)

    const parked = world.host.mail.await(
      { session: { id, until: "gone" } },
      asUser,
    )
    expect(world.scheduled.at(-1)!.delayMs).toBe(MAIL_DEFAULT_TIMEOUT_MS)
    world.scheduled.at(-1)!.callback()
    expect(await parked).toEqual({ kind: "timeout" })
    expect(world.host.mail.parkedWaiters()).toBe(0)

    const asked = world.host.mail.await(
      { session: { id, until: "gone" }, timeoutMs: 9 * 60 * 60 * 1000 },
      asUser,
    )
    expect(world.scheduled.at(-1)!.delayMs).toBe(MAIL_MAX_TIMEOUT_MS)
    world.scheduled.at(-1)!.callback()
    expect(await asked).toEqual({ kind: "timeout" })
    expect(world.host.mail.parkedWaiters()).toBe(0)
  })

  test("a cancelled wait ends speakably and leaves no waiter behind", async () => {
    const world = await openWorld()
    const id = await spawn(world)
    const cancellation = new AbortController()
    const parked = world.host.mail.await(
      { session: { id, until: "gone" } },
      asUser,
      { signal: cancellation.signal },
    )
    expect(world.host.mail.parkedWaiters()).toBe(1)

    cancellation.abort()

    await expect(parked).rejects.toThrow(
      "The wait was cancelled before it had an answer.",
    )
    expect(world.host.mail.parkedWaiters()).toBe(0)
    expect(world.scheduled.every((entry) => entry.cleared)).toBe(true)
  })

  test("an already-cancelled call never parks at all", async () => {
    const world = await openWorld()
    const id = await spawn(world)

    await expect(
      world.host.mail.await({ session: { id, until: "gone" } }, asUser, {
        signal: AbortSignal.abort(),
      }),
    ).rejects.toThrow("The wait was cancelled before it had an answer.")
    expect(world.host.mail.parkedWaiters()).toBe(0)
  })

  test("shutdown ends every parked wait without blocking retirement", async () => {
    const world = await openWorld()
    const id = await spawn(world)
    const first = world.host.mail.await(
      { session: { id, until: "gone" } },
      asUser,
    )
    const second = world.host.mail.await(
      { message: { afterRevision: 0 } },
      { kind: "agent", sessionId: id },
    )
    expect(world.host.mail.parkedWaiters()).toBe(2)

    await world.host.stop()

    await expect(first).rejects.toThrow(
      "The Tend daemon is stopping; this wait ended without an answer.",
    )
    await expect(second).rejects.toThrow(
      "The Tend daemon is stopping; this wait ended without an answer.",
    )
    expect(world.host.mail.parkedWaiters()).toBe(0)
    await expect(
      world.host.mail.await({ session: { id, until: "gone" } }, asUser),
    ).rejects.toThrow(
      "The Tend daemon is stopping; this wait ended without an answer.",
    )
  })

  test("a mail wait needs an inbox, so only a session credential holds one", async () => {
    const world = await openWorld()

    await expect(
      world.host.mail.await({ message: { afterRevision: 0 } }, asUser),
    ).rejects.toThrow(
      "A mail wait belongs to a session's own inbox; only a session credential holds one.",
    )
    await expect(
      world.host.mail.await({ message: { afterRevision: 0 } }, {
        kind: "station",
        stationId: "planner",
      }),
    ).rejects.toThrow(
      "A mail wait belongs to a session's own inbox; only a session credential holds one.",
    )
    expect(world.host.mail.parkedWaiters()).toBe(0)
  })

  test("a wait names exactly one thing to wait for", async () => {
    const world = await openWorld()
    const id = await spawn(world)

    for (const input of [
      {},
      { message: { afterRevision: 0 }, session: { id, until: "gone" } },
    ]) {
      await expect(
        world.host.mail.await(input, { kind: "agent", sessionId: id }),
      ).rejects.toThrow("sessions.await needs exactly one of message or session.")
    }
    expect(world.host.mail.parkedWaiters()).toBe(0)
  })
})

describe("the mailbox rides its session's life", () => {
  test("a move carries the mailbox whole", async () => {
    const world = await openWorld()
    const id = await spawn(world)
    await world.host.mail.send({ requestId: nextKey(), id, delivery: "queue", when: "now", body: "before the move" }, asUser)

    await world.host.userVerbs().move(id, "planner")

    const moved = world.writer
      .current()
      .stations.find((station) => station.id === "planner")!
      .sessions.find((session) => session.id === id)!
    expect(moved.mail!.revision).toBe(1)
    expect(moved.mail!.messages[0]!.body).toBe("before the move")
    expect(wireSession(world, id)!.mail).toEqual({ revision: 1, count: 1 })
  })

  test("archive keeps it, restore brings it back, revive leaves it alone", async () => {
    const world = await openWorld()
    const id = await spawn(world)
    await world.host.mail.send({ requestId: nextKey(), id, delivery: "queue", when: "now", body: "kept" }, asUser)

    await world.host.userVerbs().archive(id)
    expect(
      world.writer.current().archived[0]!.session.mail!.messages[0]!.body,
    ).toBe("kept")

    await world.host.userVerbs().restore(id)
    expect(sessionRecord(world, id)!.mail!.messages[0]!.body).toBe("kept")

    await world.host.userVerbs().revive(id, { then: "continue" })
    expect(sessionRecord(world, id)!.mail!.revision).toBe(1)
    expect(sessionRecord(world, id)!.mail!.messages[0]!.body).toBe("kept")
  })

  test("the mailbox survives a replacement daemon", async () => {
    const directory = await mkdtemp(join(tmpdir(), "tend-mail-restart-"))
    const writer = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory: directory })

    await writer.write((document) => ({
      ...document,
      stations: [bareStation("workers")],
    }))
    const fake = fakeTerminal()
    const host = createSessionHost({ launchEnvironment: TEST_LAUNCH_ENVIRONMENT, randomId: TEST_IDS,  clock: testClock({ startsAt: 0 }), scope: runtime.scope("services"),
      writer,
      socketPath: "/tmp/test-tend-mail.sock",
    })
    host.registerAdapter("workers", fake.terminal)
    const { id } = await host
      .verbsFor("workers")
      .spawn({ displayName: "Worker", launch: { executable: "pi" } })
    const author = { kind: "station", stationId: "workers", running: STATION_CLOSURE } as const
    const input = { id, delivery: "queue" as const, when: "now" as const, body: "durable", requestId: "before-restart", expectedInputRevision: 0 }
    await host.mail.send(input, author)
    await host.mail.send({ id, delivery: "queue", when: "now", body: "answer", requestId: "answer-before-restart", advanceInputRevision: true }, author)
    await host.stop()
    await writer.close()

    const restored = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory: directory })
    const session = restored
      .current()
      .stations.flatMap((station) => station.sessions)
      .find((candidate) => candidate.id === id)!

    expect(session.mail!.messages.map((message) => message.body)).toEqual(["durable", "answer"])
    expect(session.inputRevision).toBe(2)
    const restoredMail = createSessionMail({ scope: runtime.scope("services"), writer: restored, relations: () => [], heard: () => {}, refusesMail: () => undefined, clock: testClock({ startsAt: 0 }) })
    await restoredMail.send(input, author)
    expect(restored.current().stations[0]!.sessions[0]!.mail!.revision).toBe(2)
    await expect(restoredMail.send({ ...input, expectedInputRevision: 1 }, author)).rejects.toThrow("changed on retry")
    await restored.close()
  })
})


describe("mail wait ownership", () => {
  test("root disposal retires directly owned waits before returning to its caller", async () => {
    const world = await openWorld()
    const id = await spawn(world)
    const owner = runtime.scope("services")
    const { timers, scheduled } = fakeTimers()
    const mail = createSessionMail({ scope: owner, writer: world.writer, relations: () => [], heard: () => {}, refusesMail: () => undefined, clock: { now: () => 0, ...timers } })
    const pending = mail.await({ session: { id, until: "gone" } }, asUser)
    const outcome = pending.catch(error => error)
    try {
      expect(mail.parkedWaiters()).toBe(1)
      const disposing = runtime.dispose()
      expect(mail.parkedWaiters()).toBe(0)
      expect(scheduled.every(timer => timer.cleared)).toBe(true)
      expect(await outcome).toMatchObject({ message: MAIL_SHUTDOWN_MESSAGE })
      await disposing
      expect(owner.activeChildren).toBe(0)
    } finally { mail.drain(); await outcome }
  })

  test("standing answers precede closed admission and caller cancellation without a timer", async () => {
    const world = await openWorld()
    const id = await spawn(world)
    const owner = runtime.scope("services")
    const { timers, scheduled } = fakeTimers()
    const mail = createSessionMail({ scope: owner, writer: world.writer, relations: () => [], heard: () => {}, refusesMail: () => undefined, clock: { now: () => 0, ...timers } })
    mail.drain()
    expect(await mail.await({ session: { id, until: "alive" } }, asUser,
      { signal: AbortSignal.abort() })).toEqual({ kind: "session", state: "alive" })
    await expect(mail.await({ session: { id, until: "gone" } }, asUser,
      { signal: AbortSignal.abort() })).rejects.toThrow(MAIL_SHUTDOWN_MESSAGE)
    expect(scheduled).toHaveLength(0)
    await owner.close()
  })

  const endings = ["message", "timeout", "abort", "drain"] as const
  for (const first of endings) {
    for (const second of endings.filter(ending => ending !== first)) {
      test(`${first} settles a wait before ${second}, including stale timeout callbacks`, async () => {
        const world = await openWorld()
        const id = await spawn(world)
        const owner = runtime.scope("services")
        const { timers, scheduled } = fakeTimers()
        const mail = createSessionMail({ scope: owner, writer: world.writer, relations: () => [], heard: () => {}, refusesMail: () => undefined, clock: { now: () => 0, ...timers } })
        const caller = new AbortController()
        const outcome = mail.await({ message: { afterRevision: 0 } },
          { kind: "agent", sessionId: id }, { signal: caller.signal }).then(
          answer => answer, error => ({ error: (error as Error).message }))
        const timeout = scheduled.at(-1)!
        const finish = async (ending: typeof endings[number]) => {
          if (ending === "message") await mail.send({ requestId: nextKey(), id, delivery: "queue", when: "now", body: "committed answer" }, asUser)
          else if (ending === "timeout") timeout.callback()
          else if (ending === "abort") caller.abort()
          else mail.drain()
        }
        try {
          await finish(first)
          await finish(second)
          timeout.callback()
          expect(await outcome).toEqual(first === "message" ? { kind: "message", revision: 1 }
            : first === "timeout" ? { kind: "timeout" }
            : { error: first === "abort" ? MAIL_CANCELLED_MESSAGE : MAIL_SHUTDOWN_MESSAGE })
          expect(mail.parkedWaiters()).toBe(0)
          expect(timeout.cleared).toBe(true)
        } finally { mail.drain(); await owner.close() }
        expect(owner.activeChildren).toBe(0)
      })
    }
  }

  for (const ending of ["abort", "timeout", "shutdown"] as const) {
    test(`${ending} during timer acquisition retires its late handle without parking`, async () => {
      const world = await openWorld()
      const id = await spawn(world)
      const owner = runtime.scope("services")
      const caller = new AbortController()
      const { timers, scheduled } = fakeTimers()
      const mail = createSessionMail({ scope: owner, writer: world.writer, relations: () => [], heard: () => {}, refusesMail: () => undefined, clock: { now: () => 0, ...{
        ...timers,
        setTimeout(callback, delayMs) {
          const handle = timers.setTimeout(callback, delayMs)
          if (ending === "abort") caller.abort()
          else if (ending === "timeout") callback()
          else void owner.close()
          return handle
        },
      } } })
      const outcome = mail.await({ session: { id, until: "gone" } }, asUser,
        { signal: caller.signal }).then(answer => answer, error => ({ error: (error as Error).message }))
      try {
        expect(mail.parkedWaiters()).toBe(0)
        expect(scheduled).toHaveLength(1)
        expect(scheduled[0]!.cleared).toBe(true)
        expect(await outcome).toEqual(ending === "timeout" ? { kind: "timeout" }
          : { error: ending === "abort" ? MAIL_CANCELLED_MESSAGE : MAIL_SHUTDOWN_MESSAGE })
      } finally { mail.drain(); await owner.close(); await outcome }
    })
  }

  test("repeated mail owners release every completed wait and timer", async () => {
    const world = await openWorld()
    const id = await spawn(world)
    const owner = runtime.scope("services")
    const { timers, scheduled } = fakeTimers()
    for (let round = 0; round < 20; round++) {
      const activation = owner.child()
      const mail = createSessionMail({ scope: activation, writer: world.writer, relations: () => [], heard: () => {}, refusesMail: () => undefined, clock: { now: () => 0, ...timers } })
      for (let wait = 0; wait < 10; wait++) {
        const answer = mail.await({ session: { id, until: "gone" }, timeoutMs: 1 }, asUser)
        scheduled.at(-1)!.callback()
        expect(await answer).toEqual({ kind: "timeout" })
      }
      mail.drain()
      await activation.close()
      expect(mail.parkedWaiters()).toBe(0)
      expect(owner.activeChildren).toBe(0)
    }
    expect(scheduled).toHaveLength(200)
    expect(scheduled.every(timer => timer.cleared)).toBe(true)
    await owner.close()
  })

  test("a timer acquisition failure settles and releases the partially admitted wait", async () => {
    const world = await openWorld()
    const id = await spawn(world)
    const owner = runtime.scope("services")
    const failure = new Error("timer unavailable")
    const mail = createSessionMail({ scope: owner, writer: world.writer, relations: () => [], heard: () => {}, refusesMail: () => undefined, clock: { now: () => 0, ...{
      setTimeout() { throw failure }, clearTimeout() {},
    } } })
    try {
      await expect(mail.await({ session: { id, until: "gone" } }, asUser)).rejects.toBe(failure)
      expect(mail.parkedWaiters()).toBe(0)
    } finally { mail.drain(); await owner.close() }
    expect(owner.activeChildren).toBe(0)
  })
})

removeTemporaryDirectoriesAfterAll(async () => {
  await Promise.all(createdTemporaryDirectories.splice(0).map((directory) => removeTemporaryDirectory(directory, { recursive: true, force: true })))
})

describe("mail to a session whose checkout is gone", () => {
  const GONE_REASON = "Its checkout \"/clones/gone/checkout\" is gone."

  const deliveryWith = (world: World, readinessOf: (session: { id: string }) => MailReadiness, reported: string[], noted: string[] = []) => {
    const fake = fakeTimers()
    const delivered: { id: string; message: string }[] = []
    const revived: string[] = []
    const delivery = createMailDelivery({
      scope: runtime.scope("services"),
      writer: world.writer,
      machineId: world.writer.current().stations.flatMap((station) => station.sessions)[0]!.machine,
      timers: fake.timers,
      now: () => MAIL_CLOCK_AT,
      report: (message) => { reported.push(message) },
      note: (message) => { noted.push(message) },
      warn: () => {},
      port: {
        markBusyStuck: () => {},
        readinessOf: (_stationId, session) => readinessOf(session),
        revive: async (id) => { revived.push(id) },
        deliverMail: async (id, message) => {
          delivered.push({ id, message })
          return { spoken: Promise.resolve() }
        },
      },
    })
    return { delivery, delivered, revived, scheduled: fake.scheduled }
  }

  const twoSessions = async () => {
    const world = await openWorld()
    const sender = await spawn(world, "Sender")
    const recipient = await spawn(world, "Recipient")
    await becomeConversation(world, recipient, { status: "exited", revision: 0 }, false)
    return { world, sender, recipient }
  }

  const noticesTo = (world: World, id: string) =>
    (sessionRecord(world, id)!.mail?.messages ?? []).filter((message) => message.from.kind === "station" && message.from.stationId === "tend")

  const nudge = async (world: World, title: string) => {
    await world.writer.write((document) => ({
      ...document,
      stations: document.stations.map((station) => station.id === "workers" ? { ...station, title } : station),
    }))
  }

  test("its queued mail is marked undeliverable with one report, no wake retries, and each agent sender is told the checkout is gone", async () => {
    const { world, sender, recipient } = await twoSessions()
    await world.host.mail.send({ requestId: nextKey(), id: recipient, delivery: "queue", when: "now", body: "review PR 12" }, { kind: "agent", sessionId: sender })
    await world.host.mail.send({ requestId: nextKey(), id: recipient, delivery: "queue", when: "now", body: "from the person" }, asUser)
    const reported: string[] = []
    const { delivery, delivered, revived, scheduled } = deliveryWith(world, (session) =>
      session.id === recipient ? { kind: "gone", reason: GONE_REASON } : MAIL_READY, reported)

    delivery.start()
    await delivery.settled()
    for (const title of ["one", "two", "three"]) {
      await nudge(world, title)
      await delivery.settled()
    }

    expect(revived).toEqual([])
    expect(delivered.filter((entry) => entry.id === recipient)).toEqual([])
    expect(scheduled.filter((entry) => !entry.cleared)).toEqual([])
    expect(reported.filter((line) => line.includes(recipient))).toHaveLength(1)
    expect(reported.find((line) => line.includes(recipient))).toContain(GONE_REASON)
    const notices = noticesTo(world, sender)
    expect(notices).toHaveLength(1)
    expect(notices[0]!.body).toContain(sessionRecord(world, recipient)!.callsign)
    expect(notices[0]!.body).toContain("review PR 12")
    expect(notices[0]!.body).toContain(GONE_REASON)
    expect(noticesTo(world, recipient)).toEqual([])
  })

  test("a daemon that starts again over the same gone checkout tells no sender twice", async () => {
    const { world, sender, recipient } = await twoSessions()
    await world.host.mail.send({ requestId: nextKey(), id: recipient, delivery: "queue", when: "now", body: "review PR 12" }, { kind: "agent", sessionId: sender })
    const gone = (session: { id: string }): MailReadiness => session.id === recipient ? { kind: "gone", reason: GONE_REASON } : MAIL_READY
    const first = deliveryWith(world, gone, [])
    first.delivery.start()
    await first.delivery.settled()
    const second = deliveryWith(world, gone, [])
    second.delivery.start()
    await second.delivery.settled()

    expect(noticesTo(world, sender)).toHaveLength(1)
  })

  test("when the checkout comes back, new mail is delivered and the mail already marked undeliverable is not", async () => {
    const { world, sender, recipient } = await twoSessions()
    await world.host.mail.send({ requestId: nextKey(), id: recipient, delivery: "queue", when: "now", body: "while gone" }, { kind: "agent", sessionId: sender })
    let readiness: MailReadiness = { kind: "gone", reason: GONE_REASON }
    const { delivery, delivered, revived } = deliveryWith(world, (session) => session.id === recipient ? readiness : MAIL_READY, [])
    delivery.start()
    await delivery.settled()

    readiness = MAIL_READY
    await world.host.mail.send({ requestId: nextKey(), id: recipient, delivery: "queue", when: "now", body: "after it came back" }, asUser)
    await delivery.settled()

    expect(revived).toEqual([recipient])
    const toRecipient = delivered.filter((entry) => entry.id === recipient)
    expect(toRecipient).toHaveLength(1)
    expect(toRecipient[0]!.message).toContain("after it came back")
    expect(toRecipient[0]!.message).not.toContain("while gone")
  })

  const archiveFinishes = async (world: World, id: string) => {
    await world.writer.write((document) => {
      const station = document.stations.find((candidate) => candidate.sessions.some((session) => session.id === id))!
      const session = station.sessions.find((candidate) => candidate.id === id)!
      return {
        ...document,
        stations: document.stations.map((candidate) => ({ ...candidate, sessions: candidate.sessions.filter((kept) => kept.id !== id) })),
        archived: [...document.archived, { stationId: station.id, session }],
      }
    })
  }

  test("a session being archived holds its mail with one info line and no error, and is not woken", async () => {
    const { world, sender, recipient } = await twoSessions()
    await world.host.mail.send({ requestId: nextKey(), id: recipient, delivery: "queue", when: "now", body: "review PR 12" }, { kind: "agent", sessionId: sender })
    const reported: string[] = []
    const noted: string[] = []
    const { delivery, delivered, revived, scheduled } = deliveryWith(world, (session) =>
      session.id === recipient ? { kind: "archiving" } : MAIL_READY, reported, noted)

    delivery.start()
    await delivery.settled()
    for (const title of ["one", "two", "three"]) {
      await nudge(world, title)
      await delivery.settled()
    }

    expect(reported).toEqual([])
    expect(noted).toEqual([`[tend] mail for "${recipient}" waits while it is archived.`])
    expect(revived).toEqual([])
    expect(delivered.filter((entry) => entry.id === recipient)).toEqual([])
    expect(scheduled.filter((entry) => !entry.cleared)).toEqual([])
    expect(noticesTo(world, sender)).toEqual([])
  })

  test("once the archive finishes, each agent sender is told once that the mail was not delivered, and nothing is tried again", async () => {
    const { world, sender, recipient } = await twoSessions()
    await world.host.mail.send({ requestId: nextKey(), id: recipient, delivery: "queue", when: "now", body: "review PR 12" }, { kind: "agent", sessionId: sender })
    const reported: string[] = []
    const { delivery, delivered, revived, scheduled } = deliveryWith(world, (session) =>
      session.id === recipient ? { kind: "archiving" } : MAIL_READY, reported)
    delivery.start()
    await delivery.settled()
    const callsign = sessionRecord(world, recipient)!.callsign

    await archiveFinishes(world, recipient)
    await delivery.settled()
    for (const title of ["one", "two"]) {
      await nudge(world, title)
      await delivery.settled()
    }

    expect(reported).toEqual([])
    expect(revived).toEqual([])
    expect(delivered.filter((entry) => entry.id === recipient)).toEqual([])
    expect(scheduled.filter((entry) => !entry.cleared)).toEqual([])
    const notices = noticesTo(world, sender)
    expect(notices).toHaveLength(1)
    expect(notices[0]!.body).toContain(callsign)
    expect(notices[0]!.body).toContain("review PR 12")
    expect(notices[0]!.body).toContain("archived")
  })

  test("a booting session still waits quietly, then gets its mail", async () => {
    const { world, sender, recipient } = await twoSessions()
    await world.host.mail.send({ requestId: nextKey(), id: recipient, delivery: "queue", when: "now", body: "hold on" }, { kind: "agent", sessionId: sender })
    let readiness: MailReadiness = { kind: "booting" }
    const reported: string[] = []
    const { delivery, delivered } = deliveryWith(world, (session) => session.id === recipient ? readiness : MAIL_READY, reported)
    delivery.start()
    await delivery.settled()
    expect(reported).toEqual([])
    expect(noticesTo(world, sender)).toEqual([])

    readiness = MAIL_READY
    await nudge(world, "booted")
    await delivery.settled()

    expect(delivered.filter((entry) => entry.id === recipient).map((entry) => entry.message).join()).toContain("hold on")
  })

  test("the host judges a resting session's missing working directory gone, and refuses new mail to it with the same reason", async () => {
    const goneCwd = "/clones/gone/checkout"
    let checkoutFreed = false
    const reported: string[] = []
    const directory = await mkdtemp(join(tmpdir(), "tend-mail-gone-"))
    const writer = await openStateWriter({ now: testClock({ startsAt: MAIL_CLOCK_AT }).now, scope: runtime.scope("writer"), stateDirectory: directory })
    await writer.write((document) => ({ ...document, stations: [bareStation("workers")] }))
    const fake = fakeTerminal()
    const { timers, scheduled } = fakeTimers()
    const host = createSessionHost({ launchEnvironment: TEST_LAUNCH_ENVIRONMENT, randomId: TEST_IDS, scope: runtime.scope("services"),
      writer,
      socketPath: "/tmp/test-tend-mail-gone.sock",
      clock: { now: () => MAIL_CLOCK_AT, ...timers },
      report: (message) => { reported.push(message) },
      directoryStands: (path) => !(checkoutFreed && path === goneCwd),
    })
    host.registerAdapter("workers", fake.terminal)
    host.wireHosting(hostingWith(() => []))
    const world: World = { writer, host, terminal: fake.terminal, living: fake.living, scheduled }
    const sender = await spawn(world, "Sender")
    const recipient = await spawn(world, "Recipient")
    await writer.write((document) => ({
      ...document,
      stations: document.stations.map((station) => ({
        ...station,
        sessions: station.sessions.map((session) => session.id === recipient
          ? withConversationRun({ ...session, alive: false, terminal: "conversation", terminalSessionId: null, launch: { executable: "pi", cwd: goneCwd } }, {
              kind: "conversation", keepAlive: false, rest: { kind: "none" as const }, program: "pi",
              sessionFile: `/state/conversations/${recipient}.jsonl`,
              summary: { status: "exited", revision: 0, epoch: 1, pendingRequests: 0 },
            })
          : session),
      })),
    }))
    await host.mail.send({ requestId: nextKey(), id: recipient, delivery: "queue", when: "now", body: "queued before it went" }, { kind: "agent", sessionId: sender })
    checkoutFreed = true
    const revived: string[] = []
    host.wireConversations({
      revive: async (id: string) => { revived.push(id) },
      deliverMail: async () => ({ spoken: Promise.resolve() }),
    } as never)
    await host.mailDelivery.settled()

    expect(revived).toEqual([])
    expect(noticesTo(world, sender)).toHaveLength(1)
    expect(noticesTo(world, sender)[0]!.body).toContain(goneCwd)
    expect(reported.filter((line) => line.includes(recipient))).toHaveLength(1)
    await expect(host.mail.send({ requestId: nextKey(), id: recipient, delivery: "queue", when: "now", body: "too late" }, asUser))
      .rejects.toThrow(goneCwd)
    expect(sessionRecord(world, recipient)!.mail!.messages.map((message) => message.body)).toEqual(["queued before it went"])
  })
})

describe("mail to a session that is compacting or switching its program (R-260, R-263)", () => {
  const PI_SAID = "Cannot submit a prompt while compaction is in progress. Wait for compaction to finish and retry."

  const SWITCH_SAID = "The conversation's program is being switched; wait for it to settle before sending mail."

  const compactingRecipient = async (refusal: "compacting" | "switching-program" | "fails" = "compacting") => {
    const world = await openWorld()
    const recipient = await spawn(world, "Recipient")
    await becomeConversation(world, recipient, { status: refusal === "compacting" ? "compacting" : "idle", revision: 1 })
    const fake = fakeTimers()
    let clock = MAIL_CLOCK_AT
    const reported: string[] = []
    const warned: string[] = []
    const noted: string[] = []
    const attempts: string[] = []
    const delivered: string[] = []
    const stuck: string[] = []
    const program = { isBusy: refusal !== "fails" }
    const delivery = createMailDelivery({
      scope: runtime.scope("services"),
      writer: world.writer,
      machineId: sessionRecord(world, recipient)!.machine,
      timers: fake.timers,
      now: () => clock,
      report: (message) => { reported.push(message) },
      warn: (message) => { warned.push(message) },
      note: (message) => { noted.push(message) },
      port: {
        readinessOf: () => MAIL_READY,
        revive: async () => {},
        deliverMail: async (id, message) => {
          attempts.push(id)
          if (refusal === "fails") throw new Error("model overloaded")
          if (program.isBusy && refusal === "compacting") throw new ProgramBusy(id, "compacting", PI_SAID)
          if (program.isBusy && refusal === "switching-program") throw new ProgramBusy(id, "switching-program", SWITCH_SAID)
          delivered.push(message)
          return { spoken: Promise.resolve() }
        },
        markBusyStuck: (id, reason) => { stuck.push(`${id} ${reason}`) },
      },
    })
    const setStatus = async (status: ConversationStatus) => {
      await world.writer.write((document) => ({
        ...document,
        stations: document.stations.map((station) => ({
          ...station,
          sessions: station.sessions.map((session) => session.id === recipient ? mapConversationRun(session, (run) => ({ ...run, summary: { ...run.summary, status } })) : session),
        })),
      }))
      await delivery.settled()
    }
    const endCompaction = async () => {
      program.isBusy = false
      await setStatus("idle")
    }
    const settleSwitch = async () => {
      program.isBusy = false
      await world.writer.write((document) => ({
        ...document,
        stations: document.stations.map((station) => ({
          ...station,
          sessions: station.sessions.map((session) => session.id === recipient ? mapConversationRun(session, (run) => ({ ...run, program: "pi-next", summary: { ...run.summary, revision: run.summary.revision + 1 } })) : session),
        })),
      }))
      await delivery.settled()
    }
    const nudge = async (subtitle: string) => {
      await world.writer.write((document) => ({
        ...document,
        stations: document.stations.map((station) => ({
          ...station,
          sessions: station.sessions.map((session) => session.id === recipient ? { ...session, subtitle } : session),
        })),
      }))
      await delivery.settled()
    }
    const live = () => fake.scheduled.filter((entry) => !entry.cleared)
    const advance = (ms: number) => { clock += ms }
    const fireStuck = async () => {
      const entry = live().find((scheduled) => scheduled.delayMs === MAIL_BUSY_STUCK_MS)
      entry!.cleared = true
      entry!.callback()
      await delivery.settled()
    }
    const send = async (body: string) => {
      await world.host.mail.send({ requestId: nextKey(), id: recipient, delivery: "queue", when: "now", body }, asUser)
      delivery.start()
      await delivery.settled()
    }
    return { world, recipient, delivery, reported, warned, noted, attempts, delivered, stuck, live, advance, fireStuck, send, endCompaction, settleSwitch, nudge }
  }

  test("logs no error, keeps the mail queued without the ladder, and delivers it once compaction ends", async () => {
    const lane = await compactingRecipient()
    await lane.send("read this after compacting")
    await lane.nudge("one")
    await lane.nudge("two")

    expect(lane.attempts.length).toBeGreaterThan(0)
    expect(lane.delivered).toEqual([])
    expect(lane.reported).toEqual([])
    expect(lane.warned).toEqual([])
    expect(lane.live().filter((entry) => RIDE_OUT_LADDER_MS.includes(entry.delayMs) || entry.delayMs === MAIL_WAKE_SLOW_MS)).toEqual([])
    const mailbox = sessionRecord(lane.world, lane.recipient)!.mail!
    expect(mailbox.spoken).toBeLessThan(mailbox.revision)

    await lane.endCompaction()

    expect(lane.delivered).toHaveLength(1)
    expect(lane.delivered[0]).toContain("read this after compacting")
    expect(lane.reported).toEqual([])
    expect(lane.live()).toEqual([])
  })

  test("a compaction lasting past the bound is warned of once and shown on the session, then the mail is delivered when it ends", async () => {
    const lane = await compactingRecipient()
    await lane.send("still owed")

    lane.advance(MAIL_BUSY_STUCK_MS)
    await lane.fireStuck()
    await lane.nudge("one")
    await lane.nudge("two")

    expect(lane.warned).toHaveLength(1)
    expect(lane.warned[0]).toContain(lane.recipient)
    expect(lane.warned[0]).toContain(`${String(MAIL_BUSY_STUCK_MS / 60_000)} minutes`)
    expect(lane.stuck).toEqual([`${lane.recipient} compacting`])
    expect(lane.reported).toEqual([])
    expect(lane.delivered).toEqual([])

    await lane.endCompaction()

    expect(lane.delivered).toHaveLength(1)
    expect(lane.warned).toHaveLength(1)
    expect(lane.reported).toEqual([])
  })

  test("mail to a session whose program is being switched logs no error, stays queued, and is delivered when the switch settles (R-263)", async () => {
    const lane = await compactingRecipient("switching-program")
    await lane.send("read this after the switch")
    await lane.nudge("one")

    expect(lane.attempts.length).toBeGreaterThan(0)
    expect(lane.delivered).toEqual([])
    expect(lane.reported).toEqual([])
    expect(lane.live().filter((entry) => RIDE_OUT_LADDER_MS.includes(entry.delayMs) || entry.delayMs === MAIL_WAKE_SLOW_MS)).toEqual([])

    lane.advance(MAIL_BUSY_STUCK_MS)
    await lane.fireStuck()
    expect(lane.warned).toHaveLength(1)
    expect(lane.warned[0]).toContain("switching its program")
    expect(lane.stuck).toEqual([`${lane.recipient} switching-program`])

    await lane.settleSwitch()

    expect(lane.delivered).toHaveLength(1)
    expect(lane.delivered[0]).toContain("read this after the switch")
    expect(lane.reported).toEqual([])
    expect(lane.warned).toHaveLength(1)
    expect(lane.live()).toEqual([])
  })

  test("other delivery failures still log as errors and ride out the ladder", async () => {
    const lane = await compactingRecipient("fails")
    await lane.send("read this")

    expect(lane.reported.filter((line) => line.includes(`mail could not be delivered to "${lane.recipient}"`))).toHaveLength(1)
    expect(lane.live().map((entry) => entry.delayMs)).toEqual([RIDE_OUT_LADDER_MS[0]!])
    expect(lane.warned).toEqual([])
  })
})

describe("mail to a session whose program rests while its record says it runs (R-267)", () => {
  const restingRecipient = async (revival: "wakes" | "stays-resting") => {
    const world = await openWorld()
    const recipient = await spawn(world, "Recipient")
    await becomeConversation(world, recipient, { status: "idle", revision: 1 })
    const fake = fakeTimers()
    let clock = MAIL_CLOCK_AT
    const reported: string[] = []
    const warned: string[] = []
    const revived: string[] = []
    const delivered: string[] = []
    const stuck: string[] = []
    const program = { isRunning: false }
    const delivery = createMailDelivery({
      scope: runtime.scope("services"),
      writer: world.writer,
      machineId: sessionRecord(world, recipient)!.machine,
      timers: fake.timers,
      now: () => clock,
      report: (message) => { reported.push(message) },
      warn: (message) => { warned.push(message) },
      note: () => {},
      port: {
        readinessOf: () => MAIL_READY,
        revive: async (id) => {
          revived.push(id)
          if (revival === "wakes") program.isRunning = true
        },
        deliverMail: async (id, message) => {
          if (!program.isRunning) throw new SessionResting(id)
          delivered.push(message)
          return { spoken: Promise.resolve() }
        },
        markBusyStuck: (id, reason) => { stuck.push(`${id} ${reason}`) },
      },
    })
    const nudge = async (subtitle: string) => {
      await world.writer.write((document) => ({
        ...document,
        stations: document.stations.map((station) => ({
          ...station,
          sessions: station.sessions.map((session) => session.id === recipient ? { ...session, subtitle } : session),
        })),
      }))
      await delivery.settled()
    }
    const live = () => fake.scheduled.filter((entry) => !entry.cleared)
    const fireStuck = async () => {
      clock += MAIL_BUSY_STUCK_MS
      const entry = live().find((scheduled) => scheduled.delayMs === MAIL_BUSY_STUCK_MS)
      entry!.cleared = true
      entry!.callback()
      await delivery.settled()
    }
    const send = async (body: string) => {
      await world.host.mail.send({ requestId: nextKey(), id: recipient, delivery: "queue", when: "now", body }, asUser)
      delivery.start()
      await delivery.settled()
    }
    return { recipient, reported, warned, revived, delivered, stuck, program, live, nudge, fireStuck, send }
  }

  test("mail that may wake it revives the session and is delivered, with no error logged", async () => {
    const lane = await restingRecipient("wakes")
    await lane.send("read this when you wake")

    expect(lane.revived).toEqual([lane.recipient])
    expect(lane.delivered).toHaveLength(1)
    expect(lane.delivered[0]).toContain("read this when you wake")
    expect(lane.reported).toEqual([])
    expect(lane.warned).toEqual([])
  })

  test("mail its revival cannot reach waits with no error, is surfaced once past the bound, and is delivered once the session runs", async () => {
    const lane = await restingRecipient("stays-resting")
    await lane.send("still owed")
    await lane.nudge("one")
    await lane.nudge("two")

    expect(lane.delivered).toEqual([])
    expect(lane.reported).toEqual([])
    expect(lane.warned).toEqual([])
    expect(lane.live().filter((entry) => RIDE_OUT_LADDER_MS.includes(entry.delayMs) || entry.delayMs === MAIL_WAKE_SLOW_MS)).toEqual([])

    await lane.fireStuck()
    await lane.nudge("three")

    expect(lane.warned).toHaveLength(1)
    expect(lane.warned[0]).toContain(lane.recipient)
    expect(lane.warned[0]).toContain("resting")
    expect(lane.stuck).toEqual([])
    expect(lane.reported).toEqual([])

    lane.program.isRunning = true
    await lane.nudge("four")

    expect(lane.delivered).toHaveLength(1)
    expect(lane.warned).toHaveLength(1)
    expect(lane.reported).toEqual([])
    expect(lane.live()).toEqual([])
  })
})

describe("a conversation moved to another station lists that station's actions before its mail is spoken", () => {
  const DECLARED: Readonly<Record<string, readonly string[]>> = {
    workers: ["actions.workers.delegate"],
    planner: ["actions.planner.plan", "actions.planner.review"],
  }

  const holderOf = (world: World, id: string): string =>
    world.writer.current().stations.find((station) => station.sessions.some((session) => session.id === id))!.id

  const settle = async (): Promise<void> => {
    for (let round = 0; round < 50; round += 1) await new Promise<void>((resolve) => setImmediate(resolve))
  }

  const programBridge = (world: World, id: string, lists: (stationId: string) => readonly string[]) => {
    let isCompacting = false
    let asked = 0
    let owed = false
    const list = (): void => {
      owed = false
      const stationId = holderOf(world, id)
      world.host.noteToolsListed(id)
      world.host.noteActionsListed(id, stationId, DECLARED[stationId]!, lists(stationId))
    }
    world.host.subscribeRelists((sessionId) => {
      if (sessionId !== id) return
      asked += 1
      if (isCompacting) return
      owed = true
    })
    return {
      list,
      asked: () => asked,
      owed: () => owed,
      compacting: (on: boolean) => { isCompacting = on },
    }
  }

  const liveConversation = async () => {
    const world = await openWorld()
    const id = await spawn(world)
    await becomeConversation(world, id, { status: "idle", revision: 4 })
    const spoken: string[] = []
    const faults: string[] = []
    world.host.wireConversations({
      revive: async () => {},
      deliverMail: async (_id: string, message: string) => { spoken.push(message); return { spoken: Promise.resolve() } },
      markUnreachableActions: (sessionId: string, unreachable: boolean) => { faults.push(`${sessionId} ${String(unreachable)}`) },
    } as never)
    return { world, id, spoken, faults }
  }

  test("a session listing Workers' actions is moved to Planner, asked to list again, and its mail is spoken only after it lists Planner's", async () => {
    const { world, id, spoken } = await liveConversation()
    const bridge = programBridge(world, id, (stationId) => DECLARED[stationId]!)
    bridge.list()

    await world.host.userVerbs().move(id, "planner")
    await world.host.mail.send({ requestId: nextKey(), id, delivery: "queue", when: "now", body: "the PRs brief" }, asUser)
    await settle()
    expect(bridge.owed()).toBe(true)
    expect(spoken).toEqual([])

    bridge.list()
    await world.host.mailDelivery.settled()
    expect(spoken).toHaveLength(1)
    expect(spoken[0]).toContain("the PRs brief")
  })

  test("a move that lands while the program is compacting still asks it to list again once compaction ends", async () => {
    const { world, id, spoken } = await liveConversation()
    const bridge = programBridge(world, id, (stationId) => DECLARED[stationId]!)
    bridge.list()

    bridge.compacting(true)
    await becomeConversation(world, id, { status: "compacting", revision: 5 })
    await world.host.userVerbs().move(id, "planner")
    await world.host.mail.send({ requestId: nextKey(), id, delivery: "queue", when: "now", body: "after compaction" }, asUser)
    await settle()
    expect(bridge.asked()).toBeGreaterThan(0)
    expect(bridge.owed()).toBe(false)

    bridge.compacting(false)
    await becomeConversation(world, id, { status: "idle", revision: 6 })
    await settle()
    expect(bridge.owed()).toBe(true)
    expect(spoken).toEqual([])

    bridge.list()
    await world.host.mailDelivery.settled()
    expect(spoken).toHaveLength(1)
  })

  test("a session that owes a listing is asked again when its own record changes, not on every write to the board", async () => {
    const { world, id } = await liveConversation()
    const bridge = programBridge(world, id, (stationId) => DECLARED[stationId]!)
    bridge.list()

    await world.host.userVerbs().move(id, "planner")
    await settle()
    const asked = bridge.asked()
    expect(asked).toBeGreaterThan(0)
    for (let write = 0; write < 20; write += 1) {
      await world.writer.write((document) => ({ ...document, stations: document.stations.map((station) => ({ ...station, updatedRevision: station.updatedRevision + 1 })) }))
    }
    await settle()
    expect(bridge.asked()).toBe(asked)

    await becomeConversation(world, id, { status: "idle", revision: 9 })
    await settle()
    expect(bridge.asked()).toBe(asked + 1)
  })

  test("a program that lists none of its new station's actions after listing again gets a fault on its row", async () => {
    const { world, id, faults } = await liveConversation()
    const bridge = programBridge(world, id, (stationId) => stationId === "workers" ? DECLARED.workers! : [])
    bridge.list()
    expect(faults).toEqual([])

    await world.host.userVerbs().move(id, "planner")
    await settle()
    expect(bridge.owed()).toBe(true)
    bridge.list()
    expect(faults).toEqual([`${id} true`])
  })

  test("a second move checks the listing again", async () => {
    const { world, id, faults } = await liveConversation()
    const bridge = programBridge(world, id, () => [])
    bridge.list()
    expect(faults).toEqual([`${id} true`])

    await world.host.userVerbs().move(id, "planner")
    await settle()
    bridge.list()
    expect(faults).toEqual([`${id} true`, `${id} true`])

    const fixed = programBridge(world, id, (stationId) => DECLARED[stationId]!)
    await world.host.userVerbs().move(id, "workers")
    await settle()
    expect(fixed.owed()).toBe(true)
    fixed.list()
    expect(faults).toEqual([`${id} true`, `${id} true`, `${id} false`])
  })

  test("a program that never lists again is waited for no longer than the deadline, and its row says it cannot reach its station's actions", async () => {
    const { world, id, spoken, faults } = await liveConversation()
    const bridge = programBridge(world, id, (stationId) => DECLARED[stationId]!)
    bridge.list()

    await world.host.userVerbs().move(id, "planner")
    await world.host.mail.send({ requestId: nextKey(), id, delivery: "queue", when: "now", body: "never listed" }, asUser)
    await settle()
    expect(spoken).toEqual([])
    const deadline = world.scheduled.find((entry) => entry.delayMs === FIRST_TURN_TOOLS_MS && !entry.cleared)!
    deadline.callback()
    await world.host.mailDelivery.settled()
    expect(spoken).toHaveLength(1)
    expect(faults).toEqual([`${id} true`])
  })
})

describe("queued mail the sender chose to land one by one (R-701)", () => {
  const recipientWith = async (summary: { status: ConversationStatus; revision: number }, alive = true) => {
    const world = await openWorld()
    const sender = await spawn(world, "Lead")
    const recipient = await spawn(world, "Recipient")
    await becomeConversation(world, recipient, summary, alive)
    const fake = fakeTimers()
    const delivered: { message: string; delivery: string; when: string }[] = []
    const revived: string[] = []
    const delivery = createMailDelivery({
      scope: runtime.scope("services"),
      writer: world.writer,
      machineId: sessionRecord(world, recipient)!.machine,
      timers: fake.timers,
      now: () => MAIL_CLOCK_AT,
      report: () => {},
      warn: () => {},
      note: () => {},
      port: {
        readinessOf: () => MAIL_READY,
        revive: async (id) => {
          revived.push(id)
          await becomeConversation(world, id, { status: "idle", revision: 2 })
        },
        deliverMail: async (_id, message, chosen, when) => {
          delivered.push({ message, delivery: chosen, when })
          return { spoken: Promise.resolve() }
        },
        markBusyStuck: () => {},
      },
    })
    const send = (body: string, chosen: "queue" | "one-by-one" | "steer") =>
      world.host.mail.send({ requestId: nextKey(), id: recipient, delivery: chosen, when: "now", body }, { kind: "agent", sessionId: sender })
    const setStatus = async (status: ConversationStatus) => {
      await world.writer.write((document) => ({
        ...document,
        stations: document.stations.map((station) => ({
          ...station,
          sessions: station.sessions.map((session) => session.id === recipient ? mapConversationRun(session, (run) => ({ ...run, summary: { ...run.summary, status, revision: run.summary.revision + 1 } })) : session),
        })),
      }))
      await delivery.settled()
    }
    const runTurn = async () => {
      await setStatus("running")
      await setStatus("idle")
    }
    const start = async () => {
      delivery.start()
      await delivery.settled()
    }
    return { world, recipient, delivered, revived, send, setStatus, runTurn, start, delivery }
  }

  test("three one-by-one messages to an idle recipient land as three turns in order, each after the turn before it ends", async () => {
    const { delivered, send, setStatus, runTurn, start } = await recipientWith({ status: "idle", revision: 1 })
    await send("first piece", "one-by-one")
    await send("second piece", "one-by-one")
    await send("third piece", "one-by-one")
    await start()

    expect(delivered.map((entry) => entry.message)).toHaveLength(1)
    expect(delivered[0]!.message).toContain("first piece")
    expect(delivered[0]!.message).not.toContain("second piece")
    expect(delivered[0]!.delivery).toBe("queue")

    await setStatus("running")
    expect(delivered).toHaveLength(1)
    await setStatus("idle")
    expect(delivered).toHaveLength(2)
    expect(delivered[1]!.message).toContain("second piece")
    expect(delivered[1]!.message).not.toContain("third piece")

    await runTurn()
    expect(delivered).toHaveLength(3)
    expect(delivered[2]!.message).toContain("third piece")
    await runTurn()
    expect(delivered).toHaveLength(3)
  })

  test("a combined message joins everything pending, the one-by-one messages before it included, into one turn", async () => {
    const { delivered, send, start } = await recipientWith({ status: "idle", revision: 1 })
    await send("first piece", "one-by-one")
    await send("second piece", "one-by-one")
    await send("all of it", "queue")
    await start()

    expect(delivered).toHaveLength(1)
    for (const body of ["first piece", "second piece", "all of it"]) expect(delivered[0]!.message).toContain(body)
    expect(delivered[0]!.delivery).toBe("queue")
  })

  test("plain queue still folds everything pending into one turn", async () => {
    const { delivered, send, start, runTurn } = await recipientWith({ status: "idle", revision: 1 })
    await send("one", "queue")
    await send("two", "queue")
    await send("three", "queue")
    await start()
    await runTurn()

    expect(delivered).toHaveLength(1)
    for (const body of ["one", "two", "three"]) expect(delivered[0]!.message).toContain(body)
    expect(delivered[0]!).toMatchObject({ delivery: "queue", when: "now" })
  })

  test("a steer folds the one-by-one mail with it and speaks into the running turn", async () => {
    const { delivered, send, start } = await recipientWith({ status: "running", revision: 1 })
    await send("later piece", "one-by-one")
    await send("change course", "steer")
    await start()

    expect(delivered).toHaveLength(1)
    expect(delivered[0]!.message).toContain("later piece")
    expect(delivered[0]!.message).toContain("change course")
    expect(delivered[0]!.delivery).toBe("steer")
  })

  test("one-by-one mail waits for a turn already running to end before it lands", async () => {
    const { delivered, send, start, setStatus } = await recipientWith({ status: "running", revision: 1 })
    await send("next piece", "one-by-one")
    await start()
    expect(delivered).toHaveLength(0)

    await setStatus("idle")
    expect(delivered).toHaveLength(1)
    expect(delivered[0]!.message).toContain("next piece")
  })

  test("one-by-one mail to a resting session revives it and delivers only the oldest message", async () => {
    const { delivered, revived, recipient, send, start } = await recipientWith({ status: "exited", revision: 1 }, false)
    await send("first piece", "one-by-one")
    await send("second piece", "one-by-one")
    await start()

    expect(revived).toEqual([recipient])
    expect(delivered).toHaveLength(1)
    expect(delivered[0]!.message).toContain("first piece")
    expect(delivered[0]!.message).not.toContain("second piece")
  })

  test("a one-by-one send answers one-by-one, and is refused when it would have to speak into a running turn", async () => {
    const { world, recipient } = await recipientWith({ status: "running", revision: 1 })
    const answer = await world.host.mail.send({ requestId: nextKey(), id: recipient, delivery: "one-by-one", when: "now", body: "later" }, asUser)
    expect(answer).toEqual({ delivery: "one-by-one" })
    const refused = await world.host.mail.send({ requestId: nextKey(), id: recipient, delivery: "one-by-one", when: "running", body: "now" }, asUser)
      .then(() => undefined, (error: unknown) => error)
    expect(isRunningNeedsSteer(refused)).toBe(true)
  })
})
