import { describe, expect, test } from "bun:test"
import { readFile } from "node:fs/promises"
import { join } from "node:path"

import { GLANCE_LINE_MAX } from "../../../../packages/protocol/src/wire-vocabulary"
import type { BoardRecord } from "../../../../packages/boards/src/board-geometry"
import {
  TRANSCRIPT_MAX_ROWS, TRANSCRIPT_MAX_BYTES,
  emptyStateDocument,
  type ConfiguredLaunchSessionRecord,
  type RawLaunchSessionRecord,
  type SessionRecord,
  type StateDocument,
} from "./state-document"
import {
  encodeStateDocumentFile,
  migrationNote,
  NO_ADDED_ACCOUNTS,
  restoreStateDocument,
  STATE_DOCUMENT_MIGRATIONS,
  STATE_DOCUMENT_SCHEMA_VERSION,
  StateDocumentNewerError,
} from "./state-document-version"
import { versionsFrom } from "../test-support/state-ladder"
import { STARTER_BOARDS } from "../../../../packages/protocol/src/garden-starter-boards"
import { stationLadderOf } from "../conversations/agent-policy"
import { ALLOW_EVERYTHING, decide, type Ladder, type RoutingEvent, type Standing } from "../conversations/agent-routing"
import { tendiesIn, tendiesOfRole } from "./tendies"
import { sessionRecordOf, stateDocumentOf, stationRecordOf, withStationAdded } from "../test-support/documents"
import { nestedFile } from "../test-support/nested-state-raw"

const NOW = Date.parse("2026-09-03T12:00:00Z")
const BUILD = "0.0.1-alpha.16"
const restore = (raw: unknown) => restoreStateDocument(raw, { now: NOW, buildId: BUILD, homeAccounts: NO_ADDED_ACCOUNTS })

const session = (id: string, extra: Partial<RawLaunchSessionRecord> = {}): RawLaunchSessionRecord => ({
  id,
  displayName: id,
  alive: true,
  machine: "local",
  terminal: "pi",
  terminalSessionId: null,
  token: `tok-${id}`,
  launch: { executable: "pi" },
  card: { station: null, agent: null }, asks: [], board: { template: STARTER_BOARDS.garden!, proposals: [] },
  identityRevision: 0,
  ...extra,
  callsign: extra.callsign ?? `called-${extra.id ?? id}`,
})

const configuredSession = (
  id: string,
  extra: Partial<ConfiguredLaunchSessionRecord> = {},
): ConfiguredLaunchSessionRecord => ({
  ...session(id),
  launch: { kind: "configured-agent" },
  run: {
    kind: "conversation",
    program: "pi",
    stateDir: `/state/conversations/${id}`,
    summary: { status: "idle", revision: 0, epoch: 1, pendingRequests: 0 },
    keepAlive: false, rest: { kind: "none" as const },
  },
  ...extra,
  callsign: extra.callsign ?? `called-${extra.id ?? id}`,
})

/** A climbed document as its fixture spelled it: the callsign, identity
 *  revision and Tendy-garden rungs are asserted on their own, so the fixture need not predict them. */
const uncalled = (document: StateDocument): unknown => {
  const strip = ({ callsign: _callsign, identityRevision: _identityRevision, asks: _asks, board: _board, ...rest }: SessionRecord) => rest
  const { homeGarden: _homeGarden, tendies: _tendies, ...rest } = document
  return {
    ...rest,
    stations: document.stations.map((station) => ({ ...station, sessions: tendiesOfRole(document, station.id).map(strip) })),
    archived: document.archived.map((entry) => ({ ...entry, session: strip(entry.session) })),
  }
}

const unpending = (document: unknown): StateDocument => {
  const raw = document as { stations: Record<string, unknown>[] }
  return { ...raw, stations: raw.stations.map(({ pendingVersion: _pending, ...station }) => station) } as unknown as StateDocument
}

const documentOf = (sessions: SessionRecord[]): StateDocument =>
  stateDocumentOf({
    revision: 7,
    stations: [{ ...stationRecordOf("workers", { title: "Workers", updatedRevision: 3 }), sessions }],
  })

const preRename = (document: unknown): Record<string, unknown> =>
  JSON.parse(
    JSON.stringify(document)
      .replaceAll('"stations":', '"contexts":')
      .replaceAll('"stationId":', '"contextId":')
      .replaceAll('"station":', '"context":')
      .replaceAll('"kind":"station"', '"kind":"context"')
      .replaceAll('"station-unavailable"', '"context-unavailable"'),
  )

const stationSpelled = (document: unknown): Record<string, unknown> =>
  JSON.parse(
    JSON.stringify(document)
      .replaceAll('"contexts":', '"stations":')
      .replaceAll('"contextId":', '"stationId":')
      .replaceAll('"context":', '"station":')
      .replaceAll('"kind":"context"', '"kind":"station"')
      .replaceAll('"context-unavailable"', '"station-unavailable"'),
  )

const unversioned = (document: StateDocument): Record<string, unknown> => preRename(JSON.parse(nestedFile(JSON.stringify(document))))

const flatRung = STATE_DOCUMENT_MIGRATIONS.find((step) => step.summary.startsWith("a Tendy is saved once, in one list"))!
const flattened = (raw: Record<string, unknown>): Record<string, unknown> =>
  flatRung.apply(raw, { now: NOW, homeAccounts: NO_ADDED_ACCOUNTS, liftClosedBoard: () => {} })

describe("the ladder", () => {
  test("the boot note names the file, both versions, the writing build and each rung it climbed", () => {
    expect(migrationNote("/state/state.json", { schemaVersion: 0, writtenBy: "0.0.1-alpha.3", migrations: STATE_DOCUMENT_MIGRATIONS.slice(0, 2) })).toBe(
      "Migrated the state document at /state/state.json from schema version 0 to 2 (written by build 0.0.1-alpha.3): " +
        "0 → 1: context recency stamps, session clocks, writer build into the envelope; 1 → 2: failed launches name their caller.",
    )
    expect(migrationNote("/state/state.json", { schemaVersion: 1, writtenBy: undefined, migrations: STATE_DOCUMENT_MIGRATIONS.slice(1, 2) })).toBe(
      "Migrated the state document at /state/state.json from schema version 1 to 2: 1 → 2: failed launches name their caller.",
    )
  })

  test("has one rung per version, contiguous from zero, and ends at the version this build writes", () => {
    expect(STATE_DOCUMENT_MIGRATIONS.map((step) => step.from)).toEqual(versionsFrom(0))
    expect(STATE_DOCUMENT_MIGRATIONS.every((step) => step.summary.length > 0)).toBe(true)
  })

  test("a current file passes straight to the decoder: no rung runs and the builds are read back", () => {
    const document = documentOf([session("s", { createdAt: "2026-09-01T00:00:00.000Z", lastActiveAt: "2026-09-01T00:00:00.000Z" })])
    const restored = restore(JSON.parse(encodeStateDocumentFile(document, "0.0.1-alpha.15")))
    expect(restored.document).toEqual(document)
    expect(restored.migrations).toEqual([])
    expect(restored.schemaVersion).toBe(STATE_DOCUMENT_SCHEMA_VERSION)
    expect(restored.writtenBy).toBe("0.0.1-alpha.15")
    expect(tendiesOfRole(restored.document, "workers")[0]).not.toHaveProperty("subtitle")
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
    expect(restored.migrations.map((step) => step.from)).toEqual(versionsFrom(0))
  })

  test("a record from before the clocks is stamped with its first sighting; a stamped one is left alone", () => {
    const stamped = session("new", { createdAt: "2026-09-03T10:00:00.000Z", lastActiveAt: "2026-09-03T11:00:00.000Z" })
    const raw = unversioned(documentOf([session("old"), stamped]))
    const [old, kept] = tendiesOfRole(restore(raw).document, "workers")
    expect(old).toMatchObject({ createdAt: "2026-09-03T12:00:00.000Z", lastActiveAt: "2026-09-03T12:00:00.000Z" })
    expect(kept).toEqual(stamped)
  })

  test("a record with a creation but no activity takes its creation as its last move", () => {
    const raw = unversioned(documentOf([session("half", { createdAt: "2026-09-03T10:00:00.000Z" })]))
    expect(tendiesOfRole(restore(raw).document, "workers")[0]).toMatchObject({
      createdAt: "2026-09-03T10:00:00.000Z",
      lastActiveAt: "2026-09-03T10:00:00.000Z",
    })
  })

  test("the archive is stamped too, so a restored record prints an age", () => {
    const raw = unversioned({ ...documentOf([]), archived: [{ stationId: "workers", session: session("shelved") }] })
    expect(restore(raw).document.archived[0]!.session).toMatchObject({
      createdAt: "2026-09-03T12:00:00.000Z",
      lastActiveAt: "2026-09-03T12:00:00.000Z",
    })
  })

  test("a context written before recency existed reads as revision zero", () => {
    const raw = unversioned(documentOf([]))
    delete (raw.contexts as Record<string, unknown>[])[0]!.updatedRevision
    expect(restore(raw).document.stations[0]!.updatedRevision).toBe(0)
  })

  test("a rung meets a shape it does not know without hiding it from the decoder", () => {
    const { archived: _absent, ...withoutArchive } = unversioned(documentOf([]))
    expect(() => restore(withoutArchive)).toThrow(/is missing "archived"/)
    expect(() => restore({ ...unversioned(documentOf([])), contexts: "nope" })).toThrow(/stations must be an array/)
    expect(() => restore({ ...unversioned(documentOf([])), contexts: [7] })).toThrow(/stations\[0\] must be an object/)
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
    ...JSON.parse(nestedFile(encodeStateDocumentFile(documentOf([]), BUILD))),
    schemaVersion: 1,
    invocations,
  })
  const [, rung] = STATE_DOCUMENT_MIGRATIONS

  test("a record without a caller is the user's; one that names its hand, a result, and a plain refusal are left alone", () => {
    expect(rung!.from).toBe(1)
    const lifted = rung!.apply(
      versioned({
        old: { outcome: "error", message: "GitHub rate limit hit — resting 4m, until 20:04 UTC.", failed },
        agent: { outcome: "error", message: "no", failed: { ...failed, caller: "agent" } },
        plain: { outcome: "error", message: "The PR does not exist." },
        ok: { outcome: "result", result: { sessionId: "s" } },
      }),
      { now: NOW, homeAccounts: NO_ADDED_ACCOUNTS, liftClosedBoard: () => {} },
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
    expect(restored.migrations.map((step) => step.from)).toEqual(versionsFrom(1))
    expect(restored.document.invocations).toEqual({
      [stamped]: { outcome: "error", message: "no" },
      ok: { outcome: "result", result: { sessionId: "s" } },
    })
  })
})

describe("version 2 → 3: the retired Inbox feed leaves the document", () => {
  const stamp = "2026-09-13T11:00:00.000Z"
  const row = { id: "ask", kind: "needs", title: "Question", what: "Choose", at: stamp }
  const withFeed = (): Record<string, unknown> => {
    const file = preRename(JSON.parse(nestedFile(encodeStateDocumentFile(documentOf([]), BUILD))))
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
    expect(restored.migrations.map((step) => step.from)).toEqual(versionsFrom(2))
    expect(restored.document).not.toHaveProperty("inbox")
    expect(restored.document.stations[0]).not.toHaveProperty("inboxItems")
    expect(restored.document).toEqual(documentOf([]))
  })

  test("a document that never carried the feed passes the rung unchanged", () => {
    const raw = { ...preRename(JSON.parse(nestedFile(encodeStateDocumentFile(documentOf([]), BUILD)))), schemaVersion: 2 }
    expect(restore(raw).document).toEqual(documentOf([]))
  })

  test("what the rung lifts writes as a current file that restores as itself", () => {
    const once = restore(withFeed()).document
    const again = restore(JSON.parse(encodeStateDocumentFile(once, BUILD)))
    expect(again.migrations).toEqual([])
    expect(again.document).toEqual(once)
  })

  test("a current file that still carries the feed is refused for what it is, never silently dropped", () => {
    expect(() => restore({ ...flattened(stationSpelled(withFeed())), schemaVersion: STATE_DOCUMENT_SCHEMA_VERSION })).toThrow(/"inbox"/)
    const { inbox: _inbox, ...rowsOnly } = flattened(stationSpelled(withFeed()))
    expect(() => restore({ ...rowsOnly, schemaVersion: STATE_DOCUMENT_SCHEMA_VERSION })).toThrow(/"inboxItems"/)
  })

  test("a shape the rung does not know is left for the decoder", () => {
    expect(() => restore({ ...withFeed(), contexts: "nope" })).toThrow(/stations must be an array/)
    expect(() => restore({ ...withFeed(), contexts: [7] })).toThrow(/stations\[0\] must be an object/)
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
    expect(restored.migrations.map((step) => step.from)).toEqual(versionsFrom(0))
    expect(restored.document).not.toHaveProperty("inbox")
    expect(restored.document.stations.map((context) => context.id)).toEqual((raw.contexts as Array<{ id: string }>).map((context) => context.id))
    for (const context of restored.document.stations) expect(context).not.toHaveProperty("inboxItems")
  })
})

describe("version 3 → 4: requests arrive, none standing", () => {
  test("a version-3 file (the fixture main wrote) gains an empty request list through every later no-op rung", async () => {
    const raw = JSON.parse(await readFile(join(import.meta.dir, "fixtures", "v3-before-requests.json"), "utf8")) as Record<string, unknown>
    expect(raw.schemaVersion).toBe(3)
    expect(raw).not.toHaveProperty("requests")
    const restored = restore(raw)
    expect(restored.schemaVersion).toBe(3)
    expect(restored.migrations.map((step) => step.from)).toEqual(versionsFrom(3))
    expect(restored.document.requests).toEqual([])
    const { schemaVersion: _version, buildId: _build, ...document } = raw
    expect(uncalled(restored.document)).toEqual({ ...unpending(stationSpelled(document)), requests: [] })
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
    from: { kind: "station", stationId: "backlog" },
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


describe("version 4 → 5: an ask's options carry the program's exact value (R10)", () => {
  const atLimit = "l".repeat(GLANCE_LINE_MAX)
  const labels = { requestId: "r1", kind: "select", options: ["dashboard-only", "shared", atLimit], allowFreeform: true }
  const summary = { status: "waiting" as const, revision: 4, epoch: 1, pendingRequests: 1, question: "Which scope?", ask: labels }
  const askless = { status: "idle" as const, revision: 2, epoch: 1, pendingRequests: 0 }
  const talk = (recordSummary: Record<string, unknown>, extra: Partial<RawLaunchSessionRecord> = {}): RawLaunchSessionRecord =>
    session("talk", {
      run: { kind: "conversation", keepAlive: false, rest: { kind: "none" as const }, program: "pi", stateDir: "/state/conversations/talk", summary: recordSummary as never },
      ...extra,
    })
  const atVersion4 = (document: StateDocument): Record<string, unknown> => ({
    ...preRename(JSON.parse(nestedFile(encodeStateDocumentFile(document, "0.0.1-alpha.16")))),
    schemaVersion: 4,
  })
  const askOf = (record: SessionRecord | undefined): unknown => {
    if (record === undefined) return undefined
    const run = record.run
    if (run === undefined) return undefined
    if (run.kind !== "conversation") return undefined
    return run.summary.ask
  }

  test("a record and its archive keep every fact but the labels, and the desk opens with no ask", () => {
    const live = session("talk", {
      run: {
        kind: "conversation", keepAlive: false, rest: { kind: "none" as const },
        program: "pi",
        stateDir: "/state/conversations/talk",
        summary: summary as never,
        draft: "half a sentence",
      },
      parentId: "parent",
    })
    const shelved = talk(summary, { id: "shelved", lastActiveAt: "2026-09-03T11:00:00.000Z" })
    const terminal = session("plain")
    const restored = restore(atVersion4({
      ...documentOf([live, terminal]),
      archived: [{ stationId: "workers", session: shelved }],
    }))
    expect(restored.migrations.map((step) => step.from)).toEqual(versionsFrom(4))
    expect(restored.schemaVersion).toBe(4)
    const askWithoutLabels = { requestId: "r1", kind: "select" as const, allowFreeform: true }
    expect(tendiesOfRole(restored.document, "workers")[0]!.run).toEqual({
      kind: "conversation", keepAlive: false, rest: { kind: "none" },
      program: "pi",
      stateDir: "/state/conversations/talk",
      summary: { ...summary, ask: askWithoutLabels },
      draft: "half a sentence",
    })
    expect(tendiesOfRole(restored.document, "workers")[0]).toMatchObject({ parentId: "parent" })
    expect(restored.document.archived[0]!.session).toMatchObject({ id: "shelved", lastActiveAt: "2026-09-03T11:00:00.000Z" })
    expect(askOf(restored.document.archived[0]!.session)).toEqual(askWithoutLabels)
    expect(tendiesOfRole(restored.document, "workers")[1]).toEqual(terminal)
    expect(askOf(tendiesOfRole(restored.document, "workers")[1])).toBeUndefined()
  })

  test("a label at the glance's old line is an old label and drops; one character more is corruption the strict decoder refuses, live and archived alike", () => {
    const old = { ...summary, ask: { ...labels, options: [atLimit, ""] } }
    const restored = restore(atVersion4({
      ...documentOf([talk(old)]),
      archived: [{ stationId: "workers", session: talk(old, { id: "shelved" }) }],
    }))
    const askWithoutLabels = { requestId: "r1", kind: "select" as const, allowFreeform: true }
    expect(askOf(tendiesOfRole(restored.document, "workers")[0])).toEqual(askWithoutLabels)
    expect(askOf(restored.document.archived[0]!.session)).toEqual(askWithoutLabels)
    const over = { ...summary, ask: { ...labels, options: [`${atLimit}l`] } }
    expect(() => restore(atVersion4(documentOf([talk(over)])))).toThrow(/options\[0\]/)
    expect(() => restore(atVersion4({
      ...documentOf([]),
      archived: [{ stationId: "workers", session: talk(over, { id: "shelved" }) }],
    }))).toThrow(/options\[0\]/)
  })

  test("what the rung lifts is written current and reopens with no rung to climb", () => {
    const once = restore(atVersion4(documentOf([talk(summary)]))).document
    const file = JSON.parse(encodeStateDocumentFile(once, BUILD))
    expect(file.schemaVersion).toBe(STATE_DOCUMENT_SCHEMA_VERSION)
    const again = restore(file)
    expect(again.migrations).toEqual([])
    expect(again.document).toEqual(once)
  })

  test("options already records, an empty list, and no ask are left for the decoder", () => {
    const records = { requestId: "r2", kind: "select", options: [{ value: "a", label: "a" }], allowFreeform: false }
    const empty = { requestId: "r3", kind: "permission", options: [] }
    const words = { requestId: "r4", kind: "text" }
    const restored = restore(atVersion4(documentOf([
      talk({ ...summary, ask: records }, { id: "a" }),
      talk({ ...summary, ask: empty }, { id: "b" }),
      talk({ ...summary, ask: words }, { id: "c" }),
      talk(askless, { id: "d" }),
    ])))
    const sessions = tendiesOfRole(restored.document, "workers")
    expect(askOf(sessions[0])).toEqual(records)
    expect(askOf(sessions[1])).toEqual(empty)
    expect(askOf(sessions[2])).toEqual(words)
    expect(askOf(sessions[3])).toBeUndefined()
    expect(sessions[3]!.run).toEqual({ kind: "conversation", keepAlive: false, rest: { kind: "none" }, program: "pi", stateDir: "/state/conversations/talk", summary: askless })
  })

  test("a mixed list, a non-list, and labels on a kind that never carried them are refusals, not sanitized", () => {
    const at = (ask: Record<string, unknown>) => atVersion4(documentOf([talk({ ...summary, ask })]))
    expect(() => restore(at({ requestId: "r1", kind: "select", options: ["a", { value: "b", label: "b" }] }))).toThrow(/options\[0\]/)
    expect(() => restore(at({ requestId: "r1", kind: "select", options: "a" }))).toThrow(/options must be an array/)
    expect(() => restore(at({ requestId: "r1", kind: "text", options: ["a"] }))).toThrow(/options ride a select or a permission alone/)
  })

  test("at the current schema bare labels are corruption: no rung runs, the decoder refuses", () => {
    const raw = JSON.parse(encodeStateDocumentFile(documentOf([talk(summary)]), BUILD))
    expect(raw.schemaVersion).toBe(STATE_DOCUMENT_SCHEMA_VERSION)
    expect(() => restore(raw)).toThrow(/options\[0\]/)
  })
})

describe("version 5 → 6: conversations record only authored launch overrides", () => {
  const atVersion5 = (document: StateDocument): Record<string, unknown> => ({
    ...JSON.parse(nestedFile(encodeStateDocumentFile(document, "0.0.1-alpha.16"))),
    schemaVersion: 5,
  })
  const legacy = session("talk", {
    run: {
      kind: "conversation", keepAlive: false, rest: { kind: "none" as const },
      program: "pi",
      stateDir: "/state/conversations/talk",
      summary: { status: "exited", revision: 2, epoch: 1, pendingRequests: 0 },
      resume: { sessionFile: "session.jsonl" },
      draft: "half a sentence",
    },
    launch: { executable: "/usr/bin/pi", args: ["--mode", "rpc", "--session", "/state/conversations/talk/session.jsonl"], env: { PROGRAM_HOME: "/state/conversations/talk/home" } },
  })

  test("the rung rewrites nothing: a legacy record keeps its raw launch bytes and every other fact", () => {
    const restored = restore(atVersion5(documentOf([legacy])))
    expect(restored.migrations.map((step) => step.from)).toEqual(versionsFrom(5))
    expect(restored.schemaVersion).toBe(5)
    const record = tendiesOfRole(restored.document, "workers")[0]!
    expect(JSON.parse(JSON.stringify(record.launch))).toEqual({
      executable: "/usr/bin/pi",
      args: ["--mode", "rpc", "--session", "/state/conversations/talk/session.jsonl"],
      env: { PROGRAM_HOME: "/state/conversations/talk/home" },
    })
    expect(record.run).toMatchObject({ stateDir: "/state/conversations/talk", resume: { sessionFile: "session.jsonl" }, draft: "half a sentence" })
  })

  test("a document written at the new schema with a configured launch reopens with no rung to climb", () => {
    const configured = configuredSession("talk", {
      run: { kind: "conversation", keepAlive: false, rest: { kind: "none" as const }, program: "pi", stateDir: "/state/conversations/talk", summary: { status: "idle", revision: 0, epoch: 1, pendingRequests: 0 }, resume: { sessionFile: "session.jsonl" }, draft: "kept" },
      launch: { kind: "configured-agent", cwd: "/work", env: { HOME: "/custom" } },
    })
    const file = JSON.parse(encodeStateDocumentFile({
      ...documentOf([configured]),
      archived: [{ stationId: "workers", session: { ...configured, id: "shelved", callsign: "called-shelved" } }],
    }, BUILD))
    expect(file.schemaVersion).toBe(STATE_DOCUMENT_SCHEMA_VERSION)
    const again = restore(file)
    expect(again.migrations).toEqual([])
    expect(tendiesOfRole(again.document, "workers")[0]!.launch).toEqual({ kind: "configured-agent", cwd: "/work", env: { HOME: "/custom" } })
    expect(tendiesOfRole(again.document, "workers")[0]!.run).toMatchObject({ resume: { sessionFile: "session.jsonl" }, draft: "kept" })
    expect(again.document.archived[0]!.session.launch).toEqual({ kind: "configured-agent", cwd: "/work", env: { HOME: "/custom" } })
    expect(again.document.archived[0]!.session.run).toMatchObject({ resume: { sessionFile: "session.jsonl" }, draft: "kept" })
  })
})

describe("version 6 → 7: conversations record the read roots captured at spawn or revive", () => {
  test("the rung adds nothing: a document written before the authority has no grant", () => {
    const legacy = configuredSession("talk", {
      run: {
        kind: "conversation", keepAlive: false, rest: { kind: "none" as const },
        program: "pi",
        stateDir: "/state/conversations/talk",
        summary: { status: "exited", revision: 2, epoch: 1, pendingRequests: 0 },
        resume: { sessionFile: "session.jsonl" },
        draft: "kept",
      },
      launch: { kind: "configured-agent", cwd: "/work", env: { HOME: "/custom" } },
    })
    const raw = {
      ...JSON.parse(nestedFile(encodeStateDocumentFile(documentOf([legacy]), BUILD))),
      schemaVersion: 6,
    }
    const restored = restore(raw)
    expect(restored.migrations.map((step) => step.from)).toEqual(versionsFrom(6))
    expect(restored.schemaVersion).toBe(6)
    expect(tendiesOfRole(restored.document, "workers")[0]!.run).not.toHaveProperty("transcriptAccess")
    expect(tendiesOfRole(restored.document, "workers")[0]!.run).toMatchObject({ resume: { sessionFile: "session.jsonl" }, draft: "kept" })
  })

  test("a grant written at the current schema reopens whole with no rung to climb", () => {
    const granted = configuredSession("talk", {
      run: {
        kind: "conversation", keepAlive: false, rest: { kind: "none" as const },
        program: "pi",
        stateDir: "/state/conversations/talk",
        summary: { status: "exited", revision: 2, epoch: 3, pendingRequests: 0 },
        transcriptAccess: {
          epoch: 3,
          roots: [
            { kind: "owned", relative: "logs" },
            { kind: "external", anchor: "/Users/x/.provider", device: "16777232", inode: "987", relative: "projects/slug" },
          ],
        },
      },
      launch: { kind: "configured-agent" },
    })
    const file = JSON.parse(encodeStateDocumentFile(documentOf([granted]), BUILD))
    expect(file.schemaVersion).toBe(STATE_DOCUMENT_SCHEMA_VERSION)
    const again = restore(file)
    expect(again.migrations).toEqual([])
    expect(tendiesOfRole(again.document, "workers")[0]!.run).toMatchObject({
      transcriptAccess: {
        epoch: 3,
        roots: [
          { kind: "owned", relative: "logs" },
          { kind: "external", anchor: "/Users/x/.provider", device: "16777232", inode: "987", relative: "projects/slug" },
        ],
      },
    })
  })
})

describe("a document a newer build wrote", () => {
  test("is refused with both schema versions and both builds named, as its own error", () => {
    const raw = { ...stationSpelled(emptyStateDocument()), schemaVersion: STATE_DOCUMENT_SCHEMA_VERSION + 1, buildId: "0.0.9" }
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
    expect(() => restore({ ...stationSpelled(emptyStateDocument()), schemaVersion: STATE_DOCUMENT_SCHEMA_VERSION + 1, buildId: "0.0.0" }))
      .toThrow(StateDocumentNewerError)
    let caught: unknown
    try {
      restore({ ...stationSpelled(emptyStateDocument()), schemaVersion: STATE_DOCUMENT_SCHEMA_VERSION, buildId: "0.0.1-alpha.17" })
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
    expect(() => restore({ ...stationSpelled(emptyStateDocument()), schemaVersion: STATE_DOCUMENT_SCHEMA_VERSION, buildId: "0.0.1" }))
      .toThrow(StateDocumentNewerError)
    expect(restore({ ...stationSpelled(emptyStateDocument()), schemaVersion: STATE_DOCUMENT_SCHEMA_VERSION, buildId: "0.0.1-alpha.15" }).document)
      .toEqual(emptyStateDocument())
    expect(restore({ ...stationSpelled(emptyStateDocument()), schemaVersion: STATE_DOCUMENT_SCHEMA_VERSION, buildId: BUILD }).document)
      .toEqual(emptyStateDocument())
  })

  test("a build id that is not a version orders nothing, so the document is read", () => {
    expect(restore({ ...stationSpelled(emptyStateDocument()), schemaVersion: STATE_DOCUMENT_SCHEMA_VERSION, buildId: "dev" }).writtenBy).toBe("dev")
    expect(restoreStateDocument({ ...stationSpelled(emptyStateDocument()), schemaVersion: STATE_DOCUMENT_SCHEMA_VERSION, buildId: "0.0.2" }, { now: NOW, buildId: "test", homeAccounts: NO_ADDED_ACCOUNTS }).writtenBy).toBe("0.0.2")
  })
})

describe("a document from the build that stamped writerBuild (#101)", () => {
  const legacy = async (): Promise<Record<string, unknown>> =>
    JSON.parse(await readFile(join(import.meta.dir, "fixtures", "writer-build-before-envelope.json"), "utf8"))

  test("is read by a newer build: the stamp is consumed into the envelope and the document restores whole", async () => {
    const raw = await legacy()
    const restored = restoreStateDocument(raw, { now: NOW, buildId: "0.0.1-alpha.17", homeAccounts: NO_ADDED_ACCOUNTS })
    expect(restored.schemaVersion).toBe(0)
    expect(restored.writtenBy).toBe("0.0.1-alpha.16")
    expect(restored.migrations.map((step) => step.from)).toEqual(versionsFrom(0))
    expect(restored.document).not.toHaveProperty("writerBuild")
    expect(restored.document.revision).toBe(42)
    expect(tendiesOfRole(restored.document, "workers")[0]).toMatchObject({ id: "sess-1", createdAt: "2026-09-09T10:00:00.000Z" })
    expect(raw).toHaveProperty("inbox")
    const { writerBuild: _stamp, inbox: _inbox, ...document } = raw
    expect(uncalled(restored.document)).toEqual({ ...unpending(stationSpelled(document)), requests: [] })
  })

  test("the reviewer's reproduction: a document of this shape is never an unknown key", async () => {
    const legacy = { ...unversioned(emptyStateDocument()), writerBuild: "0.0.1-alpha.16" }
    expect(() => restoreStateDocument(legacy, { now: 0, buildId: "0.0.1-alpha.17", homeAccounts: NO_ADDED_ACCOUNTS })).not.toThrow()
  })

  test("keeps #101's downgrade safety: an older build refuses it, naming both builds, and never as corruption", async () => {
    const raw = await legacy()
    let caught: unknown
    try {
      restoreStateDocument(raw, { now: NOW, buildId: "0.0.1-alpha.15", homeAccounts: NO_ADDED_ACCOUNTS })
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
    const once = restoreStateDocument(await legacy(), { now: NOW, buildId: "0.0.1-alpha.17", homeAccounts: NO_ADDED_ACCOUNTS }).document
    const file = JSON.parse(encodeStateDocumentFile(once, "0.0.1-alpha.17"))
    expect(file).not.toHaveProperty("writerBuild")
    const again = restoreStateDocument(file, { now: NOW, buildId: "0.0.1-alpha.17", homeAccounts: NO_ADDED_ACCOUNTS })
    expect(again.migrations).toEqual([])
    expect(again.writtenBy).toBe("0.0.1-alpha.17")
    expect(again.document).toEqual(once)
  })

  test("a stamp that is not a build identity is refused for what it is", async () => {
    expect(() => restoreStateDocument({ ...unversioned(emptyStateDocument()), writerBuild: 7 }, { now: NOW, buildId: BUILD, homeAccounts: NO_ADDED_ACCOUNTS }))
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

describe("version 8: a switched conversation's handoff round-trips", () => {
  const NONCE = "0123456789abcdef0123456789abcdef"
  const switched = (handoff: unknown): SessionRecord =>
    configuredSession("s", {
      run: {
        kind: "conversation", keepAlive: false, rest: { kind: "none" as const },
        program: "fake-b",
        stateDir: "/state/conversations/s",
        summary: { status: "idle", revision: 0, epoch: 2, pendingRequests: 0 },
        handoff,
      } as never,
    })

  const DIGEST = "a".repeat(64)
  const fileRef = (fields: Record<string, unknown> = {}) => ({ file: "tend-handoff.json", sha256: DIGEST, rows: 2, bytes: 180, ...fields })
  const restoreSwitched = (handoff: unknown) =>
    restore({ ...stationSpelled(documentOf([switched(handoff)])), schemaVersion: STATE_DOCUMENT_SCHEMA_VERSION, buildId: BUILD })

  test("the source program, envelope nonce, the carried rows' file reference and lifecycle survive encode and restore", () => {
    const handoff = { lifecycle: "pending" as const, from: "fake-a", nonce: NONCE, prefix: fileRef() }
    const document = documentOf([switched(handoff)])
    const encoded = encodeStateDocumentFile(document, BUILD)
    const restored = restore(JSON.parse(encoded))
    const run = tendiesOfRole(restored.document, "workers")[0]!.run
    expect(run).toMatchObject({ program: "fake-b", handoff })
    expect(encoded).not.toContain("first attempt")
  })

  test("the largest carry a transcript read admits is a valid reference, and nothing past it", () => {
    expect(() => restoreSwitched({ lifecycle: "sent", from: "fake-a", nonce: NONCE, prefix: fileRef({ rows: TRANSCRIPT_MAX_ROWS, bytes: TRANSCRIPT_MAX_BYTES }) })).not.toThrow()
    expect(() => restoreSwitched({ lifecycle: "sent", from: "fake-a", nonce: NONCE, prefix: fileRef({ rows: TRANSCRIPT_MAX_ROWS + 1 }) })).toThrow(/prefix\.rows keeps at most/)
    expect(() => restoreSwitched({ lifecycle: "sent", from: "fake-a", nonce: NONCE, prefix: fileRef({ bytes: TRANSCRIPT_MAX_BYTES + 1 }) })).toThrow(/prefix\.bytes keeps at most/)
  })

  test("an unknown lifecycle, a misshapen nonce, an inline prefix, a malformed file reference or a bad digest is refused", () => {
    expect(() => restoreSwitched({ lifecycle: "lost", from: "fake-a", nonce: NONCE, prefix: fileRef() })).toThrow(/handoff\.lifecycle must be/)
    expect(() => restoreSwitched({ lifecycle: "pending", from: "fake-a", nonce: "NOT-A-NONCE", prefix: fileRef() })).toThrow(/handoff\.nonce must be/)
    expect(() => restoreSwitched({ lifecycle: "pending", from: "fake-a", prefix: fileRef() })).toThrow(/handoff/)
    expect(() => restoreSwitched({ lifecycle: "pending", from: "fake-a", nonce: NONCE, prefix: [{ item: { role: "user", parts: [] } }] })).toThrow(/prefix must name the file/)
    expect(() => restoreSwitched({ lifecycle: "pending", from: "fake-a", nonce: NONCE, prefix: fileRef({ file: "../escape.json" }) })).toThrow(/prefix\.file must be a plain filename/)
    expect(() => restoreSwitched({ lifecycle: "pending", from: "fake-a", nonce: NONCE, prefix: fileRef({ file: "nested/tend-handoff.json" }) })).toThrow(/prefix\.file must be a plain filename/)
    expect(() => restoreSwitched({ lifecycle: "pending", from: "fake-a", nonce: NONCE, prefix: fileRef({ sha256: "not-a-digest" }) })).toThrow(/prefix\.sha256 must be/)
    expect(() => restoreSwitched({ lifecycle: "pending", from: "fake-a", nonce: NONCE, prefix: fileRef({ rows: -1 }) })).toThrow(/prefix\.rows/)
    expect(() => restoreSwitched({ lifecycle: "pending", from: "fake-a", nonce: NONCE, prefix: { ...fileRef(), extra: true } })).toThrow(/prefix/)
  })

  const withRetired = (retired: unknown) =>
    restore({ ...stationSpelled(documentOf([configuredSession("s", {
      run: { kind: "conversation", keepAlive: false, rest: { kind: "none" as const }, program: "fake-b", stateDir: "/state/conversations/s-0123456789ab", summary: { status: "idle", revision: 0, epoch: 2, pendingRequests: 0 }, retired } as never,
    })])), schemaVersion: STATE_DOCUMENT_SCHEMA_VERSION, buildId: BUILD })

  test("the directories earlier programs kept round-trip in order, unbounded; an empty or non-path list is refused", () => {
    const retired = ["/state/conversations/s", "/state/conversations/s-aaaaaaaaaaaa"]
    expect(tendiesOfRole(withRetired(retired).document, "workers")[0]!.run).toMatchObject({ retired })
    const many = Array.from({ length: 40 }, (_, index) => `/state/conversations/s-${String(index)}`)
    expect(tendiesOfRole(withRetired(many).document, "workers")[0]!.run).toMatchObject({ retired: many })
    expect(() => withRetired([])).toThrow(/retired must hold/)
    expect(() => withRetired([""])).toThrow(/retired\[0\] must not be empty/)
    expect(() => withRetired([7])).toThrow(/retired\[0\]/)
  })
})

describe("version 8 → 9: the station rename", () => {
  const opaque = { context: { kept: "as the author wrote it" }, contextId: "not Tend's" }
  const hand = { context: "workers" }
  const board = {
    revision: 2, shapes: [{ id: "a", kind: "text", x: 0, y: 0, text: "context" }], selection: ["a"], selectedBy: hand,
    comments: [{
      id: "c1", target: { shape: "a", at: { x: 0, y: 0 } }, author: hand, body: "why", state: "resolved", revision: 2,
      createdAt: "2026-09-29T10:00:00.000Z", sentAt: "2026-09-29T10:00:00.000Z", to: "sess-1", resolvedAt: "2026-09-29T10:01:00.000Z",
      resolvedBy: hand, replies: [{ author: hand, body: "done", at: "2026-09-29T10:01:00.000Z" }],
    }],
  }
  const { callsign: _callsign, ...uncalledSession } = session("sess-1")
  const v8Session = {
    ...uncalledSession,
    card: { context: opaque, agent: null },
    refs: [{ kind: "pr", id: "7", target: { context: "prs", desk: "7" } }],
    lifecycleOwner: { contextId: "workers" },
    mail: { revision: 1, bytes: 1, messages: [{ id: "m", revision: 1, from: { kind: "context", contextId: "prs" }, body: "hi", createdAt: "2026-09-29T10:00:00Z" }] },
  }
  const author = { kind: "context", contextId: "backlog" }
  const agentKey = JSON.stringify(["agent", 3, "contexts.start", "inv-1"])
  const replacementKey = JSON.stringify(["context-source-replacement", "req"])
  const v8 = {
    schemaVersion: 8,
    buildId: "0.0.1-alpha.16",
    revision: 9,
    contexts: [{
      id: "workers", title: "Workers", updatedRevision: 3, draw: opaque, view: null,       conditions: [{ kind: "context-unavailable", detail: "the context directory is gone" }],
      boards: { notes: board },
      sessions: [v8Session],
    }],
    archived: [{ contextId: "workers", session: { ...v8Session, id: "sess-0" } }],
    invocations: { [agentKey]: { outcome: "result", result: {} }, [replacementKey]: { outcome: "result", result: {} } },
    retainedInvocations: [agentKey],
    requests: [{
      id: "req-1", from: author, to: "workers", kind: "delegate", input: opaque, openedAt: "2026-09-29T10:00:00.000Z", openedRevision: 5,
      outcome: { state: "settled", result: opaque, at: "2026-09-29T10:01:00.000Z", by: author },
    }],
  }

  test("every field naming the Tend unit takes the station spelling; draws, results and inputs keep every byte", () => {
    const restored = restore(v8)
    expect(restored.migrations.map((step) => step.from)).toEqual(versionsFrom(8))
    const [station] = restored.document.stations
    expect(station!.draw).toEqual(opaque)
    expect(station!.conditions).toEqual([{ kind: "station-unavailable", detail: "the context directory is gone" }])
    expect(station!.boards!.notes).toMatchObject({
      shapes: board.shapes, selectedBy: { station: "workers" },
      comments: [{ author: { station: "workers" }, resolvedBy: { station: "workers" }, replies: [{ author: { station: "workers" } }] }],
    })
    for (const held of [tendiesOfRole(restored.document, "workers")[0]!, restored.document.archived[0]!.session]) {
      expect(held.card).toEqual({ station: opaque, agent: null })
      expect(held.refs).toEqual([{ kind: "pr", id: "7", target: { station: "prs", desk: "7" } }])
      expect(held.lifecycleOwner).toEqual({ stationId: "workers" })
      expect(held.mail!.messages[0]!.from).toEqual({ kind: "station", stationId: "prs" })
    }
    expect(restored.document.archived[0]!.stationId).toBe("workers")
    expect(restored.document.requests[0]).toMatchObject({
      from: { kind: "station", stationId: "backlog" }, input: opaque,
      outcome: { result: opaque, by: { kind: "station", stationId: "backlog" } },
    })
    const stationAgentKey = JSON.stringify(["agent", 3, "stations.start", "inv-1"])
    expect(Object.keys(restored.document.invocations).sort()).toEqual(
      [stationAgentKey, JSON.stringify(["station-source-replacement", "req"])].sort(),
    )
    expect(restored.document.retainedInvocations).toEqual([stationAgentKey])
  })

  test("what the rung lifts writes as a current file that restores as itself", () => {
    const once = restore(v8).document
    const again = restore(JSON.parse(encodeStateDocumentFile(once, BUILD)))
    expect(again.migrations).toEqual([])
    expect(again.document).toEqual(once)
  })

  test("a file carrying both spellings is refused by the decoder, never resolved by a silent winner", () => {
    expect(() => restore({ ...v8, stations: [] })).toThrow(/unknown key "contexts"/)
  })
})

describe("the agent-policy rung", () => {
  const policyRung = STATE_DOCUMENT_MIGRATIONS.findIndex((rung) => rung.summary.startsWith("the agent policy"))
  const worn = (account?: string) => configuredSession("talk", {
    run: {
      kind: "conversation", keepAlive: false, rest: { kind: "none" as const },
      program: "claude-code",
      stateDir: "/state/conversations/talk",
      summary: { status: "idle", revision: 2, epoch: 1, pendingRequests: 0 },
      configured: { model: { provider: "anthropic", modelId: "claude-opus-5-5" }, thinkingLevel: "medium", ...(account === undefined ? {} : { account }) },
    },
  })

  test("a document written before it has no policy and no worn account; its default model becomes the override on the declared agent", () => {
    const legacy = documentOf([worn()])
    legacy.stations[0]!.agent = "claude-code"
    const raw = JSON.parse(nestedFile(encodeStateDocumentFile(legacy, BUILD)))
    raw.schemaVersion = policyRung
    raw.stations[0].defaults = { model: { provider: "anthropic", modelId: "claude-opus-5-5" } }
    const restored = restore(raw)
    expect(restored.migrations.map((step) => step.from)).toEqual(versionsFrom(policyRung))
    expect(restored.document).not.toHaveProperty("agents")
    expect(restored.document.stations[0]!.defaults).toEqual({
      agent: { program: "claude-code", model: { provider: "anthropic", modelId: "claude-opus-5-5" } },
    })
    expect(tendiesOfRole(restored.document, "workers")[0]!.run).toMatchObject({ configured: { thinkingLevel: "medium" } })
    expect((tendiesOfRole(restored.document, "workers")[0]!.run as { configured: object }).configured).not.toHaveProperty("account")
  })

  test("a version-7 document climbs every rung through the agent policy's: its station's default model becomes the override, and nothing else moves", () => {
    const worker = documentOf([worn()])
    worker.stations[0]!.agent = "claude-code"
    const legacy = withStationAdded(worker, { id: "shells", title: "Shells", updatedRevision: 1, draw: null, view: null, conditions: [], sessions: [] })
    const current = JSON.parse(nestedFile(encodeStateDocumentFile(legacy, BUILD)))
    current.stations[0].defaults = { model: { provider: "anthropic", modelId: "claude-opus-5-5" } }
    const restored = restore({ ...preRename(current), schemaVersion: 7 })
    expect(restored.migrations.map((step) => step.from)).toEqual(versionsFrom(7))
    expect(restored.schemaVersion).toBe(7)
    expect(restored.document).not.toHaveProperty("agents")
    expect(restored.document.stations[0]!.defaults).toEqual({
      agent: { program: "claude-code", model: { provider: "anthropic", modelId: "claude-opus-5-5" } },
    })
    expect(restored.document.stations[1]).not.toHaveProperty("defaults")
    expect(tendiesOfRole(restored.document, "workers")).toEqual(tendiesOfRole(legacy, "workers"))
    const again = restore(JSON.parse(encodeStateDocumentFile(restored.document, BUILD)))
    expect(again.migrations).toEqual([])
    expect(again.document).toEqual(restored.document)
  })

  test("a policy, a station override and a worn account written current reopen whole with no rung to climb", () => {
    const document = documentOf([worn("work")])
    document.stations[0]!.defaults = { agent: { program: "codex", effort: "high" } }
    document.agents = {
      default: { program: "claude-code", model: { provider: "anthropic", modelId: "claude-opus-5-5" }, effort: "medium" },
      ladders: {
        default: {
          rungs: [{ program: "claude-code", account: "work" }, { program: "codex", effort: "high" }],
          rules: { onWarning: "write-handoff-and-move", compactFromPercent: 30, returnOnReset: false, probes: [] },
          stations: ["workers"],
        },
      },
      handoff: "compact-on-target",
    }
    const file = JSON.parse(encodeStateDocumentFile(document, BUILD))
    expect(file.schemaVersion).toBe(STATE_DOCUMENT_SCHEMA_VERSION)
    const again = restore(file)
    expect(again.migrations).toEqual([])
    expect(again.document.agents).toEqual(document.agents!)
    expect(again.document.stations[0]!.defaults).toEqual({ agent: { program: "codex", effort: "high" } })
    expect(tendiesOfRole(again.document, "workers")[0]!.run).toMatchObject({ configured: { account: "work" } })
  })

  test("a conversation's seat reopens with it, a record without one reads, and a seat that is not text is refused", () => {
    const run = { kind: "conversation" as const, keepAlive: false, rest: { kind: "none" as const }, program: "claude-code", stateDir: "/state/conversations/talk", summary: { status: "idle", revision: 2, epoch: 2, pendingRequests: 0 } }
    const seated = configuredSession("talk", { run: { ...run, seat: "lead" } as ConfiguredLaunchSessionRecord["run"] })
    const raw = JSON.parse(encodeStateDocumentFile(documentOf([seated]), BUILD))
    expect(tendiesOfRole(restore(raw).document, "workers")[0]!.run).toMatchObject({ seat: "lead" })
    const seatless = JSON.parse(encodeStateDocumentFile(documentOf([configuredSession("talk", { run: run as ConfiguredLaunchSessionRecord["run"] })]), BUILD))
    expect(tendiesOfRole(restore(seatless).document, "workers")[0]!.run).not.toHaveProperty("seat")
    raw.tendies[0].session.run.seat = 3
    expect(() => restore(raw)).toThrow(/seat/)
  })

  test("a conversation a fallback moved reopens on its home ladder, knowing where it moved from and until when", () => {
    const leftFrom = { choice: { program: "claude-code", account: "work", effort: "medium" }, window: "seven_day", resetsAt: "2026-10-01T14:10:00.000Z" }
    const moved = configuredSession("talk", {
      run: {
        kind: "conversation", keepAlive: false, rest: { kind: "none" as const },
        program: "codex",
        stateDir: "/state/conversations/talk",
        summary: { status: "idle", revision: 2, epoch: 2, pendingRequests: 0 },
        home: { kind: "ladder" as const },
        leftFrom,
      },
    })
    const again = restore(JSON.parse(encodeStateDocumentFile(documentOf([moved]), BUILD)))
    expect(again.migrations).toEqual([])
    expect(tendiesOfRole(again.document, "workers")[0]!.run).toMatchObject({ home: { kind: "ladder" }, leftFrom })
    const bad = (key: string, value: unknown) => {
      const raw = JSON.parse(encodeStateDocumentFile(documentOf([moved]), BUILD))
      raw.tendies[0].session.run[key] = value
      return () => restore(raw)
    }
    expect(bad("leftFrom", { ...leftFrom, resetsAt: "soon" })).toThrow(/leftFrom\.resetsAt must be a time/)
    expect(bad("leftFrom", { ...leftFrom, choice: { program: "" } })).toThrow(/leftFrom\.choice\.program/)
    expect(bad("leftFrom", { ...leftFrom, reason: "x" })).toThrow(/"reason"/)
    expect(bad("home", { kind: "pin" })).toThrow(/home\.kind must be "ladder"/)
    expect(bad("fallbackFrom", leftFrom)).toThrow(/"fallbackFrom"/)
  })

  test("a malformed policy is refused for what it is", () => {
    const bad = (agents: unknown) => ({ ...JSON.parse(encodeStateDocumentFile(emptyStateDocument(), BUILD)), agents })
    expect(() => restore(bad({ default: { model: { provider: "a", modelId: "b" } } }))).toThrow(/agents\.default\.program must be a non-empty string/)
    const rules = { onWarning: "stay", compactFromPercent: 20, returnOnReset: true, probes: [] }
    const ladder = (value: unknown) => bad({ ladders: { default: value } })
    expect(() => restore(bad({ fallback: { rungs: [{ program: "codex" }], rules } }))).toThrow(/"fallback"/)
    expect(() => restore(bad({ ladders: [] }))).toThrow(/agents\.ladders must be an object/)
    expect(() => restore(ladder([{ program: "codex" }]))).toThrow(/agents\.ladders\.default must be an object/)
    expect(() => restore(ladder({ rungs: [{ program: "codex" }], stations: [] }))).toThrow(/agents\.ladders\.default/)
    expect(() => restore(ladder({ rungs: [], rules, stations: [] }))).toThrow(/agents\.ladders\.default\.rungs must be a non-empty array/)
    expect(() => restore(ladder({ rungs: [{ program: "codex", wear: "x" }], rules, stations: [] }))).toThrow(/"wear"/)
    expect(() => restore(ladder({ rungs: [{ program: "codex" }], rules, stations: "prs" }))).toThrow(/agents\.ladders\.default\.stations must be "rest" or an array of station ids/)
    expect(() => restore(bad({ ladders: { a: { rungs: [{ program: "codex" }], rules, stations: ["prs"] }, b: { rungs: [{ program: "pi" }], rules, stations: ["prs"] } } })))
      .toThrow(/the station "prs" is served by the ladders "a" and "b"/)
    expect(() => restore(bad({ default: { program: "" } }))).toThrow(/agents\.default\.program must be a non-empty string/)
    expect(() => restore(bad({ ladder: [] }))).toThrow(/"ladder"/)
    expect(() => restore(bad({ rules }))).toThrow(/"rules"/)
    expect(() => restore(ladder({ rungs: [{ program: "codex" }], rules: { onWarning: "stay", compactFromPercent: 20 }, stations: [] }))).toThrow(/agents\.ladders\.default\.rules/)
    expect(() => restore(ladder({ rungs: [{ program: "codex" }], rules: { ...rules, onWarning: "later" }, stations: [] }))).toThrow(/agents\.ladders\.default\.rules\.onWarning/)
  })
})

describe("the named-ladders rung", () => {
  const laddersRung = STATE_DOCUMENT_MIGRATIONS.findIndex((step) => step.summary.startsWith("the one fallback becomes the ladder named default"))
  const WORK = { program: "claude-code", account: "work" }
  const PERSONAL = { program: "claude-code", account: "personal" }
  const TEND_BASE = { program: "pi", account: "tend-base", model: { provider: "litellm", modelId: "anthropic/us/claude-opus-5-5" } }
  const fallback = {
    rungs: [WORK, PERSONAL, TEND_BASE],
    rules: { onWarning: "stay" as const, compactFromPercent: 20, returnOnReset: true, probes: [] },
    onRefusal: { program: "pi", account: "own", model: { provider: "litellm", modelId: "modal/us/kimi-k3" } },
  }

  test("is followed by the rungs that have default serve the rest and shells go home", () => {
    expect(laddersRung).toBe(STATE_DOCUMENT_SCHEMA_VERSION - 8)
  })

  test("the one fallback becomes ladders.default serving every station, and every station walks it as it walked the fallback", () => {
    const legacy = withStationAdded(documentOf([configuredSession("talk")]), { id: "prs", title: "PRs", updatedRevision: 1, draw: null, view: null, conditions: [], sessions: [] })
    const raw = JSON.parse(nestedFile(encodeStateDocumentFile(legacy, BUILD)))
    raw.schemaVersion = laddersRung
    raw.agents = { default: WORK, fallback, release: { afterIdleMinutes: 15 } }
    const restored = restore(raw)
    expect(restored.migrations.map((step) => step.from)).toEqual(versionsFrom(laddersRung))
    expect(restored.document.agents).toEqual({ default: WORK, ladders: { default: { ...fallback, stations: "rest" } }, release: { afterIdleMinutes: 15 } })
    const ledger = { at: NOW, marks: [{ program: "claude-code", account: "work" }] }
    const events: readonly RoutingEvent[] = [{ kind: "limit", limit: { window: "five_hour", exhausted: true, detail: "rejected" } }, { kind: "wake" }, { kind: "idle" }]
    const standings: readonly Standing[] = [WORK, PERSONAL, TEND_BASE].map((route) => ({ route, home: { kind: "ladder", ladder: "default" } }))
    const walks = (ladder: Ladder) => standings.flatMap((standing) => events.map((event) => decide({ standing, event, ladder, fence: ALLOW_EVERYTHING, ledger })))
    for (const stationId of ["workers", "prs"]) {
      expect(walks(stationLadderOf(restored.document.agents, stationId, ALLOW_EVERYTHING)!)).toEqual(walks(fallback))
    }
  })

  test("a document with no fallback names no ladder", () => {
    const raw = JSON.parse(nestedFile(encodeStateDocumentFile(documentOf([]), BUILD)))
    raw.schemaVersion = laddersRung
    raw.agents = { default: WORK }
    expect(restore(raw).document.agents).toEqual({ default: WORK })
  })
})

describe("the default-serves-the-rest rung", () => {
  const restRung = STATE_DOCUMENT_MIGRATIONS.findIndex((step) => step.summary.startsWith("the ladder named default serves every station no other"))
  const rules = { onWarning: "stay" as const, compactFromPercent: 20, returnOnReset: true, probes: [] }
  const DEFAULT_RUNGS = [{ program: "pi", account: "own" }]
  const WORKERS_RUNGS = [{ program: "claude-code", account: "work" }]
  const atRung = (ladders: unknown) => {
    const legacy = ["pantry", "wf-x-plan"].reduce(
      (document, id) => withStationAdded(document, { id, title: id, updatedRevision: 1, draw: null, view: null, conditions: [], sessions: [] }),
      documentOf([]),
    )
    const raw = JSON.parse(nestedFile(encodeStateDocumentFile(legacy, BUILD)))
    raw.schemaVersion = restRung
    raw.agents = { ladders }
    return restore(raw)
  }

  test("comes just before the shells-go-home rung", () => {
    expect(restRung).toBe(STATE_DOCUMENT_SCHEMA_VERSION - 7)
  })

  test("a default listing station ids serves the rest, the ids another ladder names drop from it, and every station walks the ladder it walked before", () => {
    const restored = atRung({ default: { rungs: DEFAULT_RUNGS, rules, stations: ["pantry", "wf-x-plan", "workers"] }, workers: { rungs: WORKERS_RUNGS, rules, stations: ["workers"] } })
    expect(restored.migrations.map((step) => step.from)).toEqual(versionsFrom(restRung))
    expect(restored.document.agents?.ladders).toEqual({ default: { rungs: DEFAULT_RUNGS, rules, stations: "rest" }, workers: { rungs: WORKERS_RUNGS, rules, stations: ["workers"] } })
    expect(stationLadderOf(restored.document.agents, "pantry", ALLOW_EVERYTHING)?.rungs).toEqual(DEFAULT_RUNGS)
    expect(stationLadderOf(restored.document.agents, "wf-x-plan", ALLOW_EVERYTHING)?.rungs).toEqual(DEFAULT_RUNGS)
    expect(stationLadderOf(restored.document.agents, "workers", ALLOW_EVERYTHING)?.rungs).toEqual(WORKERS_RUNGS)
  })

  test("a policy with no ladder named default keeps its ladders as they were", () => {
    const ladders = { workers: { rungs: WORKERS_RUNGS, rules, stations: ["workers"] } }
    expect(atRung(ladders).document.agents?.ladders).toEqual(ladders)
  })
})

describe("the closed-board recency rung", () => {
  const recencyRung = STATE_DOCUMENT_MIGRATIONS.findIndex((step) => step.summary.startsWith("closed boards record when"))
  const board = (name: string) => ({ name, revision: 1, shapes: [] })

  test("a document written before it stamps its closed boards in the order it held them, the newest at the migration's instant", () => {
    const legacy = { ...documentOf([configuredSession("talk")]), archived: [{ stationId: "workers", session: configuredSession("shelved") }] }
    const raw = JSON.parse(nestedFile(encodeStateDocumentFile(legacy, BUILD)))
    const history = { "plan-a": board("a"), "7": board("seven"), "plan-b": board("b") }
    raw.stations[0].sessions[0].run.archivedBoards = history
    raw.archived[0].session.run.archivedBoards = { only: board("only") }
    raw.schemaVersion = recencyRung
    const restored = restore(raw)
    expect(restored.migrations.map((step) => step.from)).toEqual(versionsFrom(recencyRung))
    const held = Object.keys(history)
    const run = tendiesOfRole(restored.document, "workers")[0]!.run
    if (run?.kind !== "conversation") throw new Error("unreachable")
    expect(run.archivedBoards).toEqual(Object.fromEntries(held.map((id, at) => [
      id,
      { name: history[id as keyof typeof history].name, closedAt: new Date(NOW - (held.length - 1 - at)).toISOString() },
    ])))
    expect(restored.document.archived[0]!.session.run).toMatchObject({
      archivedBoards: { only: { name: "only", closedAt: new Date(NOW).toISOString() } },
    })
    const again = restore(JSON.parse(encodeStateDocumentFile(restored.document, BUILD)))
    expect(again.migrations).toEqual([])
    expect(again.document).toEqual(restored.document)
  })

  test("a conversation that closed no board climbs unchanged", () => {
    const legacy = documentOf([configuredSession("talk")])
    const raw = JSON.parse(nestedFile(encodeStateDocumentFile(legacy, BUILD)))
    raw.schemaVersion = recencyRung
    const restored = restore(raw)
    expect(restored.migrations.map((step) => step.from)).toEqual(versionsFrom(recencyRung))
    expect(restored.document).toEqual(legacy)
    expect(restored.closedBoards).toEqual([])
  })
})

describe("the closed-board files rung", () => {
  const filesRung = STATE_DOCUMENT_MIGRATIONS.findIndex((step) => step.summary.startsWith("closed boards leave the document"))
  const board = (name: string | undefined, text: string): BoardRecord => ({
    ...(name === undefined ? {} : { name }),
    revision: 2,
    shapes: [{ id: text, kind: "rect", x: 0, y: 0, w: 100, h: 40, text }],
  })

  test("comes just before the ready-versions rung", () => {
    expect(filesRung).toBe(STATE_DOCUMENT_MIGRATIONS.findIndex((step) => step.summary.startsWith("a version that builds activates on its own")) - 1)
  })

  test("whole closed boards leave the document as files to write, and the document keeps each one's id, name and closing time", () => {
    const legacy = { ...documentOf([configuredSession("talk")]), archived: [{ stationId: "workers", session: configuredSession("shelved") }] }
    const raw = JSON.parse(nestedFile(encodeStateDocumentFile(legacy, BUILD)))
    raw.stations[0].sessions[0].run.archivedBoards = {
      plan: { board: board("Plan", "first"), closedAt: "2026-09-01T00:00:00.000Z" },
      "7": { board: board(undefined, "second"), closedAt: "2026-09-01T00:00:01.000Z" },
    }
    raw.archived[0].session.run.archivedBoards = {
      notes: { board: board("Notes", "third"), closedAt: "2026-09-01T00:00:02.000Z" },
    }
    raw.schemaVersion = filesRung
    const restored = restore(raw)
    expect(restored.migrations.map((step) => step.from)).toEqual(versionsFrom(filesRung))
    expect(tendiesOfRole(restored.document, "workers")[0]!.run).toMatchObject({
      archivedBoards: {
        plan: { name: "Plan", closedAt: "2026-09-01T00:00:00.000Z" },
        "7": { closedAt: "2026-09-01T00:00:01.000Z" },
      },
    })
    expect(restored.document.archived[0]!.session.run).toMatchObject({
      archivedBoards: { notes: { name: "Notes", closedAt: "2026-09-01T00:00:02.000Z" } },
    })
    expect(JSON.stringify(restored.document)).not.toContain("shapes")
    expect(restored.closedBoards).toEqual([
      { sessionId: "talk", boardId: "7", board: board(undefined, "second") },
      { sessionId: "talk", boardId: "plan", board: board("Plan", "first") },
      { sessionId: "shelved", boardId: "notes", board: board("Notes", "third") },
    ])
    const again = restore(JSON.parse(encodeStateDocumentFile(restored.document, BUILD)))
    expect(again.migrations).toEqual([])
    expect(again.closedBoards).toEqual([])
    expect(again.document).toEqual(restored.document)
  })

  test("a closed board that does not decode refuses the document by name", () => {
    const raw = JSON.parse(nestedFile(encodeStateDocumentFile(documentOf([configuredSession("talk")]), BUILD)))
    raw.stations[0].sessions[0].run.archivedBoards = { plan: { board: { revision: 1 }, closedAt: "2026-09-01T00:00:00.000Z" } }
    raw.schemaVersion = filesRung
    expect(() => restore(raw)).toThrow(/closed board "plan" of "talk" is missing "shapes"/)
  })
})

describe("the bare-model rung", () => {
  const bareRung = STATE_DOCUMENT_MIGRATIONS.findIndex((step) => step.summary.startsWith("a model named by its bare id"))
  const opus = { program: "claude-code", model: { provider: "", modelId: "claude-opus-5-5" }, effort: "medium" }
  const kimi = { program: "pi", model: { provider: "litellm", modelId: "modal/us/kimi-k3" }, effort: "xhigh" }
  const legacyRaw = () => {
    const legacy = { ...documentOf([configuredSession("talk")]), archived: [{ stationId: "workers", session: configuredSession("shelved") }] }
    const raw = JSON.parse(nestedFile(encodeStateDocumentFile(legacy, BUILD)))
    raw.stations[0].defaults = { agent: { program: "claude-code", model: { provider: "", modelId: "sonnet" } } }
    raw.stations[0].sessions[0].run.configured = { model: { provider: "", modelId: "opus" }, account: "work" }
    raw.stations[0].sessions[0].run.fallbackFrom = { choice: opus, window: "seven_day", resetsAt: "2026-10-01T14:10:00.000Z" }
    raw.archived[0].session.run.configured = { model: { provider: "litellm", modelId: "sol" } }
    raw.agents = { default: opus, fallback: [opus, kimi] }
    raw.composer = { recents: [{ provider: "", modelId: "opus" }, { provider: "litellm", modelId: "sol" }] }
    raw.schemaVersion = bareRung
    return raw
  }

  test("a model written with an empty provider names none; one with a provider keeps it", () => {
    const restored = restore(legacyRaw())
    expect(restored.migrations.map((step) => step.from)).toEqual(versionsFrom(bareRung))
    const bareOpus = { program: "claude-code", model: { modelId: "claude-opus-5-5" }, effort: "medium" }
    const station = restored.document.stations[0]!
    expect(station.defaults).toEqual({ agent: { program: "claude-code", model: { modelId: "sonnet" } } })
    expect(tendiesOfRole(restored.document, "workers")[0]!.run).toMatchObject({
      configured: { model: { modelId: "opus" }, account: "work" },
      leftFrom: { choice: bareOpus },
    })
    expect(restored.document.archived[0]!.session.run).toMatchObject({ configured: { model: { provider: "litellm", modelId: "sol" } } })
    expect(restored.document.agents).toEqual({
      default: bareOpus,
      ladders: { default: { rungs: [bareOpus, { ...kimi, account: "own" }], rules: { onWarning: "stay", compactFromPercent: 20, returnOnReset: true, probes: [] }, onRefusal: { program: "pi", model: { provider: "litellm", modelId: "modal/us/kimi-k3" }, account: "own" }, stations: "rest" } },
    })
    expect(restored.document.composer).toEqual({ recents: [{ modelId: "opus" }, { provider: "litellm", modelId: "sol" }] })
    const again = restore(JSON.parse(encodeStateDocumentFile(restored.document, BUILD)))
    expect(again.migrations).toEqual([])
    expect(again.document).toEqual(restored.document)
  })

  test("an empty ladder written before was no fallback, and leaves none", () => {
    const raw = legacyRaw()
    raw.agents = { fallback: [], handoff: "compact-on-target" }
    expect(restore(raw).document.agents).toEqual({ handoff: "compact-on-target" })
  })

  test("a current document that still carries an empty provider is refused for it", () => {
    const raw = flattened(legacyRaw())
    raw.schemaVersion = STATE_DOCUMENT_SCHEMA_VERSION
    raw.agents = { default: opus }
    expect(() => restore(raw)).toThrow(/provider must be a non-empty string/)
  })
})

describe("the stopping rung", () => {
  const stoppingRung = STATE_DOCUMENT_MIGRATIONS.findIndex((rung) => rung.summary.includes("stopping"))
  const stopping = (pendingRequests: number) => configuredSession("talk", {
    run: {
      kind: "conversation", keepAlive: false, rest: { kind: "none" as const },
      program: "pi",
      stateDir: "/state/conversations/talk",
      summary: { status: "stopping", revision: 4, epoch: 1, pendingRequests },
    },
  })

  test("a document written before it climbs it unchanged", () => {
    const raw = JSON.parse(nestedFile(encodeStateDocumentFile(documentOf([configuredSession("talk")]), BUILD)))
    raw.schemaVersion = stoppingRung
    const restored = restore(raw)
    expect(restored.migrations.map((step) => step.from)).toEqual(versionsFrom(stoppingRung))
    expect(tendiesOfRole(restored.document, "workers")[0]!.run).toMatchObject({ summary: { status: "idle" } })
  })

  test("a stopping glance reopens whole, with or without the ask its stop will end; waiting without an ask is still refused", () => {
    for (const pending of [0, 1]) {
      const again = restore(JSON.parse(encodeStateDocumentFile(documentOf([stopping(pending)]), BUILD)))
      expect(tendiesOfRole(again.document, "workers")[0]!.run).toMatchObject({ summary: { status: "stopping", pendingRequests: pending } })
    }
    const raw = JSON.parse(encodeStateDocumentFile(documentOf([stopping(0)]), BUILD))
    raw.tendies[0].session.run.summary.status = "waiting"
    expect(() => restore(raw)).toThrow(/says "waiting" with 0 pending requests/)
    raw.tendies[0].session.run.summary = { status: "running", revision: 4, epoch: 1, pendingRequests: 1 }
    expect(() => restore(raw)).toThrow(/says "running" with 1 pending requests/)
  })
})

describe("the mail-metadata rung", () => {
  const metaRung = STATE_DOCUMENT_MIGRATIONS.findIndex((step) => step.summary.startsWith("mail carries stamped metadata"))
  const mailbox = (messages: unknown[]) => ({ revision: messages.length, bytes: 2 * messages.length, messages })
  const legacyMessage = (revision: number, extra: Record<string, unknown>) =>
    ({ id: `m${revision}`, revision, from: { kind: "user" }, body: "hi", createdAt: "2026-09-30T10:00:00Z", ...extra })

  test("comes just before the callsign rung", () => {
    expect(metaRung).toBe(STATE_DOCUMENT_MIGRATIONS.findIndex((step) => step.summary.startsWith("every session is called by a word pair")) - 1)
  })

  test("a message's delivery moves into meta, a missing one reads queue, live and archived alike", () => {
    const legacy = { ...documentOf([session("lane")]), archived: [{ stationId: "workers", session: session("shelved") }] }
    const raw = JSON.parse(nestedFile(encodeStateDocumentFile(legacy, BUILD)))
    raw.stations[0].sessions[0].mail = mailbox([legacyMessage(1, {}), legacyMessage(2, { delivery: "steer" })])
    raw.archived[0].session.mail = mailbox([legacyMessage(1, { to: { kind: "user" } })])
    raw.schemaVersion = metaRung
    const restored = restore(raw)
    expect(restored.migrations.map((step) => step.from)).toEqual(versionsFrom(metaRung))
    expect(tendiesOfRole(restored.document, "workers")[0]!.mail!.messages.map((message) => message.meta)).toEqual([
      { delivery: "queue" },
      { delivery: "steer" },
    ])
    expect(Object.hasOwn(tendiesOfRole(restored.document, "workers")[0]!.mail!.messages[1]!, "delivery")).toBe(false)
    expect(restored.document.archived[0]!.session.mail!.messages[0]).toMatchObject({ to: { kind: "user" }, meta: { delivery: "queue" } })
    const again = restore(JSON.parse(encodeStateDocumentFile(restored.document, BUILD)))
    expect(again.migrations).toEqual([])
    expect(again.document).toEqual(restored.document)
  })

  test("at the current schema a message without meta, or with the old key, is refused", () => {
    const raw = JSON.parse(encodeStateDocumentFile(documentOf([session("lane")]), BUILD))
    raw.tendies[0].session.mail = { ...mailbox([legacyMessage(1, {})]), spoken: 1 }
    expect(() => restore(raw)).toThrow(/"meta"/)
    raw.tendies[0].session.mail = { ...mailbox([legacyMessage(1, { meta: { delivery: "queue" }, delivery: "steer" })]), spoken: 1 }
    expect(() => restore(raw)).toThrow(/"delivery"/)
  })
})

describe("the callsign rung", () => {
  const callsignRung = STATE_DOCUMENT_MIGRATIONS.findIndex((step) => step.summary.startsWith("every session is called by a word pair"))
  const withoutCallsign = (record: SessionRecord): Record<string, unknown> => {
    const { callsign: _callsign, ...rest } = record
    return rest
  }
  const atVersionBefore = ({ tendies: _tendies, ...document }: Record<string, unknown>): Record<string, unknown> => ({
    ...JSON.parse(nestedFile(encodeStateDocumentFile(emptyStateDocument(), BUILD))),
    ...document,
    schemaVersion: callsignRung,
  })

  test("every session, live and archived, is called by its own word pair", () => {
    const document = documentOf([session("sess-a"), session("sess-b")])
    const restored = restore(atVersionBefore({
      ...document,
      stations: document.stations.map((station) => ({ ...station, sessions: tendiesOfRole(document, station.id).map(withoutCallsign) })),
      archived: [{ stationId: "workers", session: withoutCallsign(session("sess-c")) }],
    })).document
    const callsigns = [...tendiesOfRole(restored, "workers"), restored.archived[0]!.session].map((record) => record.callsign)
    for (const callsign of callsigns) expect(callsign).toMatch(/^[a-z]+-[a-z]+$/)
    expect(new Set(callsigns).size).toBe(3)
  })

  test("a callsign already held is kept, and a new one never takes it", () => {
    const fresh = withoutCallsign(session("sess-new"))
    const heldOnly = restore(atVersionBefore({ ...documentOf([]), stations: [{ ...documentOf([]).stations[0]!, sessions: [fresh] }] })).document
    const wanted = tendiesOfRole(heldOnly, "workers")[0]!.callsign
    const restored = restore(atVersionBefore({
      ...documentOf([]),
      stations: [{ ...documentOf([]).stations[0]!, sessions: [fresh, session("sess-old", { callsign: wanted })] }],
    })).document
    const [made, kept] = tendiesOfRole(restored, "workers")
    expect(kept!.callsign).toBe(wanted)
    expect(made!.callsign).not.toBe(wanted)
    expect(made!.callsign).toMatch(/^[a-z]+-[a-z]+$/)
  })
})

describe("the identity revision rung", () => {
  const identityRung = STATE_DOCUMENT_MIGRATIONS.findIndex((step) => step.summary.startsWith("a session's identity carries the revision"))
  const unrevised = (record: SessionRecord): Record<string, unknown> => {
    const { identityRevision: _identityRevision, ...rest } = record
    return rest
  }

  test("comes just before the mail-when rung", () => {
    expect(identityRung).toBe(STATE_DOCUMENT_SCHEMA_VERSION - 16)
  })

  test("every session written before it, live and archived, starts at identity revision zero", () => {
    const document = documentOf([session("sess-a", { refs: [{ kind: "pr", id: "41" }] })])
    const restored = restore({
      ...JSON.parse(nestedFile(encodeStateDocumentFile(emptyStateDocument(), BUILD))),
      ...JSON.parse(nestedFile(JSON.stringify(document))),
      stations: document.stations.map((station) => ({ ...station, sessions: tendiesOfRole(document, station.id).map(unrevised) })),
      archived: [{ stationId: "workers", session: unrevised(session("sess-c")) }],
      schemaVersion: identityRung,
    })
    expect(restored.migrations.map((step) => step.from)).toEqual(versionsFrom(identityRung))
    expect(tendiesOfRole(restored.document, "workers")[0]).toMatchObject({ identityRevision: 0, refs: [{ kind: "pr", id: "41" }] })
    expect(restored.document.archived[0]!.session.identityRevision).toBe(0)
  })

  test("a current session without one is refused for what it lacks", () => {
    const raw = JSON.parse(encodeStateDocumentFile(documentOf([session("lane")]), BUILD))
    delete raw.tendies[0].session.identityRevision
    expect(() => restore(raw)).toThrow(/identityRevision/)
  })
})

describe("the probes rung", () => {
  const probesRung = STATE_DOCUMENT_MIGRATIONS.findIndex((step) => step.summary.startsWith("a ladder's rules name the probes"))
  const rules = { onWarning: "stay", compactFromPercent: 20, returnOnReset: true }
  const atVersionBefore = (agents: unknown): Record<string, unknown> => ({
    ...JSON.parse(nestedFile(encodeStateDocumentFile(emptyStateDocument(), BUILD))),
    agents,
    schemaVersion: probesRung,
  })

  test("a ladder written before it carries no probes", () => {
    const restored = restore(atVersionBefore({ fallback: { rungs: [{ program: "codex" }], rules }, handoff: "compact-on-target" }))
    expect(restored.migrations.map((step) => step.from)).toEqual(versionsFrom(probesRung))
    expect(restored.document.agents as unknown).toMatchObject({ ladders: { default: { rungs: [{ program: "codex" }], rules: { ...rules, probes: [] } } }, handoff: "compact-on-target" })
    expect(restore(atVersionBefore({ default: { program: "codex" } })).document.agents).toEqual({ default: { program: "codex" } })
  })

  test("a current ladder keeps its probes, and a malformed probe is refused for what it is", () => {
    const probe = { program: "pi", model: { provider: "litellm", modelId: "cheap" }, effort: "off", everyMinutes: 15 }
    const document = { ...emptyStateDocument(), agents: { ladders: { default: { rungs: [{ program: "pi" }], rules: { ...rules, onWarning: "stay" as const, probes: [probe] }, stations: [] } } } }
    const again = restore(JSON.parse(encodeStateDocumentFile(document, BUILD)))
    expect(again.migrations).toEqual([])
    expect(again.document.agents).toEqual(document.agents)
    const bad = (probes: unknown) => ({ ...JSON.parse(encodeStateDocumentFile(emptyStateDocument(), BUILD)), agents: { ladders: { default: { rungs: [{ program: "pi" }], rules: { ...rules, probes }, stations: [] } } } })
    expect(() => restore(bad([{ ...probe, everyMinutes: 0 }]))).toThrow(/probes\[0\]\.everyMinutes must be at least 1/)
    expect(() => restore(bad([{ program: "pi", everyMinutes: 15 }]))).toThrow(/probes\[0\]/)
    expect(() => restore(bad({}))).toThrow(/probes must be an array/)
  })
})

describe("the refusal-fallback rung", () => {
  const refusalRung = STATE_DOCUMENT_MIGRATIONS.findIndex((step) => step.summary.startsWith("a ladder names who takes a turn its provider refused"))
  const rules = { onWarning: "stay", compactFromPercent: 20, returnOnReset: true, probes: [] }
  const kimi = { program: "pi", model: { provider: "litellm", modelId: "modal/us/kimi-k3" } }
  const atVersionBefore = (agents: unknown): Record<string, unknown> => ({
    ...JSON.parse(nestedFile(encodeStateDocumentFile(emptyStateDocument(), BUILD))),
    agents,
    schemaVersion: refusalRung,
  })

  test("a ladder written before it is seeded once with Kimi K3 on Pi through litellm", () => {
    const restored = restore(atVersionBefore({ fallback: { rungs: [{ program: "codex" }], rules }, handoff: "compact-on-target" }))
    expect(restored.migrations.map((step) => step.from)).toEqual(versionsFrom(refusalRung))
    expect(restored.document.agents).toEqual({ ladders: { default: { rungs: [{ program: "codex" }], rules, onRefusal: { ...kimi, account: "own" }, stations: [] } }, handoff: "compact-on-target" } as never)
  })

  test("a refusal fallback already written is kept, a policy without a ladder gains none, and a current document is not seeded again", () => {
    const codex = { program: "codex", effort: "high" }
    expect(restore(atVersionBefore({ fallback: { rungs: [{ program: "pi" }], rules, onRefusal: codex } })).document.agents?.ladders?.default?.onRefusal).toEqual(codex)
    expect(restore(atVersionBefore({ default: { program: "codex" } })).document.agents).toEqual({ default: { program: "codex" } })
    const document = { ...emptyStateDocument(), agents: { ladders: { default: { rungs: [{ program: "pi" }], rules: { ...rules, onWarning: "stay" as const }, stations: [] } } } }
    const again = restore(JSON.parse(encodeStateDocumentFile(document, BUILD)))
    expect(again.migrations).toEqual([])
    expect(again.document.agents?.ladders?.default?.onRefusal).toBeUndefined()
  })
})

describe("the Pi credential rung", () => {
  const credentialRung = STATE_DOCUMENT_MIGRATIONS.findIndex((step) => step.summary.startsWith("a Pi pick names its credential"))
  const rules = { onWarning: "stay", compactFromPercent: 20, returnOnReset: true, probes: [] }
  const plan = { program: "pi", model: { provider: "openai-codex", modelId: "gpt-5.5" } }
  const atVersionBefore = (agents: unknown, defaults?: unknown): Record<string, unknown> => {
    const raw = JSON.parse(nestedFile(encodeStateDocumentFile(documentOf([configuredSession("talk")]), BUILD)))
    if (defaults !== undefined) raw.stations[0].defaults = defaults
    return { ...raw, agents, schemaVersion: credentialRung }
  }

  test("comes just before the conversation-home rung", () => {
    expect(credentialRung).toBe(STATE_DOCUMENT_MIGRATIONS.length - 10)
  })

  test("a Pi rung or choice with no account runs on credential own; one with an account and other programs are kept", () => {
    const tagged = { ...plan, account: "tend-base" }
    const probe = { ...plan, effort: "off", everyMinutes: 15 }
    const restored = restore(atVersionBefore(
      { default: plan, fallback: { rungs: [{ program: "claude-code" }, plan, tagged], rules: { ...rules, probes: [probe] }, onRefusal: plan } },
      { agent: { program: "pi" } },
    ))
    expect(restored.migrations.map((step) => step.from)).toEqual(versionsFrom(credentialRung))
    const own = { ...plan, account: "own" }
    expect(restored.document.agents).toEqual({
      default: own,
      ladders: { default: { rungs: [{ program: "claude-code" }, own, tagged], rules: { ...rules, probes: [{ ...probe, account: "own" }] }, onRefusal: own, stations: "rest" } },
    } as never)
    expect(restored.document.stations[0]!.defaults).toEqual({ agent: { program: "pi", account: "own" } })
    const again = restore(JSON.parse(encodeStateDocumentFile(restored.document, BUILD)))
    expect(again.migrations).toEqual([])
    expect(again.document).toEqual(restored.document)
  })
})

describe("the ready-versions rung", () => {
  const readyRung = STATE_DOCUMENT_MIGRATIONS.findIndex((step) => step.summary.startsWith("a version that builds activates on its own"))

  test("comes just before the mail-spoken rung", () => {
    expect(readyRung).toBe(STATE_DOCUMENT_MIGRATIONS.findIndex((step) => step.summary.startsWith("a mailbox remembers how far")) - 1)
  })

  test("a station written with a pending version, or with none, climbs without it", () => {
    const legacy = documentOf([configuredSession("talk")])
    const raw = JSON.parse(nestedFile(encodeStateDocumentFile(legacy, BUILD)))
    raw.stations[0].pendingVersion = { fingerprint: "ready456" }
    raw.stations.push({ ...raw.stations[0], id: "planners", sessions: [], pendingVersion: null })
    raw.schemaVersion = readyRung
    const restored = restore(raw)
    expect(restored.migrations.map((step) => step.from)).toEqual(versionsFrom(readyRung))
    expect(restored.document.stations.map((station) => Object.hasOwn(station, "pendingVersion"))).toEqual([false, false])
    expect(restored.document.stations[0]).toEqual(legacy.stations[0])
  })
})

describe("the mail-spoken rung", () => {
  const spokenRung = STATE_DOCUMENT_MIGRATIONS.findIndex((step) => step.summary.startsWith("a mailbox remembers how far"))
  const mailbox = (revision: number) => ({
    revision,
    bytes: revision,
    messages: Array.from({ length: revision }, (_, index) =>
      ({ id: `m${index + 1}`, revision: index + 1, from: { kind: "user" }, body: "x", createdAt: "2026-10-10T10:00:00Z", meta: { delivery: "queue" } })),
  })

  test("comes just before the session-reveals rung", () => {
    expect(spokenRung).toBe(STATE_DOCUMENT_SCHEMA_VERSION - 20)
  })

  test("mail written before it counts as spoken, live and archived alike, so a restart never repeats it", () => {
    const legacy = { ...documentOf([session("lane"), session("quiet")]), archived: [{ stationId: "workers", session: session("shelved") }] }
    const raw = JSON.parse(nestedFile(encodeStateDocumentFile(legacy, BUILD)))
    raw.stations[0].sessions[0].mail = mailbox(3)
    raw.archived[0].session.mail = mailbox(1)
    raw.schemaVersion = spokenRung
    const restored = restore(raw)
    expect(restored.migrations.map((step) => step.from)).toEqual(versionsFrom(spokenRung))
    expect(tendiesOfRole(restored.document, "workers")[0]!.mail?.spoken).toBe(3)
    expect(tendiesOfRole(restored.document, "workers")[1]!.mail).toBeUndefined()
    expect(restored.document.archived[0]!.session.mail?.spoken).toBe(1)
  })

  test("at the current schema a mailbox that does not say how far it was spoken is refused", () => {
    const raw = JSON.parse(encodeStateDocumentFile(documentOf([session("lane")]), BUILD))
    raw.tendies[0].session.mail = mailbox(1)
    expect(() => restore(raw)).toThrow(/"spoken"|spoken/)
  })
})

describe("the session-reveals rung", () => {
  const revealRung = STATE_DOCUMENT_MIGRATIONS.findIndex((step) => step.summary.startsWith("a session remembers the last thing it revealed"))

  test("comes just before the mail-pressed-by rung, and a document from before it climbs unchanged", () => {
    expect(revealRung).toBe(STATE_DOCUMENT_SCHEMA_VERSION - 19)
    const legacy = documentOf([configuredSession("talk")])
    const raw = JSON.parse(nestedFile(encodeStateDocumentFile(legacy, BUILD)))
    raw.schemaVersion = revealRung
    const restored = restore(raw)
    expect(restored.migrations.map((step) => step.from)).toEqual(versionsFrom(revealRung))
    expect(restored.document.stations[0]).toEqual(legacy.stations[0])
  })
})

describe("the mail-pressed-by rung", () => {
  const pressedRung = STATE_DOCUMENT_MIGRATIONS.findIndex((step) => step.summary.startsWith("mail an action sent names who pressed it"))
  const message = (revision: number, from: unknown, via?: unknown) =>
    ({ id: `m${revision}`, revision, from, body: "x", createdAt: "2026-10-14T10:00:00Z", meta: { delivery: "queue", ...(via === undefined ? {} : { via }) } })
  const mailbox = (messages: readonly unknown[]) => ({ revision: messages.length, bytes: messages.length, spoken: messages.length, messages })

  test("comes just before the conversation-keepAlive rung", () => {
    expect(pressedRung).toBe(STATE_DOCUMENT_SCHEMA_VERSION - 18)
  })

  test("an action's mail from before it was signed by whoever pressed, so that hand becomes the press, live and archived alike", () => {
    const legacy = { ...documentOf([session("lane")]), archived: [{ stationId: "workers", session: session("shelved") }] }
    const raw = JSON.parse(nestedFile(encodeStateDocumentFile(legacy, BUILD)))
    raw.stations[0].sessions[0].mail = mailbox([
      message(1, { kind: "user" }, { stationId: "prs", action: "squash" }),
      message(2, { kind: "station", stationId: "prs" }, { stationId: "prs" }),
      message(3, { kind: "agent", sessionId: "sess-a" }),
    ])
    raw.archived[0].session.mail = mailbox([message(1, { kind: "agent", sessionId: "sess-b" }, { stationId: "prs", action: "report" })])
    raw.schemaVersion = pressedRung
    const restored = restore(raw)
    expect(restored.migrations.map((step) => step.from)).toEqual(versionsFrom(pressedRung))
    expect(tendiesOfRole(restored.document, "workers")[0]!.mail!.messages.map((entry) => entry.meta.via)).toEqual([
      { stationId: "prs", action: "squash", pressedBy: { kind: "user" } },
      { stationId: "prs" },
      undefined,
    ])
    expect(restored.document.archived[0]!.session.mail!.messages[0]!.meta.via).toEqual({ stationId: "prs", action: "report", pressedBy: { kind: "agent", sessionId: "sess-b" } })
  })

  test("at the current schema an action's mail that names no presser is refused", () => {
    const raw = JSON.parse(encodeStateDocumentFile(documentOf([session("lane")]), BUILD))
    raw.tendies[0].session.mail = mailbox([{ ...message(1, { kind: "user" }, { stationId: "prs", action: "squash" }), when: "now" }])
    expect(() => restore(raw)).toThrow(/pressedBy/)
  })
})

describe("the conversation-keepAlive rung", () => {
  const keepAliveRung = STATE_DOCUMENT_MIGRATIONS.findIndex((step) => step.summary.startsWith("a conversation says whether it stays alive past the idle release"))
  const unsaid = (session: SessionRecord): unknown => {
    const raw = JSON.parse(JSON.stringify(session)) as { run?: Record<string, unknown> }
    if (raw.run !== undefined) delete raw.run.keepAlive
    return raw
  }

  test("comes just before the identity revision rung", () => {
    expect(keepAliveRung).toBe(STATE_DOCUMENT_SCHEMA_VERSION - 17)
  })

  test("no conversation written before it is kept alive, live and archived alike; a terminal run stays as it was", () => {
    const legacy = { ...documentOf([configuredSession("talk"), session("shell", { run: { kind: "terminal" } })]), archived: [{ stationId: "workers", session: configuredSession("shelved") }] }
    const raw = JSON.parse(nestedFile(encodeStateDocumentFile(legacy, BUILD)))
    raw.stations[0].sessions = tendiesOfRole(legacy, "workers").map(unsaid)
    raw.archived[0].session = unsaid(legacy.archived[0]!.session)
    raw.schemaVersion = keepAliveRung
    const restored = restore(raw)
    expect(restored.migrations.map((step) => step.from)).toEqual(versionsFrom(keepAliveRung))
    expect(tendiesOfRole(restored.document, "workers").map((entry) => entry.run?.kind === "conversation" ? entry.run.keepAlive : entry.run?.kind)).toEqual([false, "terminal"])
    expect(tendiesOfRole(restored.document, "workers")[1]!.run).toEqual({ kind: "terminal" })
    expect(restored.document.archived[0]!.session.run).toMatchObject({ kind: "conversation", keepAlive: false })
  })

  test("at the current schema a conversation that does not say whether it is kept alive, or says it as anything but a boolean, is refused, and one kept alive stays so", () => {
    const raw = JSON.parse(encodeStateDocumentFile(documentOf([configuredSession("talk")]), BUILD))
    raw.tendies[0].session.run.keepAlive = true
    expect(tendiesOfRole(restore(raw).document, "workers")[0]!.run).toMatchObject({ keepAlive: true })
    raw.tendies[0].session.run.keepAlive = "never"
    expect(() => restore(raw)).toThrow(/keepAlive/)
    delete raw.tendies[0].session.run.keepAlive
    expect(() => restore(raw)).toThrow(/keepAlive/)
  })
})

describe("the mail-when rung", () => {
  const whenRung = STATE_DOCUMENT_MIGRATIONS.findIndex((step) => step.summary.startsWith("every message names when it may be spoken"))
  const letter = (revision: number, extra: Record<string, unknown> = {}) =>
    ({ id: `m${revision}`, revision, from: { kind: "user" }, body: "x", createdAt: "2026-10-10T10:00:00Z", meta: { delivery: "queue" }, ...extra })
  const mailbox = (...messages: Record<string, unknown>[]) => ({ revision: messages.length, bytes: messages.length, spoken: 0, messages })

  test("comes just before the conversation-rest rung", () => {
    expect(whenRung).toBe(STATE_DOCUMENT_SCHEMA_VERSION - 15)
  })

  test("mail written before it that names no when is sent now, live and archived alike, and mail sent only into a running turn keeps it", () => {
    const legacy = { ...documentOf([session("lane")]), archived: [{ stationId: "workers", session: session("shelved") }] }
    const raw = JSON.parse(nestedFile(encodeStateDocumentFile(legacy, BUILD)))
    raw.stations[0].sessions[0].mail = mailbox(letter(1), letter(2, { when: "running" }))
    raw.archived[0].session.mail = mailbox(letter(1))
    raw.schemaVersion = whenRung
    const restored = restore(raw)
    expect(restored.migrations.map((step) => step.from)).toEqual(versionsFrom(whenRung))
    expect(tendiesOfRole(restored.document, "workers")[0]!.mail?.messages.map((message) => message.when)).toEqual(["now", "running"])
    expect(restored.document.archived[0]!.session.mail?.messages.map((message) => message.when)).toEqual(["now"])
  })

  test("at the current schema a message that names no when is refused", () => {
    const raw = JSON.parse(encodeStateDocumentFile(documentOf([session("lane")]), BUILD))
    raw.tendies[0].session.mail = mailbox(letter(1))
    expect(() => restore(raw)).toThrow(/when/)
  })
})

describe("the conversation-rest rung", () => {
  const restRung = STATE_DOCUMENT_MIGRATIONS.findIndex((step) => step.summary.startsWith("a conversation names why it rests"))
  const unnamed = (session: SessionRecord, restedByDaemon: boolean): unknown => {
    const raw = JSON.parse(JSON.stringify(session)) as { run?: Record<string, unknown> }
    if (raw.run?.kind !== "conversation") return raw
    delete raw.run.rest
    if (restedByDaemon) raw.run.restedByDaemon = true
    return raw
  }

  test("is the newest rung", () => {
    expect(restRung).toBe(STATE_DOCUMENT_SCHEMA_VERSION - 14)
  })

  test("a document written before it loads unchanged: the daemon's release flag becomes a released rest and silence becomes none, live and archived alike", () => {
    const legacy = {
      ...documentOf([configuredSession("released"), configuredSession("quiet"), session("shell", { run: { kind: "terminal" } })]),
      archived: [{ stationId: "workers", session: configuredSession("shelved") }],
    }
    const raw = JSON.parse(nestedFile(encodeStateDocumentFile(legacy, BUILD)))
    raw.stations[0].sessions = [
      unnamed(tendiesOfRole(legacy, "workers")[0]!, true),
      unnamed(tendiesOfRole(legacy, "workers")[1]!, false),
      unnamed(tendiesOfRole(legacy, "workers")[2]!, false),
    ]
    raw.archived[0].session = unnamed(legacy.archived[0]!.session, true)
    raw.schemaVersion = restRung
    const restored = restore(raw)
    expect(restored.migrations.map((step) => step.from)).toEqual(versionsFrom(restRung))
    const runs = tendiesOfRole(restored.document, "workers").map((entry) => entry.run)
    expect(runs[0]).toEqual({ ...tendiesOfRole(legacy, "workers")[0]!.run!, rest: { kind: "released" } } as never)
    expect(runs[1]).toEqual(tendiesOfRole(legacy, "workers")[1]!.run!)
    expect(runs[2]).toEqual({ kind: "terminal" })
    expect(restored.document.archived[0]!.session.run).toMatchObject({ kind: "conversation", rest: { kind: "released" } })
    expect(JSON.stringify(restored.document)).not.toContain("restedByDaemon")
  })

  test("a flag that says anything but true, or beside a named rest, is refused", () => {
    const raw = JSON.parse(nestedFile(encodeStateDocumentFile(documentOf([configuredSession("talk")]), BUILD)))
    raw.schemaVersion = restRung
    raw.stations[0].sessions[0].run.restedByDaemon = true
    expect(() => restore(raw)).toThrow(/restedByDaemon/)
    delete raw.stations[0].sessions[0].run.rest
    raw.stations[0].sessions[0].run.restedByDaemon = false
    expect(() => restore(raw)).toThrow(/restedByDaemon/)
  })

  test("at the current schema a conversation that does not name its rest, or names it by the old flag, is refused", () => {
    const raw = JSON.parse(encodeStateDocumentFile(documentOf([configuredSession("talk")]), BUILD))
    delete raw.tendies[0].session.run.rest
    expect(() => restore(raw)).toThrow(/rest/)
    raw.tendies[0].session.run.restedByDaemon = true
    expect(() => restore(raw)).toThrow(/restedByDaemon/)
  })
})

describe("the questions a session asked the person", () => {
  const asked = {
    id: "ask:1",
    askedAt: "2026-10-21T14:02:00.000Z",
    raisedBy: { kind: "agent" as const },
    context: "Choosing storage",
    questions: [{ question: "Which database?", options: [{ label: "Postgres", consequence: "Keeps joins" }], answer: { kind: "words" as const } }],
    wait: { waits: false as const, assumption: "Postgres" },
    answer: { at: "2026-10-21T14:05:00.000Z", by: { kind: "person" as const }, values: ["Postgres"], delivery: { kind: "failed" as const, detail: "no mailbox" } },
  }

  test("survive a round trip through the file", () => {
    const document = documentOf([session("a", { asks: [asked] })])
    const restored = restoreStateDocument(JSON.parse(encodeStateDocumentFile(document, BUILD)), { now: NOW, buildId: BUILD, homeAccounts: NO_ADDED_ACCOUNTS })
    expect(tendiesOfRole(restored.document, "workers")[0]!.asks).toEqual([asked])
  })

  test("a sign-in question with its secret answer kind and tend purpose survives a round trip", () => {
    const signIn = {
      ...asked,
      id: "ask:2",
      raisedBy: { kind: "tend" as const, purpose: { kind: "sign-in" as const, machine: "local", program: "claude-code", account: "own" } },
      questions: [{ question: "Sign in?", options: [], answer: { kind: "secret" as const } }],
      answer: null,
    }
    const document = documentOf([session("a", { asks: [signIn] })])
    const restored = restoreStateDocument(JSON.parse(encodeStateDocumentFile(document, BUILD)), { now: NOW, buildId: BUILD, homeAccounts: NO_ADDED_ACCOUNTS })
    expect(tendiesOfRole(restored.document, "workers")[0]!.asks).toEqual([signIn])
  })

  test("a question stored before questions named how they are answered is answered in words", () => {
    const written = JSON.parse(encodeStateDocumentFile(documentOf([session("a", { asks: [asked] })]), BUILD)) as { tendies: { session: { asks: { questions: Record<string, unknown>[] }[] } }[] }
    for (const question of written.tendies[0]!.session.asks[0]!.questions) delete question.answer
    const restored = restoreStateDocument(written, { now: NOW, buildId: BUILD, homeAccounts: NO_ADDED_ACCOUNTS })
    expect(tendiesOfRole(restored.document, "workers")[0]!.asks[0]!.questions[0]!.answer).toEqual({ kind: "words" })
  })

  test("an answer stored before answers named who gave them was the person's", () => {
    const written = JSON.parse(encodeStateDocumentFile(documentOf([session("a", { asks: [asked] })]), BUILD)) as { tendies: { session: { asks: { answer: Record<string, unknown> }[] } }[] }
    delete written.tendies[0]!.session.asks[0]!.answer.by
    const restored = restoreStateDocument(written, { now: NOW, buildId: BUILD, homeAccounts: NO_ADDED_ACCOUNTS })
    expect(tendiesOfRole(restored.document, "workers")[0]!.asks[0]!.answer!.by).toEqual({ kind: "person" })
  })

  test("are none in a document written before sessions kept them", () => {
    const written = JSON.parse(nestedFile(encodeStateDocumentFile(documentOf([session("a")]), BUILD))) as { stations: { sessions: Record<string, unknown>[] }[]; schemaVersion: number }
    const older = { ...written, schemaVersion: STATE_DOCUMENT_SCHEMA_VERSION - 13, stations: written.stations.map((station) => ({ ...station, sessions: station.sessions.map(({ asks: _asks, ...rest }) => rest) })) }
    expect(tendiesOfRole(restoreStateDocument(older, { now: NOW, buildId: BUILD, homeAccounts: NO_ADDED_ACCOUNTS }).document, "workers")[0]!.asks).toEqual([])
  })
})

describe("the session-moves rung", () => {
  const movesRung = STATE_DOCUMENT_MIGRATIONS.findIndex((step) => step.summary.startsWith("a session remembers the stations it moved away from"))

  test("comes just before the refusal-fallback rung, and a document from before it climbs with its sessions unmoved", () => {
    expect(movesRung).toBe(STATE_DOCUMENT_SCHEMA_VERSION - 12)
    const written = JSON.parse(nestedFile(encodeStateDocumentFile(documentOf([session("a")]), BUILD))) as { schemaVersion: number }
    const restored = restoreStateDocument({ ...written, schemaVersion: STATE_DOCUMENT_SCHEMA_VERSION - 12 }, { now: NOW, buildId: BUILD, homeAccounts: NO_ADDED_ACCOUNTS })
    expect(tendiesOfRole(restored.document, "workers")[0]!.movedFrom).toBeUndefined()
  })

  test("a session keeps the stations it moved away from across a write", () => {
    const written = JSON.parse(encodeStateDocumentFile(documentOf([session("a", { movedFrom: ["workers"] })]), BUILD))
    expect(tendiesOfRole(restoreStateDocument(written, { now: NOW, buildId: BUILD, homeAccounts: NO_ADDED_ACCOUNTS }).document, "workers")[0]!.movedFrom).toEqual(["workers"])
  })

  test("a record that names a former station twice is refused", () => {
    const written = JSON.parse(encodeStateDocumentFile(documentOf([session("a", { movedFrom: ["workers", "workers"] })]), BUILD))
    expect(() => restoreStateDocument(written, { now: NOW, buildId: BUILD, homeAccounts: NO_ADDED_ACCOUNTS })).toThrow("names a station twice")
  })
})

describe("the conversation-home rung", () => {
  const homeRung = STATE_DOCUMENT_MIGRATIONS.findIndex((step) => step.summary.startsWith("a conversation a limit moved walks its ladder back up"))
  const fallbackFrom = { choice: { program: "claude-code", account: "work" }, window: "seven_day", resetsAt: "2026-10-01T14:10:00.000Z" }
  const olderWith = (from: unknown) => {
    const written = JSON.parse(nestedFile(encodeStateDocumentFile({ ...documentOf([configuredSession("talk")]), archived: [{ stationId: "workers", session: configuredSession("shelved") }] }, BUILD)))
    written.stations[0].sessions[0].run.fallbackFrom = from
    written.archived[0].session.run.fallbackFrom = from
    return { ...written, schemaVersion: homeRung }
  }

  test("comes just before the named-ladders rung", () => {
    expect(homeRung).toBe(STATE_DOCUMENT_SCHEMA_VERSION - 9)
  })

  test("turns where a limit moved a conversation from into its home ladder, keeping where it left from for the lane", () => {
    const restored = restoreStateDocument(olderWith(fallbackFrom), { now: NOW, buildId: BUILD, homeAccounts: NO_ADDED_ACCOUNTS })
    for (const run of [tendiesOfRole(restored.document, "workers")[0]!.run, restored.document.archived[0]!.session.run]) {
      expect(run).toMatchObject({ home: { kind: "ladder" }, leftFrom: fallbackFrom })
      expect(run).not.toHaveProperty("fallbackFrom")
    }
  })

  test("a refusal's move keeps the route it goes back to on the next prompt, and walks no ladder", () => {
    const refused = { ...fallbackFrom, window: "content_filter", refusal: { reason: "content_filter" } }
    const run = tendiesOfRole(restoreStateDocument(olderWith(refused), { now: NOW, buildId: BUILD, homeAccounts: NO_ADDED_ACCOUNTS }).document, "workers")[0]!.run
    expect(run).toMatchObject({ leftFrom: refused })
    expect(run).not.toHaveProperty("home")
  })

  test("a conversation nothing moved climbs unchanged", () => {
    const written = JSON.parse(nestedFile(encodeStateDocumentFile(documentOf([configuredSession("talk")]), BUILD)))
    const run = tendiesOfRole(restoreStateDocument({ ...written, schemaVersion: homeRung }, { now: NOW, buildId: BUILD, homeAccounts: NO_ADDED_ACCOUNTS }).document, "workers")[0]!.run
    expect(run).not.toHaveProperty("home")
    expect(run).not.toHaveProperty("leftFrom")
  })
})

describe("the shells-go-home rung", () => {
  const shellsRung = STATE_DOCUMENT_MIGRATIONS.findIndex((step) => step.summary.startsWith("a station left standing only for the sessions in it"))
  const unavailable = { kind: "station-unavailable" as const, detail: 'No directory declares "wf-gone" anymore.' }
  const older = () => {
    const written = JSON.parse(nestedFile(encodeStateDocumentFile(stateDocumentOf({
      ...documentOf([session("a")]),
      stations: [
        { id: "workers", title: "Workers", updatedRevision: 3, draw: null, view: null, conditions: [], sessions: [session("a")] },
        { id: "wf-gone", title: "Gone", updatedRevision: 3, draw: null, view: null, conditions: [unavailable], sessions: [session("b", { movedFrom: ["workers"] })] },
        { id: "wf-empty", title: "Empty", updatedRevision: 3, draw: null, view: null, conditions: [unavailable], sessions: [] },
      ],
    }), BUILD)))
    return { ...written, schemaVersion: shellsRung }
  }

  test("comes just before the answer-drafts rung", () => {
    expect(shellsRung).toBe(STATE_DOCUMENT_SCHEMA_VERSION - 6)
  })

  test("marks a station an older build left standing for its sessions as outliving an owner it does not name, and nothing else", () => {
    const stations = restoreStateDocument(older(), { now: NOW, buildId: BUILD, homeAccounts: NO_ADDED_ACCOUNTS }).document.stations
    expect(stations.map(({ id, formerOwner }) => [id, formerOwner ?? null])).toEqual([["workers", null], ["wf-gone", { stationId: null }], ["wf-empty", null]])
  })

  test("a station's former owner survives a write", () => {
    const written = JSON.parse(encodeStateDocumentFile(stateDocumentOf({ ...documentOf([]), stations: [{ id: "wf-x", title: "X", updatedRevision: 1, draw: null, view: null, conditions: [], sessions: [], formerOwner: { stationId: "workers" } }] }), BUILD))
    expect(restoreStateDocument(written, { now: NOW, buildId: BUILD, homeAccounts: NO_ADDED_ACCOUNTS }).document.stations[0]!.formerOwner).toEqual({ stationId: "workers" })
  })
})

describe("the added-accounts rung", () => {
  const accountsRung = STATE_DOCUMENT_MIGRATIONS.findIndex((step) => step.summary.startsWith("Claude Code and Codex run only on accounts Tend added"))
  const rules = { onWarning: "stay", compactFromPercent: 20, returnOnReset: true, probes: [] }
  const opus = { program: "claude-code", model: { modelId: "claude-opus-5-5" } }
  const pi = { program: "pi", model: { provider: "openai-codex", modelId: "gpt-5.5" }, account: "own" }
  const onMachine = { "claude-code": ["work"] }
  const older = () => {
    const raw = JSON.parse(nestedFile(encodeStateDocumentFile(documentOf([
      configuredSession("unset", { run: { ...configuredSession("unset").run, program: "claude-code" } }),
      configuredSession("own", { run: { ...configuredSession("own").run, program: "claude-code", configured: { account: "own" } } }),
      configuredSession("spare", { run: { ...configuredSession("spare").run, program: "claude-code", configured: { account: "spare" } } }),
      configuredSession("pi", { run: { ...configuredSession("pi").run, configured: { account: "own" } } }),
    ]), BUILD)))
    raw.stations[0].defaults = { agent: { ...opus, account: "own" } }
    return {
      ...raw,
      agents: { default: opus, ladders: { default: { rungs: [{ ...opus, account: "own" }, pi, { program: "codex" }], rules: { ...rules, probes: [{ ...opus, effort: "low", everyMinutes: 15 }] }, onRefusal: opus, stations: "rest" } } },
      schemaVersion: accountsRung,
    }
  }

  test("comes just before the one-by-one mail rung", () => {
    expect(accountsRung).toBe(STATE_DOCUMENT_SCHEMA_VERSION - 4)
  })

  test("a stored Claude Code choice on own or on no account names the machine's added account; Pi's own, a named account and a program with none added are kept", () => {
    const restored = restoreStateDocument(older(), { now: NOW, buildId: BUILD, homeAccounts: onMachine })
    const work = { ...opus, account: "work" }
    expect(restored.document.agents).toEqual({
      default: work,
      ladders: { default: { rungs: [work, pi, { program: "codex" }], rules: { ...rules, probes: [{ ...work, effort: "low", everyMinutes: 15 }] }, onRefusal: work, stations: "rest" } },
    } as never)
    expect(restored.document.stations[0]!.defaults).toEqual({ agent: work })
    const accounts = tendiesOfRole(restored.document, "workers").map((each) => each.run?.kind === "conversation" ? each.run.configured?.account : null)
    expect(accounts).toEqual(["work", "work", "spare", "own"])
  })

  test("the devbox's workers ladder climbs work, then personal in place of own, then the Pi keys; its probes and refusal follow", () => {
    const work = { program: "claude-code", model: { modelId: "claude-opus-5-5" }, effort: "medium", account: "work" }
    const own = { ...work, account: "own" }
    const tendBase = { program: "pi", model: { provider: "anthropic", modelId: "claude-opus-5-5" }, effort: "medium", account: "tend-base" }
    const tendBackup = { ...tendBase, account: "tend-backup" }
    const workers = (rungs: readonly unknown[], probes: readonly unknown[], onRefusal: unknown) =>
      ({ rungs, rules: { ...rules, probes }, onRefusal, stations: ["workers"] })
    const raw = { ...older(), agents: { ladders: { workers: workers([work, own, tendBase, tendBackup], [{ ...work, everyMinutes: 15 }, { ...own, everyMinutes: 15 }], own) } } }
    const restored = restoreStateDocument(raw, { now: NOW, buildId: BUILD, homeAccounts: { "claude-code": ["work", "personal"] } })
    const personal = { ...work, account: "personal" }
    expect(restored.document.agents!.ladders).toEqual({
      workers: workers([work, personal, tendBase, tendBackup], [{ ...work, everyMinutes: 15 }, { ...personal, everyMinutes: 15 }], personal),
    } as never)
  })

  test("a ladder's own rung whose every signed-in account is already climbed is dropped, with its probe and its refusal", () => {
    const work = { ...opus, account: "work" }
    const raw = { ...older(), agents: { ladders: { default: { rungs: [work, { ...opus, account: "own" }, pi], rules: { ...rules, probes: [{ ...opus, effort: "low", everyMinutes: 15 }] }, onRefusal: opus, stations: "rest" } } } }
    const restored = restoreStateDocument(raw, { now: NOW, buildId: BUILD, homeAccounts: onMachine })
    expect(restored.document.agents!.ladders).toEqual({ default: { rungs: [work, pi], rules: { ...rules, probes: [] }, stations: "rest" } } as never)
  })

  test("with no account added on the machine, every choice is kept for launch to refuse in words", () => {
    const restored = restoreStateDocument(older(), { now: NOW, buildId: BUILD, homeAccounts: NO_ADDED_ACCOUNTS })
    expect(restored.document.stations[0]!.defaults).toEqual({ agent: { ...opus, account: "own" } })
  })
})

describe("the answer-drafts rung", () => {
  const draftsRung = STATE_DOCUMENT_MIGRATIONS.findIndex((step) => step.summary.startsWith("answers drafted on a board"))
  const comment = (id: string, extra: Record<string, unknown> = {}) =>
    ({ id, target: { shape: "tend-asks", at: { x: 10, y: 10 } }, author: "user", body: "Which database? → SQLite", state: "draft", revision: 1, createdAt: "2026-10-28T16:00:00.000Z", ...extra })
  const older = (comments: unknown[]) => {
    const written = JSON.parse(nestedFile(encodeStateDocumentFile(documentOf([configuredSession("talk")]), BUILD)))
    written.stations[0].sessions[0].run.boards = { plan: { revision: 1, shapes: [], comments } }
    return { ...written, schemaVersion: draftsRung }
  }

  test("comes just before the added-accounts rung", () => {
    expect(draftsRung).toBe(STATE_DOCUMENT_SCHEMA_VERSION - 5)
  })

  test("a board holding a drafted answer and a drafted comment loads with the answer gone and the comment kept", () => {
    const restored = restore(older([comment("ask-answer-ask-1", { answer: { ask: "ask:1", values: ["SQLite"] } }), comment("bc-1", { body: "Look here" })]))
    const run = tendiesOfRole(restored.document, "workers")[0]!.run
    expect(run?.kind === "conversation" ? run.boards?.plan?.comments?.map((entry) => entry.id) : null).toEqual(["bc-1"])
  })

  test("a board whose only drafts were answers loads with no comments", () => {
    const restored = restore(older([comment("ask-answer-ask-1", { answer: { ask: "ask:1", values: ["SQLite"] } })]))
    const run = tendiesOfRole(restored.document, "workers")[0]!.run
    expect(run?.kind === "conversation" ? run.boards?.plan : null).toEqual({ revision: 1, shapes: [] })
  })

  test("at the current schema a comment carrying an answer is refused", () => {
    const raw = older([comment("ask-answer-ask-1", { answer: { ask: "ask:1", values: ["SQLite"] } })])
    expect(() => restore({ ...flattened(raw), schemaVersion: STATE_DOCUMENT_SCHEMA_VERSION })).toThrow(/answer/)
  })
})

describe("the one-by-one mail rung", () => {
  const oneByOneRung = STATE_DOCUMENT_MIGRATIONS.findIndex((step) => step.summary.startsWith("mail may be sent to land one by one"))
  const withMail = (delivery: string) => {
    const raw = JSON.parse(encodeStateDocumentFile(documentOf([session("lane")]), BUILD))
    raw.stations[0].sessions[0].mail = {
      revision: 2,
      bytes: 2,
      spoken: 0,
      messages: [1, 2].map((revision) =>
        ({ id: `m${revision}`, revision, from: { kind: "user" }, body: "x", createdAt: "2026-11-16T10:00:00Z", when: "now", meta: { delivery: revision === 1 ? "queue" : delivery } })),
    }
    return raw
  }

  test("comes just before the first gardens rung", () => {
    expect(oneByOneRung).toBe(STATE_DOCUMENT_SCHEMA_VERSION - 3)
  })

  test("mail stored before it keeps its queue delivery, which reads as combined", () => {
    const restored = restore({ ...withMail("steer"), schemaVersion: oneByOneRung })
    expect(restored.document.stations[0]!.sessions[0]!.mail!.messages.map((message) => message.meta.delivery)).toEqual(["queue", "steer"])
  })

  test("mail sent one by one is kept, and a delivery it does not name is refused", () => {
    const restored = restore(withMail("one-by-one"))
    expect(restored.document.stations[0]!.sessions[0]!.mail!.messages.map((message) => message.meta.delivery)).toEqual(["queue", "one-by-one"])
    expect(() => restore(withMail("one-at-a-time"))).toThrow(/delivery must be one of queue, one-by-one, steer/)
  })
})

describe("the Tendy-garden rung", () => {
  const rung = STATE_DOCUMENT_MIGRATIONS.findIndex((step) => step.summary.startsWith("every Tendy has a garden"))
  const older = () => {
    const raw = JSON.parse(nestedFile(encodeStateDocumentFile({ ...documentOf([session("a", { parentId: "b" }), configuredSession("b")]), archived: [{ stationId: "workers", session: session("c") }] }, BUILD)))
    const { homeGarden: _homeGarden, ...rest } = raw
    const withoutBoard = ({ board: _board, ...kept }: Record<string, unknown>) => kept
    return {
      ...rest,
      stations: rest.stations.map((station: { sessions: Record<string, unknown>[] }) => ({ ...station, sessions: station.sessions.map(withoutBoard) })),
      archived: rest.archived.map((entry: { session: Record<string, unknown> }) => ({ ...entry, session: withoutBoard(entry.session) })),
      schemaVersion: rung,
    }
  }

  test("is the last rung", () => {
    expect(rung).toBe(STATE_DOCUMENT_SCHEMA_VERSION - 2)
  })

  test("every session, archived ones too, gains the garden starter with nothing proposed and keeps its parent; Home gains the board Tend ships and no Tendy", () => {
    const { document } = restore(older())
    const sessions = [...tendiesOfRole(document, "workers"), ...document.archived.map((entry) => entry.session)]
    expect(sessions.map(({ id, parentId, board }) => [id, parentId, board])).toEqual([
      ["a", "b", { template: STARTER_BOARDS.garden!, proposals: [] }],
      ["b", undefined, { template: STARTER_BOARDS.garden!, proposals: [] }],
      ["c", undefined, { template: STARTER_BOARDS.garden!, proposals: [] }],
    ])
    expect(document.homeGarden).toEqual({ board: { template: STARTER_BOARDS.home!, proposals: [] }, tendy: { kind: "none" } })
  })

  test("at the current schema a session with no board, or a document with no Home, is refused", () => {
    const home = { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }
    expect(() => restore({ ...flattened(older()), homeGarden: home, schemaVersion: STATE_DOCUMENT_SCHEMA_VERSION })).toThrow(/board/)
    const current = JSON.parse(encodeStateDocumentFile(documentOf([session("a")]), BUILD))
    const { homeGarden: _homeGarden, ...homeless } = current
    expect(() => restore(homeless)).toThrow(/homeGarden/)
    expect(() => restore({ ...current, homeGarden: { board: home.board } })).toThrow(/homeGarden/)
  })

  test("a Tendy's parent, its board's proposals and Home's Tendy survive a write", () => {
    const proposal = { id: "proposal-1", edit: { kind: "remove" as const, region: "tendies" }, by: { kind: "role" as const, role: "workers" }, at: "2026-11-11T10:00:00.000Z" }
    const board = { template: STARTER_BOARDS.garden!, proposals: [proposal] }
    const written = JSON.parse(encodeStateDocumentFile({
      ...documentOf([session("a", { parentId: "far-away", board })]),
      homeGarden: { board: { template: STARTER_BOARDS.home!, proposals: [] }, tendy: { kind: "tendy", id: "a" } },
    }, BUILD))
    const { document } = restore(written)
    expect(tendiesOfRole(document, "workers")[0]).toMatchObject({ parentId: "far-away", board })
    expect(document.homeGarden.tendy).toEqual({ kind: "tendy", id: "a" })
  })
})

describe("the flat-Tendies rung", () => {
  const rung = STATE_DOCUMENT_MIGRATIONS.findIndex((step) => step.summary.startsWith("a Tendy is saved once, in one list"))
  const station = (id: string, sessions: unknown[]) => ({ id, title: id, updatedRevision: 3, draw: null, view: null, conditions: [], sessions })
  const nested = (stations: unknown[]): Record<string, unknown> => ({
    ...JSON.parse(nestedFile(encodeStateDocumentFile(emptyStateDocument(), BUILD))),
    stations,
    schemaVersion: rung,
  })

  test("is the last rung", () => {
    expect(rung).toBe(STATE_DOCUMENT_SCHEMA_VERSION - 1)
  })

  test("lifts every station's sessions into one list, station by station and in each station's order, and the stations keep the rest", () => {
    const raw = nested([station("workers", [session("a"), session("b")]), station("empty", []), station("reviewers", [session("c")])])
    const lifted = STATE_DOCUMENT_MIGRATIONS[rung]!.apply(raw, { now: NOW, homeAccounts: NO_ADDED_ACCOUNTS, liftClosedBoard: () => {} })
    expect(lifted.tendies).toEqual([
      { stationId: "workers", session: session("a") },
      { stationId: "workers", session: session("b") },
      { stationId: "reviewers", session: session("c") },
    ])
    expect(lifted.stations).toEqual([station("workers", []), station("empty", []), station("reviewers", [])].map(({ sessions: _sessions, ...rest }) => rest))
  })

  test("a file from before it restores to the document it always did, and every read finds each Tendy under its role", () => {
    const { document } = restore(nested([station("workers", [session("a"), session("b")]), station("reviewers", [session("c")])]))
    expect(tendiesIn(document).map(({ stationId, session: { id } }) => [stationId, id])).toEqual([["workers", "a"], ["workers", "b"], ["reviewers", "c"]])
    expect(document.stations.map((each) => each.id)).toEqual(["workers", "reviewers"])
    expect(document.stations[0]).not.toHaveProperty("sessions")
  })

  test("an unversioned file already saved flat keeps its Tendies", () => {
    const { document } = restore(JSON.parse(JSON.stringify(withStationAdded(emptyStateDocument(), { ...stationRecordOf("workers"), sessions: [sessionRecordOf("a")] }))))
    expect(tendiesIn(document).map(({ stationId, session: { id } }) => [stationId, id])).toEqual([["workers", "a"]])
  })

  test("at the current schema a station that still nests its sessions is refused", () => {
    const raw = nested([station("workers", [session("a")])])
    expect(() => restore({ ...raw, tendies: [], schemaVersion: STATE_DOCUMENT_SCHEMA_VERSION })).toThrow(/stations\[0\] carries an unknown key "sessions"/)
  })
})
