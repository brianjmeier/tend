import { afterEach, expect, test } from "bun:test"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { createDaemonRuntime } from "../runtime/daemon-runtime"
import { openStateWriter } from "../state/state-writer"
import type { AgentProgram } from "../../../../packages/tend/src/index"
import {
  createSessionHost,
  type ConversationCustody,
  type HostingPort,
} from "./session-host"

const cleanup: Array<() => Promise<void>> = []
afterEach(async () => {
  for (const close of cleanup.splice(0).reverse()) await close()
})

const program = (id: string): AgentProgram => ({
  id,
  label: id,
  transport: {
    kind: "child",
    framing: "ndjson",
    probe: [{ kind: "describe" }],
    encode: () => [],
    decode: () => ({ events: [], memo: null }),
  } as unknown as AgentProgram["transport"],
  command: () => ({ executable: id, args: [] }),
})

const hostingPort = (overrides: Partial<HostingPort> = {}): HostingPort => ({
  declaredFacts: () => ({ machine: "local", terminal: "unused" }),
  agentProgram: () => undefined,
  agentPrograms: () => [],
  runArrival: async () => {},
  declaresSessionLifecycle: () => false,
  runSessionRemoval: async () => {},
  runSessionRestore: async () => {},
  ...overrides,
})

const world = async (options: { resting?: boolean } = {}) => {
  const directory = await mkdtemp(join(tmpdir(), "tend-programs-"))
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
        id: "sess-conversation", displayName: "Conversation", alive: options.resting !== true, machine: "local",
        terminal: "conversation", terminalSessionId: null, token: "test-token",
        launch: { executable: "test" }, card: { context: null, agent: null },
        run: {
          kind: "conversation", program: "pi", sessionFile: join(directory, "history.jsonl"),
          summary: { status: options.resting === true ? "exited" : "idle", revision: 7, epoch: 1, pendingRequests: 0 },
        },
      }],
    }],
  }))
  const host = createSessionHost({ scope: runtime.scope("services"), writer, socketPath: "/unused" })
  return { host }
}

const recordingCustody = (): {
  custody: ConversationCustody
  calls: Array<{ id: string; programs: readonly AgentProgram[] }>
} => {
  const calls: Array<{ id: string; programs: readonly AgentProgram[] }> = []
  /* Only the verb under test, checked against the host's own signature. */
  const programs: Pick<ConversationCustody, "programs"> = {
    programs: (id, offered) => {
      calls.push({ id, programs: offered })
      return Promise.resolve({ currentProgram: "pi", programs: [] })
    },
  }
  return { custody: programs as ConversationCustody, calls }
}

test("the owner context's machine catalog is what the conversation host is handed", async () => {
  const { host } = await world()
  const { custody, calls } = recordingCustody()
  host.wireConversations(custody)
  host.wireHosting(hostingPort({ agentPrograms: () => [program("pi"), program("claude")] }))
  const answer = await host.userVerbs().programs({ id: "sess-conversation" })
  expect(answer).toEqual({ currentProgram: "pi", programs: [] })
  expect(calls).toHaveLength(1)
  expect(calls[0]?.id).toBe("sess-conversation")
  expect(calls[0]?.programs.map((entry) => entry.id)).toEqual(["pi", "claude"])
})

test("a context reads programs only for its own sessions", async () => {
  const { host } = await world()
  const { custody } = recordingCustody()
  host.wireConversations(custody)
  host.wireHosting(hostingPort({ agentPrograms: () => [program("pi")] }))
  await expect(host.verbsFor("another").programs({ id: "sess-conversation" })).rejects.toThrow(/own sessions/)
  await expect(host.verbsFor("workers").programs({ id: "sess-conversation" })).resolves.toBeDefined()
})

test("an unavailable context offers an empty catalog, never a fake peer", async () => {
  const { host } = await world()
  const { custody, calls } = recordingCustody()
  host.wireConversations(custody)
  host.wireHosting(hostingPort({ agentPrograms: () => [] }))
  await host.userVerbs().programs({ id: "sess-conversation" })
  expect(calls[0]?.programs).toEqual([])
})

test("a program switch on a resting session reaches the conversation host with the record's own program as its source", async () => {
  const { host } = await world({ resting: true })
  const switched: Array<{ id: string; program: string; source: string | undefined }> = []
  const switching: Pick<ConversationCustody, "switchProgram"> = {
    switchProgram: (id, program, options) => {
      switched.push({ id, program: program.id, source: options?.source?.id })
      return Promise.resolve()
    },
  }
  host.wireConversations(switching as ConversationCustody)
  host.wireHosting(hostingPort({ agentPrograms: () => [program("pi"), program("claude")] }))
  await host.userVerbs().configure({ id: "sess-conversation", setting: "program", value: "claude" })
  expect(switched).toEqual([{ id: "sess-conversation", program: "claude", source: "pi" }])
})
