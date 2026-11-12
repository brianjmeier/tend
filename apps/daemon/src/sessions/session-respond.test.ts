import { testIds } from "../test-support/ids"
import { stateDocumentOf, stationRecordOf } from "../test-support/documents"
import { tendyIn } from "../state/tendies"
const TEST_IDS = testIds(0)
import { afterEach, expect, test } from "bun:test"
import { STATION_CLOSURE } from "./session-mail"
import { rm } from "node:fs/promises"
import { join } from "node:path"
import { createDaemonRuntime } from "../runtime/daemon-runtime"
import { openStateWriter } from "../state/state-writer"
import type { ConversationAnswer } from "../../../../packages/tend/src/index"
import { createSessionHost, type ConversationCustody } from "./session-host"
import { testClock } from "../../../../packages/protocol/src/test-clock"
import { TEST_LAUNCH_ENVIRONMENT } from "../test-support/launch-environment"
import { temporaryDirectories } from "../test-support/temporary-directories"

const temporary = temporaryDirectories()

let sentKeys = 0
const nextKey = (): string => `send-${++sentKeys}`

const cleanup: Array<() => Promise<void>> = []
afterEach(async () => {
  for (const close of cleanup.splice(0).reverse()) await close()
})

const world = async () => {
  const directory = await temporary.create("tend-respond-")
  const runtime = createDaemonRuntime()
  cleanup.push(async () => {
    await runtime.dispose()
    await rm(directory, { recursive: true, force: true })
  })
  const writer = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory: directory })
  await writer.write((document) => stateDocumentOf({
    ...document,
    stations: [{
      ...stationRecordOf("workers", { title: "Workers" }),
      sessions: [{
        id: "sess-conversation", callsign: "called-sess-conversation", identityRevision: 0, displayName: "Conversation", alive: true, machine: "local",
        terminal: "conversation", terminalSessionId: null, token: "test-token",
        launch: { kind: "configured-agent" }, card: { station: null, agent: null }, asks: [], board: { template: { id: "blank", regions: [] }, proposals: [] },
        run: {
          kind: "conversation", keepAlive: false, rest: { kind: "none" as const }, program: "fake", stateDir: join(directory, "conversations", "sess-conversation"),
          summary: { status: "waiting", revision: 3, epoch: 1, pendingRequests: 1 },
        },
      }],
    }],
  }))
  const host = createSessionHost({ launchEnvironment: TEST_LAUNCH_ENVIRONMENT, randomId: TEST_IDS,  clock: testClock({ startsAt: 0 }), scope: runtime.scope("services"), writer, socketPath: "/unused" })
  const relayed: Array<{ id: string; requestId: string; answer: ConversationAnswer }> = []
  host.wireConversations({
    respond: (id: string, requestId: string, answer: ConversationAnswer) => {
      relayed.push({ id, requestId, answer })
      return Promise.resolve()
    },
  } as unknown as ConversationCustody)
  return { host, relayed, writer }
}

test("a grouped answer crosses the wire whole, each question keeping its own answer", async () => {
  const { host, relayed } = await world()
  const answer: ConversationAnswer = { kind: "answers", answers: [
    { questionId: "scope", answer: { kind: "choice", value: "shared" } },
    { questionId: "why", answer: { kind: "text", text: "because" } },
  ] }
  await host.userVerbs().respond({ id: "sess-conversation", requestId: "group-1", answer })
  expect(relayed).toEqual([{ id: "sess-conversation", requestId: "group-1", answer }])
})

test("a dialog answer advances input revision before crossing the program boundary", async () => {
  const { host, writer } = await world()
  let observed = -1
  host.wireConversations({
    respond: async () => {
      observed = tendyIn(writer.current(), "sess-conversation")?.session.inputRevision ?? 0
      await expect(host.mail.send({ requestId: nextKey(),
        id: "sess-conversation", delivery: "queue", when: "now", body: "stale fallback", expectedInputRevision: 0,
      }, { kind: "station", stationId: "workers", running: STATION_CLOSURE })).rejects.toThrow("input revision changed")
    },
  } as unknown as ConversationCustody)
  await host.userVerbs().respond({
    id: "sess-conversation", requestId: "group-1", answer: { kind: "choice", value: "yes" },
  })
  expect(observed).toBe(1)
})

test("a prompt advances input revision before crossing the program boundary", async () => {
  const { host, writer } = await world()
  let observed = -1
  host.wireConversations({
    prompt: async () => {
      observed = tendyIn(writer.current(), "sess-conversation")?.session.inputRevision ?? 0
    },
  } as unknown as ConversationCustody)
  await host.userVerbs().prompt({ id: "sess-conversation", message: "Human input", delivery: "queue", recall: "Human input" })
  expect(observed).toBe(1)
})

test("a grouped answer with a stray key, or a leaf that cancels, is refused before it is relayed", async () => {
  const { host, relayed } = await world()
  await expect(host.userVerbs().respond({
    id: "sess-conversation",
    requestId: "group-1",
    answer: { kind: "answers", answers: [], extra: true } as unknown as ConversationAnswer,
  })).rejects.toThrow(/exactly one of/)
  await expect(host.userVerbs().respond({
    id: "sess-conversation",
    requestId: "group-1",
    answer: { kind: "answers", answers: [{ questionId: "why", answer: { kind: "cancelled" } }] } as unknown as ConversationAnswer,
  })).rejects.toThrow(/question answer is exactly one of/)
  expect(relayed).toEqual([])
})
