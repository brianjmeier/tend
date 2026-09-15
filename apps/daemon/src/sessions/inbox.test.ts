import { beforeEach, afterEach as afterRuntimeTest } from "bun:test"
import { createDaemonRuntime, type DaemonRuntime } from "../runtime/daemon-runtime"
import { describe, expect, test } from "bun:test"
import { mkdtemp, readFile, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import {
  createInboxHost,
  decodeContextInboxItems,
  decodeInboxRecord,
  decodeWireInbox,
  INBOX_READ_RETENTION_MS,
  liveInboxItemsOf,
  markInboxRead,
  mergeInbox,
  projectInbox,
  reconcileInbox,
  sameInbox,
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
import { restoreStateDocument } from "../state/state-document-version"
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

const waiting = (id: string, displayName: string, question?: string, statusLine?: string): SessionRecord =>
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
        ...(question === undefined ? {} : { question }),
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
  test("a legacy-pattern name is literal; an unnamed session speaks its id", () => {
    expect(spokenNameOf({ id: "x", displayName: "worker:9f1c · Fix PR #3129" })).toBe("worker:9f1c · Fix PR #3129")
    expect(spokenNameOf({ id: "x", displayName: "tend:abc · the goal" })).toBe("tend:abc · the goal")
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
      title: "worker:s-d · deadline worker",
      what: "asks: two scopes — which one?",
      source: "Workers · Extract Sprint Grooming › worker:s-d · deadline worker",
      contextId: "workers",
      at: new Date(NOW).toISOString(),
      read: false,
      needsYou: true,
      unresolved: true,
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
    /* The row prints the QUESTION, never the hand narrating something else
       (ledger 127): 'asks: MCP: 0/3 servers' was never a question. */
    const narrating = documentOf(
      [context("w", "Workers", [waiting("a", "A", undefined, "MCP: 0/3 servers")])],
      { seen: { "needs:a:2": first }, read: {}, kept: {} },
    )
    expect(projectInbox(narrating).items[0]?.what).toBe("asks a question")
    const asking = documentOf(
      [context("w", "Workers", [waiting("a", "A", "two scopes — which one?", "MCP: 0/3 servers")])],
      { seen: { "needs:a:2": first }, read: {}, kept: {} },
    )
    expect(projectInbox(asking).items[0]?.what).toBe("asks: two scopes — which one?")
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
    /* A pr row that declares no attention is news (CFG-04): its kind is a
       workflow's word, never the core's reason to list it under Needs you. */
    expect(inbox.items.map((item) => [item.id, item.kind, item.source, item.needsYou, item.target])).toEqual([
      ["ctx:prs:lane-3202", "failed", "Pull requests", false, { kind: "page", contextId: "prs" }],
      ["ctx:prs:3075", "pr", "Pull requests · yours", false, { kind: "desk", contextId: "prs", key: "3075" }],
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
    /* The kept body carries the attention the row bore (CFG-04) — the
       source's fact, so a copy never has to read it off its kind again. */
    expect(marked.inbox?.kept["ctx:prs:1"]).toEqual({
      id: "ctx:prs:1",
      kind: "pr",
      title: "#1",
      what: "changes requested",
      source: "Pull requests",
      contextId: "prs",
      at: "2026-09-03T08:00:00Z",
      needsYou: false,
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
    unresolved: true,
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

  test("a kept copy of a remote item keeps the reader's mark but not the remote's resolution: the row stays open while the remote still stands behind it (D-06)", () => {
    /* The desktop read a remote pr row: its own projection carries only the
       kept copy — read, and settled as far as the local document can tell. */
    const kept: WireInboxItem = { ...item("ctx:prs:3075", "2026-09-03T09:00:00Z", true), kind: "pr", unresolved: false, target: { kind: "desk", contextId: "prs", key: "3075" } }
    const live: WireInboxItem = { ...kept, read: false, unresolved: true }
    const local: WireInbox = { items: [kept], unread: 0 }
    const open = mergeInbox(local, [{ items: [live], unread: 1 }], new Set(["ctx:prs:3075"]))
    expect(open.items.map((row) => [row.id, row.read, row.unresolved])).toEqual([["ctx:prs:3075", true, true]])
    expect(open.unread).toBe(0)
    /* Once the remote settles it — or drops it — the kept copy is settled. */
    const settledRemote = mergeInbox(local, [{ items: [{ ...live, unresolved: false }], unread: 1 }], new Set(["ctx:prs:3075"]))
    expect(settledRemote.items.map((row) => [row.read, row.unresolved])).toEqual([[true, false]])
    const gone = mergeInbox(local, [{ items: [], unread: 0 }], new Set(["ctx:prs:3075"]))
    expect(gone.items.map((row) => [row.read, row.unresolved])).toEqual([[true, false]])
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

  test("a row aimed at another context's desk names it, and lands there on the wire", () => {
    const refuse = (detail: string): never => {
      throw new Error(detail)
    }
    const wire = projectSnapshot(
      documentOf([withItems("workers", "Workers", [], { inbox: [{ id: "1", kind: "pr", title: "#41", what: "opened", at: "2026-09-03T08:00:00Z", target: { kind: "desk", key: "41", context: "prs" } }] })]),
    ).inbox!
    expect(wire.items[0]!.target).toEqual({ kind: "desk", contextId: "prs", key: "41" })
    expect(() => decodeContextInboxItems([{ id: "1", kind: "pr", title: "#41", what: "w", at: "2026-09-03T08:00:00Z", target: { kind: "desk", key: "41", context: 7 } }], "inbox", refuse)).toThrow("target.context")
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
          failed: { verb: "actions.toolwrights.send", input: { goal: "Review throwaway A", bench: "tend" }, at: "2026-09-03T11:30:00Z", caller: "user" },
        },
        "inv-plain": { outcome: "error", message: "The PR does not exist." },
        "inv-gone": {
          outcome: "error",
          message: "no such context",
          failed: { verb: "actions.nobody.send", input: {}, at: "2026-09-03T11:31:00Z", caller: "agent" },
        },
      },
    }
    const items = liveInboxItemsOf(document)
    /* The id is the group's — context, action, class of complaint — not
       the invocation's (PR-03), so the row keeps its id as it grows. */
    expect(items).toEqual([
      {
        id: "failed:toolwrights:send:918dc560",
        kind: "failed",
        title: "Send a Toolwright…",
        what: "launch failed: git timed out after 120000ms.",
        source: "Toolwrights",
        contextId: "toolwrights",
        at: "2026-09-03T11:30:00Z",
        needsYou: false,
        unresolved: false,
        target: { kind: "page", contextId: "toolwrights" },
        retry: { action: "send", input: { goal: "Review throwaway A", bench: "tend" } },
      },
    ])
    const wire = projectSnapshot(document).inbox!
    expect(wire.items[0]?.retry).toEqual({ action: "send", input: { goal: "Review throwaway A", bench: "tend" } })
    /* The wire item decodes exactly, retry included; a read copy keeps it. */
    expect(decodeWireInbox(JSON.parse(JSON.stringify(wire)), "inbox", (detail) => { throw new Error(detail) })).toEqual(wire)
    const read = markInboxRead(document, wire.items, NOW)!
    expect(read.inbox?.kept["failed:toolwrights:send:918dc560"]?.retry).toEqual(wire.items[0]!.retry)
  })

  test("a refused Reply is never a failed row: a launch whose verb and input are a row's reply — the row still published, or read and withdrawn — is not listed; the same action asked another way is (HR-02, D-06)", () => {
    const at = "2026-09-03T11:40:00Z"
    const workers = withItems("workers", "Workers", [], {
      inbox: [{ id: "ask", kind: "needs", title: "review worker", what: "asks: merge #3307 as is?", at: "2026-09-03T08:00:00Z", unresolved: true, reply: { action: "answer", input: { request: "ask", answer: "yes" } } }],
    })
    /* A reply that carries no input: the hand sends `{}`. */
    const prs = withItems("prs", "Pull requests", [], {
      inbox: [{ id: "b", kind: "needs", title: "t", what: "w", at: "2026-09-03T07:00:00Z", reply: { action: "nudge" } }],
    })
    const invocations: StateDocument["invocations"] = {
      "inv-reply": { outcome: "error", message: "The request was already answered.", failed: { verb: "actions.workers.answer", input: { request: "ask", answer: "yes" }, at, caller: "user" } },
      "inv-bare": { outcome: "error", message: "Nothing to nudge.", failed: { verb: "actions.prs.nudge", input: {}, at, caller: "user" } },
      "inv-other": { outcome: "error", message: "No such request.", failed: { verb: "actions.workers.answer", input: { request: "other", answer: "yes" }, at, caller: "user" } },
    }
    const document: StateDocument = { ...documentOf([workers, prs]), invocations }
    const failedOf = (candidate: StateDocument) => liveInboxItemsOf(candidate).filter((item) => item.kind === "failed").map((item) => item.what)
    expect(failedOf(document)).toEqual(["launch failed: No such request."])
    /* The row read, then withdrawn by its context (answered): the kept copy
       still says what its Reply sent, so the refusal stays a toast. */
    const read = markInboxRead(document, projectInbox(document).items, NOW)!
    const withdrawn: StateDocument = { ...read, contexts: [withItems("workers", "Workers", [], { inbox: [] }), withItems("prs", "Pull requests", [], { inbox: [] })] }
    expect(read.inbox?.kept["ctx:workers:ask"]?.reply).toBeDefined()
    expect(failedOf(withdrawn)).toEqual(["launch failed: No such request."])
    /* No row ever carried it: the refusal is a failed launch, as before. */
    expect(failedOf({ ...documentOf([withItems("workers", "Workers", [], { inbox: [] })]), invocations })).toEqual(["launch failed: The request was already answered.", "launch failed: No such request."])
  })

  /* PR-03: one evening's Inbox held six rate-limit rows, four "invalid
     response" rows and their Retries, every one the same launch refused the
     same way again. */
  describe("one row per class of complaint (PR-03)", () => {
    const prs: ContextRecord = {
      ...context("prs", "Pull requests", []),
      actions: [{ name: "post", title: "Post the review", takesInput: true }, { name: "review", title: "Review", takesInput: true }],
    }
    const refused = (verb: string, input: unknown, at: string, message: string, caller: "user" | "device" | "agent" = "user"): StateDocument["invocations"][string] => ({
      outcome: "error",
      message,
      failed: { verb, input, at, caller },
    })
    const rest = (minutes: number, until: string) => `GitHub rate limit hit — resting ${minutes}m, until ${until} UTC.`

    test("the same launch refused the same way three times is one row: ×3, at the newest refusal, one Retry with the newest input; a budget rest carries no Retry", () => {
      const document: StateDocument = {
        ...documentOf([prs]),
        invocations: {
          "inv-1": refused("actions.prs.post", { pr: 3462 }, "2026-09-10T20:00:56Z", rest(4, "20:04")),
          "inv-3": refused("actions.prs.post", { pr: 3462 }, "2026-09-10T20:05:14Z", rest(11, "20:15")),
          "inv-2": refused("actions.prs.post", { pr: 3462 }, "2026-09-10T20:01:23Z", rest(4, "20:04")),
          /* Another action's rest is its own row; another complaint on the
             same action is too, and it keeps its Retry — the newest one. */
          "inv-4": refused("actions.prs.review", { pr: 3459 }, "2026-09-10T20:33:58Z", rest(3, "20:36")),
          "inv-5": refused("actions.prs.review", { pr: 3445 }, "2026-09-10T15:05:07Z", "GitHub returned an invalid response."),
          "inv-6": refused("actions.prs.review", { pr: 3462 }, "2026-09-10T19:54:24Z", "GitHub returned an invalid response."),
          "inv-7": refused("actions.prs.review", { pr: 3445 }, "2026-09-10T15:05:14Z", "GitHub returned an invalid response."),
        },
      }
      const items = liveInboxItemsOf(document).filter((item) => item.kind === "failed")
      expect(items.map((item) => [item.id, item.what, item.at, item.retry])).toEqual([
        ["failed:prs:post:b69c603b", "launch failed: GitHub rate limit hit — resting 11m, until 20:15 UTC. · ×3", "2026-09-10T20:05:14Z", undefined],
        ["failed:prs:review:b69c603b", "launch failed: GitHub rate limit hit — resting 3m, until 20:36 UTC.", "2026-09-10T20:33:58Z", undefined],
        ["failed:prs:review:dc58e734", "launch failed: GitHub returned an invalid response. · ×3", "2026-09-10T19:54:24Z", { action: "review", input: { pr: 3462 } }],
      ])
      expect(items.map((item) => [item.title, item.source])).toEqual([["Post the review", "Pull requests"], ["Review", "Pull requests"], ["Review", "Pull requests"]])
      /* Every row still crosses the wire and decodes as itself, Retry or none. */
      const wire = projectSnapshot(document).inbox!
      expect(decodeWireInbox(JSON.parse(JSON.stringify(wire)), "inbox", (detail) => { throw new Error(detail) })).toEqual(wire)
    })

    test("a launch refused again after its row was read is news again: the mark goes and the row stands unread at the new refusal", () => {
      const first: StateDocument = {
        ...documentOf([prs]),
        invocations: { "inv-1": refused("actions.prs.review", { pr: 3445 }, "2026-09-10T15:05:07Z", "GitHub returned an invalid response.") },
      }
      const readAt = Date.parse("2026-09-10T15:06:00Z")
      const read = markInboxRead(first, projectInbox(first).items, readAt)!
      expect(projectInbox(read).unread).toBe(0)
      expect(reconcileInbox(read, readAt)).toBeUndefined()
      const again: StateDocument = {
        ...read,
        invocations: { ...read.invocations, "inv-2": refused("actions.prs.review", { pr: 3445 }, "2026-09-10T15:07:00Z", "GitHub returned an invalid response.") },
      }
      const reconciled = reconcileInbox(again, Date.parse("2026-09-10T15:07:01Z"))!
      expect(reconciled.inbox?.read).toEqual({})
      expect(reconciled.inbox?.kept).toEqual({})
      const inbox = projectInbox(reconciled)
      expect(inbox.unread).toBe(1)
      expect(inbox.items[0]).toMatchObject({ id: "failed:prs:review:dc58e734", what: "launch failed: GitHub returned an invalid response. · ×2", at: "2026-09-10T15:07:00Z", read: false })
      /* A row read after its newest refusal keeps its mark. */
      const settledAgain = markInboxRead(reconciled, inbox.items, Date.parse("2026-09-10T15:08:00Z"))!
      expect(reconcileInbox(settledAgain, Date.parse("2026-09-10T15:08:01Z"))).toBeUndefined()
    })

    test("the hand is recorded but changes nothing: a phone's and an agent's refusals coalesce with the user's", () => {
      const document: StateDocument = {
        ...documentOf([prs]),
        invocations: {
          "inv-1": refused("actions.prs.review", { pr: 1 }, "2026-09-10T15:05:07Z", "GitHub returned an invalid response.", "user"),
          "inv-2": refused("actions.prs.review", { pr: 1 }, "2026-09-10T15:05:08Z", "GitHub returned an invalid response.", "device"),
          "inv-3": refused("actions.prs.review", { pr: 1 }, "2026-09-10T15:05:09Z", "GitHub returned an invalid response.", "agent"),
        },
      }
      expect(liveInboxItemsOf(document).map((item) => item.what)).toEqual(["launch failed: GitHub returned an invalid response. · ×3"])
    })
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
  const saved = restoreStateDocument(JSON.parse(await readFile(join(directory, STATE_DOCUMENT_FILENAME), "utf8")), { now: NOW, buildId: "test" }).document
  expect(saved.inbox?.seen["needs:a:2"]).toBe(new Date(NOW).toISOString())
  await expect(host.readAll()).rejects.toThrow("closed")
})

describe("resolution (D-06: read is not resolved)", () => {
  const refuse = (detail: string): never => {
    throw new Error(detail)
  }

  test("a waiting question and a row that declares attention are unresolved; mail, a return, a failed launch and a pr row that declares nothing are not (CFG-04)", () => {
    const prs = withItems("prs", "Pull requests", [], {
      inbox: [
        /* A pr row that says nothing: news. Its kind is the workflow's word. */
        { id: "3075", kind: "pr", title: "#3075", what: "changes requested", at: "2026-09-03T08:00:00Z" },
        /* One that says it wants the person: open, whatever its kind. */
        { id: "3080", kind: "pr", title: "#3080", what: "your review is blocking", at: "2026-09-03T07:30:00Z", unresolved: true },
        { id: "spike", kind: "returned", title: "spike worker", what: "returned", at: "2026-09-03T07:00:00Z" },
        /* An authored `needs` row that says nothing: attention, the shipped default. */
        { id: "ask", kind: "needs", title: "scope", what: "asks: which scope?", at: "2026-09-03T06:30:00Z" },
        /* An authored row that declares its own settlement: needs, resolved. */
        { id: "answered", kind: "needs", title: "scope", what: "chosen: the small one", at: "2026-09-03T06:00:00Z", unresolved: false },
        /* And one that declares itself open regardless of kind. */
        { id: "open-note", kind: "mail", title: "note", what: "reply wanted", at: "2026-09-03T05:00:00Z", unresolved: true },
      ],
    })
    const asked = documentOf([context("workers", "Workers", [waiting("s-ask", "Scope THE-4335")]), prs])
    const inbox = projectInbox(reconcileInbox(asked, NOW) ?? asked)
    /* Attention is the row's declared fact; while its source stands behind
       it, that is what is unresolved. */
    expect(inbox.items.map((item) => [item.id, item.needsYou, item.unresolved])).toEqual([
      ["needs:s-ask:2", true, true],
      ["ctx:prs:3075", false, false],
      ["ctx:prs:3080", true, true],
      ["ctx:prs:spike", false, false],
      ["ctx:prs:ask", true, true],
      ["ctx:prs:answered", false, false],
      ["ctx:prs:open-note", true, true],
    ])
  })

  test("reading marks read only: the request stays unresolved until its source settles", () => {
    const asked = documentOf([context("workers", "Workers", [waiting("s-ask", "Scope THE-4335")])])
    const recorded = reconcileInbox(asked, NOW) ?? asked
    const item = projectInbox(recorded).items[0]!
    const marked = markInboxRead(recorded, [item], NOW)!
    const read = projectInbox(marked).items[0]!
    expect([read.read, read.unresolved]).toEqual([true, true])
    /* The kept body carries no derived fact — resolution is the source's. */
    expect(marked.inbox?.kept[item.id]).not.toHaveProperty("unresolved")
    expect(marked.inbox?.kept[item.id]).not.toHaveProperty("read")
  })

  test("a read copy whose source left is settled: it prints, resolved, for its seven days, still wearing the attention it bore", () => {
    const withRow = documentOf([withItems("prs", "Pull requests", [], { inbox: [{ id: "1", kind: "pr", title: "#1", what: "w", at: "2026-09-03T08:00:00Z", unresolved: true }] })])
    const marked = markInboxRead(withRow, projectInbox(withRow).items, NOW)!
    expect(projectInbox(marked).items.map((row) => [row.read, row.unresolved])).toEqual([[true, true]])
    const gone = { ...marked, contexts: [withItems("prs", "Pull requests", [], { inbox: [] })] }
    expect(projectInbox(gone).items.map((row) => [row.id, row.read, row.needsYou, row.unresolved])).toEqual([
      ["ctx:prs:1", true, true, false],
    ])
  })

  test("the wire decoder tolerates an older daemon's item without the fact: unresolved iff it needs you", () => {
    const wire = projectSnapshot(
      documentOf([withItems("prs", "Pull requests", [], { inbox: [
        { id: "1", kind: "needs", title: "#1", what: "w", at: "2026-09-03T08:00:00Z" },
        { id: "2", kind: "returned", title: "#2", what: "w", at: "2026-09-03T07:00:00Z" },
      ] })]),
    ).inbox!
    const legacy = JSON.parse(JSON.stringify(wire)) as { items: Record<string, unknown>[]; unread: number }
    for (const item of legacy.items) delete item.unresolved
    expect(decodeWireInbox(legacy, "inbox", refuse)).toEqual(wire)
    expect(decodeWireInbox(JSON.parse(JSON.stringify(wire)), "inbox", refuse).items.map((item) => item.unresolved)).toEqual([true, false])
    expect(() => decodeWireInbox({ items: [{ ...wire.items[0], unresolved: "yes" }], unread: 1 }, "inbox", refuse)).toThrow("unresolved must be a boolean")
  })

  test("an authored row may declare its resolution; anything but a boolean refuses the draw", () => {
    const rows = decodeContextInboxItems(
      [
        { id: "a", kind: "needs", title: "t", what: "w", at: "2026-09-03T08:00:00Z", unresolved: false },
        { id: "b", kind: "needs", title: "t", what: "w", at: "2026-09-03T08:00:00Z" },
      ],
      "inbox",
      refuse,
    )
    expect(rows.map((row) => row.unresolved)).toEqual([false, undefined])
    expect(() =>
      decodeContextInboxItems([{ id: "a", kind: "needs", title: "t", what: "w", at: "2026-09-03T08:00:00Z", unresolved: 1 }], "inbox", refuse),
    ).toThrow("inbox[0].unresolved must be a boolean")
  })

  test("an authored row may carry the reply its context answers with; the wire and a read copy keep it, and anything but an action refuses the draw", () => {
    const rows = decodeContextInboxItems(
      [
        { id: "a", kind: "needs", title: "t", what: "w", at: "2026-09-03T08:00:00Z", reply: { action: "answer", input: { request: "a", answer: "yes" } } },
        { id: "b", kind: "needs", title: "t", what: "w", at: "2026-09-03T07:00:00Z", reply: { action: "answer" } },
      ],
      "inbox",
      refuse,
    )
    expect(rows.map((row) => row.reply)).toEqual([{ action: "answer", input: { request: "a", answer: "yes" } }, { action: "answer" }])
    const row = { id: "a", kind: "needs", title: "t", what: "w", at: "2026-09-03T08:00:00Z" }
    expect(() => decodeContextInboxItems([{ ...row, reply: "answer" }], "inbox", refuse)).toThrow("inbox[0].reply must be an object")
    expect(() => decodeContextInboxItems([{ ...row, reply: { action: 1 } }], "inbox", refuse)).toThrow("inbox[0].reply.action must be a string")
    expect(() => decodeContextInboxItems([{ ...row, reply: { action: "answer", when: "now" } }], "inbox", refuse)).toThrow('inbox[0].reply carries an unknown key "when"')
    const document = documentOf([withItems("prs", "Pull requests", [], { inbox: rows })])
    const wire = projectSnapshot(document).inbox!
    expect(wire.items.map((item) => item.reply)).toEqual([{ action: "answer", input: { request: "a", answer: "yes" } }, { action: "answer" }])
    expect(decodeWireInbox(JSON.parse(JSON.stringify(wire)), "inbox", refuse)).toEqual(wire)
    expect(() => decodeWireInbox({ items: [{ ...wire.items[0], reply: { action: "answer", input: {}, when: "now" } }], unread: 1 }, "inbox", refuse)).toThrow('inbox.items[0].reply carries an unknown key "when"')
    /* A read copy keeps the reply it carried: a remote that still publishes
       the row open reopens it (mergeInbox) with its reply intact. Settled
       locally, the renderer offers no Reply — the verb rides `unresolved`. */
    const read = markInboxRead(document, wire.items, NOW)!
    expect(read.inbox?.kept["ctx:prs:a"]?.reply).toEqual(rows[0]!.reply)
    const gone = { ...read, contexts: [withItems("prs", "Pull requests", [], { inbox: [] })] }
    expect(projectInbox(gone).items.map((item) => [item.id, item.unresolved, item.reply])).toEqual([
      ["ctx:prs:a", false, { action: "answer", input: { request: "a", answer: "yes" } }],
      ["ctx:prs:b", false, { action: "answer" }],
    ])
    /* Two feeds differ by the reply alone. */
    const other = { ...wire, items: [{ ...wire.items[0]!, reply: { action: "decline" } }, wire.items[1]!] }
    expect(sameInbox(wire, other)).toBe(false)
  })

  test("a legacy document migrates: a read, still-waiting question stays unresolved; a read copy whose source left is settled", () => {
    const asked = documentOf([context("workers", "Workers", [waiting("s-ask", "Scope THE-4335")])])
    const stamp = new Date(NOW - HOUR).toISOString()
    /* The record as the pre-D-06 daemon wrote it: read marks and kept bodies,
       no resolution anywhere — reading hid the row from Needs you then. */
    const legacy = JSON.parse(JSON.stringify({
      ...asked,
      inbox: {
        seen: { "needs:s-ask:2": stamp },
        read: { "needs:s-ask:2": stamp, "ctx:prs:3075": stamp },
        kept: {
          "needs:s-ask:2": {
            id: "needs:s-ask:2", kind: "needs", title: "Scope THE-4335", what: "asks a question",
            source: "Workers", contextId: "workers", at: stamp, target: { kind: "session", id: "s-ask" },
          },
          "ctx:prs:3075": {
            id: "ctx:prs:3075", kind: "pr", title: "#3075", what: "changes requested",
            source: "Pull requests", contextId: "prs", at: stamp, target: { kind: "desk", contextId: "prs", key: "3075" },
          },
        },
      },
    }))
    const restored = restoreStateDocument(legacy, { now: NOW, buildId: "test" }).document
    expect(reconcileInbox(restored, NOW)).toBeUndefined()
    const inbox = projectInbox(restored)
    /* Same stamp, so newest-first falls back to the id order. The kept pr
       copy no longer implies attention by kind alone (CFG-04). */
    expect(inbox.items.map((item) => [item.id, item.read, item.needsYou, item.unresolved])).toEqual([
      ["ctx:prs:3075", true, false, false],
      ["needs:s-ask:2", true, true, true],
    ])
    expect(inbox.unread).toBe(0)
  })
})

/* CFG-04: attention is the row's declared fact — a waiting conversation's
   by the daemon, an authored row's own `unresolved`, else `needs` as the
   shipped default — never read off a workflow's kind. The fixture is the
   document the daemon wrote before that: read marks and kept bodies keyed by
   id, and `pr` rows listed under Needs you by kind alone. */
describe("the attention migration (CFG-04)", () => {
  const FIXTURE = join(import.meta.dir, "..", "state", "fixtures", "inbox-before-attention.json")
  const READ_AT = Date.parse("2026-09-03T11:00:00Z")
  /* The fixture is unversioned; the ladder lifts it before the strict decoder. */
  const legacy = async (): Promise<StateDocument> =>
    restoreStateDocument(JSON.parse(await readFile(FIXTURE, "utf8")), { now: READ_AT, buildId: "test" }).document
  const DAY = 24 * HOUR
  /* [id, read] as the pre-migration daemon listed this document. */
  const BEFORE: readonly (readonly [string, boolean])[] = [
    ["needs:s-ask:2", true],
    ["mail:m:2", false],
    ["failed:prs:lane:918dc560", false],
    ["ctx:prs:3090", false],
    ["ctx:prs:3075", true],
    ["ctx:prs:spike", false],
    ["ctx:prs:ask-merge", false],
    ["ctx:workers:scope-old", true],
    ["ctx:prs:3001", true],
  ]

  test("every pre-migration item survives with its id, its place and its read mark; unread is unchanged", async () => {
    const restored = await legacy()
    const inbox = projectInbox(restored)
    expect(inbox.items.map((item) => [item.id, item.read])).toEqual(BEFORE.map(([id, read]) => [id, read]))
    expect(inbox.unread).toBe(5)
    /* The record is the record: nothing re-keyed, no mark moved. */
    expect(Object.keys(restored.inbox?.read ?? {}).sort()).toEqual(["ctx:prs:3001", "ctx:prs:3075", "ctx:workers:scope-old", "needs:s-ask:2"])
    expect(Object.values(restored.inbox?.read ?? {})).toEqual(Array(4).fill(new Date(READ_AT).toISOString()))
    expect(restored.inbox?.seen).toEqual({ "needs:s-ask:2": new Date(READ_AT).toISOString() })
    /* The host's reconciliation finds nothing to rewrite. */
    expect(reconcileInbox(restored, READ_AT + HOUR)).toBeUndefined()
  })

  test("a legacy pr row keeps its id and read state while no longer implying attention by kind alone; a needs row keeps it as the shipped default", async () => {
    const inbox = projectInbox(await legacy())
    const row = (id: string) => inbox.items.find((item) => item.id === id)!
    /* Live, read: still listed, still read — now news, not a request. */
    expect([row("ctx:prs:3075").read, row("ctx:prs:3075").needsYou, row("ctx:prs:3075").unresolved]).toEqual([true, false, false])
    /* Live, unread: the one row a running Tend moves out of Needs you. */
    expect([row("ctx:prs:3090").read, row("ctx:prs:3090").needsYou, row("ctx:prs:3090").unresolved]).toEqual([false, false, false])
    /* Derived and authored `needs` rows keep their attention. */
    expect([row("needs:s-ask:2").needsYou, row("needs:s-ask:2").unresolved]).toEqual([true, true])
    expect([row("ctx:prs:ask-merge").needsYou, row("ctx:prs:ask-merge").unresolved]).toEqual([true, true])
    expect(row("ctx:prs:ask-merge").reply).toEqual({ action: "lane", input: { pr: 3307 } })
    /* Legacy kept copies stay settled; pr loses its formerly inferred attention. */
    expect([row("ctx:workers:scope-old").needsYou, row("ctx:workers:scope-old").unresolved]).toEqual([true, false])
    expect([row("ctx:prs:3001").needsYou, row("ctx:prs:3001").unresolved]).toEqual([false, false])
    /* Once its context says so, a pr row is a request again — the same id. */
    const restored = await legacy()
    const declared: StateDocument = {
      ...restored,
      contexts: restored.contexts.map((context) =>
        context.id !== "prs" ? context : { ...context, inboxItems: context.inboxItems!.map((item) => item.id === "3075" ? { ...item, unresolved: true } : item) },
      ),
    }
    const reopened = projectInbox(declared).items.find((item) => item.id === "ctx:prs:3075")!
    expect([reopened.read, reopened.needsYou, reopened.unresolved]).toEqual([true, true, true])
  })

  test("the seven-day retention survives: kept copies whose source left print at six days and leave at seven, marks with a source stay", async () => {
    const restored = await legacy()
    expect(reconcileInbox(restored, READ_AT + 6 * DAY)).toBeUndefined()
    const sixth = projectInbox(restored).items.map((item) => item.id)
    expect(sixth).toContain("ctx:workers:scope-old")
    expect(sixth).toContain("ctx:prs:3001")
    const pruned = reconcileInbox(restored, READ_AT + 7 * DAY + 1)!
    expect(Object.keys(pruned.inbox?.kept ?? {}).sort()).toEqual(["ctx:prs:3075", "needs:s-ask:2"])
    expect(Object.keys(pruned.inbox?.read ?? {}).sort()).toEqual(["ctx:prs:3075", "needs:s-ask:2"])
    expect(projectInbox(pruned).items.map((item) => item.id)).toEqual(BEFORE.map(([id]) => id).filter((id) => id !== "ctx:workers:scope-old" && id !== "ctx:prs:3001"))
  })

  test("a publication concurrent with the migration loses no row: the migrated marks and kept copies meet the new projection in the writer", async () => {
    const directory = await mkdtemp(join(tmpdir(), "tend-inbox-migration-"))
    await writeFile(join(directory, STATE_DOCUMENT_FILENAME), await readFile(FIXTURE, "utf8"))
    const writer = await openStateWriter({ scope: runtime.scope("writer"), stateDirectory: directory })
    const host = createInboxHost({ scope: runtime.scope("merger"), writer, snapshots: createStateSnapshotSource(writer), now: () => READ_AT + HOUR })
    try {
      /* The host's first reconciliation is queued; the context publishes a
         new projection — one more row, the rest as they were — before it
         lands. */
      const publication = writer.write((document) => ({
        ...document,
        contexts: document.contexts.map((context) =>
          context.id !== "prs"
            ? context
            : { ...context, inboxItems: [...context.inboxItems!, { id: "3100", kind: "pr", title: "#3100", what: "opened", at: "2026-09-03T11:30:00Z", unresolved: true }] },
        ),
      }))
      await publication
      await writer.writeIfChanged(() => undefined)
      const listed = host.list()
      expect(listed.items.map((item) => [item.id, item.read])).toEqual([["ctx:prs:3100", false], ...BEFORE.map(([id, read]) => [id, read])])
      expect(listed.unread).toBe(6)
      expect(listed.items.find((item) => item.id === "ctx:prs:3100")?.unresolved).toBe(true)
      const current = writer.current()
      expect(Object.keys(current.inbox?.kept ?? {}).sort()).toEqual(["ctx:prs:3001", "ctx:prs:3075", "ctx:workers:scope-old", "needs:s-ask:2"])
      expect(current.inbox?.kept["ctx:prs:3001"]?.needsYou).toBe(false)
      expect(current.inbox?.kept["ctx:workers:scope-old"]?.needsYou).toBe(true)
      /* Reading the new row keeps its attention with its body. */
      await host.read("ctx:prs:3100")
      expect(writer.current().inbox?.kept["ctx:prs:3100"]?.needsYou).toBe(true)
      /* What the writer saved restores as the migrated document. */
      const saved = restoreStateDocument(JSON.parse(await readFile(join(directory, STATE_DOCUMENT_FILENAME), "utf8")), { now: READ_AT, buildId: "test" }).document
      expect(saved.inbox).toEqual(writer.current().inbox)
    } finally {
      await host.stop()
      await writer.close()
    }
  })
})
