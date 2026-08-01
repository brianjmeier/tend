import { expect, test } from "bun:test"
import {
  mkdtemp,
  readdir,
  readFile,
  rm,
  stat,
  writeFile,
} from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Effect } from "effect"
import { makeJsonSessionRegistryStore } from "./index"
import {
  makeMemorySessionRegistryStore,
  nodeSessionRegistryFileSystem,
  type SessionRegistryFileSystem,
} from "./session-registry"

const registryWithContext = (contextId: string) => ({
  version: 1 as const,
  sessions: [
    {
      id: "session-1",
      zellijSessionId: "tend-1",
      contextId,
      archived: false,
    },
  ],
})

const fileSystemFailingSyncFor = (
  shouldFail: (path: string) => boolean,
): SessionRegistryFileSystem => ({
  ...nodeSessionRegistryFileSystem,
  open: async (path, flags, mode) => {
    const handle = await nodeSessionRegistryFileSystem.open(
      path,
      flags,
      mode,
    )
    return {
      close: () => handle.close(),
      sync: async () => {
        if (shouldFail(path)) {
          throw new Error("injected sync failure")
        }
        await handle.sync()
      },
      writeFile: (data) => handle.writeFile(data),
    }
  },
})

test("the JSON registry atomically writes a private deterministic versioned document", async () => {
  const directory = await mkdtemp(join(tmpdir(), "tend-registry-"))
  const path = join(directory, "sessions.json")

  try {
    const store = makeJsonSessionRegistryStore(path)
    await Effect.runPromise(
      store.replace({
        version: 1,
        sessions: [
          {
            id: "session-z",
            zellijSessionId: "tend-z",
            contextId: "workers",
            archived: false,
            adapterKey: "minimal",
            cleanupContextId: "workers",
            archivePhase: "cleanup-completed",
          },
          {
            id: "session-a",
            zellijSessionId: "tend-a",
            contextId: "reviewers",
            archived: true,
            displayName: "Review session metadata",
          },
        ],
      }),
    )

    expect(JSON.parse(await readFile(path, "utf8"))).toEqual({
      version: 1,
      sessions: [
        {
          id: "session-a",
          zellijSessionId: "tend-a",
          contextId: "reviewers",
          archived: true,
          displayName: "Review session metadata",
        },
        {
          id: "session-z",
          zellijSessionId: "tend-z",
          contextId: "workers",
          archived: false,
          adapterKey: "minimal",
          cleanupContextId: "workers",
          archivePhase: "cleanup-completed",
        },
      ],
    })
    expect((await stat(path)).mode & 0o777).toBe(0o600)
    expect(await readdir(directory)).toEqual(["sessions.json"])
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

test("the version-one registry loads legacy sessions without display names", async () => {
  const directory = await mkdtemp(join(tmpdir(), "tend-registry-"))
  const path = join(directory, "sessions.json")

  try {
    const legacy = registryWithContext("workers")
    await writeFile(path, JSON.stringify(legacy))
    expect(await Effect.runPromise(makeJsonSessionRegistryStore(path).load)).toEqual(
      legacy,
    )
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

test("the JSON registry rejects corrupt, unsupported, or ambiguous documents with one safe error", async () => {
  const directory = await mkdtemp(join(tmpdir(), "tend-registry-"))
  const path = join(directory, "sessions.json")
  const store = makeJsonSessionRegistryStore(path)
  const invalidDocuments = [
    "/private/raw/registry/path is not JSON",
    JSON.stringify({ version: 2, sessions: [] }),
    JSON.stringify({ version: 1, sessions: [], extra: true }),
    JSON.stringify({
      version: 1,
      sessions: [
        {
          id: "session-1",
          zellijSessionId: "tend-1",
          contextId: "workers",
          archived: false,
          displayName: "forged\nname",
        },
      ],
    }),
    JSON.stringify({
      version: 1,
      sessions: [
        {
          id: "session-1",
          zellijSessionId: "unsafe/attachment",
          contextId: "workers",
          archived: false,
        },
      ],
    }),
    JSON.stringify({
      version: 1,
      sessions: [
        {
          id: "s".repeat(257),
          zellijSessionId: "tend-1",
          contextId: "workers",
          archived: false,
        },
      ],
    }),
    JSON.stringify({
      version: 1,
      sessions: [
        {
          id: "session-1",
          zellijSessionId: "tend-1",
          contextId: "workers\nforged",
          archived: false,
        },
      ],
    }),
    JSON.stringify({
      version: 1,
      sessions: [
        {
          id: "session-1",
          zellijSessionId: "a".repeat(129),
          contextId: "workers",
          archived: false,
        },
      ],
    }),
    JSON.stringify({
      version: 1,
      sessions: [
        {
          id: "session-1",
          zellijSessionId: "tend-1",
          contextId: "workers",
          archived: false,
          archivePhase: "program-closing",
        },
      ],
    }),
    JSON.stringify({
      version: 1,
      sessions: [
        {
          id: "session-1",
          zellijSessionId: "tend-1",
          contextId: "workers",
          archived: false,
          archivePhase: "cleanup-completed",
        },
      ],
    }),
    JSON.stringify({
      version: 1,
      sessions: [
        {
          id: "session-1",
          zellijSessionId: "tend-1",
          contextId: "workers",
          archived: true,
          archivePhase: "transport-closed",
        },
      ],
    }),
    JSON.stringify({
      version: 1,
      sessions: [
        {
          id: "session-1",
          zellijSessionId: "tend-1",
          contextId: "workers",
          archived: false,
        },
        {
          id: "session-1",
          zellijSessionId: "tend-2",
          contextId: "workers",
          archived: false,
        },
      ],
    }),
  ]

  try {
    for (const document of invalidDocuments) {
      await writeFile(path, document)
      const result = await Effect.runPromise(store.load.pipe(Effect.either))
      expect(result).toMatchObject({
        _tag: "Left",
        left: {
          _tag: "SessionRegistryError",
          message: "The session registry is unavailable.",
        },
      })
    }
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

test("a registry failure before rename preserves the complete previous document and removes its temporary file", async () => {
  const directory = await mkdtemp(join(tmpdir(), "tend-registry-"))
  const path = join(directory, "sessions.json")
  const durableStore = makeJsonSessionRegistryStore(path)

  try {
    await Effect.runPromise(
      durableStore.replace(registryWithContext("workers")),
    )
    const failingStore = makeJsonSessionRegistryStore(
      path,
      fileSystemFailingSyncFor((openedPath) =>
        openedPath.endsWith(".tmp"),
      ),
    )

    const result = await Effect.runPromise(
      failingStore
        .replace(registryWithContext("reviewers"))
        .pipe(Effect.either),
    )

    expect(result).toMatchObject({
      _tag: "Left",
      left: {
        _tag: "SessionRegistryError",
        message: "The session registry is unavailable.",
      },
    })
    expect(await Effect.runPromise(durableStore.load)).toEqual(
      registryWithContext("workers"),
    )
    expect(await readdir(directory)).toEqual(["sessions.json"])
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

test("a registry failure after rename leaves the complete replacement readable", async () => {
  const directory = await mkdtemp(join(tmpdir(), "tend-registry-"))
  const path = join(directory, "sessions.json")
  const durableStore = makeJsonSessionRegistryStore(path)

  try {
    await Effect.runPromise(
      durableStore.replace(registryWithContext("workers")),
    )
    const failingStore = makeJsonSessionRegistryStore(
      path,
      fileSystemFailingSyncFor(
        (openedPath) => openedPath === directory,
      ),
    )

    const result = await Effect.runPromise(
      failingStore
        .replace(registryWithContext("reviewers"))
        .pipe(Effect.either),
    )

    expect(result).toMatchObject({
      _tag: "Left",
      left: {
        _tag: "SessionRegistryError",
        message: "The session registry is unavailable.",
      },
    })
    expect(await Effect.runPromise(durableStore.load)).toEqual(
      registryWithContext("reviewers"),
    )
    expect(await readdir(directory)).toEqual(["sessions.json"])
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})


/* Most of the suite runs on the memory store, so whatever it accepts is what
   those tests are really standing on. It used to accept anything at all — no
   schema, no duplicate check, no sort — while the JSON store validated and
   re-sorted every write. That gap is only ever discovered by the first
   registry that reaches disk. These pin the two stores to the same answer. */
test("the memory store refuses and orders a registry exactly as the JSON store does", async () => {
  const session = (id: string, zellijSessionId: string) => ({
    id,
    zellijSessionId,
    contextId: "workers",
    archived: false,
  })

  const store = makeMemorySessionRegistryStore()

  // Sorted on write, so a readback is ordered the way the file would be.
  await Effect.runPromise(
    store.replace({
      version: 1 as const,
      sessions: [session("beta", "zellij-b"), session("alpha", "zellij-a")],
    }),
  )
  expect(
    (await Effect.runPromise(store.load)).sessions.map(({ id }) => id),
  ).toEqual(["alpha", "beta"])

  // Two sessions claiming one id, and two claiming one zellij session: the
  // registry the JSON store rejects, rejected here too.
  for (const sessions of [
    [session("alpha", "zellij-a"), session("alpha", "zellij-c")],
    [session("alpha", "zellij-a"), session("gamma", "zellij-a")],
  ]) {
    const refused = await Effect.runPromise(
      store.replace({ version: 1 as const, sessions }).pipe(Effect.either),
    )
    expect(refused._tag).toBe("Left")
  }

  // And a refused write leaves the last good registry in place.
  expect(
    (await Effect.runPromise(store.load)).sessions.map(({ id }) => id),
  ).toEqual(["alpha", "beta"])
})

/* A session's launch is the whole of what revival stands on: if it does not
   survive a round trip through the file, a rebooted Tend has a Revive button
   pointing at nothing. The legacy half matters just as much — every record
   written before launches existed has none, and a store that refuses those
   refuses the user's whole history. */
test("a persisted launch survives the file, and a record without one still loads", async () => {
  const directory = await mkdtemp(join(tmpdir(), "tend-registry-launch-"))
  const path = join(directory, "sessions.json")

  try {
    const store = makeJsonSessionRegistryStore(path)
    const withLaunch = {
      version: 1 as const,
      sessions: [
        {
          id: "session-legacy",
          zellijSessionId: "tend-legacy",
          contextId: "workers",
          archived: false,
        },
        {
          id: "session-new",
          zellijSessionId: "tend-new",
          contextId: "workers",
          archived: false,
          launch: {
            executable: "claude",
            args: ["--dangerously-skip-permissions"],
            cwd: "/Users/someone/monorepo",
            env: { TEND_CONTEXT: "workers" },
          },
        },
      ],
    }

    await Effect.runPromise(store.replace(withLaunch))
    expect(await Effect.runPromise(store.load)).toEqual(withLaunch)

    // Read back off the bytes, not the object we handed in.
    expect(
      JSON.parse(await readFile(path, "utf8")).sessions.map(
        ({ launch }: { launch?: unknown }) => launch,
      ),
    ).toEqual([undefined, withLaunch.sessions[1]!.launch])
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

test("a launch the transport could not run is refused before it reaches the file", async () => {
  const store = makeMemorySessionRegistryStore()
  const withBadLaunch = (launch: unknown) => ({
    version: 1 as const,
    sessions: [
      {
        id: "session-1",
        zellijSessionId: "tend-1",
        contextId: "workers",
        archived: false,
        launch,
      },
    ],
  })

  for (const launch of [
    { executable: "", args: [] },
    { executable: "claude", args: ["ok"], cwd: "relative/path" },
    { executable: "claude", args: ["ok"], env: { "1BAD": "value" } },
    { executable: "claude", args: ["ok"], execution: { kind: "ssh" } },
  ]) {
    const refused = await Effect.runPromise(
      store
        .replace(withBadLaunch(launch) as never)
        .pipe(Effect.either),
    )
    expect(refused._tag).toBe("Left")
  }
})

/* The downgrade this schema cannot survive, and the reason retirement only ever
   runs forward.
 *
 * The record rejects excess properties, so a registry written by a later Tend is
 * refused by an earlier one — and the refusal is not per record. One property an
 * older build has never heard of costs it the *whole* file, including every
 * session it wrote itself. The property below stands in for whatever the next
 * Tend adds; `launch` was the first (ticket 06) and will not be the last.
 *
 * What the person sees is a daemon that is running and answering: `load` fails,
 * the daemon reports `registry-unavailable` on `/v1/health`, and that is still a
 * valid Tend identity, so the shell joins it and Tend opens with no sessions at
 * all. Which is why an upgrade retires the OLD daemon and never hands a new
 * registry to one — the arrow only points one way, and there is nothing on the
 * other side to catch it. */
test("a registry from a later Tend costs an earlier one every session, not just the new record", async () => {
  const directory = await mkdtemp(join(tmpdir(), "tend-registry-downgrade-"))
  const path = join(directory, "sessions.json")

  try {
    await writeFile(
      path,
      JSON.stringify({
        version: 1,
        sessions: [
          {
            id: "session-this-build-wrote",
            zellijSessionId: "tend-ours",
            contextId: "workers",
            archived: false,
          },
          {
            id: "session-a-later-build-wrote",
            zellijSessionId: "tend-theirs",
            contextId: "workers",
            archived: false,
            somethingTheNextTendAdds: { kind: "unknown here" },
          },
        ],
      }),
    )

    expect(
      await Effect.runPromise(
        makeJsonSessionRegistryStore(path).load.pipe(Effect.either),
      ),
    ).toMatchObject({
      _tag: "Left",
      left: {
        _tag: "SessionRegistryError",
        message: "The session registry is unavailable.",
      },
    })
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})
