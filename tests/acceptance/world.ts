/** Real daemon acceptance world with explicit programs, state and service adapters. */
import { createDaemonRuntime, type DaemonRuntime } from "../../apps/daemon/src/runtime/daemon-runtime"
import { cp, mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises"
import { existsSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"

import { startContextHosting, type ContextHost } from "../../apps/daemon/src/contexts/context-hosting"
import { createContextLoadService } from "../../apps/daemon/src/contexts/context-load"
import {
  createConversationHost,
  type ConversationHost,
} from "../../apps/daemon/src/conversations/conversation-host"
import { startDaemonServer, type DaemonServer } from "../../apps/daemon/src/transport/daemon-server"
import { buildProcedures, makeActionProcedureResolver } from "../../apps/daemon/src/transport/procedures"
import { createDaemonChannelClient } from "../../apps/daemon/src/transport/daemon-channel-client"
import { createInstallationView } from "../../apps/daemon/src/bootstrap/installation-view"
import { collectContextTransferSnapshot } from "../../apps/daemon/src/contexts/context-discovery"
import type { ContextDiscoveryWorker } from "../../apps/daemon/src/contexts/context-discovery-worker-protocol"
import { inProcessDiscoveryWorker } from "../../apps/daemon/src/test-support/in-process-discovery-worker"
import { createMachineFileStore } from "../../apps/daemon/src/machines/machine-files"
import { createRemoteContextCoordinator } from "../../apps/daemon/src/machines/remote-contexts"
import { createRemoteProcedureRouter } from "../../apps/daemon/src/machines/remote-routing"
import { openSourcePublicationAuthority } from "../../apps/daemon/src/machines/remote-source-publication-relay"
import { createStateSnapshotSource } from "../../apps/daemon/src/state/daemon-snapshot-projections"
import { createSessionHost, type SessionHost } from "../../apps/daemon/src/sessions/session-host"
import type { SessionRecord } from "../../apps/daemon/src/state/state-document"
import { openStateWriter, type StateWriter } from "../../apps/daemon/src/state/state-writer"
import { readEvents, type AcceptanceEvent } from "./fixtures/events"
import { stopEveryProcess } from "./terminal"

import { lifecycleStore, type Worker } from "./fixtures/lifecycle/store"
import type { Scenario } from "./fixtures/lifecycle/scenario-program"

const HERE = dirname(Bun.fileURLToPath(import.meta.url))
export const EXAMPLE_CONTEXTS = join(HERE, "../../examples/contexts")
export const FIXTURE_BRANCH = "feature/pr-101"
export type RawAnswer = { status: number; body: any }
/** A second daemon this world reads through its real Unix socket. A context
 *  declaring `ssh({ host })` with this alias activates there — no SSH host is
 *  involved; the peer is whatever answers on `socketPath` as `machineId`. */
export type WorldPeer = { machineId: string; host: string; socketPath: string }
export type WorldDependencies = {
  runtimeExecutable: string
  gitExecutable: string
  scenarioRunner: string
  startServer: typeof startDaemonServer
  /** Who answers discovery jobs. The world's scenarios are about workflows,
   *  not the worker's process boundary, so it answers in-process by default;
   *  real-daemon suites keep the disposable child. */
  discoveryWorker: ContextDiscoveryWorker
  peer?: WorldPeer
}
export type World = {
  readonly root: string; readonly contextsRoot: string; readonly stateDirectory: string
  readonly stateHome: string; readonly home: string; readonly socketPath: string; readonly repository: string
  readonly dependencies: WorldDependencies
  runtime: DaemonRuntime; writer: StateWriter; host: ContextHost; server: DaemonServer
  sessions: SessionHost; conversations: ConversationHost
  restart(): Promise<void>
}
/** A coordinator scenario minus its identity: the lanes it drives and how it ends. */
export type CoordinatorPlan = Omit<Extract<Scenario, { kind: "coordinator" }>, "kind" | "tag">
const running: World[] = []
export const closeWorlds = async (): Promise<void> => {
  const failures: unknown[] = []
  for (const world of running.splice(0)) {
    try { await world.runtime.dispose() } catch (error) { failures.push(error) }
    try { stopEveryProcess(world.home) } catch (error) { failures.push(error) }
    try { await rm(world.root, { recursive: true, force: true }) } catch (error) { failures.push(error) }
  }
  if (failures.length) throw new AggregateError(failures, "Acceptance world cleanup failed.")
}
/** The fixture repository every world starts from: `main` holding README.md
 *  and `feature/pr-101` adding CHANGE.md on top, in a bare repository. It is
 *  written as one `git fast-import` stream — two git runs rather than eight,
 *  two of them full commits, per world. */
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
const boot = async (world: Pick<World, "contextsRoot" | "stateDirectory" | "socketPath" | "dependencies">): Promise<Booted> => {
  const runtime = createDaemonRuntime()
  try {
    const writer = await openStateWriter({ scope: runtime.scope("writer"), stateDirectory: world.stateDirectory })

    const sessions = createSessionHost({ scope: runtime.scope("services"), writer, socketPath: world.socketPath })
    const machineFiles = createMachineFileStore({
      scope: runtime.scope("services"),
      machineId: "local",
      directory: join(world.stateDirectory, "files"),
    })
    const conversations = createConversationHost({ scope: runtime.scope("services"),
      writer,
      socketPath: world.socketPath,
      conversationsDirectory: join(world.stateDirectory, "conversations"),
      files: machineFiles,
    })
    await conversations.bootReconcile()
    sessions.wireConversations(conversations)
    /* With a peer, this daemon is the reading daemon of the real remote
       path: it merges the peer's board, issues the publication the peer
       accepts, hands ssh declarations to the coordinator, and routes a user's
       calls on a peer-held context to the peer's channel client — the owners
       the sidecar wires for a local daemon, over a Unix socket instead of an
       SSH tunnel. It hosts nothing for the peer's contexts itself; the
       publication origin (a hosting daemon's side) is not wired. */
    const peer = world.dependencies.peer
    const merger = peer === undefined ? undefined : createInstallationView({ local: createStateSnapshotSource(writer) })
    if (merger !== undefined) runtime.own(() => merger.stop(), "merger")
    const authority = peer === undefined ? undefined
      : await openSourcePublicationAuthority({ runtime, stateDirectory: world.stateDirectory, machineId: "local" })
    const remoteContexts = peer === undefined || merger === undefined || authority === undefined ? undefined
      : createRemoteContextCoordinator({ runtime, stateDirectory: world.stateDirectory, merger, issuePublication: authority.issue,
        collectSnapshot: (directory) => collectContextTransferSnapshot(directory, runtime, world.dependencies.discoveryWorker),
        gateway: {
          resolve: async (host) => {
            if (host !== peer.host) throw new Error(`No peer answers to the ssh alias "${host}".`)
            const client = createDaemonChannelClient({ socketPath: peer.socketPath, machineId: peer.machineId, requestTimeoutMs: 5000 })
            return { id: peer.machineId, label: peer.host, deployDaemon: async () => client, wrapAttach: (command) => command }
          },
          stop: async () => {},
        } })
    if (remoteContexts !== undefined) runtime.own(() => remoteContexts.stop())
    let loads!: ReturnType<typeof createContextLoadService>
    const host = startContextHosting({
      runtime,
      discoveryWorker: world.dependencies.discoveryWorker,
      contextsRoot: world.contextsRoot,
      stateDirectory: world.stateDirectory,
      writer,
      pollIntervalMs: 0,
      sessions,
      ...(remoteContexts === undefined ? {} : { remoteContexts }),
      ...(merger === undefined ? {} : { machinePins: merger }),
      loadContext: (contextId, input, lease) => loads.load({ kind: "context", contextId }, input, lease),
    })
    runtime.own(() => host.stop())
    sessions.wireHosting(host)
    loads = createContextLoadService({ runtime, discoveryWorker: world.dependencies.discoveryWorker, stateDirectory: world.stateDirectory, contextsRoot: world.contextsRoot, hosting: host,
      ...(authority === undefined ? {} : { verifyPublication: authority.verify, remoteExecution: true }) })
    await loads.restoreReservations()
    await host.reconcileBeforeServing()
    const local = buildProcedures({
      sessions,
      loadContext: input => loads.load({ kind: "user" }, input),
      machineFiles,
      drawContext: (contextId, view) => host.drawContext(contextId, view),
      actionTools: (audience) => host.actionTools(audience),
      releaseMachinePin: async () => {},
      reloadContext: (contextId, expectedFingerprint, retainedInvocationId) =>
        host.reload(contextId, expectedFingerprint, retainedInvocationId),
    })
    const localAction = makeActionProcedureResolver(host.invokeAction)
    const routed = remoteContexts === undefined || merger === undefined ? undefined
      : createRemoteProcedureRouter({ local, localAction, view: merger, remote: remoteContexts, localFacts: host.declaredFacts })
    const server = await world.dependencies.startServer({
      scope: runtime.scope("services"),
      socketPath: world.socketPath,
      writer,
      ...(merger === undefined ? {} : { snapshots: merger }),
      procedures: routed?.procedures ?? local,
      views: { get: (contextId, fingerprint) => host.views.get(contextId, fingerprint) ?? remoteContexts?.views.get(contextId, fingerprint) },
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
  const dependencies: WorldDependencies = { runtimeExecutable: process.execPath, gitExecutable: Bun.which("git")!,
    scenarioRunner: join(HERE, "fixtures/lifecycle/scenario-runner.ts"), startServer: startDaemonServer, discoveryWorker: inProcessDiscoveryWorker, ...overrides }
  const root = await realpath(await mkdtemp(join(tmpdir(), "tend-acceptance-")))
  try {
    const contextsRoot = join(root, "contexts"), stateDirectory = join(root, "state"), stateHome = join(root, "state-home"), home = join(root, "home"), socketPath = join(root, "tend.sock")
    for (const directory of [contextsRoot, stateHome, home]) await mkdir(directory)
    await writeFile(join(home, "github.json"), JSON.stringify({ pullRequests: [] }))
    await writeFile(join(home, "linear.json"), JSON.stringify({ tickets: [] }))
    const repository = await prepareRepository(root, dependencies.gitExecutable)
    const started = await boot({ contextsRoot, stateDirectory, socketPath, dependencies })
    const world: World = { root, contextsRoot, stateDirectory, stateHome, home, socketPath, repository, dependencies, ...started,
      restart: async () => { await world.runtime.dispose(); Object.assign(world, await boot(world)); await world.host.tick() } }
    running.push(world)
    return world
  } catch (error) { await rm(root, { recursive: true, force: true }); throw error }
}
export const rpc = async (
  world: World,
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

/** A mailbox page, in revision order. */
export const mailbox = async (world: World, id: string): Promise<any[]> =>
  (await expectOk(world, "sessions.messages", { id })).messages

export type ContextName = "workers" | "pr-reviewers" | "planner" | "shells" | "asker" | "answerer"
/** Copy the suite's terminal into a context directory; the returned source is how the context declares it. */
export const installTerminal = async (world: World, directory: string): Promise<{ import: string; terminal: string }> => {
  await mkdir(join(directory, "fixtures"), { recursive: true })
  await Promise.all([
    cp(join(HERE, "terminal.ts"), join(directory, "terminal.ts")),
    cp(join(HERE, "fixtures/events.ts"), join(directory, "fixtures/events.ts")),
  ])
  return { import: `import { acceptanceTerminal } from "./terminal"\n`, terminal: `acceptanceTerminal({ home: ${JSON.stringify(world.home)} })` }
}
export const installContext = async (world: World, name: ContextName): Promise<void> => {
  const directory = join(world.contextsRoot, name)
  const { import: terminalImport, terminal } = await installTerminal(world, directory)
  const program = `scenarioProgram(${JSON.stringify(world.dependencies.runtimeExecutable)}, ${JSON.stringify(world.dependencies.scenarioRunner)})`
  const prelude = `import { defineContext, local } from "tend"\n` + terminalImport
  const lifecycleFiles = (files: string[]) => files.map((file) => cp(join(HERE, "fixtures/lifecycle", file), join(directory, file)))
  const shipped = `
import { fixtureCommands } from "./fixtures/services"
import { createCommandRunner } from "./source/command"
const commands = tend => fixtureCommands({ home: ${JSON.stringify(world.home)}, repository: ${JSON.stringify(world.repository)}, gitExecutable: ${JSON.stringify(world.dependencies.gitExecutable)}, commands: createCommandRunner(tend) })
const launch = (item, prepared) => ({ executable: ${JSON.stringify(world.dependencies.runtimeExecutable)}, args: [${JSON.stringify(join(HERE, "fixtures/idle-process.ts"))}], ...(prepared ? { cwd: prepared.checkout } : {}) })
`
  const installShipped = () => Promise.all([
    cp(join(EXAMPLE_CONTEXTS, name), join(directory, "source"), { recursive: true }),
    cp(join(HERE, "fixtures/services.ts"), join(directory, "fixtures/services.ts")),
  ])
  const recipes: Record<Exclude<ContextName, "asker" | "answerer">, { copy: () => Promise<unknown>; body: string }> = {
    shells: { copy: () => Promise.all(lifecycleFiles(["scenario-program.ts"])), body: `
import { scenarioProgram } from "./scenario-program"
export default defineContext({ id: "shells", title: "Shells", machine: local({ terminal: ${terminal}, agent: ${program} }) })
` },
    workers: {
      copy: () => Promise.all([
        ...lifecycleFiles(["context.ts", "store.ts", "workspaces.ts", "scenario-program.ts"]),
        cp(join(EXAMPLE_CONTEXTS, "pr-reviewers/command.ts"), join(directory, "command.ts")),
      ]),
      body: `
import { lifecycleContext } from "./context"
import { lifecycleStore } from "./store"
import { lifecycleWorkspaces } from "./workspaces"
import { scenarioProgram, scenarioEnvironment } from "./scenario-program"
import { createCommandRunner } from "./command"
export default lifecycleContext({
  store: lifecycleStore(${JSON.stringify(statePath(world, "workers", "roster.json"))}),
  terminal: ${terminal}, program: ${program}, scenarioEnvironment: scenarioEnvironment(${JSON.stringify(world.home)}),
  workspaces: tend => lifecycleWorkspaces({ stateHome: ${JSON.stringify(statePath(world))}, repository: ${JSON.stringify(world.repository)}, gitExecutable: ${JSON.stringify(world.dependencies.gitExecutable)}, commands: createCommandRunner(tend) }),
})
` },
    "pr-reviewers": { copy: installShipped, body: shipped + `
import real, { observeReviewRequests, startReview, removeReviewCheckout, restoreReviewCheckout } from "./source/tend.context"
import { incomingPullRequests, pullRequestByNumber } from "./source/github"
import { createReviewWorkspaces } from "./source/workspaces"
const workspaces = tend => createReviewWorkspaces({ runner: commands(tend), environment: { XDG_STATE_HOME: ${JSON.stringify(world.stateHome)} } })
export default defineContext({ ...real, machine: local({ terminal: ${terminal} }),
  loop: { ...real.loop, run: (tend, ctx) => observeReviewRequests(tend, ctx, () => incomingPullRequests(commands(tend)), number => pullRequestByNumber(number, commands(tend))) },
  actions: { ...real.actions, review: { ...real.actions.review, run: (tend, input, ctx) => startReview(tend, ctx, input.number, workspaces(tend), number => pullRequestByNumber(number, commands(tend)), launch) } },
  sessionLifecycle: { remove: (tend, event) => removeReviewCheckout(tend, event.session, workspaces(tend)), restore: (tend, session) => restoreReviewCheckout(tend, session, workspaces(tend)) },
})
` },
    planner: { copy: installShipped, body: shipped + `
import real, { refreshPlanner, planTicket } from "./source/tend.context"
import { assignedLinearTickets } from "./source/linear"
export default defineContext({ ...real, machine: local({ terminal: ${terminal} }),
  loop: { ...real.loop, run: (tend, ctx) => refreshPlanner(tend, ctx, () => assignedLinearTickets(commands(tend))) },
  actions: { ...real.actions, plan: { ...real.actions.plan, run: (tend, input, ctx) => planTicket(tend, ctx, input.identifier, () => assignedLinearTickets(commands(tend)), launch) } },
})
` },
  }
  /* SDK-08: two contexts that speak only through a request. The asker opens
     one by its `ask` action and draws what its `ctx.asked` says; the
     answerer's ordinary loop settles what its `ctx.requests` holds — once
     the person drops the \`answer\` file in the world's home, so a test can
     stand a restart between the open and the settle. */
  const requestRecipes: Partial<Record<ContextName, { copy: () => Promise<unknown>; body: string }>> = {
    asker: { copy: async () => {}, body: `
export default defineContext({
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
export default defineContext({
  id: "answerer", title: "Answerer", machine: local({ terminal: ${terminal} }),
  loop: { every: "1s", async run(tend, ctx) {
    await tend.draw({ waiting: ctx.requests.map((request) => request.id) })
    if (!existsSync(${JSON.stringify(join(world.home, "answer"))})) return
    for (const request of ctx.requests) await tend.requests.settle({ id: request.id, result: { done: request.input.goal } })
  } },
})
` },
  }
  const recipe = requestRecipes[name] ?? recipes[name as Exclude<ContextName, "asker" | "answerer">]
  await recipe.copy()
  await writeFile(join(directory, "tend.context.ts"), prelude + recipe.body)
  await world.host.tick()
}
export const reloadContext = async (
  world: World,
  name: ContextName,
): Promise<void> => {
  const file = join(world.contextsRoot, name, "tend.context.ts")
  await writeFile(file, `${await Bun.file(file).text()}\n// another turn\n`)
  await world.host.tick()
  const pending = world.writer
    .current()
    .contexts.find((context) => context.id === name)?.pendingVersion
  if (pending === null || pending === undefined) {
    throw new Error(`${name} did not offer a new version to reload`)
  }
  await world.host.reload(name, pending.fingerprint)
}

// ---------------------------------------------------------------------------
// Reading the world
// ---------------------------------------------------------------------------

/** The document's own session record, stamped with the context it sits under. */
export type LiveSession = SessionRecord & { contextId: string }

/** What a context most recently drew into its region. */
export const region = (world: World, contextId: string): any =>
  world.writer.current().contexts.find((context) => context.id === contextId)
    ?.draw ?? null

export const liveSessions = (world: World): LiveSession[] =>
  world.writer
    .current()
    .contexts.flatMap((context) =>
      context.sessions.map((session) => ({ ...session, contextId: context.id })),
    )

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
    .archived.map((entry) => ({ ...entry.session, contextId: entry.contextId }))

export const events = (world: World): AcceptanceEvent[] => readEvents(world.home)

export const setPullRequests = (
  world: World,
  pullRequests: unknown[],
): Promise<number> =>
  Bun.write(join(world.home, "github.json"), JSON.stringify({ pullRequests }))

export const setTickets = (world: World, tickets: unknown[]): Promise<number> =>
  Bun.write(join(world.home, "linear.json"), JSON.stringify({ tickets }))

// ---------------------------------------------------------------------------
// Bounded waiting — no acceptance test may hang
// ---------------------------------------------------------------------------

const WAIT_MS = 20_000

/** Every acceptance test carries its own bound; none may run away. */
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

/** The lines one agent script wrote — its whole observable behaviour. */
export const agentLog = (world: World, tag?: string): AcceptanceEvent[] =>
  events(world).filter(
    (event) => event.kind === "agent" && (tag === undefined || event.tag === tag),
  )

/** The `count`-th time the agent logged `step` — one, unless a revive made it repeat. */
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

/** The daemon's own poll must see the process gone before `alive` may be believed. */
export const waitForRest = (world: World, sessionId: string): Promise<true> =>
  until(`session ${sessionId} to be observed resting`, async () => {
    await world.sessions.pollOnce()
    return sessionById(world, sessionId).alive ? undefined : true
  })

/** Managed state on disk, at the paths the lifecycle fixture declares. */
export const statePath = (world: World, ...parts: string[]): string =>
  join(world.stateHome, "tend", ...parts)

/** A Worker's isolated workspace directory, or a path beneath it. */
export const workspacePath = (world: World, slot: string, ...parts: string[]): string =>
  statePath(world, "workers", "workspaces", slot, ...parts)

export const exists = (path: string): boolean => existsSync(path)

const roster = (world: World) => lifecycleStore(statePath(world, "workers", "roster.json")).read()
export const rosterEntries = async (world: World): Promise<Worker[]> => (await roster(world)).entries
export const cleanupIntents = async (world: World) => (await roster(world)).cleanup
export const delegateWorker = async (world: World, input: {
  role: "frontline" | "background"; goal: string; scenario: Scenario; model?: string
  workspace?: { mode: "isolated" | "shared"; branch?: string }
  /** The shape the new Worker's card will stand on (WB-01). */
  link?: { session?: string; board: string; shape: string }
}): Promise<{ sessionId: string; slot: string }> => {
  const accepted = await expectOk(world, "actions.workers.delegate", { ...input, scenario: JSON.stringify(input.scenario) })
  return until(`accepted Worker ${accepted.slot} to launch`, async () => {
    const inspected = await expectOk(world, "actions.workers.inspect", {})
    const worker = inspected.workers.find((entry: any) => entry.slot === accepted.slot)
    if (worker?.failure) throw new Error(worker.failure.message)
    return typeof worker?.sessionId === "string" ? { slot: accepted.slot, sessionId: worker.sessionId } : undefined
  })
}
export const seedLostIntent = async (world: World, slot: string): Promise<void> => {
  await expectOk(world, "actions.workers.admitPending", { slot })
}
