import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { mkdtemp } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { InMemoryTransport } from "@modelcontextprotocol/server"

import { runTendCli, type CliIo } from "./cli"
import { runTendMcp, type McpIo } from "./mcp"
import { createDaemonRuntime } from "../../daemon/src/runtime/daemon-runtime"
import { createSessionHost } from "../../daemon/src/sessions/session-host"
import { openSessionGrantStore } from "../../daemon/src/sessions/grant-store"
import { openGrantJournal } from "../../daemon/src/sessions/grant-journal"
import { openStateWriter } from "../../daemon/src/state/state-writer"
import type { StateDocument } from "../../daemon/src/state/state-document"
import { startDaemonServer } from "../../daemon/src/transport/daemon-server"
import { realClock } from "../../daemon/src/runtime/timers"
import { buildProcedures } from "../../daemon/src/transport/procedures"

const TOKEN = "0123456789abcdef0123456789abcdef"
const ROTATED = "fedcba9876543210fedcba9876543210"
const MODERN = "2026-07-28"
const LEGACY = "2025-11-25"

type JsonRpc = { jsonrpc: "2.0"; id?: number; method?: string; params?: Record<string, unknown>; result?: Record<string, unknown>; error?: { code: number; message: string } }


const manualTimers = () => {
  const pending = new Set<() => void>()
  return {
    startTimer: (_ms: number, onDue: () => void) => {
      pending.add(onDue)
      return () => { pending.delete(onDue) }
    },
    runOut: () => {
      for (const onDue of [...pending]) { pending.delete(onDue); onDue() }
    },
  }
}

const station = (id: string, sessions: StateDocument["stations"][number]["sessions"]) => ({
  id, title: id, updatedRevision: 0, draw: null, view: null, pendingVersion: null, conditions: [], sessions,
})

const planSession = (token: string) => ({
  id: "sess-plan", displayName: "Plan", alive: true, machine: "local", terminal: "fake", terminalSessionId: null,
  token, launch: { executable: "sh" }, card: { station: null, agent: null },
  run: { kind: "conversation", program: "pi", sessionFile: "/state/sess-plan.jsonl", summary: { status: "idle", revision: 0, epoch: 1, pendingRequests: 0 } },
}) as StateDocument["stations"][number]["sessions"][number]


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
    notice: async (method: string): Promise<JsonRpc> => {
      for (;;) {
        const index = notices.findIndex((notice) => notice.method === method)
        if (index !== -1) return notices.splice(index, 1)[0]!
        await noticed.promise
      }
    },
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


  const daemon = async () => {
    const directory = await mkdtemp(join(tmpdir(), "tend-mcp-"))
    const socketPath = join(directory, "tend.sock")
    const writer = await openStateWriter({ scope: runtime.scope("writer"), stateDirectory: directory, now: () => Date.now() })
    open.push(() => writer.close())
    await writer.write((document) => ({
      ...document,
      stations: [station("workers", [planSession(TOKEN)]), station("prs", [])],
    }))
    const grantStore = await openSessionGrantStore({ id: () => crypto.randomUUID(), path: join(directory, "session-grants.json") })
    const grantJournal = await openGrantJournal({ id: () => crypto.randomUUID(), path: join(directory, "grant-calls.json") })
    const sessions = createSessionHost({ clock: realClock, randomId: () => crypto.randomUUID(), scope: runtime.scope("services"), writer, socketPath, grantStore, grantJournal })
    open.push(() => sessions.stop())
    await sessions.verbsFor("workers").mintGrant!({ sessionId: "sess-plan", for: "session", resources: ["@tool"], operations: ["actions.workers.delegate", "actions.workers.triage"], epoch: "mcp-test" })
    sessions.wireConversations({ deliverMail: async () => {} } as never)
    const offered: Record<string, string> = { workers: "delegate", prs: "review" }
    const actionOf = (stationId: string) => ({
      name: `actions.${stationId}.${offered[stationId]}`,
      description: `The ${stationId} station's action.`,
      input: { type: "object" as const, additionalProperties: false, properties: {} },
    })
    const server = await startDaemonServer({
      clock: realClock, randomId: () => crypto.randomUUID(),
      scope: runtime.scope("services"),
      socketPath,
      writer,
      procedures: buildProcedures({
        sessions,
        drawStation: async () => {},
        actionTools: (audience) => audience.kind === "agent" ? [actionOf(audience.stationId)] : [actionOf("workers"), actionOf("prs")],
        releaseMachinePin: async () => {},
        reloadStation: async () => ({ fingerprint: "unused", revision: 0 }),
      }),
      resolveAgent: (token) => sessions.resolveAgent(token),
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
    const reloadWorkersOffering = async (action: string) => {
      offered.workers = action
      await writer.write((document) => ({
        ...document,
        stations: document.stations.map((candidate) => ({ ...candidate, updatedRevision: candidate.updatedRevision + 1 })),
      }))
    }
    return { socketPath, moveTo, rotate, reloadWorkersOffering }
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

  test("a legacy client lists this session's catalogue and calls it with the shell's answers and refusals", async () => {
    const { socketPath } = await daemon()
    const { client } = serve(socketPath, { TEND_SOCKET: socketPath, TEND_SESSION_TOKEN: TOKEN })
    const opened = await client.request("initialize", { protocolVersion: LEGACY, capabilities: {}, clientInfo: { name: "probe", version: "1" } })
    expect(opened.result?.protocolVersion).toBe(LEGACY)
    expect(opened.result?.capabilities).toEqual({ tools: { listChanged: true } })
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
    expect(refused.result).toEqual({ content: [{ type: "text", text: refusedViaShell.err.replace(/^tend: /, "").trimEnd() }], isError: true })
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

  test("a board change that leaves the scope alone is not announced", async () => {
    const { socketPath, reloadWorkersOffering, rotate } = await daemon()
    const { client, timers } = serve(socketPath, { TEND_SOCKET: socketPath, TEND_SESSION_TOKEN: TOKEN })
    await client.request("initialize", { protocolVersion: LEGACY, capabilities: {}, clientInfo: { name: "probe", version: "1" } })
    await client.notify("notifications/initialized", {})
    await reloadWorkersOffering("delegate")
    await rotate()
    timers.runOut()
    await client.notice("notifications/tools/list_changed")
    const listed = await client.request("tools/list", {})
    expect(listed.error?.message).toBe("The Tend session credential is invalid.")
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

  test("a rotated credential is announced, then refused on every list and call", async () => {
    const { socketPath, rotate } = await daemon()
    const { client } = serve(socketPath, { TEND_SOCKET: socketPath, TEND_SESSION_TOKEN: TOKEN })
    await client.request("initialize", { protocolVersion: LEGACY, capabilities: {}, clientInfo: { name: "probe", version: "1" } })
    await client.notify("notifications/initialized", {})
    await rotate()
    await client.notice("notifications/tools/list_changed")
    const listed = await client.request("tools/list", {})
    expect(listed.error?.message).toBe("The Tend session credential is invalid.")
    const called = await client.request("tools/call", { name: "sessions.messages", arguments: {} })
    expect(called.result).toEqual({ content: [{ type: "text", text: "The Tend session credential is invalid." }], isError: true })
  })
})
