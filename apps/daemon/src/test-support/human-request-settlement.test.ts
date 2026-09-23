/** HR-01.2: authored revision settlement over admitted RPC.
 * Deterministic clock and terminal; runtime reopening is not a process/crash proof. */
import { afterEach, describe, expect, test } from "bun:test"
import { inProcessDiscoveryWorker } from "./in-process-discovery-worker"
import { appendFile, copyFile, mkdir, mkdtemp, readFile, readdir, realpath, rm, rmdir, writeFile } from "node:fs/promises"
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

/** The pending revisions on the station's own draw, as the board stream
 *  carries it — where the person sees an open request. */
const pendingOn = (board: TendBoardSnapshot): unknown[] => {
  const draw = board.contexts.find((context) => context.id === "human-request-settlement")?.draw as
    { requests?: Array<{ status: string }> } | undefined
  if (draw?.requests === undefined) throw new Error("The settlement station drew no requests.")
  return draw.requests.filter((record) => record.status === "pending")
}

const cleanups: Array<() => Promise<void>> = []
afterEach(async () => {
  for (const close of cleanups.splice(0).reverse()) await close()
})

async function openProof(withDestination = false) {
  const root = await realpath(await mkdtemp(join(tmpdir(), "tend-hr-settlement-")))
  let runtime = createDaemonRuntime()
  const priorBarrier = process.env.TEND_HR_SETTLEMENT_COMMIT_BARRIER
  const barrier = join(root, "commit-barrier")
  process.env.TEND_HR_SETTLEMENT_COMMIT_BARRIER = barrier
  const releaseCommit = async () => { await writeFile(`${barrier}.release`, "") }
  const priorStopped = process.env.TEND_HR_SETTLEMENT_STOPPED
  const stopped = join(root, "stopped-terminals.json")
  await writeFile(stopped, "[]")
  process.env.TEND_HR_SETTLEMENT_STOPPED = stopped
  const priorClock = process.env.TEND_HR_SETTLEMENT_CLOCK
  const clock = join(root, "clock.json")
  await writeFile(clock, "1000")
  process.env.TEND_HR_SETTLEMENT_CLOCK = clock
  const priorStore = process.env.TEND_HR_SETTLEMENT_STORE
  const store = join(root, "requests.json")
  process.env.TEND_HR_SETTLEMENT_STORE = store
  cleanups.push(async () => {
    try {
      await releaseCommit(); await runtime.dispose()
      expect((await readdir(root)).filter((name) => name === "requests.json.lock" || name.startsWith("requests.json."))).toEqual([])
    }
    finally {
      if (priorStore === undefined) delete process.env.TEND_HR_SETTLEMENT_STORE
      else process.env.TEND_HR_SETTLEMENT_STORE = priorStore
      if (priorClock === undefined) delete process.env.TEND_HR_SETTLEMENT_CLOCK
      else process.env.TEND_HR_SETTLEMENT_CLOCK = priorClock
      if (priorStopped === undefined) delete process.env.TEND_HR_SETTLEMENT_STOPPED
      else process.env.TEND_HR_SETTLEMENT_STOPPED = priorStopped
      if (priorBarrier === undefined) delete process.env.TEND_HR_SETTLEMENT_COMMIT_BARRIER
      else process.env.TEND_HR_SETTLEMENT_COMMIT_BARRIER = priorBarrier
      await rm(root, { recursive: true, force: true })
    }
  })
  const contextsRoot = join(root, "contexts")
  const installFixture = async (id: string) => {
    const directory = join(contextsRoot, id)
    await mkdir(directory, { recursive: true })
    await copyFile(
      new URL(`../../../../tests/acceptance/fixtures/${id}/tend.context.ts`, import.meta.url),
      join(directory, "tend.context.ts"),
    )
  }
  await installFixture("human-request-settlement")
  if (withDestination) await installFixture("human-request-destination")
  const stateDirectory = join(root, "state")
  const socketPath = join(root, "tend.sock")
  let writer: Awaited<ReturnType<typeof openStateWriter>>
  let sessions: ReturnType<typeof createSessionHost>
  let host: ReturnType<typeof startContextHosting>
  const boot = async () => {
    writer = await openStateWriter({ scope: runtime.scope("writer"), stateDirectory })
    sessions = createSessionHost({ scope: runtime.scope("services"), writer, socketPath })
    host = startContextHosting({ discoveryWorker: inProcessDiscoveryWorker, runtime, contextsRoot, stateDirectory, writer, sessions, pollIntervalMs: 0 })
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
  }
  await boot()

  const rpc = async (name: string, input: object, token?: string) => {
    const response = await fetch(`http://tend.local/v1/rpc/${name}`, {
      unix: socketPath, method: "POST",
      headers: { "content-type": "application/json", ...(token === undefined ? {} : { authorization: `Bearer ${token}` }) },
      body: JSON.stringify(input), signal: AbortSignal.timeout(5_000),
    })
    return { status: response.status, body: await response.json() as unknown }
  }
  const session = (id: string) => writer.current().contexts.flatMap((context) => context.sessions).find((record) => record.id === id)!
  const spawn = async (contextId = "human-request-settlement") => {
    const result = await rpc("sessions.spawn", {
      contextId, displayName: "Requesting agent", launch: { executable: "fixture" },
    })
    expect(result.status).toBe(200)
    const { id } = result.body as { id: string }
    return { id, token: session(id).token }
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
  return { spawn, snapshot, store, releaseCommit,
    armCommit: async (phase = "before-commit") => { await writeFile(`${barrier}.armed`, phase) },
    /** Forget a marker an earlier overlap left, so the next wait sees a fresh one. */
    forgetCommit: async (marker: string) => { await rm(`${barrier}.${marker}`, { force: true }) },
    waitForCommit: async (marker = "entered") => {
      const deadline = Date.now() + 5_000
      for (;;) {
        try { await readFile(`${barrier}.${marker}`); return }
        catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error }
        if (Date.now() >= deadline) throw new Error(`The proof did not observe ${marker}.`)
        await Bun.sleep(5)
      }
    },
    reload: async () => {
      await appendFile(join(contextsRoot, "human-request-settlement", "tend.context.ts"), "\n// Controlled overlap generation.\n")
      await host.tick()
      const fingerprint = (await snapshot()).contexts.find((context) => context.id === "human-request-settlement")?.pendingVersion?.fingerprint
      expect(fingerprint).toBeDefined()
      expect((await rpc("host.reload", { contextId: "human-request-settlement", expectedFingerprint: fingerprint })).status).toBe(200)
    },
    move: async (id: string, contextId: string) => { expect((await rpc("sessions.move", { id, contextId })).status).toBe(200) },
    tools: async (token: string) => {
      const result = await rpc("tools", {}, token)
      expect(result.status).toBe(200)
      return (result.body as { tools: Array<{ name: string }> }).tools.map((tool) => tool.name)
    },
    alive: (id: string) => session(id).alive,
    stopTerminal: async (id: string) => {
      await writeFile(stopped, JSON.stringify([session(id).terminalSessionId]))
      await sessions.pollOnce()
    },
    revive: async (id: string) => {
      expect((await rpc("sessions.revive", { id })).status).toBe(200)
      return session(id).token
    },
    act: (name: string, input: object, token?: string) => rpc(`actions.human-request-settlement.${name}`, input, token),
    advanceTo: async (now: number) => { await writeFile(clock, JSON.stringify(now)) },
    restart: async () => { await runtime.dispose(); runtime = createDaemonRuntime(); await boot() },
  }
}

const request = { requestId: "request-1", version: 1, question: "Which channel?", expiresAt: 2000 }
const pending = { requestId: request.requestId, version: 1, status: "pending" }

describe("authored human request settlement", () => {
  test("a retired reply cannot overwrite the replacement generation's acknowledged settlement", async () => {
    const world = await openProof()
    const owner = await world.spawn()
    const key = { requestId: request.requestId, version: 1 }
    expect(await world.act("request", request, owner.token)).toEqual({ status: 200, body: pending })
    await world.armCommit()
    const oldReply = world.act("reply", { ...key, response: "old-generation", invocationId: "old-reply" })
    void oldReply.catch(() => {})
    try {
      await world.waitForCommit()
      await world.reload()
      const newInput = { ...key, response: "new-generation", invocationId: "new-reply" }
      const accepted = { ...pending, status: "answered", response: "new-generation" }
      const newReply = await world.act("reply", newInput)
      expect(newReply).toEqual({ status: 200, body: accepted })
      expect(JSON.parse(await readFile(world.store, "utf8"))).toEqual([expect.objectContaining({ ...accepted, requesterId: owner.id })])
      await world.releaseCommit()
      const retiredReply = await oldReply
      const currentResult = await world.act("result", key, owner.token)
      const replay = await world.act("reply", newInput)
      expect(currentResult).toEqual({ status: 200, body: accepted })
      expect(replay).toEqual(newReply)
      expect(retiredReply).toEqual({ status: 400, body: { error: { message: expect.stringContaining("retired activation") } } })
      expect(await world.act("reply", { ...key, response: "old-generation", invocationId: "old-reply" })).toEqual(retiredReply)
    } finally {
      await world.releaseCommit()
      await Promise.allSettled([oldReply])
    }
  }, 20_000)

  for (const mutation of ["request", "withdraw"] as const) {
    test(`a retired ${mutation} cannot erase the successor's settlement or unrelated request`, async () => {
      const world = await openProof()
      const owner = await world.spawn()
      expect((await world.act("request", request, owner.token)).status).toBe(200)
      await world.armCommit()
      const input = mutation === "request" ? { ...request, version: 2 } : { requestId: request.requestId, version: 1 }
      const old = world.act(mutation, input, owner.token)
      void old.catch(() => {})
      try {
        await world.waitForCommit()
        await world.reload()
        const unrelated = { ...request, requestId: "unrelated" }
        expect((await world.act("request", unrelated, owner.token)).status).toBe(200)
        const accepted = await world.act("reply", { requestId: request.requestId, version: 1, response: "new" })
        expect(accepted.status).toBe(200)
        await world.releaseCommit()
        expect((await old).status).toBe(400)
        expect(await world.act("result", { requestId: request.requestId, version: 1 }, owner.token)).toEqual(accepted)
        expect(JSON.parse(await readFile(world.store, "utf8"))).toEqual([
          expect.objectContaining({ requestId: request.requestId, version: 1, status: "answered", response: "new" }),
          expect.objectContaining({ requestId: "unrelated", status: "pending" }),
        ])
      } finally { await world.releaseCommit(); await Promise.allSettled([old]) }
    })
  }

  for (const entry of ["request", "reply", "withdraw", "result", "loop"] as const) {
    test(`retired expiry from ${entry} preserves the successor's unrelated request`, async () => {
      const world = await openProof()
      const owner = await world.spawn()
      expect((await world.act("request", request, owner.token)).status).toBe(200)
      await world.advanceTo(2000)
      await world.armCommit()
      const old = entry === "loop" ? world.reload() : world.act(entry, entry === "request" ? request : { requestId: request.requestId, version: 1, ...(entry === "reply" ? { response: "late" } : {}) }, entry === "reply" ? undefined : owner.token)
      void old.catch(() => {})
      try {
        await world.waitForCommit()
        if (entry === "loop") await old
        await world.reload()
        expect((await world.act("request", { ...request, requestId: "unrelated", expiresAt: 3000 }, owner.token)).status).toBe(200)
        await world.releaseCommit()
        await old
        await world.waitForCommit("drained")
        expect(JSON.parse(await readFile(world.store, "utf8"))).toEqual([
          expect.objectContaining({ requestId: request.requestId, status: "expired" }),
          expect.objectContaining({ requestId: "unrelated", status: "pending" }),
        ])
      } finally { await world.releaseCommit(); await Promise.allSettled([old]) }
    })
  }

  test("a durable settlement survives retirement before draw even when its RPC replays refusal", async () => {
    const world = await openProof()
    const owner = await world.spawn()
    expect((await world.act("request", request, owner.token)).status).toBe(200)
    await world.armCommit("after-commit")
    const input = { requestId: request.requestId, version: 1, response: "committed", invocationId: "committed-before-retirement" }
    const old = world.act("reply", input)
    void old.catch(() => {})
    let queued: ReturnType<typeof world.act> | undefined
    try {
      await world.waitForCommit()
      queued = world.act("request", { ...request, requestId: "cancelled-waiter" }, owner.token)
      void queued.catch(() => {})
      await world.waitForCommit("waiting")
      expect(JSON.parse(await readFile(world.store, "utf8"))).toEqual([expect.objectContaining({ status: "answered", response: "committed" })])
      await world.reload()
      expect(await queued).toEqual({ status: 400, body: { error: { message: expect.stringContaining("retired activation") } } })
      // Cancelling the waiting invocation cannot release the still-draining owner.
      expect(await readdir(`${world.store}.lock`)).toEqual([])
      await world.releaseCommit()
      const refused = await old
      expect(refused).toEqual({ status: 400, body: { error: { message: expect.stringContaining("retired activation") } } })
      expect((await world.act("reply", { ...input, response: "competing", invocationId: "competing" })).status).toBe(400)
      expect(await world.act("result", { requestId: request.requestId, version: 1 }, owner.token)).toEqual({ status: 200, body: { ...pending, status: "answered", response: "committed" } })
      expect(await world.act("reply", input)).toEqual(refused)
      expect((await world.act("request", { ...request, requestId: "fresh" }, owner.token)).status).toBe(200)
      expect(JSON.parse(await readFile(world.store, "utf8"))).toEqual([
        expect.objectContaining({ requestId: request.requestId, status: "answered", response: "committed" }),
        expect.objectContaining({ requestId: "fresh", status: "pending" }),
      ])
    } finally { await world.releaseCommit(); await Promise.allSettled([old, queued]) }
  })

  test("a busy store refuses without stealing its lock and preserves the refusal receipt", async () => {
    const world = await openProof()
    const owner = await world.spawn()
    expect((await world.act("request", request, owner.token)).status).toBe(200)
    const lock = `${world.store}.lock`
    await mkdir(lock)
    const marker = join(lock, "owner")
    await writeFile(marker, "held")
    /* Its own deadline lies past the two seconds the busy wait moves the clock. */
    const input = { ...request, requestId: "after-busy", expiresAt: 10_000, invocationId: "busy" }
    let refused: Awaited<ReturnType<typeof world.act>>
    try {
      /* The holder is waited out for two seconds of the fixture's clock.
         (The activation's first loop turn may already have waited on the
         first request; its marker is not this call's.) */
      await world.forgetCommit("waiting")
      const refusing = world.act("request", input, owner.token)
      await world.waitForCommit("waiting")
      await world.advanceTo(3_000)
      refused = await refusing
      expect(refused).toEqual({ status: 400, body: { error: { message: "The authored request store is busy." } } })
      expect(await readFile(marker, "utf8")).toBe("held")
      expect(JSON.parse(await readFile(world.store, "utf8"))).toEqual([expect.objectContaining({ requestId: request.requestId, status: "pending" })])
    } finally { await rm(marker); await rmdir(lock) }
    expect(await world.act("request", input, owner.token)).toEqual(refused)
    expect((await world.act("request", { ...input, invocationId: "after-release" }, owner.token)).status).toBe(200)
  })

  test("a moved requester can recover its result across contexts without granting other agents ownership", async () => {
    const world = await openProof(true)
    const owner = await world.spawn()
    const stranger = await world.spawn("human-request-destination")
    const key = { requestId: request.requestId, version: 1 }
    expect(await world.act("request", request, owner.token)).toEqual({ status: 200, body: pending })
    await world.move(owner.id, "human-request-destination")
    const contexts = (await world.snapshot()).contexts
    expect(contexts.filter((context) => context.sessions.some((session) => session.id === owner.id)).map((context) => context.id)).toEqual(["human-request-destination"])
    expect(await world.act("result", key, owner.token)).toEqual({ status: 200, body: pending })
    const names = await world.tools(owner.token)
    expect(names).toContain("actions.human-request-settlement.result")
    for (const name of ["request", "withdraw", "reply"]) expect(names).not.toContain(`actions.human-request-settlement.${name}`)

    // Visibility permits reaching the action; stamped identity still owns its result.
    expect(await world.act("result", key, stranger.token)).toEqual({
      status: 400, body: { error: { message: "Only the requesting agent owns this request." } },
    })
    const reply = { ...key, response: "Keep this after the move" }
    for (const [name, input] of [["request", request], ["withdraw", key]] as const) {
      expect(await world.act(name, input, owner.token)).toEqual({
        status: 400, body: { error: { message: "The Tend session credential cannot reach that procedure." } },
      })
    }
    const accepted = { ...pending, status: "answered", response: reply.response }
    expect(await world.act("reply", reply, owner.token)).toEqual({
      status: 400, body: { error: { message: `The action "reply" is the user's; the Tend session credential cannot reach it.` } },
    })
    expect(await world.act("reply", reply)).toEqual({ status: 200, body: accepted })
    expect(await world.act("result", { ...key, invocationId: "moved-result" }, owner.token)).toEqual({ status: 200, body: accepted })
    expect(await world.act("reply", { ...reply, invocationId: "after-move-retry" })).toEqual({ status: 200, body: accepted })
    expect(JSON.parse(await readFile(world.store, "utf8"))).toEqual([expect.objectContaining({ ...accepted, requesterId: owner.id })])
  })

  test("a reply accepted while its worker is stopped is recovered after revival rotates its credential", async () => {
    const world = await openProof()
    const owner = await world.spawn()
    const key = { requestId: request.requestId, version: 1 }
    expect(await world.act("request", request, owner.token)).toEqual({ status: 200, body: pending })
    await world.stopTerminal(owner.id)
    expect(world.alive(owner.id)).toBe(false)
    const reply = { ...key, response: "Preserve this while stopped" }
    const accepted = { ...pending, status: "answered", response: reply.response }
    expect(await world.act("reply", reply)).toEqual({ status: 200, body: accepted })
    expect(world.alive(owner.id)).toBe(false)
    expect(JSON.parse(await readFile(world.store, "utf8"))).toEqual([expect.objectContaining({ ...accepted, requesterId: owner.id })])

    // Reopen only the in-process runtime; terminal death is adapter-simulated.
    await world.restart()
    expect(world.alive(owner.id)).toBe(false)
    const token = await world.revive(owner.id)
    // A failed comparison must not print either credential.
    expect(token !== owner.token).toBe(true)
    expect(world.alive(owner.id)).toBe(true)
    expect(await world.act("result", key, owner.token)).toEqual({
      status: 400, body: { error: { message: "The Tend session credential is invalid." } },
    })
    expect(await world.act("result", { ...key, invocationId: "revived-result" }, token)).toEqual({ status: 200, body: accepted })
    expect(await world.act("reply", { ...reply, invocationId: "reply-after-revive" })).toEqual({ status: 200, body: accepted })
    expect(JSON.parse(await readFile(world.store, "utf8"))).toEqual([expect.objectContaining({ ...accepted, requesterId: owner.id })])
  })

  test("reply and withdrawal race to one durable result; exact retry agrees after reopening", async () => {
    const world = await openProof()
    const owner = await world.spawn()
    expect(await world.act("request", request, owner.token)).toEqual({ status: 200, body: pending })
    const inputs = [
      { name: "reply", status: "answered", input: { requestId: request.requestId, version: 1, response: "preview" }, token: undefined },
      { name: "withdraw", status: "withdrawn", input: { requestId: request.requestId, version: 1 }, token: owner.token },
    ]
    const outcomes = await Promise.all(inputs.map((entry) => world.act(entry.name, entry.input, entry.token)))
    expect(outcomes.map((entry) => entry.status).sort()).toEqual([200, 400])
    const winner = outcomes.findIndex((entry) => entry.status === 200)
    const accepted = outcomes[winner]!.body
    expect(accepted).toEqual(expect.objectContaining({ requestId: request.requestId, version: 1, status: inputs[winner]!.status }))
    await world.restart()
    expect(await world.act("result", { requestId: request.requestId, version: 1 }, owner.token)).toEqual({ status: 200, body: accepted })
    const retry = inputs[winner]!
    expect(await world.act(retry.name, { ...retry.input, invocationId: "fresh-retry" }, retry.token)).toEqual({ status: 200, body: accepted })
    expect(JSON.parse(await readFile(world.store, "utf8"))).toEqual([expect.objectContaining(accepted as object)])
    expect(pendingOn(await world.snapshot())).toEqual([])
  })

  test("withdrawal survives reopening and later replies cannot change it", async () => {
    const world = await openProof()
    const owner = await world.spawn()
    expect((await world.act("request", request, owner.token)).status).toBe(200)
    const key = { requestId: request.requestId, version: 1 }
    const withdrawn = { ...pending, status: "withdrawn" }
    expect(await world.act("withdraw", key, owner.token)).toEqual({ status: 200, body: withdrawn })
    await world.restart()
    expect(await world.act("withdraw", { ...key, invocationId: "withdraw-retry" }, owner.token)).toEqual({ status: 200, body: withdrawn })
    expect((await world.act("reply", { ...key, response: "late" })).status).toBe(400)
    expect(await world.act("result", key, owner.token)).toEqual({ status: 200, body: withdrawn })
  })

  test("a new revision fences old responses while preserving historical results", async () => {
    const world = await openProof()
    const owner = await world.spawn()
    expect((await world.act("request", request, owner.token)).status).toBe(200)
    expect(await world.act("request", { ...request, version: 2, question: "New question" }, owner.token)).toEqual({ status: 200, body: { ...pending, version: 2 } })
    for (const entry of [
      { name: "reply", status: "answered", input: { requestId: request.requestId, version: 1, response: "stale" }, token: undefined },
      { name: "withdraw", status: "withdrawn", input: { requestId: request.requestId, version: 1 }, token: owner.token },
    ]) expect(await world.act(entry.name, entry.input, entry.token)).toEqual({
      status: 400, body: { error: { message: expect.stringContaining("already terminal") } },
    })
    expect(await world.act("result", { requestId: request.requestId, version: 1 }, owner.token)).toEqual({ status: 200, body: { ...pending, status: "superseded" } })
    const accepted = { ...pending, version: 2, status: "answered", response: "current" }
    expect(await world.act("reply", { requestId: request.requestId, version: 2, response: "current" })).toEqual({ status: 200, body: accepted })
    expect((await world.act("reply", { requestId: request.requestId, version: 2, response: "different" })).status).toBe(400)
    await world.advanceTo(2000)
    expect(await world.act("reply", { requestId: request.requestId, version: 2, response: "current", invocationId: "after-deadline" })).toEqual({ status: 200, body: accepted })
  })

  test("expiry at the deadline is durable and refuses response and withdrawal", async () => {
    const world = await openProof()
    const owner = await world.spawn()
    expect((await world.act("request", request, owner.token)).status).toBe(200)
    await world.advanceTo(1999)
    expect(await world.act("result", { requestId: request.requestId, version: 1 }, owner.token)).toEqual({ status: 200, body: pending })
    await world.advanceTo(2000)
    expect((await world.act("reply", { requestId: request.requestId, version: 1, response: "late" })).status).toBe(400)
    expect(JSON.parse(await readFile(world.store, "utf8"))).toEqual([expect.objectContaining({ status: "expired" })])
    expect((await world.act("withdraw", { requestId: request.requestId, version: 1 }, owner.token)).status).toBe(400)
    await world.restart()
    expect(await world.act("result", { requestId: request.requestId, version: 1 }, owner.token)).toEqual({ status: 200, body: { ...pending, status: "expired" } })
    expect(JSON.parse(await readFile(world.store, "utf8"))).toEqual([expect.objectContaining({ status: "expired" })])
    expect(pendingOn(await world.snapshot())).toEqual([])
  })

  test("author identity and version validity govern every mutation", async () => {
    const world = await openProof()
    const owner = await world.spawn()
    const stranger = await world.spawn()
    expect((await world.act("request", request)).status).toBe(400)
    expect((await world.act("request", { ...request, version: 1.5 }, owner.token)).status).toBe(400)
    expect((await world.act("request", { ...request, expiresAt: 1000 }, owner.token)).status).toBe(400)
    expect((await world.act("request", { ...request, expiresAt: 1e100 }, owner.token)).status).toBe(400)
    expect((await world.act("request", request, owner.token)).status).toBe(200)
    for (const name of ["result", "withdraw"]) expect((await world.act(name, { requestId: request.requestId, version: 1 }, stranger.token)).status).toBe(400)
    expect((await world.act("request", { ...request, version: 2 }, stranger.token)).status).toBe(400)
    expect((await world.act("request", { ...request, version: 3 }, owner.token)).status).toBe(400)
    expect((await world.act("request", { ...request, question: "different" }, owner.token)).status).toBe(400)
    expect((await world.act("reply", { requestId: request.requestId, version: 1, response: "unauthorized" }, owner.token)).status).toBe(400)
    expect(await world.act("result", { requestId: request.requestId, version: 1 }, owner.token)).toEqual({ status: 200, body: pending })
  })
})
