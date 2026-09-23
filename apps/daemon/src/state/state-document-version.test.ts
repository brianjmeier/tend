import { describe, expect, test } from "bun:test"
import { readFile } from "node:fs/promises"
import { join } from "node:path"

import {
  emptyStateDocument,
  type SessionRecord,
  type StateDocument,
} from "./state-document"
import {
  encodeStateDocumentFile,
  restoreStateDocument,
  STATE_DOCUMENT_MIGRATIONS,
  STATE_DOCUMENT_SCHEMA_VERSION,
  StateDocumentNewerError,
} from "./state-document-version"

const NOW = Date.parse("2026-09-03T12:00:00Z")
const BUILD = "0.0.1-alpha.16"
const restore = (raw: unknown) => restoreStateDocument(raw, { now: NOW, buildId: BUILD })

const session = (id: string, extra: Partial<SessionRecord> = {}): SessionRecord => ({
  id,
  displayName: id,
  alive: true,
  machine: "local",
  terminal: "pi",
  terminalSessionId: null,
  token: `tok-${id}`,
  launch: { executable: "pi" },
  card: { context: null, agent: null },
  ...extra,
})

const documentOf = (sessions: SessionRecord[]): StateDocument => ({
  ...emptyStateDocument(),
  revision: 7,
  contexts: [
    { id: "workers", title: "Workers", updatedRevision: 3, draw: null, view: null, pendingVersion: null, conditions: [], sessions },
  ],
})

/** The document as every build before versioning wrote it: no envelope. */
const unversioned = (document: StateDocument): Record<string, unknown> =>
  JSON.parse(JSON.stringify(document))

describe("the ladder", () => {
  test("has one rung per version, contiguous from zero, and ends at the version this build writes", () => {
    expect(STATE_DOCUMENT_MIGRATIONS.map((step) => step.from)).toEqual(
      Array.from({ length: STATE_DOCUMENT_SCHEMA_VERSION }, (_, index) => index),
    )
    expect(STATE_DOCUMENT_MIGRATIONS.every((step) => step.summary.length > 0)).toBe(true)
  })

  test("a current file passes straight to the decoder: no rung runs and the builds are read back", () => {
    const document = documentOf([session("s", { createdAt: "2026-09-01T00:00:00.000Z", lastActiveAt: "2026-09-01T00:00:00.000Z" })])
    const restored = restore(JSON.parse(encodeStateDocumentFile(document, "0.0.1-alpha.15")))
    expect(restored.document).toEqual(document)
    expect(restored.migrations).toEqual([])
    expect(restored.schemaVersion).toBe(STATE_DOCUMENT_SCHEMA_VERSION)
    expect(restored.writtenBy).toBe("0.0.1-alpha.15")
    expect(restored.document.contexts[0]!.sessions[0]).not.toHaveProperty("subtitle")
  })

  test("the file carries the envelope first and the document after it", () => {
    const text = encodeStateDocumentFile(emptyStateDocument(), BUILD)
    expect(text.endsWith("\n")).toBe(true)
    expect(Object.keys(JSON.parse(text)).slice(0, 2)).toEqual(["schemaVersion", "buildId"])
    expect(JSON.parse(text)).toMatchObject({ schemaVersion: STATE_DOCUMENT_SCHEMA_VERSION, buildId: BUILD, revision: 0 })
  })
})

describe("version 0 → 1: the oldest supported document", () => {
  test("an unversioned document climbs every rung and reports them oldest first", () => {
    const restored = restore(unversioned(documentOf([])))
    expect(restored.schemaVersion).toBe(0)
    expect(restored.writtenBy).toBeUndefined()
    expect(restored.migrations.map((step) => step.from)).toEqual([0, 1, 2, 3])
  })

  test("a record from before the clocks is stamped with its first sighting; a stamped one is left alone", () => {
    const stamped = session("new", { createdAt: "2026-09-03T10:00:00.000Z", lastActiveAt: "2026-09-03T11:00:00.000Z" })
    const raw = unversioned(documentOf([session("old"), stamped]))
    const [old, kept] = restore(raw).document.contexts[0]!.sessions
    expect(old).toMatchObject({ createdAt: "2026-09-03T12:00:00.000Z", lastActiveAt: "2026-09-03T12:00:00.000Z" })
    expect(kept).toEqual(stamped)
  })

  test("a record with a creation but no activity takes its creation as its last move", () => {
    const raw = unversioned(documentOf([session("half", { createdAt: "2026-09-03T10:00:00.000Z" })]))
    expect(restore(raw).document.contexts[0]!.sessions[0]).toMatchObject({
      createdAt: "2026-09-03T10:00:00.000Z",
      lastActiveAt: "2026-09-03T10:00:00.000Z",
    })
  })

  test("the archive is stamped too, so a restored record prints an age", () => {
    const raw = unversioned({ ...documentOf([]), archived: [{ contextId: "workers", session: session("shelved") }] })
    expect(restore(raw).document.archived[0]!.session).toMatchObject({
      createdAt: "2026-09-03T12:00:00.000Z",
      lastActiveAt: "2026-09-03T12:00:00.000Z",
    })
  })

  test("a context written before recency existed reads as revision zero", () => {
    const raw = unversioned(documentOf([]))
    delete (raw.contexts as Record<string, unknown>[])[0]!.updatedRevision
    expect(restore(raw).document.contexts[0]!.updatedRevision).toBe(0)
  })

  test("a rung meets a shape it does not know without hiding it from the decoder", () => {
    const { archived: _absent, ...withoutArchive } = unversioned(documentOf([]))
    expect(() => restore(withoutArchive)).toThrow(/is missing "archived"/)
    expect(() => restore({ ...unversioned(documentOf([])), contexts: "nope" })).toThrow(/contexts must be an array/)
    expect(() => restore({ ...unversioned(documentOf([])), contexts: [7] })).toThrow(/contexts\[0\] must be an object/)
  })

  test("what a rung lifts encodes as a current file that restores as itself, with no rung to climb", () => {
    const raw = unversioned(documentOf([session("old")]))
    const once = restore(raw).document
    const again = restore(JSON.parse(encodeStateDocumentFile(once, BUILD)))
    expect(again.migrations).toEqual([])
    expect(again.document).toEqual(once)
  })
})

describe("version 1 → 2: a failed launch names its hand (PR-03)", () => {
  const failed = { verb: "actions.prs.post", input: { pr: 3462 }, at: "2026-09-10T20:00:56.000Z" }
  const versioned = (invocations: Record<string, unknown>): Record<string, unknown> => ({
    ...JSON.parse(encodeStateDocumentFile(documentOf([]), BUILD)),
    schemaVersion: 1,
    invocations,
  })
  const [, rung] = STATE_DOCUMENT_MIGRATIONS

  /* The rung on its own, as history: the 2 → 3 rung then drops every
     `failed` record it wrote, so a restore never shows what it did. */
  test("a record without a caller is the user's; one that names its hand, a result, and a plain refusal are left alone", () => {
    expect(rung!.from).toBe(1)
    const lifted = rung!.apply(
      versioned({
        old: { outcome: "error", message: "GitHub rate limit hit — resting 4m, until 20:04 UTC.", failed },
        agent: { outcome: "error", message: "no", failed: { ...failed, caller: "agent" } },
        plain: { outcome: "error", message: "The PR does not exist." },
        ok: { outcome: "result", result: { sessionId: "s" } },
      }),
      { now: NOW },
    )
    expect(lifted.invocations).toEqual({
      old: { outcome: "error", message: "GitHub rate limit hit — resting 4m, until 20:04 UTC.", failed: { ...failed, caller: "user" } },
      agent: { outcome: "error", message: "no", failed: { ...failed, caller: "agent" } },
      plain: { outcome: "error", message: "The PR does not exist." },
      ok: { outcome: "result", result: { sessionId: "s" } },
    })
  })

  test("a version-1 file climbs through to today with its refusals' outcomes and messages intact", () => {
    const stamped = JSON.stringify(["agent", 3, "actions.prs.post", "inv-1"])
    const restored = restore(
      versioned({
        [stamped]: { outcome: "error", message: "no", failed },
        ok: { outcome: "result", result: { sessionId: "s" } },
      }),
    )
    expect(restored.migrations.map((step) => step.from)).toEqual([1, 2, 3])
    expect(restored.document.invocations).toEqual({
      [stamped]: { outcome: "error", message: "no" },
      ok: { outcome: "result", result: { sessionId: "s" } },
    })
  })
})

describe("version 2 → 3: the retired Inbox feed leaves the document", () => {
  const stamp = "2026-09-13T11:00:00.000Z"
  const row = { id: "ask", kind: "needs", title: "Question", what: "Choose", at: stamp }
  /* The document as a version-2 build wrote it while the feed existed: the
     one user's record and a context's projected rows. */
  const withFeed = (): Record<string, unknown> => {
    const file = JSON.parse(encodeStateDocumentFile(documentOf([]), BUILD)) as Record<string, unknown>
    const [context] = file.contexts as Record<string, unknown>[]
    return {
      ...file,
      schemaVersion: 2,
      contexts: [{ ...context, inboxItems: [row] }],
      inbox: {
        seen: { ask: stamp },
        read: { ask: stamp },
        kept: { ask: { ...row, source: "Workers", contextId: "workers", target: { kind: "page", contextId: "workers" }, needsYou: true } },
      },
    }
  }

  test("the record and every context's rows are dropped; everything else restores exactly", () => {
    const restored = restore(withFeed())
    expect(restored.migrations.map((step) => step.from)).toEqual([2, 3])
    expect(restored.document).not.toHaveProperty("inbox")
    expect(restored.document.contexts[0]).not.toHaveProperty("inboxItems")
    expect(restored.document).toEqual(documentOf([]))
  })

  test("a document that never carried the feed passes the rung unchanged", () => {
    const raw = { ...JSON.parse(encodeStateDocumentFile(documentOf([]), BUILD)), schemaVersion: 2 }
    expect(restore(raw).document).toEqual(documentOf([]))
  })

  test("what the rung lifts writes as a current file that restores as itself", () => {
    const once = restore(withFeed()).document
    const again = restore(JSON.parse(encodeStateDocumentFile(once, BUILD)))
    expect(again.migrations).toEqual([])
    expect(again.document).toEqual(once)
  })

  test("a current file that still carries the feed is refused for what it is, never silently dropped", () => {
    expect(() => restore({ ...withFeed(), schemaVersion: STATE_DOCUMENT_SCHEMA_VERSION })).toThrow(/"inbox"/)
    const { inbox: _inbox, ...rowsOnly } = withFeed()
    expect(() => restore({ ...rowsOnly, schemaVersion: STATE_DOCUMENT_SCHEMA_VERSION })).toThrow(/"inboxItems"/)
  })

  test("a shape the rung does not know is left for the decoder", () => {
    expect(() => restore({ ...withFeed(), contexts: "nope" })).toThrow(/contexts must be an array/)
    expect(() => restore({ ...withFeed(), contexts: [7] })).toThrow(/contexts\[0\] must be an object/)
  })

  test("every failed-launch record goes: a replayable refusal keeps its outcome, message and code; one kept under a minted key goes whole", () => {
    const failed = { verb: "actions.c.explode", input: { pr: 7 }, at: stamp, caller: "user" }
    const stamped = JSON.stringify(["user", "inv-explode"])
    const retained = JSON.stringify(["device", "phone-1", "inv-held"])
    const minted = "8d0c9a5e-2f7b-4c1e-9a53-0f6d3b2a1c4e"
    const restored = restore({
      ...withFeed(),
      invocations: {
        [stamped]: { outcome: "error", message: "The action could not complete.", failed },
        [retained]: { outcome: "error", message: "held", code: "station-held-elsewhere", failed: { ...failed, caller: "device" } },
        [minted]: { outcome: "error", message: "The action could not complete.", failed },
        plain: { outcome: "error", message: "The PR does not exist." },
        ok: { outcome: "result", result: { sessionId: "s" } },
      },
      retainedInvocations: [retained],
    })
    expect(restored.document.invocations).toEqual({
      [stamped]: { outcome: "error", message: "The action could not complete." },
      [retained]: { outcome: "error", message: "held", code: "station-held-elsewhere" },
      plain: { outcome: "error", message: "The PR does not exist." },
      ok: { outcome: "result", result: { sessionId: "s" } },
    })
    expect(restored.document.retainedInvocations).toEqual([retained])
  })

  test("a current file that still carries a failed-launch record is refused for what it is", () => {
    const failed = { verb: "actions.c.explode", input: {}, at: stamp, caller: "user" }
    const raw = { ...JSON.parse(encodeStateDocumentFile(documentOf([]), BUILD)), invocations: { odd: { outcome: "error", message: "no", failed } } }
    expect(() => restore(raw)).toThrow(/"failed"/)
  })

  test("the pre-attention document (CFG-04's fixture) climbs every rung and restores without the feed", async () => {
    const raw = JSON.parse(await readFile(join(import.meta.dir, "fixtures", "inbox-before-attention.json"), "utf8")) as Record<string, unknown>
    expect(raw).toHaveProperty("inbox")
    expect((raw.contexts as Record<string, unknown>[]).some((context) => Object.hasOwn(context, "inboxItems"))).toBe(true)
    const restored = restore(raw)
    expect(restored.schemaVersion).toBe(0)
    expect(restored.migrations.map((step) => step.from)).toEqual([0, 1, 2, 3])
    expect(restored.document).not.toHaveProperty("inbox")
    expect(restored.document.contexts.map((context) => context.id)).toEqual((raw.contexts as Array<{ id: string }>).map((context) => context.id))
    for (const context of restored.document.contexts) expect(context).not.toHaveProperty("inboxItems")
  })
})

describe("version 3 → 4: requests arrive, none standing", () => {
  test("a version-3 file (the fixture main wrote) gains an empty request list and nothing else", async () => {
    const raw = JSON.parse(await readFile(join(import.meta.dir, "fixtures", "v3-before-requests.json"), "utf8")) as Record<string, unknown>
    expect(raw.schemaVersion).toBe(3)
    expect(raw).not.toHaveProperty("requests")
    const restored = restore(raw)
    expect(restored.schemaVersion).toBe(3)
    expect(restored.migrations.map((step) => step.from)).toEqual([3])
    expect(restored.document.requests).toEqual([])
    const { schemaVersion: _version, buildId: _build, ...document } = raw
    expect(restored.document).toEqual({ ...(document as unknown as StateDocument), requests: [] })
  })

  test("what the rung lifts writes as a current file that restores as itself", async () => {
    const raw = JSON.parse(await readFile(join(import.meta.dir, "fixtures", "v3-before-requests.json"), "utf8")) as Record<string, unknown>
    const once = restore(raw).document
    const again = restore(JSON.parse(encodeStateDocumentFile(once, BUILD)))
    expect(again.migrations).toEqual([])
    expect(again.document).toEqual(once)
  })

  test("the strict decoder never backfills: a current file without the list is refused by name", () => {
    const { requests: _requests, ...rest } = JSON.parse(encodeStateDocumentFile(documentOf([]), BUILD)) as Record<string, unknown>
    expect(() => restore(rest)).toThrow(/"requests"/)
  })

  const request = {
    id: "req-1",
    from: { kind: "context", contextId: "backlog" },
    to: "workers",
    kind: "delegate",
    input: { goal: "ship it", refs: [] },
    openedAt: "2026-09-23T10:00:00.000Z",
    openedRevision: 5,
    outcome: { state: "pending" },
  }
  const withRequests = (requests: unknown[]): Record<string, unknown> => ({
    ...JSON.parse(encodeStateDocumentFile(documentOf([]), BUILD)),
    requests,
  })

  test("a current file's requests restore whole, input and outcome opaque", () => {
    const settled = { ...request, id: "req-2", openedRevision: 6, outcome: { state: "settled", result: { slot: "a" }, at: "2026-09-23T10:01:00.000Z" } }
    const refused = { ...request, id: "req-3", openedRevision: 7, from: { kind: "user" }, outcome: { state: "refused", refusal: "No room.", at: "2026-09-23T10:02:00.000Z" } }
    expect(restore(withRequests([request, settled, refused])).document.requests).toEqual([request, settled, refused] as never)
  })

  test("a malformed request record is refused for what it is", () => {
    const refuses = (record: unknown, pattern: RegExp) => expect(() => restore(withRequests([record]))).toThrow(pattern)
    refuses({ ...request, extra: true }, /requests\[0\] carries an unknown key "extra"/)
    refuses({ ...request, kind: "Delegate" }, /requests\[0\]\.kind/)
    refuses({ ...request, id: "has space" }, /requests\[0\]\.id/)
    refuses({ ...request, from: { kind: "robot" } }, /requests\[0\]\.from\.kind/)
    refuses({ ...request, openedRevision: 0 }, /requests\[0\]\.openedRevision/)
    refuses({ ...request, openedRevision: 8 }, /requests\[0\]\.openedRevision is newer than the document/)
    refuses({ ...request, openedAt: "yesterday" }, /requests\[0\]\.openedAt must be a date/)
    refuses({ ...request, outcome: { state: "pending", at: "2026-09-23T10:01:00.000Z" } }, /requests\[0\]\.outcome carries an unknown key "at"/)
    refuses({ ...request, outcome: { state: "settled", at: "2026-09-23T10:01:00.000Z" } }, /requests\[0\]\.outcome is missing "result"/)
    refuses({ ...request, outcome: { state: "refused", refusal: "a\nb", at: "2026-09-23T10:01:00.000Z" } }, /requests\[0\]\.outcome\.refusal must be one line/)
    refuses({ ...request, outcome: { state: "later" } }, /requests\[0\]\.outcome\.state/)
    const { input: _input, ...withoutInput } = request
    refuses(withoutInput, /requests\[0\] is missing "input"/)
  })

  test("the list is one total order: a repeated id or a revision out of order is refused", () => {
    expect(() => restore(withRequests([request, { ...request, openedRevision: 6 }]))).toThrow(/the request "req-1" is recorded twice/)
    expect(() => restore(withRequests([{ ...request, openedRevision: 6 }, { ...request, id: "req-2", openedRevision: 5 }]))).toThrow(/requests are not in ascending openedRevision order/)
  })
})

describe("a document a newer build wrote", () => {
  test("is refused with both schema versions and both builds named, as its own error", () => {
    const raw = { ...unversioned(emptyStateDocument()), schemaVersion: STATE_DOCUMENT_SCHEMA_VERSION + 1, buildId: "0.0.9" }
    let caught: unknown
    try {
      restore(raw)
    } catch (error) {
      caught = error
    }
    expect(caught).toBeInstanceOf(StateDocumentNewerError)
    const refusal = caught as StateDocumentNewerError
    expect(refusal.fileVersion).toBe(STATE_DOCUMENT_SCHEMA_VERSION + 1)
    expect(refusal.understoodVersion).toBe(STATE_DOCUMENT_SCHEMA_VERSION)
    expect(refusal.writtenBy).toBe("0.0.9")
    expect(refusal.thisBuild).toBe(BUILD)
    expect(refusal.message).toContain(`schema version ${STATE_DOCUMENT_SCHEMA_VERSION + 1}, written by build 0.0.9`)
    expect(refusal.message).toContain(`this build (${BUILD}) understands schema version ${STATE_DOCUMENT_SCHEMA_VERSION}`)
    expect(refusal.message).toContain("not corrupt")
  })

  test("is refused by build order at the current schema too: a newer build's document is never rewritten by an older one", () => {
    /* The schema is compared first; then the build, in SemVer order with
       prereleases (CS-04's rule, shared through packages/protocol). */
    expect(() => restore({ ...unversioned(emptyStateDocument()), schemaVersion: STATE_DOCUMENT_SCHEMA_VERSION + 1, buildId: "0.0.0" }))
      .toThrow(StateDocumentNewerError)
    let caught: unknown
    try {
      restore({ ...unversioned(emptyStateDocument()), schemaVersion: STATE_DOCUMENT_SCHEMA_VERSION, buildId: "0.0.1-alpha.17" })
    } catch (error) {
      caught = error
    }
    expect(caught).toBeInstanceOf(StateDocumentNewerError)
    const refusal = caught as StateDocumentNewerError
    expect(refusal.fileVersion).toBe(STATE_DOCUMENT_SCHEMA_VERSION)
    expect(refusal.writtenBy).toBe("0.0.1-alpha.17")
    expect(refusal.thisBuild).toBe(BUILD)
    expect(refusal.message).toContain("last written by build 0.0.1-alpha.17")
    expect(refusal.message).toContain(`this build (${BUILD}) is older`)
    expect(refusal.message).toContain("not corrupt")
    /* A release outranks its prereleases; an older prerelease and the same build are fine. */
    expect(() => restore({ ...unversioned(emptyStateDocument()), schemaVersion: STATE_DOCUMENT_SCHEMA_VERSION, buildId: "0.0.1" }))
      .toThrow(StateDocumentNewerError)
    expect(restore({ ...unversioned(emptyStateDocument()), schemaVersion: STATE_DOCUMENT_SCHEMA_VERSION, buildId: "0.0.1-alpha.15" }).document)
      .toEqual(emptyStateDocument())
    expect(restore({ ...unversioned(emptyStateDocument()), schemaVersion: STATE_DOCUMENT_SCHEMA_VERSION, buildId: BUILD }).document)
      .toEqual(emptyStateDocument())
  })

  test("a build id that is not a version orders nothing, so the document is read", () => {
    expect(restore({ ...unversioned(emptyStateDocument()), schemaVersion: STATE_DOCUMENT_SCHEMA_VERSION, buildId: "dev" }).writtenBy).toBe("dev")
    expect(restoreStateDocument({ ...unversioned(emptyStateDocument()), schemaVersion: STATE_DOCUMENT_SCHEMA_VERSION, buildId: "0.0.2" }, { now: NOW, buildId: "test" }).writtenBy).toBe("0.0.2")
  })
})

/* PR #101 (CS-04) stamped the build that last wrote the document on the
   document itself, as `writerBuild`, and refused to open it under an older
   build. The envelope's `buildId` is that same fact; the 0 → 1 rung moves
   it there so the strict decoder never meets the stamp. */
describe("a document from the build that stamped writerBuild (#101)", () => {
  const legacy = async (): Promise<Record<string, unknown>> =>
    JSON.parse(await readFile(join(import.meta.dir, "fixtures", "writer-build-before-envelope.json"), "utf8"))

  test("is read by a newer build: the stamp is consumed into the envelope and the document restores whole", async () => {
    const raw = await legacy()
    const restored = restoreStateDocument(raw, { now: NOW, buildId: "0.0.1-alpha.17" })
    expect(restored.schemaVersion).toBe(0)
    expect(restored.writtenBy).toBe("0.0.1-alpha.16")
    expect(restored.migrations.map((step) => step.from)).toEqual([0, 1, 2, 3])
    expect(restored.document).not.toHaveProperty("writerBuild")
    expect(restored.document.revision).toBe(42)
    expect(restored.document.contexts[0]!.sessions[0]).toMatchObject({ id: "sess-1", createdAt: "2026-09-09T10:00:00.000Z" })
    /* Its empty Inbox record goes with the 2 → 3 rung, the 3 → 4 rung adds
       the empty request list, and the rest is whole. */
    expect(raw).toHaveProperty("inbox")
    const { writerBuild: _stamp, inbox: _inbox, ...document } = raw
    expect(restored.document).toEqual({ ...(document as unknown as StateDocument), requests: [] })
  })

  test("the reviewer's reproduction: a document of this shape is never an unknown key", async () => {
    const legacy = { ...unversioned(emptyStateDocument()), writerBuild: "0.0.1-alpha.16" }
    expect(() => restoreStateDocument(legacy, { now: 0, buildId: "0.0.1-alpha.17" })).not.toThrow()
  })

  test("keeps #101's downgrade safety: an older build refuses it, naming both builds, and never as corruption", async () => {
    const raw = await legacy()
    let caught: unknown
    try {
      restoreStateDocument(raw, { now: NOW, buildId: "0.0.1-alpha.15" })
    } catch (error) {
      caught = error
    }
    expect(caught).toBeInstanceOf(StateDocumentNewerError)
    const refusal = caught as StateDocumentNewerError
    expect(refusal.fileVersion).toBe(0)
    expect(refusal.writtenBy).toBe("0.0.1-alpha.16")
    expect(refusal.thisBuild).toBe("0.0.1-alpha.15")
    expect(refusal.message).toContain("0.0.1-alpha.16")
    expect(refusal.message).toContain("0.0.1-alpha.15")
  })

  test("what the rung lifts is written under the envelope and reads back as current, stamp gone", async () => {
    const once = restoreStateDocument(await legacy(), { now: NOW, buildId: "0.0.1-alpha.17" }).document
    const file = JSON.parse(encodeStateDocumentFile(once, "0.0.1-alpha.17"))
    expect(file).not.toHaveProperty("writerBuild")
    const again = restoreStateDocument(file, { now: NOW, buildId: "0.0.1-alpha.17" })
    expect(again.migrations).toEqual([])
    expect(again.writtenBy).toBe("0.0.1-alpha.17")
    expect(again.document).toEqual(once)
  })

  test("a stamp that is not a build identity is refused for what it is", async () => {
    expect(() => restoreStateDocument({ ...unversioned(emptyStateDocument()), writerBuild: 7 }, { now: NOW, buildId: BUILD }))
      .toThrow(/writerBuild must be a build identity/)
  })
})

describe("the envelope is checked as strictly as the document", () => {
  test("a version that is not a positive integer is refused", () => {
    for (const schemaVersion of [0, -1, 1.5, "1", null]) {
      expect(() => restore({ ...unversioned(emptyStateDocument()), schemaVersion, buildId: BUILD }))
        .toThrow(/schemaVersion must be a positive integer/)
    }
  })

  test("a versioned document must name its writing build; an unversioned one may not", () => {
    expect(() => restore({ ...unversioned(emptyStateDocument()), schemaVersion: 1 })).toThrow(/"buildId"/)
    expect(() => restore({ ...unversioned(emptyStateDocument()), schemaVersion: 1, buildId: "" })).toThrow(/"buildId"/)
    expect(() => restore({ ...unversioned(emptyStateDocument()), buildId: BUILD })).toThrow(/"buildId" without "schemaVersion"/)
  })

  test("anything but an object is refused before the ladder", () => {
    expect(() => restore(null)).toThrow(/must be an object/)
    expect(() => restore([])).toThrow(/must be an object/)
  })
})
