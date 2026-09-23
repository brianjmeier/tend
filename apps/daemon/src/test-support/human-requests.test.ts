/** HR-01.1: authored request meanings over the real admitted action path.
 * No provider, UI, long-wait continuation or cross-generation store proof. */
import { afterEach, describe, expect, test } from "bun:test"
import { inProcessDiscoveryWorker } from "./in-process-discovery-worker"
import { copyFile, mkdir, mkdtemp, readFile, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { createBoardStreamConsumer } from "../../../../packages/renderer/src/boards/board-stream"
import type { TendBoardSnapshot } from "../../../../packages/protocol/src/client"
import { startContextHosting } from "../contexts/context-hosting"
import { createDaemonRuntime } from "../runtime/daemon-runtime"
import { createSessionHost } from "../sessions/session-host"
import { openStateWriter } from "../state/state-writer"
import { startDaemonServer } from "../transport/daemon-server"
import { buildProcedures, makeActionProcedureResolver } from "../transport/procedures"

type DrawnRequest = { id: string; requesterId: string; question: string; response?: string }
/** The fixture station's own draw, as the board stream carries it. */
const requestsOn = (board: TendBoardSnapshot): DrawnRequest[] => {
  const draw = board.contexts.find((context) => context.id === "human-requests")?.draw as { requests?: DrawnRequest[] } | undefined
  if (draw?.requests === undefined) throw new Error("The request station drew no requests.")
  return draw.requests
}

const cleanups: Array<() => Promise<void>> = []
afterEach(async () => {
  for (const close of cleanups.splice(0).reverse()) await close()
})

async function openProof() {
  const root = await mkdtemp(join(tmpdir(), "tend-hr-proof-"))
  const runtime = createDaemonRuntime()
  const priorStore = process.env.TEND_HR_FIXTURE_STORE
  const store = join(root, "requests.json")
  process.env.TEND_HR_FIXTURE_STORE = store
  cleanups.push(async () => {
    try { await runtime.dispose() }
    finally {
      if (priorStore === undefined) delete process.env.TEND_HR_FIXTURE_STORE
      else process.env.TEND_HR_FIXTURE_STORE = priorStore
      await rm(root, { recursive: true, force: true })
    }
  })
  const contextsRoot = join(root, "contexts")
  const directory = join(contextsRoot, "human-requests")
  await mkdir(directory, { recursive: true })
  await copyFile(
    new URL("../../../../tests/acceptance/fixtures/human-requests/tend.context.ts", import.meta.url),
    join(directory, "tend.context.ts"),
  )
  const stateDirectory = join(root, "state")
  const socketPath = join(root, "tend.sock")
  const writer = await openStateWriter({ scope: runtime.scope("writer"), stateDirectory })
  const sessions = createSessionHost({ scope: runtime.scope("services"), writer, socketPath })
  const host = startContextHosting({ discoveryWorker: inProcessDiscoveryWorker, runtime, contextsRoot, stateDirectory, writer, sessions, pollIntervalMs: 0 })
  sessions.wireHosting(host)
  const server = await startDaemonServer({
    scope: runtime.scope("services"), socketPath, writer,
    procedures: buildProcedures({
      sessions,
      drawContext: (id, draw) => host.drawContext(id, draw),
      actionTools: (audience) => host.actionTools(audience),
      releaseMachinePin: async () => {},
      reloadContext: (id, fingerprint, invocationId) => host.reload(id, fingerprint, invocationId),
    }),
    views: host.views,
    resolveAgent: (token) => sessions.resolveAgent(token),
    resolveStartingAgent: (token) => sessions.resolveStartingAgent(token),
    resolveProcedure: makeActionProcedureResolver(host.invokeAction),
  })
  runtime.own(() => server.stop(), "services")
  await host.tick()

  const rpc = async (name: string, input: object, token?: string) => {
    const response = await fetch(`http://tend.local/v1/rpc/${name}`, {
      unix: socketPath, method: "POST",
      headers: { "content-type": "application/json", ...(token === undefined ? {} : { authorization: `Bearer ${token}` }) },
      body: JSON.stringify(input), signal: AbortSignal.timeout(5_000),
    })
    return { status: response.status, body: await response.json() as unknown }
  }
  const spawn = async () => {
    const result = await rpc("sessions.spawn", {
      contextId: "human-requests", displayName: "Requesting agent", launch: { executable: "fixture" },
    })
    expect(result.status).toBe(200)
    const { id } = result.body as { id: string }
    const record = writer.current().contexts.flatMap((context) => context.sessions).find((session) => session.id === id)!
    return { id, token: record.token }
  }
  const snapshot = async (): Promise<TendBoardSnapshot> => {
    const response = await fetch("http://tend.local/v1/board/stream", { unix: socketPath, signal: AbortSignal.timeout(5_000) })
    const reader = response.body!.getReader()
    const decoder = new TextDecoder()
    let held: TendBoardSnapshot | undefined
    let failure: string | undefined
    const consumer = createBoardStreamConsumer({
      onSnapshot: (value) => { held = value },
      onProtocolFailure: (detail) => { failure = detail },
      onBuildSkew: (id) => { failure = `Build skew: ${id}` },
      onClosed: () => {},
    })
    let buffered = ""
    try {
      while (held === undefined && failure === undefined) {
        const next = await reader.read()
        if (next.done) break
        buffered += decoder.decode(next.value, { stream: true })
        let newline: number
        while ((newline = buffered.indexOf("\n")) !== -1) {
          consumer.receive(JSON.parse(buffered.slice(0, newline)))
          buffered = buffered.slice(newline + 1)
        }
      }
      if (failure !== undefined) throw new Error(failure)
      if (held === undefined) throw new Error("The proof stream ended without a snapshot.")
      return held
    } finally { await reader.cancel() }
  }
  return { rpc, spawn, snapshot, store }
}

describe("authored human request composition", () => {
  for (const scenario of [
    { action: "request-choice", question: "Which release should the fixture inspect?", options: ["stable", "preview"], answer: "preview" },
    { action: "request-context", question: "What constraint should the fixture use?", answer: "Keep the output local." },
  ]) {
    test(`${scenario.action}: an agent requests, the user replies, and the agent retrieves the correlated result`, async () => {
      const world = await openProof()
      const agent = await world.spawn()
      const names = await world.rpc("tools", {}, agent.token)
      expect(names.status).toBe(200)
      const tools = (names.body as { tools: Array<{ name: string }> }).tools.map((tool) => tool.name)
      expect(tools).toContain(`actions.human-requests.${scenario.action}`)
      expect(tools).not.toContain("actions.human-requests.reply")

      const request = { requestId: "request-1", question: scenario.question, ...("options" in scenario ? { options: scenario.options } : {}), invocationId: "registration" }
      const pending = { requestId: "request-1", version: 1, status: "pending" }
      expect(await world.rpc(`actions.human-requests.${scenario.action}`, request, agent.token)).toEqual({ status: 200, body: pending })
      // The person sees the request on the station's own draw — the one
      // thing the board carries for it.
      expect(requestsOn(await world.snapshot())).toEqual([expect.objectContaining({
        id: "request-1", requesterId: agent.id, question: scenario.question,
      })])
      expect(requestsOn(await world.snapshot())[0]).not.toHaveProperty("response")
      const reply = { requestId: "request-1", version: 1, response: scenario.answer }
      expect((await world.rpc("actions.human-requests.reply", reply, agent.token)).status).toBe(400)
      const accepted = { requestId: "request-1", version: 1, status: "answered", response: scenario.answer }
      expect(await world.rpc("actions.human-requests.reply", { ...reply, invocationId: "human-reply" })).toEqual({ status: 200, body: accepted })
      expect(JSON.parse(await readFile(world.store, "utf8"))).toEqual([expect.objectContaining({ id: "request-1", requesterId: agent.id, response: scenario.answer })])
      expect(await world.rpc("actions.human-requests.result", { requestId: "request-1", invocationId: "result-read" }, agent.token)).toEqual({ status: 200, body: accepted })
      // A transport retry replays its original pending answer; a fresh result
      // invocation above reads the same logical request's later settlement.
      expect(await world.rpc(`actions.human-requests.${scenario.action}`, request, agent.token)).toEqual({ status: 200, body: pending })
      expect(requestsOn(await world.snapshot())).toEqual([expect.objectContaining({ id: "request-1", response: scenario.answer })])
    })
  }

  test("logical identity and response validation remain authored while caller identity is authenticated", async () => {
    const world = await openProof()
    const owner = await world.spawn()
    const other = await world.spawn()
    const request = { requestId: "choice-1", question: "Choose a channel", options: ["stable", "preview"] }
    expect((await world.rpc("actions.human-requests.request-choice", request, owner.token)).status).toBe(200)
    expect((await world.rpc("actions.human-requests.request-choice", request, owner.token)).status).toBe(200)
    expect((await world.rpc("actions.human-requests.request-choice", { ...request, question: "Changed meaning" }, owner.token)).status).toBe(400)
    expect((await world.rpc("actions.human-requests.result", { requestId: "choice-1" }, other.token)).status).toBe(400)
    expect((await world.rpc("actions.human-requests.reply", { requestId: "choice-1", version: 2, response: "stable" })).status).toBe(400)
    expect((await world.rpc("actions.human-requests.reply", { requestId: "choice-1", version: 1, response: "unknown" })).status).toBe(400)
    expect(await world.rpc("actions.human-requests.result", { requestId: "choice-1" }, owner.token)).toEqual({ status: 200, body: { requestId: "choice-1", version: 1, status: "pending" } })
  })

  test("competing replies within one activation retain one result and an exact retry agrees", async () => {
    const world = await openProof()
    const agent = await world.spawn()
    expect((await world.rpc("actions.human-requests.request-choice", {
      requestId: "choice-1", question: "Choose a channel", options: ["stable", "preview"],
    }, agent.token)).status).toBe(200)
    const replies = await Promise.all(["stable", "preview"].map((response) => world.rpc("actions.human-requests.reply", {
      requestId: "choice-1", version: 1, response, invocationId: `reply-${response}`,
    })))
    expect(replies.map((reply) => reply.status).sort()).toEqual([200, 400])
    const accepted = replies.find((reply) => reply.status === 200)!.body as { response: string }
    expect(await world.rpc("actions.human-requests.result", { requestId: "choice-1" }, agent.token)).toEqual({ status: 200, body: accepted })
    expect(await world.rpc("actions.human-requests.reply", {
      requestId: "choice-1", version: 1, response: accepted.response, invocationId: "fresh-exact-reply",
    })).toEqual({ status: 200, body: accepted })
    expect(JSON.parse(await readFile(world.store, "utf8"))).toEqual([expect.objectContaining({ id: "choice-1", response: accepted.response })])
  })
})
