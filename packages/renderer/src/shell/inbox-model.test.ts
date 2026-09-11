import { describe, expect, test } from "bun:test"

import { STATE_WORD } from "../../../kit/src/primitives"
import type { TendInboxItem } from "../../../protocol/src/client"
import { inboxAge, inboxAvailable, inboxBuckets, inboxEmptyLine, inboxFiltered, inboxSubtitle, inboxWhat, inboxWord, midnightOf } from "./inbox-model"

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
    expect(inboxFiltered(items, "needs").map(inboxWhat)).toEqual(["two scopes for THE-4335 — which one?"])
    expect(inboxBuckets(items, NOW)[0]?.items.map(inboxWhat)).toEqual(["two scopes for THE-4335 — which one?", "refresh the PR list"])
  })

  test("the sentence is the fact alone: the narrating opener goes, the source's words stay (review 4.2)", () => {
    const what = (text: string) => inboxWhat(item("a", { what: text }))
    expect(what("returned: the SIGTERM test went green · 2 files")).toBe("the SIGTERM test went green · 2 files")
    expect(what("asked: keep the SIGTERM test? · kept")).toBe("keep the SIGTERM test? · kept")
    expect(what("sent a note: the ranking needs the PR list")).toBe("the ranking needs the PR list")
    expect(what("launch failed: the daemon is stopping")).toBe("the daemon is stopping")
    expect(what("failed: the tests never ran")).toBe("the tests never ran")
    /* Only the opener: a sentence with none, or a colon of its own, is kept whole. */
    expect(what("asks a question")).toBe("asks a question")
    expect(what("changes requested by @alanpog · conflict with main")).toBe("changes requested by @alanpog · conflict with main")
    expect(what("note: the CI: failing lane is mine")).toBe("note: the CI: failing lane is mine")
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

  test("one state word (review 4.3): needs you while unresolved, settled once the source settles, else the kind's own word — read never adds one", () => {
    expect(inboxWord(item("a"), true)).toBe("needs you")
    /* Read is the dot and the weight, not a second word (D-06). */
    expect(inboxWord(item("a", { read: true }), true)).toBe("needs you")
    expect(inboxWord(item("a", { kind: "pr" }), true)).toBe("needs you")
    /* A row of any kind its context publishes open needs you (D-06). */
    expect(inboxWord(item("a", { kind: "mail", needsYou: false }), true)).toBe("needs you")
    expect(inboxWord(item("a", { unresolved: false }), true)).toBe("settled")
    expect(inboxWord(item("a", { read: true, unresolved: false }), true)).toBe("settled")
    expect(inboxWord(item("a", { kind: "pr", unresolved: false }), true)).toBe("settled")
    expect(inboxWord(item("a", { kind: "returned", needsYou: false, unresolved: false }), true)).toBe("returned")
    expect(inboxWord(item("a", { kind: "mail", needsYou: false, unresolved: false }), true)).toBe("note")
    expect(inboxWord(item("a", { kind: "failed", needsYou: false, unresolved: false }), true)).toBe("failed")
    /* The kit's words, not a spelling of our own. */
    expect(inboxWord(item("a"), true)).toBe(STATE_WORD.needs)
    expect(inboxWord(item("a", { kind: "returned", needsYou: false, unresolved: false }), true)).toBe(STATE_WORD.returned)
  })

  test("a target that left the snapshot wears 'gone' — the kit's word, and the only one, open or not", () => {
    expect(inboxWord(item("a"), false)).toBe("gone")
    expect(inboxWord(item("a", { read: true }), false)).toBe("gone")
    expect(inboxWord(item("a", { kind: "returned", needsYou: false, unresolved: false }), false)).toBe(STATE_WORD.gone)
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
    /* The kit's clock: days from 24h (PR design ruling 11). */
    expect(inboxAge(new Date(NOW - 23 * 3_600_000).toISOString(), NOW)).toBe("23h")
    expect(inboxAge(new Date(NOW - 28 * 3_600_000).toISOString(), NOW)).toBe("1d")
    expect(inboxAge(new Date(NOW - 3 * 86_400_000).toISOString(), NOW)).toBe("3d")
  })
})
