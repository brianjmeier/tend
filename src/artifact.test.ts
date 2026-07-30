import { expect, test } from "bun:test"
import { chmod, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Deferred, Effect, Fiber, Option, Schema } from "effect"
import {
  boundedInteractionData,
  decodeArtifactInteraction,
  makeJsonArtifactStore,
  startArtifactService,
  ArtifactError,
  type ArtifactDocument,
  type ArtifactStore,
} from "./artifact"
import { SendSessionInputSchema } from "./session"

test("artifact interactions accept only one bounded typed envelope", async () => {
  const valid = {
    artifactId: "plan",
    artifactRevision: 3,
    componentId: "apply",
    actionId: "apply-plan",
    data: {
      summary: "Ship the narrow slice",
      approved: true,
      priority: 2,
    },
  }

  await expect(
    Effect.runPromise(decodeArtifactInteraction(valid)),
  ).resolves.toEqual(valid)
  expect(Schema.is(SendSessionInputSchema)({
    sessionId: "session-a",
    input: `[Tend artifact interaction] ${JSON.stringify(valid)}`,
  })).toBe(true)

  for (const invalid of [
    { ...valid, extra: true },
    { ...valid, artifactRevision: 0 },
    { ...valid, actionId: " apply-plan" },
    { ...valid, data: ["not", "a", "record"] },
    { ...valid, data: { summary: "x".repeat(4_096) } },
    {
      ...valid,
      data: JSON.parse('{"__proto__":{"polluted":true}}'),
    },
    ...["\u007f", "\u0085", "\u2028", "\u2029"].map((character) => ({
      ...valid,
      data: { summary: `unsafe${character}input` },
    })),
  ]) {
    expect(
      await Effect.runPromise(
        decodeArtifactInteraction(invalid).pipe(Effect.either),
      ),
    ).toMatchObject({
      _tag: "Left",
      left: { code: "artifact-request-invalid" },
    })
  }
})

test("artifact interactions resolve only the current owned active component action", async () => {
  const service = await Effect.runPromise(
    startArtifactService({ store: makeJsonArtifactStore() }),
  )
  await Effect.runPromise(service.create({
    sessionId: "session-a",
    artifactId: "plan",
    title: "Implementation plan",
    document: {
      version: 1,
      rootComponentId: "root",
      components: [
        { id: "root", type: "stack", children: ["apply"] },
        {
          id: "apply",
          type: "button",
          properties: { label: "Apply plan", actionId: "apply-plan" },
        },
      ],
      data: {},
    },
  }))
  const interaction = {
    artifactId: "plan",
    artifactRevision: 1,
    componentId: "apply",
    actionId: "apply-plan",
    data: { approved: true },
  }

  await expect(
    Effect.runPromise(service.dispatchInteraction(
      "session-a",
      interaction,
      Effect.succeed,
    )),
  ).resolves.toEqual(interaction)

  const invalidCases = [
    ["session-b", interaction, "artifact-not-found"],
    ["session-a", { ...interaction, artifactRevision: 2 }, "artifact-revision-conflict"],
    ["session-a", { ...interaction, componentId: "missing" }, "artifact-request-invalid"],
    ["session-a", { ...interaction, actionId: "other" }, "artifact-request-invalid"],
  ] as const
  for (const [sessionId, candidate, code] of invalidCases) {
    expect(
      await Effect.runPromise(
        service.dispatchInteraction(
          sessionId,
          candidate,
          Effect.succeed,
        ).pipe(Effect.either),
      ),
    ).toMatchObject({ _tag: "Left", left: { code } })
  }

  await Effect.runPromise(service.archive({
    sessionId: "session-a",
    artifactId: "plan",
    expectedRevision: 1,
  }))
  expect(
    await Effect.runPromise(
      service.dispatchInteraction(
        "session-a",
        { ...interaction, artifactRevision: 2 },
        Effect.succeed,
      ).pipe(Effect.either),
    ),
  ).toMatchObject({ _tag: "Left", left: { code: "artifact-archived" } })
})

/* A board answers on ids the *component* declares: an `ask` carries its own
   `actions`, and a user-checkable `plan` item carries one action id per item.
   Only `button.actionId` used to pass this gate, so every ask answer and every
   plan tick was refused by the daemon after the renderer had already drawn the
   control. Neither type can be authored any more, but the store is open and
   still holds boards written when they could be — this is that compat, and it
   is why the fixture is a raw document rather than a compiled one. */
test("a stored ask action and checkable plan item are ids their component declares", async () => {
  const service = await Effect.runPromise(
    startArtifactService({ store: makeJsonArtifactStore() }),
  )
  await Effect.runPromise(service.create({
    sessionId: "session-a",
    artifactId: "board",
    title: "Board",
    document: {
      version: 1,
      rootComponentId: "root",
      components: [
        { id: "root", type: "stack", children: ["ask", "plan"] },
        {
          id: "ask",
          type: "ask",
          properties: {
            question: "ship it?",
            actions: [{ id: "ship", label: "Ship" }],
          },
        },
        {
          id: "plan",
          type: "plan",
          properties: {
            items: [
              { text: "wire the flag", state: "done" },
              { text: "ramp to 100%", state: "open", actionId: "ramp" },
            ],
          },
        },
      ],
      data: {},
    },
  }))

  const dispatch = (componentId: string, actionId: string) =>
    Effect.runPromise(
      service.dispatchInteraction(
        "session-a",
        {
          artifactId: "board",
          artifactRevision: 1,
          componentId,
          actionId,
          data: { item: "ramp to 100%", checked: true },
        },
        Effect.succeed,
      ).pipe(Effect.either),
    )

  expect(await dispatch("ask", "ship")).toMatchObject({ _tag: "Right" })
  expect(await dispatch("plan", "ramp")).toMatchObject({ _tag: "Right" })
  // An id the author never drew is still refused, on either component.
  expect(await dispatch("ask", "ramp")).toMatchObject({
    _tag: "Left",
    left: { code: "artifact-request-invalid" },
  })
  expect(await dispatch("plan", "ship")).toMatchObject({
    _tag: "Left",
    left: { code: "artifact-request-invalid" },
  })
})

test("artifact revision cannot change between interaction validation and delivery", async () => {
  await Effect.runPromise(Effect.scoped(Effect.gen(function* () {
    const service = yield* startArtifactService({ store: makeJsonArtifactStore() })
    yield* service.create({
      sessionId: "session-a",
      artifactId: "plan",
      title: "Implementation plan",
      document: {
        version: 1,
        rootComponentId: "apply",
        components: [{
          id: "apply",
          type: "button",
          properties: { label: "Apply plan", actionId: "apply-plan" },
        }],
        data: {},
      },
    })
    const deliveryEntered = yield* Deferred.make<void>()
    const releaseDelivery = yield* Deferred.make<void>()
    const dispatch = yield* service.dispatchInteraction(
      "session-a",
      {
        artifactId: "plan",
        artifactRevision: 1,
        componentId: "apply",
        actionId: "apply-plan",
        data: {},
      },
      () => Deferred.succeed(deliveryEntered, undefined).pipe(
        Effect.zipRight(Deferred.await(releaseDelivery)),
      ),
    ).pipe(Effect.forkScoped)

    yield* Deferred.await(deliveryEntered)
    const update = yield* service.update({
      sessionId: "session-a",
      artifactId: "plan",
      expectedRevision: 1,
      title: "Updated plan",
    }).pipe(Effect.forkScoped)
    yield* Effect.sleep("10 millis")
    expect(Option.isNone(yield* Fiber.poll(update))).toBe(true)

    yield* Deferred.succeed(releaseDelivery, undefined)
    yield* Fiber.join(dispatch)
    const updated = yield* Fiber.join(update)
    expect(updated).toMatchObject({
      revision: 2,
    })
  })))
})

const document = (
  text: string,
  componentId = "root",
): ArtifactDocument => ({
  version: 1,
  rootComponentId: componentId,
  components: [
    {
      id: componentId,
      type: "prose",
      properties: { text },
    },
  ],
  data: {},
})

const deterministicClock = (...values: string[]) => {
  let index = 0
  return () => values[index++] ?? values.at(-1)!
}

test("artifacts isolate identical IDs by session and reject stale expected revisions", async () => {
  const service = await Effect.runPromise(
    startArtifactService({
      store: makeJsonArtifactStore(),
      now: deterministicClock(
        "2026-07-15T10:00:00.000Z",
        "2026-07-15T10:01:00.000Z",
        "2026-07-15T10:02:00.000Z",
      ),
    }),
  )

  const first = await Effect.runPromise(
    service.create({
      sessionId: "session-a",
      artifactId: "plan",
      title: "Implementation plan",
      document: document("First"),
    }),
  )
  const other = await Effect.runPromise(
    service.create({
      sessionId: "session-b",
      artifactId: "plan",
      title: "Independent plan",
      document: document("Other"),
    }),
  )
  const updated = await Effect.runPromise(
    service.update({
      sessionId: "session-a",
      artifactId: "plan",
      expectedRevision: 1,
      document: document("Second"),
    }),
  )
  const conflict = await Effect.runPromise(
    service
      .update({
        sessionId: "session-a",
        artifactId: "plan",
        expectedRevision: 1,
        document: document("Stale overwrite"),
      })
      .pipe(Effect.either),
  )

  expect(first).toMatchObject({
    sessionId: "session-a",
    artifactId: "plan",
    revision: 1,
    lifecycle: "active",
  })
  expect(other).toMatchObject({
    sessionId: "session-b",
    artifactId: "plan",
    revision: 1,
  })
  expect(updated).toMatchObject({
    sessionId: "session-a",
    artifactId: "plan",
    revision: 2,
    document: document("Second"),
  })
  expect(conflict).toMatchObject({
    _tag: "Left",
    left: { code: "artifact-revision-conflict" },
  })
  expect(await Effect.runPromise(service.inspectSession("session-a"))).toEqual([
    updated,
  ])
  expect(await Effect.runPromise(service.inspectSession("session-b"))).toEqual([
    other,
  ])
})

test("archiving preserves the current artifact and makes it read only", async () => {
  const service = await Effect.runPromise(
    startArtifactService({
      store: makeJsonArtifactStore(),
      now: deterministicClock(
        "2026-07-15T11:00:00.000Z",
        "2026-07-15T11:01:00.000Z",
        "2026-07-15T11:02:00.000Z",
      ),
    }),
  )
  await Effect.runPromise(
    service.create({
      sessionId: "session-a",
      artifactId: "walkthrough",
      title: "Walkthrough",
      document: document("Draft"),
    }),
  )
  await Effect.runPromise(
    service.update({
      sessionId: "session-a",
      artifactId: "walkthrough",
      expectedRevision: 1,
      title: "Final walkthrough",
      document: document("Final"),
    }),
  )
  const archived = await Effect.runPromise(
    service.archive({
      sessionId: "session-a",
      artifactId: "walkthrough",
      expectedRevision: 2,
    }),
  )
  const rejected = await Effect.runPromise(
    service
      .update({
        sessionId: "session-a",
        artifactId: "walkthrough",
        expectedRevision: 3,
        document: document("Must not replace the archived artifact"),
      })
      .pipe(Effect.either),
  )

  expect(archived).toMatchObject({
    revision: 3,
    lifecycle: "archived",
    title: "Final walkthrough",
    document: document("Final"),
  })
  expect(rejected).toMatchObject({
    _tag: "Left",
    left: { code: "artifact-archived" },
  })
})

test("the atomic artifact store survives restart with a strict versioned document", async () => {
  const directory = await mkdtemp(join(tmpdir(), "tend-artifacts-"))
  const path = join(directory, "artifacts.json")

  try {
    const first = await Effect.runPromise(
      startArtifactService({
        store: makeJsonArtifactStore(path),
        now: () => "2026-07-15T12:00:00.000Z",
      }),
    )
    const created = await Effect.runPromise(
      first.create({
        sessionId: "session-restart",
        artifactId: "status",
        title: "Durable status",
        document: document("Persisted", "stable-component"),
      }),
    )

    const restarted = await Effect.runPromise(
      startArtifactService({ store: makeJsonArtifactStore(path) }),
    )

    expect(
      await Effect.runPromise(restarted.inspectSession("session-restart")),
    ).toEqual([created])
    expect(JSON.parse(await readFile(path, "utf8"))).toMatchObject({
      version: 1,
      artifacts: [
        {
          sessionId: "session-restart",
          artifactId: "status",
          revision: 1,
          lifecycle: "active",
        },
      ],
    })
    expect((await stat(path)).mode & 0o777).toBe(0o600)
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

test("an uncertain post-rename failure adopts the committed revision before the next write", async () => {
  const durable = makeJsonArtifactStore()
  const uncertain: ArtifactStore = {
    load: durable.load,
    replace: (registry) =>
      durable.replace(registry).pipe(
        Effect.zipRight(
          Effect.fail(new ArtifactError("artifact-store-unavailable")),
        ),
      ),
  }
  const service = await Effect.runPromise(
    startArtifactService({ store: uncertain }),
  )

  const created = await Effect.runPromise(
    service.create({
      sessionId: "session-a",
      artifactId: "plan",
      title: "Committed plan",
      document: document("First"),
    }),
  )
  const updated = await Effect.runPromise(
    service.update({
      sessionId: "session-a",
      artifactId: "plan",
      expectedRevision: created.revision,
      document: document("Second"),
    }),
  )

  expect(updated).toMatchObject({ revision: 2, document: document("Second") })
  expect(await Effect.runPromise(service.inspectSession("session-a"))).toEqual([
    updated,
  ])
})

test("the artifact store rejects existing non-private or non-regular files", async () => {
  const directory = await mkdtemp(join(tmpdir(), "tend-artifacts-mode-"))
  const path = join(directory, "artifacts.json")

  try {
    await writeFile(path, JSON.stringify({ version: 1, artifacts: [] }))
    await chmod(path, 0o644)
    const result = await Effect.runPromise(
      startArtifactService({ store: makeJsonArtifactStore(path) }).pipe(
        Effect.either,
      ),
    )

    expect(result).toMatchObject({
      _tag: "Left",
      left: { code: "artifact-store-unavailable" },
    })
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

test("one session cannot create an inspect response larger than the wire budget", async () => {
  const service = await Effect.runPromise(
    startArtifactService({ store: makeJsonArtifactStore() }),
  )
  const largeText = "x".repeat(220 * 1024)
  await Effect.runPromise(
    service.create({
      sessionId: "session-a",
      artifactId: "first",
      title: "First large artifact",
      document: document(largeText),
    }),
  )
  const rejected = await Effect.runPromise(
    service
      .create({
        sessionId: "session-a",
        artifactId: "second",
        title: "Second large artifact",
        document: document(largeText),
      })
      .pipe(Effect.either),
  )

  expect(rejected).toMatchObject({
    _tag: "Left",
    left: { code: "artifact-request-invalid" },
  })
})

test("restart rejects a session whose persisted inspect response exceeds the wire budget", async () => {
  const directory = await mkdtemp(join(tmpdir(), "tend-artifacts-budget-"))
  const path = join(directory, "artifacts.json")
  const largeDocument = document("x".repeat(220 * 1024))
  const artifact = (artifactId: string) => ({
    sessionId: "session-a",
    artifactId,
    title: artifactId,
    lifecycle: "active",
    revision: 1,
    updatedAt: "2026-07-15T12:00:00.000Z",
    document: largeDocument,
  })

  try {
    await writeFile(
      path,
      JSON.stringify({
        version: 1,
        artifacts: [artifact("first"), artifact("second")],
      }),
      { mode: 0o600 },
    )
    const result = await Effect.runPromise(
      startArtifactService({ store: makeJsonArtifactStore(path) }).pipe(
        Effect.either,
      ),
    )

    expect(result).toMatchObject({
      _tag: "Left",
      left: { code: "artifact-store-unavailable" },
    })
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

test("restart rejects more artifact summaries than one canvas session can publish", async () => {
  const directory = await mkdtemp(join(tmpdir(), "tend-artifacts-count-"))
  const path = join(directory, "artifacts.json")

  try {
    await writeFile(
      path,
      JSON.stringify({
        version: 1,
        artifacts: Array.from({ length: 513 }, (_, index) => ({
          sessionId: "session-a",
          artifactId: `artifact-${index}`,
          title: `Artifact ${index}`,
          lifecycle: "active",
          revision: 1,
          updatedAt: "2026-07-15T12:00:00.000Z",
          document: document("Small"),
        })),
      }),
      { mode: 0o600 },
    )
    const result = await Effect.runPromise(
      startArtifactService({ store: makeJsonArtifactStore(path) }).pipe(
        Effect.either,
      ),
    )

    expect(result).toMatchObject({
      _tag: "Left",
      left: { code: "artifact-store-unavailable" },
    })
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

test("artifact documents reject duplicate, missing, or executable component structure", async () => {
  const service = await Effect.runPromise(
    startArtifactService({ store: makeJsonArtifactStore() }),
  )
  const duplicate = {
    ...document("Duplicate"),
    components: [
      { id: "same", type: "prose", properties: {} },
      { id: "same", type: "future-component", properties: {} },
    ],
  }
  const executable = {
    ...document("Unsafe"),
    components: [
      {
        id: "root",
        type: "prose",
        properties: { onClick: () => undefined },
      },
    ],
  }

  const missingRoot = {
    ...document("Missing root"),
    rootComponentId: "missing",
  }
  const danglingChild = {
    ...document("Dangling child"),
    components: [
      {
        id: "root",
        type: "prose",
        properties: {},
        children: ["missing"],
      },
    ],
  }

  for (const invalidDocument of [
    duplicate,
    executable,
    missingRoot,
    danglingChild,
  ]) {
    const result = await Effect.runPromise(
      service
        .create({
          sessionId: "session-a",
          artifactId: crypto.randomUUID(),
          title: "Invalid",
          document: invalidDocument as ArtifactDocument,
        })
        .pipe(Effect.either),
    )
    expect(result).toMatchObject({
      _tag: "Left",
      left: { code: "artifact-request-invalid" },
    })
  }
})

/* `boundedInteractionData` guards every intake answer riding a transfer
   (`runtime.ts`'s arrival hook) and every context-action payload
   (`daemon-host.ts`) — which is every route by which untrusted input reaches
   trusted context code — and it had no direct test at all. Its behaviour was
   covered only incidentally, through callers that would still look fine if the
   guard quietly weakened. These pin each rule it enforces. */
test("a bounded interaction payload admits only plain JSON a context can trust", () => {
  // Accepted, and handed back as a frozen deep copy rather than the input.
  const input = { pr: "479", focus: { area: "retry" }, tags: ["a", "b"] }
  const bounded = boundedInteractionData(input)
  expect(bounded).toEqual(input)
  expect(Object.isFrozen(bounded)).toBe(true)
  expect(Object.isFrozen(bounded?.focus)).toBe(true)
  expect(Object.isFrozen(bounded?.tags)).toBe(true)
  expect(bounded).not.toBe(input)
  expect(bounded?.focus).not.toBe(input.focus)
  // A caller mutating what it handed over cannot reach what the context holds.
  input.focus.area = "changed"
  expect((bounded?.focus as { area: string }).area).toBe("retry")

  // Not a plain record.
  expect(boundedInteractionData(undefined)).toBeUndefined()
  expect(boundedInteractionData(null)).toBeUndefined()
  expect(boundedInteractionData("pr=479")).toBeUndefined()
  expect(boundedInteractionData(["pr"])).toBeUndefined()
  expect(boundedInteractionData(new Map())).toBeUndefined()

  // A record whose prototype is neither Object.prototype nor null is refused,
  // so a class instance cannot reach a handler expecting plain data.
  class Payload {
    readonly pr = "479"
  }
  expect(boundedInteractionData(new Payload())).toBeUndefined()

  // Values JSON cannot carry faithfully.
  expect(boundedInteractionData({ n: Number.NaN })).toBeUndefined()
  expect(boundedInteractionData({ n: Number.POSITIVE_INFINITY })).toBeUndefined()
  expect(boundedInteractionData({ run: () => undefined })).toBeUndefined()
  expect(boundedInteractionData({ big: 1n })).toBeUndefined()

  // A cycle throws inside JSON.stringify and has to come back as a refusal.
  const cyclic: Record<string, unknown> = {}
  cyclic.self = cyclic
  expect(boundedInteractionData(cyclic)).toBeUndefined()

  // The four characters the wire refuses, in a value and in a key alike.
  for (const character of ["\u007f", "\u0085", "\u2028", "\u2029"]) {
    expect(boundedInteractionData({ note: `bad${character}` })).toBeUndefined()
    expect(boundedInteractionData({ [`bad${character}`]: "x" })).toBeUndefined()
  }

  // The cap is 3 KB of *serialised* payload, not a count of values.
  expect(boundedInteractionData({ note: "x".repeat(3 * 1024 - 32) })).toBeDefined()
  expect(boundedInteractionData({ note: "x".repeat(3 * 1024) })).toBeUndefined()
})
