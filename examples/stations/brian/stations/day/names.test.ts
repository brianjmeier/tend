import { describe, expect, test } from "bun:test"

import type { Item, Items } from "./lib/published-items"
import { latestName, linkOf, MATCHES_AT_MOST, matchesOf, nameOfItem, pickedName, textNameOf } from "./names"

const ticket = (id: string, key: string, title: string, isDone = false): Item => ({ kind: "ticket", id, key, title, isDone, url: `https://tracker.example/${key}`, repository: "" })
const PROJECT: Item = {
  kind: "project", id: "p-day", key: "", title: "Bring the Day station to life", isDone: false, url: "", repository: "",
  tickets: [{ id: "t-1", key: "ONE-1", title: "Agree on the smallest useful scope", isDone: true }, { id: "t-2", key: "ONE-2", title: "Prototype the focus-group view", isDone: false }],
}
const ITEMS: Items = {
  source: "Tracker · ONE",
  publishedAt: Date.parse("2026-09-21T13:10:00Z"),
  items: [
    PROJECT,
    ticket("t-1", "ONE-1", "Agree on the smallest useful scope", true),
    ticket("t-2", "ONE-2", "Prototype the focus-group view"),
    ticket("t-10", "ONE-10", "Wire the day cut"),
    ticket("t-11", "ONE-11", "Decode the board stream"),
  ],
}

describe("matching what Brian types against the published items", () => {
  const keysOf = (typed: string) => matchesOf(ITEMS.items, typed).map((item) => item.key || item.title)

  test("nothing typed matches nothing", () => {
    expect(matchesOf(ITEMS.items, "  ")).toEqual([])
  })

  test("the key or the title, in any case: an exact key first, then keys that start with it, then titles that do, then titles whose words do", () => {
    expect(keysOf("one-1")).toEqual(["ONE-1", "ONE-10", "ONE-11"])
    expect(keysOf("day")).toEqual(["Bring the Day station to life", "ONE-10"])
    expect(keysOf("decode")).toEqual(["ONE-11"])
    expect(keysOf("proto")).toEqual(["ONE-2"])
  })

  test("every word typed must stand somewhere in the key or the title", () => {
    expect(keysOf("wire cut")).toEqual(["ONE-10"])
    expect(keysOf("wire stream")).toEqual([])
  })

  test("within one rank the published order stands, and no more than a page's worth is listed", () => {
    const many = Array.from({ length: MATCHES_AT_MOST + 4 }, (_, index) => ticket(`t-${index}`, `TWO-${index}`, "Same title"))
    expect(matchesOf(many, "same").map((item) => item.key)).toEqual(many.slice(0, MATCHES_AT_MOST).map((item) => item.key))
  })
})

describe("what a block is named", () => {
  test("a picked ticket is that ticket: its id, its key, its title, done or not", () => {
    expect(nameOfItem(ticket("t-10", "ONE-10", "Wire the day cut"), "Tracker · ONE")).toEqual({ kind: "ticket", id: "t-10", key: "ONE-10", title: "Wire the day cut", isDone: false })
  })

  test("a picked project is that project with its tickets, wearing the source's label", () => {
    expect(nameOfItem(PROJECT, "Tracker · ONE")).toEqual({ kind: "project", id: "p-day", name: "Bring the Day station to life", source: "Tracker · ONE", tickets: PROJECT.kind === "project" ? PROJECT.tickets : [] })
  })

  test("a pick is looked up in what was published; one no longer there is refused with the reason", () => {
    expect(pickedName(ITEMS, { kind: "ticket", id: "t-11" })).toMatchObject({ kind: "ticket", key: "ONE-11" })
    expect(() => pickedName(ITEMS, { kind: "project", id: "t-11" })).toThrow("What was picked is no longer among the items Day names a block by; name the block again.")
  })

  test("words that match nothing are a text block to be resolved; words that match something Brian did not pick are text and stay text", () => {
    expect(textNameOf("Close the loop", ITEMS.items)).toEqual({ kind: "text", line: "Close the loop", isResolving: true })
    expect(textNameOf("the day", ITEMS.items)).toEqual({ kind: "text", line: "the day", isResolving: false })
  })

  test("a block named by an item wears the item's latest words; a name no longer published, or a line of text, stays as it was", () => {
    const stale = { kind: "ticket" as const, id: "t-2", key: "ONE-2", title: "Prototype", isDone: false }
    expect(latestName(stale, ITEMS)).toEqual({ ...stale, title: "Prototype the focus-group view" })
    const gone = { kind: "ticket" as const, id: "t-99", key: "ONE-99", title: "Gone", isDone: false }
    expect(latestName(gone, ITEMS)).toBe(gone)
    const text = { kind: "text" as const, line: "ONE-2", isResolving: false }
    expect(latestName(text, ITEMS)).toBe(text)
  })
})

describe("where the source opens an item", () => {
  test("a name picked from a published item opens where the item's source keeps it; words, an item no longer published, or one published without a link open nowhere", () => {
    expect(linkOf(pickedName(ITEMS, { kind: "ticket", id: ITEMS.items.find((item) => item.kind === "ticket")!.id }), ITEMS)).toMatch(/^https:\/\/tracker\.example\//)
    expect(linkOf({ kind: "text", line: "Close the loop", isResolving: false }, ITEMS)).toBe("")
    expect(linkOf({ kind: "ticket", id: "t-gone", key: "ONE-0", title: "Gone", isDone: false }, ITEMS)).toBe("")
    expect(linkOf(nameOfItem(PROJECT, "Tracker · ONE"), ITEMS)).toBe("")
  })
})
