import { testIds } from "../test-support/ids"
const TEST_IDS = testIds(0)
import { afterEach, expect, test } from "bun:test"
import { rm } from "node:fs/promises"
import { join } from "node:path"
import { createDaemonRuntime } from "../runtime/daemon-runtime"
import { openStateWriter } from "../state/state-writer"
import { mapConversationRun } from "../state/state-document"
import type { AgentProgram, ConversationAgentInfoAnswer } from "../../../../packages/tend/src/index"
import { catalogUnavailable } from "../../../../packages/tend/src/transport-helpers"
import type { Timers } from "../runtime/timers"
import { testClock } from "../../../../packages/protocol/src/test-clock"
import { ForeignWorkUnjoinedError } from "../runtime/foreign-work"
import type { Report } from "../runtime/report"
import { TEST_LAUNCH_ENVIRONMENT } from "../test-support/launch-environment"
import {
  createSessionHost,
  type ConversationCustody,
  type HostingPort,
} from "./session-host"
import { temporaryDirectories } from "../test-support/temporary-directories"

const temporary = temporaryDirectories()

const cleanup: Array<() => Promise<void>> = []
afterEach(async () => {
  for (const close of cleanup.splice(0).reverse()) await close()
})

const program = (id: string): AgentProgram => ({
  id,
  label: id,
  effort: { kind: "none" },
  transport: {
    kind: "child",
    framing: "ndjson",
    deliveries: [],
    promptLimits: { attachments: 8, images: 4 },
    probe: [{ kind: "describe" }],
    encode: () => [],
    decode: () => ({ events: [], memo: null }),
  } as unknown as AgentProgram["transport"],
  command: () => ({ executable: id, args: [] }),
})

const fixtureGeneration = {}
const hostingPort = (overrides: Partial<HostingPort> = {}): HostingPort => ({
  declaredFacts: () => ({ machine: "local", terminal: "unused" }),
  sessionCapabilityGeneration: () => "fixture-generation",
  runSessionCapabilities: async () => [],
  runSessionMailPolicy: async () => "base",
  agentProgram: () => undefined,
  agentPrograms: () => [],
  catalogGeneration: () => fixtureGeneration,
  runArrival: async () => {},
  runPrompted: async () => {},
  declaresSessionLifecycle: () => false,
  runSessionRemoval: async () => {},
  runSessionRestore: async () => {},
  mailRelations: () => [], gardenSources: () => ({}), gardenRoleOf: () => undefined,
  ...overrides,
})

const world = async (options: { resting?: boolean; empty?: boolean; timers?: Timers; report?: Report; expectUnjoined?: boolean } = {}) => {
  const directory = await temporary.create("tend-programs-")
  const runtime = createDaemonRuntime()
  cleanup.push(async () => {
    try { await runtime.dispose() }
    catch (error) { if (!options.expectUnjoined) throw error }
    await rm(directory, { recursive: true, force: true })
  })
  const writer = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory: directory })
  await writer.write((document) => ({
    ...document,
    stations: [{
      id: "workers", title: "Workers", updatedRevision: 0, draw: null, view: null,
      conditions: [], sessions: options.empty ? [] : [{
        id: "sess-conversation", callsign: "called-sess-conversation", identityRevision: 0, displayName: "Conversation", alive: options.resting !== true, machine: "local",
        terminal: "conversation", terminalSessionId: null, token: "test-token",
        launch: { executable: "test" }, card: { station: null, agent: null }, asks: [], board: { template: { id: "blank", regions: [] }, proposals: [] },
        run: {
          kind: "conversation", keepAlive: false, rest: { kind: "none" as const }, program: "pi", sessionFile: join(directory, "history.jsonl"),
          summary: { status: options.resting === true ? "exited" : "idle", revision: 7, epoch: 1, pendingRequests: 0 },
        },
      }],
    }],
  }))
  const host = createSessionHost({ launchEnvironment: TEST_LAUNCH_ENVIRONMENT, randomId: TEST_IDS,  scope: runtime.scope("services"), writer, socketPath: "/unused", clock: { now: () => 0, ...options.timers ?? testClock({ startsAt: 0 }).timers }, report: options.report })
  return { host, writer, runtime }
}

const recordingCustody = (): {
  custody: ConversationCustody
  calls: Array<{ id: string; programs: readonly AgentProgram[] }>
} => {
  const calls: Array<{ id: string; programs: readonly AgentProgram[] }> = []
  const programs: Pick<ConversationCustody, "programs"> = {
    programs: (id, offered) => {
      calls.push({ id, programs: offered })
      return Promise.resolve({ currentProgram: "pi", programs: [] })
    },
  }
  return { custody: programs as ConversationCustody, calls }
}

test("the owner station's machine catalog is what the conversation host is handed", async () => {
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

test("a station reads programs only for its own sessions", async () => {
  const { host } = await world()
  const { custody } = recordingCustody()
  host.wireConversations(custody)
  host.wireHosting(hostingPort({ agentPrograms: () => [program("pi")] }))
  await expect(host.verbsFor("another").programs({ id: "sess-conversation" })).rejects.toThrow(/own sessions/)
  await expect(host.verbsFor("workers").programs({ id: "sess-conversation" })).resolves.toBeDefined()
})

test("an unavailable station offers an empty catalog, never a fake peer", async () => {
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
        baseUrl: "must-not-leak", apiKey: "must-not-leak" }], updatedAt: "2026-09-25T18:00:00.000Z", stale: false }
    },
  }] }))
  const answer = await host.userVerbs().agentInfo({ id: "sess-conversation" })
  expect(answer).toEqual({ commands: { commands: [] }, models: { models: [{ provider: "litellm", id: "fireworks/global/flash", name: "Flash", cost: { input: 0.22, output: 0.66 } }], catalog: { updatedAt: "2026-09-25T18:00:00.000Z", stale: false } }, thinkingLevels: { levels: [] }, stats: null })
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
        apiKey: "private", baseUrl: "private" }], updatedAt: "2026-09-25T18:00:00.000Z", stale: false }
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

test("a station reads exact cached model values before its first session and exposes only the requested program", async () => {
  const { host } = await world({ empty: true })
  let claudeReads = 0
  let otherReads = 0
  host.wireHosting(hostingPort({ agentPrograms: () => [
    { ...program("claude-code"), modelCatalog: async () => {
      claudeReads++
      return { rows: [{ value: "sonnet", name: "Sonnet", apiKey: "secret", endpoint: "private" }], updatedAt: "2026-09-25T18:00:00.000Z", stale: false }
    } },
    { ...program("opencode"), modelCatalog: async () => { otherReads++; throw new Error("private endpoint") } },
  ] }))
  const answer = await host.userVerbs().models({ stationId: "workers", program: "claude-code" })
  expect(answer).toMatchObject({ status: "ok", sourceProgram: "claude-code", models: { models: [{ value: "sonnet", label: "Sonnet", name: "Sonnet" }] } })
  expect(JSON.stringify(answer)).not.toMatch(/secret|private|opencode|"cost"|"provider"/)
  expect([claudeReads, otherReads]).toEqual([1, 0])
  await expect(host.userVerbs().models({ stationId: "workers", program: "unknown" })).rejects.toThrow(/does not offer a program/)
  await expect(host.verbsFor("another").models({ stationId: "workers", program: "claude-code" })).rejects.toThrow(/own station/)
  expect(claudeReads).toBe(1)
})

test("an agent cannot receive a pending catalog after its session moves", async () => {
  const { host, writer } = await world()
  const held = Promise.withResolvers<Awaited<ReturnType<NonNullable<AgentProgram["modelCatalog"]>>>>()
  const claude = { ...program("claude-code"), modelCatalog: async () => held.promise }
  const generation = {}
  host.wireHosting(hostingPort({ agentPrograms: () => [claude], catalogGeneration: () => generation }))
  const reading = host.userVerbs().models({ stationId: "workers", program: "claude-code" }, "sess-conversation")
  await Promise.resolve()
  await writer.write(document => {
    const workers = document.stations[0]!
    return { ...document, stations: [
      { ...workers, sessions: [] },
      { ...workers, id: "other", sessions: workers.sessions },
    ] }
  })
  held.resolve({ rows: [{ value: "sonnet", name: "Sonnet" }], updatedAt: "2026-09-25T18:00:00.000Z", stale: false })
  await expect(reading).rejects.toThrow(/own station/)
})

test("a pending catalog is fenced when the station activation changes", async () => {
  const { host } = await world({ empty: true })
  const held = Promise.withResolvers<Awaited<ReturnType<NonNullable<AgentProgram["modelCatalog"]>>>>()
  let reads = 0
  const claude = { ...program("claude-code"), modelCatalog: async () => { reads++; return held.promise } }
  let generation: object = {}
  host.wireHosting(hostingPort({ agentPrograms: () => [claude], catalogGeneration: () => generation }))
  const reading = host.userVerbs().models({ stationId: "workers", program: "claude-code" })
  await Promise.resolve()
  generation = {}
  expect((await host.userVerbs().models({ stationId: "workers", program: "claude-code" })).status).toBe("unavailable")
  expect(reads).toBe(1)
  held.resolve({ rows: [{ value: "sonnet", name: "Sonnet" }], updatedAt: "2026-09-25T18:00:00.000Z", stale: false })
  await expect(reading).rejects.toThrow(/changed while reading/)
})

test("an abort-ignoring model callback stays single flight after the read deadline", async () => {
  const scheduled: Array<{ callback: () => void; delay: number }> = []
  const timers: Timers = { setTimeout: (callback, delay) => {
    const entry = { callback, delay }
    scheduled.push(entry)
    return entry
  }, clearTimeout: () => {} }
  const { host } = await world({ empty: true, timers })
  const held = Promise.withResolvers<Awaited<ReturnType<NonNullable<AgentProgram["modelCatalog"]>>>>()
  let reads = 0
  const claude = { ...program("claude-code"), modelCatalog: async () => { reads++; return held.promise } }
  host.wireHosting(hostingPort({ agentPrograms: () => [claude], catalogGeneration: () => claude }))
  const input = { stationId: "workers", program: "claude-code" }
  const first = host.userVerbs().models(input)
  const second = host.userVerbs().models(input)
  await Promise.resolve()
  expect(reads).toBe(1)
  expect(scheduled.find(entry => entry.delay === 3_000)).toBeDefined()
  scheduled.find(entry => entry.delay === 3_000)!.callback()
  expect((await first).status).toBe("unavailable")
  expect((await second).status).toBe("unavailable")
  expect((await host.userVerbs().models(input)).status).toBe("unavailable")
  expect(reads).toBe(1)
  held.resolve({ rows: [{ value: "sonnet", name: "Sonnet" }], updatedAt: "2026-09-25T18:00:00.000Z", stale: false })
  for (let tick = 0; tick < 5; tick++) await Promise.resolve()
  expect((await host.userVerbs().models(input)).status).toBe("ok")
  expect(reads).toBe(2)
})

test("an unjoined callback is reported and cannot block a later activation", async () => {
  const scheduled: Array<{ callback: () => void; delay: number }> = []
  const timers: Timers = { setTimeout: (callback, delay) => {
    const entry = { callback, delay }
    scheduled.push(entry)
    return entry
  }, clearTimeout: () => {} }
  const reports: unknown[] = []
  const { host } = await world({ empty: true, timers, report: (_message, detail) => { reports.push(detail) }, expectUnjoined: true })
  const held = Promise.withResolvers<Awaited<ReturnType<NonNullable<AgentProgram["modelCatalog"]>>>>()
  let reads = 0
  const snapshot = (value: string) => ({ rows: [{ value, name: value }], updatedAt: "2026-09-25T18:00:00.000Z", stale: false })
  const claude = { ...program("claude-code"), modelCatalog: async () => ++reads === 1 ? held.promise : snapshot("new") }
  let generation: object = {}
  host.wireHosting(hostingPort({ agentPrograms: () => [claude], catalogGeneration: () => generation }))
  const input = { stationId: "workers", program: "claude-code" }
  const first = host.userVerbs().models(input)
  await Promise.resolve()
  scheduled.find(entry => entry.delay === 3_000)!.callback()
  expect((await first).status).toBe("unavailable")
  generation = {}
  expect((await host.userVerbs().models(input)).status).toBe("unavailable")
  expect(reads).toBe(1)
  for (let tick = 0; tick < 5; tick++) await Promise.resolve()
  scheduled.find(entry => entry.delay === 1_000)!.callback()
  for (let tick = 0; tick < 20; tick++) await Promise.resolve()
  await Bun.sleep(1)
  expect(reports.some(detail => detail instanceof ForeignWorkUnjoinedError)).toBe(true)
  const next = await host.userVerbs().models(input)
  expect((next.models as { models: Array<{ value: string }> }).models[0]?.value).toBe("new")
  expect(reads).toBe(2)
  held.resolve(snapshot("old"))
})

test("reload aborts an old activation's callback and admits the new catalog after its bounded join", async () => {
  const scheduled: Array<{ callback: () => void; delay: number }> = []
  const timers: Timers = { setTimeout: (callback, delay) => {
    const entry = { callback, delay }
    scheduled.push(entry)
    return entry
  }, clearTimeout: () => {} }
  const reports: unknown[] = []
  const { host, runtime } = await world({ empty: true, timers, report: (_message, detail) => { reports.push(detail) }, expectUnjoined: true })
  const held = Promise.withResolvers<Awaited<ReturnType<NonNullable<AgentProgram["modelCatalog"]>>>>()
  const started = Promise.withResolvers<void>()
  const snapshot = (value: string) => ({ rows: [{ value, name: value }], updatedAt: "2026-09-25T18:00:00.000Z", stale: false })
  let reads = 0
  let oldSignal: AbortSignal | undefined
  const claude = { ...program("claude-code"), modelCatalog: async ({ signal }: { signal: AbortSignal }) => {
    if (++reads === 1) { oldSignal = signal; started.resolve(); return held.promise }
    return snapshot("new")
  } }
  const oldOwner = runtime.scope("services").child()
  const newOwner = runtime.scope("services").child()
  let generation: object = oldOwner
  host.wireHosting(hostingPort({ agentPrograms: () => [claude], catalogGeneration: () => generation,
    catalogReadScope: (_stationId, current) => current === generation ? current as typeof oldOwner : undefined }))
  const input = { stationId: "workers", program: "claude-code" }
  const first = host.userVerbs().models(input)
  const observed = first.then(value => value, error => error)
  await started.promise
  generation = newOwner
  const retired = oldOwner.close().then(() => undefined, error => error)
  for (let tick = 0; tick < 5; tick++) await Promise.resolve()
  expect(oldSignal?.aborted).toBe(true)
  expect(scheduled.some(entry => entry.delay === 3_000)).toBe(true)
  scheduled.find(entry => entry.delay === 1_000)!.callback()
  expect(await retired).toBeInstanceOf(ForeignWorkUnjoinedError)
  for (let tick = 0; tick < 5; tick++) await Promise.resolve()
  const next = await host.userVerbs().models(input)
  expect(next).toMatchObject({ status: "ok", models: { models: [{ value: "new" }], catalog: { stale: false } } })
  expect(reads).toBe(2)
  expect(await observed).toHaveProperty("message", "The model catalog changed while reading; retry shortly.")
  held.resolve(snapshot("old"))
  for (let tick = 0; tick < 5; tick++) await Promise.resolve()
  expect((await host.userVerbs().models(input)).models).toMatchObject({ models: [{ value: "new" }] })
  expect(reports.some(detail => detail instanceof ForeignWorkUnjoinedError)).toBe(true)
})

test("session-host teardown aborts and fences a late catalog answer", async () => {
  const scheduled: Array<{ callback: () => void; delay: number }> = []
  const timers: Timers = { setTimeout: (callback, delay) => {
    const entry = { callback, delay }
    scheduled.push(entry)
    return entry
  }, clearTimeout: () => {} }
  const reports: unknown[] = []
  const { host } = await world({ empty: true, timers, report: (_message, detail) => { reports.push(detail) }, expectUnjoined: true })
  const held = Promise.withResolvers<Awaited<ReturnType<NonNullable<AgentProgram["modelCatalog"]>>>>()
  let signal: AbortSignal | undefined
  const claude = { ...program("claude-code"), modelCatalog: async (input: { signal: AbortSignal }) => {
    signal = input.signal
    return held.promise
  } }
  host.wireHosting(hostingPort({ agentPrograms: () => [claude], catalogGeneration: () => claude }))
  const reading = host.userVerbs().models({ stationId: "workers", program: "claude-code" })
  const observed = reading.then(value => value, error => error)
  await Promise.resolve()
  const stopped = host.stop().then(() => undefined, error => error)
  for (let tick = 0; tick < 5; tick++) await Promise.resolve()
  expect(signal?.aborted).toBe(true)
  scheduled.find(entry => entry.delay === 1_000)!.callback()
  expect(await stopped).toBeInstanceOf(ForeignWorkUnjoinedError)
  held.resolve({ rows: [{ value: "sonnet", name: "Sonnet" }], updatedAt: "2026-09-25T18:00:00.000Z", stale: false })
  expect(await observed).toHaveProperty("message", "The model catalog changed while reading; retry shortly.")
  expect(reports.some(detail => detail instanceof ForeignWorkUnjoinedError)).toBe(true)
})

test("a malformed cache row without a value or legacy route is unavailable", async () => {
  const { host } = await world({ empty: true })
  host.wireHosting(hostingPort({ agentPrograms: () => [{ ...program("pi"), modelCatalog: async () => ({
    rows: [{ name: "Incomplete", apiKey: "private" } as never], updatedAt: "2026-09-25T18:00:00.000Z", stale: false,
  }) }] }))
  const answer = await host.userVerbs().models({ stationId: "workers", program: "pi" })
  expect(answer).toMatchObject({ status: "unavailable", models: { models: [] } })
  expect(JSON.stringify(answer)).not.toContain("private")
})

test("station and session reads share the resting projection of routed rows", async () => {
  const { host } = await world()
  host.wireHosting(hostingPort({ agentPrograms: () => [{ ...program("pi"), modelCatalog: async () => ({
    rows: [{ value: "litellm/fireworks/global/flash", provider: "litellm", id: "fireworks/global/flash", name: "Flash", cost: { input: 0.22, output: 0.66 }, apiKey: "secret" }],
    updatedAt: "2026-09-25T18:00:00.000Z", stale: false,
  }) }] }))
  const station = await host.userVerbs().models({ stationId: "workers", program: "pi" })
  const session = await host.userVerbs().agentInfo({ id: "sess-conversation", program: "pi" })
  expect(station).toEqual(session)
  expect(JSON.stringify(station)).not.toContain("secret")
})

test.each([
  { programId: "codex", value: "gpt-5.3-codex", provider: "openai" },
  { programId: "opencode", value: "opencode-go/gpt-5.6-luna", provider: "opencode-go" },
])("a zero-session $programId catalog preserves its exact value and supplied provider without inventing a price", async ({ programId, value, provider }) => {
  const { host } = await world({ empty: true })
  host.wireHosting(hostingPort({ agentPrograms: () => [{ ...program(programId), modelCatalog: async () => ({
    rows: [{ value, name: "Chosen", provider }], updatedAt: "2026-09-25T18:00:00.000Z", stale: false,
  }) }] }))
  const answer = await host.userVerbs().models({ stationId: "workers", program: programId })
  expect((answer.models as { models: unknown[] }).models).toEqual([{ value, label: "Chosen", name: "Chosen", provider }])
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
  await writer.write(document => ({ ...document, stations: document.stations.map(station => {
    const existing = station.sessions[0]!
    if (existing.run?.kind !== "conversation") throw new Error("The fixture needs a conversation")
    return { ...station, sessions: [...station.sessions, { ...mapConversationRun(existing, run => ({ ...run, program: "opencode" })), id: "sess-open" }] }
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

test.each(["requester", "source"] as const)("a deferred live catalog cannot follow its %s session into another station", async (moved) => {
  const { host, writer } = await world()
  await writer.write(document => ({ ...document, stations: document.stations.map(station => {
    const existing = station.sessions[0]!
    if (existing.run?.kind !== "conversation") throw new Error("The fixture needs a conversation")
    return { ...station, sessions: [...station.sessions, { ...mapConversationRun(existing, run => ({ ...run, program: "opencode" })), id: "sess-open" }] }
  }) }))
  const held = Promise.withResolvers<ConversationAgentInfoAnswer>()
  const started = Promise.withResolvers<void>()
  const generation = {}
  host.wireHosting(hostingPort({ agentPrograms: () => [program("pi"), program("opencode")], catalogGeneration: () => generation }))
  host.wireConversations({ agentInfo: async () => { started.resolve(); return held.promise },
    transcript: () => ({ program: { settings: [{ id: "model", kind: "choice", options: [{ value: "opencode-go/gpt-5.6-luna", label: "Go Luna" }] }] } }),
  } as unknown as ConversationCustody)
  const reading = host.userVerbs().agentInfo({ id: "sess-conversation", program: "opencode" })
  await started.promise
  const movingId = moved === "requester" ? "sess-conversation" : "sess-open"
  await writer.write(document => {
    const workers = document.stations[0]!
    const moving = workers.sessions.find(session => session.id === movingId)!
    return { ...document, stations: [
      { ...workers, sessions: workers.sessions.filter(session => session.id !== movingId) },
      { ...workers, id: "other", sessions: [moving] },
    ] }
  })
  held.resolve({ commands: {}, models: { models: [{ value: "opencode-go/gpt-5.6-luna" }] }, thinkingLevels: {}, stats: null })
  await expect(reading).rejects.toThrow(/changed while reading/)
})

test("a deferred live catalog cannot cross a station activation reload", async () => {
  const { host } = await world()
  const held = Promise.withResolvers<ConversationAgentInfoAnswer>()
  const started = Promise.withResolvers<void>()
  let generation: object = {}
  host.wireHosting(hostingPort({ agentPrograms: () => [program("pi")], catalogGeneration: () => generation }))
  host.wireConversations({ agentInfo: async () => { started.resolve(); return held.promise },
    transcript: () => ({ program: { settings: [{ id: "model", kind: "choice", options: [{ value: "old", label: "Old" }] }] } }),
  } as unknown as ConversationCustody)
  const reading = host.userVerbs().agentInfo({ id: "sess-conversation", program: "pi" })
  await started.promise
  generation = {}
  held.resolve({ commands: {}, models: { models: [{ value: "old" }] }, thinkingLevels: {}, stats: null })
  await expect(reading).rejects.toThrow(/changed while reading/)
})

test.each([
  { programId: "claude-code", value: "sonnet", label: "Claude Sonnet" },
  { programId: "codex", value: "gpt-5.3-codex", label: "Codex 5.3" },
])("a live $programId catalog returns its exact bare model setting values, not a guessed route", async ({ programId, value, label }) => {
  const { host, writer } = await world()
  await writer.write(document => ({ ...document, stations: document.stations.map(station => {
    const existing = station.sessions[0]!
    if (existing.run?.kind !== "conversation") throw new Error("The fixture needs a conversation")
    return { ...station, sessions: [...station.sessions, { ...mapConversationRun(existing, run => ({ ...run, program: programId })), id: "sess-target" }] }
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

test("a qualified read cannot borrow a live target session from another station", async () => {
  const { host, writer } = await world()
  await writer.write(document => {
    const workers = document.stations[0]!
    const existing = workers.sessions[0]!
    if (existing.run?.kind !== "conversation") throw new Error("The fixture needs a conversation")
    const other = { ...workers, id: "other", sessions: [{ ...mapConversationRun(existing, run => ({ ...run, program: "claude-code" })), id: "sess-other" }] }
    return { ...document, stations: [...document.stations, other] }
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
    modelCatalog: async () => { authoredReads++; return { rows: [{ provider: "litellm", id: "old", name: "Old", cost: { input: 1, output: 2 } }], updatedAt: "2026-09-25T18:00:00.000Z", stale: false } },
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
    })), updatedAt: "2026-09-25T18:00:00.000Z", stale: count === 32 }),
  }] }))
  const first = await host.userVerbs().agentInfo({ id: "sess-conversation" })
  expect((first.models as { models: unknown[] }).models).toHaveLength(33)
  count = 32
  const next = await host.userVerbs().agentInfo({ id: "sess-conversation" })
  expect((next.models as { models: unknown[] }).models).toHaveLength(32)
  expect((next.models as { catalog: unknown }).catalog).toEqual({ updatedAt: "2026-09-25T18:00:00.000Z", stale: true })
})

test("a resting catalog failure never sends a credential-bearing error to the caller", async () => {
  const { host } = await world({ resting: true })
  host.wireHosting(hostingPort({ agentPrograms: () => [{
    ...program("pi"),
    modelCatalog: async () => { throw new Error("credential and private endpoint") },
  }] }))
  const failure = await host.userVerbs().agentInfo({ id: "sess-conversation" }).then(() => undefined, (error: unknown) => error)
  expect(String(failure)).toMatch(/The model catalog is unavailable: .+'s model catalog read failed\./)
  expect(String(failure)).not.toContain("credential")
})

test("a resting catalog refusal names why the managed discovery has no catalog, logged once while the picker keeps asking", async () => {
  const reports: unknown[][] = []
  const { host } = await world({ resting: true, report: (...line) => { reports.push(line) } })
  host.wireHosting(hostingPort({ agentPrograms: () => [{
    ...program("pi"),
    modelCatalog: async () => { throw catalogUnavailable("Pi was not found on the machine's PATH (exit status 127)") },
  }] }))
  for (let ask = 0; ask < 3; ask++) {
    await expect(host.userVerbs().agentInfo({ id: "sess-conversation" })).rejects.toThrow("The model catalog is unavailable: Pi was not found on the machine's PATH (exit status 127).")
  }
  expect(reports).toHaveLength(1)
  expect(reports[0]![1]).toBe("Pi was not found on the machine's PATH (exit status 127)")
})

test.each(["pi", "claude-code", "codex", "opencode"])("editing on %s relaunches the recorded program through the same generic rewind", async id => {
  const { host, writer } = await world()
  await writer.write(document => ({ ...document, stations: document.stations.map(station => ({ ...station,
    sessions: station.sessions.map(session => session.id === "sess-conversation" ? mapConversationRun(session, run => ({ ...run, program: id })) : session),
  })) }))
  const edited: unknown[] = []
  host.wireHosting(hostingPort({ agentPrograms: () => [program(id)] }))
  host.wireConversations({ relaunch: async (sessionId, target, options) => {
    edited.push({ sessionId, program: target.id, source: options?.source?.id, rewind: options?.rewind })
    options?.guard?.(writer.current().stations[0]!.sessions[0]!, "workers")
  } } as ConversationCustody)
  await host.userVerbs().configure({ id: "sess-conversation", setting: "fork", value: "message-1" })
  expect(edited).toEqual([{ sessionId: "sess-conversation", program: id, source: id, rewind: "message-1" }])
  expect(writer.current().stations[0]!.sessions).toHaveLength(1)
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

const restartCustody = (): { custody: ConversationCustody; restarts: Array<{ id: string; program: string }> } => {
  const restarts: Array<{ id: string; program: string }> = []
  const custody: Pick<ConversationCustody, "restart"> = {
    restart: async (id, program) => { restarts.push({ id, program: program.id }) },
  }
  return { custody: custody as ConversationCustody, restarts }
}

test("starting over hands the conversation's own program to the conversation host, from the person and from its own station alike, each an input", async () => {
  const { host, writer } = await world()
  const { custody, restarts } = restartCustody()
  host.wireConversations(custody)
  host.wireHosting(hostingPort({ agentPrograms: () => [program("claude"), program("pi")] }))
  await host.userVerbs().restart("sess-conversation")
  await host.verbsFor("workers").restart("sess-conversation")
  expect(restarts).toEqual([{ id: "sess-conversation", program: "pi" }, { id: "sess-conversation", program: "pi" }])
  expect(writer.current().stations[0]!.sessions[0]!.inputRevision).toBe(2)
})

test("a station starts over only its own sessions, and a program not at hand is named, before anything moves", async () => {
  const { host, writer } = await world()
  const { custody, restarts } = restartCustody()
  host.wireConversations(custody)
  host.wireHosting(hostingPort({ agentPrograms: () => [program("claude")] }))
  await expect(host.verbsFor("planner").restart("sess-conversation")).rejects.toThrow("a station starts over only its own sessions")
  await expect(host.userVerbs().restart("sess-conversation")).rejects.toThrow('The program "pi" is not at hand')
  expect(restarts).toEqual([])
  expect(writer.current().stations[0]!.sessions[0]!.inputRevision ?? 0).toBe(0)
})
