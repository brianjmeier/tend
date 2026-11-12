import { launchEnvironmentOf } from "../../apps/daemon/src/runtime/launch-environment"
import { NO_ATTACHMENTS } from "../../apps/daemon/src/test-support/launch-environment"
import { createSessionFiles, launchedFolderOf, nodeSessionFilesIo } from "../../apps/daemon/src/sessions/session-files"
import { testIds } from "../../apps/daemon/src/test-support/ids"
import { createDaemonRuntime, type DaemonRuntime } from "../../apps/daemon/src/runtime/daemon-runtime"
import { realClock, realTimers, type Clock } from "../../apps/daemon/src/runtime/timers"
import { testClock } from "../../packages/protocol/src/test-clock"
import { cp, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises"
import { existsSync } from "node:fs"
import { tmpdir, uptime } from "node:os"
import { bootIdentity } from "../../apps/daemon/src/conversations/process-groups"
import { dirname, join } from "node:path"

import type { StationHost } from "../../apps/daemon/src/stations/station-hosting"
import {
  createConversationHost,
  type ConversationHost,
} from "../../apps/daemon/src/conversations/conversation-host"
import { plentyOfMemory } from "../../apps/daemon/src/test-support/memory"
import { startDaemonServer, type DaemonServer } from "../../apps/daemon/src/transport/daemon-server"
import { buildProcedures, installationReadAdmission, makeActionProcedureResolver, remoteAgentMailAdmission } from "../../apps/daemon/src/transport/procedures"
import { createDaemonChannelClient } from "../../apps/daemon/src/transport/daemon-channel-client"
import { createInstallationView } from "../../packages/protocol/src/installation-view"
import type { TendBoardSnapshot } from "../../packages/protocol/src/client"
import { collectTestTransferSnapshot, createTestStationLoads, startTestHosting } from "../../apps/daemon/src/test-support/test-daemon"
import { createMachineFileStore } from "../../apps/daemon/src/machines/machine-files"
import { createRemoteStationCoordinator } from "../../apps/daemon/src/machines/remote-stations"
import { createRemoteProcedureRouter } from "../../apps/daemon/src/machines/remote-routing"
import { openSourcePublicationAuthority } from "../../apps/daemon/src/machines/remote-source-publication-relay"
import { createStateSnapshotSource } from "../../apps/daemon/src/state/daemon-snapshot-projections"
import { createSessionHost, type SessionHost } from "../../apps/daemon/src/sessions/session-host"
import { openSessionGrantStore } from "../../apps/daemon/src/sessions/grant-store"
import { GRANT_JOURNAL_BOUNDS, openGrantJournal } from "../../apps/daemon/src/sessions/grant-journal"
import type { SessionRecord } from "../../apps/daemon/src/state/state-document"
import { openStateWriter, type StateWriter } from "../../apps/daemon/src/state/state-writer"
import { tendiesIn } from "../../apps/daemon/src/state/tendies"
import { readEvents, type AcceptanceEvent } from "./fixtures/events"
import { stopEveryProcess } from "./terminal"
import { startPrivateProcessOwner, type PrivateProcessOwner } from "./private-process"
import { labBunRuntime } from "../../tooling/verification/rules-engine-lab/runtime"

import { lifecycleStore, type Worker } from "./fixtures/lifecycle/store"
import type { Scenario } from "./fixtures/lifecycle/scenario-program"
import { hostedAgentToolInputs } from "../../apps/daemon/src/sessions/agent-tool-inputs"

const HERE = dirname(Bun.fileURLToPath(import.meta.url))
export const EXAMPLE_STATIONS = join(HERE, "../../examples/stations")
export const FIXTURE_BRANCH = "feature/pr-101"
export type RawAnswer = { status: number; body: any }
export type WorldPeer = { machineId: string; host: string; socketPath: string }
export type WorldDependencies = {
  runtimeExecutable: string
  gitExecutable: string
  scenarioRunner: string
  startServer: typeof startDaemonServer
  id: () => string
  clock: Pick<Clock, "now">
  peer?: WorldPeer
}
export type World = {
  readonly root: string; readonly stationsRoot: string; readonly stateDirectory: string
  readonly stateHome: string; readonly home: string; readonly socketPath: string; readonly repository: string
  readonly dependencies: WorldDependencies
  runtime: DaemonRuntime; writer: StateWriter; host: StationHost; server: DaemonServer
  sessions: SessionHost; conversations: ConversationHost
  restart(): Promise<void>
}
export type CoordinatorPlan = Omit<Extract<Scenario, { kind: "coordinator" }>, "kind" | "tag">
const running: World[] = []
export const closeWorlds = async (): Promise<void> => {
  const failures: unknown[] = []
  for (const world of running.splice(0)) {
    let joined = true
    try { await world.runtime.dispose() } catch (error) { failures.push(error); joined = false }
    try { await stopEveryProcess(world.home, realTimers) } catch (error) { failures.push(error); joined = false }
    if (joined) try { await rm(world.root, { recursive: true, force: true }) } catch (error) { failures.push(error) }
  }
  if (failures.length) throw new AggregateError(failures, "Acceptance world cleanup failed.")
}
const FIXTURE_HISTORY = [
  "commit refs/heads/main", "committer Fixture <fixture@example.invalid> 1700000000 +0000", "data 4", "main",
  "M 100644 inline README.md", "data 19", "fixture repository", "",
  `commit refs/heads/${FIXTURE_BRANCH}`, "committer Fixture <fixture@example.invalid> 1700000001 +0000", "data 2", "PR",
  "from refs/heads/main", "M 100644 inline CHANGE.md", "data 17", "the pull request", "", "",
].join("\n")
const runGit = async (executable: string, args: string[], stdin?: string): Promise<void> => {
  const child = Bun.spawn([executable, ...args], { stdin: stdin === undefined ? "ignore" : new TextEncoder().encode(stdin), stdout: "ignore", stderr: "pipe" })
  const [exitCode, stderr] = await Promise.all([child.exited, new Response(child.stderr).text()])
  if (exitCode !== 0) throw new Error(stderr)
}
const prepareRepository = async (root: string, executable: string): Promise<string> => {
  const repository = join(root, "monorepo.git")
  await runGit(executable, ["init", "-q", "--bare", "-b", "main", repository])
  await runGit(executable, ["-C", repository, "fast-import", "--quiet"], FIXTURE_HISTORY)
  return repository
}
type Booted = Pick<World, "runtime" | "writer" | "host" | "server" | "sessions" | "conversations">
const boot = async (world: Pick<World, "stationsRoot" | "stateDirectory" | "socketPath" | "dependencies">): Promise<Booted> => {
  const runtime = createDaemonRuntime()
  try {
    const writer = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory: world.stateDirectory })

    const grantStore = await openSessionGrantStore({ id: world.dependencies.id, path: join(world.stateDirectory, "session-grants.json") })
    const grantJournal = await openGrantJournal({ ...GRANT_JOURNAL_BOUNDS, id: world.dependencies.id, path: join(world.stateDirectory, "grant-calls.json") })
    const sessions = createSessionHost({ launchEnvironment: launchEnvironmentOf(process.env), randomId: () => crypto.randomUUID(),  clock: { now: world.dependencies.clock.now, ...realTimers }, scope: runtime.scope("services"), writer, socketPath: world.socketPath,
      grantStore, grantJournal })
    const machineFiles = createMachineFileStore({ randomId: world.dependencies.id, timers: realClock, now: realClock.now,
      scope: runtime.scope("services"),
      machineId: "local",
      directory: join(world.stateDirectory, "files"),
      availableBytes: async () => 1024 ** 4,
    })
    const conversations = createConversationHost({ memory: plentyOfMemory, turnBegan: () => {}, personPrompted: () => {}, toolsListed: async () => {}, reprovisionLaunch: (sessionId) => sessions.reprovisionLaunch(sessionId), startFailed: async () => {}, gated: () => false, judgeCall: async () => ({ verdict: "allowed", reason: "ungated", text: "", stopsTurn: false }), randomId: () => crypto.randomUUID(), launchEnvironment: launchEnvironmentOf(process.env), timers: realTimers, clock: realClock, boot: bootIdentity(Date.now(), uptime()), scope: runtime.scope("services"),
      writer,
      socketPath: world.socketPath,
      conversationsDirectory: join(world.stateDirectory, "conversations"),
      files: machineFiles,
    })
    await conversations.bootReconcile()
    sessions.wireConversations(conversations)
    const peer = world.dependencies.peer
    const merger = peer === undefined ? undefined : createInstallationView({ local: createStateSnapshotSource(writer) })
    if (merger !== undefined) runtime.own(() => merger.stop(), "merger")
    const authority = peer === undefined ? undefined
      : await openSourcePublicationAuthority({ runtime, stateDirectory: world.stateDirectory, machineId: "local" })
    const remoteStations = peer === undefined || merger === undefined || authority === undefined ? undefined
      : createRemoteStationCoordinator({ clock: testClock({ startsAt: 0 }), log: { info: () => {} }, randomId: world.dependencies.id, runtime, stateDirectory: world.stateDirectory, merger, issuePublication: authority.issue,
        carries: { readFile: (path) => readFile(path), requests: sessions.requests },
        collectSnapshot: (directory) => collectTestTransferSnapshot(directory, runtime),
        gateway: {
          resolve: async (host) => {
            if (host !== peer.host) throw new Error(`No peer answers to the ssh alias "${host}".`)
            const client = createDaemonChannelClient({ timers: realClock, now: realClock.now, socketPath: peer.socketPath, machineId: peer.machineId, requestTimeoutMs: 5000 })
            return { id: peer.machineId, label: peer.host, deployDaemon: async () => client, wrapAttach: (command) => command }
          },
          stop: async () => {},
        } })
    if (remoteStations !== undefined) runtime.own(() => remoteStations.stop())
    let loads!: ReturnType<typeof createTestStationLoads>
    const host = startTestHosting({
      timers: realTimers,
      randomId: world.dependencies.id,
      runtime,
      stationsRoot: world.stationsRoot,
      stateDirectory: world.stateDirectory,
      writer,
      sessions,
      ...(remoteStations === undefined ? {} : { remoteStations }),
      ...(merger === undefined ? {} : { machinePins: merger }),
      loadStation: (stationId, input, lease) => loads.load({ kind: "station", stationId }, input, lease),
    })
    runtime.own(() => host.stop())
    sessions.wireHosting(host)
    loads = createTestStationLoads({ timers: realTimers, runtime, stateDirectory: world.stateDirectory, stationsRoot: world.stationsRoot, hosting: host,
      ...(authority === undefined ? {} : { verifyPublication: authority.verify, remoteExecution: true }) })
    await loads.restoreReservations()
    await host.reconcileBeforeServing()
    const local = buildProcedures({
      sessions,
      sessionFiles: createSessionFiles({ io: nodeSessionFilesIo, folderOf: launchedFolderOf(sessions, process.cwd()) }),
      agentToolInputs: hostedAgentToolInputs(sessions.toolSurfaceOf, host.actionToolsRevision),
      loadStation: input => loads.load({ kind: "user" }, input),
      machineFiles,
      drawStation: (stationId, view) => host.drawStation(stationId, view),
      actionTools: (audience) => host.actionTools(audience),
      releaseMachinePin: async () => {}, restartStation: async () => {}, sendStationHome: async () => {},
      reloadStation: (stationId, expectedFingerprint, retainedInvocationId) =>
        host.reload(stationId, expectedFingerprint, retainedInvocationId),
    })
    const localAction = makeActionProcedureResolver(host.invokeAction)
    const routed = remoteStations === undefined || merger === undefined ? undefined
      : createRemoteProcedureRouter({ local, localAction, view: merger, remote: remoteStations, localFacts: host.declaredFacts, admitAgentAction: host.admitRemoteAgentAction, admitAgentMail: remoteAgentMailAdmission(sessions), admitInstallationRead: installationReadAdmission(sessions) })
    const server = await world.dependencies.startServer({
      attachmentBackend: NO_ATTACHMENTS,
      randomId: () => crypto.randomUUID(),
      clock: testClock({ startsAt: 0 }),
      scope: runtime.scope("services"),
      socketPath: world.socketPath,
      writer,
      ...(merger === undefined ? {} : { snapshots: merger }),
      procedures: routed?.procedures ?? local,
      views: { get: (stationId, fingerprint) => host.views.get(stationId, fingerprint) ?? remoteStations?.views.get(stationId, fingerprint) },
      conversations,
      resolveAgent: (token) => sessions.resolveAgent(token),
      resolveStartingAgent: (token) => sessions.resolveStartingAgent(token),
      resolveProcedure: routed?.resolveProcedure ?? localAction,
    })
    runtime.own(() => server.stop())
    return { runtime, writer, host, server, sessions, conversations }
  } catch (error) {
    try { await runtime.dispose() }
    catch (cleanup) { throw new AggregateError([error, cleanup], "Acceptance boot and cleanup failed.") }
    throw error
  }
}

export const openWorld = async (overrides: Partial<WorldDependencies> = {}): Promise<World> => {
  const bun = labBunRuntime().executable
  const dependencies: WorldDependencies = { runtimeExecutable: bun, gitExecutable: Bun.which("git")!,
    scenarioRunner: join(HERE, "fixtures/lifecycle/scenario-runner.ts"), startServer: startDaemonServer, id: testIds(0), clock: realClock, ...overrides }
  const root = await realpath(await mkdtemp(join(tmpdir(), "tend-acceptance-")))
  let owner: PrivateProcessOwner | undefined
  let ownerAttempted = false
  try {
    const stationsRoot = join(root, "stations"), stateDirectory = join(root, "state"), stateHome = join(root, "state-home"), home = join(root, "home"), socketPath = join(root, "tend.sock")
    for (const directory of [stationsRoot, stateHome]) await mkdir(directory)
    await mkdir(home, { mode: 0o700 })
    await writeFile(join(home, "github.json"), JSON.stringify({ pullRequests: [] }))
    await writeFile(join(home, "linear.json"), JSON.stringify({ tickets: [] }))
    const repository = await prepareRepository(root, dependencies.gitExecutable)
    ownerAttempted = true
    owner = await startPrivateProcessOwner(home, bun, realTimers, { kind: "ordinary" })
    const started = await boot({ stationsRoot, stateDirectory, socketPath, dependencies })
    const world: World = { root, stationsRoot, stateDirectory, stateHome, home, socketPath, repository, dependencies, ...started,
      restart: async () => { await world.runtime.dispose(); Object.assign(world, await boot(world)); await world.host.tick() } }
    running.push(world)
    return world
  } catch (error) {
    if (owner !== undefined) {
      try { await owner.stop() }
      catch (cleanup) { throw new AggregateError([error, cleanup], `Acceptance world ${root} startup and private process cleanup failed.`) }
    }
    if (!ownerAttempted || owner !== undefined) await rm(root, { recursive: true, force: true })
    throw error
  }
}
export const rpc = async (
  world: Pick<World, "socketPath">,
  name: string,
  input: Record<string, unknown> = {},
  token?: string,
): Promise<RawAnswer> => {
  const response = await fetch(`http://tend.local/v1/rpc/${name}`, {
    method: "POST",
    unix: world.socketPath,
    headers: {
      "content-type": "application/json",
      ...(token === undefined ? {} : { authorization: `Bearer ${token}` }),
    },
    body: JSON.stringify(input),
  })
  return { status: response.status, body: await response.json() }
}

export const expectOk = async (
  world: World,
  name: string,
  input: Record<string, unknown> = {},
  token?: string,
): Promise<any> => {
  const answer = await rpc(world, name, input, token)
  if (answer.status !== 200) {
    throw new Error(
      `${name} refused with ${answer.status}: ${JSON.stringify(answer.body)}`,
    )
  }
  return answer.body
}

export const restartAgent = async (world: World, id: string): Promise<string> => {
  await expectOk(world, "sessions.rest", { id })
  await expectOk(world, "sessions.revive", { id, then: "continue" })
  const token = sessionById(world, id).token
  await expectOk(world, "tools", {}, token)
  return token
}

export const mailbox = async (world: World, id: string): Promise<any[]> =>
  (await expectOk(world, "sessions.messages", { id })).messages

export type StationName = "workers" | "checkouts" | "planner" | "shells" | "asker" | "answerer"
export const installTerminal = async (world: World, directory: string): Promise<{ import: string; terminal: string }> => {
  await mkdir(join(directory, "fixtures"), { recursive: true })
  await Promise.all([
    cp(join(HERE, "terminal.ts"), join(directory, "terminal.ts")),
    cp(join(HERE, "private-process.ts"), join(directory, "private-process.ts")),
    ...["private-fixture-admission.ts", "private-fixture-lease.ts", "private-fixture-lease-owner.ts", "private-fixture-preload.ts"].map((file) => cp(join(HERE, file), join(directory, file))),
    cp(join(HERE, "fixtures/events.ts"), join(directory, "fixtures/events.ts")),
  ])
  return { import: `import { acceptanceTerminal } from "./terminal"\n`, terminal: `acceptanceTerminal({ home: ${JSON.stringify(world.home)} })` }
}
export const installStation = async (world: World, name: StationName): Promise<void> => {
  const directory = join(world.stationsRoot, name)
  const { import: terminalImport, terminal } = await installTerminal(world, directory)
  const program = `scenarioProgram(${JSON.stringify(world.dependencies.runtimeExecutable)}, ${JSON.stringify(world.dependencies.scenarioRunner)}, ${JSON.stringify(world.home)})`
  const prelude = `import { defineStation, local } from "tend"\n` + terminalImport
  const lifecycleFiles = (files: string[]) => files.map((file) => cp(join(HERE, "fixtures/lifecycle", file), join(directory, file)))
  const shipped = `
import { fixtureCommands } from "./fixtures/services"
import { createCommandRunner } from "./source/command"
const commands = tend => fixtureCommands({ home: ${JSON.stringify(world.home)}, repository: ${JSON.stringify(world.repository)}, gitExecutable: ${JSON.stringify(world.dependencies.gitExecutable)}, commands: createCommandRunner(tend, { timers: { setTimeout, clearTimeout }, spawn: Bun.spawn, signal: process.kill }) })
const launch = (item, prepared) => ({ executable: ${JSON.stringify(world.dependencies.runtimeExecutable)}, args: [${JSON.stringify(join(HERE, "fixtures/idle-process.ts"))}], ...(prepared ? { cwd: prepared.checkout } : {}) })
`
  const installShipped = () => Promise.all([
    cp(join(EXAMPLE_STATIONS, name), join(directory, "source"), { recursive: true }),
    cp(join(HERE, "fixtures/services.ts"), join(directory, "fixtures/services.ts")),
  ])
  const recipes: Record<Exclude<StationName, "asker" | "answerer">, { copy: () => Promise<unknown>; body: string }> = {
    shells: { copy: () => Promise.all(lifecycleFiles(["scenario-program.ts"])), body: `
import { scenarioProgram } from "./scenario-program"
export default defineStation({ starterBoard: "blank", childRoles: [], id: "shells", title: "Shells", machine: local({ terminal: ${terminal}, agent: ${program} }) })
` },
    workers: {
      copy: () => Promise.all([
        ...lifecycleFiles(["station.ts", "store.ts", "workspaces.ts", "scenario-program.ts"]),
        cp(join(EXAMPLE_STATIONS, "planner/command.ts"), join(directory, "command.ts")),
      ]),
      body: `
import { lifecycleStation } from "./station"
import { lifecycleStore } from "./store"
import { lifecycleWorkspaces } from "./workspaces"
import { scenarioProgram, scenarioEnvironment } from "./scenario-program"
import { createCommandRunner } from "./command"
export default lifecycleStation({
  store: lifecycleStore(${JSON.stringify(statePath(world, "workers", "roster.json"))}),
  terminal: ${terminal}, program: ${program}, scenarioEnvironment: scenarioEnvironment(${JSON.stringify(world.home)}),
  workspaces: tend => lifecycleWorkspaces({ stateHome: ${JSON.stringify(statePath(world))}, repository: ${JSON.stringify(world.repository)}, gitExecutable: ${JSON.stringify(world.dependencies.gitExecutable)}, commands: createCommandRunner(tend, { timers: { setTimeout, clearTimeout }, spawn: Bun.spawn, signal: process.kill }) }),
})
` },
    checkouts: {
      copy: async () => {
        await mkdir(join(directory, "source"), { recursive: true })
        await Promise.all([
          cp(join(EXAMPLE_STATIONS, "planner/command.ts"), join(directory, "source/command.ts")),
          cp(join(HERE, "fixtures/services.ts"), join(directory, "fixtures/services.ts")),
          cp(join(HERE, "fixtures/checkout-station.ts"), join(directory, "fixtures/checkout-station.ts")),
        ])
      },
      body: shipped + `
import { checkoutStation } from "./fixtures/checkout-station"
export default checkoutStation({ terminal: ${terminal}, root: ${JSON.stringify(statePath(world, "checkouts"))}, commands, launch })
` },
    planner: { copy: installShipped, body: shipped + `
import real, { refreshPlanner, planTicket } from "./source/tend.station"
import { assignedLinearTickets } from "./source/linear"
export default defineStation({ ...real, machine: local({ terminal: ${terminal} }),
  loop: { ...real.loop, run: (tend, ctx) => refreshPlanner(tend, ctx, () => assignedLinearTickets(commands(tend))) },
  actions: { ...real.actions, plan: { ...real.actions.plan, run: (tend, input, ctx) => planTicket(tend, ctx, input.identifier, () => assignedLinearTickets(commands(tend)), launch) } },
})
` },
  }
  const requestRecipes: Partial<Record<StationName, { copy: () => Promise<unknown>; body: string }>> = {
    asker: { copy: async () => {}, body: `
export default defineStation({ starterBoard: "blank", childRoles: [],
  id: "asker", title: "Asker", machine: local({ terminal: ${terminal} }),
  loop: { every: "1s", async run(tend, ctx) {
    await tend.draw({ asked: ctx.asked.map((request) => ({ id: request.id, kind: request.kind, outcome: request.outcome })) })
  } },
  actions: {
    ask: {
      description: "Ask the answerer for an errand.", input: { goal: "string" },
      async run(tend, input) { return tend.requests.open({ to: "answerer", kind: "errand", input: { goal: input.goal }, id: "errand-1" }) },
    },
  },
})
` },
    answerer: { copy: async () => {}, body: `
import { existsSync } from "node:fs"
export default defineStation({ starterBoard: "blank", childRoles: [],
  id: "answerer", title: "Answerer", machine: local({ terminal: ${terminal} }),
  loop: { every: "1s", async run(tend, ctx) {
    await tend.draw({ waiting: ctx.requests.map((request) => request.id) })
    if (!existsSync(${JSON.stringify(join(world.home, "answer"))})) return
    for (const request of ctx.requests) await tend.requests.settle({ id: request.id, result: { done: request.input.goal } })
  } },
})
` },
  }
  const recipe = requestRecipes[name] ?? recipes[name as Exclude<StationName, "asker" | "answerer">]
  await recipe.copy()
  await writeFile(join(directory, "tend.station.ts"), prelude + recipe.body)
  await world.host.tick()
}
export const reloadStation = async (
  world: World,
  name: StationName,
): Promise<void> => {
  const file = join(world.stationsRoot, name, "tend.station.ts")
  await writeFile(file, `${await Bun.file(file).text()}\n// another turn\n`)
  await world.host.reload(name)
}


export type LiveSession = SessionRecord & { stationId: string }

export const region = (world: World, stationId: string): any =>
  world.writer.current().stations.find((station) => station.id === stationId)
    ?.draw ?? null

export const liveSessions = (world: World): LiveSession[] =>
  tendiesIn(world.writer.current()).map(({ stationId, session }) => ({ ...session, stationId }))

export const findSession = (world: World, id: string): LiveSession | undefined =>
  liveSessions(world).find((session) => session.id === id)

export const sessionById = (world: World, id: string): LiveSession => {
  const found = findSession(world, id)
  if (found === undefined) throw new Error(`no live session ${id}`)
  return found
}

export const archivedSessions = (world: World): LiveSession[] =>
  world.writer
    .current()
    .archived.map((entry) => ({ ...entry.session, stationId: entry.stationId }))

export const events = (world: World): AcceptanceEvent[] => readEvents(world.home)

export const setPullRequests = (
  world: World,
  pullRequests: unknown[],
): Promise<number> =>
  Bun.write(join(world.home, "github.json"), JSON.stringify({ pullRequests }))

export const setTickets = (world: World, tickets: unknown[]): Promise<number> =>
  Bun.write(join(world.home, "linear.json"), JSON.stringify({ tickets }))


const WAIT_MS = 20_000

export const TEST_TIMEOUT_MS = 90_000

export const until = async <T>(
  what: string,
  read: () => T | undefined | Promise<T | undefined>,
  timeoutMs = WAIT_MS,
): Promise<T> => {
  const deadline = Date.now() + timeoutMs
  for (;;) {
    const found = await read()
    if (found !== undefined) return found
    if (Date.now() > deadline) throw new Error(`timed out waiting for ${what}`)
    await Bun.sleep(25)
  }
}

export type BoardSnapshot = { revision: number; sessions: Array<{ id: string; parentId?: string }> }

export const streamFrames = () => {
  const transfers = new Map<string, string[]>()
  return (frame: any): any => {
    if (frame.type === "begin") transfers.set(frame.transferId, [])
    if (frame.type === "block") transfers.get(frame.transferId)!.push(frame.data)
    if (frame.type !== "end") return frame
    const gzipped = Buffer.concat(transfers.get(frame.transferId)!.map((data) => Buffer.from(data, "base64")))
    transfers.delete(frame.transferId)
    return JSON.parse(new TextDecoder().decode(Bun.gunzipSync(gzipped)))
  }
}

export const snapshotStream = (world: Pick<World, "socketPath">) => {
  const reading = fetch("http://tend.local/v1/board/stream", { unix: world.socketPath }).then((response) => {
    if (!response.ok || response.body === null) throw new Error(`board stream refused with ${response.status}`)
    return response.body.getReader()
  })
  const decoder = new TextDecoder()
  const unpacked = streamFrames()
  const frames: string[] = []
  let buffered = ""
  const next = async (): Promise<TendBoardSnapshot> => {
    const reader = await reading
    while (frames.length === 0) {
      const { value, done } = await reader.read()
      if (done) throw new Error("The board stream ended.")
      buffered += decoder.decode(value, { stream: true })
      const lines = buffered.split("\n")
      buffered = lines.pop()!
      frames.push(...lines.filter((line) => line.trim().length > 0))
    }
    const frame = unpacked(JSON.parse(frames.shift()!))
    if (frame.type !== "snapshot") return next()
    return frame.snapshot
  }
  return { next, close: async () => { await (await reading).cancel().catch(() => undefined) } }
}

export const boardSnapshots = (world: World) => {
  const snapshots = snapshotStream(world)
  const next = async (): Promise<BoardSnapshot> => {
    const snapshot = await snapshots.next()
    return { revision: snapshot.revision, sessions: snapshot.stations.flatMap((station) => station.sessions) }
  }
  return { next, close: snapshots.close }
}

export const agentLog = (world: World, tag?: string): AcceptanceEvent[] =>
  events(world).filter(
    (event) => event.kind === "agent" && (tag === undefined || event.tag === tag),
  )

export const waitForAgent = (
  world: World,
  tag: string,
  step: string,
  count = 1,
  timeoutMs?: number,
): Promise<AcceptanceEvent> =>
  until(`agent ${tag} to reach ${step}${count > 1 ? ` ${count} time(s)` : ""}`, () =>
    agentLog(world, tag).filter((event) => event.step === step)[count - 1],
  timeoutMs)

export const waitForRest = (world: World, sessionId: string): Promise<true> =>
  until(`session ${sessionId} to be observed resting`, async () => {
    await world.sessions.pollOnce()
    return sessionById(world, sessionId).alive ? undefined : true
  })

export const statePath = (world: World, ...parts: string[]): string =>
  join(world.stateHome, "tend", ...parts)

export const workspacePath = (world: World, slot: string, ...parts: string[]): string =>
  statePath(world, "workers", "workspaces", slot, ...parts)

export const exists = (path: string): boolean => existsSync(path)

const roster = (world: World) => lifecycleStore(statePath(world, "workers", "roster.json")).read()
export const rosterEntries = async (world: World): Promise<Worker[]> => (await roster(world)).entries
export const cleanupIntents = async (world: World) => (await roster(world)).cleanup
export const delegateWorker = async (world: World, input: {
  role: "frontline" | "background"; goal: string; scenario: Scenario; model?: string
  workspace?: { mode: "isolated" | "shared"; branch?: string }
  link?: { session?: string; board: string; shape: string }
}): Promise<{ sessionId: string; slot: string }> => {
  const accepted = await expectOk(world, "actions.workers.delegate", { ...input, scenario: JSON.stringify(input.scenario) })
  return until(`accepted Worker ${accepted.slot} to launch`, async () => {
    const inspected = await expectOk(world, "actions.workers.inspect", {})
    const worker = inspected.workers.find((entry: any) => entry.slot === accepted.slot)
    if (worker?.failure) throw new Error(worker.failure.message)
    if (typeof worker?.sessionId !== "string") return undefined
    const session = findSession(world, worker.sessionId)
    if (session === undefined || session.card.station === null) return undefined
    return { slot: accepted.slot, sessionId: worker.sessionId }
  })
}
export const seedLostIntent = async (world: World, slot: string): Promise<void> => {
  await expectOk(world, "actions.workers.admitPending", { slot })
}
