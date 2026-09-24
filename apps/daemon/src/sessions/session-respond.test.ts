import { afterEach, expect, test } from "bun:test"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { createDaemonRuntime } from "../runtime/daemon-runtime"
import { openStateWriter } from "../state/state-writer"
import type { ConversationAnswer } from "../../../../packages/tend/src/index"
import { createSessionHost, type ConversationCustody } from "./session-host"

const cleanup: Array<() => Promise<void>> = []
afterEach(async () => {
  for (const close of cleanup.splice(0).reverse()) await close()
})

const world = async () => {
  const directory = await mkdtemp(join(tmpdir(), "tend-respond-"))
  const runtime = createDaemonRuntime()
  cleanup.push(async () => {
    await runtime.dispose()
    await rm(directory, { recursive: true, force: true })
  })
  const writer = await openStateWriter({ scope: runtime.scope("writer"), stateDirectory: directory })
  await writer.write((document) => ({
    ...document,
    contexts: [{
      id: "workers", title: "Workers", updatedRevision: 0, draw: null, view: null,
      pendingVersion: null, conditions: [], sessions: [{
        id: "sess-conversation", displayName: "Conversation", alive: true, machine: "local",
        terminal: "conversation", terminalSessionId: null, token: "test-token",
        launch: { kind: "configured-agent" }, card: { context: null, agent: null },
        run: {
          kind: "conversation", program: "fake", stateDir: join(directory, "conversations", "sess-conversation"),
          summary: { status: "waiting", revision: 3, epoch: 1, pendingRequests: 1 },
        },
      }],
    }],
  }))
  const host = createSessionHost({ scope: runtime.scope("services"), writer, socketPath: "/unused" })
  /* A hand-written custody that keeps what it was handed: the answer the
     wire decoded is what the conversation host would relay. */
  const relayed: Array<{ id: string; requestId: string; answer: ConversationAnswer }> = []
  host.wireConversations({
    respond: (id: string, requestId: string, answer: ConversationAnswer) => {
      relayed.push({ id, requestId, answer })
      return Promise.resolve()
    },
  } as unknown as ConversationCustody)
  return { host, relayed }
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
