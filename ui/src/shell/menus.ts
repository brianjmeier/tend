/**
 * The two ⋯ menus, built as data (h3 header, h5 context ⋯, h2 section ⋯):
 * the session's eight common verbs plus Revive / Open in a window in their
 * states, and the context's generic menu with Open page or Close tab in
 * the last slot. Pure — the shell wires the verbs.
 */

import type { MenuItem } from "../kit"

/** Picking a verb closes the menu it was picked from, then runs it. */
export const closingVerbs = <T extends Record<string, unknown>>(verbs: T, close: () => void): T =>
  Object.fromEntries(
    Object.entries(verbs).map(([name, verb]) => [
      name,
      typeof verb === "function"
        ? () => {
            close()
            ;(verb as () => void)()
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
  readonly kill: () => void
  readonly revive: () => void
  readonly openInWindow: () => void
}

export const sessionMenuItems = (
  facts: SessionMenuFacts,
  verbs: SessionMenuVerbs,
): readonly MenuItem[] => [
  { label: "Rename", kbd: "R", onSelect: verbs.rename },
  ...(facts.phone === true
    ? []
    : [
        { label: "Split right", kbd: "⌘\\", onSelect: () => verbs.split("right") },
        { label: "Split down", kbd: "⌘⇧\\", onSelect: () => verbs.split("bottom") },
      ]),
  { label: facts.detached ? "Bring board back" : "Open board", kbd: "B", onSelect: verbs.board },
  { label: "Move to…", onSelect: verbs.move },
  { label: "Copy session id", onSelect: verbs.copyId },
  { label: "Archive", kbd: "⌘E", onSelect: verbs.archive },
  { label: "Kill", danger: true, onSelect: verbs.kill },
  ...(facts.resting ? [{ label: "Revive", onSelect: verbs.revive }] : []),
  ...(facts.hasSheet && !facts.detached && facts.phone !== true
    ? [{ label: "Open in a window", onSelect: verbs.openInWindow }]
    : []),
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
  readonly prs?: {
    readonly reviewing: boolean
    readonly fixing: boolean
    /** The publication policy and the three it may be (G20's choice row). */
    readonly postReview: {
      readonly policy: string
      readonly options: readonly { readonly policy: string; readonly word: string }[]
    }
  }
}

export type ContextMenuVerbs = {
  readonly defaultModel: () => void
  readonly release: () => void
  readonly reload: () => void
  readonly archiveResting: () => void
  readonly openPage: () => void
  readonly closeTab: () => void
  readonly prs?: {
    readonly reviewing: (on: boolean) => void
    readonly fixing: (on: boolean) => void
    readonly postReview: (policy: string) => void
    readonly refresh: () => void
  }
}

export const contextMenuItems = (
  facts: ContextMenuFacts,
  verbs: ContextMenuVerbs,
): readonly MenuItem[] => [
  { label: "Default model", ...(facts.defaultModel === undefined ? {} : { fact: facts.defaultModel }), onSelect: verbs.defaultModel },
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
              ? `${facts.adrift.liveSessions} live — kill or archive them first`
              : `Move to ${facts.adrift.declared}`,
          onSelect: verbs.release,
        },
      ]),
  ...(facts.prs === undefined || verbs.prs === undefined
    ? []
    : [
        /* G20 (Brian's rulings 3): switch rows toggle in place and keep the
           menu open; Post review is a choice row with a submenu. */
        { label: "Reviewing", switch: { on: facts.prs.reviewing, onToggle: () => verbs.prs!.reviewing(!facts.prs!.reviewing) } },
        { label: "Fixing", switch: { on: facts.prs.fixing, onToggle: () => verbs.prs!.fixing(!facts.prs!.fixing) } },
        {
          label: "Post review",
          choice: {
            value: facts.prs.postReview.policy,
            options: facts.prs.postReview.options.map((option) => ({ value: option.policy, label: option.word })),
            onChoose: verbs.prs.postReview,
          },
        },
        { label: "Refresh", onSelect: verbs.prs.refresh },
      ]),
  ...(facts.pending ? [{ label: "Reload context", fact: "outdated", onSelect: verbs.reload }] : []),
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
]
