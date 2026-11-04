import { afterEach, beforeEach, expect, test } from "bun:test"
import { join } from "node:path"

import { pinnedToolsOf } from "../../../../packages/protocol/src/proxied-servers"
import { testClock } from "../../../../packages/protocol/src/test-clock"
import { PROXIED_TOOLS_GRANT, type Terminal } from "../../../../packages/tend/src/index"
import { createAgentSettings } from "../conversations/agent-settings"
import { createDaemonRuntime, type DaemonRuntime } from "../runtime/daemon-runtime"
import { createSessionFiles, launchedFolderOf, nodeSessionFilesIo } from "../sessions/session-files"
import { GRANT_JOURNAL_BOUNDS, openGrantJournal } from "../sessions/grant-journal"
import { openSessionGrantStore } from "../sessions/grant-store"
import { createSessionHost } from "../sessions/session-host"
import type { StationRecord } from "../state/state-document"
import { openStateWriter } from "../state/state-writer"
import { fakeOAuthMcpServer, memorySecrets, type FakeTool } from "../test-support/fake-oauth-mcp-server"
import { testIds } from "../test-support/ids"
import { TEST_LAUNCH_ENVIRONMENT } from "../test-support/launch-environment"
import { temporaryDirectories } from "../test-support/temporary-directories"
import { fakeTerminalSpawn } from "../test-support/test-terminal"
import { buildProcedures } from "../transport/procedures"
import { createProxiedMcp } from "./proxied-mcp"
import { createProxiedProcedures } from "./proxied-procedures"

let runtime: DaemonRuntime
beforeEach(() => { runtime = createDaemonRuntime() })
afterEach(async () => { await runtime.dispose() })
const directories = temporaryDirectories()

const MACHINE = "brian@dev-brian"
const TOKEN = "0123456789abcdef0123456789abcdef"

const quietTerminal: Terminal = {
  id: "fake",
  spawn: () => fakeTerminalSpawn("t-1"),
  alive: async () => true,
  kill: async () => {},
  attach: () => ({ argv: ["fake"] }),
}

const station = (id: string): StationRecord => ({ id, title: id, updatedRevision: 0, draw: null, view: null, conditions: [], sessions: [] })

const runQuery: FakeTool = {
  name: "run_query",
  description: "Run a Honeycomb query over a dataset.",
  inputSchema: { type: "object", properties: { dataset: { type: "string" } }, required: ["dataset"] },
  answer: (args) => ({ content: [{ type: "text", text: `rows of ${String(args.dataset)}` }] }),
}
const listBoards: FakeTool = {
  name: "list_boards",
  description: "List the team's boards.",
  inputSchema: { type: "object" },
  answer: () => ({ content: [{ type: "text", text: "no boards" }] }),
}

const openWorld = async () => {
  const directory = await directories.create("tend-proxied-")
  const writer = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory: directory })
  await writer.write((document) => ({ ...document, stations: [station("workers")] }))
  const grantStore = await openSessionGrantStore({ id: testIds(0), path: join(directory, "grants.json") })
  const grantJournal = await openGrantJournal({ ...GRANT_JOURNAL_BOUNDS, id: testIds(0), path: join(directory, "grant-calls.json") })
  const sessions = createSessionHost({ launchEnvironment: TEST_LAUNCH_ENVIRONMENT, randomId: testIds(0), clock: testClock({ startsAt: 0 }), scope: runtime.scope("services"), writer, socketPath: "/tmp/x.sock", grantStore, grantJournal })
  sessions.registerAdapter("workers", quietTerminal)
  sessions.wireConversations({ markUnreachableActions: () => {} } as never)
  const remote = fakeOAuthMcpServer({ origin: "https://honeycomb.test", tools: [runQuery, listBoards] })
  const secrets = memorySecrets()
  let keys = 0
  const proxiedMcp = createProxiedMcp({
    machine: MACHINE,
    servers: () => writer.current().agents?.proxied ?? {},
    secrets: secrets.store,
    fetch: remote.fetch,
    randomKey: () => `key-${String(++keys)}`,
    redirectUrl: "http://127.0.0.1:7253/tend/proxied-mcp/signed-in",
    clientVersion: "test",
  })
  const proxied = createProxiedProcedures({ proxied: proxiedMcp, sessions, pinned: () => pinnedToolsOf(writer.current().agents?.proxied ?? {}) })
  const unused = async (): Promise<never> => { throw new Error("unused") }
  const procedures = buildProcedures({
    sessions,
    sessionFiles: createSessionFiles({ io: nodeSessionFilesIo, folderOf: launchedFolderOf(sessions, process.cwd()) }),
    agentToolInputs: sessions.toolSurfaceOf,
    agents: createAgentSettings({
      machine: MACHINE,
      writer,
      stations: { programForPreview: () => undefined, seatsOf: () => [], stationAgents: ({ stationId }) => ({ stationId, declared: undefined, offered: [], models: undefined, seatLadder: null, fence: {} }), stationPrograms: unused, models: unused },
      accounts: { list: async () => [], add: unused, remove: unused, schedule: unused, beginSignIn: unused, completeSignIn: unused, signInStatus: () => { throw new Error("unused") }, has: () => true },
      probes: { probeNow: unused, nextTryOf: () => undefined },
      proxied: proxiedMcp,
    }),
    proxied,
    drawStation: async () => {},
    actionTools: () => [],
    reloadStation: async () => ({ fingerprint: "f", revision: 1 }),
    releaseMachinePin: async () => {}, restartStation: async () => {}, sendStationHome: async () => {},
  })
  const spawn = async (displayName: string) => ((await procedures["sessions.spawn"]!({ stationId: "workers", displayName, launch: { executable: "sh" } })) as { id: string }).id
  const as = (sessionId: string) => ({ caller: { kind: "agent" as const, sessionId, callsign: `called-${sessionId}`, stationId: "workers", token: TOKEN } })
  const grant = (sessionId: string, scope: { readonly operations: readonly string[]; readonly resources: readonly string[] }, epoch: string) =>
    sessions.verbsFor("workers").mintGrant!({ sessionId, for: "session", operations: [...scope.operations], resources: [...scope.resources], epoch })
  const configure = (proxiedEdit: unknown) => procedures["agents.configure"]!({ machine: MACHINE, proxied: proxiedEdit })
  const signIn = async () => {
    const started = await procedures["proxied.signIn.begin"]!({ machine: MACHINE, server: "honeycomb" }) as { key: string; url: string }
    return procedures["proxied.signIn.complete"]!({ machine: MACHINE, key: started.key, landing: remote.approve(started.url) })
  }
  const menu = async (sessionId: string) => ((await procedures.tools!({}, as(sessionId))) as { tools: { name: string; input: unknown }[] }).tools
  return { writer, sessions, grantJournal, procedures, proxied, remote, secrets, spawn, as, grant, configure, signIn, menu }
}

test("agents.configure refuses 'tend', names Tend's own tools use, bad names and non-http urls, and keeps a good server", async () => {
  const { configure, procedures, writer } = await openWorld()
  await expect(configure({ tend: { url: "https://x.test/mcp" } })).rejects.toThrow('cannot be "tend"')
  await expect(configure({ sessions: { url: "https://x.test/mcp" } })).rejects.toThrow('cannot be named "sessions"')
  await expect(configure({ actions: { url: "https://x.test/mcp" } })).rejects.toThrow('cannot be named "actions"')
  await expect(configure({ "honey comb": { url: "https://x.test/mcp" } })).rejects.toThrow("letters, digits, - and _")
  await expect(configure({ honeycomb: { url: "file:///etc/passwd" } })).rejects.toThrow("http(s) address")
  await expect(configure({ honeycomb: { url: "https://x.test/mcp", command: "sh" } })).rejects.toThrow('unknown key "command"')
  expect(writer.current().agents?.proxied).toBeUndefined()

  await configure({ honeycomb: { url: "https://honeycomb.test/mcp", pinned: ["run_query"] } })
  const policy = await procedures["agents.policy"]!({}) as { hosts: { proxied: unknown }[] }
  expect(policy.hosts[0]!.proxied).toEqual([{ name: "honeycomb", url: "https://honeycomb.test/mcp", pinned: ["run_query"], signedIn: false }])
  await configure({ honeycomb: null })
  expect(writer.current().agents?.proxied).toBeUndefined()
})

test("removing a server forgets its sign-in, so adding it again starts signed out", async () => {
  const world = await openWorld()
  await world.configure({ honeycomb: { url: world.remote.mcpUrl } })
  await world.signIn()
  expect(world.secrets.kept.size).toBe(1)
  await world.configure({ honeycomb: null })
  expect(world.secrets.kept.size).toBe(0)
  await world.configure({ honeycomb: { url: world.remote.mcpUrl } })
  const policy = await world.procedures["agents.policy"]!({}) as { hosts: { proxied: { signedIn: boolean }[] }[] }
  expect(policy.hosts[0]!.proxied[0]!.signedIn).toBe(false)
})

test("a session lists only search and describe and the pinned tools, finds the rest by search, and its call reaches the server once signed in", async () => {
  const world = await openWorld()
  await world.configure({ honeycomb: { url: world.remote.mcpUrl, pinned: ["list_boards"] } })
  const sessionId = await world.spawn("Worker")
  await world.grant(sessionId, PROXIED_TOOLS_GRANT, "proxied")
  const call = world.proxied.resolve("honeycomb.run_query")!
  await expect(call({ dataset: "prod" }, world.as(sessionId))).rejects.toThrow("Settings › Agents › Proxied MCP servers › Sign in")

  expect((await world.menu(sessionId)).filter((tool) => tool.name.startsWith("proxied.") || tool.name.startsWith("honeycomb."))
    .map((tool) => tool.name)).toEqual(["proxied.search", "proxied.describe"])
  await world.signIn()
  const listed = (await world.menu(sessionId)).filter((tool) => tool.name.startsWith("proxied.") || tool.name.startsWith("honeycomb."))
  expect(listed.map((tool) => tool.name)).toEqual(["proxied.search", "proxied.describe", "honeycomb.list_boards"])

  expect(await world.procedures["proxied.search"]!({ query: "query" }, world.as(sessionId))).toEqual({ tools: [{ name: "honeycomb.run_query", description: runQuery.description }], unavailable: [] })
  expect(await world.procedures["proxied.describe"]!({ name: "honeycomb.run_query" }, world.as(sessionId))).toEqual({ name: "honeycomb.run_query", description: runQuery.description, input: runQuery.inputSchema })
  expect(await call({ dataset: "prod" }, world.as(sessionId))).toEqual({ proxiedResult: { content: [{ type: "text", text: "rows of prod" }] } })

  const page = await world.grantJournal.issuerPage("workers", undefined, 10)
  const recorded = { caller: sessionId, operation: "proxied.call", resource: "@tool", input: { tool: "honeycomb.run_query", arguments: { dataset: "prod" } } }
  expect(page.calls.map(({ sessionId: caller, operation, resource, input, outcome, answer }) => ({ caller, operation, resource, input, outcome, answer }))).toEqual([
    { ...recorded, outcome: "unknown", answer: expect.stringContaining("is signed out") },
    { ...recorded, outcome: "succeeded", answer: null },
  ])
})

test("a session its station grants nothing proxied is refused, and one granted a single tool reaches only that tool", async () => {
  const world = await openWorld()
  await world.configure({ honeycomb: { url: world.remote.mcpUrl } })
  await world.signIn()
  const plain = await world.spawn("Plain")
  await expect(world.proxied.resolve("honeycomb.run_query")!({ dataset: "prod" }, world.as(plain))).rejects.toThrow("may not use proxied MCP tools")
  await expect(world.procedures["proxied.search"]!({}, world.as(plain))).rejects.toThrow("may not use proxied MCP tools")
  expect((await world.menu(plain)).some((tool) => tool.name.startsWith("proxied.") || tool.name.startsWith("honeycomb."))).toBe(false)

  const single = await world.spawn("Single")
  await world.grant(single, { operations: ["proxied.call"], resources: ["honeycomb.run_query"] }, "one-tool")
  expect((await world.menu(single)).filter((tool) => tool.name.startsWith("proxied.") || tool.name.startsWith("honeycomb.")).map((tool) => tool.name)).toEqual(["honeycomb.run_query"])
  expect(await world.proxied.resolve("honeycomb.run_query")!({ dataset: "dev" }, world.as(single))).toEqual({ proxiedResult: { content: [{ type: "text", text: "rows of dev" }] } })
  await expect(world.proxied.resolve("honeycomb.list_boards")!({}, world.as(single))).rejects.toThrow("may not use proxied MCP tools")
  expect(world.remote.counts.calls).toBe(1)
})

test("a gated session's proxied call goes through Safety with the session and the tool named, and a refusal stops it", async () => {
  const world = await openWorld()
  await world.configure({ honeycomb: { url: world.remote.mcpUrl } })
  await world.signIn()
  const sessionId = await world.spawn("Gated")
  await world.grant(sessionId, PROXIED_TOOLS_GRANT, "proxied")
  await world.writer.write((document) => ({ ...document, stations: [...document.stations, station("safety")], agents: { ...document.agents, permissions: { checker: "safety", gated: ["tend"], warnAfter: 3, stopAfter: 5 } } }))
  const asked: { sessionId: string; tool: string; subject: string }[] = []
  world.sessions.wireHosting({ runChecker: async (_checker: string, call: { sessionId: string; tool: string; subject: string }) => { asked.push(call); return { allow: false, reason: "Not the production dataset." } }, mailRelations: () => [] } as never)
  await expect(world.proxied.resolve("honeycomb.run_query")!({ dataset: "prod" }, world.as(sessionId))).rejects.toThrow("PERMISSION_DENIED")
  expect(asked).toMatchObject([{ sessionId, tool: "proxied.call", subject: expect.stringContaining('"tool":"honeycomb.run_query"') }])
  expect(world.remote.counts.calls).toBe(0)
})

test("the token never reaches the policy read, the session's tools, the answer or the journal", async () => {
  const world = await openWorld()
  await world.configure({ honeycomb: { url: world.remote.mcpUrl, pinned: ["run_query"] } })
  await world.signIn()
  const sessionId = await world.spawn("Worker")
  await world.grant(sessionId, PROXIED_TOOLS_GRANT, "proxied")
  const answer = await world.proxied.resolve("honeycomb.run_query")!({ dataset: "prod" }, world.as(sessionId))
  const kept = JSON.parse(world.secrets.kept.get(`${MACHINE}/honeycomb`)!) as { tokens: { access_token: string; refresh_token: string } }
  const seen = JSON.stringify([
    await world.procedures["agents.policy"]!({}),
    await world.menu(sessionId),
    answer,
    await world.grantJournal.issuerPage("workers", undefined, 10),
    world.writer.current(),
  ])
  expect(seen).not.toContain(kept.tokens.access_token)
  expect(seen).not.toContain(kept.tokens.refresh_token)
})

test("signing in and out is the person's alone, on the machine that holds the sign-in", async () => {
  const world = await openWorld()
  await world.configure({ honeycomb: { url: world.remote.mcpUrl } })
  const sessionId = await world.spawn("Worker")
  await expect(world.procedures["proxied.signIn.begin"]!({ machine: MACHINE, server: "honeycomb" }, world.as(sessionId))).rejects.toThrow(/cannot reach that procedure/)
  await expect(world.procedures["proxied.signIn.begin"]!({ machine: "brian@mac", server: "honeycomb" })).rejects.toThrow(`holds the proxied MCP sign-ins of "${MACHINE}"`)
  await world.signIn()
  await world.procedures["proxied.signOut"]!({ machine: MACHINE, server: "honeycomb" })
  expect(world.secrets.kept.size).toBe(0)
  const policy = await world.procedures["agents.policy"]!({}) as { hosts: { proxied: { signedIn: boolean }[] }[] }
  expect(policy.hosts[0]!.proxied[0]!.signedIn).toBe(false)
})
