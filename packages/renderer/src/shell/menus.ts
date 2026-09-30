/**
 * The two ⋯ menus, built as data (h3 header, h5 station ⋯, h2 section ⋯):
 * the session's verbs in four groups (R9) plus Revive / Open in a window in
 * their states, and the station's generic menu with Open page or Close tab
 * in the last slot. Pure — the shell wires the verbs.
 */

import { menuGroups, type MenuEntry, type MenuItem } from "../../../kit/src/index"

/** Picking a verb closes the menu it was picked from, then runs it — with
 *  whatever the pick said (a split's edge rides through). */
export const closingVerbs = <T extends Record<string, unknown>>(verbs: T, close: () => void): T =>
  Object.fromEntries(
    Object.entries(verbs).map(([name, verb]) => [
      name,
      typeof verb === "function"
        ? (...args: unknown[]) => {
            close()
            ;(verb as (...args: unknown[]) => void)(...args)
          }
        : verb,
    ]),
  ) as T

export type SessionMenuFacts = {
  readonly resting: boolean
  readonly hasSheet: boolean
  readonly detached: boolean
  /** The phone (h7): one screen at a time — no splits, no detach. */
  readonly phone?: boolean
}

export type SessionMenuVerbs = {
  readonly rename: () => void
  readonly split: (edge: "right" | "bottom") => void
  readonly board: () => void
  readonly move: () => void
  readonly copyId: () => void
  readonly archive: () => void
  readonly revive: () => void
  readonly openInWindow: () => void
}

/** A session verb by name — what a menu row or a ⌘K row runs (CK-04). The
 *  split's edge is folded into the name so the list stays plain data. */
export type SessionVerbId =
  | "rename"
  | "split-right"
  | "split-down"
  | "board"
  | "move"
  | "copy-id"
  | "archive"
  | "revive"
  | "open-in-window"

export type SessionVerb = {
  readonly verb: SessionVerbId
  readonly label: string
  readonly kbd?: string
  readonly danger?: true
  /** The verb opens a second list (Move to… names the other stations): a
   *  menu shows it; ⌘K, which has no submenu, leaves it out. */
  readonly submenu?: true
}

/** The session's verbs in their states, as data, in four groups (R9): the
 *  session itself · where it opens · where it lives · its end. The ⋯ menu
 *  draws a rule between the groups; the row's right-click and ⌘K's Verbs
 *  (CK-04) read the same list flat — a verb added here reaches all three.
 *  The splits are named for what they do, 'Open beside' / 'Open below'
 *  (DK-05: the row's own glyph already says it); Kill takes the ellipsis
 *  because it confirms. */
export const sessionVerbGroups = (facts: SessionMenuFacts): readonly (readonly SessionVerb[])[] => [
  [
    { verb: "rename", label: "Rename", kbd: "R" },
    { verb: "copy-id", label: "Copy session id" },
  ],
  [
    ...(facts.phone === true
      ? []
      : [
          { verb: "split-right" as const, label: "Open beside", kbd: "⌘\\" },
          { verb: "split-down" as const, label: "Open below", kbd: "⌘⇧\\" },
        ]),
    ...(facts.hasSheet && !facts.detached && facts.phone !== true
      ? [{ verb: "open-in-window" as const, label: "Open in a window" }]
      : []),
    { verb: "board", label: facts.detached ? "Bring board back" : "Open board", kbd: "B" },
  ],
  [{ verb: "move", label: "Move to…", submenu: true }],
  [
    { verb: "archive", label: "Archive", kbd: "⌘E" },
    ...(facts.resting ? [{ verb: "revive" as const, label: "Revive" }] : []),
  ],
]

export const sessionVerbs = (facts: SessionMenuFacts): readonly SessionVerb[] => sessionVerbGroups(facts).flat()

/** Run one named verb through the shell's functions — the menu and ⌘K
 *  both come through here, so neither can drift from the other. */
export const runSessionVerb = (verbs: SessionMenuVerbs, verb: SessionVerbId): void => {
  switch (verb) {
    case "rename":
      return verbs.rename()
    case "split-right":
      return verbs.split("right")
    case "split-down":
      return verbs.split("bottom")
    case "board":
      return verbs.board()
    case "move":
      return verbs.move()
    case "copy-id":
      return verbs.copyId()
    case "archive":
      return verbs.archive()
    case "revive":
      return verbs.revive()
    case "open-in-window":
      return verbs.openInWindow()
  }
}

export const sessionMenuItems = (
  facts: SessionMenuFacts,
  verbs: SessionMenuVerbs,
): readonly MenuEntry[] =>
  menuGroups(
    ...sessionVerbGroups(facts).map((group) =>
      group.map(({ verb, label, kbd, danger }): MenuItem => ({
        label,
        ...(kbd === undefined ? {} : { kbd }),
        ...(danger === undefined ? {} : { danger }),
        onSelect: () => runSessionVerb(verbs, verb),
      })),
    ),
  )

/** The close verbs every tab's menu ends on (Brian's freebies 2026-09-11:
 *  "right click > close all and close all to the right"), as data — the tab
 *  menu and ⌘K's Verbs (CK-04) draw the one list and dispatch by `verb`,
 *  never by label. They act on the tab, active or not, and on ITS pane
 *  alone: Close all is every tab in this pane, never another's. */
export type TabCloseVerbId = "close-tab" | "close-others" | "close-right" | "close-all"

export type TabCloseFacts = {
  /** A window of its own holds one tab that cannot close: all four wait. */
  readonly held: boolean
  /** The tab is its pane's only one. */
  readonly alone: boolean
  /** The tab stands last in its pane: nothing to its right. */
  readonly last: boolean
}

export type TabCloseVerb = {
  readonly verb: TabCloseVerbId
  readonly label: string
  readonly kbd?: string
  readonly title?: string
  readonly disabled: boolean
}

export const tabCloseVerbs = (facts: TabCloseFacts): readonly TabCloseVerb[] => [
  { verb: "close-tab", label: "Close tab", kbd: "⌘W", disabled: facts.held },
  { verb: "close-others", label: "Close others", disabled: facts.held || facts.alone },
  { verb: "close-right", label: "Close to the right", disabled: facts.held || facts.last },
  { verb: "close-all", label: "Close all", title: "Every tab in this pane", disabled: facts.held || facts.alone },
]

export type ContextMenuFacts = {
  /** The last slot: 'Open page' from the sidebar, 'Close tab' from the page. */
  readonly from: "sidebar" | "page"
  readonly defaultModel?: string
  readonly machine?: string
  /** The pin is adrift: the definition names another machine. */
  readonly adrift?: { readonly declared: string; readonly liveSessions: number }
  readonly pending: boolean
  readonly resting: number
  /** The station's own entries, in the groups its author drew (q41). */
  readonly authored?: readonly (readonly MenuItem[])[]
}

export type ContextMenuVerbs = {
  readonly defaultModel: () => void
  readonly release: () => void
  readonly reload: () => void
  /** The station's change log (WC-08): every in-place change, git-styled. */
  readonly history: () => void
  readonly archiveResting: () => void
  readonly openPage: () => void
  readonly closeTab: () => void

}

/** One menu for a station (q41): its own entries first, in the author's
 *  groups; then the shell's station verbs; the ones that end things last. */
export const contextMenuItems = (
  facts: ContextMenuFacts,
  verbs: ContextMenuVerbs,
): readonly MenuEntry[] => menuGroups(
  ...(facts.authored ?? []),
  [
    { label: "Default model", ...(facts.defaultModel === undefined ? {} : { fact: facts.defaultModel }), onSelect: verbs.defaultModel },
    ...(facts.pending ? [{ label: "Reload station", fact: "outdated", onSelect: verbs.reload }] : []),
    /* The page has room for the list; the sidebar's menu is a column of verbs. */
    ...(facts.from === "page" ? [{ label: "History", onSelect: verbs.history }] : []),
    /* A menu row is a VERB (Brian, notes 3): the machine sits in the header
       crumb and returns here only as 'Release from <machine>' when the pin
       is adrift — never as a fact row. */
    ...(facts.adrift === undefined
      ? []
      : [
          {
            label: `Release from ${facts.machine ?? "here"}`,
            fact: facts.adrift.declared,
            disabled: facts.adrift.liveSessions > 0,
            title:
              facts.adrift.liveSessions > 0
                ? `${facts.adrift.liveSessions} live — archive them first`
                : `Move to ${facts.adrift.declared}`,
            onSelect: verbs.release,
          },
        ]),
  ],
  [
    {
      label: "Archive all resting",
      fact: String(facts.resting),
      disabled: facts.resting === 0,
      title: facts.resting === 0 ? "Nothing is resting" : undefined,
      onSelect: verbs.archiveResting,
    },
    /* Reveal in Finder / Copy path were dropped (ledger 106, Brian's ruling). */
    facts.from === "sidebar"
      ? { label: "Open page", onSelect: verbs.openPage }
      : { label: "Close tab", fact: "⌘W", onSelect: verbs.closeTab },
  ],
)
