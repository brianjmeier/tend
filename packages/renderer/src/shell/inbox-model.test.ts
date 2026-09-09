import { describe, expect, test } from "bun:test"

import type { TendInboxItem } from "../../../protocol/src/client"
import { inboxAge, inboxAvailable, inboxBuckets, inboxEmptyLine, inboxFacts, inboxFiltered, inboxSubtitle, inboxWord, midnightOf } from "./inbox-model"

const NOW = new Date(2026, 8, 3, 12, 0, 0).getTime()

const item = (id: string, overrides: Partial<TendInboxItem> = {}): TendInboxItem => ({
  id,
  kind: "needs",
  title: id,
  what: "asks a question",
  source: "Workers",
  contextId: "workers",
  at: new Date(NOW - 41 * 60_000).toISOString(),
  read: false,
  needsYou: true,
  unresolved: true,
  target: { kind: "session", id },
  ...overrides,
})

describe("the inbox page's rules", () => {
  test("Needs you lists unresolved items, read or not (D-06); All lists everything", () => {
    const items = [
      item("a"),
      item("b", { read: true }),
      item("c", { kind: "mail", needsYou: false, unresolved: false }),
      /* A request the context has settled, still unread: news, not a call. */
      item("d", { unresolved: false }),
    ]
    expect(inboxFiltered(items, "needs").map((each) => each.id)).toEqual(["a", "b"])
    expect(inboxFiltered(items, "all").map((each) => each.id)).toEqual(["a", "b", "c", "d"])
  })

  test("a needs-you row keeps the daemon's words — the child's question, never one of ours (ledger 127)", () => {
    const asked = item("deadline worker", { what: "asks: two scopes for THE-4335 — which one?" })
    const items = [asked, item("rank worker", { kind: "mail", needsYou: false, unresolved: false, what: "sent a note: refresh the PR list" })]
    expect(inboxFiltered(items, "needs").map((each) => each.what)).toEqual([
      "asks: two scopes for THE-4335 — which one?",
    ])
    expect(inboxBuckets(items, NOW)[0]?.items.map((each) => each.what)).toEqual([
      "asks: two scopes for THE-4335 — which one?",
      "sent a note: refresh the PR list",
    ])
  })

  test("Today is since local midnight; Earlier is the rest; empty buckets do not print", () => {
    const yesterday = new Date(midnightOf(NOW) - 60_000).toISOString()
    const buckets = inboxBuckets([item("a"), item("b", { at: yesterday })], NOW)
    expect(buckets.map((bucket) => [bucket.label, bucket.items.map((each) => each.id)])).toEqual([
      ["Today", ["a"]],
      ["Earlier", ["b"]],
    ])
    expect(inboxBuckets([item("a")], NOW).map((bucket) => bucket.label)).toEqual(["Today"])
  })

  test("the subtitle counts unread, and the unresolved — a read request still needs you", () => {
    expect(
      inboxSubtitle([
        item("a"),
        item("b", { kind: "returned", needsYou: false, unresolved: false }),
        item("c", { read: true }),
        item("d", { unresolved: false }),
        item("e", { read: true }),
      ]),
    ).toBe("3 unread · 3 need you")
  })

  test("the kind word is a fact: needs you while unresolved, settled once the source settles, else the kind's own word", () => {
    expect(inboxWord(item("a"))).toBe("needs you")
    expect(inboxWord(item("a", { read: true }))).toBe("needs you")
    expect(inboxWord(item("a", { kind: "pr" }))).toBe("needs you")
    /* A row of any kind its context publishes open needs you (D-06). */
    expect(inboxWord(item("a", { kind: "mail", needsYou: false }))).toBe("needs you")
    expect(inboxWord(item("a", { unresolved: false }))).toBe("settled")
    expect(inboxWord(item("a", { kind: "pr", unresolved: false }))).toBe("settled")
    expect(inboxWord(item("a", { kind: "returned", needsYou: false, unresolved: false }))).toBe("returned")
    expect(inboxWord(item("a", { kind: "mail", needsYou: false, unresolved: false }))).toBe("note")
    expect(inboxWord(item("a", { kind: "failed", needsYou: false, unresolved: false }))).toBe("failed")
  })

  test("the quiet facts: read only while the row is still open; unavailable when its target left the snapshot", () => {
    expect(inboxFacts(item("a"), true)).toEqual([])
    expect(inboxFacts(item("a", { read: true }), true)).toEqual(["read"])
    /* Settled and read is just a muted row — nothing to say twice. */
    expect(inboxFacts(item("a", { read: true, unresolved: false }), true)).toEqual([])
    expect(inboxFacts(item("a"), false)).toEqual(["unavailable"])
    expect(inboxFacts(item("a", { read: true }), false)).toEqual(["read", "unavailable"])
  })

  test("a target is available while the snapshot carries its session or its context", () => {
    const world = [
      { id: "workers", sessions: [{ id: "c-deadline" }] },
      { id: "prs", sessions: [] },
    ]
    expect(inboxAvailable(item("a", { target: { kind: "session", id: "c-deadline" } }), world)).toBe(true)
    expect(inboxAvailable(item("a", { target: { kind: "session", id: "c-review" } }), world)).toBe(false)
    expect(inboxAvailable(item("a", { target: { kind: "desk", contextId: "prs", key: "3075" } }), world)).toBe(true)
    expect(inboxAvailable(item("a", { target: { kind: "page", contextId: "planner" } }), world)).toBe(false)
    /* No world to ask: nothing honest to print, so the row stands as available. */
    expect(inboxAvailable(item("a", { target: { kind: "session", id: "c-review" } }), undefined)).toBe(true)
  })

  test("the empty lines and the ages", () => {
    expect(inboxEmptyLine("needs")).toBe("Nothing needs you")
    expect(inboxEmptyLine("all")).toBe("Nothing yet")
    expect(inboxAge(new Date(NOW - 41 * 60_000).toISOString(), NOW)).toBe("41m")
    expect(inboxAge(new Date(NOW - 28 * 3_600_000).toISOString(), NOW)).toBe("28h")
    expect(inboxAge(new Date(NOW - 3 * 86_400_000).toISOString(), NOW)).toBe("3d")
  })
})
