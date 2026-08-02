import { expect, test } from "bun:test"
import { Cause, Deferred, Effect, Exit, Fiber, Schema } from "effect"
import type { AgentCapabilityManager } from "./agent-bridge"
import {
  makeMemorySessionRegistryStore,
  SessionRegistryError,
  type SessionRegistryStore,
} from "./session-registry"
import { startSessionService } from "./session-service"
import {
  SessionAgentStatusSchema,
  SessionTransportCloseError,
  SessionTransportCreateError,
  SessionTransportInputError,
  type SessionLaunchResolver,
  type SessionProgramAdapter,
  type SessionCleanupHandler,
  type SessionTransport,
} from "./session"

test("agent-authored status is bounded trimmed single-line text", () => {
  const isAgentStatus = Schema.is(SessionAgentStatusSchema)

  expect(isAgentStatus("x".repeat(160))).toBe(true)
  for (const status of [
    "",
    " padded",
    "padded ",
    "first\nsecond",
    "first\u0085second",
    "first\u2028second",
    "x".repeat(161),
  ]) {
    expect(isAgentStatus(status)).toBe(false)
  }
})

const startService = ({
  generateId = () => "zellij-1",
  agentCapabilities,
  cleanupSession,
  defaultAdapterKey,
  isCleanupRequired,
  programAdapters,
  resolveLaunch,
  store = makeMemorySessionRegistryStore(),
  transport,
}: {
  readonly generateId?: () => string
  readonly agentCapabilities?: AgentCapabilityManager
  readonly cleanupSession?: SessionCleanupHandler
  readonly defaultAdapterKey?: string
  readonly isCleanupRequired?: (contextId: string) => boolean
  readonly programAdapters?: Readonly<Record<string, SessionProgramAdapter>>
  readonly resolveLaunch?: SessionLaunchResolver
  readonly store?: SessionRegistryStore
  readonly transport: SessionTransport
}) =>
  startSessionService({
    ...(agentCapabilities === undefined ? {} : { agentCapabilities }),
    archiveTimeout: "1 second",
    ...(cleanupSession === undefined ? {} : { cleanupSession }),
    ...(defaultAdapterKey === undefined ? {} : { defaultAdapterKey }),
    generateId,
    isContextActive: () => true,
    ...(isCleanupRequired === undefined ? {} : { isCleanupRequired }),
    ...(programAdapters === undefined ? {} : { programAdapters }),
    repositoryPath: "/configured/repository",
    ...(resolveLaunch === undefined ? {} : { resolveLaunch }),
    store,
    transport,
    transportTimeout: "1 second",
  })

test("archive routes through the persisted adapter and cleanup owner", async () => {
  const store = makeMemorySessionRegistryStore()
  await Effect.runPromise(
    store.replace({
      version: 1,
      sessions: [
        {
          id: "worker-1",
          zellijSessionId: "tend-worker-1",
          contextId: "reviewers",
          archived: false,
          adapterKey: "minimal",
          cleanupContextId: "workers",
        },
      ],
    }),
  )
  const events: string[] = []
  const adapter = (key: string): SessionProgramAdapter => ({
    close: ({ archiveOperationId }) =>
      Effect.sync(() => {
        events.push(`${key}:close:${archiveOperationId}`)
      }),
  })
  const service = await Effect.runPromise(
    startService({
      cleanupSession: ({ archiveOperationId, cleanupContextId }) =>
        Effect.sync(() => {
          events.push(`cleanup:${cleanupContextId}:${archiveOperationId}`)
        }),
      programAdapters: {
        minimal: adapter("minimal"),
        pi: adapter("pi"),
      },
      store,
      transport: {
        close: (zellijSessionId) =>
          Effect.sync(() => {
            events.push(`transport:close:${zellijSessionId}`)
          }),
        create: () => Effect.die("not used"),
        list: Effect.succeed(new Set(["tend-worker-1"])),
      },
    }),
  )

  const archived = await Effect.runPromise(
    service.archive({ sessionId: "worker-1" }),
  )

  expect(archived).toMatchObject({
    id: "worker-1",
    contextId: "reviewers",
    archived: true,
  })
  expect(events).toEqual([
    "minimal:close:archive-tend-worker-1",
    "transport:close:tend-worker-1",
    "cleanup:workers:archive-tend-worker-1",
  ])
  expect(await Effect.runPromise(store.load)).toEqual({
    version: 1,
    sessions: [
      {
        id: "worker-1",
        zellijSessionId: "tend-worker-1",
        contextId: "reviewers",
        archived: true,
        adapterKey: "minimal",
        cleanupContextId: "workers",
      },
    ],
  })
})

test("a configured default adapter durably migrates legacy sessions", async () => {
  const store = makeMemorySessionRegistryStore()
  await Effect.runPromise(
    store.replace({
      version: 1,
      sessions: [
        {
          id: "legacy-worker",
          zellijSessionId: "tend-legacy-worker",
          contextId: "workers",
          archived: false,
        },
      ],
    }),
  )

  await Effect.runPromise(
    startService({
      defaultAdapterKey: "pi",
      programAdapters: {
        pi: { close: () => Effect.void },
      },
      store,
      transport: {
        create: () => Effect.die("not used"),
        list: Effect.succeed(new Set(["tend-legacy-worker"])),
      },
    }),
  )

  expect(await Effect.runPromise(store.load)).toEqual({
    version: 1,
    sessions: [
      {
        id: "legacy-worker",
        zellijSessionId: "tend-legacy-worker",
        contextId: "workers",
        archived: false,
        adapterKey: "pi",
      },
    ],
  })

  const prototypeDefault = await Effect.runPromise(
    startService({
      defaultAdapterKey: "toString",
      programAdapters: {
        minimal: { close: () => Effect.void },
      },
      store: makeMemorySessionRegistryStore(),
      transport: {
        create: () => Effect.die("not used"),
        list: Effect.succeed(new Set()),
      },
    }).pipe(Effect.either),
  )
  expect(prototypeDefault).toMatchObject({
    _tag: "Left",
    left: { code: "session-preparation-failed" },
  })
})

test("cleanup resumes after restart without repeating exact adapter or transport close", async () => {
  const durableStore = makeMemorySessionRegistryStore()
  await Effect.runPromise(
    durableStore.replace({
      version: 1,
      sessions: [
        {
          id: "worker-1",
          zellijSessionId: "tend-worker-1",
          contextId: "reviewers",
          archived: false,
          adapterKey: "minimal",
          cleanupContextId: "workers",
        },
      ],
    }),
  )
  let failCleanupCheckpoint = true
  const store: SessionRegistryStore = {
    load: durableStore.load,
    replace: (registry) =>
      failCleanupCheckpoint &&
      registry.sessions[0]?.archivePhase === "cleanup-completed"
        ? Effect.fail(new SessionRegistryError())
        : durableStore.replace(registry),
  }
  const events: string[] = []
  const cleanupOperationIds: string[] = []
  const options = {
    cleanupSession: ({ archiveOperationId }: { archiveOperationId: string }) =>
      Effect.sync(() => {
        cleanupOperationIds.push(archiveOperationId)
        events.push("cleanup")
      }),
    programAdapters: {
      minimal: {
        close: () =>
          Effect.sync(() => {
            events.push("adapter-close")
          }),
      },
    },
    store,
    transport: {
      close: () =>
        Effect.sync(() => {
          events.push("transport-close")
        }),
      create: () => Effect.die("not used"),
      list: Effect.succeed(new Set(["tend-worker-1"])),
    },
  } satisfies Parameters<typeof startService>[0]

  const firstService = await Effect.runPromise(startService(options))
  const first = await Effect.runPromise(
    firstService.archive({ sessionId: "worker-1" }).pipe(Effect.either),
  )
  expect(first).toMatchObject({
    _tag: "Left",
    left: { code: "registry-unavailable" },
  })
  expect((await Effect.runPromise(durableStore.load)).sessions[0]).toMatchObject({
    archivePhase: "transport-closed",
  })
  expect(await Effect.runPromise(firstService.inspect())).toMatchObject({
    revision: 1,
    sessions: [{ id: "worker-1", lifecycle: "missing" }],
  })

  failCleanupCheckpoint = false
  const restarted = await Effect.runPromise(
    startService({
      ...options,
      transport: {
        ...options.transport,
        list: Effect.succeed(new Set()),
      },
    }),
  )
  await Effect.runPromise(restarted.archive({ sessionId: "worker-1" }))

  expect(events).toEqual([
    "adapter-close",
    "transport-close",
    "cleanup",
    "cleanup",
  ])
  expect(cleanupOperationIds).toEqual([
    "archive-tend-worker-1",
    "archive-tend-worker-1",
  ])
  expect((await Effect.runPromise(durableStore.load)).sessions[0]).toMatchObject({
    archived: true,
    adapterKey: "minimal",
    cleanupContextId: "workers",
  })
})

test("cleanup failure publishes transport removal exactly once", async () => {
  const store = makeMemorySessionRegistryStore()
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
  const service = await Effect.runPromise(
    startService({
      cleanupSession: () => Effect.fail(new Error("cleanup unavailable")),
      store,
      transport: {
        close: () => Effect.void,
        create: () => Effect.die("not used"),
        list: Effect.succeed(new Set(["tend-worker-1"])),
      },
    }),
  )

  expect(await Effect.runPromise(service.inspect())).toMatchObject({
    revision: 0,
    sessions: [{ id: "worker-1", lifecycle: "alive" }],
  })
  for (const expectedRevision of [1, 1]) {
    const result = await Effect.runPromise(
      service.archive({ sessionId: "worker-1" }).pipe(Effect.either),
    )
    expect(result).toMatchObject({
      _tag: "Left",
      left: { code: "session-cleanup-failed" },
    })
    expect(await Effect.runPromise(service.inspect())).toMatchObject({
      revision: expectedRevision,
      sessions: [{ id: "worker-1", lifecycle: "missing" }],
    })
  }
})

test("interrupted cleanup still publishes visible transport removal", async () => {
  const store = makeMemorySessionRegistryStore()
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
  const service = await Effect.runPromise(
    startService({
      cleanupSession: () => Effect.interrupt,
      store,
      transport: {
        close: () => Effect.void,
        create: () => Effect.die("not used"),
        list: Effect.succeed(new Set(["tend-worker-1"])),
      },
    }),
  )

  for (const expectedRevision of [1, 1]) {
    const exit = await Effect.runPromiseExit(
      service.archive({ sessionId: "worker-1" }),
    )
    expect(
      Exit.isFailure(exit) && Cause.isInterruptedOnly(exit.cause),
    ).toBe(true)
    expect(await Effect.runPromise(service.inspect())).toMatchObject({
      revision: expectedRevision,
      sessions: [{ id: "worker-1", lifecycle: "missing" }],
    })
  }
})

test("transfer preserves the original cleanup owner and adapter key", async () => {
  const store = makeMemorySessionRegistryStore()
  await Effect.runPromise(
    store.replace({
      version: 1,
      sessions: [
        {
          id: "worker-1",
          zellijSessionId: "tend-worker-1",
          contextId: "workers",
          archived: false,
          adapterKey: "minimal",
          cleanupContextId: "workers",
        },
      ],
    }),
  )
  const service = await Effect.runPromise(
    startService({
      store,
      transport: {
        create: () => Effect.die("not used"),
        list: Effect.succeed(new Set(["tend-worker-1"])),
      },
    }),
  )

  await Effect.runPromise(
    service.transfer({ sessionId: "worker-1", toContextId: "reviewers" }),
  )

  expect((await Effect.runPromise(store.load)).sessions[0]).toMatchObject({
    contextId: "reviewers",
    adapterKey: "minimal",
    cleanupContextId: "workers",
  })
})

test("unknown adapter keys fail before launch or archive side effects", async () => {
  const store = makeMemorySessionRegistryStore()
  let creates = 0
  let closes = 0
  let requestedAdapterKey = "missing"
  const service = await Effect.runPromise(
    startService({
      programAdapters: {
        minimal: { close: () => Effect.void },
      },
      resolveLaunch: ({ requestedLaunch }) =>
        Effect.succeed({
          ...requestedLaunch,
          adapterKey: requestedAdapterKey,
        }),
      store,
      transport: {
        close: () =>
          Effect.sync(() => {
            closes += 1
          }),
        create: () =>
          Effect.sync(() => {
            creates += 1
          }),
        list: Effect.succeed(new Set()),
      },
    }),
  )
  const create = await Effect.runPromise(
    service
      .create({
        id: "worker-1",
        contextId: "workers",
        launch: { executable: "missing", args: [] },
      })
      .pipe(Effect.either),
  )
  expect(create).toMatchObject({
    _tag: "Left",
    left: { code: "session-preparation-failed" },
  })
  expect(creates).toBe(0)
  expect((await Effect.runPromise(store.load)).sessions).toEqual([])

  requestedAdapterKey = "toString"
  const prototypeCreate = await Effect.runPromise(
    service
      .create({
        id: "worker-prototype",
        contextId: "workers",
        launch: { executable: "prototype", args: [] },
      })
      .pipe(Effect.either),
  )
  expect(prototypeCreate).toMatchObject({
    _tag: "Left",
    left: { code: "session-preparation-failed" },
  })
  expect(creates).toBe(0)
  expect((await Effect.runPromise(store.load)).sessions).toEqual([])

  await Effect.runPromise(
    store.replace({
      version: 1,
      sessions: [
        {
          id: "worker-2",
          zellijSessionId: "tend-worker-2",
          contextId: "workers",
          archived: false,
          adapterKey: "toString",
        },
      ],
    }),
  )
  const restarted = await Effect.runPromise(
    startService({
      programAdapters: {
        minimal: { close: () => Effect.void },
      },
      store,
      transport: {
        close: () =>
          Effect.sync(() => {
            closes += 1
          }),
        create: () => Effect.die("not used"),
        list: Effect.succeed(new Set(["tend-worker-2"])),
      },
    }),
  )
  const archive = await Effect.runPromise(
    restarted.archive({ sessionId: "worker-2" }).pipe(Effect.either),
  )
  expect(archive).toMatchObject({
    _tag: "Left",
    left: { code: "program-close-failed" },
  })
  expect(closes).toBe(0)
})

test("setDisplayName persists mutable metadata without changing session identity", async () => {
  const store = makeMemorySessionRegistryStore()
  await Effect.runPromise(
    store.replace({
      version: 1,
      sessions: [
        {
          id: "worker-1",
          zellijSessionId: "tend-private-transport-1",
          contextId: "workers",
          archived: false,
        },
      ],
    }),
  )
  const service = await Effect.runPromise(
    startService({
      store,
      transport: {
        create: () => Effect.die("not used"),
        list: Effect.succeed(new Set(["tend-private-transport-1"])),
      },
    }),
  )

  const renamed = await Effect.runPromise(
    service.setDisplayName({
      sessionId: "worker-1",
      displayName: "Refine session metadata",
    }),
  )
  const afterRename = await Effect.runPromise(service.inspect())

  expect(renamed).toMatchObject({
    id: "worker-1",
    attachmentId: "tend-private-transport-1",
    contextId: "workers",
    displayName: "Refine session metadata",
  })
  expect(afterRename.revision).toBe(1)
  expect(await Effect.runPromise(store.load)).toEqual({
    version: 1,
    sessions: [
      {
        id: "worker-1",
        zellijSessionId: "tend-private-transport-1",
        contextId: "workers",
        archived: false,
        displayName: "Refine session metadata",
      },
    ],
  })

  await Effect.runPromise(
    service.setDisplayName({
      sessionId: "worker-1",
      displayName: "Refine session metadata",
    }),
  )
  expect((await Effect.runPromise(service.inspect())).revision).toBe(1)

  const cleared = await Effect.runPromise(
    service.setDisplayName({ sessionId: "worker-1", displayName: null }),
  )
  expect(cleared.displayName).toBeUndefined()
  expect((await Effect.runPromise(service.inspect())).revision).toBe(2)
})

test("create accepts a display name at birth and persists it with the record", async () => {
  const store = makeMemorySessionRegistryStore()
  const service = await Effect.runPromise(
    startService({
      store,
      resolveLaunch: () =>
        Effect.succeed({ executable: "generic-harness", args: [] }),
      transport: {
        create: () => Effect.void,
        list: Effect.succeed(new Set()),
      },
    }),
  )

  const created = await Effect.runPromise(
    service.create({
      id: "worker-named",
      contextId: "workers",
      displayName: "Refit the billing job",
      launch: { executable: "requested", args: [] },
    }),
  )

  expect(created).toMatchObject({
    id: "worker-named",
    displayName: "Refit the billing job",
  })
  const stored = await Effect.runPromise(store.load)
  expect(stored?.sessions[0]).toMatchObject({
    id: "worker-named",
    displayName: "Refit the billing job",
  })
})

test("setDisplayName rejects unbounded or ambiguous labels before persistence", async () => {
  const store = makeMemorySessionRegistryStore()
  await Effect.runPromise(
    store.replace({
      version: 1,
      sessions: [
        {
          id: "worker-1",
          zellijSessionId: "tend-worker-1",
          contextId: "workers",
          archived: false,
        },
      ],
    }),
  )
  const service = await Effect.runPromise(
    startService({
      store,
      transport: {
        create: () => Effect.die("not used"),
        list: Effect.succeed(new Set(["tend-worker-1"])),
      },
    }),
  )

  for (const displayName of [
    "",
    " padded",
    "forged\nname",
    "x".repeat(81),
  ]) {
    const result = await Effect.runPromise(
      service
        .setDisplayName({ sessionId: "worker-1", displayName })
        .pipe(Effect.either),
    )
    expect(result).toMatchObject({
      _tag: "Left",
      left: { code: "invalid-session-input" },
    })
  }
  expect(await Effect.runPromise(store.load)).toEqual({
    version: 1,
    sessions: [
      {
        id: "worker-1",
        zellijSessionId: "tend-worker-1",
        contextId: "workers",
        archived: false,
      },
    ],
  })
})

test("sendInput targets one exact active session without exposing transport identity", async () => {
  const store = makeMemorySessionRegistryStore()
  await Effect.runPromise(
    store.replace({
      version: 1,
      sessions: [
        {
          id: "worker-1",
          zellijSessionId: "tend-private-transport-1",
          contextId: "workers",
          archived: false,
        },
      ],
    }),
  )
  const accepted: unknown[] = []
  const service = await Effect.runPromise(
    startService({
      store,
      transport: {
        create: () => Effect.die("not used"),
        list: Effect.succeed(new Set(["tend-private-transport-1"])),
        sendInput: (zellijSessionId, input) =>
          Effect.sync(() => {
            accepted.push({ zellijSessionId, input })
          }),
      },
    }),
  )

  const result = await Effect.runPromise(
    service.sendInput({
      sessionId: "worker-1",
      input: "Please review the latest change.",
    }),
  )

  expect(result).toBeUndefined()
  expect(accepted).toEqual([
    {
      zellijSessionId: "tend-private-transport-1",
      input: "Please review the latest change.",
    },
  ])
})

test("sendInput rejects empty, oversized, or control-bearing input before transport", async () => {
  const store = makeMemorySessionRegistryStore()
  await Effect.runPromise(
    store.replace({
      version: 1,
      sessions: [
        {
          id: "worker-1",
          zellijSessionId: "tend-worker-1",
          contextId: "workers",
          archived: false,
        },
      ],
    }),
  )
  let accepted = 0
  const service = await Effect.runPromise(
    startService({
      store,
      transport: {
        create: () => Effect.die("not used"),
        list: Effect.succeed(new Set(["tend-worker-1"])),
        sendInput: () =>
          Effect.sync(() => {
            accepted += 1
          }),
      },
    }),
  )
  const controls = [
    ...Array.from({ length: 32 }, (_, code) => String.fromCharCode(code)),
    String.fromCharCode(127),
  ]
  const invalidInputs = [
    "",
    "é".repeat(2_049),
    "before\u0085after",
    "before\u2028after",
    "before\u2029after",
    ...controls.map((control) => `before${control}after`),
  ]

  for (const input of invalidInputs) {
    const result = await Effect.runPromise(
      service
        .sendInput({ sessionId: "worker-1", input })
        .pipe(Effect.either),
    )
    expect(result).toMatchObject({
      _tag: "Left",
      left: {
        code: "invalid-session-input",
        message: "The session request is invalid.",
      },
    })
  }
  expect(accepted).toBe(0)
})

test("sendInput fails safely without retry unless the exact target is active", async () => {
  const cases = [
    { name: "unknown", requestedId: "other", archived: false, live: true, supported: true, transportFails: false },
    { name: "archived", requestedId: "worker-1", archived: true, live: true, supported: true, transportFails: false },
    { name: "missing", requestedId: "worker-1", archived: false, live: false, supported: true, transportFails: false },
    { name: "unsupported", requestedId: "worker-1", archived: false, live: true, supported: false, transportFails: false },
    { name: "rejected", requestedId: "worker-1", archived: false, live: true, supported: true, transportFails: true },
  ] as const

  for (const testCase of cases) {
    const store = makeMemorySessionRegistryStore()
    await Effect.runPromise(
      store.replace({
        version: 1,
        sessions: [
          {
            id: "worker-1",
            zellijSessionId: "tend-worker-1",
            contextId: "workers",
            archived: testCase.archived,
          },
        ],
      }),
    )
    let attempts = 0
    const transport: SessionTransport = {
      create: () => Effect.die("not used"),
      list: Effect.succeed(
        testCase.live ? new Set(["tend-worker-1"]) : new Set(),
      ),
      ...(testCase.supported
        ? {
            sendInput: () => {
              attempts += 1
              return testCase.transportFails
                ? Effect.fail(new SessionTransportInputError())
                : Effect.void
            },
          }
        : {}),
    }
    const service = await Effect.runPromise(
      startService({ store, transport }),
    )

    const result = await Effect.runPromise(
      service
        .sendInput({
          sessionId: testCase.requestedId,
          input: `case ${testCase.name}`,
        })
        .pipe(Effect.either),
    )

    expect(result).toMatchObject({
      _tag: "Left",
      left: {
        code: "program-input-failed",
        message: "The session program could not accept input.",
      },
    })
    expect(attempts).toBe(testCase.transportFails ? 1 : 0)
  }
})

test("sendInput holds session mutation serialization until transport acceptance finishes", async () => {
  const store = makeMemorySessionRegistryStore()
  await Effect.runPromise(
    store.replace({
      version: 1,
      sessions: [
        {
          id: "worker-1",
          zellijSessionId: "tend-worker-1",
          contextId: "workers",
          archived: false,
        },
      ],
    }),
  )
  const events: string[] = []

  await Effect.runPromise(
    Effect.gen(function* () {
      const started = yield* Deferred.make<void>()
      const release = yield* Deferred.make<void>()
      const service = yield* startService({
        store,
        transport: {
          close: () => Effect.sync(() => events.push("archive:close")),
          create: () => Effect.die("not used"),
          list: Effect.succeed(new Set(["tend-worker-1"])),
          sendInput: () =>
            Effect.sync(() => events.push("input:start")).pipe(
              Effect.zipRight(Deferred.succeed(started, undefined)),
              Effect.zipRight(Deferred.await(release)),
              Effect.zipRight(
                Effect.sync(() => events.push("input:accepted")),
              ),
              Effect.asVoid,
            ),
        },
      })
      const inputFiber = yield* Effect.fork(
        service.sendInput({ sessionId: "worker-1", input: "finish first" }),
      )
      yield* Deferred.await(started)
      const archiveFiber = yield* Effect.fork(
        service.archive({ sessionId: "worker-1" }),
      )
      yield* Effect.yieldNow()
      expect(events).toEqual(["input:start"])
      yield* Deferred.succeed(release, undefined)
      yield* Fiber.join(inputFiber)
      yield* Fiber.join(archiveFiber)
    }),
  )

  expect(events).toEqual([
    "input:start",
    "input:accepted",
    "archive:close",
  ])
})

test("agent capability identity is refreshed and applied after context launch preparation", async () => {
  const events: string[] = []
  const launches: unknown[] = []
  const agentCapabilities: AgentCapabilityManager = {
    refresh: (sessionIds) =>
      Effect.sync(() => {
        events.push(`refresh:${sessionIds.join(",")}`)
      }),
    prepare: (sessionId) =>
      Effect.sync(() => {
        events.push(`prepare:${sessionId}`)
        return {
          capabilityFilePath: `/private/capabilities/${sessionId}.json`,
        }
      }),
    revoke: (sessionId) =>
      Effect.sync(() => {
        events.push(`revoke:${sessionId}`)
      }),
    prepareCompanion: () => Effect.die("not used"),
    resolveCaller: () => Effect.die("not used"),
  }
  const service = await Effect.runPromise(
    startService({
      agentCapabilities,
      resolveLaunch: () =>
        Effect.succeed({
          executable: "generic-harness",
          args: [],
          env: {
            CONTEXT_VALUE: "kept",
            TEND_AGENT_CAPABILITY_FILE: "/forged/by-context",
          },
        }),
      transport: {
        create: (launch) =>
          Effect.sync(() => {
            events.push("transport")
            launches.push(launch)
          }),
        list: Effect.succeed(new Set()),
      },
    }),
  )

  await Effect.runPromise(
    service.create({
      id: "worker-1",
      contextId: "workers",
      launch: { executable: "requested", args: [] },
    }),
  )
  await Effect.runPromise(
    service.create({
      id: "worker-1",
      contextId: "workers",
      launch: { executable: "not-relaunched", args: [] },
    }),
  )

  expect(events).toEqual([
    "refresh:",
    "prepare:worker-1",
    "transport",
  ])
  expect(launches).toEqual([
    {
      zellijSessionId: "tend-zellij-1",
      args: ["generic-harness"],
      cwd: "/configured/repository",
      env: {
        CONTEXT_VALUE: "kept",
        TEND_AGENT_CAPABILITY_FILE:
          "/private/capabilities/worker-1.json",
      },
    },
  ])
})

/* Capability provisioning belongs to the machine that runs the program, and a
   capability this daemon mints only works on this daemon's machine: the file
   carries local permissions and the socket path inside it is a local path. A
   session whose launch names an execution target is provisioned by whatever
   daemon lives there — which, for a daemon home, is that home's own daemon, and
   for an ssh target is nobody.

   Minting one anyway is not merely wasted work: it registers a live token in
   `resolveCaller` for a program that can never present it, and it leaves the
   context's own forged value one transport layer away from travelling. */
test("a session that runs on another machine is issued no capability here", async () => {
  const events: string[] = []
  const launches: unknown[] = []
  const agentCapabilities: AgentCapabilityManager = {
    refresh: (sessionIds) =>
      Effect.sync(() => {
        events.push(`refresh:${sessionIds.join(",")}`)
      }),
    prepare: (sessionId) =>
      Effect.sync(() => {
        events.push(`prepare:${sessionId}`)
        return {
          capabilityFilePath: `/private/capabilities/${sessionId}.json`,
        }
      }),
    revoke: (sessionId) =>
      Effect.sync(() => {
        events.push(`revoke:${sessionId}`)
      }),
    prepareCompanion: () => Effect.die("not used"),
    resolveCaller: () => Effect.die("not used"),
  }
  const service = await Effect.runPromise(
    startService({
      agentCapabilities,
      resolveLaunch: () =>
        Effect.succeed({
          executable: "generic-harness",
          args: [],
          execution: {
            kind: "ssh" as const,
            host: "devbox",
            workingDirectory: "/home/brian/monorepo",
          },
          env: {
            CONTEXT_VALUE: "kept",
            TEND_AGENT_CAPABILITY_FILE: "/forged/by-context",
          },
        }),
      transport: {
        create: (launch) =>
          Effect.sync(() => {
            events.push("transport")
            launches.push(launch)
          }),
        list: Effect.succeed(new Set()),
      },
    }),
  )

  await Effect.runPromise(
    service.create({
      id: "worker-1",
      contextId: "workers",
      launch: { executable: "requested", args: [] },
    }),
  )

  expect(events).toEqual(["refresh:", "transport"])
  /* And the context's forged path does not ride along. The ssh transport strips
     this key too, but a value that survives only because the last layer removes
     it is one refactor away from being a credential a context wrote itself. */
  expect(launches).toEqual([
    {
      zellijSessionId: "tend-zellij-1",
      args: ["generic-harness"],
      cwd: "/configured/repository",
      execution: {
        kind: "ssh",
        host: "devbox",
        workingDirectory: "/home/brian/monorepo",
      },
      env: { CONTEXT_VALUE: "kept" },
    },
  ])
})

/* The mint site was not the only place that provisioned unconditionally.
   Startup refreshes every non-archived session's capability, which re-mints one
   for each — so a daemon restart put the phantom token back for every session
   living on another machine, and the fix at `create` would have looked correct
   while lasting exactly until the next restart.

   Excluding them also lets `refresh`'s own sweep delete the files, since a
   capability for a program on another machine is one nothing can ever use. */
test("startup refreshes capabilities only for sessions this daemon runs", async () => {
  const refreshed: string[][] = []
  const store = makeMemorySessionRegistryStore()
  await Effect.runPromise(
    store.replace({
      version: 1,
      sessions: [
        {
          id: "local-worker",
          zellijSessionId: "tend-local-worker",
          contextId: "workers",
          archived: false,
        },
        {
          id: "remote-medic",
          zellijSessionId: "tend-remote-medic",
          contextId: "medics",
          archived: false,
          execution: {
            kind: "ssh",
            host: "devbox",
            workingDirectory: "/home/brian/monorepo",
          },
        },
      ],
    }),
  )
  const agentCapabilities: AgentCapabilityManager = {
    refresh: (sessionIds) =>
      Effect.sync(() => {
        refreshed.push([...sessionIds])
      }),
    prepare: () => Effect.die("not used"),
    revoke: () => Effect.void,
    prepareCompanion: () => Effect.die("not used"),
    resolveCaller: () => Effect.die("not used"),
  }
  await Effect.runPromise(
    startService({
      agentCapabilities,
      store,
      transport: {
        create: () => Effect.die("not used"),
        list: Effect.succeed(new Set(["tend-local-worker", "tend-remote-medic"])),
      },
    }),
  )

  expect(refreshed).toEqual([["local-worker"]])
})

test("agent capabilities follow durable session restore and archive lifecycle", async () => {
  const events: string[] = []
  const store = makeMemorySessionRegistryStore()
  await Effect.runPromise(
    store.replace({
      version: 1,
      sessions: [
        {
          id: "archived-worker",
          zellijSessionId: "tend-archived-worker",
          contextId: "workers",
          archived: true,
        },
        {
          id: "active-reviewer",
          zellijSessionId: "tend-active-reviewer",
          contextId: "reviewers",
          archived: false,
        },
      ],
    }),
  )
  const agentCapabilities: AgentCapabilityManager = {
    refresh: (sessionIds) =>
      Effect.sync(() => {
        events.push(`refresh:${sessionIds.join(",")}`)
      }),
    prepare: (sessionId) =>
      Effect.sync(() => {
        events.push(`prepare:${sessionId}`)
        return {
          capabilityFilePath: `/private/capabilities/${sessionId}.json`,
        }
      }),
    revoke: (sessionId) =>
      Effect.sync(() => {
        events.push(`revoke:${sessionId}`)
      }),
    prepareCompanion: () => Effect.die("not used"),
    resolveCaller: () => Effect.die("not used"),
  }
  const service = await Effect.runPromise(
    startService({
      agentCapabilities,
      store,
      transport: {
        create: () => Effect.die("not used"),
        list: Effect.succeed(new Set()),
      },
    }),
  )

  await Effect.runPromise(
    service.restore({ sessionId: "archived-worker" }),
  )
  await Effect.runPromise(
    service.archive({ sessionId: "archived-worker" }),
  )

  expect(events).toEqual([
    "refresh:active-reviewer",
    "prepare:archived-worker",
    "revoke:archived-worker",
  ])
})

test("restore rejects a removed persisted adapter before capability or registry mutation", async () => {
  const durableStore = makeMemorySessionRegistryStore()
  const archived = {
    version: 1 as const,
    sessions: [
      {
        id: "archived-worker",
        zellijSessionId: "tend-archived-worker",
        contextId: "workers",
        archived: true,
        adapterKey: "removed-adapter",
      },
    ],
  }
  await Effect.runPromise(durableStore.replace(archived))
  let prepared = 0
  const service = await Effect.runPromise(
    startService({
      agentCapabilities: {
        refresh: () => Effect.void,
        prepare: () =>
          Effect.sync(() => {
            prepared += 1
            return { capabilityFilePath: "/must-not-exist" }
          }),
        revoke: () => Effect.die("must not revoke"),
        prepareCompanion: () => Effect.die("not used"),
        resolveCaller: () => Effect.die("not used"),
      },
      programAdapters: {
        minimal: { close: () => Effect.void },
      },
      store: {
        load: durableStore.load,
        replace: () => Effect.die("must not mutate registry"),
      },
      transport: {
        create: () => Effect.die("not used"),
        list: Effect.succeed(new Set()),
      },
    }),
  )

  const result = await Effect.runPromise(
    service
      .restore({ sessionId: "archived-worker" })
      .pipe(Effect.either),
  )

  expect(result).toMatchObject({
    _tag: "Left",
    left: { code: "session-preparation-failed" },
  })
  expect(prepared).toBe(0)
  expect(await Effect.runPromise(durableStore.load)).toEqual(archived)
})

test("a fresh session resolves and validates its launch before reservation and transport", async () => {
  const store = makeMemorySessionRegistryStore()
  const events: string[] = []
  const requests: unknown[] = []
  const launches: unknown[] = []
  const resolveLaunch: SessionLaunchResolver = (request) =>
    Effect.gen(function* () {
      requests.push(request)
      const registry = yield* store.load
      events.push(`resolve:${registry.sessions.length}`)
      return {
        executable: "generic-harness",
        args: ["--mode", "worker"],
        cwd: "/workspaces/random-worker",
        env: { HARNESS_CONFIG: "generic" },
      }
    })
  const transport: SessionTransport = {
    create: (launch) =>
      Effect.gen(function* () {
        launches.push(launch)
        const registry = yield* store.load.pipe(Effect.orDie)
        events.push(`transport:${registry.sessions.length}`)
      }),
    list: Effect.succeed(new Set()),
  }
  const service = await Effect.runPromise(
    startService({ resolveLaunch, store, transport }),
  )

  const first = await Effect.runPromise(
    service.create({
      id: "worker-1",
      contextId: "workers",
      launch: {
        executable: "requested-program",
        args: ["--requested"],
      },
    }),
  )
  const second = await Effect.runPromise(
    service.create({
      id: "worker-1",
      contextId: "workers",
      launch: { executable: "must-not-resolve", args: [] },
    }),
  )

  expect(first).toEqual(second)
  expect(requests).toEqual([
    {
      sessionId: "worker-1",
      contextId: "workers",
      repositoryPath: "/configured/repository",
      requestedLaunch: {
        executable: "requested-program",
        args: ["--requested"],
      },
    },
  ])
  expect(events).toEqual(["resolve:0", "transport:1"])
  expect(launches).toEqual([
    {
      zellijSessionId: "tend-zellij-1",
      args: ["generic-harness", "--mode", "worker"],
      cwd: "/workspaces/random-worker",
      env: { HARNESS_CONFIG: "generic" },
    },
  ])
})

test("a requested working directory must be absolute and reaches transport through the identity resolver", async () => {
  const launches: unknown[] = []
  const service = await Effect.runPromise(
    startService({
      transport: {
        create: (launch) =>
          Effect.sync(() => {
            launches.push(launch)
          }),
        list: Effect.succeed(new Set()),
      },
    }),
  )

  await Effect.runPromise(
    service.create({
      id: "worker-1",
      contextId: "workers",
      launch: {
        executable: "generic-harness",
        args: [],
        cwd: "/workspaces/random-worker",
      },
    }),
  )

  expect(launches).toEqual([
    {
      zellijSessionId: "tend-zellij-1",
      args: ["generic-harness"],
      cwd: "/workspaces/random-worker",
    },
  ])

  for (const cwd of [
    "relative/workspace",
    " /workspaces/worker",
    "/workspaces/worker\0hidden",
  ]) {
    const invalidStore = makeMemorySessionRegistryStore()
    let invalidLaunches = 0
    const invalidService = await Effect.runPromise(
      startService({
        store: invalidStore,
        transport: {
          create: () =>
            Effect.sync(() => {
              invalidLaunches += 1
            }),
          list: Effect.succeed(new Set()),
        },
      }),
    )
    const result = await Effect.runPromise(
      invalidService
        .create({
          id: "invalid-worker",
          contextId: "workers",
          launch: {
            executable: "generic-harness",
            args: [],
            cwd,
          },
        })
        .pipe(Effect.either),
    )

    expect(result).toMatchObject({
      _tag: "Left",
      left: { code: "invalid-session-input" },
    })
    expect((await Effect.runPromise(invalidStore.load)).sessions).toEqual([])
    expect(invalidLaunches).toBe(0)
  }
})

test("resolver throws, failures, and malformed launches fail before reservation or transport", async () => {
  const resolvers: readonly SessionLaunchResolver[] = [
    () => {
      throw new Error("private resolver throw")
    },
    () => Effect.fail(new Error("private resolver failure")),
    () =>
      Effect.succeed({
        executable: "generic-harness",
        args: [],
        cwd: "/workspaces/random-worker",
        privateExtra: true,
      } as never),
    () =>
      Effect.succeed({
        executable: "generic-harness",
        args: [],
        cwd: "relative/workspace",
      } as never),
  ]

  for (const resolveLaunch of resolvers) {
    const durableStore = makeMemorySessionRegistryStore()
    let replacements = 0
    let launches = 0
    const store: SessionRegistryStore = {
      load: durableStore.load,
      replace: (registry) =>
        Effect.sync(() => {
          replacements += 1
        }).pipe(Effect.zipRight(durableStore.replace(registry))),
    }
    const service = await Effect.runPromise(
      startService({
        resolveLaunch,
        store,
        transport: {
          create: () =>
            Effect.sync(() => {
              launches += 1
            }),
          list: Effect.succeed(new Set()),
        },
      }),
    )

    const result = await Effect.runPromise(
      service
        .create({
          id: "worker-1",
          contextId: "workers",
          launch: { executable: "requested-program", args: [] },
        })
        .pipe(Effect.either),
    )

    expect(result).toMatchObject({
      _tag: "Left",
      left: {
        _tag: "SessionOperationError",
        code: "session-preparation-failed",
        message: "The session could not be prepared.",
      },
    })
    expect((await Effect.runPromise(store.load)).sessions).toEqual([])
    expect({ launches, replacements }).toEqual({
      launches: 0,
      replacements: 0,
    })
  }
})

// ---------------------------------------------------------------------------
// Revive
//
// The one thing standing between a reboot and a dead end. What these hold is
// that reviving is the *same* session — same identity, same command — and that
// the two things which were never durable, the capability and the process, are
// the only things re-derived.
// ---------------------------------------------------------------------------

const REVIVE_LAUNCH = {
  executable: "codex",
  args: ["--model", "gpt-5.6-sol"],
  cwd: "/work/monorepo",
  env: { TEND_TEST: "enabled" },
} as const

const capabilityManagerRecording = (
  events: string[],
): AgentCapabilityManager => {
  // Every mint is a different file, so a test can tell a re-minted credential
  // from the one the session first ran with.
  let mints = 0
  return {
  prepare: (sessionId) =>
    Effect.sync(() => {
      mints += 1
      events.push(`prepare:${sessionId}`)
      return {
        capabilityFilePath: `/private/capabilities/${sessionId}.${mints}.json`,
      }
    }),
  refresh: (activeSessionIds) =>
    Effect.sync(() => {
      events.push(`refresh:${[...activeSessionIds].join(",")}`)
    }),
  revoke: (sessionId) =>
    Effect.sync(() => {
      events.push(`revoke:${sessionId}`)
    }),
  prepareCompanion: () => Effect.die("not used"),
  resolveCaller: () => Effect.die("not used"),
  }
}

/* The launch is the whole basis of revival, and the credential is the one part
   of it that must NOT be kept: it is minted per start and only means anything
   to the daemon that minted it. Persisting the environment a program actually
   ran with would write a stale capability path into the registry, and the
   session revived from it would carry a credential to a file that no longer
   exists — a failure that only shows up as an agent that cannot write back. */
test("creating a session records the resolved launch without the capability it ran with", async () => {
  const store = makeMemorySessionRegistryStore()
  const launches: unknown[] = []
  const service = await Effect.runPromise(
    startService({
      agentCapabilities: capabilityManagerRecording([]),
      resolveLaunch: () => Effect.succeed(REVIVE_LAUNCH),
      store,
      transport: {
        create: (launch) =>
          Effect.sync(() => {
            launches.push(launch)
          }),
        list: Effect.succeed(new Set<string>()),
      },
    }),
  )

  const created = await Effect.runPromise(
    service.create({ id: "session-1", contextId: "workers", launch: REVIVE_LAUNCH }),
  )

  expect(created.revivable).toBe(true)
  const registry = await Effect.runPromise(store.load)
  expect(registry.sessions[0]?.launch).toEqual({
    executable: "codex",
    args: ["--model", "gpt-5.6-sol"],
    cwd: "/work/monorepo",
    env: { TEND_TEST: "enabled" },
  })
  // What actually ran did carry the credential; what was written down did not.
  expect(launches[0]).toMatchObject({
    env: {
      TEND_TEST: "enabled",
      TEND_AGENT_CAPABILITY_FILE: "/private/capabilities/session-1.1.json",
    },
  })
})

test("reviving a missing session clears its corpse and runs the recorded launch again", async () => {
  const store = makeMemorySessionRegistryStore()
  const events: string[] = []
  const launches: unknown[] = []
  let live = new Set<string>()
  const service = await Effect.runPromise(
    startService({
      agentCapabilities: capabilityManagerRecording(events),
      resolveLaunch: () => Effect.succeed(REVIVE_LAUNCH),
      store,
      transport: {
        create: (launch) =>
          Effect.sync(() => {
            events.push(`create:${launch.zellijSessionId}`)
            launches.push(launch)
            live = new Set([...live, launch.zellijSessionId])
          }),
        list: Effect.sync(() => live),
        remove: (zellijSessionId) =>
          Effect.sync(() => {
            events.push(`remove:${zellijSessionId}`)
          }),
      },
    }),
  )

  const created = await Effect.runPromise(
    service.create({ id: "session-1", contextId: "workers", launch: REVIVE_LAUNCH }),
  )
  const durableBefore = await Effect.runPromise(store.load)
  // The program dies the way a reboot kills it: the transport stops listing it.
  live = new Set<string>()
  await Effect.runPromise(service.reconcile)
  const beforeRevive = await Effect.runPromise(service.inspect())
  expect(beforeRevive.sessions[0]).toMatchObject({
    lifecycle: "missing",
    revivable: true,
  })

  const revived = await Effect.runPromise(
    service.revive({ sessionId: "session-1" }),
  )

  expect(revived).toEqual({
    id: "session-1",
    attachmentId: created.attachmentId,
    contextId: "workers",
    archived: false,
    lifecycle: "alive",
    revivable: true,
  })
  // Corpse first, then the launch — in that order, or the create resurrects a
  // suspended pane instead of running anything.
  expect(events).toEqual([
    "refresh:",
    "prepare:session-1",
    "create:tend-zellij-1",
    "remove:tend-zellij-1",
    "prepare:session-1",
    "create:tend-zellij-1",
  ])
  // Same command, same directory, same identity — and a freshly minted
  // credential rather than the first one.
  expect(launches[1]).toEqual({
    zellijSessionId: created.attachmentId,
    args: ["codex", "--model", "gpt-5.6-sol"],
    cwd: "/work/monorepo",
    env: {
      TEND_TEST: "enabled",
      TEND_AGENT_CAPABILITY_FILE: "/private/capabilities/session-1.2.json",
    },
  })
  expect(
    (await Effect.runPromise(service.inspect())).revision,
  ).toBeGreaterThan(beforeRevive.revision)
  // Reviving writes nothing: same id, same attachment, same launch, so there
  // is nothing about the record left to change.
  expect(await Effect.runPromise(store.load)).toEqual(durableBefore)
})

test("reviving a session that is already running does nothing at all", async () => {
  const events: string[] = []
  let live = new Set<string>()
  const service = await Effect.runPromise(
    startService({
      resolveLaunch: () => Effect.succeed(REVIVE_LAUNCH),
      transport: {
        create: (launch) =>
          Effect.sync(() => {
            events.push(`create:${launch.zellijSessionId}`)
            live = new Set([...live, launch.zellijSessionId])
          }),
        list: Effect.sync(() => live),
        remove: (zellijSessionId) =>
          Effect.sync(() => {
            events.push(`remove:${zellijSessionId}`)
          }),
      },
    }),
  )
  await Effect.runPromise(
    service.create({ id: "session-1", contextId: "workers", launch: REVIVE_LAUNCH }),
  )
  const before = await Effect.runPromise(service.inspect())

  const revived = await Effect.runPromise(
    service.revive({ sessionId: "session-1" }),
  )

  expect(revived.lifecycle).toBe("alive")
  expect(events).toEqual(["create:tend-zellij-1"])
  expect((await Effect.runPromise(service.inspect())).revision).toBe(
    before.revision,
  )
})

test("a session with nothing to revive from says so, and never offers the button", async () => {
  const store = makeMemorySessionRegistryStore()
  await Effect.runPromise(
    store.replace({
      version: 1,
      sessions: [
        // Written before Tend kept launches.
        {
          id: "legacy-1",
          zellijSessionId: "tend-legacy-1",
          contextId: "workers",
          archived: false,
        },
        // Archived: its launch is still on the record, but it is put away.
        {
          id: "archived-1",
          zellijSessionId: "tend-archived-1",
          contextId: "workers",
          archived: true,
          launch: { executable: "codex", args: [] },
        },
      ],
    }),
  )
  const service = await Effect.runPromise(
    startService({
      store,
      transport: {
        create: () => Effect.die("nothing should start"),
        list: Effect.succeed(new Set<string>()),
        remove: () => Effect.die("nothing should be removed"),
      },
    }),
  )

  const inventory = await Effect.runPromise(service.inspect())
  for (const session of inventory.sessions) {
    expect(session.revivable).toBeUndefined()
  }

  for (const sessionId of ["legacy-1", "archived-1"]) {
    expect(
      await Effect.runPromise(
        service.revive({ sessionId }).pipe(Effect.either),
      ),
    ).toMatchObject({
      _tag: "Left",
      left: {
        _tag: "SessionOperationError",
        code: "session-revive-unavailable",
        message: "The session cannot be revived.",
      },
    })
  }

  expect(
    await Effect.runPromise(
      service.revive({ sessionId: "never-existed" }).pipe(Effect.either),
    ),
  ).toMatchObject({
    _tag: "Left",
    left: { _tag: "SessionOperationError", code: "session-not-found" },
  })
})

/* Clearing the corpse is a courtesy, not a precondition Tend can verify: a
   transport that cannot delete may simply have nothing to delete. Refusing to
   start on that would turn "the session was already gone" into "revive is
   broken". */
test("a transport that cannot forget the old session still gets to start the new one", async () => {
  const events: string[] = []
  let live = new Set<string>()
  const service = await Effect.runPromise(
    startService({
      resolveLaunch: () => Effect.succeed(REVIVE_LAUNCH),
      transport: {
        create: (launch) =>
          Effect.sync(() => {
            events.push(`create:${launch.zellijSessionId}`)
            live = new Set([...live, launch.zellijSessionId])
          }),
        list: Effect.sync(() => live),
        remove: () =>
          Effect.sync(() => {
            events.push("remove:refused")
          }).pipe(
            Effect.zipRight(
              Effect.fail(new SessionTransportCloseError()),
            ),
          ),
      },
    }),
  )
  await Effect.runPromise(
    service.create({ id: "session-1", contextId: "workers", launch: REVIVE_LAUNCH }),
  )
  live = new Set<string>()
  await Effect.runPromise(service.reconcile)

  const revived = await Effect.runPromise(
    service.revive({ sessionId: "session-1" }),
  )

  expect(revived.lifecycle).toBe("alive")
  expect(events).toEqual([
    "create:tend-zellij-1",
    "remove:refused",
    "create:tend-zellij-1",
  ])
})

test("a revive that cannot start leaves the session exactly as it found it", async () => {
  const store = makeMemorySessionRegistryStore()
  let live = new Set<string>()
  let starts = 0
  const service = await Effect.runPromise(
    startService({
      resolveLaunch: () => Effect.succeed(REVIVE_LAUNCH),
      store,
      transport: {
        create: (launch) =>
          Effect.suspend(() => {
            starts += 1
            if (starts > 1) {
              return Effect.fail(new SessionTransportCreateError("retain"))
            }
            live = new Set([...live, launch.zellijSessionId])
            return Effect.void
          }),
        list: Effect.sync(() => live),
        remove: () => Effect.void,
      },
    }),
  )
  await Effect.runPromise(
    service.create({ id: "session-1", contextId: "workers", launch: REVIVE_LAUNCH }),
  )
  live = new Set<string>()
  await Effect.runPromise(service.reconcile)
  const before = await Effect.runPromise(store.load)

  const failed = await Effect.runPromise(
    service.revive({ sessionId: "session-1" }).pipe(Effect.either),
  )

  expect(failed).toMatchObject({
    _tag: "Left",
    left: {
      _tag: "SessionOperationError",
      code: "zellij-unavailable",
      message: "Zellij is unavailable.",
    },
  })
  // The record survives the failure, so the button is still there to press.
  expect(await Effect.runPromise(store.load)).toEqual(before)
  expect(
    (await Effect.runPromise(service.inspect())).sessions[0],
  ).toMatchObject({ lifecycle: "missing", revivable: true })
})

/* A capability this daemon mints only works on this daemon's machine, which is
   why `create` skips it for a session that runs elsewhere. Reviving inherits
   that rule from the record, not from the request — the launch is replayed, so
   the decision has to be re-made from the same fact. */
test("reviving a session that runs on another host mints no local capability", async () => {
  const store = makeMemorySessionRegistryStore()
  const events: string[] = []
  const launches: unknown[] = []
  const execution = {
    kind: "ssh" as const,
    host: "dev-brian",
    workingDirectory: "/home/brian/monorepo",
  }
  await Effect.runPromise(
    store.replace({
      version: 1,
      sessions: [
        {
          id: "remote-1",
          zellijSessionId: "tend-remote-1",
          contextId: "workers",
          archived: false,
          execution,
          launch: { executable: "codex", args: [] },
        },
      ],
    }),
  )
  const service = await Effect.runPromise(
    startService({
      agentCapabilities: capabilityManagerRecording(events),
      store,
      transport: {
        create: (launch) =>
          Effect.sync(() => {
            launches.push(launch)
          }),
        list: Effect.succeed(new Set<string>()),
        remove: (zellijSessionId, target) =>
          Effect.sync(() => {
            events.push(`remove:${zellijSessionId}:${target?.host ?? "here"}`)
          }),
      },
    }),
  )

  await Effect.runPromise(service.revive({ sessionId: "remote-1" }))

  expect(events).toEqual(["refresh:", "remove:tend-remote-1:dev-brian"])
  expect(launches[0]).toEqual({
    zellijSessionId: "tend-remote-1",
    args: ["codex"],
    cwd: "/configured/repository",
    execution,
  })
})

test("a session whose program adapter is gone is not revived into something unclosable", async () => {
  const store = makeMemorySessionRegistryStore()
  await Effect.runPromise(
    store.replace({
      version: 1,
      sessions: [
        {
          id: "session-1",
          zellijSessionId: "tend-zellij-1",
          contextId: "workers",
          archived: false,
          adapterKey: "retired-adapter",
          launch: { executable: "codex", args: [] },
        },
      ],
    }),
  )
  const service = await Effect.runPromise(
    startService({
      store,
      transport: {
        create: () => Effect.die("nothing should start"),
        list: Effect.succeed(new Set<string>()),
        remove: () => Effect.die("nothing should be removed"),
      },
    }),
  )

  expect(
    await Effect.runPromise(
      service.revive({ sessionId: "session-1" }).pipe(Effect.either),
    ),
  ).toMatchObject({
    _tag: "Left",
    left: {
      _tag: "SessionOperationError",
      code: "session-preparation-failed",
    },
  })
})
