import { createDaemonRuntime, type DaemonRuntime } from "../../apps/daemon/src/runtime/daemon-runtime"
/**
 * The acceptance world: a real daemon, on a real unix socket, over real state.
 *
 * This is `apps/daemon/src/test-support/walking-skeleton.test.ts`'s harness — the same `openStateWriter`
 * / `createSessionHost` / `startContextHosting` / `startDaemonServer` wiring,
 * the same raw-wire RPC — extracted so the acceptance suite can share it and
 * given the three things the runbook needs that the skeleton did not:
 *
 * - a daemon **restart** on the same state directory (A14);
 * - a private `XDG_STATE_HOME`, so Brian's roster, cleanup queue and managed
 *   clones land in real files at the runbook's real paths;
 * - fixture `gh`/`linear` binaries and a local git transport, so his readers
 *   and his clones run for real without a network or an account.
 *
 * Nothing here fakes Tend. The only doubles in the suite are the model
 * (deterministic bun agent scripts), the machine (a local terminal), and the
 * two external services.
 */

import { cp, mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises"
import { chmodSync, existsSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"

import { startContextHosting, type ContextHost } from "../../apps/daemon/src/contexts/context-hosting"
import {
  createConversationHost,
  type ConversationHost,
} from "../../apps/daemon/src/conversations/conversation-host"
import { startDaemonServer, type DaemonServer } from "../../apps/daemon/src/transport/daemon-server"
import { buildProcedures, makeActionProcedureResolver } from "../../apps/daemon/src/transport/procedures"
import { createMachineFileStore } from "../../apps/daemon/src/machines/machine-files"
import { createSessionHost, type SessionHost } from "../../apps/daemon/src/sessions/session-host"
import { openStateWriter, type StateWriter } from "../../apps/daemon/src/state/state-writer"
import type { Terminal } from "../../packages/tend/src/index"
import {
  acceptanceTerminal,
  readEvents,
  stopEveryProcess,
  type AcceptanceEvent,
} from "./terminal"

/** The adapter is copied into each context directory, where it cannot import
 *  the SDK. This is the pin that it still implements the SDK's interface. */
const terminalImplementsTheAdapter: (options?: { id?: string }) => Terminal =
  acceptanceTerminal
void terminalImplementsTheAdapter

const HERE = dirname(Bun.fileURLToPath(import.meta.url))

export const BRIAN_SETUP_ROOT =
  process.env.BRIAN_SETUP_ROOT ?? "/Users/brianmeier/dev/ai-sharing/brian-setup"

/** Where Brian's contexts live, as the fixture context files import them. */
export const BRIAN_CONTEXTS = join(BRIAN_SETUP_ROOT, "tend", "contexts")
export const EXAMPLE_CONTEXTS = join(HERE, "../../examples/contexts")

export const FIXTURE_BRANCH = "feature/pr-101"

export type RawAnswer = { status: number; body: any }

export type World = {
  readonly root: string
  readonly contextsRoot: string
  readonly stateDirectory: string
  readonly stateHome: string
  readonly home: string
  readonly socketPath: string
  runtime: DaemonRuntime
  writer: StateWriter
  host: ContextHost
  server: DaemonServer
  sessions: SessionHost
  conversations: ConversationHost
  /** Stop the daemon and boot a new one on the same durable state. */
  restart(): Promise<void>
}

const running: World[] = []
const environmentStack: Array<Array<[string, string | undefined]>> = []

/**
 * Bun resolves a spawn's executable against the PATH it started with, not the
 * one in `process.env` now, so a fixture `gh` placed on the path at test time
 * would never be found. This makes children inherit the environment as it
 * actually stands — nothing more; a spawn that already names its own `env`
 * keeps it. Applied only inside the acceptance suite.
 */
let spawnPatched = false
let originalSpawn: typeof Bun.spawn | undefined
const inheritCurrentEnvironment = (): void => {
  if (spawnPatched) return
  spawnPatched = true
  originalSpawn = Bun.spawn
  const native = Bun.spawn.bind(Bun)
  ;(Bun as { spawn: unknown }).spawn = (
    argv: unknown,
    options: { env?: unknown } = {},
  ) =>
    (native as (a: unknown, o: unknown) => unknown)(argv, {
      ...options,
      env: options.env ?? { ...process.env },
    })
}

const setEnvironment = (values: Record<string, string>): void => {
  const restored: Array<[string, string | undefined]> = []
  for (const [key, value] of Object.entries(values)) {
    restored.push([key, process.env[key]])
    process.env[key] = value
  }
  environmentStack.push(restored)
}

/** Tear every world down: children first, then the daemon, then the env. */
export const closeWorlds = async (): Promise<void> => {
  for (const world of running.splice(0)) {
    stopEveryProcess(world.home)
    await world.runtime.dispose()
    await rm(world.root, { recursive: true, force: true })
  }
  for (const restored of environmentStack.splice(0).reverse()) {
    for (const [key, value] of restored) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
  }
  if (originalSpawn !== undefined) {
    Bun.spawn = originalSpawn
    originalSpawn = undefined
    spawnPatched = false
  }
}

const git = async (
  argv: readonly string[],
  cwd: string,
): Promise<void> => {
  const child = Bun.spawn(["git", ...argv], {
    cwd,
    stdin: "ignore",
    stdout: "pipe",
    stderr: "pipe",
  })
  const [code, stderr] = await Promise.all([
    child.exited,
    new Response(child.stderr).text(),
  ])
  if (code !== 0) {
    throw new Error(`git ${argv.join(" ")} failed: ${stderr.trim()}`)
  }
}

/**
 * Two bare repositories standing in for the two origins Brian's contexts
 * manage. They are read-only and identical for every test, so one pair per
 * process keeps the suite's clone cost to the clones themselves.
 */
let fixtureRepositories: Promise<{ monorepo: string; aiSharing: string }> | undefined

const buildFixtureRepositories = async (): Promise<{
  monorepo: string
  aiSharing: string
}> => {
  const root = await mkdtemp(join(tmpdir(), "tend-acceptance-origins-"))
  /* They outlive every world in this process, so the process itself owns
     their removal — the suite leaves nothing in the temp directory. */
  process.on("exit", () => rmSync(root, { recursive: true, force: true }))
  const make = async (name: string): Promise<string> => {
    const source = join(root, `${name}-source`)
    await mkdir(source, { recursive: true })
    await git(["init", "-q", "-b", "main", "."], source)
    await writeFile(join(source, "README.md"), `${name}\n`)
    await git(["add", "-A"], source)
    await git(
      ["-c", "user.email=a@b.c", "-c", "user.name=tend", "commit", "-qm", "main"],
      source,
    )
    await git(["checkout", "-q", "-b", FIXTURE_BRANCH], source)
    await writeFile(join(source, "CHANGE.md"), "the pull request\n")
    await git(["add", "-A"], source)
    await git(
      ["-c", "user.email=a@b.c", "-c", "user.name=tend", "commit", "-qm", "pr"],
      source,
    )
    const bare = join(root, `${name}.git`)
    await git(["clone", "-q", "--bare", source, bare], root)
    /* `--filter=blob:none` is a partial clone: the checkout then fetches the
       blobs it needs by object id, which an ordinary server refuses. */
    await git(["config", "uploadpack.allowFilter", "true"], bare)
    await git(["config", "uploadpack.allowAnySHA1InWant", "true"], bare)
    return bare
  }
  return { monorepo: await make("monorepo"), aiSharing: await make("ai-sharing") }
}

const originRepositories = (): Promise<{ monorepo: string; aiSharing: string }> => {
  fixtureRepositories ??= buildFixtureRepositories()
  return fixtureRepositories
}

const writeShim = async (path: string, target: string): Promise<void> => {
  await writeFile(
    path,
    `#!/bin/sh\nexec ${JSON.stringify(process.execPath)} ${JSON.stringify(target)} "$@"\n`,
  )
  chmodSync(path, 0o755)
}

const boot = async (world: {
  contextsRoot: string
  stateDirectory: string
  socketPath: string
}): Promise<{
  runtime: DaemonRuntime
  writer: StateWriter
  host: ContextHost
  server: DaemonServer
  sessions: SessionHost
  conversations: ConversationHost
}> => {
  const runtime = createDaemonRuntime()
  try {
    const writer = await openStateWriter({ stateDirectory: world.stateDirectory })
    runtime.own(() => writer.close(), "writer")
    const sessions = createSessionHost({ writer, socketPath: world.socketPath })
    runtime.own(() => sessions.stop())
    const machineFiles = createMachineFileStore({
      machineId: "local",
      directory: join(world.stateDirectory, "files"),
    })
    runtime.own(() => machineFiles.stop())
    const conversations = createConversationHost({
      writer,
      socketPath: world.socketPath,
      conversationsDirectory: join(world.stateDirectory, "conversations"),
      files: machineFiles,
    })
    runtime.own(() => conversations.stop())
    await conversations.bootReconcile()
    sessions.wireConversations(conversations)
    const host = startContextHosting({
      runtime,
      contextsRoot: world.contextsRoot,
      stateDirectory: world.stateDirectory,
      writer,
      pollIntervalMs: 0,
      sessions,
    })
    runtime.own(() => host.stop())
    sessions.wireHosting(host)
    const server = await startDaemonServer({
      socketPath: world.socketPath,
      writer,
      procedures: buildProcedures({
        sessions,
        machineFiles,
        drawContext: (contextId, view) => host.drawContext(contextId, view),
        actionTools: (audience) => host.actionTools(audience),
        releaseMachinePin: async () => {},
        reloadContext: (contextId, expectedFingerprint, retainedInvocationId) =>
          host.reload(contextId, expectedFingerprint, retainedInvocationId),
      }),
      views: host.views,
      conversations,
      resolveAgent: (token) => sessions.resolveAgent(token),
      resolveStartingAgent: (token) => sessions.resolveStartingAgent(token),
      resolveProcedure: makeActionProcedureResolver(host.invokeAction),
    })
    runtime.own(() => server.stop())
    return { runtime, writer, host, server, sessions, conversations }
  } catch (error) {
    try { await runtime.dispose() }
    catch (cleanup) { throw new AggregateError([error, cleanup], "Acceptance boot and cleanup failed.") }
    throw error
  }
}

export const openWorld = async (): Promise<World> => {
  inheritCurrentEnvironment()
  /* Canonical: Brian's managed roots resolve their own real paths before
     recording them, and the test's expectations must speak the same one. */
  const root = await realpath(await mkdtemp(join(tmpdir(), "tend-acceptance-")))
  const contextsRoot = join(root, "contexts")
  const stateDirectory = join(root, "state")
  const stateHome = join(root, "state-home")
  const home = join(root, "home")
  const binDirectory = join(root, "bin")
  const socketPath = join(root, "tend.sock")
  for (const directory of [contextsRoot, stateHome, home, binDirectory]) {
    await mkdir(directory, { recursive: true, mode: 0o700 })
  }

  const origins = await originRepositories()
  await writeShim(join(binDirectory, "gh"), join(HERE, "bin", "gh.ts"))
  await writeShim(join(binDirectory, "linear"), join(HERE, "bin", "linear.ts"))
  await writeShim(join(binDirectory, "git-ssh"), join(HERE, "bin", "git-ssh.ts"))
  await writeShim(join(binDirectory, "pi"), join(HERE, "bin", "pi.ts"))
  await writeFile(join(home, "github.json"), JSON.stringify({ pullRequests: [] }))
  await writeFile(join(home, "linear.json"), JSON.stringify({ tickets: [] }))

  setEnvironment({
    /* Brian's roster, cleanup queue and managed clones land here — the
       runbook's `$STATE`, in a directory this test owns. */
    XDG_STATE_HOME: stateHome,
    PATH: `${binDirectory}:${process.env.PATH ?? ""}`,
    TEND_A_HOME: home,
    TEND_A_AGENTS: join(HERE, "agents"),
    TEND_A_GITHUB: join(home, "github.json"),
    TEND_A_LINEAR: join(home, "linear.json"),
    TEND_A_MONOREPO: origins.monorepo,
    TEND_A_AI_SHARING: origins.aiSharing,
    GIT_SSH_COMMAND: join(binDirectory, "git-ssh"),
  })

  const started = await boot({ contextsRoot, stateDirectory, socketPath })
  const world: World = {
    root,
    contextsRoot,
    stateDirectory,
    stateHome,
    home,
    socketPath,
    ...started,
    restart: async () => {
      await world.runtime.dispose()
      const rebooted = await boot({ contextsRoot, stateDirectory, socketPath })
      world.runtime = rebooted.runtime
      world.writer = rebooted.writer
      world.host = rebooted.host
      world.server = rebooted.server
      world.sessions = rebooted.sessions
      world.conversations = rebooted.conversations
      await world.host.tick()
    },
  }
  running.push(world)
  return world
}

// ---------------------------------------------------------------------------
// The wire
// ---------------------------------------------------------------------------

/** One RPC over the real socket: no credential is the user, a token is that
 *  session's agent — exactly the runbook's two callers. */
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

// ---------------------------------------------------------------------------
// Fixture contexts — Brian's contexts, on a local machine
// ---------------------------------------------------------------------------

/**
 * One of Brian's real context directories, installed the way he installs it —
 * whole, with its vendored `lib/` — and re-declared onto this suite's
 * terminal. A context's import graph must stay inside its own directory, so
 * the copy is not a convenience: it is the shape of a real installation.
 *
 * Only the machine line is the suite's. The loop, the actions, the arrival
 * and lifecycle hooks and every controller they close over are his modules,
 * bundled and evaluated by the daemon's own context builder.
 */
const FIXTURE_ENTRY = `import { defineContext, local } from "tend"
import real from "./source/tend.context"
import { acceptanceTerminal } from "./terminal"

const agent = {
  id: "acceptance-worker",
  command: ({ sessionFile }: { sessionFile: string }) => ({
    executable: ${JSON.stringify(process.execPath)},
    args: [${JSON.stringify(join(HERE, "agents", "fake-pi.ts"))}, "--mode", "rpc", "--session", sessionFile, "--acceptance-worker"],
  }),
}

export default defineContext({
  ...real,
  machine: local({ terminal: acceptanceTerminal(), agent }),
})
`

export type ContextName =
  | "workers"
  | "pr-reviewers"
  | "planner"
  | "pr-babysitters"
  | "shells"

export const installContext = async (
  world: World,
  name: ContextName,
  options: { sourceRoot?: string } = {},
): Promise<void> => {
  const directory = join(world.contextsRoot, name)
  await mkdir(directory, { recursive: true })
  /* His `lib` is a symlink to the one shared copy; an install resolves it,
     and so does this — the context's graph must live inside the context. */
  await cp(join(options.sourceRoot ?? BRIAN_CONTEXTS, name), join(directory, "source"), {
    recursive: true,
    dereference: true,
  })
  await cp(join(HERE, "terminal.ts"), join(directory, "terminal.ts"))
  await writeFile(join(directory, "tend.context.ts"), FIXTURE_ENTRY)
  await world.host.tick()
}

/**
 * An instruction for an agent script, written into the goal it is delegated
 * with. Base64 so a plan may itself contain a plan without closing the outer
 * brackets — the goal is the only channel a delegated Worker really has.
 */
export const instruct = (name: string, value: unknown): string =>
  `[[${name}:${Buffer.from(JSON.stringify(value)).toString("base64")}]]`

/**
 * Another real loop turn. An edit only makes a new version *pending* — Tend
 * never swaps running code behind the author's back — so this takes the same
 * explicit reload the app's affordance takes, and the reactivated context
 * runs its loop again.
 */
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

export type LiveSession = {
  id: string
  displayName: string
  alive: boolean
  token: string
  contextId: string
  launch: { executable: string; args?: string[]; cwd?: string }
  terminalSessionId: string | null
  run?: {
    kind: "conversation"
    sessionFile: string
    configured?: { model?: { provider: string; modelId: string } }
  }
  card: Record<string, unknown>
  lifecycleOwner?: { contextId: string } | null
}

/** What a context most recently drew into its region. */
export const region = (world: World, contextId: string): any =>
  world.writer.current().contexts.find((context) => context.id === contextId)
    ?.draw ?? null

export const liveSessions = (world: World): LiveSession[] =>
  world.writer
    .current()
    .contexts.flatMap((context) =>
      context.sessions.map((session) => ({
        ...(session as unknown as LiveSession),
        contextId: context.id,
      })),
    )

export const sessionById = (world: World, id: string): LiveSession => {
  const found = liveSessions(world).find((session) => session.id === id)
  if (found === undefined) throw new Error(`no live session ${id}`)
  return found
}

export const archivedSessions = (world: World): LiveSession[] =>
  world.writer
    .current()
    .archived.map((entry) => ({
      ...(entry.session as unknown as LiveSession),
      contextId: entry.contextId,
    }))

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

export const waitForAgent = (
  world: World,
  tag: string,
  step: string,
): Promise<AcceptanceEvent> =>
  until(`agent ${tag} to reach ${step}`, () =>
    agentLog(world, tag).find((event) => event.step === step),
  )

/** Managed state on disk, at the runbook's own paths. */
export const statePath = (world: World, ...parts: string[]): string =>
  join(world.stateHome, "tend", ...parts)

export const exists = (path: string): boolean => existsSync(path)

const readJson = async <T>(path: string): Promise<T> =>
  JSON.parse(await Bun.file(path).text()) as T

export const rosterEntries = async (world: World): Promise<any[]> => {
  const file = statePath(world, "workers", "roster.json")
  if (!existsSync(file)) return []
  return (await readJson<{ entries: any[] }>(file)).entries
}

/** Admission acknowledges a durable slot; its session arrives asynchronously. */
export const delegateWorker = async (
  world: World,
  input: Record<string, unknown>,
): Promise<{ sessionId: string; slot: string }> => {
  const accepted = await expectOk(world, "actions.workers.delegate", input)
  if (accepted.status !== "accepted" || typeof accepted.slot !== "string") {
    throw new Error(`Worker delegation was not admitted: ${JSON.stringify(accepted)}`)
  }
  return until(`accepted Worker ${accepted.slot} to launch`, async () => {
    const inspected = await expectOk(world, "actions.workers.inspect", {})
    const worker = inspected.workers.find((entry: any) => entry.slot === accepted.slot)
    if (worker?.failure !== undefined) throw new Error(worker.failure.message)
    return typeof worker?.sessionId === "string"
      ? { slot: accepted.slot, sessionId: worker.sessionId }
      : undefined
  })
}

export const cleanupIntents = async (world: World): Promise<any[]> => {
  const file = statePath(world, "workers", "cleanup.json")
  if (!existsSync(file)) return []
  return (await readJson<{ intents: any[] }>(file)).intents
}
