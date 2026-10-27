
import { menuGroups, type MenuEntry, type MenuItem } from "../../../kit/src/index"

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
  readonly conversation: boolean
  readonly hasSheet: boolean
  readonly detached: boolean
  readonly downloads: number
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
  readonly restart: () => void
  readonly openInWindow: () => void
  readonly downloads: () => void
}

export type SessionVerbId =
  | "rename"
  | "split-right"
  | "split-down"
  | "board"
  | "move"
  | "copy-id"
  | "archive"
  | "revive"
  | "restart"
  | "open-in-window"
  | "downloads"

export type SessionVerb = {
  readonly verb: SessionVerbId
  readonly label: string
  readonly kbd?: string
  readonly danger?: true
  readonly submenu?: true
}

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
    ...(facts.downloads > 0 ? [{ verb: "downloads" as const, label: `Downloads (${String(facts.downloads)})` }] : []),
  ],
  [{ verb: "move", label: "Move to…", submenu: true }],
  [
    ...(facts.conversation ? [{ verb: "restart" as const, label: "Start over" }] : []),
    { verb: "archive", label: "Archive", kbd: "⌘E" },
    ...(facts.resting ? [{ verb: "revive" as const, label: "Revive" }] : []),
  ],
]

export const sessionVerbs = (facts: SessionMenuFacts): readonly SessionVerb[] => sessionVerbGroups(facts).flat()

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
    case "restart":
      return verbs.restart()
    case "open-in-window":
      return verbs.openInWindow()
    case "downloads":
      return verbs.downloads()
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

export type TabCloseVerbId = "close-tab" | "close-others" | "close-right" | "close-all"

export type TabCloseFacts = {
  readonly held: boolean
  readonly alone: boolean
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
  readonly from: "sidebar" | "page"
  readonly defaultModel?: string
  readonly machine?: string
  readonly adrift?: { readonly declared: string; readonly liveSessions: number }
  readonly reloadFailing: boolean
  readonly resting: number
  readonly authored?: readonly (readonly MenuItem[])[]
}

export type ContextMenuVerbs = {
  readonly defaultModel: () => void
  readonly release: () => void
  readonly reload: () => void
  readonly history: () => void
  readonly archiveResting: () => void
  readonly openPage: () => void
  readonly closeTab: () => void

}

export const contextMenuItems = (
  facts: ContextMenuFacts,
  verbs: ContextMenuVerbs,
): readonly MenuEntry[] => menuGroups(
  ...(facts.authored ?? []),
  [
    { label: "Default model", ...(facts.defaultModel === undefined ? {} : { fact: facts.defaultModel }), onSelect: verbs.defaultModel },
    ...(facts.reloadFailing ? [{ label: "Reload station", fact: "build failed", onSelect: verbs.reload }] : []),
    ...(facts.from === "page" ? [{ label: "History", onSelect: verbs.history }] : []),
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
    facts.from === "sidebar"
      ? { label: "Open page", onSelect: verbs.openPage }
      : { label: "Close tab", fact: "⌘W", onSelect: verbs.closeTab },
  ],
)
