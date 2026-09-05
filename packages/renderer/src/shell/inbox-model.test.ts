import { describe, expect, test } from "bun:test"

import type { TendInboxItem } from "../../../protocol/src/client"
import { inboxAge, inboxBuckets, inboxEmptyLine, inboxFiltered, inboxSubtitle, midnightOf } from "./inbox-model"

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
  target: { kind: "session", id },
  ...overrides,
})

describe("the inbox page's rules", () => {
  test("Needs you lists unread items that need you; All lists everything", () => {
    const items = [item("a"), item("b", { read: true }), item("c", { kind: "mail", needsYou: false })]
    expect(inboxFiltered(items, "needs").map((each) => each.id)).toEqual(["a"])
    expect(inboxFiltered(items, "all").map((each) => each.id)).toEqual(["a", "b", "c"])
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

  test("the subtitle counts unread, and the unread that need you", () => {
    expect(inboxSubtitle([item("a"), item("b", { kind: "returned", needsYou: false }), item("c", { read: true })])).toBe("2 unread · 1 need you")
  })

  test("the empty lines and the ages", () => {
    expect(inboxEmptyLine("needs")).toBe("Nothing needs you")
    expect(inboxEmptyLine("all")).toBe("Nothing yet")
    expect(inboxAge(new Date(NOW - 41 * 60_000).toISOString(), NOW)).toBe("41m")
    expect(inboxAge(new Date(NOW - 28 * 3_600_000).toISOString(), NOW)).toBe("28h")
    expect(inboxAge(new Date(NOW - 3 * 86_400_000).toISOString(), NOW)).toBe("3d")
  })
})
