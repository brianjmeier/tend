import { describe, expect, test } from "bun:test"

import { contextMenuItems, sessionMenuItems, type ContextMenuVerbs, type SessionMenuVerbs } from "./menus"

const sessionVerbs = (): SessionMenuVerbs & { readonly ran: string[] } => {
  const ran: string[] = []
  return {
    ran,
    rename: () => ran.push("rename"),
    split: (edge) => ran.push(`split-${edge}`),
    board: () => ran.push("board"),
    move: () => ran.push("move"),
    copyId: () => ran.push("copy"),
    archive: () => ran.push("archive"),
    kill: () => ran.push("kill"),
    revive: () => ran.push("revive"),
    openInWindow: () => ran.push("window"),
  }
}

const contextVerbs = (): ContextMenuVerbs => ({
  defaultModel: () => {},
  release: () => {},
  reload: () => {},
  archiveResting: () => {},
  reveal: () => {},
  copyPath: () => {},
  openPage: () => {},
  closeTab: () => {},
})

describe("the session's ⋯", () => {
  test("the eight common verbs in h3's order, Kill in red, the keys printed", () => {
    const items = sessionMenuItems({ resting: false, hasSheet: false, detached: false }, sessionVerbs())
    expect(items.map((item) => item.label)).toEqual([
      "Rename", "Split right", "Split down", "Open board", "Move to…", "Copy session id", "Archive", "Kill",
    ])
    expect(items.map((item) => item.kbd)).toEqual(["R", "⌘\\", "⌘⇧\\", "B", undefined, undefined, "⌘E", undefined])
    expect(items[7]?.danger).toBe(true)
  })

  test("Revive only while resting; Open in a window only with a sheet, and not while detached", () => {
    const resting = sessionMenuItems({ resting: true, hasSheet: true, detached: false }, sessionVerbs())
    expect(resting.slice(8).map((item) => item.label)).toEqual(["Revive", "Open in a window"])
    const detached = sessionMenuItems({ resting: false, hasSheet: true, detached: true }, sessionVerbs())
    expect(detached.slice(8)).toEqual([])
    expect(detached[3]?.label).toBe("Bring board back")
  })

  test("each item runs its verb", () => {
    const verbs = sessionVerbs()
    for (const item of sessionMenuItems({ resting: true, hasSheet: true, detached: false }, verbs)) item.onSelect?.()
    expect(verbs.ran).toEqual([
      "rename", "split-right", "split-bottom", "board", "move", "copy", "archive", "kill", "revive", "window",
    ])
  })
})

describe("the context's ⋯", () => {
  test("generic from the page: Default model · Machine · Archive all resting · Reveal/Copy path · Close tab", () => {
    const items = contextMenuItems(
      { from: "page", defaultModel: "Kimi K3 · xhigh", machine: "dev-brian", pending: false, resting: 1, local: false },
      contextVerbs(),
    )
    expect(items.map((item) => item.label)).toEqual([
      "Default model", "Machine", "Archive all resting", "Copy path", "Close tab",
    ])
    expect(items[0]?.fact).toBe("Kimi K3 · xhigh")
    expect(items[1]?.fact).toBe("dev-brian")
    expect(items[2]?.fact).toBe("1")
  })

  test("from the sidebar the last slot is Open page; pending adds Reload; local reveals", () => {
    const items = contextMenuItems(
      { from: "sidebar", pending: true, resting: 0, local: true },
      contextVerbs(),
    )
    expect(items.map((item) => item.label)).toEqual([
      "Default model", "Reload context", "Archive all resting", "Reveal in Finder", "Open page",
    ])
    expect(items[2]?.disabled).toBe(true)
  })

  test("an adrift pin offers Release, shut while sessions are alive with the reason", () => {
    const shut = contextMenuItems(
      { from: "page", machine: "dev-brian", adrift: { declared: "local", liveSessions: 2 }, pending: false, resting: 0, local: false },
      contextVerbs(),
    )
    expect(shut[1]?.label).toBe("Release from dev-brian")
    expect(shut[1]?.disabled).toBe(true)
    expect(shut[1]?.title).toContain("2 live")
    const open = contextMenuItems(
      { from: "page", machine: "dev-brian", adrift: { declared: "local", liveSessions: 0 }, pending: false, resting: 0, local: false },
      contextVerbs(),
    )
    expect(open[1]?.disabled).toBe(false)
  })

  test("Pull requests inserts its own after Machine", () => {
    const items = contextMenuItems(
      { from: "page", machine: "dev-brian", pending: false, resting: 0, local: false, prs: { reviewing: true, fixing: false, postReview: "Ask me" } },
      { ...contextVerbs(), prs: { reviewing: () => {}, fixing: () => {}, postReview: () => {}, refresh: () => {} } },
    )
    expect(items.slice(1, 6).map((item) => `${item.label} ${item.fact ?? ""}`.trim())).toEqual([
      "Machine dev-brian", "Reviewing on", "Fixing off", "Post review Ask me", "Refresh",
    ])
  })
})
