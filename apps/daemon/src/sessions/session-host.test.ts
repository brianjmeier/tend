import { createHash } from "node:crypto"
import { canonicalJson } from "../../../../packages/tend/src/canonical-json"
import { testIds } from "../test-support/ids"
import type { AgentProgram, GatedCall } from "../../../../packages/tend/src/index"
import { type IdentityRevisionMoved, isIdentityRevisionMoved } from "../../../../packages/tend/src/identity-revision"
const TEST_IDS = testIds(0)
import { keptBoard, keptTurn } from "../state/session-files"
import { afterAll as removeTemporaryDirectoriesAfterAll } from "bun:test"
import { STATION_CLOSURE } from "./session-mail"
import { rm as removeTemporaryDirectory } from "node:fs/promises"

const createdTemporaryDirectories: string[] = []
const mkdtemp = async (prefix: string): Promise<string> => {
  const directory = await createTemporaryDirectory(prefix)
  createdTemporaryDirectories.push(directory)
  return directory
}

import { beforeEach as beforeRuntime, afterEach as afterRuntime } from "bun:test"
import { createDaemonRuntime, type DaemonRuntime } from "../runtime/daemon-runtime"
import { OWNER_STOP_BOUND_MS } from "../runtime/shutdown-budget"
let runtime: DaemonRuntime
beforeRuntime(() => { runtime = createDaemonRuntime() })
afterRuntime(() => runtime.dispose())
import { describe, expect, test } from "bun:test"
import { mkdir, mkdtemp as createTemporaryDirectory, symlink, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { readdirSync } from "node:fs"
import { join } from "node:path"

import {
  ARCHIVE_CLEANUP_RETRY_MS,
  createSessionHost,
  FIRST_TURN_TOOLS_MS,
  GRANT_REVIEW_TIMEOUT_MS,
  type HostingPort,
  type SessionHost,
  type StartingAgentIdentity,
} from "./session-host"
import { isConfiguredAgentSession, mapConversationRun, projectSnapshot, SESSION_DESK_MAX_BYTES } from "../state/state-document"
import type { StationRecord, RawLaunchSessionRecord, SessionRecord, StateDocument } from "../state/state-document"
import { openStateWriter, type StateWriter } from "../state/state-writer"
import type { OwnerClock, Timers } from "../runtime/timers"
import { testClock, type TestClock } from "../../../../packages/protocol/src/test-clock"
import { CHECK_DEADLINE_MS } from "../permissions/call-gate"
import { makeTendHandle } from "./tend-handle"
import { openSessionGrantStore } from "./grant-store"
import { writeOwnerFile } from "../state/owner-file"
import { GRANT_JOURNAL_BOUNDS, openGrantJournal } from "./grant-journal"
import { fakeTerminalSpawn, gatedTerminalSpawn } from "../test-support/test-terminal"
import { SessionNotRunning } from "../../../../packages/protocol/src/station-refusals"
import type { Report } from "../runtime/report"
import type { Launch, RetirableTerminalSpawn, SessionRef, Terminal } from "../../../../packages/tend/src/index"
import { piTransport } from "../../../../packages/tend/src/agents"
import { SHIPPED_TERMINAL_PROGRAMS } from "../../../../packages/tend/src/terminals"
import { TEST_LAUNCH_ENVIRONMENT } from "../test-support/launch-environment"
import { launchEnvironmentOf } from "../runtime/launch-environment"

let sentKeys = 0
const nextKey = (): string => `send-${++sentKeys}`

const ADAPTER_TIMEOUT = "The terminal adapter did not answer within 5 seconds."

type ReportLine = readonly [message: string, detail: unknown]
const recorder = () => {
  const lines: ReportLine[] = []
  const report: Report = (message, detail) => { lines.push([message, detail]) }
  return { lines, report }
}
const fromHere = (reports: { readonly lines: readonly ReportLine[] }) => {
  const start = reports.lines.length
  return { get lines() { return reports.lines.slice(start) } }
}
const sessionHost = (
  options: Omit<Parameters<typeof createSessionHost>[0], "scope" | "socketPath" | "clock" | "randomId" | "launchEnvironment">
    & Partial<Pick<Parameters<typeof createSessionHost>[0], "scope" | "socketPath" | "clock" | "randomId" | "launchEnvironment">>,
) => createSessionHost({ launchEnvironment: TEST_LAUNCH_ENVIRONMENT, randomId: TEST_IDS,  report: recorder().report, scope: runtime.scope("services"), socketPath: "/tmp/test-tend.sock", clock: testClock({ startsAt: 0 }), ...options })
const rawSession = (session: SessionRecord): RawLaunchSessionRecord => {
  if (isConfiguredAgentSession(session)) {
    throw new Error("the fixture expects a raw launch record")
  }
  return session
}

const bareStation = (id: string): StationRecord => ({
  id,
  title: id,
  updatedRevision: 0,
  draw: null,
  view: null,
  conditions: [],
  sessions: [],
})

const fakeTerminal = (id = "fake") => {
  const spawns: Launch[] = []
  const kills: string[] = []
  const launchPaths: string[] = []
  const living = new Set<string>()
  let spawnFailure: string | undefined
  let aliveFailure: string | undefined
  let counter = 0
  const terminal: Terminal = {
    id,
    spawn: (launch, environment) => {
      launchPaths.push(`spawn ${environment.PATH}`)
      if (spawnFailure !== undefined) {
        return fakeTerminalSpawn(Promise.reject(new Error(spawnFailure)))
      }
      spawns.push(launch)
      counter += 1
      const name = `${id}-${counter}`
      living.add(name)
      return fakeTerminalSpawn(name, async (terminalSessionId) => {
        kills.push(terminalSessionId)
        living.delete(terminalSessionId)
      })
    },
    alive: async (sessionId, environment) => {
      launchPaths.push(`alive ${environment.PATH}`)
      if (aliveFailure !== undefined) throw new Error(aliveFailure)
      return living.has(sessionId)
    },
    kill: async (sessionId, environment) => {
      launchPaths.push(`kill ${environment.PATH}`)
      kills.push(sessionId)
      living.delete(sessionId)
    },
    attach: (sessionId) => ({ argv: [id, "attach", sessionId] }),
  }
  return {
    terminal,
    spawns,
    kills,
    launchPaths,
    living,
    failSpawns: (message?: string) => {
      spawnFailure = message
    },
    failAlive: (message?: string) => {
      aliveFailure = message
    },
  }
}

const unsyncedWrite: typeof writeOwnerFile = (path, contents, mode) => writeFile(path, contents, { mode })

const openWorld = async (
  options: {
    randomId?: () => string
    programAdapterBinDirectory?: string
    launchPath?: string
    orphanCleanupCapacity?: number
    clock?: OwnerClock
    grants?: boolean
    grantReadWork?: (kind: "visited" | "cloned") => void
    grantWrite?: (writer: StateWriter) => typeof writeOwnerFile
  } = {},
) => {
  const directory = await mkdtemp(join(tmpdir(), "tend-sessions-"))
  const reports = recorder()
  const writer = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory: directory, report: reports.report })
  await writer.write((document) => ({
    ...document,
    stations: [bareStation("workers"), bareStation("planner")],
  }))
  const fake = fakeTerminal()
  const grantStore = options.grants ? await openSessionGrantStore({ id: testIds(0), path: join(directory, "grants.json"), ...(options.grantWrite === undefined ? {} : { write: options.grantWrite(writer) }) }) : undefined
  const grantJournal = options.grants ? await openGrantJournal({ ...GRANT_JOURNAL_BOUNDS, id: testIds(0), path: join(directory, "grant-calls.json"), write: unsyncedWrite, observeRead: options.grantReadWork }) : undefined
  const { grants: _grants, grantReadWork: _grantReadWork, grantWrite: _grantWrite, launchPath, ...hostOptions } = options
  const host = sessionHost({
    writer,
    report: reports.report,
    ...hostOptions,
    ...(launchPath === undefined ? {} : { launchEnvironment: launchEnvironmentOf({ PATH: launchPath }) }),
    ...(grantStore === undefined ? {} : { grantStore }),
    ...(grantJournal === undefined ? {} : { grantJournal }),
  })
  host.registerAdapter("workers", fake.terminal)
  host.registerAdapter("planner", fake.terminal)
  return { directory, writer, host, fake, reports, grantStore, grantJournal }
}

test("a station can grant only its own session, and a foreign station cannot revoke it", async () => {
  const { host, grantStore } = await openWorld({ grants: true })
  const session = await host.verbsFor("workers").spawn({ displayName: "Double", launch: { executable: "/bin/sh", args: [], cwd: "/tmp" } })
  const input = { sessionId: session.id, for: "user" as const, resources: ["worker-one"], operations: ["sessions.prompt"], epoch: "afk-one" }
  await expect(host.verbsFor("planner").mintGrant!(input)).rejects.toThrow('belongs to "workers"')
  const grant = await host.verbsFor("workers").mintGrant!(input)
  const use = { sessionId: session.id, issuer: "workers", operation: "sessions.prompt", resource: "worker-one" }
  expect(await grantStore!.authorize(use)).toBe(true)
  await host.verbsFor("planner").revokeGrant!({ id: grant.id })
  expect(await grantStore!.authorize(use)).toBe(true)
  await host.verbsFor("workers").revokeGrant!({ id: grant.id })
  expect(await grantStore!.authorize(use)).toBe(false)
})

test("a station cannot mint into the epochs Tend declares for a session, whose revocations compaction does not keep", async () => {
  const { host, grantStore } = await openWorld({ grants: true })
  const session = await host.verbsFor("workers").spawn({ displayName: "Double", launch: { executable: "/bin/sh", args: [], cwd: "/tmp" } })
  const input = { sessionId: session.id, for: "user" as const, resources: ["worker-one"], operations: ["sessions.prompt"], epoch: "declared:mine" }
  await expect(host.verbsFor("workers").mintGrant!(input)).rejects.toThrow("declared:")
  expect(await grantStore!.list()).toEqual([])
})

test("a forged issuer cannot survive a mint or a move", async () => {
  const { host, grantStore } = await openWorld({ grants: true })
  host.wireHosting(hostingPort({ declaredFacts: () => ({ machine: "local", terminal: "fake" }) }))
  const session = await host.verbsFor("workers").spawn({ displayName: "Worker", launch: { executable: "sh" } })
  const input = { sessionId: session.id, for: "user" as const, resources: ["recipient"],
    operations: ["sessions.send"], epoch: "forged", issuer: "planner" }
  const redundant = { ...input, issuer: "workers" }
  await expect(host.verbsFor("workers").mintGrant!(input)).rejects.toThrow("issuer")
  await expect(host.verbsFor("workers").mintGrant!(redundant)).rejects.toThrow("issuer")
  expect(await grantStore!.list()).toEqual([])
  const grant = await host.verbsFor("workers").mintGrant!({ sessionId: session.id, for: "user", resources: ["recipient"],
    operations: ["sessions.send"], epoch: "clean" })
  expect((await grantStore!.list()).find((entry) => entry.id === grant.id)?.issuer).toBe("workers")
  await host.userVerbs().move(session.id, "planner")
  expect((await grantStore!.list()).filter((entry) => entry.state === "active")).toEqual([])
})

test("a session moved to the station that already holds it stays there once, and no arrival runs", async () => {
  const { host, writer } = await openWorld()
  const arrivals: string[] = []
  host.wireHosting(hostingPort({
    declaredFacts: () => ({ machine: "local", terminal: "fake" }),
    runArrival: async (stationId) => { arrivals.push(stationId) },
  }))
  const session = await host.verbsFor("workers").spawn({ displayName: "Worker", launch: { executable: "sh" } })
  const before = projectSnapshot(writer.current())
  await host.userVerbs().move(session.id, "workers")
  const held = projectSnapshot(writer.current()).stations.map((station) => [station.id, station.sessions.map((each) => each.id)])
  expect(held).toEqual([["workers", [session.id]], ["planner", []]])
  expect(writer.current().revision).toBe(before.revision)
  expect(arrivals).toEqual([])
})

test("a paused admission serializes journal commit with revocation and move", async () => {
  const { host, grantStore, grantJournal } = await openWorld({ grants: true })
  host.wireHosting(hostingPort({ declaredFacts: () => ({ machine: "local", terminal: "fake" }) }))
  const session = await host.verbsFor("workers").spawn({ displayName: "Worker", launch: { executable: "sh" } })
  const grant = await host.verbsFor("workers").mintGrant!({ sessionId: session.id, for: "user", resources: ["recipient"],
    operations: ["sessions.send"], epoch: "first" })
  let release!: () => void
  let entered!: () => void
  const held = new Promise<void>((resolve) => { release = resolve })
  const started = new Promise<void>((resolve) => { entered = resolve })
  const journal = grantJournal!
  const admit = journal.admit
  journal.admit = async (input) => { entered(); await held; return admit(input) }
  const revokeGrant = grantStore!.revoke
  let revokeEntered = false
  grantStore!.revoke = (input) => { revokeEntered = true; return revokeGrant(input) }
  const use = { issuer: "workers", sessionId: session.id, for: "user" as const, policy: null,
    operation: "sessions.send", resource: "recipient", input: { text: "hello" } }
  let ran = false
  const first = host.admitGrantedCall(use, async () => { ran = true })
  await started
  const revoke = host.verbsFor("workers").revokeGrant!({ id: grant.id })
  const move = host.userVerbs().move(session.id, "planner")
  expect(revokeEntered).toBe(false)
  release()
  await first
  await revoke
  await move
  expect(ran).toBe(true)
  expect((await journal.list())).toHaveLength(1)
  expect(await grantStore!.authorize(use)).toBe(false)
  await expect(host.admitGrantedCall(use, async () => {})).rejects.toThrow("The Tend session credential has no current grant for that procedure.")
  expect((await journal.list())).toHaveLength(1)
})

test("a granted call with a 100 KiB input runs, and the journal keeps the real input's hash", async () => {
  const { host, grantJournal } = await openWorld({ grants: true })
  host.wireHosting(hostingPort({ declaredFacts: () => ({ machine: "local", terminal: "fake" }) }))
  const session = await host.verbsFor("workers").spawn({ displayName: "Worker", launch: { executable: "sh" } })
  await host.verbsFor("workers").mintGrant!({ sessionId: session.id, for: "user", resources: ["recipient"], operations: ["sessions.send"], epoch: "first" })
  const input = { blocks: [{ html: "x".repeat(50 * 1024) }, { html: "y".repeat(50 * 1024) }] }
  let ran = false
  await host.admitGrantedCall({ issuer: "workers", sessionId: session.id, for: "user", operation: "sessions.send", resource: "recipient", input, policy: null }, async () => { ran = true })
  expect(ran).toBe(true)
  const [call] = await grantJournal!.sessionTail(session.id, 1)
  expect(call!.inputHash).toBe(createHash("sha256").update(canonicalJson(input)).digest("hex"))
  expect(call!.outcome).toBe("succeeded")
})

test("a granted call keeps why it threw, and nothing of what a call that succeeded returned", async () => {
  const { host, grantJournal } = await openWorld({ grants: true })
  host.wireHosting(hostingPort({ declaredFacts: () => ({ machine: "local", terminal: "fake" }) }))
  const session = await host.verbsFor("workers").spawn({ displayName: "Worker", launch: { executable: "sh" } })
  await host.verbsFor("workers").mintGrant!({ sessionId: session.id, for: "user", resources: ["recipient"], operations: ["sessions.send"], epoch: "first" })
  const use = { issuer: "workers", sessionId: session.id, for: "user" as const, operation: "sessions.send", resource: "recipient", input: { text: "hello" }, policy: null }
  await host.admitGrantedCall(use, async () => ({ sent: true }))
  await expect(host.admitGrantedCall(use, async () => { throw new Error("#3820 is an ADR: its Push is your own, from its desk.") })).rejects.toThrow("is an ADR")
  expect((await grantJournal!.sessionTail(session.id, 5)).map((call) => [call.outcome, call.answer])).toEqual([
    ["succeeded", null],
    ["unknown", "#3820 is an ADR: its Push is your own, from its desk."],
  ])
})

describe("a reviewed grant", () => {
  const reviewedWorld = async (review: HostingPort["runGrantReview"], timers?: Timers) => {
    const world = await openWorld({ grants: true, ...(timers === undefined ? {} : { clock: { now: () => 0, ...timers } }) })
    world.host.wireHosting(hostingPort({ declaredFacts: () => ({ machine: "local", terminal: "fake" }), runGrantReview: review }))
    const double = await world.host.verbsFor("workers").spawn({ displayName: "Double", launch: { executable: "sh" } })
    const grant = await world.host.verbsFor("workers").mintGrant!({ sessionId: double.id, for: "session", resources: ["worker"],
      operations: ["sessions.send"], epoch: "afk-one", review: "issuer" })
    const use = { issuer: "workers", sessionId: double.id, for: "session" as const, policy: null,
      operation: "sessions.send", resource: "worker", input: { id: "worker", body: "merge it" } }
    return { ...world, double, grant, use }
  }

  test("an allowed call runs and its verdict is journaled beside it", async () => {
    const heard: unknown[] = []
    const { host, grantJournal, grant, use, double } = await reviewedWorld(async (issuer, call) => { heard.push({ issuer, call }); return { allow: true } })
    expect(await host.admitGrantedCall(use, async () => "sent")).toBe("sent")
    expect(heard).toEqual([{ issuer: "workers", call: {
      grant: { id: grant.id, epoch: "afk-one", resources: ["worker"], operations: ["sessions.send"] },
      call: { sessionId: double.id, operation: "sessions.send", resource: "worker", input: { id: "worker", body: "merge it" } },
    } }])
    expect(await grantJournal!.list()).toMatchObject([{ grantId: grant.id, outcome: "succeeded", review: { verdict: "allowed" } }])
  })

  test("a refusal never runs the call and tells the caller the reason in plain words", async () => {
    const { writer, host, grantJournal, use } = await reviewedWorld(async () => ({ allow: false, reason: "Merging is the person's call." }))
    let ran = false
    const refusal = await host.admitGrantedCall(use, async () => { ran = true }).catch((error: Error) => error.message)
    expect(ran).toBe(false)
    expect(refusal).toContain("CALL_REFUSED")
    expect(refusal).toContain("Operation: sessions.send")
    expect(refusal).toContain("Reason: Merging is the person's call.")
    expect(refusal).toContain("Do not retry this call or variants")
    expect(await grantJournal!.list()).toMatchObject([{ outcome: "refused", review: { verdict: "refused", reason: "Merging is the person's call." } }])
    const issuer = makeTendHandle({ running: STATION_CLOSURE, stationId: "workers", writer, sessionVerbs: host.verbsFor("workers") })
    const [call] = (await issuer.grants.calls()).calls
    expect(call).toMatchObject({ outcome: "refused", epoch: "afk-one", review: { verdict: "refused", reason: "Merging is the person's call." } })
    expect(JSON.stringify(call)).not.toContain("merge it")
  })

  test("a reviewer that throws, answers nonsense, or is absent fails closed", async () => {
    for (const [review, diagnostic] of [
      [async () => { throw new Error("model route down") }, "model route down"],
      [async () => ({ allow: false }), "The review answered neither { allow: true } nor { allow: false, reason }."],
      [async () => { throw new Error('The station "workers" declares no grantReview.') }, "declares no grantReview"],
    ] as const) {
      const { host, grantJournal, use } = await reviewedWorld(review as HostingPort["runGrantReview"])
      let ran = false
      const refusal = await host.admitGrantedCall(use, async () => { ran = true }).catch((error: Error) => error.message)
      expect(ran).toBe(false)
      expect(refusal).toContain("CALL_REVIEW_UNAVAILABLE")
      expect(refusal).toContain(diagnostic)
      expect(await grantJournal!.list()).toMatchObject([{ outcome: "refused", review: { verdict: "failed" } }])
    }
    const { host, use } = await reviewedWorld(undefined)
    await expect(host.admitGrantedCall(use, async () => {})).rejects.toThrow("CALL_REVIEW_UNAVAILABLE")
  })

  test("a reviewer that outlasts its bound fails closed", async () => {
    const scheduled: Array<{ callback: () => void; delayMs: number }> = []
    const timers: Timers = { setTimeout: (callback, delayMs) => { scheduled.push({ callback, delayMs }); return callback }, clearTimeout: () => {} }
    let reached!: () => void
    const reviewing = new Promise<void>((resolve) => { reached = resolve })
    const { host, grantJournal, use } = await reviewedWorld(() => { reached(); return new Promise(() => {}) }, timers)
    const admission = host.admitGrantedCall(use, async () => {}).catch((error: Error) => error.message)
    await reviewing
    await Promise.resolve()
    const deadline = scheduled.find((entry) => entry.delayMs === GRANT_REVIEW_TIMEOUT_MS)!
    expect(GRANT_REVIEW_TIMEOUT_MS).toBe(120_000)
    deadline.callback()
    expect(await admission).toContain("did not answer within 2 minutes")
    expect(await grantJournal!.list()).toMatchObject([{ outcome: "refused", review: { verdict: "failed", reason: "The review did not answer within 2 minutes." } }])
  })

  test("a grant revoked while its review runs admits nothing", async () => {
    let revoke!: () => Promise<void>
    const { host, grantJournal, use } = await reviewedWorld(async () => { await revoke(); return { allow: true } })
    revoke = () => host.verbsFor("workers").revokeGrant!({ sessionId: use.sessionId, epoch: "afk-one" })
    let ran = false
    await expect(host.admitGrantedCall(use, async () => { ran = true })).rejects.toThrow("no current grant")
    expect(ran).toBe(false)
    expect(await grantJournal!.list()).toEqual([])
  })

  test("an unreviewed grant never asks the reviewer", async () => {
    let asked = 0
    const { host, double } = await reviewedWorld(async () => { asked += 1; return { allow: true } })
    await host.verbsFor("workers").mintGrant!({ sessionId: double.id, for: "session", resources: ["other"], operations: ["sessions.send"], epoch: "plain" })
    await host.admitGrantedCall({ issuer: "workers", sessionId: double.id, for: "session", operation: "sessions.send", resource: "other", input: {}, policy: null }, async () => {})
    expect(asked).toBe(0)
  })
})

test("a revocation that wins the session order refuses later admission", async () => {
  const { host, grantJournal } = await openWorld({ grants: true })
  const session = await host.verbsFor("workers").spawn({ displayName: "Worker", launch: { executable: "sh" } })
  const grant = await host.verbsFor("workers").mintGrant!({ sessionId: session.id, for: "user", resources: ["recipient"],
    operations: ["sessions.send"], epoch: "first" })
  const use = { issuer: "workers", sessionId: session.id, for: "user" as const, policy: null,
    operation: "sessions.send", resource: "recipient", input: { text: "late" } }
  await host.verbsFor("workers").revokeGrant!({ id: grant.id })
  let ran = false
  await expect(host.admitGrantedCall(use, async () => { ran = true })).rejects.toThrow("no current grant")
  expect(ran).toBe(false)
  expect(await grantJournal!.list()).toEqual([])
})

test("revoking an archived session's epoch still fences it after restore and revive", async () => {
  const { writer, host, grantStore, grantJournal } = await openWorld({ grants: true })
  const session = await host.verbsFor("workers").spawn({ displayName: "Double", launch: { executable: "sh" } })
  const scope = { sessionId: session.id, for: "user" as const, resources: ["recipient"],
    operations: ["sessions.send"], epoch: "afk-one" }
  const grant = await host.verbsFor("workers").mintGrant!(scope)
  const use = { issuer: "workers", sessionId: session.id, for: "user" as const, policy: null,
    operation: "sessions.send", resource: "recipient", input: { text: "late" } }
  expect(await host.resolveGrant(use)).toMatchObject({ id: grant.id })

  await host.verbsFor("workers").archive(session.id)
  expect(writer.current().archived[0]?.session.id).toBe(session.id)
  await host.verbsFor("workers").revokeGrant!({ sessionId: session.id, epoch: scope.epoch })
  expect((await grantStore!.list()).find((entry) => entry.id === grant.id)?.state).toBe("revoked")
  await host.userVerbs().restore(session.id)
  await host.verbsFor("workers").revive(session.id, { then: "continue" })
  expect(sessionsOf(writer, "workers")[0]?.alive).toBe(true)

  let ran = false
  await expect(host.admitGrantedCall(use, async () => { ran = true })).rejects.toThrow("no current grant")
  expect(ran).toBe(false)
  expect(await grantJournal!.list()).toEqual([])
  await expect(host.verbsFor("workers").mintGrant!(scope)).rejects.toThrow("revoked")
})

test("a grant from an old owner stays revoked after a session moves away and back", async () => {
  const { host, grantStore } = await openWorld({ grants: true })
  host.wireHosting(hostingPort({ declaredFacts: (stationId) =>
    stationId === "workers" || stationId === "planner" ? { machine: "local", terminal: "fake" } : undefined }))
  const session = await host.verbsFor("workers").spawn({ displayName: "Worker", launch: { executable: "sh" } })
  const use = { issuer: "workers", sessionId: session.id, for: "session" as const, policy: null,
    operation: "sessions.send", resource: "recipient" }
  const old = await host.verbsFor("workers").mintGrant!({ sessionId: session.id, for: "session", resources: ["recipient"],
    operations: ["sessions.send"], epoch: "before-move" })
  expect(await host.resolveGrant(use)).toMatchObject({ id: old.id })
  await host.userVerbs().move(session.id, "planner")
  expect(await grantStore!.authorize(use)).toBe(false)
  await host.userVerbs().move(session.id, "workers")
  expect(await host.resolveGrant(use)).toBeUndefined()
  await expect(host.verbsFor("workers").mintGrant!({ sessionId: session.id, for: "session", resources: ["recipient"],
    operations: ["sessions.send"], epoch: "before-move" })).rejects.toThrow("revoked")
  const fresh = await host.verbsFor("workers").mintGrant!({ sessionId: session.id, for: "session", resources: ["recipient"],
    operations: ["sessions.send"], epoch: "after-return" })
  expect(await host.resolveGrant(use)).toMatchObject({ id: fresh.id })
})

test("a station re-evaluates an existing session and writes only when exact scopes change", async () => {
  const { host, grantStore } = await openWorld({ grants: true })
  const session = await host.verbsFor("workers").spawn({ displayName: "Existing", launch: { executable: "sh" } })
  let resource = "first"
  let calls = 0
  host.wireHosting(hostingPort({
    declaredFacts: (stationId) => stationId === "workers" || stationId === "planner"
      ? { machine: "local", terminal: "fake" } : undefined,
    sessionCapabilityGeneration: (stationId) => stationId === "workers" ? "workers-one" : "planner-one",
    runSessionCapabilities: async (stationId) => {
      calls += 1
      return [{ resources: [stationId === "workers" ? resource : "second"], operations: ["sessions.send"] }]
    },
  }))
  const first = { issuer: "workers", sessionId: session.id, for: "session" as const,
    operation: "sessions.send", resource: "first" }
  await Promise.all([host.ensureAgentCapabilities(session.id, "workers"), host.ensureAgentCapabilities(session.id, "workers")])
  expect(calls).toBe(2)
  const original = await host.resolveGrant(first)
  expect(original).toBeDefined()
  await host.ensureAgentCapabilities(session.id, "workers")
  expect(calls).toBe(3)
  expect(await host.resolveGrant(first)).toMatchObject({ id: original!.id })
  resource = "third"
  await host.ensureAgentCapabilities(session.id, "workers")
  expect(calls).toBe(4)
  expect(await host.resolveGrant(first)).toBeUndefined()
  expect(await host.resolveGrant({ ...first, resource: "third" })).toBeDefined()
  expect((await grantStore!.list()).filter((grant) => grant.state === "active" && grant.sessionId === session.id)).toHaveLength(1)
  await host.userVerbs().move(session.id, "planner")
  expect(await grantStore!.authorize(first)).toBe(false)
  await host.ensureAgentCapabilities(session.id, "planner")
  expect(calls).toBe(5)
  await host.userVerbs().move(session.id, "workers")
  await host.ensureAgentCapabilities(session.id, "workers")
  expect(calls).toBe(6)
  expect(await host.resolveGrant({ ...first, resource: "third" })).toBeDefined()
})

test("session mail policy is reevaluated, defaults only by declaration, and rejects invalid answers", async () => {
  const { host } = await openWorld({ grants: true })
  const session = await host.verbsFor("workers").spawn({ displayName: "Mail scope", launch: { executable: "sh" } })
  let policy: unknown = "granted"
  let calls = 0
  host.wireHosting(hostingPort({
    declaredFacts: () => ({ machine: "local", terminal: "fake" }),
    sessionCapabilityGeneration: () => "workers-activation",
    runSessionCapabilities: async () => [],
    runSessionMailPolicy: async (_stationId, current) => {
      calls += 1
      expect(current).toMatchObject({ id: session.id, displayName: "Mail scope", alive: true })
      return policy as "base" | "granted"
    },
  }))
  expect(await host.ensureAgentCapabilities(session.id, "workers")).toBe("granted")
  policy = "base"
  expect(await host.ensureAgentCapabilities(session.id, "workers")).toBe("base")
  policy = "invented"
  await expect(host.ensureAgentCapabilities(session.id, "workers")).rejects.toThrow('sessionCapabilities.mail must return "base" or "granted".')
  expect(calls).toBe(3)
})

test("snapshot churn reevaluates both capability callbacks before committing fresh scopes", async () => {
  const { host, writer, grantStore } = await openWorld({ grants: true })
  const session = await host.verbsFor("workers").spawn({ displayName: "Stable owner", launch: { executable: "sh" } })
  const entered = Promise.withResolvers<void>()
  const release = Promise.withResolvers<void>()
  let calls = 0, mailCalls = 0
  const resource = () => writer.current().stations.find(station => station.id === "planner")!.draw === null ? "before" : "after"
  host.wireHosting(hostingPort({
    declaredFacts: () => ({ machine: "local", terminal: "fake" }),
    runSessionCapabilities: async () => {
      const sampled = resource()
      if (++calls === 1) { entered.resolve(); await release.promise }
      return [{ resources: [sampled], operations: ["sessions.send"] }]
    },
    runSessionMailPolicy: async () => { mailCalls++; return resource() === "before" ? "base" : "granted" },
  }))
  const checking = host.ensureAgentCapabilities(session.id, "workers")
  await entered.promise
  await writer.write(document => ({ ...document, stations: document.stations.map(station =>
    station.id === "planner" ? { ...station, draw: { changed: true } } : station) }))
  release.resolve()
  expect(await checking).toBe("granted")
  expect(calls).toBe(2)
  expect(mailCalls).toBe(2)
  expect((await grantStore!.list()).filter(grant => grant.state === "active").map(grant => grant.resources))
    .toEqual([["after"]])
})

test("prepared mail binds the successful reevaluation snapshot and its own reconciled grants", async () => {
  const { host, writer } = await openWorld({ grants: true })
  const sender = await host.verbsFor("workers").spawn({ displayName: "Sender", launch: { executable: "sh" } })
  const recipient = await host.verbsFor("workers").spawn({ displayName: "Recipient", launch: { executable: "sh" } })
  const entered = Promise.withResolvers<void>()
  const release = Promise.withResolvers<void>()
  let calls = 0, mailCalls = 0
  host.wireHosting(hostingPort({
    declaredFacts: () => ({ machine: "local", terminal: "fake" }),
    runSessionCapabilities: async () => { calls++; return [{ resources: ["@tool"], operations: ["board.read"] }] },
    runSessionMailPolicy: async () => {
      const changed = writer.current().stations.find(station => station.id === "planner")!.draw !== null
      if (++mailCalls === 1) { entered.resolve(); await release.promise }
      return changed ? "base" : "granted"
    },
  }))
  const preparing = host.prepareAgentMail(sender.id, "workers")
  await entered.promise
  await writer.write(document => ({ ...document, stations: document.stations.map(station =>
    station.id === "planner" ? { ...station, draw: { changed: true } } : station) }))
  release.resolve()
  const admission = await preparing
  expect(admission.policy).toBe("base")
  expect(calls).toBe(2)
  expect(mailCalls).toBe(2)
  expect(admission.assertBaseLive).not.toThrow()
  await host.mail.send({ requestId: nextKey(), id: recipient.id, body: "Fresh base mail", delivery: "queue", when: "now" },
    { kind: "agent", sessionId: sender.id }, { assertLive: admission.assertBaseLive })
  expect(sessionsOf(writer, "workers").find(session => session.id === recipient.id)!.mail!.messages).toHaveLength(1)
  expect(admission.assertBaseLive).toThrow("mail authority changed")
})

test("board churn that leaves the declaration unchanged commits it on the repeated round", async () => {
  const { host, writer, grantStore } = await openWorld({ grants: true })
  const session = await host.verbsFor("workers").spawn({ displayName: "Churn", launch: { executable: "sh" } })
  let calls = 0
  host.wireHosting(hostingPort({
    declaredFacts: () => ({ machine: "local", terminal: "fake" }),
    runSessionCapabilities: async () => {
      calls++
      await writer.write(document => ({ ...document, stations: document.stations.map(station =>
        station.id === "planner" ? { ...station, draw: { calls } } : station) }))
      return [{ resources: ["target"], operations: ["sessions.send"] }]
    },
  }))
  expect(await host.ensureAgentCapabilities(session.id, "workers")).toBe("base")
  expect(calls).toBe(2)
  expect((await grantStore!.list()).filter(grant => grant.state === "active").map(grant => grant.resources)).toEqual([["target"]])
})

test("board churn that changes the declaration every round refuses bounded reevaluation without any declared grant", async () => {
  const { host, writer, grantStore } = await openWorld({ grants: true })
  const session = await host.verbsFor("workers").spawn({ displayName: "Churn", launch: { executable: "sh" } })
  let calls = 0
  host.wireHosting(hostingPort({
    declaredFacts: () => ({ machine: "local", terminal: "fake" }),
    runSessionCapabilities: async () => {
      calls++
      await writer.write(document => ({ ...document, stations: document.stations.map(station =>
        station.id === "planner" ? { ...station, draw: { calls } } : station) }))
      return [{ resources: [`target-${calls}`], operations: ["sessions.send"] }]
    },
  }))
  await expect(host.ensureAgentCapabilities(session.id, "workers")).rejects.toThrow("snapshot kept changing")
  expect(calls).toBe(4)
  expect(await grantStore!.list()).toEqual([])
})

test("snapshot churn during mint revokes the new partial scope, and the round that repeats it commits while the session's own summary holds", async () => {
  const { host, writer, grantStore } = await openWorld({ grants: true })
  const session = await host.verbsFor("workers").spawn({ displayName: "Mint race", launch: { executable: "sh" } })
  let calls = 0, writes = 0, invoked = false
  host.wireHosting(hostingPort({
    declaredFacts: () => ({ machine: "local", terminal: "fake" }),
    runSessionCapabilities: async () => {
      calls++
      return [{ resources: ["first"], operations: ["sessions.send"] }, { resources: ["second"], operations: ["sessions.send"] }]
    },
  }))
  const mint = grantStore!.mint
  grantStore!.mint = async input => {
    const minted = await mint(input)
    writes++
    await writer.write(document => ({ ...document, stations: document.stations.map(station =>
      station.id === "planner" ? { ...station, draw: { writes } } : station) }))
    return minted
  }
  await expect(host.ensureAgentCapabilities(session.id, "workers")).resolves.toBe("base")
  expect(calls).toBe(2)
  const grants = await grantStore!.list()
  expect(grants.filter(grant => grant.state === "revoked").map(grant => grant.resources)).toEqual([["first"]])
  expect(grants.filter(grant => grant.state === "active").map(grant => grant.resources)).toEqual([["first"], ["second"]])
  const use = { issuer: "workers", sessionId: session.id, for: "session" as const, policy: null, operation: "sessions.send", resource: "first" }
  await host.admitGrantedCall({ ...use, input: {} }, async () => { invoked = true })
  expect(invoked).toBe(true)
})

test("a rolled-back declaration reevaluates both callbacks and activates only the new snapshot", async () => {
  const { host, writer, grantStore } = await openWorld({ grants: true })
  const session = await host.verbsFor("workers").spawn({ displayName: "Rollback", launch: { executable: "sh" } })
  let calls = 0, policies = 0, writes = 0
  host.wireHosting(hostingPort({
    declaredFacts: () => ({ machine: "local", terminal: "fake" }),
    runSessionCapabilities: async () => {
      calls++
      const resource = writer.current().stations.find(station => station.id === "planner")!.draw === null ? "before" : "after"
      return [{ resources: [resource], operations: ["sessions.send"] }]
    },
    runSessionMailPolicy: async () => { policies++; return "base" },
  }))
  const mint = grantStore!.mint
  grantStore!.mint = async input => {
    const result = await mint(input)
    if (++writes === 1) await writer.write(document => ({ ...document, stations: document.stations.map(station =>
      station.id === "planner" ? { ...station, draw: { changed: true } } : station) }))
    return result
  }
  expect(await host.ensureAgentCapabilities(session.id, "workers")).toBe("base")
  expect(calls).toBe(2)
  expect(policies).toBe(2)
  expect((await grantStore!.list()).map(grant => ({ resources: grant.resources, state: grant.state })))
    .toEqual([{ resources: ["before"], state: "revoked" }, { resources: ["after"], state: "active" }])
})

test.each(["displayName", "subtitle", "refs"] as const)("an async %s change reevaluates the declaration against the fresh summary", async change => {
  const { host, writer, grantStore } = await openWorld({ grants: true })
  const session = await host.verbsFor("workers").spawn({ displayName: "Original", launch: { executable: "sh" } })
  const entered = Promise.withResolvers<void>()
  const release = Promise.withResolvers<void>()
  const seen: string[] = []
  host.wireHosting(hostingPort({
    declaredFacts: () => ({ machine: "local", terminal: "fake" }),
    runSessionCapabilities: async (_stationId, summary) => {
      const sampled = JSON.stringify([summary.displayName, summary.subtitle, summary.refs])
      seen.push(sampled)
      entered.resolve()
      await release.promise
      return [{ resources: [sampled], operations: ["sessions.send"] }]
    },
  }))
  const checking = host.ensureAgentCapabilities(session.id, "workers")
  await entered.promise
  await writer.write(document => ({ ...document, stations: document.stations.map(station => ({
    ...station, sessions: station.sessions.map(current => current.id !== session.id ? current
      : change === "displayName" ? { ...current, displayName: "Changed" }
      : change === "subtitle" ? { ...current, subtitle: "Changed" }
      : { ...current, refs: [{ kind: "opaque", id: "changed" }] }),
  })) }))
  release.resolve()
  expect(await checking).toBe("base")
  expect(seen).toHaveLength(2)
  expect((await grantStore!.list()).filter(grant => grant.state === "active").map(grant => grant.resources)).toEqual([[seen[1]!]])
})

test("capability reevaluation hard-refuses an async alive change", async () => {
  const { host, writer, grantStore } = await openWorld({ grants: true })
  const session = await host.verbsFor("workers").spawn({ displayName: "Original", launch: { executable: "sh" } })
  const entered = Promise.withResolvers<void>()
  const release = Promise.withResolvers<void>()
  let calls = 0
  host.wireHosting(hostingPort({
    declaredFacts: () => ({ machine: "local", terminal: "fake" }),
    runSessionCapabilities: async () => { calls++; entered.resolve(); await release.promise; return [{ resources: ["target"], operations: ["sessions.send"] }] },
  }))
  const checking = host.ensureAgentCapabilities(session.id, "workers")
  await entered.promise
  await writer.write(document => ({ ...document, stations: document.stations.map(station => ({
    ...station, sessions: station.sessions.map(current => current.id === session.id ? { ...current, alive: false } : current),
  })) }))
  release.resolve()
  await expect(checking).rejects.toThrow("changed during declaration")
  expect(calls).toBe(1)
  expect(await grantStore!.list()).toEqual([])
})

test("session mail policy follows the current owner and is re-evaluated after revive", async () => {
  const { host, writer } = await openWorld({ grants: true })
  const session = await host.verbsFor("workers").spawn({ displayName: "Move mail policy", launch: { executable: "sh" } })
  const policies: string[] = []
  host.wireHosting(hostingPort({
    declaredFacts: (stationId) => stationId === "workers" || stationId === "planner" ? { machine: "local", terminal: "fake" } : undefined,
    sessionCapabilityGeneration: (stationId) => `${stationId}-activation`,
    runSessionCapabilities: async () => [],
    runSessionMailPolicy: async (stationId, current) => {
      policies.push(`${stationId}:${String(current.alive)}`)
      return stationId === "workers" ? "granted" : "base"
    },
  }))
  expect(await host.ensureAgentCapabilities(session.id, "workers")).toBe("granted")
  await host.userVerbs().move(session.id, "planner")
  expect(await host.ensureAgentCapabilities(session.id, "planner")).toBe("base")
  await writer.write((document) => ({
    ...document,
    stations: document.stations.map((station) => ({
      ...station,
      sessions: station.sessions.map((current) => current.id === session.id ? { ...current, alive: false } : current),
    })),
  }))
  const restingToken = sessionsOf(writer, "planner")[0]!.token
  await host.userVerbs().revive(session.id, { then: "continue" })
  const revived = sessionsOf(writer, "planner")[0]!
  expect(revived.token).not.toBe(restingToken)
  expect(await host.ensureAgentCapabilities(session.id, "planner")).toBe("base")
  expect(policies).toEqual(["workers:true", "planner:true", "planner:true"])
})

test("a burst of declarations while the board changes under every grant write ends with the session holding its declared grants, declared once at a time", async () => {
  let churning = false
  const { host, grantStore } = await openWorld({
    grants: true,
    grantWrite: (writer) => async (path, text, mode) => {
      if (churning) await writer.write((document) => ({ ...document, stations: document.stations.map((station) => station.id === "planner" ? { ...station, updatedRevision: station.updatedRevision + 1 } : station) }))
      await writeOwnerFile(path, text, mode)
    },
  })
  const session = await host.verbsFor("workers").spawn({ displayName: "Revived fixer", launch: { executable: "sh" } })
  const declared = [
    { resources: ["@action"], operations: ["actions.workers.delegate", "actions.workers.ask"] },
    { resources: [session.id], operations: ["sessions.draw", "sessions.messages"] },
    { resources: ["@tool"], operations: ["board.read"] },
  ]
  let declarations = 0
  host.wireHosting(hostingPort({
    declaredFacts: () => ({ machine: "local", terminal: "fake" }),
    runSessionCapabilities: async () => { declarations += 1; return declared },
  }))
  churning = true
  const burst = await Promise.all(Array.from({ length: 8 }, () => host.ensureAgentCapabilities(session.id, "workers")))
  expect(burst).toEqual(Array.from({ length: 8 }, () => "base"))
  const held = (await grantStore!.list()).filter((grant) => grant.sessionId === session.id && grant.state === "active" && grant.epoch.startsWith("declared:"))
  expect(held.map((grant) => grant.operations).sort()).toEqual(declared.map((scope) => scope.operations).sort())
  expect(declarations).toBeLessThanOrEqual(4)
})

test("a declaration asked for while an earlier one is failing answers with the round run after it, not the earlier failure", async () => {
  const { host } = await openWorld({ grants: true })
  const session = await host.verbsFor("workers").spawn({ displayName: "Reloading worker", launch: { executable: "sh" } })
  const entered = Promise.withResolvers<void>()
  const fail = Promise.withResolvers<void>()
  let rounds = 0
  host.wireHosting(hostingPort({
    declaredFacts: () => ({ machine: "local", terminal: "fake" }),
    runSessionCapabilities: async () => {
      rounds += 1
      if (rounds > 1) return []
      entered.resolve()
      await fail.promise
      return [{ resources: [], operations: [] }]
    },
  }))
  const earlier = host.ensureAgentCapabilities(session.id, "workers")
  earlier.catch(() => undefined)
  await entered.promise
  const later = host.ensureAgentCapabilities(session.id, "workers")
  fail.resolve()
  expect(await later).toBe("base")
})

const moveOtherStation = (writer: StateWriter) => writer.write((document) => ({ ...document, stations: document.stations.map((station) => station.id === "planner" ? { ...station, updatedRevision: station.updatedRevision + 1 } : station) }))

const declaredScopesOf = (sessionId: string) => [
  { resources: ["@action"], operations: ["actions.workers.delegate", "actions.workers.ask"] },
  { resources: ["@tool"], operations: ["sessions.await"] },
  { resources: [sessionId], operations: ["sessions.draw", "sessions.messages", "sessions.await"] },
  { resources: ["workers"], operations: ["sessions.send"] },
]

const churningWorkers = async (count: number) => {
  let grantWrites = 0
  const world = await openWorld({
    grants: true,
    grantWrite: (writer) => async (path, text, mode) => {
      grantWrites += 1
      await moveOtherStation(writer)
      await writeOwnerFile(path, text, mode)
    },
  })
  const sessions: { id: string }[] = []
  for (let index = 0; index < count; index += 1) {
    sessions.push(await world.host.verbsFor("workers").spawn({ displayName: `Worker ${index}`, launch: { executable: "sh" } }))
  }
  world.host.wireHosting(hostingPort({
    declaredFacts: () => ({ machine: "local", terminal: "fake" }),
    runSessionCapabilities: async (_issuer, summary) => {
      await moveOtherStation(world.writer)
      return declaredScopesOf(summary.id)
    },
  }))
  let toolChanges = 0
  world.host.subscribeToolChanges(() => { toolChanges += 1 })
  const redeclareAll = () => Promise.allSettled(sessions.map((session) => world.host.ensureAgentCapabilities(session.id, "workers")))
  const settle = async (bound: number): Promise<number> => {
    let rounds = 0
    let seen = -1
    while (seen !== toolChanges && rounds < bound) {
      seen = toolChanges
      rounds += 1
      await redeclareAll()
    }
    return rounds
  }
  return { ...world, sessions, redeclareAll, settle, grantWrites: () => grantWrites }
}

test("live sessions that re-declare on every tool change, as their bridges do, settle while the board keeps moving", async () => {
  const world = await churningWorkers(5)
  const rounds = await world.settle(30)
  expect(rounds).toBeLessThan(30)
  for (const session of world.sessions) {
    const held = (await world.grantStore!.list()).filter((grant) => grant.sessionId === session.id && grant.state === "active")
    expect(held.map((grant) => grant.resources).sort()).toEqual(declaredScopesOf(session.id).map((scope) => scope.resources).sort())
  }
  expect(world.grantWrites()).toBe(5 * declaredScopesOf("").length)
})

test("a session whose declared capabilities hold writes and revokes no grant however often it re-declares", async () => {
  const world = await churningWorkers(3)
  await world.settle(30)
  const settled = world.grantWrites()
  for (let read = 0; read < 10; read += 1) await world.redeclareAll()
  expect(world.grantWrites()).toBe(settled)
})

test("a declaration that changes one scope replaces only that grant and keeps the ones it still declares", async () => {
  let grantWrites = 0
  const { host, grantStore } = await openWorld({
    grants: true,
    grantWrite: () => async (path, text, mode) => {
      grantWrites += 1
      await writeOwnerFile(path, text, mode)
    },
  })
  const session = await host.verbsFor("workers").spawn({ displayName: "Growing worker", launch: { executable: "sh" } })
  let declared = declaredScopesOf(session.id)
  host.wireHosting(hostingPort({ declaredFacts: () => ({ machine: "local", terminal: "fake" }), runSessionCapabilities: async () => declared }))
  await host.ensureAgentCapabilities(session.id, "workers")
  const before = (await grantStore!.list()).filter((grant) => grant.state === "active")
  grantWrites = 0
  declared = declared.map((scope) => scope.resources[0] === "workers" ? { resources: ["workers", "planner"], operations: ["sessions.send"] } : scope)
  await host.ensureAgentCapabilities(session.id, "workers")
  const after = (await grantStore!.list()).filter((grant) => grant.state === "active")
  expect(grantWrites).toBe(2)
  expect(after.filter((grant) => before.some((kept) => kept.id === grant.id)).map((grant) => grant.resources[0]).sort()).toEqual(["@action", "@tool", session.id].sort())
  expect(after.map((grant) => grant.resources).sort()).toEqual(declared.map((scope) => scope.resources).sort())
})

test("a declaration compacts the grant records once they come due, keeping only live authority and journalled grants", async () => {
  const { host, grantStore, grantJournal, directory } = await openWorld({ grants: true })
  const session = await host.verbsFor("workers").spawn({ displayName: "Long-lived worker", launch: { executable: "sh" } })
  host.wireHosting(hostingPort({ declaredFacts: () => ({ machine: "local", terminal: "fake" }), runSessionCapabilities: async (_issuer, summary) => declaredScopesOf(summary.id) }))
  const journalled = await grantStore!.mint({ issuer: "workers", sessionId: "sess-gone", for: "session", resources: ["@action"], operations: ["actions.workers.ask"], epoch: "declared:journalled" })
  await grantJournal!.admit({ grantId: journalled.id, sessionId: "sess-gone", operation: "actions.workers.ask", resource: "@action", input: {}, at: "instant" })
  await grantStore!.revoke({ issuer: "workers", id: journalled.id })
  for (let round = 0; round < 1_000; round += 1) {
    await grantStore!.mint({ issuer: "workers", sessionId: "sess-gone", for: "session", resources: ["@action"], operations: ["actions.workers.ask"], epoch: `declared:spent-${round}` })
  }
  await host.ensureAgentCapabilities(session.id, "workers")
  const grants = await grantStore!.list()
  expect(grants.map((grant) => grant.sessionId).sort()).toEqual([...declaredScopesOf(session.id).map(() => session.id), "sess-gone"].sort())
  expect(readdirSync(join(directory, "grants.json.records"))).toHaveLength(declaredScopesOf(session.id).length + 1)
})

test("a compaction that fails leaves the declaration that came due standing and says so in the log", async () => {
  let isFailing = true
  const { host, grantStore, reports } = await openWorld({ grants: true, grantWrite: () => async (path, text, mode) => {
    if (isFailing && path.includes(".records.next")) throw new Error("disk went away")
    await writeOwnerFile(path, text, mode)
  } })
  const session = await host.verbsFor("workers").spawn({ displayName: "Long-lived worker", launch: { executable: "sh" } })
  host.wireHosting(hostingPort({ declaredFacts: () => ({ machine: "local", terminal: "fake" }), runSessionCapabilities: async (_issuer, summary) => declaredScopesOf(summary.id) }))
  for (let round = 0; round < 1_000; round += 1) {
    await grantStore!.mint({ issuer: "workers", sessionId: "sess-gone", for: "session", resources: ["@action"], operations: ["actions.workers.ask"], epoch: `declared:spent-${round}` })
  }
  expect(await host.ensureAgentCapabilities(session.id, "workers")).toBe("base")
  expect(reports.lines.filter(([message]) => message === "[tend] the session grant records could not be compacted:")).toHaveLength(1)
  isFailing = false
  await host.ensureAgentCapabilities(session.id, "workers")
  expect((await grantStore!.list()).every((grant) => grant.sessionId === session.id)).toBe(true)
})

test("the log names a session's first failed declaration once, and again only after one settles", async () => {
  const { host, reports } = await openWorld({ grants: true })
  const session = await host.verbsFor("workers").spawn({ displayName: "Refused worker", launch: { executable: "sh" } })
  let isValid = false
  host.wireHosting(hostingPort({
    declaredFacts: () => ({ machine: "local", terminal: "fake" }),
    runSessionCapabilities: async () => isValid ? [] : [{ resources: [], operations: [] }],
  }))
  const failed = `[tend] the session "${session.id}" in "workers" lists none of its station's actions yet: its declaration is pending; Tend asks it again.`
  const failures = () => reports.lines.filter(([message]) => message === failed)
  await expect(host.ensureAgentCapabilities(session.id, "workers")).rejects.toThrow("invalid")
  await expect(host.ensureAgentCapabilities(session.id, "workers")).rejects.toThrow("invalid")
  expect(failures()).toHaveLength(1)
  isValid = true
  await host.ensureAgentCapabilities(session.id, "workers")
  isValid = false
  await expect(host.ensureAgentCapabilities(session.id, "workers")).rejects.toThrow("invalid")
  expect(failures()).toHaveLength(2)
})

test("a session's tool surface moves with its own grants and record, not with another station's board or another session's grants", async () => {
  const { host, writer } = await openWorld({ grants: true })
  host.wireHosting(hostingPort({ declaredFacts: () => ({ machine: "local", terminal: "fake" }) }))
  const own = await host.verbsFor("workers").spawn({ displayName: "Own", launch: { executable: "sh" } })
  const other = await host.verbsFor("workers").spawn({ displayName: "Other", launch: { executable: "sh" } })
  const before = host.toolSurfaceOf(own.id)
  await moveOtherStation(writer)
  await host.verbsFor("workers").mintGrant!({ sessionId: other.id, for: "user", resources: ["ticket"], operations: ["answer"], epoch: "other" })
  expect(host.toolSurfaceOf(own.id)).toBe(before)
  await host.verbsFor("workers").mintGrant!({ sessionId: own.id, for: "user", resources: ["ticket"], operations: ["answer"], epoch: "own" })
  const granted = host.toolSurfaceOf(own.id)
  expect(granted).not.toBe(before)
  await writer.write((document) => ({ ...document, stations: document.stations.map((station) => ({ ...station,
    sessions: station.sessions.map((session) => session.id === own.id ? { ...session, refs: [{ kind: "role", id: "lead" }] } : session) })) }))
  expect(host.toolSurfaceOf(own.id)).not.toBe(granted)
  expect(host.toolSurfaceOf("sess-missing")).toBeUndefined()
})

test("a token or activation change while mail policy is evaluated fails closed", async () => {
  const { host, writer } = await openWorld({ grants: true })
  const session = await host.verbsFor("workers").spawn({ displayName: "Stale mail policy", launch: { executable: "sh" } })
  const entered = Promise.withResolvers<void>()
  const release = Promise.withResolvers<void>()
  let generation = "workers-one"
  host.wireHosting(hostingPort({
    declaredFacts: () => ({ machine: "local", terminal: "fake" }),
    sessionCapabilityGeneration: () => generation,
    runSessionCapabilities: async () => [],
    runSessionMailPolicy: async () => { entered.resolve(); await release.promise; return "granted" },
  }))
  const checking = host.ensureAgentCapabilities(session.id, "workers")
  await entered.promise
  generation = "workers-two"
  await writer.write((document) => ({
    ...document,
    stations: document.stations.map((station) => ({
      ...station,
      sessions: station.sessions.map((current) => current.id === session.id ? { ...current, token: "0123456789abcdef0123456789abcdef" } : current),
    })),
  }))
  release.resolve()
  await expect(checking).rejects.toThrow("session capability owner changed during declaration")
})

test("an async mail policy cannot retain base reach after the session's role refs change", async () => {
  const { host, writer, grantStore } = await openWorld({ grants: true })
  const session = await host.verbsFor("workers").spawn({ displayName: "Role changes", launch: { executable: "sh" } })
  const entered = Promise.withResolvers<void>()
  const released = Promise.withResolvers<void>()
  host.wireHosting(hostingPort({
    declaredFacts: () => ({ machine: "local", terminal: "fake" }),
    runSessionCapabilities: async () => [{ resources: ["target"], operations: ["sessions.send"] }],
    runSessionMailPolicy: async (_stationId, current) => {
      const sampled = current.refs?.some(ref => ref.kind === "restricted") ? "granted" : "base"
      entered.resolve()
      await released.promise
      return sampled
    },
  }))
  const preparing = host.ensureAgentCapabilities(session.id, "workers")
  await entered.promise
  await writer.write(document => ({ ...document, stations: document.stations.map(station => ({
    ...station, sessions: station.sessions.map(current => current.id === session.id
      ? { ...current, refs: [{ kind: "restricted", id: "role" }] } : current),
  })) }))
  released.resolve()
  expect(await preparing).toBe("granted")
  expect((await grantStore!.list()).filter(grant => grant.state === "active").map(grant => grant.resources)).toEqual([["target"]])
})

test("prepared base mail is fenced at the mailbox commit when the policy snapshot changes", async () => {
  const { host, writer } = await openWorld({ grants: true })
  const sender = await host.verbsFor("workers").spawn({ displayName: "Sender", launch: { executable: "sh" } })
  const recipient = await host.verbsFor("workers").spawn({ displayName: "Recipient", launch: { executable: "sh" } })
  host.wireHosting(hostingPort({ declaredFacts: () => ({ machine: "local", terminal: "fake" }) }))
  const admission = await host.prepareAgentMail(sender.id, "workers")
  expect(admission.policy).toBe("base")
  expect(admission.assertBaseLive).not.toThrow()
  await writer.write(document => ({ ...document, stations: document.stations.map(station => ({
    ...station, sessions: station.sessions.map(current => current.id === sender.id
      ? { ...current, refs: [{ kind: "restricted", id: "role" }] } : current),
  })) }))
  await expect(host.mail.send({ requestId: nextKey(), id: recipient.id, body: "Stale base send", delivery: "queue", when: "now" },
    { kind: "agent", sessionId: sender.id }, { assertLive: admission.assertBaseLive })).rejects.toThrow("mail authority changed")
  expect(sessionsOf(writer, "workers").find(current => current.id === recipient.id)!.mail).toBeUndefined()
  expect(admission.assertIdentityLive).not.toThrow()
})

test("base mail receipts include later grant changes but start after their own declaration reconciliation", async () => {
  const { host, writer } = await openWorld({ grants: true })
  const sender = await host.verbsFor("workers").spawn({ displayName: "Sender", launch: { executable: "sh" } })
  const recipient = await host.verbsFor("workers").spawn({ displayName: "Recipient", launch: { executable: "sh" } })
  host.wireHosting(hostingPort({
    declaredFacts: () => ({ machine: "local", terminal: "fake" }),
    runSessionCapabilities: async () => [{ resources: ["@tool"], operations: ["board.read"] }],
  }))
  const admission = await host.prepareAgentMail(sender.id, "workers")
  expect(admission.assertBaseLive).not.toThrow()
  await host.verbsFor("workers").mintGrant!({ sessionId: sender.id, for: "user", resources: [recipient.id],
    operations: ["actions.workers.answer"], epoch: "new-reviewed-scope", review: "issuer" })
  await expect(host.mail.send({ requestId: nextKey(), id: recipient.id, body: "Cannot skip the new review boundary", delivery: "queue", when: "now" },
    { kind: "agent", sessionId: sender.id }, { assertLive: admission.assertBaseLive })).rejects.toThrow("mail authority changed")
  expect(sessionsOf(writer, "workers").find(current => current.id === recipient.id)!.mail).toBeUndefined()
  expect(admission.assertIdentityLive).not.toThrow()
})

test("another session's grant change leaves a sender's prepared base mail admitted", async () => {
  const { host, writer } = await openWorld({ grants: true })
  const sender = await host.verbsFor("workers").spawn({ displayName: "Sender", launch: { executable: "sh" } })
  const recipient = await host.verbsFor("workers").spawn({ displayName: "Recipient", launch: { executable: "sh" } })
  const neighbour = await host.verbsFor("workers").spawn({ displayName: "Neighbour", launch: { executable: "sh" } })
  host.wireHosting(hostingPort({ declaredFacts: () => ({ machine: "local", terminal: "fake" }) }))
  const admission = await host.prepareAgentMail(sender.id, "workers")
  await host.verbsFor("workers").mintGrant!({ sessionId: neighbour.id, for: "user", resources: [recipient.id],
    operations: ["actions.workers.answer"], epoch: "neighbour-scope" })
  await host.mail.send({ requestId: nextKey(), id: recipient.id, body: "Unmoved by the neighbour", delivery: "queue", when: "now" },
    { kind: "agent", sessionId: sender.id }, { assertLive: admission.assertBaseLive })
  expect(sessionsOf(writer, "workers").find(current => current.id === recipient.id)!.mail!.messages).toHaveLength(1)
})

test.each(["token", "owner", "activation"] as const)("prepared mail refuses a changed %s at commit", async change => {
  const { host, writer } = await openWorld({ grants: true })
  const sender = await host.verbsFor("workers").spawn({ displayName: "Sender", launch: { executable: "sh" } })
  let generation = "activation-one"
  host.wireHosting(hostingPort({
    declaredFacts: () => ({ machine: "local", terminal: "fake" }),
    sessionCapabilityGeneration: () => generation,
  }))
  const admission = await host.prepareAgentMail(sender.id, "workers")
  if (change === "activation") generation = "activation-two"
  else if (change === "owner") await host.userVerbs().move(sender.id, "planner")
  else await writer.write(document => ({ ...document, stations: document.stations.map(station => ({
    ...station, sessions: station.sessions.map(current => current.id === sender.id
      ? { ...current, token: "0123456789abcdef0123456789abcdef" } : current),
  })) }))
  expect(admission.assertBaseLive).toThrow("mail authority changed")
  if (change === "activation") expect(admission.assertIdentityLive).not.toThrow()
  else expect(admission.assertIdentityLive).toThrow("mail authority changed")
})

test("an empty declaration retries when a session is registered after its first call", async () => {
  const { host } = await openWorld({ grants: true })
  const session = await host.verbsFor("workers").spawn({ displayName: "Arriving", launch: { executable: "sh" } })
  let registered = false
  let calls = 0
  host.wireHosting(hostingPort({
    declaredFacts: () => ({ machine: "local", terminal: "fake" }),
    sessionCapabilityGeneration: () => "same-activation",
    runSessionCapabilities: async () => {
      calls += 1
      return registered ? [{ resources: ["recipient"], operations: ["sessions.send"] }] : []
    },
  }))
  await host.ensureAgentCapabilities(session.id, "workers")
  expect(calls).toBe(1)
  registered = true
  await host.ensureAgentCapabilities(session.id, "workers")
  expect(calls).toBe(2)
  expect(await host.resolveGrant({ issuer: "workers", sessionId: session.id, for: "session",
    operation: "sessions.send", resource: "recipient" })).toBeDefined()
})

test("a failed declaration grants nothing and retries on the next call", async () => {
  const { host, grantStore } = await openWorld({ grants: true })
  const session = await host.verbsFor("workers").spawn({ displayName: "Retry", launch: { executable: "sh" } })
  let calls = 0
  host.wireHosting(hostingPort({
    declaredFacts: () => ({ machine: "local", terminal: "fake" }),
    sessionCapabilityGeneration: () => "first-activation",
    runSessionCapabilities: async () => {
      calls += 1
      if (calls === 1) throw new Error("provider unavailable")
      return [{ resources: ["recipient"], operations: ["sessions.send"] }]
    },
  }))
  await expect(host.ensureAgentCapabilities(session.id, "workers")).rejects.toThrow("provider unavailable")
  expect((await grantStore!.list()).filter((grant) => grant.sessionId === session.id)).toEqual([])
  await host.ensureAgentCapabilities(session.id, "workers")
  expect(calls).toBe(2)
  expect(await host.resolveGrant({ issuer: "workers", sessionId: session.id, for: "session",
    operation: "sessions.send", resource: "recipient" })).toBeDefined()
})

test("a slow declaration for one session does not block another session", async () => {
  const { host } = await openWorld({ grants: true })
  const slow = await host.verbsFor("workers").spawn({ displayName: "Slow", launch: { executable: "sh" } })
  const fast = await host.verbsFor("workers").spawn({ displayName: "Fast", launch: { executable: "sh" } })
  let release!: () => void
  let entered!: () => void
  const held = new Promise<void>((resolve) => { release = resolve })
  const started = new Promise<void>((resolve) => { entered = resolve })
  host.wireHosting(hostingPort({
    declaredFacts: () => ({ machine: "local", terminal: "fake" }),
    sessionCapabilityGeneration: () => "first-activation",
    runSessionCapabilities: async (_stationId, session) => {
      if (session.id === slow.id) { entered(); await held }
      return [{ resources: [session.id], operations: ["sessions.send"] }]
    },
  }))
  const slowAdmission = host.ensureAgentCapabilities(slow.id, "workers")
  await started
  await host.ensureAgentCapabilities(fast.id, "workers")
  expect(await host.resolveGrant({ issuer: "workers", sessionId: fast.id, for: "session",
    operation: "sessions.send", resource: fast.id })).toBeDefined()
  release()
  await slowAdmission
})

test("bulk rehome fences source grants minted while an earlier declaration is in flight", async () => {
  const { host, grantStore } = await openWorld({ grants: true })
  const slow = await host.verbsFor("workers").spawn({ displayName: "Slow", launch: { executable: "sh" } })
  const later = await host.verbsFor("workers").spawn({ displayName: "Later", launch: { executable: "sh" } })
  let release!: () => void
  let entered!: () => void
  const held = new Promise<void>((resolve) => { release = resolve })
  const started = new Promise<void>((resolve) => { entered = resolve })
  host.wireHosting(hostingPort({
    declaredFacts: () => ({ machine: "local", terminal: "fake" }),
    sessionCapabilityGeneration: () => "first-activation",
    runSessionCapabilities: async (_stationId, session) => {
      if (session.id === slow.id) { entered(); await held }
      return [{ resources: [session.id], operations: ["sessions.send"] }]
    },
  }))
  const slowAdmission = host.ensureAgentCapabilities(slow.id, "workers")
  await started
  const rehome = host.moveAll("workers", "declared")
  const lateMint = host.verbsFor("workers").mintGrant!({ sessionId: later.id, for: "session",
    resources: ["recipient"], operations: ["sessions.send"], epoch: "late" })
  release()
  await slowAdmission
  await rehome
  await expect(lateMint).rejects.toThrow('belongs to "declared"')
  expect((await grantStore!.list()).filter((grant) => grant.sessionId === later.id && grant.state === "active")).toEqual([])
})

test("a cancelled tools listing stops waiting on a station move while the move still settles", async () => {
  const { host, writer } = await openWorld({ grants: true })
  const slow = await host.verbsFor("workers").spawn({ displayName: "Slow", launch: { executable: "sh" } })
  const lister = await host.verbsFor("workers").spawn({ displayName: "Lister", launch: { executable: "sh" } })
  const held = Promise.withResolvers<void>()
  const started = Promise.withResolvers<void>()
  let listerDeclarations = 0
  host.wireHosting(hostingPort({
    declaredFacts: () => ({ machine: "local", terminal: "fake" }),
    sessionCapabilityGeneration: () => "first-activation",
    runSessionCapabilities: async (_stationId, session) => {
      if (session.id === slow.id) { started.resolve(); await held.promise }
      if (session.id === lister.id) listerDeclarations++
      return [{ resources: [session.id], operations: ["sessions.send"] }]
    },
  }))
  const slowAdmission = host.ensureAgentCapabilities(slow.id, "workers")
  await started.promise
  const rehome = host.moveAll("workers", "declared")
  const cancel = new AbortController()
  const listing = host.agentReach(lister.id, "workers", cancel.signal)
  const outcome = listing.then(() => "settled", (error: unknown) => error)
  await Promise.resolve()
  const reason = new Error("the tools call was cancelled")
  cancel.abort(reason)
  expect(await Promise.race([outcome, new Promise((resolve) => setTimeout(() => resolve("still waiting"), 50))])).toBe(reason)
  held.resolve()
  await slowAdmission
  await rehome
  expect(sessionsOf(writer, "declared").map((session) => session.id).sort()).toEqual([slow.id, lister.id].sort())
  expect(listerDeclarations).toBe(0)
})

test("a tools listing cancelled before it starts declares nothing", async () => {
  const { host } = await openWorld({ grants: true })
  const session = await host.verbsFor("workers").spawn({ displayName: "Lister", launch: { executable: "sh" } })
  let declarations = 0
  host.wireHosting(hostingPort({
    declaredFacts: () => ({ machine: "local", terminal: "fake" }),
    sessionCapabilityGeneration: () => "first-activation",
    runSessionCapabilities: async () => { declarations++; return [] },
  }))
  const reason = new Error("cancelled")
  await expect(host.agentReach(session.id, "workers", AbortSignal.abort(reason))).rejects.toBe(reason)
  await expect(host.prepareAgentMail(session.id, "workers", AbortSignal.abort(reason))).rejects.toBe(reason)
  expect(declarations).toBe(0)
})

test("a station reviews its delegates' calls after Back without seeing another station or raw answers", async () => {
  const { writer, host, grantJournal } = await openWorld({ grants: true })
  const workers = makeTendHandle({ running: STATION_CLOSURE, stationId: "workers", writer, sessionVerbs: host.verbsFor("workers") })
  const planner = makeTendHandle({ running: STATION_CLOSURE, stationId: "planner", writer, sessionVerbs: host.verbsFor("planner") })
  const double = await workers.sessions.spawn({ displayName: "Double", launch: { executable: "/bin/sh", args: [], cwd: "/tmp" } })
  const grant = await workers.grants.mint({ sessionId: double.id, for: "user", resources: ["worker-one"], operations: ["actions.workers.answer"], epoch: "afk-one" })
  const first = await grantJournal!.admit({ grantId: grant.id, sessionId: double.id, operation: "actions.workers.answer", resource: "worker-one", input: { answer: "private words" }, at: "2026-09-21T12:01:00Z" })
  await grantJournal!.finish(first.id, "succeeded", null)
  const second = await grantJournal!.admit({ grantId: grant.id, sessionId: double.id, operation: "actions.workers.answer", resource: "worker-one", input: { answer: "more private words" }, at: "2026-09-21T12:02:00Z" })
  await grantJournal!.finish(second.id, "unknown", null)
  await workers.grants.revoke({ id: grant.id })

  const page = await workers.grants.calls({ limit: 1 })
  expect(page.calls).toMatchObject([{ operation: "actions.workers.answer", outcome: "succeeded", epoch: "afk-one" }])
  expect(page.next).toBe(first.id)
  expect((await workers.grants.calls({ after: page.next!, limit: 1 })).calls).toMatchObject([{ outcome: "unknown" }])
  expect((await planner.grants.calls()).calls).toEqual([])
  await expect(planner.grants.calls({ after: first.id })).rejects.toThrow("unknown grant-call cursor")
  await expect(workers.grants.calls({ limit: 101 })).rejects.toThrow("limit from 1 to 100")
  expect(JSON.stringify(page)).not.toContain("private words")
})

test("grant-call tail reads touch only their page across issuers, outcomes, moves, and restart", async () => {
  const work = { visited: 0, cloned: 0 }
  const observeRead = (kind: "visited" | "cloned") => { work[kind]++ }
  const { directory, writer, host, grantJournal } = await openWorld({ grants: true, grantReadWork: observeRead })
  host.wireHosting(hostingPort({ declaredFacts: (stationId) =>
    stationId === "workers" || stationId === "planner" ? { machine: "local", terminal: "fake" } : undefined }))
  const workers = makeTendHandle({ running: STATION_CLOSURE, stationId: "workers", writer, sessionVerbs: host.verbsFor("workers") })
  const planner = makeTendHandle({ running: STATION_CLOSURE, stationId: "planner", writer, sessionVerbs: host.verbsFor("planner") })
  const worker = await workers.sessions.spawn({ displayName: "Worker", launch: { executable: "/bin/sh" } })
  const plannerSession = await planner.sessions.spawn({ displayName: "Planner", launch: { executable: "/bin/sh" } })
  const workerGrant = await workers.grants.mint({ sessionId: worker.id, for: "user", resources: ["opaque"], operations: ["actions.workers.answer"], epoch: "worker-epoch" })
  const plannerGrant = await planner.grants.mint({ sessionId: plannerSession.id, for: "user", resources: ["opaque"], operations: ["actions.planner.answer"], epoch: "planner-epoch" })
  let cursor = ""
  let last = ""
  for (let index = 0; index < 2_101; index++) {
    const own = index % 2 === 0
    const call = await grantJournal!.admit({ grantId: own ? workerGrant.id : plannerGrant.id,
      sessionId: own ? worker.id : plannerSession.id, operation: own ? "actions.workers.answer" : "actions.planner.answer",
      resource: "opaque", input: { private: `answer-${index}` }, at: `instant-${index}` })
    if (index < 2_100) await grantJournal!.finish(call.id, "succeeded", null)
    if (index === 2_098) cursor = call.id
    if (index === 2_100) last = call.id
  }
  work.visited = 0
  work.cloned = 0
  const tail = await workers.grants.calls({ after: cursor, limit: 1 })
  expect(tail).toMatchObject({ calls: [{ id: last, outcome: "admitted", epoch: "worker-epoch" }], next: null })
  expect(JSON.stringify(tail)).not.toContain("answer-2100")
  expect(work).toEqual({ visited: 1, cloned: 1 })
  work.visited = 0
  work.cloned = 0
  expect(await workers.grants.calls({ after: last, limit: 1 })).toEqual({ calls: [], next: null })
  expect(work).toEqual({ visited: 0, cloned: 0 })
  await expect(planner.grants.calls({ after: cursor, limit: 1 })).rejects.toThrow("unknown grant-call cursor")

  await grantJournal!.finish(last, "refused", null)
  await workers.grants.revoke({ id: workerGrant.id })
  await host.userVerbs().move(worker.id, "planner")
  work.visited = 0
  work.cloned = 0
  expect(await workers.grants.calls({ after: cursor, limit: 1 })).toMatchObject({ calls: [{ id: last, outcome: "refused" }], next: null })
  expect(work).toEqual({ visited: 1, cloned: 1 })

  const grantStoreAfterRestart = await openSessionGrantStore({ id: testIds(0), path: join(directory, "grants.json") })
  const grantJournalAfterRestart = await openGrantJournal({ ...GRANT_JOURNAL_BOUNDS, id: testIds(0), path: join(directory, "grant-calls.json"), write: unsyncedWrite, observeRead })
  const restartedHost = sessionHost({ writer, grantStore: grantStoreAfterRestart, grantJournal: grantJournalAfterRestart })
  const restartedWorkers = makeTendHandle({ running: STATION_CLOSURE, stationId: "workers", writer, sessionVerbs: restartedHost.verbsFor("workers") })
  work.visited = 0
  work.cloned = 0
  expect(await restartedWorkers.grants.calls({ after: cursor, limit: 1 })).toMatchObject({ calls: [{ id: last, outcome: "refused" }], next: null })
  expect(work).toEqual({ visited: 1, cloned: 1 })
})

test("Back closes the double's grant epoch even if the mint result was lost", async () => {
  const { writer, host, grantStore } = await openWorld({ grants: true })
  const day = makeTendHandle({ running: STATION_CLOSURE, stationId: "workers", writer, sessionVerbs: host.verbsFor("workers") })
  const another = makeTendHandle({ running: STATION_CLOSURE, stationId: "planner", writer, sessionVerbs: host.verbsFor("planner") })
  const double = await day.sessions.spawn({ displayName: "Double", launch: { executable: "/bin/sh", args: [], cwd: "/tmp" } })
  const scope = { sessionId: double.id, for: "user" as const, resources: ["worker-one"], operations: ["actions.workers.answer"], epoch: "afk-one" }
  await another.grants.revoke({ sessionId: double.id, epoch: "afk-one" })
  const grant = await day.grants.mint(scope)
  await day.grants.revoke({ sessionId: double.id, epoch: "afk-one" })
  expect((await grantStore!.list()).find((entry) => entry.id === grant.id)?.state).toBe("revoked")
  await expect(day.grants.mint(scope)).rejects.toThrow("revoked")
  await day.grants.revoke({ sessionId: double.id, epoch: "afk-two" })
  await expect(day.grants.mint({ ...scope, epoch: "afk-two" })).rejects.toThrow("revoked")
})

const hostingPort = (
  port: Partial<HostingPort> & Pick<HostingPort, "declaredFacts">,
): HostingPort => ({
  sessionCapabilityGeneration: () => "test-activation",
  runSessionCapabilities: async () => [],
  runSessionMailPolicy: async () => "base",
  agentProgram: () => undefined,
  agentPrograms: (stationId) => {
    const program = port.agentProgram?.(stationId)
    return program === undefined ? [] : [program]
  },
  runArrival: async () => {},
  runPrompted: async () => {},
  declaresSessionLifecycle: () => false,
  runSessionRemoval: async () => {},
  runSessionRestore: async () => {},
  mailRelations: () => [], gardenSources: () => ({}),
  ...port,
})

const sessionsOf = (writer: StateWriter, stationId: string) =>
  writer.current().stations.find((station) => station.id === stationId)
    ?.sessions ?? []

const conditionsOf = (writer: StateWriter, stationId: string) =>
  writer.current().stations.find((station) => station.id === stationId)
    ?.conditions ?? []

test("a terminal session's identity comes from the host's injected id source", async () => {
  const { host } = await openWorld({ randomId: testIds(700) })
  const { id } = await host.verbsFor("workers").spawn({ displayName: "Controlled identity", launch: { executable: "sh" } })
  expect(id).toBe("sess-000002be-0000")
})

describe("a session's Tend tools before its first turn", () => {
  const TOKEN_ONE = "11111111111111111111111111111111"
  const TOKEN_TWO = "22222222222222222222222222222222"

  test("a child whose Tend bridge hangs up before it lists ends its wait at once and says so; a bridge of an older child hanging up does not", async () => {
    const clock = testClock({ startsAt: 0 })
    const { host, reports } = await openWorld({ clock })
    let done = false
    const waiting = host.whenToolsListed({ sessionId: "sess-1", token: TOKEN_TWO }, new AbortController().signal).then(() => { done = true })
    await clock.whenPending((pending) => pending.includes(FIRST_TURN_TOOLS_MS))
    host.noteBridgeClosed({ sessionId: "sess-1", token: TOKEN_ONE })
    await Promise.resolve()
    expect(done).toBe(false)
    host.noteBridgeClosed({ sessionId: "sess-1", token: TOKEN_TWO })
    await waiting
    expect(reports.lines.map(([message]) => message)).toEqual([`[tend] the Tend bridge of the session "sess-1" hung up before it listed its tools; its prompts no longer wait for them.`])
  })

  test("the wait ends when the child lists its tools; a listing heard before that child's wait began does not count", async () => {
    const clock = testClock({ startsAt: 0 })
    const { host } = await openWorld({ clock })
    host.noteToolsListed("sess-1")
    let listed = false
    const waiting = host.whenToolsListed({ sessionId: "sess-1", token: TOKEN_ONE }, new AbortController().signal).then(() => { listed = true })
    await clock.whenPending((pending) => pending.includes(FIRST_TURN_TOOLS_MS))
    expect(listed).toBe(false)
    host.noteToolsListed("sess-1")
    await waiting
    expect(listed).toBe(true)
  })

  test("a child abandoned before it lists ends its wait quietly, and a newer child's wait ends the older one", async () => {
    const clock = testClock({ startsAt: 0 })
    const { host, reports } = await openWorld({ clock })
    const abandon = new AbortController()
    const abandoned = host.whenToolsListed({ sessionId: "sess-1", token: TOKEN_ONE }, abandon.signal)
    abandon.abort()
    await abandoned
    const older = host.whenToolsListed({ sessionId: "sess-2", token: TOKEN_ONE }, new AbortController().signal)
    const newer = host.whenToolsListed({ sessionId: "sess-2", token: TOKEN_ONE }, new AbortController().signal)
    await older
    host.noteToolsListed("sess-2")
    await newer
    expect(reports.lines).toEqual([])
  })

  test("a child that never lists its tools is waited for no longer than the deadline, and the give-up is reported", async () => {
    const clock = testClock({ startsAt: 0 })
    const { host, reports } = await openWorld({ clock })
    let done = false
    const waiting = host.whenToolsListed({ sessionId: "sess-silent", token: TOKEN_ONE }, new AbortController().signal).then(() => { done = true })
    await clock.whenPending((pending) => pending.includes(FIRST_TURN_TOOLS_MS))
    await clock.advance(FIRST_TURN_TOOLS_MS - 1)
    expect(done).toBe(false)
    await clock.advance(1)
    await waiting
    expect(done).toBe(true)
    expect(reports.lines.map(([message]) => message)).toContain(`[tend] the session "sess-silent" had not listed its Tend tools ${String(FIRST_TURN_TOOLS_MS / 1000)} seconds after its program started; its prompts no longer wait for them.`)
  })
})

describe("the call gate on Tend calls", () => {
  const PERMISSIONS = { checker: "safety", gated: ["tend"], warnAfter: 3, stopAfter: 5 }
  const gatedWorld = async (runChecker: HostingPort["runChecker"], permissions: typeof PERMISSIONS | null = PERMISSIONS, clock: TestClock = testClock({ startsAt: 0 })) => {
    const world = await openWorld({ grants: true, clock })
    const safety = { id: "safety", title: "Safety", updatedRevision: 0, draw: null, view: null, conditions: [], sessions: [] }
    await world.writer.write((document) => ({ ...document, stations: [...document.stations, safety], ...(permissions === null ? {} : { agents: { permissions } }) }))
    world.host.wireHosting(hostingPort({ declaredFacts: () => ({ machine: "local", terminal: "fake" }), ...(runChecker === undefined ? {} : { runChecker }) }))
    const lead = await world.host.verbsFor("workers").spawn({ displayName: "PRs lead", refs: [{ kind: "prs-lead", id: "lead" }], launch: { executable: "sh", cwd: "/work/tend" } })
    await world.host.verbsFor("workers").mintGrant!({ sessionId: lead.id, for: "user", resources: ["@action"], operations: ["actions.prs.review"], epoch: "lead" })
    const use = { issuer: "workers", sessionId: lead.id, for: "user" as const, policy: { callerRef: "prs-lead", words: "Only on a PR Brian asked about." },
      operation: "actions.prs.review", resource: "@action", input: { pr: 3846 } }
    return { ...world, lead, use }
  }

  test("the checker hears the call, who makes it and the station's policy, and its refusal stops the call with the reason", async () => {
    const heard: unknown[] = []
    const { host, lead, use } = await gatedWorld(async (checker, call) => { heard.push({ checker, call }); return { allow: false, reason: "Brian never asked about #3846." } })
    let ran = false
    const refusal = await host.admitGrantedCall(use, async () => { ran = true }).catch((error: Error) => error.message)
    expect(ran).toBe(false)
    expect(refusal).toStartWith("PERMISSION_DENIED\nCall: actions.prs.review actions.prs.review {\"pr\":3846}\nReason: Brian never asked about #3846.")
    expect(heard).toEqual([{ checker: "safety", call: {
      sessionId: lead.id, caller: { stationId: "workers", displayName: "PRs lead", refs: [{ kind: "prs-lead", id: "lead" }] },
      door: "tend", kind: "tend", tool: "actions.prs.review", subject: 'actions.prs.review {"pr":3846}', input: { pr: 3846 }, cwd: "/work/tend",
      policy: "Only on a PR Brian asked about.", via: null,
    } }])
    expect(host.gate.checks({ sessionId: lead.id })).toMatchObject([{ verdict: "refused", by: "checker", tool: "actions.prs.review" }])
  })

  test("a caller that does not wear the policy's ref is judged without the policy", async () => {
    const heard: GatedCall[] = []
    const { host, use } = await gatedWorld(async (_checker, call) => { heard.push(call); return { allow: true, reason: "Matched actions.*" } })
    const worker = await host.verbsFor("workers").spawn({ displayName: "Worker", refs: [{ kind: "worker", id: "w1" }], launch: { executable: "sh", cwd: "/work/tend" } })
    await host.verbsFor("workers").mintGrant!({ sessionId: worker.id, for: "user", resources: ["@action"], operations: ["actions.prs.review"], epoch: "worker" })
    await host.admitGrantedCall({ ...use, sessionId: worker.id }, async () => {})
    await host.admitGrantedCall(use, async () => {})
    expect(heard.map((call) => [call.caller.displayName, call.policy])).toEqual([["Worker", null], ["PRs lead", "Only on a PR Brian asked about."]])
  })

  test("a check still deciding past 45 seconds answers the call as pending, and its late verdict reaches the agent as mail from the checker", async () => {
    const clock = testClock({ startsAt: 0 })
    let answer!: (verdict: unknown) => void
    const { host, lead, use, writer, reports } = await gatedWorld(() => new Promise((resolve) => { answer = resolve }), PERMISSIONS, clock)
    let ran = false
    const admission = host.admitGrantedCall(use, async () => { ran = true }).catch((error: Error) => error.message)
    await clock.whenPending((pending) => pending.includes(CHECK_DEADLINE_MS))
    await clock.advance(CHECK_DEADLINE_MS)
    expect(await admission).toStartWith("PERMISSION_PENDING\nCall: actions.prs.review")
    expect(ran).toBe(false)
    const bodiesOf = (document: StateDocument): string[] => (document.stations.flatMap((station) => station.sessions).find((session) => session.id === lead.id)?.mail?.messages ?? []).map((message) => message.body)
    const mailed = new Promise<string[]>((resolve) => {
      const stop = writer.subscribe((document) => {
        if (bodiesOf(document).length === 0) return
        stop()
        resolve(bodiesOf(document))
      })
    })
    answer({ allow: true, reason: "Brian asked for a review of #3846." })
    expect(await mailed).toEqual(["The checker allowed `actions.prs.review actions.prs.review {\"pr\":3846}` after your call stopped waiting: Brian asked for a review of #3846. Make the same call again within 3 minutes if you still need it; it runs once, at once."])
    expect(reports.lines).toEqual([])
    expect(await host.admitGrantedCall(use, async (checked) => checked)).toEqual({ reason: "Brian asked for a review of #3846." })
  })

  test("a read the checker allows after its call stopped waiting runs through admission and its answer reaches the agent as mail", async () => {
    const clock = testClock({ startsAt: 0 })
    let answer!: (verdict: unknown) => void
    const { host, lead, use, writer } = await gatedWorld(() => new Promise((resolve) => { answer = resolve }), PERMISSIONS, clock)
    const ran: unknown[] = []
    host.wireHosting(hostingPort({ declaredFacts: () => ({ machine: "local", terminal: "fake" }), runChecker: () => new Promise((resolve) => { answer = resolve }),
      lateRead: (call) => call.tool === "actions.prs.review" ? () => host.admitGrantedCall(use, async (checked) => { ran.push(checked); return { pr: 3846, state: "open" } }) : null }))
    const admission = host.admitGrantedCall(use, async () => "ran").catch((error: Error) => error.message)
    await clock.whenPending((pending) => pending.includes(CHECK_DEADLINE_MS))
    await clock.advance(CHECK_DEADLINE_MS)
    expect(await admission).toContain("if it allows this read you'll get the answer by mail")
    const bodiesOf = (document: StateDocument): string[] => (document.stations.flatMap((station) => station.sessions).find((session) => session.id === lead.id)?.mail?.messages ?? []).map((message) => message.body)
    const mailed = new Promise<string[]>((resolve) => {
      const stop = writer.subscribe((document) => {
        if (bodiesOf(document).length === 0) return
        stop()
        resolve(bodiesOf(document))
      })
    })
    answer({ allow: true, reason: "Reading #3846." })
    expect(await mailed).toEqual(["The checker allowed `actions.prs.review actions.prs.review {\"pr\":3846}` after your call stopped waiting; here is its answer:\n{\n  \"pr\": 3846,\n  \"state\": \"open\"\n}"])
    expect(ran).toEqual([{ reason: "Reading #3846." }])
  })

  test("an allowed call runs knowing the checker's reason", async () => {
    const { host, use } = await gatedWorld(async () => ({ allow: true, reason: "Brian asked for a review of #3846 earlier." }))
    expect(await host.admitGrantedCall(use, async (checked) => checked)).toEqual({ reason: "Brian asked for a review of #3846 earlier." })
  })

  test("a checker that is not running refuses the call as unavailable", async () => {
    const { host, use } = await gatedWorld(undefined)
    const refusal = await host.admitGrantedCall(use, async () => "ran").catch((error: Error) => error.message)
    expect(refusal).toStartWith("PERMISSION_CHECKER_UNAVAILABLE")
    expect(refusal).toContain('The checker "safety" cannot judge calls on this daemon.')
  })

  test("a program's tool call is read through its door and judged like a Tend call; a door the policy no longer gates refuses, since only a gated launch asks", async () => {
    const heard: unknown[] = []
    const { host, lead } = await gatedWorld(async (_checker, call) => { heard.push(call); return { allow: false, reason: "Brian asked for a branch." } }, { ...PERMISSIONS, gated: ["tend", "claude-code"] })
    const refused = await host.judgeProgramCall(lead.id, { door: "claude-code", tool: "Bash", input: { command: "git push origin main" }, cwd: "/Users/brian/.ssh" }, null)
    expect(refused).toMatchObject({ verdict: "refused", reason: "Brian asked for a branch." })
    expect(refused.text).toStartWith("PERMISSION_DENIED\nCall: Bash git push origin main\n")
    expect(heard).toEqual([expect.objectContaining({ door: "claude-code", kind: "shell", tool: "Bash", subject: "git push origin main", cwd: "/work/tend", policy: null })])
    const dropped = await host.judgeProgramCall(lead.id, { door: "codex", tool: "shell", input: {}, cwd: null }, null)
    expect(dropped).toMatchObject({ verdict: "unavailable", reason: "This session was started under Tend's gate, which no longer covers its program here. Revive it to run under its own permissions.", stopsTurn: false })
  })

  test("a station judges a command for its own session as that session's own shell call at its program's door; another station may not, and an ungated program runs it", async () => {
    const heard: GatedCall[] = []
    const { host, lead, writer } = await gatedWorld(async (_checker, call) => { heard.push(call); return { allow: false, reason: "Workers ask PRs for GitHub reads." } }, { ...PERMISSIONS, gated: ["tend", "pi"] })
    const asProgram = (program: string) => writer.write((document) => ({ ...document, stations: document.stations.map((station) => ({ ...station, sessions: station.sessions.map((session) => session.id === lead.id
      ? { ...session, run: { kind: "conversation", keepAlive: false, rest: { kind: "none" }, program, sessionFile: "/tmp/history.jsonl", summary: { status: "idle", revision: 0, epoch: 1, pendingRequests: 0 } } } as typeof session
      : session) })) }))
    await asProgram("pi")
    const command = { sessionId: lead.id, argv: ["gh", "pr", "list", "--search", "is:open"], cwd: null }
    expect(await host.verbsFor("workers").judgeCommand!(command)).toEqual({ verdict: "refused", reason: "Workers ask PRs for GitHub reads." })
    expect(heard).toEqual([expect.objectContaining({ sessionId: lead.id, door: "pi", kind: "shell", tool: "bash", subject: "gh pr list --search is:open", cwd: "/work/tend" })])
    expect(host.gate.checks({ sessionId: lead.id })).toMatchObject([{ verdict: "refused", tool: "bash", subject: "gh pr list --search is:open" }])
    await writer.write((document) => ({ ...document, stations: [...document.stations, { id: "backlog", title: "Backlog", updatedRevision: 0, draw: null, view: null, conditions: [], sessions: [] }] }))
    await expect(host.verbsFor("backlog").judgeCommand!(command)).rejects.toThrow("a station judges only its own sessions' commands")
    await asProgram("claude-code")
    expect(await host.verbsFor("workers").judgeCommand!(command)).toEqual({ verdict: "allowed", reason: "No checker gates this session's program.", standing: false })
    expect(heard).toHaveLength(1)
  })

  test("a command for a gated session whose program has no shell reading is refused with the reason, and the checker never hears it", async () => {
    const heard: GatedCall[] = []
    const { host, lead, writer } = await gatedWorld(async (_checker, call) => { heard.push(call); return { allow: true, reason: "Fine." } }, { ...PERMISSIONS, gated: ["tend", "codex"] })
    await writer.write((document) => ({ ...document, stations: document.stations.map((station) => ({ ...station, sessions: station.sessions.map((session) => session.id === lead.id
      ? { ...session, run: { kind: "conversation", keepAlive: false, rest: { kind: "none" }, program: "codex", sessionFile: "/tmp/history.jsonl", summary: { status: "idle", revision: 0, epoch: 1, pendingRequests: 0 } } } as typeof session
      : session) })) }))
    expect(await host.verbsFor("workers").judgeCommand!({ sessionId: lead.id, argv: ["gh", "pr", "list"], cwd: null }))
      .toEqual({ verdict: "refused", reason: 'Tend cannot read the shell calls of "codex", so it cannot judge a command run for it.' })
    expect(heard).toEqual([])
  })

  test("a command a station judges for its session is judged where it runs, journalled with the station's hand, never stops the session's turn, and its allow-once mails the session nothing", async () => {
    const heard: GatedCall[] = []
    const { host, lead, writer } = await gatedWorld(async (_checker, call) => { heard.push(call); return { allow: false, reason: "Workers ask PRs for GitHub reads." } }, { ...PERMISSIONS, gated: ["tend", "pi"] })
    await writer.write((document) => ({ ...document, stations: document.stations.map((station) => ({ ...station, sessions: station.sessions.map((session) => session.id === lead.id
      ? { ...session, run: { kind: "conversation", keepAlive: false, rest: { kind: "none" }, program: "pi", sessionFile: "/tmp/history.jsonl", summary: { status: "idle", revision: 0, epoch: 1, pendingRequests: 0 } } } as typeof session
      : session) })) }))
    for (const _ of [1, 2, 3, 4, 5, 6]) await host.verbsFor("workers").judgeCommand!({ sessionId: lead.id, argv: ["gh", "pr", "list"], cwd: "/work/other" })
    expect(heard.map((call) => [call.cwd, call.via])).toEqual(Array.from({ length: 6 }, () => ["/work/other", { kind: "on-behalf", stationId: "workers" }]))
    const own = await host.judgeProgramCall(lead.id, { door: "pi", tool: "bash", input: { command: "gh pr view 1" }, cwd: "/work/tend" }, null)
    expect(own.verdict === "refused" && own.text).toContain("refusal 1 this turn")
    const checks = host.gate.checks({ sessionId: lead.id })
    expect(checks.at(-1)).toMatchObject({ subject: "gh pr list", via: { kind: "on-behalf", stationId: "workers" } })
    await host.verbsFor("safety").allowOnce!({ checkId: checks.at(-1)!.id })
    const bodies = (writer.current().stations.flatMap((station) => station.sessions).find((session) => session.id === lead.id)?.mail?.messages ?? []).map((message) => message.body)
    expect(bodies.filter((body) => body.includes("The person allowed"))).toEqual([])
    expect(await host.verbsFor("workers").judgeCommand!({ sessionId: lead.id, argv: ["gh", "pr", "list"], cwd: "/work/other" })).toEqual({ verdict: "allowed", reason: "The person allowed this call once.", standing: false })
  })

  test("a station reads only the checks of its own sessions, and only the checker station may allow one once", async () => {
    const { host, writer, use } = await gatedWorld(async () => ({ allow: false, reason: "Not asked." }))
    await host.admitGrantedCall(use, async () => {}).catch(() => undefined)
    const other = { id: "backlog", title: "Backlog", updatedRevision: 0, draw: null, view: null, conditions: [], sessions: [] }
    await writer.write((document) => ({ ...document, stations: [...document.stations, other] }))
    const [refused] = (await host.verbsFor("workers").permissionChecks!({})).checks
    expect(refused).toMatchObject({ verdict: "refused", caller: { stationId: "workers" } })
    expect((await host.verbsFor("backlog").permissionChecks!({})).checks).toEqual([])
    expect((await host.verbsFor("safety").permissionChecks!({})).checks).toHaveLength(1)
    await expect(host.verbsFor("workers").allowOnce!({ checkId: refused!.id })).rejects.toThrow("Only the checker station allows a refused call once, for the person.")
    expect(await host.verbsFor("safety").allowOnce!({ checkId: refused!.id })).toMatchObject({ id: refused!.id })
    await expect(host.verbsFor("safety").allowOnce!({ checkId: refused!.id })).rejects.toThrow("This refused call was already allowed once.")
  })

  test("an archived session leaves the gate nothing to hold: restored, the call the person allowed once is judged afresh", async () => {
    const heard: GatedCall[] = []
    const { host, lead } = await gatedWorld(async (_checker, call) => { heard.push(call); return { allow: false, reason: "Brian asked for a branch." } }, { ...PERMISSIONS, gated: ["tend", "claude-code"] })
    const push = { door: "claude-code", tool: "Bash", input: { command: "git push origin main" }, cwd: "/work/tend" }
    await host.judgeProgramCall(lead.id, push, null)
    await host.verbsFor("safety").allowOnce!({ checkId: host.gate.checks({ sessionId: lead.id })[0]!.id })
    await host.userVerbs().archive(lead.id)
    await host.userVerbs().restore(lead.id)
    expect(await host.judgeProgramCall(lead.id, push, null)).toMatchObject({ verdict: "refused", reason: "Brian asked for a branch." })
    expect(heard).toHaveLength(2)
  })

  test("a session that rests and comes back still holds the call the person allowed once", async () => {
    const heard: GatedCall[] = []
    const { host, lead, writer } = await gatedWorld(async (_checker, call) => { heard.push(call); return { allow: false, reason: "Brian asked for a branch." } }, { ...PERMISSIONS, gated: ["tend", "claude-code"] })
    const push = { door: "claude-code", tool: "Bash", input: { command: "git push origin main" }, cwd: "/work/tend" }
    await host.judgeProgramCall(lead.id, push, null)
    await host.verbsFor("safety").allowOnce!({ checkId: host.gate.checks({ sessionId: lead.id })[0]!.id })
    const living = (alive: boolean) => writer.write((document) => ({ ...document, stations: document.stations.map((station) => ({ ...station, sessions: station.sessions.map((session) => session.id === lead.id ? { ...session, alive } : session) })) }))
    await living(false)
    await living(true)
    expect(await host.judgeProgramCall(lead.id, push, null)).toMatchObject({ verdict: "allowed", reason: "The person allowed this call once." })
    expect(heard).toHaveLength(1)
  })

  test("a daemon that does not host the checker station leaves Tend calls unchecked", async () => {
    let asked = false
    const { host, writer, use } = await gatedWorld(async () => { asked = true; return { allow: false, reason: "no" } })
    await writer.write((document) => ({ ...document, stations: document.stations.filter((station) => station.id !== "safety") }))
    expect(await host.admitGrantedCall(use, async (checked) => checked)).toBeNull()
    expect(asked).toBe(false)
  })

  test("with no checker named, calls run unchecked", async () => {
    let asked = false
    const { host, use } = await gatedWorld(async () => { asked = true; return { allow: false, reason: "no" } }, null)
    expect(await host.admitGrantedCall(use, async (checked) => checked)).toBeNull()
    expect(asked).toBe(false)
  })

  describe("the person's switch for this machine's checks", () => {
    const push = { door: "claude-code", tool: "Bash", input: { command: "git push origin main" }, cwd: null }

    test("off: a call the checker would judge runs without it, is journaled, and the checker station shows since when", async () => {
      const heard: GatedCall[] = []
      const { host, lead, writer } = await gatedWorld(async (_checker, call) => { heard.push(call); return { allow: false, reason: "Brian asked for a branch." } }, { ...PERMISSIONS, gated: ["tend", "claude-code"] })
      const { offSince } = await host.userVerbs().switchChecks({ stationId: "safety", checks: "off" })
      expect(offSince).toBe(new Date(0).toISOString())
      expect(await host.judgeProgramCall(lead.id, push, null)).toMatchObject({ verdict: "allowed", reason: "Safety is off on this machine." })
      expect(heard).toEqual([])
      expect(host.gate.checks({ sessionId: lead.id })).toMatchObject([{ verdict: "allowed", by: "off", subject: "git push origin main" }])
      expect(projectSnapshot(writer.current()).stations.find((station) => station.id === "safety")?.checker).toEqual({ offSince })
      expect(projectSnapshot(writer.current()).stations.find((station) => station.id === "workers")?.checker).toBeUndefined()
      expect((await host.userVerbs().switchChecks({ stationId: "safety", checks: "off" })).offSince).toBe(offSince)
    })

    test("on again: the checker judges the very next call", async () => {
      const heard: GatedCall[] = []
      const { host, lead, writer } = await gatedWorld(async (_checker, call) => { heard.push(call); return { allow: false, reason: "Brian asked for a branch." } }, { ...PERMISSIONS, gated: ["tend", "claude-code"] })
      await host.userVerbs().switchChecks({ stationId: "safety", checks: "off" })
      expect(await host.userVerbs().switchChecks({ stationId: "safety", checks: "on" })).toEqual({ offSince: null })
      expect(await host.judgeProgramCall(lead.id, push, null)).toMatchObject({ verdict: "refused", reason: "Brian asked for a branch." })
      expect(heard).toHaveLength(1)
      expect(projectSnapshot(writer.current()).stations.find((station) => station.id === "safety")?.checker).toEqual({ offSince: null })
    })

    test("only the station that judges this machine's calls carries the switch", async () => {
      const { host, writer } = await gatedWorld(async () => ({ allow: true, reason: "Fine." }))
      await expect(host.userVerbs().switchChecks({ stationId: "workers", checks: "off" })).rejects.toThrow('"workers" does not judge this machine\'s calls.')
      expect(writer.current().checksOff).toBeUndefined()
    })

    test("a checker outage refuses calls as unavailable and leaves checks on", async () => {
      const { host, lead, writer } = await gatedWorld(undefined, { ...PERMISSIONS, gated: ["tend", "claude-code"] })
      for (const _ of [1, 2, 3]) expect((await host.judgeProgramCall(lead.id, push, null)).verdict).toBe("unavailable")
      expect(writer.current().checksOff).toBeUndefined()
      expect(projectSnapshot(writer.current()).stations.find((station) => station.id === "safety")?.checker).toEqual({ offSince: null })
    })
  })
})

describe("spawn", () => {
  test("a terminal this machine does not have refuses that one session with its install sentence: no record, no adapter call, no frame (C2)", async () => {
    const empty = await mkdtemp(join(tmpdir(), "tend-no-terminal-"))
    const { writer, host } = await openWorld({ launchPath: empty })
    const zellij = fakeTerminal("zellij")
    host.registerAdapter("planner", zellij.terminal)
    await expect(host.verbsFor("planner").spawn({
      displayName: "Needs zellij",
      launch: { executable: "/bin/sh", args: ["-c", "true"], cwd: "/tmp" },
    })).rejects.toThrow(`zellij is not on PATH: ${SHIPPED_TERMINAL_PROGRAMS.zellij!.install}.`)
    expect(sessionsOf(writer, "planner")).toEqual([])
    expect(zellij.spawns).toEqual([])
    expect(conditionsOf(writer, "planner")).toEqual([])
    const custom = await host.verbsFor("workers").spawn({
      displayName: "Custom",
      launch: { executable: "/bin/sh", args: ["-c", "true"], cwd: "/tmp" },
    })
    expect(sessionsOf(writer, "workers").map((session) => session.id)).toEqual([custom.id])
  })

  test("a spawned session lands in the document with its facts recorded", async () => {
    const { writer, host, fake } = await openWorld()
    const verbs = host.verbsFor("workers")
    const { id } = await verbs.spawn({
      displayName: "TICKET-114",
      launch: { executable: "/bin/zsh", args: ["-lc", "work"], cwd: "/tmp" },
    })
    const [session] = sessionsOf(writer, "workers")
    expect(session.id).toBe(id)
    expect(session.displayName).toBe("TICKET-114")
    expect(session.alive).toBe(true)
    expect(session.machine).toBe("local")
    expect(session.terminal).toBe("fake")
    expect(session.terminalSessionId).toBe("fake-1")
    expect(session.token.length).toBeGreaterThanOrEqual(16)
    expect(session.launch).toEqual({
      executable: "/bin/zsh",
      args: ["-lc", "work"],
      cwd: "/tmp",
    })
    expect(session.card).toEqual({ station: null, agent: null })
    const [spawned] = fake.spawns
    expect(spawned.env?.TEND_SOCKET).toBe("/tmp/test-tend.sock")
    expect(spawned.env?.TEND_SESSION_TOKEN).toBe(session.token)
    await runtime.dispose(); await writer.close()
  })

  test("a starting credential is discoverable before spawn and becomes durable only at publication", async () => {
    const { writer, host, fake } = await openWorld()
    const originalSpawn = fake.terminal.spawn.bind(fake.terminal)
    let token = ""
    let starting: StartingAgentIdentity | undefined
    fake.terminal.spawn = (launch, environment) => {
      token = launch.env!.TEND_SESSION_TOKEN!
      expect(host.resolveAgent(token)).toBeUndefined()
      starting = host.resolveStartingAgent(token)
      expect(starting).toMatchObject({ stationId: "workers" })
      return originalSpawn(launch, environment)
    }

    const { id } = await host.verbsFor("workers").spawn({
      displayName: "Starts with discovery",
      launch: { executable: "pi" },
    })

    expect(starting).toMatchObject({ sessionId: id, stationId: "workers" })
    await starting!.publication
    expect(host.resolveStartingAgent(token)).toBeUndefined()
    expect(host.resolveAgent(token)).toEqual({
      sessionId: id,
      stationId: "workers",
      callsign: sessionsOf(writer, "workers")[0]!.callsign,
    })
    expect(sessionsOf(writer, "workers")[0]!.token).toBe(token)
    await runtime.dispose(); await writer.close()
  })

  test("tool-change subscribers and provisional admission close with the SessionHost owner", async () => {
    const { writer, host } = await openWorld()
    let notifications = 0
    host.subscribeToolChanges(() => { notifications += 1 })
    const token = "0123456789abcdef0123456789abcdef"
    host.conversationStartingAgentLifecycle.begin(token, { sessionId: "pending-session", stationId: "workers" })
    const starting = host.resolveStartingAgent(token)
    expect(starting).toBeDefined()
    await host.stop()
    await starting!.publication
    expect(host.resolveStartingAgent(token)).toBeUndefined()
    expect(notifications).toBe(0)
    expect(() => host.conversationStartingAgentLifecycle.begin("fedcba9876543210fedcba9876543210", {
      sessionId: "late-session", stationId: "workers",
    })).toThrow("The terminal adapter did not answer within 5 seconds.")
    const unsubscribe = host.subscribeToolChanges(() => { notifications += 1 })
    unsubscribe()
    expect(notifications).toBe(0)
    await runtime.dispose(); await writer.close()
  })

  test("an adapter rejection settles and removes its starting credential", async () => {
    const { writer, host, fake } = await openWorld()
    let token = ""
    let starting: StartingAgentIdentity | undefined
    fake.terminal.spawn = (launch, environment) => {
      token = launch.env!.TEND_SESSION_TOKEN!
      starting = host.resolveStartingAgent(token)
      return fakeTerminalSpawn(Promise.reject(new Error("spawn refused")))
    }

    await expect(
      host.verbsFor("workers").spawn({
        displayName: "Refused start",
        launch: { executable: "pi" },
      }),
    ).rejects.toThrow("spawn refused")

    await starting!.publication
    expect(host.resolveStartingAgent(token)).toBeUndefined()
    expect(host.resolveAgent(token)).toBeUndefined()
    expect(sessionsOf(writer, "workers")).toEqual([])
    await host.stop()
    await runtime.dispose(); await writer.close()
  })

  test("a refused durable publication invalidates startup before retiring the orphan", async () => {
    const directory = await mkdtemp(join(tmpdir(), "tend-starting-write-"))
    const backingWriter = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory: directory })
    await backingWriter.write((document) => ({
      ...document,
      stations: [bareStation("workers")],
    }))
    const writer: StateWriter = {
      ...backingWriter,
      write: async () => {
        throw new Error("publication refused")
      },
    }
    const fake = fakeTerminal()
    const host = sessionHost({
      writer,
    })
    host.registerAdapter("workers", fake.terminal)
    const originalSpawn = fake.terminal.spawn.bind(fake.terminal)
    let token = ""
    let starting: StartingAgentIdentity | undefined
    fake.terminal.spawn = (launch, environment) => {
      token = launch.env!.TEND_SESSION_TOKEN!
      starting = host.resolveStartingAgent(token)
      return originalSpawn(launch, environment)
    }

    await expect(
      host.verbsFor("workers").spawn({
        displayName: "Unpublished start",
        launch: { executable: "pi" },
      }),
    ).rejects.toThrow("publication refused")

    await starting!.publication
    expect(host.resolveStartingAgent(token)).toBeUndefined()
    expect(host.resolveAgent(token)).toBeUndefined()
    expect(sessionsOf(writer, "workers")).toEqual([])
    expect(fake.kills).toEqual(["fake-1"])
    await host.stop()
    await backingWriter.close()
  })

  test("sessions append in spawn order", async () => {
    const { writer, host } = await openWorld()
    const verbs = host.verbsFor("workers")
    await verbs.spawn({ displayName: "One", launch: { executable: "sh" } })
    await verbs.spawn({ displayName: "Two", launch: { executable: "sh" } })
    expect(sessionsOf(writer, "workers").map((s) => s.displayName)).toEqual([
      "One",
      "Two",
    ])
    await runtime.dispose(); await writer.close()
  })

  test("overlays the private Pi shim path only on the runtime launch", async () => {
    const binDirectory = "/private/tend/program-adapters-v1/bin"
    const { writer, host, fake } = await openWorld({
      programAdapterBinDirectory: binDirectory,
      launchPath: "/inherited/bin",
    })
    const launch = {
      executable: "pi",
      args: ["work"],
      env: {
        PATH: "/authored/bin:/usr/bin",
        TEND_PI_PARENT_PATH: "/forged/bin",
        AUTHOR_VALUE: "kept",
      },
    }

    await host.verbsFor("workers").spawn({ displayName: "Worker", launch })

    expect(sessionsOf(writer, "workers")[0]!.launch).toEqual(launch)
    expect(fake.spawns[0]).toEqual({
      ...launch,
      env: {
        ...launch.env,
        PATH: `${binDirectory}:${launch.env.PATH}`,
        TEND_PI_PARENT_PATH: launch.env.PATH,
        TEND_SOCKET: "/tmp/test-tend.sock",
        TEND_SESSION_TOKEN: sessionsOf(writer, "workers")[0]!.token,
      },
    })
    await host.stop()
    await runtime.dispose(); await writer.close()
  })

  test("a refused adapter PATH consumes no terminal cleanup capacity", async () => {
    const { writer, host, fake } = await openWorld({
      programAdapterBinDirectory: "/private/tend/program-adapters-v1/bin",
      launchPath: "",
      orphanCleanupCapacity: 1,
    })

    await expect(
      host.verbsFor("workers").spawn({
        displayName: "Unsafe",
        launch: { executable: "pi" },
      }),
    ).rejects.toThrow("Tend's Pi program adapter cannot prepare a safe PATH.")
    const valid = host.verbsFor("workers").spawn({
      displayName: "Safe",
      launch: { executable: "pi", env: { PATH: "/usr/bin:/bin" } },
    })

    const { id } = await valid
    expect(sessionsOf(writer, "workers").map((session) => session.id)).toEqual([id])
    expect(fake.spawns).toHaveLength(1)
    await host.stop()
    await runtime.dispose(); await writer.close()
  })

  test("refuses a linked PATH spelling that would recurse into the Pi shim", async () => {
    const root = await mkdtemp(join(tmpdir(), "tend-pi-path-"))
    const binDirectory = join(root, "bin")
    const linkedDirectory = join(root, "linked-bin")
    await mkdir(binDirectory)
    await symlink(binDirectory, linkedDirectory, "dir")
    const { writer, host, fake } = await openWorld({
      programAdapterBinDirectory: binDirectory,
      launchPath: `${linkedDirectory}:/usr/bin`,
    })

    await expect(
      host.verbsFor("workers").spawn({
        displayName: "Recursive",
        launch: { executable: "pi" },
      }),
    ).rejects.toThrow("Tend's Pi program adapter cannot prepare a safe PATH.")
    expect(fake.spawns).toEqual([])
    await host.stop()
    await runtime.dispose(); await writer.close()
  })

  test("refuses empty, relative, repeated, or control-bearing adapter PATH values", async () => {
    const binDirectory = "/private/tend/program-adapters-v1/bin"
    const { writer, host, fake } = await openWorld({
      programAdapterBinDirectory: binDirectory,
      launchPath: "/usr/bin:/bin",
    })
    for (const path of [
      "",
      "relative:/usr/bin",
      `${binDirectory}:/usr/bin`,
      "/usr/bin::/bin",
      "/usr/bin:\n/bin",
    ]) {
      await expect(
        host.verbsFor("workers").spawn({
          displayName: "Unsafe",
          launch: { executable: "pi", env: { PATH: path } },
        }),
      ).rejects.toThrow("Tend's Pi program adapter cannot prepare a safe PATH.")
    }
    expect(fake.spawns).toEqual([])
    await host.stop()
    await runtime.dispose(); await writer.close()
  })

  test("does not replace an author's absolute non-Pi executable", async () => {
    const binDirectory = "/private/tend/program-adapters-v1/bin"
    const { writer, host, fake } = await openWorld({
      programAdapterBinDirectory: binDirectory,
      launchPath: "/usr/bin:/bin",
    })
    const launch = {
      executable: "/bin/sh",
      args: ["-c", "exec pi work"],
      cwd: "/tmp",
    }

    await host.verbsFor("workers").spawn({ displayName: "Nested Pi", launch })

    expect(sessionsOf(writer, "workers")[0]!.launch).toEqual(launch)
    expect(fake.spawns[0]!.executable).toBe("/bin/sh")
    expect(fake.spawns[0]!.args).toEqual(launch.args)
    expect(fake.spawns[0]!.env?.PATH).toBe(
      `${binDirectory}:/usr/bin:/bin`,
    )
    await host.stop()
    await runtime.dispose(); await writer.close()
  })

  test("a hosting daemon records its assigned canonical machine identity", async () => {
    const directory = await mkdtemp(join(tmpdir(), "tend-remote-sessions-"))
    const writer = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory: directory })
    await writer.write((document) => ({
      ...document,
      stations: [bareStation("workers")],
    }))
    const fake = fakeTerminal()
    const host = sessionHost({
      writer,
      socketPath: "/tmp/remote-tend.sock",
      machineId: "brian@dev.internal",
    })
    host.registerAdapter("workers", fake.terminal)

    await host.verbsFor("workers").spawn({
      displayName: "Remote worker",
      launch: { executable: "sh" },
    })

    expect(sessionsOf(writer, "workers")[0]?.machine).toBe(
      "brian@dev.internal",
    )
    await host.stop()
    await runtime.dispose(); await writer.close()
  })

  test("a spawn into a station that is not on the board is refused", async () => {
    const { writer, host } = await openWorld()
    await expect(
      host.verbsFor("gone").spawn({
        displayName: "X",
        launch: { executable: "sh" },
      }),
    ).rejects.toThrow(/gone/)
    await runtime.dispose(); await writer.close()
  })

  test("a malformed display name or launch is refused before the terminal hears anything", async () => {
    const { writer, host, fake } = await openWorld()
    const verbs = host.verbsFor("workers")
    await expect(
      verbs.spawn({ displayName: "  padded  ", launch: { executable: "sh" } }),
    ).rejects.toThrow(/display name/i)
    await expect(
      verbs.spawn({ displayName: "Fine", launch: { executable: "" } }),
    ).rejects.toThrow(/executable/)
    await expect(
      verbs.spawn({
        displayName: "Fine",
        launch: { executable: "sh", env: { OK: 1 as never } },
      }),
    ).rejects.toThrow(/env/)
    await expect(
      verbs.spawn({
        displayName: "Fine",
        launch: { executable: "sh", env: ["array-value"] as never },
      }),
    ).rejects.toThrow(/env/)
    expect(fake.spawns.length).toBe(0)
    await runtime.dispose(); await writer.close()
  })

  test("spawn decodes array items without public hooks or sparse omissions", async () => {
    const { writer, host, fake } = await openWorld()
    const verbs = host.verbsFor("workers")
    const args = ["-lc", "echo ready"]
    Object.defineProperty(args, "map", {
      get() {
        throw new Error("launch args map was read")
      },
    })

    await verbs.spawn({
      displayName: "Plain indexed args",
      launch: { executable: "sh", args },
    })
    const sparse = new Array<string>(1)
    await expect(
      verbs.spawn({
        displayName: "Sparse args",
        launch: { executable: "sh", args: sparse },
      }),
    ).rejects.toThrow("The launch args must be an array of strings.")

    expect(fake.spawns).toHaveLength(1)
    expect(fake.spawns[0]!.args).toEqual(["-lc", "echo ready"])
    await runtime.dispose(); await writer.close()
  })

  test("a failing adapter wears the frame and speaks; the next success clears it", async () => {
    const { writer, host, fake } = await openWorld()
    const verbs = host.verbsFor("workers")
    fake.failSpawns("zellij fell over")
    await expect(
      verbs.spawn({ displayName: "X", launch: { executable: "sh" } }),
    ).rejects.toThrow(/zellij fell over/)
    expect(conditionsOf(writer, "workers")).toEqual([
      { kind: "adapter-failing", detail: "zellij fell over" },
    ])
    fake.failSpawns(undefined)
    await verbs.spawn({ displayName: "X", launch: { executable: "sh" } })
    expect(conditionsOf(writer, "workers")).toEqual([])
    await runtime.dispose(); await writer.close()
  })

  test("an adapter call that does not answer fails after 5 seconds", async () => {
    const directory = await mkdtemp(join(tmpdir(), "tend-sessions-"))
    const writer = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory: directory })
    await writer.write((document) => ({
      ...document,
      stations: [bareStation("workers")],
    }))
    const scheduled: Array<{ callback: () => void; delayMs: number }> = []
    const host = sessionHost({
      writer,
      clock: { now: () => 0, ...{
        setTimeout: (callback, delayMs) => {
          scheduled.push({ callback, delayMs })
          return callback
        },
        clearTimeout: () => {},
      } },
    })
    host.registerAdapter("workers", {
      id: "silent",
      spawn: () => gatedTerminalSpawn(new Promise<void>(() => {}), () => fakeTerminalSpawn("unused")),
      alive: async () => true,
      kill: async () => {},
      attach: () => ({ argv: ["silent"] }),
    })

    const spawning = host.verbsFor("workers").spawn({
      displayName: "Waiting",
      launch: { executable: "sh" },
    })
    await Promise.resolve()
    expect(scheduled.map(({ delayMs }) => delayMs)).toEqual([5_000])
    scheduled[0]!.callback()
    expect(await spawning.catch((error) => error.message)).toBe(
      "The terminal adapter did not answer within 5 seconds.",
    )
    expect(conditionsOf(writer, "workers")).toEqual([
      {
        kind: "adapter-failing",
        detail: "The terminal adapter did not answer within 5 seconds.",
      },
    ])
    await runtime.dispose(); await writer.close()
  })

  test("a spawn that answers after its timeout is killed instead of orphaned", async () => {
    const directory = await mkdtemp(join(tmpdir(), "tend-sessions-"))
    const writer = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory: directory })
    await writer.write((document) => ({
      ...document,
      stations: [bareStation("workers")],
    }))
    const scheduled = new Map<unknown, () => void>()
    const killed: string[] = []
    let finishSpawn!: (id: string) => void
    const host = sessionHost({
      writer,
      clock: { now: () => 0, ...{
        setTimeout: (callback) => {
          scheduled.set(callback, callback)
          return callback
        },
        clearTimeout: (handle) => {
          scheduled.delete(handle)
        },
      } },
    })
    host.registerAdapter("workers", {
      id: "late-spawn",
      spawn: () =>
        fakeTerminalSpawn(new Promise<string>((resolve) => {
          finishSpawn = resolve
        }), async (id) => {
          killed.push(id)
        }),
      alive: async () => true,
      kill: async (id) => {
        killed.push(id)
      },
      attach: () => ({ argv: ["late-spawn"] }),
    })

    const spawning = host.verbsFor("workers").spawn({
      displayName: "Late",
      launch: { executable: "sh" },
    })
    while (scheduled.size === 0) await Bun.sleep(0)
    ;[...scheduled.values()][0]!()
    await expect(spawning).rejects.toThrow(
      "The terminal adapter did not answer within 5 seconds.",
    )
    expect(sessionsOf(writer, "workers")).toEqual([])

    finishSpawn("late-terminal-1")
    await Bun.sleep(0)
    expect(killed).toEqual(["late-terminal-1"])
    expect(sessionsOf(writer, "workers")).toEqual([])
    await runtime.dispose(); await writer.close()
  })
})

describe("archive's walls", () => {
  test("a station cannot archive another station's session; the user can", async () => {
    const { writer, host } = await openWorld()
    const { id } = await host.verbsFor("workers").spawn({
      displayName: "X",
      launch: { executable: "sh" },
    })
    await expect(host.verbsFor("planner").archive(id)).rejects.toThrow(/workers/)
    await host.userVerbs().archive(id)
    expect(sessionsOf(writer, "workers")).toEqual([])
    expect(writer.current().archived.map((entry) => entry.session.id)).toEqual([id])
    await runtime.dispose(); await writer.close()
  })

  test("archiving an unknown session is refused speakably", async () => {
    const { writer, host } = await openWorld()
    await expect(host.userVerbs().archive("sess-nope")).rejects.toThrow(
      /sess-nope/,
    )
    await runtime.dispose(); await writer.close()
  })

  test("an archive whose kill answers after its timeout records the irreversible death", async () => {
    const directory = await mkdtemp(join(tmpdir(), "tend-sessions-"))
    const writer = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory: directory })
    await writer.write((document) => ({
      ...document,
      stations: [bareStation("workers")],
    }))
    const scheduled = new Map<unknown, () => void>()
    let blockKill = false
    let finishKill!: () => void
    const host = sessionHost({
      writer,
      clock: { now: () => 0, ...{
        setTimeout: (callback) => {
          scheduled.set(callback, callback)
          return callback
        },
        clearTimeout: (handle) => {
          scheduled.delete(handle)
        },
      } },
    })
    host.registerAdapter("workers", {
      id: "late-kill",
      spawn: () => fakeTerminalSpawn("terminal-1"),
      alive: async () => true,
      kill: async () => {
        if (!blockKill) return
        await new Promise<void>((resolve) => {
          finishKill = resolve
        })
      },
      attach: () => ({ argv: ["late-kill"] }),
    })
    const { id } = await host.verbsFor("workers").spawn({
      displayName: "Late kill",
      launch: { executable: "sh" },
    })
    blockKill = true

    const archiving = host.userVerbs().archive(id)
    while (scheduled.size === 0) await Bun.sleep(0)
    ;[...scheduled.values()][0]!()
    await expect(archiving).rejects.toThrow(
      "The terminal adapter did not answer within 5 seconds.",
    )
    expect(sessionsOf(writer, "workers")[0]?.alive).toBe(true)

    finishKill()
    while (sessionsOf(writer, "workers")[0]?.alive) await Bun.sleep(0)
    expect(sessionsOf(writer, "workers")[0]?.alive).toBe(false)
    await runtime.dispose(); await writer.close()
  })
})

describe("revive", () => {
  test("revive clears the remnant, re-runs the recorded launch, and re-mints the token", async () => {
    const { writer, host, fake } = await openWorld()
    const verbs = host.verbsFor("workers")
    const { id } = await verbs.spawn({
      displayName: "X",
      launch: { executable: "/bin/zsh", args: ["-lc", "work"] },
    })
    const before = sessionsOf(writer, "workers")[0]
    fake.living.clear()
    await host.pollOnce()
    expect(sessionsOf(writer, "workers")[0].alive).toBe(false)

    await verbs.revive(id, { then: "continue" })
    const after = sessionsOf(writer, "workers")[0]
    expect(after.id).toBe(id)
    expect(after.alive).toBe(true)
    expect(after.terminalSessionId).toBe("fake-2")
    expect(after.token).not.toBe(before.token)
    expect(fake.kills).toEqual(["fake-1"])
    expect(fake.spawns[1].executable).toBe("/bin/zsh")
    expect(fake.spawns[1].env?.TEND_SESSION_TOKEN).toBe(after.token)
    await runtime.dispose(); await writer.close()
  })

  test("the terminal starts, polls and clears a session on the daemon's launch PATH", async () => {
    const { writer, host, fake } = await openWorld({ launchPath: "/launch/bin:/usr/bin" })
    const verbs = host.verbsFor("workers")
    const { id } = await verbs.spawn({ displayName: "X", launch: { executable: "/bin/zsh" } })
    fake.living.clear()
    await host.pollOnce()
    await verbs.revive(id, { then: "continue" })

    expect(fake.launchPaths).toEqual([
      "spawn /launch/bin:/usr/bin",
      "alive /launch/bin:/usr/bin",
      "kill /launch/bin:/usr/bin",
      "spawn /launch/bin:/usr/bin",
    ])
    await runtime.dispose(); await writer.close()
  })

  test("a revive expecting an input revision runs only while that revision stands, and refuses a malformed one", async () => {
    const { writer, host, fake } = await openWorld()
    const verbs = host.verbsFor("workers")
    const { id } = await verbs.spawn({
      displayName: "X",
      launch: { executable: "/bin/zsh", args: ["-lc", "work"] },
    })
    await expect(verbs.revive(id, { then: "continue", expectedInputRevision: 1 })).rejects.toThrow(`The session "${id}" input revision changed; expected 1, current 0.`)
    fake.living.clear()
    await host.pollOnce()
    await expect(verbs.revive(id, { then: "continue", expectedInputRevision: -1 })).rejects.toThrow("expectedInputRevision must be a nonnegative safe integer.")
    await expect(verbs.revive(id, { then: "continue", expectedInputRevision: 1 })).rejects.toThrow(`The session "${id}" input revision changed; expected 1, current 0.`)
    expect(sessionsOf(writer, "workers")[0].alive).toBe(false)
    expect(fake.spawns).toHaveLength(1)
    await verbs.revive(id, { then: "continue", expectedInputRevision: 0 })
    expect(sessionsOf(writer, "workers")[0].alive).toBe(true)
    await host.userVerbs().revive(id, { then: "continue", expectedInputRevision: 0 })
    await runtime.dispose(); await writer.close()
  })

  test("a revived credential is discoverable before spawn and replaces the durable token only at publication", async () => {
    const { writer, host, fake } = await openWorld()
    const verbs = host.verbsFor("workers")
    const { id } = await verbs.spawn({
      displayName: "Revive with discovery",
      launch: { executable: "pi" },
    })
    const previousToken = sessionsOf(writer, "workers")[0]!.token
    fake.living.clear()
    await host.pollOnce()
    const originalSpawn = fake.terminal.spawn.bind(fake.terminal)
    let token = ""
    let starting: StartingAgentIdentity | undefined
    fake.terminal.spawn = (launch, environment) => {
      token = launch.env!.TEND_SESSION_TOKEN!
      expect(token).not.toBe(previousToken)
      expect(host.resolveAgent(token)).toBeUndefined()
      starting = host.resolveStartingAgent(token)
      expect(starting).toMatchObject({ sessionId: id, stationId: "workers" })
      return originalSpawn(launch, environment)
    }

    await verbs.revive(id, { then: "continue" })

    await starting!.publication
    expect(host.resolveStartingAgent(token)).toBeUndefined()
    expect(host.resolveAgent(token)).toEqual({
      sessionId: id,
      stationId: "workers",
      callsign: sessionsOf(writer, "workers")[0]!.callsign,
    })
    expect(sessionsOf(writer, "workers")[0]!.token).toBe(token)
    await runtime.dispose(); await writer.close()
  })

  test("reviving an alive session is a successful no-op", async () => {
    const { writer, host, fake } = await openWorld()
    const verbs = host.verbsFor("workers")
    const { id } = await verbs.spawn({
      displayName: "X",
      launch: { executable: "sh" },
    })
    await verbs.revive(id, { then: "continue" })
    expect(fake.spawns.length).toBe(1)
    expect(fake.kills.length).toBe(0)
    await runtime.dispose(); await writer.close()
  })
})

describe("the alive poll", () => {
  test("the alive cap is global across station boundaries", async () => {
    const { writer, host } = await openWorld()
    const workers = fakeTerminal("workers-terminal")
    const planner = fakeTerminal("planner-terminal")
    host.registerAdapter("workers", workers.terminal)
    host.registerAdapter("planner", planner.terminal)
    for (let index = 0; index < 6; index += 1) {
      await host.verbsFor("workers").spawn({
        displayName: `Worker ${index}`,
        launch: { executable: "sh" },
      })
      await host.verbsFor("planner").spawn({
        displayName: `Planner ${index}`,
        launch: { executable: "sh" },
      })
    }
    let active = 0
    let maximumActive = 0
    let plannerActive = 0
    let blocked = true
    const releases: Array<() => void> = []
    const blockAlive = (fromPlanner: boolean) => async (_id: string) => {
      active += 1
      if (fromPlanner) plannerActive += 1
      maximumActive = Math.max(maximumActive, active)
      if (blocked) {
        await new Promise<void>((resolve) => releases.push(resolve))
      }
      active -= 1
      if (fromPlanner) plannerActive -= 1
      return true
    }
    ;(workers.terminal as Pick<Terminal, "alive">).alive =
      blockAlive(false)
    ;(planner.terminal as Pick<Terminal, "alive">).alive =
      blockAlive(true)

    const polling = host.pollOnce()
    while (active < 6) await Bun.sleep(0)
    try {
      expect(active).toBe(8)
      expect(plannerActive).toBe(2)
      expect(maximumActive).toBeLessThanOrEqual(8)
    } finally {
      blocked = false
      for (const release of releases) release()
      await polling
      await runtime.dispose(); await writer.close()
    }
  })

  test("a shutdown cuts the silent sessions' alive checks at the owner stop bound instead of waiting out their timeouts", async () => {
    const directory = await mkdtemp(join(tmpdir(), "tend-sessions-poll-cap-"))
    const writer = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory: directory })
    const stations = Array.from({ length: 10 }, (_, index) => ({
      ...bareStation(`station-${index}`),
      sessions: [
        {
          id: `session-${index}`,
          callsign: `called-${`session-${index}`}`,
          identityRevision: 0,
          displayName: `Session ${index}`,
          alive: true,
          machine: "local",
          terminal: "silent",
          terminalSessionId: `terminal-session-${index}`,
          token: `token-${index}`,
          launch: { executable: "sh" },
          card: { station: null, agent: null }, asks: [], board: { template: { id: "blank", regions: [] }, proposals: [] },
        },
      ],
    }))
    await writer.write((document) => ({ ...document, stations }))
    type Scheduled = {
      callback: () => void
      delayMs: number
      fired: boolean
      cleared: boolean
    }
    const scheduled: Scheduled[] = []
    const host = sessionHost({
      writer,
      clock: { now: () => 0, ...{
        setTimeout: (callback, delayMs) => {
          const entry = { callback, delayMs, fired: false, cleared: false }
          scheduled.push(entry)
          return entry
        },
        clearTimeout: (handle) => {
          if (handle !== undefined) (handle as Scheduled).cleared = true
        },
      } },
    })
    const silent: Terminal = {
      id: "silent",
      spawn: () => fakeTerminalSpawn("unused"),
      alive: async () => new Promise<boolean>(() => {}),
      kill: async () => {},
      attach: () => ({ argv: ["silent"] }),
    }
    for (const station of stations) host.registerAdapter(station.id, silent)

    host.startPolling()
    const pollTimer = scheduled.find((entry) => entry.delayMs === 2_000)!
    pollTimer.fired = true
    pollTimer.callback()
    for (
      let turn = 0;
      turn < 50 &&
      scheduled.filter(
        (entry) => entry.delayMs === 5_000 && !entry.fired && !entry.cleared,
      ).length < 1;
      turn += 1
    ) {
      await Bun.sleep(0)
    }
    const firstWave = scheduled.filter(
      (entry) => entry.delayMs === 5_000 && !entry.fired && !entry.cleared,
    ).length
    let stopped = false
    const stopping = runtime.dispose().then(() => {
      stopped = true
    })
    const cut = scheduled.find((entry) => entry.delayMs === OWNER_STOP_BOUND_MS)!
    await Bun.sleep(1)
    expect(stopped).toBe(false)
    cut.fired = true
    cut.callback()
    await stopping

    expect(firstWave).toBe(8)
    expect(scheduled.filter((entry) => entry.delayMs === 5_000 && entry.fired)).toEqual([])
    expect(scheduled.filter((entry) => !entry.fired && !entry.cleared)).toEqual([])
    await writer.close()
  })

  test("alive checks run concurrently under a deliberate cap", async () => {
    const { writer, host, fake } = await openWorld()
    const verbs = host.verbsFor("workers")
    for (let index = 0; index < 12; index += 1) {
      await verbs.spawn({
        displayName: `Worker ${index}`,
        launch: { executable: "sh" },
      })
    }
    let blocked = true
    let active = 0
    let maximumActive = 0
    const releases: Array<() => void> = []
    ;(fake.terminal as Pick<Terminal, "alive">).alive =
      async () => {
        active += 1
        maximumActive = Math.max(maximumActive, active)
        if (blocked) {
          await new Promise<void>((resolve) => releases.push(resolve))
        }
        active -= 1
        return true
      }

    const polling = host.pollOnce()
    while (active === 0) await Bun.sleep(0)
    try {
      expect(active).toBe(8)
      expect(maximumActive).toBeLessThanOrEqual(8)
    } finally {
      blocked = false
      for (const release of releases) release()
      await polling
      await runtime.dispose(); await writer.close()
    }
  })

  test("a concurrent alive result cannot overwrite a newer terminal incarnation", async () => {
    const { writer, host, fake } = await openWorld()
    const { id } = await host.verbsFor("workers").spawn({
      displayName: "Incarnation",
      launch: { executable: "sh" },
    })
    let release!: () => void
    let entered!: () => void
    const started = new Promise<void>((resolve) => {
      entered = resolve
    })
    ;(fake.terminal as Pick<Terminal, "alive">).alive =
      async () => {
        entered()
        await new Promise<void>((resolve) => {
          release = resolve
        })
        return false
      }
    const polling = host.pollOnce()
    await started
    await writer.write((document) => ({
      ...document,
      stations: document.stations.map((station) => ({
        ...station,
        sessions: station.sessions.map((session) =>
          session.id === id
            ? { ...session, terminalSessionId: "new-incarnation", alive: true }
            : session,
        ),
      })),
    }))
    release()
    await polling

    expect(sessionsOf(writer, "workers")[0]).toEqual(
      expect.objectContaining({
        id,
        terminalSessionId: "new-incarnation",
        alive: true,
      }),
    )
    await runtime.dispose(); await writer.close()
  })

  test("concurrent adapter failures narrate in stable session order", async () => {
    const { writer, host, fake } = await openWorld()
    const verbs = host.verbsFor("workers")
    await verbs.spawn({ displayName: "First", launch: { executable: "sh" } })
    await verbs.spawn({ displayName: "Second", launch: { executable: "sh" } })
    const reject = new Map<string, (error: Error) => void>()
    ;(fake.terminal as Pick<Terminal, "alive">).alive =
      (id) =>
        new Promise<boolean>((_resolve, rejectAlive) => {
          reject.set(id, rejectAlive)
        })

    const polling = host.pollOnce()
    while (reject.size < 2) await Bun.sleep(0)
    reject.get("fake-2")!(new Error("second failure"))
    await Bun.sleep(0)
    reject.get("fake-1")!(new Error("first failure"))
    await polling

    expect(conditionsOf(writer, "workers")).toEqual([
      { kind: "adapter-failing", detail: "first failure" },
    ])
    await runtime.dispose(); await writer.close()
  })

  test("a death flips the fact; a healthy pass writes nothing", async () => {
    const { writer, host, fake } = await openWorld()
    await host.verbsFor("workers").spawn({
      displayName: "X",
      launch: { executable: "sh" },
    })
    await host.pollOnce()
    const settled = writer.current().revision
    await host.pollOnce()
    expect(writer.current().revision).toBe(settled)
    fake.living.clear()
    await host.pollOnce()
    expect(sessionsOf(writer, "workers")[0].alive).toBe(false)
    expect(writer.current().revision).toBe(settled + 1)
    await runtime.dispose(); await writer.close()
  })

  test("an adapter that cannot answer wears the frame until it can", async () => {
    const { writer, host, fake } = await openWorld()
    await host.verbsFor("workers").spawn({
      displayName: "X",
      launch: { executable: "sh" },
    })
    fake.failAlive("zellij state is unreadable")
    await host.pollOnce()
    expect(conditionsOf(writer, "workers")).toEqual([
      { kind: "adapter-failing", detail: "zellij state is unreadable" },
    ])
    fake.failAlive(undefined)
    await host.pollOnce()
    expect(conditionsOf(writer, "workers")).toEqual([])
    await runtime.dispose(); await writer.close()
  })

  test("a session whose adapter is gone keeps its last-known fact, quietly", async () => {
    const { writer, host } = await openWorld()
    await host.verbsFor("workers").spawn({
      displayName: "X",
      launch: { executable: "sh" },
    })
    host.unregisterAdapter("workers")
    const before = writer.current().revision
    await host.pollOnce()
    expect(sessionsOf(writer, "workers")[0].alive).toBe(true)
    expect(writer.current().revision).toBe(before)
    await runtime.dispose(); await writer.close()
  })
})

describe("move", () => {
  const wireWorld = async () => {
    const world = await openWorld()
    const arrivals: Array<{ stationId: string; sessionId: string }> = []
    world.host.wireHosting(
      hostingPort({
        declaredFacts: (stationId) =>
          stationId === "workers" || stationId === "planner"
            ? { machine: "local", terminal: "fake" }
            : stationId === "elsewhere"
              ? { machine: "local", terminal: "other" }
              : undefined,
        runArrival: async (stationId, session) => {
          arrivals.push({ stationId, sessionId: session.id })
        },
      }),
    )
    return { ...world, arrivals }
  }

  test("a move changes ownership only: appended to the destination, station slot cleared, agent slot riding", async () => {
    const { writer, host, arrivals } = await wireWorld()
    const { id } = await host.verbsFor("workers").spawn({
      displayName: "X",
      launch: { executable: "sh" },
    })
    await writer.write((document) => ({
      ...document,
      stations: document.stations.map((station) => ({
        ...station,
        sessions: station.sessions.map((session) => ({
          ...session,
          card: { station: { note: "from workers" }, agent: { hand: "mine" } },
        })),
      })),
    }))
    await host.verbsFor("workers").move(id, "planner")
    expect(sessionsOf(writer, "workers")).toEqual([])
    const [moved] = sessionsOf(writer, "planner")
    expect(moved.id).toBe(id)
    expect(moved.card.station).toBeNull()
    expect(moved.card.agent).toEqual({ hand: "mine" })
    expect(arrivals).toEqual([{ stationId: "planner", sessionId: id }])
    await runtime.dispose(); await writer.close()
  })

  test("a spawn is not an arrival", async () => {
    const { writer, host, arrivals } = await wireWorld()
    await host.verbsFor("workers").spawn({
      displayName: "X",
      launch: { executable: "sh" },
    })
    expect(arrivals).toEqual([])
    await runtime.dispose(); await writer.close()
  })

  test("unlike homes are a labeled error", async () => {
    const { writer, host } = await wireWorld()
    const { id } = await host.verbsFor("workers").spawn({
      displayName: "X",
      launch: { executable: "sh" },
    })
    await expect(
      host.verbsFor("workers").move(id, "elsewhere"),
    ).rejects.toThrow(/terminal|machine/)
    expect(sessionsOf(writer, "workers").length).toBe(1)
    await runtime.dispose(); await writer.close()
  })

  test("move belongs to the current owner — and to the user", async () => {
    const { writer, host } = await wireWorld()
    const { id } = await host.verbsFor("workers").spawn({
      displayName: "X",
      launch: { executable: "sh" },
    })
    await expect(host.verbsFor("planner").move(id, "planner")).rejects.toThrow(
      /workers/,
    )
    await host.userVerbs().move(id, "planner")
    expect(sessionsOf(writer, "planner").length).toBe(1)
    await host.verbsFor("planner").move(id, "workers")
    expect(sessionsOf(writer, "workers").length).toBe(1)
    await runtime.dispose(); await writer.close()
  })

  test("a destination that is not running is refused speakably", async () => {
    const { writer, host } = await wireWorld()
    const { id } = await host.verbsFor("workers").spawn({
      displayName: "X",
      launch: { executable: "sh" },
    })
    await expect(host.verbsFor("workers").move(id, "ghost")).rejects.toThrow(
      /ghost/,
    )
    await runtime.dispose(); await writer.close()
  })

  test("moveAll carries a gravestone's whole population to its declared id, creating it, and empties the record", async () => {
    const { writer, host } = await openWorld()
    const { id } = await host.verbsFor("workers").spawn({
      displayName: "X",
      launch: { executable: "sh" },
    })
    await host.moveAll("workers", "declared-id")
    expect(sessionsOf(writer, "workers")).toEqual([])
    expect(
      writer.current().stations
        .find((station) => station.id === "declared-id")
        ?.sessions.map((session) => session.id),
    ).toEqual([id])
    await runtime.dispose(); await writer.close()
  })

  test("moveAll of an empty or absent record writes nothing", async () => {
    const { writer, host } = await openWorld()
    const before = writer.current().revision
    await host.moveAll("workers", "declared-id")
    await host.moveAll("ghost", "declared-id")
    expect(writer.current().revision).toBe(before)
    await runtime.dispose(); await writer.close()
  })

  const ownedWorld = async () => {
    const world = await wireWorld()
    const { id: owner } = await world.host.verbsFor("workers").spawn({
      displayName: "Owner",
      launch: { executable: "sh" },
    })
    await world.writer.write((document) => ({
      ...document,
      stations: document.stations.map((station) =>
        station.id === "planner" ? { ...station, ownerSessionId: owner } : station,
      ),
    }))
    const { id: inside } = await world.host.userVerbs().spawnInto("planner", {
      displayName: "Inside",
      launch: { executable: "sh" },
    })
    return { ...world, owner, inside }
  }

  test("a station reaches the sessions of a station one of its sessions owns — move and archive alike — and the node never reaches its owner", async () => {
    const { writer, host, owner, inside } = await ownedWorld()
    await host.verbsFor("workers").move(inside, "workers")
    expect(sessionsOf(writer, "workers").map(({ id }) => id).sort()).toEqual([inside, owner].sort())
    await host.verbsFor("workers").move(inside, "planner")
    expect(sessionsOf(writer, "planner").map(({ id }) => id)).toEqual([inside])
    await host.verbsFor("workers").archive(inside)
    expect(sessionsOf(writer, "planner")).toEqual([])
    await expect(host.verbsFor("planner").move(owner, "planner")).rejects.toThrow(/workers/)
    await expect(host.verbsFor("planner").archive(owner)).rejects.toThrow(/workers/)
    await runtime.dispose(); await writer.close()
  })

  test("a stale owner refuses at commit: the owner moved out between the precheck and the write", async () => {
    const { writer, host, owner, inside } = await ownedWorld()
    const departed = host.userVerbs().move(owner, "planner")
    await expect(host.verbsFor("workers").move(inside, "workers")).rejects.toThrow(/planner/)
    await departed
    expect(sessionsOf(writer, "planner").map(({ id }) => id).sort()).toEqual([inside, owner].sort())
    expect(sessionsOf(writer, "workers")).toEqual([])
    await runtime.dispose(); await writer.close()
  })
})

describe("the agent's direct self reach", () => {
  const movableWorld = async () => {
    const world = await openWorld()
    world.host.wireHosting(
      hostingPort({
        declaredFacts: (stationId) =>
          stationId === "workers" || stationId === "planner"
            ? { machine: "local", terminal: "fake" }
            : undefined,
        runArrival: async () => {},
        runPrompted: async () => {},
      }),
    )
    return world
  }

  test("a queued self draw follows the same credential across a move", async () => {
    const { writer, host } = await movableWorld()
    const { id } = await host.verbsFor("workers").spawn({
      displayName: "Moving hand",
      launch: { executable: "sh" },
    })
    const token = sessionsOf(writer, "workers")[0]!.token
    const identity = host.resolveAgent(token)
    if (identity === undefined) throw new Error("the agent did not resolve")

    const move = host.userVerbs().move(id, "planner")
    const draw = host.agentVerbs(identity.sessionId, token).draw({ hand: "follow me" })
    const outcomes = await Promise.allSettled([move, draw])
    const destination = sessionsOf(writer, "planner")
    await runtime.dispose(); await writer.close()

    expect(outcomes.map(({ status }) => status)).toEqual([
      "fulfilled",
      "fulfilled",
    ])
    expect(destination).toHaveLength(1)
    expect(destination[0]!.card).toEqual({
      station: null,
      agent: { hand: "follow me" },
    })
  })

  test("a held self archive preserves the same incarnation after it moves", async () => {
    const { writer, host, fake } = await movableWorld()
    const { id } = await host.verbsFor("workers").spawn({
      displayName: "Moving process",
      launch: { executable: "sh" },
    })
    const token = sessionsOf(writer, "workers")[0]!.token
    const identity = host.resolveAgent(token)
    if (identity === undefined) throw new Error("the agent did not resolve")
    let release!: () => void
    let entered!: () => void
    const started = new Promise<void>((resolve) => {
      entered = resolve
    })
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    const originalKill = fake.terminal.kill.bind(fake.terminal)
    ;(fake.terminal as Pick<Terminal, "kill">).kill = async (
      terminalId,
      environment,
    ) => {
      entered()
      await gate
      await originalKill(terminalId, environment)
    }

    const archive = host.agentVerbs(identity.sessionId, token).archive()
    await started
    await host.userVerbs().move(id, "planner")
    release()
    const [outcome] = await Promise.allSettled([archive])
    const remaining = writer.current().stations.flatMap(
      (station) => station.sessions,
    )
    const archived = writer.current().archived
    await runtime.dispose(); await writer.close()

    expect(outcome!.status).toBe("fulfilled")
    expect(fake.kills).toEqual(["fake-1"])
    expect(remaining).toEqual([])
    expect(archived[0]!.session.id).toBe(id)
  })

  test("another token and a superseded incarnation cannot borrow a self facade", async () => {
    const { writer, host, fake } = await movableWorld()
    await host.verbsFor("workers").spawn({
      displayName: "Other",
      launch: { executable: "sh" },
    })
    const { id } = await host.verbsFor("workers").spawn({
      displayName: "Revived",
      launch: { executable: "sh" },
    })
    const [other, original] = sessionsOf(writer, "workers")
    const identity = host.resolveAgent(original!.token)
    if (identity === undefined) throw new Error("the agent did not resolve")

    await expect(
      host.agentVerbs(identity.sessionId, other!.token).draw({ stolen: true }),
    ).rejects.toThrow("credential is invalid")
    fake.living.delete(original!.terminalSessionId!)
    await host.pollOnce()
    await host.verbsFor("workers").revive(id, { then: "continue" })
    const revived = sessionsOf(writer, "workers").find(
      (session) => session.id === id,
    )!
    await expect(
      host.agentVerbs(identity.sessionId, original!.token).draw({ stale: true }),
    ).rejects.toThrow("credential is invalid")
    await expect(
      host.agentVerbs(identity.sessionId, original!.token).archive(),
    ).rejects.toThrow("credential is invalid")

    expect(revived.token).not.toBe(original!.token)
    expect(revived.card.agent).toBeNull()
    expect(sessionsOf(writer, "workers").some((session) => session.id === id)).toBe(
      true,
    )
    await runtime.dispose(); await writer.close()
  })
})

describe("attach", () => {
  test("the attach command comes from the session's own recorded terminal", async () => {
    const { writer, host } = await openWorld()
    const { id } = await host.verbsFor("workers").spawn({
      displayName: "X",
      launch: { executable: "sh" },
    })
    expect(host.attachCommandFor(id)).toEqual({
      argv: ["fake", "attach", "fake-1"],
    })
    await runtime.dispose(); await writer.close()
  })

  test("an unknown session or a gone adapter refuses speakably", async () => {
    const { writer, host } = await openWorld()
    expect(() => host.attachCommandFor("sess-nope")).toThrow(/sess-nope/)
    const { id } = await host.verbsFor("workers").spawn({
      displayName: "X",
      launch: { executable: "sh" },
    })
    host.unregisterAdapter("workers")
    expect(host.attachCommandFor(id).argv[0]).toBe("fake")
    await runtime.dispose(); await writer.close()
  })
})

describe("archive, restore, rename — amendment 01", () => {
  test("archive shelves the record whole and kills the terminal's session", async () => {
    const { writer, host, fake } = await openWorld()
    const { id } = await host.verbsFor("workers").spawn({
      displayName: "Shelve me",
      subtitle: "kept through the archive",
      launch: { executable: "sh" },
    })
    await host.verbsFor("workers").archive(id)
    expect(sessionsOf(writer, "workers")).toEqual([])
    expect(fake.kills).toEqual(["fake-1"])
    const [entry] = writer.current().archived
    expect(entry.stationId).toBe("workers")
    expect(entry.session.id).toBe(id)
    expect(entry.session.alive).toBe(false)
    expect(entry.session.launch).toEqual({ executable: "sh" })
    expect(entry.session.subtitle).toBe("kept through the archive")
    await runtime.dispose(); await writer.close()
  })

  test("restore returns it to its owner, alive false, revivable", async () => {
    const { writer, host, fake } = await openWorld()
    const { id } = await host.verbsFor("workers").spawn({
      displayName: "Shelve me",
      subtitle: "kept through restore",
      launch: { executable: "sh" },
    })
    await host.verbsFor("workers").archive(id)
    await host.userVerbs().restore(id)
    expect(writer.current().archived).toEqual([])
    const [session] = sessionsOf(writer, "workers")
    expect(session.id).toBe(id)
    expect(session.alive).toBe(false)
    expect(session.subtitle).toBe("kept through restore")
    await host.verbsFor("workers").revive(id, { then: "continue" })
    expect(sessionsOf(writer, "workers")[0].alive).toBe(true)
    expect(fake.spawns.length).toBe(2)
    await runtime.dispose(); await writer.close()
  })

  test("archive takes a conversation's saved code with it, and restore brings none back", async () => {
    const { writer, host } = await openWorld()
    const { id } = await host.verbsFor("workers").spawn({
      displayName: "Sprout",
      launch: { executable: "sh" },
    })
    await writer.write((document) => ({
      ...document,
      stations: document.stations.map((station) => ({
        ...station,
        sessions: station.sessions.map((session) => session.id === id
          ? { ...rawSession(session), alive: false, run: { kind: "conversation" as const, keepAlive: false, rest: { kind: "none" as const }, program: "pi", sessionFile: `/state/${id}.jsonl`, summary: { status: "idle" as const, revision: 0, epoch: 1, pendingRequests: 0 } } }
          : session),
      })),
    }))
    const self = { kind: "agent", sessionId: id } as const
    await host.code.save({ name: "gather", kind: "program", source: "return 1" }, self)
    expect((await host.code.list(self)).code.map((entry) => entry.name)).toEqual(["gather"])
    await host.verbsFor("workers").archive(id)
    const archived = writer.current().archived[0]!.session.run
    expect(archived?.kind === "conversation" && Object.hasOwn(archived, "savedCode")).toBe(false)
    await host.userVerbs().restore(id)
    expect(await host.code.list(self)).toEqual({ code: [] })
    await runtime.dispose(); await writer.close()
  })

  test("a session spawned on a subject still says so after archive and restore, and in the drawer's list", async () => {
    const { writer, host } = await openWorld()
    const onTicket = { kind: "ticket", id: "TEN-12", url: "https://linear.app/t/TEN-12", target: { station: "backlog", desk: "TEN-12" } }
    const { id } = await host.verbsFor("workers").spawn({
      displayName: "Builder",
      refs: [onTicket],
      launch: { executable: "sh" },
    })
    expect(sessionsOf(writer, "workers")[0].refs).toEqual([onTicket])
    await host.verbsFor("workers").archive(id)
    expect(writer.current().archived[0].session.refs).toEqual([onTicket])
    expect(host.userVerbs().archived()).toEqual({ revision: expect.any(String), sessions: [expect.objectContaining({ stationId: "workers", id, callsign: expect.stringMatching(/^[a-z]+-[a-z]+$/), displayName: "Builder", refs: [onTicket] })] })
    await host.userVerbs().restore(id)
    expect(sessionsOf(writer, "workers")[0].refs).toEqual([onTicket])
    await runtime.dispose(); await writer.close()
  })

  test("a spawn's refs are bounded at the verb: a ninth ref or a ref of the wrong shape never costs a process", async () => {
    const { writer, host, fake } = await openWorld()
    const nine = Array.from({ length: 9 }, (_, index) => ({ kind: "ticket", id: `${index}` }))
    await expect(host.verbsFor("workers").spawn({ displayName: "Too many", refs: nine, launch: { executable: "sh" } })).rejects.toThrow(/refs carries at most 8/)
    await expect(host.verbsFor("workers").spawn({ displayName: "Bad kind", refs: [{ kind: "Ticket", id: "1" }], launch: { executable: "sh" } })).rejects.toThrow(/refs\[0\]\.kind/)
    expect(fake.spawns).toEqual([])
    expect(sessionsOf(writer, "workers")).toEqual([])
    await runtime.dispose(); await writer.close()
  })

  test("rename replaces a session's refs whole: absent keeps them, a list replaces, null and [] clear — each beside the subtitle", async () => {
    const { writer, host } = await openWorld()
    const onTicket = { kind: "ticket", id: "TEN-12" }
    const onPr = { kind: "pr", id: "41", url: "https://github.com/o/r/pull/41", target: { station: "prs", desk: "41" } }
    const { id } = await host.verbsFor("workers").spawn({
      displayName: "Builder",
      subtitle: "on the ticket",
      refs: [onTicket],
      launch: { executable: "sh" },
    })
    const at = () => sessionsOf(writer, "workers")[0]!.identityRevision
    await host.verbsFor("workers").rename(id, { displayName: "Builder", expectedIdentityRevision: at() })
    expect(sessionsOf(writer, "workers")[0]).toMatchObject({ subtitle: "on the ticket", refs: [onTicket] })
    await host.verbsFor("workers").rename(id, { displayName: "Builder", refs: [onTicket, onPr], expectedIdentityRevision: at() })
    expect(sessionsOf(writer, "workers")[0]).toMatchObject({ subtitle: "on the ticket", refs: [onTicket, onPr] })
    await host.verbsFor("workers").rename(id, { displayName: "Builder", subtitle: null, expectedIdentityRevision: at() })
    expect(sessionsOf(writer, "workers")[0]).not.toHaveProperty("subtitle")
    expect(sessionsOf(writer, "workers")[0].refs).toEqual([onTicket, onPr])
    await host.verbsFor("workers").rename(id, { displayName: "Builder", refs: [], expectedIdentityRevision: at() })
    expect(sessionsOf(writer, "workers")[0]).not.toHaveProperty("refs")
    await host.verbsFor("workers").rename(id, { displayName: "Builder", subtitle: "again", refs: [onPr], expectedIdentityRevision: at() })
    await host.verbsFor("workers").rename(id, { displayName: "Builder", refs: null, expectedIdentityRevision: at() })
    expect(sessionsOf(writer, "workers")[0]).toMatchObject({ displayName: "Builder", subtitle: "again" })
    expect(sessionsOf(writer, "workers")[0]).not.toHaveProperty("refs")
    await expect(host.verbsFor("planner").rename(id, { displayName: "Builder", refs: [onPr], expectedIdentityRevision: at() })).rejects.toThrow(/workers/)
    await expect(host.verbsFor("workers").rename(id, { displayName: "Builder", refs: [{ kind: "pr", id: "41", note: "x" }] as never, expectedIdentityRevision: at() })).rejects.toThrow(/refs\[0\] does not know the key "note"/)
    await runtime.dispose(); await writer.close()
  })

  test("two renames from one identity revision: the second is refused with the identity that stands, and its retry keeps both changes", async () => {
    const { writer, host } = await openWorld()
    const onProject = { kind: "project", id: "p-1" }
    const onPr = { kind: "pr", id: "#41" }
    const { id } = await host.verbsFor("workers").spawn({ displayName: "Builder", refs: [{ kind: "ticket", id: "THE-1" }], launch: { executable: "sh" } })
    const read = sessionsOf(writer, "workers")[0]!
    expect(read.identityRevision).toBe(0)
    await host.verbsFor("workers").rename(id, { displayName: read.displayName, refs: [...read.refs!, onPr], expectedIdentityRevision: read.identityRevision })
    const refused = await host.verbsFor("workers").rename(id, { displayName: read.displayName, refs: [...read.refs!, onProject], expectedIdentityRevision: read.identityRevision }).catch((error: unknown) => error)
    expect(isIdentityRevisionMoved(refused)).toBe(true)
    const current = (refused as IdentityRevisionMoved).current
    expect(current).toEqual({ identityRevision: 1, displayName: "Builder", subtitle: null, refs: [{ kind: "ticket", id: "THE-1" }, onPr] })
    expect((refused as Error).message).toMatch(/expected 0, current 1/)
    await host.verbsFor("workers").rename(id, { displayName: current.displayName, refs: [...current.refs, onProject], expectedIdentityRevision: current.identityRevision })
    expect(sessionsOf(writer, "workers")[0]).toMatchObject({ identityRevision: 2, refs: [{ kind: "ticket", id: "THE-1" }, onPr, onProject] })
    expect(projectSnapshot(writer.current()).stations.find((station) => station.id === "workers")?.sessions[0]).toMatchObject({ identityRevision: 2 })
    await expect(host.userVerbs().rename(id, { displayName: "Person", expectedIdentityRevision: -1 })).rejects.toThrow(/nonnegative safe integer/)
    await host.userVerbs().rename(id, { displayName: "Person", expectedIdentityRevision: 2 })
    expect(sessionsOf(writer, "workers")[0]).toMatchObject({ displayName: "Person", identityRevision: 3, refs: [{ kind: "ticket", id: "THE-1" }, onPr, onProject] })
    await runtime.dispose(); await writer.close()
  })

  test("rest is a conversation's alone, and only its own station's", async () => {
    const { writer, host } = await openWorld()
    const { id } = await host.verbsFor("workers").spawn({ displayName: "Terminal", launch: { executable: "sh" } })
    await expect(host.verbsFor("planner").rest(id)).rejects.toThrow(/workers/)
    await expect(host.verbsFor("workers").rest(id)).rejects.toThrow(/is not a conversation/)
    expect(sessionsOf(writer, "workers")[0]).toMatchObject({ id, alive: true })
    await runtime.dispose(); await writer.close()
  })

  test("an unlisted spawn is recorded and projected unlisted until its own station shows it", async () => {
    const { writer, host } = await openWorld()
    const { id } = await host.verbsFor("workers").spawn({ displayName: "Draft", launch: { executable: "sh" }, unlisted: true })
    expect(sessionsOf(writer, "workers")[0]).toMatchObject({ id, unlisted: true })
    expect(projectSnapshot(writer.current()).stations.find((station) => station.id === "workers")?.sessions[0]).toMatchObject({ id, unlisted: true })
    await expect(host.verbsFor("planner").show(id)).rejects.toThrow(/workers/)
    await host.verbsFor("workers").show(id)
    expect(sessionsOf(writer, "workers")[0]).not.toHaveProperty("unlisted")
    expect(projectSnapshot(writer.current()).stations.find((station) => station.id === "workers")?.sessions[0]).not.toHaveProperty("unlisted")
    await host.verbsFor("workers").show(id)
    const { id: listed } = await host.verbsFor("workers").spawn({ displayName: "Listed", launch: { executable: "sh" } })
    expect(sessionsOf(writer, "workers").find((session) => session.id === listed)).not.toHaveProperty("unlisted")
    await runtime.dispose(); await writer.close()
  })

  test("a station keeps alive only its own conversations; a terminal session has nothing to keep alive", async () => {
    const { writer, host } = await openWorld()
    const { id } = await host.verbsFor("workers").spawn({ displayName: "Shell", launch: { executable: "sh" } })
    await expect(host.verbsFor("planner").keepAlive(id, true)).rejects.toThrow(/workers/)
    await expect(host.verbsFor("workers").keepAlive(id, true)).rejects.toThrow(/is not a conversation/)
    await expect(host.verbsFor("workers").keepAlive(id, "yes" as never)).rejects.toThrow(/keepAlive/)
    await runtime.dispose(); await writer.close()
  })

  test("restore into a missing owner is refused speakably", async () => {
    const { writer, host } = await openWorld()
    const { id } = await host.verbsFor("workers").spawn({
      displayName: "Shelve me",
      launch: { executable: "sh" },
    })
    await host.verbsFor("workers").archive(id)
    await writer.write((document) => ({
      ...document,
      stations: document.stations.filter((station) => station.id !== "workers"),
    }))
    await expect(host.userVerbs().restore(id)).rejects.toThrow(/workers/)
    await runtime.dispose(); await writer.close()
  })

  const archivedUnderRemovedStation = async (succeeds: Readonly<Record<string, readonly string[]>>, removeOwner = true) => {
    const world = await openWorld({ grants: true })
    world.host.wireHosting(hostingPort({
      declaredFacts: () => ({ machine: "local", terminal: "fake" }),
      succeedsOf: (stationId) => succeeds[stationId] ?? [],
    }))
    const { id } = await world.host.verbsFor("workers").spawn({ displayName: "Orphan", launch: { executable: "sh" } })
    await world.host.verbsFor("workers").mintGrant!({ sessionId: id, for: "user", resources: ["recipient"], operations: ["sessions.send"], epoch: "old" })
    await world.host.verbsFor("workers").archive(id)
    if (removeOwner) {
      await world.writer.write((document) => ({
        ...document,
        stations: document.stations.filter((station) => station.id !== "workers"),
      }))
    }
    return { ...world, id }
  }

  test("a station that succeeds a removed station restores its archived session into itself", async () => {
    const { writer, host, grantStore, id } = await archivedUnderRemovedStation({ planner: ["workers"] })
    await host.verbsFor("planner").restore(id)
    expect(writer.current().archived).toEqual([])
    const [session] = sessionsOf(writer, "planner")
    expect(session.id).toBe(id)
    expect(session.alive).toBe(false)
    expect(session.movedFrom).toEqual(["workers"])
    expect((await grantStore!.list()).filter((grant) => grant.state === "active")).toEqual([])
    await runtime.dispose(); await writer.close()
  })

  test("a successor that keeps session lifecycles prepares the restore and owns the lifecycle the gone station held", async () => {
    const { writer, host } = await openWorld()
    const running = (stationId: string) => writer.current().stations.some((station) => station.id === stationId)
    const restoredBy: string[] = []
    host.wireHosting(hostingPort({
      declaredFacts: (stationId) => running(stationId) ? { machine: "local", terminal: "fake" } : undefined,
      declaresSessionLifecycle: running,
      runSessionRestore: async (stationId) => { restoredBy.push(stationId) },
      succeedsOf: (stationId) => stationId === "planner" ? ["workers"] : [],
    }))
    const { id } = await host.verbsFor("workers").spawn({ displayName: "Owned", launch: { executable: "sh" } })
    await host.verbsFor("workers").archive(id)
    await writer.write((document) => ({ ...document, stations: document.stations.filter((station) => station.id !== "workers") }))
    await host.verbsFor("planner").restore(id)
    expect(restoredBy).toEqual(["planner"])
    expect(sessionsOf(writer, "planner")[0].lifecycleOwner).toEqual({ stationId: "planner" })
    await runtime.dispose(); await writer.close()
  })

  test("a successor restores only a session that could run where it runs, as a move would", async () => {
    const { writer, host } = await openWorld()
    host.wireHosting(hostingPort({
      declaredFacts: (stationId) => stationId === "planner" ? { machine: "local", terminal: "elsewhere" } : { machine: "local", terminal: "fake" },
      succeedsOf: (stationId) => stationId === "planner" ? ["workers"] : [],
    }))
    const { id } = await host.verbsFor("workers").spawn({ displayName: "Homed", launch: { executable: "sh" } })
    await host.verbsFor("workers").archive(id)
    await writer.write((document) => ({ ...document, stations: document.stations.filter((station) => station.id !== "workers") }))
    await expect(host.verbsFor("planner").restore(id)).rejects.toThrow(/same machine and terminal/)
    expect(writer.current().archived.map((entry) => entry.session.id)).toEqual([id])
    await runtime.dispose(); await writer.close()
  })

  test("two successors of one removed station can each restore its sessions", async () => {
    const { writer, host, id } = await archivedUnderRemovedStation({ planner: ["workers"], reviewers: ["workers"] })
    await writer.write((document) => ({ ...document, stations: [...document.stations, bareStation("reviewers")] }))
    const second = await host.verbsFor("planner").spawn({ displayName: "Second", launch: { executable: "sh" } })
    await writer.write((document) => ({
      ...document,
      stations: document.stations.map((station) => station.id === "planner" ? { ...station, sessions: station.sessions.filter((session) => session.id !== second.id) } : station),
      archived: [...document.archived, { stationId: "workers", session: { ...sessionsOf(writer, "planner").find((session) => session.id === second.id)!, alive: false } }],
    }))
    await host.verbsFor("planner").restore(id)
    await host.verbsFor("reviewers").restore(second.id)
    expect(sessionsOf(writer, "planner").map((session) => session.id)).toEqual([id])
    expect(sessionsOf(writer, "reviewers").map((session) => session.id)).toEqual([second.id])
    await runtime.dispose(); await writer.close()
  })

  test("a station that does not succeed the removed owner is refused, plainly and without a retry promise", async () => {
    const { writer, host, id } = await archivedUnderRemovedStation({})
    const refusal = host.verbsFor("planner").restore(id)
    await expect(refusal).rejects.toThrow(`The session "${id}" belongs to "workers", a station that is gone; only a station that declares it succeeds "workers" restores it.`)
    await expect(host.verbsFor("planner").restore(id)).rejects.not.toThrow(/retry/)
    expect(writer.current().archived.map((entry) => entry.session.id)).toEqual([id])
    await runtime.dispose(); await writer.close()
  })

  test("while the predecessor still stands, its successor does not restore its sessions", async () => {
    const { writer, host, id } = await archivedUnderRemovedStation({ planner: ["workers"] }, false)
    await expect(host.verbsFor("planner").restore(id)).rejects.toThrow(`belongs to "workers" — a station restores only its own sessions`)
    expect(sessionsOf(writer, "planner")).toEqual([])
    await runtime.dispose(); await writer.close()
  })

  test("rename validates like spawn and respects the walls", async () => {
    const { writer, host } = await openWorld()
    const { id } = await host.verbsFor("workers").spawn({
      displayName: "Old name",
      subtitle: "Original subtitle",
      launch: { executable: "sh" },
    })
    const at = () => sessionsOf(writer, "workers")[0]!.identityRevision
    await expect(
      host.verbsFor("workers").rename(id, { displayName: "  padded  ", expectedIdentityRevision: at() }),
    ).rejects.toThrow(/display name/i)
    await expect(
      host.verbsFor("planner").rename(id, { displayName: "Stolen", expectedIdentityRevision: at() }),
    ).rejects.toThrow(/workers/)
    await host.verbsFor("workers").rename(id, { displayName: "New name", expectedIdentityRevision: at() })
    expect(sessionsOf(writer, "workers")[0]).toMatchObject({ displayName: "New name", subtitle: "Original subtitle" })
    await host.verbsFor("workers").rename(id, { displayName: "Named again", subtitle: "Replacement subtitle", expectedIdentityRevision: at() })
    expect(sessionsOf(writer, "workers")[0]).toMatchObject({ displayName: "Named again", subtitle: "Replacement subtitle" })
    const read = at()
    const setAhead = host.verbsFor("workers").rename(id, { displayName: "Set ahead", subtitle: "Serialized subtitle", expectedIdentityRevision: read })
    const behind = host.verbsFor("workers").rename(id, { displayName: "Behind", expectedIdentityRevision: read })
    await setAhead
    await expect(behind).rejects.toThrow(/identity revision changed/)
    expect(sessionsOf(writer, "workers")[0]).toMatchObject({ displayName: "Set ahead", subtitle: "Serialized subtitle" })
    const mutable = { displayName: "Captured name", subtitle: "Captured subtitle", expectedIdentityRevision: at() }
    const captured = host.verbsFor("workers").rename(id, mutable)
    mutable.displayName = "Mutated name"
    mutable.subtitle = "Mutated subtitle"
    await captured
    expect(sessionsOf(writer, "workers")[0]).toMatchObject({ displayName: "Captured name", subtitle: "Captured subtitle" })
    await host.verbsFor("workers").rename(id, { displayName: "Final name", subtitle: null, expectedIdentityRevision: at() })
    expect(sessionsOf(writer, "workers")[0].displayName).toBe("Final name")
    expect(sessionsOf(writer, "workers")[0]).not.toHaveProperty("subtitle")
    await runtime.dispose(); await writer.close()
  })

  test("the desk a session was left on is written whole, handed back whole, and forgotten by null", async () => {
    const { writer, host } = await openWorld()
    const { id } = await host.verbsFor("workers").spawn({
      displayName: "Arranged",
      launch: { executable: "sh" },
    })
    expect(sessionsOf(writer, "workers")[0].desk).toBeUndefined()

    const bytes = 'not json { "opened": \u27e8desk\u27e9 \u2400'
    await host.userVerbs().desk(id, bytes)
    expect(sessionsOf(writer, "workers")[0].desk).toBe(bytes)
    expect(projectSnapshot(writer.current()).stations[0].sessions[0].desk).toBe(bytes)

    await host.userVerbs().desk(id, null)
    expect(sessionsOf(writer, "workers")[0].desk).toBeUndefined()
    expect(Object.hasOwn(sessionsOf(writer, "workers")[0], "desk")).toBe(false)
    await runtime.dispose(); await writer.close()
  })

  test("a desk bigger than a desk is refused, and a session the board does not hold cannot be given one", async () => {
    const { writer, host } = await openWorld()
    const { id } = await host.verbsFor("workers").spawn({
      displayName: "Arranged",
      launch: { executable: "sh" },
    })
    await expect(
      host.userVerbs().desk(id, "x".repeat(SESSION_DESK_MAX_BYTES + 1)),
    ).rejects.toThrow(/at most/i)
    expect(sessionsOf(writer, "workers")[0].desk).toBeUndefined()
    await expect(host.userVerbs().desk("no-such-session", "{}")).rejects.toThrow()
    await runtime.dispose(); await writer.close()
  })

  test("the desk rides the session's own record, so it is shelved with it and comes back with a restore", async () => {
    const { writer, host } = await openWorld()
    const { id } = await host.verbsFor("workers").spawn({
      displayName: "Arranged",
      launch: { executable: "sh" },
    })
    await host.userVerbs().desk(id, '{"v":1}')
    await host.verbsFor("workers").archive(id)
    expect(writer.current().archived[0].session.desk).toBe('{"v":1}')
    await host.userVerbs().restore(id)
    expect(sessionsOf(writer, "workers")[0].desk).toBe('{"v":1}')
    await runtime.dispose(); await writer.close()
  })

  test("the archived read answers the drawer's list", async () => {
    const { writer, host } = await openWorld()
    const { id } = await host.verbsFor("workers").spawn({
      displayName: "Shelved one",
      subtitle: "Archived subtitle",
      launch: { executable: "sh" },
    })
    await host.userVerbs().archive(id)
    const first = host.userVerbs().archived()
    expect(first).toEqual({
      revision: expect.any(String),
      sessions: [expect.objectContaining({ stationId: "workers", id, callsign: expect.stringMatching(/^[a-z]+-[a-z]+$/), displayName: "Shelved one", subtitle: "Archived subtitle", machine: "local" })],
    })
    const listed = "sessions" in first ? first.sessions : []
    expect(Object.keys(listed[0]!)).not.toContain("mail")
    expect(Object.keys(listed[0]!)).not.toContain("run")
    expect(host.userVerbs().archived(first.revision)).toEqual({ unchanged: true, revision: first.revision })

    const { id: next } = await host.verbsFor("workers").spawn({ displayName: "Shelved two", launch: { executable: "sh" } })
    await host.userVerbs().archive(next)
    const second = host.userVerbs().archived(first.revision)
    expect(second.revision).not.toBe(first.revision)
    expect("sessions" in second ? second.sessions.map((session) => session.id) : []).toEqual([id, next])
    await runtime.dispose(); await writer.close()
  })

  test("the archived read says when each session was archived and by whom", async () => {
    const { writer, host } = await openWorld()
    const spawned = await Promise.all(["By person", "By station", "By itself"].map((displayName) =>
      host.verbsFor("workers").spawn({ displayName, launch: { executable: "sh" } })))
    const [person, station, self] = spawned.map((session) => session.id) as [string, string, string]
    const token = sessionsOf(writer, "workers").find((session: { id: string }) => session.id === self)!.token
    await host.userVerbs().archive(person)
    await host.verbsFor("workers").archive(station)
    await host.agentVerbs(self, token).archive()
    const answer = host.userVerbs().archived()
    const listed = "sessions" in answer ? answer.sessions : []
    expect(listed.map((session) => [session.id, session.archivedAt, session.archivedBy])).toEqual([
      [person, "1970-01-01T00:00:00.000Z", { kind: "person" }],
      [station, "1970-01-01T00:00:00.000Z", { kind: "station", stationId: "workers" }],
      [self, "1970-01-01T00:00:00.000Z", { kind: "itself" }],
    ])
    await runtime.dispose(); await writer.close()
  })

  test("delete removes an archived record with its mailbox, archived boards and sent turns", async () => {
    const { writer, host } = await openWorld()
    const cleaned: Array<{ id: string; source: unknown }> = []
    host.wireConversations({
      deleteArchived: async (id: string, source: unknown) => {
        cleaned.push({ id, source })
      },
    } as never)
    const { id } = await host.verbsFor("workers").spawn({
      displayName: "Forget me",
      launch: { executable: "sh" },
    })
    await host.userVerbs().archive(id)
    await writer.change((document) => ({
      keeps: [
        keptBoard(id, "history", { name: "History", revision: 1, shapes: [] }),
        keptTurn(id, "said", { words: "gone", blocks: [], board: null, files: [] }),
      ],
      document: {
      ...document,
      archived: document.archived.map((entry) =>
        entry.session.id === id
          ? {
              ...entry,
              session: {
                ...rawSession(entry.session),
                mail: {
                  revision: 1,
                  bytes: 4,
                  spoken: 1,
                  messages: [
                    {
                      id: "mail-1",
                      revision: 1,
                      from: { kind: "user" as const },
                      body: "gone",
                      createdAt: "2026-09-03T10:00:00Z",
                      when: "now", meta: { delivery: "queue" as const },
                    },
                  ],
                },
                run: {
                  kind: "conversation" as const,
                  keepAlive: false, rest: { kind: "none" as const },
                  program: "pi",
                  sessionFile: `/state/${id}.jsonl`,
                  summary: {
                    status: "exited" as const,
                    revision: 1,
                    epoch: 1,
                    pendingRequests: 0,
                  },
                  archivedBoards: {
                    history: { name: "History", closedAt: "2026-09-03T10:00:00Z" },
                  },
                },
              },
            }
          : entry,
      ),
      },
    }))

    expect(await writer.files.closedBoard(id, "history")).toEqual({ name: "History", revision: 1, shapes: [] })
    expect([...(await writer.files.sentTurns(id)).keys()]).toEqual(["said"])
    await host.userVerbs().delete(id)

    expect(writer.current().archived).toEqual([])
    expect(cleaned).toEqual([{ id, source: { sessionFile: `/state/${id}.jsonl` } }])
    expect(await writer.files.closedBoard(id, "history")).toBeUndefined()
    expect(await writer.files.sentTurns(id)).toEqual(new Map())
    await runtime.dispose(); await writer.close()
  })

  test("delete refuses unknown and another station's session, live or archived", async () => {
    const { writer, host } = await openWorld()
    const live = await host.verbsFor("workers").spawn({
      displayName: "Still here",
      launch: { executable: "sh" },
    })
    await expect(host.userVerbs().delete("sess-missing")).rejects.toThrow(
      'The session "sess-missing" is not in the archive.',
    )
    await expect(host.verbsFor("planner").delete(live.id)).rejects.toThrow(
      /belongs to "workers".*station deletes only its own sessions/,
    )
    await host.verbsFor("workers").archive(live.id)
    await expect(host.verbsFor("planner").delete(live.id)).rejects.toThrow(
      /belongs to "workers".*station deletes only its own archived sessions/,
    )
    expect(writer.current().archived).toHaveLength(1)
    await runtime.dispose(); await writer.close()
  })

  test("delete takes a live session whole: its process stops and neither the board nor the archive keeps it", async () => {
    const { writer, host, fake } = await openWorld()
    const cleaned: string[] = []
    host.wireConversations({
      deleteArchived: async (id: string) => {
        cleaned.push(id)
      },
    } as never)
    const { id } = await host.verbsFor("workers").spawn({
      displayName: "Let go",
      launch: { executable: "sh" },
    })

    await host.verbsFor("workers").delete(id)

    expect(fake.kills).toEqual(["fake-1"])
    expect(sessionsOf(writer, "workers")).toEqual([])
    expect(writer.current().archived).toEqual([])
    expect(cleaned).toEqual([])
    await runtime.dispose(); await writer.close()
  })

  test("a failed archive cleanup is retried once and then recorded", async () => {
    const world = async () => {
      const clock = testClock({ startsAt: 0 })
      const { writer, host, reports } = await openWorld({ clock })
      const { id } = await host.verbsFor("workers").spawn({
        displayName: "Forget me",
        launch: { executable: "sh" },
      })
      await host.userVerbs().archive(id)
      await writer.write((document) => ({
        ...document,
        archived: document.archived.map((entry) =>
          entry.session.id === id
            ? {
                ...entry,
                session: {
                  ...rawSession(entry.session),
                  run: {
                    kind: "conversation" as const,
                    keepAlive: false, rest: { kind: "none" as const },
                    program: "pi",
                    sessionFile: `/state/${id}.jsonl`,
                    summary: {
                      status: "exited" as const,
                      revision: 1,
                      epoch: 1,
                      pendingRequests: 0,
                    },
                  },
                },
              }
            : entry,
        ),
      }))
      return { writer, host, id, reports, clock }
    }
    const deleteThroughRetry = async (at: { host: SessionHost; id: string; clock: TestClock }) => {
      const deleting = at.host.userVerbs().delete(at.id)
      while (at.clock.armed() === 0) await new Promise(resolve => setImmediate(resolve))
      await at.clock.advance(ARCHIVE_CLEANUP_RETRY_MS)
      await deleting
    }

    const once = await world()
    let attempts = 0
    once.host.wireConversations({
      deleteArchived: async () => {
        attempts += 1
        if (attempts === 1) throw new Error("the transcript is busy")
      },
    } as never)
    const quiet = fromHere(once.reports)
    await deleteThroughRetry(once)
    expect(attempts).toBe(2)
    expect(quiet.lines).toEqual([])
    await once.writer.close()

    const twice = await world()
    let tries = 0
    twice.host.wireConversations({
      deleteArchived: async () => {
        tries += 1
        throw new Error("the transcript is busy")
      },
    } as never)
    const errors = fromHere(twice.reports)
    await deleteThroughRetry(twice)
    expect(tries).toBe(2)
    expect(errors.lines).toHaveLength(1)
    expect(String(errors.lines[0]?.[0])).toContain(twice.id)
    expect(twice.writer.current().archived).toEqual([])
    await runtime.dispose(); await twice.writer.close()
  })

  test("deleteArchived commits every permitted deletion once and names the archive it could not delete", async () => {
    const { writer, host } = await openWorld()
    for (const [stationId, displayName] of [
      ["workers", "Owned archive"],
      ["planner", "Foreign archive"],
    ] as const) {
      const { id } = await host.verbsFor(stationId).spawn({
        displayName,
        launch: { executable: "sh" },
      })
      await host.userVerbs().archive(id)
    }
    const collision = await host.verbsFor("workers").spawn({
      displayName: "Live collision",
      launch: { executable: "sh" },
    })
    await writer.write((document) => ({
      ...document,
      archived: [
        ...document.archived,
        {
          stationId: "workers",
          session: {
            ...sessionsOf(writer, "workers").find(
              (session) => session.id === collision.id,
            )!,
            alive: false,
          },
        },
      ],
    }))
    const before = writer.current().revision

    await expect(host.verbsFor("workers").deleteArchived()).resolves.toEqual({
      deleted: 1,
      alreadyDeleting: 0,
      refused: [{ id: collision.id, title: "Live collision", reason: "It is still on the board." }],
    })

    expect(writer.current().revision).toBe(before + 1)
    expect(writer.current().archived.map((entry) => entry.session.displayName)).toEqual([
      "Foreign archive",
      "Live collision",
    ])
    await runtime.dispose(); await writer.close()
  })

  test("deleteArchived includes an archive committed before its serialized update", async () => {
    const directory = await mkdtemp(join(tmpdir(), "tend-delete-archived-race-"))
    const backingWriter = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory: directory })
    await backingWriter.write((document) => ({
      ...document,
      stations: [bareStation("workers"), bareStation("planner")],
    }))
    let interleaveNextWrite = false
    let lateId = ""
    const writer: StateWriter = {
      ...backingWriter,
      write: async (update, beforePublish) => {
        if (interleaveNextWrite) {
          interleaveNextWrite = false
          await backingWriter.write((document) => {
            const late = document.stations
              .flatMap((station) => station.sessions)
              .find((session) => session.id === lateId)
            if (late === undefined) throw new Error("The late session was not live.")
            return {
              ...document,
              stations: document.stations.map((station) => ({
                ...station,
                sessions: station.sessions.filter(
                  (session) => session.id !== lateId,
                ),
              })),
              archived: [
                ...document.archived,
                {
                  stationId: "workers",
                  session: { ...late, alive: false },
                },
              ],
            }
          })
        }
        return backingWriter.write(update, beforePublish)
      },
    }
    const fake = fakeTerminal()
    const host = sessionHost({
      writer,
    })
    host.registerAdapter("workers", fake.terminal)
    host.registerAdapter("planner", fake.terminal)

    const standing = await host.verbsFor("workers").spawn({
      displayName: "Standing archive",
      launch: { executable: "sh" },
    })
    await host.userVerbs().archive(standing.id)
    const late = await host.verbsFor("workers").spawn({
      displayName: "Late archive",
      launch: { executable: "sh" },
    })
    lateId = late.id
    interleaveNextWrite = true

    await expect(host.userVerbs().deleteArchived()).resolves.toEqual({
      deleted: 2,
      alreadyDeleting: 0,
      refused: [],
    })
    expect(backingWriter.current().archived).toEqual([])
    await backingWriter.close()
  })
})

describe("the arc-B review pins", () => {
  test("a station reloaded onto a different terminal cannot answer its old sessions (F2)", async () => {
    const { writer, host, fake } = await openWorld()
    const { id } = await host.verbsFor("workers").spawn({
      displayName: "Old universe",
      launch: { executable: "sh" },
    })
    const other = fakeTerminal("other")
    host.registerAdapter("workers", other.terminal)
    expect(host.attachCommandFor(id).argv[0]).toBe("fake")
    await host.pollOnce()
    expect(sessionsOf(writer, "workers")[0].alive).toBe(true)
    await host.userVerbs().archive(id)
    expect(fake.kills).toEqual(["fake-1"])
    expect(other.kills).toEqual([])
    await runtime.dispose(); await writer.close()
  })

  test("a second restore refuses instead of duplicating (F3)", async () => {
    const { writer, host } = await openWorld()
    const { id } = await host.verbsFor("workers").spawn({
      displayName: "Once only",
      launch: { executable: "sh" },
    })
    await host.userVerbs().archive(id)
    const [first, second] = await Promise.allSettled([
      host.userVerbs().restore(id),
      host.userVerbs().restore(id),
    ])
    expect([first.status, second.status].sort()).toEqual([
      "fulfilled",
      "rejected",
    ])
    expect(sessionsOf(writer, "workers").length).toBe(1)
    expect(writer.current().archived).toEqual([])
    await runtime.dispose(); await writer.close()
  })

  test("a second archive winning the first's adapter window makes the first refuse (F3a)", async () => {
    const { writer, host, fake } = await openWorld()
    const { id } = await host.verbsFor("workers").spawn({
      displayName: "Contested",
      launch: { executable: "sh" },
    })
    let release: (() => void) | undefined
    const gated = new Promise<void>((resolve) => {
      release = resolve
    })
    const original = fake.terminal.kill.bind(fake.terminal)
    let firstKill = true
    ;(fake.terminal as Pick<Terminal, "kill">).kill = async (
      terminalId,
      environment,
    ) => {
      if (firstKill) {
        firstKill = false
        await gated
      }
      return original(terminalId, environment)
    }
    const archive = host.verbsFor("workers").archive(id)
    await Bun.sleep(10)
    await host.userVerbs().archive(id)
    release?.()
    await expect(archive).rejects.toThrow(/mid-archive/)
    expect(writer.current().archived.map((entry) => entry.session.id)).toEqual([id])
    expect(sessionsOf(writer, "workers")).toEqual([])
    await runtime.dispose(); await writer.close()
  })

  test("move authority is the owner at commit, not at precheck (F4)", async () => {
    const { writer, host } = await openWorld()
    host.wireHosting(
      hostingPort({
        declaredFacts: (stationId) =>
          stationId === "workers" || stationId === "planner"
            ? { machine: "local", terminal: "fake" }
            : undefined,
        runArrival: async () => {},
        runPrompted: async () => {},
      }),
    )
    const { id } = await host.verbsFor("workers").spawn({
      displayName: "Contested",
      launch: { executable: "sh" },
    })
    const results = await Promise.allSettled([
      host.userVerbs().move(id, "planner"),
      host.verbsFor("workers").move(id, "workers"),
    ])
    expect(results[0].status).toBe("fulfilled")
    expect(results[1].status).toBe("rejected")
    expect(sessionsOf(writer, "planner").length).toBe(1)
    await runtime.dispose(); await writer.close()
  })

  test("a station card draw rechecks ownership behind a queued move", async () => {
    const { writer, host } = await openWorld()
    host.wireHosting(
      hostingPort({
        declaredFacts: (stationId) =>
          stationId === "workers" || stationId === "planner"
            ? { machine: "local", terminal: "fake" }
            : undefined,
        runArrival: async () => {},
        runPrompted: async () => {},
      }),
    )
    const { id } = await host.verbsFor("workers").spawn({
      displayName: "Contested card",
      launch: { executable: "sh" },
    })

    const move = host.userVerbs().move(id, "planner")
    const staleDraw = host.verbsFor("workers").draw(id, { title: "old owner" })
    const [moveResult, drawResult] = await Promise.allSettled([move, staleDraw])

    expect(moveResult.status).toBe("fulfilled")
    expect(drawResult.status).toBe("rejected")
    expect(sessionsOf(writer, "planner")[0].card.station).toBeNull()
    await runtime.dispose(); await writer.close()
  })

  test("a move rechecks the destination's current terminal facts at commit", async () => {
    const { writer, host } = await openWorld()
    let plannerTerminal = "fake"
    host.wireHosting(
      hostingPort({
        declaredFacts: (stationId) =>
          stationId === "workers"
            ? { machine: "local", terminal: "fake" }
            : stationId === "planner"
              ? { machine: "local", terminal: plannerTerminal }
              : undefined,
        runArrival: async () => {},
        runPrompted: async () => {},
      }),
    )
    const { id } = await host.verbsFor("workers").spawn({
      displayName: "Destination lease",
      launch: { executable: "sh" },
    })

    const moving = host.verbsFor("workers").move(id, "planner")
    plannerTerminal = "other"

    await expect(moving).rejects.toThrow(/same machine and terminal/)
    expect(sessionsOf(writer, "workers")).toHaveLength(1)
    expect(sessionsOf(writer, "planner")).toHaveLength(0)
    await runtime.dispose(); await writer.close()
  })

  test("two concurrent revives commit exactly one terminal incarnation", async () => {
    const { writer, host, fake } = await openWorld()
    const { id } = await host.verbsFor("workers").spawn({
      displayName: "One incarnation",
      launch: { executable: "sh" },
    })
    fake.living.clear()
    await host.pollOnce()
    let entered = 0
    let release!: () => void
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    const originalSpawn = fake.terminal.spawn.bind(fake.terminal)
    let bothEntered!: () => void
    const started = new Promise<void>((resolve) => {
      bothEntered = resolve
    })
    ;(fake.terminal as Pick<Terminal, "spawn">).spawn = (launch, environment) =>
      gatedTerminalSpawn((async () => {
        entered += 1
        if (entered === 2) bothEntered()
        await gate
      })(), () => originalSpawn(launch, environment))

    const first = host.verbsFor("workers").revive(id, { then: "continue" })
    const second = host.verbsFor("workers").revive(id, { then: "continue" })
    await started
    release()
    const results = await Promise.allSettled([first, second])

    expect(results.map((result) => result.status).sort()).toEqual([
      "fulfilled",
      "rejected",
    ])
    const recorded = sessionsOf(writer, "workers")[0]
    expect(recorded.alive).toBe(true)
    expect([...fake.living]).toEqual([recorded.terminalSessionId!])
    await runtime.dispose(); await writer.close()
  })

  test("a delayed archive of an old terminal incarnation cannot remove a revived one", async () => {
    const { writer, host, fake } = await openWorld()
    const { id } = await host.verbsFor("workers").spawn({
      displayName: "Incarnation race",
      launch: { executable: "sh" },
    })
    fake.living.clear()
    await host.pollOnce()
    let release!: () => void
    let entered!: () => void
    const started = new Promise<void>((resolve) => {
      entered = resolve
    })
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    const originalKill = fake.terminal.kill.bind(fake.terminal)
    let firstKill = true
    ;(fake.terminal as Pick<Terminal, "kill">).kill = async (
      terminalId,
      environment,
    ) => {
      if (firstKill) {
        firstKill = false
        entered()
        await gate
      }
      await originalKill(terminalId, environment)
    }

    const losing = host.verbsFor("workers").archive(id)
    await started
    await host.verbsFor("workers").revive(id, { then: "continue" })
    const revived = sessionsOf(writer, "workers")[0]
    release()

    await expect(losing).rejects.toThrow(`left the board mid-archive`)
    expect(sessionsOf(writer, "workers")).toEqual([revived])
    expect(revived.alive).toBe(true)
    expect(fake.living.has(revived.terminalSessionId!)).toBe(true)
    await runtime.dispose(); await writer.close()
  })

  test("a revoked activation cannot remove a session after its adapter kill returns", async () => {
    const { writer, host, fake } = await openWorld()
    const { id } = await host.verbsFor("workers").spawn({
      displayName: "Lease",
      launch: { executable: "sh" },
    })
    let release!: () => void
    let entered!: () => void
    const started = new Promise<void>((resolve) => {
      entered = resolve
    })
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    const originalKill = fake.terminal.kill.bind(fake.terminal)
    ;(fake.terminal as Pick<Terminal, "kill">).kill = async (
      terminalId,
      environment,
    ) => {
      entered()
      await gate
      await originalKill(terminalId, environment)
    }
    let revoked = false
    const tend = makeTendHandle({ running: STATION_CLOSURE,
      stationId: "workers",
      writer,
      sessionVerbs: (lease) => host.verbsFor("workers", lease),
      revoked: () => revoked,
    })

    const archiving = tend.sessions.archive(id)
    await started
    revoked = true
    release()

    await expect(archiving).rejects.toThrow(/retired activation/)
    expect(sessionsOf(writer, "workers")).toEqual([
      expect.objectContaining({ id, alive: false }),
    ])
    await runtime.dispose(); await writer.close()
  })

  test("a revive whose session was archived mid-spawn cleans its orphan (F5)", async () => {
    const { writer, host, fake } = await openWorld()
    const { id } = await host.verbsFor("workers").spawn({
      displayName: "Fragile",
      launch: { executable: "sh" },
    })
    fake.living.clear()
    await host.pollOnce()
    let release: (() => void) | undefined
    const gated = new Promise<void>((resolve) => {
      release = resolve
    })
    const original = fake.terminal.spawn.bind(fake.terminal)
    ;(fake.terminal as Pick<Terminal, "spawn">).spawn = (launch, environment) =>
      gatedTerminalSpawn(gated, () => original(launch, environment))
    const revive = host.verbsFor("workers").revive(id, { then: "continue" })
    await Bun.sleep(10)
    await host.userVerbs().archive(id)
    release?.()
    await expect(revive).rejects.toThrow(/mid-revive/)
    expect(fake.kills).toContain("fake-2")
    expect(sessionsOf(writer, "workers")).toEqual([])
    await runtime.dispose(); await writer.close()
  })

  test("attaching a dead session says to revive it first (F9)", async () => {
    const { writer, host, fake } = await openWorld()
    const { id } = await host.verbsFor("workers").spawn({
      displayName: "Dead",
      launch: { executable: "sh" },
    })
    fake.living.clear()
    await host.pollOnce()
    expect(() => host.attachCommandFor(id)).toThrow(/revive it first/)
    await runtime.dispose(); await writer.close()
  })
})

describe("the arc-C review pins — CAS width", () => {
  const queueDeathOf = (writer: StateWriter, id: string) =>
    writer.write((document) => ({
      ...document,
      stations: document.stations.map((station) => ({
        ...station,
        sessions: station.sessions.map((session) =>
          session.id === id ? { ...session, alive: false } : session,
        ),
      })),
    }))

  test("an archive racing its own adapter kill against the alive-poll commits the converged death (F1)", async () => {
    const { writer, host, fake } = await openWorld()
    const { id } = await host.verbsFor("workers").spawn({
      displayName: "Converged",
      launch: { executable: "sh" },
    })
    let releaseAlive!: () => void
    const aliveGate = new Promise<void>((resolve) => {
      releaseAlive = resolve
    })
    const originalAlive = fake.terminal.alive.bind(fake.terminal)
    ;(fake.terminal as Pick<Terminal, "alive">).alive = async (terminalId, environment) => {
      await aliveGate
      return originalAlive(terminalId, environment)
    }
    const poll = host.pollOnce()
    const originalKill = fake.terminal.kill.bind(fake.terminal)
    ;(fake.terminal as Pick<Terminal, "kill">).kill =
      async (terminalId, environment) => {
        await originalKill(terminalId, environment)
        releaseAlive()
        await poll
      }

    await host.verbsFor("workers").archive(id)

    expect(sessionsOf(writer, "workers")).toEqual([])
    const [entry] = writer.current().archived
    expect(entry.stationId).toBe("workers")
    expect(entry.session.id).toBe(id)
    expect(entry.session.alive).toBe(false)
    await runtime.dispose(); await writer.close()
  })

  test("a death queued behind its precheck does not refuse a rename (F2)", async () => {
    const { writer, host } = await openWorld()
    const { id } = await host.verbsFor("workers").spawn({
      displayName: "Dying",
      launch: { executable: "sh" },
    })
    const death = queueDeathOf(writer, id)
    const renamed = host.verbsFor("workers").rename(id, { displayName: "Renamed dead", expectedIdentityRevision: 0 })
    await Promise.all([death, renamed])
    const [session] = sessionsOf(writer, "workers")
    expect(session.displayName).toBe("Renamed dead")
    expect(session.alive).toBe(false)
    await runtime.dispose(); await writer.close()
  })

  test("a death queued behind its precheck does not refuse a card draw (F2)", async () => {
    const { writer, host } = await openWorld()
    const { id } = await host.verbsFor("workers").spawn({
      displayName: "Dying",
      launch: { executable: "sh" },
    })
    const death = queueDeathOf(writer, id)
    const drawn = host.verbsFor("workers").draw(id, { title: "last words" })
    await Promise.all([death, drawn])
    const [session] = sessionsOf(writer, "workers")
    expect(session.card.station).toEqual({ title: "last words" })
    expect(session.alive).toBe(false)
    await runtime.dispose(); await writer.close()
  })

  test("a death queued behind its precheck does not refuse a move — a dead session stays owned and movable (F2)", async () => {
    const { writer, host } = await openWorld()
    host.wireHosting(
      hostingPort({
        declaredFacts: (stationId) =>
          stationId === "workers" || stationId === "planner"
            ? { machine: "local", terminal: "fake" }
            : undefined,
        runArrival: async () => {},
        runPrompted: async () => {},
      }),
    )
    const { id } = await host.verbsFor("workers").spawn({
      displayName: "Dying mover",
      launch: { executable: "sh" },
    })
    const death = queueDeathOf(writer, id)
    const moved = host.verbsFor("workers").move(id, "planner")
    await Promise.all([death, moved])
    expect(sessionsOf(writer, "workers")).toEqual([])
    const [session] = sessionsOf(writer, "planner")
    expect(session.id).toBe(id)
    expect(session.alive).toBe(false)
    await runtime.dispose(); await writer.close()
  })

  test("a failing adapter call under a dead lease still logs the adapter's complaint (F3)", async () => {
    const { writer, host, fake, reports } = await openWorld()
    let revoked = false
    const tend = makeTendHandle({ running: STATION_CLOSURE,
      stationId: "workers",
      writer,
      sessionVerbs: (lease) => host.verbsFor("workers", lease),
      revoked: () => revoked,
    })
    ;(fake.terminal as Pick<Terminal, "spawn">).spawn = () => {
        revoked = true
        return fakeTerminalSpawn(
          Promise.reject(new Error("zellij 0.39 is too old for this layout")),
        )
      }
    const complaints = fromHere(reports)
    await expect(
      tend.sessions.spawn({ displayName: "X", launch: { executable: "sh" } }),
    ).rejects.toThrow(/retired activation/)
    expect(
      complaints.lines.some((call) =>
        call.join(" ").includes("zellij 0.39 is too old for this layout"),
      ),
    ).toBe(true)
    await runtime.dispose(); await writer.close()
  })
})

describe("the arc-C review pins — every Terminal cleanup is bounded", () => {
  test("a rejected late-spawn compensation is surfaced instead of swallowed", async () => {
    const directory = await mkdtemp(join(tmpdir(), "tend-sessions-cleanup-"))
    const writer = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory: directory })
    await writer.write((document) => ({
      ...document,
      stations: [bareStation("workers")],
    }))
    const scheduled = new Map<unknown, () => void>()
    let finishSpawn!: (id: string) => void
    const errors = recorder()
    const host = sessionHost({
      report: errors.report,
      writer,
      clock: { now: () => 0, ...{
        setTimeout: (callback) => {
          scheduled.set(callback, callback)
          return callback
        },
        clearTimeout: (handle) => scheduled.delete(handle),
      } },
    })
    host.registerAdapter("workers", {
      id: "late-rejection",
      spawn: () =>
        fakeTerminalSpawn(new Promise<string>((resolve) => {
          finishSpawn = resolve
        }), async () => {
          throw new Error("cleanup rejected")
        }),
      alive: async () => true,
      kill: async () => {
        throw new Error("cleanup rejected")
      },
      attach: () => ({ argv: ["late-rejection"] }),
    })
    try {
      const spawning = host.verbsFor("workers").spawn({
        displayName: "Late rejection",
        launch: { executable: "sh" },
      })
      while (scheduled.size === 0) await Bun.sleep(0)
      ;[...scheduled.values()][0]!()
      await expect(spawning).rejects.toThrow(ADAPTER_TIMEOUT)
      finishSpawn("orphan-rejected")
      while (
        !errors.lines.some((call) =>
          call.some((part) => String(part).includes("cleanup rejected")),
        )
      ) {
        await Bun.sleep(0)
      }
      expect(errors.lines.some((call) =>
        call.some((part) =>
          String(part).includes(
            "a retired adapter call could not be reconciled",
          ),
        ),
      )).toBe(true)
    } finally {
      await runtime.dispose(); await writer.close()
    }
  })

  test("a hanging late-spawn compensation gets its own five-second bound", async () => {
    const directory = await mkdtemp(join(tmpdir(), "tend-sessions-cleanup-"))
    const writer = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory: directory })
    await writer.write((document) => ({
      ...document,
      stations: [bareStation("workers")],
    }))
    const scheduled = new Map<unknown, { callback: () => void; delayMs: number }>()
    let finishSpawn!: (id: string) => void
    let releaseKill!: () => void
    let killStarted!: () => void
    const started = new Promise<void>((resolve) => {
      killStarted = resolve
    })
    const host = sessionHost({
      writer,
      clock: { now: () => 0, ...{
        setTimeout: (callback, delayMs) => {
          scheduled.set(callback, { callback, delayMs })
          return callback
        },
        clearTimeout: (handle) => {
          scheduled.delete(handle)
        },
      } },
    })
    host.registerAdapter("workers", {
      id: "late-cleanup",
      spawn: () =>
        fakeTerminalSpawn(new Promise<string>((resolve) => {
          finishSpawn = resolve
        }), () =>
          new Promise<void>((resolve) => {
            killStarted()
            releaseKill = resolve
          })),
      alive: async () => true,
      kill: () =>
        new Promise<void>((resolve) => {
          killStarted()
          releaseKill = resolve
        }),
      attach: () => ({ argv: ["late-cleanup"] }),
    })

    const spawning = host.verbsFor("workers").spawn({
      displayName: "Late cleanup",
      launch: { executable: "sh" },
    })
    while (scheduled.size === 0) await Bun.sleep(0)
    ;[...scheduled.values()][0]!.callback()
    await expect(spawning).rejects.toThrow(ADAPTER_TIMEOUT)

    finishSpawn("orphan-1")
    await started
    try {
      expect([...scheduled.values()].map((entry) => entry.delayMs)).toEqual([
        5_000,
      ])
    } finally {
      releaseKill()
      await runtime.dispose(); await writer.close()
    }
  })

  test("a hanging refused-spawn cleanup gets its own five-second bound", async () => {
    const directory = await mkdtemp(join(tmpdir(), "tend-sessions-cleanup-"))
    const writer = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory: directory })
    await writer.write((document) => ({
      ...document,
      stations: [bareStation("workers")],
    }))
    const scheduled = new Map<unknown, { callback: () => void; delayMs: number }>()
    let releaseKill!: () => void
    let killStarted!: () => void
    const started = new Promise<void>((resolve) => {
      killStarted = resolve
    })
    const host = sessionHost({
      writer,
      clock: { now: () => 0, ...{
        setTimeout: (callback, delayMs) => {
          scheduled.set(callback, { callback, delayMs })
          return callback
        },
        clearTimeout: (handle) => scheduled.delete(handle),
      } },
    })
    host.registerAdapter("workers", {
      id: "refused-cleanup",
      spawn: () =>
        fakeTerminalSpawn((async () => {
          await writer.write((document) => ({ ...document, stations: [] }))
          return "orphan-2"
        })(), () =>
          new Promise<void>((resolve) => {
            killStarted()
            releaseKill = resolve
          })),
      alive: async () => true,
      kill: () =>
        new Promise<void>((resolve) => {
          killStarted()
          releaseKill = resolve
        }),
      attach: () => ({ argv: ["refused-cleanup"] }),
    })

    const spawning = host.verbsFor("workers").spawn({
      displayName: "Refused cleanup",
      launch: { executable: "sh" },
    })
    await started
    try {
      expect([...scheduled.values()].map((entry) => entry.delayMs)).toEqual([
        5_000,
      ])
    } finally {
      releaseKill()
      await expect(spawning).rejects.toThrow(/left the board mid-spawn/)
      await runtime.dispose(); await writer.close()
    }
  })

  test.each(["resolve", "reject"] as const)(
    "a refused-spawn cleanup that %ss is completed or surfaced without changing the refusal",
    async (outcome) => {
      const directory = await mkdtemp(join(tmpdir(), "tend-sessions-cleanup-"))
      const writer = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory: directory })
      await writer.write((document) => ({
        ...document,
        stations: [bareStation("workers")],
      }))
      const killed: string[] = []
      const errors = recorder()
      const host = sessionHost({
        report: errors.report,
        writer,
      })
      host.registerAdapter("workers", {
        id: "refused-cleanup-result",
        spawn: () =>
          fakeTerminalSpawn((async () => {
            await writer.write((document) => ({ ...document, stations: [] }))
            return "orphan-result"
          })(), async (id) => {
            killed.push(id)
            if (outcome === "reject") throw new Error("cleanup rejected")
          }),
        alive: async () => true,
        kill: async (id) => {
          killed.push(id)
          if (outcome === "reject") throw new Error("cleanup rejected")
        },
        attach: () => ({ argv: ["refused-cleanup-result"] }),
      })
      try {
        await expect(
          host.verbsFor("workers").spawn({
            displayName: "Refused cleanup",
            launch: { executable: "sh" },
          }),
        ).rejects.toThrow(/left the board mid-spawn/)
        expect(killed).toEqual(["orphan-result"])
        expect(
          errors.lines.some((call) =>
            call.some((part) => String(part).includes("cleanup rejected")),
          ),
        ).toBe(outcome === "reject")
      } finally {
        await runtime.dispose(); await writer.close()
      }
    },
  )

  test.each(["resolve", "reject", "hang"] as const)(
    "a refused-revive cleanup that %ss is independently bounded and surfaced",
    async (outcome) => {
      const directory = await mkdtemp(join(tmpdir(), "tend-sessions-cleanup-"))
      const writer = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory: directory })
      await writer.write((document) => ({
        ...document,
        stations: [bareStation("workers")],
      }))
      const scheduled = new Map<
        unknown,
        { callback: () => void; delayMs: number }
      >()
      const errors = recorder()
      const releaseCleanup = Promise.withResolvers<void>()
      let spawnCount = 0
      let cleanupStarted!: () => void
      const started = new Promise<void>((resolve) => {
        cleanupStarted = resolve
      })
      const host = sessionHost({
        report: errors.report,
        writer,
        clock: { now: () => 0, ...{
          setTimeout: (callback, delayMs) => {
            scheduled.set(callback, { callback, delayMs })
            return callback
          },
          clearTimeout: (handle) => scheduled.delete(handle),
        } },
      })
      host.registerAdapter("workers", {
        id: "refused-revive",
        spawn: () => {
          spawnCount += 1
          const result = spawnCount === 1
            ? Promise.resolve("old-terminal")
            : (async () => {
                await writer.write((document) => ({
                  ...document,
                  stations: document.stations.map((station) => ({
                    ...station,
                    sessions: [],
                  })),
                }))
                return "new-orphan"
              })()
          return fakeTerminalSpawn(result, async (id) => {
            if (id !== "new-orphan") return
            cleanupStarted()
            if (outcome === "reject") {
              throw new Error("revive cleanup rejected")
            }
            if (outcome === "hang") await releaseCleanup.promise
          })
        },
        alive: async () => false,
        kill: async (id) => {
          if (id !== "new-orphan") return
          cleanupStarted()
          if (outcome === "reject") throw new Error("revive cleanup rejected")
          if (outcome === "hang") await releaseCleanup.promise
        },
        attach: () => ({ argv: ["refused-revive"] }),
      })
      const { id } = await host.verbsFor("workers").spawn({
        displayName: "Revive cleanup",
        launch: { executable: "sh" },
      })
      await host.pollOnce()
      const reviving = host.verbsFor("workers").revive(id, { then: "continue" })
      await started
      if (outcome === "hang") {
        expect([...scheduled.values()].map((entry) => entry.delayMs)).toEqual([
          5_000,
        ])
        ;[...scheduled.values()][0]!.callback()
      }
      try {
        await expect(reviving).rejects.toThrow(/left the board mid-revive/)
        expect(
          errors.lines.some((call) =>
            call.some((part) =>
              String(part).includes(
                outcome === "hang" ? ADAPTER_TIMEOUT : "revive cleanup rejected",
              ),
            ),
          ),
        ).toBe(outcome !== "resolve")
      } finally {
        releaseCleanup.resolve()
        await runtime.dispose(); await writer.close()
      }
    },
  )

  test.each([
    {
      name: "NUL-delimited terminal and session ids",
      firstTerminalId: "x",
      firstSessionId: "y\u0000z",
      secondTerminalId: "x\u0000y",
      secondSessionId: "z",
    },
    {
      name: "distinct Terminal instances with the same ids",
      firstTerminalId: "same",
      firstSessionId: "same-session",
      secondTerminalId: "same",
      secondSessionId: "same-session",
    },
  ])("cleanup identity is lossless for $name", async (example) => {
    const directory = await mkdtemp(join(tmpdir(), "tend-sessions-cleanup-"))
    const writer = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory: directory })
    await writer.write((document) => ({
      ...document,
      stations: [bareStation("first"), bareStation("second")],
    }))
    const firstKills: string[] = []
    const secondKills: string[] = []
    const host = sessionHost({
      writer,
    })
    const refusedTerminal = (
      stationId: string,
      terminalId: string,
      terminalSessionId: string,
      kills: string[],
    ): Terminal => ({
      id: terminalId,
      spawn: () =>
        fakeTerminalSpawn((async () => {
          await writer.write((document) => ({
            ...document,
            stations: document.stations.filter(
              (station) => station.id !== stationId,
            ),
          }))
          return terminalSessionId
        })(), async (id) => {
          kills.push(id)
          throw new Error(`${stationId} cleanup rejected`)
        }),
      alive: async () => true,
      kill: async (id) => {
        kills.push(id)
        throw new Error(`${stationId} cleanup rejected`)
      },
      attach: () => ({ argv: [terminalId] }),
    })
    host.registerAdapter(
      "first",
      refusedTerminal(
        "first",
        example.firstTerminalId,
        example.firstSessionId,
        firstKills,
      ),
    )
    host.registerAdapter(
      "second",
      refusedTerminal(
        "second",
        example.secondTerminalId,
        example.secondSessionId,
        secondKills,
      ),
    )
    try {
      await expect(
        host.verbsFor("first").spawn({
          displayName: "First",
          launch: { executable: "sh" },
        }),
      ).rejects.toThrow(/left the board mid-spawn/)
      await expect(
        host.verbsFor("second").spawn({
          displayName: "Second",
          launch: { executable: "sh" },
        }),
      ).rejects.toThrow(/left the board mid-spawn/)

      expect(firstKills).toEqual([example.firstSessionId])
      expect(secondKills).toEqual([example.secondSessionId])
      await host.pollOnce()
      expect(firstKills).toEqual([
        example.firstSessionId,
        example.firstSessionId,
      ])
      expect(secondKills).toEqual([
        example.secondSessionId,
        example.secondSessionId,
      ])
    } finally {
      await runtime.dispose(); await writer.close()
    }
  })

  test("routine cleanup retries back off, exhaust finitely, and remain for one final stop reconciliation", async () => {
    const directory = await mkdtemp(join(tmpdir(), "tend-sessions-cleanup-"))
    const writer = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory: directory })
    await writer.write((document) => ({
      ...document,
      stations: [bareStation("workers")],
    }))
    let kills = 0
    let stopCanResolve = false
    const errors = recorder()
    const host = sessionHost({
      report: errors.report,
      writer,
      orphanCleanupMaxAttempts: 4,
    })
    host.registerAdapter("workers", {
      id: "retry-policy",
      spawn: () =>
        fakeTerminalSpawn((async () => {
          await writer.write((document) => ({ ...document, stations: [] }))
          return "orphan"
        })(), async () => {
          kills += 1
          if (!stopCanResolve) throw new Error("still retained")
        }),
      alive: async () => true,
      kill: async () => {
        kills += 1
        if (!stopCanResolve) throw new Error("still retained")
      },
      attach: () => ({ argv: ["retry-policy"] }),
    })
    try {
      await expect(
        host.verbsFor("workers").spawn({
          displayName: "Retry policy",
          launch: { executable: "sh" },
        }),
      ).rejects.toThrow(/left the board mid-spawn/)
      expect(kills).toBe(1)

      const afterPoll: number[] = []
      for (let poll = 0; poll < 9; poll += 1) {
        await host.pollOnce()
        afterPoll.push(kills)
      }
      expect(afterPoll).toEqual([2, 2, 3, 3, 3, 3, 4, 4, 4])

      stopCanResolve = true
      await host.stop()
      expect(kills).toBe(5)
      await host.stop()
      await host.pollOnce()
      expect(kills).toBe(5)
    } finally {
      await runtime.dispose(); await writer.close()
    }
  })

  test("cleanup capacity backpressures before another external process starts", async () => {
    const directory = await mkdtemp(join(tmpdir(), "tend-sessions-cleanup-"))
    const writer = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory: directory })
    await writer.write((document) => ({
      ...document,
      stations: [bareStation("workers")],
    }))
    let spawnCalls = 0
    let refuseCommit = true
    const errors = recorder()
    const host = sessionHost({
      report: errors.report,
      writer,
      orphanCleanupCapacity: 1,
    })
    host.registerAdapter("workers", {
      id: "capacity",
      spawn: () =>
        fakeTerminalSpawn((async () => {
          spawnCalls += 1
          if (refuseCommit) {
            await writer.write((document) => ({ ...document, stations: [] }))
          }
          return `orphan-${spawnCalls}`
        })(), async () => {
          throw new Error("cleanup capacity remains occupied")
        }),
      alive: async () => true,
      kill: async () => {
        throw new Error("cleanup capacity remains occupied")
      },
      attach: () => ({ argv: ["capacity"] }),
    })
    try {
      await expect(
        host.verbsFor("workers").spawn({
          displayName: "First",
          launch: { executable: "sh" },
        }),
      ).rejects.toThrow(/left the board mid-spawn/)
      await writer.write((document) => ({
        ...document,
        stations: [bareStation("workers")],
      }))
      refuseCommit = false

      await expect(
        host.verbsFor("workers").spawn({
          displayName: "Blocked",
          launch: { executable: "sh" },
        }),
      ).rejects.toThrow("cleanup capacity remains occupied")
      expect(spawnCalls).toBe(1)
    } finally {
      await runtime.dispose(); await writer.close()
    }
  })

  test("concurrent polls dedupe one retained cleanup and use its retired adapter", async () => {
    const directory = await mkdtemp(join(tmpdir(), "tend-sessions-cleanup-"))
    const writer = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory: directory })
    await writer.write((document) => ({
      ...document,
      stations: [bareStation("workers")],
    }))
    let kills = 0
    let hang = false
    let release!: () => void
    const errors = recorder()
    const host = sessionHost({
      report: errors.report,
      writer,
    })
    host.registerAdapter("workers", {
      id: "retired-exact-instance",
      spawn: () =>
        fakeTerminalSpawn((async () => {
          await writer.write((document) => ({ ...document, stations: [] }))
          return "orphan"
        })(), async () => {
          kills += 1
          if (!hang) throw new Error("retain it")
          await new Promise<void>((resolve) => {
            release = resolve
          })
        }),
      alive: async () => true,
      kill: async () => {
        kills += 1
        if (!hang) throw new Error("retain it")
        await new Promise<void>((resolve) => {
          release = resolve
        })
      },
      attach: () => ({ argv: ["retired-exact-instance"] }),
    })
    try {
      await expect(
        host.verbsFor("workers").spawn({
          displayName: "Retired",
          launch: { executable: "sh" },
        }),
      ).rejects.toThrow(/left the board mid-spawn/)
      host.unregisterAdapter("workers")
      hang = true

      const first = host.pollOnce()
      const second = host.pollOnce()
      while (kills < 2) await Bun.sleep(0)
      expect(kills).toBe(2)
      release()
      await Promise.all([first, second])
      expect(kills).toBe(2)
    } finally {
      await runtime.dispose(); await writer.close()
    }
  })

  test("a shutdown owns a timed-out spawn through late rejection, final cleanup, and closed admission", async () => {
    const directory = await mkdtemp(join(tmpdir(), "tend-sessions-cleanup-"))
    const writer = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory: directory })
    await writer.write((document) => ({
      ...document,
      stations: [bareStation("workers")],
    }))
    const scheduled = new Map<
      unknown,
      { callback: () => void; delayMs: number }
    >()
    let finishSpawn!: (id: string) => void
    let spawnCalls = 0
    let lateCleanupAttempts = 0
    let admissionProbe = false
    const errors = recorder()
    const host = sessionHost({
      report: errors.report,
      writer,
      clock: { now: () => 0, ...{
        setTimeout: (callback, delayMs) => {
          const handle = { callback, delayMs }
          scheduled.set(handle, handle)
          return handle
        },
        clearTimeout: (handle) => scheduled.delete(handle),
      } },
    })
    host.registerAdapter("workers", {
      id: "stop-late-spawn",
      spawn: () => {
        spawnCalls += 1
        const result = admissionProbe
          ? Promise.resolve("post-stop-process")
          : new Promise<string>((resolve) => {
              finishSpawn = resolve
            })
        return fakeTerminalSpawn(result, async (id) => {
          if (id !== "late-process") return
          lateCleanupAttempts += 1
          if (lateCleanupAttempts === 1) {
            throw new Error("first late cleanup rejected")
          }
        })
      },
      alive: async () => true,
      kill: async (id) => {
        if (id !== "late-process") return
        lateCleanupAttempts += 1
        if (lateCleanupAttempts === 1) {
          throw new Error("first late cleanup rejected")
        }
      },
      attach: () => ({ argv: ["stop-late-spawn"] }),
    })

    try {
      const spawning = host.verbsFor("workers").spawn({
        displayName: "Late process",
        launch: { executable: "sh" },
      })
      while (scheduled.size === 0) await Bun.sleep(0)
      ;[...scheduled.values()].find((entry) => entry.delayMs === 5_000)!.callback()
      await expect(spawning).rejects.toThrow(ADAPTER_TIMEOUT)

      let stopSettled = false
      const stopping = runtime.dispose()
      void stopping.then(() => {
        stopSettled = true
      })
      await Bun.sleep(0)
      const stopSettledBeforeLate = stopSettled

      finishSpawn("late-process")
      for (let turn = 0; turn < 20 && lateCleanupAttempts < 2; turn += 1) {
        await Bun.sleep(0)
      }
      await stopping
      const attemptsAfterStop = lateCleanupAttempts

      admissionProbe = true
      const admittedAfterStop = await host
        .verbsFor("workers")
        .spawn({
          displayName: "Must not start",
          launch: { executable: "sh" },
        })
        .then(
          () => true,
          () => false,
        )

      expect({
        stopSettledBeforeLate,
        attemptsAfterStop,
        admittedAfterStop,
        spawnCalls,
      }).toEqual({
        stopSettledBeforeLate: false,
        attemptsAfterStop: 2,
        admittedAfterStop: false,
        spawnCalls: 1,
      })
      expect([...scheduled.values()].map((entry) => entry.delayMs)).toEqual([])
      await host.pollOnce()
      expect(lateCleanupAttempts).toBe(attemptsAfterStop)
    } finally {
      await runtime.dispose(); await writer.close()
    }
  })

  test("stop detaches durably accepted spawn and revive operations", async () => {
    const { writer, host, fake } = await openWorld()
    const { id } = await host.verbsFor("workers").spawn({
      displayName: "Accepted",
      launch: { executable: "sh" },
    })
    fake.living.clear()
    await host.pollOnce()
    await host.verbsFor("workers").revive(id, { then: "continue" })
    const acceptedTerminalSessionId =
      sessionsOf(writer, "workers")[0]!.terminalSessionId!

    await host.stop()

    expect([...fake.living]).toEqual([acceptedTerminalSessionId])
    expect(fake.kills).toEqual(["fake-1"])
    await runtime.dispose(); await writer.close()
  })

  test("stop cannot accept a result-phase operation it already retired", async () => {
    const directory = await mkdtemp(join(tmpdir(), "tend-sessions-stop-race-"))
    const writer = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory: directory })
    await writer.write((document) => ({
      ...document,
      stations: [bareStation("workers")],
    }))
    let revealResult!: (id: string) => void
    let noteSpawnStarted!: () => void
    let noteRetired!: () => void
    let finishRetirement!: () => void
    const spawnStarted = new Promise<void>((resolve) => {
      noteSpawnStarted = resolve
    })
    const result = new Promise<string>((resolve) => {
      revealResult = resolve
    })
    const retired = new Promise<void>((resolve) => {
      noteRetired = resolve
    })
    const retirement = new Promise<void>((resolve) => {
      finishRetirement = resolve
    })
    let living = true
    const host = sessionHost({
      writer,
    })
    host.registerAdapter("workers", {
      id: "stop-result-race",
      spawn: () => {
        noteSpawnStarted()
        return {
          result,
          retire: () => {
            noteRetired()
            return retirement.then(() => {
              living = false
            })
          },
        }
      },
      alive: async () => living,
      kill: async () => {
        living = false
      },
      attach: () => ({ argv: ["stop-result-race"] }),
    })

    const spawning = host.verbsFor("workers").spawn({
      displayName: "Stop result race",
      launch: { executable: "sh" },
    })
    await spawnStarted
    const stopping = host.stop()
    await retired

    revealResult("retired-process")
    await Bun.sleep(0)
    finishRetirement()

    await expect(spawning).rejects.toThrow(ADAPTER_TIMEOUT)
    await stopping
    expect(living).toBe(false)
    expect(sessionsOf(writer, "workers")).toEqual([])
    await runtime.dispose(); await writer.close()
  })

  test("stop cannot publish a result between credential settlement and retirement", async () => {
    const directory = await mkdtemp(join(tmpdir(), "tend-sessions-stop-settle-"))
    const writer = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory: directory })
    await writer.write((document) => ({
      ...document,
      stations: [bareStation("workers")],
    }))
    const scheduled = new Map<unknown, { callback: () => void }>()
    let notePollStarted!: () => void
    let releasePoll!: () => void
    const pollStarted = new Promise<void>((resolve) => {
      notePollStarted = resolve
    })
    const pollGate = new Promise<void>((resolve) => {
      releasePoll = resolve
    })
    let noteSpawnStarted!: () => void
    let revealResult!: (id: string) => void
    const spawnStarted = new Promise<void>((resolve) => {
      noteSpawnStarted = resolve
    })
    const result = new Promise<string>((resolve) => {
      revealResult = resolve
    })
    let spawnCount = 0
    let token = ""
    let retired = false
    const host = sessionHost({
      writer,
      clock: { now: () => 0, ...{
        setTimeout: (callback) => {
          const handle = { callback }
          scheduled.set(handle, handle)
          return handle
        },
        clearTimeout: (handle) => scheduled.delete(handle),
      } },
    })
    host.registerAdapter("workers", {
      id: "stop-settle-race",
      spawn: (launch) => {
        spawnCount += 1
        if (spawnCount === 1) return fakeTerminalSpawn("baseline")
        token = launch.env!.TEND_SESSION_TOKEN!
        noteSpawnStarted()
        return fakeTerminalSpawn(result, async () => {
          retired = true
        })
      },
      alive: async () => {
        notePollStarted()
        await pollGate
        return true
      },
      kill: async () => {},
      attach: () => ({ argv: ["stop-settle-race"] }),
    })
    await host.verbsFor("workers").spawn({
      displayName: "Baseline",
      launch: { executable: "sh" },
    })
    host.startPolling()
    ;[...scheduled.values()][0]!.callback()
    await pollStarted

    const spawning = host.verbsFor("workers").spawn({
      displayName: "Settled before result",
      launch: { executable: "sh" },
    })
    await spawnStarted
    const stopping = host.stop()
    revealResult("resolved-during-stop")
    const outcome = await spawning.then(
      () => "published" as const,
      (error: unknown) => error,
    )
    releasePoll()
    await stopping

    expect(outcome).toEqual(expect.objectContaining({ message: ADAPTER_TIMEOUT }))
    expect(retired).toBe(true)
    expect(host.resolveStartingAgent(token)).toBeUndefined()
    expect(host.resolveAgent(token)).toBeUndefined()
    expect(sessionsOf(writer, "workers")).toHaveLength(1)
    await runtime.dispose(); await writer.close()
  })

  test("stop closes admission across the capacity-reservation yield before spawn starts", async () => {
    const { writer, host, fake } = await openWorld()
    const spawning = host.verbsFor("workers").spawn({
      displayName: "Admission race",
      launch: { executable: "sh" },
    })

    await host.stop()

    await expect(spawning).rejects.toThrow(ADAPTER_TIMEOUT)
    expect(fake.spawns).toEqual([])
    await runtime.dispose(); await writer.close()
  })

  test("stop closes revive admission while its pre-spawn corpse kill is in flight", async () => {
    const { writer, host, fake } = await openWorld()
    const { id } = await host.verbsFor("workers").spawn({
      displayName: "Revive admission race",
      launch: { executable: "sh" },
    })
    fake.living.clear()
    await host.pollOnce()
    const originalKill = fake.terminal.kill.bind(fake.terminal)
    let noteKillStarted!: () => void
    let releaseKill!: () => void
    const killStarted = new Promise<void>((resolve) => {
      noteKillStarted = resolve
    })
    const killGate = new Promise<void>((resolve) => {
      releaseKill = resolve
    })
    fake.terminal.kill = async (terminalSessionId, environment) => {
      noteKillStarted()
      await killGate
      await originalKill(terminalSessionId, environment)
    }

    const reviving = host.verbsFor("workers").revive(id, { then: "continue" })
    await killStarted
    await host.stop()
    releaseKill()

    await expect(reviving).rejects.toThrow(ADAPTER_TIMEOUT)
    expect(fake.spawns).toHaveLength(1)
    await runtime.dispose(); await writer.close()
  })

  test("a shutdown owns a timed-out revive through a hanging late cleanup, cut at the owner stop bound, and its final pass", async () => {
    const directory = await mkdtemp(join(tmpdir(), "tend-sessions-cleanup-"))
    const writer = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory: directory })
    await writer.write((document) => ({
      ...document,
      stations: [bareStation("workers")],
    }))
    const scheduled = new Map<
      unknown,
      { callback: () => void; delayMs: number }
    >()
    let finishRevive!: (id: string) => void
    let spawnCalls = 0
    let lateCleanupAttempts = 0
    const errors = recorder()
    const host = sessionHost({
      report: errors.report,
      writer,
      clock: { now: () => 0, ...{
        setTimeout: (callback, delayMs) => {
          const handle = { callback, delayMs }
          scheduled.set(handle, handle)
          return handle
        },
        clearTimeout: (handle) => scheduled.delete(handle),
      } },
    })
    host.registerAdapter("workers", {
      id: "stop-late-revive",
      spawn: () => {
        spawnCalls += 1
        const result = spawnCalls === 1
          ? Promise.resolve("dead-process")
          : new Promise<string>((resolve) => {
              finishRevive = resolve
            })
        return fakeTerminalSpawn(result, async (id) => {
          if (id !== "late-revived-process") return
          lateCleanupAttempts += 1
          if (lateCleanupAttempts === 1) await new Promise<void>(() => {})
        })
      },
      alive: async () => false,
      kill: async (id) => {
        if (id !== "late-revived-process") return
        lateCleanupAttempts += 1
        if (lateCleanupAttempts === 1) await new Promise<void>(() => {})
      },
      attach: () => ({ argv: ["stop-late-revive"] }),
    })

    try {
      const { id } = await host.verbsFor("workers").spawn({
        displayName: "Revive late",
        launch: { executable: "sh" },
      })
      await host.pollOnce()
      expect(sessionsOf(writer, "workers")[0]?.alive).toBe(false)

      const reviving = host.verbsFor("workers").revive(id, { then: "continue" })
      while (finishRevive === undefined) await Bun.sleep(0)
      ;[...scheduled.values()].find((entry) => entry.delayMs === 5_000)!.callback()
      await expect(reviving).rejects.toThrow(ADAPTER_TIMEOUT)

      let stopSettled = false
      const stopping = runtime.dispose()
      void stopping.then(() => {
        stopSettled = true
      })
      await Bun.sleep(0)
      const stopSettledBeforeLate = stopSettled

      finishRevive("late-revived-process")
      while (lateCleanupAttempts === 0) await Bun.sleep(0)
      ;[...scheduled.values()].find((entry) => entry.delayMs === OWNER_STOP_BOUND_MS)!.callback()
      for (let turn = 0; turn < 20 && lateCleanupAttempts < 2; turn += 1) {
        await Bun.sleep(0)
      }
      await stopping

      expect({ stopSettledBeforeLate, lateCleanupAttempts }).toEqual({
        stopSettledBeforeLate: false,
        lateCleanupAttempts: 2,
      })
      expect([...scheduled.values()].map((entry) => entry.delayMs)).toEqual([])
      await host.pollOnce()
      expect(lateCleanupAttempts).toBe(2)
    } finally {
      await runtime.dispose(); await writer.close()
    }
  })

  test("a shutdown bounds and diagnoses a contract-violating spawn whose result and retirement never settle", async () => {
    const directory = await mkdtemp(join(tmpdir(), "tend-sessions-cleanup-"))
    const writer = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory: directory })
    await writer.write((document) => ({
      ...document,
      stations: [bareStation("workers")],
    }))
    const scheduled = new Map<
      unknown,
      { callback: () => void; delayMs: number }
    >()
    let spawnCalls = 0
    let retireCalls = 0
    const errors = recorder()
    const host = sessionHost({
      report: errors.report,
      writer,
      clock: { now: () => 0, ...{
        setTimeout: (callback, delayMs) => {
          const handle = { callback, delayMs }
          scheduled.set(handle, handle)
          return handle
        },
        clearTimeout: (handle) => scheduled.delete(handle),
      } },
    })
    host.registerAdapter("workers", {
      id: "contract-violating-spawn",
      spawn: () => {
        spawnCalls += 1
        return {
          result: new Promise<string>(() => {}),
          retire: () => {
            retireCalls += 1
            return new Promise<void>(() => {})
          },
        }
      },
      alive: async () => true,
      kill: async () => {},
      attach: () => ({ argv: ["contract-violating-spawn"] }),
    })

    try {
      const spawning = host.verbsFor("workers").spawn({
        displayName: "Never settles",
        launch: { executable: "sh" },
      })
      while (scheduled.size === 0) await Bun.sleep(0)
      ;[...scheduled.values()][0]!.callback()
      await expect(spawning).rejects.toThrow(ADAPTER_TIMEOUT)
      while (retireCalls === 0) await Bun.sleep(0)

      const stopping = runtime.dispose()
      let stopSettled = false
      void stopping.then(() => {
        stopSettled = true
      })
      await Bun.sleep(0)
      expect(stopSettled).toBe(false)
      ;[...scheduled.values()].find((entry) => entry.delayMs === OWNER_STOP_BOUND_MS)!.callback()
      await stopping
      expect(retireCalls).toBe(1)
      expect(
        errors.lines.some((call) =>
          call.some((part) =>
            String(part).includes(
              "a retired adapter call could not be reconciled",
            ),
          ),
        ),
      ).toBe(true)
      await expect(
        host.verbsFor("workers").spawn({
          displayName: "Must not start",
          launch: { executable: "sh" },
        }),
      ).rejects.toThrow(ADAPTER_TIMEOUT)
      expect(spawnCalls).toBe(1)
      expect([...scheduled.values()].map((entry) => entry.delayMs)).toEqual([])
    } finally {
      await runtime.dispose(); await writer.close()
    }
  })

  test("a shutdown cuts an in-flight cleanup attempt at the owner stop bound, still asks once more, and diagnoses what remains", async () => {
    const directory = await mkdtemp(join(tmpdir(), "tend-sessions-cleanup-"))
    const writer = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory: directory })
    await writer.write((document) => ({
      ...document,
      stations: [bareStation("workers")],
    }))
    const scheduled = new Map<unknown, { callback: () => void; delayMs: number }>()
    let kills = 0
    let hang = false
    const errors = recorder()
    const host = sessionHost({
      report: errors.report,
      writer,
      clock: { now: () => 0, ...{
        setTimeout: (callback, delayMs) => {
          const handle = { callback, delayMs }
          scheduled.set(handle, handle)
          return handle
        },
        clearTimeout: (handle) => scheduled.delete(handle),
      } },
    })
    host.registerAdapter("workers", {
      id: "stop-cleanup",
      spawn: () =>
        fakeTerminalSpawn((async () => {
          await writer.write((document) => ({ ...document, stations: [] }))
          return "orphan"
        })(), async () => {
          kills += 1
          if (!hang) throw new Error("retain it")
          await new Promise<void>(() => {})
        }),
      alive: async () => true,
      kill: async () => {
        kills += 1
        if (!hang) throw new Error("retain it")
        await new Promise<void>(() => {})
      },
      attach: () => ({ argv: ["stop-cleanup"] }),
    })
    try {
      await expect(
        host.verbsFor("workers").spawn({
          displayName: "Stop cleanup",
          launch: { executable: "sh" },
        }),
      ).rejects.toThrow(/left the board mid-spawn/)
      hang = true
      const polling = host.pollOnce()
      while (kills < 2) await Bun.sleep(0)
      const stopping = runtime.dispose()
      expect(kills).toBe(2)

      ;[...scheduled.values()].find((entry) => entry.delayMs === OWNER_STOP_BOUND_MS)!.callback()
      await polling
      await stopping

      expect(kills).toBe(3)
      expect(
        errors.lines.some((call) =>
          call.some((part) =>
            String(part).includes(
              "a retired adapter call could not be reconciled",
            ),
          ),
        ),
      ).toBe(true)
      await host.pollOnce()
      expect(kills).toBe(3)
    } finally {
      await runtime.dispose(); await writer.close()
    }
  })
})

describe("the user's procedures", () => {
  test("a prepared registry commit retains adapters referenced by its exact document", async () => {
    const { writer, host } = await openWorld()
    const old = fakeTerminal("old")
    host.registerAdapter("workers", old.terminal)
    let commitRegistry = () => {}

    await writer.write(
      (document) => {
        const next = {
          ...document,
          stations: document.stations.map((station) =>
            station.id === "workers"
              ? {
                  ...station,
                  sessions: [
                    {
                      id: "survivor",
                      callsign: "called-survivor",
                      identityRevision: 0,
                      displayName: "Survivor",
                      alive: true,
                      machine: "local",
                      terminal: "old",
                      terminalSessionId: "old-1",
                      token: "token",
                      launch: { executable: "sh" },
                      card: { station: null, agent: null }, asks: [], board: { template: { id: "blank", regions: [] }, proposals: [] },
                    },
                  ],
                }
              : station,
          ),
        }
        const prepared = host.prepareAdapterRegistry(
          { removeStationIds: ["workers"], replacements: [] },
          next,
        )
        commitRegistry = prepared.commit
        return next
      },
      () => commitRegistry(),
    )

    expect(host.attachCommandFor("survivor")).toEqual({
      argv: ["old", "attach", "old-1"],
    })
    await runtime.dispose(); await writer.close()
  })

  test("an unreferenced historical adapter leaves the registry", async () => {
    const { writer, host } = await openWorld()
    const old = fakeTerminal("old")
    host.registerAdapter("workers", old.terminal)
    host.unregisterAdapter("workers")
    await writer.write((document) => ({
      ...document,
      stations: document.stations.map((station) =>
        station.id === "workers"
          ? {
              ...station,
              sessions: [
                {
                  id: "orphan",
                  callsign: "called-orphan",
                  identityRevision: 0,
                  displayName: "Orphan",
                  alive: false,
                  machine: "local",
                  terminal: "old",
                  terminalSessionId: "old-1",
                  token: "token",
                  launch: { executable: "sh" },
                  card: { station: null, agent: null }, asks: [], board: { template: { id: "blank", regions: [] }, proposals: [] },
                },
              ],
            }
          : station,
      ),
    }))

    await host.userVerbs().archive("orphan")

    expect(old.kills).toEqual([])
    await runtime.dispose(); await writer.close()
  })

  test("spawnInto reaches any station; the input is validated strictly", async () => {
    const { writer, host } = await openWorld()
    const user = host.userVerbs()
    const { id } = await user.spawnInto("planner", {
      displayName: "From the app",
      subtitle: "Terminal subtitle",
      launch: { executable: "sh" },
    })
    expect(sessionsOf(writer, "planner")[0].id).toBe(id)
    expect(sessionsOf(writer, "planner")[0].subtitle).toBe("Terminal subtitle")
    await expect(
      user.spawnInto("planner", {
        displayName: "X",
        launch: { executable: "sh", extra: true } as never,
      }),
    ).rejects.toThrow(/extra/)
    await runtime.dispose(); await writer.close()
  })

  test("a station spawns a conversation resting: its custody records it resting and starts no program; a resting spawn carries no prompt", async () => {
    const { writer, host } = await openWorld()
    const started: Array<Record<string, unknown>> = []
    const rested: Array<Record<string, unknown>> = []
    host.wireHosting(
      hostingPort({
        declaredFacts: () => ({ machine: "local", terminal: "fake" }),
        agentProgram: () => ({ id: "pi", effort: { kind: "none" }, command: () => ({ executable: "pi", args: [] as string[] }), transport: piTransport() }),
      }),
    )
    host.wireConversations({
      spawnInto: async (_stationId: string, input: unknown) => {
        started.push(input as Record<string, unknown>)
        return { id: `conv-${started.length}` }
      },
      spawnRestingInto: async (_stationId: string, input: unknown) => {
        rested.push(input as Record<string, unknown>)
        return { id: `rest-${rested.length}` }
      },
    } as never)
    const skills = { lead: "---\nname: lead\ndescription: Read first.\n---\nBody.\n" }
    const refs = [{ kind: "epic", id: "atlas" }]

    expect(await host.verbsFor("planner").spawn({ displayName: "Lead", refs, resting: { skills, keepAlive: false } })).toEqual({ id: "rest-1" })

    expect(started).toEqual([])
    expect(rested).toEqual([expect.objectContaining({ displayName: "Lead", refs, skills })])
    expect(rested[0]).not.toHaveProperty("prompt")
    await expect(host.verbsFor("planner").spawn({ displayName: "X", resting: { keepAlive: false, prompt: "go" } } as never)).rejects.toThrow(/prompt/)
    await expect(host.verbsFor("planner").spawn({ displayName: "X", resting: { keepAlive: false }, conversation: { keepAlive: false } } as never)).rejects.toThrow(/exactly one of launch, conversation or resting/)
    expect(started).toEqual([])
    await runtime.dispose(); await writer.close()
  })

  test("a conversation spawn's skills reach its custody whole; a skill that does not name itself in its frontmatter is refused", async () => {
    const { writer, host } = await openWorld()
    const spawns: Array<Record<string, unknown>> = []
    host.wireHosting(
      hostingPort({
        declaredFacts: () => ({ machine: "local", terminal: "fake" }),
        agentProgram: () => ({ id: "pi", effort: { kind: "none" }, command: () => ({ executable: "pi", args: [] as string[] }), transport: piTransport() }),
      }),
    )
    host.wireConversations({
      spawnInto: async (_stationId: string, input: unknown) => {
        spawns.push(input as Record<string, unknown>)
        return { id: `conv-${spawns.length}` }
      },
    } as never)
    const user = host.userVerbs()
    const skills = { "day-assistant": "---\nname: day-assistant\ndescription: Read first.\n---\nBody.\n" }
    await user.spawnInto("planner", { displayName: "Assistant", conversation: { keepAlive: false, skills } })
    expect(spawns[0]?.skills).toEqual(skills)
    await user.spawnInto("planner", { displayName: "Plain", conversation: { keepAlive: false } })
    expect(spawns[1]).not.toHaveProperty("skills")
    await expect(user.spawnInto("planner", { displayName: "X", conversation: { keepAlive: false, skills: { "day-assistant": "---\nname: other\ndescription: d\n---\n" } } }))
      .rejects.toThrow(/names itself differently/)
    await expect(user.spawnInto("planner", { displayName: "X", conversation: { keepAlive: false, skills: { "day-assistant": "no frontmatter" } } }))
      .rejects.toThrow(/needs name and description frontmatter/)
    await expect(user.spawnInto("planner", { displayName: "X", conversation: { keepAlive: false, skills: { "Day Assistant": skills["day-assistant"] } } }))
      .rejects.toThrow(/lowercase/)
    await expect(user.spawnInto("planner", { displayName: "X", conversation: { keepAlive: false, skills: { "day-assistant": 7 } as never } }))
      .rejects.toThrow(/day-assistant/)
    expect(spawns).toHaveLength(2)
    await runtime.dispose(); await writer.close()
  })

  test("a conversation spawn's keepAlive reaches its custody; a spawn that does not say it, or says it as anything but a boolean, is refused", async () => {
    const { writer, host } = await openWorld()
    const spawns: Array<Record<string, unknown>> = []
    host.wireHosting(
      hostingPort({
        declaredFacts: () => ({ machine: "local", terminal: "fake" }),
        agentProgram: () => ({ id: "pi", effort: { kind: "none" }, command: () => ({ executable: "pi", args: [] as string[] }), transport: piTransport() }),
      }),
    )
    host.wireConversations({
      spawnInto: async (_stationId: string, input: unknown) => {
        spawns.push(input as Record<string, unknown>)
        return { id: `conv-${spawns.length}` }
      },
    } as never)
    const station = host.verbsFor("planner")
    await station.spawn({ displayName: "Kept", conversation: { keepAlive: true } })
    await station.spawn({ displayName: "Plain", conversation: { keepAlive: false } })
    expect(spawns.map((spawn) => spawn.keepAlive)).toEqual([true, false])
    await expect(station.spawn({ displayName: "Unsaid", conversation: {} as never })).rejects.toThrow(/keepAlive/)
    await expect(station.spawn({ displayName: "X", conversation: { keepAlive: "yes" as never } })).rejects.toThrow(/keepAlive/)
    expect(spawns).toHaveLength(2)
    await runtime.dispose(); await writer.close()
  })

  test("a conversation spawn that names no model wears the station's default; one that names a model keeps it", async () => {
    const { writer, host } = await openWorld()
    const spawns: Array<Record<string, unknown>> = []
    const program: AgentProgram = {
      id: "pi",
      effort: { kind: "none" },
      command: () => ({ executable: "pi", args: [] as string[] }),
      transport: piTransport(),
    }
    host.wireHosting(
      hostingPort({
        declaredFacts: () => ({ machine: "local", terminal: "fake" }),
        agentProgram: () => program,
      }),
    )
    host.wireConversations({
      spawnInto: async (_stationId: string, input: unknown) => {
        spawns.push(input as unknown as Record<string, unknown>)
        return { id: `conv-${spawns.length}` }
      },
    } as never)
    const user = host.userVerbs()
    await user.configureStationDefaults("planner", {
      model: { provider: "litellm", modelId: "gpt-5.6-luna" },
    })
    await user.spawnInto("planner", { displayName: "Plain", subtitle: "Conversation subtitle", conversation: { keepAlive: false } })
    await user.spawnInto("planner", {
      displayName: "Named",
      conversation: { keepAlive: false, model: { provider: "google-vertex", modelId: "gemini-3.5-flash" } },
    })
    await user.spawnInto("workers", { displayName: "Elsewhere", conversation: { keepAlive: false } })
    expect(spawns.map((spawn) => spawn.model)).toEqual([
      { provider: "litellm", modelId: "gpt-5.6-luna" },
      { provider: "google-vertex", modelId: "gemini-3.5-flash" },
      undefined,
    ])
    expect(spawns[0]?.subtitle).toBe("Conversation subtitle")
    expect(spawns[1]).not.toHaveProperty("subtitle")
    await user.configureStationDefaults("planner", { model: null })
    await user.spawnInto("planner", { displayName: "Cleared", conversation: { keepAlive: false } })
    expect(spawns[3]?.model).toBeUndefined()
    await expect(
      user.configureStationDefaults("nowhere", { model: null }),
    ).rejects.toThrow(/not on the board/)
    await expect(
      user.configureStationDefaults("planner", { model: { modelId: "" } }),
    ).rejects.toThrow(/model\.modelId must be a non-empty string/)
    await runtime.dispose(); await writer.close()
  })

  test("a conversation spawn that names a program starts on it, from the station's catalog; one the station does not offer refuses before anything launches (AG-03)", async () => {
    const { writer, host } = await openWorld()
    const spawns: Array<{ displayName: string; program: string }> = []
    const programOf = (id: string): AgentProgram => ({
      id,
      label: id,
      effort: { kind: "none" },
      command: () => ({ executable: id, args: [] as string[] }),
      transport: piTransport(),
    })
    const pi = programOf("pi")
    const claude = programOf("claude-code")
    host.wireHosting(
      hostingPort({
        declaredFacts: () => ({ machine: "local", terminal: "fake", agent: "pi" }),
        agentProgram: () => pi,
        agentPrograms: () => [pi, claude],
      }),
    )
    host.wireConversations({
      spawnInto: async (_stationId: string, input: { displayName: string; program: { id: string } }) => {
        spawns.push({ displayName: input.displayName, program: input.program.id })
        return { id: `conv-${spawns.length}` }
      },
    } as never)
    const user = host.userVerbs()
    await user.spawnInto("planner", { displayName: "Default", conversation: { keepAlive: false } })
    await user.spawnInto("planner", { displayName: "Picked", conversation: { keepAlive: false, program: "claude-code" } })
    await expect(
      user.spawnInto("planner", { displayName: "Unknown", conversation: { keepAlive: false, program: "kimi" } }),
    ).rejects.toThrow(/does not offer the agent "kimi"/)
    expect(spawns).toEqual([
      { displayName: "Default", program: "pi" },
      { displayName: "Picked", program: "claude-code" },
    ])
    expect(writer.current().stations.find((station) => station.id === "planner")?.sessions).toEqual([])
    await runtime.dispose(); await writer.close()
  })

  test("the station's default model dresses a conversation on the declared agent alone: one picked onto another program starts on that program's own default (AG-03)", async () => {
    const { writer, host } = await openWorld()
    const spawns: Array<{ displayName: string; program: string; model: unknown }> = []
    const programOf = (id: string): AgentProgram => ({
      id,
      label: id,
      effort: { kind: "none" },
      command: () => ({ executable: id, args: [] as string[] }),
      transport: piTransport(),
    })
    const pi = programOf("pi")
    const codex = programOf("codex")
    host.wireHosting(
      hostingPort({
        declaredFacts: () => ({ machine: "local", terminal: "fake", agent: "pi" }),
        agentProgram: () => pi,
        agentPrograms: () => [pi, codex],
      }),
    )
    host.wireConversations({
      spawnInto: async (_stationId: string, input: { displayName: string; program: { id: string }; model?: unknown }) => {
        spawns.push({ displayName: input.displayName, program: input.program.id, model: input.model })
        return { id: `conv-${spawns.length}` }
      },
    } as never)
    const user = host.userVerbs()
    await user.configureStationDefaults("planner", { model: { provider: "litellm", modelId: "everyday" } })
    await user.spawnInto("planner", { displayName: "Default", conversation: { keepAlive: false } })
    await user.spawnInto("planner", { displayName: "Picked pi", conversation: { keepAlive: false, program: "pi" } })
    await user.spawnInto("planner", { displayName: "Picked codex", conversation: { keepAlive: false, program: "codex" } })
    await user.spawnInto("planner", {
      displayName: "Picked codex, named model",
      conversation: { keepAlive: false, program: "codex", model: { provider: "codex", modelId: "careful" } },
    })
    expect(spawns).toEqual([
      { displayName: "Default", program: "pi", model: { provider: "litellm", modelId: "everyday" } },
      { displayName: "Picked pi", program: "pi", model: { provider: "litellm", modelId: "everyday" } },
      { displayName: "Picked codex", program: "codex", model: undefined },
      { displayName: "Picked codex, named model", program: "codex", model: { provider: "codex", modelId: "careful" } },
    ])
    await runtime.dispose(); await writer.close()
  })

  test("a conversation runs on the spawn's words over the station's override, the daemon's default and the declared agent; a layer naming another program drops the lower model, effort and account", async () => {
    const { writer, host } = await openWorld()
    const spawns: Array<{ program: string; model?: unknown; thinkingLevel?: string; account?: string }> = []
    const programOf = (id: string): AgentProgram => ({
      id,
      label: id,
      effort: { kind: "none" },
      command: () => ({ executable: id, args: [] as string[] }),
      transport: piTransport(),
    })
    const pi = programOf("pi")
    const claude = programOf("claude-code")
    const codex = programOf("codex")
    host.wireHosting(
      hostingPort({
        declaredFacts: () => ({ machine: "local", terminal: "fake", agent: "pi" }),
        agentProgram: () => pi,
        agentPrograms: () => [pi, claude, codex],
      }),
    )
    host.wireConversations({
      spawnInto: async (_stationId: string, input: { program: { id: string }; model?: unknown; thinkingLevel?: string; account?: string }) => {
        spawns.push({
          program: input.program.id,
          ...(input.model === undefined ? {} : { model: input.model }),
          ...(input.thinkingLevel === undefined ? {} : { thinkingLevel: input.thinkingLevel }),
          ...(input.account === undefined ? {} : { account: input.account }),
        })
        return { id: `conv-${spawns.length}` }
      },
      stationPrograms: async (_programs: unknown, currentProgram: string) => ({ currentProgram, programs: [] }),
    } as never)
    const opus = { provider: "anthropic", modelId: "claude-opus-5-5" }
    const gpt = { provider: "openai", modelId: "gpt-5.6" }
    const user = host.userVerbs()
    const spawn = (conversation: Record<string, unknown> = {}) =>
      user.spawnInto("planner", { displayName: "Chat", conversation: { keepAlive: false, ...conversation } })

    await spawn()
    await writer.write((document) => ({
      ...document,
      agents: { default: { program: "claude-code", model: opus, effort: "medium", account: "work" } },
    }))
    await spawn()
    expect(await user.stationPrograms({ stationId: "planner" })).toMatchObject({ currentProgram: "claude-code" })
    await user.configureStationDefaults("planner", { agent: { effort: "high" } })
    await spawn()
    await user.configureStationDefaults("planner", { agent: { program: "codex", model: gpt } })
    await spawn()
    await spawn({ program: "pi" })
    await spawn({ program: "codex", thinkingLevel: "xhigh" })
    await user.configureStationDefaults("planner", { agent: null })
    await spawn({ program: "claude-code", model: gpt })
    await user.spawnInto("workers", { displayName: "Elsewhere", conversation: { keepAlive: false } })

    expect(spawns).toEqual([
      { program: "pi" },
      { program: "claude-code", model: opus, thinkingLevel: "medium", account: "work" },
      { program: "claude-code", model: opus, thinkingLevel: "high", account: "work" },
      { program: "codex", model: gpt },
      { program: "pi" },
      { program: "codex", model: gpt, thinkingLevel: "xhigh" },
      { program: "claude-code", model: gpt, thinkingLevel: "medium", account: "work" },
      { program: "claude-code", model: opus, thinkingLevel: "medium", account: "work" },
    ])
    await writer.write(document => ({ ...document, agents: { default: { program: "claude-code", model: opus, effort: "medium", account: "another" } } }))
    await spawn({ program: "claude-code" })
    expect(spawns.at(-1)).toEqual({ program: "claude-code", model: opus, thinkingLevel: "medium", account: "another" })
    await spawn({ program: "claude-code", account: "own" })
    expect(spawns.at(-1)).toEqual({ program: "claude-code", model: opus, thinkingLevel: "medium", account: "own" })
    await spawn({ program: "claude-code", account: "work" })
    expect(spawns.at(-1)).toEqual({ program: "claude-code", model: opus, thinkingLevel: "medium", account: "work" })
    expect(writer.current().stations.find((station) => station.id === "planner")).not.toHaveProperty("defaults")
    await expect(user.configureStationDefaults("planner", { agent: { program: "" } })).rejects.toThrow(/agent\.program/)
    await expect(user.configureStationDefaults("planner", { agent: { wear: "x" } } as never)).rejects.toThrow(/"wear"/)
    await expect(spawn({ program: "kimi" })).rejects.toThrow(/does not offer the agent "kimi"/)
    await runtime.dispose(); await writer.close()
  })

  test("a session-owned station resolves as its owner: a spawn in a workflow node with no pick runs on the owner's station override, and an explicit pick still wins", async () => {
    const { writer, host } = await openWorld()
    const spawns: Array<{ stationId: string; program: string; model?: unknown }> = []
    const programOf = (id: string): AgentProgram => ({
      id,
      label: id,
      effort: { kind: "none" },
      command: () => ({ executable: id, args: [] as string[] }),
      transport: piTransport(),
    })
    const pi = programOf("pi")
    const claude = programOf("claude-code")
    const codex = programOf("codex")
    host.wireHosting(
      hostingPort({
        declaredFacts: () => ({ machine: "local", terminal: "fake", agent: "pi" }),
        agentProgram: () => pi,
        agentPrograms: () => [pi, claude, codex],
        resolvesAs: (stationId) => (stationId === "planner" ? "workers" : stationId),
      }),
    )
    host.wireConversations({
      spawnInto: async (stationId: string, input: { program: { id: string }; model?: unknown }) => {
        spawns.push({ stationId, program: input.program.id, ...(input.model === undefined ? {} : { model: input.model }) })
        return { id: `conv-${spawns.length}` }
      },
    } as never)
    const opus = { provider: "anthropic", modelId: "claude-opus-5-5" }
    const user = host.userVerbs()
    await user.configureStationDefaults("workers", { agent: { program: "claude-code", model: opus } })
    await user.spawnInto("planner", { displayName: "In the node", conversation: { keepAlive: false } })
    await user.spawnInto("planner", { displayName: "Picked", conversation: { keepAlive: false, program: "codex" } })
    expect(spawns).toEqual([
      { stationId: "planner", program: "claude-code", model: opus },
      { stationId: "planner", program: "codex" },
    ])
    await runtime.dispose(); await writer.close()
  })

  test("the daemon's default is skipped on a station whose machine does not offer its program", async () => {
    const { writer, host } = await openWorld()
    const spawns: string[] = []
    const pi: AgentProgram = { id: "pi", label: "pi", effort: { kind: "none" }, command: () => ({ executable: "pi", args: [] as string[] }), transport: piTransport() }
    host.wireHosting(
      hostingPort({
        declaredFacts: () => ({ machine: "local", terminal: "fake", agent: "pi" }),
        agentProgram: () => pi,
        agentPrograms: () => [pi],
      }),
    )
    host.wireConversations({
      spawnInto: async (_stationId: string, input: { program: { id: string } }) => {
        spawns.push(input.program.id)
        return { id: `conv-${spawns.length}` }
      },
    } as never)
    await writer.write((document) => ({ ...document, agents: { default: { program: "codex", effort: "high" } } }))
    await host.userVerbs().spawnInto("planner", { displayName: "Chat", conversation: { keepAlive: false } })
    expect(spawns).toEqual(["pi"])
    await runtime.dispose(); await writer.close()
  })

  test("the ★'s model is the station override on the declared agent: it gives way over another program, and clearing it leaves no pin", async () => {
    const { writer, host } = await openWorld()
    await writer.write((document) => ({
      ...document,
      stations: document.stations.map((station) => (station.id === "planner" ? { ...station, agent: "pi" } : station)),
    }))
    const user = host.userVerbs()
    const defaultsOf = () => writer.current().stations.find((station) => station.id === "planner")?.defaults
    const everyday = { provider: "litellm", modelId: "everyday" }
    await user.configureStationDefaults("planner", { agent: { effort: "high" } })
    await user.configureStationDefaults("planner", { model: everyday })
    expect(defaultsOf()).toEqual({ agent: { program: "pi", effort: "high", model: everyday } })
    await user.configureStationDefaults("planner", { agent: { program: "codex", effort: "high" } })
    await user.configureStationDefaults("planner", { model: everyday })
    expect(defaultsOf()).toEqual({ agent: { program: "pi", model: everyday } })
    await user.configureStationDefaults("planner", { model: null })
    expect(defaultsOf()).toBeUndefined()
    await expect(user.configureStationDefaults("planner", { model: everyday, agent: null } as never)).rejects.toThrow(/exactly one change/)
    await runtime.dispose(); await writer.close()
  })

  test("the ★ takes a model Claude Code names by its bare id, with no provider", async () => {
    const { writer, host } = await openWorld()
    await writer.write((document) => ({
      ...document,
      stations: document.stations.map((station) => (station.id === "planner" ? { ...station, agent: "claude-code" } : station)),
    }))
    const opus = { modelId: "claude-opus-5-5" }
    await host.userVerbs().configureStationDefaults("planner", { model: opus })
    expect(writer.current().stations.find((station) => station.id === "planner")?.defaults).toEqual({ agent: { program: "claude-code", model: opus } })
    await runtime.dispose(); await writer.close()
  })

  test("the ★ keeps a station override's effort and account on the declared agent, and clearing it clears only the model", async () => {
    const { writer, host } = await openWorld()
    await writer.write((document) => ({
      ...document,
      stations: document.stations.map((station) => (station.id === "planner" ? { ...station, agent: "pi" } : station)),
    }))
    const user = host.userVerbs()
    const defaultsOf = () => writer.current().stations.find((station) => station.id === "planner")?.defaults
    const everyday = { provider: "litellm", modelId: "everyday" }
    await user.configureStationDefaults("planner", { agent: { program: "pi", effort: "high", account: "work" } })
    await user.configureStationDefaults("planner", { model: everyday })
    expect(defaultsOf()).toEqual({ agent: { program: "pi", effort: "high", account: "work", model: everyday } })
    await user.configureStationDefaults("planner", { model: null })
    expect(defaultsOf()).toEqual({ agent: { program: "pi", effort: "high", account: "work" } })
    await runtime.dispose(); await writer.close()
  })

  test("stations.programs judges the station's catalog for a session not yet started, with the declared agent current; a station without an agent refuses (AG-03)", async () => {
    const { writer, host } = await openWorld()
    const asked: Array<{ programs: string[]; defaultProgram: string }> = []
    const programOf = (id: string): AgentProgram => ({
      id,
      label: id,
      effort: { kind: "none" },
      command: () => ({ executable: id, args: [] as string[] }),
      transport: piTransport(),
    })
    const pi = programOf("pi")
    const codex = programOf("codex")
    host.wireHosting(
      hostingPort({
        declaredFacts: (stationId) => (stationId === "planner" ? { machine: "local", terminal: "fake", agent: "pi" } : { machine: "local", terminal: "fake" }),
        agentProgram: (stationId) => (stationId === "planner" ? pi : undefined),
        agentPrograms: (stationId) => (stationId === "planner" ? [pi, codex] : []),
      }),
    )
    host.wireConversations({
      stationPrograms: async (programs: Array<{ id: string }>, defaultProgram: string) => {
        asked.push({ programs: programs.map((program) => program.id), defaultProgram })
        return { currentProgram: defaultProgram, programs: [] }
      },
    } as never)
    const user = host.userVerbs()
    expect(await user.stationPrograms({ stationId: "planner" })).toEqual({ currentProgram: "pi", programs: [] })
    expect(asked).toEqual([{ programs: ["pi", "codex"], defaultProgram: "pi" }])
    await expect(user.stationPrograms({ stationId: "workers" })).rejects.toThrow(/declares no agent program/)
    await expect(user.stationPrograms({ stationId: "nowhere" })).rejects.toThrow(/not on the board/)
    await runtime.dispose(); await writer.close()
  })

  test("a spawn with a link writes the session and the shape's link in one accept; a bad link launches nothing", async () => {
    const { writer, host, fake } = await openWorld()
    await writer.write((document) => ({
      ...document,
      stations: document.stations.map((station) =>
        station.id === "planner"
          ? {
              ...station,
              sessions: [
                {
                  id: "sess-plan",
                  callsign: "called-sess-plan",
                  identityRevision: 0,
                  displayName: "Planner",
                  alive: true,
                  machine: "local",
                  terminal: "fake",
                  terminalSessionId: null,
                  token: "tok-plan",
                  launch: { executable: "sh" },
                  card: { station: null, agent: null }, asks: [], board: { template: { id: "blank", regions: [] }, proposals: [] },
                  run: {
                    kind: "conversation" as const,
                    keepAlive: false, rest: { kind: "none" as const },
                    program: "pi",
                    sessionFile: "/state/sess-plan.jsonl",
                    summary: { status: "idle" as const, revision: 0, epoch: 1, pendingRequests: 0 },
                    boards: {
                      plan: {
                        revision: 1,
                        shapes: [
                          { id: "w", kind: "rect" as const, x: 0, y: 0, w: 100, h: 40, text: "worker" },
                          { id: "taken", kind: "rect" as const, x: 0, y: 100, w: 100, h: 40, link: { session: "sess-plan" } },
                        ],
                      },
                    },
                  },
                },
              ],
            }
          : station,
      ),
    }))
    const before = writer.current().revision
    const { id } = await host.userVerbs().spawnInto("workers", {
      displayName: "Worker",
      launch: { executable: "sh" },
      link: { session: "sess-plan", board: "plan", shape: "w" },
    })
    const after = writer.current()
    expect(after.revision).toBe(before + 1)
    expect(sessionsOf(writer, "workers").map((session) => session.id)).toEqual([id])
    const planner = after.stations.find((station) => station.id === "planner")!.sessions[0]!.run
    if (planner?.kind !== "conversation") throw new Error("unreachable")
    expect(planner.boards?.plan?.shapes[0]?.link).toEqual({ session: id })
    expect(planner.boards?.plan?.revision).toBe(2)

    const living = fake.living.size
    for (const [link, refusal] of [
      [{ session: "sess-plan", board: "plan", shape: "taken" }, /already stands for "sess-plan"/],
      [{ session: "sess-plan", board: "plan", shape: "nope" }, /holds no shape "nope"/],
      [{ board: "plan", shape: "w" }, /needs the session/],
    ] as const) {
      await expect(
        host.userVerbs().spawnInto("workers", { displayName: "Never", launch: { executable: "sh" }, link }),
      ).rejects.toThrow(refusal)
    }
    expect(fake.living.size).toBe(living)
    expect(sessionsOf(writer, "workers")).toHaveLength(1)
    expect(writer.current().revision).toBe(before + 1)
    await runtime.dispose(); await writer.close()
  })

  test("a conversation spawn hands its link to the conversation host's one commit", async () => {
    const { writer, host } = await openWorld()
    const spawns: Array<Record<string, unknown>> = []
    host.wireHosting(
      hostingPort({
        declaredFacts: () => ({ machine: "local", terminal: "fake" }),
        agentProgram: () => ({ id: "pi", effort: { kind: "none" }, command: () => ({ executable: "pi", args: [] as string[] }), transport: piTransport() }),
      }),
    )
    host.wireConversations({
      spawnInto: async (_stationId: string, input: unknown) => {
        spawns.push(input as unknown as Record<string, unknown>)
        return { id: "conv-1" }
      },
    } as never)
    await expect(
      host.userVerbs().spawnInto("planner", {
        displayName: "Linked",
        conversation: { keepAlive: false },
        link: { session: "sess-none", board: "plan", shape: "w" },
      }),
    ).rejects.toThrow(/"sess-none" does not exist/)
    expect(spawns).toEqual([])
    await runtime.dispose(); await writer.close()
  })

  test("programs reads the owner host's catalog for the session's current station", async () => {
    const { writer, host } = await openWorld()
    const peer: AgentProgram = { id: "peer", label: "Peer", effort: { kind: "none" }, command: () => ({ executable: "peer", args: [] as string[] }), transport: piTransport() }
    const asked: { value: string | null } = { value: null }
    const seen: Array<{ id: string; programs: readonly string[] }> = []
    host.wireHosting(
      hostingPort({
        declaredFacts: () => ({ machine: "local", terminal: "fake" }),
        agentPrograms: (stationId) => {
          asked.value = stationId
          return stationId === "workers" ? [peer] : []
        },
      }),
    )
    host.wireConversations({
      programs: async (id: string, programs: readonly { id: string }[]) => {
        seen.push({ id, programs: programs.map((program) => program.id) })
        return { currentProgram: "peer", programs: programs.map((program) => ({ id: program.id, label: program.id, state: "installed" as const, available: true })) }
      },
    } as never)
    await writer.write((document) => ({
      ...document,
      stations: document.stations.map((station) =>
        station.id === "workers"
          ? {
              ...station,
              sessions: [
                {
                  id: "sess-chooser",
                  callsign: "called-sess-chooser",
                  identityRevision: 0,
                  displayName: "Chooser",
                  alive: false,
                  machine: "local",
                  terminal: "fake",
                  terminalSessionId: null,
                  token: "tok-chooser",
                  launch: { executable: "sh" },
                  card: { station: null, agent: null }, asks: [], board: { template: { id: "blank", regions: [] }, proposals: [] },
                  run: {
                    kind: "conversation" as const,
                    keepAlive: false, rest: { kind: "none" as const },
                    program: "peer",
                    sessionFile: "/state/sess-chooser.jsonl",
                    summary: { status: "idle" as const, revision: 0, epoch: 1, pendingRequests: 0 },
                  },
                },
              ],
            }
          : station,
      ),
    }))
    const answer = await host.userVerbs().programs({ id: "sess-chooser" })
    expect(answer.currentProgram).toBe("peer")
    expect(answer.programs.map((row) => row.id)).toEqual(["peer"])
    expect(asked.value).toBe("workers")
    expect(seen).toEqual([{ id: "sess-chooser", programs: ["peer"] }])
    await expect(host.verbsFor("planner").programs({ id: "sess-chooser" })).rejects.toThrow(/own sessions/)
    await runtime.dispose(); await writer.close()
  })

  test("revive works for the user on any station's session", async () => {
    const { writer, host, fake } = await openWorld()
    const { id } = await host.verbsFor("workers").spawn({
      displayName: "X",
      launch: { executable: "sh" },
    })
    fake.living.clear()
    await host.pollOnce()
    await host.userVerbs().revive(id, { then: "continue" })
    expect(sessionsOf(writer, "workers")[0].alive).toBe(true)
    await runtime.dispose(); await writer.close()
  })
})

describe("session lifecycle hooks (§6)", () => {
  type RemovalCall = {
    stationId: string
    reason: "archive" | "delete"
    session: { id: string; displayName: string; subtitle?: string; refs?: SessionRef[]; alive: boolean }
    onBoard: string[]
    killedTerminals: string[]
  }

  const lifecycleWorld = async (options: { clock?: OwnerClock } = {}) => {
    const world = await openWorld(options)
    const removals: RemovalCall[] = []
    const restores: Array<{
      stationId: string
      session: { id: string; displayName: string; subtitle?: string; refs?: SessionRef[] }
      archived: string[]
    }> = []
    const hooks = {
      removals,
      restores,
      declaring: new Set<string>(["workers"]),
      running: new Set<string>(["workers", "planner"]),
      onRemove: undefined as
        | undefined
        | ((call: RemovalCall) => Promise<void> | void),
      onRestore: undefined as undefined | (() => Promise<void> | void),
    }
    world.host.wireHosting(
      hostingPort({
        declaredFacts: (stationId) =>
          hooks.running.has(stationId)
            ? { machine: "local", terminal: "fake" }
            : undefined,
        declaresSessionLifecycle: (stationId) => hooks.declaring.has(stationId),
        runSessionRemoval: async (stationId, event) => {
          const call: RemovalCall = {
            stationId,
            reason: event.reason,
            session: event.session,
            onBoard: world.writer
              .current()
              .stations.flatMap((station) =>
                station.sessions.map((session) => session.id),
              ),
            killedTerminals: [...world.fake.kills],
          }
          removals.push(call)
          await hooks.onRemove?.(call)
        },
        runSessionRestore: async (stationId, session) => {
          restores.push({
            stationId,
            session,
            archived: world.writer
              .current()
              .archived.map((entry) => entry.session.id),
          })
          await hooks.onRestore?.()
        },
      }),
    )
    return { ...world, hooks }
  }

  const spawnOwned = async (
    world: Awaited<ReturnType<typeof lifecycleWorld>>,
    displayName = "Owned",
    stationId = "workers",
    subtitle?: string,
    refs?: SessionRef[],
  ) => {
    const { id } = await world.host.verbsFor(stationId).spawn({
      displayName,
      ...(subtitle === undefined ? {} : { subtitle }),
      ...(refs === undefined ? {} : { refs }),
      launch: { executable: "sh" },
    })
    return id
  }

  test("permanent deletion releases owned resources before dropping the archive", async () => {
    const world = await lifecycleWorld()
    const id = await spawnOwned(world, "Owned", "workers", "Removal detail", [{ kind: "ticket", id: "TEN-1" }])
    await world.host.userVerbs().archive(id)
    world.hooks.onRemove = async (call) => {
      expect(call.reason).toBe("delete")
      expect(world.writer.current().archived.some(entry => entry.session.id === id)).toBe(true)
      await expect(world.host.userVerbs().restore(id)).rejects.toThrow(/being deleted/)
    }
    await world.host.userVerbs().delete(id)
    expect(world.hooks.removals.map(call => call.reason)).toEqual(["archive", "delete"])
    expect(world.hooks.removals.map(call => call.session.subtitle)).toEqual(["Removal detail", "Removal detail"])
    expect(world.hooks.removals.map(call => call.session.refs)).toEqual([[{ kind: "ticket", id: "TEN-1" }], [{ kind: "ticket", id: "TEN-1" }]])
    expect(world.writer.current().archived).toHaveLength(0)
    await runtime.dispose(); await world.writer.close()
  })

  test("deleting a live session stops custody, runs the owner's delete hook once, then drops the record", async () => {
    const world = await lifecycleWorld()
    const id = await spawnOwned(world, "Draft")

    await world.host.userVerbs().delete(id)

    expect(world.hooks.removals.map((call) => call.reason)).toEqual(["delete"])
    const [call] = world.hooks.removals
    expect(call.killedTerminals).toEqual(["fake-1"])
    expect(call.onBoard).toEqual([id])
    expect(sessionsOf(world.writer, "workers")).toEqual([])
    expect(world.writer.current().archived).toEqual([])
    await runtime.dispose(); await world.writer.close()
  })

  test("a live delete whose hook throws leaves the session resting on the board, and a retry goes through", async () => {
    const world = await lifecycleWorld()
    const id = await spawnOwned(world, "Busy clone")
    world.hooks.onRemove = () => { throw new Error("clone busy") }

    await expect(world.host.userVerbs().delete(id)).rejects.toThrow(
      `The station "workers" could not release "${id}" before the delete: clone busy`,
    )
    expect(sessionsOf(world.writer, "workers").map((session) => [session.id, session.alive])).toEqual([[id, false]])

    world.hooks.onRemove = undefined
    await world.host.userVerbs().delete(id)
    expect(sessionsOf(world.writer, "workers")).toEqual([])
    expect(world.writer.current().archived).toEqual([])
    await runtime.dispose(); await world.writer.close()
  })

  test("clear all retains archives when owned resource deletion fails, then retries", async () => {
    const world = await lifecycleWorld()
    const first = await spawnOwned(world, "First")
    const second = await spawnOwned(world, "Second")
    await world.host.userVerbs().archive(first)
    await world.host.userVerbs().archive(second)
    world.hooks.onRemove = () => { throw new Error("clone busy") }
    await expect(world.host.userVerbs().deleteArchived()).resolves.toEqual({
      deleted: 0,
      alreadyDeleting: 0,
      refused: [
        { id: first, title: "First", reason: `The station "workers" could not release it before the delete: clone busy` },
        { id: second, title: "Second", reason: `The station "workers" could not release it before the delete: clone busy` },
      ],
    })
    expect(world.writer.current().archived).toHaveLength(2)
    world.hooks.onRemove = undefined
    await expect(world.host.userVerbs().deleteArchived()).resolves.toEqual({ deleted: 2, alreadyDeleting: 0, refused: [] })
    expect(world.hooks.removals.filter(call => call.reason === "delete").map(call => call.session.id)).toEqual([first, second, first, second])
    await runtime.dispose(); await world.writer.close()
  })

  test("clear all deletes everything it can: a session already being deleted is on its way out, and a refusal is named with its reason", async () => {
    const world = await lifecycleWorld()
    const deletable = await spawnOwned(world, "Deletable")
    const leaving = await spawnOwned(world, "Leaving")
    const busy = await spawnOwned(world, "Busy")
    for (const id of [deletable, leaving, busy]) await world.host.userVerbs().archive(id)
    let entered!: () => void
    const inside = new Promise<void>((resolve) => { entered = resolve })
    let finish!: () => void
    const held = new Promise<void>((resolve) => { finish = resolve })
    world.hooks.onRemove = async (call) => {
      if (call.reason !== "delete") return
      if (call.session.id === busy) throw new Error("clone busy")
      if (call.session.id === leaving) {
        entered()
        await held
      }
    }
    const single = world.host.userVerbs().delete(leaving)
    await inside

    await expect(world.host.userVerbs().deleteArchived()).resolves.toEqual({
      deleted: 1,
      alreadyDeleting: 1,
      refused: [
        { id: busy, title: "Busy", reason: `The station "workers" could not release it before the delete: clone busy` },
      ],
    })
    expect(world.writer.current().archived.map((entry) => entry.session.id)).toEqual([leaving, busy])
    finish()
    await single
    expect(world.writer.current().archived.map((entry) => entry.session.id)).toEqual([busy])
    await runtime.dispose(); await world.writer.close()
  })

  test("a clear whose hook outruns its sixty seconds names that session and leaves it deletable by the next clear", async () => {
    const scheduled: Array<{ callback: () => void; delayMs: number }> = []
    const world = await lifecycleWorld({
      clock: { now: () => 0, ...{
        setTimeout: (callback: () => void, delayMs: number) => {
          const entry = { callback, delayMs }
          scheduled.push(entry)
          return entry
        },
        clearTimeout: () => {},
      } },
    })
    const hung = await spawnOwned(world, "Hung")
    const quick = await spawnOwned(world, "Quick")
    await world.host.userVerbs().archive(hung)
    await world.host.userVerbs().archive(quick)
    let entered!: () => void
    const inside = new Promise<void>((resolve) => { entered = resolve })
    world.hooks.onRemove = (call) => {
      if (call.session.id !== hung) return
      entered()
      return new Promise<void>(() => {})
    }

    const armedBefore = scheduled.length
    const clear = world.host.userVerbs().deleteArchived()
    await inside
    const bound = scheduled.slice(armedBefore).find((entry) => entry.delayMs === 60_000)
    expect(bound).toBeDefined()
    bound!.callback()

    await expect(clear).resolves.toEqual({
      deleted: 1,
      alreadyDeleting: 0,
      refused: [
        { id: hung, title: "Hung", reason: `The station "workers" could not release it before the delete: the hook did not answer within 60 seconds` },
      ],
    })
    world.hooks.onRemove = undefined
    await expect(world.host.userVerbs().deleteArchived()).resolves.toEqual({ deleted: 1, alreadyDeleting: 0, refused: [] })
    expect(world.writer.current().archived).toEqual([])
    await runtime.dispose(); await world.writer.close()
  })

  test("spawn records the owner only when the spawning station declares the section", async () => {
    const world = await lifecycleWorld()
    const owned = await spawnOwned(world)
    const { id: plain } = await world.host.verbsFor("planner").spawn({
      displayName: "Plain",
      launch: { executable: "sh" },
    })

    expect(
      sessionsOf(world.writer, "workers").find((session) => session.id === owned)
        ?.lifecycleOwner,
    ).toEqual({ stationId: "workers" })
    expect(
      Object.hasOwn(
        sessionsOf(world.writer, "planner").find(
          (session) => session.id === plain,
        )!,
        "lifecycleOwner",
      ),
    ).toBe(false)
    await runtime.dispose(); await world.writer.close()
  })

  test("a session with no owner archives and restores exactly as it always did", async () => {
    const world = await lifecycleWorld()
    const { id } = await world.host.verbsFor("planner").spawn({
      displayName: "Plain",
      launch: { executable: "sh" },
    })

    await world.host.userVerbs().archive(id)
    await world.host.userVerbs().restore(id)

    expect(world.hooks.removals).toEqual([])
    expect(world.hooks.restores).toEqual([])
    await runtime.dispose(); await world.writer.close()
  })

  test("archive stops custody, runs the owner's remove hook, then commits the disposition", async () => {
    const world = await lifecycleWorld()
    const id = await spawnOwned(world, "Clone holder")

    await world.host.userVerbs().archive(id)

    expect(world.hooks.removals).toHaveLength(1)
    const [call] = world.hooks.removals
    expect(call.stationId).toBe("workers")
    expect(call.reason).toBe("archive")
    expect(call.session).toEqual({
      id,
      displayName: "Clone holder",
      alive: true,
    })
    expect(call.killedTerminals).toEqual(["fake-1"])
    expect(call.onBoard).toEqual([id])
    expect(sessionsOf(world.writer, "workers")).toEqual([])
    expect(world.writer.current().archived.map((entry) => entry.session.id)).toEqual([
      id,
    ])
    await runtime.dispose(); await world.writer.close()
  })

  test("a hook that throws refuses the verb, leaves the session resting, and lets a retry through", async () => {
    const world = await lifecycleWorld()
    const id = await spawnOwned(world, "Stubborn")
    world.hooks.onRemove = () => {
      throw new Error("the clone is still checked out")
    }

    await expect(world.host.userVerbs().archive(id)).rejects.toThrow(
      `The station "workers" could not release "${id}" before the archive: the clone is still checked out`,
    )

    const [resting] = sessionsOf(world.writer, "workers")
    expect(resting.id).toBe(id)
    expect(resting.alive).toBe(false)
    expect(world.writer.current().archived).toEqual([])

    world.hooks.onRemove = undefined
    await world.host.userVerbs().archive(id)
    expect(world.writer.current().archived.map((entry) => entry.session.id)).toEqual([
      id,
    ])
    expect(world.hooks.removals).toHaveLength(2)
    await runtime.dispose(); await world.writer.close()
  })

  test("a hook that outruns its sixty seconds refuses the verb", async () => {
    const scheduled: Array<{ callback: () => void; delayMs: number }> = []
    const world = await lifecycleWorld({
      clock: { now: () => 0, ...{
        setTimeout: (callback: () => void, delayMs: number) => {
          const entry = { callback, delayMs }
          scheduled.push(entry)
          return entry
        },
        clearTimeout: () => {},
      } },
    })
    const id = await spawnOwned(world, "Hung")
    let entered!: () => void
    const running = new Promise<void>((resolve) => {
      entered = resolve
    })
    world.hooks.onRemove = () => {
      entered()
      return new Promise<void>(() => {})
    }

    const archive = world.host.userVerbs().archive(id)
    await running
    const bound = scheduled.find((entry) => entry.delayMs === 60_000)
    expect(bound).toBeDefined()
    bound!.callback()

    await expect(archive).rejects.toThrow(
      `The station "workers" could not release "${id}" before the archive: the hook did not answer within 60 seconds`,
    )
    expect(sessionsOf(world.writer, "workers")[0].alive).toBe(false)
    await runtime.dispose(); await world.writer.close()
  })

  test("a session whose owner is not running cannot be archived until it returns", async () => {
    const world = await lifecycleWorld()
    const id = await spawnOwned(world, "Orphaned")
    world.hooks.running.delete("workers")

    await expect(world.host.userVerbs().archive(id)).rejects.toThrow(
      `The session "${id}" is owned by "workers", which is not running; it can be archived once that station returns.`,
    )
    expect(world.hooks.removals).toEqual([])
    expect(sessionsOf(world.writer, "workers").map((session) => session.id)).toEqual([
      id,
    ])

    world.hooks.running.add("workers")
    await world.host.userVerbs().archive(id)
    expect(world.hooks.removals).toHaveLength(1)
    await runtime.dispose(); await world.writer.close()
  })

  test("restore runs the owner's restore hook before the archived record returns", async () => {
    const world = await lifecycleWorld()
    const id = await spawnOwned(world, "Returning", "workers", "Restore detail", [{ kind: "ticket", id: "TEN-1" }])
    await world.host.userVerbs().archive(id)

    await world.host.userVerbs().restore(id)

    expect(world.hooks.restores).toHaveLength(1)
    const [call] = world.hooks.restores
    expect(call.stationId).toBe("workers")
    expect(call.session).toEqual({ id, displayName: "Returning", subtitle: "Restore detail", refs: [{ kind: "ticket", id: "TEN-1" }] })
    expect(call.archived).toEqual([id])
    expect(sessionsOf(world.writer, "workers").map((session) => session.id)).toEqual([
      id,
    ])
    await runtime.dispose(); await world.writer.close()
  })

  test("a restore holds the record it is provisioning: a delete and a clear wait", async () => {
    const world = await lifecycleWorld()
    const id = await spawnOwned(world, "Returning")
    await world.host.userVerbs().archive(id)
    const refusals: string[] = []
    let clear: Awaited<ReturnType<ReturnType<typeof world.host.userVerbs>["deleteArchived"]>> | undefined
    world.hooks.onRestore = async () => {
      await world.host
        .userVerbs()
        .delete(id)
        .catch((error: unknown) => refusals.push((error as Error).message))
      clear = await world.host.userVerbs().deleteArchived()
    }

    await world.host.userVerbs().restore(id)

    expect(refusals).toEqual([
      `The session "${id}" is being restored; it can be deleted once that finishes.`,
    ])
    expect(clear).toEqual({
      deleted: 0,
      alreadyDeleting: 0,
      refused: [{ id, title: "Returning", reason: "It is being restored; it can be deleted once that finishes." }],
    })
    expect(sessionsOf(world.writer, "workers").map((session) => session.id)).toEqual([id])
    await world.host.userVerbs().delete(id)
    expect(sessionsOf(world.writer, "workers")).toEqual([])
    await runtime.dispose(); await world.writer.close()
  })

  test("a second restore refused mid-hook leaves the first restore's hold standing", async () => {
    const world = await lifecycleWorld()
    const id = await spawnOwned(world, "Returning")
    await world.host.userVerbs().archive(id)
    const refusals: string[] = []
    let entered = false
    world.hooks.onRestore = async () => {
      if (entered) return
      entered = true
      await world.host
        .userVerbs()
        .restore(id)
        .catch((error: unknown) => refusals.push((error as Error).message))
      await world.host
        .userVerbs()
        .delete(id)
        .catch((error: unknown) => refusals.push((error as Error).message))
    }

    await world.host.userVerbs().restore(id)

    expect(refusals).toEqual([
      `The session "${id}" is already inside "workers"'s lifecycle hook; that hook must finish first.`,
      `The session "${id}" is being restored; it can be deleted once that finishes.`,
    ])
    expect(sessionsOf(world.writer, "workers").map((session) => session.id)).toEqual([id])
    expect(world.writer.current().archived).toEqual([])
    await runtime.dispose(); await world.writer.close()
  })

  test("a restore hook that fails leaves the record archived", async () => {
    const world = await lifecycleWorld()
    const id = await spawnOwned(world, "Stuck")
    await world.host.userVerbs().archive(id)
    world.hooks.onRestore = () => {
      throw new Error("the clone directory is gone")
    }

    await expect(world.host.userVerbs().restore(id)).rejects.toThrow(
      `The station "workers" could not prepare "${id}" for its restore: the clone directory is gone`,
    )
    expect(world.writer.current().archived.map((entry) => entry.session.id)).toEqual([
      id,
    ])
    expect(sessionsOf(world.writer, "workers")).toEqual([])
    await runtime.dispose(); await world.writer.close()
  })

  test("reprovisioning a session on the board runs its owner's restore hook once, with the session's identity", async () => {
    const world = await lifecycleWorld()
    const id = await spawnOwned(world, "Reclaimed", "workers", "kept on the board", [{ kind: "ticket", id: "TEN-2" }])

    await world.host.reprovisionLaunch(id)

    expect(world.hooks.restores).toEqual([{
      stationId: "workers",
      session: { id, displayName: "Reclaimed", subtitle: "kept on the board", refs: [{ kind: "ticket", id: "TEN-2" }] },
      archived: [],
    }])
    expect(sessionsOf(world.writer, "workers").map((session) => session.id)).toEqual([id])
    await runtime.dispose(); await world.writer.close()
  })

  test("reprovisioning a session with no owner asks nobody", async () => {
    const world = await lifecycleWorld()
    const { id } = await world.host.verbsFor("planner").spawn({ displayName: "Plain", launch: { executable: "sh" } })

    await world.host.reprovisionLaunch(id)

    expect(world.hooks.restores).toEqual([])
    await runtime.dispose(); await world.writer.close()
  })

  test("reprovisioning fails naming why when the owner's restore hook throws or the owner is not running", async () => {
    const world = await lifecycleWorld()
    const id = await spawnOwned(world, "Stuck")
    world.hooks.onRestore = () => {
      throw new Error("the clone could not be fetched")
    }

    await expect(world.host.reprovisionLaunch(id)).rejects.toThrow(
      `The station "workers" could not prepare "${id}" for its restore: the clone could not be fetched`,
    )
    world.hooks.running.delete("workers")
    await expect(world.host.reprovisionLaunch(id)).rejects.toThrow(
      `The session "${id}" is owned by "workers", which is not running; it can be restored once that station returns.`,
    )
    expect(world.hooks.restores).toHaveLength(1)
    await runtime.dispose(); await world.writer.close()
  })

  test("a move to a station that declares no lifecycle keeps the owner, so the original station still cleans up", async () => {
    const world = await lifecycleWorld()
    const id = await spawnOwned(world, "Traveller")

    await world.host.userVerbs().move(id, "planner")

    expect(
      sessionsOf(world.writer, "planner")[0]?.lifecycleOwner,
    ).toEqual({ stationId: "workers" })

    await world.host.userVerbs().archive(id)

    expect(world.hooks.removals.map((call) => call.stationId)).toEqual([
      "workers",
    ])
    expect(
      world.writer.current().archived[0]?.session.lifecycleOwner,
    ).toEqual({ stationId: "workers" })
    await runtime.dispose(); await world.writer.close()
  })

  test("a move to a station that declares the lifecycle hands it the session: it becomes the owner, and its hooks archive, restore and delete", async () => {
    const world = await lifecycleWorld()
    world.hooks.declaring.add("planner")
    const id = await spawnOwned(world, "Handed over")

    await world.host.userVerbs().move(id, "planner")

    expect(sessionsOf(world.writer, "planner")[0]?.lifecycleOwner).toEqual({ stationId: "planner" })
    await world.host.userVerbs().archive(id)
    await world.host.userVerbs().restore(id)
    await world.host.userVerbs().archive(id)
    await world.host.userVerbs().delete(id)
    expect(world.hooks.removals.map((call) => `${call.stationId}:${call.reason}`)).toEqual(["planner:archive", "planner:archive", "planner:delete"])
    expect(world.hooks.restores.map((call) => call.stationId)).toEqual(["planner"])
    await runtime.dispose(); await world.writer.close()
  })

  test("a session that moved while its owner stayed behind is the declaring station's it stands in: that station's hooks release it, archived or live", async () => {
    const world = await lifecycleWorld()
    const live = await spawnOwned(world, "Moved early")
    const archived = await spawnOwned(world, "Archived early")
    await world.host.userVerbs().move(live, "planner")
    await world.host.userVerbs().move(archived, "planner")
    expect(sessionsOf(world.writer, "planner").map((session) => session.lifecycleOwner)).toEqual([{ stationId: "workers" }, { stationId: "workers" }])
    world.hooks.declaring.add("planner")

    await world.host.userVerbs().archive(live)
    await world.host.userVerbs().deleteArchived()
    expect(world.hooks.removals.map((call) => `${call.stationId}:${call.reason}:${call.session.id === live ? "live" : "other"}`)).toEqual(["planner:archive:live", "planner:delete:live"])
    await world.host.userVerbs().archive(archived)
    await world.host.userVerbs().restore(archived)
    expect(world.hooks.restores.map((call) => call.stationId)).toEqual(["planner"])
    await runtime.dispose(); await world.writer.close()
  })

  test("a move cannot win while the owner is releasing the session", async () => {
    const world = await lifecycleWorld()
    const id = await spawnOwned(world, "Contested")
    let entered!: () => void
    const running = new Promise<void>((resolve) => {
      entered = resolve
    })
    let release!: () => void
    const held = new Promise<void>((resolve) => {
      release = resolve
    })
    world.hooks.onRemove = async () => {
      entered()
      await held
    }

    const archive = world.host.verbsFor("workers").archive(id)
    await running
    const moved = await world.host
      .userVerbs()
      .move(id, "planner")
      .then(() => undefined, (error: unknown) => error)
    release()
    await archive

    expect((moved as Error).message).toBe(
      `The session "${id}" is being archived; it can be moved once that finishes.`,
    )
    expect(sessionsOf(world.writer, "planner")).toEqual([])
    expect(world.writer.current().archived.map((entry) => entry.session.id)).toEqual([
      id,
    ])
    await runtime.dispose(); await world.writer.close()
  })

  test("mail sent while a session is being archived waits, and once the archive finishes its sender is told once that it was not delivered", async () => {
    const world = await lifecycleWorld()
    const sender = await spawnOwned(world, "Sender")
    const id = await spawnOwned(world, "Archiving")
    const callsign = world.writer.current().stations.flatMap((station) => station.sessions).find((session) => session.id === id)!.callsign
    let entered!: () => void
    const running = new Promise<void>((resolve) => { entered = resolve })
    let release!: () => void
    const held = new Promise<void>((resolve) => { release = resolve })
    world.hooks.onRemove = async () => {
      entered()
      await held
    }
    const reports = fromHere(world.reports)

    const archive = world.host.verbsFor("workers").archive(id)
    await running
    await world.host.mail.send({ requestId: nextKey(), id, body: "review PR 12", delivery: "queue", when: "now" }, { kind: "agent", sessionId: sender })
    await world.host.mailDelivery.settled()
    release()
    await archive
    await world.host.mailDelivery.settled()

    const notices = (sessionsOf(world.writer, "workers").find((session) => session.id === sender)!.mail?.messages ?? [])
      .filter((message) => message.from.kind === "station" && message.from.stationId === "tend")
    expect(notices).toHaveLength(1)
    expect(notices[0]!.body).toContain(callsign)
    expect(notices[0]!.body).toContain("review PR 12")
    expect(reports.lines.filter(([message]) => message.includes("mail"))).toEqual([])
    await runtime.dispose(); await world.writer.close()
  })

  test("a move already queued when the archive begins refuses at its commit", async () => {
    const world = await lifecycleWorld()
    const id = await spawnOwned(world, "Overtaken")
    const moved = world.host
      .userVerbs()
      .move(id, "planner")
      .then(() => undefined, (error: unknown) => error)
    const archive = world.host.verbsFor("workers").archive(id)

    expect((await moved) instanceof Error).toBe(true)
    expect(((await moved) as Error).message).toBe(
      `The session "${id}" is being archived; it can be moved once that finishes.`,
    )
    await archive
    expect(world.hooks.removals.map((call) => call.stationId)).toEqual([
      "workers",
    ])
    expect(sessionsOf(world.writer, "planner")).toEqual([])
    expect(world.writer.current().archived.map((entry) => entry.session.id)).toEqual([
      id,
    ])
    await runtime.dispose(); await world.writer.close()
  })

  test("a restore whose station left the board never reaches the owner's hook", async () => {
    const world = await lifecycleWorld()
    const id = await spawnOwned(world, "Homeless")
    await world.host.userVerbs().archive(id)
    await world.writer.write((document) => ({
      ...document,
      stations: document.stations.filter((station) => station.id !== "workers"),
    }))

    await expect(world.host.userVerbs().restore(id)).rejects.toThrow(
      `The station "workers" is not on the board; restore after it returns.`,
    )

    expect(world.hooks.restores).toEqual([])
    expect(world.writer.current().archived.map((entry) => entry.session.id)).toEqual([
      id,
    ])
    await runtime.dispose(); await world.writer.close()
  })

  test("a remove hook may archive the other sessions it owns — nested calls take the same one path", async () => {
    const world = await lifecycleWorld()
    const first = await spawnOwned(world, "First")
    const second = await spawnOwned(world, "Second")
    world.hooks.onRemove = async (call) => {
      if (call.session.id !== first) return
      await world.host.verbsFor("workers").archive(second)
    }

    await world.host.userVerbs().archive(first)

    expect(world.hooks.removals.map((call) => call.session.id)).toEqual([
      first,
      second,
    ])
    expect(
      world.writer.current().archived.map((entry) => entry.session.id).sort(),
    ).toEqual([first, second].sort())
    await runtime.dispose(); await world.writer.close()
  })

  test("a hook that archives the very session it is handling is refused, not recursed", async () => {
    const world = await lifecycleWorld()
    const id = await spawnOwned(world, "Ouroboros")
    let nested: unknown
    world.hooks.onRemove = async () => {
      nested = await world.host
        .verbsFor("workers")
        .archive(id)
        .then(() => undefined)
        .catch((error: unknown) => error)
    }

    await world.host.userVerbs().archive(id)

    expect((nested as Error).message).toBe(
      `The session "${id}" is already inside "workers"'s lifecycle hook; that hook must finish first.`,
    )
    expect(world.hooks.removals).toHaveLength(1)
    expect(world.writer.current().archived.map((entry) => entry.session.id)).toEqual([
      id,
    ])
    await runtime.dispose(); await world.writer.close()
  })
})

 test("identical card draws skip persistence after checking caller ownership", async () => {
  const { writer, host } = await openWorld()
  try {
    const verbs = host.verbsFor("workers")
    const { id } = await verbs.spawn({ displayName: "Paint", launch: { executable: "sh" } })
    await verbs.draw(id, { done: false, rows: [1, 2] })
    const committed = writer.current()
    await verbs.draw(id, { rows: [1, 2], done: false })
    expect(writer.current()).toBe(committed)
    await expect(host.verbsFor("planner").draw(id, { rows: [1, 2], done: false })).rejects.toThrow()
    expect(writer.current()).toBe(committed)
  } finally { await host.stop(); await runtime.dispose(); await writer.close() }
})


describe("daemon-owned session polling", () => {
  test("root shutdown cancels the first poll and repeated starts share one timer", async () => {
    const owner = createDaemonRuntime()
    const directory = await mkdtemp(join(tmpdir(), "tend-poll-owner-"))
    const writer = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: owner.scope("writer"), stateDirectory: directory })
    await writer.write(document => ({ ...document, stations: [{ ...bareStation("workers"), sessions: [{
      id: "worker", callsign: "called-worker", identityRevision: 0, displayName: "Worker", alive: true, machine: "local", terminal: "held",
      terminalSessionId: "live", token: "worker-token", launch: { executable: "sh" },
      card: { station: null, agent: null }, asks: [], board: { template: { id: "blank", regions: [] }, proposals: [] },
    }] }] }))
    let reenterStop = () => {}
    let reentrantStop: Promise<void> | undefined
    const scheduled: Array<{ callback: () => void; delay: number; cleared: boolean }> = []
    const host = sessionHost({
      scope: owner.scope("services"), writer, socketPath: "/tmp/poll-owner.sock",
      clock: { now: () => 0, ...{
        setTimeout: (callback, delay) => {
          const timer = { callback, delay, cleared: false }; scheduled.push(timer); return timer
        },
        clearTimeout: (timer) => {
          if (timer) (timer as typeof scheduled[number]).cleared = true
          reenterStop()
        },
      } },
    })
    reenterStop = () => { reentrantStop ??= host.stop() }
    const parked = host.mail.await({ session: { id: "worker", until: "gone" } }, { kind: "user" })
    const waitFailure = parked.catch(error => error)
    try {
      host.startPolling()
      host.startPolling()
      expect(scheduled.filter(timer => timer.delay === 2_000)).toHaveLength(1)
      const disposing = owner.dispose()
      expect(host.mail.parkedWaiters()).toBe(0)
      expect(reentrantStop).toBe(host.stop())
      expect(await waitFailure).toMatchObject({ message: "The Tend daemon is stopping; this wait ended without an answer." })
      await disposing
      expect(scheduled.filter(timer => timer.delay === 2_000).every(timer => timer.cleared)).toBe(true)
      const count = scheduled.length
      host.startPolling()
      scheduled.find(timer => timer.delay === 2_000)!.callback()
      expect(scheduled).toHaveLength(count)
      await expect(host.verbsFor("workers").spawn({ displayName: "Late", launch: { executable: "sh" } })).rejects.toThrow()
    } finally { await host.stop(); await owner.dispose(); await writer.close() }
  })

  test("root shutdown joins the accepted alive result and its state commit", async () => {
    const owner = createDaemonRuntime()
    const directory = await mkdtemp(join(tmpdir(), "tend-poll-commit-"))
    const writer = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: owner.scope("writer"), stateDirectory: directory })
    await writer.write(document => ({ ...document, stations: [bareStation("workers")] }))
    const alive = Promise.withResolvers<boolean>()
    const enteredAlive = Promise.withResolvers<void>()
    const enteredCommit = Promise.withResolvers<void>()
    const commit = Promise.withResolvers<void>()
    const pendingResult = Promise.withResolvers<string>()
    const enteredSpawn = Promise.withResolvers<void>()
    let retired = false
    let holdWrites = false
    let poll: (() => void) | undefined
    const host = sessionHost({
      scope: owner.scope("services"), socketPath: "/tmp/poll-commit.sock",
      writer: {
        ...writer,
        write: async (update, beforePublish) => {
          if (holdWrites) { enteredCommit.resolve(); await commit.promise }
          return writer.write(update, beforePublish)
        },
      },
      clock: { now: () => 0, ...{
        setTimeout: (callback, delay) => { if (delay === 2_000) poll = callback; return undefined },
        clearTimeout: () => {},
      } },
    })
    host.registerAdapter("workers", {
      id: "held",
      spawn: () => {
        enteredSpawn.resolve()
        return { result: pendingResult.promise, retire: async () => { retired = true; pendingResult.reject(new Error("retired")) } }
      },
      kill: async () => {},
      attach: () => ({ argv: ["held"] }),
      alive: () => { if (!holdWrites) return Promise.resolve(true); enteredAlive.resolve(); return alive.promise },
    })
    try {
      await writer.write(document => ({ ...document, stations: [{ ...bareStation("workers"), sessions: [{
        id: "worker", callsign: "called-worker", identityRevision: 0, displayName: "Worker", alive: true, machine: "local", terminal: "held",
        terminalSessionId: "live", token: "worker-token", launch: { executable: "sh" },
        card: { station: null, agent: null }, asks: [], board: { template: { id: "blank", regions: [] }, proposals: [] },
      }] }] }))
      const spawning = host.verbsFor("workers").spawn({ displayName: "Pending", launch: { executable: "sh" } })
      const spawnFailure = spawning.catch(error => error)
      await enteredSpawn.promise
      holdWrites = true
      host.startPolling(); poll!()
      await enteredAlive.promise
      let disposed = false
      const disposing = owner.dispose().then(() => { disposed = true })
      await Bun.sleep(0)
      expect(disposed).toBe(false)
      expect(retired).toBe(false)
      alive.resolve(false)
      await enteredCommit.promise
      await Bun.sleep(0)
      expect(disposed).toBe(false)
      expect(retired).toBe(false)
      commit.resolve()
      await disposing
      expect(retired).toBe(true)
      expect(await spawnFailure).toBeInstanceOf(Error)
      expect(sessionsOf(writer, "workers")[0].alive).toBe(false)
    } finally { alive.resolve(false); commit.resolve(); await host.stop(); await owner.dispose(); await writer.close() }
  })

  test.each(["accept", "refuse"] as const)("root shutdown preserves a spawn's held durable %s decision", async decision => {
    const owner = createDaemonRuntime()
    const directory = await mkdtemp(join(tmpdir(), "tend-spawn-commit-"))
    const writer = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: owner.scope("writer"), stateDirectory: directory })
    await writer.write(document => ({ ...document, stations: [bareStation("workers")] }))
    const entered = Promise.withResolvers<void>()
    const publication = Promise.withResolvers<void>()
    const fake = fakeTerminal("held-publication")
    const host = sessionHost({
      scope: owner.scope("services"), socketPath: "/tmp/spawn-commit.sock",
      writer: {
        ...writer,
        write: async (update, beforePublish) => {
          if (beforePublish !== undefined) { entered.resolve(); await publication.promise }
          return writer.write(update, beforePublish)
        },
      },
    })
    host.registerAdapter("workers", fake.terminal)
    try {
      const spawning = host.verbsFor("workers").spawn({ displayName: "Held", launch: { executable: "sh" } })
      const outcome = spawning.then(value => value, error => error)
      await entered.promise
      const token = fake.spawns[0].env!.TEND_SESSION_TOKEN!
      let disposed = false
      const disposing = owner.dispose().then(() => { disposed = true })
      await Bun.sleep(0)
      expect(disposed).toBe(false)
      expect(fake.living.size).toBe(1)
      expect(host.resolveStartingAgent(token)).toBeDefined()
      expect(host.resolveAgent(token)).toBeUndefined()
      if (decision === "refuse") await writer.write(document => ({ ...document, stations: [] }))
      publication.resolve()
      const result = await outcome
      await disposing
      expect(host.resolveStartingAgent(token)).toBeUndefined()
      if (decision === "accept") {
        expect(result).toEqual({ id: sessionsOf(writer, "workers")[0].id })
        expect(fake.living.size).toBe(1)
        expect(fake.kills).toEqual([])
        expect(host.resolveAgent(token)).toBeDefined()
      } else {
        expect(result).toEqual(expect.objectContaining({ message: 'The station "workers" left the board mid-spawn.' }))
        expect(fake.living.size).toBe(0)
        expect(fake.kills).toHaveLength(1)
        expect(host.resolveAgent(token)).toBeUndefined()
      }
    } finally { publication.resolve(); await host.stop(); await owner.dispose(); await writer.close() }
  })
})

describe("a program switch through sessions.configure", () => {
  const conversationSession = (id: string) => ({
    id,
    callsign: `called-${id}`,
    identityRevision: 0,
    displayName: "Switchable",
    alive: true,
    machine: "local",
    terminal: "fake",
    terminalSessionId: null,
    token: "tok-switch",
    launch: { executable: "sh" },
    card: { station: null, agent: null }, asks: [], board: { template: { id: "blank", regions: [] }, proposals: [] },
    run: {
      kind: "conversation" as const,
      keepAlive: false, rest: { kind: "none" as const },
      program: "fake-a",
      sessionFile: `/state/${id}.jsonl`,
      summary: { status: "idle" as const, revision: 0, epoch: 1, pendingRequests: 0 },
    },
  })

  const switchWorld = async () => {
    const { writer, host } = await openWorld()
    const programA: AgentProgram = { id: "fake-a", effort: { kind: "none" }, command: () => ({ executable: "pi", args: [] as string[] }), transport: piTransport() }
    const programB: AgentProgram = { id: "fake-b", effort: { kind: "none" }, command: () => ({ executable: "pi", args: [] as string[] }), transport: piTransport() }
    const switched: Array<{ id: string; program: string; targetModel?: string }> = []
    host.wireHosting(
      hostingPort({
        declaredFacts: () => ({ machine: "local", terminal: "fake" }),
        agentProgram: () => programA,
        agentPrograms: () => [programA, programB],
      }),
    )
    host.wireConversations({
      switchProgram: async (id: string, program: { id: string }, options: { guard?: (record: unknown, ownerStationId: string) => void; targetModel?: { value: string } }) => {
        switched.push({ id, program: program.id, ...(options.targetModel === undefined ? {} : { targetModel: options.targetModel.value }) })
        const record = writer.current().stations.find((station) => station.id === "planner")!.sessions.find((session) => session.id === id)
        options.guard?.(record, "planner")
      },
    } as never)
    await writer.write((document) => ({
      ...document,
      stations: document.stations.map((station) =>
        station.id === "planner" ? { ...station, sessions: [conversationSession("sess-switch")] } : station,
      ),
    }))
    return { writer, host, switched }
  }

  test("the catalog resolves the requested id and one guarded switch is delegated", async () => {
    const { writer, host, switched } = await switchWorld()
    await host.userVerbs().configure({ id: "sess-switch", setting: "program", value: "fake-b" })
    expect(switched).toEqual([{ id: "sess-switch", program: "fake-b" }])
    await runtime.dispose(); await writer.close()
  })

  test("a model or program the person picks is theirs; one a station sets is the station's", async () => {
    const { writer, host } = await switchWorld()
    const chosen: unknown[] = []
    host.wireConversations({
      configure: async (_id: string, change: { setting: string }, options: { by?: string }) => { chosen.push([change.setting, options.by]) },
      switchProgram: async (_id: string, _program: unknown, options: { by?: string }) => { chosen.push(["program", options.by]) },
    } as never)
    await host.userVerbs().configure({ id: "sess-switch", setting: "model", value: "fake-2" })
    await host.verbsFor("planner").configure({ id: "sess-switch", setting: "model", value: "fake-2" })
    await host.userVerbs().configure({ id: "sess-switch", setting: "program", value: "fake-b" })
    await host.verbsFor("planner").configure({ id: "sess-switch", setting: "program", value: "fake-b" })
    expect(chosen).toEqual([["model", "person"], ["model", "station"], ["program", "person"], ["program", "station"]])
    await runtime.dispose(); await writer.close()
  })

  test("a continuation admits new work through the input revision without creating a prompt", async () => {
    const { writer, host } = await switchWorld()
    const changes: unknown[] = []
    host.wireConversations({ configure: async (id: string, change: unknown) => { changes.push({ id, change }) } } as never)
    const record = () => writer.current().stations.find(station => station.id === "planner")!.sessions[0]!
    await expect(host.verbsFor("another").configure({ id: "sess-switch", setting: "continue", value: null })).rejects.toThrow(/own sessions/)
    expect(record().inputRevision ?? 0).toBe(0)
    await host.userVerbs().configure({ id: "sess-switch", setting: "continue", value: null })
    expect(record().inputRevision).toBe(1)
    expect(changes).toEqual([{ id: "sess-switch", change: { setting: "continue", value: null } }])
    const run = record().run
    expect(run?.kind === "conversation" ? run.draft : undefined).toBeUndefined()
    await runtime.dispose(); await writer.close()
  })

  test("one authorized configure invocation carries the target model with the program; malformed pairs refuse before delegation", async () => {
    const { writer, host, switched } = await switchWorld()
    await expect(host.verbsFor("another").configure({ id: "sess-switch", setting: "program", value: "fake-b", targetModel: { value: "fake-2" } })).rejects.toThrow(/own sessions/)
    await expect(host.userVerbs().configure({ id: "sess-switch", setting: "model", value: "fake-2", targetModel: { value: "fake-2" } })).rejects.toThrow(/only a program switch/)
    await expect(host.userVerbs().configure({ id: "sess-switch", setting: "program", value: "fake-b", targetModel: { value: "" } })).rejects.toThrow(/one exact model value/)
    await expect(host.userVerbs().configure({ id: "sess-switch", setting: "program", value: "fake-a", targetModel: { value: "fake-2" } })).rejects.toThrow(/already runs that program/)
    expect(switched).toEqual([])
    await host.userVerbs().configure({ id: "sess-switch", setting: "program", value: "fake-b", targetModel: { value: "fake-2" } })
    expect(switched).toEqual([{ id: "sess-switch", program: "fake-b", targetModel: "fake-2" }])
    await writer.write(document => ({ ...document, stations: document.stations.map(station => ({ ...station, sessions: station.sessions.map(session => session.id === "sess-switch"
      ? mapConversationRun(session, run => ({ ...run, program: "fake-b", configured: { model: { modelId: "fake-2" } } }))
      : session) })) }))
    await host.userVerbs().configure({ id: "sess-switch", setting: "program", value: "fake-b", targetModel: { value: "fake-2" } })
    expect(switched).toHaveLength(1)
    await runtime.dispose(); await writer.close()
  })

  test("an id the station does not offer refuses before any delegate, and another station's session refuses", async () => {
    const { writer, host, switched } = await switchWorld()
    await expect(
      host.userVerbs().configure({ id: "sess-switch", setting: "program", value: "nope" }),
    ).rejects.toThrow(/does not offer a program/)
    expect(switched).toEqual([])
    await expect(
      host.userVerbs().configure({ id: "sess-switch", setting: "program", value: "" }),
    ).rejects.toThrow(/names the id of one program/)
    expect(switched).toEqual([])
    await runtime.dispose(); await writer.close()
  })

  test("the single configured program remains the catalog when no list is declared", async () => {
    const { writer, host } = await openWorld()
    const programA: AgentProgram = { id: "fake-a", effort: { kind: "none" }, command: () => ({ executable: "pi", args: [] as string[] }), transport: piTransport() }
    const switched: string[] = []
    host.wireHosting(
      hostingPort({
        declaredFacts: () => ({ machine: "local", terminal: "fake" }),
        agentProgram: () => programA,
      }),
    )
    host.wireConversations({
      switchProgram: async (_id: string, program: { id: string }) => { switched.push(program.id) },
    } as never)
    await writer.write((document) => ({
      ...document,
      stations: document.stations.map((station) =>
        station.id === "planner" ? { ...station, sessions: [conversationSession("sess-switch")] } : station,
      ),
    }))
    await expect(
      host.userVerbs().configure({ id: "sess-switch", setting: "program", value: "fake-b" }),
    ).rejects.toThrow(/does not offer a program/)
    await host.userVerbs().configure({ id: "sess-switch", setting: "program", value: "fake-a" })
    expect(switched).toEqual(["fake-a"])
    await runtime.dispose(); await writer.close()
  })
})

removeTemporaryDirectoriesAfterAll(async () => {
  await Promise.all(createdTemporaryDirectories.splice(0).map((directory) => removeTemporaryDirectory(directory, { recursive: true, force: true })))
})

const capabilityHosting = () => hostingPort({
  declaredFacts: () => ({ machine: "local", terminal: "fake" }),
  sessionCapabilityGeneration: () => "workers-activation",
  runSessionCapabilities: async () => [],
  runSessionMailPolicy: async () => "base",
})

const markStopped = (writer: StateWriter, id: string) => writer.write(document => ({ ...document, stations: document.stations.map(station =>
  ({ ...station, sessions: station.sessions.map(session => session.id === id ? { ...session, alive: false } : session) })) }))

test("a session whose record says stopped while its terminal still runs is re-observed and declared", async () => {
  const { host, writer } = await openWorld({ grants: true })
  const session = await host.verbsFor("workers").spawn({ displayName: "Still running", launch: { executable: "sh" } })
  host.wireHosting(capabilityHosting())
  await markStopped(writer, session.id)
  expect(await host.ensureAgentCapabilities(session.id, "workers")).toBe("base")
  expect(sessionsOf(writer, "workers")[0]?.alive).toBe(true)
})

test("a session whose terminal is gone is refused as not running, not as an unreachable credential", async () => {
  const { host, writer, fake } = await openWorld({ grants: true })
  const session = await host.verbsFor("workers").spawn({ displayName: "Gone", launch: { executable: "sh" } })
  host.wireHosting(capabilityHosting())
  fake.living.clear()
  await markStopped(writer, session.id)
  const refusal = await host.ensureAgentCapabilities(session.id, "workers").catch((error: unknown) => error)
  expect(refusal).toBeInstanceOf(SessionNotRunning)
  expect((refusal as Error).message).toBe(`The session "${session.id}" is not running on this daemon (its record says it stopped); revive it.`)
  expect(sessionsOf(writer, "workers")[0]?.alive).toBe(false)
})

test("a session declared by a station that does not hold it is refused with the station sentence", async () => {
  const { host } = await openWorld({ grants: true })
  const session = await host.verbsFor("workers").spawn({ displayName: "Elsewhere", launch: { executable: "sh" } })
  host.wireHosting(capabilityHosting())
  await expect(host.ensureAgentCapabilities(session.id, "planner")).rejects.toThrow(
    `The session "${session.id}" is registered in station "workers", not "planner".`)
})

const movingHosting = (policies: string[] = []) => hostingPort({
  declaredFacts: (stationId) => stationId === "workers" || stationId === "planner" ? { machine: "local", terminal: "fake" } : undefined,
  sessionCapabilityGeneration: (stationId) => `${stationId}-activation`,
  runSessionCapabilities: async () => [],
  runSessionMailPolicy: async (stationId) => { policies.push(stationId); return stationId === "workers" ? "granted" : "base" },
})

test("a session moved to another station declares its capabilities with its new holder when it still calls with its old one", async () => {
  const { host } = await openWorld({ grants: true })
  const session = await host.verbsFor("workers").spawn({ displayName: "Moved", launch: { executable: "sh" } })
  const policies: string[] = []
  host.wireHosting(movingHosting(policies))
  await host.userVerbs().move(session.id, "planner")
  expect(await host.ensureAgentCapabilities(session.id, "workers")).toBe("base")
  expect(policies).toEqual(["planner"])
})

test("a moved session's tool call with its old station resolves against the station holding it now", async () => {
  const { host } = await openWorld({ grants: true })
  const session = await host.verbsFor("workers").spawn({ displayName: "Moved caller", launch: { executable: "sh" } })
  host.wireHosting(movingHosting())
  await host.userVerbs().move(session.id, "planner")
  await host.verbsFor("planner").mintGrant!({ sessionId: session.id, for: "user", resources: ["recipient"],
    operations: ["sessions.send"], epoch: "after-move" })
  let ran = false
  await host.admitGrantedCall({ issuer: "workers", sessionId: session.id, for: "user", policy: null,
    operation: "sessions.send", resource: "recipient", input: { text: "hello" } }, async () => { ran = true })
  expect(ran).toBe(true)
  expect(await host.checkGrantedCall({ issuer: "workers", sessionId: session.id, for: "user",
    operation: "sessions.send", resource: "recipient" })).toBeNull()
  expect((await host.agentGrants(session.id, "workers")).map((grant) => grant.issuer)).toEqual(["planner"])
})

test("a call that arrives while its session is moving declares with the station the move lands in", async () => {
  const { host, reports } = await openWorld({ grants: true })
  const session = await host.verbsFor("workers").spawn({ displayName: "Mid-move", launch: { executable: "sh" } })
  const policies: string[] = []
  host.wireHosting(movingHosting(policies))
  const moving = host.userVerbs().move(session.id, "planner")
  const declared = host.ensureAgentCapabilities(session.id, "workers")
  await moving
  expect(await declared).toBe("base")
  expect(policies).toEqual(["planner"])
  const back = host.userVerbs().move(session.id, "workers")
  const declaredBack = host.ensureAgentCapabilities(session.id, "planner")
  await back
  expect(await declaredBack).toBe("granted")
  expect(reports.lines.filter(([message]) => message.includes(`"${session.id}"`))).toEqual([])
})

test("a granted call checked while its session is moving resolves against the station the move lands in", async () => {
  const { host } = await openWorld({ grants: true })
  const session = await host.verbsFor("workers").spawn({ displayName: "Mid-move caller", launch: { executable: "sh" } })
  host.wireHosting(movingHosting())
  await host.userVerbs().move(session.id, "planner")
  await host.verbsFor("planner").mintGrant!({ sessionId: session.id, for: "user", resources: ["recipient"],
    operations: ["sessions.send"], epoch: "before-return" })
  const back = host.userVerbs().move(session.id, "workers")
  const checked = host.checkGrantedCall({ issuer: "planner", sessionId: session.id, for: "user",
    operation: "sessions.send", resource: "recipient" })
  await back
  await host.verbsFor("workers").mintGrant!({ sessionId: session.id, for: "user", resources: ["recipient"],
    operations: ["sessions.send"], epoch: "after-return" })
  expect(await checked).toBeNull()
})

test("a tools listing that races its session's own move to another station logs no restart line", async () => {
  const { host, reports } = await openWorld({ grants: true })
  const session = await host.verbsFor("workers").spawn({ displayName: "Babysitter", launch: { executable: "sh" } })
  host.wireHosting(movingHosting())
  const moving = host.userVerbs().move(session.id, "planner")
  const listing = host.ensureAgentCapabilities(session.id, "workers")
  await moving
  await listing
  expect(reports.lines.filter(([message]) => message.includes(`"${session.id}"`))).toEqual([])
})

test("a tools listing that races its session's moves there and back again is refused without logging a stuck session", async () => {
  const { host, reports } = await openWorld({ grants: true })
  const session = await host.verbsFor("workers").spawn({ displayName: "Fix rounds", launch: { executable: "sh" } })
  host.wireHosting(movingHosting())
  const away = host.userVerbs().move(session.id, "planner")
  const listing = host.ensureAgentCapabilities(session.id, "workers")
  await away
  const back = host.userVerbs().move(session.id, "workers")
  await back
  await expect(listing).rejects.toThrow(`The session "${session.id}" is registered in station "workers", not "planner".`)
  expect(reports.lines.filter(([message]) => message.includes(`"${session.id}"`))).toEqual([])
  expect(await host.ensureAgentCapabilities(session.id, "workers")).toBe("granted")
})

test("a station mismatch that does not resolve is logged once with what to do, even while the right station's calls succeed", async () => {
  const { host, reports } = await openWorld({ grants: true })
  const session = await host.verbsFor("workers").spawn({ displayName: "Foreign", launch: { executable: "sh" } })
  host.wireHosting(movingHosting())
  const mismatches = () => reports.lines.filter(([message]) => message.includes(`"${session.id}"`) && message.includes(`"planner"`))
  for (let call = 0; call < 3; call++) {
    await expect(host.ensureAgentCapabilities(session.id, "planner")).rejects.toThrow(
      `The session "${session.id}" is registered in station "workers", not "planner".`)
    expect(await host.ensureAgentCapabilities(session.id, "workers")).toBe("granted")
  }
  expect(mismatches()).toHaveLength(1)
  expect(mismatches()[0]![0]).toContain("restart")
})

describe("a station's model price cap", () => {
  const FABLE = { provider: "litellm", modelId: "anthropic/us/claude-fable-5" }
  const LUNA = { provider: "litellm", modelId: "openai/us/gpt-5.6-luna" }
  const MYSTERY = { provider: "litellm", modelId: "mystery" }
  const CATALOG = {
    rows: [
      { value: "litellm/anthropic/us/claude-fable-5", name: "Claude Fable 5", cost: { input: 10, output: 50 } },
      { value: "litellm/openai/us/gpt-5.6-luna", name: "GPT 5.6 Luna", cost: { input: 0.2, output: 0.8 } },
      { value: "litellm/mystery", name: "Mystery" },
    ],
    updatedAt: "2026-10-23T12:00:00.000Z",
    stale: false,
  }
  const FABLE_REFUSAL = "Claude Fable 5 costs $10.00 per 1M input tokens; Safety allows at most $0.50."

  const cappedWorld = async () => {
    const { writer, host } = await openWorld()
    const pi: AgentProgram = { id: "pi", effort: { kind: "none" }, command: () => ({ executable: "pi", args: [] as string[] }), transport: piTransport(), modelCatalog: async () => CATALOG }
    const claude: AgentProgram = { id: "claude-code", effort: { kind: "none" }, command: () => ({ executable: "claude", args: [] as string[] }), transport: piTransport() }
    const generation = {}
    const gate = { title: "Safety", maxInputPerMillion: 0.5, defaults: [{ program: "pi", model: LUNA }], prices: {}, catalogOf: () => CATALOG }
    const spawns: unknown[] = []
    const configured: unknown[] = []
    const switched: unknown[] = []
    host.wireHosting(hostingPort({
      declaredFacts: () => ({ machine: "local", terminal: "fake", agent: "pi" }),
      agentProgram: () => pi,
      agentPrograms: () => [pi, claude],
      catalogGeneration: () => generation,
      modelGate: (stationId) => (stationId === "planner" ? gate : undefined),
    }))
    host.wireConversations({
      spawnInto: async (stationId: string, input: { program: { id: string }; model?: unknown }) => {
        spawns.push({ stationId, model: input.model })
        return { id: `conv-${spawns.length}` }
      },
      configure: async (id: string, change: unknown) => { configured.push({ id, change }) },
      switchProgram: async (id: string, program: { id: string }, options: { targetModel?: { value: string } }) => {
        switched.push({ id, program: program.id, targetModel: options.targetModel?.value })
      },
    } as never)
    await writer.write((document) => ({
      ...document,
      stations: document.stations.map((station) => {
        const session = conversationSessionFor(station.id)
        return station.id === "planner" || station.id === "workers" ? { ...station, agent: "pi", sessions: [session] } : station
      }),
    }))
    return { writer, host, spawns, configured, switched }
  }

  const conversationSessionFor = (stationId: string, program = "pi") => ({
    id: `sess-${stationId}`, callsign: `called-${stationId}`, identityRevision: 0, displayName: "Chat", alive: true, machine: "local", terminal: "fake", terminalSessionId: null,
    token: `tok-${stationId}`, launch: { executable: "sh" }, card: { station: null, agent: null }, asks: [], board: { template: { id: "blank", regions: [] }, proposals: [] },
    run: {
      kind: "conversation" as const, keepAlive: false, rest: { kind: "none" as const }, program,
      sessionFile: `/state/${stationId}.jsonl`, summary: { status: "idle" as const, revision: 0, epoch: 1, pendingRequests: 0 },
    },
  })

  test("stations.configureDefaults refuses a model over the cap and accepts one within it", async () => {
    const { writer, host } = await cappedWorld()
    const user = host.userVerbs()
    await expect(user.configureStationDefaults("planner", { model: FABLE })).rejects.toThrow(FABLE_REFUSAL)
    await expect(user.configureStationDefaults("planner", { agent: { program: "pi", model: FABLE } })).rejects.toThrow(FABLE_REFUSAL)
    expect(writer.current().stations.find((station) => station.id === "planner")).not.toHaveProperty("defaults")
    await user.configureStationDefaults("planner", { model: LUNA })
    expect(writer.current().stations.find((station) => station.id === "planner")?.defaults).toEqual({ agent: { program: "pi", model: LUNA } })
    await user.configureStationDefaults("workers", { model: FABLE })
    await runtime.dispose(); await writer.close()
  })

  test("a model whose catalog row reports no price is refused", async () => {
    const { writer, host } = await cappedWorld()
    await expect(host.userVerbs().configureStationDefaults("planner", { model: MYSTERY }))
      .rejects.toThrow("Mystery reports no price per 1M input tokens; Safety allows only priced models up to $0.50.")
    await runtime.dispose(); await writer.close()
  })

  test("sessions.configure model and sessions.spawn with a model over the cap are refused in the capped station and allowed elsewhere", async () => {
    const { writer, host, spawns, configured } = await cappedWorld()
    const user = host.userVerbs()
    await expect(user.configure({ id: "sess-planner", setting: "model", value: "litellm/anthropic/us/claude-fable-5" })).rejects.toThrow(FABLE_REFUSAL)
    await expect(user.spawnInto("planner", { displayName: "Chat", conversation: { keepAlive: false, model: FABLE } })).rejects.toThrow(FABLE_REFUSAL)
    expect(spawns).toEqual([])
    expect(configured).toEqual([])
    await user.configure({ id: "sess-workers", setting: "model", value: "litellm/anthropic/us/claude-fable-5" })
    await user.spawnInto("workers", { displayName: "Chat", conversation: { keepAlive: false, model: FABLE } })
    await user.spawnInto("planner", { displayName: "Chat", conversation: { keepAlive: false } })
    expect(spawns).toEqual([{ stationId: "workers", model: FABLE }, { stationId: "planner", model: LUNA }])
    expect(configured).toEqual([{ id: "sess-workers", change: { setting: "model", value: "litellm/anthropic/us/claude-fable-5" } }])
    await runtime.dispose(); await writer.close()
  })

  test("a program switch in a capped station names an in-cap model: an over-cap target is refused, and one naming none takes the declared default for that program or is refused", async () => {
    const { writer, host, switched } = await cappedWorld()
    const user = host.userVerbs()
    const runningOn = (program: string, stationIds: readonly string[]) => writer.write((document) => ({
      ...document,
      stations: document.stations.map((station) => stationIds.includes(station.id) ? { ...station, sessions: [conversationSessionFor(station.id, program)] } : station),
    }))
    await runningOn("claude-code", ["planner", "workers"])
    await expect(user.configure({ id: "sess-planner", setting: "program", value: "pi", targetModel: { value: "litellm/anthropic/us/claude-fable-5" } })).rejects.toThrow(FABLE_REFUSAL)
    await user.configure({ id: "sess-planner", setting: "program", value: "pi" })
    await runningOn("pi", ["planner"])
    await expect(user.configure({ id: "sess-planner", setting: "program", value: "claude-code" }))
      .rejects.toThrow("Safety runs only a named model priced at most $0.50 per 1M input tokens; this choice names none.")
    await user.configure({ id: "sess-workers", setting: "program", value: "pi" })
    expect(switched).toEqual([
      { id: "sess-planner", program: "pi", targetModel: "litellm/openai/us/gpt-5.6-luna" },
      { id: "sess-workers", program: "pi", targetModel: undefined },
    ])
    await runtime.dispose(); await writer.close()
  })

  test("a stored over-cap default launches the declared in-cap model", async () => {
    const { writer, host, spawns } = await cappedWorld()
    await writer.write((document) => ({
      ...document,
      stations: document.stations.map((station) => station.id === "planner" ? { ...station, defaults: { agent: { program: "pi", model: FABLE } } } : station),
    }))
    await host.userVerbs().spawnInto("planner", { displayName: "Chat", conversation: { keepAlive: false } })
    expect(spawns).toEqual([{ stationId: "planner", model: LUNA }])
    await runtime.dispose(); await writer.close()
  })

  test("a conversation on pi·chatgpt switches only to openai-codex models, and its catalog marks the others refused", async () => {
    const { writer, host, configured } = await cappedWorld()
    const SUBSCRIPTION_REFUSAL = 'This conversation runs on pi · chatgpt: the account "chatgpt" is the ChatGPT subscription and runs only openai-codex models.'
    const rows = [{ value: "litellm/openai/us/gpt-5.6-luna", name: "GPT 5.6 Luna" }, { value: "openai-codex/gpt-6.1-sol", name: "GPT 6.1 Sol" }]
    host.wireConversations({
      configure: async (id: string, change: unknown) => { configured.push({ id, change }) },
      agentInfo: async () => ({ status: "ok", models: { models: rows } }),
    } as never)
    await writer.write((document) => ({
      ...document,
      stations: document.stations.map((station) => {
        if (station.id !== "workers") return station
        const session = conversationSessionFor("workers")
        return { ...station, sessions: [{ ...session, run: { ...session.run, configured: { account: "chatgpt", model: { provider: "openai-codex", modelId: "gpt-6-luna" } } } }] }
      }),
    }))
    const user = host.userVerbs()

    await expect(user.configure({ id: "sess-workers", setting: "model", value: "litellm/openai/us/gpt-5.6-luna" })).rejects.toThrow(SUBSCRIPTION_REFUSAL)
    await user.configure({ id: "sess-workers", setting: "model", value: "openai-codex/gpt-6.1-sol" })
    expect(configured).toEqual([{ id: "sess-workers", change: { setting: "model", value: "openai-codex/gpt-6.1-sol" } }])

    const answer = await user.agentInfo({ id: "sess-workers" })
    expect((answer.models as { models: unknown[] }).models).toEqual([
      { value: "litellm/openai/us/gpt-5.6-luna", name: "GPT 5.6 Luna", refusal: SUBSCRIPTION_REFUSAL },
      { value: "openai-codex/gpt-6.1-sol", name: "GPT 6.1 Sol" },
    ])
    await runtime.dispose(); await writer.close()
  })

  test("the station's catalog rows carry each refused model's reason", async () => {
    const { writer, host } = await cappedWorld()
    const answer = await host.verbsFor("planner").models({ stationId: "planner", program: "pi" })
    expect((answer.models as { models: unknown[] }).models).toEqual([
      expect.objectContaining({ value: "litellm/anthropic/us/claude-fable-5", refusal: FABLE_REFUSAL }),
      expect.not.objectContaining({ refusal: expect.anything() }),
      expect.objectContaining({ value: "litellm/mystery", refusal: "Mystery reports no price per 1M input tokens; Safety allows only priced models up to $0.50." }),
    ])
    await runtime.dispose(); await writer.close()
  })
})
