import { createSessionFiles, launchedFolderOf, nodeSessionFilesIo } from "../../daemon/src/sessions/session-files"
import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { mkdtemp } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { InMemoryTransport } from "@modelcontextprotocol/server"

import { runTendCli, type CliIo } from "./cli"
import { runTendMcp, SCOPE_SILENCE_MS, TOOL_LIST_PATIENCE_MS, type McpIo } from "./mcp"
import { CapabilitiesUnsettled } from "../../../packages/protocol/src/station-refusals"
import { TEND_PRESENCE, TEND_SKILL } from "../../../packages/tend/src/agent-guidance"
import { createDaemonRuntime } from "../../daemon/src/runtime/daemon-runtime"
import { createSessionHost } from "../../daemon/src/sessions/session-host"
import { openSessionGrantStore } from "../../daemon/src/sessions/grant-store"
import { GRANT_JOURNAL_BOUNDS, openGrantJournal } from "../../daemon/src/sessions/grant-journal"
import { openStateWriter } from "../../daemon/src/state/state-writer"
import type { StateDocument } from "../../daemon/src/state/state-document"
import { startDaemonServer } from "../../daemon/src/transport/daemon-server"
import { realClock, type Clock } from "../../daemon/src/runtime/timers"
import { NOT_SAMPLED } from "../../daemon/src/runtime/cpu-sample"
import { watchMainThread, type MainThreadWatch } from "../../daemon/src/runtime/main-thread-watch"
import { buildProcedures } from "../../daemon/src/transport/procedures"
import { createUpdateLine } from "../../daemon/src/transport/update-status"
import type { ActionTool } from "../../daemon/src/stations/station-hosting"
import { NO_ATTACHMENTS, TEST_LAUNCH_ENVIRONMENT } from "../../daemon/src/test-support/launch-environment"
import { hostedAgentToolInputs } from "../../daemon/src/sessions/agent-tool-inputs"
import { createProxiedMcp } from "../../daemon/src/proxied-mcp/proxied-mcp"
import { createProxiedProcedures } from "../../daemon/src/proxied-mcp/proxied-procedures"
import { fakeOAuthMcpServer, memorySecrets } from "../../daemon/src/test-support/fake-oauth-mcp-server"
import { PROXIED_TOOLS_GRANT } from "../../../packages/tend/src/proxied"

const TOKEN = "0123456789abcdef0123456789abcdef"
const ROTATED = "fedcba9876543210fedcba9876543210"
const MODERN = "2026-07-28"
const LEGACY = "2025-11-25"

type JsonRpc = { jsonrpc: "2.0"; id?: number; method?: string; params?: Record<string, unknown>; result?: Record<string, unknown>; error?: { code: number; message: string } }


const manualTimers = () => {
  const pending = new Map<() => void, number>()
  const dueAt = (ms: number) => [...pending].filter(([, armed]) => armed === ms).map(([onDue]) => onDue)
  const armed = async (ms: number) => {
    while (dueAt(ms).length === 0) await new Promise((resolve) => setImmediate(resolve))
  }
  return {
    startTimer: (ms: number, onDue: () => void) => {
      pending.set(onDue, ms)
      return () => { pending.delete(onDue) }
    },
    runOut: () => {
      for (const onDue of [...pending.keys()]) { pending.delete(onDue); onDue() }
    },
    runShorterThan: (ms: number) => {
      for (const [onDue, armed] of [...pending]) if (armed < ms) { pending.delete(onDue); onDue() }
    },
    armed,
    elapse: async (ms: number) => {
      await armed(ms)
      for (const onDue of dueAt(ms)) { pending.delete(onDue); onDue() }
    },
  }
}

const unsettled = () => Promise.resolve(Response.json({ error: { code: "capabilities-unsettled", message: new CapabilitiesUnsettled().message } }, { status: 400 }))

const station = (id: string, sessions: StateDocument["stations"][number]["sessions"]) => ({
  id, title: id, updatedRevision: 0, draw: null, view: null, conditions: [], sessions,
})

const planSession = (token: string) => ({
  id: "sess-plan", callsign: "called-sess-plan", displayName: "Plan", alive: true, machine: "local", terminal: "fake", terminalSessionId: null,
  token, launch: { executable: "sh" }, card: { station: null, agent: null }, asks: [], board: { template: { id: "blank", regions: [] }, proposals: [] },
  run: { kind: "conversation", program: "pi", rest: { kind: "none" }, sessionFile: "/state/sess-plan.jsonl", summary: { status: "idle", revision: 0, epoch: 1, pendingRequests: 0 } },
}) as unknown as StateDocument["stations"][number]["sessions"][number]


const mcpClient = (transport: InMemoryTransport) => {
  let nextId = 0
  const answers = new Map<number, (message: JsonRpc) => void>()
  const notices: JsonRpc[] = []
  let noticed = Promise.withResolvers<void>()
  transport.onmessage = (raw) => {
    const message = raw as JsonRpc
    if (message.id !== undefined && message.method === undefined) {
      answers.get(message.id)?.(message)
      answers.delete(message.id)
      return
    }
    notices.push(message)
    noticed.resolve()
    noticed = Promise.withResolvers<void>()
  }
  return {
    request: async (method: string, params: Record<string, unknown>): Promise<JsonRpc> => {
      const id = ++nextId
      const answered = Promise.withResolvers<JsonRpc>()
      answers.set(id, answered.resolve)
      await transport.send({ jsonrpc: "2.0", id, method, params })
      return answered.promise
    },
    notify: (method: string, params: Record<string, unknown>) => transport.send({ jsonrpc: "2.0", method, params }),
    count: (method: string): number => notices.filter((notice) => notice.method === method).length,
    notice: async (method: string): Promise<JsonRpc> => {
      for (;;) {
        const index = notices.findIndex((notice) => notice.method === method)
        if (index !== -1) return notices.splice(index, 1)[0]!
        await noticed.promise
      }
    },
  }
}

const scriptedFeed = (send: McpIo["fetch"] = fetch as McpIo["fetch"]) => {
  const text = new TextEncoder()
  let feed: ReadableStreamDefaultController<Uint8Array> | undefined
  let opens = 0
  const opened = Promise.withResolvers<void>()
  return {
    fetch: ((input, init) => {
      if (new URL(String(input)).pathname !== "/v1/board/changes") return send(input, init)
      opens += 1
      opened.resolve()
      return Promise.resolve(new Response(new ReadableStream<Uint8Array>({ start: (controller) => { feed = controller } })))
    }) as McpIo["fetch"],
    opened: opened.promise,
    opens: () => opens,
    frame: (scope?: string) => feed!.enqueue(text.encode(JSON.stringify(scope === undefined ? { type: "changed" } : { type: "changed", scope }) + "\n")),
    keepalive: () => feed!.enqueue(text.encode("\n")),
  }
}

const modernMeta = { _meta: {
  "io.modelcontextprotocol/protocolVersion": MODERN,
  "io.modelcontextprotocol/clientInfo": { name: "probe", version: "1" },
  "io.modelcontextprotocol/clientCapabilities": {},
} }

describe("tend mcp", () => {
  let runtime: ReturnType<typeof createDaemonRuntime>
  const open: Array<() => Promise<void>> = []
  beforeEach(() => { runtime = createDaemonRuntime() })
  afterEach(async () => {
    for (const close of open.splice(0).reverse()) await close()
    await runtime.dispose()
  })


  const daemon = async (options: { grants?: { resources: string[]; operations: string[] }[]; mainThread?: MainThreadWatch; proxiedRemote?: ReturnType<typeof fakeOAuthMcpServer> } = {}) => {
    const directory = await mkdtemp(join(tmpdir(), "tend-mcp-"))
    const socketPath = join(directory, "tend.sock")
    const writer = await openStateWriter({ scope: runtime.scope("writer"), stateDirectory: directory, now: () => Date.now() })
    open.push(() => writer.close())
    await writer.write((document) => ({
      ...document,
      stations: [station("workers", [planSession(TOKEN)]), station("prs", [])],
    }))
    const grantStore = await openSessionGrantStore({ id: () => crypto.randomUUID(), path: join(directory, "session-grants.json") })
    const grantJournal = await openGrantJournal({ ...GRANT_JOURNAL_BOUNDS, id: () => crypto.randomUUID(), path: join(directory, "grant-calls.json") })
    const sessions = createSessionHost({ launchEnvironment: TEST_LAUNCH_ENVIRONMENT, clock: realClock, randomId: () => crypto.randomUUID(), scope: runtime.scope("services"), writer, socketPath, grantStore, grantJournal })
    open.push(() => sessions.stop())
    const initialGrants = options.grants ?? [
      { resources: ["@action"], operations: ["actions.workers.delegate"] },
      { resources: ["worker-1"], operations: ["actions.workers.triage"] },
    ]
    for (const [index, grant] of initialGrants.entries()) {
      await sessions.verbsFor("workers").mintGrant!({ sessionId: "sess-plan", for: "session", ...grant, epoch: `mcp-test-${index}` })
    }
    sessions.wireConversations({ deliverMail: async () => {}, markUnreachableActions: () => {} } as never)
    const offered: Record<string, string[]> = { workers: ["delegate", "triage"], prs: ["review"] }
    const inputs: Record<string, ActionTool["input"]> = {
      triage: { type: "object", additionalProperties: false, required: ["workerId"], properties: { workerId: { type: "string" } } },
    }
    const actionOf = (stationId: string, action: string): ActionTool => ({
      name: `actions.${stationId}.${action}`,
      description: `The ${stationId} station's ${action} action.`,
      ...(action === "triage" ? { grantResource: "workerId" } : {}),
      input: inputs[action] ?? { type: "object", additionalProperties: false, properties: {} },
    })
    let activations = 0
    const agentToolInputs = hostedAgentToolInputs(sessions.toolSurfaceOf, () => String(activations))
    const actionsOf = (stationId: string): ActionTool[] => offered[stationId]!.map((action) => actionOf(stationId, action))
    const secrets = memorySecrets()
    const proxiedMcp = options.proxiedRemote === undefined ? undefined : createProxiedMcp({
      machine: "local",
      servers: () => writer.current().agents?.proxied ?? {},
      secrets: secrets.store,
      fetch: options.proxiedRemote.fetch,
      randomKey: () => crypto.randomUUID(),
      redirectUrl: "http://127.0.0.1:7253/tend/proxied-mcp/signed-in",
      clientVersion: "test",
    })
    const proxied = proxiedMcp === undefined ? undefined : createProxiedProcedures({ proxied: proxiedMcp, sessions, pinned: () => [] })
    const server = await startDaemonServer({ attachmentBackend: NO_ATTACHMENTS,
      clock: realClock, randomId: () => crypto.randomUUID(),
      scope: runtime.scope("services"),
      socketPath,
      writer,
      subscribeToolChanges: sessions.subscribeToolChanges,
      subscribeRelists: sessions.subscribeRelists,
      agentToolInputs,
      ...(options.mainThread === undefined ? {} : { mainThread: options.mainThread }),
      ...(proxied === undefined ? {} : { proxiedProcedure: proxied.resolve }),
      procedures: buildProcedures({
        ...(proxied === undefined ? {} : { proxied }),
        sessions,
        sessionFiles: createSessionFiles({ io: nodeSessionFilesIo, folderOf: launchedFolderOf(sessions, process.cwd()) }),
        agentToolInputs,
        updateLine: createUpdateLine({ state: async () => null, install: async () => null, switchNow: async () => null }),
        drawStation: async () => {},
        actionTools: (audience) => audience.kind === "agent" ? actionsOf(audience.stationId) : [...actionsOf("workers"), ...actionsOf("prs")],
        releaseMachinePin: async () => {}, restartStation: async () => {}, sendStationHome: async () => {},
        reloadStation: async () => ({ fingerprint: "unused", revision: 0 }),
      }),
      resolveAgent: (token) => sessions.resolveAgent(token),
      resolveStartingAgent: (token) => sessions.resolveStartingAgent(token),
    })
    open.push(() => server.stop())
    const moveTo = (stationId: string) => writer.write((document) => ({
      ...document,
      stations: document.stations.map((candidate) => ({
        ...candidate,
        sessions: candidate.id === stationId
          ? [...candidate.sessions, ...document.stations.flatMap((other) => other.sessions)]
          : [],
      })),
    }))
    const rotate = () => writer.write((document) => ({
      ...document,
      stations: document.stations.map((candidate) => ({
        ...candidate,
        sessions: candidate.sessions.map((session) => ({ ...session, token: ROTATED })),
      })),
    }))
    const reloadWorkers = () => writer.write((document) => ({
      ...document,
      stations: document.stations.map((candidate) => ({ ...candidate, updatedRevision: candidate.updatedRevision + 1 })),
    }))
    const reloadWorkersOffering = async (action: string) => {
      offered.workers = [action]
      activations += 1
      await reloadWorkers()
    }
    const reloadWorkersInput = async (action: string, input: ActionTool["input"]) => {
      inputs[action] = input
      activations += 1
      await reloadWorkers()
    }
    return { socketPath, moveTo, rotate, reloadWorkersOffering, reloadWorkersInput, grantStore, writer, sessions, proxiedMcp, secrets }
  }


  const serve = (socketPath: string, env: Record<string, string>, send: McpIo["fetch"] = fetch as McpIo["fetch"]) => {
    const [ours, theirs] = InMemoryTransport.createLinkedPair()
    const timers = manualTimers()
    const err: string[] = []
    let next = 0
    const requests: { path: string; authorization: string | null }[] = []
    const io: McpIo = {
      env,
      socketPath,
      fetch: (input, init) => {
        requests.push({ path: new URL(String(input)).pathname, authorization: new Headers(init.headers).get("authorization") })
        return send(input, init)
      },
      stderr: (text) => err.push(text),
      transport: theirs,
      startTimer: timers.startTimer,
      invocationId: () => `mcp-${++next}`,
      now: () => Date.now(),
    }
    const exited = runTendMcp(io)
    open.push(async () => {
      await ours.close()
      await exited
    })
    return { client: mcpClient(ours), exited, stderr: () => err.join(""), timers, transport: ours, requests }
  }

  const shell = async (socketPath: string, argv: string[]) => {
    const out: string[] = []
    const err: string[] = []
    const io: CliIo = {
      stdout: (text) => out.push(text),
      stderr: (text) => err.push(text),
      env: { TEND_SOCKET: socketPath, TEND_SESSION_TOKEN: TOKEN },
      startTimer: manualTimers().startTimer,
      invocationId: () => crypto.randomUUID(),
      now: () => Date.now(),
    }
    const status = await runTendCli(argv, io)
    return { status, out: out.join(""), err: err.join("") }
  }

  test("closing the MCP transport aborts an in-flight catalogue refresh", async () => {
    const { socketPath, reloadWorkersOffering } = await daemon()
    const started = Promise.withResolvers<void>()
    let hold = false
    let aborted = false
    let release: (() => void) | undefined
    const served = serve(socketPath, { TEND_SOCKET: socketPath, TEND_SESSION_TOKEN: TOKEN }, (input, init) => {
      if (!hold || !String(input).endsWith("/v1/rpc/tools")) return fetch(input, init)
      started.resolve()
      return new Promise<Response>((_resolve, reject) => {
        release = () => reject(new DOMException("stopped", "AbortError"))
        init.signal!.addEventListener("abort", () => { aborted = true; release!() }, { once: true })
      })
    })
    await served.client.request("initialize", { protocolVersion: LEGACY, capabilities: {}, clientInfo: { name: "probe", version: "1" } })
    await served.client.notify("notifications/initialized", {})
    hold = true
    await reloadWorkersOffering("triage")
    await started.promise
    try {
      await served.transport.close()
      expect(await served.exited).toBe(0)
      expect(aborted).toBe(true)
    } finally {
      release?.()
    }
  })

  test("every daemon request carries the session credential, including the catalogue-change feed", async () => {
    const { socketPath } = await daemon()
    const served = serve(socketPath, { TEND_SOCKET: socketPath, TEND_SESSION_TOKEN: TOKEN })
    await served.client.request("server/discover", { ...modernMeta })
    await served.client.request("tools/list", { ...modernMeta })
    expect(served.requests.some(request => request.path === "/v1/board/changes")).toBe(true)
    for (const request of served.requests) expect(request.authorization).toBe(`Bearer ${TOKEN}`)
  })

  test("a session whose capabilities are still settling is served, and its first list waits until they settle", async () => {
    const { socketPath } = await daemon()
    let settled = false
    const served = serve(socketPath, { TEND_SOCKET: socketPath, TEND_SESSION_TOKEN: TOKEN }, (input, init) =>
      settled || !String(input).endsWith("/v1/rpc/tools") ? fetch(input, init) : unsettled())
    await served.client.request("server/discover", { ...modernMeta })
    const listing = served.client.request("tools/list", { ...modernMeta })
    for (const ms of [250, 500, 1_000]) await served.timers.elapse(ms)
    await served.timers.armed(2_000)
    settled = true
    await served.timers.elapse(2_000)
    const listed = await listing
    expect((listed.result?.tools as { name: string }[]).map((tool) => tool.name)).toContain("actions.workers.delegate")
    expect(served.stderr()).not.toContain(new CapabilitiesUnsettled().message)
  })

  test("a session that starts while its daemon is still booting is served, and its first list waits for the daemon", async () => {
    const { socketPath } = await daemon()
    let refused = 0
    const served = serve(socketPath, { TEND_SOCKET: socketPath, TEND_SESSION_TOKEN: TOKEN }, (input, init) =>
      refused >= 4 ? fetch(input, init) : (refused += 1, Promise.reject(new Error("connect ENOENT"))))
    await served.client.request("server/discover", { ...modernMeta })
    let listed: JsonRpc | undefined
    void served.client.request("tools/list", { ...modernMeta }).then((answer) => { listed = answer })
    while (listed === undefined) {
      served.timers.runShorterThan(5_000)
      await new Promise((resolve) => setImmediate(resolve))
    }
    expect((listed.result?.tools as { name: string }[]).map((tool) => tool.name)).toContain("actions.workers.delegate")
  })

  test("a list whose capabilities are still settling when the program's patience runs out answers no tools, and the catalogue is announced once they settle", async () => {
    const { socketPath } = await daemon()
    let settled = true
    const served = serve(socketPath, { TEND_SOCKET: socketPath, TEND_SESSION_TOKEN: TOKEN }, (input, init) =>
      settled || !String(input).endsWith("/v1/rpc/tools") ? fetch(input, init) : unsettled())
    await served.client.request("initialize", { protocolVersion: LEGACY, capabilities: {}, clientInfo: { name: "pi", version: "1" } })
    await served.client.notify("notifications/initialized", {})
    settled = false
    const listing = served.client.request("tools/list", {})
    await served.timers.elapse(TOOL_LIST_PATIENCE_MS)
    expect((await listing).result?.tools).toEqual([])

    settled = true
    served.timers.runShorterThan(TOOL_LIST_PATIENCE_MS)
    await served.client.notice("notifications/tools/list_changed")
    const names = ((await served.client.request("tools/list", {})).result?.tools as { name: string }[]).map(({ name }) => name)
    expect(names).toContain("actions.workers.delegate")
  })

  test("a session whose capability owner changes while the bridge starts is served, not exited: its first read and its first list read again until the declaration commits", async () => {
    const { socketPath } = await daemon()
    const owner = "The session capability owner changed during declaration."
    let refusals = 0
    const served = serve(socketPath, { TEND_SOCKET: socketPath, TEND_SESSION_TOKEN: TOKEN }, (input, init) =>
      refusals < 3 && String(input).endsWith("/v1/rpc/tools")
        ? (refusals += 1, Promise.resolve(Response.json({ error: { message: owner } }, { status: 400 })))
        : fetch(input, init))
    await served.client.request("initialize", { protocolVersion: LEGACY, capabilities: {}, clientInfo: { name: "pi", version: "1" } })
    await served.client.notify("notifications/initialized", {})
    let listed: JsonRpc | undefined
    void served.client.request("tools/list", {}).then((answer) => { listed = answer })
    while (listed === undefined) {
      served.timers.runShorterThan(5_000)
      await new Promise((resolve) => setImmediate(resolve))
    }
    expect(refusals).toBe(3)
    expect((listed.result?.tools as { name: string }[]).map(({ name }) => name)).toContain("actions.workers.delegate")
  })

  test("a list still waiting on settling capabilities ends when the client gives up on it", async () => {
    const { socketPath } = await daemon()
    const served = serve(socketPath, { TEND_SOCKET: socketPath, TEND_SESSION_TOKEN: TOKEN }, (input, init) =>
      String(input).endsWith("/v1/rpc/tools") ? unsettled() : fetch(input, init))
    await served.client.request("initialize", { protocolVersion: LEGACY, capabilities: {}, clientInfo: { name: "probe", version: "1" } })
    await served.client.notify("notifications/initialized", {})
    void served.client.request("tools/list", {})
    await served.timers.elapse(250)
    await served.transport.close()
    expect(await served.exited).toBe(0)
  })

  test("refuses to start without a session credential — never as the user", async () => {
    const { socketPath } = await daemon()
    const missing = serve(socketPath, { TEND_SOCKET: socketPath })
    expect(await missing.exited).toBe(64)
    expect(missing.stderr()).toContain("no session credential (TEND_SESSION_TOKEN)")
    const malformed = serve(socketPath, { TEND_SOCKET: socketPath, TEND_SESSION_TOKEN: "not-a-token" })
    expect(await malformed.exited).toBe(64)
    const unknown = serve(socketPath, { TEND_SOCKET: socketPath, TEND_SESSION_TOKEN: ROTATED })
    expect(await unknown.exited).toBe(1)
    expect(unknown.stderr()).toBe("tend mcp: The Tend session credential is invalid.\n")
    expect(unknown.stderr()).not.toContain(ROTATED)
  })

  test("a turn of tool calls and re-lists in an unchanged world reads the catalogue from the daemon once, and the next change reads it again", async () => {
    const { socketPath, reloadWorkersOffering } = await daemon()
    const { client, requests } = serve(socketPath, { TEND_SOCKET: socketPath, TEND_SESSION_TOKEN: TOKEN })
    await client.request("initialize", { protocolVersion: LEGACY, capabilities: {}, clientInfo: { name: "probe", version: "1" } })
    await client.notify("notifications/initialized", {})
    const listings = () => requests.filter(({ path }) => path === "/v1/rpc/tools").length
    while (listings() < 2) await new Promise((resolve) => setImmediate(resolve))
    const first = await client.request("tools/list", {})
    const settled = listings()
    for (let turn = 0; turn < 5; turn += 1) {
      await client.request("tools/call", { name: "sessions.messages", arguments: {} })
      expect((await client.request("tools/list", {})).result?.tools).toEqual(first.result?.tools)
    }
    expect(listings()).toBe(settled)
    await reloadWorkersOffering("triage")
    await client.notice("notifications/tools/list_changed")
    const names = ((await client.request("tools/list", {})).result?.tools as { name: string }[]).map(({ name }) => name)
    expect(names).toContain("actions.workers.triage")
  })

  test("a legacy client lists this session's catalogue and calls it with the shell's answers and refusals", async () => {
    const { socketPath } = await daemon()
    const { client } = serve(socketPath, { TEND_SOCKET: socketPath, TEND_SESSION_TOKEN: TOKEN })
    const opened = await client.request("initialize", { protocolVersion: LEGACY, capabilities: {}, clientInfo: { name: "probe", version: "1" } })
    expect(opened.result?.protocolVersion).toBe(LEGACY)
    expect(opened.result?.capabilities).toEqual({ tools: { listChanged: true } })
    expect(opened.result?.instructions).toContain("Tend MCP")
    expect(opened.result?.instructions).toContain("catalogue")
    expect(opened.result?.instructions).toBe(TEND_PRESENCE)
    expect(opened.result?.instructions).not.toContain("codemode")
    expect(opened.result?.instructions).not.toMatch(/CLI|shell|command line|tend call|skill/i)
    await client.notify("notifications/initialized", {})

    const listed = await client.request("tools/list", {})
    const shellTools = JSON.parse((await shell(socketPath, ["tools"])).out) as { name: string; description: string; input: unknown }[]
    expect(listed.result?.tools).toEqual(shellTools.map(({ name, description, input }) => ({ name, description, inputSchema: input })))
    expect(shellTools.map(({ name }) => name)).toContain("actions.workers.delegate")
    expect(shellTools.map(({ name }) => name)).not.toContain("actions.prs.review")

    const permitted = await client.request("tools/call", { name: "sessions.messages", arguments: {} })
    const viaShell = await shell(socketPath, ["call", "sessions.messages", "--input", "{}"])
    expect(viaShell.status).toBe(0)
    expect(permitted.result?.isError).toBeUndefined()
    expect(permitted.result?.content).toEqual([{ type: "text", text: viaShell.out.trimEnd() }])

    const refused = await client.request("tools/call", { name: "actions.prs.review", arguments: {} })
    const refusedViaShell = await shell(socketPath, ["call", "actions.prs.review", "--input", "{}"])
    expect(refusedViaShell.status).toBe(1)
    const sentence = refusedViaShell.err.replace(/^tend: /, "").trimEnd()
    expect(refused.result).toEqual({ content: [{ type: "text", text: sentence }], structuredContent: { refused: sentence, code: null }, isError: true })
  })

  test("a coded refusal reaches the agent's tool result and the shell with its code", async () => {
    const { socketPath } = await daemon()
    const { client } = serve(socketPath, { TEND_SOCKET: socketPath, TEND_SESSION_TOKEN: TOKEN })
    await client.request("initialize", { protocolVersion: LEGACY, capabilities: {}, clientInfo: { name: "probe", version: "1" } })
    await client.notify("notifications/initialized", {})
    const refusals = [
      { name: "sessions.send", input: { requestId: "note-steered", id: "sess-plan", body: "a note", delivery: "steer", when: "running" }, code: "turn-not-running" },
      { name: "sessions.send", input: { requestId: "note-queued", id: "sess-plan", body: "a note", delivery: "queue", when: "running" }, code: "running-needs-steer" },
      { name: "sessions.peers", input: { ref: { kind: "epic", id: "atlas" } }, code: "ref-out-of-reach" },
    ]
    for (const { name, input, code } of refusals) {
      const called = await client.request("tools/call", { name, arguments: input })
      const viaShell = await shell(socketPath, ["call", name, "--input", JSON.stringify(input)])
      const sentence = (called.result?.content as { text: string }[])[0]!.text
      expect(called.result).toEqual({ content: [{ type: "text", text: sentence }], structuredContent: { refused: sentence, code }, isError: true })
      expect(viaShell.status).toBe(1)
      expect(viaShell.err).toBe(`tend: ${sentence} (code: ${code})\n`)
    }
  })

  test("the update status is a listed read: an agent calls it unstamped and gets the line the shell prints", async () => {
    const { socketPath } = await daemon()
    const { client, requests } = serve(socketPath, { TEND_SOCKET: socketPath, TEND_SESSION_TOKEN: TOKEN })
    await client.request("initialize", { protocolVersion: LEGACY, capabilities: {}, clientInfo: { name: "probe", version: "1" } })
    await client.notify("notifications/initialized", {})
    const listed = await client.request("tools/list", {})
    const tools = listed.result?.tools as { name: string; inputSchema: unknown }[]
    expect(tools.find(({ name }) => name === "updates.status")?.inputSchema).toEqual({ type: "object", additionalProperties: false, required: [], properties: {} })
    const unreported = await client.request("tools/call", { name: "updates.status", arguments: {} })
    const unreportedWords = "The Tend app has not reported its update state to this daemon."
    expect(unreported.result).toEqual({ content: [{ type: "text", text: unreportedWords }], structuredContent: { refused: unreportedWords, code: null }, isError: true })
    const reported = await fetch("http://tend.local/v1/rpc/updates.report", { unix: socketPath, method: "POST", body: JSON.stringify({ line: "alpha.86 ready" }) } as RequestInit)
    expect(reported.status).toBe(200)
    const read = await client.request("tools/call", { name: "updates.status", arguments: {} })
    expect(read.result?.structuredContent).toEqual({ line: "alpha.86 ready" })
    expect(requests.filter(({ path }) => path === "/v1/rpc/updates.status")).toHaveLength(2)
    const shellRead = await shell(socketPath, ["update", "status"])
    expect(shellRead).toEqual({ status: 0, out: "alpha.86 ready\n", err: "" })
  })

  test("the skill's codemode discovery example finds callable members from the live MCP catalogue", async () => {
    const { socketPath } = await daemon()
    const { client } = serve(socketPath, { TEND_SOCKET: socketPath, TEND_SESSION_TOKEN: TOKEN })
    await client.request("initialize", { protocolVersion: LEGACY, capabilities: {}, clientInfo: { name: "codemode-probe", version: "1" } })
    await client.notify("notifications/initialized", {})
    const listed = await client.request("tools/list", {})
    const catalogue = listed.result?.tools as { name: string; description: string; inputSchema: unknown }[]
    const entries = catalogue.map(tool => ({ member: `mcp__tend__${tool.name.replace(/[^a-zA-Z0-9_]/g, "_")}`, tool }))
    const members = entries.map(({ member, tool }) => ({ name: member, description: tool.description }))
    const output: unknown[] = []
    const script = /```js\n([\s\S]*?)\n```/.exec(TEND_SKILL)?.[1]
    expect(script).toBeDefined()
    const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor
    await new AsyncFunction("text", "describeNamespace", "searchTools", script)(
      (value: unknown) => output.push(value),
      async (namespace: string) => {
        expect(namespace).toBe("tend")
        return { name: "mcp__tend", instructions: TEND_PRESENCE, tools: members.map(tool => tool.name) }
      },
      async (query: string, options: { namespace: string }) => {
        expect(query).toBe("read my messages")
        expect(options).toEqual({ namespace: "tend" })
        return members.filter(tool => tool.name === "mcp__tend__sessions_messages")
      },
    )
    expect(output).toHaveLength(2)
    const found = output[1] as typeof members
    expect(found).toHaveLength(1)
    expect(members.map(tool => tool.name)).toContain("mcp__tend__actions_workers_delegate")
    expect(members.map(tool => tool.name)).not.toContain("tend")
    const tools = Object.fromEntries(entries.map(({ member, tool }) => [member, async (args: Record<string, unknown>) =>
      (await client.request("tools/call", { name: tool.name, arguments: args })).result,
    ]))
    const answer = await tools[found[0]!.name]!({})
    expect(answer?.isError).toBeUndefined()
    expect(answer?.structuredContent).toEqual({ messages: [], nextRevision: 0 })
  })

  test("the skill's overview script composes real MCP reads and returns board identities and revisions", async () => {
    const { socketPath, sessions } = await daemon({ grants: [{ resources: ["@tool"], operations: ["board.read"] }] })
    await sessions.boards.patch({ session: "sess-plan", board: "notes", create: true, ops: [
      { op: "rename", name: "Notes" },
      { op: "add", shape: { id: "a", kind: "text", x: 0, y: 0, text: "a long note" } },
    ] }, { kind: "user" })
    const { client } = serve(socketPath, { TEND_SOCKET: socketPath, TEND_SESSION_TOKEN: TOKEN })
    await client.request("initialize", { protocolVersion: LEGACY, capabilities: {}, clientInfo: { name: "codemode-probe", version: "1" } })
    await client.notify("notifications/initialized", {})
    const listed = await client.request("tools/list", {})
    const catalogue = listed.result?.tools as { name: string }[]
    const tools = Object.fromEntries(catalogue.map(tool => [
      `mcp__tend__${tool.name.replace(/[^a-zA-Z0-9_]/g, "_")}`,
      async (args: Record<string, unknown>) => (await client.request("tools/call", { name: tool.name, arguments: args })).result,
    ]))
    expect(tools.mcp__tend__board_read).toBeFunction()
    const output: unknown[] = []
    const script = [...TEND_SKILL.matchAll(/```js\n([\s\S]*?)\n```/g)][1]?.[1]
    expect(script).toBeDefined()
    const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor
    await new AsyncFunction("tools", "text", script)(tools, (value: unknown) => output.push(value))
    expect(output).toEqual([
      { name: "messages", revision: 0, count: 0 },
      { name: "boards", boards: [{ id: "notes", name: "Notes", revision: 1, shapeCount: 1 }] },
    ])
  })

  test("a modern client discovers 2026-07-28, lists privately uncached, and refetches when a move changes the scope", async () => {
    const { socketPath, moveTo } = await daemon()
    const { client } = serve(socketPath, { TEND_SOCKET: socketPath, TEND_SESSION_TOKEN: TOKEN })
    const discovered = await client.request("server/discover", { ...modernMeta })
    expect(discovered.result?.supportedVersions).toContain(MODERN)
    expect(discovered.result?.capabilities).toMatchObject({ tools: { listChanged: true } })

    const before = await client.request("tools/list", { ...modernMeta })
    expect(before.result).toMatchObject({ resultType: "complete", ttlMs: 0, cacheScope: "private" })
    const namesOf = (answer: JsonRpc) => (answer.result?.tools as { name: string }[]).map(({ name }) => name)
    expect(namesOf(before)).toContain("actions.workers.delegate")

    void client.request("subscriptions/listen", { ...modernMeta, notifications: { toolsListChanged: true } })
    await client.notice("notifications/subscriptions/acknowledged")
    await moveTo("prs")
    const changed = await client.notice("notifications/tools/list_changed")
    expect(changed.params?._meta).toEqual({ "io.modelcontextprotocol/subscriptionId": 3 })

    const after = await client.request("tools/list", { ...modernMeta })
    expect(namesOf(after)).not.toContain("actions.workers.delegate")
    expect(namesOf(after)).not.toContain("actions.prs.review")
    expect(namesOf(after)).toContain("sessions.send")
  })

  test("a reload that changes the station's offering is announced to a legacy client, which refetches the new action", async () => {
    const { socketPath, reloadWorkersOffering } = await daemon()
    const { client } = serve(socketPath, { TEND_SOCKET: socketPath, TEND_SESSION_TOKEN: TOKEN })
    await client.request("initialize", { protocolVersion: LEGACY, capabilities: {}, clientInfo: { name: "probe", version: "1" } })
    await client.notify("notifications/initialized", {})
    await reloadWorkersOffering("triage")
    await client.notice("notifications/tools/list_changed")
    const names = ((await client.request("tools/list", {})).result?.tools as { name: string }[]).map(({ name }) => name)
    expect(names).toContain("actions.workers.triage")
    expect(names).not.toContain("actions.workers.delegate")
  })

  test("a list after a change that fails while capabilities settle is retried on the timer and lists the change", async () => {
    const { socketPath, reloadWorkersOffering } = await daemon()
    const owner = "The session capability owner changed during declaration."
    let failing = false
    let refused = 0
    const served = serve(socketPath, { TEND_SOCKET: socketPath, TEND_SESSION_TOKEN: TOKEN }, (input, init) =>
      failing && String(input).endsWith("/v1/rpc/tools")
        ? (refused += 1, Promise.resolve(Response.json({ error: { message: owner } }, { status: 400 })))
        : fetch(input, init))
    const turn = () => new Promise((resolve) => setTimeout(resolve, 5))
    await served.client.request("initialize", { protocolVersion: LEGACY, capabilities: {}, clientInfo: { name: "claude-code", version: "1" } })
    await served.client.notify("notifications/initialized", {})
    await served.client.request("tools/list", {})
    failing = true
    await reloadWorkersOffering("triage")
    await served.client.notice("notifications/tools/list_changed")
    let listed: JsonRpc | undefined
    void served.client.request("tools/list", {}).then((answer) => { listed = answer })
    while (refused === 0) await turn()
    failing = false
    for (let each = 0; each < 400 && listed === undefined; each += 1) {
      served.timers.runShorterThan(5_001)
      await turn()
    }
    expect((listed?.result?.tools as { name: string }[]).map(({ name }) => name)).toContain("actions.workers.triage")
  })

  test("the busy tally says who asked for tools: the daemon's feed, the bridge's peek, or the program's own listing", async () => {
    let now = 0
    let beat: (() => void) | undefined
    const clock: Clock = { now: () => now, setTimeout: (callback) => { beat = callback; return callback }, clearTimeout: () => { beat = undefined } }
    let cpu = 0
    const warnings: string[] = []
    const mainThread = watchMainThread({ clock, warn: (line) => warnings.push(line), sampler: NOT_SAMPLED, heapBytes: () => 0, nextTurn: async () => {}, cpuMs: () => cpu })
    open.push(async () => mainThread.stop())
    const { socketPath } = await daemon({ mainThread })
    const { client, requests } = serve(socketPath, { TEND_SOCKET: socketPath, TEND_SESSION_TOKEN: TOKEN })
    await client.request("initialize", { protocolVersion: LEGACY, capabilities: {}, clientInfo: { name: "pi", version: "1" } })
    await client.notify("notifications/initialized", {})
    while (requests.filter(({ path }) => path === "/v1/rpc/tools").length < 2) await new Promise((resolve) => setImmediate(resolve))
    await client.request("tools/list", {})
    cpu = 60_000
    now = 60_000
    beat?.()
    const busy = warnings.filter((line) => line.includes("was busy"))
    expect(busy).toHaveLength(1)
    expect(busy[0]).toMatch(/tools from station "workers" ×\d+ \([^)]*\bpi listings\b/)
    expect(busy[0]).toContain("feed reads")
    expect(busy[0]).toContain("bridge peeks")
  })

  test("five bridges see a hundred board changes without asking the daemon for tools, and one scope change costs each bridge one listing", async () => {
    const { socketPath, writer, grantStore } = await daemon()
    const bridges = Array.from({ length: 5 }, () => serve(socketPath, { TEND_SOCKET: socketPath, TEND_SESSION_TOKEN: TOKEN }))
    const readsOf = (bridge: (typeof bridges)[number]) => bridge.requests.filter(({ path }) => path === "/v1/rpc/tools").length
    for (const { client } of bridges) {
      await client.request("initialize", { protocolVersion: LEGACY, capabilities: {}, clientInfo: { name: "pi", version: "1" } })
      await client.notify("notifications/initialized", {})
      await client.request("tools/list", {})
    }
    for (const bridge of bridges) while (readsOf(bridge) < 3) await new Promise((resolve) => setImmediate(resolve))
    await Bun.sleep(20)
    const settled = bridges.map(readsOf)
    for (let change = 0; change < 100; change += 1) {
      await writer.write((document) => ({
        ...document,
        stations: document.stations.map((candidate) => ({ ...candidate, updatedRevision: candidate.updatedRevision + 1 })),
      }))
    }
    await Bun.sleep(50)
    expect(bridges.map(readsOf)).toEqual(settled)
    await grantStore.mint({ issuer: "workers", sessionId: "sess-plan", for: "session", resources: ["worker-2"], operations: ["actions.workers.triage"], epoch: "one-scope-change" })
    for (const { client } of bridges) await client.notice("notifications/tools/list_changed")
    expect(bridges.map(readsOf)).toEqual(settled)
    for (const { client } of bridges) await client.request("tools/list", {})
    expect(bridges.map(readsOf)).toEqual(settled.map((reads) => reads + 1))
  })

  test("an action that keeps its name and changes its input is announced and listed with the new input", async () => {
    const { socketPath, reloadWorkersInput } = await daemon({ grants: [{ resources: ["@action"], operations: ["actions.workers.delegate"] }] })
    const { client } = serve(socketPath, { TEND_SOCKET: socketPath, TEND_SESSION_TOKEN: TOKEN })
    await client.request("initialize", { protocolVersion: LEGACY, capabilities: {}, clientInfo: { name: "probe", version: "1" } })
    await client.notify("notifications/initialized", {})
    const delegateOf = async () => ((await client.request("tools/list", {})).result?.tools as { name: string; inputSchema: Record<string, unknown> }[])
      .find(({ name }) => name === "actions.workers.delegate")!
    expect((await delegateOf()).inputSchema).not.toHaveProperty("required")

    await reloadWorkersInput("delegate", { type: "object", additionalProperties: false, required: ["by"], properties: { by: { type: "string" } } })
    await client.notice("notifications/tools/list_changed")

    expect(await delegateOf()).toMatchObject({ inputSchema: { required: ["by"], properties: { by: { type: "string" } } } })
  })

  test("a grant-only mint and revoke refreshes the callable MCP tools without a board revision", async () => {
    const { socketPath, grantStore, writer } = await daemon()
    const { client, timers } = serve(socketPath, { TEND_SOCKET: socketPath, TEND_SESSION_TOKEN: TOKEN })
    await client.request("server/discover", { ...modernMeta })
    await client.request("tools/list", { ...modernMeta })
    void client.request("subscriptions/listen", { ...modernMeta, notifications: { toolsListChanged: true } })
    await client.notice("notifications/subscriptions/acknowledged")
    const toolsOf = async () => (await client.request("tools/list", { ...modernMeta })).result?.tools as { name: string; inputSchema: Record<string, any> }[]
    const resourcesOf = async () => toolsOf().then((tools) => tools.find(({ name }) => name === "actions.workers.triage")?.inputSchema.properties?.workerId?.enum)
    expect((await toolsOf()).map(({ name }) => name)).toContain("actions.workers.delegate")
    expect(await resourcesOf()).toEqual(["worker-1"])
    const revision = writer.current().revision

    const added = await grantStore.mint({ issuer: "workers", sessionId: "sess-plan", for: "session", resources: ["worker-2"], operations: ["actions.workers.triage"], epoch: "grant-only-mint" })
    await client.notice("notifications/tools/list_changed")
    expect(await resourcesOf()).toEqual(["worker-1", "worker-2"])
    expect(writer.current().revision).toBe(revision)

    await grantStore.revoke({ issuer: "workers", id: added.id })
    timers.runOut()
    await client.notice("notifications/tools/list_changed")
    expect(await resourcesOf()).toEqual(["worker-1"])
    expect(writer.current().revision).toBe(revision)
  })

  test("the first changes frame reconciles a grant committed between catalogue read and feed subscription", async () => {
    const { socketPath, grantStore, writer } = await daemon({ grants: [{ resources: ["@action"], operations: ["actions.workers.delegate"] }] })
    const feedRequested = Promise.withResolvers<void>()
    const releaseFeed = Promise.withResolvers<void>()
    const served = serve(socketPath, { TEND_SOCKET: socketPath, TEND_SESSION_TOKEN: TOKEN }, async (input, init) => {
      if (new URL(String(input)).pathname === "/v1/board/changes") {
        feedRequested.resolve()
        await releaseFeed.promise
      }
      return fetch(input, init)
    })
    await feedRequested.promise
    await served.client.request("server/discover", { ...modernMeta })
    await served.client.request("tools/list", { ...modernMeta })
    void served.client.request("subscriptions/listen", { ...modernMeta, notifications: { toolsListChanged: true } })
    await served.client.notice("notifications/subscriptions/acknowledged")
    const namesOf = async () => ((await served.client.request("tools/list", { ...modernMeta })).result?.tools as { name: string }[]).map(({ name }) => name)
    expect(await namesOf()).not.toContain("actions.workers.triage")
    const revision = writer.current().revision
    await grantStore.mint({ issuer: "workers", sessionId: "sess-plan", for: "session", resources: ["worker-1"], operations: ["actions.workers.triage"], epoch: "between-read-and-feed" })
    releaseFeed.resolve()
    await served.client.notice("notifications/tools/list_changed")
    expect(await namesOf()).toContain("actions.workers.triage")
    expect(writer.current().revision).toBe(revision)
  })

  test.each([true, false])("a switching credential bootstraps with no authority from a %s source and refreshes after commit", async (sourceAlive) => {
    const { socketPath, sessions, writer, grantStore } = await daemon()
    if (!sourceAlive) {
      await writer.write((document) => ({
        ...document,
        stations: document.stations.map((station) => ({
          ...station,
          sessions: station.sessions.map((session) => session.id === "sess-plan" ? { ...session, alive: false } : session),
        })),
      }))
    }
    const grantBaseline = await grantStore.list()
    const switchedToken = "abcdef0123456789abcdef0123456789"
    const identity = { sessionId: "sess-plan", stationId: "workers" }
    const publication = sessions.conversationStartingAgentLifecycle
    publication.begin(switchedToken, identity)
    const served = serve(socketPath, { TEND_SOCKET: socketPath, TEND_SESSION_TOKEN: switchedToken })
    const { client, timers } = served
    await client.request("server/discover", { ...modernMeta })
    expect((await client.request("tools/list", { ...modernMeta })).result?.tools).toEqual([])
    void client.request("subscriptions/listen", { ...modernMeta, notifications: { toolsListChanged: true } })
    await client.notice("notifications/subscriptions/acknowledged")

    publication.beginCommit(switchedToken)
    await writer.write((document) => ({
      ...document,
      stations: document.stations.map((station) => ({
        ...station,
        sessions: station.sessions.map((session) => session.id === "sess-plan"
          ? { ...session, alive: true, token: switchedToken }
          : session),
      })),
    }))
    expect(sessions.resolveAgent(switchedToken)).toEqual({ ...identity, callsign: "called-sess-plan" })
    await client.notice("notifications/tools/list_changed")
    expect((await client.request("tools/list", { ...modernMeta })).result?.tools).toEqual([])
    expect(sessions.resolveStartingAgent(switchedToken)).toBeDefined()
    expect(await grantStore.list()).toEqual(grantBaseline)
    publication.settle(switchedToken)

    timers.runOut()
    await client.notice("notifications/tools/list_changed")
    const tools = ((await client.request("tools/list", { ...modernMeta })).result?.tools as { name: string }[]).map(({ name }) => name)
    expect(tools).toContain("actions.workers.delegate")
    expect(tools).toContain("actions.workers.triage")
    const call = await client.request("tools/call", { name: "sessions.draw", arguments: { card: { title: "switched program" } } })
    expect(call.result?.isError).toBeUndefined()
    expect(await grantStore.list()).toEqual(grantBaseline)
  })

  test("a failed provisional switch credential is rejected while the old live session remains callable", async () => {
    const { socketPath, sessions } = await daemon()
    const failedToken = "fedcba9876543210fedcba9876543210"
    sessions.conversationStartingAgentLifecycle.begin(failedToken, { sessionId: "sess-plan", stationId: "workers" })
    const failed = serve(socketPath, { TEND_SOCKET: socketPath, TEND_SESSION_TOKEN: failedToken })
    const { client } = failed
    await client.request("server/discover", { ...modernMeta })
    expect((await client.request("tools/list", { ...modernMeta })).result?.tools).toEqual([])
    sessions.conversationStartingAgentLifecycle.settle(failedToken)

    expect(sessions.resolveAgent(failedToken)).toBeUndefined()
    expect(sessions.resolveAgent(TOKEN)).toEqual({ sessionId: "sess-plan", stationId: "workers", callsign: "called-sess-plan" })
    const rejected = await client.request("tools/list", { ...modernMeta })
    expect(rejected.result?.tools).toEqual([])
    expect(failed.stderr()).toContain("The Tend session credential is invalid.")
    const old = serve(socketPath, { TEND_SOCKET: socketPath, TEND_SESSION_TOKEN: TOKEN })
    const oldTools = (await old.client.request("tools/list", { ...modernMeta })).result?.tools as { name: string }[]
    expect(oldTools.map(({ name }) => name)).toContain("sessions.draw")
    expect(oldTools.map(({ name }) => name)).toContain("sessions.archive")
    const oldCall = await old.client.request("tools/call", { name: "sessions.draw", arguments: { card: { title: "still here" } } })
    expect(oldCall.result?.isError).toBeUndefined()
  })

  test("a move its client has not listed since is announced again when the session itself changes, until the client lists it (R-306)", async () => {
    const { socketPath, writer, moveTo } = await daemon()
    const { client, timers } = serve(socketPath, { TEND_SOCKET: socketPath, TEND_SESSION_TOKEN: TOKEN })
    await client.request("initialize", { protocolVersion: LEGACY, capabilities: {}, clientInfo: { name: "probe", version: "1" } })
    await client.notify("notifications/initialized", {})
    const namesOf = async () => ((await client.request("tools/list", {})).result?.tools as { name: string }[]).map(({ name }) => name)
    expect(await namesOf()).toContain("actions.workers.delegate")
    let revision = 0
    const compacted = () => writer.write((document) => ({
      ...document,
      stations: document.stations.map((candidate) => ({
        ...candidate,
        sessions: candidate.sessions.map((session) => ({ ...session, run: { ...session.run, summary: { ...(session.run as { summary: object }).summary, revision: ++revision } } }) as typeof session),
      })),
    }))
    await moveTo("prs")
    await client.notice("notifications/tools/list_changed")
    timers.runOut()
    await compacted()
    await client.notice("notifications/tools/list_changed")
    expect(await namesOf()).not.toContain("actions.workers.delegate")
    timers.runOut()
    await compacted()
    await expect(Promise.race([client.notice("notifications/tools/list_changed").then(() => "again"), client.request("tools/list", {}).then(() => "settled")])).resolves.toBe("settled")
  })

  const scoped = async () => {
    const { socketPath, grantStore } = await daemon()
    const feed = scriptedFeed()
    const served = serve(socketPath, { TEND_SOCKET: socketPath, TEND_SESSION_TOKEN: TOKEN }, feed.fetch)
    const toolReads = () => served.requests.filter(({ path }) => path === "/v1/rpc/tools").length
    await served.client.request("initialize", { protocolVersion: LEGACY, capabilities: {}, clientInfo: { name: "pi", version: "1" } })
    await served.client.notify("notifications/initialized", {})
    await feed.opened
    feed.frame("scope-1")
    await Bun.sleep(20)
    await served.client.request("tools/list", {})
    return { ...served, feed, grantStore, toolReads }
  }

  test("a hundred frames that leave this session's scope revision alone announce nothing and ask the daemon for no tools, and the client's lists answer from cache", async () => {
    const { client, feed, toolReads } = await scoped()
    const settled = toolReads()
    for (let frame = 0; frame < 100; frame += 1) feed.frame("scope-1")
    await Bun.sleep(20)
    await client.request("tools/list", {})
    expect(client.count("notifications/tools/list_changed")).toBe(0)
    expect(toolReads()).toBe(settled)
  })

  test("one frame that moves this session's scope revision announces once, and the client's next list asks the daemon once", async () => {
    const { client, feed, toolReads } = await scoped()
    const settled = toolReads()
    feed.frame("scope-2")
    await client.notice("notifications/tools/list_changed")
    await Bun.sleep(20)
    expect(client.count("notifications/tools/list_changed")).toBe(0)
    expect(toolReads()).toBe(settled)
    await client.request("tools/list", {})
    await client.request("tools/list", {})
    expect(toolReads()).toBe(settled + 1)
  })

  test("the feed's keepalive lines keep it open: the bridge does not reconnect or re-read on them", async () => {
    const { feed, timers, toolReads } = await scoped()
    const settled = toolReads()
    for (let beat = 0; beat < 3; beat += 1) feed.keepalive()
    await Bun.sleep(20)
    timers.runShorterThan(1_000)
    await Bun.sleep(20)
    expect(feed.opens()).toBe(1)
    expect(toolReads()).toBe(settled)
  })

  test("ten minutes without a scope revision re-validate once with one cheap read, which announces a scope that moved unheard", async () => {
    const { client, grantStore, timers, toolReads } = await scoped()
    const settled = toolReads()
    await grantStore.mint({ issuer: "workers", sessionId: "sess-plan", for: "session", resources: ["worker-2"], operations: ["actions.workers.triage"], epoch: "unheard" })
    await timers.elapse(SCOPE_SILENCE_MS)
    await client.notice("notifications/tools/list_changed")
    expect(toolReads()).toBe(settled + 1)
    await timers.armed(SCOPE_SILENCE_MS)
  })

  test("a board change that leaves the scope alone is not announced", async () => {
    const { socketPath, writer, rotate } = await daemon()
    const { client, timers } = serve(socketPath, { TEND_SOCKET: socketPath, TEND_SESSION_TOKEN: TOKEN })
    await client.request("initialize", { protocolVersion: LEGACY, capabilities: {}, clientInfo: { name: "probe", version: "1" } })
    await client.notify("notifications/initialized", {})
    await writer.write((document) => ({
      ...document,
      stations: document.stations.map((candidate) => ({ ...candidate, updatedRevision: candidate.updatedRevision + 1 })),
    }))
    await rotate()
    timers.runOut()
    await client.notice("notifications/tools/list_changed")
    const listed = await client.request("tools/list", {})
    expect(listed.result?.tools).toEqual([])
    await expect(Promise.race([client.notice("notifications/tools/list_changed").then(() => "twice"), client.request("tools/list", {}).then(() => "once")])).resolves.toBe("once")
  })

  test("the shell and the MCP server reach the daemon only through the one shared core", async () => {
    const channelImporters = new Set<string>()
    const built = await Bun.build({
      entrypoints: [join(import.meta.dir, "cli.ts"), join(import.meta.dir, "mcp.ts")],
      target: "bun",
      packages: "external",
      plugins: [{
        name: "channel-importers",
        setup(build) {
          build.onResolve({ filter: /daemon-channel-client$/ }, (args) => {
            channelImporters.add(args.importer)
            return undefined
          })
        },
      }],
    })
    expect(built.success).toBe(true)
    expect([...channelImporters]).toEqual([join(import.meta.dir, "tend-api.ts")])
  })

  test("a rotated credential is announced, then lists no tools and is refused on every call", async () => {
    const { socketPath, rotate } = await daemon()
    const served = serve(socketPath, { TEND_SOCKET: socketPath, TEND_SESSION_TOKEN: TOKEN })
    const { client } = served
    await client.request("initialize", { protocolVersion: LEGACY, capabilities: {}, clientInfo: { name: "probe", version: "1" } })
    await client.notify("notifications/initialized", {})
    await rotate()
    await client.notice("notifications/tools/list_changed")
    const listed = await client.request("tools/list", {})
    expect(listed.result?.tools).toEqual([])
    expect(served.stderr()).toContain("The Tend session credential is invalid.")
    const called = await client.request("tools/call", { name: "sessions.messages", arguments: {} })
    expect(called.result).toEqual({ content: [{ type: "text", text: "The Tend session credential is invalid." }], structuredContent: { refused: "The Tend session credential is invalid.", code: null }, isError: true })
  })

  test("a proxied tool is found by search and called end to end through the CLI's MCP server, and its token never crosses the wire", async () => {
    const remote = fakeOAuthMcpServer({ origin: "https://honeycomb.test", tools: [{
      name: "run_query",
      description: "Run a Honeycomb query over a dataset.",
      inputSchema: { type: "object", properties: { dataset: { type: "string" } }, required: ["dataset"] },
      answer: (args) => ({ content: [{ type: "text", text: `rows of ${String(args.dataset)}` }] }),
    }] })
    const { socketPath, writer, proxiedMcp, secrets } = await daemon({ proxiedRemote: remote, grants: [{ ...PROXIED_TOOLS_GRANT, operations: [...PROXIED_TOOLS_GRANT.operations], resources: [...PROXIED_TOOLS_GRANT.resources] }] })
    await writer.write((document) => ({ ...document, agents: { ...document.agents, proxied: { honeycomb: { url: remote.mcpUrl, pinned: [] } } } }))
    const started = await proxiedMcp!.beginSignIn("honeycomb")
    await proxiedMcp!.completeSignIn(started.key, remote.approve(started.url))

    const wire: string[] = []
    const { client } = serve(socketPath, { TEND_SOCKET: socketPath, TEND_SESSION_TOKEN: TOKEN }, async (input, init) => {
      if (typeof init.body === "string") wire.push(init.body)
      const response = await fetch(input, init)
      if (new URL(String(input)).pathname.startsWith("/v1/rpc/")) wire.push(await response.clone().text())
      return response
    })
    await client.request("initialize", { protocolVersion: LEGACY, capabilities: {}, clientInfo: { name: "probe", version: "1" } })
    await client.notify("notifications/initialized", {})
    const listed = await client.request("tools/list", {})
    const names = (listed.result?.tools as { name: string }[]).map((tool) => tool.name)
    expect(names).toContain("proxied.search")
    expect(names).toContain("proxied.describe")
    expect(names).not.toContain("honeycomb.run_query")

    const found = await client.request("tools/call", { name: "proxied.search", arguments: { query: "query" } })
    expect(found.result?.structuredContent).toEqual({ tools: [{ name: "honeycomb.run_query", description: "Run a Honeycomb query over a dataset." }], unavailable: [] })
    const called = await client.request("tools/call", { name: "honeycomb.run_query", arguments: { dataset: "prod" } })
    expect(called.result).toEqual({ content: [{ type: "text", text: "rows of prod" }] })

    const kept = JSON.parse(secrets.kept.get("local/honeycomb")!) as { tokens: { access_token: string; refresh_token: string } }
    const seen = JSON.stringify([wire, listed, found, called])
    expect(wire.length).toBeGreaterThan(0)
    expect(seen).not.toContain(kept.tokens.access_token)
    expect(seen).not.toContain(kept.tokens.refresh_token)
  })
})
