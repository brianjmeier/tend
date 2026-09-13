import { describe, expect, test } from "bun:test"

import { isMenuSeparator, type MenuItem, type MenuVerb } from "../../../kit/src/index"

import { contextMenuItems, sessionMenuItems, type ContextMenuVerbs, type SessionMenuVerbs } from "./menus"

/** The menu as it reads: a verb's label, or '—' for the rule between groups. */
const printed = (items: readonly MenuItem[]): string[] => items.map((item) => (isMenuSeparator(item) ? "—" : item.label))
const verbsOf = (items: readonly MenuItem[]): MenuVerb[] => items.filter((item): item is MenuVerb => !isMenuSeparator(item))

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
  openPage: () => {},
  closeTab: () => {},
})

describe("the session's ⋯", () => {
  test("four groups (R9): the session · where it opens · where it lives · its end; the splits say Open beside / below; Kill… in red with its ellipsis; the keys printed", () => {
    const items = sessionMenuItems({ resting: false, hasSheet: false, detached: false }, sessionVerbs())
    expect(printed(items)).toEqual([
      "Rename", "Copy session id", "—", "Open beside", "Open below", "Open board", "—", "Move to…", "—", "Archive", "Kill…",
    ])
    const verbs = verbsOf(items)
    expect(verbs.map((item) => item.kbd)).toEqual(["R", undefined, "⌘\\", "⌘⇧\\", "B", undefined, "⌘E", undefined])
    expect(verbs[7]?.danger).toBe(true)
  })

  test("the phone (h7, ledger 253): no splits, no window — one screen at a time", () => {
    const verbs = sessionVerbs()
    const items = sessionMenuItems({ resting: false, hasSheet: true, detached: false, phone: true }, verbs)
    expect(printed(items)).toEqual(["Rename", "Copy session id", "—", "Open board", "—", "Move to…", "—", "Archive", "Kill…"])
  })

  test("Revive stands in the last group while resting; Open in a window in the opening group with a sheet, and not while detached", () => {
    const resting = sessionMenuItems({ resting: true, hasSheet: true, detached: false }, sessionVerbs())
    expect(printed(resting)).toEqual([
      "Rename", "Copy session id", "—", "Open beside", "Open below", "Open in a window", "Open board", "—", "Move to…", "—", "Archive", "Revive", "Kill…",
    ])
    const detached = sessionMenuItems({ resting: false, hasSheet: true, detached: true }, sessionVerbs())
    expect(printed(detached)).toEqual([
      "Rename", "Copy session id", "—", "Open beside", "Open below", "Bring board back", "—", "Move to…", "—", "Archive", "Kill…",
    ])
  })

  test("each verb runs its verb", () => {
    const verbs = sessionVerbs()
    for (const item of verbsOf(sessionMenuItems({ resting: true, hasSheet: true, detached: false }, verbs))) item.onSelect?.()
    expect(verbs.ran).toEqual([
      "rename", "copy", "split-right", "split-bottom", "window", "board", "move", "archive", "revive", "kill",
    ])
  })
})

describe("the context's ⋯", () => {
  test("generic from the page: Default model · Archive all resting · Close tab — never a Machine fact row (verbs only)", () => {
    const items = contextMenuItems(
      { from: "page", defaultModel: "Kimi K3 · xhigh", machine: "dev-brian", pending: false, resting: 1 },
      contextVerbs(),
    )
    const verbs = verbsOf(items)
    expect(verbs.map((item) => item.label)).toEqual([
      "Default model", "Archive all resting", "Close tab",
    ])
    expect(verbs[0]?.fact).toBe("Kimi K3 · xhigh")
    expect(verbs[1]?.fact).toBe("1")
  })

  test("from the sidebar the last slot is Open page; pending adds Reload; no path verbs (ledger 106)", () => {
    const items = contextMenuItems(
      { from: "sidebar", pending: true, resting: 0 },
      contextVerbs(),
    )
    const verbs = verbsOf(items)
    expect(verbs.map((item) => item.label)).toEqual([
      "Default model", "Reload context", "Archive all resting", "Open page",
    ])
    expect(verbs[2]?.disabled).toBe(true)
  })

  test("an adrift pin offers Release, shut while sessions are alive with the reason", () => {
    const shut = verbsOf(contextMenuItems(
      { from: "page", machine: "dev-brian", adrift: { declared: "local", liveSessions: 2 }, pending: false, resting: 0 },
      contextVerbs(),
    ))
    expect(shut[1]?.label).toBe("Release from dev-brian")
    expect(shut[1]?.disabled).toBe(true)
    expect(shut[1]?.title).toContain("2 live")
    const open = verbsOf(contextMenuItems(
      { from: "page", machine: "dev-brian", adrift: { declared: "local", liveSessions: 0 }, pending: false, resting: 0 },
      contextVerbs(),
    ))
    expect(open[1]?.disabled).toBe(false)
  })

  test("Pull requests inserts its own after Default model; an adrift pin is the only Machine row", () => {
    const toggled: string[] = []
    const items = verbsOf(contextMenuItems(
      {
        from: "page",
        machine: "dev-brian",
        pending: false,
        resting: 0,
        authored: [
          { label: "Reviewing", switch: { on: true, onToggle: () => toggled.push("reviewing:false") } },
          { label: "Fixing", switch: { on: false, onToggle: () => toggled.push("fixing:true") } },
          { label: "Post review", choice: { value: "approval-required", options: [{ value: "agent-choice", label: "Agent decides" }, { value: "approval-required", label: "Ask me" }], onChoose: (policy) => toggled.push(`post:${policy}`) } },
          { label: "Refresh", onSelect: () => {} },
        ],
      },
      contextVerbs(),
    ))
    expect(items.slice(1, 5).map((item) => item.label)).toEqual(["Reviewing", "Fixing", "Post review", "Refresh"])
    /* G20: switch rows carry the state and toggle it; the choice row carries
       the policy and its options. */
    expect(items[1]?.switch?.on).toBe(true)
    expect(items[2]?.switch?.on).toBe(false)
    items[1]?.switch?.onToggle()
    items[2]?.switch?.onToggle()
    expect(items[3]?.choice?.value).toBe("approval-required")
    items[3]?.choice?.onChoose("agent-choice")
    expect(toggled).toEqual(["reviewing:false", "fixing:true", "post:agent-choice"])
    const adrift = verbsOf(contextMenuItems(
      { from: "page", machine: "dev-brian", adrift: { declared: "local", liveSessions: 0 }, pending: false, resting: 0 },
      contextVerbs(),
    ))
    expect(adrift[1]?.label).toBe("Release from dev-brian")
  })
})
