import { describe, expect, expectTypeOf, test } from "bun:test"

import {
  CALL_VERDICT_SHAPES,
  CHECKER_HOOKS,
  STATION_AGENTS_KEYS,
  STATION_FIELDS,
  STATION_MODELS_KEYS,
  defineStation,
  decodeTendToolInput,
  AGENT_BASE_TOOLS,
  AGENT_TOOL_RESOURCE,
  agentToolResource,
  isAgentBaseCall,
  local,
  parseEvery,
  ssh,
  TEND_TOOL_DEFINITIONS,
  type AgentProgram,
  type AgentModelCatalogRow,
  type ConversationTransport,
  type ProgramEffort,
  type ManagedWork,
  type Tend,
  type TendToolName,
  type TendVerbName,
  type Terminal,
  stationActionFacts,
  stationAgentCallableActions,
} from "./index"
import { pi, piTransport } from "./agents"
import { fakeTerminalSpawn } from "../../../apps/daemon/src/test-support/test-terminal"
import { CONVERSATION_DRAFT_MAX_BYTES } from "../../protocol/src/wire-vocabulary"
import { requestBodyBound } from "../../protocol/src/request-limits"
import { readBoundedBody } from "../../protocol/src/bounded-body"
import { ISOLATE_API_CALLS } from "./isolate"
import { CODE_RUN_TIMEOUT_MS } from "./saved-code"

test("a catalogue-admitted 16 KiB draft fits its JSON request through bounded transports", async () => {
  const input = { id: "session", draft: "\u0001".repeat(CONVERSATION_DRAFT_MAX_BYTES) }
  const admitted = decodeTendToolInput("sessions.draft", input)
  const body = JSON.stringify(admitted)
  const request = new Request("http://tend.local/v1/rpc/sessions.draft", { method: "POST", body })
  const received = await readBoundedBody(request, requestBodyBound("POST", "/v1/rpc/sessions.draft"))
  expect(received.kind).toBe("read")
  if (received.kind === "read") expect(JSON.parse(new TextDecoder().decode(received.bytes))).toEqual(input)
})

const fakeTerminal = (): Terminal => ({
  id: "fake",
  spawn: () => fakeTerminalSpawn("fake-1"),
  alive: async () => true,
  kill: async () => {},
  attach: () => ({ argv: ["fake", "attach"] }),
})

const minimalConfig = () => ({
  starterBoard: "blank" as const,
  childRoles: [],
  id: "pr-babysitters",
  title: "PR Babysitters",
  machine: local({ terminal: fakeTerminal() }),
})

test("the station-load catalogue validates the expected replacement identity", () => {
  const input = { requestId: "replace", source: { machine: "local", directory: "/authoring" }, destinationName: "destination",
    operation: { kind: "replace", expectedStationId: "old-station", expectedSourceDigest: "a".repeat(64) },
    change: { subject: "Allow a self review before undrafting", body: "Why: the handoff undrafted too early.\nTested: bun test handoff.test.ts" } }
  expect(decodeTendToolInput("stations.load", input)).toEqual(input)
  for (const expectedStationId of ["_invalid", "with space", "a".repeat(81)]) {
    expect(() => decodeTendToolInput("stations.load", { ...input, operation: { ...input.operation, expectedStationId } })).toThrow("expectedStationId")
  }
  expect(decodeTendToolInput("stations.load", { ...input, requestId: "replace.2" })).toEqual({ ...input, requestId: "replace.2" })
  for (const requestId of ["_replace", "re:place", "a".repeat(129)]) {
    expect(() => decodeTendToolInput("stations.load", { ...input, requestId })).toThrow("requestId")
  }
})

test("a carried replace names its slot and subtree, its manifest names every executable bit, and only a replace may carry one", () => {
  const manifest = { version: 1, files: [{ path: ".lessons-index", byteLength: 10, sha256: "a".repeat(64), executable: false }] }
  const carried = { requestId: "carry-back", source: { machine: "brian@dev-brian", directory: "/home/brian/carried/workers/setup/pi/agent", expectedManifest: manifest },
    destinationName: "workers", operation: { kind: "replace", expectedStationId: "workers", expectedSourceDigest: "b".repeat(64), carried: { slot: "setup", path: "pi/agent" } },
    change: { subject: "Keep the lessons the devbox learned" } }
  expect(decodeTendToolInput("stations.load", carried)).toEqual(carried)
  const { change: _change, ...unchanged } = carried
  expect(() => decodeTendToolInput("stations.load", { ...unchanged, operation: { kind: "create", carried: carried.operation.carried } })).toThrow("Only a replace lands in a carried tree")
  for (const path of ["../escape", "pi//agent", "pi/./agent", "/absolute"]) {
    expect(() => decodeTendToolInput("stations.load", { ...carried, operation: { ...carried.operation, carried: { slot: "setup", path } } })).toThrow("without . or ..")
  }
  expect(() => decodeTendToolInput("stations.load", { ...carried, operation: { ...carried.operation, carried: { slot: "-bad", path: "pi" } } })).toThrow("slot")
  expect(() => decodeTendToolInput("stations.load", { ...carried, source: { ...carried.source, expectedManifest: { version: 1, files: [{ path: "x", byteLength: 1, sha256: "a".repeat(64) }] } } })).toThrow("executable bit")
  const { carried: _carried, ...plain } = carried.operation
  expect(() => decodeTendToolInput("stations.load", { ...carried, operation: plain })).toThrow("Only a carried replace's expectedManifest names executable bits")
})

test("a replace demands a commit subject of at most 72 characters; a create refuses a change message", () => {
  const replace = { requestId: "replace", source: { machine: "local", directory: "/authoring" }, destinationName: "destination",
    operation: { kind: "replace", expectedStationId: "old-station", expectedSourceDigest: "a".repeat(64) } }
  expect(() => decodeTendToolInput("stations.load", replace)).toThrow(/change message/)
  expect(() => decodeTendToolInput("stations.load", { ...replace, change: { subject: "   " } })).toThrow(/change message/)
  expect(() => decodeTendToolInput("stations.load", { ...replace, change: { subject: "" } })).toThrow(/subject/)
  expect(() => decodeTendToolInput("stations.load", { ...replace, change: { subject: "s".repeat(73) } })).toThrow(/subject/)
  expect(() => decodeTendToolInput("stations.load", { ...replace, change: { subject: "Fine", author: { kind: "user" } } })).toThrow(/author/)
  expect(() => decodeTendToolInput("stations.load", { ...replace, change: { subject: "Two\nlines" } })).toThrow(/one line of at most 72 characters/)
  expect(() => decodeTendToolInput("stations.load", { ...replace, change: { subject: "Carriage\rreturn" } })).toThrow(/one line of at most 72 characters/)
  expect(() => decodeTendToolInput("stations.load", { ...replace, change: { subject: "Fine", body: "é".repeat(4096) } })).toThrow(/body is at most 4096 bytes/)
  expect(decodeTendToolInput("stations.load", { ...replace, change: { subject: "Fine", body: "b".repeat(4096) } })).toMatchObject({ change: { subject: "Fine", body: "b".repeat(4096) } })
  expect(decodeTendToolInput("stations.load", { ...replace, change: { subject: "s".repeat(72) } })).toMatchObject({ change: { subject: "s".repeat(72) } })
  const create = { ...replace, requestId: "create", operation: { kind: "create" } }
  expect(decodeTendToolInput("stations.load", create)).toEqual(create)
  expect(() => decodeTendToolInput("stations.load", { ...create, change: { subject: "Create it" } })).toThrow(/creation carries no change message/)
})

test("stations.history takes a station id and a positive integer limit", () => {
  expect(decodeTendToolInput("stations.history", { stationId: "workers" })).toEqual({ stationId: "workers" })
  expect(decodeTendToolInput("stations.history", { stationId: "workers", limit: 5 })).toEqual({ stationId: "workers", limit: 5 })
  expect(() => decodeTendToolInput("stations.history", { stationId: "workers", limit: 0 })).toThrow(/positive integer/)
  expect(() => decodeTendToolInput("stations.history", { stationId: "workers", limit: 1.5 })).toThrow(/positive integer/)
  expect(() => decodeTendToolInput("stations.history", { stationId: "not an id!" })).toThrow(/stationId/)
})

test("sessions.ask caps no field's length, only how many questions and options it holds", () => {
  const ask = TEND_TOOL_DEFINITIONS.find(entry => entry.name === "sessions.ask")!.input as any
  expect(JSON.stringify(ask)).not.toContain("maxLength")
  expect(ask.properties.questions.maxItems).toBe(5)
  expect(ask.properties.questions.items.properties.options.maxItems).toBe(6)
  const input = (consequence: string) => ({ id: "s1", context: "c".repeat(3000), waits: true, questions: [{ question: "q", options: [{ label: "l", consequence }] }] })
  expect(() => decodeTendToolInput("sessions.ask", input("x".repeat(5000)))).not.toThrow()
})

test("stations.models is a catalogued read of one station and program", () => {
  expect(decodeTendToolInput("stations.models", { stationId: "workers", program: "claude-code" })).toEqual({ stationId: "workers", program: "claude-code" })
  expect(() => decodeTendToolInput("stations.models", { stationId: "workers" })).toThrow()
  expect(() => decodeTendToolInput("stations.models", { stationId: "not an id!", program: "pi" })).toThrow(/stationId/)
  expect(() => decodeTendToolInput("stations.models", { stationId: "workers", program: "pi", endpoint: "private" })).toThrow()
  expect(TEND_TOOL_DEFINITIONS.find(entry => entry.name === "stations.models")).toMatchObject({ kind: "read", agent: { omit: [] } })
})

test("updates.status is a catalogued read with no input that every agent reaches without a grant", () => {
  expect(decodeTendToolInput("updates.status", {})).toEqual({})
  expect(() => decodeTendToolInput("updates.status", { verbose: true })).toThrow()
  expect(TEND_TOOL_DEFINITIONS.find(entry => entry.name === "updates.status")).toMatchObject({ kind: "read", agent: { omit: [] } })
  expect(AGENT_BASE_TOOLS).toContain("updates.status")
  expect(isAgentBaseCall("updates.status", {}, "sess-1")).toBe(true)
})

test("logs.groups tells agents a group is one message and reason whose count spans its subjects, each with its own count", () => {
  const { description } = TEND_TOOL_DEFINITIONS.find(entry => entry.name === "logs.groups")!
  expect(description).toContain("one message and one reason")
  expect(description).toContain("subjects: [{id, count, firstAt, lastAt}]")
  expect(description).toContain("moreSubjects")
  expect(description).toContain("never one subject's count")
})

test("an agent reads its station's models and mails any session without a grant, and opens requests only with one", () => {
  expect(isAgentBaseCall("stations.models", { stationId: "workers", program: "codex" }, "sess-1")).toBe(true)
  expect(isAgentBaseCall("sessions.send", { id: "sess-2", body: "hi", delivery: "queue" }, "sess-1")).toBe(true)
  expect(isAgentBaseCall("requests.open", { to: "workers", kind: "ask", input: null }, "sess-1")).toBe(false)
  expect(isAgentBaseCall("sessions.messages", { id: "sess-2" }, "sess-1")).toBe(false)
})

test("remote station loading requires the intended manifest and preserves local input compatibility", () => {
  const localInput = { requestId: "create", source: { machine: "local", directory: "/authoring" }, destinationName: "new-child", operation: { kind: "create" } }
  const remoteInput = { ...localInput, source: { ...localInput.source, machine: "brian@devbox" } }
  const expectedManifest = { version: 1, files: [{ path: "tend.station.ts", byteLength: 18, sha256: "a".repeat(64) }] }
  expect(decodeTendToolInput("stations.load", localInput)).toEqual(localInput)
  expect(() => decodeTendToolInput("stations.load", remoteInput)).toThrow("expectedManifest")
  const intended = { ...remoteInput, source: { ...remoteInput.source, expectedManifest } }
  expect(decodeTendToolInput("stations.load", intended)).toEqual(intended)
  expect(() => decodeTendToolInput("stations.load", { ...intended, source: { ...intended.source, ownerId: "claimed" } })).toThrow()
  expect(() => decodeTendToolInput("stations.load", { ...intended, source: { ...intended.source,
    expectedManifest: { ...expectedManifest, files: [{ ...expectedManifest.files[0], sha256: "malformed" }] } } })).toThrow()
})

const managedWork: ManagedWork<number> = {
  result: Promise.resolve(1),
  teardown: () => {},
}
const managedStart: Parameters<Tend["manage"]>[0] = () => managedWork

expectTypeOf<{ name: string }>().not.toExtend<AgentModelCatalogRow>()
void managedStart
const verb: TendVerbName = "draw"
void verb
const grantMintInput: Parameters<Tend["grants"]["mint"]>[0] = {
  sessionId: "session-1",
  for: "user",
  resources: ["resource-1"],
  operations: ["operation-1"],
  epoch: "epoch-1",
}
void grantMintInput
expectTypeOf<Parameters<Tend["grants"]["mint"]>[0]>().not.toHaveProperty("issuer")
type TendWithFutureTopLevelVerb = Tend & {
  futureTopLevelVerb(): Promise<void>
}
const futureTopLevelVerb: TendVerbName<TendWithFutureTopLevelVerb> =
  "futureTopLevelVerb"
void futureTopLevelVerb
expectTypeOf<"manage">().not.toExtend<TendVerbName>()
expectTypeOf<"stations.host">().not.toExtend<TendVerbName>()
expectTypeOf<"stations.release">().not.toExtend<TendVerbName>()
expectTypeOf<"sessions.relay">().not.toExtend<TendVerbName>()

test("agent resource projection keeps target precedence and targetless defaults", () => {
  expect(agentToolResource("board.read", { session: "session-a", station: "station-b" })).toBe("session-a")
  expect(agentToolResource("board.read", { station: "station-b" })).toBe("station-b")
  expect(agentToolResource("requests.list", { id: "request-a", stationId: "station-b" })).toBe("request-a")
  expect(agentToolResource("requests.list", { stationId: "station-b" })).toBe("station-b")
  expect(agentToolResource("requests.open", { to: "station-b" })).toBe("station-b")
  expect(agentToolResource("sessions.await", { session: { id: "session-a", until: "gone" } })).toBe("session-a")
  expect(agentToolResource("sessions.await", { message: { afterRevision: 3 } })).toBe(AGENT_TOOL_RESOURCE)
  expect(agentToolResource("stations.models", { stationId: "workers" })).toBe(AGENT_TOOL_RESOURCE)
})

test("the public tool data names every Tend verb and read exactly once", () => {
  const names = TEND_TOOL_DEFINITIONS.map(({ name }) => name)

  expect(names).toEqual([
    "draw",
    "sessions.spawn",
    "sessions.revive",
    "sessions.move",
    "sessions.adopt",
    "gardens.home.set",
    "gardens.board.read",
    "gardens.board.propose",
    "gardens.board.drop",
    "gardens.board.discard",
    "gardens.board.lock",
    "sessions.draw",
    "sessions.reveal",
    "sessions.ask",
    "sessions.withdrawAsk",
    "sessions.answerAsk",
    "sessions.askOpen",
    "sessions.archive",
    "sessions.compact",
    "sessions.restore",
    "sessions.delete",
    "sessions.deleteArchived",
    "sessions.rename",
    "sessions.rest",
    "sessions.show",
    "sessions.keepAlive",
    "sessions.pin",
    "sessions.unpin",
    "sessions.send",
    "sessions.prompt",
    "sessions.draft",
    "sessions.restart",
    "sessions.fork",
    "sessions.abort",
    "sessions.withdraw",
    "sessions.recall",
    "sessions.steer",
    "sessions.respond",
    "sessions.configure",
    "board.patch",
    "board.read",
    "board.comments.list",
    "board.comments.reply",
    "board.comments.resolve",
    "board.comments.clearResolved",
    "board.comments.draft",
    "board.comments.send",
    "board.comments.delete",
    "sessions.transcript",
    "sessions.identity",
    "sessions.peers",
    "sessions.mailAmong",
    "sessions.agentInfo",
    "sessions.programs",
    "sessions.landing",
    "sessions.messages",
    "sessions.await",
    "stations.models",
    "stations.ladder",
    "stations.source",
    "stations.history",
    "stations.health",
    "stations.load",
    "requests.open",
    "requests.progress",
    "requests.settle",
    "requests.forget",
    "requests.list",
    "grants.mint",
    "grants.revoke",
    "grants.calls",
    "permissions.checks",
    "permissions.allowOnce",
    "permissions.judgeCommand",
    "stations.types",
    "updates.status",
    "updates.install",
    "updates.switch",
    "reports.file",
    "files.give",
    "reports.list",
    "code.save",
    "code.list",
    "code.get",
    "code.remove",
    "code.run",
    "logs.groups",
    "memory.machines",
  ])
  expect(new Set(names).size).toBe(names.length)
  expect(names).not.toContain("manage")
  expect(names).not.toContain("stations.host")
  expect(names).not.toContain("stations.release")
  expect(
    TEND_TOOL_DEFINITIONS.every(
      ({ input }) =>
        input.type === "object" && input.additionalProperties === false,
    ),
  ).toBe(true)
})

test("the catalogue is sixty-one writes and twenty-six reads, each wearing its kind", () => {
  const kinds = new Map(
    TEND_TOOL_DEFINITIONS.map(({ name, kind }) => [name, kind]),
  )

  expect(
    [...kinds].filter(([, kind]) => kind === "verb").map(([name]) => name),
  ).toHaveLength(61)
  expect(
    [...kinds].filter(([, kind]) => kind === "read").map(([name]) => name),
  ).toEqual([
    "gardens.board.read",
    "board.read",
    "board.comments.list",
    "sessions.transcript",
    "sessions.identity",
    "sessions.peers",
    "sessions.mailAmong",
    "sessions.agentInfo",
    "sessions.programs",
    "sessions.landing",
    "sessions.messages",
    "sessions.await",
    "stations.models",
    "stations.ladder",
    "stations.source",
    "stations.history",
    "stations.health",
    "requests.list",
    "grants.calls",
    "permissions.checks",
    "stations.types",
    "updates.status",
    "reports.list",
    "code.list",
    "code.get",
    "logs.groups",
    "memory.machines",
  ])
})

test("a read of the mail among a ref's sessions names its ref, its page and a bound of at most thirty-two", () => {
  const ref = { kind: "epic", id: "atlas" }
  expect(decodeTendToolInput("sessions.mailAmong", { ref, before: null, limit: 32 })).toEqual({ ref, before: null, limit: 32 })
  expect(decodeTendToolInput("sessions.mailAmong", { ref, before: "page", limit: 1 })).toEqual({ ref, before: "page", limit: 1 })
  expect(() => decodeTendToolInput("sessions.mailAmong", { ref, limit: 8 })).toThrow(/before/)
  expect(() => decodeTendToolInput("sessions.mailAmong", { ref, before: null })).toThrow(/limit/)
  for (const limit of [0, 33, 1.5]) {
    expect(() => decodeTendToolInput("sessions.mailAmong", { ref, before: null, limit })).toThrow("A mail page holds 1 to 32 messages.")
  }
  expect(() => decodeTendToolInput("sessions.mailAmong", { ref: { ...ref, url: "https://example.test" }, before: null, limit: 8 })).toThrow(/url/)
  const definition = TEND_TOOL_DEFINITIONS.find(({ name }) => name === "sessions.mailAmong")!
  expect(definition).toMatchObject({ kind: "read", agent: { omit: [] }, user: false })
  expect(AGENT_BASE_TOOLS).toContain("sessions.mailAmong")
})

test("generic grant calls are station-only and carry exact opaque scopes", () => {
  const mint = TEND_TOOL_DEFINITIONS.find(({ name }) => name === "grants.mint")!
  const revoke = TEND_TOOL_DEFINITIONS.find(({ name }) => name === "grants.revoke")!
  const calls = TEND_TOOL_DEFINITIONS.find(({ name }) => name === "grants.calls")!
  expect(mint.kind).toBe("verb")
  expect(revoke.kind).toBe("verb")
  expect(calls.kind).toBe("read")
  expect(mint).not.toHaveProperty("agent")
  expect(revoke).not.toHaveProperty("agent")
  expect(calls).not.toHaveProperty("agent")

  const grant = {
    sessionId: "session-1",
    for: "user",
    resources: ["worker:42"],
    operations: ["answer", "sessions.prompt"],
    epoch: "window-7",
  }
  expect(decodeTendToolInput("grants.mint", grant)).toEqual(grant)
  expect(decodeTendToolInput("grants.mint", { ...grant, for: "session" })).toEqual({ ...grant, for: "session" })
  expect(() => decodeTendToolInput("grants.mint", { ...grant, for: "someone-else" })).toThrow(/for/)
  expect(() => decodeTendToolInput("grants.mint", { ...grant, resources: [] })).toThrow(/resources/)
  expect(() => decodeTendToolInput("grants.mint", { ...grant, operations: ["x".repeat(129)] })).toThrow(/operations/)
  expect(() => decodeTendToolInput("grants.mint", { ...grant, issuer: "forged" })).toThrow(/issuer/)
  expect(decodeTendToolInput("grants.mint", { ...grant, review: "issuer" })).toEqual({ ...grant, review: "issuer" })
  expect(() => decodeTendToolInput("grants.mint", { ...grant, review: "someone-else" })).toThrow(/review/)
  expect(decodeTendToolInput("grants.revoke", { id: "grant-1" })).toEqual({ id: "grant-1" })
  expect(decodeTendToolInput("grants.revoke", { sessionId: "double-1", epoch: "afk-one" })).toEqual({ sessionId: "double-1", epoch: "afk-one" })
  expect(() => decodeTendToolInput("grants.revoke", { id: "grant-1", epoch: "afk-one" })).toThrow("either an id or a sessionId and epoch")
})

expectTypeOf<"requests.list">().not.toExtend<TendVerbName>()
const requestOpenIsAVerb: TendVerbName = "requests.open"
void requestOpenIsAVerb

test("a request's kind is a label, its input and result are opaque, and a settle is exactly one answer", () => {
  const open = TEND_TOOL_DEFINITIONS.find(({ name }) => name === "requests.open")!
  expect(open.input.required).toEqual(["to", "kind", "input"])
  expect((open.input.properties as Record<string, unknown>).input).toEqual({})
  const opened = { to: "workers", kind: "delegate", input: { anything: [1, "two"] } }
  expect(decodeTendToolInput("requests.open", opened)).toEqual(opened)
  expect(decodeTendToolInput("requests.open", { ...opened, id: "delegate-7" })).toEqual({ ...opened, id: "delegate-7" })
  expect(() => decodeTendToolInput("requests.open", { ...opened, kind: "Delegate" })).toThrow(/kind/)
  expect(() => decodeTendToolInput("requests.open", { ...opened, kind: "a".repeat(65) })).toThrow(/kind/)
  expect(() => decodeTendToolInput("requests.open", { ...opened, to: "no such station!" })).toThrow(/to/)
  expect(() => decodeTendToolInput("requests.open", { ...opened, id: "has space" })).toThrow(/id/)
  expect(() => decodeTendToolInput("requests.open", { ...opened, from: { kind: "user" } })).toThrow(/from/)

  expect(decodeTendToolInput("requests.settle", { id: "r", result: null })).toEqual({ id: "r", result: null })
  expect(decodeTendToolInput("requests.settle", { id: "r", refusal: "No room." })).toEqual({ id: "r", refusal: "No room." })
  expect(() => decodeTendToolInput("requests.settle", { id: "r" })).toThrow("requests.settle takes exactly one of result or refusal.")
  expect(() => decodeTendToolInput("requests.settle", { id: "r", result: 1, refusal: "No." })).toThrow("exactly one")
  expect(() => decodeTendToolInput("requests.settle", { id: "r", refusal: "one\ntwo" })).toThrow("A refusal is one line of at most 1000 characters.")
  expect(() => decodeTendToolInput("requests.settle", { id: "r", refusal: "x".repeat(1001) })).toThrow(/refusal/)
  expect(decodeTendToolInput("requests.progress", { id: "r", note: "waiting for disk" })).toEqual({ id: "r", note: "waiting for disk" })
  expect(decodeTendToolInput("requests.progress", { id: "r", note: null })).toEqual({ id: "r", note: null })
  expect(() => decodeTendToolInput("requests.progress", { id: "r" })).toThrow(/note/)
  expect(() => decodeTendToolInput("requests.progress", { id: "r", note: "one\ntwo" })).toThrow("A request progress note is one non-empty line of at most 1000 characters, or null to clear it.")
  expect(() => decodeTendToolInput("requests.progress", { id: "r", note: "x".repeat(1001) })).toThrow(/note/)
})

test("agents hold every request verb and the read, with nothing implied away", () => {
  const entries = TEND_TOOL_DEFINITIONS.filter(({ name }) => name.startsWith("requests."))
  expect(entries.map((entry) => [entry.name, entry.kind, "agent" in entry ? entry.agent.omit : undefined])).toEqual([
    ["requests.open", "verb", []],
    ["requests.progress", "verb", []],
    ["requests.settle", "verb", []],
    ["requests.forget", "verb", []],
    ["requests.list", "read", []],
  ])
  for (const entry of entries) {
    expect(entry.description).not.toMatch(/\b(delegate|babysit|github|inbox)\b/i)
  }
})

test("session subtitles are optional on spawn and nullable only as a rename instruction", () => {
  const spawn = TEND_TOOL_DEFINITIONS.find(({ name }) => name === "sessions.spawn")!
  const rename = TEND_TOOL_DEFINITIONS.find(({ name }) => name === "sessions.rename")!
  expect((spawn.input.properties as Record<string, unknown>).subtitle).toEqual({ type: "string" })
  expect(spawn.input.required).not.toContain("subtitle")
  expect((rename.input.properties as Record<string, unknown>).subtitle).toEqual({ type: ["string", "null"] })
  expect(rename.input.required).not.toContain("subtitle")
  const spawnInput = { stationId: "work", displayName: "Name", launch: { executable: "sh" } }
  expect(decodeTendToolInput("sessions.spawn", spawnInput)).toEqual(spawnInput)
  expect(decodeTendToolInput("sessions.spawn", { ...spawnInput, subtitle: "" })).toEqual({ ...spawnInput, subtitle: "" })
  expect(() => decodeTendToolInput("sessions.spawn", { ...spawnInput, subtitle: null })).toThrow(/subtitle/)
  const renamed = { id: "s", displayName: "Name", expectedIdentityRevision: 0 }
  expect(decodeTendToolInput("sessions.rename", renamed)).toEqual(renamed)
  expect(decodeTendToolInput("sessions.rename", { ...renamed, subtitle: "" })).toEqual({ ...renamed, subtitle: "" })
  expect(decodeTendToolInput("sessions.rename", { ...renamed, subtitle: null })).toEqual({ ...renamed, subtitle: null })
  expect(() => decodeTendToolInput("sessions.rename", { ...renamed, subtitle: 1 })).toThrow("string or null")
  expect(() => decodeTendToolInput("sessions.rename", { id: "s", displayName: "Name" })).toThrow(/expectedIdentityRevision/)
})

test("a conversation spawn names its model by a bare id or by provider and id", () => {
  const spawnInput = { stationId: "work", displayName: "Name" }
  const spawnWith = (model: unknown) => ({ ...spawnInput, conversation: { keepAlive: false, program: "claude-code", model } })
  expect(decodeTendToolInput("sessions.spawn", spawnWith({ modelId: "opus" }))).toEqual(spawnWith({ modelId: "opus" }))
  expect(decodeTendToolInput("sessions.spawn", spawnWith({ provider: "fireworks", modelId: "kimi" }))).toEqual(spawnWith({ provider: "fireworks", modelId: "kimi" }))
  expect(() => decodeTendToolInput("sessions.spawn", spawnWith({ provider: "fireworks" }))).toThrow(/modelId/)
})

test("a session's refs are bounded at the schema and each refusal names the ref", () => {
  const spawnInput = { stationId: "work", displayName: "Name", launch: { executable: "sh" } }
  const onSubject = { kind: "ticket", id: "TEN-12", url: "https://linear.app/t/TEN-12", target: { station: "backlog", desk: "TEN-12" } }
  expect(decodeTendToolInput("sessions.spawn", { ...spawnInput, refs: [onSubject] })).toEqual({ ...spawnInput, refs: [onSubject] })
  expect(decodeTendToolInput("sessions.spawn", { ...spawnInput, refs: [{ kind: "pr", id: "41" }] })).toEqual({ ...spawnInput, refs: [{ kind: "pr", id: "41" }] })
  const refuse = (ref: unknown) => () => decodeTendToolInput("sessions.spawn", { ...spawnInput, refs: [ref] })
  expect(refuse({ kind: "Ticket", id: "1" })).toThrow(/refs\[0\]\.kind/)
  expect(refuse({ kind: "ticket", id: "x".repeat(201) })).toThrow(/refs\[0\]\.id.*200/)
  expect(refuse({ kind: "ticket", id: "one\u0000two" })).toThrow(/refs\[0\]\.id/)
  expect(refuse({ kind: "ticket", id: "1", url: "ftp://elsewhere" })).toThrow(/refs\[0\]\.url/)
  expect(refuse({ kind: "ticket", id: "1", target: { station: "backlog", desk: "1", tab: "x" } })).toThrow(/refs\[0\]\.target does not know the key "tab"/)
  expect(refuse({ kind: "ticket", id: "1", target: { station: "back log", desk: "1" } })).toThrow(/refs\[0\]\.target\.station/)
  expect(refuse({ kind: "ticket" })).toThrow(/id must be a non-empty string/)
  expect(refuse({ kind: "ticket", id: "1", note: "x" })).toThrow(/refs\[0\] does not know the key "note"/)
  const nine = Array.from({ length: 9 }, (_, index) => ({ kind: "ticket", id: `${index}` }))
  expect(() => decodeTendToolInput("sessions.spawn", { ...spawnInput, refs: nine })).toThrow(/refs carries at most 8/)
  expect(decodeTendToolInput("sessions.spawn", { ...spawnInput, refs: nine.slice(0, 8) })).toMatchObject({ refs: nine.slice(0, 8) })
})

test("rename replaces a session's refs whole: absent preserves, a list replaces, null and [] clear", () => {
  const rename = TEND_TOOL_DEFINITIONS.find(({ name }) => name === "sessions.rename")!
  expect(rename.input.required).not.toContain("refs")
  expect((rename.input.properties as Record<string, { type: unknown }>).refs.type).toEqual(["array", "null"])
  const named = { id: "s", displayName: "Name", expectedIdentityRevision: 3 }
  expect(decodeTendToolInput("sessions.rename", named)).toEqual(named)
  expect(decodeTendToolInput("sessions.rename", { ...named, refs: [{ kind: "pr", id: "41" }] })).toEqual({ ...named, refs: [{ kind: "pr", id: "41" }] })
  expect(decodeTendToolInput("sessions.rename", { ...named, refs: null })).toEqual({ ...named, refs: null })
  expect(decodeTendToolInput("sessions.rename", { ...named, refs: [] })).toEqual({ ...named, refs: [] })
  expect(() => decodeTendToolInput("sessions.rename", { ...named, refs: "pr 41" })).toThrow(/refs must be an array or null/)
  const nine = Array.from({ length: 9 }, (_, index) => ({ kind: "ticket", id: `${index}` }))
  expect(() => decodeTendToolInput("sessions.rename", { ...named, refs: nine })).toThrow(/at most 8/)
})

test("the public board catalogue uses a neutral station-board example", () => {
  for (const name of ["board.patch", "board.read"] as const) {
    const description = TEND_TOOL_DEFINITIONS.find((entry) => entry.name === name)!.description
    expect(description).toContain('{"station": "workspace", "board": "notes"}')
    expect(description).not.toContain('"station": "prs"')
    expect(description).not.toContain('"board": "pr:3075"')
  }
})

test("board comments: a session is served list, reply, resolve and clearResolved with nothing implied away; draft, send and delete are the person's", () => {
  const comments = TEND_TOOL_DEFINITIONS.filter(({ name }) => name.startsWith("board.comments."))
  expect(comments.filter((entry) => "agent" in entry).map(({ name }) => name)).toEqual([
    "board.comments.list",
    "board.comments.reply",
    "board.comments.resolve",
    "board.comments.clearResolved",
  ])
  for (const entry of comments) {
    if ("agent" in entry) expect(entry.agent.omit).toEqual([])
  }
  const draft = { session: "s", board: "b", target: { shape: "page", at: { x: 1, y: 2 } }, body: "hi" }
  expect(decodeTendToolInput("board.comments.draft", draft)).toEqual(draft)
  expect(() => decodeTendToolInput("board.comments.draft", { ...draft, body: "x".repeat(4001) })).toThrow(/body/)
  expect(() => decodeTendToolInput("board.comments.draft", { ...draft, target: { ...draft.target, colour: "red" } })).toThrow(/colour/)
  expect(() => decodeTendToolInput("board.comments.draft", { ...draft, target: { shape: "page" } })).toThrow(/at/)
  expect(() => decodeTendToolInput("board.comments.list", { state: "draft" })).toThrow(/state/)
  expect(decodeTendToolInput("board.comments.send", { board: "b", to: "s" })).toEqual({ board: "b", to: "s" })
  expect(() => decodeTendToolInput("board.comments.send", { board: "b" })).toThrow(/to/)
  expect(() => decodeTendToolInput("board.comments.draft", { session: "s", board: "b", answer: { ask: "ask:1", values: ["SQLite"] } })).toThrow(/answer/)
})

test("the code.save description says only a program runs, through code.run, and render and check records are kept for a later lock", () => {
  const save = TEND_TOOL_DEFINITIONS.find((candidate) => candidate.name === "code.save")!.description
  expect(save).toContain("to run again with new arguments through code.run")
  expect(save).toContain("Only a program runs; render and check records are kept for a later lock")
  expect(save).not.toContain("a monitor body")
  expect(save).not.toContain("=> html")
})

test("the code.run description says a program's calls are judged as the session's own, by its checker where one gates it and always by its grants", () => {
  const run = TEND_TOOL_DEFINITIONS.find((candidate) => candidate.name === "code.run")!.description
  expect(run).toContain("`tools.board_read(input)`, `tools.mcp__tend__board_read(input)` or `tool(\"board.read\", input)`")
  expect(run).toContain("judged exactly as your own call: by your checker where one gates your program, and always by your Tend grants, so a program adds no reach")
  const checks = TEND_TOOL_DEFINITIONS.find((candidate) => candidate.name === "permissions.checks")!.description
  expect(checks).toContain("the checker, a repeat, the person's allow-once, the person having turned this machine's checks off, or no checker, for a saved program's call on a session none gates")
})

test("the code.run description names the limits a run meets: 128 api calls, and a minute that includes the checker's up to 45 s per verdict", () => {
  const run = TEND_TOOL_DEFINITIONS.find((candidate) => candidate.name === "code.run")!.description
  expect([ISOLATE_API_CALLS, CODE_RUN_TIMEOUT_MS]).toEqual([128, 60_000])
  expect(run).toContain("A run is cut after 128 calls to Tend. Its minute includes the time your calls wait to be judged, and a checker's verdict can take up to 45 s.")
})

test("the board.patch description names every board cap and the pattern that fits under them", () => {
  const patch = TEND_TOOL_DEFINITIONS.find((candidate) => candidate.name === "board.patch")!.description
  expect(patch).toContain(
    "A board holds 1 MiB and 2000 shapes and a page 131072 characters; a conversation holds 64 boards whose open boards share 2 MiB, and a station's boards share 16 MiB. At a cap, put the work on one board as pages behind an index page, as the refusal says.",
  )
})

test("the board.patch description says how a box goes to another board and that the link grants nothing", () => {
  const patch = TEND_TOOL_DEFINITIONS.find((candidate) => candidate.name === "board.patch")!.description
  expect(patch).toContain("link {id, session} or link {id, to}")
  expect(patch).toContain(
    "A box (rect, ellipse or diamond) goes to another board with link {id, to: {session, board, shape?}} or {station, board, shape?}: any live board of this person, yours or another conversation's or station's, optionally one shape on it; the person follows it from the box's corner arrow, it grants no one any reach, and a target that is not live refuses, listing the boards there you may read.",
  )
  expect(patch).toContain(
    'A page element goes to a board the same way when it carries data-board-link="<board>" and exactly one of data-board-session or data-board-station, optionally data-board-shape; Tend draws the arrow beside it, and the daemon does not check it.',
  )
  expect(patch).toContain(
    'A page element carrying data-board-session="<session>" alone opens that session, as a box\'s link {id, session} does.',
  )
  expect(decodeTendToolInput("board.patch", { board: "index", ops: [{ op: "link", id: "a", to: { session: "s-1", board: "b-1" } }] })).toBeDefined()
})

test("the board catalogue refuses new Mermaid blocks and still describes legacy reads", () => {
  const entry = (name: string) => TEND_TOOL_DEFINITIONS.find((candidate) => candidate.name === name)!
  const patch = entry("board.patch").description
  expect(patch).not.toContain("kind: rect|ellipse|diamond|text|arrow|line|path|file|html|mermaid")
  expect(patch).toContain("refuse new opaque Mermaid blocks")
  expect(patch).toContain("MCP catalogue")
  expect(patch).not.toMatch(/tend tools|shell's to answer/i)
  expect(entry("board.read").description).toContain("previously saved mermaid block")
  expect(TEND_TOOL_DEFINITIONS.map(({ name }) => name).filter((name) => name.toLowerCase().includes("mermaid"))).toEqual([])
  for (const name of ["board.patch", "board.read"]) {
    expect(JSON.stringify(entry(name).input)).not.toMatch(/rendition|render"/)
  }
})

test("coordination messages are served to agents with nothing implied away", () => {
  const messageEntries = TEND_TOOL_DEFINITIONS.filter(({ name }) =>
    ["sessions.send", "sessions.messages", "sessions.await"].includes(name),
  )

  expect(messageEntries).toHaveLength(3)
  for (const entry of messageEntries) {
    expect("agent" in entry && entry.agent.omit).toEqual(
      entry.name === "sessions.send" ? ["advanceInputRevision", "tags"] : [],
    )
  }

  expect(messageEntries[0]!.description).toContain("coordination message")
  expect(messageEntries[0]!.description).toContain(
    "the daemon delivers the message itself",
  )
  expect(messageEntries[0]!.description).toContain("to any session on this daemon")
  expect(messageEntries[0]!.description).toContain("when, delivery and requestId are required")
  expect(messageEntries[0]!.description).toMatch(/^Send a durable coordination message[^.]*\. Pick one of four pairs\. when "now" \+ delivery "queue"/)
  expect(messageEntries[0]!.description).toContain("never write headers or labels into the body")
  expect(messageEntries[0]!.description).not.toContain("grant")
  expect("required" in messageEntries[0]!.input && messageEntries[0]!.input.required).toEqual(["id", "body", "delivery", "when", "requestId"])
  expect(messageEntries[0]!.description).toContain(
    "a resting recipient is revived",
  )
  expect(messageEntries[0]!.description).toContain(
    'Mail sent when "running" never starts a turn nor revives a session',
  )
  expect(messageEntries[0]!.description).toContain(
    "Ordinary human conversation uses sessions.prompt",
  )
  expect(JSON.stringify(messageEntries[0]!.input)).toContain('"delivery":{"type":"string","enum":["queue","one-by-one","steer"]}')
  expect(messageEntries[0]!.description).toContain('"queue" when a steer was asked of a program that cannot be steered')
  expect(messageEntries[0]!.description).toContain('when "running" + delivery "steer"')
  expect(messageEntries[1]!.description).toContain(
    "coordination messages in revision order",
  )
  expect(messageEntries[2]!.description).toContain(
    "a coordination message arrives past a revision",
  )
})

test("an agent archives itself without naming its own id", () => {
  const lifecycle = TEND_TOOL_DEFINITIONS.filter(({ name }) =>
    name === "sessions.archive",
  )

  expect(
    lifecycle.map((entry) => [
      entry.name,
      "agent" in entry ? entry.agent.omit : undefined,
    ]),
  ).toEqual([
    ["sessions.archive", ["id"]],
  ])
})

expectTypeOf<"sessions.messages">().not.toExtend<TendVerbName>()
const readIsACallName: TendToolName = "sessions.await"
void readIsACallName

test("the advertised spawn schema expresses the runtime string laws", () => {
  const spawn = TEND_TOOL_DEFINITIONS[1]
  expect(spawn.name).toBe("sessions.spawn")
  const properties = spawn.input.properties!
  const displayName = properties.displayName
  const launch = properties.launch
  const executable = launch.properties!.executable

  expect(displayName).toMatchObject({
    type: "string",
    minLength: 1,
    maxLength: 80,
  })
  expect(displayName.pattern).toBeString()
  expect(executable).toEqual({ type: "string", minLength: 1 })
})

describe("defineStation", () => {
  test("a minimal station — id, title, machine — is the whole requirement", () => {
    const station = defineStation(minimalConfig())
    expect(station.id).toBe("pr-babysitters")
    expect(station.title).toBe("PR Babysitters")
  })

  test("the returned value is frozen — configuration is declared, not mutated", () => {
    const station = defineStation(minimalConfig())
    expect(Object.isFrozen(station)).toBe(true)
  })

  test("a station carries trees only to an ssh machine, each under a slot name declared once, naming the station a machine change is asked of", () => {
    const remote = { ...minimalConfig(), machine: ssh({ host: "devbox", terminal: fakeTerminal() }) }
    const carry = (from: string, slot: string) => ({ from, slot, requestsTo: "workers" })
    expect(defineStation({ ...remote, carries: [carry("../setup", "setup"), carry("/home/me/notes", "notes.v2")] }).carries)
      .toEqual([carry("../setup", "setup"), carry("/home/me/notes", "notes.v2")])
    expect(() => defineStation({ ...minimalConfig(), carries: [carry("../setup", "setup")] }))
      .toThrow("carries needs an ssh machine")
    for (const slot of ["", ".hidden", "a/b", "..", "a".repeat(65), "setup.ledger.json", "setup.ledger.journal"]) {
      expect(() => defineStation({ ...remote, carries: [carry("../setup", slot)] })).toThrow("A carry's slot is a name")
    }
    expect(() => defineStation({ ...remote, carries: [carry("a", "setup"), carry("b", "setup")] }))
      .toThrow('The carry slot "setup" is declared twice.')
    expect(() => defineStation({ ...remote, carries: [carry("", "setup")] })).toThrow("A carry's from is a path")
    expect(() => defineStation({ ...remote, carries: [{ from: "../setup", slot: "setup", requestsTo: "Not An Id" }] }))
      .toThrow("A carry's requestsTo is the id of the station")
    expect(() => defineStation({ ...remote, carries: [{ from: "../setup", slot: "setup" }] } as never))
      .toThrow("A carry's requestsTo is the id of the station")
  })

  test("an unknown key is refused, named", () => {
    expect(() =>
      defineStation({ ...minimalConfig(), extras: true } as never),
    ).toThrow('defineStation does not know the key "extras".')
  })

  test("a missing id or title is refused in the station's own name", () => {
    expect(() => defineStation({ ...minimalConfig(), id: "a b" })).toThrow(
      "A station id is required: letters, digits, hyphens or underscores — no dots, no spaces.",
    )
    expect(() => defineStation({ ...minimalConfig(), title: " " })).toThrow(
      "A station title is required: one trimmed line, at most 80 characters.",
    )
  })

  test("the station id tend is Tend's own and is refused in plain words", () => {
    expect(() => defineStation({ ...minimalConfig(), id: "tend" })).toThrow('The station id "tend" is Tend\'s own; choose another id.')
    expect(defineStation({ ...minimalConfig(), id: "tender" }).id).toBe("tender")
  })

  test("a value that is not an object is refused in the call's own name", () => {
    expect(() => defineStation(undefined as never)).toThrow(
      "defineStation needs a configuration object.",
    )
  })

  test("the pre-rename commands key is refused with its own migration sentence", () => {
    expect(() =>
      defineStation({ 
        ...minimalConfig(),
        commands: {
          "babysit-pr": {
            description: "Watch a PR in a new session.",
            input: { url: "string" },
            run: async () => ({ ok: true }),
          },
        },
      } as never),
    ).toThrow(
      'defineStation does not know the key "commands" anymore — station commands became actions; rename the section to "actions".',
    )
  })

  test("the retired inbox projector is refused with its own sentence", () => {
    expect(() =>
      defineStation({ ...minimalConfig(), inbox: () => [] } as never),
    ).toThrow(
      'defineStation does not know the key "inbox" anymore — Tend has no Inbox; draw what needs the person on the station\'s own board and remove the inbox section.',
    )
  })

  test("a missing required field is refused, named", () => {
    const { id: _, ...withoutId } = minimalConfig()
    expect(() => defineStation(withoutId as never)).toThrow(/id/)
  })

  test("an id with a dot cannot name an action route", () => {
    expect(() =>
      defineStation({ ...minimalConfig(), id: "pr.babysitters" }),
    ).toThrow(/id/)
  })

  test("an id with spaces is refused", () => {
    expect(() =>
      defineStation({ ...minimalConfig(), id: "pr babysitters" }),
    ).toThrow(/id/)
  })

  test("a machine that is not local() or ssh() is refused", () => {
    expect(() =>
      defineStation({ 
        ...minimalConfig(),
        machine: { terminal: fakeTerminal() } as never,
      }),
    ).toThrow(/machine/)
  })

  test("a frozen look-alike is refused too — only local() and ssh() mint a machine", () => {
    expect(() =>
      defineStation({ 
        ...minimalConfig(),
        machine: Object.freeze({ transport: "local", terminal: fakeTerminal() }) as never,
      }),
    ).toThrow(/machine/)
  })

  test("a loop needs its every and its run", () => {
    expect(() =>
      defineStation({ 
        ...minimalConfig(),
        loop: { every: "30s" } as never,
      }),
    ).toThrow(/run/)
    expect(() =>
      defineStation({ 
        ...minimalConfig(),
        loop: { run: async () => {} } as never,
      }),
    ).toThrow(/every/)
  })

  test("a loop with both is accepted", () => {
    const station = defineStation({ 
      ...minimalConfig(),
      loop: { every: "30s", run: async () => {} },
    })
    expect(station.loop?.every).toBe("30s")
  })

  test("an action needs description, input, and run", () => {
    expect(() =>
      defineStation({ 
        ...minimalConfig(),
        actions: {
          "babysit-pr": { input: {}, run: async () => ({}) } as never,
        },
      }),
    ).toThrow(/description/)
  })

  test("a whole action is accepted", () => {
    const station = defineStation({ 
      ...minimalConfig(),
      actions: {
        "babysit-pr": {
          description: "Watch a PR in a new session.",
          input: { url: "string" },
          run: async () => ({ ok: true }),
        },
      },
    })
    expect(Object.keys(station.actions ?? {})).toEqual(["babysit-pr"])
  })

  test("an action may opt a user-only action into grant-checked agent access", () => {
    const station = defineStation({ 
      ...minimalConfig(),
      actions: {
        "babysit-pr": {
          description: "Watch a PR in a new session.",
          input: { url: "string" },
          access: "user",
          delegable: true,
          grantResource: "url",
          run: async () => ({ ok: true }),
        },
        review: {
          description: "Review a PR.",
          input: {},
          access: "all",
          run: async () => ({ ok: true }),
        },
        report: {
          description: "Report from this station only.",
          input: {},
          access: "station",
          run: async () => ({ ok: true }),
        },
      },
    })
    expect(station.actions?.["babysit-pr"]?.access).toBe("user")
    expect(station.actions?.["babysit-pr"]?.delegable).toBe(true)
    expect(station.actions?.["babysit-pr"]?.grantResource).toBe("url")
    expect(station.actions?.review?.access).toBe("all")
    expect(station.actions?.report?.access).toBe("station")
    expect(station.actions?.review?.delegable ?? false).toBe(false)
    expect(() =>
      defineStation({ 
        ...minimalConfig(),
        actions: {
          review: {
            description: "Review a PR.",
            input: {},
            access: "all",
            delegable: true,
            run: async () => ({}),
          },
        },
      }),
    ).toThrow('The action "review" may not set delegable: true with access: "all" — it already reaches every station\'s agents by their own grants.')
    expect(() => defineStation({ ...minimalConfig(), actions: {
      review: { description: "Review a PR.", input: { url: "string" }, access: "user", delegable: true, run: async () => ({}) },
    } })).not.toThrow()
    expect(() => defineStation({ ...minimalConfig(), actions: {
      archive: { description: "Archive a worker.", input: {}, access: "station", delegable: true, run: async () => ({}) },
      file: { description: "File a worker.", input: {}, delegable: true, run: async () => ({}) },
    } })).not.toThrow()
    expect(() => defineStation({ ...minimalConfig(), actions: {
      review: { description: "Review a PR.", input: { url: "string" }, access: "all", grantResource: "missing", run: async () => ({}) },
    } })).toThrow('The action "review" grantResource must name a required string input field.')
    expect(() =>
      defineStation({ 
        ...minimalConfig(),
        actions: {
          review: {
            description: "Review a PR.",
            input: {},
            access: "user",
            delegable: "yes",
            run: async () => ({}),
          },
        },
      } as never),
    ).toThrow('The action "review" delegable must be a boolean.')
    expect(() =>
      defineStation({ 
        ...minimalConfig(),
        actions: {
          "babysit-pr": {
            description: "Watch a PR in a new session.",
            input: {},
            access: "agent",
            run: async () => ({}),
          },
        },
      } as never),
    ).toThrow(
      'The action "babysit-pr" access must be "all", "station", "context", or "user".',
    )
    expect(() =>
      defineStation({ 
        ...minimalConfig(),
        actions: {
          "babysit-pr": {
            description: "Watch a PR in a new session.",
            input: {},
            reach: "user",
            run: async () => ({}),
          },
        },
      } as never),
    ).toThrow('The action "babysit-pr" does not know the key "reach".')
  })

  test("a station may declare per-session capabilities", () => {
    expect(() => defineStation({ ...minimalConfig(), sessionCapabilities: {
      forSession: () => [{ resources: ["@tool"], operations: ["board.read"] }],
      mail: () => "granted",
    } })).not.toThrow()
    expect(() => defineStation({ ...minimalConfig(), sessionCapabilities: { forSession: 1 } } as never))
      .toThrow("sessionCapabilities must be an object")
    expect(() => defineStation({ ...minimalConfig(), sessionCapabilities: {
      forSession: () => [], key: 1,
    } } as never)).toThrow('sessionCapabilities does not know the key "key"')
    expect(() => defineStation({ ...minimalConfig(), sessionCapabilities: {
      forSession: () => [], mail: 1,
    } } as never)).toThrow("sessionCapabilities.mail must be a closure")
  })

  test("a station may review every call made under the grants it issues", () => {
    expect(() => defineStation({ ...minimalConfig(), grantReview: {
      review: () => ({ allow: false, reason: "Not while the person is away." }),
    } })).not.toThrow()
    expect(() => defineStation({ ...minimalConfig(), grantReview: { review: 1 } } as never))
      .toThrow("grantReview must be an object")
    expect(() => defineStation({ ...minimalConfig(), grantReview: {
      review: () => ({ allow: true }), key: 1,
    } } as never)).toThrow('grantReview does not know the key "key"')
  })

  test("a station may judge every gated call as the daemon's checker", () => {
    expect(() => defineStation({ ...minimalConfig(), checker: {
      check: () => ({ allow: false, reason: "Pushing to main publishes an unreviewed change." }),
    } })).not.toThrow()
    expect(() => defineStation({ ...minimalConfig(), checker: { check: 1 } } as never))
      .toThrow("checker must be an object with a check(tend, request, ctx) closure")
    expect(() => defineStation({ ...minimalConfig(), checker: {
      check: () => ({ allow: true, reason: "Local." }), key: 1,
    } } as never)).toThrow('checker does not know the key "key"')
  })

  test("a checker may answer that it could not judge a call, and says so through CALL_VERDICT_SHAPES", () => {
    expect(CALL_VERDICT_SHAPES).toContain("unjudged")
    expect(() => defineStation({ ...minimalConfig(), checker: {
      check: () => ({ unjudged: true, reason: "Stopped before it judged this call." }),
    } })).not.toThrow()
  })

  test("a checker may hear the sessions it judges, and says so through CHECKER_HOOKS", () => {
    expect(CHECKER_HOOKS).toContain("gated")
    expect(() => defineStation({ ...minimalConfig(), checker: {
      check: () => ({ allow: true, reason: "Local." }), gated: () => {},
    } })).not.toThrow()
    expect(() => defineStation({ ...minimalConfig(), checker: { check: () => ({ allow: true, reason: "Local." }), gated: 1 } } as never))
      .toThrow("checker.gated must be a gated(tend, sessions, ctx) closure.")
  })

  test("an action may tell the checker, in plain words, what it asks of a caller wearing one ref", () => {
    const action = { description: "d", input: {}, run: () => ({}) }
    expect(() => defineStation({ ...minimalConfig(), actions: { push: { ...action, policy: { callerRef: "prs-lead", words: "Only on a PR Brian asked about." } } } })).not.toThrow()
    expect(() => defineStation({ ...minimalConfig(), actions: { push: { ...action, policy: { callerRef: "prs-lead", words: " " } } } }))
      .toThrow("policy must be { callerRef, words }")
    expect(() => defineStation({ ...minimalConfig(), actions: { push: { ...action, policy: "Only on a PR Brian asked about." as never } } }))
      .toThrow("policy must be { callerRef, words }")
  })

  test("an action name with a dot cannot ride the route namespace", () => {
    expect(() =>
      defineStation({ 
        ...minimalConfig(),
        actions: {
          "babysit.pr": {
            description: "d",
            input: {},
            run: async () => ({}),
          },
        },
      }),
    ).toThrow(/babysit\.pr/)
  })

  test("an arrival is an object with a run, like a loop", () => {
    expect(() =>
      defineStation({ 
        ...minimalConfig(),
        arrival: (async () => {}) as never,
      }),
    ).toThrow(/arrival/)
    const station = defineStation({ 
      ...minimalConfig(),
      arrival: { run: async () => {} },
    })
    expect(typeof station.arrival?.run).toBe("function")
  })

  test("a stationHealth section is an object with a run and nothing else", () => {
    expect(() => defineStation({ ...minimalConfig(), stationHealth: (async () => {}) as never })).toThrow("stationHealth must be an object with a run(tend, health, ctx) closure.")
    expect(() => defineStation({ ...minimalConfig(), stationHealth: { run: async () => {}, every: "1m" } as never })).toThrow('stationHealth does not know the key "every".')
    expect(typeof defineStation({ ...minimalConfig(), stationHealth: { run: async () => {} } }).stationHealth?.run).toBe("function")
  })

  test("a prompted section is an object with a run and nothing else", () => {
    expect(() => defineStation({ ...minimalConfig(), prompted: (async () => {}) as never })).toThrow("prompted must be an object with a run(tend, event, ctx) closure.")
    expect(() => defineStation({ ...minimalConfig(), prompted: { run: async () => {}, first: true } as never })).toThrow('prompted does not know the key "first".')
    expect(typeof defineStation({ ...minimalConfig(), prompted: { run: async () => {} } }).prompted?.run).toBe("function")
  })

  test("a station supplies handoff strategies by id, each once, never under Tend's own id", () => {
    const writeAFile = { id: "write-a-file", handOff: async () => "moved" as const }
    expect(defineStation({ ...minimalConfig(), handoffs: [writeAFile] }).handoffs).toEqual([writeAFile])
    expect(() => defineStation({ ...minimalConfig(), handoffs: writeAFile as never })).toThrow("handoffs must be an array")
    expect(() => defineStation({ ...minimalConfig(), handoffs: [{ id: "no.dots", handOff: writeAFile.handOff }] })).toThrow("A handoff strategy is { id, handOff(input, operations) }")
    expect(() => defineStation({ ...minimalConfig(), handoffs: [{ id: "compact-on-target", handOff: writeAFile.handOff }] })).toThrow("is Tend's own")
    expect(() => defineStation({ ...minimalConfig(), handoffs: [writeAFile, writeAFile] })).toThrow('"write-a-file" is declared twice')
  })

  test("mail tags are configuration: an action declares its tags, the station its relations, each checked where written", () => {
    const answer = { description: "Answer.", input: {}, run: () => ({}) }
    const relations = () => ["report"]
    const station = defineStation({ ...minimalConfig(), mail: { relations }, actions: { answer: { ...answer, mail: { tags: ["answer", "ask-answer"] } } } })
    expect(station.mail?.relations).toBe(relations)
    expect(station.actions?.answer?.mail).toEqual({ tags: ["answer", "ask-answer"] })
    expect(() => defineStation({ ...minimalConfig(), mail: {} as never })).toThrow("mail must be an object with a relations(sender, recipient, ctx) closure.")
    expect(() => defineStation({ ...minimalConfig(), mail: { relations, tags: [] } as never })).toThrow('mail does not know the key "tags".')
    expect(() => defineStation({ ...minimalConfig(), actions: { answer: { ...answer, mail: { tags: ["Answer"] } } } })).toThrow("a message tag is lowercase")
    expect(() => defineStation({ ...minimalConfig(), actions: { answer: { ...answer, mail: { tags: "answer" } as never } } })).toThrow("mail must be { tags: [...] }")
    expect(() => defineStation({ ...minimalConfig(), actions: { answer: { ...answer, mail: { tags: ["a", "b", "c", "d", "e", "f", "g", "h", "i"] } } } })).toThrow("at most 8 tags")
  })

  test("a sessionLifecycle needs its remove, and takes restore beside it", () => {
    expect(() =>
      defineStation({ 
        ...minimalConfig(),
        sessionLifecycle: (async () => {}) as never,
      }),
    ).toThrow(
      "sessionLifecycle must be an object with a remove(tend, event, ctx) closure.",
    )
    expect(() =>
      defineStation({ 
        ...minimalConfig(),
        sessionLifecycle: { restore: async () => {} } as never,
      }),
    ).toThrow(
      "sessionLifecycle must be an object with a remove(tend, event, ctx) closure.",
    )
    const station = defineStation({ 
      ...minimalConfig(),
      sessionLifecycle: { remove: async () => {}, restore: async () => {} },
    })
    expect(typeof station.sessionLifecycle?.remove).toBe("function")
    expect(typeof station.sessionLifecycle?.restore).toBe("function")
  })

  test("sessionLifecycle refuses an unknown key and a restore that is not a closure", () => {
    expect(() =>
      defineStation({ 
        ...minimalConfig(),
        sessionLifecycle: { remove: async () => {}, cleanup: async () => {} } as never,
      }),
    ).toThrow('sessionLifecycle does not know the key "cleanup".')
    expect(() =>
      defineStation({ 
        ...minimalConfig(),
        sessionLifecycle: { remove: async () => {}, restore: "later" } as never,
      }),
    ).toThrow(
      "sessionLifecycle's restore must be a restore(tend, session, ctx) closure.",
    )
  })

  test("a section that is absent is simply not there — no silent default", () => {
    const station = defineStation(minimalConfig())
    expect(station.loop).toBeUndefined()
    expect(station.actions).toBeUndefined()
    expect(station.arrival).toBeUndefined()
    expect(station.sessionLifecycle).toBeUndefined()
  })
})

describe("machines", () => {
  test("local carries its terminal and derives its id", () => {
    const machine = local({ terminal: fakeTerminal() })
    expect(machine.transport).toBe("local")
    expect(machine.terminal.id).toBe("fake")
  })

  test("ssh carries host and terminal — both always written", () => {
    const machine = ssh({ host: "dev-brian", terminal: fakeTerminal() })
    if (machine.transport !== "ssh") throw new Error("expected an ssh machine")
    expect(machine.host).toBe("dev-brian")
  })

  test("local without a terminal is refused — nothing is defaulted", () => {
    expect(() => local({} as never)).toThrow(/terminal/)
  })

  test("ssh without a host is refused", () => {
    expect(() => ssh({ terminal: fakeTerminal() } as never)).toThrow(/host/)
  })

  test("an agent program's transport is checked where it is written (SDK-03)", () => {
    const terminal = fakeTerminal()
    const agent = { id: "custom", effort: { kind: "none" } satisfies ProgramEffort, command: () => ({ executable: "x", args: [] }) }
    expect(() => local({ terminal, agent: agent as never })).toThrow(/ChildTransport/)
    const transport = {
      kind: "child", framing: "ndjson", probe: [{ kind: "describe" }],
      deliveries: ["queue"],
      promptLimits: { attachments: 8, images: 4 },
      encode: () => [], decode: (_frame: unknown, memo: unknown) => ({ events: [], memo }),
    } as const
    expect(local({ terminal, agent: { ...agent, transport } }).agent?.transport?.kind).toBe("child")
    for (const broken of [
      { ...transport, kind: "service" },
      { ...transport, framing: "jsonrpc" },
      { ...transport, probe: [] },
      { ...transport, probe: [{ kind: "abort" }] },
      { ...transport, probe: [{ kind: "configure", setting: "model", value: null }] },
      { ...transport, deliveries: undefined },
      { ...transport, deliveries: ["followUp"] },
      { ...transport, promptLimits: undefined },
      { ...transport, promptLimits: { attachments: 0, images: 4 } },
      { ...transport, transcript: { file: () => "x" } },
      { ...transport, decode: undefined },
      "ndjson",
    ]) expect(() => local({ terminal, agent: { ...agent, transport: broken as never } })).toThrow(/ChildTransport/)
    expect(() => ssh({ host: "h", terminal, agent: { ...agent, transport: { ...transport, encode: 1 } as never } })).toThrow(/ssh\(\.\.\.\)/)
  })

  test("an optional transcriptRoots declaration must be a function (transcript authority)", () => {
    const terminal = fakeTerminal()
    expect(() => local({ terminal, agent: { ...pi(), transcriptRoots: [] } as never })).toThrow(/transcriptRoots must be a function/)
    const declared: AgentProgram = { ...pi(), transcriptRoots: () => ["/tmp/tend-project-home"] }
    expect(local({ terminal, agent: declared }).agent?.transcriptRoots?.({ stateDir: "/s", environment: {} })).toEqual(["/tmp/tend-project-home"])
  })

  test("a transport's transcript file callback may take the canonical intended roots", () => {
    const terminal = fakeTerminal()
    const seen: (readonly string[] | undefined)[] = []
    const base = piTransport()
    const transport: ConversationTransport = {
      ...base,
      transcript: {
        file: (_stateDir, _resume, roots) => { seen.push(roots); return "x" },
        select: base.transcript!.select,
      },
    }
    const agent: AgentProgram = { ...pi(), transport }
    const program = local({ terminal, agent }).agent!
    expect(program.transport.transcript!.file("/state", undefined, ["/root/a"])).toBe("x")
    expect(program.transport.transcript!.file("/state")).toBe("x")
    expect(seen).toEqual([["/root/a"], undefined])
  })

  test("local and ssh accept an agents list and freeze a defensive copy", () => {
    const terminal = fakeTerminal()
    const extra = pi({ executable: "/custom/pi" })
    const agents = [extra]
    const machine = local({ terminal, agents })
    expect(machine.agents).toHaveLength(1)
    expect(machine.agents![0]).toBe(extra)
    expect(Object.isFrozen(machine.agents)).toBe(true)
    agents.push(pi())
    expect(machine.agents).toHaveLength(1)
    const remote = ssh({ host: "h", terminal, agents: [extra] })
    expect(remote.agents).toHaveLength(1)
    expect(remote.agents![0]).toBe(extra)
  })

  test("the agents list is validated — a broken program, a non-array and a duplicate refuse", () => {
    const terminal = fakeTerminal()
    const bare = { id: "bare", effort: { kind: "none" } satisfies ProgramEffort, command: () => ({ executable: "x", args: [] }) }
    expect(() => local({ terminal, agents: [bare] as never })).toThrow(/ChildTransport/)
    expect(() => local({ terminal, agents: "pi" as never })).toThrow(/agents must be an array/)
    expect(() => local({ terminal, agents: [pi(), pi()] })).toThrow(/twice/)
    expect(() => ssh({ host: "h", terminal, agent: pi(), agents: [pi()] })).toThrow(/both as its agent and in agents/)
  })

  test("a display label must be one non-empty trimmed line", () => {
    const terminal = fakeTerminal()
    expect(() => local({ terminal, agent: { ...pi(), label: "  " } as never })).toThrow(/display label/)
    expect(() => local({ terminal, agents: [{ ...pi(), label: "two\nlines" } as never] })).toThrow(/display label/)
    expect(local({ terminal, agent: { ...pi(), label: "Pi (custom)" } }).agent!.label).toBe("Pi (custom)")
  })

  test("an unknown machine option is still refused", () => {
    expect(() => local({ terminal: fakeTerminal(), nonsense: true } as never)).toThrow(/does not know the key/)
    expect(() => ssh({ host: "h", terminal: fakeTerminal(), nonsense: true } as never)).toThrow(/does not know the key/)
  })

  test("a terminal must hold the whole interface", () => {
    expect(() =>
      local({
        terminal: {
          id: "half",
          spawn: () => ({
            result: Promise.resolve("x"),
            retire: async () => {},
          }),
        } as never,
      }),
    ).toThrow(/terminal/)
  })
})

describe("parseEvery", () => {
  test("seconds and minutes parse to milliseconds", () => {
    expect(parseEvery("30s")).toBe(30_000)
    expect(parseEvery("5m")).toBe(300_000)
    expect(parseEvery("1s")).toBe(1_000)
  })

  test("anything else is refused, speakably", () => {
    for (const bad of ["30", "s30", "30h", "0s", "-5m", "1.5s", "", "5 m"]) {
      expect(() => parseEvery(bad)).toThrow(/every/)
    }
  })
})

describe("the definition's icon and titled actions (ledger 177)", () => {
  test("an icon must be one of the kit's names; a title is one short line; one primary at most, and titled", () => {
    expect(() => defineStation({ ...minimalConfig(), icon: "sparkle" } as never)).toThrow(/icon must be one of the kit's icon names/)
    expect(defineStation({ ...minimalConfig(), icon: "users" }).icon).toBe("users")
    const action = (extra: object) => ({ description: "d", input: {}, run: () => undefined, ...extra })
    expect(() => defineStation({ ...minimalConfig(), actions: { a: action({ title: " x " }) } } as never)).toThrow(/title must be one trimmed line/)
    expect(() => defineStation({ ...minimalConfig(), actions: { a: action({ primary: true }) } } as never)).toThrow(/is primary, so it needs a title/)
    expect(() =>
      defineStation({ ...minimalConfig(), actions: { a: action({ title: "A", primary: true }), b: action({ title: "B", primary: true }) } } as never),
    ).toThrow(/Only one action can be primary/)
  })

  test("stationActionFacts lists the titled actions with whether their schema needs a field", () => {
    const config = defineStation({ 
      ...minimalConfig(),
      actions: {
        delegate: { description: "d", input: { goal: { type: "string" }, model: { type: "string", optional: true } }, title: "New worker…", primary: true, run: () => undefined },
        refresh: { description: "r", input: { pr: { type: "number", optional: true } }, title: "Refresh", run: () => undefined },
        inspect: { description: "i", input: { slot: { type: "string" } }, run: () => undefined },
      },
    })
    expect(stationActionFacts(config)).toEqual([
      { name: "delegate", title: "New worker…", takesInput: true, primary: true },
      { name: "refresh", title: "Refresh", takesInput: false },
    ])
  })

  test("a station may lend one of its titled person's actions to every failing station, and the facts mark it", () => {
    const fix = { description: "Fix a failing station.", input: { stationId: { type: "string" }, machine: { type: "string" } }, title: "Fix in Upkeep", access: "user", run: () => undefined } as const
    const config = defineStation({ ...minimalConfig(), actions: { fix }, offers: { stationFailure: "fix" } })
    expect(stationActionFacts(config)).toEqual([{ name: "fix", title: "Fix in Upkeep", takesInput: true, offers: "station-failure" }])
    const refusal = /offers.stationFailure must name one of this station's titled actions with access: "user"/
    expect(() => defineStation({ ...minimalConfig(), actions: { fix }, offers: { stationFailure: "mend" } })).toThrow(refusal)
    expect(() => defineStation({ ...minimalConfig(), actions: { fix: { ...fix, access: "all" } }, offers: { stationFailure: "fix" } })).toThrow(refusal)
    expect(() => defineStation({ ...minimalConfig(), actions: { fix }, offers: { stationFailure: "fix", also: "x" } } as never)).toThrow(/offers/)
  })

  test("a station may name the removed stations it succeeds, each by a well-formed station id", () => {
    expect(STATION_FIELDS).toContain("succeeds")
    expect(defineStation({ ...minimalConfig(), succeeds: ["prs", "old_one"] }).succeeds).toEqual(["prs", "old_one"])
    const refusal = /succeeds must list station ids/
    expect(() => defineStation({ ...minimalConfig(), succeeds: "prs" } as never)).toThrow(refusal)
    expect(() => defineStation({ ...minimalConfig(), succeeds: ["has space"] })).toThrow(refusal)
    expect(() => defineStation({ ...minimalConfig(), succeeds: [7] } as never)).toThrow(refusal)
    expect(() => defineStation({ ...minimalConfig(), id: "fixers", succeeds: ["fixers"] })).toThrow(/does not succeed itself/)
  })

  test("a station may fence the programs, credentials and providers its agents run on", () => {
    expect(STATION_AGENTS_KEYS).toEqual(["programs", "credentials", "providers", "seats"])
    const fence = { programs: ["pi"], credentials: { pi: ["tag" as const] }, providers: { deny: ["openai"] } }
    expect(defineStation({ ...minimalConfig(), agents: fence }).agents).toEqual(fence)
    expect(() => defineStation({ ...minimalConfig(), agents: { programs: [] } })).toThrow(/agents.programs must list/)
    expect(() => defineStation({ ...minimalConfig(), agents: { programs: ["pi"], credentials: { claude: ["own"] } } })).toThrow(/agents.credentials names "claude"/)
    expect(() => defineStation({ ...minimalConfig(), agents: { programs: ["pi"], credentials: { pi: ["key"] } } } as never)).toThrow(/agents.credentials.pi must list kinds/)
    expect(() => defineStation({ ...minimalConfig(), agents: { programs: ["pi"], providers: { allow: ["x"] } } } as never)).toThrow(/agents.providers/)
    expect(() => defineStation({ ...minimalConfig(), agents: { programs: ["pi"], ladder: "default" } } as never)).toThrow(/agents/)
  })

  test("a station may cap its model price per 1M input tokens and name the in-cap choices a launch falls to", () => {
    const luna = { program: "pi", model: { provider: "litellm", modelId: "openai/us/gpt-5.6-luna" } }
    expect(STATION_MODELS_KEYS).toEqual(["maxInputPerMillion", "defaults", "prices"])
    expect(defineStation({ ...minimalConfig(), models: { maxInputPerMillion: 0.5, defaults: [luna] } }).models).toEqual({ maxInputPerMillion: 0.5, defaults: [luna] })
    expect(() => defineStation({ ...minimalConfig(), models: { maxInputPerMillion: -1, defaults: [luna] } })).toThrow(/maxInputPerMillion must be a price/)
    expect(() => defineStation({ ...minimalConfig(), models: { maxInputPerMillion: 0.5, defaults: [] } })).toThrow(/models.defaults must list 1 to 8/)
    expect(() => defineStation({ ...minimalConfig(), models: { maxInputPerMillion: 0.5, defaults: [{ program: "pi" }] } })).toThrow("models.defaults[0] must name a model.")
    expect(() => defineStation({ ...minimalConfig(), models: { maxInputPerMillion: 0.5, defaults: [luna], ceiling: 1 } } as never)).toThrow(/models/)
  })

  test("a station may pin the price of each model it declares, for when the catalog carries none", () => {
    const luna = { program: "pi", model: { provider: "litellm", modelId: "openai/us/gpt-5.6-luna" } }
    const prices = { "litellm/openai/us/gpt-5.6-luna": { input: 0.2, output: 1.2 } }
    expect(defineStation({ ...minimalConfig(), models: { maxInputPerMillion: 0.5, defaults: [luna], prices } }).models).toEqual({ maxInputPerMillion: 0.5, defaults: [luna], prices })
    expect(() => defineStation({ ...minimalConfig(), models: { maxInputPerMillion: 0.5, defaults: [luna], prices: { "litellm/mystery": { input: 0.1, output: 0.1 } } } }))
      .toThrow('models.prices names "litellm/mystery", which models.defaults does not declare.')
    expect(() => defineStation({ ...minimalConfig(), models: { maxInputPerMillion: 0.5, defaults: [luna], prices: { "litellm/openai/us/gpt-5.6-luna": { input: -1, output: 1.2 } } } }))
      .toThrow(/models.prices\["litellm\/openai\/us\/gpt-5.6-luna"\] must be \{ input, output \}/)
  })

  test("an action may say it acts outside Tend or deletes something; core only lists it", () => {
    const close = { description: "Close a PR.", input: {}, access: "user", delegable: true, effect: "outside", run: () => undefined } as const
    expect(defineStation({ ...minimalConfig(), actions: { close } }).actions?.close?.effect).toBe("outside")
    expect(() => defineStation({ ...minimalConfig(), actions: { close: { ...close, effect: "loud" as never } } })).toThrow('The action "close" effect is "outside" or "deletes".')
  })

  test("an action may say it only reads", () => {
    const inspect = { description: "Inspect a Worker.", input: {}, access: "user", delegable: true, readOnly: true, run: () => undefined } as const
    expect(defineStation({ ...minimalConfig(), actions: { inspect } }).actions?.inspect?.readOnly).toBe(true)
    expect(() => defineStation({ ...minimalConfig(), actions: { inspect: { ...inspect, readOnly: false as never } } })).toThrow('The action "inspect" readOnly is true or absent.')
  })

  test("an action may name the boolean input every call must confirm with", () => {
    const close = { description: "Close a PR.", input: { pr: "number", confirmed: { type: "boolean", optional: true } }, access: "user", delegable: true, confirm: "confirmed", run: () => undefined } as const
    expect(defineStation({ ...minimalConfig(), actions: { close } }).actions?.close?.confirm).toBe("confirmed")
    expect(() => defineStation({ ...minimalConfig(), actions: { close: { ...close, confirm: "pr" } } })).toThrow('The action "close" confirm must name a boolean input field.')
    expect(() => defineStation({ ...minimalConfig(), actions: { close: { ...close, confirm: "missing" } } })).toThrow('The action "close" confirm must name a boolean input field.')
  })

  test("stationAgentCallableActions lists what another station's agent can be granted, as declared", () => {
    const config = defineStation({ 
      ...minimalConfig(),
      actions: {
        close: { description: "c", input: { pr: "number", confirmed: "boolean" }, access: "user", delegable: true, confirm: "confirmed", run: () => undefined },
        answer: { description: "a", input: { sessionId: "string" }, access: "user", delegable: true, grantResource: "sessionId", run: () => undefined },
        fix: { description: "f", input: {}, title: "Fix", access: "all", run: () => undefined },
        push: { description: "p", input: {}, access: "user", run: () => undefined },
        report: { description: "r", input: {}, access: "station", run: () => undefined },
        archive: { description: "ar", input: {}, access: "station", delegable: true, effect: "deletes", run: () => undefined },
        file: { description: "fi", input: {}, delegable: true, run: () => undefined },
        inspect: { description: "i", input: {}, run: () => undefined },
      },
    })
    const id = config.id
    expect(stationAgentCallableActions(config)).toEqual([
      { station: id, stationTitle: config.title, action: "close", operation: `actions.${id}.close`, description: "c", access: "user", delegable: true, confirm: "confirmed", runsOn: "here" },
      { station: id, stationTitle: config.title, action: "answer", operation: `actions.${id}.answer`, description: "a", access: "user", delegable: true, grantResource: "sessionId", runsOn: "here" },
      { station: id, stationTitle: config.title, action: "fix", operation: `actions.${id}.fix`, title: "Fix", description: "f", access: "all", delegable: false, runsOn: "here" },
      { station: id, stationTitle: config.title, action: "archive", operation: `actions.${id}.archive`, description: "ar", access: "station", delegable: true, effect: "deletes", runsOn: "here" },
      { station: id, stationTitle: config.title, action: "file", operation: `actions.${id}.file`, description: "fi", access: "station", delegable: true, runsOn: "here" },
    ])
  })
})

describe("a station's seats", () => {
  const fence = { programs: ["claude-code"], credentials: { "claude-code": ["home" as const] } }
  test("a seat with a fence and a ladder is admitted", () => {
    expect(() => defineStation({ ...minimalConfig(), agents: { programs: ["pi"], seats: { lead: { fence, ladder: "workers" } } } })).not.toThrow()
  })
  test("a seat with a bad fence, no ladder, a stray key or seats of its own is refused by name", () => {
    expect(() => defineStation({ ...minimalConfig(), agents: { programs: ["pi"], seats: { lead: { fence: { programs: [] }, ladder: "workers" } } } })).toThrow(/agents.programs/)
    expect(() => defineStation({ ...minimalConfig(), agents: { programs: ["pi"], seats: { lead: { fence, ladder: " " } } } })).toThrow(/agents.seats.lead.ladder/)
    expect(() => defineStation({ ...minimalConfig(), agents: { programs: ["pi"], seats: { lead: { fence, ladder: "workers", extra: 1 } as never } } })).toThrow(/extra/)
    expect(() => defineStation({ ...minimalConfig(), agents: { programs: ["pi"], seats: { lead: { fence: { ...fence, seats: {} } as never, ladder: "workers" } } } })).toThrow(/may not hold seats/)
  })
})
