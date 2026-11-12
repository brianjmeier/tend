import { createSessionFiles, launchedFolderOf, nodeSessionFilesIo } from "../sessions/session-files"
import { agentToolInputsOf } from "../sessions/agent-tool-inputs"
import { testIds } from "../test-support/ids"
const TEST_IDS = testIds(0)
import { afterAll as removeTemporaryDirectoriesAfterAll } from "bun:test"
import { rm as removeTemporaryDirectory } from "node:fs/promises"

const createdTemporaryDirectories: string[] = []
const mkdtemp = async (prefix: string): Promise<string> => {
  const directory = await createTemporaryDirectory(prefix)
  createdTemporaryDirectories.push(directory)
  return directory
}

import { objectProcedure, type UpdateHolds, type UpdateWaiting } from "./daemon-server"
import { bootTestHosting, testFingerprinter, testProcedures } from "../test-support/test-daemon"
import { beforeEach as beforeRuntime, afterEach as afterRuntime } from "bun:test"
import { createDaemonRuntime, type DaemonRuntime } from "../runtime/daemon-runtime"
import { OWNER_STOP_BOUND_MS } from "../runtime/shutdown-budget"
let runtime: DaemonRuntime
beforeRuntime(() => { runtime = createDaemonRuntime() })
afterRuntime(() => runtime.dispose())
import { afterEach, describe, expect, test } from "bun:test"
import { createHash } from "node:crypto"
import healthCases from "../../../../packages/protocol/src/daemon-health-cases.json"
import { MachineUnavailable } from "../machines/machine-failures"
import { CapabilitiesUnsettled, StationLoadPending, stationLoadWaitsOnOwner } from "../../../../packages/protocol/src/station-refusals"
import { StationLoadPendingError } from "../stations/station-load"
import { createMachineGrantOwner, MACHINE_GRANT_PATH } from "../machines/machine-device-grants"
import { mkdir, mkdtemp as createTemporaryDirectory, realpath, writeFile } from "node:fs/promises"
import { createConnection } from "node:net"
import { tmpdir } from "node:os"
import { join } from "node:path"

import {
  PUBLICATION_BODY_TIMEOUT_MS,
  STREAM_KEEPALIVE_MS,
  startDaemonServer,
  type DaemonServer,
  type Procedure,
  type ProcedureExecutionContext,
} from "./daemon-server"
import type { StationHost } from "../stations/station-hosting"
import { buildProcedures, makeActionProcedureResolver, pendingLoadAsInfrastructure } from "./procedures"
import { createSessionHost, type ConversationCustody, type SessionHost } from "../sessions/session-host"
import { openSessionGrantStore } from "../sessions/grant-store"
import { GRANT_JOURNAL_BOUNDS, openGrantJournal } from "../sessions/grant-journal"
import {
  emptyStateDocument,
  homeGardenAsShipped,
  type StateDocument,
  type StoredInvocationAnswer,
} from "../state/state-document"
import { openStateWriter, type StateWriter } from "../state/state-writer"
import { NODE_SESSION_DISK, sessionFilesIn } from "../state/session-files"
import {
  TEND_BUILD_ID,
  type ArtifactGeneration,
} from "../../../../packages/protocol/src/wire-vocabulary"
import { testClock, type TestClock } from "../../../../packages/protocol/src/test-clock"
import type { SnapshotSource } from "../../../../packages/protocol/src/snapshot-merge"
import type { Terminal } from "../../../../packages/tend/src/index"
import { encodeForwardedAgent } from "./daemon-forwarded-agent"
import { createDaemonChannelClient } from "./daemon-channel-client"
import { createTraceCapture } from "../runtime/trace-capture"
import { REFUSAL_SENTENCE_MAX_CHARS } from "../../../../packages/protocol/src/refusal-sentence"
import type { TraceRecordV1 } from "../../../../packages/protocol/src/trace-record"
import { NO_ATTACHMENTS, TEST_LAUNCH_ENVIRONMENT } from "../test-support/launch-environment"
import { writeOwnerFile } from "../state/owner-file"

const running: Array<{
  server: DaemonServer
  writer: StateWriter
  sessions?: SessionHost
}> = []

const TEST_ARTIFACT_GENERATION = "a".repeat(64) as ArtifactGeneration

afterEach(async () => {
  for (const { server, writer, sessions } of running.splice(0)) {
    await Promise.all([server.stop(), sessions?.stop()])
    await writer.close()
  }
})

const startTestDaemon = async (
  procedures: Record<string, Procedure> = {},
  snapshots?: SnapshotSource,
  authorization: Pick<
    Parameters<typeof startDaemonServer>[0],
    "resolveAgent" | "resolveStartingAgent"
  > = {},
  artifactGeneration?: ArtifactGeneration,
  streaming: Partial<Pick<
    Parameters<typeof startDaemonServer>[0],
    "conversationStreamProxy" | "conversations" | "gatewaySnapshots" | "views" | "gatewayViews" | "subscribeToolChanges" | "agentToolInputs" | "agentBridgeClosed" | "keepaliveMs" | "traces" | "machineSealBinding" | "machineGrants" | "clock" | "randomId" | "listen" | "updates" | "report"
  >> = {},
  testRuntime = runtime,
) => {
  const directory = await mkdtemp(join(tmpdir(), "tend-daemon-"))
  const socketPath = join(directory, "tend.sock")
  const writer = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: testRuntime.scope("writer"), stateDirectory: directory })
  const server = await startDaemonServer({ attachmentBackend: NO_ATTACHMENTS,
    randomId: TEST_IDS,
    scope: testRuntime.scope("services"),
    socketPath,
    writer,
    procedures,
    snapshots,
    ...(artifactGeneration === undefined ? {} : { artifactGeneration }),
    clock: streaming.clock ?? testClock({ startsAt: 0 }),
    ...streaming,
    ...authorization,
  })
  running.push({ server, writer })
  return { server, socketPath, writer }
}

const boundArmed = (clock: TestClock): { readonly clock: TestClock; readonly armed: Promise<void> } => {
  const armed = Promise.withResolvers<void>()
  return {
    armed: armed.promise,
    clock: { ...clock, ...{
      setTimeout: (callback, delayMs) => {
        if (delayMs === PUBLICATION_BODY_TIMEOUT_MS) armed.resolve()
        return clock.timers.setTimeout(callback, delayMs)
      },
      clearTimeout: (handle) => clock.timers.clearTimeout(handle),
    } },
  }
}

const call = (
  socketPath: string,
  pathname: string,
  init?: RequestInit,
): Promise<Response> =>
  fetch(`http://tend.local${pathname}`, { ...init, unix: socketPath })

const rpc = (
  socketPath: string,
  name: string,
  body: Record<string, unknown> = {},
): Promise<Response> =>
  call(socketPath, `/v1/rpc/${name}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  })

const agentRpc = (
  socketPath: string,
  token: string,
  name: string,
  body: Record<string, unknown> = {},
): Promise<Response> =>
  call(socketPath, `/v1/rpc/${name}`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
    },
    body: JSON.stringify(body),
  })

test("the daemon health identity comes from the injected id source", async () => {
  const { socketPath } = await startTestDaemon({}, undefined, {}, undefined, { randomId: testIds(700) })
  const health = await (await call(socketPath, "/v1/health")).json() as { daemonInstanceId: string }
  expect(health.daemonInstanceId).toBe("000002bd-0000-4000-8000-000000000000")
})

const lineReader = (body: ReadableStream<Uint8Array>): { (): Promise<string>; cancel(): Promise<void> } => {
  const reader = body.getReader()
  const decoder = new TextDecoder()
  let buffered = ""
  return Object.assign(async () => {
    for (;;) {
      const end = buffered.indexOf("\n")
      if (end >= 0) {
        const line = buffered.slice(0, end)
        buffered = buffered.slice(end + 1)
        return line
      }
      const { value, done } = await reader.read()
      if (done) return "end"
      buffered += decoder.decode(value, { stream: true })
    }
  }, { cancel: () => reader.cancel() })
}

const updateHolds = (overrides: Partial<UpdateHolds> & Pick<UpdateHolds, "waiting">): UpdateHolds => ({
  holdIfIdle: () => undefined,
  hold: async () => ({ lease: crypto.randomUUID(), close: () => false }),
  holdForced: async () => ({ lease: crypto.randomUUID(), close: () => false }),
  onCommittedClose: () => {},
  ...overrides,
})

const IDLE: UpdateWaiting = { conversations: 0, remote: 0, deploy: null }

test("the update hold is private to the desktop socket", async () => {
  const { server, socketPath } = await startTestDaemon({}, undefined, {}, undefined, { updates: updateHolds({ waiting: () => IDLE }) })
  for (const path of ["/v1/update/hold", "/v1/update/force-hold", "/v1/update/hold-when-idle"]) {
    expect((await server.arm.wire(new Request(`http://tend.local${path}`), path, { deviceId: "phone", name: "Phone" })).status).toBe(403)
    expect((await call(socketPath, path, { headers: { authorization: "Bearer agent" } })).status).toBe(403)
    expect((await call(socketPath, `${path}?wait=0`)).status).toBe(403)
  }
})

test("the hold that waits for idle says what it waits for every five seconds and takes the lease once idle", async () => {
  const clock = testClock({ startsAt: 0 })
  let waiting: UpdateWaiting = { conversations: 1, remote: 2, deploy: "dev-brian" }
  let idle = false
  let taken = 0
  const lease = "00000000-0000-4000-8000-00000000000a"
  const { socketPath } = await startTestDaemon({}, undefined, {}, undefined, {
    clock,
    updates: updateHolds({ waiting: () => waiting, holdIfIdle: () => {
      if (!idle) return undefined
      taken += 1
      return { lease, close: () => false }
    } }),
  })
  const hold = await call(socketPath, "/v1/update/hold-when-idle")
  expect(hold.status).toBe(200)
  const line = lineReader(hold.body!)
  expect(await line()).toBe("waiting 1 2 dev-brian")
  waiting = { conversations: 1, remote: 0, deploy: null }
  await clock.advance(4_750)
  expect(taken).toBe(0)
  await clock.advance(250)
  expect(await line()).toBe("waiting 1 0 none")
  waiting = IDLE
  idle = true
  await clock.advance(250)
  expect(await line()).toBe(`ready ${lease}`)
  expect(taken).toBe(1)
})

test("a hold that waits for idle and is left before idle leaves no lease standing", async () => {
  const clock = testClock({ startsAt: 0 })
  let idle = false
  let standing = 0
  const { socketPath } = await startTestDaemon({}, undefined, {}, undefined, {
    clock,
    updates: updateHolds({ waiting: () => ({ conversations: 1, remote: 0, deploy: null }), holdIfIdle: () => {
      if (!idle) return undefined
      standing += 1
      return { lease: crypto.randomUUID(), close: () => { standing -= 1; return false } }
    } }),
  })
  const hold = await call(socketPath, "/v1/update/hold-when-idle")
  const line = lineReader(hold.body!)
  expect(await line()).toBe("waiting 1 0 none")
  await line.cancel()
  idle = true
  await clock.advance(10_000)
  expect((await call(socketPath, "/v1/health")).status).toBe(200)
  expect(standing).toBe(0)
})

test("a hold that waits for idle ends when the daemon refuses it, and the log says it ended before it was ready", async () => {
  const reports: string[] = []
  const { socketPath } = await startTestDaemon({}, undefined, {}, undefined, {
    report: message => { reports.push(message) },
    updates: updateHolds({ waiting: () => IDLE, holdIfIdle: () => { throw new Error("The daemon is stopping.") } }),
  })
  const hold = await call(socketPath, "/v1/update/hold-when-idle")
  const line = lineReader(hold.body!)
  expect(await line()).toBe("end")
  expect(reports).toEqual(["[tend] an update hold ended before it was ready:"])
  expect((await call(socketPath, "/v1/health")).status).toBe(200)
})

test("a committed hold that waited for idle drains the daemon when it closes", async () => {
  const committed = Promise.withResolvers<void>()
  const { socketPath } = await startTestDaemon({}, undefined, {}, undefined, {
    updates: updateHolds({ waiting: () => IDLE, holdIfIdle: () => ({ lease: crypto.randomUUID(), close: () => true }), onCommittedClose: () => committed.resolve() }),
  })
  const hold = await call(socketPath, "/v1/update/hold-when-idle")
  const line = lineReader(hold.body!)
  expect(await line()).toMatch(/^ready [0-9a-f-]{36}$/)
  await line.cancel()
  await committed.promise
})

test("the forced hold takes the lease at once and waits for a deploy it cannot interrupt", async () => {
  const clock = testClock({ startsAt: 0 })
  let deploy: string | null = "dev-brian"
  const lease = "00000000-0000-4000-8000-00000000000b"
  let forced = 0
  const { socketPath } = await startTestDaemon({}, undefined, {}, undefined, {
    clock,
    updates: updateHolds({ waiting: () => ({ conversations: 2, remote: 1, deploy }), holdForced: async () => { forced += 1; return { lease, close: () => false } } }),
  })
  const hold = await call(socketPath, "/v1/update/force-hold")
  expect(hold.status).toBe(200)
  expect(forced).toBe(1)
  const line = lineReader(hold.body!)
  expect(await line()).toBe("waiting for dev-brian's deploy")
  await clock.advance(5_000)
  expect(await line()).toBe("waiting for dev-brian's deploy")
  deploy = null
  await clock.advance(250)
  expect(await line()).toBe(`ready ${lease}`)
})

test("a daemon without updates refuses every hold", async () => {
  const { socketPath } = await startTestDaemon()
  for (const path of ["/v1/update/hold", "/v1/update/force-hold", "/v1/update/hold-when-idle"]) {
    const refused = await call(socketPath, path)
    expect(refused.status).toBe(409)
    expect(await refused.json()).toMatchObject({ error: { message: "Updates are unavailable on this daemon." } })
  }
})

test("a released forced hold leaves the daemon standing and never invokes committed shutdown", async () => {
  let released = 0
  let committedClose = 0
  const didRelease = Promise.withResolvers<void>()
  const { socketPath } = await startTestDaemon({}, undefined, {}, undefined, {
    updates: updateHolds({
      waiting: () => IDLE,
      holdForced: async () => ({ lease: crypto.randomUUID(), close: () => { released += 1; didRelease.resolve(); return false } }),
      onCommittedClose: () => { committedClose += 1 },
    }),
  })
  const hold = await call(socketPath, "/v1/update/force-hold")
  expect(hold.status).toBe(200)
  const reader = hold.body!.getReader()
  expect(new TextDecoder().decode((await reader.read()).value)).toMatch(/^ready [0-9a-f-]{36}\n$/)
  await reader.cancel()
  await didRelease.promise
  expect(released).toBe(1)
  expect(committedClose).toBe(0)
  expect((await call(socketPath, "/v1/health")).status).toBe(200)
})

test("a daemon-forwarded agent is admitted only to actions", async () => {
  const calls: unknown[] = []
  const { socketPath } = await startTestDaemon({
    "actions.workers.run": async (_input, execution) => {
      calls.push(execution?.caller)
      const caller = execution?.caller
      return caller?.kind === "agent"
        ? { kind: caller.kind, sessionId: caller.sessionId }
        : { kind: "user" }
    },
    "sessions.archive": async () => ({ archived: true }),
  })
  const authorization = encodeForwardedAgent({
    sessionId: "sess-origin",
    stationId: "planner",
    callsign: "far-otter",
  })
  const forwarded = (name: string) =>
    call(socketPath, `/v1/rpc/${name}`, {
      method: "POST",
      headers: { authorization, "content-type": "application/json" },
      body: "{}",
    })

  const action = await forwarded("actions.workers.run")
  expect(action.status).toBe(200)
  expect(await action.json()).toEqual({
    kind: "agent",
    sessionId: "sess-origin",
  })
  expect(calls).toEqual([
    {
      kind: "agent",
      sessionId: "sess-origin",
      callsign: "far-otter",
      stationId: "planner",
      forwarded: true,
    },
  ])

  const verb = await forwarded("sessions.archive")
  expect(verb.status).toBe(400)
  expect(await verb.json()).toEqual({
    error: { message: "The Tend session credential is invalid." },
  })
})

test("a forwarded agent identity arriving off the daemon's own socket is refused", async () => {
  const calls: unknown[] = []
  const { server } = await startTestDaemon({
    "sessions.send": async (_input, execution) => { calls.push(execution?.caller); return { delivery: "queue" } },
  })
  const authorization = encodeForwardedAgent({ sessionId: "sess-origin", stationId: "planner", callsign: "far-otter" })
  const path = "/v1/rpc/sessions.send"
  const response = await server.arm.wire(
    new Request(`http://tend.local${path}`, { method: "POST", headers: { authorization, "content-type": "application/json" }, body: "{}" }),
    path,
    { deviceId: "phone-1", name: "Brian's phone" },
  )

  expect(response.status).toBe(400)
  expect(await response.json()).toEqual({ error: { message: "The Tend session credential is invalid." } })
  expect(calls).toEqual([])
})

const pendingAgentWorld = async (procedures: Record<string, Procedure>) => {
  const token = "0123456789abcdef0123456789abcdef"
  const starting = { sessionId: "sess-starting", stationId: "workers" }
  let durable: typeof starting | undefined
  const durableIdentity = () => durable === undefined ? undefined : { ...durable, callsign: `called-${durable.sessionId}` }
  let pending = true
  let observePendingLookup!: () => void
  const pendingLookup = new Promise<void>((resolve) => {
    observePendingLookup = resolve
  })
  let publish!: () => void
  const publication = new Promise<void>((resolve) => {
    publish = resolve
  })
  const daemon = await startTestDaemon(procedures, undefined, {
    resolveAgent: (candidate) => (candidate === token ? durableIdentity() : undefined),
    resolveStartingAgent: (candidate) => {
      if (candidate !== token || !pending) return undefined
      observePendingLookup()
      return { ...starting, publication }
    },
  })
  return {
    ...daemon,
    token,
    pendingLookup,
    resolveAgent: (candidate: string) => candidate === token ? durableIdentity() : undefined,
    publishDurable(identity: typeof starting) {
      durable = identity
    },
    settle(identity?: typeof starting) {
      durable = identity
      pending = false
      publish()
    },
  }
}

const startSessionDaemon = async (
  terminal: Terminal,
  beforeSessionWrite?: () => Promise<void>,
) => {
  const directory = await mkdtemp(join(tmpdir(), "tend-starting-agent-"))
  const socketPath = join(directory, "tend.sock")
  const backingWriter = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory: directory })
  await backingWriter.write((document) => ({
    ...document,
    stations: [
      {
        id: "workers",
        title: "Workers",
        updatedRevision: 0,
        draw: null,
        view: null,
        conditions: [],
        sessions: [],
      },
    ],
  }))
  const writer: StateWriter =
    beforeSessionWrite === undefined
      ? backingWriter
      : {
          ...backingWriter,
          write: async (update, beforePublish) => {
            await beforeSessionWrite()
            return backingWriter.write(update, beforePublish)
          },
        }
  const sessions = createSessionHost({ launchEnvironment: TEST_LAUNCH_ENVIRONMENT, randomId: TEST_IDS,  clock: testClock({ startsAt: 0 }), scope: runtime.scope("services"), writer, socketPath })
  sessions.registerAdapter("workers", terminal)
  let observePendingLookup!: () => void
  const pendingLookup = new Promise<void>((resolve) => {
    observePendingLookup = resolve
  })
  const server = await startDaemonServer({ attachmentBackend: NO_ATTACHMENTS,
    randomId: TEST_IDS,
    clock: testClock({ startsAt: 0 }),
    scope: runtime.scope("services"),
    socketPath,
    writer,
    subscribeToolChanges: sessions.subscribeToolChanges,
    procedures: buildProcedures({
      sessions,
      sessionFiles: createSessionFiles({ io: nodeSessionFilesIo, folderOf: launchedFolderOf(sessions, process.cwd()) }),
      agentToolInputs: sessions.toolSurfaceOf,
      drawStation: async () => {},
      actionTools: () => [],
      releaseMachinePin: async () => {}, restartStation: async () => {}, sendStationHome: async () => {},
      reloadStation: async () => ({ fingerprint: "unused", revision: 0 }),
    }),
    resolveAgent: (token) => sessions.resolveAgent(token),
    resolveStartingAgent: (token) => {
      const starting = sessions.resolveStartingAgent(token)
      if (starting !== undefined) observePendingLookup()
      return starting
    },
  })
  running.push({ server, writer, sessions })
  return { pendingLookup, server, sessions, socketPath, writer }
}

const userInvocationKey = (invocationId: string): string =>
  JSON.stringify(["user", invocationId])

const holdingAnswers = async (writer: StateWriter, prefix: string, count: number) => {
  await writer.writeIfChanged((document) => ({
    ...document,
    invocations: {
      ...document.invocations,
      ...Object.fromEntries(Array.from({ length: count }, (_, index) => [
        userInvocationKey(`${prefix}-${index}`),
        { outcome: "result" as const, result: { index } },
      ])),
    },
  }))
}

const agentInvocationKey = (
  token: string,
  procedure: string,
  invocationId: string,
): string =>
  JSON.stringify([
    "agent",
    createHash("sha256").update(token).digest("hex"),
    procedure,
    invocationId,
  ])

const readStreamLines = async (
  response: Response,
  count: number,
): Promise<Array<Record<string, unknown>>> => {
  const reader = response.body!.getReader()
  const decoder = new TextDecoder()
  let buffered = ""
  const lines: Array<Record<string, unknown>> = []
  while (lines.length < count) {
    const { value, done } = await reader.read()
    if (done) break
    buffered += decoder.decode(value, { stream: true })
    let newline = buffered.indexOf("\n")
    while (newline !== -1 && lines.length < count) {
      lines.push(JSON.parse(buffered.slice(0, newline)))
      buffered = buffered.slice(newline + 1)
      newline = buffered.indexOf("\n")
    }
  }
  await reader.cancel()
  return lines
}

describe("/v1/health", () => {
  test("reports an active deployment generation when supplied", async () => {
    const { socketPath } = await startTestDaemon(
      {},
      undefined,
      {},
      TEST_ARTIFACT_GENERATION,
    )
    const response = await call(socketPath, "/v1/health")
    expect(response.status).toBe(200)
    const health = await response.json()
    expect(health.protocolVersion).toBe(1)
    expect(health.buildId).toBe(TEND_BUILD_ID)
    expect(health.artifactGeneration).toBe(TEST_ARTIFACT_GENERATION)
    expect(health.status).toBe("ready")
    expect(typeof health.daemonInstanceId).toBe("string")
  })

  test("answers in the shape of a health case the desktop shell decodes", async () => {
    const shapeOf = (health: Record<string, unknown>) =>
      Object.entries(health).map(([key, value]) => `${key}:${typeof value}`).sort()
    const cases = healthCases.cases.map((entry) => shapeOf(entry.health))
    for (const generation of [undefined, TEST_ARTIFACT_GENERATION]) {
      const { socketPath } = await startTestDaemon({}, undefined, {}, generation)
      const health = await (await call(socketPath, "/v1/health")).json() as Record<string, unknown>
      expect(cases).toContainEqual(shapeOf(health))
    }
  })

  test("omits deployment identity for a local or legacy daemon", async () => {
    const { socketPath } = await startTestDaemon()
    const health = await call(socketPath, "/v1/health").then((response) =>
      response.json(),
    )
    expect(health.artifactGeneration).toBeUndefined()
  })
})

describe("/v1/board/stream", () => {
  test("the desktop keeps its merged view while the phone arm reads only this machine", async () => {
    const mutableSource = (revision: number) => {
      let current = { revision, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [], stations: [] }
      const subscribers = new Set<(snapshot: typeof current) => void>()
      return {
        source: {
          current: () => current,
          subscribe: (subscriber) => {
            subscribers.add(subscriber)
            return () => subscribers.delete(subscriber)
          },
        } satisfies SnapshotSource,
        publish(nextRevision: number) {
          current = { revision: nextRevision, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [], stations: [] }
          for (const subscriber of subscribers) subscriber(current)
        },
      }
    }
    const merged = mutableSource(41)
    const thisMachine = mutableSource(7)
    const { server, socketPath } = await startTestDaemon(
      {},
      merged.source,
      {},
      undefined,
      { gatewaySnapshots: thisMachine.source },
    )

    const desktop = await call(socketPath, "/v1/board/stream")
    const phone = await server.arm.wire(
      new Request("http://tend.local/v1/board/stream"),
      "/v1/board/stream",
      { deviceId: "phone-1", name: "Brian's phone" },
    )
    const desktopOpening = await readStreamLinesKeepOpen(desktop, 3)
    const phoneOpening = await readStreamLinesKeepOpen(phone, 3)

    expect(desktopOpening.lines[2]).toMatchObject({
      type: "snapshot",
      snapshot: { revision: 41 },
    })
    expect(phoneOpening.lines[2]).toMatchObject({
      type: "snapshot",
      snapshot: { revision: 7 },
    })

    merged.publish(42)
    thisMachine.publish(8)
    expect((await desktopOpening.read(1))[0]).toMatchObject({
      type: "snapshot",
      snapshot: { revision: 42 },
    })
    expect((await phoneOpening.read(1))[0]).toMatchObject({
      type: "snapshot",
      snapshot: { revision: 8 },
    })
    await Promise.all([desktopOpening.cancel(), phoneOpening.cancel()])
  })

  test("the phone arm serves only this machine's own view bundles; a peer's bundle reaches the desktop alone", async () => {
    const own = { get: (stationId: string, fingerprint: string) => stationId === "tunnels" && fingerprint === "abc" ? "own source" : undefined }
    const all = { get: (stationId: string, fingerprint: string) => own.get(stationId, fingerprint) ?? (stationId === "workers" && fingerprint === "abc" ? "peer source" : undefined) }
    const { server, socketPath } = await startTestDaemon({}, undefined, {}, undefined, { views: all, gatewayViews: own })
    const phone = (path: string) => server.arm.wire(new Request(`http://tend.local${path}`), path, { deviceId: "phone-1", name: "Brian's phone" })
    expect(await (await call(socketPath, "/v1/views/workers/abc")).text()).toBe("peer source")
    expect(await (await phone("/v1/views/tunnels/abc")).text()).toBe("own source")
    expect((await phone("/v1/views/workers/abc")).status).toBe(404)
  })

  test("omitting a phone projection keeps both arms on the same live source", async () => {
    let current = { revision: 3, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [], stations: [] }
    const subscribers = new Set<(snapshot: typeof current) => void>()
    const source: SnapshotSource = {
      current: () => current,
      subscribe: (subscriber) => {
        subscribers.add(subscriber)
        return () => subscribers.delete(subscriber)
      },
    }
    const { server, socketPath } = await startTestDaemon({}, source)
    const desktop = await readStreamLinesKeepOpen(
      await call(socketPath, "/v1/board/stream"),
      3,
    )
    const phone = await readStreamLinesKeepOpen(
      await server.arm.wire(
        new Request("http://tend.local/v1/board/stream"),
        "/v1/board/stream",
        { deviceId: "phone-1", name: "Brian's phone" },
      ),
      3,
    )

    expect([desktop.lines[2], phone.lines[2]]).toEqual([
      expect.objectContaining({ snapshot: { revision: 3, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [], stations: [] } }),
      expect.objectContaining({ snapshot: { revision: 3, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [], stations: [] } }),
    ])

    current = { revision: 4, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [], stations: [] }
    for (const subscriber of subscribers) subscriber(current)
    expect([(await desktop.read(1))[0], (await phone.read(1))[0]]).toEqual([
      expect.objectContaining({ snapshot: { revision: 4, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [], stations: [] } }),
      expect.objectContaining({ snapshot: { revision: 4, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [], stations: [] } }),
    ])
    await Promise.all([desktop.cancel(), phone.cancel()])
  })

  test("/v1/board/changes says only that the board changed, in one line however large the board", async () => {
    let current = { revision: 5, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [], stations: [{ id: "wide", note: "x".repeat(200 * 1024) }] } as unknown as ReturnType<SnapshotSource["current"]>
    const subscribers = new Set<(snapshot: typeof current) => void>()
    const snapshots: SnapshotSource = {
      current: () => current,
      subscribe: (subscriber) => {
        subscribers.add(subscriber)
        return () => subscribers.delete(subscriber)
      },
    }
    const { socketPath } = await startTestDaemon({}, snapshots)
    const changes = await readStreamLinesKeepOpen(await call(socketPath, "/v1/board/changes"), 3)
    const stream = await readStreamLinesKeepOpen(await call(socketPath, "/v1/board/stream"), 3)

    expect(changes.lines.map(({ type }) => type)).toEqual(["hello", "status", "changed"])
    expect(changes.lines[2]).not.toHaveProperty("snapshot")
    expect(stream.lines[2]).toMatchObject({ type: "begin" })

    current = { ...current, revision: 6 }
    for (const subscriber of subscribers) subscriber(current)
    expect((await changes.read(1))[0]).toMatchObject({ type: "changed", sequence: 3 })
    await Promise.all([changes.cancel(), stream.cancel()])
  })

  test("can serve the reading daemon's merged snapshot source and revisions", async () => {
    let current = {
      revision: 41,
      homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [],
      stations: [],
    }
    const subscribers = new Set<(snapshot: typeof current) => void>()
    const snapshots: SnapshotSource = {
      current: () => current,
      subscribe: (subscriber) => {
        subscribers.add(subscriber)
        return () => subscribers.delete(subscriber)
      },
    }
    const { socketPath } = await startTestDaemon({}, snapshots)
    const response = await call(socketPath, "/v1/board/stream")
    const opening = await readStreamLinesKeepOpen(response, 3)
    expect(opening.lines[2]).toMatchObject({
      type: "snapshot",
      snapshot: { revision: 41 },
    })

    current = { revision: 42, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [], stations: [] }
    for (const subscriber of subscribers) subscriber(current)
    const [next] = await opening.read(1)
    expect(next).toMatchObject({
      type: "snapshot",
      snapshot: { revision: 42 },
    })
    await opening.cancel()
  })

  test("an idle board stream remains open for the next committed snapshot", async () => {
    let current = {
      revision: 1,
      homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [],
      stations: [],
    }
    const subscribers = new Set<(snapshot: typeof current) => void>()
    const snapshots: SnapshotSource = {
      current: () => current,
      subscribe: (subscriber) => {
        subscribers.add(subscriber)
        return () => subscribers.delete(subscriber)
      },
    }
    const clock = testClock({ startsAt: 0 })
    const { socketPath } = await startTestDaemon({}, snapshots, {}, undefined, {
      clock: clock,
    })
    const connection = createConnection(socketPath)
    connection.setEncoding("utf8")
    let received = ""
    let failure: Error | undefined
    connection.on("data", (chunk) => {
      received += chunk
    })
    connection.on("error", (error) => {
      failure = error
    })
    const waitFor = async (needle: string, maximumTurns = 200) => {
      for (let turn = 0; turn < maximumTurns; turn += 1) {
        if (received.includes(needle)) return
        if (failure !== undefined) throw failure
        if (connection.destroyed) throw new Error("The board stream closed.")
        await Bun.sleep(10)
      }
      throw new Error(`The board stream did not carry ${needle}.`)
    }
    try {
      await new Promise<void>((resolve) => connection.once("connect", resolve))
      connection.write(
        "GET /v1/board/stream HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\nContent-Length: 0\r\n\r\n",
      )
      await waitFor('"revision":1')

      expect(STREAM_KEEPALIVE_MS).toBeLessThan(100_000)
      expect(clock.pending()).toEqual([STREAM_KEEPALIVE_MS])
      await clock.advance(2 * STREAM_KEEPALIVE_MS)
      await waitFor("\n\n")
      expect(connection.destroyed).toBe(false)
      current = { revision: 2, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [], stations: [] }
      for (const subscriber of subscribers) subscriber(current)
      await waitFor('"revision":2')
    } finally {
      connection.destroy()
    }
  })

  test("opens with hello and status, then the current snapshot", async () => {
    const { socketPath } = await startTestDaemon(
      {},
      undefined,
      {},
      TEST_ARTIFACT_GENERATION,
    )
    const response = await call(socketPath, "/v1/board/stream")
    const [hello, status, snapshot] = await readStreamLines(response, 3)
    expect(hello.type).toBe("hello")
    expect(hello.buildId).toBe(TEND_BUILD_ID)
    expect(hello.artifactGeneration).toBe(TEST_ARTIFACT_GENERATION)
    expect(hello.sequence).toBe(0)
    expect(status).toMatchObject({ type: "status", status: "ready", sequence: 1 })
    expect(snapshot).toMatchObject({
      type: "snapshot",
      sequence: 2,
      snapshot: { revision: 0, homeGarden: homeGardenAsShipped(), gardens: [], stations: [] },
    })
    const streamIds = new Set([hello.streamId, status.streamId, snapshot.streamId])
    expect(streamIds.size).toBe(1)
  })

  test("a committed write reaches an open stream as the next snapshot", async () => {
    const { socketPath, writer } = await startTestDaemon()
    const response = await call(socketPath, "/v1/board/stream")
    const opening = await readStreamLinesKeepOpen(response, 3)
    await writer.write((document) => ({
      ...document,
      stations: [
        {
          id: "c",
          title: "C",
          updatedRevision: 0,
          draw: { hello: true },
          view: null,
          conditions: [],
          sessions: [],
        },
      ],
    }))
    const [live] = await opening.read(1)
    expect(live).toMatchObject({
      type: "snapshot",
      sequence: 3,
      snapshot: { revision: 1 },
    })
    const snapshot = live.snapshot as { stations: Array<{ draw: unknown }> }
    expect(snapshot.stations[0].draw).toEqual({ hello: true })
    await opening.cancel()
  })

  test("the wire snapshot carries no launches or tokens", async () => {
    const { socketPath, writer } = await startTestDaemon()
    await writer.write((document) => ({
      ...document,
      stations: [
        {
          id: "c",
          title: "C",
          updatedRevision: 0,
          draw: null,
          view: null,
          conditions: [],
          sessions: [
            {
              id: "s",
              callsign: "called-s",
              identityRevision: 0,
              displayName: "S",
              alive: true,
              machine: "local",
              terminal: "zellij",
              terminalSessionId: "z-1",
              token: "secret",
              launch: { executable: "/bin/zsh" },
              card: { station: null, agent: null }, asks: [], board: { template: { id: "blank", regions: [] }, proposals: [] },
            },
          ],
        },
      ],
    }))
    const response = await call(socketPath, "/v1/board/stream")
    const [, , snapshotLine] = await readStreamLines(response, 3)
    const text = JSON.stringify(snapshotLine)
    expect(text).not.toContain("secret")
    expect(text).not.toContain("/bin/zsh")
    expect(text).not.toContain("terminalSessionId")
  })
})

describe("proxied conversation streams", () => {
  test("the gateway arm keeps a quiet proxy alive without changing its remote envelope", async () => {
    const encoder = new TextEncoder()
    let proxy!: ReadableStreamDefaultController<Uint8Array>
    const first = `${JSON.stringify({
      protocolVersion: 1,
      daemonInstanceId: "remote-daemon",
      streamId: "remote-stream",
      sequence: 0,
      type: "hello",
      buildId: TEND_BUILD_ID,
      epoch: 1,
    })}\n`
    const next = `${JSON.stringify({
      protocolVersion: 1,
      daemonInstanceId: "remote-daemon",
      streamId: "remote-stream",
      sequence: 1,
      type: "progress",
      revision: 1,
      event: { type: "text_delta", text: "still here" },
    })}\n`
    const clock = testClock({ startsAt: 0 })
    const { server } = await startTestDaemon({}, undefined, {}, undefined, {
      keepaliveMs: 20,
      clock,
      conversationStreamProxy: async () => new ReadableStream<Uint8Array>({
        start(controller) {
          proxy = controller
          controller.enqueue(encoder.encode(first))
        },
      }),
    })
    const pathname = "/v1/sessions/remote/conversation/stream"
    const response = await server.arm.wire(
      new Request(`http://tend.local${pathname}`),
      pathname,
      { deviceId: "phone-1", name: "Brian's phone" },
    )
    const reader = response.body!.getReader()
    expect(new TextDecoder().decode((await reader.read()).value)).toBe(first)
    const keepalive = reader.read()
    await clock.advance(20)
    expect(new TextDecoder().decode((await keepalive).value)).toBe("\n")
    proxy.enqueue(encoder.encode(next))
    expect(new TextDecoder().decode((await reader.read()).value)).toBe(next)
    await reader.cancel()
  })

  test("a quiet board stream on the socket says it is still there too — a tunneled reader must never time it out", async () => {
    const clock = testClock({ startsAt: 0 })
    const { socketPath } = await startTestDaemon({}, undefined, {}, undefined, { keepaliveMs: 20, clock })
    const response = await call(socketPath, "/v1/board/stream")
    const reader = response.body!.getReader()
    const decoder = new TextDecoder()
    let text = ""
    while (!text.includes("\n\n")) {
      const read = reader.read()
      await clock.advance(20)
      const { value, done } = await read
      if (done) break
      text += decoder.decode(value, { stream: true })
    }
    const lines = text.split("\n").filter((line) => line.length > 0).map((line) => JSON.parse(line) as { type: string })
    expect(lines[0]?.type).toBe("hello")
    expect(text).toContain("\n\n")
    await reader.cancel()
  })
})

const readStreamLinesKeepOpen = async (response: Response, count: number) => {
  const reader = response.body!.getReader()
  const decoder = new TextDecoder()
  let buffered = ""
  const read = async (wanted: number) => {
    const lines: Array<Record<string, unknown>> = []
    while (lines.length < wanted) {
      const newline = buffered.indexOf("\n")
      if (newline !== -1) {
        lines.push(JSON.parse(buffered.slice(0, newline)))
        buffered = buffered.slice(newline + 1)
        continue
      }
      const { value, done } = await reader.read()
      if (done) break
      buffered += decoder.decode(value, { stream: true })
    }
    return lines
  }
  const lines = await read(count)
  return { lines, read, cancel: () => reader.cancel() }
}

test("the log names the first refusal of a send or a comment, and names it again only after one lands", async () => {
  const reports: { message: string; detail: unknown }[] = []
  let isRefusing = true
  const { socketPath } = await startTestDaemon({
    "sessions.send": async () => {
      if (isRefusing) throw new Error("The session mail authority changed before admission. Retry the send.")
      return { delivery: "queue" }
    },
    "board.comments.draft": async () => { throw new Error("The board \"plan\" holds no shape \"gone\".") },
    "stations.list": async () => { throw new Error("quiet") },
  }, undefined, {}, undefined, { report: (message, detail) => { reports.push({ message, detail }) } })
  await rpc(socketPath, "sessions.send", {})
  await rpc(socketPath, "sessions.send", {})
  await rpc(socketPath, "board.comments.draft", {})
  await rpc(socketPath, "stations.list", {})
  isRefusing = false
  await rpc(socketPath, "sessions.send", {})
  isRefusing = true
  await rpc(socketPath, "sessions.send", {})
  expect(reports).toEqual([
    { message: "[tend] sessions.send refused:", detail: "The session mail authority changed before admission. Retry the send." },
    { message: "[tend] board.comments.draft refused:", detail: "The board \"plan\" holds no shape \"gone\"." },
    { message: "[tend] sessions.send refused:", detail: "The session mail authority changed before admission. Retry the send." },
  ])
})

test("the log names each session's first refused send, so a second session failing the same way is not hidden", async () => {
  const reports: { message: string; detail: unknown }[] = []
  const first = "a".repeat(32)
  const second = "b".repeat(32)
  const identities: Record<string, { sessionId: string; stationId: string; callsign: string }> = {
    [first]: { sessionId: "sess-a", stationId: "workers", callsign: "amber-fox" },
    [second]: { sessionId: "sess-b", stationId: "workers", callsign: "blue-owl" },
  }
  const { socketPath } = await startTestDaemon({
    "sessions.send": async () => { throw new Error("The session mail authority changed before admission. Retry the send.") },
  }, undefined, { resolveAgent: (token) => identities[token] }, undefined, { report: (message, detail) => { reports.push({ message, detail }) } })
  await agentRpc(socketPath, first, "sessions.send", {})
  await agentRpc(socketPath, first, "sessions.send", {})
  await agentRpc(socketPath, second, "sessions.send", {})
  expect(reports.map((line) => line.message)).toEqual([
    "[tend] sessions.send from session \"sess-a\" refused:",
    "[tend] sessions.send from session \"sess-b\" refused:",
  ])
})

describe("POST /v1/rpc/<name>", () => {
  test("failed attachment retirement still joins an admitted gateway RPC before shutdown rejects", async () => {
    const failingRuntime = createDaemonRuntime()
    const directory = await mkdtemp(join(tmpdir(), "tend-attachment-rpc-drain-"))
    const writer = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory: directory })
    const entered = Promise.withResolvers<void>()
    const release = Promise.withResolvers<void>()
    const retirementAttempted = Promise.withResolvers<void>()
    const cleanupError = new Error("attach process exit could not be observed")
    let handlerFinished = false
    const server = await startDaemonServer({
      randomId: TEST_IDS,
      clock: testClock({ startsAt: 0 }),
      scope: failingRuntime.scope("services"), socketPath: join(directory, "tend.sock"), writer,
      procedures: {
        "sessions.attach": async () => ({ argv: ["owned-fixture"] }),
        held: async () => {
          entered.resolve()
          await release.promise
          handlerFinished = true
          return { done: true }
        },
      },
      attachmentBackend: () => ({ write() {}, resize() {}, stop: async () => {
        retirementAttempted.resolve()
        throw cleanupError
      } }),
    })
    const phone = { deviceId: "phone", name: "Test" }
    const request = (path: string, body: object) => new Request(`http://tend.local${path}`, {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
    })
    let held: Promise<Response> | undefined
    try {
      const opened = await server.arm.wire(request("/v1/attachments/open", {
        id: "viewer", sessionId: "recorded", rows: 24, cols: 80,
      }), "/v1/attachments/open", phone)
      expect(opened.status).toBe(200)
      held = server.arm.wire(request("/v1/rpc/held", {}), "/v1/rpc/held", phone)
      await entered.promise
      let shutdownFinished = false
      const stopping = server.stop().catch((error: unknown) => error).finally(() => { shutdownFinished = true })
      await retirementAttempted.promise
      await new Promise(resolve => setTimeout(resolve, 0))
      expect(shutdownFinished).toBe(false)
      expect(handlerFinished).toBe(false)
      release.resolve()
      expect(await (await held).json()).toEqual({ done: true })
      const error = await stopping
      expect(handlerFinished).toBe(true)
      expect((error as AggregateError).errors).toEqual([cleanupError])
    } finally {
      release.resolve()
      await Promise.allSettled([held, server.stop(), failingRuntime.dispose()])
      await writer.close()
    }
  })

  test("stop closes streams and admission but drains an admitted procedure", async () => {
    let entered!: () => void
    let release!: () => void
    const procedureEntered = new Promise<void>((resolve) => {
      entered = resolve
    })
    const procedureRelease = new Promise<void>((resolve) => {
      release = resolve
    })
    let runs = 0
    const { server, socketPath } = await startTestDaemon({
      held: async () => {
        runs += 1
        entered()
        await procedureRelease
        return { done: true }
      },
    })
    const stream = await call(socketPath, "/v1/board/stream")
    const opening = await readStreamLinesKeepOpen(stream, 3)
    const heldResponse = rpc(socketPath, "held").catch((error) => error)
    await procedureEntered
    const streamClosed = opening.read(1).then(
      () => undefined,
      () => undefined,
    )
    let stopped = false
    const stopping = server.stop().then(() => {
      stopped = true
    })

    await streamClosed
    const refused = await rpc(socketPath, "held").then(
      () => undefined,
      (error) => error,
    )
    const stoppedBeforeRelease = stopped
    release()
    await stopping
    await heldResponse

    expect(stoppedBeforeRelease).toBe(false)
    expect(refused).toBeInstanceOf(Error)
    expect(runs).toBe(1)
    expect(stopped).toBe(true)
  })

  test("a shutdown lets go of a call whose work only a later phase ends as a shutdown note, so the services phase drains clean", async () => {
    const clock = testClock({ startsAt: 0 })
    const noted: string[] = []
    await runtime.dispose()
    runtime = createDaemonRuntime({ note: (message) => { noted.push(message) } })
    const retired = Promise.withResolvers<void>()
    runtime.own(() => { retired.resolve() }, "hosting")
    const entered = Promise.withResolvers<void>()
    const reports: Array<{ message: string; error: unknown }> = []
    const { socketPath } = await startTestDaemon({
      "actions.workers.archive": async () => {
        entered.resolve()
        await retired.promise
        throw new Error("retired")
      },
    }, undefined, {}, undefined, { clock, report: (message, error) => { reports.push({ message, error }) } })
    const answered = rpc(socketPath, "actions.workers.archive").then(() => "answered", () => "closed")
    await entered.promise

    const stopping = runtime.shutdown(clock.timers).then(() => "clean", (error: unknown) => (error as Error).message)
    await clock.advance(OWNER_STOP_BOUND_MS - 1)
    expect(runtime.drainProgress().draining).toEqual(["services"])
    expect(reports).toEqual([])

    await clock.advance(1)
    expect(await stopping).toBe("clean")
    expect(await answered).toBe("closed")
    expect(reports).toEqual([])
    expect(noted).toEqual(["[tend] shutdown let go of the actions.workers.archive call after 1 s."])
  })

  test("a shutdown stops a station action call inside the bound, so nothing is let go", async () => {
    const clock = testClock({ startsAt: 0 })
    const entered = Promise.withResolvers<void>()
    const reports: Array<{ message: string; error: unknown }> = []
    const verdict = makeActionProcedureResolver((_station, _action, _input, _agent, _start, _from, signal) => {
      entered.resolve()
      return new Promise((_resolve, reject) => { signal?.addEventListener("abort", () => reject(signal.reason), { once: true }) })
    })("actions.safety.verdict")!
    const { socketPath } = await startTestDaemon({ "actions.safety.verdict": verdict }, undefined, {}, undefined, { clock, report: (message, error) => { reports.push({ message, error }) } })
    const answered = rpc(socketPath, "actions.safety.verdict").then(() => "answered", () => "closed")
    await entered.promise

    const stopping = runtime.shutdown(clock.timers).then(() => "clean", (error: unknown) => (error as Error).message)
    await clock.advance(OWNER_STOP_BOUND_MS - 1)
    expect(await stopping).toBe("clean")
    expect(await answered).toBe("closed")
    expect(reports).toEqual([])
  })

  test("a shutdown stops a sessions.transcript read inside the bound, so nothing is let go", async () => {
    const clock = testClock({ startsAt: 0 })
    const directory = await mkdtemp(join(tmpdir(), "tend-transcript-stop-"))
    const writer = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory: directory })
    await writer.write(document => ({ ...document, stations: [{
      id: "c", title: "C", updatedRevision: 0, draw: null, view: null, conditions: [], sessions: [{
        id: "conversation", callsign: "called-conversation", identityRevision: 0, displayName: "Conversation", alive: true, machine: "local",
        terminal: "conversation", terminalSessionId: null, token: "test-token",
        launch: { executable: "test" }, card: { station: null, agent: null }, asks: [], board: { template: { id: "blank", regions: [] }, proposals: [] },
        run: { kind: "conversation", keepAlive: false, rest: { kind: "none" as const }, program: "pi", sessionFile: join(directory, "history.jsonl"),
          summary: { status: "idle", revision: 7, epoch: 1, pendingRequests: 0 } },
      }],
    }] }))
    const sessions = createSessionHost({ launchEnvironment: TEST_LAUNCH_ENVIRONMENT, randomId: TEST_IDS, clock: testClock({ startsAt: 0 }), scope: runtime.scope("services"), writer, socketPath: "/unused" })
    const entered = Promise.withResolvers<void>()
    sessions.wireConversations({ transcript: () => undefined, readRestingTranscript: () => {
      entered.resolve()
      return new Promise(() => {})
    } } as unknown as ConversationCustody)
    const reports: Array<{ message: string; error: unknown }> = []
    const { socketPath } = await startTestDaemon(buildProcedures({
      sessions,
      sessionFiles: createSessionFiles({ io: nodeSessionFilesIo, folderOf: launchedFolderOf(sessions, process.cwd()) }),
      agentToolInputs: sessions.toolSurfaceOf,
      drawStation: async () => {},
      actionTools: () => [],
      releaseMachinePin: async () => {}, restartStation: async () => {}, sendStationHome: async () => {},
      reloadStation: async () => ({ fingerprint: "unused", revision: 0 }),
    }), undefined, {}, undefined, { clock, report: (message, error) => { reports.push({ message, error }) } })
    const answered = rpc(socketPath, "sessions.transcript", { id: "conversation" }).then(() => "answered", () => "closed")
    await entered.promise

    const stopping = runtime.shutdown(clock.timers).then(() => "clean", (error: unknown) => (error as Error).message)
    await clock.advance(OWNER_STOP_BOUND_MS - 1)
    await clock.advance(1)
    expect(await stopping).toBe("clean")
    await answered
    expect(reports).toEqual([])
  })

  test("a shutdown stops a tools listing waiting on its declaration inside the bound, so nothing is let go", async () => {
    const clock = testClock({ startsAt: 0 })
    const directory = await mkdtemp(join(tmpdir(), "tend-tools-stop-"))
    const writer = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory: directory })
    const token = "a".repeat(32)
    await writer.write(document => ({ ...document, stations: [{
      id: "c", title: "C", updatedRevision: 0, draw: null, view: null, conditions: [], sessions: [{
        id: "lister", callsign: "called-lister", identityRevision: 0, displayName: "Lister", alive: true, machine: "local",
        terminal: "fake", terminalSessionId: null, token,
        launch: { executable: "test" }, card: { station: null, agent: null }, asks: [], board: { template: { id: "blank", regions: [] }, proposals: [] },
      }],
    }] }))
    const sessions = createSessionHost({ launchEnvironment: TEST_LAUNCH_ENVIRONMENT, randomId: TEST_IDS, clock: testClock({ startsAt: 0 }), scope: runtime.scope("services"), writer, socketPath: "/unused" })
    const entered = Promise.withResolvers<void>()
    const held = Promise.withResolvers<never[]>()
    sessions.wireHosting({
      declaredFacts: () => ({ machine: "local", terminal: "fake" }),
      sessionCapabilityGeneration: () => "held-activation",
      runSessionCapabilities: () => { entered.resolve(); return held.promise },
      runSessionMailPolicy: async () => "base",
    } as never)
    const reports: Array<{ message: string; error: unknown }> = []
    const { socketPath } = await startTestDaemon(buildProcedures({
      sessions,
      sessionFiles: createSessionFiles({ io: nodeSessionFilesIo, folderOf: launchedFolderOf(sessions, process.cwd()) }),
      agentToolInputs: sessions.toolSurfaceOf,
      drawStation: async () => {},
      actionTools: () => [],
      releaseMachinePin: async () => {}, restartStation: async () => {}, sendStationHome: async () => {},
      reloadStation: async () => ({ fingerprint: "unused", revision: 0 }),
    }), undefined, { resolveAgent: (presented) => sessions.resolveAgent(presented) }, undefined,
    { clock, report: (message, error) => { reports.push({ message, error }) } })
    const answered = agentRpc(socketPath, token, "tools").then(() => "answered", () => "closed")
    await entered.promise

    const stopping = runtime.shutdown(clock.timers).then(() => "clean", (error: unknown) => (error as Error).message)
    await clock.advance(OWNER_STOP_BOUND_MS)
    expect(await stopping).toBe("clean")
    await answered
    held.resolve([])
    expect(reports.filter(({ message }) => message.includes("let go"))).toEqual([])
  })

  test("a procedure answers its JSON result", async () => {
    const { socketPath } = await startTestDaemon({
      "sessions.spawn": async (input) => ({
        id: `sess-${(input as { displayName: string }).displayName}`,
      }),
    })
    const response = await rpc(socketPath, "sessions.spawn", {
      displayName: "PR 15",
    })
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ id: "sess-PR 15" })
  })

  test("an unknown procedure is a speakable 400", async () => {
    const { socketPath } = await startTestDaemon()
    for (const name of ["sessions.frobnicate", "toString", "constructor"]) {
      const response = await rpc(socketPath, name)
      expect(response.status).toBe(400)
      const answer = await response.json()
      expect(answer.error.message).toMatch(new RegExp(name.replace(".", "\\.")))
    }
  })

  test("a throwing procedure answers its speakable message; an unstamped refusal keeps nothing, and a stamped one replays as it was answered", async () => {
    let calls = 0
    const { socketPath, writer } = await startTestDaemon({
      "actions.c.explode": async () => {
        calls += 1
        throw new Error("The action could not complete.")
      },
    })
    const response = await rpc(socketPath, "actions.c.explode", { pr: 7 })
    expect(response.status).toBe(400)
    expect((await response.json()).error).toEqual({
      message: "The action could not complete.",
    })
    expect(writer.current().invocations).toEqual({})
    await rpc(socketPath, "actions.c.explode", { invocationId: "inv-explode" })
    expect(writer.current().invocations).toEqual({
      [userInvocationKey("inv-explode")]: { outcome: "error", message: "The action could not complete." },
    })
    const replayed = await rpc(socketPath, "actions.c.explode", { invocationId: "inv-explode" })
    expect((await replayed.json()).error).toEqual({ message: "The action could not complete." })
    expect(calls).toBe(2)
  })

  test("a refusal that spans lines or runs past the bound reaches the caller as one sentence within it (CS-11)", async () => {
    const reasons = Array.from({ length: 8 }, (_, index) => `node-${index}: error: cannot resolve "./missing"\n  at station.ts:3:1\n`)
    const { socketPath, writer } = await startTestDaemon({
      "actions.workers.lock": async () => {
        throw new Error(`These nodes did not build \u2014 ${reasons.join("; ")}. Fix them with define and call lock {} again.`)
      },
    })
    const response = await rpc(socketPath, "actions.workers.lock", { invocationId: "inv-lock" })
    expect(response.status).toBe(400)
    const { message } = (await response.json()).error as { message: string }
    expect(message).toMatch(/^These nodes did not build \u2014 node-0: /)
    expect(message).not.toMatch(/[\n\r]/)
    expect(message.length).toBeLessThanOrEqual(REFUSAL_SENTENCE_MAX_CHARS)
    expect(writer.current().invocations[userInvocationKey("inv-lock")]).toMatchObject({ outcome: "error", message })
  })

  test("an unreachable machine answers a stamped call with 500 and nothing retained, and a plain call with its sentence under the machine-unavailable code", async () => {
    const { socketPath, writer } = await startTestDaemon({
      "sessions.prompt": async () => {
        throw new MachineUnavailable({ machineId: "brian@dev.internal" })
      },
    })
    const stamped = await rpc(socketPath, "sessions.prompt", { id: "s", message: "hi", invocationId: "prompt-1" })
    expect(stamped.status).toBe(500)
    expect((await stamped.json()).error).toEqual({ code: "machine-unavailable", message: 'The machine "brian@dev.internal" is unreachable.', machine: { id: "brian@dev.internal" } })
    expect(writer.current().invocations[userInvocationKey("prompt-1")]).toBeUndefined()
    const plain = await rpc(socketPath, "sessions.prompt", { id: "s", message: "hi" })
    expect(plain.status).toBe(400)
    expect((await plain.json()).error).toEqual({ code: "machine-unavailable", message: 'The machine "brian@dev.internal" is unreachable.', machine: { id: "brian@dev.internal" } })
  })

  test("a forwarded call that missed its deadline reaches the caller's channel as the remote machine's deadline, never as the local daemon", async () => {
    const { socketPath } = await startTestDaemon({
      "sessions.send": async () => {
        throw new MachineUnavailable({ machineId: "brian_theoai_ai@dev-brian", reason: "deadline", waited: { procedure: "sessions.send", ms: 5_000 } })
      },
    })
    const clock = testClock({ startsAt: 0 })
    const client = createDaemonChannelClient({ now: clock.now, timers: clock.timers, socketPath, machineId: "local", report: () => {} })
    const sentence = "brian_theoai_ai@dev-brian didn't answer sessions.send within 5 s; it may have been done — retry with the same requestId"
    for (const input of [{ id: "s", requestId: "r-1", invocationId: "send-1" }, { id: "s", requestId: "r-1" }]) {
      const failure = await client.rpc("sessions.send", input).catch((error: unknown) => error)
      expect(failure).toBeInstanceOf(MachineUnavailable)
      expect(failure).toMatchObject({ machineId: "brian_theoai_ai@dev-brian", reason: "deadline", message: sentence })
    }
  })

  test("a station load pending on the configuration owner reaches the caller as station-load-pending, the connection keeps answering, and the same request lands once after it settles (R-536)", async () => {
    let settled = false
    const landed = new Map<string, number>()
    const mail: unknown[] = []
    const { socketPath } = await startTestDaemon({
      "stations.load": async (input) => {
        const { requestId } = input as { requestId: string }
        if (!settled) pendingLoadAsInfrastructure(new StationLoadPendingError(stationLoadWaitsOnOwner(requestId)))
        landed.set(requestId, (landed.get(requestId) ?? 0) + 1)
        return { requestId, stationId: "workers" }
      },
      "sessions.send": async (input) => { mail.push(input); return { delivered: true } },
      "sessions.peers": async () => ({ peers: [] }),
    })
    const clock = testClock({ startsAt: 0 })
    const client = createDaemonChannelClient({ now: clock.now, timers: clock.timers, socketPath, machineId: "local", report: () => {} })
    const load = { requestId: "replace-26aa153b", invocationId: "load-1" }

    const pending = await client.rpc("stations.load", load).catch((error: unknown) => error)
    expect(pending).not.toBeInstanceOf(MachineUnavailable)
    expect(pending).toBeInstanceOf(StationLoadPending)
    expect(pending).toMatchObject({ code: "station-load-pending" })
    expect((pending as Error).message).toContain("the Tend app that owns your configuration")
    expect((pending as Error).message).toContain("replace-26aa153b")

    expect(await client.rpc("sessions.send", { id: "s", message: "still here", requestId: "mail-1" })).toEqual({ delivered: true })
    expect(await client.rpc("sessions.peers", {})).toEqual({ peers: [] })
    expect(mail).toHaveLength(1)

    settled = true
    expect(await client.rpc("stations.load", { ...load, invocationId: "load-2" })).toEqual({ requestId: "replace-26aa153b", stationId: "workers" })
    expect(landed.get("replace-26aa153b")).toBe(1)
  })

  test("an own prototype-named procedure dispatches as ordinary data", async () => {
    const procedures = Object.create(null) as Record<
      string,
      (input: unknown) => Promise<unknown>
    >
    procedures.__proto__ = async () => ({ ok: true })
    const { socketPath } = await startTestDaemon(procedures)

    const response = await rpc(socketPath, "__proto__")

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ ok: true })
  })

  test("a body that is not JSON is refused speakably", async () => {
    const { socketPath } = await startTestDaemon({ noop: async () => ({}) })
    const response = await call(socketPath, "/v1/rpc/noop", {
      method: "POST",
      body: "{not json",
    })
    expect(response.status).toBe(400)
    expect((await response.json()).error.message).toMatch(/JSON/)
  })

  test("GET on a procedure route is refused", async () => {
    const { socketPath } = await startTestDaemon({ noop: async () => ({}) })
    const response = await call(socketPath, "/v1/rpc/noop")
    expect(response.status).toBe(404)
  })
})

describe("starting agent authorization", () => {
  test("spawn and revive bootstrap with an empty catalogue, then discover durable tools", async () => {
    const living = new Set<string>()
    const discoveries: unknown[] = []
    const publishedDiscoveries: unknown[] = []
    const tokens: string[] = []
    let sequence = 0
    let socketPath = ""
    const terminal: Terminal = {
      id: "startup-discovery",
      spawn: (launch) => {
        sequence += 1
        const terminalSessionId = `terminal-${sequence}`
        const token = launch.env!.TEND_SESSION_TOKEN!
        tokens.push(token)
        const result = agentRpc(socketPath, token, "tools").then(
          async (response) => {
            if (response.status !== 200) {
              throw new Error(`tools discovery returned ${response.status}: ${JSON.stringify(await response.json())}`)
            }
            discoveries.push(await response.json())
            living.add(terminalSessionId)
            return terminalSessionId
          },
        )
        return {
          result,
          retire: async () => {
            living.delete(terminalSessionId)
          },
        }
      },
      alive: async (terminalSessionId) => living.has(terminalSessionId),
      kill: async (terminalSessionId) => {
        living.delete(terminalSessionId)
      },
      attach: () => ({ argv: ["startup-discovery"] }),
    }
    const world = await startSessionDaemon(terminal)
    socketPath = world.socketPath
    const verbs = world.sessions.verbsFor("workers")

    const spawning = verbs.spawn({
      displayName: "Discovery first",
      launch: { executable: "pi" },
    })
    await world.pendingLookup
    const { id } = await spawning
    const spawnedCatalogue = await agentRpc(socketPath, tokens[0]!, "tools")
    publishedDiscoveries.push(await spawnedCatalogue.json())
    living.clear()
    await world.sessions.pollOnce()
    await verbs.revive(id, { then: "continue" })
    const revivedCatalogue = await agentRpc(socketPath, tokens[1]!, "tools")
    publishedDiscoveries.push(await revivedCatalogue.json())

    const directReach = [
      expect.objectContaining({ name: "gardens.board.read" }),
      expect.objectContaining({ name: "gardens.board.propose" }),
      expect.objectContaining({ name: "gardens.board.drop" }),
      expect.objectContaining({ name: "sessions.draw" }),
      expect.objectContaining({ name: "sessions.reveal" }),
      expect.objectContaining({ name: "sessions.ask" }),
      expect.objectContaining({ name: "sessions.withdrawAsk" }),
      expect.objectContaining({ name: "sessions.archive" }),
      expect.objectContaining({ name: "sessions.compact" }),
      expect.objectContaining({ name: "sessions.send" }),
      expect.objectContaining({ name: "sessions.transcript" }),
      expect.objectContaining({ name: "sessions.peers" }),
      expect.objectContaining({ name: "sessions.mailAmong" }),
      expect.objectContaining({ name: "sessions.messages" }),
      expect.objectContaining({ name: "sessions.await" }),
      expect.objectContaining({ name: "stations.models" }),
      expect.objectContaining({ name: "stations.ladder" }),
      expect.objectContaining({ name: "stations.types" }),
      expect.objectContaining({ name: "updates.status" }),
      expect.objectContaining({ name: "reports.file" }),
      expect.objectContaining({ name: "files.give" }),
      expect.objectContaining({ name: "code.save" }),
      expect.objectContaining({ name: "code.list" }),
      expect.objectContaining({ name: "code.get" }),
      expect.objectContaining({ name: "code.remove" }),
      expect.objectContaining({ name: "code.run" }),
    ]
    expect(discoveries).toEqual([
      { tools: [] },
      { tools: [] },
    ])
    expect(publishedDiscoveries).toEqual([
      { tools: directReach },
      { tools: directReach },
    ])
    expect(
      world.writer.current().stations[0]!.sessions[0]!.terminalSessionId,
    ).toBe("terminal-2")
  })

  test("plain tools discovery receives no provisional authority before durable publication", async () => {
    let runs = 0
    const world = await pendingAgentWorld({
      tools: async (_input, execution) => ({
        run: ++runs,
        stationId:
          execution?.caller?.kind === "agent"
            ? execution.caller.stationId
            : undefined,
      }),
    })

    const response = await agentRpc(
      world.socketPath,
      world.token,
      "tools",
    )

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ tools: [] })
    expect(runs).toBe(0)
    world.settle({ sessionId: "sess-starting", stationId: "workers" })
    const published = await agentRpc(world.socketPath, world.token, "tools")
    expect(published.status).toBe(200)
    expect(await published.json()).toEqual({ run: 1, stationId: "workers" })
    expect(runs).toBe(1)
  })

  test("malformed tools input cannot borrow the pending discovery identity", async () => {
    let runs = 0
    const world = await pendingAgentWorld({
      tools: async () => ({ run: ++runs }),
    })
    let answered = false
    const response = agentRpc(world.socketPath, world.token, "tools", {
      unexpected: true,
    }).finally(() => {
      answered = true
    })

    await world.pendingLookup
    expect(answered).toBe(false)
    world.settle()

    const refused = await response
    expect(refused.status).toBe(400)
    expect(await refused.json()).toEqual({
      error: { message: "The Tend session credential is invalid." },
    })
    expect(runs).toBe(0)
  })

  test("a pending mutation waits for publication and re-resolves durable identity", async () => {
    let runs = 0
    const world = await pendingAgentWorld({
      "sessions.draw": async (_input, execution) => ({
        run: ++runs,
        stationId:
          execution?.caller?.kind === "agent"
            ? execution.caller.stationId
            : undefined,
      }),
    })
    let answered = false
    const response = agentRpc(
      world.socketPath,
      world.token,
      "sessions.draw",
      { card: { title: "wait" } },
    ).finally(() => {
      answered = true
    })

    await world.pendingLookup
    expect(answered).toBe(false)
    expect(runs).toBe(0)
    world.settle({ sessionId: "sess-starting", stationId: "reviewers" })

    const completed = await response
    expect(completed.status).toBe(200)
    expect(await completed.json()).toEqual({
      run: 1,
      stationId: "reviewers",
    })
  })

  test("a newly durable identity remains behind pending publication for an unstamped call", async () => {
    let runs = 0
    const world = await pendingAgentWorld({
      "sessions.draw": async (_input, execution) => ({
        run: ++runs,
        stationId: execution?.caller?.kind === "agent" ? execution.caller.stationId : undefined,
      }),
    })
    let answered = false
    const response = agentRpc(world.socketPath, world.token, "sessions.draw", { card: {} }).finally(() => { answered = true })
    await world.pendingLookup
    world.publishDurable({ sessionId: "sess-starting", stationId: "workers" })
    await Bun.sleep(0)
    expect(world.resolveAgent(world.token)).toEqual({ sessionId: "sess-starting", stationId: "workers", callsign: "called-sess-starting" })
    expect(answered).toBe(false)
    expect(runs).toBe(0)
    world.settle({ sessionId: "sess-starting", stationId: "reviewers" })
    await expect(response.then((reply) => reply.json())).resolves.toEqual({ run: 1, stationId: "reviewers" })
    expect(runs).toBe(1)
  })

  test("tools with invocation metadata waits for durable publication", async () => {
    let runs = 0
    const world = await pendingAgentWorld({
      tools: async () => ({ run: ++runs }),
    })
    let answered = false
    const response = agentRpc(world.socketPath, world.token, "tools", {
      invocationId: "startup-tools",
    }).finally(() => {
      answered = true
    })

    await world.pendingLookup
    expect(answered).toBe(false)
    expect(runs).toBe(0)
    world.settle({ sessionId: "sess-starting", stationId: "workers" })

    const completed = await response
    expect(completed.status).toBe(200)
    expect(await completed.json()).toEqual({ run: 1 })
    expect(
      Object.hasOwn(
        world.writer.current().invocations,
        agentInvocationKey(world.token, "tools", "startup-tools"),
      ),
    ).toBe(true)
  })

  test.each([
    ["retain", { invocationId: "startup-retain", retainAnswer: true }],
    ["acknowledge", { invocationId: "startup-ack", acknowledgeAnswer: true }],
  ] as const)(
    "tools with a %s envelope also waits for durable publication",
    async (_kind, envelope) => {
      let runs = 0
      const world = await pendingAgentWorld({
        tools: async () => ({ run: ++runs }),
      })
      let answered = false
      const response = agentRpc(
        world.socketPath,
        world.token,
        "tools",
        envelope,
      ).finally(() => {
        answered = true
      })

      await world.pendingLookup
      expect(answered).toBe(false)
      expect(runs).toBe(0)
      world.settle({ sessionId: "sess-starting", stationId: "workers" })

      expect((await response).status).toBe(200)
    },
  )

  test("failed pending publication is invalid and leaves no invocation residue", async () => {
    let runs = 0
    const world = await pendingAgentWorld({
      "sessions.draw": async () => ({ run: ++runs }),
    })
    let answered = false
    const response = agentRpc(
      world.socketPath,
      world.token,
      "sessions.draw",
      {
        card: { title: "never" },
        invocationId: "failed-startup-draw",
        retainAnswer: true,
      },
    ).finally(() => {
      answered = true
    })

    await world.pendingLookup
    expect(answered).toBe(false)
    world.settle()

    const refused = await response
    expect(refused.status).toBe(400)
    expect(await refused.json()).toEqual({
      error: { message: "The Tend session credential is invalid." },
    })
    expect(runs).toBe(0)
    expect(Object.keys(world.writer.current().invocations)).toEqual([])
    expect(world.writer.current().retainedInvocations).toEqual([])
  })

  test("parallel daemon and SessionHost stop release an admitted pending mutation", async () => {
    let token = ""
    let rejectResult!: (error: Error) => void
    let retirement: Promise<void> | undefined
    const terminal: Terminal = {
      id: "held-start",
      spawn: (launch) => {
        token = launch.env!.TEND_SESSION_TOKEN!
        const result = new Promise<string>((_resolve, reject) => {
          rejectResult = reject
        })
        return {
          result,
          retire: () => {
            retirement ??= Promise.resolve().then(() => {
              rejectResult(new Error("retired during stop"))
            })
            return retirement
          },
        }
      },
      alive: async () => false,
      kill: async () => {},
      attach: () => ({ argv: ["held-start"] }),
    }
    const world = await startSessionDaemon(terminal)
    const spawning = world.sessions
      .verbsFor("workers")
      .spawn({
        displayName: "Held start",
        launch: { executable: "pi" },
      })
      .then(
        () => undefined,
        (error: unknown) => error,
      )
    while (token.length === 0) await Bun.sleep(0)
    const mutation = agentRpc(
      world.socketPath,
      token,
      "sessions.draw",
      { card: { title: "must not run" } },
    )
    await world.pendingLookup

    const stopping = Promise.all([
      world.server.stop(),
      world.sessions.stop(),
    ])
    await mutation.catch(() => undefined)
    await stopping

    expect(await spawning).toEqual(expect.objectContaining({
      message: "retired during stop",
    }))
    expect(world.writer.current().stations[0]!.sessions).toEqual([])
    expect(world.sessions.resolveStartingAgent(token)).toBeUndefined()
  })

  test("parallel stop keeps a committing credential behind durable publication", async () => {
    let token = ""
    let releaseCommit!: () => void
    const commitGate = new Promise<void>((resolve) => {
      releaseCommit = resolve
    })
    let observeCommit!: () => void
    const commitEntered = new Promise<void>((resolve) => {
      observeCommit = resolve
    })
    const terminal: Terminal = {
      id: "commit-held-start",
      spawn: (launch) => {
        token = launch.env!.TEND_SESSION_TOKEN!
        return {
          result: Promise.resolve("terminal-committing"),
          retire: async () => {},
        }
      },
      alive: async () => true,
      kill: async () => {},
      attach: () => ({ argv: ["commit-held-start"] }),
    }
    const world = await startSessionDaemon(terminal, async () => {
      observeCommit()
      await commitGate
    })
    const spawning = world.sessions.verbsFor("workers").spawn({
      displayName: "Committing start",
      launch: { executable: "pi" },
    })
    await commitEntered
    const mutation = agentRpc(
      world.socketPath,
      token,
      "sessions.draw",
      { card: { title: "after commit" } },
    ).then(
      (response) => response,
      (error: unknown) => error,
    )
    await world.pendingLookup

    const stopping = Promise.all([
      world.server.stop(),
      world.sessions.stop(),
    ])

    const startingDuringStop = world.sessions.resolveStartingAgent(token)
    const durableDuringStop = world.sessions.resolveAgent(token)
    releaseCommit()

    const [spawned] = await Promise.all([spawning, mutation])
    await stopping
    expect(startingDuringStop).toBeDefined()
    expect(durableDuringStop).toBeUndefined()
    expect(world.sessions.resolveAgent(token)).toEqual({
      sessionId: spawned.id,
      stationId: "workers",
      callsign: world.writer.current().stations[0]!.sessions[0]!.callsign,
    })
    expect(
      world.writer.current().stations[0]!.sessions[0]!.card.agent,
    ).toEqual({ title: "after commit" })
  })
})

describe("invocation ids", () => {
  test("user retention cannot alias an agent acknowledgement or procedure call", async () => {
    const directory = await mkdtemp(join(tmpdir(), "tend-daemon-caller-key-"))
    const socketPath = join(directory, "tend.sock")
    const writer = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory: directory })
    const token = "0123456789abcdef0123456789abcdef"
    const invocationId = "pi-call"
    const oldAgentKey = `agent:${createHash("sha256").update(token).digest("hex")}:sessions.archive:${invocationId}`
    let reloads = 0
    let archives = 0
    const server = await startDaemonServer({ attachmentBackend: NO_ATTACHMENTS,
      randomId: TEST_IDS,
      clock: testClock({ startsAt: 0 }),
      scope: runtime.scope("services"),
      socketPath,
      writer,
      procedures: {
        "host.reload": async () => ({
          fingerprint: "ready",
          revision: ++reloads,
        }),
        "sessions.archive": async () => ({ archived: ++archives }),
      },
      resolveAgent: (candidate) =>
        candidate === token
          ? { sessionId: "sess-agent", stationId: "workers", callsign: "called-sess-agent" }
          : undefined,
    })
    running.push({ server, writer })
    const agentRpc = (body: Record<string, unknown>) =>
      call(socketPath, "/v1/rpc/sessions.archive", {
        method: "POST",
        headers: {
          authorization: `Bearer ${token}`,
          "content-type": "application/json",
        },
        body: JSON.stringify(body),
      })

    const retained = await rpc(socketPath, "host.reload", {
      invocationId: oldAgentKey,
      retainAnswer: true,
    })
    const acknowledged = await agentRpc({
      invocationId,
      acknowledgeAnswer: true,
    })
    const called = await agentRpc({ invocationId })
    const userReplay = await rpc(socketPath, "host.reload", {
      invocationId: oldAgentKey,
      retainAnswer: true,
    })

    expect(await retained.json()).toEqual({
      fingerprint: "ready",
      revision: 1,
    })
    expect(await acknowledged.json()).toEqual({})
    expect(await called.json()).toEqual({ archived: 1 })
    expect(await userReplay.json()).toEqual({
      fingerprint: "ready",
      revision: 1,
    })
    expect(reloads).toBe(1)
    expect(archives).toBe(1)
    expect(writer.current().retainedInvocations).toEqual([
      userInvocationKey(oldAgentKey),
    ])
    expect(Object.keys(writer.current().invocations)).toEqual([
      userInvocationKey(oldAgentKey),
      agentInvocationKey(token, "sessions.archive", invocationId),
    ])
    expect(Object.keys(writer.current().invocations).join("\n")).not.toContain(token)
  })

  test("an agent replay miss resolves identity immediately before new dispatch", async () => {
    const directory = await mkdtemp(join(tmpdir(), "tend-daemon-agent-order-"))
    const socketPath = join(directory, "tend.sock")
    const backingWriter = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory: directory })
    const events: string[] = []
    const writer: StateWriter = {
      ...backingWriter,
      current: () => {
        events.push("replay lookup")
        return backingWriter.current()
      },
    }
    const token = "0123456789abcdef0123456789abcdef"
    const server = await startDaemonServer({ attachmentBackend: NO_ATTACHMENTS,
      randomId: TEST_IDS,
      clock: testClock({ startsAt: 0 }),
      scope: runtime.scope("services"),
      socketPath,
      writer,
      procedures: {},
      resolveAgent: (candidate) => {
        if (candidate !== token) return undefined
        events.push("identity read")
        queueMicrotask(() => events.push("queued ownership change"))
        return { sessionId: "sess-agent", stationId: "workers", callsign: "called-sess-agent" }
      },
      resolveProcedure: (name) =>
        name === "actions.workers.work"
          ? (events.push("procedure dispatch"),
            async () => ({ accepted: true }))
          : undefined,
    })
    running.push({ server, writer })
    events.length = 0

    const response = await call(
      socketPath,
      "/v1/rpc/actions.workers.work",
      {
        method: "POST",
        headers: {
          authorization: `Bearer ${token}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({ invocationId: "agent-order" }),
      },
    )

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ accepted: true })
    expect(events.slice(0, 4)).toEqual([
      "replay lookup",
      "identity read",
      "procedure dispatch",
      "queued ownership change",
    ])
  })

  test("host.reload replays its exact stored receipt without activating again", async () => {
    let activations = 0
    const { socketPath } = await startTestDaemon({
      "host.reload": async () => {
        activations += 1
        return { fingerprint: "accepted-pair", revision: 7 }
      },
    })

    const first = await rpc(socketPath, "host.reload", {
      stationId: "workers",
      invocationId: "reload-1",
    })
    const replay = await rpc(socketPath, "host.reload", {
      stationId: "workers",
      invocationId: "reload-1",
    })

    expect(await first.json()).toEqual({
      fingerprint: "accepted-pair",
      revision: 7,
    })
    expect(await replay.json()).toEqual({
      fingerprint: "accepted-pair",
      revision: 7,
    })
    expect(activations).toBe(1)
  })

  test("host.reload replays a stored refusal without entering the host again", async () => {
    let activations = 0
    const { socketPath, writer } = await startTestDaemon({
      "host.reload": async () => {
        activations += 1
        throw new Error("There is no passing version ready.")
      },
    })

    const first = await rpc(socketPath, "host.reload", {
      stationId: "workers",
      invocationId: "reload-refused",
      retainAnswer: true,
    })
    const replay = await rpc(socketPath, "host.reload", {
      stationId: "workers",
      invocationId: "reload-refused",
      retainAnswer: true,
    })

    expect(first.status).toBe(400)
    expect(replay.status).toBe(400)
    expect((await replay.json()).error.message).toBe(
      "There is no passing version ready.",
    )
    expect(activations).toBe(1)
    expect(
      writer.current().invocations[userInvocationKey("reload-refused")],
    ).toEqual({
      outcome: "error",
      message: "There is no passing version ready.",
    })
    expect(writer.current().retainedInvocations).toEqual([
      userInvocationKey("reload-refused"),
    ])

    const acknowledged = await rpc(socketPath, "host.reload", {
      invocationId: "reload-refused",
      acknowledgeAnswer: true,
    })
    expect(acknowledged.status).toBe(400)
    expect((await acknowledged.json()).error.message).toBe(
      "There is no passing version ready.",
    )
    expect(writer.current().retainedInvocations).toEqual([])
  })

  test("a repeated invocation id answers the stored result without re-running", async () => {
    let runs = 0
    const { socketPath } = await startTestDaemon({
      "sessions.spawn": async () => {
        runs += 1
        return { id: `sess-${runs}` }
      },
    })
    const first = await rpc(socketPath, "sessions.spawn", {
      invocationId: "inv-1",
    })
    const second = await rpc(socketPath, "sessions.spawn", {
      invocationId: "inv-1",
    })
    expect(await first.json()).toEqual({ id: "sess-1" })
    expect(await second.json()).toEqual({ id: "sess-1" })
    expect(runs).toBe(1)
  })

  test("errors replay like results", async () => {
    let runs = 0
    const { socketPath } = await startTestDaemon({
      failing: async () => {
        runs += 1
        throw new Error("The PR does not exist.")
      },
    })
    const first = await rpc(socketPath, "failing", { invocationId: "inv-2" })
    const second = await rpc(socketPath, "failing", { invocationId: "inv-2" })
    expect(first.status).toBe(400)
    expect(second.status).toBe(400)
    expect((await second.json()).error.message).toBe("The PR does not exist.")
    expect(runs).toBe(1)
  })

  test("a refusal that asks for a retry keeps nothing under its invocation id: the same id runs again and keeps the answer it then gets", async () => {
    let runs = 0
    const { socketPath, writer } = await startTestDaemon({
      "actions.prs.report": async () => {
        runs += 1
        if (runs === 1) throw new CapabilitiesUnsettled()
        return { accepted: true }
      },
    })
    const first = await rpc(socketPath, "actions.prs.report", { invocationId: "inv-unsettled" })
    expect(first.status).toBe(400)
    expect((await first.json()).error).toEqual({ code: "capabilities-unsettled", message: new CapabilitiesUnsettled().message })
    expect(writer.current().invocations[userInvocationKey("inv-unsettled")]).toBeUndefined()
    const second = await rpc(socketPath, "actions.prs.report", { invocationId: "inv-unsettled" })
    expect(await second.json()).toEqual({ accepted: true })
    const third = await rpc(socketPath, "actions.prs.report", { invocationId: "inv-unsettled" })
    expect(await third.json()).toEqual({ accepted: true })
    expect(runs).toBe(2)
  })

  test("a duplicate arriving mid-run waits for the first answer", async () => {
    let release: (() => void) | undefined
    let runs = 0
    const { socketPath } = await startTestDaemon({
      slow: async () => {
        runs += 1
        await new Promise<void>((resolve) => {
          release = resolve
        })
        return { done: true }
      },
    })
    const first = rpc(socketPath, "slow", { invocationId: "inv-3" })
    await new Promise((resolve) => setTimeout(resolve, 50))
    const second = rpc(socketPath, "slow", { invocationId: "inv-3" })
    await new Promise((resolve) => setTimeout(resolve, 50))
    release?.()
    const answers = await Promise.all([first, second])
    expect(await answers[0].json()).toEqual({ done: true })
    expect(await answers[1].json()).toEqual({ done: true })
    expect(runs).toBe(1)
  })

  test("a duplicate retain request leases the answer it joined in flight", async () => {
    let release!: () => void
    let entered!: () => void
    const procedureEntered = new Promise<void>((resolve) => {
      entered = resolve
    })
    const procedureRelease = new Promise<void>((resolve) => {
      release = resolve
    })
    let runs = 0
    const { socketPath, writer } = await startTestDaemon({
      slow: async () => {
        runs += 1
        entered()
        await procedureRelease
        return { done: true }
      },
    })
    const first = rpc(socketPath, "slow", { invocationId: "in-flight-retain" })
    await procedureEntered
    const retained = rpc(socketPath, "slow", {
      invocationId: "in-flight-retain",
      retainAnswer: true,
    })
    await Bun.sleep(10)
    release()

    expect(await (await first).json()).toEqual({ done: true })
    expect(await (await retained).json()).toEqual({ done: true })
    expect(runs).toBe(1)
    expect(writer.current().retainedInvocations).toEqual([
      userInvocationKey("in-flight-retain"),
    ])
  })

  test("retaining a stored answer restores that exact answer if pruning wins the queue", async () => {
    const answer: StoredInvocationAnswer = {
      outcome: "result",
      result: { fingerprint: "ready-v1", revision: 4 },
    }
    let current: StateDocument = {
      ...emptyStateDocument(),
      invocations: Object.assign(Object.create(null), {
        [userInvocationKey("retain-race")]: answer,
      }) as Record<string, StoredInvocationAnswer>,
    }
    let pruneBeforeNextConditionalWrite = true
    const directory = await mkdtemp(join(tmpdir(), "tend-daemon-retain-race-"))
    const apply = (
      update: (document: StateDocument) => StateDocument | undefined,
    ): StateDocument => {
      const nextRevision = current.revision + 1
      const updated = update(current)
      if (updated !== undefined) {
        current = { ...updated, revision: nextRevision }
      }
      return current
    }
    const writer: StateWriter = {
      files: sessionFilesIn(directory, { warn: () => {} }, NODE_SESSION_DISK),
      current: () => current,
      change: async (update) => apply((document) => update(document)?.document),
      write: async (update) => apply(update),
      writeIfChanged: async (update) => {
        if (pruneBeforeNextConditionalWrite) {
          pruneBeforeNextConditionalWrite = false
          current = {
            ...current,
            invocations: Object.create(null) as Record<
              string,
              StoredInvocationAnswer
            >,
          }
        }
        return apply(update)
      },
      subscribe: () => () => {},
      close: async () => {},
    }
    const socketPath = join(directory, "tend.sock")
    const server = await startDaemonServer({ attachmentBackend: NO_ATTACHMENTS,
      randomId: TEST_IDS,
      clock: testClock({ startsAt: 0 }),
      scope: runtime.scope("services"),
      socketPath,
      writer,
      procedures: { echo: async () => ({ wrong: true }) },
    })
    running.push({ server, writer })

    const response = await rpc(socketPath, "echo", {
      invocationId: "retain-race",
      retainAnswer: true,
    })

    expect(await response.json()).toEqual(answer.result)
    expect(current.invocations[userInvocationKey("retain-race")]).toEqual(answer)
    expect(current.retainedInvocations).toEqual([
      userInvocationKey("retain-race"),
    ])
  })

  test("stored answers survive into the state document", async () => {
    const { socketPath, writer } = await startTestDaemon({
      remembered: async () => ({ ok: true }),
    })
    await rpc(socketPath, "remembered", { invocationId: "inv-4" })
    expect(writer.current().invocations[userInvocationKey("inv-4")]).toEqual({
      outcome: "result",
      result: { ok: true },
    })
    expect(Object.getPrototypeOf(writer.current().invocations)).toBeNull()
  })

  test.each(["toString", "constructor", "__proto__"])(
    "prototype-named invocation id %s executes once and replays exactly",
    async (invocationId) => {
      let runs = 0
      const { socketPath, writer } = await startTestDaemon({
        echo: async () => ({ run: ++runs }),
      })
      const first = await rpc(socketPath, "echo", { invocationId })
      const replay = await rpc(socketPath, "echo", { invocationId })

      expect(await first.json()).toEqual({ run: 1 })
      expect(await replay.json()).toEqual({ run: 1 })
      expect(runs).toBe(1)
      expect(
        Object.hasOwn(writer.current().invocations, userInvocationKey(invocationId)),
      ).toBe(true)
      expect(Object.getPrototypeOf(writer.current().invocations)).toBeNull()
    },
  )

  test.each(["toString", "constructor", "__proto__"])(
    "user and agent callers keep the same prototype-named id %s disjoint",
    async (invocationId) => {
      const directory = await mkdtemp(join(tmpdir(), "tend-daemon-prototype-agent-"))
      const socketPath = join(directory, "tend.sock")
      const writer = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory: directory })
      const token = "abcdef0123456789abcdef0123456789"
      let runs = 0
      const server = await startDaemonServer({ attachmentBackend: NO_ATTACHMENTS,
        randomId: TEST_IDS,
        clock: testClock({ startsAt: 0 }),
        scope: runtime.scope("services"),
        socketPath,
        writer,
        procedures: {
          "sessions.archive": async () => ({ run: ++runs }),
        },
        resolveAgent: (candidate) =>
          candidate === token
            ? { sessionId: "sess-agent", stationId: "workers", callsign: "called-sess-agent" }
            : undefined,
      })
      running.push({ server, writer })
      const asAgent = () =>
        call(socketPath, "/v1/rpc/sessions.archive", {
          method: "POST",
          headers: {
            authorization: `Bearer ${token}`,
            "content-type": "application/json",
          },
          body: JSON.stringify({ invocationId }),
        })

      expect(await (await rpc(socketPath, "sessions.archive", { invocationId })).json()).toEqual({ run: 1 })
      expect(await (await asAgent()).json()).toEqual({ run: 2 })
      expect(await (await asAgent()).json()).toEqual({ run: 2 })
      expect(runs).toBe(2)
      expect(Object.keys(writer.current().invocations)).toEqual([
        userInvocationKey(invocationId),
        agentInvocationKey(token, "sessions.archive", invocationId),
      ])
      expect(Object.getPrototypeOf(writer.current().invocations)).toBeNull()
    },
  )

  test("the invocation id stays out of input and reaches routing as a stable identity", async () => {
    let seen: unknown
    let execution: ProcedureExecutionContext | undefined
    const { socketPath } = await startTestDaemon({
      observe: async (input, station) => {
        seen = input
        execution = station
        return {}
      },
    })
    await rpc(socketPath, "observe", { invocationId: "inv-5", url: "u" })
    expect(seen).toEqual({ url: "u" })
    expect(execution?.invocationId).toBe(userInvocationKey("inv-5"))
    expect(execution?.retainedInvocationId).toBeUndefined()
    expect(execution?.caller).toBeUndefined()
  })

  test("replay-control fields never reach the procedure's input", async () => {
    let seen: unknown
    let execution: ProcedureExecutionContext | undefined
    const { socketPath } = await startTestDaemon({
      observe: async (input, station) => {
        seen = input
        execution = station
        return { ok: true }
      },
    })
    await rpc(socketPath, "observe", {
      invocationId: "retained-input",
      retainAnswer: true,
      url: "u",
    })
    expect(seen).toEqual({ url: "u" })
    expect(execution?.invocationId).toBe(userInvocationKey("retained-input"))
    expect(execution?.retainedInvocationId).toBe(
      userInvocationKey("retained-input"),
    )
    expect(execution?.caller).toBeUndefined()
  })

  test("a call without replay metadata gets no invocation identity", async () => {
    let execution: ProcedureExecutionContext | undefined
    const { socketPath } = await startTestDaemon({
      observe: async (_input, station) => {
        execution = station
        return {}
      },
    })

    await rpc(socketPath, "observe", { url: "u" })

    expect(execution?.invocationId).toBeUndefined()
    expect(execution?.retainedInvocationId).toBeUndefined()
    expect(execution?.caller).toBeUndefined()
    expect(execution?.signal).toBeInstanceOf(AbortSignal)
  })
})

describe("when the answer cannot be stored", () => {
  test("a completed answer stays ambiguous until a later replay stores it", async () => {
    const directory = await mkdtemp(join(tmpdir(), "tend-daemon-flaky-store-"))
    const socketPath = join(directory, "tend.sock")
    const backingWriter = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory: directory })
    let stores = 0
    const store = <Result>(persist: () => Promise<Result>): Promise<Result> => {
      stores += 1
      return stores === 1
        ? Promise.reject(new Error("transient state-store failure"))
        : persist()
    }
    const writer: StateWriter = {
      ...backingWriter,
      write: (update, beforePublish) =>
        store(() => backingWriter.write(update, beforePublish)),
      writeIfChanged: (update, beforePublish) =>
        store(() => backingWriter.writeIfChanged(update, beforePublish)),
    }
    let runs = 0
    const server = await startDaemonServer({ attachmentBackend: NO_ATTACHMENTS,
      randomId: TEST_IDS,
      clock: testClock({ startsAt: 0 }),
      scope: runtime.scope("services"),
      socketPath,
      writer,
      procedures: {
        fine: async () => {
          runs += 1
          await backingWriter.write((document) => ({
            ...document,
            stations: [
              {
                id: "committed-reload",
                title: "Committed reload",
                updatedRevision: 0,
                draw: null,
                view: null,
                conditions: [],
                sessions: [],
              },
            ],
          }))
          return { ok: true }
        },
      },
    })
    running.push({ server, writer })

    const first = await rpc(socketPath, "fine", { invocationId: "inv-9" })
    const replay = await rpc(socketPath, "fine", { invocationId: "inv-9" })

    expect(first.status).toBe(500)
    expect(writer.current().stations[0]?.id).toBe("committed-reload")
    expect(await replay.json()).toEqual({ ok: true })
    expect(runs).toBe(1)
    expect(writer.current().invocations[userInvocationKey("inv-9")]).toEqual({
      outcome: "result",
      result: { ok: true },
    })
  })

  test("a retained reload commits its exact receipt with the activated pair across replacement and pruning", async () => {
    const root = await realpath(
      await mkdtemp(join(tmpdir(), "tend-daemon-reload-atomic-")),
    )
    const stationsRoot = join(root, "stations")
    const stateDirectory = join(root, "state")
    const socketPath = join(root, "tend.sock")
    const stationDirectory = join(stationsRoot, "workers")
    const invocationId = "__proto__"
    await mkdir(stationDirectory, { recursive: true })

    const stationSource = (title: string) => `
      import { defineStation, local, type Terminal } from "tend"
      const terminal: Terminal = {
        id: "fake",
        spawn: () => ({ result: Promise.resolve("t-1"), retire: async () => {} }),
        alive: async () => true,
        kill: async () => {},
        attach: () => ({ argv: ["fake"] }),
      }
      export default defineStation({ starterBoard: "blank", childRoles: [],
        id: "workers",
        title: ${JSON.stringify(title)},
        machine: local({ terminal }),
      })
    `

    type RealWorld = {
      writer: StateWriter
      host: StationHost
      sessions: SessionHost
      server: DaemonServer
    }
    const worlds: RealWorld[] = []
    let procedureEntries = 0
    let successfulReloads = 0

    const openWorld = async (writer: StateWriter): Promise<RealWorld> => {
      const hosting = await bootTestHosting({ runtime, stationsRoot, stateDirectory, socketPath, writer })
      const { sessions, host } = hosting
      await host.tick()
      const procedures = testProcedures(hosting, {
        reloadStation: async (
          stationId,
          expectedFingerprint,
          retainedInvocationId,
        ) => {
          procedureEntries += 1
          const receipt = await host.reload(
            stationId,
            expectedFingerprint,
            retainedInvocationId,
          )
          successfulReloads += 1
          return receipt
        },
      })
      procedures.noise = async (input) => input
      const server = await startDaemonServer({ attachmentBackend: NO_ATTACHMENTS,
        randomId: TEST_IDS,
        clock: testClock({ startsAt: 0 }),
        scope: runtime.scope("services"),
        socketPath,
        writer,
        procedures,
        views: host.views,
      })
      const world = { writer, host, sessions, server }
      worlds.push(world)
      return world
    }

    const closeWorld = async (world: RealWorld): Promise<void> => {
      const at = worlds.indexOf(world)
      if (at !== -1) worlds.splice(at, 1)
      await world.server.stop()
      await world.host.stop()
      await world.sessions.stop()
      await world.writer.close()
    }

    try {
      await writeFile(
        join(stationDirectory, "tend.station.ts"),
        stationSource("Workers one"),
      )
      const backingWriter = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory })
      let reloadCommitted = false
      let postCommitStoreAttempts = 0
      const firstWriter: StateWriter = {
        ...backingWriter,
        writeIfChanged: (update, beforePublish) => {
          if (reloadCommitted) {
            postCommitStoreAttempts += 1
            return Promise.reject(
              new Error("the atomic reload must not attempt a later store"),
            )
          }
          let activatesVersionTwo = false
          return backingWriter.writeIfChanged(
            (document) => {
              const updated = update(document)
              activatesVersionTwo =
                updated?.stations.some(
                  (station) =>
                    station.id === "workers" &&
                    station.title === "Workers two",
                ) === true
              return updated
            },
            () => {
              beforePublish?.()
              if (activatesVersionTwo) reloadCommitted = true
            },
          )
        },
      }
      const firstWorld = await openWorld(firstWriter)

      await writeFile(
        join(stationDirectory, "tend.station.ts"),
        stationSource("Workers two"),
      )
      await firstWorld.host.tick()
      const pendingFingerprint = (await testFingerprinter(runtime)(stationDirectory)).whole
      const revisionBeforeReload = firstWriter.current().revision
      const publishedRevisions: number[] = []
      const unsubscribe = firstWriter.subscribe((document) => {
        publishedRevisions.push(document.revision)
      })
      const first = await rpc(socketPath, "host.reload", {
        stationId: "workers",
        expectedFingerprint: pendingFingerprint,
        invocationId,
        retainAnswer: true,
      })
      unsubscribe()
      const firstBody = first.status === 200 ? await first.json() : null
      const committed = firstWriter.current()
      const expectedReceipt = {
        fingerprint: pendingFingerprint,
        revision: revisionBeforeReload + 1,
      }

      await closeWorld(firstWorld)
      await writeFile(
        join(stationDirectory, "tend.station.ts"),
        stationSource("Workers three"),
      )
      const replacementWriter = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory })
      const replacement = await openWorld(replacementWriter)
      expect(replacementWriter.current().stations[0]?.title).toBe(
        "Workers two",
      )
      await holdingAnswers(replacementWriter, "reload-noise", 512)
      const noise = await rpc(socketPath, "noise", {
        invocationId: "reload-noise-512",
        index: 512,
      })
      expect(noise.status).toBe(200)
      expect(Object.keys(replacementWriter.current().invocations)).not.toContain(userInvocationKey("reload-noise-0"))
      const replay = await rpc(socketPath, "host.reload", {
        stationId: "workers",
        expectedFingerprint: pendingFingerprint,
        invocationId,
        retainAnswer: true,
      })
      const replayBody = await replay.json()

      expect(first.status).toBe(200)
      expect(firstBody).toEqual(expectedReceipt)
      expect(committed.revision).toBe(expectedReceipt.revision)
      expect(publishedRevisions).toEqual([expectedReceipt.revision])
      expect(committed.invocations[userInvocationKey(invocationId)]).toEqual({
        outcome: "result",
        result: expectedReceipt,
      })
      expect(committed.retainedInvocations).toContain(
        userInvocationKey(invocationId),
      )
      expect(reloadCommitted).toBe(true)
      expect(postCommitStoreAttempts).toBe(0)
      expect(replay.status).toBe(200)
      expect(replayBody).toEqual(expectedReceipt)
      expect(
        replacementWriter.current().invocations[userInvocationKey(invocationId)],
      ).toEqual({
        outcome: "result",
        result: expectedReceipt,
      })
      expect(replacementWriter.current().retainedInvocations).toContain(
        userInvocationKey(invocationId),
      )
      expect(procedureEntries).toBe(1)
      expect(successfulReloads).toBe(1)

      await closeWorld(replacement)
    } finally {
      for (const world of worlds.splice(0).reverse()) {
        await world.server.stop()
        await world.host.stop()
        await world.sessions.stop()
        await world.writer.close()
      }
    }
  }, 30_000)
})

describe("the invocation store's bound", () => {
  test("the newest answers stay, the oldest go — the document never grows without end", async () => {
    const { socketPath, writer } = await startTestDaemon({
      echo: async (input) => input,
    })
    await holdingAnswers(writer, "inv", 511)
    expect(Object.keys(writer.current().invocations)).toHaveLength(511)
    for (let index = 511; index < 520; index += 1) {
      await rpc(socketPath, "echo", { invocationId: `inv-${index}`, index })
    }
    const stored = Object.keys(writer.current().invocations)
    expect(stored.length).toBe(512)
    expect(stored).toEqual(Array.from({ length: 512 }, (_, index) => userInvocationKey(`inv-${index + 8}`)))
    expect(stored).not.toContain(userInvocationKey("inv-0"))
    expect(stored).toContain(userInvocationKey("inv-519"))
    const replay = await rpc(socketPath, "echo", {
      invocationId: "inv-519",
      index: -1,
    })
    expect(await replay.json()).toEqual({ index: 519 })
  }, 30_000)

  test("a retained answer survives ordinary pruning until acknowledgement", async () => {
    let runs = 0
    const { socketPath, writer } = await startTestDaemon({
      echo: async (input) => {
        runs += 1
        return input
      },
    })
    const retained = await rpc(socketPath, "echo", {
      invocationId: "reload-retained",
      retainAnswer: true,
      fingerprint: "ready-v1",
    })
    expect(await retained.json()).toEqual({ fingerprint: "ready-v1" })
    await holdingAnswers(writer, "noise", 511)
    for (let index = 511; index < 520; index += 1) {
      await rpc(socketPath, "echo", { invocationId: `noise-${index}`, index })
    }
    expect(Object.keys(writer.current().invocations)).not.toContain(userInvocationKey("noise-0"))

    expect(writer.current().retainedInvocations).toEqual([
      userInvocationKey("reload-retained"),
    ])
    expect(
      writer.current().invocations[userInvocationKey("reload-retained")],
    ).toEqual({
      outcome: "result",
      result: { fingerprint: "ready-v1" },
    })
    const replay = await rpc(socketPath, "echo", {
      invocationId: "reload-retained",
      retainAnswer: true,
      fingerprint: "wrong",
    })
    expect(await replay.json()).toEqual({ fingerprint: "ready-v1" })

    const acknowledged = await rpc(socketPath, "echo", {
      invocationId: "reload-retained",
      acknowledgeAnswer: true,
      fingerprint: "wrong",
    })
    expect(await acknowledged.json()).toEqual({ fingerprint: "ready-v1" })
    expect(writer.current().retainedInvocations).toEqual([])
    expect(runs).toBe(10)
  }, 30_000)

  test("a retained answer replays after daemon restart without re-running", async () => {
    const directory = await mkdtemp(join(tmpdir(), "tend-daemon-restart-"))
    const socketPath = join(directory, "tend.sock")
    const firstWriter = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory: directory })
    let runs = 0
    const procedure = async () => {
      runs += 1
      return { fingerprint: "ready-v1", revision: 4 }
    }
    const firstServer = await startDaemonServer({ attachmentBackend: NO_ATTACHMENTS,
      randomId: TEST_IDS,
      clock: testClock({ startsAt: 0 }),
      scope: runtime.scope("services"),
      socketPath,
      writer: firstWriter,
      procedures: { "host.reload": procedure },
    })
    const first = await rpc(socketPath, "host.reload", {
      stationId: "workers",
      invocationId: "reload-restart",
      retainAnswer: true,
    })
    expect(first.status).toBe(200)
    await firstServer.stop()
    await firstWriter.close()

    const secondWriter = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory: directory })
    const secondServer = await startDaemonServer({ attachmentBackend: NO_ATTACHMENTS,
      randomId: TEST_IDS,
      clock: testClock({ startsAt: 0 }),
      scope: runtime.scope("services"),
      socketPath,
      writer: secondWriter,
      procedures: { "host.reload": procedure },
    })
    running.push({ server: secondServer, writer: secondWriter })
    const replay = await rpc(socketPath, "host.reload", {
      stationId: "workers",
      invocationId: "reload-restart",
      retainAnswer: true,
    })

    expect(await replay.json()).toEqual({ fingerprint: "ready-v1", revision: 4 })
    expect(runs).toBe(1)
    expect(secondWriter.current().retainedInvocations).toEqual([
      userInvocationKey("reload-restart"),
    ])
  })
})

describe("invocation replay-control validation", () => {
  test.each([
    { invocationId: "inv", retainAnswer: false },
    { invocationId: "inv", acknowledgeAnswer: false },
    { invocationId: "inv", retainAnswer: true, acknowledgeAnswer: true },
    { retainAnswer: true },
    { acknowledgeAnswer: true },
  ])("refuses malformed replay control %#", async (body) => {
    let runs = 0
    const { socketPath } = await startTestDaemon({
      noop: async () => {
        runs += 1
        return {}
      },
    })
    const response = await rpc(socketPath, "noop", body)
    expect(response.status).toBe(400)
    expect(runs).toBe(0)
  })
})

describe("everything else", () => {
  test("an unknown route is 404", async () => {
    const { socketPath } = await startTestDaemon()
    const response = await call(socketPath, "/v1/mystery")
    expect(response.status).toBe(404)
  })
})


const fireHeartbeat = async (clock: TestClock) => {
  if (!(await clock.next())) throw new Error("No heartbeat is armed.")
}

const proxyResponse = (server: DaemonServer) => {
  const path = "/v1/sessions/remote/conversation/stream"
  return server.arm.wire(new Request(`http://tend.local${path}`), path,
    { deviceId: "test-phone", name: "Test" })
}

test("forwarded conversation server stop joins the remote reader and releases its lock", async () => {
  const release = Promise.withResolvers<void>()
  let cancellations = 0
  const source = new ReadableStream<Uint8Array>({
    async cancel() { cancellations++; await release.promise },
  })
  const client = createDaemonChannelClient({ now: testClock({ startsAt: 0 }).now, timers: testClock({ startsAt: 0 }).timers,
    socketPath: "/tmp/forwarded-conversation.sock",
    machineId: "brian@dev.internal",
    fetch: async () => new Response(source, {
      headers: { "content-type": "application/x-ndjson" },
    }),
  })
  const { server } = await startTestDaemon({}, undefined, {}, undefined, {
    conversationStreamProxy: (sessionId, scope) => client.openConversationStream(sessionId, scope),
  })
  const reader = (await proxyResponse(server)).body!.getReader()
  const reading = reader.read()
  let finished = false
  const stopping = server.stop().then(() => { finished = true })
  try {
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(cancellations).toBe(1)
    expect(finished).toBe(false)
    expect(source.locked).toBe(true)
    release.resolve()
    await stopping
    await expect(reading).resolves.toEqual({ value: undefined, done: true })
    expect(source.locked).toBe(false)
  } finally {
    release.resolve()
    await stopping
    await reader.cancel()
    await reading
    reader.releaseLock()
  }
})

test("forwarded conversation server stop aborts pending headers and joins the late body", async () => {
  const entered = Promise.withResolvers<void>()
  const headers = Promise.withResolvers<Response>()
  const release = Promise.withResolvers<void>()
  let signal!: AbortSignal
  let cancellations = 0
  const source = new ReadableStream<Uint8Array>({
    async cancel() { cancellations++; await release.promise },
  })
  const remoteResponse = new Response(source, {
    headers: { "content-type": "application/x-ndjson" },
  })
  const client = createDaemonChannelClient({ now: testClock({ startsAt: 0 }).now, timers: testClock({ startsAt: 0 }).timers,
    socketPath: "/tmp/forwarded-conversation.sock",
    machineId: "brian@dev.internal",
    fetch: async (_url, init) => {
      signal = init!.signal!
      entered.resolve()
      return headers.promise
    },
  })
  const { server } = await startTestDaemon({}, undefined, {}, undefined, {
    conversationStreamProxy: (sessionId, scope) => client.openConversationStream(sessionId, scope),
  })
  let published = false
  const response = proxyResponse(server).then(value => { published = true; return value })
  await entered.promise
  let finished = false
  const stopping = server.stop().then(() => { finished = true })
  try {
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(signal.aborted).toBe(true)
    expect(finished).toBe(false)
    headers.resolve(remoteResponse)
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(cancellations).toBe(1)
    expect(published).toBe(false)
    expect(finished).toBe(false)
    release.resolve()
    await stopping
    expect((await response).status).toBe(500)
    expect(source.locked).toBe(false)
  } finally {
    headers.resolve(remoteResponse)
    release.resolve()
    await stopping
    await response
  }
})

test("cancelling a kept-alive stream clears its timer immediately and joins the source reader", async () => {
  const heartbeat = testClock({ startsAt: 0 })
  const release = Promise.withResolvers<void>()
  let cancelled: unknown
  const reason = new Error("consumer left")
  const source = new ReadableStream<Uint8Array>({
    start(controller) { controller.enqueue(new TextEncoder().encode("first\n")) },
    async cancel(why) { cancelled = why; await release.promise },
  })
  const { server } = await startTestDaemon({}, undefined, {}, undefined, {
    conversationStreamProxy: async () => source,
    clock: heartbeat,
  })
  const reader = (await proxyResponse(server)).body!.getReader()
  try {
    await reader.read()
    expect(heartbeat.armed()).toBe(1)
    let finished = false
    const cancelling = reader.cancel(reason).then(() => { finished = true })
    expect(heartbeat.armed()).toBe(0)
    await Promise.resolve()
    expect(cancelled).toBe(reason)
    expect(finished).toBe(false)
    release.resolve()
    await cancelling
    expect(source.locked).toBe(false)
  } finally {
    release.resolve()
    await reader.cancel()
  }
})

test("a kept-alive source error clears the heartbeat and preserves its error", async () => {
  const heartbeat = testClock({ startsAt: 0 })
  let upstream!: ReadableStreamDefaultController<Uint8Array>
  const source = new ReadableStream<Uint8Array>({ start(controller) { upstream = controller } })
  const { server } = await startTestDaemon({}, undefined, {}, undefined, {
    conversationStreamProxy: async () => source,
    clock: heartbeat,
  })
  const reader = (await proxyResponse(server)).body!.getReader()
  const failure = new Error("remote read failed")
  try {
    const read = reader.read()
    upstream.error(failure)
    await expect(read).rejects.toBe(failure)
    expect(heartbeat.armed()).toBe(0)
    await Promise.resolve()
    expect(source.locked).toBe(false)
  } finally {
    reader.releaseLock()
  }
})

test("server stop closes kept-alive gateway streams and joins asynchronous source cancellation", async () => {
  const heartbeat = testClock({ startsAt: 0 })
  const release = Promise.withResolvers<void>()
  let cancelled = false
  const source = new ReadableStream<Uint8Array>({
    async cancel() { cancelled = true; await release.promise },
  })
  const { server } = await startTestDaemon({}, undefined, {}, undefined, {
    conversationStreamProxy: async () => source,
    clock: heartbeat,
  })
  const reader = (await proxyResponse(server)).body!.getReader()
  try {
    const pending = reader.read()
    let finished = false
    const stopping = server.stop().then(() => { finished = true })
    expect(heartbeat.armed()).toBe(0)
    expect(cancelled).toBe(true)
    await expect(pending).resolves.toEqual({ value: undefined, done: true })
    expect(finished).toBe(false)
    release.resolve()
    await stopping
    expect(source.locked).toBe(false)
  } finally {
    release.resolve()
    await reader.cancel()
  }
})

test("server stop joins a late proxy acquisition without publishing a stream", async () => {
  const heartbeat = testClock({ startsAt: 0 })
  const acquired = Promise.withResolvers<ReadableStream<Uint8Array>>()
  const entered = Promise.withResolvers<void>()
  const cancelled = Promise.withResolvers<void>()
  const release = Promise.withResolvers<void>()
  let opens = 0
  const source = new ReadableStream<Uint8Array>({
    async cancel() { cancelled.resolve(); await release.promise },
  })
  const { server } = await startTestDaemon({}, undefined, {}, undefined, {
    conversationStreamProxy: async () => { opens += 1; entered.resolve(); return acquired.promise },
    clock: heartbeat,
  })
  try {
    const response = proxyResponse(server)
    await entered.promise
    let finished = false
    const stopping = server.stop().then(() => { finished = true })
    await Promise.resolve()
    expect(finished).toBe(false)
    acquired.resolve(source)
    await cancelled.promise
    expect(heartbeat.armed()).toBe(0)
    expect(finished).toBe(false)
    release.resolve()
    await stopping
    expect((await response).status).toBe(500)
    expect((await proxyResponse(server)).status).toBe(500)
    expect(opens).toBe(1)
    expect(source.locked).toBe(false)
  } finally {
    acquired.resolve(source)
    release.resolve()
  }
})

test("server stop removes the board subscription and heartbeat on both arms", async () => {
  const heartbeat = testClock({ startsAt: 0 })
  const listeners = new Set<unknown>()
  let unsubscribeCalls = 0
  const source: SnapshotSource = {
    current: () => ({ revision: 0, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [], stations: [] }),
    subscribe(listener) { listeners.add(listener); return () => { unsubscribeCalls += 1; listeners.delete(listener) } },
  }
  const { server, socketPath } = await startTestDaemon({}, source, {}, undefined, { clock: heartbeat })
  const desktop = await readStreamLinesKeepOpen(await call(socketPath, "/v1/board/stream"), 3)
  const phone = await readStreamLinesKeepOpen(await server.arm.wire(
    new Request("http://tend.local/v1/board/stream"), "/v1/board/stream",
    { deviceId: "phone", name: "Test" },
  ), 3)
  try {
    expect(listeners.size).toBe(2)
    expect(heartbeat.armed()).toBe(2)
    const stopping = server.stop()
    expect(heartbeat.armed()).toBe(0)
    expect(listeners.size).toBe(0)
    await stopping
    expect(unsubscribeCalls).toBe(2)
  } finally {
    await Promise.allSettled([desktop.cancel(), phone.cancel()])
  }
})

const agentToolFeedWorld = async (agentBridgeClosed: (child: { sessionId: string; token: string }) => void = () => {}) => {
  const token = "0123456789abcdef0123456789abcdef"
  const clock = testClock({ startsAt: 0 })
  let current = { revision: 7, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [], stations: [
    { id: "workers", sessions: [], draw: { note: "one" }, actions: [{ name: "ask" }], actionsFingerprint: "workers-a", frame: null, view: null },
    { id: "prs", sessions: [], draw: null, actions: [{ name: "refresh" }], actionsFingerprint: "prs-a", frame: null, view: null },
  ] } as unknown as ReturnType<SnapshotSource["current"]>
  const snapshotListeners = new Set<(snapshot: typeof current) => void>()
  const toolListeners = new Set<() => void>()
  const inputs = new Map([["sess-own", "grants-1"]])
  let tools: unknown[] = [{ name: "sessions.send", input: { type: "object" } }]
  let reads = 0
  const source: SnapshotSource = {
    current: () => current,
    subscribe(listener) { snapshotListeners.add(listener); return () => { snapshotListeners.delete(listener) } },
  }
  const { server, socketPath } = await startTestDaemon({ tools: async () => { reads += 1; return { tools } } }, source, {
    resolveAgent: (presented) => presented === token ? { sessionId: "sess-own", stationId: "workers", callsign: "brisk-otter" } : undefined,
  }, undefined, {
    clock,
    subscribeToolChanges(listener) { toolListeners.add(listener); return () => { toolListeners.delete(listener) } },
    agentToolInputs: agentToolInputsOf({ surfaceOf: (sessionId) => inputs.get(sessionId), actionToolsRevision: () => "local", snapshots: source }),
    agentBridgeClosed,
  })
  const changes = await readStreamLinesKeepOpen(await call(socketPath, "/v1/board/changes", { headers: { authorization: `Bearer ${token}` } }), 3)
  const settle = async () => { for (let turn = 0; turn < 20; turn += 1) await new Promise((resolve) => setImmediate(resolve)) }
  await settle()
  return {
    clock, changes, settle, server,
    opened: changes.lines[2]!.sequence as number,
    reads: () => reads,
    move: (draw: string) => {
      current = { ...current, revision: current.revision + 1, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [], stations: [{ ...current.stations[0]!, draw: { note: draw } }, current.stations[1]!] } as unknown as typeof current
      for (const listener of snapshotListeners) listener(current)
    },
    remoteReloads: (actionsFingerprint: string) => {
      current = { ...current, revision: current.revision + 1, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [], stations: [current.stations[0]!, { ...current.stations[1]!, actionsFingerprint }] } as unknown as typeof current
      for (const listener of snapshotListeners) listener(current)
    },
    grantsMove: (to: string) => { inputs.set("sess-own", to); for (const listener of toolListeners) listener() },
    sessionMovesTo: (stationId: string) => {
      current = { ...current, revision: current.revision + 1, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [], stations: current.stations.map((station) => ({ ...station, sessions: station.id === stationId ? [{ id: "sess-own" }] : [] })) } as unknown as typeof current
      inputs.set("sess-own", `in-${stationId}`)
      for (const listener of snapshotListeners) listener(current)
    },
    toolsBecome: (next: unknown[]) => { tools = next },
  }
}

test("a session's changes feed says changed when its own tool list changes, and an unrelated board move or a grant change that leaves the list alone says nothing", async () => {
  const world = await agentToolFeedWorld()
  let hasHeard = false
  const heard = world.changes.read(1).then((lines) => { hasHeard = true; return lines })
  world.move("two")
  world.grantsMove("grants-2")
  await world.settle()
  expect(hasHeard).toBe(false)
  world.toolsBecome([{ name: "sessions.send", input: { type: "object" } }, { name: "sessions.move", input: { type: "object" } }])
  world.grantsMove("grants-3")
  expect((await heard)[0]).toMatchObject({ type: "changed", sequence: world.opened + 1 })
  await world.changes.cancel()
})

test("a session's changes feed carries its scope revision: a grant that gives it a new action moves it, a board write unrelated to its grants does not, and a move to another station moves it even when its list stays the same", async () => {
  const world = await agentToolFeedWorld()
  const opening = world.changes.lines[2]!.scope
  expect(opening).toEqual(expect.any(String))
  let hasHeard = false
  const granted = world.changes.read(1).then((lines) => { hasHeard = true; return lines })
  world.move("two")
  world.grantsMove("grants-2")
  await world.settle()
  expect(hasHeard).toBe(false)
  world.toolsBecome([{ name: "sessions.send", input: { type: "object" } }, { name: "actions.workers.ask", input: { type: "object" } }])
  world.grantsMove("grants-3")
  const grantedScope = (await granted)[0]!.scope
  expect(grantedScope).toEqual(expect.any(String))
  expect(grantedScope).not.toBe(opening)
  const moved = world.changes.read(1)
  world.sessionMovesTo("prs")
  const movedScope = (await moved)[0]!.scope
  expect(movedScope).toEqual(expect.any(String))
  expect(movedScope).not.toBe(grantedScope)
  await world.changes.cancel()
})

test("a changes feed opened with a credential still starting carries no scope and ends once that credential publishes, so its bridge reopens it with its own scope", async () => {
  const token = "0123456789abcdef0123456789abcdef"
  const published = Promise.withResolvers<void>()
  let isLive = false
  const source: SnapshotSource = { current: () => ({ revision: 1, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [], stations: [] }) as unknown as ReturnType<SnapshotSource["current"]>, subscribe: () => () => {} }
  const { socketPath } = await startTestDaemon({ tools: async () => ({ tools: [] }) }, source, {
    resolveAgent: (presented) => isLive && presented === token ? { sessionId: "sess-own", stationId: "workers", callsign: "brisk-otter" } : undefined,
    resolveStartingAgent: (presented) => !isLive && presented === token ? { sessionId: "sess-own", stationId: "workers", publication: published.promise } : undefined,
  }, undefined, {
    agentToolInputs: agentToolInputsOf({ surfaceOf: () => "grants-1", actionToolsRevision: () => "local", snapshots: source }),
  })
  const starting = await readStreamLinesKeepOpen(await call(socketPath, "/v1/board/changes", { headers: { authorization: `Bearer ${token}` } }), 3)
  expect(starting.lines[2]).toMatchObject({ type: "changed" })
  expect(starting.lines[2]).not.toHaveProperty("scope")
  isLive = true
  published.resolve()
  expect(await starting.read(1)).toEqual([])
  const live = await readStreamLinesKeepOpen(await call(socketPath, "/v1/board/changes", { headers: { authorization: `Bearer ${token}` } }), 3)
  expect(live.lines[2]!.scope).toEqual(expect.any(String))
  await live.cancel()
})

test("a session's bridge hanging up its changes feed is heard as that bridge's close, naming the session and the credential it spoke with", async () => {
  const closed: { sessionId: string; token: string }[] = []
  const { promise: heardClose, resolve: hearClose } = Promise.withResolvers<void>()
  const world = await agentToolFeedWorld((child) => { closed.push(child); hearClose() })
  expect(closed).toEqual([])
  await world.changes.cancel()
  await heardClose
  expect(closed).toEqual([{ sessionId: "sess-own", token: "0123456789abcdef0123456789abcdef" }])
})

test("a changes feed the daemon ends itself is no hang-up: the bridge may still be there to reopen it", async () => {
  const closed: { sessionId: string; token: string }[] = []
  const world = await agentToolFeedWorld((child) => { closed.push(child) })
  try {
    await world.server.stop()
    await world.settle()
    expect(closed).toEqual([])
  } finally {
    await world.changes.cancel().catch(() => undefined)
  }
})

test("a reload on another machine that changes only an action's input schema is heard at once, through the station's published action fingerprint", async () => {
  const world = await agentToolFeedWorld()
  const heard = world.changes.read(1)
  const readsBefore = world.reads()
  world.move("two")
  await world.settle()
  expect(world.reads()).toBe(readsBefore)
  world.toolsBecome([{ name: "sessions.send", input: { type: "object", required: ["id"] } }])
  world.remoteReloads("prs-b")
  expect((await heard)[0]).toMatchObject({ type: "changed", sequence: world.opened + 1 })
  await world.changes.cancel()
})

test("grant-only changes notify the changes feed without changing a snapshot and release on cancel", async () => {
  const current = { revision: 7, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [], stations: [] }
  const snapshotListeners = new Set<(snapshot: typeof current) => void>()
  const toolListeners = new Set<() => void>()
  let unsubscribeCalls = 0
  const source: SnapshotSource = {
    current: () => current,
    subscribe(listener) { snapshotListeners.add(listener); return () => { snapshotListeners.delete(listener) } },
  }
  const { server, socketPath } = await startTestDaemon({}, source, {}, undefined, {
    subscribeToolChanges(listener) {
      toolListeners.add(listener)
      return () => { unsubscribeCalls += 1; toolListeners.delete(listener) }
    },
  })
  try {
    const snapshots = await readStreamLinesKeepOpen(await call(socketPath, "/v1/board/stream"), 3)
    expect(toolListeners.size).toBe(0)
    await snapshots.cancel()

    const changes = await readStreamLinesKeepOpen(await call(socketPath, "/v1/board/changes"), 3)
    expect(changes.lines[2]).toMatchObject({ type: "changed" })
    expect(toolListeners.size).toBe(1)
    const next = changes.read(1)
    for (const listener of toolListeners) listener()
    expect(await next).toEqual([expect.objectContaining({ type: "changed" })])
    expect(source.current()).toEqual({ revision: 7, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [], stations: [] })
    await changes.cancel()
    for (let attempt = 0; attempt < 50 && toolListeners.size > 0; attempt += 1) await Bun.sleep(10)
    expect(toolListeners.size).toBe(0)
    expect(unsubscribeCalls).toBe(1)
    const shutdownFeed = await readStreamLinesKeepOpen(await call(socketPath, "/v1/board/changes"), 3)
    expect(toolListeners.size).toBe(1)
    await server.stop()
    expect(toolListeners.size).toBe(0)
    expect(unsubscribeCalls).toBe(2)
    for (const listener of toolListeners) listener()
    await Promise.allSettled([shutdownFeed.cancel()])
    expect(unsubscribeCalls).toBe(2)
  } finally {
    await server.stop()
  }
})

test("a kept-alive source finishing normally keeps its final bytes and releases the timer", async () => {
  const heartbeat = testClock({ startsAt: 0 })
  let source!: ReadableStream<Uint8Array>
  const { server } = await startTestDaemon({}, undefined, {}, undefined, {
    conversationStreamProxy: async () => source = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode("first\n"))
        controller.enqueue(new TextEncoder().encode("last\n"))
        controller.close()
      },
    }),
    clock: heartbeat,
  })
  expect(await (await proxyResponse(server)).text()).toBe("first\nlast\n")
  expect(heartbeat.armed()).toBe(0)
  await server.stop()
  expect(source.locked).toBe(false)
})

test("a rejecting stream cancellation cannot skip another admitted stream drain", async () => {
  const heartbeat = testClock({ startsAt: 0 })
  const failingRuntime = createDaemonRuntime()
  const release = Promise.withResolvers<void>()
  const failure = new Error("proxy cancel failed")
  let secondCancelled = false
  const sources = [
    new ReadableStream<Uint8Array>({ cancel() { throw failure } }),
    new ReadableStream<Uint8Array>({
      async cancel() { secondCancelled = true; await release.promise },
    }),
  ]
  let next = 0
  const { server, writer } = await startTestDaemon({}, undefined, {}, undefined, {
    conversationStreamProxy: async () => sources[next++]!,
    clock: heartbeat,
  }, failingRuntime)
  const first = (await proxyResponse(server)).body!.getReader()
  const second = (await proxyResponse(server)).body!.getReader()
  try {
    let finished = false
    const stopping = server.stop().finally(() => { finished = true })
    void stopping.catch(() => undefined)
    expect(heartbeat.armed()).toBe(0)
    expect(secondCancelled).toBe(true)
    await Promise.resolve()
    expect(finished).toBe(false)
    release.resolve()
    const error = await stopping.catch((error: unknown) => error)
    expect((error as AggregateError).errors).toEqual([failure])
    expect(sources.every((source) => !source.locked)).toBe(true)
  } finally {
    release.resolve()
    await Promise.allSettled([first.cancel(), second.cancel(), server.stop(), failingRuntime.dispose()])
    running.splice(running.findIndex((entry) => entry.server === server), 1)
    await writer.close()
  }
})

test("a slow board reader receives its opening frames before any heartbeat sequence", async () => {
  const clock = testClock({ startsAt: 0 })
  const { server } = await startTestDaemon({}, undefined, {}, undefined, { keepaliveMs: 20, clock: clock })
  const path = "/v1/board/stream"
  const response = await server.arm.wire(new Request(`http://tend.local${path}`), path,
    { deviceId: "phone", name: "Test" })
  try {
    await Bun.sleep(0)
    await fireHeartbeat(clock)
    const reader = response.body!.getReader()
    const frames: Array<{ type: string; sequence: number }> = []
    for (let index = 0; index < 3; index += 1) {
      frames.push(JSON.parse(new TextDecoder().decode((await reader.read()).value)))
    }
    expect(frames.map(({ type, sequence }) => [type, sequence])).toEqual([
      ["hello", 0], ["status", 1], ["snapshot", 2],
    ])
    const next = reader.read()
    await Bun.sleep(0)
    await fireHeartbeat(clock)
    expect(new TextDecoder().decode((await next).value)).toBe("\n")
    await reader.cancel()
  } finally {
    await server.stop()
  }
})

test("paused heartbeats stay bounded and resumed board reads receive the latest coalesced snapshot in order", async () => {
  const clock = testClock({ startsAt: 0 })
  let current = { revision: 0, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [], stations: [] }
  const listeners = new Set<(snapshot: typeof current) => void>()
  const snapshots: SnapshotSource = {
    current: () => current,
    subscribe(listener) { listeners.add(listener); return () => { listeners.delete(listener) } },
  }
  const { server } = await startTestDaemon({}, snapshots, {}, undefined, { keepaliveMs: 20, clock: clock })
  const path = "/v1/board/stream"
  const response = await server.arm.wire(new Request(`http://tend.local${path}`), path,
    { deviceId: "phone", name: "Test" })
  try {
    await Bun.sleep(0)
    for (let revision = 1; revision <= 100; revision += 1) {
      current = { revision, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [], stations: [] }
      for (const listener of listeners) listener(current)
      await fireHeartbeat(clock)
    }
    expect(clock.armed()).toBe(1)
    const reader = response.body!.getReader()
    const frames = []
    for (let index = 0; index < 3; index += 1) {
      frames.push(JSON.parse(new TextDecoder().decode((await reader.read()).value)))
    }
    expect(frames.map(({ type, sequence }) => [type, sequence])).toEqual([
      ["hello", 0], ["status", 1], ["snapshot", 2],
    ])
    expect(frames[2].snapshot.revision).toBe(100)
    const next = reader.read()
    await Bun.sleep(0)
    await fireHeartbeat(clock)
    expect(new TextDecoder().decode((await next).value)).toBe("\n")
    await reader.cancel()
    expect(clock.armed()).toBe(0)
  } finally {
    await server.stop()
  }
})

test("heartbeat timers cannot overtake queued board frames while the consumer is paused", async () => {
  const clock = testClock({ startsAt: 0 })
  const { server } = await startTestDaemon({}, undefined, {}, undefined, { keepaliveMs: 20, clock })
  const path = "/v1/board/stream"
  const response = await server.arm.wire(new Request(`http://tend.local${path}`), path,
    { deviceId: "phone", name: "Test" })
  await clock.advance(65)
  const reader = response.body!.getReader()
  try {
    const frames = []
    for (let index = 0; index < 3; index += 1) {
      frames.push(JSON.parse(new TextDecoder().decode((await reader.read()).value)))
    }
    expect(frames.map(({ type, sequence }) => [type, sequence])).toEqual([
      ["hello", 0], ["status", 1], ["snapshot", 2],
    ])
    const keepalive = reader.read()
    await new Promise(resolve => setImmediate(resolve))
    await clock.advance(20)
    expect(new TextDecoder().decode((await keepalive).value)).toBe("\n")
  } finally {
    await reader.cancel()
  }
})

test("a paused local conversation keeps its hello and snapshot ahead of heartbeat envelopes", async () => {
  const { initialConversationState } = await import("../conversations/conversation-state")
  const state = initialConversationState(1)
  const clock = testClock({ startsAt: 0 })
  const { server, writer } = await startTestDaemon({}, undefined, {}, undefined, {
    keepaliveMs: 20,
    clock: clock,
    conversations: {
      subscribe(_id, listener) {
        listener({ type: "hello", epoch: 1 })
        listener({ type: "snapshot", state })
        return () => {}
      },
      transcript: () => state,
    },
  })
  await writer.write((document) => ({ ...document, stations: [{
    id: "c", title: "C", updatedRevision: 0, draw: null, view: null,
    conditions: [], sessions: [{
      id: "local-conversation", callsign: "called-local-conversation", identityRevision: 0, displayName: "Local", alive: true, machine: "local",
      terminal: "conversation", terminalSessionId: null, token: "test-token",
      launch: { executable: "test" }, card: { station: null, agent: null }, asks: [], board: { template: { id: "blank", regions: [] }, proposals: [] },
      run: { kind: "conversation", keepAlive: false, rest: { kind: "none" as const }, program: "pi", sessionFile: "/unused/test.jsonl",
        summary: { status: "idle", revision: 0, epoch: 1, pendingRequests: 0 } },
    }],
  }] }))
  const path = "/v1/sessions/local-conversation/conversation/stream"
  const response = await server.arm.wire(new Request(`http://tend.local${path}`), path,
    { deviceId: "phone", name: "Test" })
  try {
    await Bun.sleep(0)
    for (let turn = 0; turn < 20; turn += 1) await fireHeartbeat(clock)
    const reader = response.body!.getReader()
    const hello = JSON.parse(new TextDecoder().decode((await reader.read()).value))
    const snapshot = JSON.parse(new TextDecoder().decode((await reader.read()).value))
    expect(hello).toMatchObject({ type: "hello", sequence: 0 })
    expect(snapshot).toMatchObject({ type: "snapshot", sequence: 1 })
    const next = reader.read()
    await Bun.sleep(0)
    await fireHeartbeat(clock)
    expect(new TextDecoder().decode((await next).value)).toBe("\n")
    await reader.cancel()
  } finally {
    await server.stop()
  }
})

test("publication custody accepts only its private owner header and bounds request bytes", async () => {
  const directory = await mkdtemp(join(tmpdir(), "tend-publication-wire-")), socketPath = join(directory, "tend.sock")
  const writer = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory: directory })
  let calls = 0
  const credential = "b".repeat(64)
  const server = await startDaemonServer({ attachmentBackend: NO_ATTACHMENTS, randomId: TEST_IDS,  clock: testClock({ startsAt: 0 }), scope: runtime.scope("services"), socketPath, writer, procedures: {}, publicationRpc: async (method, supplied) => {
    if (supplied !== credential) throw new Error("wrong owner")
    calls++; return { method }
  } })
  running.push({ server, writer })
  const request = (authorization: string | undefined, body = "{}") => call(socketPath, "/v1/rpc/source-publications.list", {
    method: "POST", headers: authorization === undefined ? {} : { authorization }, body,
  })
  expect((await request(undefined, '{"ownerId":"claimed"}')).status).toBe(400)
  expect((await request(`Bearer ${"a".repeat(32)}`)).status).toBe(400)
  const accepted = await request(`Tend-Publication ${credential}`)
  expect(accepted.status).toBe(200); expect(await accepted.json()).toEqual({ method: "list" })
  expect((await request(`Tend-Publication ${credential}`, JSON.stringify({ data: "x".repeat(17_000) }))).status).toBe(400)
  expect(calls).toBe(1)
})

test("publication owner registration is admitted only on the private socket without authorization", async () => {
  const directory = await mkdtemp(join(tmpdir(), "tend-publication-registration-")), socketPath = join(directory, "tend.sock")
  const writer = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory: directory })
  const registration = { version: 1, ownerId: "owner", machineId: "remote", credential: "c".repeat(64) }
  let calls = 0
  const server = await startDaemonServer({ attachmentBackend: NO_ATTACHMENTS, randomId: TEST_IDS,  clock: testClock({ startsAt: 0 }), scope: runtime.scope("services"), socketPath, writer, procedures: {}, registerPublicationOwner: async input => {
    calls++
    expect(input).toEqual(registration)
    return { version: 1, ownerId: "owner", machineId: "remote" }
  } })
  running.push({ server, writer })
  const path = "/v1/source-publications/register-owner"
  const accepted = await call(socketPath, path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(registration) })
  expect(accepted.status).toBe(200)
  expect(await accepted.json()).toEqual({ version: 1, ownerId: "owner", machineId: "remote" })
  const authorized = await call(socketPath, path, { method: "POST", headers: { authorization: `Tend-Publication ${registration.credential}` }, body: JSON.stringify(registration) })
  expect(authorized.status).toBe(400)
  const emptyAuthorization = await call(socketPath, path, { method: "POST", headers: { authorization: "" }, body: JSON.stringify(registration) })
  expect(emptyAuthorization.status).toBe(400)
  const gateway = await server.arm.wire(new Request(`http://tend.local${path}`, { method: "POST", body: JSON.stringify(registration) }), path, { deviceId: "phone", name: "Phone" })
  expect(gateway.status).toBe(400)
  const alias = await call(socketPath, "/v1/rpc/source-publications.register-owner", { method: "POST", body: JSON.stringify(registration) })
  expect(alias.status).toBe(400)
  const internalAlias = await call(socketPath, "/v1/rpc/@register-publication-owner", { method: "POST", body: JSON.stringify(registration) })
  expect(internalAlias.status).toBe(400)
  expect(calls).toBe(1)
})

test("publication timeout refuses a valid JSON prefix whose request body never finished", async () => {
  const directory = await mkdtemp(join(tmpdir(), "tend-publication-timeout-")), socketPath = join(directory, "tend.sock")
  const writer = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory: directory })
  const clock = testClock({ startsAt: 0 })
  const bodyBound = boundArmed(clock)
  let calls = 0, source: ReadableStreamDefaultController<Uint8Array> | undefined
  const server = await startDaemonServer({ attachmentBackend: NO_ATTACHMENTS, randomId: TEST_IDS,  clock: bodyBound.clock, scope: runtime.scope("services"), socketPath, writer, procedures: {}, publicationRpc: async () => { calls++; return {} } })
  running.push({ server, writer })
  try {
    const response = fetch("http://tend.local/v1/rpc/source-publications.list", { unix: socketPath, method: "POST",
      headers: { authorization: `Tend-Publication ${"b".repeat(64)}` },
      body: new ReadableStream<Uint8Array>({ start(controller) { source = controller; controller.enqueue(new TextEncoder().encode("{}")) } }) })
    await bodyBound.armed
    expect(clock.pending()).toEqual([PUBLICATION_BODY_TIMEOUT_MS])
    await clock.advance(PUBLICATION_BODY_TIMEOUT_MS)
    const refused = await response
    expect(refused.status).toBe(400); await refused.arrayBuffer()
    expect(calls).toBe(0)
    expect(clock.armed()).toBe(0)
  } finally { try { source?.close() } catch {} }
})

test("publication owner registration timeout cancels its body and never dispatches", async () => {
  const directory = await mkdtemp(join(tmpdir(), "tend-publication-registration-timeout-")), socketPath = join(directory, "tend.sock")
  const writer = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory: directory })
  const clock = testClock({ startsAt: 0 })
  const bodyBound = boundArmed(clock)
  let calls = 0, source: ReadableStreamDefaultController<Uint8Array> | undefined
  const server = await startDaemonServer({ attachmentBackend: NO_ATTACHMENTS, randomId: TEST_IDS,  clock: bodyBound.clock, scope: runtime.scope("services"), socketPath, writer, procedures: {},
    registerPublicationOwner: async () => { calls++; return {} },
  })
  running.push({ server, writer })
  try {
    const response = fetch("http://tend.local/v1/source-publications/register-owner", { unix: socketPath, method: "POST",
      body: new ReadableStream<Uint8Array>({ start(controller) { source = controller; controller.enqueue(new TextEncoder().encode('{"version":1')) } }) })
    await bodyBound.armed
    await clock.advance(PUBLICATION_BODY_TIMEOUT_MS)
    const refused = await response
    expect(refused.status).toBe(400); await refused.arrayBuffer(); expect(calls).toBe(0)
  } finally { try { source?.close() } catch {} }
})

for (const retirement of ["disconnect", "stop", "root"] as const) {
  test(`publication admission refuses a consumed JSON prefix on ${retirement}`, async () => {
    const directory = await mkdtemp(join(tmpdir(), "tend-publication-cancel-"))
    const socketPath = join(directory, "tend.sock")
    const writer = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory: directory })
    const consumed = Promise.withResolvers<void>()
    const released = Promise.withResolvers<void>()
    const prefix = JSON.stringify({ receipt: "publication-admission-cancellation" })
    let calls = 0
    const server = await startDaemonServer({ attachmentBackend: NO_ATTACHMENTS,
      randomId: TEST_IDS,
      clock: testClock({ startsAt: 0 }),
      scope: runtime.scope("services"), socketPath, writer, procedures: {},
      publicationRpc: async () => { calls++; return {} },
      listen: (options) => Bun.serve({ ...options, fetch(request: Request) {
        const body = request.body!
        const getReader = body.getReader.bind(body)
        Object.defineProperty(body, "getReader", { value() {
          const reader = getReader()
          const read = reader.read.bind(reader)
          const releaseLock = reader.releaseLock.bind(reader)
          let received = ""
          Object.defineProperty(reader, "read", { value() {
            const pending = read()
            if (received === prefix) consumed.resolve()
            return pending.then(result => {
              if (!result.done) received += new TextDecoder().decode(result.value)
              return result
            })
          } })
          reader.releaseLock = () => { releaseLock(); released.resolve() }
          return reader
        } })
        return options.fetch(request)
      } } as unknown as Bun.Serve.Options<undefined>),
    })
    running.push({ server, writer })
    const socket = createConnection(socketPath)
    socket.on("error", () => {})
    socket.resume()
    try {
      await new Promise<void>((resolve) => socket.once("connect", resolve))
      socket.write([
        "POST /v1/rpc/source-publications.settle HTTP/1.1", "Host: tend.local",
        `Authorization: Tend-Publication ${"b".repeat(64)}`,
        "Transfer-Encoding: chunked", "Content-Type: application/json", "", "",
      ].join("\r\n") + `${Buffer.byteLength(prefix).toString(16)}\r\n${prefix}\r\n`)
      await consumed.promise
      expect(calls).toBe(0)
      if (retirement === "disconnect") socket.destroy()
      else await (retirement === "stop" ? server.stop() : runtime.dispose())
      await released.promise
      await server.stop()
      expect(calls).toBe(0)
    } finally {
      socket.destroy()
      await server.stop()
    }
  })
}

for (const retirement of ["stop", "root"] as const) {
  test(`publication ${retirement} joins already dispatched work after disconnect`, async () => {
    const directory = await mkdtemp(join(tmpdir(), "tend-publication-dispatched-"))
    const socketPath = join(directory, "tend.sock")
    const writer = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory: directory })
    const admitted = Promise.withResolvers<void>()
    const release = Promise.withResolvers<void>()
    let calls = 0, completed = false
    const server = await startDaemonServer({ attachmentBackend: NO_ATTACHMENTS,
      randomId: TEST_IDS,
      clock: testClock({ startsAt: 0 }),
      scope: runtime.scope("services"), socketPath, writer, procedures: {},
      publicationRpc: async () => {
        calls++
        admitted.resolve()
        await release.promise
        completed = true
        return { receipt: "kept" }
      },
    })
    running.push({ server, writer })
    const abort = new AbortController()
    const response = call(socketPath, "/v1/rpc/source-publications.settle", {
      method: "POST", signal: abort.signal,
      headers: { authorization: `Tend-Publication ${"b".repeat(64)}` }, body: "{}",
    }).then(() => undefined, () => undefined)
    try {
      await admitted.promise
      abort.abort()
      await response
      let stopped = false
      const stopping = (retirement === "stop" ? server.stop() : runtime.dispose()).then(() => { stopped = true })
      await Bun.sleep(0)
      expect(stopped).toBe(false)
      expect(completed).toBe(false)
      release.resolve()
      await stopping
      expect(completed).toBe(true)
      expect(calls).toBe(1)
    } finally {
      abort.abort()
      release.resolve()
      await server.stop()
    }
  })
}

for (const retirement of ["stop", "root"] as const) {
  test(`${retirement} joins a disconnected caller's accepted receipt execution`, async () => {
    const admitted = Promise.withResolvers<void>()
    const release = Promise.withResolvers<void>()
    let completed = false
    const { server, writer } = await startTestDaemon({ held: async () => {
      admitted.resolve()
      await release.promise
      completed = true
      return { receipt: "kept" }
    } })
    const abort = new AbortController()
    const answering = server.arm.wire(new Request("http://tend/v1/rpc/held", {
      method: "POST", signal: abort.signal,
      headers: { "content-type": "application/json" }, body: JSON.stringify({ invocationId: "held-receipt" }),
    }), "/v1/rpc/held", { deviceId: "phone", name: "Phone" })
    await admitted.promise
    abort.abort()
    const response = await answering
    expect(response.status).toBe(500)
    let stopped = false
    const stopping = (retirement === "stop" ? server.stop() : runtime.dispose()).then(() => { stopped = true })
    await Bun.sleep(0)
    const beforeExecution = stopped
    release.resolve()
    await stopping
    expect(beforeExecution).toBe(false)
    expect(completed).toBe(true)
    expect(JSON.stringify(writer.current().invocations)).toContain('"receipt":"kept"')
  })
}

const diagnosticParent = "00-0123456789abcdef0123456789abcdef-0123456789abcdef-01"
const diagnosticRpc = (socketPath: string, body: Record<string, unknown>, headers: Record<string, string> = {}) =>
  call(socketPath, "/v1/rpc/diagnosticProbe", { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json", ...headers } })

test("diagnostic carrier delivers a parent outside authored input and retained answers", async () => {
  const seen: unknown[] = []
  const { socketPath, writer } = await startTestDaemon({ diagnosticProbe: async (input, execution) => {
    seen.push({ input, diagnostics: execution?.diagnostics })
    return { value: "unchanged" }
  } })
  const response = await diagnosticRpc(socketPath, { invocationId: "diagnostic-first", retainAnswer: true, value: 7 }, { "tend-diagnostic-version": "1", traceparent: diagnosticParent })
  expect(await response.json()).toEqual({ value: "unchanged" })
  expect(seen).toEqual([{ input: { value: 7 }, diagnostics: { schemaVersion: 1, traceparent: diagnosticParent } }])
  expect(JSON.stringify(writer.current())).not.toContain(diagnosticParent)
  expect(writer.current().invocations[userInvocationKey("diagnostic-first")]).toEqual({ outcome: "result", result: { value: "unchanged" } })
})

test("diagnostic carrier drops only after operational admission and counts no absence", async () => {
  const seen: unknown[] = []
  const { socketPath, server } = await startTestDaemon({ diagnosticProbe: async (input, execution) => {
    seen.push({ input, diagnostics: execution?.diagnostics })
    return { ok: true }
  } })
  const admittedHeaders: Array<Record<string, string>> = [
    {}, { "tend-diagnostic-version": "1", traceparent: "invalid" },
    { "tend-diagnostic-version": "2", traceparent: diagnosticParent },
    { "tend-diagnostic-version": "2", traceparent: "x".repeat(257) },
  ]
  for (const headers of admittedHeaders) expect(await (await diagnosticRpc(socketPath, { value: 1 }, headers)).json()).toEqual({ ok: true })
  expect(seen).toEqual(Array.from({ length: 4 }, () => ({ input: { value: 1 }, diagnostics: undefined })))
  const counts = { invalid: 1, "unsupported-version": 1, oversized: 1 }
  expect(server.diagnosticDrops()).toEqual(counts)
  for (const body of [{ invocationId: "" }, { retainAnswer: false }]) {
    expect((await diagnosticRpc(socketPath, body, { traceparent: "bad" })).status).toBe(400)
  }
  for (const body of ["[]", "{", '"scalar"']) {
    expect((await call(socketPath, "/v1/rpc/diagnosticProbe", { method: "POST", body, headers: { traceparent: "bad" } })).status).toBe(400)
  }
  expect((await call(socketPath, "/v1/rpc/missing", { method: "POST", body: "{}", headers: { traceparent: "bad" } })).status).toBe(400)
  const refusedHeaders: Array<Record<string, string>> = [{ authorization: "bad" }, { authorization: "Bearer " + "a".repeat(32), traceparent: "bad" }]
  for (const headers of refusedHeaders) {
    expect((await diagnosticRpc(socketPath, {}, headers)).status).toBe(400)
  }
  expect(server.diagnosticDrops()).toEqual(counts)
  const copy = server.diagnosticDrops() as { invalid: number }
  copy.invalid = 1000
  expect(server.diagnosticDrops()).toEqual(counts)
})

test.each(["valid", "absent", "invalid"])("diagnostic carrier keeps the %s first parent through joined attempts and replay", async initial => {
  const entered = Promise.withResolvers<void>()
  const release = Promise.withResolvers<void>()
  let executions = 0
  let captured: ProcedureExecutionContext | undefined
  const { socketPath, server, writer } = await startTestDaemon({ diagnosticProbe: async (_input, execution) => {
    executions++
    captured = execution
    entered.resolve()
    await release.promise
    return { committed: executions }
  } })
  const baseHeaders = { "tend-diagnostic-version": "1", traceparent: diagnosticParent }
  const firstHeaders: Record<string, string> = initial === "valid" ? baseHeaders : initial === "invalid" ? { traceparent: "bad" } : {}
  const body = { invocationId: "parent-identity", retainAnswer: true }
  const first = diagnosticRpc(socketPath, body, firstHeaders)
  const pending: Promise<Response>[] = [first]
  try {
    await entered.promise
    const changed = diagnosticRpc(socketPath, body, { ...baseHeaders, traceparent: diagnosticParent.replace("-01", "-00") })
    const invalidJoin = diagnosticRpc(socketPath, body, { traceparent: "bad" })
    pending.push(changed, invalidJoin)
    const expectedDrops = initial === "invalid" ? 2 : 1
    while (server.diagnosticDrops().invalid !== expectedDrops) await Bun.sleep(1)
    expect(server.diagnosticDrops().invalid).toBe(expectedDrops)
    expect(executions).toBe(1)
    expect(captured?.diagnostics).toEqual(initial === "valid" ? { schemaVersion: 1, traceparent: diagnosticParent } : undefined)
    release.resolve()
    for (const request of pending) expect(await (await request).json()).toEqual({ committed: 1 })
    expect(await (await diagnosticRpc(socketPath, body, baseHeaders)).json()).toEqual({ committed: 1 })
    expect(executions).toBe(1)
    expect(JSON.stringify(writer.current())).not.toContain("traceparent")
  } finally {
    release.resolve()
    await Promise.allSettled(pending)
  }
})

test("diagnostic carrier preserves stale-token retained replay and acknowledgement exceptions", async () => {
  const token = "a".repeat(32)
  let active = true
  let executions = 0
  const { socketPath, server } = await startTestDaemon({ "sessions.archive": async () => ({ execution: ++executions }) }, undefined, {
    resolveAgent: candidate => active && candidate === token ? { sessionId: "s", stationId: "c", callsign: "called-s" } : undefined,
  })
  const send = (body: Record<string, unknown>, diagnostics: Record<string, string>) => call(socketPath, "/v1/rpc/sessions.archive", {
    method: "POST", headers: { authorization: `Bearer ${token}`, ...diagnostics }, body: JSON.stringify(body),
  })
  const body = { invocationId: "stale-parent", retainAnswer: true }
  expect(await (await send(body, { "tend-diagnostic-version": "1", traceparent: diagnosticParent })).json()).toEqual({ execution: 1 })
  active = false
  expect(await (await send(body, { traceparent: "bad" })).json()).toEqual({ execution: 1 })
  expect(await (await send({ invocationId: body.invocationId, acknowledgeAnswer: true }, { traceparent: "bad" })).json()).toEqual({ execution: 1 })
  expect((await send({ invocationId: "new" }, { traceparent: "bad" })).status).toBe(400)
  expect(server.diagnosticDrops()).toEqual({ invalid: 2, "unsupported-version": 0, oversized: 0 })
  expect(executions).toBe(1)
})

test("diagnostic carrier uses actual Bun UDS delimiter-whitespace normalization and Tend's exact values", async () => {
  const seen: unknown[] = []
  const { socketPath, server } = await startTestDaemon({ diagnosticProbe: async (_input, execution) => {
    seen.push(execution?.diagnostics)
    return { ok: true }
  } })
  const request = (headers: string) => new Promise<string>((resolve, reject) => {
    const socket = createConnection(socketPath)
    let received = ""
    const timeout = setTimeout(() => { socket.destroy(); reject(new Error("Diagnostic UDS response timed out")) }, 2000)
    socket.on("error", reject)
    socket.on("data", data => { received += data.toString() })
    socket.on("end", () => resolve(received))
    socket.on("close", () => clearTimeout(timeout))
    socket.once("connect", () => socket.write(`POST /v1/rpc/diagnosticProbe HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\nContent-Length: 2\r\n${headers}\r\n{}`))
  })
  const parent = { schemaVersion: 1, traceparent: diagnosticParent }
  const cases: Array<[string, unknown]> = [
    [`TeNd-Diagnostic-Version: 1\r\nTraceParent: ${diagnosticParent}\r\n`, parent],
    [`tend-diagnostic-version:\t1 \t\r\ntraceparent: \t${diagnosticParent}\t \r\n`, parent],
    [`tend-diagnostic-version: 1, 1\r\ntraceparent: ${diagnosticParent}\r\n`, undefined],
    [`tend-diagnostic-version: 1\r\ntraceparent: ${diagnosticParent}, ${diagnosticParent}\r\n`, undefined],
    [`traceparent: ${diagnosticParent}\r\n`, undefined],
    [`tend-diagnostic-version: 1\r\ntraceparent: ${"é".repeat(64)}\r\n`, undefined],
  ]
  for (const [headers, expected] of cases) {
    const response = await request(headers)
    expect(response).toContain("200 OK")
    expect(response).toContain('{"ok":true}')
    expect(seen.at(-1)).toEqual(expected)
  }
  expect(server.diagnosticDrops()).toEqual({ invalid: 3, "unsupported-version": 0, oversized: 1 })
})

const tracedStages = (records: readonly TraceRecordV1[]) => records.map(record => [record.stage, record.outcome])
const carriedHeaders = { "tend-diagnostic-version": "1", traceparent: diagnosticParent }

test("the ingress traces a carried request from arrival through authorization to its outcome, by its trace id", async () => {
  const traces = createTraceCapture({ scope: runtime.scope("services") })
  const { socketPath, server } = await startTestDaemon(
    {
      diagnosticProbe: async () => ({ ok: true }),
      failing: async () => { throw new Error("The rename of 'Quarterly plan' failed.") },
    },
    undefined, { resolveAgent: () => undefined }, undefined, { traces },
  )
  expect((await diagnosticRpc(socketPath, { value: 1 }, carriedHeaders)).status).toBe(200)
  const success = traces.drain().records
  expect(tracedStages(success)).toEqual([["arrival", "ok"], ["authorization", "ok"], ["outcome", "ok"]])
  const spanId = success[0]!.spanId
  expect(spanId).toMatch(/^[0-9a-f]{16}$/)
  expect(spanId).not.toBe("0123456789abcdef")
  for (const record of success) {
    expect(record).toMatchObject({ schemaVersion: 1, traceId: "0123456789abcdef0123456789abcdef", parentSpanId: "0123456789abcdef", spanId, name: "daemon.rpc" })
    expect(record.start).toBeLessThanOrEqual(record.end)
  }
  expect(success[1]!.start).toBe(success[0]!.end)
  expect(success[2]!.start).toBe(success[1]!.end)
  expect(success.map(record => record.attributes)).toEqual([
    { arm: "socket", procedure: "diagnosticProbe", bytes: JSON.stringify({ value: 1 }).length },
    { arm: "socket", procedure: "diagnosticProbe", caller: "user" },
    { arm: "socket", procedure: "diagnosticProbe", status: 200, replay: false },
  ])

  expect((await diagnosticRpc(socketPath, { value: 1 })).status).toBe(200)
  expect((await diagnosticRpc(socketPath, { value: 1 }, { traceparent: "bad" })).status).toBe(200)
  expect(traces.read().records).toEqual([])
  expect(server.diagnosticDrops().invalid).toBe(1)

  const failing = await call(socketPath, "/v1/rpc/failing", { method: "POST", body: "{}", headers: { "content-type": "application/json", ...carriedHeaders } })
  expect(failing.status).toBe(400)
  const failed = traces.drain()
  expect(tracedStages(failed.records)).toEqual([["arrival", "ok"], ["authorization", "ok"], ["outcome", "error"]])
  expect(failed.records[2]!.attributes).toEqual({ arm: "socket", procedure: "failing", status: 400, replay: false })
  expect(JSON.stringify(failed)).not.toContain("Quarterly")

  const refused = await diagnosticRpc(socketPath, { value: 1 }, { authorization: "Bearer " + "a".repeat(32), ...carriedHeaders })
  expect(refused.status).toBe(400)
  expect(tracedStages(traces.drain().records)).toEqual([["arrival", "ok"], ["authorization", "refused"], ["outcome", "refused"]])
  const malformed = await call(socketPath, "/v1/rpc/diagnosticProbe", { method: "POST", body: "{", headers: { "content-type": "application/json", authorization: "bad", ...carriedHeaders } })
  expect(malformed.status).toBe(400)
  expect(tracedStages(traces.drain().records)).toEqual([["arrival", "refused"], ["outcome", "refused"]])
  const missing = await call(socketPath, "/v1/rpc/no such procedure", { method: "POST", body: "{}", headers: { "content-type": "application/json", ...carriedHeaders } })
  expect(missing.status).toBe(400)
  const unknown = traces.drain().records
  expect(tracedStages(unknown)).toEqual([["arrival", "ok"], ["authorization", "ok"], ["outcome", "refused"]])
  expect(unknown.map(record => record.attributes.procedure)).toEqual([undefined, undefined, undefined])

  expect((await diagnosticRpc(socketPath, { invocationId: "traced-once" }, carriedHeaders)).status).toBe(200)
  expect(tracedStages(traces.drain().records)).toEqual([["arrival", "ok"], ["authorization", "ok"], ["outcome", "ok"]])
  expect((await diagnosticRpc(socketPath, { invocationId: "traced-once" }, carriedHeaders)).status).toBe(200)
  const replayed = traces.drain().records
  expect(tracedStages(replayed)).toEqual([["arrival", "ok"], ["outcome", "ok"]])
  expect(replayed[1]!.attributes).toEqual({ arm: "socket", procedure: "diagnosticProbe", status: 200, replay: true })

  const phoned = await server.arm.wire(new Request("http://tend/v1/rpc/diagnosticProbe", {
    method: "POST", headers: { "content-type": "application/json", ...carriedHeaders }, body: "{}",
  }), "/v1/rpc/diagnosticProbe", { deviceId: "phone-7", name: "Brian's phone" })
  expect(phoned.status).toBe(200)
  const gateway = traces.drain()
  expect(gateway.records[1]!.attributes).toEqual({ arm: "gateway", procedure: "diagnosticProbe", caller: "device" })
  expect(JSON.stringify(gateway)).not.toContain("phone-7")
  expect(JSON.stringify(gateway)).not.toContain("Brian")
})

test("a caller that leaves mid-execution is traced as cancelled at the outcome, and execution still completes", async () => {
  const traces = createTraceCapture({ scope: runtime.scope("services") })
  const admitted = Promise.withResolvers<void>()
  const release = Promise.withResolvers<void>()
  const { server } = await startTestDaemon({ held: async () => { admitted.resolve(); await release.promise; return { receipt: "kept" } } }, undefined, {}, undefined, { traces })
  const abort = new AbortController()
  const answering = server.arm.wire(new Request("http://tend/v1/rpc/held", {
    method: "POST", signal: abort.signal,
    headers: { "content-type": "application/json", ...carriedHeaders }, body: JSON.stringify({ invocationId: "held-traced" }),
  }), "/v1/rpc/held", { deviceId: "phone", name: "Phone" })
  await admitted.promise
  abort.abort()
  expect((await answering).status).toBe(500)
  const records = traces.read().records
  expect(tracedStages(records)).toEqual([["arrival", "ok"], ["authorization", "ok"], ["outcome", "cancelled"]])
  expect(records[2]!.attributes).toEqual({ arm: "gateway", procedure: "held", status: 500 })
  release.resolve()
  await server.stop()
  expect(traces.read().records.length).toBe(3)
})

test("a board larger than the former 4MiB line ceiling arrives atomically with its complete draw", async () => {
  const { createStreamObjectConsumer, STREAM_BOARD_MAX_BYTES, STREAM_RECORD_MAX_BYTES } = await import("../../../../packages/protocol/src/stream-objects")
  const draw = { whiteboard: "full authored content ".repeat(260_000) }
  const snapshot = { revision: 12, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [], stations: [{ id: "large", title: "Large", updatedRevision: 12,
    draw, childRoles: [], view: null, sessions: [], frame: null }] }
  expect(Buffer.byteLength(JSON.stringify(snapshot))).toBeGreaterThan(4 * 1024 * 1024)
  const { server } = await startTestDaemon({}, { current: () => snapshot, subscribe: () => () => {} })
  const path = "/v1/board/stream"
  const response = await server.arm.wire(new Request(`http://tend.local${path}`), path, { deviceId: "phone", name: "Test" })
  const reader = response.body!.getReader()
  const received: any[] = []
  const consumer = createStreamObjectConsumer({ timers: testClock({ startsAt: 0 }).timers, maxObjectBytes: STREAM_BOARD_MAX_BYTES,
    onObject: value => { received.push(value) }, onFailure: error => { throw error } })
  let records = 0
  try {
    while (!received.some(value => value.type === "snapshot")) {
      const next = await reader.read()
      expect(next.done).toBe(false)
      expect(next.value!.byteLength).toBeLessThanOrEqual(STREAM_RECORD_MAX_BYTES)
      await consumer.receive(next.value!)
      records += 1
      expect(received.filter(value => value.type === "snapshot").length).toBeLessThanOrEqual(1)
    }
    expect(records).toBeGreaterThan(4)
    expect(received.map(value => [value.type, value.sequence])).toEqual([["hello", 0], ["status", 1], ["snapshot", 2]])
    expect(received[2].snapshot).toEqual(snapshot)
  } finally { consumer.cancel(); await reader.cancel() }
})

test("a procedure declaring object encoding negotiates compressed bounded answers and preserves typed read refusals", async () => {
  const { STREAM_OBJECT_CONTENT_TYPE, decodeStreamObjectText } = await import("../../../../packages/protocol/src/stream-objects")
  const { ConversationReadFailure } = await import("../../../../packages/protocol/src/conversation-pages")
  const answer = { epoch: 1, revision: 2, items: [{ role: "user", content: "page ".repeat(20_000) }] }
  const { socketPath } = await startTestDaemon({ "test.page": objectProcedure(async input => {
    if ((input as { cursor?: string }).cursor === "stale") throw new ConversationReadFailure("stale-cursor", "Timeline changed.")
    return answer
  }) })
  const request = (input: object) => call(socketPath, "/v1/rpc/test.page", {
    method: "POST", headers: { "content-type": "application/json", accept: STREAM_OBJECT_CONTENT_TYPE }, body: JSON.stringify(input),
  })
  const response = await request({ id: "conversation" })
  expect(response.status).toBe(200)
  expect(response.headers.get("content-type")).toBe(STREAM_OBJECT_CONTENT_TYPE)
  const body = await response.text()
  expect(Buffer.byteLength(body)).toBeLessThan(Buffer.byteLength(JSON.stringify(answer)))
  expect(await decodeStreamObjectText(body, { timers: testClock({ startsAt: 0 }).timers })).toEqual(answer)
  const failure = await request({ id: "conversation", read: "older", cursor: "stale" })
  expect(failure.status).toBe(400)
  expect(await failure.json()).toEqual({ error: { code: "stale-cursor", message: "Timeline changed." } })
})

test("a station held on another machine answers with its code and a host-naming sentence", async () => {
  const { stationHeldElsewhere } = await import("../../../../packages/protocol/src/station-refusals")
  const { socketPath } = await startTestDaemon({ "test.load": async () => { throw stationHeldElsewhere("alpha", "dev-box") } })
  const response = await rpc(socketPath, "test.load")
  expect(response.status).toBe(400)
  expect(await response.json()).toEqual({ error: { code: "station-held-elsewhere", message: '"alpha" is loaded on dev-box. Unload it there (Settings › Machines › Release) before loading it here.' } })
})

test("a rename another rename moved past answers with its code and the identity that stands, which a client rebuilds whole", async () => {
  const { IdentityRevisionMoved } = await import("../../../../packages/tend/src/identity-revision")
  const { decodeIdentityRevisionMoved } = await import("../../../../packages/protocol/src/identity-revision-wire")
  const current = { identityRevision: 2, displayName: "Theirs", subtitle: null, refs: [{ kind: "pr", id: "#7" }] }
  const { socketPath } = await startTestDaemon({ "test.rename": async () => { throw new IdentityRevisionMoved("s1", 1, current) } })
  const response = await rpc(socketPath, "test.rename")
  expect(response.status).toBe(400)
  const { error } = await response.json() as { error: { code: string; message: string; moved: unknown } }
  expect(error).toEqual({ code: "identity-revision-moved", message: expect.stringContaining('The session "s1" identity revision changed'), moved: { sessionId: "s1", expected: 1, current } })
  expect(decodeIdentityRevisionMoved(error.code, error.moved)?.current).toEqual(current)
})

test("a hosted transfer the host does not hold answers with its code", async () => {
  const { TransferNotHeld } = await import("../../../../packages/protocol/src/station-refusals")
  const { socketPath } = await startTestDaemon({ "test.sync": async () => { throw new TransferNotHeld() } })
  const response = await rpc(socketPath, "test.sync")
  expect(response.status).toBe(400)
  expect(await response.json()).toEqual({ error: { code: "transfer-not-held", message: "The hosted station transfer is not held." } })
})

const sealRequest = { version: 1 as const, machineId: "brian@dev.internal", installationId: "a".repeat(26), machineRouteId: "b".repeat(26) }
const sealPath = "/v1/machines/seal-binding"
test("machine seal binding is an exact public read on the private socket alone", async () => {
  let calls = 0
  const { server, socketPath } = await startTestDaemon({}, undefined, {}, undefined, { machineSealBinding: () => {
    calls++
    return { ...sealRequest, fingerprint: "c".repeat(32) }
  } })
  const init = { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(sealRequest) }
  const result = await call(socketPath, sealPath, init)
  expect(result.status).toBe(200)
  expect(result.headers.get("cache-control")).toBe("no-store")
  const health = await (await call(socketPath, "/v1/health")).json()
  expect(await result.json()).toEqual({ ...sealRequest, fingerprint: "c".repeat(32), daemonInstanceId: health.daemonInstanceId })
  const count = calls
  for (const authorization of ["", "Bearer agent", "Tend-Forwarded agent", `Tend-Publication ${"a".repeat(64)}`, "Bearer phone"]) {
    expect((await call(socketPath, sealPath, { ...init, headers: { ...init.headers, authorization } })).status).toBe(403)
  }
  expect((await server.arm.wire(new Request(`http://tend.local${sealPath}`, init), sealPath, { deviceId: "phone", name: "Phone" })).status).toBe(403)
  expect(calls).toBe(count)
  for (const field of ["machineId", "installationId", "machineRouteId"] as const) {
    const replacement = field === "machineId" ? "someone@else.internal" : "z".repeat(26)
    expect((await call(socketPath, sealPath, { ...init, body: JSON.stringify({ ...sealRequest, [field]: replacement }) })).status).toBe(409)
  }
  for (const body of ["{}", "null", "{", JSON.stringify({ ...sealRequest, secret: "never" })]) {
    expect((await call(socketPath, sealPath, { ...init, body })).status).toBe(400)
  }
  expect((await call(socketPath, sealPath, { ...init, body: " ".repeat(2049) })).status).toBe(413)
  expect((await call(socketPath, `${sealPath}?other=1`, init)).status).toBe(400)
  expect((await call(socketPath, `${sealPath}/`, init)).status).toBe(404)
  expect((await call(socketPath, "/v1/rpc/machine-seal-binding", init)).status).toBe(400)
})

test("machine seal binding refuses an unavailable owner or invalid public key", async () => {
  for (const machineSealBinding of [undefined, () => undefined, () => ({ ...sealRequest, fingerprint: "invalid" })]) {
    const { socketPath } = await startTestDaemon({}, undefined, {}, undefined, { machineSealBinding })
    expect((await call(socketPath, sealPath, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(sealRequest) })).status).toBe(machineSealBinding === undefined || machineSealBinding() === undefined ? 503 : 409)
  }
})

test("machine grants accept only the home capability over the private managed socket, never a phone or relay carrier", async () => {
  const stateDirectory = await mkdtemp(join(tmpdir(), "tend-machine-grants-wire-"))
  const homeToken = "b".repeat(64)
  const owner = await createMachineGrantOwner({ write: (path, text) => writeOwnerFile(path, text, 0o600),
    scope: runtime.scope("services"), stateDirectory,
    machineId: "brian@dev.internal", installationId: "a".repeat(26),
    capabilityDigest: createHash("sha256").update(homeToken).digest("hex"),
  })
  const { server, socketPath } = await startTestDaemon({}, undefined, {}, undefined, { machineGrants: owner })
  expect((await call(socketPath, MACHINE_GRANT_PATH, { method: "GET", headers: { "x-tend-home-grant": homeToken } })).status).toBe(409)
  const update = { version: 1, machineId: "brian@dev.internal", installationId: "a".repeat(26), revision: 1, grants: [] }
  const request = { method: "POST", headers: { "content-type": "application/json", "x-tend-home-grant": homeToken }, body: JSON.stringify(update) }
  const applied = await call(socketPath, MACHINE_GRANT_PATH, request)
  expect(applied.status).toBe(200)
  expect(await applied.json()).toEqual(owner.status(homeToken))
  expect((await call(socketPath, MACHINE_GRANT_PATH, { ...request, headers: { ...request.headers, "x-tend-home-grant": "c".repeat(64) } })).status).toBe(403)
  expect((await call(socketPath, MACHINE_GRANT_PATH, { ...request, headers: { ...request.headers, authorization: "Bearer agent" } })).status).toBe(403)
  const status = await call(socketPath, MACHINE_GRANT_PATH, { method: "GET", headers: { "x-tend-home-grant": homeToken } })
  expect(status.status).toBe(200)
  expect(await status.json()).toEqual(owner.status(homeToken))
  const gatewayRequest = new Request(`http://tend.local${MACHINE_GRANT_PATH}`, request)
  expect((await server.arm.wire(gatewayRequest, MACHINE_GRANT_PATH, { deviceId: "phone", name: "Phone" })).status).toBe(403)
  expect(owner.current().revision).toBe(1)
})

for (const retirement of ["timeout", "shutdown", "cancel-failure"] as const) {
  test(`machine seal binding ${retirement} drains an unfinished body without publishing its prefix`, async () => {
    const owner = createDaemonRuntime()
    const directory = await mkdtemp(join(tmpdir(), "tend-machine-binding-body-"))
    const socketPath = join(directory, "tend.sock")
    const writer = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: owner.scope("writer"), stateDirectory: directory })
    const clock = testClock({ startsAt: 0 })
    const bodyBound = boundArmed(clock)
    let calls = 0, cancelled = 0
    const body = new ReadableStream<Uint8Array>({
      start(controller) { controller.enqueue(new TextEncoder().encode(JSON.stringify(sealRequest))) },
      cancel() { cancelled++; if (retirement === "cancel-failure") throw new Error("body cancel refused") },
    })
    const server = await startDaemonServer({ attachmentBackend: NO_ATTACHMENTS,
      randomId: TEST_IDS,
      clock: bodyBound.clock,
      scope: owner.scope("services"), writer, socketPath, procedures: {},
      machineSealBinding: () => { calls++; return { ...sealRequest, fingerprint: "c".repeat(32) } },
      listen: options => Bun.serve({ ...options, fetch(request: Request) {
        return options.fetch(new Request(request.url, { method: "POST", headers: request.headers, body, signal: request.signal }))
      } } as unknown as Bun.Serve.Options<undefined>),
    })
    try {
      const response = call(socketPath, sealPath, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" })
      await bodyBound.armed
      let stopping: Promise<void> | undefined
      if (retirement === "shutdown") stopping = server.stop()
      else await clock.advance(PUBLICATION_BODY_TIMEOUT_MS)
      const status = await response.then(result => result.status, () => 500)
      expect(status).toBe(retirement === "timeout" ? 400 : 500)
      await stopping
      expect(calls).toBe(0)
      expect(cancelled).toBe(1)
      expect(body.locked).toBe(false)
    } finally {
      const outcomes = await Promise.allSettled([server.stop(), owner.dispose()])
      if (retirement !== "cancel-failure") {
        expect(outcomes.every(outcome => outcome.status === "fulfilled")).toBe(true)
      }
    }
  })
}

describe("board comments over the wire", () => {
  const TOKEN = "0123456789abcdef0123456789abcdef"
  const conversation = (id: string, token: string) => ({
    id,
    callsign: `called-${id}`,
    identityRevision: 0,
    displayName: id,
    alive: true,
    machine: "local",
    terminal: "fake",
    terminalSessionId: null,
    token,
    launch: { executable: "sh" },
    card: { station: null, agent: null }, asks: [], board: { template: { id: "blank", regions: [] }, proposals: [] },
    run: {
      kind: "conversation" as const,
      keepAlive: false, rest: { kind: "none" as const },
      program: "pi",
      sessionFile: `/state/${id}.jsonl`,
      summary: { status: "idle" as const, revision: 0, epoch: 1, pendingRequests: 0 },
    },
  })
  const commentWorld = async () => {
    const directory = await mkdtemp(join(tmpdir(), "tend-comments-wire-"))
    const socketPath = join(directory, "tend.sock")
    const writer = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory: directory })
    await writer.write((document) => ({
      ...document,
      stations: [{
        id: "workers", title: "Workers", updatedRevision: 0, draw: null, view: null, conditions: [],
        sessions: [conversation("sess-plan", TOKEN)],
      }],
    }))
    const grantStore = await openSessionGrantStore({ id: testIds(0), path: join(directory, "grants.json") })
    const grantJournal = await openGrantJournal({ ...GRANT_JOURNAL_BOUNDS, id: testIds(0), path: join(directory, "grant-calls.json") })
    const sessions = createSessionHost({ launchEnvironment: TEST_LAUNCH_ENVIRONMENT, randomId: TEST_IDS,  clock: testClock({ startsAt: 0 }), scope: runtime.scope("services"), writer, socketPath, grantStore, grantJournal })
    await sessions.verbsFor("workers").mintGrant!({
      sessionId: "sess-plan",
      for: "session",
      resources: ["@tool"],
      operations: ["board.comments.list", "board.comments.reply", "board.comments.resolve"],
      epoch: "review-comments",
    })
    const heard: Array<{ id: string; message: string }> = []
    sessions.wireConversations({
      deliverMail: async (id: string, message: string) => {
        heard.push({ id, message })
      },
    } as never)
    const server = await startDaemonServer({ attachmentBackend: NO_ATTACHMENTS,
      randomId: TEST_IDS,
      clock: testClock({ startsAt: 0 }),
      scope: runtime.scope("services"),
      socketPath,
      writer,
      procedures: buildProcedures({
        sessions,
        sessionFiles: createSessionFiles({ io: nodeSessionFilesIo, folderOf: launchedFolderOf(sessions, process.cwd()) }),
        agentToolInputs: sessions.toolSurfaceOf,
        drawStation: async () => {},
        actionTools: () => [],
        releaseMachinePin: async () => {}, restartStation: async () => {}, sendStationHome: async () => {},
        reloadStation: async () => ({ fingerprint: "unused", revision: 0 }),
      }),
      resolveAgent: (token) => sessions.resolveAgent(token),
    })
    running.push({ server, writer, sessions })
    const answer = async (response: Response) => {
      const body = await response.json() as unknown
      if (!response.ok) throw new Error((body as { error: { message: string } }).error.message)
      return body
    }
    const asPerson = (name: string, input: Record<string, unknown>) => rpc(socketPath, name, input).then(answer)
    const asAgent = (name: string, input: Record<string, unknown>) => agentRpc(socketPath, TOKEN, name, input).then(answer)
    await asPerson("board.patch", {
      session: "sess-plan",
      board: "review",
      create: true,
      ops: [{ op: "add", shape: { id: "page", kind: "html", x: 0, y: 0, w: 320, h: 200, html: "<h1 id=\"t\">Hi</h1>" } }],
    })
    return { socketPath, asPerson, asAgent, heard, sessions }
  }
  const boardOf = (lines: Array<Record<string, unknown>>) =>
    (lines[2]!.snapshot as { stations: Array<{ sessions: Array<{ conversation: { boards: Record<string, { comments?: Array<{ body: string; state: string }> }> } }> }> })
      .stations[0]!.sessions[0]!.conversation.boards.review!

  test("the person's stream carries a draft to every device; a session credential's stream never does", async () => {
    const { socketPath, asPerson } = await commentWorld()
    await asPerson("board.comments.draft", { session: "sess-plan", board: "review", id: "bc-sent", target: { shape: "page", at: { x: 10, y: 10 } }, body: "sent words" })
    await asPerson("board.comments.send", { session: "sess-plan", board: "review", to: "sess-plan" })
    await asPerson("board.comments.draft", { session: "sess-plan", board: "review", id: "bc-unsent", target: { shape: "page", element: { selector: "#t", text: "Hi" }, at: { x: 20, y: 12 } }, body: "UNSENT WORDS" })

    const person = boardOf(await readStreamLines(await call(socketPath, "/v1/board/stream"), 3))
    expect(person.comments?.map(({ body, state }) => ({ body, state }))).toEqual([
      { body: "sent words", state: "sent" },
      { body: "UNSENT WORDS", state: "draft" },
    ])
    const credentialed = await readStreamLines(
      await call(socketPath, "/v1/board/stream", { headers: { authorization: `Bearer ${TOKEN}` } }),
      3,
    )
    expect(JSON.stringify(credentialed)).not.toContain("UNSENT WORDS")
    expect(boardOf(credentialed).comments?.map(({ body }) => body)).toEqual(["sent words"])
  })

  test("a session credential lists, replies and resolves; drafting, sending and deleting are the person's alone", async () => {
    const { asPerson, asAgent, heard, sessions } = await commentWorld()
    const { comment } = await asPerson("board.comments.draft", {
      session: "sess-plan", board: "review", id: "bc-bigger", target: { shape: "page", at: { x: 10, y: 10 } }, body: "Bigger",
    }) as { comment: string }
    await asPerson("board.comments.draft", {
      session: "sess-plan", board: "review", id: "bc-bolder", target: { shape: "page", at: { x: 30, y: 10 } }, body: "Bolder",
    })
    expect(await asAgent("board.comments.list", {})).toEqual({ owner: { session: "sess-plan" }, boards: {} })
    await asPerson("board.comments.send", { session: "sess-plan", board: "review", to: "sess-plan" })
    await sessions.mailDelivery.settled()
    expect(heard).toHaveLength(1)
    expect(heard[0]!.id).toBe("sess-plan")
    expect(heard[0]!.message).toContain(`[tend board comments] 2 comments on board "review" of session sess-plan`)
    expect(heard[0]!.message).toContain(`1. ${comment} · shape "page" (html)`)
    const listed = await asAgent("board.comments.list", {}) as { boards: Record<string, { comments: Array<{ id: string }> }> }
    expect(listed.boards.review!.comments.map(({ id }) => id)).toEqual([comment, expect.any(String)])
    await asAgent("board.comments.reply", { board: "review", comment, body: "Done." })
    await asAgent("board.comments.resolve", { board: "review", comment })
    const resolved = await asPerson("board.comments.list", { session: "sess-plan", state: "resolved" }) as {
      boards: Record<string, { comments: Array<{ replies: unknown; resolvedBy: unknown }> }>
    }
    expect(resolved.boards.review!.comments[0]).toMatchObject({
      replies: [{ author: { session: "sess-plan" }, body: "Done." }],
      resolvedBy: { session: "sess-plan" },
    })
    for (const name of ["board.comments.draft", "board.comments.send", "board.comments.delete"]) {
      await expect(asAgent(name, { board: "review", comment, body: "x", to: "sess-plan" })).rejects.toThrow()
    }
    const tools = await asAgent("tools", {}) as { tools: Array<{ name: string }> }
    const names = tools.tools.map(({ name }) => name).filter((name) => name.startsWith("board.comments."))
    expect(names).toEqual(["board.comments.list", "board.comments.reply", "board.comments.resolve"])
  })
})

removeTemporaryDirectoriesAfterAll(async () => {
  await Promise.all(createdTemporaryDirectories.splice(0).map((directory) => removeTemporaryDirectory(directory, { recursive: true, force: true })))
})
