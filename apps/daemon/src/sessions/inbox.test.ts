import { beforeEach, afterEach as afterRuntimeTest } from "bun:test"
import { createDaemonRuntime, type DaemonRuntime } from "../runtime/daemon-runtime"
import { describe, expect, test } from "bun:test"
import { mkdtemp, readFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import {
  createInboxHost,
  decodeInboxRecord,
  decodeWireInbox,
  INBOX_READ_RETENTION_MS,
  liveInboxItemsOf,
  markInboxRead,
  mergeInbox,
  projectInbox,
  reconcileInbox,
  spokenNameOf,
  type WireInbox,
  type WireInboxItem,
} from "./inbox"
import {
  decodeStateDocument,
  emptyStateDocument,
  projectSnapshot,
  type ContextRecord,
  type SessionRecord,
  type StateDocument,
} from "../state/state-document"
import { openStateWriter, STATE_DOCUMENT_FILENAME } from "../state/state-writer"
import { createStateSnapshotSource } from "../state/daemon-snapshot-projections"

let runtime: DaemonRuntime
beforeEach(() => { runtime = createDaemonRuntime() })
afterRuntimeTest(async () => { await runtime.dispose() })

const NOW = Date.parse("2026-09-03T12:00:00Z")
const HOUR = 60 * 60 * 1000

const session = (
  id: string,
  displayName: string,
  extra: Partial<SessionRecord> = {},
): SessionRecord => ({
  id,
  displayName,
  alive: true,
  machine: "local",
  terminal: "pi",
  terminalSessionId: null,
  token: `tok-${id}`,
  launch: { executable: "pi" },
  card: { context: null, agent: null },
  ...extra,
})

const waiting = (id: string, displayName: string, statusLine?: string): SessionRecord =>
  session(id, displayName, {
    run: {
      kind: "conversation",
      program: "pi",
      sessionFile: `/tmp/${id}.jsonl`,
      summary: {
        status: "waiting",
        revision: 3,
        epoch: 2,
        pendingRequests: 1,
        ...(statusLine === undefined ? {} : { statusLine }),
      },
    },
  })

const settled = (id: string, displayName: string): SessionRecord =>
  session(id, displayName, {
    run: {
      kind: "conversation",
      program: "pi",
      sessionFile: `/tmp/${id}.jsonl`,
      summary: { status: "idle", revision: 3, epoch: 2, pendingRequests: 0 },
    },
  })

const context = (
  id: string,
  title: string,
  sessions: SessionRecord[],
  draw: unknown = null,
): ContextRecord => ({
  id,
  title,
  updatedRevision: 0,
  draw,
  view: null,
  pendingVersion: null,
  conditions: [],
  sessions,
})

/** Explicit rows as already materialized by an authored projector. */
const withItems = (id: string, title: string, sessions: SessionRecord[], projection: { inbox: readonly unknown[]; [key: string]: unknown }): ContextRecord => ({
  ...context(id, title, sessions),
  inboxItems: projection.inbox as NonNullable<ContextRecord["inboxItems"]>,
})

const documentOf = (
  contexts: ContextRecord[],
  inbox?: StateDocument["inbox"],
): StateDocument => ({
  ...emptyStateDocument(),
  contexts,
  ...(inbox === undefined ? {} : { inbox }),
})

const roster = {
  workers: [
    { slot: "s-p", sessionId: "p", supervisor: null, goal: "Extract", state: "running" },
    { slot: "s-d", sessionId: "c-deadline", supervisor: "p", goal: "scope THE-4335", state: "running" },
  ],
}

describe("spoken names", () => {
  test("a join key gives way to the goal; an unnamed session speaks its id", () => {
    expect(spokenNameOf({ id: "x", displayName: "worker:9f1c · Fix PR #3129" })).toBe("Fix PR #3129")
    expect(spokenNameOf({ id: "x", displayName: "tend:abc · the goal" })).toBe("the goal")
    expect(spokenNameOf({ id: "x", displayName: "Extract Sprint" })).toBe("Extract Sprint")
    expect(spokenNameOf({ id: "sess-1", displayName: "" })).toBe("sess-1")
  })
})

describe("the sources", () => {
  test("a waiting session is a needs-you row once its first sighting is recorded, under its recorded parent", () => {
    const workers = context(
      "workers",
      "Workers",
      [settled("p", "Extract Sprint Grooming"), { ...waiting("c-deadline", "worker:s-d · deadline worker", "two scopes — which one?"), parentId: "p" }],
      roster,
    )
    const unseen = projectInbox(documentOf([workers]))
    expect(unseen.items).toEqual([])
    const reconciled = reconcileInbox(documentOf([workers]), NOW)
    expect(reconciled?.inbox?.seen).toEqual({ "needs:c-deadline:2": new Date(NOW).toISOString() })
    const inbox = projectInbox(reconciled!)
    expect(inbox.unread).toBe(1)
    expect(inbox.items[0]).toEqual({
      id: "needs:c-deadline:2",
      kind: "needs",
      title: "deadline worker",
      what: "asks: two scopes — which one?",
      source: "Workers · Extract Sprint Grooming › deadline worker",
      contextId: "workers",
      at: new Date(NOW).toISOString(),
      read: false,
      needsYou: true,
      target: { kind: "session", id: "c-deadline" },
    })
  })

  test("a first sighting keeps its date, and leaves with the question", () => {
    const first = new Date(NOW - 3 * HOUR).toISOString()
    const asked = documentOf([context("w", "Workers", [waiting("a", "A")])], {
      seen: { "needs:a:2": first },
      read: {},
      kept: {},
    })
    expect(reconcileInbox(asked, NOW)).toBeUndefined()
    expect(projectInbox(asked).items[0]?.at).toBe(first)
    expect(projectInbox(asked).items[0]?.what).toBe("asks a question")
    const answered = { ...asked, contexts: [context("w", "Workers", [settled("a", "A")])] }
    const after = reconcileInbox(answered, NOW)
    expect(after?.inbox?.seen).toEqual({})
    expect(projectInbox(after!).items).toEqual([])
  })

  test("mail is a row only when a hand addressed the person: hand-to-hand mail and the user's own are not", () => {
    const mailed = session("m", "Mailbox", {
      mail: {
        revision: 4,
        bytes: 60,
        messages: [
          { id: "m1", revision: 1, from: { kind: "user" }, body: "hello", createdAt: "2026-09-03T10:00:00Z", to: { kind: "user" } },
          { id: "m2", revision: 2, from: { kind: "agent", sessionId: "rank" }, body: "the ranking needs the PR list — can you refresh it?\nsecond line", createdAt: "2026-09-03T11:46:00Z", to: { kind: "user" } },
          { id: "m3", revision: 3, from: { kind: "context", contextId: "workers" }, body: "x".repeat(200), createdAt: "2026-09-03T11:00:00Z", to: { kind: "user" } },
          /* A worker's report to its supervisor: internal, never listed (rulings 2). */
          { id: "m4", revision: 4, from: { kind: "agent", sessionId: "rank" }, body: "report: done", createdAt: "2026-09-03T11:50:00Z" },
        ],
      },
    })
    const items = liveInboxItemsOf(documentOf([context("workers", "Workers", [mailed])]))
    expect(items.map((item) => [item.id, item.kind, item.what.length <= 133, item.at])).toEqual([
      ["mail:m:2", "mail", true, "2026-09-03T11:46:00Z"],
      ["mail:m:3", "mail", true, "2026-09-03T11:00:00Z"],
    ])
    expect(items[0]?.what).toBe("sent a note: the ranking needs the PR list — can you refresh it?")
    expect(items[1]?.what.endsWith("…")).toBe(true)
    expect(items[0]?.target).toEqual({ kind: "session", id: "m" })
    expect(items[0]?.source).toBe("Workers")
  })

  test("a context's published rows ride tolerantly: a malformed row is skipped, never refused", () => {
    const prs = withItems("prs", "Pull requests", [], {
      yourCall: [],
      inbox: [
        { id: "3075", kind: "pr", title: "#3075", what: "changes requested by @alanpog · conflict with main", at: "2026-09-02T08:00:00Z", source: "Pull requests · yours", target: { kind: "desk", key: "3075" } },
        { id: "lane-3202", kind: "failed", title: "fix lane for #3202", what: "launch failed: the daemon is stopping", at: "2026-09-03T06:00:00Z" },
        { id: "bad-kind", kind: "shout", title: "x", what: "y", at: "2026-09-03T06:00:00Z" },
        { id: "bad-date", kind: "pr", title: "x", what: "y", at: "yesterday" },
        { id: "bad-target", kind: "pr", title: "x", what: "y", at: "2026-09-03T06:00:00Z", target: { kind: "elsewhere" } },
        "not a row",
      ],
    })
    const inbox = projectInbox(documentOf([prs]))
    expect(inbox.items.map((item) => [item.id, item.kind, item.source, item.needsYou, item.target])).toEqual([
      ["ctx:prs:lane-3202", "failed", "Pull requests", false, { kind: "page", contextId: "prs" }],
      ["ctx:prs:3075", "pr", "Pull requests · yours", true, { kind: "desk", contextId: "prs", key: "3075" }],
    ])
    expect(projectInbox(documentOf([context("p", "P", [], "not even an object")])).items).toEqual([])
  })

  test("the feed is newest first and the snapshot carries it", () => {
    const prs = withItems("prs", "Pull requests", [], {
      inbox: [
        { id: "old", kind: "pr", title: "#1", what: "w", at: "2026-09-01T08:00:00Z" },
        { id: "new", kind: "pr", title: "#2", what: "w", at: "2026-09-03T08:00:00Z" },
      ],
    })
    const snapshot = projectSnapshot(documentOf([prs]))
    expect(snapshot.inbox?.items.map((item) => item.id)).toEqual(["ctx:prs:new", "ctx:prs:old"])
    expect(snapshot.inbox?.unread).toBe(2)
  })
})

describe("read marks", () => {
  const prs = (rows: readonly { id: string; at: string }[]) =>
    withItems("prs", "Pull requests", [], {
      inbox: rows.map((row) => ({ ...row, kind: "pr", title: `#${row.id}`, what: "changes requested" })),
    })

  test("a read item stays, muted, and its body is kept", () => {
    const document = documentOf([prs([{ id: "1", at: "2026-09-03T08:00:00Z" }])])
    const item = projectInbox(document).items[0]!
    const marked = markInboxRead(document, [item], NOW)!
    expect(marked.inbox?.read).toEqual({ "ctx:prs:1": new Date(NOW).toISOString() })
    expect(marked.inbox?.kept["ctx:prs:1"]).toEqual({
      id: "ctx:prs:1",
      kind: "pr",
      title: "#1",
      what: "changes requested",
      source: "Pull requests",
      contextId: "prs",
      at: "2026-09-03T08:00:00Z",
      target: { kind: "page", contextId: "prs" },
    })
    const inbox = projectInbox(marked)
    expect(inbox.items.map((row) => row.read)).toEqual([true])
    expect(inbox.unread).toBe(0)
    /* Idempotent: marking a read item again changes nothing. */
    expect(markInboxRead(marked, [{ ...item, read: true }], NOW)).toBeUndefined()
  })

  test("a question's read mark leaves with the ask: the next question in the same epoch starts unread", () => {
    const asked = documentOf([context("workers", "Workers", [waiting("s-ask", "Scope THE-4335")])])
    const item = projectInbox(reconcileInbox(asked, NOW) ?? asked).items[0]!
    const marked = markInboxRead(reconcileInbox(asked, NOW) ?? asked, [item], NOW)!
    const answered = reconcileInbox({ ...marked, contexts: [context("workers", "Workers", [settled("s-ask", "Scope THE-4335")])] }, NOW + HOUR)
    expect(answered?.inbox?.read[item.id]).toBeUndefined()
    const reasked = reconcileInbox(
      { ...(answered ?? marked), contexts: [context("workers", "Workers", [waiting("s-ask", "Scope THE-4335")])] },
      NOW + 2 * HOUR,
    )
    const again = projectInbox(reasked ?? marked).items[0]!
    expect(again.id).toBe(item.id)
    expect(again.read).toBe(false)
  })

  test("a read item whose source left prints for seven days, then leaves with its marks", () => {
    const withRow = documentOf([prs([{ id: "1", at: "2026-09-03T08:00:00Z" }])])
    const marked = markInboxRead(withRow, [projectInbox(withRow).items[0]!], NOW)!
    const gone = { ...marked, contexts: [prs([])] }
    expect(projectInbox(gone).items.map((row) => [row.id, row.read])).toEqual([["ctx:prs:1", true]])
    expect(reconcileInbox(gone, NOW + 6 * 24 * HOUR)).toBeUndefined()
    const pruned = reconcileInbox(gone, NOW + INBOX_READ_RETENTION_MS + 1)!
    expect(pruned.inbox).toEqual({ seen: {}, read: {}, kept: {} })
    expect(projectInbox(pruned).items).toEqual([])
  })

  test("an unread row leaves the feed when its source leaves", () => {
    const withRow = documentOf([prs([{ id: "1", at: "2026-09-03T08:00:00Z" }])])
    expect(projectInbox({ ...withRow, contexts: [prs([])] }).items).toEqual([])
  })
})

describe("the merge", () => {
  const item = (id: string, at: string, read = false): WireInboxItem => ({
    id,
    kind: "needs",
    title: id,
    what: "asks a question",
    source: "Workers",
    contextId: "workers",
    at,
    read,
    needsYou: true,
    target: { kind: "session", id },
  })

  test("remote items join the local feed wearing the reader's marks; a local copy wins", () => {
    const local: WireInbox = { items: [item("a", "2026-09-03T10:00:00Z"), item("r1", "2026-09-01T10:00:00Z", true)], unread: 1 }
    const remote: WireInbox = { items: [item("r1", "2026-09-01T10:00:00Z"), item("r2", "2026-09-03T11:00:00Z")], unread: 2 }
    const merged = mergeInbox(local, [remote, undefined], new Set(["r2"]))
    expect(merged.items.map((row) => [row.id, row.read])).toEqual([
      ["r2", true],
      ["a", false],
      ["r1", true],
    ])
    expect(merged.unread).toBe(1)
    expect(mergeInbox(undefined, [], new Set())).toEqual({ items: [], unread: 0 })
  })
})

describe("the decoders", () => {
  test("a document's inbox round-trips through its own JSON; an unknown key refuses", () => {
    const document = documentOf([withItems("prs", "Pull requests", [], { inbox: [{ id: "1", kind: "pr", title: "#1", what: "w", at: "2026-09-03T08:00:00Z" }] })])
    const marked = markInboxRead(document, projectInbox(document).items, NOW)!
    const restored = decodeStateDocument(JSON.parse(JSON.stringify(marked)))
    expect(restored.inbox).toEqual(marked.inbox)
    expect(decodeStateDocument(JSON.parse(JSON.stringify(emptyStateDocument()))).inbox).toBeUndefined()
    const refuse = (detail: string): never => {
      throw new Error(detail)
    }
    expect(() => decodeInboxRecord({ seen: {}, read: {}, kept: {}, extra: 1 }, "inbox", refuse)).toThrow('inbox carries an unknown key "extra"')
    expect(() => decodeInboxRecord({ seen: { a: "not a date" }, read: {}, kept: {} }, "inbox", refuse)).toThrow("must be a date")
    expect(() => decodeInboxRecord({ seen: {}, read: {}, kept: { a: { id: "a" } } }, "inbox", refuse)).toThrow('is missing "kind"')
  })

  test("the wire inbox decodes exactly, item by item", () => {
    const refuse = (detail: string): never => {
      throw new Error(detail)
    }
    const wire = projectSnapshot(
      documentOf([withItems("prs", "Pull requests", [], { inbox: [{ id: "1", kind: "pr", title: "#1", what: "w", at: "2026-09-03T08:00:00Z", target: { kind: "desk", key: "1" } }] })]),
    ).inbox!
    expect(decodeWireInbox(JSON.parse(JSON.stringify(wire)), "inbox", refuse)).toEqual(wire)
    expect(() => decodeWireInbox({ items: [{ ...wire.items[0], since: 1 }], unread: 1 }, "inbox", refuse)).toThrow('carries an unknown key "since"')
    expect(() => decodeWireInbox({ items: [], unread: -1 }, "inbox", refuse)).toThrow("unread must be a non-negative integer")
    expect(() => decodeWireInbox({ items: [{ ...wire.items[0], target: { kind: "desk" } }], unread: 1 }, "inbox", refuse)).toThrow('is missing "contextId"')
  })
})

describe("the host", () => {
  const temporary = () => mkdtemp(join(tmpdir(), "tend-inbox-"))

  test("records first sightings behind every commit, marks read and readAll, refuses an unknown id", async () => {
    const writer = await openStateWriter({ scope: runtime.scope("writer"), stateDirectory: await temporary() })
    let clock = NOW
    const host = createInboxHost({ scope: runtime.scope("merger"),
      writer,
      snapshots: createStateSnapshotSource(writer),
      now: () => clock,
    })
    try {
      await writer.write((document) => ({
        ...document,
        contexts: [
          context("workers", "Workers", [waiting("a", "A"), waiting("b", "B")]),
          withItems("prs", "Pull requests", [], { inbox: [{ id: "1", kind: "pr", title: "#1", what: "w", at: "2026-09-03T08:00:00Z" }] }),
        ],
      }))
      /* The sighting lands on the commit after the one that raised the
         question; wait for the writer's queue to drain. */
      await writer.writeIfChanged(() => undefined)
      const listed = host.list()
      expect(listed.unread).toBe(3)
      expect(listed.items.map((item) => item.id).sort()).toEqual(["ctx:prs:1", "needs:a:2", "needs:b:2"])
      expect(listed.items.find((item) => item.id === "needs:a:2")?.at).toBe(new Date(NOW).toISOString())

      clock += HOUR
      await host.read("needs:a:2")
      expect(host.list().unread).toBe(2)
      expect(host.list().items.find((item) => item.id === "needs:a:2")?.read).toBe(true)
      await host.read("needs:a:2")
      await expect(host.read("needs:nobody:1")).rejects.toThrow('The inbox has no item "needs:nobody:1".')

      expect(await host.readAll()).toEqual({ read: 2 })
      expect(host.list().unread).toBe(0)
      expect(await host.readAll()).toEqual({ read: 0 })
      expect(Object.keys(writer.current().inbox?.read ?? {}).sort()).toEqual(["ctx:prs:1", "needs:a:2", "needs:b:2"])
    } finally {
      host.stop()
      await writer.close()
    }
  })
})

describe("a failed launch (ledger 190)", () => {
  test("a refused action from any caller is a failed row with Retry; other refusals are not", () => {
    const document: StateDocument = {
      ...documentOf([
        {
          ...context("toolwrights", "Toolwrights", []),
          actions: [{ name: "send", title: "Send a Toolwright…", primary: true, takesInput: true }],
        },
      ]),
      invocations: {
        "inv-git": {
          outcome: "error",
          message: "git timed out after 120000ms.\nsecond line",
          failed: { verb: "actions.toolwrights.send", input: { goal: "Review throwaway A", bench: "tend" }, at: "2026-09-03T11:30:00Z" },
        },
        "inv-plain": { outcome: "error", message: "The PR does not exist." },
        "inv-gone": {
          outcome: "error",
          message: "no such context",
          failed: { verb: "actions.nobody.send", input: {}, at: "2026-09-03T11:31:00Z" },
        },
      },
    }
    const items = liveInboxItemsOf(document)
    expect(items).toEqual([
      {
        id: "failed:inv-git",
        kind: "failed",
        title: "Send a Toolwright…",
        what: "launch failed: git timed out after 120000ms.",
        source: "Toolwrights",
        contextId: "toolwrights",
        at: "2026-09-03T11:30:00Z",
        target: { kind: "page", contextId: "toolwrights" },
        retry: { action: "send", input: { goal: "Review throwaway A", bench: "tend" } },
      },
    ])
    const wire = projectSnapshot(document).inbox!
    expect(wire.items[0]?.retry).toEqual({ action: "send", input: { goal: "Review throwaway A", bench: "tend" } })
    /* The wire item decodes exactly, retry included; a read copy keeps it. */
    expect(decodeWireInbox(JSON.parse(JSON.stringify(wire)), "inbox", (detail) => { throw new Error(detail) })).toEqual(wire)
    const read = markInboxRead(document, wire.items, NOW)!
    expect(read.inbox?.kept["failed:inv-git"]?.retry).toEqual(wire.items[0]!.retry)
  })
})


test("draw keys never publish inbox rows or parent relationships", () => {
  const parent = settled("parent", "Parent")
  const child = waiting("child", "Child")
  const opaque = context("work", "Work", [parent, child], {
    workers: [{ sessionId: "child", supervisor: "parent" }],
    inbox: [{ id: "opaque", kind: "needs", title: "Not published", what: "opaque", at: new Date(NOW).toISOString() }],
  })
  const rows = projectInbox(reconcileInbox(documentOf([opaque]), NOW)!).items
  expect(rows).toHaveLength(1)
  expect(rows[0]?.source).toBe("Work")
})

for (const retirement of ["explicit", "root"] as const) {
test(`stop joins accepted inbox reads before the writer closes (${retirement})`, async () => {
  const writer = await openStateWriter({ scope: runtime.scope("writer"), stateDirectory: await mkdtemp(join(tmpdir(), "tend-inbox-stop-")) })
  await writer.write(document => ({ ...document, contexts: [withItems("prs", "Pull requests", [], { inbox: [{ id: "1", kind: "pr", title: "#1", what: "w", at: "2026-09-03T08:00:00Z" }] })] }))
  const host = createInboxHost({ scope: runtime.scope("merger"), writer, snapshots: createStateSnapshotSource(writer), now: () => NOW })
  const read = host.readAll()
  await (retirement === "root" ? runtime.dispose() : host.stop())
  const unreadAtStop = host.list().unread
  await read
  expect(unreadAtStop).toBe(0)
  await expect(host.readAll()).rejects.toThrow("closed")
  await writer.close()
})
}

test("retired inbox subscription cannot schedule sightings behind later commits", async () => {
  const writer = await openStateWriter({ scope: runtime.scope("writer"), stateDirectory: await mkdtemp(join(tmpdir(), "tend-inbox-retired-")) })
  const host = createInboxHost({ scope: runtime.scope("merger"), writer, snapshots: createStateSnapshotSource(writer), now: () => NOW })
  await host.stop()
  await writer.write(document => ({ ...document, contexts: [context("workers", "Workers", [waiting("a", "A")])] }))
  await writer.writeIfChanged(() => undefined)
  expect(writer.current().inbox?.seen["needs:a:2"]).toBeUndefined()
  await writer.close()
})


test("inbox records earlier-phase admitted publications after root shutdown begins", async () => {
  const directory = await mkdtemp(join(tmpdir(), "tend-inbox-shutdown-"))
  const writer = await openStateWriter({ scope: runtime.scope("writer"), stateDirectory: directory })
  const host = createInboxHost({ scope: runtime.scope("merger"), writer, snapshots: createStateSnapshotSource(writer), now: () => NOW })
  await writer.writeIfChanged(() => undefined)
  const release = Promise.withResolvers<void>()
  const producer = (async () => {
    await release.promise
    await writer.write(document => ({ ...document, contexts: [context("workers", "Workers", [waiting("a", "A")])] }))
  })()
  runtime.scope("sessions").own(() => producer)
  const stopping = runtime.dispose()
  const refusedRead = host.readAll().then(() => "accepted", () => "refused")
  release.resolve()
  await stopping
  expect(await refusedRead).toBe("refused")
  expect(writer.current().inbox?.seen["needs:a:2"]).toBe(new Date(NOW).toISOString())
  expect(host.list().items.map(item => ({ id: item.id, at: item.at, read: item.read }))).toEqual([
    { id: "needs:a:2", at: new Date(NOW).toISOString(), read: false },
  ])
  const saved = decodeStateDocument(JSON.parse(await readFile(join(directory, STATE_DOCUMENT_FILENAME), "utf8")))
  expect(saved.inbox?.seen["needs:a:2"]).toBe(new Date(NOW).toISOString())
  await expect(host.readAll()).rejects.toThrow("closed")
})
