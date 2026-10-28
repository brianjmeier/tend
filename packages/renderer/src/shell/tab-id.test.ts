import { describe, expect, test } from "bun:test"
import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"

import {
  ARCHIVE_TAB,
  decodeTab,
  deskTab,
  emptyTab,
  encodeTab,
  followSession,
  HOME_TAB,
  pageTab,
  sessionDeskTab,
  sessionOfTab,
  sessionTab,
  SETTINGS_TAB,
  settingsTab,
  tabIsLive,
  terminalTab,
  type TabRef,
} from "./tab-id"
import { sessionKey, sessionOfKey } from "../../../kit/src/session-key"

describe("tab ids", () => {
  test("a Settings section is a tab of its own (G16, ledger 252); the bare page stays 'p:settings'", () => {
    expect(settingsTab("appearance")).toBe("p:settings/appearance")
    expect(decodeTab("p:settings/appearance")).toEqual({ kind: "settings", section: "appearance" })
    expect(encodeTab({ kind: "settings", section: "machines" })).toBe("p:settings/machines")
    expect(decodeTab(SETTINGS_TAB)).toEqual({ kind: "settings" })
    expect(tabIsLive("p:settings/phone", { stationIds: new Set(), sessionIds: new Set() })).toBe(true)
  })

  test("every kind round-trips through its string", () => {
    const refs: readonly TabRef[] = [
      { kind: "session", sessionId: "sess-1" },
      { kind: "terminal", sessionId: "sess-2" },
      { kind: "page", stationId: "workers" },
      { kind: "desk", stationId: "prs", key: "#3075" },
      { kind: "desk", stationId: "prs", key: "a/b/c" },
      { kind: "home" },
      { kind: "archive" },
      { kind: "settings" },
      { kind: "empty", nonce: "x1" },
    ]
    for (const ref of refs) expect(decodeTab(encodeTab(ref))).toEqual(ref)
  })

  test("a bare id is a station page — what every older tree holds", () => {
    expect(decodeTab("workers")).toEqual({ kind: "page", stationId: "workers" })
    expect(pageTab("workers")).toBe("workers")
    expect(decodeTab("dir:fresh-typo")).toEqual({ kind: "page", stationId: "dir:fresh-typo" })
  })

  test("the helpers spell the same strings encode does", () => {
    expect(sessionTab("a")).toBe(encodeTab({ kind: "session", sessionId: "a" }))
    expect(terminalTab("a")).toBe(encodeTab({ kind: "terminal", sessionId: "a" }))
    expect(deskTab("prs", "7")).toBe(encodeTab({ kind: "desk", stationId: "prs", key: "7" }))
    expect(emptyTab("n")).toBe(encodeTab({ kind: "empty", nonce: "n" }))
    expect([HOME_TAB, ARCHIVE_TAB, SETTINGS_TAB]).toEqual(["p:home", "p:archive", "p:settings"])
  })

  test("a session's place is its station's desk, keyed by the session", () => {
    expect(sessionDeskTab("workers", "w1")).toBe("d:workers/session:w1")
    expect(decodeTab(sessionDeskTab("workers", "w1"))).toEqual({ kind: "desk", stationId: "workers", key: "session:w1" })
    expect(sessionOfKey(sessionKey("w1"))).toBe("w1")
    expect(sessionOfKey("3075")).toBeNull()
    expect(sessionOfKey("sessions:w1")).toBeNull()
  })

  test("a tab stands for a session as a desk, and as the session tab an older tree holds", () => {
    expect(sessionOfTab(sessionDeskTab("workers", "w1"))).toBe("w1")
    expect(sessionOfTab("s:w1")).toBe("w1")
    expect(sessionOfTab("t:sh1")).toBe("sh1")
    expect(sessionOfTab("d:prs/3075")).toBeNull()
    expect(sessionOfTab("workers")).toBeNull()
  })

  test("nothing makes a session tab any more: `sessionTab` has no caller that opens one", () => {
    const root = join(import.meta.dir, "../../../..")
    const sources: string[] = []
    const walk = (dir: string) => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        if (entry.name === "node_modules" || entry.name.startsWith(".")) continue
        const path = join(dir, entry.name)
        if (entry.isDirectory()) walk(path)
        else if (/\.tsx?$/.test(entry.name)) sources.push(path)
      }
    }
    for (const tree of ["packages", "apps", "examples", "tooling"]) walk(join(root, tree))
    const naming = sources.filter((path) => /\bsessionTab\(/.test(readFileSync(path, "utf8")))
    expect(naming.map((path) => path.slice(root.length + 1)).sort()).toEqual([
      "packages/renderer/src/shell/Shell.tsx",
      "packages/renderer/src/shell/tab-id.test.ts",
      "packages/renderer/src/shell/tab-id.ts",
    ])
    const shell = readFileSync(join(root, "packages/renderer/src/shell/Shell.tsx"), "utf8")
    expect([...shell.matchAll(/\bsessionTab\(/g)]).toHaveLength(2)
    expect(shell).toContain("open.has(sessionTab(session.id)) ? sessionTab(session.id) : null")
  }, 30_000)

  test("a tab is live while the board holds what it names; fixed pages always are", () => {
    const live = { stationIds: new Set(["workers"]), sessionIds: new Set(["sess-1"]) }
    expect(tabIsLive("workers", live)).toBe(true)
    expect(tabIsLive("gone", live)).toBe(false)
    expect(tabIsLive(sessionTab("sess-1"), live)).toBe(true)
    expect(tabIsLive(sessionTab("sess-9"), live)).toBe(false)
    expect(tabIsLive(deskTab("workers", "k"), live)).toBe(true)
    expect(tabIsLive(deskTab("gone", "k"), live)).toBe(false)
    expect(tabIsLive(sessionDeskTab("workers", "sess-1"), live)).toBe(true)
    expect(tabIsLive(sessionDeskTab("workers", "sess-9"), live)).toBe(false)
    expect(tabIsLive(deskTab("workers", "sess-9"), live)).toBe(true)
    expect(tabIsLive(HOME_TAB, live)).toBe(true)
    expect(tabIsLive("p:inbox", live)).toBe(false)
    expect(tabIsLive(emptyTab("n"), live)).toBe(true)
  })
})

describe("a session's desk tab follows its session", () => {
  const standsIn = (stations: Record<string, string>) => (session: string) => stations[session]
  test("moved to another station, the tab names that station's desk for it", () => {
    expect(followSession(sessionDeskTab("prs", "s1"), standsIn({ s1: "workers" }))).toBe(sessionDeskTab("workers", "s1"))
  })
  test("where it still stands, unknown, or a tab that holds no session, the tab is left as it is", () => {
    expect(followSession(sessionDeskTab("prs", "s1"), standsIn({ s1: "prs" }))).toBe(sessionDeskTab("prs", "s1"))
    expect(followSession(sessionDeskTab("prs", "s1"), standsIn({}))).toBe(sessionDeskTab("prs", "s1"))
    expect(followSession(deskTab("prs", "3462"), standsIn({ s1: "workers" }))).toBe(deskTab("prs", "3462"))
    expect(followSession(pageTab("prs"), standsIn({}))).toBe(pageTab("prs"))
  })
})
