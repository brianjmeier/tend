import { afterEach, expect, test } from "bun:test"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { createDaemonRuntime } from "../runtime/daemon-runtime"
import { openStateWriter } from "../state/state-writer"
import { mapConversationRun } from "../state/state-document"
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
  return { host, writer }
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

test("a resting conversation reads its authored program catalog without waking a child", async () => {
  const { host } = await world({ resting: true })
  let reads = 0
  host.wireHosting(hostingPort({ agentPrograms: () => [{
    ...program("pi"),
    modelCatalog: async () => {
      reads++
      return { rows: [{ provider: "litellm", id: "fireworks/global/flash", name: "Flash", cost: { input: 0.22, output: 0.66 },
        contextWindow: 128_000, maxTokens: 8_000, reasoning: true, input: ["text", "image"] as const,
        baseUrl: "must-not-leak", apiKey: "must-not-leak" }], updatedAt: "2026-09-25T18:00:00.000Z", stale: false, selectable: true }
    },
  }] }))
  const answer = await host.userVerbs().agentInfo({ id: "sess-conversation" })
  expect(answer).toEqual({ commands: { commands: [] }, models: { models: [{ provider: "litellm", id: "fireworks/global/flash", name: "Flash", cost: { input: 0.22, output: 0.66 } }], catalog: { updatedAt: "2026-09-25T18:00:00.000Z", stale: false, selectable: true } }, thinkingLevels: { levels: [] }, stats: null })
  expect(reads).toBe(1)
  await expect(host.verbsFor("another").agentInfo({ id: "sess-conversation" })).rejects.toThrow(/own sessions/)
  expect(reads).toBe(1)
})

test("a target program read uses only that program's authored catalog, reports its source, and never leaks private fields", async () => {
  const { host } = await world()
  let reads = 0
  host.wireHosting(hostingPort({ agentPrograms: () => [program("pi"), {
    ...program("opencode"), modelCatalog: async () => {
      reads++
      return { rows: [{ provider: "opencode-go", id: "gpt-5.6-luna", name: "Go Luna", cost: { input: 1, output: 2 },
        contextWindow: 128_000, maxTokens: 8_000, reasoning: true, input: ["text", "image"] as const,
        apiKey: "private", baseUrl: "private" }], updatedAt: "2026-09-25T18:00:00.000Z", stale: false, selectable: true }
    },
  }] }))
  const answer = await host.userVerbs().agentInfo({ id: "sess-conversation", program: "opencode" })
  expect(answer).toMatchObject({ status: "ok", sourceProgram: "opencode", models: { models: [{ value: "opencode-go/gpt-5.6-luna", label: "Go Luna", provider: "opencode-go", id: "gpt-5.6-luna",
    cost: { input: 1, output: 2 }, contextWindow: 128_000, maxTokens: 8_000, reasoning: true, input: ["text", "image"], image: true }] } })
  expect(JSON.stringify(answer)).not.toContain("private")
  expect(reads).toBe(1)
  await expect(host.verbsFor("another").agentInfo({ id: "sess-conversation", program: "opencode" })).rejects.toThrow(/own sessions/)
  expect(reads).toBe(1)
})

test("a target with no authored or same-program live catalog reports unavailable, never Pi's routes", async () => {
  const { host } = await world()
  let liveReads = 0
  host.wireHosting(hostingPort({ agentPrograms: () => [program("pi"), program("opencode")] }))
  host.wireConversations({ agentInfo: async () => {
    liveReads++
    return { commands: {}, models: { models: [{ provider: "litellm", id: "pi-only" }] }, thinkingLevels: {}, stats: null }
  } } as unknown as ConversationCustody)
  const answer = await host.userVerbs().agentInfo({ id: "sess-conversation", program: "opencode" })
  expect(answer).toMatchObject({ status: "unavailable", sourceProgram: "opencode", models: { models: [] } })
  expect(liveReads).toBe(0)
  await expect(host.userVerbs().agentInfo({ id: "sess-conversation", program: "unknown" })).rejects.toThrow(/does not offer a program/)
})

test("a target read may use an existing live conversation only when its recorded program matches", async () => {
  const { host, writer } = await world()
  await writer.write(document => ({ ...document, contexts: document.contexts.map(context => {
    const existing = context.sessions[0]!
    if (existing.run?.kind !== "conversation") throw new Error("The fixture needs a conversation")
    return { ...context, sessions: [...context.sessions, { ...mapConversationRun(existing, run => ({ ...run, program: "opencode" })), id: "sess-open" }] }
  }) }))
  const seen: string[] = []
  host.wireHosting(hostingPort({ agentPrograms: () => [program("pi"), program("opencode")] }))
  host.wireConversations({ agentInfo: async (id: string) => {
    seen.push(id)
    return { commands: {}, models: { models: [{ provider: "opencode-go", id: "gpt-5.6-luna", apiKey: "private", baseUrl: "private" }] }, thinkingLevels: {}, stats: null }
  }, transcript: () => ({ program: { settings: [{ id: "model", kind: "choice", options: [{ value: "opencode-go/gpt-5.6-luna", label: "Go Luna" }] }] } }) } as unknown as ConversationCustody)
  const answer = await host.userVerbs().agentInfo({ id: "sess-conversation", program: "opencode" })
  expect(answer).toMatchObject({ status: "ok", sourceProgram: "opencode", sourceSessionId: "sess-open", models: { models: [{ value: "opencode-go/gpt-5.6-luna", label: "Go Luna" }] } })
  expect(JSON.stringify(answer)).not.toContain("private")
  expect(seen).toEqual(["sess-open"])
})

test.each([
  { programId: "claude-code", value: "sonnet", label: "Claude Sonnet" },
  { programId: "codex", value: "gpt-5.3-codex", label: "Codex 5.3" },
])("a live $programId catalog returns its exact bare model setting values, not a guessed route", async ({ programId, value, label }) => {
  const { host, writer } = await world()
  await writer.write(document => ({ ...document, contexts: document.contexts.map(context => {
    const existing = context.sessions[0]!
    if (existing.run?.kind !== "conversation") throw new Error("The fixture needs a conversation")
    return { ...context, sessions: [...context.sessions, { ...mapConversationRun(existing, run => ({ ...run, program: programId })), id: "sess-target" }] }
  }) }))
  host.wireHosting(hostingPort({ agentPrograms: () => [program("pi"), program(programId)] }))
  host.wireConversations({
    agentInfo: async () => ({ commands: {}, models: { models: [{ value, label: "Provider label", apiKey: "private" }, { value: "unoffered", label: "Ghost" }] }, thinkingLevels: {}, stats: null }),
    transcript: () => ({ program: { settings: [{ id: "model", kind: "choice", options: [{ value, label }] }] } }),
  } as unknown as ConversationCustody)
  const answer = await host.userVerbs().agentInfo({ id: "sess-conversation", program: programId })
  expect(answer).toMatchObject({ status: "ok", sourceProgram: programId, sourceSessionId: "sess-target", models: { models: [{ value, label, name: label }] } })
  expect((answer.models as { models: unknown[] }).models).toHaveLength(1)
  expect(JSON.stringify(answer)).not.toContain("private")
  expect(JSON.stringify(answer)).not.toContain("unoffered")
  expect(JSON.stringify(answer)).not.toContain('"provider"')
})

test("a live Pi catalog returns separate exact LiteLLM options with bounded public metadata", async () => {
  const { host } = await world()
  host.wireHosting(hostingPort({ agentPrograms: () => [program("pi")] }))
  host.wireConversations({
    agentInfo: async () => ({ commands: {}, models: { models: [
      { provider: "litellm", id: "fireworks/global/flash", cost: { input: 0.2, output: 0.8, cacheRead: 0.1 }, contextWindow: 128_000, maxTokens: 8_000, reasoning: true, input: ["text", "image"], apiKey: "private" },
      { provider: "litellm", id: "venice/global/flash", cost: { input: 0.3, output: 0.9 }, contextWindow: Infinity, maxTokens: -1, reasoning: false, endpoint: "private" },
    ] }, thinkingLevels: { levels: ["off", "high"] }, stats: null }),
    transcript: () => ({ program: { settings: [{ id: "model", kind: "choice", options: [
      { value: "litellm/fireworks/global/flash", label: "Flash" },
      { value: "litellm/venice/global/flash", label: "Flash" },
    ] }] } }),
  } as unknown as ConversationCustody)
  const answer = await host.userVerbs().agentInfo({ id: "sess-conversation", program: "pi" })
  expect((answer.models as { models: unknown[] }).models).toEqual([
    { value: "litellm/fireworks/global/flash", label: "Flash", name: "Flash", provider: "litellm", id: "fireworks/global/flash", cost: { input: 0.2, output: 0.8 }, contextWindow: 128_000, maxTokens: 8_000, reasoning: true, input: ["text", "image"], image: true },
    { value: "litellm/venice/global/flash", label: "Flash", name: "Flash", provider: "litellm", id: "venice/global/flash", cost: { input: 0.3, output: 0.9 }, reasoning: false },
  ])
  expect(JSON.stringify(answer)).not.toContain("private")
})

test("a qualified read cannot borrow a live target session from another context", async () => {
  const { host, writer } = await world()
  await writer.write(document => {
    const workers = document.contexts[0]!
    const existing = workers.sessions[0]!
    if (existing.run?.kind !== "conversation") throw new Error("The fixture needs a conversation")
    const other = { ...workers, id: "other", sessions: [{ ...mapConversationRun(existing, run => ({ ...run, program: "claude-code" })), id: "sess-other" }] }
    return { ...document, contexts: [...document.contexts, other] }
  })
  const seen: string[] = []
  host.wireHosting(hostingPort({ agentPrograms: () => [program("pi"), program("claude-code")] }))
  host.wireConversations({ agentInfo: async (id: string) => { seen.push(id); return { commands: {}, models: { models: [{ value: "sonnet", label: "Sonnet" }] }, thinkingLevels: {}, stats: null } } } as unknown as ConversationCustody)
  expect(await host.userVerbs().agentInfo({ id: "sess-conversation", program: "claude-code" })).toMatchObject({ status: "unavailable", sourceProgram: "claude-code", models: { models: [] } })
  expect(seen).toEqual([])
  await expect(host.verbsFor("other").agentInfo({ id: "sess-conversation", program: "claude-code" })).rejects.toThrow(/own sessions/)
})

test("a standing conversation keeps its own description authoritative", async () => {
  const { host } = await world()
  let authoredReads = 0
  let liveReads = 0
  host.wireHosting(hostingPort({ agentPrograms: () => [{
    ...program("pi"),
    modelCatalog: async () => { authoredReads++; return { rows: [{ provider: "litellm", id: "old", name: "Old", cost: { input: 1, output: 2 } }], updatedAt: "2026-09-25T18:00:00.000Z", stale: false, selectable: true } },
  }] }))
  host.wireConversations({
    agentInfo: async () => {
      liveReads++
      return { commands: { commands: [] }, models: { models: [{ provider: "litellm", id: "new", name: "New" }] }, thinkingLevels: { levels: [] }, stats: null }
    },
  } as unknown as ConversationCustody)
  expect((await host.userVerbs().agentInfo({ id: "sess-conversation" })).models).toEqual({ models: [{ provider: "litellm", id: "new", name: "New" }] })
  expect([liveReads, authoredReads]).toEqual([1, 0])
})

test("a resting catalog read takes the current complete inventory each time", async () => {
  const { host } = await world({ resting: true })
  let count = 33
  host.wireHosting(hostingPort({ agentPrograms: () => [{
    ...program("pi"),
    modelCatalog: async () => ({ rows: Array.from({ length: count }, (_, index) => ({
      provider: "litellm", id: `upstream/us/model-${index}`, name: `Model ${index}`,
      cost: { input: index / 10, output: index / 5 },
    })), updatedAt: "2026-09-25T18:00:00.000Z", stale: count === 32, selectable: true }),
  }] }))
  const first = await host.userVerbs().agentInfo({ id: "sess-conversation" })
  expect((first.models as { models: unknown[] }).models).toHaveLength(33)
  count = 32
  const next = await host.userVerbs().agentInfo({ id: "sess-conversation" })
  expect((next.models as { models: unknown[] }).models).toHaveLength(32)
  expect((next.models as { catalog: unknown }).catalog).toEqual({ updatedAt: "2026-09-25T18:00:00.000Z", stale: true, selectable: true })
})

test("a resting catalog failure never sends a credential-bearing error to the caller", async () => {
  const { host } = await world({ resting: true })
  host.wireHosting(hostingPort({ agentPrograms: () => [{
    ...program("pi"),
    modelCatalog: async () => { throw new Error("credential and private endpoint") },
  }] }))
  await expect(host.userVerbs().agentInfo({ id: "sess-conversation" })).rejects.toThrow("The model catalog is unavailable; retry shortly.")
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
