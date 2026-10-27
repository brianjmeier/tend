import { describe, expect, test } from "bun:test"

import { isMenuSeparator, type MenuEntry, type MenuItem } from "../../../kit/src/index"

import { contextMenuItems, sessionMenuItems, type ContextMenuVerbs, type SessionMenuVerbs } from "./menus"

const printed = (entries: readonly MenuEntry[]): string[] => entries.map((entry) => (isMenuSeparator(entry) ? "—" : entry.label))
const verbsOf = (entries: readonly MenuEntry[]): MenuItem[] => entries.filter((entry): entry is MenuItem => !isMenuSeparator(entry))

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
    revive: () => ran.push("revive"),
    restart: () => ran.push("restart"),
    openInWindow: () => ran.push("window"),
    downloads: () => ran.push("downloads"),
  }
}

const stationVerbs = (): ContextMenuVerbs => ({
  defaultModel: () => {},
  release: () => {},
  reload: () => {},
  history: () => {},
  archiveResting: () => {},
  openPage: () => {},
  closeTab: () => {},
})

describe("the session's ⋯", () => {
  test("four groups (R9): the session · where it opens · where it lives · its end; the splits say Open beside / below; the keys printed", () => {
    const items = sessionMenuItems({ resting: false, conversation: false, hasSheet: false, detached: false, downloads: 0 }, sessionVerbs())
    expect(printed(items)).toEqual([
      "Rename", "Copy session id", "—", "Open beside", "Open below", "Open board", "—", "Move to…", "—", "Archive",
    ])
    const verbs = verbsOf(items)
    expect(verbs.map((item) => item.kbd)).toEqual(["R", undefined, "⌘\\", "⌘⇧\\", "B", undefined, "⌘E"])
  })

  test("the phone (h7, ledger 253): no splits, no window — one screen at a time", () => {
    const verbs = sessionVerbs()
    const items = sessionMenuItems({ resting: false, conversation: false, hasSheet: true, detached: false, downloads: 0, phone: true }, verbs)
    expect(printed(items)).toEqual(["Rename", "Copy session id", "—", "Open board", "—", "Move to…", "—", "Archive"])
  })

  test("Revive stands in the last group while resting; Open in a window in the opening group with a sheet, and not while detached", () => {
    const resting = sessionMenuItems({ resting: true, conversation: false, hasSheet: true, detached: false, downloads: 0 }, sessionVerbs())
    expect(printed(resting)).toEqual([
      "Rename", "Copy session id", "—", "Open beside", "Open below", "Open in a window", "Open board", "—", "Move to…", "—", "Archive", "Revive",
    ])
    const detached = sessionMenuItems({ resting: false, conversation: false, hasSheet: true, detached: true, downloads: 0 }, sessionVerbs())
    expect(printed(detached)).toEqual([
      "Rename", "Copy session id", "—", "Open beside", "Open below", "Bring board back", "—", "Move to…", "—", "Archive",
    ])
  })

  test("a conversation can Start over, in its last group ahead of Archive, live or resting; a terminal session cannot", () => {
    const live = sessionMenuItems({ resting: false, conversation: true, hasSheet: true, detached: false, downloads: 0 }, sessionVerbs())
    expect(printed(live).slice(-3)).toEqual(["—", "Start over", "Archive"])
    const resting = sessionMenuItems({ resting: true, conversation: true, hasSheet: true, detached: false, downloads: 0 }, sessionVerbs())
    expect(printed(resting).slice(-4)).toEqual(["—", "Start over", "Archive", "Revive"])
    const pressed = sessionVerbs()
    verbsOf(sessionMenuItems({ resting: false, conversation: true, hasSheet: false, detached: false, downloads: 0 }, pressed)).find((item) => item.label === "Start over")?.onSelect?.()
    expect(pressed.ran).toEqual(["restart"])
  })

  test("a session that gave files offers Downloads (n) beside its board, on the phone too; one that gave none offers nothing", () => {
    const verbs = sessionVerbs()
    const items = sessionMenuItems({ resting: false, conversation: true, hasSheet: false, detached: false, downloads: 2, phone: true }, verbs)
    expect(printed(items)).toEqual(["Rename", "Copy session id", "—", "Open board", "Downloads (2)", "—", "Move to…", "—", "Start over", "Archive"])
    verbsOf(items).find((item) => item.label === "Downloads (2)")?.onSelect?.()
    expect(verbs.ran).toEqual(["downloads"])
  })

  test("each verb runs its verb", () => {
    const verbs = sessionVerbs()
    for (const item of verbsOf(sessionMenuItems({ resting: true, conversation: false, hasSheet: true, detached: false, downloads: 0 }, verbs))) item.onSelect?.()
    expect(verbs.ran).toEqual([
      "rename", "copy", "split-right", "split-bottom", "window", "board", "move", "archive", "revive",
    ])
  })
})

describe("the station's ⋯", () => {
  test("generic from the page: Default model · History, then Archive all resting · Close tab — never a Machine fact row (verbs only)", () => {
    const items = contextMenuItems(
      { from: "page", defaultModel: "Kimi K3 · xhigh", machine: "dev-brian", reloadFailing: false, resting: 1 },
      stationVerbs(),
    )
    expect(printed(items)).toEqual(["Default model", "History", "—", "Archive all resting", "Close tab"])
    expect(verbsOf(items)[0]?.fact).toBe("Kimi K3 · xhigh")
    expect(verbsOf(items)[2]?.fact).toBe("1")
  })

  test("from the sidebar the last slot is Open page; a failed build adds Reload; no path verbs (ledger 106)", () => {
    const items = contextMenuItems(
      { from: "sidebar", reloadFailing: true, resting: 0 },
      stationVerbs(),
    )
    expect(printed(items)).toEqual(["Default model", "Reload station", "—", "Archive all resting", "Open page"])
    expect(verbsOf(items)[2]?.disabled).toBe(true)
  })

  test("an adrift pin offers Release after the station's verbs, shut while sessions are alive with the reason", () => {
    const shut = verbsOf(contextMenuItems(
      { from: "page", machine: "dev-brian", adrift: { declared: "local", liveSessions: 2 }, reloadFailing: true, resting: 0 },
      stationVerbs(),
    ))
    expect(shut.map((item) => item.label).slice(0, 4)).toEqual(["Default model", "Reload station", "History", "Release from dev-brian"])
    expect(shut[3]?.disabled).toBe(true)
    expect(shut[3]?.title).toContain("2 live")
    const open = verbsOf(contextMenuItems(
      { from: "page", machine: "dev-brian", adrift: { declared: "local", liveSessions: 0 }, reloadFailing: false, resting: 0 },
      stationVerbs(),
    ))
    expect(open.find((item) => item.label === "Release from dev-brian")?.disabled).toBe(false)
  })

  test("one menu (q41): the station's own groups lead, each behind a rule, then the shell's verbs, the ending ones last", () => {
    const toggled: string[] = []
    const items = contextMenuItems(
      {
        from: "page",
        machine: "dev-brian",
        reloadFailing: false,
        resting: 0,
        authored: [
          [
            { label: "Reviewing", switch: { on: true, onToggle: () => toggled.push("reviewing:false") } },
            { label: "Post review", choice: { value: "approval-required", options: [{ value: "agent-choice", label: "Agent decides" }, { value: "approval-required", label: "Ask me" }], onChoose: (policy: string) => toggled.push(`post:${policy}`) } },
          ],
          [{ label: "Refresh", onSelect: () => {} }],
        ],
      },
      stationVerbs(),
    )
    expect(printed(items)).toEqual(["Reviewing", "Post review", "—", "Refresh", "—", "Default model", "History", "—", "Archive all resting", "Close tab"])
    const verbs = verbsOf(items)
    verbs[0]?.switch?.onToggle()
    verbs[1]?.choice?.onChoose("agent-choice")
    expect(toggled).toEqual(["reviewing:false", "post:agent-choice"])
  })

  test("a station's entry disabled with its reason stays disabled, the reason its tooltip, in the one menu", () => {
    const items = verbsOf(contextMenuItems({ from: "page", reloadFailing: false, resting: 1, authored: [[{ label: "Good night", disabled: true, title: "AFK is on", onSelect: () => {} }]] }, stationVerbs()))
    expect(items[0]).toMatchObject({ label: "Good night", disabled: true, title: "AFK is on" })
  })
})
