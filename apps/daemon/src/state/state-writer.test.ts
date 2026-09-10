import { beforeEach, afterEach as afterRuntimeTest } from "bun:test"
import { createDaemonRuntime, type DaemonRuntime } from "../runtime/daemon-runtime"
import { describe, expect, test } from "bun:test"
import {
  chmod,
  lstat,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  symlink,
  writeFile,
} from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import {
  emptyStateDocument,
  type ContextRecord,
  type StateDocument,
} from "./state-document"
import { openStateWriter, STATE_DOCUMENT_FILENAME } from "./state-writer"

let runtime: DaemonRuntime
beforeEach(() => { runtime = createDaemonRuntime() })
afterRuntimeTest(async () => { await runtime.dispose() })

const temporaryStateDirectory = () => mkdtemp(join(tmpdir(), "tend-state-"))

/** A bare context record for tests that need somewhere to write. */
const bareContext = (id: string): ContextRecord => ({
  id,
  title: id,
  updatedRevision: 0,
  draw: null,
  view: null,
  pendingVersion: null,
  conditions: [],
  sessions: [],
})

const bareSession = () => ({
  id: "sess-1",
  displayName: "Worker one",
  alive: true,
  machine: "local",
  terminal: "fake",
  terminalSessionId: "fake-sess-1",
  token: "private-one",
  launch: { executable: "sh" },
  card: { context: null, agent: null },
})

const withContexts = (
  document: StateDocument,
  contexts: ContextRecord[],
): StateDocument => ({ ...document, contexts })

describe("openStateWriter", () => {
  test("an empty directory opens to the empty document", async () => {
    const directory = await temporaryStateDirectory()
    const writer = await openStateWriter({ scope: runtime.scope("writer"), stateDirectory: directory })
    expect(writer.current()).toEqual(emptyStateDocument())
    await writer.close()
  })

  test("a public state directory is refused without changing it", async () => {
    const directory = await temporaryStateDirectory()
    await chmod(directory, 0o755)

    await expect(openStateWriter({ scope: runtime.scope("writer"), stateDirectory: directory })).rejects.toThrow(
      "The Tend state directory is not private.",
    )

    expect((await lstat(directory)).mode & 0o777).toBe(0o755)
    expect(await readdir(directory)).toEqual([])
  })

  test("a linked state directory is refused without writing through it", async () => {
    const root = await temporaryStateDirectory()
    const target = join(root, "target")
    const linked = join(root, "linked")
    await mkdir(target, { mode: 0o700 })
    await symlink(target, linked)

    await expect(openStateWriter({ scope: runtime.scope("writer"), stateDirectory: linked })).rejects.toThrow(
      "The Tend state directory is not private.",
    )

    expect(await readdir(target)).toEqual([])
  })

  test("a corrupt state document refuses to open, speakably", async () => {
    const directory = await temporaryStateDirectory()
    await writeFile(join(directory, STATE_DOCUMENT_FILENAME), "not json {")
    await expect(openStateWriter({ scope: runtime.scope("writer"), stateDirectory: directory })).rejects.toThrow(
      /state document/,
    )
  })

  test("a well-formed file of the wrong shape refuses to open", async () => {
    const directory = await temporaryStateDirectory()
    await writeFile(
      join(directory, STATE_DOCUMENT_FILENAME),
      JSON.stringify({ revision: 0, contexts: [], invocations: {}, extra: 1 }),
    )
    await expect(openStateWriter({ scope: runtime.scope("writer"), stateDirectory: directory })).rejects.toThrow(
      /extra/,
    )
  })
})

describe("the writer's build stamp (CS-04)", () => {
  test("a committed document records the build that wrote it", async () => {
    const directory = await temporaryStateDirectory()
    const writer = await openStateWriter({
      scope: runtime.scope("writer"),
      stateDirectory: directory,
      buildId: "0.0.1-alpha.16",
    })
    expect(writer.current().writerBuild).toBeUndefined()
    const applied = await writer.write((document) =>
      withContexts(document, [bareContext("c")]),
    )
    expect(applied.writerBuild).toBe("0.0.1-alpha.16")
    const onDisk = JSON.parse(
      await readFile(join(directory, STATE_DOCUMENT_FILENAME), "utf8"),
    )
    expect(onDisk.writerBuild).toBe("0.0.1-alpha.16")
    await writer.close()
  })

  test("a newer build takes over a document an older one wrote", async () => {
    const directory = await temporaryStateDirectory()
    const older = await openStateWriter({
      scope: runtime.scope("writer"),
      stateDirectory: directory,
      buildId: "0.0.1-alpha.15",
    })
    await older.write((document) => withContexts(document, [bareContext("c")]))
    await older.close()

    const newer = await openStateWriter({
      scope: runtime.scope("writer"),
      stateDirectory: directory,
      buildId: "0.0.1-alpha.16",
    })
    expect(newer.current().writerBuild).toBe("0.0.1-alpha.15")
    const applied = await newer.write((document) => document)
    expect(applied.writerBuild).toBe("0.0.1-alpha.16")
    await newer.close()
  })

  test("an older build refuses to write a document a newer one wrote, naming both", async () => {
    const directory = await temporaryStateDirectory()
    const newer = await openStateWriter({
      scope: runtime.scope("writer"),
      stateDirectory: directory,
      buildId: "0.0.1-alpha.16",
    })
    await newer.write((document) => withContexts(document, [bareContext("c")]))
    await newer.close()
    const before = await readFile(join(directory, STATE_DOCUMENT_FILENAME), "utf8")

    await expect(
      openStateWriter({
        scope: runtime.scope("writer"),
        stateDirectory: directory,
        buildId: "0.0.1-alpha.15",
      }),
    ).rejects.toThrow(
      `The state document at ${join(directory, STATE_DOCUMENT_FILENAME)} was last written by Tend 0.0.1-alpha.16; this Tend is 0.0.1-alpha.15 and refuses to write it. Run Tend 0.0.1-alpha.16 or newer, or restore the state backed up with 0.0.1-alpha.15.`,
    )
    expect(await readFile(join(directory, STATE_DOCUMENT_FILENAME), "utf8")).toBe(before)
  })

  test("a document with no stamp opens under any build and is stamped by its next write", async () => {
    const directory = await temporaryStateDirectory()
    await writeFile(
      join(directory, STATE_DOCUMENT_FILENAME),
      JSON.stringify({ ...emptyStateDocument(), revision: 3 }),
    )
    const writer = await openStateWriter({
      scope: runtime.scope("writer"),
      stateDirectory: directory,
      buildId: "0.0.1-alpha.2",
    })
    expect(writer.current().writerBuild).toBeUndefined()
    const applied = await writer.write((document) => document)
    expect(applied).toMatchObject({ revision: 4, writerBuild: "0.0.1-alpha.2" })
    await writer.close()
  })

  test("a malformed stamp refuses loudly rather than booting unstamped", async () => {
    const directory = await temporaryStateDirectory()
    await writeFile(
      join(directory, STATE_DOCUMENT_FILENAME),
      JSON.stringify({ ...emptyStateDocument(), writerBuild: "not a build" }),
    )
    await expect(
      openStateWriter({ scope: runtime.scope("writer"), stateDirectory: directory }),
    ).rejects.toThrow(/writerBuild/)
  })
})

describe("write", () => {
  test("a write applies, bumps the revision by one, and answers the applied document", async () => {
    const directory = await temporaryStateDirectory()
    const writer = await openStateWriter({ scope: runtime.scope("writer"), stateDirectory: directory })
    const applied = await writer.write((document) =>
      withContexts(document, [bareContext("c")]),
    )
    expect(applied.revision).toBe(1)
    expect(applied.contexts.map((context) => context.id)).toEqual(["c"])
    expect(writer.current()).toEqual(applied)
    await writer.close()
  })

  test("context recency advances only for user-visible context changes", async () => {
    const directory = await temporaryStateDirectory()
    const writer = await openStateWriter({ scope: runtime.scope("writer"), stateDirectory: directory })
    await writer.write((document) =>
      withContexts(document, [
        { ...bareContext("a"), sessions: [bareSession()] },
        bareContext("b"),
      ]),
    )
    expect(writer.current().contexts.map((context) => context.updatedRevision)).toEqual([
      1, 1,
    ])

    await writer.write((document) => ({
      ...document,
      contexts: document.contexts.map((context) =>
        context.id === "a"
          ? {
              ...context,
              sessions: context.sessions.map((session) => ({
                ...session,
                token: "private-two",
                terminalSessionId: "fake-sess-1-replaced",
                launch: { executable: "zsh" },
              })),
            }
          : context,
      ),
    }))
    expect(writer.current().contexts.map((context) => context.updatedRevision)).toEqual([
      1, 1,
    ])

    await writer.write((document) => ({
      ...document,
      contexts: document.contexts.map((context) =>
        context.id === "b" ? { ...context, draw: { stage: "active" } } : context,
      ),
    }))
    expect(writer.current().contexts.map((context) => context.updatedRevision)).toEqual([
      1, 3,
    ])

    await writer.write((document) => {
      const session = document.contexts[0]!.sessions[0]!
      return {
        ...document,
        contexts: document.contexts.map((context) =>
          context.id === "a"
            ? { ...context, sessions: [] }
            : { ...context, sessions: [session] },
        ),
      }
    })
    expect(writer.current().contexts.map((context) => context.updatedRevision)).toEqual([
      4, 4,
    ])
    await writer.close()
  })

  test("JSON-equivalent opaque draws keep their recency across restore", async () => {
    const directory = await temporaryStateDirectory()
    const first = await openStateWriter({ scope: runtime.scope("writer"), stateDirectory: directory })
    await first.write((document) =>
      withContexts(document, [
        {
          ...bareContext("c"),
          draw: { stage: "active", detail: { one: 1, two: 2 } },
        },
      ]),
    )
    await first.close()

    const restored = await openStateWriter({ scope: runtime.scope("writer"), stateDirectory: directory })
    const nullPrototypeDetail = Object.assign(Object.create(null), {
      two: 2,
      one: 1,
    })
    const nullPrototypeDraw = Object.assign(Object.create(null), {
      detail: nullPrototypeDetail,
      stage: "active",
    })
    await restored.write((document) => ({
      ...document,
      contexts: document.contexts.map((context) => ({
        ...context,
        draw: nullPrototypeDraw,
      })),
    }))

    expect(restored.current().contexts[0]?.updatedRevision).toBe(1)
    await restored.close()
  })

  test("a resolved write is on disk — accept means committed", async () => {
    const directory = await temporaryStateDirectory()
    const writer = await openStateWriter({ scope: runtime.scope("writer"), stateDirectory: directory })
    await writer.write((document) => withContexts(document, [bareContext("c")]))
    const onDisk = JSON.parse(
      await readFile(join(directory, STATE_DOCUMENT_FILENAME), "utf8"),
    )
    expect(onDisk.revision).toBe(1)
    expect(onDisk.contexts[0].id).toBe("c")
    await writer.close()
  })

  test("state replacement is private and never follows an abandoned predictable temp symlink", async () => {
    const directory = await temporaryStateDirectory()
    const outside = join(directory, "unrelated")
    await writeFile(outside, "keep me")
    await symlink(outside, join(directory, `${STATE_DOCUMENT_FILENAME}.tmp`))
    const writer = await openStateWriter({ scope: runtime.scope("writer"), stateDirectory: directory })
    await writer.write((document) => withContexts(document, [bareContext("c")]))
    expect(await readFile(outside, "utf8")).toBe("keep me")
    expect((await lstat(join(directory, STATE_DOCUMENT_FILENAME))).mode & 0o777).toBe(0o600)
    await writer.close()
  })

  test("the revision is the writer's to bump — an update cannot fake one", async () => {
    const directory = await temporaryStateDirectory()
    const writer = await openStateWriter({ scope: runtime.scope("writer"), stateDirectory: directory })
    const applied = await writer.write((document) => ({
      ...document,
      revision: 999,
    }))
    expect(applied.revision).toBe(1)
    await writer.close()
  })

  test("an update can derive the revision that its serialized write will accept", async () => {
    const directory = await temporaryStateDirectory()
    const writer = await openStateWriter({ scope: runtime.scope("writer"), stateDirectory: directory })
    let serializedRevision = -1
    let derivedRevision = -1

    const applied = await writer.write((document) => {
      serializedRevision = document.revision
      derivedRevision = document.revision + 1
      return withContexts(document, [bareContext("c")])
    })

    expect(serializedRevision).toBe(0)
    expect(derivedRevision).toBe(1)
    expect(applied.revision).toBe(derivedRevision)
    expect(writer.current()).toBe(applied)
    await writer.close()
  })

  test("concurrent writes apply one at a time, in call order", async () => {
    const directory = await temporaryStateDirectory()
    const writer = await openStateWriter({ scope: runtime.scope("writer"), stateDirectory: directory })
    const writes = Array.from({ length: 10 }, (_, index) =>
      writer.write((document) =>
        withContexts(document, [
          ...document.contexts,
          bareContext(`c${index}`),
        ]),
      ),
    )
    const results = await Promise.all(writes)
    expect(results.map((document) => document.revision)).toEqual([
      1, 2, 3, 4, 5, 6, 7, 8, 9, 10,
    ])
    expect(writer.current().contexts.map((context) => context.id)).toEqual([
      "c0",
      "c1",
      "c2",
      "c3",
      "c4",
      "c5",
      "c6",
      "c7",
      "c8",
      "c9",
    ])
    await writer.close()
  })

  test("a conditional no-op is serialized without persistence or revision churn", async () => {
    const directory = await temporaryStateDirectory()
    const writer = await openStateWriter({ scope: runtime.scope("writer"), stateDirectory: directory })
    await writer.write((document) => withContexts(document, [bareContext("c")]))
    const standing = writer.current()

    const answered = await writer.writeIfChanged(() => undefined)

    expect(answered).toBe(standing)
    expect(writer.current().revision).toBe(standing.revision)
    await writer.close()
  })

  test("the current document is immutable — mutation throws", async () => {
    const directory = await temporaryStateDirectory()
    const writer = await openStateWriter({ scope: runtime.scope("writer"), stateDirectory: directory })
    await writer.write((document) => withContexts(document, [bareContext("c")]))
    const document = writer.current()
    expect(() => {
      ;(document.contexts as ContextRecord[]).push(bareContext("d"))
    }).toThrow(TypeError)
    expect(() => {
      ;(document.contexts[0] as { title: string }).title = "mutated"
    }).toThrow(TypeError)
    await writer.close()
  })

  test("a throwing update rejects that write and applies nothing", async () => {
    const directory = await temporaryStateDirectory()
    const writer = await openStateWriter({ scope: runtime.scope("writer"), stateDirectory: directory })
    await expect(
      writer.write(() => {
        throw new Error("The update could not decide.")
      }),
    ).rejects.toThrow("The update could not decide.")
    const applied = await writer.write((document) =>
      withContexts(document, [bareContext("after")]),
    )
    expect(applied.revision).toBe(1)
    await writer.close()
  })

  test("a write after close is refused speakably", async () => {
    const directory = await temporaryStateDirectory()
    const writer = await openStateWriter({ scope: runtime.scope("writer"), stateDirectory: directory })
    await writer.close()
    await expect(
      writer.write((document) => document),
    ).rejects.toThrow(/closed/)
  })

  test("persistence leaves no temporary files behind", async () => {
    const directory = await temporaryStateDirectory()
    const writer = await openStateWriter({ scope: runtime.scope("writer"), stateDirectory: directory })
    await writer.write((document) => withContexts(document, [bareContext("c")]))
    await writer.close()
    expect(await readdir(directory)).toEqual([STATE_DOCUMENT_FILENAME])
  })

  test("a publication handoff defect cannot reject or hide an accepted write", async () => {
    const directory = await temporaryStateDirectory()
    const failures: unknown[] = []
    const writer = await openStateWriter({ scope: runtime.scope("writer"),
      stateDirectory: directory,
      onPublicationFailure: (error) => failures.push(error),
    })
    const seen: number[] = []
    writer.subscribe((document) => seen.push(document.revision))

    const applied = await writer.write(
      (document) => withContexts(document, [bareContext("c")]),
      () => {
        throw new Error("activation handoff defect")
      },
    )

    expect(applied.revision).toBe(1)
    expect(writer.current()).toEqual(applied)
    expect(seen).toEqual([1])
    expect(failures).toHaveLength(1)
    expect((failures[0] as Error).message).toBe("activation handoff defect")
    await writer.close()
  })
})

describe("subscribe", () => {
  test("a subscriber sees every committed document, in order", async () => {
    const directory = await temporaryStateDirectory()
    const writer = await openStateWriter({ scope: runtime.scope("writer"), stateDirectory: directory })
    const seen: number[] = []
    const unsubscribe = writer.subscribe((document) => {
      seen.push(document.revision)
    })
    await writer.write((document) => withContexts(document, [bareContext("a")]))
    await writer.write((document) => withContexts(document, [bareContext("b")]))
    expect(seen).toEqual([1, 2])
    unsubscribe()
    await writer.write((document) => withContexts(document, [bareContext("c")]))
    expect(seen).toEqual([1, 2])
    await writer.close()
  })
})

describe("subscribe isolation", () => {
  test("a throwing listener neither rejects the committed write nor starves the rest", async () => {
    const directory = await temporaryStateDirectory()
    const writer = await openStateWriter({ scope: runtime.scope("writer"), stateDirectory: directory })
    const seen: number[] = []
    writer.subscribe(() => {
      throw new Error("a broken subscriber")
    })
    writer.subscribe((document) => {
      seen.push(document.revision)
    })
    const applied = await writer.write((document) =>
      withContexts(document, [bareContext("c")]),
    )
    expect(applied.revision).toBe(1)
    expect(seen).toEqual([1])
    await writer.close()
  })
})

describe("restore", () => {
  test("a replacement writer restores the document — the board survives retirement, draws included", async () => {
    const directory = await temporaryStateDirectory()
    const first = await openStateWriter({ scope: runtime.scope("writer"), stateDirectory: directory })
    await first.write((document) =>
      withContexts(document, [
        { ...bareContext("c"), draw: { survives: true } },
      ]),
    )
    await first.close()

    const second = await openStateWriter({ scope: runtime.scope("writer"), stateDirectory: directory })
    expect(second.current().revision).toBe(1)
    expect(second.current().contexts[0].draw).toEqual({ survives: true })

    const applied = await second.write((document) => document)
    expect(applied.revision).toBe(2)
    await second.close()
  })
})

test("an undefined publication failure is reported after all subscribers see the accepted revision", async () => {
  const failures: unknown[] = []
  const seen: number[] = []
  const writer = await openStateWriter({ scope: runtime.scope("writer"), stateDirectory: await temporaryStateDirectory(), onPublicationFailure: error => { failures.push(error) } })
  writer.subscribe(document => { seen.push(document.revision) })
  const accepted = writer.write(document => document, () => { throw undefined })
  await writer.close()
  expect((await accepted).revision).toBe(1)
  expect(seen).toEqual([1])
  expect(failures).toHaveLength(1)
  expect(failures[0]).toBeUndefined()
})
