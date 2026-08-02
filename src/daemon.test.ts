import { expect, test } from "bun:test"
import {
  mkdir,
  mkdtemp,
  lstat,
  readFile,
  rm,
  stat,
  symlink,
  writeFile,
} from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import {
  Deferred,
  Effect,
  Exit,
  Fiber,
  Option,
  Scope,
  Stream,
} from "effect"
import {
  makeJsonSessionRegistryStore,
  makeTendClient,
  serveTendApi,
  startTendDaemon,
  startTendClient,
  startTendRuntime,
  type CanvasSnapshot,
  type SessionTransport,
  type TendCanvasState,
} from "./index"
import {
  artifactStorePathForRegistry,
  companionConversationRootForRegistry,
} from "./daemon"
import { TEND_BUILD_ID } from "./wire-vocabulary"
import {
  makeAgentCapabilityManager,
  readAgentCapability,
} from "./agent-bridge"
import {
  createDefaultTendWireClient,
  TendWireError,
} from "../examples/profiles/pi-personal-subscription/wire-client"
import { expectFrozen } from "./test-frozen"

const writeContext = async (
  contextsDirectory: string,
  directoryName: string,
  definition: { readonly id: string; readonly title: string },
) => {
  const directory = join(contextsDirectory, directoryName)
  await mkdir(directory)
  await writeFile(
    join(directory, "tend.context.ts"),
    [
      `import { defineContext } from "tend"`,
      `export default defineContext(${JSON.stringify(definition)})`,
    ].join("\n"),
  )
}

const nextSnapshotMatching = (
  snapshots: Stream.Stream<CanvasSnapshot, unknown>,
  predicate: (snapshot: CanvasSnapshot) => boolean,
) =>
  snapshots.pipe(
    Stream.filter(predicate),
    Stream.runHead,
    Effect.flatMap(
      Option.match({
        onNone: () => Effect.dieMessage("snapshot stream ended"),
        onSome: Effect.succeed,
      }),
    ),
    Effect.timeout("2 seconds"),
  )

const nextCanvasStateMatching = (
  states: Stream.Stream<TendCanvasState, unknown>,
  predicate: (state: TendCanvasState) => boolean,
) =>
  states.pipe(
    Stream.filter(predicate),
    Stream.runHead,
    Effect.flatMap(
      Option.match({
        onNone: () => Effect.dieMessage("canvas state stream ended"),
        onSome: Effect.succeed,
      }),
    ),
    Effect.timeout("2 seconds"),
  )

test("each session registry owns a distinct sibling artifact store", () => {
  expect(artifactStorePathForRegistry("/tmp/tend/sessions.json")).toBe(
    "/tmp/tend/sessions.json.artifacts.json",
  )
  expect(artifactStorePathForRegistry("/tmp/tend/artifacts.json")).toBe(
    "/tmp/tend/artifacts.json.artifacts.json",
  )
})

test("one persistent Unix-socket client uses the daemon session API and receives live snapshots", async () => {
  const root = await mkdtemp(join(tmpdir(), "tend-daemon-"))
  const contextsDirectory = join(root, "contexts")
  const registryPath = join(root, "sessions.json")
  const socketPath = join(root, "tend.sock")
  const liveZellijIds = new Set<string>()
  const sentInputs: Array<readonly [string, string]> = []

  try {
    await mkdir(contextsDirectory)
    await writeContext(contextsDirectory, "workers", {
      id: "workers",
      title: "Workers",
    })
    const sessionTransport: SessionTransport = {
      close: (zellijSessionId) =>
        Effect.sync(() => {
          liveZellijIds.delete(zellijSessionId)
        }),
      create: ({ zellijSessionId }) =>
        Effect.sync(() => {
          liveZellijIds.add(zellijSessionId)
        }),
      list: Effect.sync(() => new Set(liveZellijIds)),
      sendInput: (zellijSessionId, input) =>
        Effect.sync(() => {
          sentInputs.push([zellijSessionId, input])
        }),
    }

    const result = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const runtime = yield* startTendRuntime({
            stateRoot: join(contextsDirectory, "state-root"),
            contextsDirectory,
            sessions: {
              generateId: () => "zellij-1",
              store: makeJsonSessionRegistryStore(registryPath),
              transport: sessionTransport,
            },
          })
          yield* nextSnapshotMatching(
            runtime.snapshots,
            (snapshot) =>
              snapshot.contexts[0]?.availability === "active",
          )
          yield* serveTendApi({
            daemonInstanceId: "daemon-1",
            runtime,
            socketPath,
          })
          const client = makeTendClient({
            generateId: () => "client-session-1",
            socketPath,
          })
          const createdSnapshot = yield* nextSnapshotMatching(
            client.snapshots,
            (snapshot) =>
              snapshot.contexts[0]?.sessions[0]?.id ===
              "client-session-1",
          ).pipe(Effect.forkScoped)

          const created = yield* client.toolkit.sessions.create({
            contextId: "workers",
            launch: { executable: "codex", args: [] },
          })
          const inputResponse = yield* Effect.promise(() =>
            fetch("http://localhost/v1/sessions/input", {
              unix: socketPath,
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({
                sessionId: "client-session-1",
                input: "Please continue.",
              }),
            }),
          )
          const snapshot = yield* createdSnapshot
          const displayNameSnapshot = yield* nextSnapshotMatching(
            client.snapshots,
            (next) =>
              next.contexts[0]?.sessions[0]?.displayName ===
              "Refine session metadata",
          ).pipe(Effect.forkScoped)
          const renamed = yield* client.toolkit.sessions.setDisplayName({
            sessionId: "client-session-1",
            displayName: "Refine session metadata",
          })
          const namedSnapshot = yield* displayNameSnapshot
          const reviewerSnapshot = yield* nextSnapshotMatching(
            client.snapshots,
            (next) =>
              next.contexts.some(
                (context) => context.id === "reviewers",
              ),
          ).pipe(Effect.forkScoped)
          yield* Effect.promise(() =>
            writeContext(contextsDirectory, "reviewers", {
              id: "reviewers",
              title: "Reviewers",
            }),
          )
          yield* reviewerSnapshot
          const transferred = yield* client.toolkit.sessions.transfer({
            sessionId: "client-session-1",
            toContextId: "reviewers",
          })
          const archived = yield* client.toolkit.sessions.archive({
            sessionId: "client-session-1",
          })
          const inventory = yield* client.toolkit.sessions.inspect()
          const restored = yield* client.toolkit.sessions.restore({
            sessionId: "client-session-1",
          })
          return {
            archived,
            created,
            inventory,
            inputStatus: inputResponse.status,
            inputBody: yield* Effect.promise(
              () => inputResponse.json() as Promise<unknown>,
            ),
            restored,
            renamed,
            namedSnapshot,
            snapshot,
            transferred,
            directoryMode: (yield* Effect.promise(() => stat(root)))
              .mode & 0o777,
            lockMode: (yield* Effect.promise(() =>
              stat(`${socketPath}.lock`),
            )).mode & 0o777,
            socketMode: (yield* Effect.promise(() => stat(socketPath)))
              .mode & 0o777,
          }
        }),
      ),
    )

    expect(result.created).toEqual({
      id: "client-session-1",
      attachmentId: "tend-zellij-1",
      contextId: "workers",
      archived: false,
      lifecycle: "alive",
      revivable: true,
    })
    expect(result.inputStatus).toBe(200)
    expect(result.inputBody).toEqual({
      protocolVersion: 1,
      ok: true,
      result: { delivered: true },
    })
    expect(sentInputs).toEqual([
      ["tend-zellij-1", "Please continue."],
    ])
    expect(result.snapshot.contexts[0]?.sessions).toEqual([
      {
        id: "client-session-1",
        attachmentId: "tend-zellij-1",
        lifecycle: "alive",
        revivable: true,
      },
    ])
    expect(result.renamed).toMatchObject({
      id: "client-session-1",
      displayName: "Refine session metadata",
    })
    expect(result.namedSnapshot.contexts[0]?.sessions[0]).toMatchObject({
      id: "client-session-1",
      displayName: "Refine session metadata",
    })
    expect(result.transferred.contextId).toBe("reviewers")
    expect(result.archived.archived).toBe(true)
    expect(result.inventory.sessions).toEqual([
      {
        id: "client-session-1",
        attachmentId: "tend-zellij-1",
        contextId: "reviewers",
        archived: true,
        displayName: "Refine session metadata",
        lifecycle: "missing",
      },
    ])
    expect(result.restored).toMatchObject({
      id: "client-session-1",
      contextId: "reviewers",
      archived: false,
    })
    expect([
      result.created.attachmentId,
      result.snapshot.contexts[0]?.sessions[0]?.attachmentId,
      result.transferred.attachmentId,
      result.archived.attachmentId,
      result.inventory.sessions[0]?.attachmentId,
      result.restored.attachmentId,
    ]).toEqual(Array(6).fill("tend-zellij-1"))
    expect(result.socketMode).toBe(0o600)
    expect(result.directoryMode).toBe(0o700)
    expect(result.lockMode).toBe(0o600)
    expectFrozen(result.created)
    expectFrozen(result.snapshot)
    expectFrozen(result.snapshot.contexts)
    expectFrozen(result.snapshot.contexts[0])
    expectFrozen(result.snapshot.contexts[0]?.sessions)
    expect(
      JSON.parse(await readFile(registryPath, "utf8")),
    ).toMatchObject({
      sessions: [
        {
          id: "client-session-1",
          contextId: "reviewers",
          archived: false,
        },
      ],
    })
    await expect(stat(socketPath)).rejects.toThrow()
    await expect(stat(`${socketPath}.lock`)).rejects.toThrow()
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test("the daemon starts one Context Builder through a safe dedicated endpoint", async () => {
  const root = await mkdtemp(join(tmpdir(), "tend-daemon-builder-"))
  const contextsDirectory = join(root, "contexts")
  const socketPath = join(root, "tend.sock")
  let launches = 0
  const liveSessions = new Set<string>()

  try {
    await mkdir(contextsDirectory)

    const result = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const runtime = yield* startTendRuntime({
            stateRoot: join(contextsDirectory, "state-root"),
            // The program is user configuration; this route's job is the
            // session around it, so the seam stands in for a profile here.
            contextBuilderAdapter: {
              launch: ({ initialPrompt }) => ({
                executable: "builder-harness",
                args: [initialPrompt],
              }),
            },
            contextsDirectory,
            repositoryPath: root,
            sessions: {
              generateId: () => "builder-transport",
              store: makeJsonSessionRegistryStore(
                join(root, "sessions.json"),
              ),
              transport: {
                create: ({ zellijSessionId }) =>
                  Effect.sync(() => {
                    launches += 1
                    liveSessions.add(zellijSessionId)
                  }),
                list: Effect.sync(() => new Set(liveSessions)),
              },
            },
          })
          yield* serveTendApi({
            daemonInstanceId: "daemon-builder",
            runtime,
            socketPath,
          })

          const start = () =>
            Effect.promise(() =>
              fetch("http://localhost/v1/context-builder/start", {
                method: "POST",
                unix: socketPath,
              }),
            )
          const firstResponse = yield* start()
          const firstBody = yield* Effect.promise(
            () => firstResponse.json() as Promise<unknown>,
          )
          const client = makeTendClient({ socketPath })
          const second = yield* client.startContextBuilder()
          const inventory = yield* client.toolkit.sessions.inspect()
          return {
            firstBody,
            firstStatus: firstResponse.status,
            inventory,
            second,
          }
        }),
      ),
    )

    expect(result.firstStatus).toBe(200)
    expect(result.firstBody).toEqual({
      protocolVersion: 1,
      ok: true,
      result: {
        id: "context-builder",
        name: "Context Builder",
        attachmentId: "tend-builder-transport",
      },
    })
    expect(result.second).toEqual({
      id: "context-builder",
      name: "Context Builder",
      attachmentId: "tend-builder-transport",
    })
    expect(result.inventory.sessions).toEqual([])
    expect(launches).toBe(1)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test("a daemon with no builder profile installed runs fine and says the Context Builder is unavailable", async () => {
  const root = await mkdtemp(join(tmpdir(), "tend-daemon-no-builder-"))
  const contextsDirectory = join(root, "contexts")
  const socketPath = join(root, "tend.sock")

  try {
    // `profiles/` beside it is where a builder program would be; nothing put
    // one there, which is the ordinary state of a fresh installation.
    await mkdir(contextsDirectory)

    const result = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const runtime = yield* startTendRuntime({
            stateRoot: join(root, "state"),
            contextsDirectory,
            repositoryPath: root,
          })
          yield* serveTendApi({
            daemonInstanceId: "daemon-no-builder",
            runtime,
            socketPath,
          })

          const response = yield* Effect.promise(() =>
            fetch("http://localhost/v1/context-builder/start", {
              method: "POST",
              unix: socketPath,
            }),
          )
          const body = yield* Effect.promise(
            () => response.json() as Promise<unknown>,
          )
          const health = yield* Effect.promise(() =>
            fetch("http://localhost/v1/health", { unix: socketPath }),
          )
          const inventory = yield* makeTendClient({ socketPath }).toolkit
            .sessions.inspect()
          return {
            body,
            healthStatus: health.status,
            inventory,
            status: response.status,
          }
        }),
      ),
    )

    expect(result.body).toEqual({
      protocolVersion: 1,
      ok: false,
      error: {
        code: "context-builder-unavailable",
        message: "No Context Builder program is installed.",
      },
    })
    // The daemon is not degraded by the absence — it serves everything else.
    expect(result.healthStatus).toBe(200)
    expect(result.inventory.sessions).toEqual([])
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test("a daemon whose builder profile is installed starts the Context Builder through it", async () => {
  const root = await mkdtemp(join(tmpdir(), "tend-daemon-builder-profile-"))
  const contextsDirectory = join(root, "contexts")
  const socketPath = join(root, "tend.sock")
  const launches: Array<{ readonly args: readonly string[] }> = []
  const liveSessions = new Set<string>()

  try {
    await mkdir(contextsDirectory)
    await mkdir(join(root, "profiles", "context-builder"), { recursive: true })
    await Bun.write(
      join(root, "profiles", "context-builder", "tend.builder.ts"),
      `export default (tend) => ({
         launch: ({ initialPrompt }) => ({
           executable: "/usr/bin/env",
           args: ["installed-agent", tend.stateDirectory("context-builder"), initialPrompt],
         }),
       })
      `,
    )

    const result = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const runtime = yield* startTendRuntime({
            stateRoot: join(root, "state"),
            contextsDirectory,
            repositoryPath: root,
            sessions: {
              generateId: () => "builder-transport",
              store: makeJsonSessionRegistryStore(join(root, "sessions.json")),
              transport: {
                create: (launch) =>
                  Effect.sync(() => {
                    launches.push(launch)
                    liveSessions.add(launch.zellijSessionId)
                  }),
                list: Effect.sync(() => new Set(liveSessions)),
              },
            },
          })
          yield* serveTendApi({
            daemonInstanceId: "daemon-builder-profile",
            runtime,
            socketPath,
          })
          return yield* makeTendClient({ socketPath }).startContextBuilder()
        }),
      ),
    )

    expect(result).toEqual({
      id: "context-builder",
      name: "Context Builder",
      attachmentId: "tend-builder-transport",
    })
    // The launch came out of the installed module, state root and all.
    const launch = launches[0]!
    expect(launch.args.slice(0, 3)).toEqual([
      "/usr/bin/env",
      "installed-agent",
      join(root, "state", "context-builder"),
    ])
    expect(launch.args[3]).toContain("Tend's Context Builder")
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test("the Unix socket has one owner-checked daemon identity", async () => {
  const root = await mkdtemp(join(tmpdir(), "tend-daemon-"))
  const contextsDirectory = join(root, "contexts")
  const socketPath = join(root, "tend.sock")

  try {
    await mkdir(contextsDirectory)
    const result = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const runtime = yield* startTendRuntime({ contextsDirectory, stateRoot: join(contextsDirectory, "state-root") })
          yield* serveTendApi({
            daemonInstanceId: "daemon-1",
            runtime,
            socketPath,
          })
          const second = yield* serveTendApi({
            daemonInstanceId: "daemon-2",
            runtime,
            socketPath,
          }).pipe(Effect.either)
          const inventory = yield* makeTendClient({ socketPath }).toolkit
            .sessions.inspect()
          return { inventory, second }
        }),
      ),
    )

    expect(result.second).toMatchObject({
      _tag: "Left",
      left: {
        _tag: "TendApiHostError",
        message: "The Tend daemon is unavailable.",
      },
    })
    expect(result.inventory.sessions).toEqual([])
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

/* The route that makes a reboot recoverable. It is tested over the socket
   rather than against the service because everything between them is where a
   revive has historically gone missing: a route arm that forgets the third
   path, a bridge allowlist that never learned the name. */
test("the daemon revives a missing session over the socket and refuses a malformed one", async () => {
  const root = await mkdtemp(join(tmpdir(), "tend-daemon-"))
  const contextsDirectory = join(root, "contexts")
  const socketPath = join(root, "tend.sock")
  let live = new Set<string>()
  const launches: string[] = []
  const removals: string[] = []

  try {
    await mkdir(contextsDirectory)
    await writeContext(contextsDirectory, "workers", {
      id: "workers",
      title: "Workers",
    })

    const result = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const runtime = yield* startTendRuntime({
            stateRoot: join(contextsDirectory, "state-root"),
            contextsDirectory,
            sessions: {
              generateId: () => "zellij-1",
              reconcileInterval: "10 millis",
              store: makeJsonSessionRegistryStore(
                join(root, "sessions.json"),
              ),
              transport: {
                create: (launch) =>
                  Effect.sync(() => {
                    launches.push(launch.zellijSessionId)
                    live = new Set([...live, launch.zellijSessionId])
                  }),
                list: Effect.sync(() => live),
                remove: (zellijSessionId) =>
                  Effect.sync(() => {
                    removals.push(zellijSessionId)
                  }),
              },
            },
          })
          yield* nextSnapshotMatching(
            runtime.snapshots,
            (snapshot) =>
              snapshot.contexts[0]?.availability === "active",
          )
          yield* serveTendApi({
            daemonInstanceId: "daemon-1",
            runtime,
            socketPath,
          })
          const client = makeTendClient({ socketPath })
          yield* client.toolkit.sessions.create({
            id: "session-1",
            contextId: "workers",
            launch: { executable: "codex", args: [] },
          })
          // The machine restarts: the program is gone, the record is not.
          live = new Set<string>()
          yield* nextSnapshotMatching(
            runtime.snapshots,
            (snapshot) =>
              snapshot.contexts[0]?.sessions[0]?.lifecycle === "missing",
          )

          const missing = yield* client.toolkit.sessions.inspect()
          const revived = yield* client.toolkit.sessions.revive({
            sessionId: "session-1",
          })
          const malformed = yield* Effect.promise(() =>
            fetch("http://localhost/v1/sessions/revive", {
              unix: socketPath,
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ sessionId: "session-1", extra: 1 }),
            }),
          )
          const unknown = yield* Effect.exit(
            client.toolkit.sessions.revive({ sessionId: "archived-away" }),
          )
          return {
            malformedBody: yield* Effect.promise(() => malformed.text()),
            malformedStatus: malformed.status,
            missing,
            revived,
            unknown,
          }
        }),
      ),
    )

    expect(result.missing.sessions[0]).toMatchObject({
      lifecycle: "missing",
      revivable: true,
    })
    expect(result.revived).toEqual({
      id: "session-1",
      attachmentId: "tend-zellij-1",
      contextId: "workers",
      archived: false,
      lifecycle: "alive",
      revivable: true,
    })
    expect(removals).toEqual(["tend-zellij-1"])
    expect(launches).toEqual(["tend-zellij-1", "tend-zellij-1"])

    expect(result.malformedStatus).toBe(400)
    expect(JSON.parse(result.malformedBody)).toEqual({
      protocolVersion: 1,
      ok: false,
      error: {
        code: "invalid-session-input",
        message: "The session request is invalid.",
      },
    })
    expect(result.unknown).toMatchObject({
      _tag: "Failure",
    })
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test("the daemon rejects malformed RPC input with an exact display-safe failure", async () => {
  const root = await mkdtemp(join(tmpdir(), "tend-daemon-"))
  const contextsDirectory = join(root, "contexts")
  const socketPath = join(root, "tend.sock")
  let launches = 0

  try {
    await mkdir(contextsDirectory)
    await writeContext(contextsDirectory, "workers", {
      id: "workers",
      title: "Workers",
    })

    const result = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const runtime = yield* startTendRuntime({
            stateRoot: join(contextsDirectory, "state-root"),
            contextsDirectory,
            sessions: {
              generateId: () => "zellij-1",
              store: makeJsonSessionRegistryStore(
                join(root, "sessions.json"),
              ),
              transport: {
                create: () =>
                  Effect.sync(() => {
                    launches += 1
                  }),
                list: Effect.succeed(new Set<string>()),
              },
            },
          })
          yield* nextSnapshotMatching(
            runtime.snapshots,
            (snapshot) =>
              snapshot.contexts[0]?.availability === "active",
          )
          yield* serveTendApi({
            daemonInstanceId: "daemon-1",
            runtime,
            socketPath,
          })

          const response = yield* Effect.promise(() =>
            fetch("http://localhost/v1/sessions/create", {
              unix: socketPath,
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({
                id: "session-1",
                contextId: "workers",
                launch: { executable: "codex", args: [] },
                extra: "/private/raw/path",
              }),
            }),
          )
          const body = yield* Effect.promise(() => response.text())
          const inventory = yield* makeTendClient({ socketPath }).toolkit
            .sessions.inspect()
          return { body, inventory, status: response.status }
        }),
      ),
    )

    expect(result.status).toBe(400)
    expect(JSON.parse(result.body)).toEqual({
      protocolVersion: 1,
      ok: false,
      error: {
        code: "invalid-session-input",
        message: "The session request is invalid.",
      },
    })
    expect(result.body).not.toContain("/private/raw/path")
    expect(result.inventory.sessions).toEqual([])
    expect(launches).toBe(0)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test("the daemon invokes only active context actions through opaque identities", async () => {
  const root = await mkdtemp(join(tmpdir(), "tend-daemon-"))
  const contextsDirectory = join(root, "contexts")
  const socketPath = join(root, "tend.sock")
  const evidencePath = join(root, "action-ran")

  try {
    await mkdir(contextsDirectory)
    const workersDirectory = join(contextsDirectory, "workers")
    await mkdir(workersDirectory)
    await writeFile(
      join(workersDirectory, "tend.context.ts"),
      [
        `import { writeFile } from "node:fs/promises"`,
        `import { Effect } from "effect"`,
        `import { defineContext } from "tend"`,
        "export default defineContext({",
        `  id: "workers", title: "Workers",`,
        "  setup: (toolkit) => toolkit.setPresentation({",
        "    actions: [",
        "      {",
        `        id: "record", label: "Record",`,
        `        run: () => Effect.promise(() => writeFile(${JSON.stringify(evidencePath)}, "ran")),`,
        "      },",
        "      {",
        `        id: "fail", label: "Fail",`,
        `        run: () => Effect.fail(new Error("private context failure")),`,
        "      },",
        "    ],",
        "  }),",
        "})",
      ].join("\n"),
    )

    const result = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const runtime = yield* startTendRuntime({ contextsDirectory, stateRoot: join(contextsDirectory, "state-root") })
          yield* nextSnapshotMatching(
            runtime.snapshots,
            (snapshot) =>
              snapshot.contexts[0]?.presentation?.actions[0]?.id === "record",
          )
          yield* serveTendApi({
            daemonInstanceId: "daemon-actions",
            runtime,
            socketPath,
          })
          const invoke = (actionId: string) =>
            Effect.promise(() =>
              fetch(
                `http://localhost/v1/contexts/workers/actions/${actionId}`,
                { unix: socketPath, method: "POST" },
              ).then(async (response) => ({
                body: await response.json(),
                status: response.status,
              })),
            )
          const success = yield* invoke("record")
          const missing = yield* invoke("missing")
          const failure = yield* invoke("fail")
          return {
            evidence: yield* Effect.promise(() => readFile(evidencePath, "utf8")),
            failure,
            missing,
            success,
          }
        }),
      ),
    )

    expect(result.success).toEqual({
      status: 200,
      body: { protocolVersion: 1, ok: true, result: { ok: true } },
    })
    expect(result.evidence).toBe("ran")
    expect(result.missing).toEqual({
      status: 400,
      body: {
        protocolVersion: 1,
        ok: false,
        error: {
          code: "context-action-unavailable",
          message: "The requested context action is unavailable.",
        },
      },
    })
    expect(result.failure).toEqual({
      status: 503,
      body: {
        protocolVersion: 1,
        ok: false,
        error: {
          code: "context-action-failed",
          message: "The context action could not complete.",
        },
      },
    })
    expect(JSON.stringify(result.failure)).not.toContain("private context failure")
    expect(JSON.stringify(result.failure)).not.toContain(root)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test("the daemon carries bounded action data into the handler and rejects unsafe bodies", async () => {
  const root = await mkdtemp(join(tmpdir(), "tend-daemon-"))
  const contextsDirectory = join(root, "contexts")
  const socketPath = join(root, "tend.sock")
  const evidencePath = join(root, "answers.log")

  try {
    await mkdir(contextsDirectory)
    const workersDirectory = join(contextsDirectory, "workers")
    await mkdir(workersDirectory)
    await writeFile(
      join(workersDirectory, "tend.context.ts"),
      [
        `import { appendFile } from "node:fs/promises"`,
        `import { Effect } from "effect"`,
        `import { defineContext } from "tend"`,
        "export default defineContext({",
        `  id: "workers", title: "Workers",`,
        "  setup: (toolkit) => toolkit.setPresentation({",
        "    actions: [{",
        `      id: "answer", label: "Answer",`,
        `      run: (data) => Effect.promise(() => appendFile(${JSON.stringify(evidencePath)}, JSON.stringify(data ?? null) + "\\n")),`,
        "    }],",
        "  }),",
        "})",
      ].join("\n"),
    )

    const result = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const runtime = yield* startTendRuntime({ contextsDirectory, stateRoot: join(contextsDirectory, "state-root") })
          yield* nextSnapshotMatching(
            runtime.snapshots,
            (snapshot) =>
              snapshot.contexts[0]?.presentation?.actions[0]?.id === "answer",
          )
          yield* serveTendApi({
            daemonInstanceId: "daemon-action-data",
            runtime,
            socketPath,
          })
          const invoke = (body?: string) =>
            Effect.promise(() =>
              fetch("http://localhost/v1/contexts/workers/actions/answer", {
                unix: socketPath,
                method: "POST",
                ...(body === undefined ? {} : { body }),
              }).then(async (response) => ({
                body: await response.json(),
                status: response.status,
              })),
            )
          const answered = yield* invoke(
            JSON.stringify({ data: { reply: "ship it" } }),
          )
          const bare = yield* invoke()
          const oversized = yield* invoke(
            JSON.stringify({ data: { reply: "x".repeat(4 * 1024) } }),
          )
          const foreignField = yield* invoke(
            JSON.stringify({ data: {}, sessionId: "fix-login" }),
          )
          return {
            answered,
            bare,
            evidence: yield* Effect.promise(() =>
              readFile(evidencePath, "utf8"),
            ),
            foreignField,
            oversized,
          }
        }),
      ),
    )

    expect(result.answered.status).toBe(200)
    expect(result.bare.status).toBe(200)
    // A bodied dispatch reaches the handler; a bodiless one still means "no
    // data", so handlers written before actions carried any keep working.
    expect(result.evidence).toBe('{"reply":"ship it"}\nnull\n')
    const invalid = {
      status: 400,
      body: {
        protocolVersion: 1,
        ok: false,
        error: {
          code: "context-action-invalid",
          message: "The context action request is invalid.",
        },
      },
    }
    expect(result.oversized).toEqual(invalid)
    expect(result.foreignField).toEqual(invalid)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test("the daemon serves a context's own built view and hides absent ones behind one safe code", async () => {
  const root = await mkdtemp(join(tmpdir(), "tend-daemon-"))
  const contextsDirectory = join(root, "contexts")
  const socketPath = join(root, "tend.sock")

  try {
    await mkdir(contextsDirectory)
    const workersDirectory = join(contextsDirectory, "workers")
    await mkdir(workersDirectory)
    await writeFile(
      join(workersDirectory, "tend.context.ts"),
      [
        `import { defineContext } from "tend"`,
        `export default defineContext({ id: "workers", title: "Workers" })`,
      ].join("\n"),
    )
    await writeFile(
      join(workersDirectory, "tend.view.tsx"),
      [
        `import { SessionList, useContextView } from "tend/ui"`,
        "export default function View() {",
        "  const { name } = useContextView()",
        "  return <SessionList><p>{name}</p></SessionList>",
        "}",
      ].join("\n"),
    )
    const plainDirectory = join(contextsDirectory, "plain")
    await mkdir(plainDirectory)
    await writeFile(
      join(plainDirectory, "tend.context.ts"),
      [
        `import { defineContext } from "tend"`,
        `export default defineContext({ id: "plain", title: "Plain" })`,
      ].join("\n"),
    )

    const result = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const runtime = yield* startTendRuntime({ contextsDirectory, stateRoot: join(contextsDirectory, "state-root") })
          const snapshot = yield* nextSnapshotMatching(
            runtime.snapshots,
            (candidate) =>
              candidate.contexts.some(({ view }) => view !== undefined),
          )
          yield* serveTendApi({
            daemonInstanceId: "daemon-view",
            runtime,
            socketPath,
          })
          const get = (contextId: string) =>
            Effect.promise(() =>
              fetch(`http://localhost/v1/contexts/${contextId}/view`, {
                unix: socketPath,
                method: "GET",
              }).then(async (response) => ({
                body: await response.json(),
                status: response.status,
              })),
            )
          return {
            snapshot,
            present: yield* get("workers"),
            viewless: yield* get("plain"),
            missing: yield* get("ghost"),
          }
        }),
      ),
    )

    // The snapshot says which contexts have a view and at which build; the
    // module itself never rides it.
    const workers = result.snapshot.contexts.find(({ id }) => id === "workers")
    expect(typeof workers?.view?.fingerprint).toBe("string")
    expect(workers?.view?.issue).toBeUndefined()
    expect(
      result.snapshot.contexts.find(({ id }) => id === "plain")?.view,
    ).toBeUndefined()

    expect(result.present.status).toBe(200)
    expect(result.present.body).toMatchObject({
      protocolVersion: 1,
      ok: true,
      result: { fingerprint: workers!.view!.fingerprint },
    })
    // Built for the browser with the renderer's React left external.
    expect(result.present.body.result.source).toContain(
      'Symbol.for("tend.view.tend/ui")',
    )

    const unavailable = {
      status: 400,
      body: {
        protocolVersion: 1,
        ok: false,
        error: {
          code: "context-view-unavailable",
          message: "The context view is unavailable.",
        },
      },
    }
    // A context with no view and a context that is not there are the same
    // answer from out here, exactly as the board route beside it decided.
    expect(result.viewless).toEqual(unavailable)
    expect(result.missing).toEqual(unavailable)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test("the daemon serves a context board document and hides absent ones behind one safe code", async () => {
  const root = await mkdtemp(join(tmpdir(), "tend-daemon-"))
  const contextsDirectory = join(root, "contexts")
  const socketPath = join(root, "tend.sock")

  try {
    await mkdir(contextsDirectory)
    const workersDirectory = join(contextsDirectory, "workers")
    await mkdir(workersDirectory)
    await writeFile(
      join(workersDirectory, "tend.context.ts"),
      [
        `import { defineContext } from "tend"`,
        "export default defineContext({",
        `  id: "workers", title: "Workers",`,
        "  setup: (toolkit) => toolkit.setBoard([",
        `    { type: "canvas", properties: { elements: [`,
        `      { kind: "text", x: 20, y: 30, text: "Triage the queue" },`,
        `    ] } },`,
        "  ]),",
        "})",
      ].join("\n"),
    )

    const result = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const runtime = yield* startTendRuntime({ contextsDirectory, stateRoot: join(contextsDirectory, "state-root") })
          yield* nextSnapshotMatching(
            runtime.snapshots,
            (snapshot) => snapshot.contexts[0]?.board !== undefined,
          )
          yield* serveTendApi({
            daemonInstanceId: "daemon-board",
            runtime,
            socketPath,
          })
          const get = (contextId: string) =>
            Effect.promise(() =>
              fetch(`http://localhost/v1/contexts/${contextId}/board`, {
                unix: socketPath,
                method: "GET",
              }).then(async (response) => ({
                body: await response.json(),
                status: response.status,
              })),
            )
          return {
            present: yield* get("workers"),
            missing: yield* get("ghost"),
          }
        }),
      ),
    )

    expect(result.present.status).toBe(200)
    expect(result.present.body).toMatchObject({
      protocolVersion: 1,
      ok: true,
      result: { revision: 1 },
    })
    expect(
      result.present.body.result.document.components.map(
        (component: { type: string }) => component.type,
      ),
    ).toEqual(["stack", "canvas"])
    expect(result.missing).toEqual({
      status: 400,
      body: {
        protocolVersion: 1,
        ok: false,
        error: {
          code: "context-board-unavailable",
          message: "The context board is unavailable.",
        },
      },
    })
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test("agent routes authenticate exact sessions and expose only generic team commands", async () => {
  const root = await mkdtemp(join(tmpdir(), "tend-agent-api-"))
  const contextsDirectory = join(root, "contexts")
  const socketPath = join(root, "tend.sock")
  let capabilityFilePath: string | undefined
  const sentInputs: Array<readonly [string, string]> = []

  try {
    await mkdir(contextsDirectory)
    await writeContext(contextsDirectory, "reviewers", {
      id: "reviewers",
      title: "Reviewers",
    })
    const workersDirectory = join(contextsDirectory, "workers")
    await mkdir(workersDirectory)
    await writeFile(
      join(workersDirectory, "tend.context.ts"),
      [
        `import { Effect, Schema } from "effect"`,
        `import { defineContext, defineContextCommand } from "tend"`,
        `export default defineContext({`,
        `  id: "workers", title: "Workers",`,
        `  commands: [defineContextCommand({`,
        `    id: "echo", description: "Echo caller attribution.",`,
        `    input: Schema.Struct({ value: Schema.String }),`,
        `    output: Schema.Struct({ value: Schema.String, sessionId: Schema.String, invocationId: Schema.String }),`,
        `    run: ({ input, caller, invocationId }) => Effect.succeed({ ...input, sessionId: caller.sessionId, invocationId }),`,
        `  }), defineContextCommand({`,
        `    id: "bad-output", description: "Return an invalid output.",`,
        `    input: Schema.Struct({}), output: Schema.String,`,
        `    run: () => Effect.succeed(42),`,
        `  })],`,
        `})`,
      ].join("\n"),
    )
    const agentCapabilities = makeAgentCapabilityManager({
      directoryPath: join(root, "agent-capabilities"),
      socketPath,
    })

    const result = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const runtime = yield* startTendRuntime({
            stateRoot: join(contextsDirectory, "state-root"),
            contextsDirectory,
            sessions: {
              agentCapabilities,
              generateId: () => "agent-zellij",
              store: makeJsonSessionRegistryStore(join(root, "sessions.json")),
              transport: {
                close: () => Effect.void,
                create: (launch) =>
                  Effect.sync(() => {
                    capabilityFilePath =
                      launch.env?.TEND_AGENT_CAPABILITY_FILE
                  }),
                list: Effect.succeed(new Set()),
                sendInput: (transportSessionId, input) =>
                  Effect.sync(() => {
                    sentInputs.push([transportSessionId, input])
                  }),
              },
            },
          })
          yield* nextSnapshotMatching(
            runtime.snapshots,
            (snapshot) => snapshot.contexts.length === 2,
          )
          yield* runtime.toolkit.sessions.create({
            id: "agent-1",
            contextId: "workers",
            launch: { executable: "pi", args: [] },
          })
          yield* serveTendApi({
            agentCapabilities,
            daemonInstanceId: "daemon-agent-api",
            runtime,
            socketPath,
          })
          const capability = yield* readAgentCapability(capabilityFilePath!)
          const request = (path: string, init?: RequestInit) =>
            Effect.promise(() =>
              fetch(`http://localhost${path}`, {
                unix: socketPath,
                ...init,
              }).then(async (response) => ({
                body: await response.json(),
                status: response.status,
              })),
            )
          const unauthorized = yield* request("/v1/agent/inspect")
          const unauthorizedManage = yield* request(
            "/v1/agent/sessions/manage",
            {
              method: "POST",
              body: JSON.stringify({
                action: "archive",
                targetSessionId: "agent-1",
              }),
            },
          )
          const unauthorizedActivity = yield* request(
            "/v1/agent/activity",
            {
              method: "POST",
              body: JSON.stringify({ activity: "running" }),
            },
          )
          const unauthorizedArtifacts = yield* request(
            "/v1/agent/artifacts",
          )
          const headers = {
            authorization: `Bearer ${capability.token}`,
            "content-type": "application/json",
          }
          const inspected = yield* request("/v1/agent/inspect", { headers })
          /* A companion's grant is narrower than the session's own: it reads
             the session's metadata, writes what the context granted, and
             cannot reach the session-control rails at all. */
          const boardCompanion = yield* readAgentCapability(
            (yield* agentCapabilities.prepareCompanion({
              sessionId: "agent-1",
              companionId: "scribe",
              capabilities: ["board"],
            })).capabilityFilePath,
          )
          const quietCompanion = yield* readAgentCapability(
            (yield* agentCapabilities.prepareCompanion({
              sessionId: "agent-1",
              companionId: "quiet",
              capabilities: [],
            })).capabilityFilePath,
          )
          const companionHeaders = {
            authorization: `Bearer ${boardCompanion.token}`,
            "content-type": "application/json",
          }
          const companionInspected = yield* request("/v1/agent/inspect", {
            headers: companionHeaders,
          })
          const companionArtifacts = yield* request("/v1/agent/artifacts", {
            headers: companionHeaders,
          })
          const companionManage = yield* request(
            "/v1/agent/sessions/manage",
            {
              method: "POST",
              headers: companionHeaders,
              body: JSON.stringify({
                action: "archive",
                targetSessionId: "agent-1",
              }),
            },
          )
          const companionActivity = yield* request("/v1/agent/activity", {
            method: "POST",
            headers: companionHeaders,
            body: JSON.stringify({ activity: "running" }),
          })
          const quietCompanionArtifacts = yield* request(
            "/v1/agent/artifacts",
            { headers: { authorization: `Bearer ${quietCompanion.token}` } },
          )
          const createdArtifact = yield* request(
            "/v1/agent/artifacts",
            {
              method: "POST",
              headers,
              body: JSON.stringify({
                action: "create",
                artifactId: "plan",
                title: "Implementation plan",
                document: {
                  version: 1,
                  rootComponentId: "root",
                  components: [
                    {
                      id: "root",
                      type: "stack",
                      children: ["prose", "apply"],
                    },
                    {
                      id: "prose",
                      type: "prose",
                      properties: { text: "Owned by the authenticated agent" },
                    },
                    {
                      id: "apply",
                      type: "button",
                      properties: { label: "Apply plan", actionId: "apply-plan" },
                    },
                  ],
                  data: {},
                },
              }),
            },
          )
          const inspectedArtifacts = yield* request(
            "/v1/agent/artifacts",
            { headers },
          )
          const userInspectedArtifacts = yield* request(
            "/v1/sessions/agent-1/artifacts",
          )
          const dispatchedArtifactInteraction = yield* request(
            "/v1/sessions/agent-1/artifacts/interactions",
            {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({
                artifactId: "plan",
                artifactRevision: 1,
                componentId: "apply",
                actionId: "apply-plan",
                data: { approved: true },
              }),
            },
          )
          const staleArtifactInteraction = yield* request(
            "/v1/sessions/agent-1/artifacts/interactions",
            {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({
                artifactId: "plan",
                artifactRevision: 2,
                componentId: "apply",
                actionId: "apply-plan",
                data: {},
              }),
            },
          )
          const forgedArtifactOwner = yield* request(
            "/v1/agent/artifacts",
            {
              method: "POST",
              headers,
              body: JSON.stringify({
                action: "archive",
                artifactId: "plan",
                expectedRevision: 1,
                sessionId: "other-agent",
              }),
            },
          )
          const conflictingArtifact = yield* request(
            "/v1/agent/artifacts",
            {
              method: "POST",
              headers,
              body: JSON.stringify({
                action: "update",
                artifactId: "plan",
                expectedRevision: 2,
                title: "Stale replacement",
              }),
            },
          )
          const reportedActivity = yield* request(
            "/v1/agent/activity",
            {
              method: "POST",
              headers,
              body: JSON.stringify({ activity: "running" }),
            },
          )
          const activityInspected = yield* request("/v1/agent/inspect", {
            headers,
          })
          const forgedActivity = yield* request(
            "/v1/agent/activity",
            {
              method: "POST",
              headers,
              body: JSON.stringify({
                activity: "idle",
                callerSessionId: "other-agent",
              }),
            },
          )
          const invalidActivity = yield* request(
            "/v1/agent/activity",
            {
              method: "POST",
              headers,
              body: JSON.stringify({ activity: "working" }),
            },
          )
          const messaged = yield* request(
            "/v1/agent/sessions/manage",
            {
              method: "POST",
              headers,
              body: JSON.stringify({
                action: "send-input",
                targetSessionId: "agent-1",
                input: "Please report your status.",
              }),
            },
          )
          const invoked = yield* request(
            "/v1/agent/contexts/workers/commands/echo",
            {
              method: "POST",
              headers,
              body: JSON.stringify({
                input: { value: "hello" },
                invocationId: "pi-call-1",
              }),
            },
          )
          const discovered = yield* request(
            "/v1/agent/contexts/workers/commands",
            { method: "GET", headers },
          )
          const foreignDiscovery = yield* request(
            "/v1/agent/contexts/reviewers/commands",
            { method: "GET", headers },
          )
          const forged = yield* request(
            "/v1/agent/contexts/workers/commands/echo",
            {
              method: "POST",
              headers,
              body: JSON.stringify({
                input: { value: "hello" },
                invocationId: "pi-call-2",
                callerSessionId: "other-agent",
              }),
            },
          )
          const forgedManagement = yield* request(
            "/v1/agent/sessions/manage",
            {
              method: "POST",
              headers,
              body: JSON.stringify({
                action: "archive",
                targetSessionId: "agent-1",
                callerSessionId: "other-agent",
              }),
            },
          )
          const crossVariant = yield* request(
            "/v1/agent/sessions/manage",
            {
              method: "POST",
              headers,
              body: JSON.stringify({
                action: "archive",
                targetSessionId: "agent-1",
                input: "must not be accepted",
              }),
            },
          )
          const multilineInput = yield* request(
            "/v1/agent/sessions/manage",
            {
              method: "POST",
              headers,
              body: JSON.stringify({
                action: "send-input",
                targetSessionId: "agent-1",
                input: "first line\u2028second line",
              }),
            },
          )
          const oversizedInput = yield* request(
            "/v1/agent/sessions/manage",
            {
              method: "POST",
              headers,
              body: JSON.stringify({
                action: "send-input",
                targetSessionId: "agent-1",
                input: "a".repeat(3001),
              }),
            },
          )
          const badOutput = yield* request(
            "/v1/agent/contexts/workers/commands/bad-output",
            {
              method: "POST",
              headers,
              body: JSON.stringify({
                input: {},
                invocationId: "pi-call-bad-output",
              }),
            },
          )
          const renamed = yield* request(
            "/v1/agent/sessions/manage",
            {
              method: "POST",
              headers,
              body: JSON.stringify({
                action: "set-display-name",
                targetSessionId: "agent-1",
                displayName: "Review session metadata",
              }),
            },
          )
          const invalidDisplayName = yield* request(
            "/v1/agent/sessions/manage",
            {
              method: "POST",
              headers,
              body: JSON.stringify({
                action: "set-display-name",
                targetSessionId: "agent-1",
                displayName: "x".repeat(81),
              }),
            },
          )
          const statusSet = yield* request(
            "/v1/agent/sessions/manage",
            {
              method: "POST",
              headers,
              body: JSON.stringify({
                action: "set-status",
                status: "Implementing the authenticated status tracer",
              }),
            },
          )
          const statusInspected = yield* request("/v1/agent/inspect", {
            headers,
          })
          const forgedStatusTarget = yield* request(
            "/v1/agent/sessions/manage",
            {
              method: "POST",
              headers,
              body: JSON.stringify({
                action: "set-status",
                targetSessionId: "other-agent",
                status: "Forged",
              }),
            },
          )
          const invalidStatus = yield* request(
            "/v1/agent/sessions/manage",
            {
              method: "POST",
              headers,
              body: JSON.stringify({
                action: "set-status",
                status: " padded status ",
              }),
            },
          )
          const transferred = yield* request(
            "/v1/agent/sessions/manage",
            {
              method: "POST",
              headers,
              body: JSON.stringify({
                action: "transfer",
                targetSessionId: "agent-1",
                toContextId: "reviewers",
              }),
            },
          )
          /* The point of a `board` grant, exercised end to end: a companion
             *writes*, on the parent session's behalf, with a credential the
             daemon that runs it minted. Everything above proves a companion can
             read and is refused the control rails; nothing proved the write the
             grant exists for.

             This is exactly the seam a companion on a daemon home reaches —
             that daemon and its agents share a machine, so `execution` is
             absent and provisioning happens right here. What stays live-only is
             the ssh hop and the tunnel, not the grant. */
          const companionWroteBoard = yield* request(
            "/v1/agent/artifacts",
            {
              method: "POST",
              headers: companionHeaders,
              body: JSON.stringify({
                action: "create",
                artifactId: "fleet-board",
                title: "Fleet board",
                document: {
                  version: 1,
                  rootComponentId: "root",
                  components: [
                    { id: "root", type: "stack", children: ["line"] },
                    {
                      id: "line",
                      type: "prose",
                      properties: { text: "Written by a board companion" },
                    },
                  ],
                  data: {},
                },
              }),
            },
          )
          const quietCompanionWrite = yield* request(
            "/v1/agent/artifacts",
            {
              method: "POST",
              headers: {
                authorization: `Bearer ${quietCompanion.token}`,
                "content-type": "application/json",
              },
              body: JSON.stringify({
                action: "create",
                artifactId: "not-allowed",
                title: "Not allowed",
                document: {
                  version: 1,
                  rootComponentId: "root",
                  components: [{ id: "root", type: "prose" }],
                  data: {},
                },
              }),
            },
          )
          const archived = yield* request(
            "/v1/agent/sessions/manage",
            {
              method: "POST",
              headers,
              body: JSON.stringify({
                action: "archive",
                targetSessionId: "agent-1",
              }),
            },
          )
          return {
            archived,
            companionWroteBoard,
            quietCompanionWrite,
            activityInspected,
            companionActivity,
            companionArtifacts,
            companionInspected,
            companionManage,
            quietCompanionArtifacts,
            badOutput,
            conflictingArtifact,
            createdArtifact,
            crossVariant,
            dispatchedArtifactInteraction,
            forged,
            forgedActivity,
            forgedArtifactOwner,
            forgedManagement,
            inspected,
            inspectedArtifacts,
            userInspectedArtifacts,
            invalidDisplayName,
            invalidStatus,
            invoked,
            discovered,
            foreignDiscovery,
            invalidActivity,
            messaged,
            multilineInput,
            oversizedInput,
            reportedActivity,
            renamed,
            statusInspected,
            statusSet,
            forgedStatusTarget,
            transferred,
            staleArtifactInteraction,
            unauthorized,
            unauthorizedActivity,
            unauthorizedArtifacts,
            unauthorizedManage,
          }
        }),
      ),
    )

    expect(result.companionInspected).toMatchObject({
      status: 200,
      body: { ok: true, result: { self: { sessionId: "agent-1" } } },
    })
    expect(result.companionArtifacts.status).toBe(200)
    expect(result.companionManage.status).toBe(401)
    expect(result.companionActivity.status).toBe(401)
    expect(result.quietCompanionArtifacts.status).toBe(401)
    // A `board` grant is what makes a companion able to write one, and a
    // companion granted nothing cannot.
    expect(result.companionWroteBoard).toMatchObject({
      status: 200,
      body: {
        ok: true,
        result: { sessionId: "agent-1", artifactId: "fleet-board" },
      },
    })
    expect(result.quietCompanionWrite.status).toBe(401)
    expect(result.unauthorized.status).toBe(401)
    expect(result.unauthorizedActivity.status).toBe(401)
    expect(result.unauthorizedArtifacts.status).toBe(401)
    expect(result.unauthorizedManage.status).toBe(401)
    expect(result.inspected).toMatchObject({
      status: 200,
      body: {
        ok: true,
        result: {
          self: { sessionId: "agent-1", currentContextId: "workers" },
          sessions: [{ id: "agent-1", contextId: "workers" }],
        },
      },
    })
    expect(JSON.stringify(result.inspected)).not.toContain("agent-zellij")
    expect(result.createdArtifact).toMatchObject({
      status: 200,
      body: {
        result: {
          sessionId: "agent-1",
          artifactId: "plan",
          revision: 1,
          lifecycle: "active",
        },
      },
    })
    expect(result.inspectedArtifacts).toMatchObject({
      status: 200,
      body: {
        result: [
          {
            sessionId: "agent-1",
            artifactId: "plan",
            title: "Implementation plan",
          },
        ],
      },
    })
    expect(result.userInspectedArtifacts).toMatchObject({
      status: 200,
      body: {
        protocolVersion: 1,
        ok: true,
        result: [
          {
            sessionId: "agent-1",
            artifactId: "plan",
            title: "Implementation plan",
            revision: 1,
          },
        ],
      },
    })
    expect(result.dispatchedArtifactInteraction).toMatchObject({
      status: 200,
      body: { ok: true },
    })
    expect(result.staleArtifactInteraction).toMatchObject({
      status: 409,
      body: {
        error: { code: "artifact-revision-conflict" },
      },
    })
    expect(result.forgedArtifactOwner).toMatchObject({
      status: 400,
      body: {
        error: {
          code: "agent-request-invalid",
          message: "The Tend agent request is invalid.",
        },
      },
    })
    expect(result.conflictingArtifact).toMatchObject({
      status: 409,
      body: {
        error: {
          code: "artifact-revision-conflict",
          message: "The Tend artifact revision has changed.",
        },
      },
    })
    expect(result.reportedActivity).toMatchObject({
      status: 200,
      body: {
        result: {
          id: "agent-1",
          contextId: "workers",
          lifecycle: "alive",
          activity: "running",
        },
      },
    })
    expect(result.activityInspected).toMatchObject({
      status: 200,
      body: {
        result: {
          sessions: [
            {
              id: "agent-1",
              contextId: "workers",
              activity: "running",
            },
          ],
        },
      },
    })
    expect(result.forgedActivity).toMatchObject({
      status: 400,
      body: {
        error: {
          code: "agent-request-invalid",
          message: "The Tend agent request is invalid.",
        },
      },
    })
    expect(result.invalidActivity).toMatchObject({
      status: 400,
      body: {
        error: {
          code: "agent-request-invalid",
          message: "The Tend agent request is invalid.",
        },
      },
    })
    expect(result.messaged).toMatchObject({
      status: 200,
      body: {
        ok: true,
        result: {
          id: "agent-1",
          contextId: "workers",
          lifecycle: "alive",
        },
      },
    })
    expect(JSON.stringify(result.messaged)).not.toContain("attachmentId")
    expect(sentInputs).toEqual([
      [
        "tend-agent-zellij",
        '[Tend artifact interaction] {"artifactId":"plan","artifactRevision":1,"componentId":"apply","actionId":"apply-plan","data":{"approved":true}}',
      ],
      [
        "tend-agent-zellij",
        "[Tend teammate agent-1]: Please report your status.",
      ],
    ])
    expect(result.invoked).toMatchObject({
      status: 200,
      body: {
        ok: true,
        result: {
          value: "hello",
          sessionId: "agent-1",
          invocationId: "pi-call-1",
        },
      },
    })
    // Discovery lists what this session's own context offers, with the input
    // schema a harness needs to register it as a tool.
    expect(result.discovered).toMatchObject({
      status: 200,
      body: { ok: true },
    })
    const descriptors = (result.discovered.body as {
      readonly result: readonly { readonly id: string }[]
    }).result
    expect(descriptors.map((entry) => entry.id).sort()).toEqual([
      "bad-output",
      "echo",
    ])
    expect(descriptors.find((entry) => entry.id === "echo")).toMatchObject({
      description: expect.any(String),
      inputSchema: expect.any(Object),
    })
    // Another context's commands are not this session's to discover.
    expect(result.foreignDiscovery.status).toBe(400)
    expect(result.forged.status).toBe(400)
    expect(result.forgedManagement).toMatchObject({
      status: 400,
      body: {
        error: {
          code: "agent-request-invalid",
          message: "The Tend agent request is invalid.",
        },
      },
    })
    expect(result.crossVariant.status).toBe(400)
    expect(result.multilineInput).toMatchObject({
      status: 400,
      body: {
        error: {
          code: "agent-request-invalid",
          message: "The Tend agent request is invalid.",
        },
      },
    })
    expect(result.oversizedInput).toMatchObject({
      status: 400,
      body: {
        error: {
          code: "agent-request-invalid",
          message: "The Tend agent request is invalid.",
        },
      },
    })
    expect(result.badOutput).toMatchObject({
      status: 503,
      body: {
        error: {
          code: "context-command-output-invalid",
          message: "The context command output is invalid.",
        },
      },
    })
    expect(result.renamed).toMatchObject({
      status: 200,
      body: {
        result: {
          id: "agent-1",
          contextId: "workers",
          displayName: "Review session metadata",
        },
      },
    })
    expect(result.invalidDisplayName).toMatchObject({
      status: 400,
      body: {
        error: {
          code: "agent-request-invalid",
          message: "The Tend agent request is invalid.",
        },
      },
    })
    expect(result.statusSet).toMatchObject({
      status: 200,
      body: {
        result: {
          id: "agent-1",
          contextId: "workers",
          agentStatus: "Implementing the authenticated status tracer",
        },
      },
    })
    expect(result.statusInspected).toMatchObject({
      status: 200,
      body: {
        result: {
          sessions: [{
            id: "agent-1",
            agentStatus: "Implementing the authenticated status tracer",
          }],
        },
      },
    })
    for (const rejected of [result.forgedStatusTarget, result.invalidStatus]) {
      expect(rejected).toMatchObject({
        status: 400,
        body: {
          error: {
            code: "agent-request-invalid",
            message: "The Tend agent request is invalid.",
          },
        },
      })
    }
    expect(result.transferred).toMatchObject({
      status: 200,
      body: {
        result: {
          id: "agent-1",
          contextId: "reviewers",
          lifecycle: "alive",
          agentStatus: "Implementing the authenticated status tracer",
        },
      },
    })
    expect(result.archived).toMatchObject({
      status: 200,
      body: {
        result: {
          id: "agent-1",
          contextId: "reviewers",
          lifecycle: "missing",
        },
      },
    })
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test("the production daemon composes capability identity into every session launch", async () => {
  const root = await mkdtemp(join(tmpdir(), "tend-agent-daemon-"))
  const contextsDirectory = join(root, "contexts")
  const socketPath = join(root, "tend.sock")
  let capabilityFilePath: string | undefined

  try {
    await mkdir(contextsDirectory)
    await writeContext(contextsDirectory, "workers", {
      id: "workers",
      title: "Workers",
    })
    const inspected = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          yield* startTendDaemon({
            contextsDirectory,
            daemonInstanceId: "daemon-agent-composition",
            registryPath: join(root, "sessions.json"),
            repositoryPath: root,
            sessions: {
              generateId: () => "composed-zellij",
              transport: {
                create: (launch) =>
                  Effect.sync(() => {
                    capabilityFilePath =
                      launch.env?.TEND_AGENT_CAPABILITY_FILE
                  }),
                list: Effect.succeed(new Set()),
              },
            },
            socketPath,
          })
          const client = makeTendClient({
            generateId: () => "composed-agent",
            socketPath,
          })
          yield* nextSnapshotMatching(
            client.snapshots,
            (snapshot) => snapshot.contexts[0]?.id === "workers",
          )
          yield* client.toolkit.sessions.create({
            contextId: "workers",
            launch: { executable: "pi", args: [] },
          })
          const capability = yield* readAgentCapability(capabilityFilePath!)
          return yield* Effect.promise(() =>
            fetch("http://localhost/v1/agent/inspect", {
              unix: socketPath,
              headers: {
                authorization: `Bearer ${capability.token}`,
              },
            }).then((response) => response.json()),
          )
        }),
      ),
    )

    expect(inspected).toMatchObject({
      protocolVersion: 1,
      ok: true,
      result: {
        self: {
          sessionId: "composed-agent",
          currentContextId: "workers",
        },
      },
    })
    expect(capabilityFilePath).toContain("/agent-capabilities/session-")
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test("a running agent survives token rotation and fails closed after archive", async () => {
  const root = await mkdtemp(join(tmpdir(), "tend-agent-rotation-"))
  const contextsDirectory = join(root, "contexts")
  const registryPath = join(root, "sessions.json")
  const socketPath = join(root, "tend.sock")
  const liveZellijIds = new Set<string>()
  let capabilityFilePath: string | undefined

  try {
    await mkdir(contextsDirectory)
    await writeContext(contextsDirectory, "workers", {
      id: "workers",
      title: "Workers",
    })
    const daemonOptions = {
      contextsDirectory,
      registryPath,
      repositoryPath: root,
      sessions: {
        generateId: () => "rotation-zellij",
        transport: {
          close: (zellijSessionId: string) =>
            Effect.sync(() => {
              liveZellijIds.delete(zellijSessionId)
            }),
          create: (launch: {
            readonly zellijSessionId: string
            readonly env?: Readonly<Record<string, string>>
          }) =>
            Effect.sync(() => {
              liveZellijIds.add(launch.zellijSessionId)
              capabilityFilePath =
                launch.env?.TEND_AGENT_CAPABILITY_FILE
            }),
          list: Effect.sync(() => new Set(liveZellijIds)),
        },
      },
      socketPath,
    } as const

    const first = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          yield* startTendDaemon({
            ...daemonOptions,
            daemonInstanceId: "rotation-1",
          })
          const admin = makeTendClient({
            generateId: () => "rotation-agent",
            socketPath,
          })
          yield* nextSnapshotMatching(
            admin.snapshots,
            (snapshot) => snapshot.contexts[0]?.id === "workers",
          )
          yield* admin.toolkit.sessions.create({
            contextId: "workers",
            launch: { executable: "pi", args: [] },
          })
          const capability = yield* readAgentCapability(
            capabilityFilePath!,
          )
          const agent = createDefaultTendWireClient({
            TEND_AGENT_CAPABILITY_FILE: capabilityFilePath!,
          })
          return {
            agent,
            capabilityFilePath: capabilityFilePath!,
            firstInspection: yield* Effect.promise(() => agent.inspect()),
            oldToken: capability.token,
          }
        }),
      ),
    )

    const second = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          yield* startTendDaemon({
            ...daemonOptions,
            daemonInstanceId: "rotation-2",
          })
          const admin = makeTendClient({ socketPath })
          yield* nextSnapshotMatching(
            admin.snapshots,
            (snapshot) => snapshot.contexts[0]?.id === "workers",
          )
          const rotated = yield* readAgentCapability(
            first.capabilityFilePath,
          )
          const afterRotation = yield* Effect.promise(() =>
            first.agent.inspect(),
          )
          const oldTokenStatus = yield* Effect.promise(() =>
            fetch("http://localhost/v1/agent/inspect", {
              unix: socketPath,
              headers: {
                authorization: `Bearer ${first.oldToken}`,
              },
            }).then((response) => response.status),
          )
          yield* admin.toolkit.sessions.archive({
            sessionId: "rotation-agent",
          })
          const afterArchive = yield* Effect.promise(() =>
            first.agent.inspect().then(
              () => "unexpected-success" as const,
              (error) => error,
            ),
          )
          const rotatedTokenStatus = yield* Effect.promise(() =>
            fetch("http://localhost/v1/agent/inspect", {
              unix: socketPath,
              headers: {
                authorization: `Bearer ${rotated.token}`,
              },
            }).then((response) => response.status),
          )
          return {
            afterArchive,
            afterRotation,
            oldTokenStatus,
            rotated,
            rotatedTokenStatus,
          }
        }),
      ),
    )

    expect(first.firstInspection).toMatchObject({
      self: { sessionId: "rotation-agent" },
    })
    expect(second.afterRotation).toMatchObject({
      self: { sessionId: "rotation-agent" },
    })
    expect(second.rotated.token).not.toBe(first.oldToken)
    expect(second.oldTokenStatus).toBe(401)
    expect(second.rotatedTokenStatus).toBe(401)
    expect(second.afterArchive).toBeInstanceOf(TendWireError)
    await expect(readFile(first.capabilityFilePath, "utf8")).rejects.toThrow()
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test("the production daemon binds before initialization and recovers in place", async () => {
  const root = await mkdtemp(join(tmpdir(), "tend-daemon-"))
  const contextsDirectory = join(root, "contexts")
  const registryPath = join(root, "sessions.json")
  const socketPath = join(root, "tend.sock")

  try {
    await mkdir(contextsDirectory)
    await writeFile(registryPath, "/private/corrupt-registry")

    const result = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          yield* startTendDaemon({
            contextsDirectory,
            daemonInstanceId: "daemon-recovery",
            registryPath,
            repositoryPath: root,
            retryDelay: "20 millis",
            sessions: {
              transport: {
                create: () => Effect.void,
                list: Effect.succeed(new Set<string>()),
              },
            },
            socketPath,
          })

          const starting = yield* Effect.promise(() =>
            fetch("http://localhost/v1/health", { unix: socketPath }).then(
              (response) => response.json(),
            ),
          )
          const unavailable = yield* Effect.gen(function* () {
            for (let attempt = 0; attempt < 50; attempt += 1) {
              const health = yield* Effect.promise(() =>
                fetch("http://localhost/v1/health", {
                  unix: socketPath,
                }).then((response) => response.json()),
              )
              if (
                typeof health === "object" &&
                health !== null &&
                "status" in health &&
                health.status === "unavailable"
              ) {
                return health
              }
              yield* Effect.sleep("10 millis")
            }
            return yield* Effect.dieMessage(
              "daemon did not report unavailable",
            )
          })
          yield* Effect.promise(() =>
            writeFile(
              registryPath,
              `${JSON.stringify({ version: 1, sessions: [] })}\n`,
            ),
          )
          const ready = yield* Effect.gen(function* () {
            for (let attempt = 0; attempt < 50; attempt += 1) {
              const health = yield* Effect.promise(() =>
                fetch("http://localhost/v1/health", {
                  unix: socketPath,
                }).then((response) => response.json()),
              )
              if (
                typeof health === "object" &&
                health !== null &&
                "status" in health &&
                health.status === "ready"
              ) {
                return health
              }
              yield* Effect.sleep("10 millis")
            }
            return yield* Effect.dieMessage("daemon did not recover")
          })
          const inventory = yield* makeTendClient({ socketPath }).toolkit
            .sessions.inspect()

          return { inventory, ready, starting, unavailable }
        }),
      ),
    )

    expect(result.starting).toEqual({
      protocolVersion: 1,
      daemonInstanceId: "daemon-recovery",
      buildId: TEND_BUILD_ID,
      status: "starting",
    })
    expect(result.unavailable).toEqual({
      protocolVersion: 1,
      daemonInstanceId: "daemon-recovery",
      buildId: TEND_BUILD_ID,
      status: "unavailable",
      issue: {
        code: "registry-unavailable",
        message: "The session registry is unavailable.",
      },
    })
    expect(result.ready).toEqual({
      protocolVersion: 1,
      daemonInstanceId: "daemon-recovery",
      buildId: TEND_BUILD_ID,
      status: "ready",
    })
    expect(result.inventory.sessions).toEqual([])
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test("a missing contexts directory has a precise safe daemon status and recovers in place", async () => {
  const root = await mkdtemp(join(tmpdir(), "tend-daemon-"))
  const contextsDirectory = join(root, "missing-contexts")
  const registryPath = join(root, "sessions.json")
  const socketPath = join(root, "tend.sock")

  try {
    const result = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          yield* startTendDaemon({
            contextsDirectory,
            daemonInstanceId: "daemon-context-recovery",
            registryPath,
            repositoryPath: root,
            retryDelay: "20 millis",
            sessions: {
              transport: {
                create: () => Effect.void,
                list: Effect.succeed(new Set<string>()),
              },
            },
            socketPath,
          })

          const unavailable = yield* Effect.gen(function* () {
            for (let attempt = 0; attempt < 50; attempt += 1) {
              const health = yield* Effect.promise(() =>
                fetch("http://localhost/v1/health", {
                  unix: socketPath,
                }).then((response) => response.json()),
              )
              if (
                typeof health === "object" &&
                health !== null &&
                "status" in health &&
                health.status === "unavailable"
              ) {
                return health
              }
              yield* Effect.sleep("10 millis")
            }
            return yield* Effect.dieMessage(
              "daemon did not report context discovery failure",
            )
          })

          yield* Effect.promise(() => mkdir(contextsDirectory))
          const ready = yield* Effect.gen(function* () {
            for (let attempt = 0; attempt < 50; attempt += 1) {
              const health = yield* Effect.promise(() =>
                fetch("http://localhost/v1/health", {
                  unix: socketPath,
                }).then((response) => response.json()),
              )
              if (
                typeof health === "object" &&
                health !== null &&
                "status" in health &&
                health.status === "ready"
              ) {
                return health
              }
              yield* Effect.sleep("10 millis")
            }
            return yield* Effect.dieMessage("daemon did not recover")
          })

          return { ready, unavailable }
        }),
      ),
    )

    expect(result.unavailable).toEqual({
      protocolVersion: 1,
      daemonInstanceId: "daemon-context-recovery",
      buildId: TEND_BUILD_ID,
      status: "unavailable",
      issue: {
        code: "contexts-unavailable",
        message: "The contexts directory is unavailable.",
      },
    })
    expect(JSON.stringify(result.unavailable)).not.toContain(root)
    expect(result.ready).toEqual({
      protocolVersion: 1,
      daemonInstanceId: "daemon-context-recovery",
      buildId: TEND_BUILD_ID,
      status: "ready",
    })
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test("the managed client retains a stale canvas across daemon loss and reconnect", async () => {
  const root = await mkdtemp(join(tmpdir(), "tend-daemon-"))
  const contextsDirectory = join(root, "contexts")
  const socketPath = join(root, "tend.sock")

  try {
    await mkdir(contextsDirectory)
    await writeContext(contextsDirectory, "workers", {
      id: "workers",
      title: "Workers",
    })

    const result = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const firstScope = yield* Scope.make()
          const firstRuntime = yield* Scope.extend(
            startTendRuntime({ contextsDirectory, stateRoot: join(contextsDirectory, "state-root") }),
            firstScope,
          )
          yield* Scope.extend(
            serveTendApi({
              daemonInstanceId: "daemon-1",
              runtime: firstRuntime,
              socketPath,
            }),
            firstScope,
          )
          const client = yield* startTendClient({
            reconnectDelay: "10 millis",
            socketPath,
          })
          const firstReady = yield* nextCanvasStateMatching(
            client.canvas,
            (state) => state.status === "ready",
          )

          yield* Scope.close(firstScope, Exit.succeed(undefined))
          const unavailable = yield* nextCanvasStateMatching(
            client.canvas,
            (state) => state.status === "unavailable",
          )

          const secondScope = yield* Scope.make()
          const secondRuntime = yield* Scope.extend(
            startTendRuntime({ contextsDirectory, stateRoot: join(contextsDirectory, "state-root") }),
            secondScope,
          )
          yield* Scope.extend(
            serveTendApi({
              daemonInstanceId: "daemon-2",
              runtime: secondRuntime,
              socketPath,
            }),
            secondScope,
          )
          const secondReady = yield* nextCanvasStateMatching(
            client.canvas,
            (state) =>
              state.status === "ready" &&
              state.daemonInstanceId === "daemon-2",
          )
          yield* Scope.close(secondScope, Exit.succeed(undefined))

          return { firstReady, secondReady, unavailable }
        }),
      ),
    )

    expect(result.firstReady).toMatchObject({
      status: "ready",
      stale: false,
      daemonInstanceId: "daemon-1",
    })
    expect(result.unavailable).toMatchObject({
      status: "unavailable",
      stale: true,
      issue: {
        code: "daemon-unavailable",
        message: "The Tend daemon is unavailable.",
      },
    })
    expect(result.unavailable.snapshot).toBe(result.firstReady.snapshot)
    expect(result.secondReady).toMatchObject({
      status: "ready",
      stale: false,
      daemonInstanceId: "daemon-2",
    })
    expect(Object.isFrozen(result.unavailable)).toBe(true)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test("concurrent client recovery joins one daemon start", async () => {
  const root = await mkdtemp(join(tmpdir(), "tend-daemon-"))
  const contextsDirectory = join(root, "contexts")
  const socketPath = join(root, "tend.sock")
  let starts = 0

  try {
    await mkdir(contextsDirectory)

    const result = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const daemonScope = yield* Scope.make()
          const runtime = yield* Scope.extend(
            startTendRuntime({ contextsDirectory, stateRoot: join(contextsDirectory, "state-root") }),
            daemonScope,
          )
          const ensureStarted = yield* Deferred.make<void>()
          const allowStart = yield* Deferred.make<void>()
          // The client gets its own scope so it can be stopped *before* the
          // daemon it talks to. Closing them the other way round is what made
          // this test hang: see the teardown below.
          const clientScope = yield* Scope.make()
          const client = yield* Scope.extend(
            startTendClient({
              ensureDaemon: () =>
                Effect.gen(function* () {
                  starts += 1
                  yield* Deferred.succeed(ensureStarted, undefined)
                  yield* Deferred.await(allowStart)
                  yield* Scope.extend(
                    serveTendApi({
                      daemonInstanceId: "daemon-recovered",
                      runtime,
                      socketPath,
                    }),
                    daemonScope,
                  )
                }).pipe(Effect.asVoid),
              reconnectDelay: "10 millis",
              socketPath,
            }),
            clientScope,
          )
          const first = yield* client.toolkit.sessions
            .inspect()
            .pipe(Effect.fork)
          const second = yield* client.toolkit.sessions
            .inspect()
            .pipe(Effect.fork)
          yield* Deferred.await(ensureStarted)
          const startsWhileBlocked = starts
          yield* Deferred.succeed(allowStart, undefined)
          const [firstInventory, secondInventory] = yield* Effect.all([
            Fiber.join(first),
            Fiber.join(second),
          ])
          // Order matters, and this test hung for a year's worth of sessions
          // because it was the other way round. With the daemon torn down
          // first, the client is still reconnecting every 10ms: it finds the
          // socket gone, calls `ensureDaemon` a second time, and that handler
          // extends a scope which is at that moment closing — which never
          // returns. Whether the reconnect tick lands inside the teardown
          // window is a coin toss, which is why this presented as load and why
          // running a sibling test first changed the answer.
          yield* Scope.close(clientScope, Exit.succeed(undefined))
          yield* Scope.close(daemonScope, Exit.succeed(undefined))
          return {
            firstInventory,
            secondInventory,
            startsWhileBlocked,
          }
        }),
      ),
    )

    expect(result.startsWhileBlocked).toBe(1)
    expect(starts).toBe(1)
    expect(result.firstInventory.sessions).toEqual([])
    expect(result.secondInventory.sessions).toEqual([])
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test("a dead same-user daemon lock and refused socket are reclaimed once", async () => {
  const root = await mkdtemp(join(tmpdir(), "tend-daemon-"))
  const contextsDirectory = join(root, "contexts")
  const socketPath = join(root, "tend.sock")
  const lockPath = `${socketPath}.lock`

  try {
    await mkdir(contextsDirectory)
    const staleServer = Bun.serve({
      unix: socketPath,
      fetch: () => new Response("stale"),
    })
    await staleServer.stop(true)
    await writeFile(
      lockPath,
      `${JSON.stringify({
        version: 1,
        pid: 2_147_483_647,
        uid: process.getuid?.() ?? -1,
      })}\n`,
      { mode: 0o600 },
    )

    const inventory = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const runtime = yield* startTendRuntime({ contextsDirectory, stateRoot: join(contextsDirectory, "state-root") })
          yield* serveTendApi({
            daemonInstanceId: "daemon-recovered",
            runtime,
            socketPath,
          })
          return yield* makeTendClient({ socketPath }).toolkit.sessions
            .inspect()
        }),
      ),
    )

    expect(inventory.sessions).toEqual([])
    await expect(stat(socketPath)).rejects.toThrow()
    await expect(stat(lockPath)).rejects.toThrow()
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test("daemon startup never removes a regular file or symlink at the socket path", async () => {
  const root = await mkdtemp(join(tmpdir(), "tend-daemon-"))
  const contextsDirectory = join(root, "contexts")
  const regularPath = join(root, "regular.sock")
  const symlinkPath = join(root, "symlink.sock")
  const symlinkTarget = join(root, "target.txt")

  try {
    await mkdir(contextsDirectory)
    await writeFile(regularPath, "regular sentinel")
    await writeFile(symlinkTarget, "symlink sentinel")
    await symlink(symlinkTarget, symlinkPath)

    const failures = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const runtime = yield* startTendRuntime({ contextsDirectory, stateRoot: join(contextsDirectory, "state-root") })
          const regular = yield* serveTendApi({
            daemonInstanceId: "daemon-regular",
            runtime,
            socketPath: regularPath,
          }).pipe(Effect.either)
          const symbolic = yield* serveTendApi({
            daemonInstanceId: "daemon-symlink",
            runtime,
            socketPath: symlinkPath,
          }).pipe(Effect.either)
          return { regular, symbolic }
        }),
      ),
    )

    for (const failure of [failures.regular, failures.symbolic]) {
      expect(failure).toMatchObject({
        _tag: "Left",
        left: {
          _tag: "TendApiHostError",
          message: "The Tend daemon is unavailable.",
        },
      })
    }
    expect(await readFile(regularPath, "utf8")).toBe(
      "regular sentinel",
    )
    expect(await readFile(symlinkTarget, "utf8")).toBe(
      "symlink sentinel",
    )
    expect((await lstat(symlinkPath)).isSymbolicLink()).toBe(true)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test("the transfer route carries a door's answers in and refuses an unbounded one", async () => {
  const root = await mkdtemp(join(tmpdir(), "tend-daemon-"))
  const contextsDirectory = join(root, "contexts")
  const socketPath = join(root, "tend.sock")
  const evidenceFile = join(root, "arrivals.jsonl")

  try {
    await mkdir(contextsDirectory)
    await writeContext(contextsDirectory, "workers", {
      id: "workers",
      title: "Workers",
    })
    const reviewersDirectory = join(contextsDirectory, "reviewers")
    await mkdir(reviewersDirectory)
    await writeFile(
      join(reviewersDirectory, "tend.context.ts"),
      [
        `import { appendFile } from "node:fs/promises"`,
        `import { Effect } from "effect"`,
        `import { defineContext } from "tend"`,
        "export default defineContext({",
        `  id: "reviewers", title: "Reviewers",`,
        "  onSessionArrive: ({ data }) =>",
        `    Effect.promise(() => appendFile(${JSON.stringify(evidenceFile)},`,
        "      JSON.stringify(data ?? null) + \"\\n\")),",
        "})",
      ].join("\n"),
    )

    const result = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const runtime = yield* startTendRuntime({
            stateRoot: join(contextsDirectory, "state-root"),
            contextsDirectory,
            sessions: {
              generateId: () => "zellij-1",
              store: makeJsonSessionRegistryStore(join(root, "registry.json")),
              transport: {
                create: () => Effect.void,
                list: Effect.succeed(new Set<string>()),
              },
            },
          })
          yield* nextSnapshotMatching(
            runtime.snapshots,
            (snapshot) => snapshot.contexts.length === 2,
          )
          yield* runtime.toolkit.sessions.create({
            id: "session-1",
            contextId: "workers",
            launch: { executable: "codex", args: [] },
          })
          yield* serveTendApi({
            daemonInstanceId: "daemon-transfer",
            runtime,
            socketPath,
          })
          const post = (body: unknown) =>
            Effect.promise(() =>
              fetch("http://localhost/v1/sessions/transfer", {
                unix: socketPath,
                method: "POST",
                headers: { "content-type": "application/json" },
                body: JSON.stringify(body),
              }).then(async (response) => ({
                body: await response.json(),
                status: response.status,
              })),
            )
          const oversized = yield* post({
            sessionId: "session-1",
            toContextId: "reviewers",
            // Past the 3 KiB an interaction payload may carry, well inside
            // the socket's own body limit — so the route is what refuses it.
            data: { note: "x".repeat(4 * 1024) },
          })
          const answered = yield* post({
            sessionId: "session-1",
            toContextId: "reviewers",
            data: { subject: "the queue" },
          })
          return { answered, oversized }
        }),
      ),
    )

    // Bounded exactly like artifact interaction data, before trusted context
    // code sees a byte of it.
    expect(result.oversized).toEqual({
      status: 400,
      body: {
        protocolVersion: 1,
        ok: false,
        error: {
          code: "invalid-session-input",
          message: "The session request is invalid.",
        },
      },
    })
    expect(result.answered.status).toBe(200)
    expect(result.answered.body).toMatchObject({
      ok: true,
      result: { id: "session-1", contextId: "reviewers" },
    })
    expect(await readFile(evidenceFile, "utf8")).toBe(
      `${JSON.stringify({ subject: "the queue" })}\n`,
    )
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test("the daemon roots context state beside the registry it is told, under state/", async () => {
  const root = await mkdtemp(join(tmpdir(), "tend-daemon-state-root-"))
  const contextsDirectory = join(root, "contexts")
  const registryPath = join(root, "session-registry.json")
  const socketPath = join(root, "tend.sock")
  const evidenceFile = join(root, "environment-evidence.txt")

  try {
    await mkdir(contextsDirectory)
    const contextDirectory = join(contextsDirectory, "workers")
    await mkdir(contextDirectory)
    await writeFile(
      join(contextDirectory, "tend.context.ts"),
      [
        `import { writeFileSync } from "node:fs"`,
        `import { defineContext } from "tend"`,
        `export default defineContext((tend) => {`,
        `  writeFileSync(${JSON.stringify(evidenceFile)}, tend.stateDirectory("workers"))`,
        `  return { id: "workers", title: "Workers" }`,
        `})`,
      ].join("\n"),
    )
    await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          yield* startTendDaemon({
            contextsDirectory,
            daemonInstanceId: "daemon-state-root",
            registryPath,
            repositoryPath: root,
            sessions: {
              generateId: () => "state-root-zellij",
              transport: {
                create: () => Effect.void,
                list: Effect.succeed(new Set()),
              },
            },
            socketPath,
          })
          const client = makeTendClient({
            generateId: () => "unused",
            socketPath,
          })
          yield* nextSnapshotMatching(
            client.snapshots,
            (snapshot) => snapshot.contexts[0]?.id === "workers",
          )
        }),
      ),
    )

    // The same derivation the daemon already uses for agent-capabilities:
    // dirname(registryPath), no new flag, so the remote binary's argv
    // contract cannot skew against it.
    expect(await readFile(evidenceFile, "utf8")).toBe(
      join(root, "state", "workers"),
    )
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test("companion conversations live beside the registry as a sibling of state/, never under tmpdir", () => {
  expect(
    companionConversationRootForRegistry("/tmp/tend/session-registry.json"),
  ).toBe("/tmp/tend/companions")
  // A sibling, not a child: state/<name> is what stateDirectory(name) can
  // reach, so "companions" must not be a name a context could collide with.
  expect(
    companionConversationRootForRegistry("/tmp/tend/session-registry.json"),
  ).not.toContain("/state/")
})
