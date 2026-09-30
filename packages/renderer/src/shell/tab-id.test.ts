import { describe, expect, test } from "bun:test"
import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"

import {
  ARCHIVE_TAB,
  decodeTab,
  deskTab,
  emptyTab,
  encodeTab,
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

  /* DK-09: one way in — a session's place is its own station's desk. */
  test("a session's place is its station's desk, keyed by the session", () => {
    expect(sessionDeskTab("workers", "w1")).toBe("d:workers/session:w1")
    expect(decodeTab(sessionDeskTab("workers", "w1"))).toEqual({ kind: "desk", stationId: "workers", key: "session:w1" })
    expect(sessionOfKey(sessionKey("w1"))).toBe("w1")
    /* A key of the view's own is not a session, whatever it spells. */
    expect(sessionOfKey("3075")).toBeNull()
    expect(sessionOfKey("sessions:w1")).toBeNull()
  })

  test("a tab stands for a session as a desk, and as the session tab an older tree holds", () => {
    expect(sessionOfTab(sessionDeskTab("workers", "w1"))).toBe("w1")
    /* Criterion: a pane tree saved before DK-09 still decodes and still
       names its session — nothing migrates it. */
    expect(sessionOfTab("s:w1")).toBe("w1")
    expect(sessionOfTab("t:sh1")).toBe("sh1")
    expect(sessionOfTab("d:prs/3075")).toBeNull()
    expect(sessionOfTab("workers")).toBeNull()
  })

  /* The mechanism the ticket deletes, pinned: a session tab is decoded and
     closed, never made. A new caller here is a second destination coming
     back, so it fails this test rather than a person's report. */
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
    /* The shell's one mention closes a tab an older tree still holds. */
    const shell = readFileSync(join(root, "packages/renderer/src/shell/Shell.tsx"), "utf8")
    expect([...shell.matchAll(/\bsessionTab\(/g)]).toHaveLength(2)
    expect(shell).toContain("open.has(sessionTab(session.id)) ? sessionTab(session.id) : null")
  })

  test("a tab is live while the board holds what it names; fixed pages always are", () => {
    const live = { stationIds: new Set(["workers"]), sessionIds: new Set(["sess-1"]) }
    expect(tabIsLive("workers", live)).toBe(true)
    expect(tabIsLive("gone", live)).toBe(false)
    expect(tabIsLive(sessionTab("sess-1"), live)).toBe(true)
    expect(tabIsLive(sessionTab("sess-9"), live)).toBe(false)
    expect(tabIsLive(deskTab("workers", "k"), live)).toBe(true)
    expect(tabIsLive(deskTab("gone", "k"), live)).toBe(false)
    /* A session's own desk leaves with the session (DK-13); a tree saved
       with the bare id keeps the station rule. */
    expect(tabIsLive(sessionDeskTab("workers", "sess-1"), live)).toBe(true)
    expect(tabIsLive(sessionDeskTab("workers", "sess-9"), live)).toBe(false)
    expect(tabIsLive(deskTab("workers", "sess-9"), live)).toBe(true)
    expect(tabIsLive(HOME_TAB, live)).toBe(true)
    expect(tabIsLive("p:inbox", live)).toBe(false)
    expect(tabIsLive(emptyTab("n"), live)).toBe(true)
  })
})
