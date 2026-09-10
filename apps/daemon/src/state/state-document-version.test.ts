import { describe, expect, test } from "bun:test"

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
    const restored = restore(JSON.parse(encodeStateDocumentFile(document, "0.0.2")))
    expect(restored.document).toEqual(document)
    expect(restored.migrations).toEqual([])
    expect(restored.schemaVersion).toBe(STATE_DOCUMENT_SCHEMA_VERSION)
    expect(restored.writtenBy).toBe("0.0.2")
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
    expect(restored.migrations.map((step) => step.from)).toEqual([0])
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

  test("a kept inbox copy without stored attention bears its kind's default: needs asks, everything else is news", () => {
    const stamp = "2026-09-03T11:00:00.000Z"
    const copy = (id: string, kind: string) => ({
      id, kind, title: id, what: "w", source: "S", contextId: "c", at: stamp, target: { kind: "page", contextId: "c" },
    })
    const raw = {
      ...unversioned(documentOf([])),
      inbox: {
        seen: {},
        read: { a: stamp, b: stamp, c: stamp },
        kept: { a: copy("a", "needs"), b: copy("b", "pr"), c: { ...copy("c", "pr"), needsYou: true } },
      },
    }
    const kept = restore(raw).document.inbox!.kept
    expect([kept.a!.needsYou, kept.b!.needsYou, kept.c!.needsYou]).toEqual([true, false, true])
  })

  test("a rung meets a shape it does not know without hiding it from the decoder", () => {
    const { archived: _absent, ...withoutArchive } = unversioned(documentOf([]))
    expect(() => restore(withoutArchive)).toThrow(/is missing "archived"/)
    expect(() => restore({ ...unversioned(documentOf([])), contexts: "nope" })).toThrow(/contexts must be an array/)
    expect(() => restore({ ...unversioned(documentOf([])), contexts: [7] })).toThrow(/contexts\[0\] must be an object/)
    expect(() => restore({ ...unversioned(documentOf([])), inbox: { seen: {}, read: {}, kept: { x: 1 } } })).toThrow(/kept\["x"\] must be an object/)
  })

  test("what a rung lifts encodes as a current file that restores as itself, with no rung to climb", () => {
    const raw = unversioned(documentOf([session("old")]))
    const once = restore(raw).document
    const again = restore(JSON.parse(encodeStateDocumentFile(once, BUILD)))
    expect(again.migrations).toEqual([])
    expect(again.document).toEqual(once)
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

  test("is judged on the version alone, never on the build string's order", () => {
    /* CS-04 orders builds; here an older-looking build at a newer schema is
       still newer, and a newer-looking build at the current schema is fine. */
    expect(() => restore({ ...unversioned(emptyStateDocument()), schemaVersion: STATE_DOCUMENT_SCHEMA_VERSION + 1, buildId: "0.0.0" }))
      .toThrow(StateDocumentNewerError)
    expect(restore({ ...unversioned(emptyStateDocument()), schemaVersion: STATE_DOCUMENT_SCHEMA_VERSION, buildId: "99.0.0" }).document)
      .toEqual(emptyStateDocument())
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
