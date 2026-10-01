import { describe, expect, test } from "bun:test"

import { composerCommandOf, slashQueryOf } from "./composer-keys"

const key = (key: string, mods: Partial<{ meta: boolean; shift: boolean; alt: boolean; ctrl: boolean }> = {}) => ({
  key,
  metaKey: mods.meta ?? false,
  ctrlKey: mods.ctrl ?? false,
  shiftKey: mods.shift ?? false,
  altKey: mods.alt ?? false,
})

describe("the composer's keys", () => {
  test("Enter sends, ⇧Enter is the line break, ⌘Enter is a follow-up only while a run is live", () => {
    expect(composerCommandOf(key("Enter"), { running: false, draft: "hi" })).toEqual({ kind: "send" })
    expect(composerCommandOf(key("Enter", { shift: true }), { running: true, draft: "hi" })).toBeNull()
    expect(composerCommandOf(key("Enter", { meta: true }), { running: true, draft: "hi" })).toEqual({ kind: "follow-up" })
    expect(composerCommandOf(key("Enter", { meta: true }), { running: false, draft: "hi" })).toEqual({ kind: "send" })
  })

  test("Tab queues the draft only while a run is live; idle it is ordinary traversal", () => {
    expect(composerCommandOf(key("Tab"), { running: true, draft: "later" })).toEqual({ kind: "queue" })
    expect(composerCommandOf(key("Tab"), { running: true, draft: "  " })).toBeNull()
    expect(composerCommandOf(key("Tab"), { running: false, draft: "later" })).toBeNull()
    expect(composerCommandOf(key("Tab", { shift: true }), { running: true, draft: "later" })).toBeNull()
  })

  test("⌥↑ / ⌥↓ cycle the thinking level; ⌘S stashes; Esc aborts a live run and nothing else", () => {
    expect(composerCommandOf(key("ArrowUp", { alt: true }), { running: false, draft: "" })).toEqual({ kind: "thinking", delta: 1 })
    expect(composerCommandOf(key("ArrowDown", { alt: true }), { running: false, draft: "" })).toEqual({ kind: "thinking", delta: -1 })
    expect(composerCommandOf(key("s", { meta: true }), { running: false, draft: "park" })).toEqual({ kind: "stash" })
    expect(composerCommandOf(key("Escape"), { running: true, draft: "" })).toEqual({ kind: "abort" })
    expect(composerCommandOf(key("Escape"), { running: false, draft: "" })).toBeNull()
  })

  test("↑ / ↓ walk the history only from the draft's very start / end", () => {
    expect(composerCommandOf(key("ArrowUp"), { running: false, draft: "", caretAtStart: true })).toEqual({ kind: "history", delta: -1 })
    expect(composerCommandOf(key("ArrowDown"), { running: true, draft: "", caretAtEnd: true })).toEqual({ kind: "history", delta: 1 })
    expect(composerCommandOf(key("ArrowUp"), { running: false, draft: "a\nb", caretAtStart: false })).toBeNull()
    expect(composerCommandOf(key("ArrowDown"), { running: false, draft: "a\nb", caretAtEnd: false })).toBeNull()
    expect(composerCommandOf(key("ArrowUp", { shift: true }), { running: false, draft: "", caretAtStart: true })).toBeNull()
    expect(composerCommandOf(key("ArrowUp", { meta: true }), { running: false, draft: "", caretAtStart: true })).toBeNull()
  })

  test("a key mid-composition is never a verb", () => {
    expect(composerCommandOf({ ...key("Enter"), composing: true }, { running: false, draft: "日本" })).toBeNull()
  })

  test("the slash rows open on one bare /word", () => {
    expect(slashQueryOf("/mo")).toBe("mo")
    expect(slashQueryOf("/")).toBe("")
    expect(slashQueryOf("/model gpt")).toBeNull()
    expect(slashQueryOf("hello /model")).toBeNull()
  })
})
