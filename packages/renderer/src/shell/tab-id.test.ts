import { describe, expect, test } from "bun:test"

import {
  ARCHIVE_TAB,
  decodeTab,
  deskTab,
  emptyTab,
  encodeTab,
  INBOX_TAB,
  pageTab,
  sessionTab,
  SETTINGS_TAB,
  settingsTab,
  tabIsLive,
  terminalTab,
  type TabRef,
} from "./tab-id"

describe("tab ids", () => {
  test("a Settings section is a tab of its own (G16, ledger 252); the bare page stays 'p:settings'", () => {
    expect(settingsTab("appearance")).toBe("p:settings/appearance")
    expect(decodeTab("p:settings/appearance")).toEqual({ kind: "settings", section: "appearance" })
    expect(encodeTab({ kind: "settings", section: "machines" })).toBe("p:settings/machines")
    expect(decodeTab(SETTINGS_TAB)).toEqual({ kind: "settings" })
    expect(tabIsLive("p:settings/phone", { contextIds: new Set(), sessionIds: new Set() })).toBe(true)
  })

  test("every kind round-trips through its string", () => {
    const refs: readonly TabRef[] = [
      { kind: "session", sessionId: "sess-1" },
      { kind: "terminal", sessionId: "sess-2" },
      { kind: "page", contextId: "workers" },
      { kind: "desk", contextId: "prs", key: "#3075" },
      { kind: "desk", contextId: "prs", key: "a/b/c" },
      { kind: "inbox" },
      { kind: "archive" },
      { kind: "settings" },
      { kind: "empty", nonce: "x1" },
    ]
    for (const ref of refs) expect(decodeTab(encodeTab(ref))).toEqual(ref)
  })

  test("a bare id is a context page — what every older tree holds", () => {
    expect(decodeTab("workers")).toEqual({ kind: "page", contextId: "workers" })
    expect(pageTab("workers")).toBe("workers")
    expect(decodeTab("dir:fresh-typo")).toEqual({ kind: "page", contextId: "dir:fresh-typo" })
  })

  test("the helpers spell the same strings encode does", () => {
    expect(sessionTab("a")).toBe(encodeTab({ kind: "session", sessionId: "a" }))
    expect(terminalTab("a")).toBe(encodeTab({ kind: "terminal", sessionId: "a" }))
    expect(deskTab("prs", "7")).toBe(encodeTab({ kind: "desk", contextId: "prs", key: "7" }))
    expect(emptyTab("n")).toBe(encodeTab({ kind: "empty", nonce: "n" }))
    expect([INBOX_TAB, ARCHIVE_TAB, SETTINGS_TAB]).toEqual(["p:inbox", "p:archive", "p:settings"])
  })

  test("a tab is live while the board holds what it names; fixed pages always are", () => {
    const live = { contextIds: new Set(["workers"]), sessionIds: new Set(["sess-1"]) }
    expect(tabIsLive("workers", live)).toBe(true)
    expect(tabIsLive("gone", live)).toBe(false)
    expect(tabIsLive(sessionTab("sess-1"), live)).toBe(true)
    expect(tabIsLive(sessionTab("sess-9"), live)).toBe(false)
    expect(tabIsLive(deskTab("workers", "k"), live)).toBe(true)
    expect(tabIsLive(deskTab("gone", "k"), live)).toBe(false)
    expect(tabIsLive(INBOX_TAB, live)).toBe(true)
    expect(tabIsLive(emptyTab("n"), live)).toBe(true)
  })
})
