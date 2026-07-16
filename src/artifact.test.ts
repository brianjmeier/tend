import { expect, test } from "bun:test"
import { chmod, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Effect } from "effect"
import {
  makeJsonArtifactStore,
  startArtifactService,
  ArtifactError,
  type ArtifactDocument,
  type ArtifactStore,
} from "./artifact"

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
