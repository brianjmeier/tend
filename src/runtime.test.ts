import { expect, test } from "bun:test"
import {
  mkdtemp,
  mkdir,
  readdir,
  readFile,
  rename,
  rm,
  unlink,
  writeFile,
} from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Deferred, Duration, Effect, Fiber, Option, Stream } from "effect"
import {
  makeJsonArtifactStore,
  makeJsonSessionRegistryStore,
  makeZellijSessionTransport,
  SessionProgramCloseError,
  SessionRegistryError,
  SessionTransportCloseError,
  SessionTransportCreateError,
  startTendRuntime,
  type CanvasSnapshot,
  type CommandRunner,
  type SessionTransport,
  type SessionProgramAdapter,
  type SessionRegistry,
  type SessionRegistryStore,
  type TendRuntime,
} from "./index"
import type { ArtifactDocument } from "./artifact"
import {
  createMinimalLineLaunch,
  MINIMAL_LINE_ADAPTER_KEY,
  minimalLineProgramAdapter,
} from "../examples/program-adapters/minimal-line"
import { expectFrozen } from "./test-frozen"

const writeRawContext = async (
  contextsDirectory: string,
  directoryName: string,
  source: string,
) => {
  const contextDirectory = join(contextsDirectory, directoryName)
  await mkdir(contextDirectory)
  await writeFile(join(contextDirectory, "tend.context.ts"), source)
}

const replaceRawContext = (
  contextsDirectory: string,
  directoryName: string,
  source: string,
) =>
  writeFile(
    join(contextsDirectory, directoryName, "tend.context.ts"),
    source,
  )

const lifecycleContextSource = ({
  id,
  title,
  version,
  evidenceFile,
}: {
  readonly id: string
  readonly title: string
  readonly version: string
  readonly evidenceFile: string
}) =>
  [
    `import { appendFile } from "node:fs/promises"`,
    `import { Effect } from "effect"`,
    `import { defineContext } from "tend"`,
    "export default defineContext({",
    `  id: ${JSON.stringify(id)}, title: ${JSON.stringify(title)},`,
    "  setup: () => Effect.gen(function* () {",
    `    yield* Effect.promise(() => appendFile(${JSON.stringify(evidenceFile)}, ${JSON.stringify(`setup ${version}\n`)}))`,
    "    return () => Effect.promise(() =>",
    `      appendFile(${JSON.stringify(evidenceFile)}, ${JSON.stringify(`cleanup ${version}\n`)}),`,
    "    )",
    "  }),",
    "})",
  ].join("\n")

const writeContext = async (
  contextsDirectory: string,
  directoryName: string,
  definition: { readonly id: string; readonly title: string },
) => {
  await writeRawContext(
    contextsDirectory,
    directoryName,
    [
      `import { defineContext } from "tend"`,
      `export default defineContext(${JSON.stringify(definition)})`,
    ].join("\n"),
  )
}

const nextSnapshotAfter = (
  runtime: TendRuntime,
  revision: number,
): Effect.Effect<CanvasSnapshot, unknown> =>
  nextSnapshotMatching(runtime, (snapshot) => snapshot.revision > revision)

const nextSnapshotMatching = (
  runtime: TendRuntime,
  predicate: (snapshot: CanvasSnapshot) => boolean,
): Effect.Effect<CanvasSnapshot, unknown> =>
  runtime.snapshots.pipe(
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

/**
 * Points the process temp directory at a private one for the duration of `body`.
 *
 * A runtime creates its build directory with `mkdtemp` under `tmpdir()`, and
 * the only way a test can find that directory is to enumerate `tmpdir()` for
 * the `tend-context-builds-` prefix. That enumeration reads a namespace shared
 * with every other process on the machine — including another agent's Tend
 * suite — so the test could pick up a directory it does not own and then
 * `readdir` it after its real owner had removed it. The result was an ENOENT
 * defect, one-off, only under load, and indistinguishable from noise:
 *
 *     ENOENT: no such file or directory, scandir '/…/T/tend-context-builds-Jn95S2'
 *
 * `mkdtemp` prevented a name *collision*; it never prevented *enumeration* of
 * a sibling. With a private root the enumeration can only ever see this test's
 * own runtime, whatever else is running.
 */
const withPrivateTmpdir = async <A>(body: () => Promise<A>): Promise<A> => {
  const privateRoot = await mkdtemp(join(tmpdir(), "tend-private-tmp-"))
  const previous = process.env.TMPDIR
  process.env.TMPDIR = privateRoot
  try {
    return await body()
  } finally {
    if (previous === undefined) {
      delete process.env.TMPDIR
    } else {
      process.env.TMPDIR = previous
    }
    await rm(privateRoot, { recursive: true, force: true })
  }
}

const listContextBuildDirectories = async (): Promise<Set<string>> =>
  new Set(
    (await readdir(tmpdir(), { withFileTypes: true }))
      .filter(
        (entry) =>
          entry.isDirectory() &&
          entry.name.startsWith("tend-context-builds-"),
      )
      .map((entry) => join(tmpdir(), entry.name)),
  )

type ArchiveCloseMode = "failure" | "success" | "timeout"

const runArchiveScenario = async ({
  archivePersistence = "success",
  archiveTimeout = "20 millis",
  program,
  zellij,
}: {
  readonly archivePersistence?: "failure" | "success"
  readonly archiveTimeout?: Duration.DurationInput
  readonly program?: ArchiveCloseMode
  readonly zellij: ArchiveCloseMode
}) => {
  const contextsDirectory = await mkdtemp(join(tmpdir(), "tend-contexts-"))
  const registryPath = join(contextsDirectory, "session-registry.json")
  const events: string[] = []

  try {
    await writeContext(contextsDirectory, "workers", {
      id: "workers",
      title: "Workers",
    })
    const durableStore = makeJsonSessionRegistryStore(registryPath)
    await Effect.runPromise(
      durableStore.replace({
        version: 1,
        sessions: [
          {
            id: "session-1",
            zellijSessionId: "tend-zellij-1",
            contextId: "workers",
            archived: false,
          },
        ],
      }),
    )
    const store: SessionRegistryStore = {
      load: durableStore.load,
      replace: (registry) =>
        Effect.sync(() => {
          const session = registry.sessions[0]
          events.push(
            `persist:${session?.archived ?? "empty"}:${session?.archivePhase ?? "none"}`,
          )
        }).pipe(
          Effect.zipRight(
            archivePersistence === "failure" &&
              registry.sessions.some((session) => session.archived)
              ? Effect.fail(new SessionRegistryError())
              : durableStore.replace(registry),
          ),
        ),
    }
    const closeForProgram = (
      mode: ArchiveCloseMode,
    ): ReturnType<SessionProgramAdapter["close"]> =>
      Effect.sync(() => {
        events.push("program")
      }).pipe(
        Effect.zipRight(
          mode === "success"
            ? Effect.void
            : mode === "failure"
              ? Effect.fail(new SessionProgramCloseError())
              : Effect.never,
        ),
      )
    const closeForZellij = (
      mode: ArchiveCloseMode,
    ): ReturnType<NonNullable<SessionTransport["close"]>> =>
      Effect.sync(() => {
        events.push("zellij")
      }).pipe(
        Effect.zipRight(
          mode === "success"
            ? Effect.void
            : mode === "failure"
              ? Effect.fail(new SessionTransportCloseError())
              : Effect.never,
        ),
      )

    return await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const runtime = yield* startTendRuntime({
            stateRoot: join(contextsDirectory, "state-root"),
            contextsDirectory,
            sessions: {
              archiveTimeout,
              generateId: () => "unused",
              ...(program === undefined
                ? {}
                : {
                    programAdapter: {
                      close: () => closeForProgram(program),
                    },
                  }),
              store,
              transport: {
                close: () => closeForZellij(zellij),
                create: () => Effect.dieMessage("must not create"),
                list: Effect.succeed(new Set(["tend-zellij-1"])),
              },
            },
          })
          const initial = yield* nextSnapshotAfter(runtime, -1)
          const missingSnapshot =
            archivePersistence === "failure" && zellij === "success"
              ? yield* nextSnapshotMatching(
                  runtime,
                  (snapshot) =>
                    snapshot.contexts[0]?.sessions[0]?.lifecycle ===
                    "missing",
                ).pipe(Effect.forkScoped)
              : undefined
          const archived = yield* runtime.toolkit.sessions
            .archive({ sessionId: "session-1" })
            .pipe(Effect.either)
          return {
            archived,
            durable: yield* durableStore.load,
            events,
            initial,
            inventory: yield* runtime.toolkit.sessions.inspect(),
            ...(missingSnapshot === undefined
              ? {}
              : { missingSnapshot: yield* missingSnapshot }),
          }
        }),
      ),
    )
  } finally {
    await rm(contextsDirectory, { recursive: true, force: true })
  }
}

const countBuildArtifacts = async (buildDirectory: string): Promise<number> =>
  (await readdir(buildDirectory, { withFileTypes: true })).filter((entry) =>
    entry.isDirectory(),
  ).length

/**
 * Waits for the build directory to hold `expected` artifacts, and returns what
 * it actually holds — so a caller still asserts the number and still fails on
 * the wrong one.
 *
 * This replaces a fixed `sleep`, which was really the assumption that a context
 * finishes building within 120ms. `Bun.build` is CPU-bound, so on a busy
 * machine it does not: measured under twenty-eight competing CPU hogs, this
 * count came back 2 instead of 3, and the test failed for the machine's reasons
 * rather than the code's. Waiting for the condition rather than for the clock
 * removes the load dependence without weakening the assertion — an artifact
 * that never arrives still fails, and one too many still fails.
 */
const buildArtifactsSettlingAt = async (
  buildDirectory: string,
  expected: number,
): Promise<number> => {
  const deadline = Date.now() + 10_000
  let count = await countBuildArtifacts(buildDirectory)
  while (count !== expected && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 10))
    count = await countBuildArtifacts(buildDirectory)
  }
  return count
}

const directoryExists = async (directory: string): Promise<boolean> =>
  readdir(directory).then(
    () => true,
    () => false,
  )

test("adding a valid context publishes one revisioned canvas region", async () => {
  const contextsDirectory = await mkdtemp(join(tmpdir(), "tend-contexts-"))

  try {
    const snapshot = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const runtime = yield* startTendRuntime({ contextsDirectory, stateRoot: join(contextsDirectory, "state-root") })
          const nextSnapshot = yield* nextSnapshotAfter(runtime, 0).pipe(
            Effect.forkScoped,
          )

          yield* Effect.promise(() =>
            writeContext(contextsDirectory, "my-workers", {
              id: "workers",
              title: "Workers",
            }),
          )

          return yield* nextSnapshot
        }),
      ),
    )

    expect(snapshot).toEqual({
      revision: 1,
      contexts: [
        {
          id: "workers",
          title: "Workers",
          availability: "active",
          sessions: [],
        },
      ],
    })
    expectFrozen(snapshot)
    expectFrozen(snapshot.contexts)
    expectFrozen(snapshot.contexts[0])
    expectFrozen(snapshot.contexts[0]?.sessions)
  } finally {
    await rm(contextsDirectory, { recursive: true, force: true })
  }
})

test("agents can mutate only their own durable artifact namespace", async () => {
  const root = await mkdtemp(join(tmpdir(), "tend-agent-artifacts-"))
  const contextsDirectory = join(root, "contexts")
  const liveAttachments = new Set<string>()
  const sentInputs: Array<readonly [string, string]> = []
  const generatedIds = ["attachment-a", "attachment-b"]
  const artifactDocument: ArtifactDocument = {
    version: 1,
    rootComponentId: "root",
    components: [
      {
        id: "root",
        type: "stack",
        children: ["prose", "apply"],
      },
      { id: "prose", type: "prose", properties: { text: "Owned by the caller" } },
      {
        id: "apply",
        type: "button",
        properties: { label: "Apply plan", actionId: "apply-plan" },
      },
    ],
    data: {},
  }

  try {
    await mkdir(contextsDirectory)
    await writeContext(contextsDirectory, "workers", {
      id: "workers",
      title: "Workers",
    })
    const runtime = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const active = yield* startTendRuntime({
            stateRoot: join(contextsDirectory, "state-root"),
            contextsDirectory,
            artifacts: {
              store: makeJsonArtifactStore(join(root, "artifacts.json")),
            },
            sessions: {
              generateId: () => generatedIds.shift() ?? "unused",
              store: makeJsonSessionRegistryStore(join(root, "sessions.json")),
              transport: {
                close: (attachmentId) =>
                  Effect.sync(() => {
                    liveAttachments.delete(attachmentId)
                  }),
                create: ({ zellijSessionId }) =>
                  Effect.sync(() => {
                    liveAttachments.add(zellijSessionId)
                  }),
                list: Effect.sync(() => new Set(liveAttachments)),
                sendInput: (transportSessionId, input) =>
                  Effect.sync(() => {
                    sentInputs.push([transportSessionId, input])
                  }),
              },
            },
          })
          yield* active.toolkit.sessions.create({
            id: "agent-a",
            contextId: "workers",
            launch: { executable: "pi", args: [] },
          })
          yield* active.toolkit.sessions.create({
            id: "agent-b",
            contextId: "workers",
            launch: { executable: "pi", args: [] },
          })
          const artifactSnapshot = yield* nextSnapshotMatching(
            active,
            (snapshot) =>
              snapshot.contexts[0]?.sessions.find(
                ({ id }) => id === "agent-a",
              )?.artifacts?.[0]?.revision === 1,
          ).pipe(Effect.forkScoped)
          const created = yield* active.manageAgentArtifact({
            callerSessionId: "agent-a",
            action: "create",
            artifactId: "plan",
            title: "Agent A plan",
            document: artifactDocument,
          })
          const interaction = {
            artifactId: "plan",
            artifactRevision: 1,
            componentId: "apply",
            actionId: "apply-plan",
            data: { approved: true },
          }
          yield* active.dispatchArtifactInteraction("agent-a", interaction)
          const crossSessionInteraction = yield* active
            .dispatchArtifactInteraction("agent-b", interaction)
            .pipe(Effect.either)
          const otherNamespace = yield* active
            .manageAgentArtifact({
              callerSessionId: "agent-b",
              action: "update",
              artifactId: "plan",
              expectedRevision: 1,
              title: "Forged update",
            })
            .pipe(Effect.either)
          const own = yield* active.inspectAgentArtifacts("agent-a")
          const other = yield* active.inspectAgentArtifacts("agent-b")
          yield* active.toolkit.sessions.archive({ sessionId: "agent-a" })
          const retainedAfterSessionArchive = yield* active.inspectArtifacts(
            "agent-a",
          )
          const archivedOwnerMutation = yield* active
            .manageAgentArtifact({
              callerSessionId: "agent-a",
              action: "update",
              artifactId: "plan",
              expectedRevision: 1,
              title: "Must stay read only",
            })
            .pipe(Effect.either)
          return {
            archivedOwnerMutation,
            artifactSnapshot: yield* artifactSnapshot,
            created,
            crossSessionInteraction,
            otherNamespace,
            own,
            other,
            retainedAfterSessionArchive,
          }
        }),
      ),
    )

    expect(runtime.created).toMatchObject({
      sessionId: "agent-a",
      artifactId: "plan",
      revision: 1,
    })
    expect(sentInputs).toEqual([
      [
        "tend-attachment-a",
        '[Tend artifact interaction] {"artifactId":"plan","artifactRevision":1,"componentId":"apply","actionId":"apply-plan","data":{"approved":true}}',
      ],
    ])
    expect(runtime.crossSessionInteraction).toMatchObject({
      _tag: "Left",
      left: { code: "artifact-not-found" },
    })
    expect(
      runtime.artifactSnapshot.contexts[0]?.sessions.find(
        ({ id }) => id === "agent-a",
      )?.artifacts,
    ).toEqual([
      {
        artifactId: "plan",
        title: "Agent A plan",
        lifecycle: "active",
        revision: 1,
        updatedAt: runtime.created.updatedAt,
      },
    ])
    expect(runtime.otherNamespace).toMatchObject({
      _tag: "Left",
      left: { code: "artifact-not-found" },
    })
    expect(runtime.own).toEqual([runtime.created])
    expect(runtime.other).toEqual([])
    expect(runtime.retainedAfterSessionArchive).toEqual([runtime.created])
    expect(runtime.archivedOwnerMutation).toMatchObject({
      _tag: "Left",
      left: { code: "agent-session-unavailable" },
    })
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test("changing a session display name publishes the normal canvas snapshot", async () => {
  const contextsDirectory = await mkdtemp(join(tmpdir(), "tend-contexts-"))

  try {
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
              generateId: () => "transport-1",
              store: makeJsonSessionRegistryStore(
                join(contextsDirectory, "sessions.json"),
              ),
              transport: {
                create: () => Effect.void,
                list: Effect.succeed(new Set()),
              },
            },
          })
          yield* nextSnapshotMatching(
            runtime,
            (snapshot) => snapshot.contexts.length === 1,
          )
          yield* runtime.toolkit.sessions.create({
            id: "worker-1",
            contextId: "workers",
            launch: { executable: "pi", args: [] },
          })
          const namedSnapshot = yield* nextSnapshotMatching(
            runtime,
            (snapshot) =>
              snapshot.contexts[0]?.sessions[0]?.displayName ===
              "Refine session metadata",
          ).pipe(Effect.forkScoped)
          const renamed = yield* runtime.toolkit.sessions.setDisplayName({
            sessionId: "worker-1",
            displayName: "Refine session metadata",
          })
          return { renamed, snapshot: yield* namedSnapshot }
        }),
      ),
    )

    expect(result.renamed).toMatchObject({
      id: "worker-1",
      displayName: "Refine session metadata",
    })
    expect(result.snapshot.contexts[0]?.sessions[0]).toEqual({
      id: "worker-1",
      displayName: "Refine session metadata",
      attachmentId: "tend-transport-1",
      lifecycle: "alive",
      revivable: true,
    })
  } finally {
    await rm(contextsDirectory, { recursive: true, force: true })
  }
})

test("agents inspect the Tend team and invoke generic context commands with current caller identity", async () => {
  const root = await mkdtemp(join(tmpdir(), "tend-agent-team-"))
  const contextsDirectory = join(root, "contexts")
  const sentInputs: Array<readonly [string, string]> = []
  const transportIds = ["agent-transport", "target-transport"]

  try {
    await mkdir(contextsDirectory)
    await writeRawContext(
      contextsDirectory,
      "workers",
      [
        `import { Effect, Schema } from "effect"`,
        `import { defineContext, defineContextCommand } from "tend"`,
        `export default defineContext({`,
        `  id: "workers", title: "Workers",`,
        `  commands: [defineContextCommand({`,
        `    id: "echo-caller",`,
        `    description: "Return the current Tend caller identity.",`,
        `    input: Schema.Struct({ value: Schema.String }),`,
        `    output: Schema.Struct({ value: Schema.String, sessionId: Schema.String, currentContextId: Schema.String, invocationId: Schema.String }),`,
        `    run: ({ input, caller, invocationId }) => Effect.succeed({ ...input, ...caller, invocationId }),`,
        `  })],`,
        `})`,
      ].join("\n"),
    )
    await writeContext(contextsDirectory, "reviewers", {
      id: "reviewers",
      title: "Reviewers",
    })

    const result = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const runtime = yield* startTendRuntime({
            stateRoot: join(contextsDirectory, "state-root"),
            contextsDirectory,
            sessions: {
              generateId: () => transportIds.shift()!,
              store: makeJsonSessionRegistryStore(join(root, "sessions.json")),
              transport: {
                close: () => Effect.void,
                create: () => Effect.void,
                list: Effect.succeed(new Set()),
                sendInput: (transportSessionId, input) =>
                  Effect.sync(() => {
                    sentInputs.push([transportSessionId, input])
                  }),
              },
            },
          })
          yield* nextSnapshotMatching(
            runtime,
            (snapshot) => snapshot.contexts.length === 2,
          )
          yield* runtime.toolkit.sessions.create({
            id: "agent-1",
            contextId: "workers",
            launch: { executable: "pi", args: [] },
          })
          yield* runtime.toolkit.sessions.create({
            id: "agent-2",
            contextId: "workers",
            launch: { executable: "pi", args: [] },
          })
          const activitySnapshot = yield* nextSnapshotMatching(
            runtime,
            (snapshot) =>
              snapshot.contexts
                .flatMap(({ sessions }) => sessions)
                .some(
                  ({ id, activity }) =>
                    id === "agent-1" && activity === "running",
                ),
          ).pipe(Effect.forkScoped)
          const reported = yield* runtime.reportProgramActivity(
            "agent-1",
            "running",
          )
          const runningSnapshot = yield* activitySnapshot
          const beforeTransfer = yield* runtime.inspectAgentTeam("agent-1")
          const messaged = yield* runtime.manageAgentSession({
            action: "send-input",
            callerSessionId: "agent-1",
            targetSessionId: "agent-1",
            input: "Please report your status.",
          })
          const targetMessaged = yield* runtime.manageAgentSession({
            action: "send-input",
            callerSessionId: "agent-1",
            targetSessionId: "agent-2",
            input: "Please review the current changes.",
          })
          const renamedSnapshot = yield* nextSnapshotMatching(
            runtime,
            (snapshot) =>
              snapshot.contexts
                .flatMap(({ sessions }) => sessions)
                .some(
                  ({ id, displayName }) =>
                    id === "agent-2" &&
                    displayName === "Review session metadata",
                ),
          ).pipe(Effect.forkScoped)
          const renamed = yield* runtime.manageAgentSession({
            action: "set-display-name",
            callerSessionId: "agent-1",
            targetSessionId: "agent-2",
            displayName: "Review session metadata",
          })
          yield* renamedSnapshot
          const selfRenamed = yield* runtime.manageAgentSession({
            action: "set-display-name",
            callerSessionId: "agent-1",
            targetSessionId: "agent-1",
            displayName: "Primary worker",
          })
          const statusSnapshot = yield* nextSnapshotMatching(
            runtime,
            (snapshot) =>
              snapshot.contexts
                .flatMap(({ sessions }) => sessions)
                .some(
                  ({ id, agentStatus }) =>
                    id === "agent-1" &&
                    agentStatus === "Implementing the typed status tracer",
                ),
          ).pipe(Effect.forkScoped)
          const statusSet = yield* runtime.manageAgentSession({
            action: "set-status",
            callerSessionId: "agent-1",
            status: "Implementing the typed status tracer",
          })
          const statusCanvas = yield* statusSnapshot
          const afterRename = yield* runtime.inspectAgentTeam("agent-1")
          const firstContextPage = yield* runtime.inspectAgentTeam(
            "agent-1",
            { contextLimit: 1 },
          )
          const renewed = yield* runtime.reportProgramActivity(
            "agent-1",
            "running",
          )
          const movedSnapshot = yield* nextSnapshotMatching(
            runtime,
            (snapshot) =>
              snapshot.contexts
                .find(({ id }) => id === "reviewers")
                ?.sessions.some(({ id }) => id === "agent-1") === true,
          ).pipe(Effect.forkScoped)
          const transferred = yield* runtime.manageAgentSession({
            action: "transfer",
            callerSessionId: "agent-1",
            targetSessionId: "agent-1",
            toContextId: "reviewers",
          })
          const afterTransferSnapshot = yield* movedSnapshot
          const secondContextPage = yield* runtime.inspectAgentTeam(
            "agent-1",
            { contextCursor: "1", contextLimit: 1 },
          )
          const invoked = yield* runtime.invokeContextCommand({
            callerSessionId: "agent-1",
            contextId: "workers",
            commandId: "echo-caller",
            input: { value: "hello" },
            invocationId: "pi-tool-call-1",
          })
          const archived = yield* runtime.manageAgentSession({
            action: "archive",
            callerSessionId: "agent-1",
            targetSessionId: "agent-1",
          })
          return {
            archived,
            afterRename,
            afterTransferSnapshot,
            beforeTransfer,
            firstContextPage,
            invoked,
            messaged,
            reported,
            renewed,
            renamed,
            runningSnapshot,
            secondContextPage,
            selfRenamed,
            statusCanvas,
            statusSet,
            targetMessaged,
            transferred,
          }
        }),
      ),
    )

    expect(result.beforeTransfer).toMatchObject({
      self: { sessionId: "agent-1", currentContextId: "workers" },
      currentContext: {
        id: "workers",
        title: "Workers",
        commands: [
          {
            id: "echo-caller",
            description: "Return the current Tend caller identity.",
          },
        ],
      },
      contexts: [
        { id: "reviewers", title: "Reviewers", commands: [] },
        {
          id: "workers",
          title: "Workers",
          commands: [
            {
              id: "echo-caller",
              description: "Return the current Tend caller identity.",
            },
          ],
        },
      ],
      sessions: [
        {
          id: "agent-1",
          contextId: "workers",
          activity: "running",
        },
        { id: "agent-2", contextId: "workers" },
      ],
      truncated: false,
    })
    expect(result.renamed).toMatchObject({
      id: "agent-2",
      contextId: "workers",
      displayName: "Review session metadata",
    })
    expect(result.selfRenamed).toMatchObject({
      id: "agent-1",
      contextId: "workers",
      displayName: "Primary worker",
    })
    expect(result.statusSet).toMatchObject({
      id: "agent-1",
      contextId: "workers",
      displayName: "Primary worker",
      activity: "running",
      agentStatus: "Implementing the typed status tracer",
    })
    expect(
      result.statusCanvas.contexts
        .flatMap(({ sessions }) => sessions)
        .find(({ id }) => id === "agent-1"),
    ).toMatchObject({
      activity: "running",
      agentStatus: "Implementing the typed status tracer",
    })
    expect(
      result.afterRename.sessions.find(({ id }) => id === "agent-2"),
    ).toMatchObject({
      id: "agent-2",
      contextId: "workers",
      displayName: "Review session metadata",
    })
    expect(
      result.afterRename.sessions.find(({ id }) => id === "agent-1"),
    ).toMatchObject({
      id: "agent-1",
      contextId: "workers",
      displayName: "Primary worker",
    })
    expect(JSON.stringify(result.beforeTransfer)).not.toContain(
      "tend-agent-transport",
    )
    expect(result.reported).toEqual({
      id: "agent-1",
      contextId: "workers",
      lifecycle: "alive",
      activity: "running",
    })
    expect(result.renewed).toEqual({
      ...result.reported,
      displayName: "Primary worker",
      agentStatus: "Implementing the typed status tracer",
    })
    expect(result.afterTransferSnapshot.revision).toBe(
      result.runningSnapshot.revision + 4,
    )
    expect(
      result.runningSnapshot.contexts
        .flatMap(({ sessions }) => sessions)
        .find(({ id }) => id === "agent-1"),
    ).toMatchObject({ activity: "running", lifecycle: "alive" })
    expect(result.messaged).toEqual({
      id: "agent-1",
      contextId: "workers",
      lifecycle: "alive",
      activity: "running",
    })
    expect(JSON.stringify(result.messaged)).not.toContain("attachmentId")
    expect(result.targetMessaged).toEqual({
      id: "agent-2",
      contextId: "workers",
      lifecycle: "alive",
    })
    expect(sentInputs).toEqual([
      [
        "tend-agent-transport",
        "[Tend teammate agent-1]: Please report your status.",
      ],
      [
        "tend-target-transport",
        "[Tend teammate agent-1]: Please review the current changes.",
      ],
    ])
    expect(result.firstContextPage).toMatchObject({
      currentContext: { id: "workers" },
      contexts: [{ id: "reviewers" }],
      nextContextCursor: "1",
      truncated: true,
    })
    expect(result.secondContextPage).toMatchObject({
      self: { currentContextId: "reviewers" },
      currentContext: { id: "reviewers" },
      contexts: [{ id: "workers" }],
      truncated: false,
    })
    expect(result.transferred).toEqual({
      id: "agent-1",
      contextId: "reviewers",
      displayName: "Primary worker",
      lifecycle: "alive",
      activity: "running",
      agentStatus: "Implementing the typed status tracer",
    })
    expect(result.invoked).toEqual({
      value: "hello",
      sessionId: "agent-1",
      currentContextId: "reviewers",
      invocationId: "pi-tool-call-1",
    })
    expect(result.archived).toEqual({
      id: "agent-1",
      contextId: "reviewers",
      displayName: "Primary worker",
      lifecycle: "missing",
    })
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test("program activity leases expire through reconciliation and archive clears them", async () => {
  const root = await mkdtemp(join(tmpdir(), "tend-activity-lease-"))
  const contextsDirectory = join(root, "contexts")
  const live = new Set<string>()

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
              activityLeaseDuration: "30 millis",
              generateId: () => "activity-zellij",
              reconcileInterval: "5 millis",
              store: makeJsonSessionRegistryStore(
                join(root, "sessions.json"),
              ),
              transport: {
                close: (id) =>
                  Effect.sync(() => {
                    live.delete(id)
                  }),
                create: ({ zellijSessionId }) =>
                  Effect.sync(() => {
                    live.add(zellijSessionId)
                  }),
                list: Effect.sync(() => new Set(live)),
              },
            },
          })
          yield* nextSnapshotMatching(
            runtime,
            (snapshot) => snapshot.contexts.length === 1,
          )
          yield* runtime.toolkit.sessions.create({
            id: "agent-1",
            contextId: "workers",
            launch: { executable: "pi", args: [] },
          })
          const active = yield* nextSnapshotMatching(
            runtime,
            (snapshot) =>
              snapshot.contexts[0]?.sessions[0]?.activity === "idle",
          ).pipe(Effect.forkScoped)
          yield* runtime.reportProgramActivity("agent-1", "idle")
          const activeSnapshot = yield* active
          const expiredSnapshot = yield* nextSnapshotMatching(
            runtime,
            (snapshot) =>
              snapshot.revision > activeSnapshot.revision &&
              snapshot.contexts[0]?.sessions[0]?.activity === undefined,
          )
          yield* runtime.reportProgramActivity(
            "agent-1",
            "requires-attention",
          )
          yield* runtime.manageAgentSession({
            action: "set-status",
            callerSessionId: "agent-1",
            status: "Waiting for review",
          })
          const archived = yield* runtime.toolkit.sessions.archive({
            sessionId: "agent-1",
          })
          yield* runtime.toolkit.sessions.restore({ sessionId: "agent-1" })
          const restored = yield* runtime.inspectAgentTeam("agent-1")
          return { activeSnapshot, archived, expiredSnapshot, restored }
        }),
      ),
    )

    expect(result.expiredSnapshot.revision).toBe(
      result.activeSnapshot.revision + 1,
    )
    expect(result.archived.activity).toBeUndefined()
    expect(result.archived.agentStatus).toBeUndefined()
    expect(result.restored.sessions[0]).toMatchObject({
      id: "agent-1",
      contextId: "workers",
    })
    expect(result.restored.sessions[0]).not.toHaveProperty("activity")
    expect(result.restored.sessions[0]).not.toHaveProperty("agentStatus")
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test("agent-authored status clears explicitly and resets when the daemon restarts", async () => {
  const root = await mkdtemp(join(tmpdir(), "tend-agent-status-restart-"))
  const contextsDirectory = join(root, "contexts")
  const store = makeJsonSessionRegistryStore(join(root, "sessions.json"))
  const live = new Set(["agent-zellij"])

  try {
    await mkdir(contextsDirectory)
    await writeContext(contextsDirectory, "workers", {
      id: "workers",
      title: "Workers",
    })
    await Effect.runPromise(
      store.replace({
        version: 1,
        sessions: [
          {
            id: "agent-1",
            zellijSessionId: "agent-zellij",
            contextId: "workers",
            archived: false,
          },
        ],
      }),
    )

    const start = () =>
      startTendRuntime({
        stateRoot: join(contextsDirectory, "state-root"),
        contextsDirectory,
        sessions: {
          generateId: () => "unused",
          reconcileInterval: "5 millis",
          store,
          transport: {
            create: () => Effect.dieMessage("must not create"),
            list: Effect.sync(() => new Set(live)),
          },
        },
      })

    const beforeRestart = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const runtime = yield* start()
          yield* nextSnapshotMatching(
            runtime,
            (snapshot) =>
              snapshot.contexts[0]?.sessions[0]?.lifecycle === "alive",
          )
          yield* runtime.manageAgentSession({
            action: "set-status",
            callerSessionId: "agent-1",
            status: "Implementing the status tracer",
          })
          const clearedSnapshot = yield* nextSnapshotMatching(
            runtime,
            (snapshot) =>
              snapshot.contexts[0]?.sessions[0]?.agentStatus === undefined,
          ).pipe(Effect.forkScoped)
          const cleared = yield* runtime.manageAgentSession({
            action: "set-status",
            callerSessionId: "agent-1",
            status: null,
          })
          yield* clearedSnapshot
          const authored = yield* runtime.manageAgentSession({
            action: "set-status",
            callerSessionId: "agent-1",
            status: "Ready for restart",
          })
          return { authored, cleared }
        }),
      ),
    )

    expect(beforeRestart.cleared).not.toHaveProperty("agentStatus")
    expect(beforeRestart.authored.agentStatus).toBe("Ready for restart")

    const afterRestart = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const runtime = yield* start()
          yield* nextSnapshotMatching(
            runtime,
            (snapshot) =>
              snapshot.contexts[0]?.sessions[0]?.lifecycle === "alive",
          )
          return yield* runtime.inspectAgentTeam("agent-1")
        }),
      ),
    )

    expect(afterRestart.sessions[0]).toMatchObject({
      id: "agent-1",
      contextId: "workers",
      lifecycle: "alive",
    })
    expect(afterRestart.sessions[0]).not.toHaveProperty("agentStatus")
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test("a missing harness cannot lend its activity lease to a replacement", async () => {
  const root = await mkdtemp(join(tmpdir(), "tend-missing-activity-"))
  const contextsDirectory = join(root, "contexts")
  const live = new Set(["replacement-zellij"])

  try {
    await mkdir(contextsDirectory)
    await writeContext(contextsDirectory, "workers", {
      id: "workers",
      title: "Workers",
    })
    const store = makeJsonSessionRegistryStore(join(root, "sessions.json"))
    await Effect.runPromise(
      store.replace({
        version: 1,
        sessions: [
          {
            id: "agent-1",
            zellijSessionId: "replacement-zellij",
            contextId: "workers",
            archived: false,
          },
        ],
      }),
    )
    const result = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const runtime = yield* startTendRuntime({
            stateRoot: join(contextsDirectory, "state-root"),
            contextsDirectory,
            sessions: {
              activityLeaseDuration: "5 seconds",
              generateId: () => "unused",
              reconcileInterval: "5 millis",
              store,
              transport: {
                create: () => Effect.dieMessage("must not create"),
                list: Effect.sync(() => new Set(live)),
              },
            },
          })
          yield* nextSnapshotMatching(
            runtime,
            (snapshot) => snapshot.contexts.length === 1,
          )
          yield* nextSnapshotMatching(
            runtime,
            (snapshot) =>
              snapshot.contexts[0]?.sessions[0]?.lifecycle === "alive",
          )
          yield* runtime.reportProgramActivity(
            "agent-1",
            "requires-attention",
          )
          live.clear()
          yield* nextSnapshotMatching(
            runtime,
            (snapshot) =>
              snapshot.contexts[0]?.sessions[0]?.lifecycle === "missing",
          )
          live.add("replacement-zellij")
          yield* nextSnapshotMatching(
            runtime,
            (snapshot) =>
              snapshot.contexts[0]?.sessions[0]?.lifecycle === "alive",
          )
          return yield* runtime.inspectAgentTeam("agent-1")
        }),
      ),
    )

    expect(result.sessions[0]).toMatchObject({
      id: "agent-1",
      contextId: "workers",
      lifecycle: "alive",
    })
    expect(result.sessions[0]).not.toHaveProperty("activity")
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test("an invalid command hot reload keeps the last staged command active", async () => {
  const root = await mkdtemp(join(tmpdir(), "tend-command-reload-"))
  const contextsDirectory = join(root, "contexts")
  const source = (duplicate: boolean) =>
    [
      `import { Effect, Schema } from "effect"`,
      `import { defineContext, defineContextCommand } from "tend"`,
      `const command = defineContextCommand({`,
      `  id: "version", description: "Return the staged version.",`,
      `  input: Schema.Struct({}), output: Schema.String,`,
      `  run: () => Effect.succeed("v1"),`,
      `})`,
      `export default defineContext({`,
      `  id: "workers", title: "Workers",`,
      `  commands: ${duplicate ? "[command, command]" : "[command]"},`,
      `})`,
    ].join("\n")

  try {
    await mkdir(contextsDirectory)
    await writeRawContext(
      contextsDirectory,
      "workers",
      source(false),
    )
    const result = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const runtime = yield* startTendRuntime({
            stateRoot: join(contextsDirectory, "state-root"),
            contextsDirectory,
            sessions: {
              generateId: () => "reload-agent-zellij",
              store: makeJsonSessionRegistryStore(join(root, "sessions.json")),
              transport: {
                create: () => Effect.void,
                list: Effect.succeed(new Set()),
              },
            },
          })
          yield* nextSnapshotMatching(
            runtime,
            (snapshot) => snapshot.contexts[0]?.id === "workers",
          )
          yield* runtime.toolkit.sessions.create({
            id: "reload-agent",
            contextId: "workers",
            launch: { executable: "pi", args: [] },
          })
          yield* Effect.promise(() =>
            replaceRawContext(
              contextsDirectory,
              "workers",
              source(true),
            ),
          )
          const failedReload = yield* nextSnapshotMatching(
            runtime,
            (snapshot) =>
              snapshot.contexts[0]?.issue?.code ===
              "context-reload-failed",
          )
          const invoked = yield* runtime.invokeContextCommand({
            callerSessionId: "reload-agent",
            contextId: "workers",
            commandId: "version",
            input: {},
            invocationId: "reload-check",
          })
          return { failedReload, invoked }
        }),
      ),
    )

    expect(result.failedReload.contexts[0]).toMatchObject({
      id: "workers",
      availability: "active",
      issue: {
        code: "context-reload-failed",
      },
    })
    expect(result.invoked).toBe("v1")
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test("starting the Context Builder launches one clearly named session and reuses it while active", async () => {
  const root = await mkdtemp(join(tmpdir(), "tend-context-builder-"))
  const contextsDirectory = join(root, "contexts")
  const repositoryPath = join(root, "repository")
  const launches: unknown[] = []
  let zellijUnavailable = false
  let listFailureObserved = false

  try {
    await mkdir(contextsDirectory)
    await mkdir(repositoryPath)

    const result = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const runtime = yield* startTendRuntime({
            stateRoot: join(contextsDirectory, "state-root"),
            contextBuilderAdapter: {
              launch: ({ initialPrompt }) => ({
                executable: "profile-harness",
                args: ["--profile", "personal", initialPrompt],
              }),
            },
            contextsDirectory,
            repositoryPath,
            sessions: {
              generateId: () => "builder-transport",
              store: makeJsonSessionRegistryStore(join(root, "sessions.json")),
              transport: {
                create: (launch) =>
                  Effect.sync(() => {
                    launches.push(launch)
                  }),
                list: Effect.suspend(() =>
                  zellijUnavailable
                    ? Effect.sync(() => {
                        listFailureObserved = true
                      }).pipe(
                        Effect.zipRight(
                          Effect.fail(new Error("Zellij is unavailable")),
                        ),
                      )
                    : Effect.succeed(new Set(["tend-builder-transport"])),
                ),
              },
            },
          })

          const first = yield* runtime.startContextBuilder()
          const second = yield* runtime.startContextBuilder()
          zellijUnavailable = true
          const duringFailure = yield* runtime.startContextBuilder()
          return { duringFailure, first, second }
        }),
      ),
    )

    expect(result.first).toEqual({
      id: "context-builder",
      name: "Context Builder",
      attachmentId: "tend-builder-transport",
    })
    expect(result.second).toEqual(result.first)
    expect(result.duringFailure).toEqual(result.first)
    expect(listFailureObserved).toBe(true)
    expect(launches).toHaveLength(1)
    expect(launches[0]).toMatchObject({ cwd: repositoryPath })
    expect(
      (launches[0] as { readonly args: readonly string[] }).args[0],
    ).toBe("profile-harness")
    expect(
      (launches[0] as { readonly args: readonly string[] }).args[3],
    ).toContain(JSON.stringify(contextsDirectory))
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test("a broken builder profile is reported as broken rather than as missing, and nothing is started", async () => {
  const root = await mkdtemp(join(tmpdir(), "tend-context-builder-broken-"))
  const contextsDirectory = join(root, "contexts")
  const builderDirectory = join(root, "profiles", "context-builder")
  const launches: unknown[] = []

  try {
    await mkdir(contextsDirectory)
    await mkdir(builderDirectory, { recursive: true })
    await Bun.write(
      join(builderDirectory, "tend.builder.ts"),
      `import { helper } from "./not-a-file"
       export default { launch: () => helper() }
      `,
    )

    const failure = await Effect.runPromise(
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
                  }),
                list: Effect.succeed(new Set<string>()),
              },
            },
          })
          return yield* runtime.startContextBuilder().pipe(Effect.flip)
        }),
      ),
    )

    expect(failure.code).toBe("context-builder-load-failed")
    expect(failure.message).toBe(
      "The Context Builder program could not be loaded.",
    )
    // A profile that cannot be read is not a session that half-exists.
    expect(launches).toEqual([])
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test("starting the Context Builder replaces a session that disappeared from Zellij", async () => {
  const root = await mkdtemp(join(tmpdir(), "tend-context-builder-missing-"))
  const contextsDirectory = join(root, "contexts")
  const repositoryPath = join(root, "repository")
  const launches: string[] = []
  let listedSessions = ""
  let generatedId = 0
  const runner: CommandRunner = {
    run: (args) =>
      Effect.sync(() => {
        if (args[1] === "list-sessions") {
          return { exitCode: 0, stdout: listedSessions, stderr: "" }
        }
        if (args.includes("attach")) {
          launches.push(args.at(-1)!)
        }
        return { exitCode: 0, stdout: "", stderr: "" }
      }),
  }

  try {
    await mkdir(contextsDirectory)
    await mkdir(repositoryPath)

    const result = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const runtime = yield* startTendRuntime({
            stateRoot: join(contextsDirectory, "state-root"),
            contextBuilderAdapter: {
              launch: () => ({ executable: "builder-harness", args: [] }),
            },
            contextsDirectory,
            repositoryPath,
            sessions: {
              generateId: () => `builder-transport-${++generatedId}`,
              store: makeJsonSessionRegistryStore(join(root, "sessions.json")),
              transport: makeZellijSessionTransport({ runner }),
            },
          })

          const first = yield* runtime.startContextBuilder()
          listedSessions = `${first.attachmentId} [Created now] (EXITED - attach to resurrect)\n`
          const second = yield* runtime.startContextBuilder()
          listedSessions += `${second.attachmentId} [Created now] \n`
          const reused = yield* runtime.startContextBuilder()
          return { first, reused, second }
        }),
      ),
    )

    expect(result.first.id).toBe("context-builder")
    expect(result.second.id).toBe("context-builder-2")
    expect(result.second.attachmentId).not.toBe(result.first.attachmentId)
    expect(result.reused).toEqual(result.second)
    expect(launches).toHaveLength(2)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test("creating a session starts it in the one configured repository path", async () => {
  const contextsDirectory = await mkdtemp(join(tmpdir(), "tend-contexts-"))
  const registryPath = join(contextsDirectory, "session-registry.json")
  const repositoryPath = join(contextsDirectory, "configured-repository")
  const launches: Array<{
    readonly args: readonly string[]
    readonly cwd?: string
    readonly env?: Readonly<Record<string, string>>
    readonly zellijSessionId: string
  }> = []

  try {
    await writeContext(contextsDirectory, "workers", {
      id: "workers",
      title: "Workers",
    })
    const sessionStore = makeJsonSessionRegistryStore(registryPath)
    const sessionTransport: SessionTransport = {
      create: (launch) =>
        Effect.gen(function* () {
          const durableRegistry = yield* sessionStore.load.pipe(
            Effect.orDie,
          )
          if (
            !durableRegistry.sessions.some(
              (session) =>
                session.zellijSessionId === launch.zellijSessionId,
            )
          ) {
            return yield* Effect.dieMessage(
              "session was launched before its identity was durable",
            )
          }
          launches.push(launch)
        }),
      list: Effect.succeed(new Set<string>()),
    }

    const result = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const runtime = yield* startTendRuntime({
            stateRoot: join(contextsDirectory, "state-root"),
            contextsDirectory,
            repositoryPath,
            sessions: {
              generateId: () => "generated-zellij-id",
              store: sessionStore,
              transport: sessionTransport,
            },
          })
          const initial = yield* nextSnapshotAfter(runtime, -1)
          const createdSnapshot = yield* nextSnapshotAfter(
            runtime,
            initial.revision,
          ).pipe(Effect.forkScoped)

          const created = yield* runtime.toolkit.sessions.create({
            id: "session-1",
            contextId: "workers",
            launch: {
              executable: "codex",
              args: ["--model", "gpt-5.6-sol"],
              env: { TEND_TEST: "enabled" },
            },
          })

          return {
            created,
            snapshot: yield* createdSnapshot,
          }
        }),
      ),
    )

    expect(result.created).toEqual({
      id: "session-1",
      attachmentId: "tend-generated-zellij-id",
      contextId: "workers",
      archived: false,
      lifecycle: "alive",
      revivable: true,
    })
    expect(result.snapshot.contexts).toEqual([
      {
        id: "workers",
        title: "Workers",
        availability: "active",
        sessions: [
          {
            id: "session-1",
            attachmentId: "tend-generated-zellij-id",
            lifecycle: "alive",
            revivable: true,
          },
        ],
      },
    ])
    expect(launches).toEqual([
      {
        zellijSessionId: "tend-generated-zellij-id",
        args: ["codex", "--model", "gpt-5.6-sol"],
        cwd: repositoryPath,
        env: { TEND_TEST: "enabled" },
      },
    ])
    expect(
      JSON.parse(await readFile(registryPath, "utf8")),
    ).toEqual({
      version: 1,
      sessions: [
        {
          id: "session-1",
          zellijSessionId: "tend-generated-zellij-id",
          contextId: "workers",
          archived: false,
          launch: {
            executable: "codex",
            args: ["--model", "gpt-5.6-sol"],
            env: { TEND_TEST: "enabled" },
          },
        },
      ],
    })
    expectFrozen(result.snapshot.contexts[0]?.sessions)
    expectFrozen(result.snapshot.contexts[0]?.sessions[0])
  } finally {
    await rm(contextsDirectory, { recursive: true, force: true })
  }
})

test("a context prepares a session created while that context is activating", async () => {
  const contextsDirectory = await mkdtemp(join(tmpdir(), "tend-contexts-"))
  const registryPath = join(contextsDirectory, "session-registry.json")
  const repositoryPath = join(contextsDirectory, "configured-repository")
  const preparedCwd = join(repositoryPath, "prepared-session")
  const launches: Parameters<SessionTransport["create"]>[0][] = []

  try {
    await writeRawContext(
      contextsDirectory,
      "workers",
      [
        `import { Effect } from "effect"`,
        `import { defineContext } from "tend"`,
        `export default defineContext({`,
        `  id: "workers", title: "Workers",`,
        `  onSessionCreate: ({ sessionId, contextId, repositoryPath, requestedLaunch }) =>`,
        `    Effect.succeed({`,
        `      executable: "pi",`,
        `      args: [sessionId, contextId, repositoryPath, ...requestedLaunch.args],`,
        `      cwd: ${JSON.stringify(preparedCwd)},`,
        `      env: { ...requestedLaunch.env, FROM_CONTEXT: "yes" },`,
        `    }),`,
        `  setup: ({ sessions }) => sessions.create({`,
        `    id: "session-1",`,
        `    contextId: "workers",`,
        `    launch: { executable: "requested", args: ["requested-arg"], env: { FROM_REQUEST: "yes" } },`,
        `  }).pipe(Effect.asVoid),`,
        `})`,
      ].join("\n"),
    )

    await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const runtime = yield* startTendRuntime({
            stateRoot: join(contextsDirectory, "state-root"),
            contextsDirectory,
            repositoryPath,
            sessions: {
              generateId: () => "zellij-1",
              store: makeJsonSessionRegistryStore(registryPath),
              transport: {
                create: (launch) =>
                  Effect.sync(() => {
                    launches.push(launch)
                  }),
                list: Effect.succeed(new Set<string>()),
              },
            },
          })
          yield* nextSnapshotMatching(
            runtime,
            (snapshot) => snapshot.contexts[0]?.sessions.length === 1,
          )
        }),
      ),
    )

    expect(launches).toEqual([
      {
        zellijSessionId: "tend-zellij-1",
        args: [
          "pi",
          "session-1",
          "workers",
          repositoryPath,
          "requested-arg",
        ],
        cwd: preparedCwd,
        env: { FROM_REQUEST: "yes", FROM_CONTEXT: "yes" },
      },
    ])
  } finally {
    await rm(contextsDirectory, { recursive: true, force: true })
  }
})

test("a second harness keeps exact launch input activity close and cleanup routing after transfer", async () => {
  const root = await mkdtemp(join(tmpdir(), "tend-second-adapter-"))
  const contextsDirectory = join(root, "contexts")
  const repositoryPath = join(root, "repository")
  const registryPath = join(root, "sessions.json")
  const cleanupEvidence = join(root, "cleanup.ndjson")
  const live = new Set<string>()
  const launches: Parameters<SessionTransport["create"]>[0][] = []
  const inputs: Array<readonly [string, string]> = []
  const closes: string[] = []

  try {
    await mkdir(contextsDirectory)
    await mkdir(repositoryPath)
    await writeRawContext(
      contextsDirectory,
      "workers",
      [
        `import { appendFile } from "node:fs/promises"`,
        `import { Effect } from "effect"`,
        `import { defineContext } from "tend"`,
        `export default defineContext({`,
        `  id: "workers", title: "Workers",`,
        `  onSessionCleanup: (request) => Effect.promise(() =>`,
        `    appendFile(${JSON.stringify(cleanupEvidence)}, JSON.stringify(request) + "\\n"),`,
        `  ),`,
        `})`,
      ].join("\n"),
    )
    await writeContext(contextsDirectory, "reviewers", {
      id: "reviewers",
      title: "Reviewers",
    })

    const result = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const runtime = yield* startTendRuntime({
            stateRoot: join(contextsDirectory, "state-root"),
            contextsDirectory,
            repositoryPath,
            sessions: {
              agentCapabilities: {
                refresh: () => Effect.void,
                prepare: (sessionId) =>
                  Effect.succeed({
                    capabilityFilePath: `/private/tend/${sessionId}.json`,
                  }),
                revoke: () => Effect.void,
                prepareCompanion: () => Effect.dieMessage("not used"),
                resolveCaller: () => Effect.dieMessage("not used"),
              },
              generateId: () => "minimal-zellij",
              programAdapters: {
                [MINIMAL_LINE_ADAPTER_KEY]: {
                  close: (request) =>
                    minimalLineProgramAdapter.close(request).pipe(
                      Effect.tap(() =>
                        Effect.sync(() => {
                          closes.push(`minimal:${request.sessionId}`)
                        }),
                      ),
                    ),
                },
                pi: {
                  close: ({ sessionId }) =>
                    Effect.sync(() => {
                      closes.push(`pi:${sessionId}`)
                    }),
                },
              },
              store: makeJsonSessionRegistryStore(registryPath),
              transport: {
                close: (zellijSessionId) =>
                  Effect.sync(() => {
                    live.delete(zellijSessionId)
                  }),
                create: (launch) =>
                  Effect.sync(() => {
                    launches.push(launch)
                    live.add(launch.zellijSessionId)
                  }),
                list: Effect.sync(() => new Set(live)),
                sendInput: (zellijSessionId, input) =>
                  Effect.sync(() => {
                    inputs.push([zellijSessionId, input])
                  }),
              },
            },
          })
          yield* nextSnapshotMatching(
            runtime,
            (snapshot) => snapshot.contexts.length === 2,
          )
          yield* runtime.toolkit.sessions.create({
            id: "worker-1",
            contextId: "workers",
            launch: createMinimalLineLaunch("worker-1"),
          })
          yield* runtime.toolkit.sessions.sendInput({
            sessionId: "worker-1",
            input: "Continue the tracer.",
          })
          const active = yield* runtime.reportProgramActivity(
            "worker-1",
            "running",
          )
          yield* runtime.toolkit.sessions.transfer({
            sessionId: "worker-1",
            toContextId: "reviewers",
          })
          const archived = yield* runtime.toolkit.sessions.archive({
            sessionId: "worker-1",
          })
          return { active, archived }
        }),
      ),
    )

    expect(launches).toHaveLength(1)
    expect(launches[0]).toMatchObject({
      args: ["/usr/bin/env", "bun", expect.stringContaining("minimal-line-entry.ts"), "--session-id", "worker-1"],
      env: {
        TEND_AGENT_CAPABILITY_FILE: "/private/tend/worker-1.json",
      },
    })
    expect(inputs).toEqual([
      ["tend-minimal-zellij", "Continue the tracer."],
    ])
    expect(result.active).toMatchObject({
      id: "worker-1",
      activity: "running",
    })
    expect(closes).toEqual(["minimal:worker-1"])
    expect(result.archived).toMatchObject({
      id: "worker-1",
      contextId: "reviewers",
      archived: true,
    })
    expect(JSON.parse(await readFile(cleanupEvidence, "utf8"))).toMatchObject({
      sessionId: "worker-1",
      cleanupContextId: "workers",
      currentContextId: "reviewers",
      repositoryPath,
      archiveOperationId: "archive-tend-minimal-zellij",
    })
    expect(JSON.parse(await readFile(registryPath, "utf8"))).toEqual({
      version: 1,
      sessions: [
        {
          id: "worker-1",
          zellijSessionId: "tend-minimal-zellij",
          contextId: "reviewers",
          archived: true,
          adapterKey: MINIMAL_LINE_ADAPTER_KEY,
          cleanupContextId: "workers",
          // The capability variable this session actually ran with is absent:
          // the record keeps the launch the context resolved, and the
          // credential is minted per start.
          launch: {
            executable: "/usr/bin/env",
            args: [
              "bun",
              expect.stringContaining("minimal-line-entry.ts"),
              "--session-id",
              "worker-1",
            ],
          },
        },
      ],
    })
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test("session creation outside context setup still routes through the active context callback", async () => {
  const contextsDirectory = await mkdtemp(join(tmpdir(), "tend-contexts-"))
  const repositoryPath = join(contextsDirectory, "configured-repository")
  const launches: Parameters<SessionTransport["create"]>[0][] = []

  try {
    await writeRawContext(
      contextsDirectory,
      "workers",
      [
        `import { Effect } from "effect"`,
        `import { defineContext } from "tend"`,
        `export default defineContext({`,
        `  id: "workers", title: "Workers",`,
        `  onSessionCreate: ({ sessionId, contextId, repositoryPath, requestedLaunch }) =>`,
        `    Effect.succeed({`,
        `      executable: "prepared",`,
        `      args: [sessionId, contextId, repositoryPath, requestedLaunch.executable],`,
        `      env: { CALLER: "shared-toolkit" },`,
        `    }),`,
        `})`,
      ].join("\n"),
    )

    await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const runtime = yield* startTendRuntime({
            stateRoot: join(contextsDirectory, "state-root"),
            contextsDirectory,
            repositoryPath,
            sessions: {
              generateId: () => "zellij-1",
              store: makeJsonSessionRegistryStore(
                join(contextsDirectory, "session-registry.json"),
              ),
              transport: {
                create: (launch) =>
                  Effect.sync(() => {
                    launches.push(launch)
                  }),
                list: Effect.succeed(new Set<string>()),
              },
            },
          })
          yield* nextSnapshotMatching(
            runtime,
            (snapshot) => snapshot.contexts[0]?.availability === "active",
          )
          yield* runtime.toolkit.sessions.create({
            id: "session-1",
            contextId: "workers",
            launch: { executable: "requested", args: [] },
          })
        }),
      ),
    )

    expect(launches).toEqual([
      {
        zellijSessionId: "tend-zellij-1",
        args: [
          "prepared",
          "session-1",
          "workers",
          repositoryPath,
          "requested",
        ],
        cwd: repositoryPath,
        env: { CALLER: "shared-toolkit" },
      },
    ])
  } finally {
    await rm(contextsDirectory, { recursive: true, force: true })
  }
})

test("failed or malformed context preparation creates no session and never reaches transport", async () => {
  const contextsDirectory = await mkdtemp(join(tmpdir(), "tend-contexts-"))
  const launches: Parameters<SessionTransport["create"]>[0][] = []

  try {
    await writeRawContext(
      contextsDirectory,
      "workers",
      [
        `import { Effect } from "effect"`,
        `import { defineContext } from "tend"`,
        `export default defineContext({`,
        `  id: "workers", title: "Workers",`,
        `  onSessionCreate: () => Effect.fail("preparation failed"),`,
        `})`,
      ].join("\n"),
    )
    await writeRawContext(
      contextsDirectory,
      "reviewers",
      [
        `import { Effect } from "effect"`,
        `import { defineContext } from "tend"`,
        `export default defineContext({`,
        `  id: "reviewers", title: "Reviewers",`,
        `  onSessionCreate: () => Effect.succeed({`,
        `    executable: "pi", args: [], cwd: "relative/path",`,
        `  }),`,
        `})`,
      ].join("\n"),
    )

    const result = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const runtime = yield* startTendRuntime({
            stateRoot: join(contextsDirectory, "state-root"),
            contextsDirectory,
            sessions: {
              generateId: () => "must-not-generate-zellij-id",
              store: makeJsonSessionRegistryStore(
                join(contextsDirectory, "session-registry.json"),
              ),
              transport: {
                create: (launch) =>
                  Effect.sync(() => {
                    launches.push(launch)
                  }),
                list: Effect.succeed(new Set<string>()),
              },
            },
          })
          yield* nextSnapshotMatching(
            runtime,
            (snapshot) =>
              snapshot.contexts.length === 2 &&
              snapshot.contexts.every(
                (context) => context.availability === "active",
              ),
          )
          const failed = yield* runtime.toolkit.sessions.create({
            id: "failed-session",
            contextId: "workers",
            launch: { executable: "requested", args: [] },
          }).pipe(Effect.either)
          const malformed = yield* runtime.toolkit.sessions.create({
            id: "malformed-session",
            contextId: "reviewers",
            launch: { executable: "requested", args: [] },
          }).pipe(Effect.either)
          return {
            failed,
            malformed,
            inventory: yield* runtime.toolkit.sessions.inspect(),
          }
        }),
      ),
    )

    for (const attempt of [result.failed, result.malformed]) {
      expect(attempt).toMatchObject({
        _tag: "Left",
        left: {
          code: "session-preparation-failed",
          message: "The session could not be prepared.",
        },
      })
    }
    expect(result.inventory.sessions).toEqual([])
    expect(launches).toEqual([])
  } finally {
    await rm(contextsDirectory, { recursive: true, force: true })
  }
})

test("repeating a stable session identity returns the existing session without invoking preparation again", async () => {
  const contextsDirectory = await mkdtemp(join(tmpdir(), "tend-contexts-"))
  const launches: Parameters<SessionTransport["create"]>[0][] = []

  try {
    await writeRawContext(
      contextsDirectory,
      "workers",
      [
        `import { Effect } from "effect"`,
        `import { defineContext } from "tend"`,
        `let preparationCount = 0`,
        `export default defineContext({`,
        `  id: "workers", title: "Workers",`,
        `  onSessionCreate: ({ requestedLaunch }) => Effect.sync(() => {`,
        `    preparationCount += 1`,
        `    if (preparationCount > 1) throw new Error("prepared twice")`,
        `    return requestedLaunch`,
        `  }),`,
        `})`,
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
              store: makeJsonSessionRegistryStore(
                join(contextsDirectory, "session-registry.json"),
              ),
              transport: {
                create: (launch) =>
                  Effect.sync(() => {
                    launches.push(launch)
                  }),
                list: Effect.succeed(new Set<string>()),
              },
            },
          })
          yield* nextSnapshotMatching(
            runtime,
            (snapshot) => snapshot.contexts[0]?.availability === "active",
          )
          const first = yield* runtime.toolkit.sessions.create({
            id: "stable-session",
            contextId: "workers",
            launch: { executable: "first", args: [] },
          })
          const second = yield* runtime.toolkit.sessions.create({
            id: "stable-session",
            contextId: "workers",
            launch: { executable: "must-not-prepare", args: [] },
          })
          return { first, second }
        }),
      ),
    )

    expect(result.second).toEqual(result.first)
    expect(launches).toHaveLength(1)
    expect(launches[0]?.args).toEqual(["first"])
  } finally {
    await rm(contextsDirectory, { recursive: true, force: true })
  }
})

test("a failed hot reload keeps the last-good session creation callback", async () => {
  const contextsDirectory = await mkdtemp(join(tmpdir(), "tend-contexts-"))
  const launches: Parameters<SessionTransport["create"]>[0][] = []

  try {
    await writeRawContext(
      contextsDirectory,
      "workers",
      [
        `import { Effect } from "effect"`,
        `import { defineContext } from "tend"`,
        `export default defineContext({`,
        `  id: "workers", title: "Workers v1",`,
        `  onSessionCreate: ({ requestedLaunch }) => Effect.succeed({`,
        `    ...requestedLaunch, executable: "last-good",`,
        `  }),`,
        `})`,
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
              store: makeJsonSessionRegistryStore(
                join(contextsDirectory, "session-registry.json"),
              ),
              transport: {
                create: (launch) =>
                  Effect.sync(() => {
                    launches.push(launch)
                  }),
                list: Effect.succeed(new Set<string>()),
              },
            },
          })
          const initial = yield* nextSnapshotMatching(
            runtime,
            (snapshot) => snapshot.contexts[0]?.availability === "active",
          )
          const failedReload = yield* nextSnapshotAfter(
            runtime,
            initial.revision,
          ).pipe(Effect.forkScoped)
          yield* Effect.promise(() =>
            replaceRawContext(
              contextsDirectory,
              "workers",
              [
                `import { Effect } from "effect"`,
                `import { defineContext } from "tend"`,
                `export default defineContext({`,
                `  id: "workers", title: "Workers v2",`,
                `  onSessionCreate: ({ requestedLaunch }) => Effect.succeed({`,
                `    ...requestedLaunch, executable: "candidate",`,
                `  }),`,
                `  setup: () => Effect.fail("candidate setup failed"),`,
                `})`,
              ].join("\n"),
            ),
          )
          const snapshot = yield* failedReload
          yield* runtime.toolkit.sessions.create({
            id: "session-after-failure",
            contextId: "workers",
            launch: { executable: "requested", args: [] },
          })
          return snapshot
        }),
      ),
    )

    expect(result.contexts[0]).toMatchObject({
      id: "workers",
      title: "Workers v1",
      availability: "active",
      issue: {
        code: "context-reload-failed",
        message: "The latest context version could not start.",
      },
    })
    expect(launches).toHaveLength(1)
    expect(launches[0]?.args).toEqual(["last-good"])
  } finally {
    await rm(contextsDirectory, { recursive: true, force: true })
  }
})

test("session creation rejects malformed or unsafe process input before persistence or launch", async () => {
  const contextsDirectory = await mkdtemp(join(tmpdir(), "tend-contexts-"))
  const registryPath = join(contextsDirectory, "session-registry.json")
  let launches = 0

  try {
    await writeContext(contextsDirectory, "workers", {
      id: "workers",
      title: "Workers",
    })
    const sessionStore = makeJsonSessionRegistryStore(registryPath)
    const invalidRequests: readonly unknown[] = [
      {
        id: "bad-executable",
        contextId: "workers",
        launch: { executable: "codex\0hidden", args: [] },
      },
      {
        id: "bad-cwd",
        contextId: "workers",
        launch: { executable: "codex", args: [], cwd: "relative/path" },
      },
      {
        id: "nul-cwd",
        contextId: "workers",
        launch: { executable: "codex", args: [], cwd: "/tmp/work\0hidden" },
      },
      {
        id: "bad-env",
        contextId: "workers",
        launch: {
          executable: "codex",
          args: [],
          env: { "NOT-A-NAME": "value" },
        },
      },
      {
        id: "extra-field",
        contextId: "workers",
        launch: { executable: "codex", args: [] },
        unexpected: true,
      },
    ]

    const result = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const runtime = yield* startTendRuntime({
            stateRoot: join(contextsDirectory, "state-root"),
            contextsDirectory,
            sessions: {
              generateId: () => "unused",
              store: sessionStore,
              transport: {
                create: () =>
                  Effect.sync(() => {
                    launches += 1
                  }),
                list: Effect.succeed(new Set<string>()),
              },
            },
          })
          yield* nextSnapshotAfter(runtime, -1)

          const failures = []
          for (const request of invalidRequests) {
            failures.push(
              yield* runtime.toolkit.sessions
                .create(request as never)
                .pipe(Effect.either),
            )
          }
          return {
            failures,
            inventory: yield* runtime.toolkit.sessions.inspect(),
          }
        }),
      ),
    )

    expect(result.failures).toHaveLength(invalidRequests.length)
    for (const failure of result.failures) {
      expect(failure).toMatchObject({
        _tag: "Left",
        left: {
          _tag: "SessionOperationError",
          code: "invalid-session-input",
          message: "The session request is invalid.",
        },
      })
    }
    expect(result.inventory.sessions).toEqual([])
    expect(launches).toBe(0)
  } finally {
    await rm(contextsDirectory, { recursive: true, force: true })
  }
})

test("inspection cannot observe a half-completed session creation", async () => {
  const contextsDirectory = await mkdtemp(join(tmpdir(), "tend-contexts-"))
  const registryPath = join(contextsDirectory, "session-registry.json")
  const launchEntered = await Effect.runPromise(Deferred.make<void>())
  const releaseLaunch = await Effect.runPromise(Deferred.make<void>())

  try {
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
              store: makeJsonSessionRegistryStore(registryPath),
              transport: {
                create: () =>
                  Deferred.succeed(launchEntered, undefined).pipe(
                    Effect.zipRight(Deferred.await(releaseLaunch)),
                  ),
                list: Effect.succeed(new Set<string>()),
              },
            },
          })
          yield* nextSnapshotAfter(runtime, -1)
          const creating = yield* runtime.toolkit.sessions
            .create({
              id: "session-1",
              contextId: "workers",
              launch: { executable: "codex", args: [] },
            })
            .pipe(Effect.forkScoped)
          yield* Deferred.await(launchEntered)

          const inspecting = yield* runtime.toolkit.sessions
            .inspect()
            .pipe(Effect.forkScoped)
          yield* Effect.yieldNow()
          const whileCreating = yield* Fiber.poll(inspecting)

          yield* Deferred.succeed(releaseLaunch, undefined)
          yield* Fiber.join(creating)
          return {
            inventory: yield* Fiber.join(inspecting),
            whileCreating,
          }
        }),
      ),
    )

    expect(Option.isNone(result.whileCreating)).toBe(true)
    expect(result.inventory).toEqual({
      revision: 1,
      sessions: [
        {
          id: "session-1",
          attachmentId: "tend-zellij-1",
          contextId: "workers",
          archived: false,
          lifecycle: "alive",
          revivable: true,
        },
      ],
    })
  } finally {
    await rm(contextsDirectory, { recursive: true, force: true })
  }
})

test("context setup can create its first session through the shared toolkit while activating", async () => {
  const contextsDirectory = await mkdtemp(join(tmpdir(), "tend-contexts-"))
  const registryPath = join(contextsDirectory, "session-registry.json")
  const launches: string[] = []
  const liveZellijIds = new Set<string>()

  try {
    await writeRawContext(
      contextsDirectory,
      "workers",
      [
        `import { Effect } from "effect"`,
        `import { defineContext } from "tend"`,
        `export default defineContext({`,
        `  id: "workers", title: "Workers",`,
        `  setup: ({ sessions }) => sessions.create({`,
        `    id: "session-1",`,
        `    contextId: "workers",`,
        `    launch: { executable: "codex", args: [] },`,
        `  }).pipe(Effect.asVoid),`,
        `})`,
      ].join("\n"),
    )
    const sessionStore = makeJsonSessionRegistryStore(registryPath)

    const snapshot = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const runtime = yield* startTendRuntime({
            stateRoot: join(contextsDirectory, "state-root"),
            contextsDirectory,
            sessions: {
              generateId: () => "zellij-1",
              store: sessionStore,
              transport: {
                create: ({ zellijSessionId }) =>
                  Effect.sync(() => {
                    launches.push(zellijSessionId)
                    liveZellijIds.add(zellijSessionId)
                  }),
                list: Effect.sync(() => new Set(liveZellijIds)),
              },
            },
          })
          return yield* nextSnapshotMatching(
            runtime,
            (next) =>
              next.contexts[0]?.availability === "active" &&
              next.contexts[0].sessions.length === 1,
          )
        }),
      ),
    )

    expect(snapshot.contexts).toEqual([
      {
        id: "workers",
        title: "Workers",
        availability: "active",
        sessions: [
          {
            id: "session-1",
            attachmentId: "tend-zellij-1",
            lifecycle: "alive",
            revivable: true,
          },
        ],
      },
    ])
    expect(launches).toEqual(["tend-zellij-1"])
  } finally {
    await rm(contextsDirectory, { recursive: true, force: true })
  }
})

test("transferring a session durably moves its card in one revision without restarting Zellij", async () => {
  const contextsDirectory = await mkdtemp(join(tmpdir(), "tend-contexts-"))
  const registryPath = join(contextsDirectory, "session-registry.json")
  const launches: string[] = []

  try {
    await writeContext(contextsDirectory, "workers", {
      id: "workers",
      title: "Workers",
    })
    await writeContext(contextsDirectory, "reviewers", {
      id: "reviewers",
      title: "Reviewers",
    })
    const sessionStore = makeJsonSessionRegistryStore(registryPath)
    const sessionTransport: SessionTransport = {
      create: ({ zellijSessionId }) =>
        Effect.sync(() => {
          launches.push(zellijSessionId)
        }),
      list: Effect.succeed(new Set<string>()),
    }

    const result = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const runtime = yield* startTendRuntime({
            stateRoot: join(contextsDirectory, "state-root"),
            contextsDirectory,
            sessions: {
              generateId: () => "zellij-1",
              store: sessionStore,
              transport: sessionTransport,
            },
          })
          yield* nextSnapshotAfter(runtime, -1)
          const createdSnapshot = yield* nextSnapshotMatching(
            runtime,
            (snapshot) =>
              snapshot.contexts.some(
                (context) => context.sessions.length === 1,
              ),
          ).pipe(Effect.forkScoped)
          yield* runtime.toolkit.sessions.create({
            id: "session-1",
            contextId: "workers",
            launch: { executable: "codex", args: [] },
          })
          const created = yield* createdSnapshot

          const transferredSnapshot = yield* nextSnapshotAfter(
            runtime,
            created.revision,
          ).pipe(Effect.forkScoped)
          const transferred = yield* runtime.toolkit.sessions.transfer({
            sessionId: "session-1",
            toContextId: "reviewers",
          })

          return {
            created,
            snapshot: yield* transferredSnapshot,
            transferred,
          }
        }),
      ),
    )

    expect(result.transferred).toEqual({
      id: "session-1",
      attachmentId: "tend-zellij-1",
      contextId: "reviewers",
      archived: false,
      lifecycle: "alive",
      revivable: true,
    })
    expect(result.snapshot.revision).toBe(result.created.revision + 1)
    expect(result.snapshot.contexts).toEqual([
      {
        id: "reviewers",
        title: "Reviewers",
        availability: "active",
        sessions: [
          {
            id: "session-1",
            attachmentId: "tend-zellij-1",
            lifecycle: "alive",
            revivable: true,
          },
        ],
      },
      {
        id: "workers",
        title: "Workers",
        availability: "active",
        sessions: [],
      },
    ])
    expect(launches).toEqual(["tend-zellij-1"])
    expect(
      JSON.parse(await readFile(registryPath, "utf8")),
    ).toEqual({
      version: 1,
      sessions: [
        {
          id: "session-1",
          zellijSessionId: "tend-zellij-1",
          contextId: "reviewers",
          archived: false,
          launch: { executable: "codex", args: [] },
        },
      ],
    })
  } finally {
    await rm(contextsDirectory, { recursive: true, force: true })
  }
})

test("transfer succeeds when readback proves an uncertain registry write committed", async () => {
  const contextsDirectory = await mkdtemp(join(tmpdir(), "tend-contexts-"))
  let registry: SessionRegistry = {
    version: 1,
    sessions: [
      {
        id: "session-1",
        zellijSessionId: "tend-zellij-1",
        contextId: "workers",
        archived: false,
      },
    ],
  }

  try {
    await writeContext(contextsDirectory, "workers", {
      id: "workers",
      title: "Workers",
    })
    await writeContext(contextsDirectory, "reviewers", {
      id: "reviewers",
      title: "Reviewers",
    })
    const store: SessionRegistryStore = {
      load: Effect.sync(() => registry),
      replace: (replacement) =>
        Effect.suspend(() => {
          registry = replacement
          return Effect.fail(new SessionRegistryError())
        }),
    }

    const result = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const runtime = yield* startTendRuntime({
            stateRoot: join(contextsDirectory, "state-root"),
            contextsDirectory,
            sessions: {
              store,
              transport: {
                create: () => Effect.dieMessage("must not create"),
                list: Effect.succeed(new Set(["tend-zellij-1"])),
              },
            },
          })
          const initial = yield* nextSnapshotAfter(runtime, -1)
          const moved = yield* nextSnapshotAfter(
            runtime,
            initial.revision,
          ).pipe(Effect.forkScoped)
          const transferred = yield* runtime.toolkit.sessions.transfer({
            sessionId: "session-1",
            toContextId: "reviewers",
          })
          return { moved: yield* moved, transferred }
        }),
      ),
    )

    expect(result.transferred).toMatchObject({
      attachmentId: "tend-zellij-1",
      contextId: "reviewers",
      lifecycle: "alive",
    })
    expect(result.moved.contexts).toEqual([
      {
        id: "reviewers",
        title: "Reviewers",
        availability: "active",
        sessions: [
          {
            id: "session-1",
            attachmentId: "tend-zellij-1",
            lifecycle: "alive",
          },
        ],
      },
      {
        id: "workers",
        title: "Workers",
        availability: "active",
        sessions: [],
      },
    ])
    expect(registry.sessions[0]?.contextId).toBe("reviewers")
  } finally {
    await rm(contextsDirectory, { recursive: true, force: true })
  }
})

test("transfer accepts a sorted readback of a committed unsorted registry", async () => {
  const contextsDirectory = await mkdtemp(join(tmpdir(), "tend-contexts-"))
  let registry: SessionRegistry = {
    version: 1,
    sessions: [
      {
        id: "session-z",
        zellijSessionId: "tend-zellij-z",
        contextId: "workers",
        archived: false,
      },
      {
        id: "session-a",
        zellijSessionId: "tend-zellij-a",
        contextId: "workers",
        archived: false,
      },
    ],
  }

  try {
    await writeContext(contextsDirectory, "workers", {
      id: "workers",
      title: "Workers",
    })
    await writeContext(contextsDirectory, "reviewers", {
      id: "reviewers",
      title: "Reviewers",
    })
    const store: SessionRegistryStore = {
      load: Effect.sync(() => registry),
      replace: (replacement) =>
        Effect.suspend(() => {
          registry = {
            ...replacement,
            sessions: [...replacement.sessions].sort((left, right) =>
              left.id.localeCompare(right.id),
            ),
          }
          return Effect.fail(new SessionRegistryError())
        }),
    }

    const transferred = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const runtime = yield* startTendRuntime({
            stateRoot: join(contextsDirectory, "state-root"),
            contextsDirectory,
            sessions: {
              store,
              transport: {
                create: () => Effect.dieMessage("must not create"),
                list: Effect.succeed(
                  new Set(["tend-zellij-z", "tend-zellij-a"]),
                ),
              },
            },
          })
          yield* nextSnapshotAfter(runtime, -1)
          return yield* runtime.toolkit.sessions.transfer({
            sessionId: "session-z",
            toContextId: "reviewers",
          })
        }),
      ),
    )

    expect(transferred).toMatchObject({
      id: "session-z",
      contextId: "reviewers",
      lifecycle: "alive",
    })
    expect(registry.sessions).toEqual([
      {
        id: "session-a",
        zellijSessionId: "tend-zellij-a",
        contextId: "workers",
        archived: false,
      },
      {
        id: "session-z",
        zellijSessionId: "tend-zellij-z",
        contextId: "reviewers",
        archived: false,
      },
    ])
  } finally {
    await rm(contextsDirectory, { recursive: true, force: true })
  }
})

test("concurrent context and session publishers never emit a regressing canvas revision", async () => {
  const contextsDirectory = await mkdtemp(join(tmpdir(), "tend-contexts-"))
  const registryPath = join(contextsDirectory, "session-registry.json")

  try {
    await writeContext(contextsDirectory, "workers", {
      id: "workers",
      title: "Workers",
    })
    await writeContext(contextsDirectory, "reviewers", {
      id: "reviewers",
      title: "Reviewers",
    })

    const revisions = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const runtime = yield* startTendRuntime({
            stateRoot: join(contextsDirectory, "state-root"),
            contextsDirectory,
            sessions: {
              generateId: () => "zellij-1",
              store: makeJsonSessionRegistryStore(registryPath),
              transport: {
                create: () => Effect.void,
                list: Effect.succeed(new Set<string>()),
              },
            },
          })
          yield* nextSnapshotAfter(runtime, -1)
          yield* runtime.toolkit.sessions.create({
            id: "session-1",
            contextId: "workers",
            launch: { executable: "codex", args: [] },
          })

          const observed: number[] = []
          const observing = yield* runtime.snapshots.pipe(
            Stream.runForEach((snapshot) =>
              Effect.sync(() => {
                observed.push(snapshot.revision)
              }),
            ),
            Effect.forkScoped,
          )
          const finalSnapshot = yield* nextSnapshotMatching(
            runtime,
            (snapshot) =>
              snapshot.contexts.some(
                (context) =>
                  context.id === "workers" &&
                  context.title === "Updated Workers",
              ) &&
              snapshot.contexts.some(
                (context) =>
                  context.id === "reviewers" &&
                  context.sessions[0]?.id === "session-1",
              ),
          ).pipe(Effect.forkScoped)

          yield* Effect.all(
            [
              runtime.toolkit.sessions.transfer({
                sessionId: "session-1",
                toContextId: "reviewers",
              }),
              Effect.promise(() =>
                replaceRawContext(
                  contextsDirectory,
                  "workers",
                  [
                    `import { defineContext } from "tend"`,
                    `export default defineContext({ id: "workers", title: "Updated Workers" })`,
                  ].join("\n"),
                ),
              ),
            ],
            { concurrency: "unbounded" },
          )
          yield* finalSnapshot
          yield* Fiber.interrupt(observing)
          return observed
        }),
      ),
    )

    expect(revisions.length).toBeGreaterThan(0)
    expect(
      revisions.every(
        (revision, index) =>
          index === 0 || revision > revisions[index - 1]!,
      ),
    ).toBe(true)
  } finally {
    await rm(contextsDirectory, { recursive: true, force: true })
  }
})

test("a caller-supplied session ID is an idempotency key and never relaunches or transfers the existing session", async () => {
  const contextsDirectory = await mkdtemp(join(tmpdir(), "tend-contexts-"))
  const registryPath = join(contextsDirectory, "session-registry.json")
  let launches = 0

  try {
    await writeContext(contextsDirectory, "workers", {
      id: "workers",
      title: "Workers",
    })
    await writeContext(contextsDirectory, "reviewers", {
      id: "reviewers",
      title: "Reviewers",
    })
    const result = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const runtime = yield* startTendRuntime({
            stateRoot: join(contextsDirectory, "state-root"),
            contextsDirectory,
            sessions: {
              generateId: () => "zellij-1",
              store: makeJsonSessionRegistryStore(registryPath),
              transport: {
                close: () => Effect.void,
                create: () =>
                  Effect.sync(() => {
                    launches += 1
                  }),
                list: Effect.succeed(new Set<string>()),
              },
            },
          })
          yield* nextSnapshotAfter(runtime, -1)
          yield* runtime.toolkit.sessions.create({
            id: "session-1",
            contextId: "workers",
            launch: { executable: "codex", args: [] },
          })
          yield* runtime.toolkit.sessions.transfer({
            sessionId: "session-1",
            toContextId: "reviewers",
          })
          yield* runtime.toolkit.sessions.archive({
            sessionId: "session-1",
          })

          return yield* runtime.toolkit.sessions.create({
            id: "session-1",
            contextId: "workers",
            launch: {
              executable: "another-program",
              args: ["must-not-run"],
            },
          })
        }),
      ),
    )

    expect(result).toEqual({
      id: "session-1",
      attachmentId: "tend-zellij-1",
      contextId: "reviewers",
      archived: true,
      lifecycle: "missing",
    })
    expect(launches).toBe(1)
  } finally {
    await rm(contextsDirectory, { recursive: true, force: true })
  }
})

test("generated identity collisions fail safely before persistence or Zellij launch", async () => {
  const contextsDirectory = await mkdtemp(join(tmpdir(), "tend-contexts-"))
  const registryPath = join(contextsDirectory, "session-registry.json")
  let launches = 0

  try {
    await writeContext(contextsDirectory, "workers", {
      id: "workers",
      title: "Workers",
    })
    const sessionStore = makeJsonSessionRegistryStore(registryPath)
    await Effect.runPromise(
      sessionStore.replace({
        version: 1,
        sessions: [
          {
            id: "session-1",
            zellijSessionId: "tend-collision",
            contextId: "workers",
            archived: false,
          },
        ],
      }),
    )

    const result = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const runtime = yield* startTendRuntime({
            stateRoot: join(contextsDirectory, "state-root"),
            contextsDirectory,
            sessions: {
              generateId: () => "collision",
              store: sessionStore,
              transport: {
                create: () =>
                  Effect.sync(() => {
                    launches += 1
                  }),
                list: Effect.succeed(new Set<string>()),
              },
            },
          })
          yield* nextSnapshotAfter(runtime, -1)
          const failure = yield* runtime.toolkit.sessions
            .create({
              id: "session-2",
              contextId: "workers",
              launch: { executable: "codex", args: [] },
            })
            .pipe(Effect.either)
          return {
            failure,
            inventory: yield* runtime.toolkit.sessions.inspect(),
          }
        }),
      ),
    )

    expect(result.failure).toMatchObject({
      _tag: "Left",
      left: {
        _tag: "SessionOperationError",
        code: "identity-unavailable",
        message: "A unique session identity is unavailable.",
      },
    })
    expect(result.inventory.sessions.map((session) => session.id)).toEqual([
      "session-1",
    ])
    expect(launches).toBe(0)
  } finally {
    await rm(contextsDirectory, { recursive: true, force: true })
  }
})

test("session creation and transfer reject unavailable destination contexts without mutation", async () => {
  const contextsDirectory = await mkdtemp(join(tmpdir(), "tend-contexts-"))
  const registryPath = join(contextsDirectory, "session-registry.json")
  let launches = 0

  try {
    await writeContext(contextsDirectory, "workers", {
      id: "workers",
      title: "Workers",
    })
    const sessionStore = makeJsonSessionRegistryStore(registryPath)
    const result = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const runtime = yield* startTendRuntime({
            stateRoot: join(contextsDirectory, "state-root"),
            contextsDirectory,
            sessions: {
              generateId: () => "zellij-1",
              store: sessionStore,
              transport: {
                create: () =>
                  Effect.sync(() => {
                    launches += 1
                  }),
                list: Effect.succeed(new Set<string>()),
              },
            },
          })
          yield* nextSnapshotAfter(runtime, -1)
          yield* runtime.toolkit.sessions.create({
            id: "session-1",
            contextId: "workers",
            launch: { executable: "codex", args: [] },
          })

          const createFailure = yield* runtime.toolkit.sessions
            .create({
              id: "session-2",
              contextId: "missing-context",
              launch: { executable: "codex", args: [] },
            })
            .pipe(Effect.either)
          const transferFailure = yield* runtime.toolkit.sessions
            .transfer({
              sessionId: "session-1",
              toContextId: "missing-context",
            })
            .pipe(Effect.either)

          return {
            createFailure,
            inventory: yield* runtime.toolkit.sessions.inspect(),
            transferFailure,
          }
        }),
      ),
    )

    for (const failure of [
      result.createFailure,
      result.transferFailure,
    ]) {
      expect(failure).toMatchObject({
        _tag: "Left",
        left: {
          _tag: "SessionOperationError",
          code: "context-unavailable",
          message: "The destination context is unavailable.",
        },
      })
    }
    expect(result.inventory.sessions).toEqual([
      {
        id: "session-1",
        attachmentId: "tend-zellij-1",
        contextId: "workers",
        archived: false,
        lifecycle: "alive",
        revivable: true,
      },
    ])
    expect(launches).toBe(1)
  } finally {
    await rm(contextsDirectory, { recursive: true, force: true })
  }
})

test("archiving closes the program and Zellij before hiding the durable session", async () => {
  const contextsDirectory = await mkdtemp(join(tmpdir(), "tend-contexts-"))
  const registryPath = join(contextsDirectory, "session-registry.json")
  const events: string[] = []

  try {
    await writeContext(contextsDirectory, "workers", {
      id: "workers",
      title: "Workers",
    })
    const durableStore = makeJsonSessionRegistryStore(registryPath)
    const sessionStore: SessionRegistryStore = {
      load: durableStore.load,
      replace: (registry) =>
        Effect.sync(() => {
          const session = registry.sessions[0]
          events.push(
            `persist:${session?.archived ?? "empty"}:${session?.archivePhase ?? "none"}`,
          )
        }).pipe(Effect.zipRight(durableStore.replace(registry))),
    }
    const sessionTransport: SessionTransport = {
      close: (zellijSessionId) =>
        Effect.sync(() => {
          events.push(`zellij:${zellijSessionId}`)
        }),
      create: ({ zellijSessionId }) =>
        Effect.sync(() => {
          events.push(`create:${zellijSessionId}`)
        }),
      list: Effect.succeed(new Set<string>()),
    }

    const result = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const runtime = yield* startTendRuntime({
            stateRoot: join(contextsDirectory, "state-root"),
            contextsDirectory,
            sessions: {
              generateId: () => "zellij-1",
              programAdapter: {
                close: ({
                  retainHistory,
                  sessionId,
                  zellijSessionId,
                }) =>
                  Effect.sync(() => {
                    events.push(
                      `program:${sessionId}:${zellijSessionId}:${retainHistory}`,
                    )
                  }),
              },
              store: sessionStore,
              transport: sessionTransport,
            },
          })
          yield* nextSnapshotAfter(runtime, -1)
          const createdSnapshot = yield* nextSnapshotMatching(
            runtime,
            (snapshot) =>
              snapshot.contexts[0]?.sessions.length === 1,
          ).pipe(Effect.forkScoped)
          yield* runtime.toolkit.sessions.create({
            id: "session-1",
            contextId: "workers",
            launch: { executable: "codex", args: [] },
          })
          const created = yield* createdSnapshot
          events.length = 0

          const archivedSnapshot = yield* nextSnapshotAfter(
            runtime,
            created.revision,
          ).pipe(Effect.forkScoped)
          const archivedView = yield* runtime.toolkit.sessions.archive({
            sessionId: "session-1",
          })
          const archived = yield* archivedSnapshot
          const archivedInventory = yield* runtime.toolkit.sessions.inspect()
          const archivedAgain = yield* runtime.toolkit.sessions.archive({
            sessionId: "session-1",
          })

          return {
            archived,
            archivedAgain,
            archivedInventory,
            archivedView,
          }
        }),
      ),
    )

    expect(result.archived.contexts[0]?.sessions).toEqual([])
    expect(result.archivedInventory.sessions).toEqual([
      {
        id: "session-1",
        attachmentId: "tend-zellij-1",
        contextId: "workers",
        archived: true,
        lifecycle: "missing",
      },
    ])
    expect(result.archivedView).toEqual(
      result.archivedInventory.sessions[0],
    )
    expect(result.archivedAgain).toEqual(
      result.archivedInventory.sessions[0],
    )
    expect(events).toEqual([
      "program:session-1:tend-zellij-1:true",
      "persist:false:program-closed",
      "zellij:tend-zellij-1",
      "persist:false:transport-closed",
      "persist:true:none",
    ])
    expect(
      JSON.parse(await readFile(registryPath, "utf8")),
    ).toEqual({
      version: 1,
      sessions: [
        {
          id: "session-1",
          zellijSessionId: "tend-zellij-1",
          contextId: "workers",
          archived: true,
          launch: { executable: "codex", args: [] },
        },
      ],
    })
  } finally {
    await rm(contextsDirectory, { recursive: true, force: true })
  }
})

test("external Zellij disappearance and reappearance update lifecycle without rewriting the registry", async () => {
  const contextsDirectory = await mkdtemp(join(tmpdir(), "tend-contexts-"))
  const registryPath = join(contextsDirectory, "session-registry.json")
  const liveZellijIds = new Set(["tend-zellij-1"])

  try {
    await writeContext(contextsDirectory, "workers", {
      id: "workers",
      title: "Workers",
    })
    const sessionStore = makeJsonSessionRegistryStore(registryPath)
    await Effect.runPromise(
      sessionStore.replace({
        version: 1,
        sessions: [
          {
            id: "session-1",
            zellijSessionId: "tend-zellij-1",
            contextId: "workers",
            archived: false,
          },
        ],
      }),
    )
    const durableBefore = await readFile(registryPath, "utf8")
    const sessionTransport: SessionTransport = {
      create: () => Effect.dieMessage("reconciliation must not create"),
      list: Effect.sync(() => new Set(liveZellijIds)),
    }

    const result = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const runtime = yield* startTendRuntime({
            stateRoot: join(contextsDirectory, "state-root"),
            contextsDirectory,
            sessions: {
              generateId: () => "unused",
              reconcileInterval: "20 millis",
              store: sessionStore,
              transport: sessionTransport,
            },
          })
          const alive = yield* nextSnapshotMatching(
            runtime,
            (snapshot) =>
              snapshot.contexts[0]?.sessions[0]?.lifecycle === "alive",
          )

          const missingSnapshot = yield* nextSnapshotAfter(
            runtime,
            alive.revision,
          ).pipe(Effect.forkScoped)
          liveZellijIds.clear()
          const missing = yield* missingSnapshot

          const recoveredSnapshot = yield* nextSnapshotAfter(
            runtime,
            missing.revision,
          ).pipe(Effect.forkScoped)
          liveZellijIds.add("tend-zellij-1")

          return {
            alive,
            missing,
            recovered: yield* recoveredSnapshot,
          }
        }),
      ),
    )

    expect(result.alive.contexts[0]?.sessions).toEqual([
      {
        id: "session-1",
        attachmentId: "tend-zellij-1",
        lifecycle: "alive",
      },
    ])
    expect(result.missing.contexts[0]?.sessions).toEqual([
      {
        id: "session-1",
        attachmentId: "tend-zellij-1",
        lifecycle: "missing",
      },
    ])
    expect(result.recovered.contexts[0]?.sessions).toEqual([
      {
        id: "session-1",
        attachmentId: "tend-zellij-1",
        lifecycle: "alive",
      },
    ])
    expect(await readFile(registryPath, "utf8")).toBe(durableBefore)
  } finally {
    await rm(contextsDirectory, { recursive: true, force: true })
  }
})

test("an unreadable Zellij inventory keeps sessions visible with a display-safe issue", async () => {
  const contextsDirectory = await mkdtemp(join(tmpdir(), "tend-contexts-"))
  const registryPath = join(contextsDirectory, "session-registry.json")

  try {
    await writeContext(contextsDirectory, "workers", {
      id: "workers",
      title: "Workers",
    })
    const sessionStore = makeJsonSessionRegistryStore(registryPath)
    await Effect.runPromise(
      sessionStore.replace({
        version: 1,
        sessions: [
          {
            id: "session-1",
            zellijSessionId: "tend-zellij-1",
            contextId: "workers",
            archived: false,
          },
        ],
      }),
    )

    const snapshot = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const runtime = yield* startTendRuntime({
            stateRoot: join(contextsDirectory, "state-root"),
            contextsDirectory,
            sessions: {
              generateId: () => "unused",
              store: sessionStore,
              transport: {
                create: () => Effect.dieMessage("must not create"),
                list: Effect.dieMessage(
                  "/private/raw/zellij/socket failed",
                ),
              },
            },
          })
          return yield* nextSnapshotMatching(
            runtime,
            (next) => next.contexts[0]?.sessions.length === 1,
          )
        }),
      ),
    )

    expect(snapshot.contexts[0]?.sessions).toEqual([
      {
        id: "session-1",
        attachmentId: "tend-zellij-1",
        issue: {
          code: "zellij-unavailable",
          message: "Zellij state is unavailable.",
        },
      },
    ])
  } finally {
    await rm(contextsDirectory, { recursive: true, force: true })
  }
})

test("a later Zellij inventory failure preserves the last lifecycle until observation recovers", async () => {
  const contextsDirectory = await mkdtemp(join(tmpdir(), "tend-contexts-"))
  const registryPath = join(contextsDirectory, "session-registry.json")
  let inventoryAvailable = true

  try {
    await writeContext(contextsDirectory, "workers", {
      id: "workers",
      title: "Workers",
    })
    const sessionStore = makeJsonSessionRegistryStore(registryPath)
    await Effect.runPromise(
      sessionStore.replace({
        version: 1,
        sessions: [
          {
            id: "session-1",
            zellijSessionId: "tend-zellij-1",
            contextId: "workers",
            archived: false,
          },
        ],
      }),
    )

    const result = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const runtime = yield* startTendRuntime({
            stateRoot: join(contextsDirectory, "state-root"),
            contextsDirectory,
            sessions: {
              generateId: () => "unused",
              reconcileInterval: "20 millis",
              store: sessionStore,
              transport: {
                create: () => Effect.dieMessage("must not create"),
                list: Effect.suspend(() =>
                  inventoryAvailable
                    ? Effect.succeed(new Set(["tend-zellij-1"]))
                    : Effect.dieMessage("private Zellij failure"),
                ),
              },
            },
          })
          const alive = yield* nextSnapshotMatching(
            runtime,
            (next) =>
              next.contexts[0]?.sessions[0]?.lifecycle === "alive",
          )

          const unavailableSnapshot = yield* nextSnapshotMatching(
            runtime,
            (next) =>
              next.contexts[0]?.sessions[0]?.issue?.code ===
              "zellij-unavailable",
          ).pipe(Effect.forkScoped)
          inventoryAvailable = false
          const unavailable = yield* unavailableSnapshot

          const recoveredSnapshot = yield* nextSnapshotAfter(
            runtime,
            unavailable.revision,
          ).pipe(Effect.forkScoped)
          inventoryAvailable = true
          return {
            alive,
            recovered: yield* recoveredSnapshot,
            unavailable,
          }
        }),
      ),
    )

    expect(result.unavailable.contexts[0]?.sessions).toEqual([
      {
        id: "session-1",
        attachmentId: "tend-zellij-1",
        lifecycle: "alive",
        issue: {
          code: "zellij-unavailable",
          message: "Zellij state is unavailable.",
        },
      },
    ])
    expect(result.recovered.contexts[0]?.sessions).toEqual([
      {
        id: "session-1",
        attachmentId: "tend-zellij-1",
        lifecycle: "alive",
      },
    ])
  } finally {
    await rm(contextsDirectory, { recursive: true, force: true })
  }
})

test("a program close failure keeps the session active and does not touch Zellij or persistence", async () => {
  const result = await runArchiveScenario({
    program: "failure",
    zellij: "success",
  })

  expect(result.archived).toMatchObject({
    _tag: "Left",
    left: {
      _tag: "SessionOperationError",
      code: "program-close-failed",
      message: "The session program could not close.",
    },
  })
  expect(result.events).toEqual(["program"])
  expect(result.inventory.sessions).toEqual([
    {
      id: "session-1",
      attachmentId: "tend-zellij-1",
      contextId: "workers",
      archived: false,
      lifecycle: "alive",
    },
  ])
  expect(result.initial.contexts[0]?.sessions).toEqual([
    {
      id: "session-1",
      attachmentId: "tend-zellij-1",
      lifecycle: "alive",
    },
  ])
  expect(result.durable.sessions[0]?.archived).toBe(false)
})

test("a program close timeout returns the same safe error and leaves the session active", async () => {
  const result = await runArchiveScenario({
    program: "timeout",
    zellij: "success",
  })

  expect(result.archived).toMatchObject({
    _tag: "Left",
    left: {
      _tag: "SessionOperationError",
      code: "program-close-failed",
      message: "The session program could not close.",
    },
  })
  expect(result.events).toEqual(["program"])
  expect(result.inventory.sessions[0]).toMatchObject({
    archived: false,
    lifecycle: "alive",
  })
  expect(result.durable.sessions[0]?.archived).toBe(false)
})

test("a Zellij close failure after program close keeps the session active and unarchived", async () => {
  const result = await runArchiveScenario({
    program: "success",
    zellij: "failure",
  })

  expect(result.archived).toMatchObject({
    _tag: "Left",
    left: {
      _tag: "SessionOperationError",
      code: "zellij-unavailable",
      message: "Zellij is unavailable.",
    },
  })
  expect(result.events).toEqual([
    "program",
    "persist:false:program-closed",
    "zellij",
  ])
  expect(result.inventory.sessions[0]).toMatchObject({
    archived: false,
    lifecycle: "alive",
  })
  expect(result.durable.sessions[0]?.archived).toBe(false)
})

test("a Zellij close timeout returns the same safe error and leaves the session active", async () => {
  const result = await runArchiveScenario({
    program: "success",
    zellij: "timeout",
  })

  expect(result.archived).toMatchObject({
    _tag: "Left",
    left: {
      _tag: "SessionOperationError",
      code: "zellij-unavailable",
      message: "Zellij is unavailable.",
    },
  })
  expect(result.events).toEqual([
    "program",
    "persist:false:program-closed",
    "zellij",
  ])
  expect(result.inventory.sessions[0]).toMatchObject({
    archived: false,
    lifecycle: "alive",
  })
  expect(result.durable.sessions[0]?.archived).toBe(false)
})

test("retrying after a Zellij close failure does not repeat a completed program close", async () => {
  const contextsDirectory = await mkdtemp(join(tmpdir(), "tend-contexts-"))
  const registryPath = join(contextsDirectory, "session-registry.json")
  let programCloses = 0
  let zellijCloses = 0

  try {
    await writeContext(contextsDirectory, "workers", {
      id: "workers",
      title: "Workers",
    })
    const store = makeJsonSessionRegistryStore(registryPath)
    await Effect.runPromise(
      store.replace({
        version: 1,
        sessions: [
          {
            id: "session-1",
            zellijSessionId: "tend-zellij-1",
            contextId: "workers",
            archived: false,
          },
        ],
      }),
    )

    const result = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const runtime = yield* startTendRuntime({
            stateRoot: join(contextsDirectory, "state-root"),
            contextsDirectory,
            sessions: {
              programAdapter: {
                close: () =>
                  Effect.sync(() => {
                    programCloses += 1
                  }),
              },
              store,
              transport: {
                close: () =>
                  Effect.suspend(() => {
                    zellijCloses += 1
                    return zellijCloses === 1
                      ? Effect.fail(new SessionTransportCloseError())
                      : Effect.void
                  }),
                create: () => Effect.dieMessage("must not create"),
                list: Effect.succeed(new Set(["tend-zellij-1"])),
              },
            },
          })
          yield* nextSnapshotAfter(runtime, -1)
          const first = yield* runtime.toolkit.sessions
            .archive({ sessionId: "session-1" })
            .pipe(Effect.either)
          const second = yield* runtime.toolkit.sessions.archive({
            sessionId: "session-1",
          })
          return { first, second }
        }),
      ),
    )

    expect(result.first).toMatchObject({
      _tag: "Left",
      left: { code: "zellij-unavailable" },
    })
    expect(result.second).toMatchObject({
      attachmentId: "tend-zellij-1",
      archived: true,
      lifecycle: "missing",
    })
    expect([programCloses, zellijCloses]).toEqual([1, 2])
    expect(
      JSON.parse(await readFile(registryPath, "utf8")),
    ).toEqual({
      version: 1,
      sessions: [
        {
          id: "session-1",
          zellijSessionId: "tend-zellij-1",
          contextId: "workers",
          archived: true,
        },
      ],
    })
  } finally {
    await rm(contextsDirectory, { recursive: true, force: true })
  }
})

test("archive retries carry one idempotent program-close operation after its checkpoint fails", async () => {
  const contextsDirectory = await mkdtemp(join(tmpdir(), "tend-contexts-"))
  const registryPath = join(contextsDirectory, "session-registry.json")
  let failProgramCheckpoint = true
  let zellijCloses = 0
  const closeOperationIds: string[] = []
  const completedOperationIds = new Set<string>()
  let programCloseEffects = 0

  try {
    await writeContext(contextsDirectory, "workers", {
      id: "workers",
      title: "Workers",
    })
    const durableStore = makeJsonSessionRegistryStore(registryPath)
    await Effect.runPromise(
      durableStore.replace({
        version: 1,
        sessions: [
          {
            id: "session-1",
            zellijSessionId: "tend-zellij-1",
            contextId: "workers",
            archived: false,
          },
        ],
      }),
    )
    const store: SessionRegistryStore = {
      load: durableStore.load,
      replace: (replacement) =>
        failProgramCheckpoint &&
        replacement.sessions[0]?.archivePhase === "program-closed"
          ? Effect.fail(new SessionRegistryError())
          : durableStore.replace(replacement),
    }

    const result = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const runtime = yield* startTendRuntime({
            stateRoot: join(contextsDirectory, "state-root"),
            contextsDirectory,
            sessions: {
              programAdapter: {
                close: ({ archiveOperationId }) =>
                  Effect.sync(() => {
                    closeOperationIds.push(archiveOperationId)
                    if (!completedOperationIds.has(archiveOperationId)) {
                      completedOperationIds.add(archiveOperationId)
                      programCloseEffects += 1
                    }
                  }),
              },
              store,
              transport: {
                close: () =>
                  Effect.sync(() => {
                    zellijCloses += 1
                  }),
                create: () => Effect.dieMessage("must not create"),
                list: Effect.succeed(new Set(["tend-zellij-1"])),
              },
            },
          })
          yield* nextSnapshotAfter(runtime, -1)
          const first = yield* runtime.toolkit.sessions
            .archive({ sessionId: "session-1" })
            .pipe(Effect.either)
          failProgramCheckpoint = false
          const second = yield* runtime.toolkit.sessions.archive({
            sessionId: "session-1",
          })
          return { first, second }
        }),
      ),
    )

    expect(result.first).toMatchObject({
      _tag: "Left",
      left: { code: "registry-unavailable" },
    })
    expect(result.second).toMatchObject({
      archived: true,
      lifecycle: "missing",
    })
    expect(closeOperationIds).toEqual([
      "archive-tend-zellij-1",
      "archive-tend-zellij-1",
    ])
    expect([programCloseEffects, zellijCloses]).toEqual([1, 1])
  } finally {
    await rm(contextsDirectory, { recursive: true, force: true })
  }
})

test("a daemon restart resumes final archive persistence without repeating completed closes", async () => {
  const contextsDirectory = await mkdtemp(join(tmpdir(), "tend-contexts-"))
  const registryPath = join(contextsDirectory, "session-registry.json")
  let failFinalArchive = true
  let programCloses = 0
  let zellijCloses = 0

  try {
    await writeContext(contextsDirectory, "workers", {
      id: "workers",
      title: "Workers",
    })
    const durableStore = makeJsonSessionRegistryStore(registryPath)
    await Effect.runPromise(
      durableStore.replace({
        version: 1,
        sessions: [
          {
            id: "session-1",
            zellijSessionId: "tend-zellij-1",
            contextId: "workers",
            archived: false,
          },
        ],
      }),
    )
    const store: SessionRegistryStore = {
      load: durableStore.load,
      replace: (registry) =>
        failFinalArchive &&
        registry.sessions.some((session) => session.archived)
          ? Effect.fail(new SessionRegistryError())
          : durableStore.replace(registry),
    }
    const start = () =>
      startTendRuntime({
        stateRoot: join(contextsDirectory, "state-root"),
        contextsDirectory,
        sessions: {
          programAdapter: {
            close: () =>
              Effect.sync(() => {
                programCloses += 1
              }),
          },
          store,
          transport: {
            close: () =>
              Effect.sync(() => {
                zellijCloses += 1
              }),
            create: () => Effect.dieMessage("must not create"),
            list: Effect.sync(() =>
              zellijCloses === 0
                ? new Set(["tend-zellij-1"])
                : new Set<string>(),
            ),
          },
        },
      })

    const first = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const runtime = yield* start()
          yield* nextSnapshotAfter(runtime, -1)
          return yield* runtime.toolkit.sessions
            .archive({ sessionId: "session-1" })
            .pipe(Effect.either)
        }),
      ),
    )
    failFinalArchive = false
    const second = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const runtime = yield* start()
          yield* nextSnapshotAfter(runtime, -1)
          return yield* runtime.toolkit.sessions.archive({
            sessionId: "session-1",
          })
        }),
      ),
    )

    expect(first).toMatchObject({
      _tag: "Left",
      left: { code: "registry-unavailable" },
    })
    expect(second).toMatchObject({
      attachmentId: "tend-zellij-1",
      archived: true,
      lifecycle: "missing",
    })
    expect([programCloses, zellijCloses]).toEqual([1, 1])
    expect(
      JSON.parse(await readFile(registryPath, "utf8")),
    ).toEqual({
      version: 1,
      sessions: [
        {
          id: "session-1",
          zellijSessionId: "tend-zellij-1",
          contextId: "workers",
          archived: true,
        },
      ],
    })
  } finally {
    await rm(contextsDirectory, { recursive: true, force: true })
  }
})

test("archive succeeds when readback proves every uncertain phase write committed", async () => {
  const contextsDirectory = await mkdtemp(join(tmpdir(), "tend-contexts-"))
  let registry: SessionRegistry = {
    version: 1,
    sessions: [
      {
        id: "session-1",
        zellijSessionId: "tend-zellij-1",
        contextId: "workers",
        archived: false,
      },
    ],
  }
  let programCloses = 0
  let zellijCloses = 0

  try {
    await writeContext(contextsDirectory, "workers", {
      id: "workers",
      title: "Workers",
    })
    const store: SessionRegistryStore = {
      load: Effect.sync(() => registry),
      replace: (replacement) =>
        Effect.suspend(() => {
          registry = replacement
          return Effect.fail(new SessionRegistryError())
        }),
    }

    const result = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const runtime = yield* startTendRuntime({
            stateRoot: join(contextsDirectory, "state-root"),
            contextsDirectory,
            sessions: {
              programAdapter: {
                close: () =>
                  Effect.sync(() => {
                    programCloses += 1
                  }),
              },
              store,
              transport: {
                close: () =>
                  Effect.sync(() => {
                    zellijCloses += 1
                  }),
                create: () => Effect.dieMessage("must not create"),
                list: Effect.succeed(new Set(["tend-zellij-1"])),
              },
            },
          })
          const initial = yield* nextSnapshotAfter(runtime, -1)
          const hidden = yield* nextSnapshotAfter(
            runtime,
            initial.revision,
          ).pipe(Effect.forkScoped)
          const archived = yield* runtime.toolkit.sessions.archive({
            sessionId: "session-1",
          })
          return { archived, hidden: yield* hidden }
        }),
      ),
    )

    expect(result.archived).toMatchObject({
      attachmentId: "tend-zellij-1",
      archived: true,
      lifecycle: "missing",
    })
    expect(result.hidden.contexts[0]?.sessions).toEqual([])
    expect([programCloses, zellijCloses]).toEqual([1, 1])
    expect(registry.sessions).toEqual([
      {
        id: "session-1",
        zellijSessionId: "tend-zellij-1",
        contextId: "workers",
        archived: true,
      },
    ])
  } finally {
    await rm(contextsDirectory, { recursive: true, force: true })
  }
})

test("an archive persistence failure retains the card without claiming the closed session is alive", async () => {
  const result = await runArchiveScenario({
    archivePersistence: "failure",
    program: "success",
    zellij: "success",
  })

  expect(result.archived).toMatchObject({
    _tag: "Left",
    left: {
      _tag: "SessionOperationError",
      code: "registry-unavailable",
      message: "The session registry is unavailable.",
    },
  })
  expect(result.events).toEqual([
    "program",
    "persist:false:program-closed",
    "zellij",
    "persist:false:transport-closed",
    "persist:true:none",
  ])
  expect(result.inventory.sessions[0]).toMatchObject({
    archived: false,
    lifecycle: "missing",
  })
  expect(result.missingSnapshot?.contexts[0]?.sessions).toEqual([
    {
      id: "session-1",
      attachmentId: "tend-zellij-1",
      lifecycle: "missing",
    },
  ])
  expect(result.durable.sessions[0]?.archived).toBe(false)
})

test("archiving without a program adapter still closes Zellij before persistence", async () => {
  const result = await runArchiveScenario({ zellij: "success" })

  expect(result.archived).toMatchObject({
    _tag: "Right",
    right: {
      id: "session-1",
      archived: true,
      lifecycle: "missing",
    },
  })
  expect(result.events).toEqual([
    "zellij",
    "persist:false:transport-closed",
    "persist:true:none",
  ])
  expect(result.inventory.sessions[0]).toMatchObject({
    archived: true,
    lifecycle: "missing",
  })
  expect(result.durable.sessions[0]?.archived).toBe(true)
})

test("a stalled Zellij inventory times out and cannot freeze session mutations", async () => {
  const contextsDirectory = await mkdtemp(join(tmpdir(), "tend-contexts-"))
  const registryPath = join(contextsDirectory, "session-registry.json")
  const stalledListEntered = await Effect.runPromise(Deferred.make<void>())
  let listCalls = 0

  try {
    await writeContext(contextsDirectory, "workers", {
      id: "workers",
      title: "Workers",
    })
    const sessionStore = makeJsonSessionRegistryStore(registryPath)
    await Effect.runPromise(
      sessionStore.replace({
        version: 1,
        sessions: [
          {
            id: "session-1",
            zellijSessionId: "tend-zellij-1",
            contextId: "workers",
            archived: false,
          },
        ],
      }),
    )

    const archived = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const runtime = yield* startTendRuntime({
            stateRoot: join(contextsDirectory, "state-root"),
            contextsDirectory,
            sessions: {
              generateId: () => "unused",
              reconcileInterval: "20 millis",
              store: sessionStore,
              transport: {
                close: () => Effect.void,
                create: () => Effect.dieMessage("must not create"),
                list: Effect.suspend(() => {
                  listCalls += 1
                  return listCalls === 1
                    ? Effect.succeed(new Set(["tend-zellij-1"]))
                    : Deferred.succeed(
                        stalledListEntered,
                        undefined,
                      ).pipe(Effect.zipRight(Effect.never))
                }),
              },
              transportTimeout: "20 millis",
            },
          })
          yield* nextSnapshotAfter(runtime, -1)
          yield* Deferred.await(stalledListEntered)
          return yield* runtime.toolkit.sessions
            .archive({ sessionId: "session-1" })
            .pipe(Effect.timeout("500 millis"))
        }),
      ),
    )

    expect(archived).toEqual({
      id: "session-1",
      attachmentId: "tend-zellij-1",
      contextId: "workers",
      archived: true,
      lifecycle: "missing",
      issue: {
        code: "zellij-unavailable",
        message: "Zellij state is unavailable.",
      },
    })
  } finally {
    await rm(contextsDirectory, { recursive: true, force: true })
  }
})

test("an uncertain registry commit is read back and exposed without starting Zellij", async () => {
  const contextsDirectory = await mkdtemp(join(tmpdir(), "tend-contexts-"))
  let registry: SessionRegistry = { version: 1, sessions: [] }
  let launches = 0

  try {
    await writeContext(contextsDirectory, "workers", {
      id: "workers",
      title: "Workers",
    })
    const sessionStore: SessionRegistryStore = {
      load: Effect.sync(() => registry),
      replace: (replacement) =>
        Effect.suspend(() => {
          registry = replacement
          return Effect.fail(new SessionRegistryError())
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
              store: sessionStore,
              transport: {
                create: () =>
                  Effect.sync(() => {
                    launches += 1
                  }),
                list: Effect.succeed(new Set<string>()),
              },
            },
          })
          yield* nextSnapshotAfter(runtime, -1)
          const failure = yield* runtime.toolkit.sessions
            .create({
              id: "session-1",
              contextId: "workers",
              launch: { executable: "codex", args: [] },
            })
            .pipe(Effect.either)

          return {
            failure,
            inventory: yield* runtime.toolkit.sessions.inspect(),
          }
        }),
      ),
    )

    expect(result.failure).toMatchObject({
      _tag: "Left",
      left: {
        _tag: "SessionOperationError",
        code: "registry-unavailable",
        message: "The session registry is unavailable.",
      },
    })
    expect(result.inventory.sessions).toEqual([
      {
        id: "session-1",
        attachmentId: "tend-zellij-1",
        contextId: "workers",
        archived: false,
        lifecycle: "missing",
        revivable: true,
      },
    ])
    expect(launches).toBe(0)
  } finally {
    await rm(contextsDirectory, { recursive: true, force: true })
  }
})

test("a possibly-created Zellij failure retains the durable session for recovery", async () => {
  const contextsDirectory = await mkdtemp(join(tmpdir(), "tend-contexts-"))
  const registryPath = join(contextsDirectory, "session-registry.json")

  try {
    await writeContext(contextsDirectory, "workers", {
      id: "workers",
      title: "Workers",
    })
    const sessionStore = makeJsonSessionRegistryStore(registryPath)
    const result = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const runtime = yield* startTendRuntime({
            stateRoot: join(contextsDirectory, "state-root"),
            contextsDirectory,
            sessions: {
              generateId: () => "zellij-1",
              store: sessionStore,
              transport: {
                create: () =>
                  Effect.fail(
                    new SessionTransportCreateError("retain"),
                  ),
                list: Effect.succeed(new Set<string>()),
              },
            },
          })
          yield* nextSnapshotAfter(runtime, -1)
          const failure = yield* runtime.toolkit.sessions
            .create({
              id: "session-1",
              contextId: "workers",
              launch: { executable: "codex", args: [] },
            })
            .pipe(Effect.either)

          return {
            failure,
            inventory: yield* runtime.toolkit.sessions.inspect(),
          }
        }),
      ),
    )

    expect(result.failure).toMatchObject({
      _tag: "Left",
      left: {
        _tag: "SessionOperationError",
        code: "zellij-unavailable",
        message: "Zellij is unavailable.",
      },
    })
    expect(result.inventory.sessions).toEqual([
      {
        id: "session-1",
        attachmentId: "tend-zellij-1",
        contextId: "workers",
        archived: false,
        lifecycle: "missing",
        revivable: true,
      },
    ])
    expect(
      JSON.parse(await readFile(registryPath, "utf8")),
    ).toMatchObject({ sessions: [{ id: "session-1" }] })
  } finally {
    await rm(contextsDirectory, { recursive: true, force: true })
  }
})

test("a failed Zellij start with failed registry compensation stays visible as recoverable missing state", async () => {
  const contextsDirectory = await mkdtemp(join(tmpdir(), "tend-contexts-"))
  let registry: SessionRegistry = { version: 1, sessions: [] }
  let replacements = 0
  let launches = 0

  try {
    await writeContext(contextsDirectory, "workers", {
      id: "workers",
      title: "Workers",
    })
    const sessionStore: SessionRegistryStore = {
      load: Effect.sync(() => registry),
      replace: (replacement) =>
        Effect.suspend(() => {
          replacements += 1
          if (replacements === 2) {
            return Effect.fail(new SessionRegistryError())
          }
          registry = replacement
          return Effect.void
        }),
    }
    const sessionTransport: SessionTransport = {
      create: () =>
        Effect.suspend(() => {
          launches += 1
          return Effect.fail(
            new SessionTransportCreateError("discard"),
          )
        }),
      list: Effect.succeed(new Set<string>()),
    }

    const result = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const runtime = yield* startTendRuntime({
            stateRoot: join(contextsDirectory, "state-root"),
            contextsDirectory,
            sessions: {
              generateId: () => "zellij-1",
              store: sessionStore,
              transport: sessionTransport,
            },
          })
          const initial = yield* nextSnapshotAfter(runtime, -1)
          const missingSnapshot = yield* nextSnapshotAfter(
            runtime,
            initial.revision,
          ).pipe(Effect.forkScoped)
          const failure = yield* runtime.toolkit.sessions
            .create({
              id: "session-1",
              contextId: "workers",
              launch: { executable: "codex", args: [] },
            })
            .pipe(Effect.either)

          return {
            failure,
            inventory: yield* runtime.toolkit.sessions.inspect(),
            snapshot: yield* missingSnapshot,
          }
        }),
      ),
    )

    expect(result.failure).toMatchObject({
      _tag: "Left",
      left: {
        _tag: "SessionOperationError",
        code: "registry-unavailable",
        message: "The session registry is unavailable.",
      },
    })
    expect(result.inventory.sessions).toEqual([
      {
        id: "session-1",
        attachmentId: "tend-zellij-1",
        contextId: "workers",
        archived: false,
        lifecycle: "missing",
        revivable: true,
      },
    ])
    expect(result.snapshot.contexts[0]?.sessions).toEqual([
      {
        id: "session-1",
        attachmentId: "tend-zellij-1",
        lifecycle: "missing",
        revivable: true,
      },
    ])
    expect(registry.sessions).toHaveLength(1)
    expect([launches, replacements]).toEqual([1, 2])
  } finally {
    await rm(contextsDirectory, { recursive: true, force: true })
  }
})

test("a defective Zellij start is contained and keeps its durable reservation recoverable", async () => {
  const contextsDirectory = await mkdtemp(join(tmpdir(), "tend-contexts-"))
  const registryPath = join(contextsDirectory, "session-registry.json")

  try {
    await writeContext(contextsDirectory, "workers", {
      id: "workers",
      title: "Workers",
    })
    const sessionStore = makeJsonSessionRegistryStore(registryPath)
    const result = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const runtime = yield* startTendRuntime({
            stateRoot: join(contextsDirectory, "state-root"),
            contextsDirectory,
            sessions: {
              generateId: () => "zellij-1",
              store: sessionStore,
              transport: {
                create: () => Effect.dieMessage("transport defect"),
                list: Effect.succeed(new Set<string>()),
              },
            },
          })
          const initial = yield* nextSnapshotAfter(runtime, -1)
          const failure = yield* runtime.toolkit.sessions
            .create({
              id: "session-1",
              contextId: "workers",
              launch: { executable: "codex", args: [] },
            })
            .pipe(Effect.either)
          const current = yield* nextSnapshotMatching(
            runtime,
            () => true,
          )
          return {
            current,
            failure,
            initial,
            inventory: yield* runtime.toolkit.sessions.inspect(),
          }
        }),
      ),
    )

    expect(result.failure).toMatchObject({
      _tag: "Left",
      left: {
        _tag: "SessionOperationError",
        code: "zellij-unavailable",
        message: "Zellij is unavailable.",
      },
    })
    expect(result.current.revision).toBe(result.initial.revision + 1)
    expect(result.inventory.sessions).toEqual([
      {
        id: "session-1",
        attachmentId: "tend-zellij-1",
        contextId: "workers",
        archived: false,
        lifecycle: "missing",
        revivable: true,
      },
    ])
    expect(
      JSON.parse(await readFile(registryPath, "utf8")),
    ).toMatchObject({ sessions: [{ id: "session-1" }] })
  } finally {
    await rm(contextsDirectory, { recursive: true, force: true })
  }
})

test("a crash after durable reservation leaves one missing session and never reruns its command", async () => {
  const contextsDirectory = await mkdtemp(join(tmpdir(), "tend-contexts-"))
  const registryPath = join(contextsDirectory, "session-registry.json")
  const launchEntered = await Effect.runPromise(Deferred.make<void>())
  let restartLaunches = 0

  try {
    await writeContext(contextsDirectory, "workers", {
      id: "workers",
      title: "Workers",
    })
    const sessionStore = makeJsonSessionRegistryStore(registryPath)

    await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const runtime = yield* startTendRuntime({
            stateRoot: join(contextsDirectory, "state-root"),
            contextsDirectory,
            sessions: {
              generateId: () => "zellij-1",
              store: sessionStore,
              transport: {
                create: () =>
                  Deferred.succeed(launchEntered, undefined).pipe(
                    Effect.zipRight(Effect.never),
                  ),
                list: Effect.succeed(new Set<string>()),
              },
            },
          })
          yield* nextSnapshotAfter(runtime, -1)
          yield* runtime.toolkit.sessions
            .create({
              id: "session-1",
              contextId: "workers",
              launch: { executable: "codex", args: [] },
            })
            .pipe(Effect.forkScoped)
          yield* Deferred.await(launchEntered)
        }),
      ),
    )

    const snapshot = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const runtime = yield* startTendRuntime({
            stateRoot: join(contextsDirectory, "state-root"),
            contextsDirectory,
            sessions: {
              generateId: () => "must-not-be-used",
              store: sessionStore,
              transport: {
                create: () =>
                  Effect.sync(() => {
                    restartLaunches += 1
                  }),
                list: Effect.succeed(new Set<string>()),
              },
            },
          })
          return yield* nextSnapshotMatching(
            runtime,
            (next) =>
              next.contexts[0]?.sessions[0]?.lifecycle === "missing",
          )
        }),
      ),
    )

    expect(snapshot.contexts[0]?.sessions).toEqual([
      {
        id: "session-1",
        attachmentId: "tend-zellij-1",
        lifecycle: "missing",
        revivable: true,
      },
    ])
    expect(restartLaunches).toBe(0)
    expect(
      JSON.parse(await readFile(registryPath, "utf8")),
    ).toEqual({
      version: 1,
      sessions: [
        {
          id: "session-1",
          zellijSessionId: "tend-zellij-1",
          contextId: "workers",
          archived: false,
          launch: { executable: "codex", args: [] },
        },
      ],
    })
  } finally {
    await rm(contextsDirectory, { recursive: true, force: true })
  }
})

/* The whole point of the feature, end to end and on the canvas: a session that
   died with the machine comes back on one gesture, in place. The revision check
   is the part that is easy to lose — a revive changes nothing else about the
   card, so if snapshot equality did not notice, the canvas would keep showing
   "not running" for a session that is running. */
test("a session whose program died comes back alive on the canvas without changing identity", async () => {
  const contextsDirectory = await mkdtemp(join(tmpdir(), "tend-contexts-"))
  const registryPath = join(contextsDirectory, "session-registry.json")
  let liveZellijIds = new Set<string>()
  const removals: string[] = []
  let launches = 0

  try {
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
              store: makeJsonSessionRegistryStore(registryPath),
              transport: {
                create: ({ zellijSessionId }) =>
                  Effect.sync(() => {
                    launches += 1
                    liveZellijIds = new Set([
                      ...liveZellijIds,
                      zellijSessionId,
                    ])
                  }),
                list: Effect.sync(() => liveZellijIds),
                remove: (zellijSessionId) =>
                  Effect.sync(() => {
                    removals.push(zellijSessionId)
                  }),
              },
            },
          })
          yield* nextSnapshotAfter(runtime, -1)
          yield* runtime.toolkit.sessions.create({
            id: "session-1",
            contextId: "workers",
            launch: { executable: "codex", args: [] },
          })
          // The machine goes down: zellij stops listing it, nothing else moves.
          liveZellijIds = new Set<string>()
          const missing = yield* nextSnapshotMatching(
            runtime,
            (snapshot) =>
              snapshot.contexts[0]?.sessions[0]?.lifecycle === "missing",
          )
          const revived = yield* runtime.toolkit.sessions.revive({
            sessionId: "session-1",
          })
          const alive = yield* nextSnapshotMatching(
            runtime,
            (snapshot) =>
              snapshot.contexts[0]?.sessions[0]?.lifecycle === "alive",
          )
          return { alive, missing, revived }
        }),
      ),
    )

    expect(result.missing.contexts[0]?.sessions).toEqual([
      {
        id: "session-1",
        attachmentId: "tend-zellij-1",
        lifecycle: "missing",
        revivable: true,
      },
    ])
    expect(result.revived).toEqual({
      id: "session-1",
      attachmentId: "tend-zellij-1",
      contextId: "workers",
      archived: false,
      lifecycle: "alive",
      revivable: true,
    })
    // Same card, same attachment: every window and artifact pointing at this
    // session still points at it.
    expect(result.alive.contexts[0]?.sessions).toEqual([
      {
        id: "session-1",
        attachmentId: "tend-zellij-1",
        lifecycle: "alive",
        revivable: true,
      },
    ])
    expect(result.alive.revision).toBeGreaterThan(result.missing.revision)
    expect(removals).toEqual(["tend-zellij-1"])
    expect(launches).toBe(2)
    // The registry never learned about any of it.
    expect(JSON.parse(await readFile(registryPath, "utf8"))).toEqual({
      version: 1,
      sessions: [
        {
          id: "session-1",
          zellijSessionId: "tend-zellij-1",
          contextId: "workers",
          archived: false,
          launch: { executable: "codex", args: [] },
        },
      ],
    })
  } finally {
    await rm(contextsDirectory, { recursive: true, force: true })
  }
})

test("a crash after Zellij starts but before create returns reconciles the live session without duplication", async () => {
  const contextsDirectory = await mkdtemp(join(tmpdir(), "tend-contexts-"))
  const registryPath = join(contextsDirectory, "session-registry.json")
  const launchEntered = await Effect.runPromise(Deferred.make<void>())
  const liveZellijIds = new Set<string>()
  let restartLaunches = 0

  try {
    await writeContext(contextsDirectory, "workers", {
      id: "workers",
      title: "Workers",
    })
    const sessionStore = makeJsonSessionRegistryStore(registryPath)

    await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const runtime = yield* startTendRuntime({
            stateRoot: join(contextsDirectory, "state-root"),
            contextsDirectory,
            sessions: {
              generateId: () => "zellij-1",
              store: sessionStore,
              transport: {
                create: ({ zellijSessionId }) =>
                  Effect.sync(() => {
                    liveZellijIds.add(zellijSessionId)
                  }).pipe(
                    Effect.zipRight(
                      Deferred.succeed(launchEntered, undefined),
                    ),
                    Effect.zipRight(Effect.never),
                  ),
                list: Effect.sync(() => new Set(liveZellijIds)),
              },
            },
          })
          yield* nextSnapshotAfter(runtime, -1)
          yield* runtime.toolkit.sessions
            .create({
              id: "session-1",
              contextId: "workers",
              launch: { executable: "codex", args: [] },
            })
            .pipe(Effect.forkScoped)
          yield* Deferred.await(launchEntered)
        }),
      ),
    )

    const snapshot = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const runtime = yield* startTendRuntime({
            stateRoot: join(contextsDirectory, "state-root"),
            contextsDirectory,
            sessions: {
              generateId: () => "must-not-be-used",
              store: sessionStore,
              transport: {
                create: () =>
                  Effect.sync(() => {
                    restartLaunches += 1
                  }),
                list: Effect.sync(() => new Set(liveZellijIds)),
              },
            },
          })
          return yield* nextSnapshotMatching(
            runtime,
            (next) =>
              next.contexts[0]?.sessions[0]?.lifecycle === "alive",
          )
        }),
      ),
    )

    expect(snapshot.contexts[0]?.sessions).toEqual([
      {
        id: "session-1",
        attachmentId: "tend-zellij-1",
        lifecycle: "alive",
        revivable: true,
      },
    ])
    expect(restartLaunches).toBe(0)
  } finally {
    await rm(contextsDirectory, { recursive: true, force: true })
  }
})

test("removing and restoring context code keeps its live session recoverable without restarting it", async () => {
  const contextsDirectory = await mkdtemp(join(tmpdir(), "tend-contexts-"))
  const removedContextDirectory = `${contextsDirectory}-removed-workers`
  const registryPath = join(contextsDirectory, "session-registry.json")
  let launches = 0

  try {
    await writeContext(contextsDirectory, "workers", {
      id: "workers",
      title: "Workers",
    })
    const sessionStore = makeJsonSessionRegistryStore(registryPath)
    const result = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const runtime = yield* startTendRuntime({
            stateRoot: join(contextsDirectory, "state-root"),
            contextsDirectory,
            sessions: {
              generateId: () => "zellij-1",
              store: sessionStore,
              transport: {
                create: () =>
                  Effect.sync(() => {
                    launches += 1
                  }),
                list: Effect.succeed(new Set<string>()),
              },
            },
          })
          yield* nextSnapshotAfter(runtime, -1)
          const createdSnapshot = yield* nextSnapshotMatching(
            runtime,
            (snapshot) =>
              snapshot.contexts[0]?.sessions.length === 1,
          ).pipe(Effect.forkScoped)
          yield* runtime.toolkit.sessions.create({
            id: "session-1",
            contextId: "workers",
            launch: { executable: "codex", args: [] },
          })
          const created = yield* createdSnapshot

          const unavailableSnapshot = yield* nextSnapshotAfter(
            runtime,
            created.revision,
          ).pipe(Effect.forkScoped)
          yield* Effect.promise(() =>
            rename(
              join(contextsDirectory, "workers"),
              removedContextDirectory,
            ),
          )
          const unavailable = yield* unavailableSnapshot

          const restoredSnapshot = yield* nextSnapshotAfter(
            runtime,
            unavailable.revision,
          ).pipe(Effect.forkScoped)
          yield* Effect.promise(() =>
            rename(
              removedContextDirectory,
              join(contextsDirectory, "workers"),
            ),
          )

          return {
            unavailable,
            restored: yield* restoredSnapshot,
          }
        }),
      ),
    )

    expect(result.unavailable.contexts).toEqual([
      {
        id: "workers",
        title: "Workers",
        availability: "unavailable",
        sessions: [
          {
            id: "session-1",
            attachmentId: "tend-zellij-1",
            lifecycle: "alive",
            revivable: true,
          },
        ],
      },
    ])
    expect(result.restored.contexts).toEqual([
      {
        id: "workers",
        title: "Workers",
        availability: "active",
        sessions: [
          {
            id: "session-1",
            attachmentId: "tend-zellij-1",
            lifecycle: "alive",
            revivable: true,
          },
        ],
      },
    ])
    expect(launches).toBe(1)
  } finally {
    await rm(contextsDirectory, { recursive: true, force: true })
    await rm(removedContextDirectory, { recursive: true, force: true })
  }
})

test("changing a declared context identity leaves its session under the unavailable old identity", async () => {
  const contextsDirectory = await mkdtemp(join(tmpdir(), "tend-contexts-"))
  const registryPath = join(contextsDirectory, "session-registry.json")
  let launches = 0

  try {
    await writeContext(contextsDirectory, "work", {
      id: "workers",
      title: "Workers",
    })
    const sessionStore = makeJsonSessionRegistryStore(registryPath)
    const snapshot = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const runtime = yield* startTendRuntime({
            stateRoot: join(contextsDirectory, "state-root"),
            contextsDirectory,
            sessions: {
              generateId: () => "zellij-1",
              store: sessionStore,
              transport: {
                create: () =>
                  Effect.sync(() => {
                    launches += 1
                  }),
                list: Effect.succeed(new Set<string>()),
              },
            },
          })
          yield* nextSnapshotAfter(runtime, -1)
          yield* runtime.toolkit.sessions.create({
            id: "session-1",
            contextId: "workers",
            launch: { executable: "codex", args: [] },
          })
          yield* nextSnapshotMatching(
            runtime,
            (next) => next.contexts[0]?.sessions.length === 1,
          )

          const changed = yield* nextSnapshotMatching(
            runtime,
            (next) =>
              next.contexts.some(
                (context) => context.id === "reviewers",
              ) &&
              next.contexts.some(
                (context) =>
                  context.id === "workers" &&
                  context.availability === "unavailable",
              ),
          ).pipe(Effect.forkScoped)
          yield* Effect.promise(() =>
            replaceRawContext(
              contextsDirectory,
              "work",
              [
                `import { defineContext } from "tend"`,
                `export default defineContext({ id: "reviewers", title: "Reviewers" })`,
              ].join("\n"),
            ),
          )
          return yield* changed
        }),
      ),
    )

    expect(snapshot.contexts).toEqual([
      {
        id: "reviewers",
        title: "Reviewers",
        availability: "active",
        sessions: [],
      },
      {
        id: "workers",
        title: "Workers",
        availability: "unavailable",
        sessions: [
          {
            id: "session-1",
            attachmentId: "tend-zellij-1",
            lifecycle: "alive",
            revivable: true,
          },
        ],
      },
    ])
    expect(launches).toBe(1)
  } finally {
    await rm(contextsDirectory, { recursive: true, force: true })
  }
})

test("a context setup completes before its region becomes active", async () => {
  const contextsDirectory = await mkdtemp(join(tmpdir(), "tend-contexts-"))
  const setupEvidence = join(contextsDirectory, "setup.log")

  try {
    await writeRawContext(
      contextsDirectory,
      "workers",
      [
        `import { appendFile } from "node:fs/promises"`,
        `import { Effect } from "effect"`,
        `import { defineContext } from "tend"`,
        "export default defineContext({",
        `  id: "workers", title: "Workers",`,
        "  setup: () => Effect.promise(() =>",
        `    appendFile(${JSON.stringify(setupEvidence)}, "setup complete\\n"),`,
        "  ),",
        "})",
      ].join("\n"),
    )

    const snapshot = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const runtime = yield* startTendRuntime({ contextsDirectory, stateRoot: join(contextsDirectory, "state-root") })
          return yield* nextSnapshotAfter(runtime, -1)
        }),
      ),
    )

    expect(snapshot.contexts).toEqual([
      {
        id: "workers",
        title: "Workers",
        availability: "active",
        sessions: [],
      },
    ])
    expect(await readFile(setupEvidence, "utf8")).toBe("setup complete\n")
  } finally {
    await rm(contextsDirectory, { recursive: true, force: true })
  }
})

test("closing Tend invokes a context cleanup callback exactly once", async () => {
  const contextsDirectory = await mkdtemp(join(tmpdir(), "tend-contexts-"))
  const lifecycleEvidence = join(contextsDirectory, "lifecycle.log")

  try {
    await writeRawContext(
      contextsDirectory,
      "workers",
      [
        `import { appendFile } from "node:fs/promises"`,
        `import { Effect } from "effect"`,
        `import { defineContext } from "tend"`,
        "export default defineContext({",
        `  id: "workers", title: "Workers",`,
        "  setup: (toolkit) => Effect.gen(function* () {",
        `    yield* Effect.promise(() => appendFile(${JSON.stringify(lifecycleEvidence)}, "setup\\n"))`,
        "    return () => Effect.promise(() =>",
        `      appendFile(${JSON.stringify(lifecycleEvidence)}, "cleanup\\n"),`,
        "    )",
        "  }),",
        "})",
      ].join("\n"),
    )

    await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const runtime = yield* startTendRuntime({ contextsDirectory, stateRoot: join(contextsDirectory, "state-root") })
          return yield* nextSnapshotAfter(runtime, -1)
        }),
      ),
    )

    expect(await readFile(lifecycleEvidence, "utf8")).toBe(
      "setup\ncleanup\n",
    )
  } finally {
    await rm(contextsDirectory, { recursive: true, force: true })
  }
})

test("hot reload activates the new context before cleaning up the old version", async () => {
  const contextsDirectory = await mkdtemp(join(tmpdir(), "tend-contexts-"))
  const lifecycleEvidence = join(contextsDirectory, "lifecycle.log")

  try {
    await writeRawContext(
      contextsDirectory,
      "workers",
      lifecycleContextSource({
        id: "workers",
        title: "Workers v1",
        version: "v1",
        evidenceFile: lifecycleEvidence,
      }),
    )

    const result = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const runtime = yield* startTendRuntime({ contextsDirectory, stateRoot: join(contextsDirectory, "state-root") })
          const initial = yield* nextSnapshotAfter(runtime, -1)
          const reloadedSnapshot = yield* nextSnapshotAfter(
            runtime,
            initial.revision,
          ).pipe(Effect.forkScoped)

          yield* Effect.promise(() =>
            replaceRawContext(
              contextsDirectory,
              "workers",
              lifecycleContextSource({
                id: "workers",
                title: "Workers v2",
                version: "v2",
                evidenceFile: lifecycleEvidence,
              }),
            ),
          )

          const reloaded = yield* reloadedSnapshot
          const evidence = yield* Effect.promise(() =>
            readFile(lifecycleEvidence, "utf8"),
          )
          return { reloaded, evidence }
        }),
      ),
    )

    expect(result).toEqual({
      reloaded: {
        revision: 2,
        contexts: [
          {
            id: "workers",
            title: "Workers v2",
            availability: "active",
            sessions: [],
          },
        ],
      },
      evidence: "setup v1\nsetup v2\ncleanup v1\n",
    })
  } finally {
    await rm(contextsDirectory, { recursive: true, force: true })
  }
})

test("a context publishes bounded presentation metadata without exposing action handlers", async () => {
  const contextsDirectory = await mkdtemp(join(tmpdir(), "tend-contexts-"))

  try {
    await writeRawContext(
      contextsDirectory,
      "workers",
      [
        `import { Effect } from "effect"`,
        `import { defineContext } from "tend"`,
        "export default defineContext({",
        `  id: "workers", title: "Workers",`,
        "  setup: (toolkit) => toolkit.setPresentation({",
        `    status: { text: "Ready", tone: "positive" },`,
        `    data: { lanes: [{ name: "queue", ids: ["one", "two"] }] },`,
        "    actions: [{",
        `      id: "review-next", label: "Review next",`,
        "      run: () => Effect.void,",
        "    }],",
        "  }),",
        "})",
      ].join("\n"),
    )

    const snapshot = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const runtime = yield* startTendRuntime({ contextsDirectory, stateRoot: join(contextsDirectory, "state-root") })
          return yield* nextSnapshotAfter(runtime, -1)
        }),
      ),
    )

    expect(snapshot.contexts[0]).toEqual({
      id: "workers",
      title: "Workers",
      availability: "active",
      sessions: [],
      presentation: {
        revision: 1,
        status: { text: "Ready", tone: "positive" },
        data: { lanes: [{ name: "queue", ids: ["one", "two"] }] },
        actions: [{ id: "review-next", label: "Review next" }],
      },
    })
    // Detached from the author's object and frozen all the way down: the
    // snapshot is the one thing a remote home reads, and a context that keeps
    // mutating what it published must not be able to rewrite it.
    const data = snapshot.contexts[0]?.presentation?.data as {
      readonly lanes: readonly { readonly ids: readonly string[] }[]
    }
    expect(Object.isFrozen(data)).toBe(true)
    expect(Object.isFrozen(data.lanes[0]?.ids)).toBe(true)
  } finally {
    await rm(contextsDirectory, { recursive: true, force: true })
  }
})

test("a presentation that still names the retired text channel is refused", async () => {
  const contextsDirectory = await mkdtemp(join(tmpdir(), "tend-contexts-"))

  try {
    await writeRawContext(
      contextsDirectory,
      "workers",
      [
        `import { defineContext } from "tend"`,
        "export default defineContext({",
        `  id: "workers", title: "Workers",`,
        "  setup: (toolkit) => toolkit.setPresentation({",
        `    text: ["Review incoming pull requests."],`,
        "  }),",
        "})",
      ].join("\n"),
    )

    const snapshot = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const runtime = yield* startTendRuntime({ contextsDirectory, stateRoot: join(contextsDirectory, "state-root") })
          return yield* nextSnapshotMatching(
            runtime,
            (candidate) => candidate.contexts[0]?.issue !== undefined,
          )
        }),
      ),
    )

    // No shim: the channel is gone, and a context still writing to it says so
    // out loud rather than publishing a presentation with a field nobody reads.
    expect(snapshot.contexts[0]?.presentation).toBeUndefined()
    expect(snapshot.contexts[0]?.issue?.code).toBe("context-reload-failed")
  } finally {
    await rm(contextsDirectory, { recursive: true, force: true })
  }
})

test("a view that will not build reports itself and leaves the context alone", async () => {
  const contextsDirectory = await mkdtemp(join(tmpdir(), "tend-contexts-"))

  try {
    await writeRawContext(
      contextsDirectory,
      "workers",
      [
        `import { defineContext } from "tend"`,
        `export default defineContext({ id: "workers", title: "Workers" })`,
      ].join("\n"),
    )
    await writeFile(
      join(contextsDirectory, "workers", "tend.view.tsx"),
      [
        // Deliberately absent from the library: the hand is the agent's alone.
        `import { Handwritten } from "tend/ui"`,
        "export default function View() {",
        "  return <Handwritten>no</Handwritten>",
        "}",
      ].join("\n"),
    )

    const snapshot = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const runtime = yield* startTendRuntime({ contextsDirectory, stateRoot: join(contextsDirectory, "state-root") })
          return yield* nextSnapshotAfter(runtime, -1)
        }),
      ),
    )

    const context = snapshot.contexts[0]
    // The context itself is untouched — its sessions, commands and watchers do
    // not depend on the file that draws its region.
    expect(context?.availability).toBe("active")
    expect(context?.issue).toBeUndefined()
    // And the view says, in the bundler's own words, which name it could not
    // find. There is nothing to fetch, so the renderer never asks.
    expect(context?.view?.issue).toContain("Handwritten")
  } finally {
    await rm(contextsDirectory, { recursive: true, force: true })
  }
})

test("a context's data payload publishes with no cap on it", async () => {
  const contextsDirectory = await mkdtemp(join(tmpdir(), "tend-contexts-"))

  try {
    await writeRawContext(
      contextsDirectory,
      "workers",
      [
        `import { defineContext } from "tend"`,
        "export default defineContext({",
        `  id: "workers", title: "Workers",`,
        "  setup: (toolkit) => toolkit.setPresentation({",
        "    data: {",
        "      lanes: Array.from({ length: 2000 }, (_unused, index) => ({",
        "        name: `lane-${index}`,",
        "        note: `${index}`.repeat(40),",
        "      })),",
        "    },",
        "  }),",
        "})",
      ].join("\n"),
    )

    const snapshot = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const runtime = yield* startTendRuntime({ contextsDirectory, stateRoot: join(contextsDirectory, "state-root") })
          return yield* nextSnapshotAfter(runtime, -1)
        }),
      ),
    )

    const data = snapshot.contexts[0]?.presentation?.data as
      | { readonly lanes: readonly unknown[] }
      | undefined
    // Well past the 8 KiB every compiled surface beside it is held to. Brian:
    // "remove the cap" — the author's view is the only thing that reads this.
    expect(data?.lanes.length).toBe(2000)
    expect(
      new TextEncoder().encode(JSON.stringify(data)).byteLength,
    ).toBeGreaterThan(8 * 1024)
  } finally {
    await rm(contextsDirectory, { recursive: true, force: true })
  }
})

test("presentation actions resolve only active handlers and return safe failures", async () => {
  const contextsDirectory = await mkdtemp(join(tmpdir(), "tend-contexts-"))
  const evidenceFile = join(contextsDirectory, "action.log")

  try {
    await writeRawContext(
      contextsDirectory,
      "workers",
      [
        `import { appendFile } from "node:fs/promises"`,
        `import { Effect } from "effect"`,
        `import { defineContext } from "tend"`,
        "export default defineContext({",
        `  id: "workers", title: "Workers",`,
        "  setup: (toolkit) => toolkit.setPresentation({",
        "    actions: [",
        "      {",
        `        id: "review-next", label: "Review next",`,
        `        run: () => Effect.promise(() => appendFile(${JSON.stringify(evidenceFile)}, "reviewed\\n")),`,
        "      },",
        "      {",
        `        id: "fail", label: "Fail",`,
        `        run: () => Effect.fail(new Error("private action details")),`,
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
          yield* nextSnapshotAfter(runtime, -1)
          yield* runtime.invokePresentationAction("workers", "review-next")
          const missingAction = yield* Effect.either(
            runtime.invokePresentationAction("workers", "missing"),
          )
          const failedAction = yield* Effect.either(
            runtime.invokePresentationAction("workers", "fail"),
          )
          const unavailableContext = yield* Effect.either(
            runtime.invokePresentationAction("missing", "review-next"),
          )
          return { missingAction, failedAction, unavailableContext }
        }),
      ),
    )

    expect(await readFile(evidenceFile, "utf8")).toBe("reviewed\n")
    const failureDetails = (
      outcome: typeof result.missingAction,
    ) => {
      expect(outcome._tag).toBe("Left")
      if (outcome._tag !== "Left") {
        throw new Error("expected a presentation action failure")
      }
      return {
        _tag: outcome.left._tag,
        code: outcome.left.code,
        message: outcome.left.message,
      }
    }
    expect(failureDetails(result.missingAction)).toEqual({
      _tag: "ContextPresentationActionError",
      code: "context-action-unavailable",
      message: "The requested context action is unavailable.",
    })
    expect(failureDetails(result.failedAction)).toEqual({
      _tag: "ContextPresentationActionError",
      code: "context-action-failed",
      message: "The context action could not complete.",
    })
    expect(failureDetails(result.unavailableContext)).toEqual({
      _tag: "ContextPresentationActionError",
      code: "context-unavailable",
      message: "The context is unavailable.",
    })
    expect(JSON.stringify(result)).not.toContain("private action details")
  } finally {
    await rm(contextsDirectory, { recursive: true, force: true })
  }
})

test("a context board publishes a bounded summary and serves its compiled document", async () => {
  const contextsDirectory = await mkdtemp(join(tmpdir(), "tend-contexts-"))

  try {
    await writeRawContext(
      contextsDirectory,
      "workers",
      [
        `import { defineContext } from "tend"`,
        "export default defineContext({",
        `  id: "workers", title: "Workers",`,
        "  setup: (toolkit) => toolkit.setBoard([",
        `    { type: "canvas", properties: { elements: [`,
        `      { kind: "text", x: 20, y: 30, text: "Triage the queue" },`,
        `    ] } },`,
        `    { type: "button", properties: { label: "Ship 141", actionId: "ship" } },`,
        "  ]),",
        "})",
      ].join("\n"),
    )

    const observed = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const runtime = yield* startTendRuntime({ contextsDirectory, stateRoot: join(contextsDirectory, "state-root") })
          const snapshot = yield* nextSnapshotMatching(
            runtime,
            (candidate) => candidate.contexts[0]?.board !== undefined,
          )
          const board = yield* runtime.inspectContextBoard("workers")
          return { snapshot, board }
        }),
      ),
    )

    expect(observed.snapshot.contexts[0]).toEqual({
      id: "workers",
      title: "Workers",
      availability: "active",
      sessions: [],
      // `attention` is false for every board now: `ask` retired with the
      // semantic vocabulary and nothing else raises the chip's call state.
      board: { revision: 1, attention: false },
    })
    // The summary carries no document; the region chip is a summary, not a body.
    expect(JSON.stringify(observed.snapshot)).not.toContain("Triage the queue")
    expect(observed.board.revision).toBe(1)
    expect(observed.board.document.rootComponentId).toBe("root")
    expect(observed.board.document.components[0]).toEqual({
      id: "root",
      type: "stack",
      children: ["c0", "c1"],
    })
    expect(
      observed.board.document.components.map((component) => component.type),
    ).toEqual(["stack", "canvas", "button"])
  } finally {
    await rm(contextsDirectory, { recursive: true, force: true })
  }
})

test("setBoard rejects a component list outside the closed board vocabulary", async () => {
  const contextsDirectory = await mkdtemp(join(tmpdir(), "tend-contexts-"))
  const evidenceFile = join(contextsDirectory, "board.log")

  try {
    await writeRawContext(
      contextsDirectory,
      "workers",
      [
        `import { appendFile } from "node:fs/promises"`,
        `import { Effect } from "effect"`,
        `import { defineContext } from "tend"`,
        "export default defineContext({",
        `  id: "workers", title: "Workers",`,
        "  setup: (toolkit) => Effect.gen(function* () {",
        "    const outcome = yield* Effect.either(",
        `      toolkit.setBoard([{ type: "pull-request" }]),`,
        "    )",
        `    yield* Effect.promise(() => appendFile(${JSON.stringify(evidenceFile)}, outcome._tag + "\\n"))`,
        "  }),",
        "})",
      ].join("\n"),
    )

    const snapshot = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const runtime = yield* startTendRuntime({ contextsDirectory, stateRoot: join(contextsDirectory, "state-root") })
          return yield* nextSnapshotAfter(runtime, -1)
        }),
      ),
    )

    expect(await readFile(evidenceFile, "utf8")).toBe("Left\n")
    // A rejected board leaves the context without one — no summary is published.
    expect(snapshot.contexts[0]?.board).toBeUndefined()
  } finally {
    await rm(contextsDirectory, { recursive: true, force: true })
  }
})

/* A context author is an agent's peer here: a rejected board must say what to
   write instead, not just fail. */
test("setBoard hands the context back the component, the problem, and the fix", async () => {
  const contextsDirectory = await mkdtemp(join(tmpdir(), "tend-contexts-"))
  const evidenceFile = join(contextsDirectory, "board.log")

  try {
    await writeRawContext(
      contextsDirectory,
      "workers",
      [
        `import { appendFile } from "node:fs/promises"`,
        `import { Effect } from "effect"`,
        `import { defineContext } from "tend"`,
        "export default defineContext({",
        `  id: "workers", title: "Workers",`,
        "  setup: (toolkit) => Effect.gen(function* () {",
        "    const outcome = yield* Effect.either(",
        `      toolkit.setBoard([{ type: "text-input", properties: { label: "Focus", bind: "focus" } }]),`,
        "    )",
        `    const message = outcome._tag === "Left" ? String(outcome.left.message) : "ok"`,
        `    yield* Effect.promise(() => appendFile(${JSON.stringify(evidenceFile)}, message))`,
        "  }),",
        "})",
      ].join("\n"),
    )

    await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const runtime = yield* startTendRuntime({ contextsDirectory, stateRoot: join(contextsDirectory, "state-root") })
          return yield* nextSnapshotAfter(runtime, -1)
        }),
      ),
    )

    const message = await readFile(evidenceFile, "utf8")
    expect(message).toContain("context board is invalid")
    expect(message).toContain(
      "text-input at components[0]: missing required property `binding` (did you mean `binding`? got `bind`).",
    )
  } finally {
    await rm(contextsDirectory, { recursive: true, force: true })
  }
})

test("a presentation compiles its authored components into the region surface", async () => {
  const contextsDirectory = await mkdtemp(join(tmpdir(), "tend-contexts-"))

  try {
    await writeRawContext(
      contextsDirectory,
      "workers",
      [
        `import { Effect } from "effect"`,
        `import { defineContext } from "tend"`,
        "export default defineContext({",
        `  id: "workers", title: "Workers",`,
        "  setup: (toolkit) => toolkit.setPresentation({",
        `    status: { text: "Ready", tone: "positive" },`,
        "    components: [",
        `      { type: "row", children: [`,
        `        { type: "canvas", properties: { elements: [`,
        `          { kind: "text", x: 8, y: 16, text: "spin one up" },`,
        `        ] } },`,
        `        { type: "button", properties: { label: "Start worker", actionId: "start-worker" } },`,
        "      ] },",
        "    ],",
        `    actions: [{ id: "start-worker", run: () => Effect.void }],`,
        "  }),",
        "})",
      ].join("\n"),
    )

    const snapshot = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const runtime = yield* startTendRuntime({ contextsDirectory, stateRoot: join(contextsDirectory, "state-root") })
          return yield* nextSnapshotAfter(runtime, -1)
        }),
      ),
    )

    const presentation = snapshot.contexts[0]?.presentation
    // The label lives in the author's components now; the action stays the
    // handler registry entry the button names.
    expect(presentation?.actions).toEqual([{ id: "start-worker" }])
    expect(
      presentation?.document?.components.map((component) => component.type),
    ).toEqual(["stack", "canvas", "button", "row"])
    expect(presentation?.document?.components[2]).toEqual({
      id: "c0-1",
      type: "button",
      properties: { label: "Start worker", actionId: "start-worker" },
    })
  } finally {
    await rm(contextsDirectory, { recursive: true, force: true })
  }
})

test("a presentation surface outside the closed vocabulary or the region cap is rejected whole", async () => {
  const contextsDirectory = await mkdtemp(join(tmpdir(), "tend-contexts-"))
  const evidenceFile = join(contextsDirectory, "presentation.log")

  try {
    await writeRawContext(
      contextsDirectory,
      "workers",
      [
        `import { appendFile } from "node:fs/promises"`,
        `import { Effect } from "effect"`,
        `import { defineContext } from "tend"`,
        "export default defineContext({",
        `  id: "workers", title: "Workers",`,
        "  setup: (toolkit) => Effect.gen(function* () {",
        "    const workflowNamed = yield* Effect.either(",
        `      toolkit.setPresentation({ components: [{ type: "pull-request" }] }),`,
        "    )",
        "    const tooMany = yield* Effect.either(",
        "      toolkit.setPresentation({",
        `        components: Array.from({ length: 25 }, (_, index) => ({ type: "checkbox", properties: { label: "x", binding: "b" + index } })),`,
        "      }),",
        "    )",
        // Within the component cap but far past the byte cap: a glance strip
        // is bounded by weight as well as by count.
        "    const tooHeavy = yield* Effect.either(",
        "      toolkit.setPresentation({",
        `        components: Array.from({ length: 24 }, (_, index) => ({ type: "checkbox", properties: { label: "x".repeat(500), binding: "b" + index } })),`,
        "      }),",
        "    )",
        `    yield* Effect.promise(() => appendFile(${JSON.stringify(evidenceFile)}, workflowNamed._tag + " " + tooMany._tag + " " + tooHeavy._tag + "\\n"))`,
        "  }),",
        "})",
      ].join("\n"),
    )

    const snapshot = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const runtime = yield* startTendRuntime({ contextsDirectory, stateRoot: join(contextsDirectory, "state-root") })
          return yield* nextSnapshotAfter(runtime, -1)
        }),
      ),
    )

    expect(await readFile(evidenceFile, "utf8")).toBe("Left Left Left\n")
    // A rejected surface publishes nothing at all — not a half presentation.
    expect(snapshot.contexts[0]?.presentation).toBeUndefined()
  } finally {
    await rm(contextsDirectory, { recursive: true, force: true })
  }
})

test("a presentation action receives the dispatching surface's data, and none when there is none", async () => {
  const contextsDirectory = await mkdtemp(join(tmpdir(), "tend-contexts-"))
  const evidenceFile = join(contextsDirectory, "answers.log")

  try {
    await writeRawContext(
      contextsDirectory,
      "workers",
      [
        `import { appendFile } from "node:fs/promises"`,
        `import { Effect } from "effect"`,
        `import { defineContext } from "tend"`,
        "export default defineContext({",
        `  id: "workers", title: "Workers",`,
        "  setup: (toolkit) => toolkit.setPresentation({",
        "    actions: [{",
        `      id: "answer", label: "Answer",`,
        `      run: (data) => Effect.promise(() => appendFile(${JSON.stringify(evidenceFile)}, JSON.stringify(data ?? null) + "\\n")),`,
        "    }],",
        "  }),",
        "})",
      ].join("\n"),
    )

    await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const runtime = yield* startTendRuntime({ contextsDirectory, stateRoot: join(contextsDirectory, "state-root") })
          yield* nextSnapshotAfter(runtime, -1)
          yield* runtime.invokePresentationAction("workers", "answer", {
            reply: "ship it",
          })
          yield* runtime.invokePresentationAction("workers", "answer")
        }),
      ),
    )

    expect(await readFile(evidenceFile, "utf8")).toBe(
      '{"reply":"ship it"}\nnull\n',
    )
  } finally {
    await rm(contextsDirectory, { recursive: true, force: true })
  }
})

test("inspecting a context board fails safely when the context or board is absent", async () => {
  const contextsDirectory = await mkdtemp(join(tmpdir(), "tend-contexts-"))

  try {
    await writeContext(contextsDirectory, "workers", {
      id: "workers",
      title: "Workers",
    })

    const result = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const runtime = yield* startTendRuntime({ contextsDirectory, stateRoot: join(contextsDirectory, "state-root") })
          yield* nextSnapshotAfter(runtime, -1)
          const noBoard = yield* Effect.either(
            runtime.inspectContextBoard("workers"),
          )
          const missingContext = yield* Effect.either(
            runtime.inspectContextBoard("ghost"),
          )
          return { noBoard, missingContext }
        }),
      ),
    )

    const failure = (outcome: typeof result.noBoard) => {
      expect(outcome._tag).toBe("Left")
      if (outcome._tag !== "Left") throw new Error("expected a board failure")
      return { _tag: outcome.left._tag, code: outcome.left.code }
    }
    expect(failure(result.noBoard)).toEqual({
      _tag: "ContextBoardError",
      code: "context-board-not-found",
    })
    expect(failure(result.missingContext)).toEqual({
      _tag: "ContextBoardError",
      code: "context-unavailable",
    })
  } finally {
    await rm(contextsDirectory, { recursive: true, force: true })
  }
})

test("repeated hot reloads clean every retired scope and the final scope exactly once", async () => {
  const contextsDirectory = await mkdtemp(join(tmpdir(), "tend-contexts-"))
  const lifecycleEvidence = join(contextsDirectory, "lifecycle.log")

  try {
    await writeRawContext(
      contextsDirectory,
      "workers",
      lifecycleContextSource({
        id: "workers",
        title: "Workers v0",
        version: "v0",
        evidenceFile: lifecycleEvidence,
      }),
    )

    await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const runtime = yield* startTendRuntime({ contextsDirectory, stateRoot: join(contextsDirectory, "state-root") })
          let snapshot = yield* nextSnapshotAfter(runtime, -1)

          for (let version = 1; version <= 5; version += 1) {
            const next = yield* nextSnapshotAfter(
              runtime,
              snapshot.revision,
            ).pipe(Effect.forkScoped)
            yield* Effect.promise(() =>
              replaceRawContext(
                contextsDirectory,
                "workers",
                lifecycleContextSource({
                  id: "workers",
                  title: `Workers v${version}`,
                  version: `v${version}`,
                  evidenceFile: lifecycleEvidence,
                }),
              ),
            )
            snapshot = yield* next
          }
        }),
      ),
    )

    expect(await readFile(lifecycleEvidence, "utf8")).toBe(
      [
        "setup v0",
        "setup v1",
        "cleanup v0",
        "setup v2",
        "cleanup v1",
        "setup v3",
        "cleanup v2",
        "setup v4",
        "cleanup v3",
        "setup v5",
        "cleanup v4",
        "cleanup v5",
        "",
      ].join("\n"),
    )
  } finally {
    await rm(contextsDirectory, { recursive: true, force: true })
  }
})

test("a failed context setup keeps the last working version active", async () => {
  const contextsDirectory = await mkdtemp(join(tmpdir(), "tend-contexts-"))
  const lifecycleEvidence = join(contextsDirectory, "lifecycle.log")

  try {
    await writeRawContext(
      contextsDirectory,
      "workers",
      lifecycleContextSource({
        id: "workers",
        title: "Workers v1",
        version: "v1",
        evidenceFile: lifecycleEvidence,
      }),
    )

    const snapshot = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const runtime = yield* startTendRuntime({ contextsDirectory, stateRoot: join(contextsDirectory, "state-root") })
          const initial = yield* nextSnapshotAfter(runtime, -1)
          const failedReload = yield* nextSnapshotAfter(
            runtime,
            initial.revision,
          ).pipe(Effect.forkScoped)

          yield* Effect.promise(() =>
            replaceRawContext(
              contextsDirectory,
              "workers",
              [
                `import { Effect } from "effect"`,
                `import { defineContext } from "tend"`,
                "export default defineContext({",
                `  id: "workers", title: "Workers v2",`,
                "  setup: () => Effect.fail(new Error(\"private startup details\")),",
                "})",
              ].join("\n"),
            ),
          )

          return yield* failedReload
        }),
      ),
    )

    expect(snapshot).toEqual({
      revision: 2,
      contexts: [
        {
          id: "workers",
          title: "Workers v1",
          availability: "active",
          sessions: [],
          issue: {
            code: "context-reload-failed",
            message: "The latest context version could not start.",
          },
        },
      ],
    })
  } finally {
    await rm(contextsDirectory, { recursive: true, force: true })
  }
})

test("an invalid candidate presentation leaves the last-good presentation active", async () => {
  const contextsDirectory = await mkdtemp(join(tmpdir(), "tend-contexts-"))

  try {
    await writeRawContext(
      contextsDirectory,
      "workers",
      [
        `import { defineContext } from "tend"`,
        "export default defineContext({",
        `  id: "workers", title: "Workers v1",`,
        "  setup: (toolkit) => toolkit.setPresentation({",
        `    status: { text: "Ready", tone: "positive" },`,
        `    actions: [{ id: "review-next", label: "Review next", run: () => ({}) }],`,
        "  }),",
        "})",
      ].join("\n"),
    )

    const snapshot = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const runtime = yield* startTendRuntime({ contextsDirectory, stateRoot: join(contextsDirectory, "state-root") })
          const initial = yield* nextSnapshotAfter(runtime, -1)
          const failedReload = yield* nextSnapshotAfter(
            runtime,
            initial.revision,
          ).pipe(Effect.forkScoped)
          yield* Effect.promise(() =>
            replaceRawContext(
              contextsDirectory,
              "workers",
              [
                `import { defineContext } from "tend"`,
                "export default defineContext({",
                `  id: "workers", title: "Workers v2",`,
                "  setup: (toolkit) => toolkit.setPresentation({",
                `    status: { text: ${JSON.stringify("x".repeat(81))}, tone: "positive" },`,
                "  }),",
                "})",
              ].join("\n"),
            ),
          )
          return yield* failedReload
        }),
      ),
    )

    expect(snapshot.contexts[0]).toEqual({
      id: "workers",
      title: "Workers v1",
      availability: "active",
      sessions: [],
      presentation: {
        revision: 1,
        status: { text: "Ready", tone: "positive" },
        actions: [{ id: "review-next", label: "Review next" }],
      },
      issue: {
        code: "context-reload-failed",
        message: "The latest context version could not start.",
      },
    })
  } finally {
    await rm(contextsDirectory, { recursive: true, force: true })
  }
})

test("a staged candidate presentation is not visible when setup fails", async () => {
  const contextsDirectory = await mkdtemp(join(tmpdir(), "tend-contexts-"))

  try {
    await writeRawContext(
      contextsDirectory,
      "workers",
      [
        `import { defineContext } from "tend"`,
        "export default defineContext({",
        `  id: "workers", title: "Workers v1",`,
        "  setup: (toolkit) => toolkit.setPresentation({",
        `    status: { text: "Ready", tone: "positive" },`,
        "  }),",
        "})",
      ].join("\n"),
    )

    const snapshot = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const runtime = yield* startTendRuntime({ contextsDirectory, stateRoot: join(contextsDirectory, "state-root") })
          const initial = yield* nextSnapshotAfter(runtime, -1)
          const failedReload = yield* nextSnapshotAfter(
            runtime,
            initial.revision,
          ).pipe(Effect.forkScoped)
          yield* Effect.promise(() =>
            replaceRawContext(
              contextsDirectory,
              "workers",
              [
                `import { Effect } from "effect"`,
                `import { defineContext } from "tend"`,
                "export default defineContext({",
                `  id: "workers", title: "Workers v2",`,
                "  setup: (toolkit) => toolkit.setPresentation({",
                `    status: { text: "Rebuilding", tone: "warning" },`,
                `  }).pipe(Effect.zipRight(Effect.fail(new Error("private setup details")))),`,
                "})",
              ].join("\n"),
            ),
          )
          return yield* failedReload
        }),
      ),
    )

    expect(snapshot.contexts[0]).toEqual({
      id: "workers",
      title: "Workers v1",
      availability: "active",
      sessions: [],
      presentation: {
        revision: 1,
        status: { text: "Ready", tone: "positive" },
        actions: [],
      },
      issue: {
        code: "context-reload-failed",
        message: "The latest context version could not start.",
      },
    })
  } finally {
    await rm(contextsDirectory, { recursive: true, force: true })
  }
})

test("a defective context setup keeps the last working version active", async () => {
  const contextsDirectory = await mkdtemp(join(tmpdir(), "tend-contexts-"))

  try {
    await writeContext(contextsDirectory, "workers", {
      id: "workers",
      title: "Workers v1",
    })

    const snapshot = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const runtime = yield* startTendRuntime({ contextsDirectory, stateRoot: join(contextsDirectory, "state-root") })
          const initial = yield* nextSnapshotAfter(runtime, -1)
          const failedReload = yield* nextSnapshotAfter(
            runtime,
            initial.revision,
          ).pipe(Effect.forkScoped)

          yield* Effect.promise(() =>
            replaceRawContext(
              contextsDirectory,
              "workers",
              [
                `import { Effect } from "effect"`,
                `import { defineContext } from "tend"`,
                "export default defineContext({",
                `  id: "workers", title: "Workers v2",`,
                "  setup: () => Effect.die(new Error(\"private defect details\")),",
                "})",
              ].join("\n"),
            ),
          )

          return yield* failedReload
        }),
      ),
    )

    expect(snapshot.contexts).toEqual([
      {
        id: "workers",
        title: "Workers v1",
        availability: "active",
        sessions: [],
        issue: {
          code: "context-reload-failed",
          message: "The latest context version could not start.",
        },
      },
    ])
  } finally {
    await rm(contextsDirectory, { recursive: true, force: true })
  }
})

test("a synchronous setup throw is contained and a later edit recovers", async () => {
  const contextsDirectory = await mkdtemp(join(tmpdir(), "tend-contexts-"))

  try {
    await writeContext(contextsDirectory, "workers", {
      id: "workers",
      title: "Workers v1",
    })

    const snapshot = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const runtime = yield* startTendRuntime({ contextsDirectory, stateRoot: join(contextsDirectory, "state-root") })
          const initial = yield* nextSnapshotAfter(runtime, -1)
          const failedReload = yield* nextSnapshotAfter(
            runtime,
            initial.revision,
          ).pipe(Effect.forkScoped)
          yield* Effect.promise(() =>
            replaceRawContext(
              contextsDirectory,
              "workers",
              [
                `import { defineContext } from "tend"`,
                "export default defineContext({",
                `  id: "workers", title: "Workers v2",`,
                "  setup: () => { throw new Error(\"private synchronous details\") },",
                "})",
              ].join("\n"),
            ),
          )
          const failed = yield* failedReload

          const recoveredReload = yield* nextSnapshotAfter(
            runtime,
            failed.revision,
          ).pipe(Effect.forkScoped)
          yield* Effect.promise(() =>
            replaceRawContext(
              contextsDirectory,
              "workers",
              [
                `import { defineContext } from "tend"`,
                `export default defineContext({ id: "workers", title: "Workers v3" })`,
              ].join("\n"),
            ),
          )

          return yield* recoveredReload
        }),
      ),
    )

    expect(snapshot.contexts).toEqual([
      {
        id: "workers",
        title: "Workers v3",
        availability: "active",
        sessions: [],
      },
    ])
  } finally {
    await rm(contextsDirectory, { recursive: true, force: true })
  }
})

test("a context that cannot start has an unavailable region", async () => {
  const contextsDirectory = await mkdtemp(join(tmpdir(), "tend-contexts-"))

  try {
    await writeRawContext(
      contextsDirectory,
      "workers",
      [
        `import { Effect } from "effect"`,
        `import { defineContext } from "tend"`,
        "export default defineContext({",
        `  id: "workers", title: "Workers",`,
        "  setup: () => Effect.fail(new Error(\"private startup details\")),",
        "})",
      ].join("\n"),
    )

    const snapshot = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const runtime = yield* startTendRuntime({ contextsDirectory, stateRoot: join(contextsDirectory, "state-root") })
          return yield* nextSnapshotAfter(runtime, -1)
        }),
      ),
    )

    expect(snapshot).toEqual({
      revision: 1,
      contexts: [
        {
          id: "workers",
          title: "Workers",
          availability: "unavailable",
          sessions: [],
          issue: {
            code: "context-reload-failed",
            message: "The latest context version could not start.",
          },
        },
      ],
    })
  } finally {
    await rm(contextsDirectory, { recursive: true, force: true })
  }
})

test("an unchanged failing setup is attempted only once", async () => {
  const contextsDirectory = await mkdtemp(join(tmpdir(), "tend-contexts-"))
  const attemptsFile = join(contextsDirectory, "attempts.log")

  try {
    await writeRawContext(
      contextsDirectory,
      "workers",
      [
        `import { appendFile } from "node:fs/promises"`,
        `import { Effect } from "effect"`,
        `import { defineContext } from "tend"`,
        "export default defineContext({",
        `  id: "workers", title: "Workers",`,
        "  setup: () => Effect.gen(function* () {",
        `    yield* Effect.promise(() => appendFile(${JSON.stringify(attemptsFile)}, "attempt\\n"))`,
        "    return yield* Effect.fail(new Error(\"private startup details\"))",
        "  }),",
        "})",
      ].join("\n"),
    )

    const attempts = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const runtime = yield* startTendRuntime({ contextsDirectory, stateRoot: join(contextsDirectory, "state-root") })
          yield* nextSnapshotAfter(runtime, -1)
          yield* Effect.sleep("180 millis")
          return yield* Effect.promise(() => readFile(attemptsFile, "utf8"))
        }),
      ),
    )

    expect(attempts).toBe("attempt\n")
  } finally {
    await rm(contextsDirectory, { recursive: true, force: true })
  }
})

test("a context build failure keeps the last working version active", async () => {
  const contextsDirectory = await mkdtemp(join(tmpdir(), "tend-contexts-"))

  try {
    await writeContext(contextsDirectory, "workers", {
      id: "workers",
      title: "Workers v1",
    })

    const snapshot = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const runtime = yield* startTendRuntime({ contextsDirectory, stateRoot: join(contextsDirectory, "state-root") })
          const initial = yield* nextSnapshotAfter(runtime, -1)
          const failedReload = yield* nextSnapshotAfter(
            runtime,
            initial.revision,
          ).pipe(Effect.forkScoped)

          yield* Effect.promise(() =>
            replaceRawContext(
              contextsDirectory,
              "workers",
              "export default {",
            ),
          )

          return yield* failedReload
        }),
      ),
    )

    expect(snapshot).toEqual({
      revision: 2,
      contexts: [
        {
          id: "workers",
          title: "Workers v1",
          availability: "active",
          sessions: [],
          issue: {
            code: "context-reload-failed",
            message: "The latest context version could not start.",
            /* The bundler's own sentence, riding beside the coded message
               rather than replacing it. It was built and dropped inside
               `loadContext` before this, which is why every improvement to it
               had been invisible. */
            detail:
              "context build failed: Expected identifier but found end of file",
          },
        },
      ],
    })
  } finally {
    await rm(contextsDirectory, { recursive: true, force: true })
  }
})

test("removing context code closes its scope and invokes cleanup", async () => {
  const contextsDirectory = await mkdtemp(join(tmpdir(), "tend-contexts-"))
  const removedContextDirectory = `${contextsDirectory}-removed-workers`
  const lifecycleEvidence = join(contextsDirectory, "lifecycle.log")

  try {
    await writeRawContext(
      contextsDirectory,
      "workers",
      lifecycleContextSource({
        id: "workers",
        title: "Workers",
        version: "v1",
        evidenceFile: lifecycleEvidence,
      }),
    )

    const result = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const runtime = yield* startTendRuntime({ contextsDirectory, stateRoot: join(contextsDirectory, "state-root") })
          const initial = yield* nextSnapshotAfter(runtime, -1)
          const removedSnapshot = yield* nextSnapshotMatching(
            runtime,
            (snapshot) =>
              snapshot.revision > initial.revision &&
              snapshot.contexts.length === 0,
          ).pipe(Effect.forkScoped)

          yield* Effect.promise(() =>
            rename(
              join(contextsDirectory, "workers"),
              removedContextDirectory,
            ),
          )

          const removed = yield* removedSnapshot
          const evidence = yield* Effect.promise(() =>
            readFile(lifecycleEvidence, "utf8"),
          )
          return { removed, evidence }
        }),
      ),
    )

    expect(result.removed.contexts).toEqual([])
    expect(result.removed.revision).toBeGreaterThan(1)
    expect(result.evidence).toBe("setup v1\ncleanup v1\n")
  } finally {
    await rm(contextsDirectory, { recursive: true, force: true })
    await rm(removedContextDirectory, { recursive: true, force: true })
  }
})

test("removing only the conventional entry closes the context", async () => {
  const contextsDirectory = await mkdtemp(join(tmpdir(), "tend-contexts-"))
  const lifecycleEvidence = join(contextsDirectory, "lifecycle.log")

  try {
    await writeRawContext(
      contextsDirectory,
      "workers",
      lifecycleContextSource({
        id: "workers",
        title: "Workers",
        version: "v1",
        evidenceFile: lifecycleEvidence,
      }),
    )
    await writeFile(
      join(contextsDirectory, "workers", "support.ts"),
      "export const support = true",
    )

    const result = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const runtime = yield* startTendRuntime({ contextsDirectory, stateRoot: join(contextsDirectory, "state-root") })
          const initial = yield* nextSnapshotAfter(runtime, -1)
          const removedSnapshot = yield* nextSnapshotMatching(
            runtime,
            (snapshot) =>
              snapshot.revision > initial.revision &&
              snapshot.contexts.length === 0,
          ).pipe(Effect.forkScoped)

          yield* Effect.promise(() =>
            unlink(
              join(contextsDirectory, "workers", "tend.context.ts"),
            ),
          )

          const removed = yield* removedSnapshot
          const evidence = yield* Effect.promise(() =>
            readFile(lifecycleEvidence, "utf8"),
          )
          return { removed, evidence }
        }),
      ),
    )

    expect(result.removed.contexts).toEqual([])
    expect(result.evidence).toBe("setup v1\ncleanup v1\n")
  } finally {
    await rm(contextsDirectory, { recursive: true, force: true })
  }
})

test("a post-start context failure closes its scope without retrying", async () => {
  const contextsDirectory = await mkdtemp(join(tmpdir(), "tend-contexts-"))
  const lifecycleEvidence = join(contextsDirectory, "lifecycle.log")

  try {
    await writeRawContext(
      contextsDirectory,
      "workers",
      [
        `import { appendFile } from "node:fs/promises"`,
        `import { Effect } from "effect"`,
        `import { defineContext } from "tend"`,
        "export default defineContext({",
        `  id: "workers", title: "Workers",`,
        "  setup: (toolkit) => Effect.gen(function* () {",
        `    yield* Effect.promise(() => appendFile(${JSON.stringify(lifecycleEvidence)}, "setup\\n"))`,
        "    yield* toolkit.run(",
        "      Effect.fail(new Error(\"the worker queue is unreachable\")).pipe(",
        "        Effect.delay(\"150 millis\"),",
        "      ),",
        "    )",
        "    return () => Effect.promise(() =>",
        `      appendFile(${JSON.stringify(lifecycleEvidence)}, "cleanup\\n"),`,
        "    )",
        "  }),",
        "})",
      ].join("\n"),
    )

    const result = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const runtime = yield* startTendRuntime({ contextsDirectory, stateRoot: join(contextsDirectory, "state-root") })
          const initial = yield* nextSnapshotAfter(runtime, -1)
          const failed = yield* nextSnapshotAfter(
            runtime,
            initial.revision,
          )
          yield* Effect.sleep("120 millis")
          const current = yield* nextSnapshotAfter(runtime, -1)
          const evidence = yield* Effect.promise(() =>
            readFile(lifecycleEvidence, "utf8"),
          )
          return { failed, current, evidence }
        }),
      ),
    )

    const expectedContext = {
      id: "workers",
      title: "Workers",
      availability: "unavailable",
      sessions: [],
      issue: {
        code: "context-runtime-failed",
        message: "Context behavior stopped unexpectedly.",
        // No label was given, so the line is the failure's own sentence and
        // nothing else. Before this rail existed the region said only the
        // coded message, and the reason the behavior stopped went nowhere —
        // which is what made a wedged watcher a thing you noticed by noticing
        // nothing had happened.
        detail: "the worker queue is unreachable",
      },
    } as const
    expect(result.failed).toEqual({
      revision: 2,
      contexts: [expectedContext],
    })
    expect(result.current).toEqual(result.failed)
    expect(result.evidence).toBe("setup\ncleanup\n")
  } finally {
    await rm(contextsDirectory, { recursive: true, force: true })
  }
})

test("a labelled run names the work that stopped in front of the reason it gave", async () => {
  const contextsDirectory = await mkdtemp(join(tmpdir(), "tend-contexts-"))

  try {
    await writeRawContext(
      contextsDirectory,
      "workers",
      [
        `import { Effect } from "effect"`,
        `import { defineContext } from "tend"`,
        "export default defineContext({",
        `  id: "workers", title: "Workers",`,
        "  setup: (toolkit) => toolkit.run(",
        "    Effect.fail(new Error(\"rate limited\")).pipe(",
        "      Effect.delay(\"50 millis\"),",
        "    ),",
        `    { label: "poll pull requests" },`,
        "  ),",
        "})",
      ].join("\n"),
    )

    const failed = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const runtime = yield* startTendRuntime({
            contextsDirectory,
            stateRoot: join(contextsDirectory, "state-root"),
          })
          const initial = yield* nextSnapshotAfter(runtime, -1)
          return yield* nextSnapshotAfter(runtime, initial.revision)
        }),
      ),
    )

    // The sentence a person can act on: which of the context's jobs died, and
    // what it said on the way out. A context with one `run` can skip the
    // label; a context with three finds out why it wanted them here.
    expect(failed.contexts[0]?.issue).toEqual({
      code: "context-runtime-failed",
      message: "Context behavior stopped unexpectedly.",
      detail: "poll pull requests: rate limited",
    })
  } finally {
    await rm(contextsDirectory, { recursive: true, force: true })
  }
})

test("a defect with a stack behind it still renders as one bounded line", async () => {
  const contextsDirectory = await mkdtemp(join(tmpdir(), "tend-contexts-"))
  const spew = "x".repeat(400)

  try {
    await writeRawContext(
      contextsDirectory,
      "workers",
      [
        `import { Effect } from "effect"`,
        `import { defineContext } from "tend"`,
        "export default defineContext({",
        `  id: "workers", title: "Workers",`,
        "  setup: (toolkit) => toolkit.run(",
        `    Effect.die(new Error(${JSON.stringify(`gh exited 1: ${spew}\n  at poll\n  at tick`)})).pipe(`,
        "      Effect.delay(\"50 millis\"),",
        "    ),",
        `    { label: "snapshot the fleet" },`,
        "  ),",
        "})",
      ].join("\n"),
    )

    const failed = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const runtime = yield* startTendRuntime({
            contextsDirectory,
            stateRoot: join(contextsDirectory, "state-root"),
          })
          const initial = yield* nextSnapshotAfter(runtime, -1)
          return yield* nextSnapshotAfter(runtime, initial.revision)
        }),
      ),
    )

    const detail = failed.contexts[0]?.issue?.detail
    // The region gives an issue one line. A stack trace pushed through it
    // would be a paragraph of machinery where a sentence belongs — and a
    // detail the wire refuses renders as nothing at all, taking the label
    // with it, so the clamp is what keeps the label on screen.
    expect(detail).toBe(`snapshot the fleet: gh exited 1: ${spew}`.slice(0, 240))
    expect(detail).not.toContain("\n")
    expect(detail).not.toContain("at poll")
    expect(detail!.length).toBe(240)
  } finally {
    await rm(contextsDirectory, { recursive: true, force: true })
  }
})

test("a bundled context can reach supervisedLoop, and the region says what it gave up on", async () => {
  const contextsDirectory = await mkdtemp(join(tmpdir(), "tend-contexts-"))

  try {
    await writeRawContext(
      contextsDirectory,
      "workers",
      [
        `import { Effect } from "effect"`,
        `import { defineContext, supervisedLoop } from "tend"`,
        "export default defineContext({",
        `  id: "workers", title: "Workers",`,
        "  setup: (toolkit) => toolkit.run(",
        "    supervisedLoop(",
        `      Effect.fail(new Error("gh auth token expired")),`,
        `      { interval: "10 millis", giveUpAfter: 2 },`,
        "    ),",
        `    { label: "poll pull requests" },`,
        "  ),",
        "})",
      ].join("\n"),
    )

    const failed = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const runtime = yield* startTendRuntime({
            contextsDirectory,
            stateRoot: join(contextsDirectory, "state-root"),
          })
          const initial = yield* nextSnapshotAfter(runtime, -1)
          return yield* nextSnapshotAfter(runtime, initial.revision)
        }),
      ),
    )

    // The whole rail in one context file: `supervisedLoop` survived the
    // bundler (the injection list is `Object.keys` of the surface, so a value
    // export is all it took), rode out one failure, gave up on the second, and
    // failed the run — which is the only way core ever gets to say anything.
    // A `catchAll(() => Effect.void)` in the same place produces a context
    // that looks perfectly healthy and does nothing at all.
    expect(failed.contexts[0]?.issue).toEqual({
      code: "context-runtime-failed",
      message: "Context behavior stopped unexpectedly.",
      detail: "poll pull requests: gh auth token expired",
    })
  } finally {
    await rm(contextsDirectory, { recursive: true, force: true })
  }
})

test("a label the region could never render is refused at setup, not at the failure", async () => {
  const contextsDirectory = await mkdtemp(join(tmpdir(), "tend-contexts-"))

  try {
    await writeRawContext(
      contextsDirectory,
      "workers",
      [
        `import { Effect } from "effect"`,
        `import { defineContext } from "tend"`,
        "export default defineContext({",
        `  id: "workers", title: "Workers",`,
        "  setup: (toolkit) => toolkit.run(",
        "    Effect.never,",
        `    { label: "poll\\npull requests" },`,
        "  ),",
        "})",
      ].join("\n"),
    )

    const snapshot = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const runtime = yield* startTendRuntime({
            contextsDirectory,
            stateRoot: join(contextsDirectory, "state-root"),
          })
          return yield* nextSnapshotMatching(
            runtime,
            (next) => next.contexts[0]?.issue !== undefined,
          )
        }),
      ),
    )

    // A label is a literal in the context file, so a bad one is wrong on every
    // run and never on any input. The author hears about it when the context
    // activates rather than the first time the work happens to die — which,
    // for a watcher, could be next Tuesday.
    expect(snapshot.contexts[0]).toMatchObject({
      id: "workers",
      availability: "unavailable",
      issue: { code: "context-reload-failed" },
    })
  } finally {
    await rm(contextsDirectory, { recursive: true, force: true })
  }
})

test("a recovering context can clean up its session while activating", async () => {
  const root = await mkdtemp(join(tmpdir(), "tend-context-recovery-cleanup-"))
  const contextsDirectory = join(root, "contexts")
  const registryPath = join(root, "sessions.json")
  const cleanupEvidence = join(root, "cleanup.log")
  const store = makeJsonSessionRegistryStore(registryPath)
  const live = new Set(["tend-worker-1"])

  try {
    await mkdir(contextsDirectory)
    await Effect.runPromise(
      store.replace({
        version: 1,
        sessions: [
          {
            id: "worker-1",
            zellijSessionId: "tend-worker-1",
            contextId: "workers",
            archived: false,
            cleanupContextId: "workers",
          },
        ],
      }),
    )
    await writeRawContext(
      contextsDirectory,
      "workers",
      [
        `import { Effect } from "effect"`,
        `import { defineContext } from "tend"`,
        `export default defineContext({`,
        `  id: "workers", title: "Workers failed",`,
        `  onSessionCleanup: () => Effect.void,`,
        `  setup: (toolkit) => toolkit.run(`,
        `    Effect.fail(new Error("runtime failure")).pipe(Effect.delay("100 millis")),`,
        `  ),`,
        `})`,
      ].join("\n"),
    )

    const recovered = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const runtime = yield* startTendRuntime({
            stateRoot: join(contextsDirectory, "state-root"),
            contextsDirectory,
            sessions: {
              generateId: () => "unused",
              store,
              transport: {
                close: (zellijSessionId) =>
                  Effect.sync(() => {
                    live.delete(zellijSessionId)
                  }),
                create: () => Effect.die("not used"),
                list: Effect.sync(() => new Set(live)),
              },
            },
          })
          yield* nextSnapshotMatching(
            runtime,
            (snapshot) =>
              snapshot.contexts[0]?.issue?.code ===
              "context-runtime-failed",
          )
          const recovery = yield* nextSnapshotMatching(
            runtime,
            (snapshot) =>
              snapshot.contexts[0]?.title === "Workers recovered" &&
              snapshot.contexts[0]?.availability === "active" &&
              snapshot.contexts[0]?.sessions.length === 0,
          ).pipe(Effect.forkScoped)
          yield* Effect.promise(() =>
            replaceRawContext(
              contextsDirectory,
              "workers",
              [
                `import { appendFile } from "node:fs/promises"`,
                `import { Effect } from "effect"`,
                `import { defineContext } from "tend"`,
                `export default defineContext({`,
                `  id: "workers", title: "Workers recovered",`,
                `  onSessionCleanup: () => Effect.promise(() =>`,
                `    appendFile(${JSON.stringify(cleanupEvidence)}, "cleanup v2\\n"),`,
                `  ),`,
                `  setup: ({ sessions }) => sessions.archive({ sessionId: "worker-1" }).pipe(Effect.asVoid),`,
                `})`,
              ].join("\n"),
            ),
          )
          return yield* Fiber.join(recovery)
        }),
      ),
    )

    expect(recovered.contexts[0]).toMatchObject({
      id: "workers",
      title: "Workers recovered",
      availability: "active",
      sessions: [],
    })
    expect(await readFile(cleanupEvidence, "utf8")).toBe("cleanup v2\n")
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test("a runtime-failed context is unavailable while a duplicate conflict remains", async () => {
  const contextsDirectory = await mkdtemp(join(tmpdir(), "tend-contexts-"))

  try {
    await writeRawContext(
      contextsDirectory,
      "workers",
      [
        `import { Effect } from "effect"`,
        `import { defineContext } from "tend"`,
        "export default defineContext({",
        `  id: "workers", title: "Workers",`,
        "  setup: (toolkit) => toolkit.run(",
        "    Effect.fail(new Error(\"the worker queue is unreachable\")).pipe(",
        "      Effect.delay(\"300 millis\"),",
        "    ),",
        "  ),",
        "})",
      ].join("\n"),
    )

    const snapshot = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const runtime = yield* startTendRuntime({ contextsDirectory, stateRoot: join(contextsDirectory, "state-root") })
          const active = yield* nextSnapshotAfter(runtime, -1)
          const conflictSnapshot = yield* nextSnapshotAfter(
            runtime,
            active.revision,
          ).pipe(Effect.forkScoped)
          yield* Effect.promise(() =>
            writeContext(contextsDirectory, "duplicate-workers", {
              id: "workers",
              title: "Duplicate Workers",
            }),
          )
          const conflict = yield* conflictSnapshot

          return yield* nextSnapshotMatching(
            runtime,
            (next) =>
              next.revision > conflict.revision &&
              next.contexts[0]?.availability === "unavailable",
          )
        }),
      ),
    )

    expect(snapshot.contexts).toEqual([
      {
        id: "workers",
        title: "Workers",
        availability: "unavailable",
        sessions: [],
        issue: {
          code: "duplicate-context-id",
          message: "Multiple contexts declare the same identity.",
        },
      },
    ])
  } finally {
    await rm(contextsDirectory, { recursive: true, force: true })
  }
})

test("editing context support code hot-reloads the context", async () => {
  const contextsDirectory = await mkdtemp(join(tmpdir(), "tend-contexts-"))
  const contextDirectory = join(contextsDirectory, "workers")

  try {
    await mkdir(contextDirectory)
    await writeFile(
      join(contextDirectory, "title.ts"),
      `export const title = "Workers v1"`,
    )
    await writeFile(
      join(contextDirectory, "tend.context.ts"),
      [
        `import { defineContext } from "tend"`,
        `import { title } from "./title"`,
        `export default defineContext({ id: "workers", title })`,
      ].join("\n"),
    )

    const snapshot = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const runtime = yield* startTendRuntime({ contextsDirectory, stateRoot: join(contextsDirectory, "state-root") })
          const initial = yield* nextSnapshotAfter(runtime, -1)
          const reloaded = yield* nextSnapshotAfter(
            runtime,
            initial.revision,
          ).pipe(Effect.forkScoped)

          yield* Effect.promise(() =>
            writeFile(
              join(contextDirectory, "title.ts"),
              `export const title = "Workers v2"`,
            ),
          )

          return yield* reloaded
        }),
      ),
    )

    expect(snapshot).toEqual({
      revision: 2,
      contexts: [
        {
          id: "workers",
          title: "Workers v2",
          availability: "active",
          sessions: [],
        },
      ],
    })
  } finally {
    await rm(contextsDirectory, { recursive: true, force: true })
  }
})

test("reloadInterval sets how often the contexts directory is re-read", async () => {
  const contextsDirectory = await mkdtemp(join(tmpdir(), "tend-contexts-"))

  try {
    await writeContext(contextsDirectory, "workers", {
      id: "workers",
      title: "Workers v1",
    })

    const titles = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const runtime = yield* startTendRuntime({
            stateRoot: join(contextsDirectory, "state-root"),
            contextsDirectory,
            // Far longer than this test runs. The first pass is eager, so the
            // context is here; nothing after it comes due before the assertion.
            reloadInterval: "10 minutes",
          })
          const initial = yield* nextSnapshotAfter(runtime, -1)
          // The repeating pass runs once before its first delay; let it land
          // so the edit below is unambiguously waiting on the interval.
          yield* Effect.sleep("100 millis")

          yield* Effect.promise(() =>
            replaceRawContext(
              contextsDirectory,
              "workers",
              [
                `import { defineContext } from "tend"`,
                `export default defineContext({ id: "workers", title: "Workers v2" })`,
              ].join("\n"),
            ),
          )

          // Long enough that the 50ms default would have caught the edit ten
          // times over, so a stale title is the interval being honoured.
          yield* Effect.sleep("600 millis")
          const later = yield* nextSnapshotAfter(runtime, -1)

          return [initial.contexts[0]?.title, later.contexts[0]?.title]
        }),
      ),
    )

    expect(titles).toEqual(["Workers v1", "Workers v1"])
  } finally {
    await rm(contextsDirectory, { recursive: true, force: true })
  }
})

test("an unresponsive cleanup cannot block context removal", async () => {
  const contextsDirectory = await mkdtemp(join(tmpdir(), "tend-contexts-"))
  const removedContextDirectory = `${contextsDirectory}-removed-workers`
  const lifecycleEvidence = join(contextsDirectory, "lifecycle.log")

  try {
    await writeRawContext(
      contextsDirectory,
      "workers",
      [
        `import { appendFile } from "node:fs/promises"`,
        `import { Effect } from "effect"`,
        `import { defineContext } from "tend"`,
        "export default defineContext({",
        `  id: "workers", title: "Workers",`,
        "  setup: () => Effect.succeed(() => Effect.gen(function* () {",
        `    yield* Effect.promise(() => appendFile(${JSON.stringify(lifecycleEvidence)}, "cleanup started\\n"))`,
        "    yield* Effect.never",
        "  })),",
        "})",
      ].join("\n"),
    )

    const result = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const runtime = yield* startTendRuntime({
            stateRoot: join(contextsDirectory, "state-root"),
            contextsDirectory,
            cleanupTimeout: "20 millis",
          })
          const initial = yield* nextSnapshotAfter(runtime, -1)
          const removedSnapshot = yield* nextSnapshotMatching(
            runtime,
            (snapshot) =>
              snapshot.revision > initial.revision &&
              snapshot.contexts.length === 0,
          ).pipe(Effect.forkScoped)

          yield* Effect.promise(() =>
            rename(
              join(contextsDirectory, "workers"),
              removedContextDirectory,
            ),
          )

          const removed = yield* removedSnapshot
          const evidence = yield* Effect.promise(() =>
            readFile(lifecycleEvidence, "utf8"),
          )
          return { removed, evidence }
        }),
      ),
    )

    expect(result.removed.contexts).toEqual([])
    expect(result.evidence).toBe("cleanup started\n")
  } finally {
    await rm(contextsDirectory, { recursive: true, force: true })
    await rm(removedContextDirectory, { recursive: true, force: true })
  }
})

test("an unresponsive scoped finalizer cannot block context removal", async () => {
  const contextsDirectory = await mkdtemp(join(tmpdir(), "tend-contexts-"))
  const removedContextDirectory = `${contextsDirectory}-removed-workers`

  try {
    await writeRawContext(
      contextsDirectory,
      "workers",
      [
        `import { Effect } from "effect"`,
        `import { defineContext } from "tend"`,
        "export default defineContext({",
        `  id: "workers", title: "Workers",`,
        "  setup: () => Effect.addFinalizer(() => Effect.never),",
        "})",
      ].join("\n"),
    )

    const snapshot = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const runtime = yield* startTendRuntime({
            stateRoot: join(contextsDirectory, "state-root"),
            contextsDirectory,
            cleanupTimeout: "20 millis",
          })
          const initial = yield* nextSnapshotAfter(runtime, -1)
          const removed = yield* nextSnapshotMatching(
            runtime,
            (next) =>
              next.revision > initial.revision &&
              next.contexts.length === 0,
          ).pipe(Effect.forkScoped)

          yield* Effect.promise(() =>
            rename(
              join(contextsDirectory, "workers"),
              removedContextDirectory,
            ),
          )

          return yield* removed
        }),
      ),
    )

    expect(snapshot.contexts).toEqual([])
  } finally {
    await rm(contextsDirectory, { recursive: true, force: true })
    await rm(removedContextDirectory, { recursive: true, force: true })
  }
})

test("a duplicate context identity preserves the active context and shows a conflict", async () => {
  const contextsDirectory = await mkdtemp(join(tmpdir(), "tend-contexts-"))

  try {
    const snapshot = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const runtime = yield* startTendRuntime({ contextsDirectory, stateRoot: join(contextsDirectory, "state-root") })
          const firstSnapshot = yield* nextSnapshotAfter(runtime, 0).pipe(
            Effect.forkScoped,
          )
          yield* Effect.promise(() =>
            writeContext(contextsDirectory, "workers", {
              id: "workers",
              title: "Workers",
            }),
          )
          const active = yield* firstSnapshot

          const conflictSnapshot = yield* nextSnapshotAfter(
            runtime,
            active.revision,
          ).pipe(Effect.forkScoped)
          yield* Effect.promise(() =>
            writeContext(contextsDirectory, "duplicate-workers", {
              id: "workers",
              title: "Not the active context",
            }),
          )

          return yield* conflictSnapshot
        }),
      ),
    )

    expect(snapshot).toEqual({
      revision: 2,
      contexts: [
        {
          id: "workers",
          title: "Workers",
          availability: "active",
          sessions: [],
          issue: {
            code: "duplicate-context-id",
            message: "Multiple contexts declare the same identity.",
          },
        },
      ],
    })
  } finally {
    await rm(contextsDirectory, { recursive: true, force: true })
  }
})

test("a broken edit after a context identity change preserves the new last-good context", async () => {
  const contextsDirectory = await mkdtemp(join(tmpdir(), "tend-contexts-"))

  try {
    const snapshot = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          yield* Effect.promise(() =>
            writeContext(contextsDirectory, "workers", {
              id: "workers",
              title: "Workers",
            }),
          )
          const runtime = yield* startTendRuntime({ contextsDirectory, stateRoot: join(contextsDirectory, "state-root") })
          const initial = yield* nextSnapshotAfter(runtime, -1)

          const identityChangedSnapshot = yield* nextSnapshotAfter(
            runtime,
            initial.revision,
          ).pipe(Effect.forkScoped)
          yield* Effect.promise(() =>
            replaceRawContext(
              contextsDirectory,
              "workers",
              [
                `import { defineContext } from "tend"`,
                `export default defineContext({ id: "reviewers", title: "Reviewers" })`,
              ].join("\n"),
            ),
          )
          const identityChanged = yield* identityChangedSnapshot

          const brokenSnapshot = yield* nextSnapshotAfter(
            runtime,
            identityChanged.revision,
          ).pipe(Effect.forkScoped)
          yield* Effect.promise(() =>
            replaceRawContext(
              contextsDirectory,
              "workers",
              "export default {",
            ),
          )

          return yield* brokenSnapshot
        }),
      ),
    )

    expect(snapshot.contexts).toEqual([
      {
        id: "reviewers",
        title: "Reviewers",
        availability: "active",
        sessions: [],
        issue: {
          code: "context-reload-failed",
          message: "The latest context version could not start.",
          /* The bundler's own sentence, riding beside the coded message
          rather than replacing it. It was built and dropped inside
          `loadContext` before this, which is why every improvement to it
          had been invisible. */
          detail:
          "context build failed: Expected identifier but found end of file",
        },
      },
    ])
  } finally {
    await rm(contextsDirectory, { recursive: true, force: true })
  }
})

test("repeated edits during a duplicate conflict activate only the latest candidate", async () => {
  // Hermetic on purpose: this is the one test that finds the runtime's build
  // directory by enumerating the temp directory, so it must not be sharing one.
  await withPrivateTmpdir(async () => {
  const contextsDirectory = await mkdtemp(join(tmpdir(), "tend-contexts-"))
  const lifecycleEvidence = join(contextsDirectory, "lifecycle.log")
  const existingBuildDirectories = await listContextBuildDirectories()

  try {
    await writeRawContext(
      contextsDirectory,
      "workers",
      lifecycleContextSource({
        id: "workers",
        title: "Workers v1",
        version: "v1",
        evidenceFile: lifecycleEvidence,
      }),
    )

    const result = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const runtime = yield* startTendRuntime({ contextsDirectory, stateRoot: join(contextsDirectory, "state-root") })
          const initial = yield* nextSnapshotAfter(runtime, -1)
          const buildDirectories = yield* Effect.promise(() =>
            listContextBuildDirectories(),
          )
          const buildDirectory = Array.from(buildDirectories).find(
            (directory) => !existingBuildDirectories.has(directory),
          )
          if (buildDirectory === undefined) {
            return yield* Effect.dieMessage(
              "runtime build directory was not created",
            )
          }

          const conflictSnapshot = yield* nextSnapshotAfter(
            runtime,
            initial.revision,
          ).pipe(Effect.forkScoped)
          yield* Effect.promise(() =>
            writeContext(contextsDirectory, "duplicate-workers", {
              id: "workers",
              title: "Duplicate Workers",
            }),
          )
          const conflict = yield* conflictSnapshot

          yield* Effect.promise(() =>
            replaceRawContext(
              contextsDirectory,
              "workers",
              lifecycleContextSource({
                id: "workers",
                title: "Workers v2",
                version: "v2",
                evidenceFile: lifecycleEvidence,
              }),
            ),
          )
          const artifactsAfterFirstEdit = yield* Effect.promise(() =>
            buildArtifactsSettlingAt(buildDirectory, 3),
          )
          yield* Effect.promise(() =>
            replaceRawContext(
              contextsDirectory,
              "workers",
              lifecycleContextSource({
                id: "workers",
                title: "Workers v3",
                version: "v3",
                evidenceFile: lifecycleEvidence,
              }),
            ),
          )
          const artifactsAfterSecondEdit = yield* Effect.promise(() =>
            buildArtifactsSettlingAt(buildDirectory, 3),
          )

          const recoveredSnapshot = yield* nextSnapshotAfter(
            runtime,
            conflict.revision,
          ).pipe(Effect.forkScoped)
          yield* Effect.promise(() =>
            rm(join(contextsDirectory, "duplicate-workers"), {
              recursive: true,
              force: true,
            }),
          )

          const recovered = yield* recoveredSnapshot
          const evidence = yield* Effect.promise(() =>
            readFile(lifecycleEvidence, "utf8"),
          )
          const artifactsAfterRecovery = yield* Effect.promise(() =>
            buildArtifactsSettlingAt(buildDirectory, 1),
          )
          return {
            artifactsAfterFirstEdit,
            artifactsAfterRecovery,
            artifactsAfterSecondEdit,
            buildDirectory,
            evidence,
            recovered,
          }
        }),
      ),
    )

    expect(result.recovered.contexts).toEqual([
      {
        id: "workers",
        title: "Workers v3",
        availability: "active",
        sessions: [],
      },
    ])
    expect(result.evidence).toBe(
      "setup v1\nsetup v3\ncleanup v1\n",
    )
    expect([
      result.artifactsAfterFirstEdit,
      result.artifactsAfterSecondEdit,
    ]).toEqual([3, 3])
    expect(result.artifactsAfterRecovery).toBe(1)
    expect(await directoryExists(result.buildDirectory)).toBe(false)
  } finally {
    await rm(contextsDirectory, { recursive: true, force: true })
  }
  })
})

test("a context renamed between the listing and the walk is not retired", async () => {
  // The straddle is two syscalls apart: `readdir` names the directories, and
  // each entry file is checked after. A rename in between leaves the listing
  // naming a directory that has gone and omitting the one that arrived, so the
  // sweep finds nothing and retires a context whose code never changed —
  // running the author's cleanup, and then their setup all over again.
  //
  // The rename is performed *inside* that window rather than by handing the
  // sweep a doctored listing. A listing that was never true is not the race;
  // one that was true when it was read is, and only the real shape lets the
  // confirming look see what it would really see.
  const contextsDirectory = await mkdtemp(join(tmpdir(), "tend-contexts-"))
  const lifecycleEvidence = join(contextsDirectory, "lifecycle.log")

  try {
    await writeRawContext(
      contextsDirectory,
      "workers",
      lifecycleContextSource({
        id: "workers",
        title: "Workers v1",
        version: "v1",
        evidenceFile: lifecycleEvidence,
      }),
    )

    let renameInsideTheWindow = false
    const onContextsListed = async () => {
      if (!renameInsideTheWindow) return
      renameInsideTheWindow = false
      await rename(
        join(contextsDirectory, "workers"),
        join(contextsDirectory, "renamed-workers"),
      )
    }

    const result = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const runtime = yield* startTendRuntime({
            stateRoot: join(contextsDirectory, "state-root"),
            contextsDirectory,
            onContextsListed,
          })
          yield* nextSnapshotAfter(runtime, -1)

          renameInsideTheWindow = true
          // Long enough for several sweeps at the default cadence, so a
          // retirement that was merely late still lands inside the window.
          yield* Effect.sleep("300 millis")
          const evidence = yield* Effect.promise(() =>
            readFile(lifecycleEvidence, "utf8"),
          )
          const settled = yield* nextSnapshotAfter(runtime, -1)
          return { evidence, settled }
        }),
      ),
    )

    // Set up once, and never torn down: the context moved, it did not go away.
    expect(result.evidence).toBe("setup v1\n")
    expect(result.settled.contexts.map((context) => context.title)).toEqual([
      "Workers v1",
    ])
  } finally {
    await rm(contextsDirectory, { recursive: true, force: true })
  }
})

test("a context whose entry file is deleted is still retired", async () => {
  // The other side of the confirming look, and the reason it re-lists rather
  // than simply believing a context is still there. A directory that is still
  // listed and has lost its entry file is genuinely gone: both readings agree,
  // and the context retires exactly as it did before. Rescuing that would
  // trade one silent wrong for another.
  const contextsDirectory = await mkdtemp(join(tmpdir(), "tend-contexts-"))
  const lifecycleEvidence = join(contextsDirectory, "lifecycle.log")

  try {
    await writeRawContext(
      contextsDirectory,
      "workers",
      lifecycleContextSource({
        id: "workers",
        title: "Workers v1",
        version: "v1",
        evidenceFile: lifecycleEvidence,
      }),
    )

    const evidence = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const runtime = yield* startTendRuntime({ contextsDirectory, stateRoot: join(contextsDirectory, "state-root") })
          const initial = yield* nextSnapshotAfter(runtime, -1)

          const removed = yield* nextSnapshotMatching(
            runtime,
            (snapshot) =>
              snapshot.revision > initial.revision &&
              snapshot.contexts.length === 0,
          ).pipe(Effect.forkScoped)
          yield* Effect.promise(() =>
            unlink(join(contextsDirectory, "workers", "tend.context.ts")),
          )
          yield* removed

          return yield* Effect.promise(() =>
            readFile(lifecycleEvidence, "utf8"),
          )
        }),
      ),
    )

    expect(evidence).toBe("setup v1\ncleanup v1\n")
  } finally {
    await rm(contextsDirectory, { recursive: true, force: true })
  }
})

test("moving an unchanged context preserves ownership through its next edit and removal", async () => {
  const contextsDirectory = await mkdtemp(join(tmpdir(), "tend-contexts-"))
  const removedContextDirectory = await mkdtemp(
    join(tmpdir(), "tend-removed-context-"),
  )
  const lifecycleEvidence = join(contextsDirectory, "lifecycle.log")

  try {
    await writeRawContext(
      contextsDirectory,
      "workers",
      lifecycleContextSource({
        id: "workers",
        title: "Workers v1",
        version: "v1",
        evidenceFile: lifecycleEvidence,
      }),
    )

    const result = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const runtime = yield* startTendRuntime({ contextsDirectory, stateRoot: join(contextsDirectory, "state-root") })
          const initial = yield* nextSnapshotAfter(runtime, -1)

          yield* Effect.promise(() =>
            rename(
              join(contextsDirectory, "workers"),
              join(contextsDirectory, "renamed-workers"),
            ),
          )
          yield* Effect.sleep("120 millis")
          const moved = yield* nextSnapshotMatching(
            runtime,
            (snapshot) =>
              snapshot.contexts[0]?.title === "Workers v1",
          )

          const editedSnapshot = yield* nextSnapshotAfter(
            runtime,
            moved.revision,
          ).pipe(Effect.forkScoped)
          yield* Effect.promise(() =>
            replaceRawContext(
              contextsDirectory,
              "renamed-workers",
              lifecycleContextSource({
                id: "workers",
                title: "Workers v2",
                version: "v2",
                evidenceFile: lifecycleEvidence,
              }),
            ),
          )
          const edited = yield* editedSnapshot

          const removedSnapshot = yield* nextSnapshotAfter(
            runtime,
            edited.revision,
          ).pipe(Effect.forkScoped)
          yield* Effect.promise(() =>
            rename(
              join(contextsDirectory, "renamed-workers"),
              join(removedContextDirectory, "renamed-workers"),
            ),
          )
          const removed = yield* removedSnapshot
          const evidence = yield* Effect.promise(() =>
            readFile(lifecycleEvidence, "utf8"),
          )
          return { edited, removed, evidence }
        }),
      ),
    )

    expect(result.edited.contexts).toEqual([
      {
        id: "workers",
        title: "Workers v2",
        availability: "active",
        sessions: [],
      },
    ])
    expect(result.removed.contexts).toEqual([])
    expect(result.evidence).toBe(
      "setup v1\nsetup v2\ncleanup v1\ncleanup v2\n",
    )
  } finally {
    await rm(contextsDirectory, { recursive: true, force: true })
    await rm(removedContextDirectory, { recursive: true, force: true })
  }
})

test("a broken never-active duplicate no longer pins the conflict", async () => {
  const contextsDirectory = await mkdtemp(join(tmpdir(), "tend-contexts-"))

  try {
    const snapshot = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const runtime = yield* startTendRuntime({ contextsDirectory, stateRoot: join(contextsDirectory, "state-root") })
          const activeSnapshot = yield* nextSnapshotAfter(runtime, 0).pipe(
            Effect.forkScoped,
          )
          yield* Effect.promise(() =>
            writeContext(contextsDirectory, "workers", {
              id: "workers",
              title: "Workers",
            }),
          )
          const active = yield* activeSnapshot

          const conflictSnapshot = yield* nextSnapshotAfter(
            runtime,
            active.revision,
          ).pipe(Effect.forkScoped)
          yield* Effect.promise(() =>
            writeContext(contextsDirectory, "duplicate-workers", {
              id: "workers",
              title: "Duplicate Workers",
            }),
          )
          const conflict = yield* conflictSnapshot

          const recoveredSnapshot = yield* nextSnapshotAfter(
            runtime,
            conflict.revision,
          ).pipe(Effect.forkScoped)
          yield* Effect.promise(() =>
            replaceRawContext(
              contextsDirectory,
              "duplicate-workers",
              "export default {",
            ),
          )

          return yield* recoveredSnapshot
        }),
      ),
    )

    expect(snapshot.contexts).toEqual([
      {
        id: "workers",
        title: "Workers",
        availability: "active",
        sessions: [],
      },
    ])
  } finally {
    await rm(contextsDirectory, { recursive: true, force: true })
  }
})

test("ambiguous contexts at cold start activate neither candidate", async () => {
  const contextsDirectory = await mkdtemp(join(tmpdir(), "tend-contexts-"))

  try {
    await writeContext(contextsDirectory, "first-workers", {
      id: "workers",
      title: "First Workers",
    })
    await writeContext(contextsDirectory, "second-workers", {
      id: "workers",
      title: "Second Workers",
    })

    const snapshot = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const runtime = yield* startTendRuntime({ contextsDirectory, stateRoot: join(contextsDirectory, "state-root") })
          return yield* nextSnapshotAfter(runtime, -1)
        }),
      ),
    )

    expect(snapshot).toEqual({
      revision: 1,
      contexts: [
        {
          id: "workers",
          title: "workers",
          availability: "unavailable",
          sessions: [],
          issue: {
            code: "duplicate-context-id",
            message: "Multiple contexts declare the same identity.",
          },
        },
      ],
    })
  } finally {
    await rm(contextsDirectory, { recursive: true, force: true })
  }
})

test("a .bak copy of a context leaves the original active", async () => {
  const contextsDirectory = await mkdtemp(join(tmpdir(), "tend-contexts-"))

  try {
    await writeContext(contextsDirectory, "workers", {
      id: "workers",
      title: "Workers",
    })
    await writeContext(contextsDirectory, "workers.bak-20260730", {
      id: "workers",
      title: "Workers",
    })

    const snapshot = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const runtime = yield* startTendRuntime({ contextsDirectory, stateRoot: join(contextsDirectory, "state-root") })
          return yield* nextSnapshotAfter(runtime, -1)
        }),
      ),
    )

    expect(snapshot.contexts).toEqual([
      {
        id: "workers",
        title: "Workers",
        availability: "active",
        sessions: [],
      },
    ])
  } finally {
    await rm(contextsDirectory, { recursive: true, force: true })
  }
})

test("a dot-directory in the contexts directory is never a context", async () => {
  const contextsDirectory = await mkdtemp(join(tmpdir(), "tend-contexts-"))

  try {
    await writeContext(contextsDirectory, "workers", {
      id: "workers",
      title: "Workers",
    })
    await writeContext(contextsDirectory, ".scratch", {
      id: "scratch",
      title: "Scratch",
    })

    const snapshot = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const runtime = yield* startTendRuntime({ contextsDirectory, stateRoot: join(contextsDirectory, "state-root") })
          return yield* nextSnapshotAfter(runtime, -1)
        }),
      ),
    )

    expect(snapshot.contexts).toEqual([
      {
        id: "workers",
        title: "Workers",
        availability: "active",
        sessions: [],
      },
    ])
  } finally {
    await rm(contextsDirectory, { recursive: true, force: true })
  }
})

test("a backup-looking name without .bak is still a real context", async () => {
  const contextsDirectory = await mkdtemp(join(tmpdir(), "tend-contexts-"))

  try {
    await writeContext(contextsDirectory, "workers", {
      id: "workers",
      title: "Workers",
    })
    await writeContext(contextsDirectory, "workers-backup", {
      id: "workers",
      title: "Workers Backup",
    })

    const snapshot = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const runtime = yield* startTendRuntime({ contextsDirectory, stateRoot: join(contextsDirectory, "state-root") })
          return yield* nextSnapshotAfter(runtime, -1)
        }),
      ),
    )

    expect(snapshot.contexts).toEqual([
      {
        id: "workers",
        title: "workers",
        availability: "unavailable",
        sessions: [],
        issue: {
          code: "duplicate-context-id",
          message: "Multiple contexts declare the same identity.",
        },
      },
    ])
  } finally {
    await rm(contextsDirectory, { recursive: true, force: true })
  }
})

test("cold ambiguity clears when one duplicate becomes invalid", async () => {
  const contextsDirectory = await mkdtemp(join(tmpdir(), "tend-contexts-"))

  try {
    await writeContext(contextsDirectory, "first-workers", {
      id: "workers",
      title: "First Workers",
    })
    await writeContext(contextsDirectory, "second-workers", {
      id: "workers",
      title: "Second Workers",
    })

    const snapshot = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const runtime = yield* startTendRuntime({ contextsDirectory, stateRoot: join(contextsDirectory, "state-root") })
          const conflict = yield* nextSnapshotAfter(runtime, -1)
          const recovered = yield* nextSnapshotAfter(
            runtime,
            conflict.revision,
          ).pipe(Effect.forkScoped)

          yield* Effect.promise(() =>
            replaceRawContext(
              contextsDirectory,
              "second-workers",
              "export default {",
            ),
          )

          return yield* recovered
        }),
      ),
    )

    expect(snapshot.contexts).toEqual([
      {
        id: "workers",
        title: "First Workers",
        availability: "active",
        sessions: [],
      },
    ])
  } finally {
    await rm(contextsDirectory, { recursive: true, force: true })
  }
})

test("context identities are case-sensitive", async () => {
  const contextsDirectory = await mkdtemp(join(tmpdir(), "tend-contexts-"))

  try {
    await writeContext(contextsDirectory, "upper-workers", {
      id: "Workers",
      title: "Upper Workers",
    })
    await writeContext(contextsDirectory, "lower-workers", {
      id: "workers",
      title: "Lower Workers",
    })

    const snapshot = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const runtime = yield* startTendRuntime({ contextsDirectory, stateRoot: join(contextsDirectory, "state-root") })
          return yield* nextSnapshotAfter(runtime, -1)
        }),
      ),
    )

    expect(new Set(snapshot.contexts.map(({ id }) => id))).toEqual(
      new Set(["Workers", "workers"]),
    )
    expect(snapshot.contexts.every(({ availability }) => availability === "active"))
      .toBe(true)
  } finally {
    await rm(contextsDirectory, { recursive: true, force: true })
  }
})

test("a context definition with excess properties is not activated", async () => {
  const contextsDirectory = await mkdtemp(join(tmpdir(), "tend-contexts-"))

  try {
    await writeRawContext(
      contextsDirectory,
      "invalid-workers",
      "export default { id: \"workers\", title: \"Workers\", hidden: true }",
    )

    const snapshot = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const runtime = yield* startTendRuntime({ contextsDirectory, stateRoot: join(contextsDirectory, "state-root") })
          return yield* nextSnapshotAfter(runtime, -1)
        }),
      ),
    )

    expect(snapshot).toEqual({ revision: 0, contexts: [] })
  } finally {
    await rm(contextsDirectory, { recursive: true, force: true })
  }
})

test("context identities and titles must be non-empty and trimmed", async () => {
  const contextsDirectory = await mkdtemp(join(tmpdir(), "tend-contexts-"))

  try {
    const invalidDefinitions = [
      { id: "", title: "Workers" },
      { id: " workers", title: "Workers" },
      { id: "workers ", title: "Workers" },
      { id: "workers", title: "" },
      { id: "workers", title: " Workers" },
      { id: "workers", title: "Workers " },
    ]
    for (const [index, definition] of invalidDefinitions.entries()) {
      await writeRawContext(
        contextsDirectory,
        `invalid-${index}`,
        `export default ${JSON.stringify(definition)}`,
      )
    }

    const snapshot = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const runtime = yield* startTendRuntime({ contextsDirectory, stateRoot: join(contextsDirectory, "state-root") })
          return yield* nextSnapshotAfter(runtime, -1)
        }),
      ),
    )

    expect(snapshot).toEqual({ revision: 0, contexts: [] })
  } finally {
    await rm(contextsDirectory, { recursive: true, force: true })
  }
})

test("a lost contexts directory makes retained regions safely unavailable until discovery resumes", async () => {
  const contextsDirectory = await mkdtemp(join(tmpdir(), "tend-contexts-"))
  const unavailableDirectory = `${contextsDirectory}-unavailable`
  const registryPath = `${contextsDirectory}-sessions.json`

  try {
    await writeContext(contextsDirectory, "workers", {
      id: "workers",
      title: "Workers",
    })

    const snapshot = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const runtime = yield* startTendRuntime({
            stateRoot: join(contextsDirectory, "state-root"),
            contextsDirectory,
            sessions: {
              generateId: () => "zellij-1",
              store: makeJsonSessionRegistryStore(registryPath),
              transport: {
                create: () => Effect.void,
                list: Effect.succeed(new Set<string>()),
              },
            },
          })
          yield* nextSnapshotAfter(runtime, -1)
          const createdSnapshot = yield* nextSnapshotMatching(
            runtime,
            (snapshot) => snapshot.contexts[0]?.sessions.length === 1,
          ).pipe(Effect.forkScoped)
          yield* runtime.toolkit.sessions.create({
            id: "session-1",
            contextId: "workers",
            launch: { executable: "codex", args: [] },
          })
          const created = yield* createdSnapshot

          const unavailableSnapshot = yield* nextSnapshotMatching(
            runtime,
            (snapshot) =>
              snapshot.revision > created.revision &&
              snapshot.contexts[0]?.issue?.code ===
                "context-discovery-failed",
          ).pipe(Effect.forkScoped)

          yield* Effect.promise(() =>
            rename(contextsDirectory, unavailableDirectory),
          )
          const unavailable = yield* unavailableSnapshot
          yield* Effect.promise(() =>
            rename(unavailableDirectory, contextsDirectory),
          )

          const recoveredSnapshot = yield* nextSnapshotMatching(
            runtime,
            (snapshot) =>
              snapshot.revision > unavailable.revision &&
              snapshot.contexts.some(({ id }) => id === "reviewers"),
          ).pipe(Effect.forkScoped)
          yield* Effect.promise(() =>
            writeContext(contextsDirectory, "reviewers", {
              id: "reviewers",
              title: "Reviewers",
            }),
          )

          return {
            recovered: yield* recoveredSnapshot,
            unavailable,
          }
        }),
      ),
    )

    expect(snapshot.unavailable.contexts).toEqual([
      {
        id: "workers",
        title: "Workers",
        availability: "unavailable",
        sessions: [
          {
            id: "session-1",
            attachmentId: "tend-zellij-1",
            lifecycle: "alive",
            revivable: true,
          },
        ],
        issue: {
          code: "context-discovery-failed",
          message: "The contexts directory could not be read.",
        },
      },
    ])
    expect(snapshot.recovered.revision).toBeGreaterThan(
      snapshot.unavailable.revision,
    )
    expect(snapshot.recovered.contexts).toEqual([
        {
          id: "reviewers",
          title: "Reviewers",
          availability: "active",
          sessions: [],
        },
        {
          id: "workers",
          title: "Workers",
          availability: "active",
          sessions: [
            {
              id: "session-1",
              attachmentId: "tend-zellij-1",
              lifecycle: "alive",
              revivable: true,
            },
          ],
        },
      ])
  } finally {
    await rm(contextsDirectory, { recursive: true, force: true })
    await rm(unavailableDirectory, { recursive: true, force: true })
    await rm(registryPath, { force: true })
  }
})

// ————— arrival: the door a context may put on its own region —————

const arrivalContextSource = ({
  id,
  title,
  evidenceFile,
  intake,
  refuse = false,
}: {
  readonly id: string
  readonly title: string
  readonly evidenceFile: string
  readonly intake?: readonly unknown[]
  readonly refuse?: boolean
}) =>
  [
    `import { appendFile } from "node:fs/promises"`,
    `import { Effect } from "effect"`,
    `import { defineContext } from "tend"`,
    "export default defineContext({",
    `  id: ${JSON.stringify(id)}, title: ${JSON.stringify(title)},`,
    ...(intake === undefined
      ? []
      : [
          `  setup: (toolkit) => toolkit.setIntake(${JSON.stringify(intake)}),`,
        ]),
    "  onSessionArrive: ({ sessionId, fromContextId, data }) =>",
    `    Effect.promise(() => appendFile(${JSON.stringify(evidenceFile)},`,
    "      JSON.stringify({ sessionId, fromContextId, data }) + \"\\n\"))",
    ...(refuse
      ? ["      .pipe(Effect.zipRight(Effect.fail(\"not today\"))),"]
      : ["    ,"]),
    "})",
  ].join("\n")

const readArrivals = async (evidenceFile: string): Promise<unknown[]> => {
  const contents = await readFile(evidenceFile, "utf8").catch(() => "")
  return contents
    .split("\n")
    .filter((line) => line.length > 0)
    .map((line) => JSON.parse(line) as unknown)
}

const intakeComponents = [
  {
    type: "canvas",
    properties: {
      elements: [
        { kind: "text", x: 8, y: 20, text: "which one should this watch?" },
      ],
    },
  },
  { type: "text-input", properties: { label: "subject", binding: "subject" } },
] as const

test("a context publishes the question it asks at its door on the snapshot", async () => {
  const contextsDirectory = await mkdtemp(join(tmpdir(), "tend-contexts-"))
  const evidenceFile = join(contextsDirectory, "arrivals.jsonl")

  try {
    await writeRawContext(
      contextsDirectory,
      "reviewers",
      arrivalContextSource({
        id: "reviewers",
        title: "Reviewers",
        evidenceFile,
        intake: intakeComponents,
      }),
    )

    const snapshot = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const runtime = yield* startTendRuntime({ contextsDirectory, stateRoot: join(contextsDirectory, "state-root") })
          return yield* nextSnapshotMatching(
            runtime,
            (candidate) =>
              candidate.contexts.some(
                (context) => context.intake !== undefined,
              ),
          )
        }),
      ),
    )

    // Inline, whole, and compiled by the board compiler: the drop gesture has
    // nowhere to hide a fetch.
    expect(snapshot.contexts[0]?.intake).toEqual({
      revision: 1,
      document: {
        version: 1,
        rootComponentId: "root",
        components: [
          { id: "root", type: "stack", children: ["c0", "c1"] },
          {
            id: "c0",
            type: "canvas",
            properties: {
              elements: [
                { kind: "text", x: 8, y: 20, text: "which one should this watch?" },
              ],
            },
          },
          {
            id: "c1",
            type: "text-input",
            properties: { label: "subject", binding: "subject" },
          },
        ],
        data: {},
      },
    })
  } finally {
    await rm(contextsDirectory, { recursive: true, force: true })
  }
})

test("an intake past its cap is refused whole and never reaches the snapshot", async () => {
  const contextsDirectory = await mkdtemp(join(tmpdir(), "tend-contexts-"))

  try {
    await writeRawContext(
      contextsDirectory,
      "reviewers",
      [
        `import { Effect } from "effect"`,
        `import { defineContext } from "tend"`,
        "export default defineContext({",
        `  id: "reviewers", title: "Reviewers",`,
        "  setup: (toolkit) => Effect.gen(function* () {",
        // 17 components: one past the sixteen a door may ask.
        "    const oversized = Array.from({ length: 17 }, (_, index) => ({",
        `      type: "checkbox", properties: { label: "line " + index, binding: "b" + index },`,
        "    }))",
        // Valid components, but their compiled text blows the 4 KB budget.
        `    const wordy = [{ type: "text-input", properties: { label: "y".repeat(5000), binding: "wordy" } }]`,
        "    globalThis.__tendIntakeRefused = []",
        "    for (const list of [oversized, wordy]) {",
        "      const refusal = yield* Effect.either(toolkit.setIntake(list))",
        "      globalThis.__tendIntakeRefused.push(",
        "        refusal._tag === \"Left\" ? String(refusal.left.message) : \"ACCEPTED\",",
        "      )",
        "    }",
        "  }),",
        "})",
      ].join("\n"),
    )

    const snapshot = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const runtime = yield* startTendRuntime({ contextsDirectory, stateRoot: join(contextsDirectory, "state-root") })
          return yield* nextSnapshotMatching(
            runtime,
            (candidate) => candidate.contexts.length === 1,
          )
        }),
      ),
    )

    expect(
      (globalThis as { __tendIntakeRefused?: string[] }).__tendIntakeRefused,
    ).toEqual([
      // The author reads the cap and the fix off the failed effect, the same
      // way the board compiler already reports a bad component.
      "context intake is invalid: A Tend component list carries at most 16 components.",
      "context intake is invalid: compiled to 5186 bytes, and at most 4096 ride the canvas snapshot. Shorten the text or drop a component.",
    ])
    // Refused whole: the context still runs, it simply asks nothing, and a
    // drop onto it moves the session the way it always did.
    expect(snapshot.contexts[0]?.intake).toBeUndefined()
  } finally {
    delete (globalThis as { __tendIntakeRefused?: string[] })
      .__tendIntakeRefused
    await rm(contextsDirectory, { recursive: true, force: true })
  }
})

/* This drives `toolkit.sessions.transfer` and nothing else, so it claims the
   programmatic rail and nothing else. The door's `POST /v1/sessions/transfer`
   has its own coverage in `daemon.test.ts` ("the transfer route carries a
   door's answers in and refuses an unbounded one") — both land on this same
   runtime call, which is why data on a programmatic transfer needs no special
   case, but "both rails" is a claim this body does not check. */
test("data on a programmatic transfer reaches the receiving context's arrival handler", async () => {
  const contextsDirectory = await mkdtemp(join(tmpdir(), "tend-contexts-"))
  const evidenceFile = join(contextsDirectory, "arrivals.jsonl")

  try {
    await writeContext(contextsDirectory, "workers", {
      id: "workers",
      title: "Workers",
    })
    await writeRawContext(
      contextsDirectory,
      "reviewers",
      arrivalContextSource({
        id: "reviewers",
        title: "Reviewers",
        evidenceFile,
        intake: intakeComponents,
      }),
    )

    const transferred = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const runtime = yield* startTendRuntime({
            stateRoot: join(contextsDirectory, "state-root"),
            contextsDirectory,
            sessions: {
              generateId: () => "zellij-1",
              store: makeJsonSessionRegistryStore(
                join(contextsDirectory, "session-registry.json"),
              ),
              transport: {
                create: () => Effect.void,
                list: Effect.succeed(new Set<string>()),
              },
            },
          })
          yield* nextSnapshotMatching(
            runtime,
            (snapshot) => snapshot.contexts.length === 2,
          )
          yield* runtime.toolkit.sessions.create({
            id: "session-1",
            contextId: "workers",
            launch: { executable: "codex", args: [] },
          })
          return yield* runtime.toolkit.sessions.transfer({
            sessionId: "session-1",
            toContextId: "reviewers",
            data: { subject: "the queue", urgent: true },
          })
        }),
      ),
    )

    expect(transferred.contextId).toBe("reviewers")
    expect(await readArrivals(evidenceFile)).toEqual([
      {
        sessionId: "session-1",
        fromContextId: "workers",
        data: { subject: "the queue", urgent: true },
      },
    ])
  } finally {
    await rm(contextsDirectory, { recursive: true, force: true })
  }
})

test("a programmatic arrival reaches the same hook with no answers at all", async () => {
  const contextsDirectory = await mkdtemp(join(tmpdir(), "tend-contexts-"))
  const evidenceFile = join(contextsDirectory, "arrivals.jsonl")

  try {
    await writeContext(contextsDirectory, "workers", {
      id: "workers",
      title: "Workers",
    })
    await writeRawContext(
      contextsDirectory,
      "reviewers",
      arrivalContextSource({
        id: "reviewers",
        title: "Reviewers",
        evidenceFile,
      }),
    )

    await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const runtime = yield* startTendRuntime({
            stateRoot: join(contextsDirectory, "state-root"),
            contextsDirectory,
            sessions: {
              generateId: () => "zellij-1",
              store: makeJsonSessionRegistryStore(
                join(contextsDirectory, "session-registry.json"),
              ),
              transport: {
                create: () => Effect.void,
                list: Effect.succeed(new Set<string>()),
              },
            },
          })
          yield* nextSnapshotMatching(
            runtime,
            (snapshot) => snapshot.contexts.length === 2,
          )
          yield* runtime.toolkit.sessions.create({
            id: "session-1",
            contextId: "workers",
            launch: { executable: "codex", args: [] },
          })
          yield* runtime.toolkit.sessions.transfer({
            sessionId: "session-1",
            toContextId: "reviewers",
          })
          // A session already home is not arriving: the hook stays quiet.
          yield* runtime.toolkit.sessions.transfer({
            sessionId: "session-1",
            toContextId: "reviewers",
          })
        }),
      ),
    )

    expect(await readArrivals(evidenceFile)).toEqual([
      { sessionId: "session-1", fromContextId: "workers" },
    ])
  } finally {
    await rm(contextsDirectory, { recursive: true, force: true })
  }
})

test("a context that refuses an arrival fails the move and leaves the session put", async () => {
  const contextsDirectory = await mkdtemp(join(tmpdir(), "tend-contexts-"))
  const registryPath = join(contextsDirectory, "session-registry.json")
  const evidenceFile = join(contextsDirectory, "arrivals.jsonl")

  try {
    await writeContext(contextsDirectory, "workers", {
      id: "workers",
      title: "Workers",
    })
    await writeRawContext(
      contextsDirectory,
      "reviewers",
      arrivalContextSource({
        id: "reviewers",
        title: "Reviewers",
        evidenceFile,
        refuse: true,
      }),
    )

    const result = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const runtime = yield* startTendRuntime({
            stateRoot: join(contextsDirectory, "state-root"),
            contextsDirectory,
            sessions: {
              generateId: () => "zellij-1",
              store: makeJsonSessionRegistryStore(registryPath),
              transport: {
                create: () => Effect.void,
                list: Effect.succeed(new Set<string>()),
              },
            },
          })
          yield* nextSnapshotMatching(
            runtime,
            (snapshot) => snapshot.contexts.length === 2,
          )
          yield* runtime.toolkit.sessions.create({
            id: "session-1",
            contextId: "workers",
            launch: { executable: "codex", args: [] },
          })
          const refusal = yield* Effect.either(
            runtime.toolkit.sessions.transfer({
              sessionId: "session-1",
              toContextId: "reviewers",
              data: { subject: "the queue" },
            }),
          )
          const inventory = yield* runtime.toolkit.sessions.inspect()
          return { refusal, inventory }
        }),
      ),
    )

    expect(result.refusal._tag).toBe("Left")
    expect(
      result.refusal._tag === "Left" ? result.refusal.left : undefined,
    ).toMatchObject({
      code: "session-arrival-refused",
      message: "The destination context refused this session.",
    })
    // Nothing moved: the hook runs before the registry commits, so a refusal
    // costs the user a visible failed move, not a session in limbo.
    expect(result.inventory.sessions[0]?.contextId).toBe("workers")
    expect(
      JSON.parse(await readFile(registryPath, "utf8")).sessions[0].contextId,
    ).toBe("workers")
  } finally {
    await rm(contextsDirectory, { recursive: true, force: true })
  }
})

test("a watcher re-declaring the same question does not move its revision", async () => {
  const contextsDirectory = await mkdtemp(join(tmpdir(), "tend-contexts-"))

  try {
    await writeRawContext(
      contextsDirectory,
      "reviewers",
      [
        `import { Effect } from "effect"`,
        `import { defineContext } from "tend"`,
        "export default defineContext({",
        `  id: "reviewers", title: "Reviewers",`,
        "  setup: (toolkit) => Effect.gen(function* () {",
        `    const asking = (options) => [`,
        `      { type: "canvas", properties: { elements: [`,
        `        { kind: "text", x: 8, y: 20, text: "which one?" },`,
        `      ] } },`,
        `      { type: "select", properties: { label: "subject", binding: "subject", options } },`,
        "    ]",
        // The proposal's own recommended pattern: a watcher that re-declares
        // its intake on every poll to keep the options fresh. Most polls find
        // the world unchanged.
        `    yield* toolkit.setIntake(asking(["one", "two"]))`,
        `    yield* toolkit.setIntake(asking(["one", "two"]))`,
        `    yield* toolkit.setIntake(asking(["one", "two"]))`,
        "    globalThis.__tendIntakeSettled = true",
        "  }),",
        "})",
      ].join("\n"),
    )

    const settled = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const runtime = yield* startTendRuntime({ contextsDirectory, stateRoot: join(contextsDirectory, "state-root") })
          return yield* nextSnapshotMatching(
            runtime,
            (candidate) =>
              candidate.contexts.some(
                (context) => context.intake !== undefined,
              ),
          )
        }),
      ),
    )

    expect(
      (globalThis as { __tendIntakeSettled?: boolean }).__tendIntakeSettled,
    ).toBe(true)
    // Three calls, one question. The revision is what invalidates an open
    // intake panel, so bumping it for an unchanged declaration would shut the
    // door on whoever is answering — every poll, having changed nothing.
    expect(settled.contexts[0]?.intake?.revision).toBe(1)
  } finally {
    delete (globalThis as { __tendIntakeSettled?: boolean })
      .__tendIntakeSettled
    await rm(contextsDirectory, { recursive: true, force: true })
  }
})

test("a genuinely different question does move the revision", async () => {
  const contextsDirectory = await mkdtemp(join(tmpdir(), "tend-contexts-"))

  try {
    await writeRawContext(
      contextsDirectory,
      "reviewers",
      [
        `import { Effect } from "effect"`,
        `import { defineContext } from "tend"`,
        "export default defineContext({",
        `  id: "reviewers", title: "Reviewers",`,
        "  setup: (toolkit) => Effect.gen(function* () {",
        `    const asking = (options) => [`,
        `      { type: "select", properties: { label: "subject", binding: "subject", options } },`,
        "    ]",
        `    yield* toolkit.setIntake(asking(["one"]))`,
        // The world moved: a new option appeared, so this is a new question.
        `    yield* toolkit.setIntake(asking(["one", "two"]))`,
        "  }),",
        "})",
      ].join("\n"),
    )

    const settled = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const runtime = yield* startTendRuntime({ contextsDirectory, stateRoot: join(contextsDirectory, "state-root") })
          return yield* nextSnapshotMatching(
            runtime,
            (candidate) =>
              candidate.contexts.some(
                (context) => context.intake !== undefined,
              ),
          )
        }),
      ),
    )

    expect(settled.contexts[0]?.intake?.revision).toBe(2)
    expect(
      settled.contexts[0]?.intake?.document.components.find(
        (component) => component.type === "select",
      )?.properties?.options,
    ).toEqual(["one", "two"])
  } finally {
    await rm(contextsDirectory, { recursive: true, force: true })
  }
})

const companionContextSource = (mode: "consult" | "dispatch") =>
  [
    `import { Effect, Schema } from "effect"`,
    `import { defineContext, defineContextCommand } from "tend"`,
    `let toolkit`,
    `const scribe = () =>`,
    `  toolkit.companion({`,
    `    id: "scribe",`,
    `    sessionId: "worker-1",`,
    `    basePrompt: "You keep the board for the session you accompany.",`,
    `    capabilities: ["board"],`,
    `  })`,
    `export default defineContext({`,
    `  id: "workers", title: "Workers",`,
    `  setup: (given) => Effect.sync(() => { toolkit = given }),`,
    `  commands: [defineContextCommand({`,
    `    id: "ask", description: "Ask the scribe to draw the board.",`,
    `    input: Schema.Struct({}),`,
    `    output: Schema.Struct({ drawn: Schema.String }),`,
    mode === "consult"
      ? `    run: () => scribe().consult("Draw the board.").pipe(Effect.map((reply) => ({ drawn: String(reply.value.drawn) }))),`
      : `    run: () => scribe().dispatch("Draw the board.").pipe(Effect.as({ drawn: "enqueued" })),`,
    `  })],`,
    `})`,
  ].join("\n")

const companionAnswer = (value: unknown): string =>
  `${JSON.stringify({
    type: "message_end",
    message: {
      role: "assistant",
      content: [{ type: "text", text: JSON.stringify(value) }],
    },
  })}\n`

/* The source above reaches its companion by stashing `setup`'s ContextToolkit in
   a module-level `let` and closing over it from the command. That is the
   workaround an author is forced into today, and it means the test above proves
   a closure works — not that a command's own toolkit does. This source uses the
   toolkit the invocation hands it, which is the doorway §7 exists to open. */
const commandToolkitCompanionSource = () =>
  [
    `import { Effect, Schema } from "effect"`,
    `import { defineContext, defineContextCommand } from "tend"`,
    `export default defineContext({`,
    `  id: "workers", title: "Workers",`,
    `  commands: [defineContextCommand({`,
    `    id: "ask", description: "Ask the scribe to draw the board.",`,
    `    input: Schema.Struct({}),`,
    `    output: Schema.Struct({ drawn: Schema.String }),`,
    `    run: ({ caller, toolkit }) =>`,
    `      toolkit.companion({`,
    `        id: "scribe",`,
    `        sessionId: caller.sessionId,`,
    `        basePrompt: "You keep the board for the session you accompany.",`,
    `        capabilities: ["board"],`,
    `      }).consult("Draw the board.").pipe(`,
    `        Effect.map((reply) => ({ drawn: String(reply.value.drawn) })),`,
    `      ),`,
    `  })],`,
    `})`,
  ].join("\n")

test("a context command reaches a companion through the toolkit it is handed", async () => {
  const root = await mkdtemp(join(tmpdir(), "tend-command-companion-"))
  const contextsDirectory = join(root, "contexts")
  const requests: Array<{ readonly cwd: string; readonly argv: readonly string[] }> = []

  try {
    await mkdir(contextsDirectory)
    await writeRawContext(
      contextsDirectory,
      "workers",
      commandToolkitCompanionSource(),
    )

    const drawn = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const runtime = yield* startTendRuntime({
            stateRoot: join(contextsDirectory, "state-root"),
            contextsDirectory,
            repositoryPath: root,
            companions: {
              runner: {
                run: (request) =>
                  Effect.sync(() => {
                    requests.push({ cwd: request.cwd, argv: request.argv })
                    return {
                      exitCode: 0,
                      stdout: companionAnswer({ drawn: "a plan" }),
                      stderr: "",
                    }
                  }),
              },
            },
            sessions: {
              generateId: () => "companion-zellij",
              store: makeJsonSessionRegistryStore(join(root, "sessions.json")),
              transport: {
                create: () => Effect.void,
                list: Effect.succeed(new Set()),
              },
            },
          })
          yield* nextSnapshotMatching(
            runtime,
            (snapshot) => snapshot.contexts.length === 1,
          )
          yield* runtime.toolkit.sessions.create({
            id: "worker-1",
            contextId: "workers",
            launch: { executable: "pi", args: [] },
          })
          return yield* runtime.invokeContextCommand({
            callerSessionId: "worker-1",
            contextId: "workers",
            commandId: "ask",
            input: {},
            invocationId: "invocation-1",
          })
        }),
      ),
    )

    expect(drawn).toMatchObject({ drawn: "a plan" })
    expect(requests).toHaveLength(1)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test("a context consults a companion beside one of its sessions", async () => {
  const root = await mkdtemp(join(tmpdir(), "tend-companion-runtime-"))
  const contextsDirectory = join(root, "contexts")
  const requests: Array<{ readonly cwd: string; readonly argv: readonly string[] }> = []

  try {
    await mkdir(contextsDirectory)
    await writeRawContext(
      contextsDirectory,
      "workers",
      companionContextSource("consult"),
    )

    const drawn = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const runtime = yield* startTendRuntime({
            stateRoot: join(contextsDirectory, "state-root"),
            contextsDirectory,
            repositoryPath: root,
            companions: {
              runner: {
                run: (request) =>
                  Effect.sync(() => {
                    requests.push({ cwd: request.cwd, argv: request.argv })
                    return {
                      exitCode: 0,
                      stdout: companionAnswer({ drawn: "a plan" }),
                      stderr: "",
                    }
                  }),
              },
            },
            sessions: {
              generateId: () => "companion-zellij",
              store: makeJsonSessionRegistryStore(join(root, "sessions.json")),
              transport: {
                create: () => Effect.void,
                list: Effect.succeed(new Set()),
              },
            },
          })
          yield* nextSnapshotMatching(
            runtime,
            (snapshot) => snapshot.contexts.length === 1,
          )
          yield* runtime.toolkit.sessions.create({
            id: "worker-1",
            contextId: "workers",
            launch: { executable: "pi", args: [] },
          })
          return yield* runtime.invokeContextCommand({
            callerSessionId: "worker-1",
            contextId: "workers",
            commandId: "ask",
            input: {},
            invocationId: "invocation-1",
          })
        }),
      ),
    )

    expect(drawn).toMatchObject({ drawn: "a plan" })
    expect(requests).toHaveLength(1)
    expect(requests[0]!.cwd).toBe(root)
    expect(requests[0]!.argv[0]).toBe("pi")
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test("a companion that cannot answer wears an issue on its session's card", async () => {
  const root = await mkdtemp(join(tmpdir(), "tend-companion-issue-"))
  const contextsDirectory = join(root, "contexts")
  let answering = false

  try {
    await mkdir(contextsDirectory)
    await writeRawContext(
      contextsDirectory,
      "workers",
      companionContextSource("dispatch"),
    )

    const observed = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const runtime = yield* startTendRuntime({
            stateRoot: join(contextsDirectory, "state-root"),
            contextsDirectory,
            repositoryPath: root,
            companions: {
              runner: {
                run: () =>
                  Effect.succeed(
                    answering
                      ? {
                          exitCode: 0,
                          stdout: companionAnswer({ drawn: "a plan" }),
                          stderr: "",
                        }
                      : { exitCode: 1, stdout: "", stderr: "pi is missing" },
                  ),
              },
            },
            sessions: {
              generateId: () => "companion-zellij",
              store: makeJsonSessionRegistryStore(join(root, "sessions.json")),
              transport: {
                create: () => Effect.void,
                list: Effect.succeed(new Set()),
              },
            },
          })
          yield* nextSnapshotMatching(
            runtime,
            (snapshot) => snapshot.contexts.length === 1,
          )
          yield* runtime.toolkit.sessions.create({
            id: "worker-1",
            contextId: "workers",
            launch: { executable: "pi", args: [] },
          })
          const ask = () =>
            runtime.invokeContextCommand({
              callerSessionId: "worker-1",
              contextId: "workers",
              commandId: "ask",
              input: {},
              invocationId: "invocation-1",
            })
          yield* ask()
          const failed = yield* nextSnapshotMatching(
            runtime,
            (snapshot) =>
              snapshot.contexts[0]?.sessions[0]?.issue !== undefined,
          )
          answering = true
          yield* ask()
          const cleared = yield* nextSnapshotMatching(
            runtime,
            (snapshot) =>
              snapshot.contexts[0]?.sessions[0]?.issue === undefined,
          )
          return {
            failed: failed.contexts[0]?.sessions[0]?.issue,
            cleared: cleared.contexts[0]?.sessions[0]?.issue,
          }
        }),
      ),
    )

    expect(observed.failed).toEqual({
      code: "companion-unavailable",
      message: "A companion agent could not answer.",
    })
    expect(observed.cleared).toBeUndefined()
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test("a missing transport keeps the issue line a failing companion would have taken", async () => {
  const root = await mkdtemp(join(tmpdir(), "tend-companion-precedence-"))
  const contextsDirectory = join(root, "contexts")
  let consults = 0

  try {
    await mkdir(contextsDirectory)
    await writeRawContext(
      contextsDirectory,
      "workers",
      companionContextSource("dispatch"),
    )

    const observed = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const runtime = yield* startTendRuntime({
            stateRoot: join(contextsDirectory, "state-root"),
            contextsDirectory,
            repositoryPath: root,
            companions: {
              runner: {
                run: () =>
                  Effect.sync(() => {
                    consults += 1
                    return {
                      exitCode: 1,
                      stdout: "",
                      stderr: "pi is missing",
                    }
                  }),
              },
            },
            sessions: {
              generateId: () => "companion-zellij",
              store: makeJsonSessionRegistryStore(join(root, "sessions.json")),
              transport: {
                create: () => Effect.void,
                // Zellij state is unavailable, so every session carries the
                // transport issue while the companion is failing underneath it.
                list: Effect.fail(new SessionTransportCloseError()),
              },
            },
          })
          yield* nextSnapshotMatching(
            runtime,
            (snapshot) => snapshot.contexts.length === 1,
          )
          yield* runtime.toolkit.sessions.create({
            id: "worker-1",
            contextId: "workers",
            launch: { executable: "pi", args: [] },
          })
          yield* runtime.invokeContextCommand({
            callerSessionId: "worker-1",
            contextId: "workers",
            commandId: "ask",
            input: {},
            invocationId: "invocation-1",
          })
          // Give the dispatched consult time to fail and report.
          yield* Effect.sleep("50 millis")
          const inventory = yield* runtime.toolkit.sessions.inspect()
          return inventory.sessions[0]?.issue
        }),
      ),
    )

    // Without this the test would pass on a consult that never ran.
    expect(consults).toBeGreaterThan(0)
    expect(observed).toEqual({
      code: "zellij-unavailable",
      message: "Zellij state is unavailable.",
    })
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test("a context definition factory receives stateDirectory rooted at the configured stateRoot", async () => {
  const root = await mkdtemp(join(tmpdir(), "tend-factory-environment-"))
  const contextsDirectory = join(root, "contexts")
  const stateRoot = join(root, "state")
  const evidenceFile = join(root, "environment-evidence.txt")

  try {
    await mkdir(contextsDirectory)
    await writeRawContext(
      contextsDirectory,
      "workers",
      [
        `import { writeFileSync } from "node:fs"`,
        `import { defineContext } from "tend"`,
        `export default defineContext((tend) => {`,
        `  writeFileSync(${JSON.stringify(evidenceFile)}, tend.stateDirectory("workers"))`,
        `  return { id: "workers", title: "Workers" }`,
        `})`,
      ].join("\n"),
    )
    const snapshot = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const runtime = yield* startTendRuntime({
            contextsDirectory,
            stateRoot,
          })
          return yield* nextSnapshotMatching(
            runtime,
            (snapshot) =>
              snapshot.contexts[0]?.availability === "active",
          )
        }),
      ),
    )

    expect(snapshot.contexts[0]).toMatchObject({
      id: "workers",
      title: "Workers",
      availability: "active",
    })
    // The factory saw the runtime's root, not a homedir default: the path it
    // was handed is the configured temp root plus the one name it asked for.
    expect(await readFile(evidenceFile, "utf8")).toBe(
      join(stateRoot, "workers"),
    )
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test("a context definition factory that throws is a discovery failure, not a crash", async () => {
  const root = await mkdtemp(join(tmpdir(), "tend-factory-throws-"))
  const contextsDirectory = join(root, "contexts")

  try {
    await mkdir(contextsDirectory)
    await writeRawContext(
      contextsDirectory,
      "workers",
      [
        `import { defineContext } from "tend"`,
        `export default defineContext(() => ({ id: "workers", title: "Workers" }))`,
      ].join("\n"),
    )
    const result = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const runtime = yield* startTendRuntime({
            contextsDirectory,
            stateRoot: join(root, "state"),
          })
          yield* nextSnapshotMatching(
            runtime,
            (snapshot) =>
              snapshot.contexts[0]?.availability === "active",
          )
          yield* Effect.promise(() =>
            replaceRawContext(
              contextsDirectory,
              "workers",
              [
                `import { defineContext } from "tend"`,
                `export default defineContext(() => {`,
                `  throw new Error("the workers state is unreachable")`,
                `})`,
              ].join("\n"),
            ),
          )
          const failed = yield* nextSnapshotMatching(
            runtime,
            (snapshot) =>
              snapshot.contexts[0]?.issue?.code ===
              "context-reload-failed",
          )
          // The daemon is alive and still reloading: fixing the factory
          // recovers the context without any restart.
          const recoveredSnapshot = yield* nextSnapshotMatching(
            runtime,
            (snapshot) =>
              snapshot.contexts[0]?.title === "Workers v2" &&
              snapshot.contexts[0]?.issue === undefined,
          ).pipe(Effect.forkScoped)
          yield* Effect.promise(() =>
            replaceRawContext(
              contextsDirectory,
              "workers",
              [
                `import { defineContext } from "tend"`,
                `export default defineContext(() => ({ id: "workers", title: "Workers v2" }))`,
              ].join("\n"),
            ),
          )
          return { failed, recovered: yield* recoveredSnapshot }
        }),
      ),
    )

    expect(result.failed.contexts[0]).toMatchObject({
      id: "workers",
      availability: "active",
      issue: {
        code: "context-reload-failed",
        detail:
          "the context definition factory threw: the workers state is unreachable",
      },
    })
    expect(result.recovered.contexts[0]).toMatchObject({
      id: "workers",
      title: "Workers v2",
      availability: "active",
    })
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test("a factory returning a non-definition fails decode with the author-facing sentence", async () => {
  const root = await mkdtemp(join(tmpdir(), "tend-factory-garbage-"))
  const contextsDirectory = join(root, "contexts")

  try {
    await mkdir(contextsDirectory)
    await writeRawContext(
      contextsDirectory,
      "workers",
      [
        `import { defineContext } from "tend"`,
        `export default defineContext(() => ({ id: "workers", title: "Workers" }))`,
      ].join("\n"),
    )
    const failed = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const runtime = yield* startTendRuntime({
            contextsDirectory,
            stateRoot: join(root, "state"),
          })
          yield* nextSnapshotMatching(
            runtime,
            (snapshot) =>
              snapshot.contexts[0]?.availability === "active",
          )
          yield* Effect.promise(() =>
            replaceRawContext(
              contextsDirectory,
              "workers",
              // Not defineContext: the runtime must judge what actually came
              // back, not what the helper's types promised.
              `export default () => "not a definition"`,
            ),
          )
          return yield* nextSnapshotMatching(
            runtime,
            (snapshot) =>
              snapshot.contexts[0]?.issue?.code ===
              "context-reload-failed",
          )
        }),
      ),
    )

    expect(failed.contexts[0]).toMatchObject({
      id: "workers",
      availability: "active",
      issue: {
        code: "context-reload-failed",
        detail:
          "context definition is invalid: the context definition factory's return value is not a context definition",
      },
    })
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
